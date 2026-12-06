'use strict';
// TRA-03 P3/P4: Sprechformeln der Trainingsbücher an EINER Stelle (tools/tra-sprechformeln.js, gebaut aus content/bots/kanon.json) und der Beleg, dass Bücher, Modul, Kanon und Matcher nicht auseinanderlaufen.
//   node tools/test-training-sprechformeln.js
//   Modul    jede Formel aus FORMELN steht im Kanon (anzeige, kurz oder werte.<x>.kurz, mit dem Bot-Namen der Trainings-Bots) und geht durch shared/bot-matcher.js auf den erwarteten Befehl, die erwarteten Args
//            und den adressierten Bot ("Ja"/"Nein" mit { rueckfrage: true }, sonst unklar); jede Trainings-Boje ("Kurs auf Boje <Sektor>", Name = Sektorname der Sternkarte) ebenso, mit den Bojen der Szene
//   Bücher   JEDER Text der drei Trainingsbücher (tra_captain, tra_captain_sprache, tra_fliegen, Abschnitt texte) wird nach Zitaten in „…“ oder ‚…‘ durchsucht.
//            CAPTAIN-BÜCHER (TRA-03 P3 Nacharbeit R4): JEDES Zitat ist eine Sprechformel und muss (1) im Lookup des Moduls stehen (tools/tra-sprechformeln.js, auch die Formeln ohne Adresse: name:false, z. B. „Statusbericht“,
//            „Automatik“, „Ja“) und (2) vom Matcher auf den Befehl dieser Formel abgebildet werden (Ja/Nein mit { rueckfrage: true }). Ein erfundenes Zitat, auch ohne Bot-Namen („Kurs auf Neptun“), macht den Test rot.
//            Ausgenommen ist nur, was in NICHT_FORMEL steht (kleine Whitelist, je Eintrag begründet: Optionsnamen und Tafel-Beschriftungen sind keine Eingabe).
//            FLIEGEN-BUCH (wird gerade umgeschrieben): nur die alte Regel. Geprüft wird ein Zitat, wenn es mit einem Bot-Namen (Livia, Cassius, Titus) oder einer Rolle (Navigation, Ops, Technik, Bord, Alle) beginnt oder
//            genau „Ja“ / „Nein“ ist; der Matcher muss es erkennen, es muss keine Modul-Formel sein.
//   Wege     Tafelwege ("Tafel B, Navigation, Kurs, die Markierung") und Direkttasten ("Shift+J") in den Texten gibt es im Modul und in den Tafelplätzen (pult-befehl-tokens.js), die Tasten stehen in tasten.js
//   Gegenprobe  eine erfundene Formel erkennt der Matcher nicht (Harness greift): sonst wäre der Test blind
const fs = require('fs');
const path = require('path');
const M = require('../shared/bot-matcher.js');
const F = require('./tra-sprechformeln.js');
const Training = require('../server/sim/training.js');
const Tokens = require('../public/js/pult-befehl-tokens.js');
const Kanon = require('../content/bots/kanon.json');
const Figuren = require('../content/bots/figuren.json').figuren;

let n = 0, fails = 0;
const ok = (c, t) => { n++; if (c) console.log('  ok   ' + t); else { fails++; console.log('  FEHLER ' + t); } };
function section(name, body) {
  console.log('\n[' + name + ']');
  try { body(); } catch (e) { fails++; n++; console.log('  FEHLER Abschnitt abgebrochen: ' + (e.stack || e).toString().split('\n').slice(0, 5).join(' | ')); }
}
const DIR = path.join(__dirname, '..', 'content', 'regiebuecher');
const lesen = (id) => JSON.parse(fs.readFileSync(path.join(DIR, id + '.regiebuch.json'), 'utf8'));
const BUECHER = ['tra_captain', 'tra_captain_sprache', 'tra_fliegen'];
const CAPTAIN = ['tra_captain', 'tra_captain_sprache'];
const sortiert = (o) => JSON.stringify(Object.keys(o || {}).sort().map((k) => [k, o[k]]));
const botId = (name) => (Figuren.find((f) => f.name === name) || {}).botId;
const alleBojen = () => [].concat(...Object.keys(F.BOJEN_ORT).map((o) => F.bojenFuer(o)));   // wert + namen je Boje (die Quelle ort ist dem Matcher egal)
const bojenOpt = (ort) => F.bojenFuer(ort).map((b) => ({ wert: b.wert, namen: b.namen }));

// alle Formen, die der Kanon zu einem Eintrag kennt (anzeige, kurz, Wert-Kurzformen), mit ausgefüllten Platzhaltern
function kanonFormen(befehl, args) {
  const { e, platz } = F.eintrag(befehl, args);
  const w = {}; for (const [k, p] of Object.entries(platz)) w[k] = p.eintrag.wort;
  const fill = (s) => String(s).replace(/\{(\w+)\}/g, (m, k) => (w[k] != null ? w[k] : m));
  const formen = [fill(e.anzeige)].concat((e.kurz || []).map(fill));
  for (const p of Object.values(platz)) for (const k of p.eintrag.kurz || []) formen.push(k);
  return formen;
}

section('Modul: jede Formel steht im Kanon und der Matcher bildet sie auf den Befehl ab', () => {
  ok(Training.TRAININGSMODI.training_captain.bots.join() === 'navigation,ops,technik' && F.BOTS.navigation === 'Livia' && F.BOTS.ops === 'Cassius' && F.BOTS.technik === 'Titus', 'Bot-Namen des Moduls = Trainings-Bots in der Reihenfolge der Anlage (Livia Navigation, Cassius Ops, Titus Technik)');
  ok(botId('Livia') === 'b0' && botId('Cassius') === 'b1' && botId('Titus') === 'b2', 'Figuren: Livia b0, Cassius b1, Titus b2 (figuren.json)');
  const ids = Object.keys(F.FORMELN);
  ok(ids.length >= 14, ids.length + ' Formeln im Modul');
  for (const id of ids) {
    const d = F.FORMELN[id]; const text = F.f(id); const roh = F.zitat(id);
    const ohne = text.replace(/^(Livia|Cassius|Titus), /, '');
    ok(roh === '„' + text + '“', id + ': Zitat = „Formel“');
    ok(kanonFormen(d.befehl, d.args).map((x) => x.toLowerCase()).includes(ohne.toLowerCase()), id + ': „' + ohne + '“ ist eine Form des Kanon-Eintrags ' + d.befehl + ' ' + JSON.stringify(d.args));
    const r = M.match(text, { rueckfrage: d.befehl === 'bot.bestaetigen' || d.befehl === 'bot.verwerfen' });
    const an = d.name === false ? d.rolle : botId(F.BOTS[d.rolle]);
    ok(!!r && r.befehl === d.befehl && sortiert(r.args) === sortiert(d.args) && r.an === an, id + ': Matcher bildet „' + text + '“ auf ' + d.befehl + ' ' + JSON.stringify(d.args) + ' an ' + an + ' ab (bekommen ' + JSON.stringify(r && { befehl: r.befehl, args: r.args, an: r.an }) + ')');
  }
  ok(M.match('Ja') === null && M.match('Nein') === null, '„Ja“ und „Nein“ sind ohne offene Rückfrage keine Befehle (Matcher ohne Option rueckfrage)');
  // Bojen der Trainingsstrecke
  const vor = Training.TRAININGSMODI.training_captain.vorerkunden;
  for (const ort of Object.keys(F.BOJEN_ORT)) {
    for (const b of F.bojenFuer(ort)) {
      const text = F.boje(ort, b.ort);
      const r = M.match(text, { bojen: bojenOpt(ort) });
      ok(!!r && r.befehl === 'nav.kurs' && r.args.ziel === b.wert && r.an === 'b0', ort + ' -> ' + b.ort + ': „' + text + '“ gibt nav.kurs ' + b.wert + ' (bekommen ' + JSON.stringify(r && r.args) + ')');
      ok(vor.kanten.includes(b.wert.slice(5)), ort + ' -> ' + b.ort + ': die Boje ' + b.wert.slice(5) + ' kennt die Vorerkundung des Captain-Trainings');
    }
  }
  ok(F.bojeName('hafen', 'splitter') === 'Splittergürtel' && F.bojeName('b7', 'splitter') === 'Splittergürtel' && F.bojeName('hafen', 'vaelen') === 'Vaelen-Karawane', 'Sektornamen der Sternkarte: Splittergürtel (vom Hafen und von B-7 aus), Vaelen-Karawane');
  // der Hafen-Name von splitter aus ist unsicher (BOT-06 §6 Nr. 7): "Hafen Lichtkordon" wird NICHT angenommen, die Sternkarte nennt den Sektor "Lichtkordon"
  ok(M.match('Livia, Kurs auf Boje Hafen Lichtkordon', { bojen: bojenOpt('splitter') }) === null, '„Boje Hafen Lichtkordon“ (Ortsname, nicht der Sektorname der Sternkarte) erkennt der Matcher nicht: das Training nennt diese Boje nicht');
  ok(M.match('Kurs auf die nächste Boje') && M.match('Livia, Kurs auf die nächste Boje').args.ziel === 'boje:naechste', '„Kurs auf die nächste Boje“ geht ohne Bojenliste (boje:naechste)');
});

section('Bücher: jede genannte Sprechformel erkennt der Matcher', () => {
  const lookup = new Map();   // Zitat-Text -> { befehl, args, an } aus dem Modul
  for (const id of Object.keys(F.FORMELN)) { const d = F.FORMELN[id]; lookup.set(F.f(id), { befehl: d.befehl, args: d.args }); }
  for (const ort of Object.keys(F.BOJEN_ORT)) for (const b of F.bojenFuer(ort)) lookup.set(F.boje(ort, b.ort), { befehl: 'nav.kurs', args: null });   // Wert hängt vom Ort ab
  // Whitelist der echten Nicht-Formeln in den Captain-Büchern: Schlüssel "<Textschlüssel>|<Zitat>" -> Grund. Jeder Eintrag muss in einem Buch vorkommen (sonst Test rot: keine toten Einträge).
  const NICHT_FORMEL = {
    'stand.start2|Sprache': 'Name der Lobby-Option „Sprache“ (Einstellung, die man anschaltet), keine Eingabe an einen Bot',
  };
  const ROLLE = /^(?:Livia|Cassius|Titus|Navigation|Ops|Technik|Bord|Alle)\b/;
  const zitate = (t) => { const l = []; for (const m of String(t).matchAll(/„([^“]*)“|‚([^‘]*)‘/g)) l.push(m[1] != null ? m[1] : m[2]); return l; };
  const geprueft = (z) => ROLLE.test(z.trim()) || /^(?:Ja|Nein)$/.test(z.trim());
  const bojenAlle = alleBojen().map((b) => ({ wert: b.wert, namen: b.namen }));
  const benutzt = new Set();
  // prüft EINEN Text eines Buches, liefert { n: geprüfte Zitate, rot, frei }
  function pruefeText(buch, k, t) {
    const out = { n: 0, rot: [], frei: [] };
    for (const z0 of zitate(t)) {
      const z = z0.trim();
      if (CAPTAIN.includes(buch)) { if (NICHT_FORMEL[k + '|' + z]) { benutzt.add(k + '|' + z); continue; } }
      else if (!geprueft(z)) continue;
      out.n++;
      const rf = /^(?:Ja|Nein)$/.test(z);
      // die Boje der Szene: je Szene probieren (der Matcher bekommt nur die Bojen der Szene, in der der Text gilt)
      let r = M.match(z, { rueckfrage: rf, bojen: bojenAlle });
      if (!r) for (const ort of Object.keys(F.BOJEN_ORT)) { r = M.match(z, { rueckfrage: rf, bojen: bojenOpt(ort) }); if (r) break; }
      if (CAPTAIN.includes(buch)) {
        const e = lookup.get(z);
        if (!e) { out.frei.push(buch + ' ' + k + ': „' + z + '“ ist keine Formel aus tools/tra-sprechformeln.js'); continue; }
        if (!r) { out.rot.push(buch + ' ' + k + ': „' + z + '“ erkennt der Matcher nicht'); continue; }
        if (r.befehl !== e.befehl || (e.args && sortiert(r.args) !== sortiert(e.args))) out.rot.push(buch + ' ' + k + ': „' + z + '“ ergibt ' + r.befehl + ' ' + JSON.stringify(r.args) + ', erwartet ' + e.befehl);
      } else if (!r) out.rot.push(buch + ' ' + k + ': „' + z + '“ erkennt der Matcher nicht');
    }
    return out;
  }
  let gesamt = 0; const rot = [], frei = [];
  const proBuch = {};
  for (const buch of BUECHER) {
    let zaehler = 0;
    for (const [k, t] of Object.entries(lesen(buch).texte || {})) { const o = pruefeText(buch, k, t); zaehler += o.n; rot.push(...o.rot); frei.push(...o.frei); }
    proBuch[buch] = zaehler; gesamt += zaehler;
  }
  ok(Object.keys(NICHT_FORMEL).every((x) => benutzt.has(x)), 'jeder Eintrag der Whitelist NICHT_FORMEL kommt in einem Captain-Buch vor (' + Object.keys(NICHT_FORMEL).join(', ') + ')');
  ok(lookup.has('Statusbericht') && lookup.has('Automatik') && lookup.has('Ja'), 'der Lookup enthält die Formeln ohne Adresse (name:false): Statusbericht, Automatik, Ja');
  console.log('  Zitate je Buch: ' + BUECHER.map((b) => b + ' ' + proBuch[b]).join(', '));
  ok(rot.length === 0, 'jede genannte Formel erkennt der Matcher auf den erwarteten Befehl (' + gesamt + ' Formeln in den drei Büchern)' + (rot.length ? ': ' + rot.join(' | ') : ''));
  ok(frei.length === 0, 'in den Captain-Büchern ist jede Formel aus tra-sprechformeln.js gebaut, keine freie' + (frei.length ? ': ' + frei.join(' | ') : ''));
  ok(proBuch.tra_captain_sprache >= 15, 'das Sprach-Buch nennt Formeln (' + proBuch.tra_captain_sprache + '), der Test ist nicht leer');
  const sprache = JSON.stringify(lesen('tra_captain_sprache').texte);
  ok(['Livia, Sprung', 'Livia, Faltsprung', 'Livia, Schnellsprung', 'Ja', 'Livia, Kurs auf Boje Splittergürtel', 'Cassius, markiertes Ziel'].every((x) => sprache.includes('„' + x + '“')), 'das Sprach-Buch nennt „Livia, Sprung“, „Faltsprung“, „Schnellsprung“, „Ja“, „Kurs auf Boje Splittergürtel“, „Cassius, markiertes Ziel“');
  ok(/Livia fragt nach|Sie fragt nach/.test(sprache) && /nicht rückgängig/.test(sprache), 'das Sprach-Buch erklärt, DASS Livia nachfragt und warum (Sprung nicht rückgängig, verhört)');
  const tafel = lesen('tra_captain').texte;
  ok(/Shift\+J/.test(JSON.stringify(tafel)) && /Tafel B, Navigation, Sprung/.test(JSON.stringify(tafel)) && /ohne Rückfrage/.test(JSON.stringify(tafel)), 'das Tafel-Buch nennt Shift+J und Tafel B, Navigation, Sprung, ohne Rückfrage');
  // Gegenprobe: ein erfundenes Zitat erkennt der Matcher nicht (sonst wäre die Regel oben blind)
  ok(M.match('Livia, Hyperantrieb ausfahren') === null && M.match('Livia, Kurs auf Boje Atlantis', { bojen: bojenAlle }) === null && M.match('Cassius, Torpedo abwerfen und dann Kaffee holen') === null, 'Gegenprobe: erfundene Formeln erkennt der Matcher nicht');
  ok(!zitate('Der Ausbilder sagt: „Gut gemacht“ und „Livia, Hyperantrieb ausfahren“.').filter(geprueft).every((z) => M.match(z, {})), 'Gegenprobe Regel (Fliegen-Buch): ein zitierter Ausbilder-Satz wird nicht geprüft, eine Formel mit Bot-Name schon');
  // Gegenprobe R4: in den Captain-Büchern macht JEDES erfundene Zitat den Test rot, auch ohne Bot-Namen und auch ein Name:false-Wort
  for (const erfunden of ['Sag „Kurs auf Neptun“.', 'Sag „Statusbericht jetzt“.', 'Sag „Automatik an“.', 'Sag „Livia, Hyperantrieb ausfahren“.', 'Sag „Gut gemacht“.']) {
    const o = pruefeText('tra_captain', 'h.erfunden', erfunden);
    ok(o.n === 1 && o.rot.length + o.frei.length === 1, 'Gegenprobe R4: ' + erfunden + ' wird gefunden und ist rot');
  }
  const gut = pruefeText('tra_captain', 'h.gut', 'Sag „' + F.f('status') + '“ und „' + F.f('kurs.marke') + '“.');
  ok(gut.n === 2 && gut.rot.length + gut.frei.length === 0, 'Gegenprobe R4: echte Formeln (auch ohne Adresse) bleiben grün');
});

section('Wege: Tafelfelder und Direkttasten', () => {
  const ids = Object.keys(F.FORMELN);
  const OHNE_FELD = ['faltsprung', 'schnellsprung', 'ja', 'nein'];   // die Tafel kennt nur "Sprung" (Art wählt das Spiel); Ja/Nein sind Antworten, kein Tafelfeld
  const wege = new Set();
  for (const id of ids) {
    if (OHNE_FELD.includes(id)) { let w = null; try { F.tafel(id); w = false; } catch (e) { w = true; } ok(w === true, id + ': kein Tafelfeld (bekannt)'); continue; }
    let weg = null; try { weg = F.tafel(id); } catch (e) { weg = 'FEHLER ' + e.message; }
    ok(/^Tafel B, (Navigation|Ops|Technik|Alle), /.test(weg), id + ': Tafelweg ' + weg); wege.add(weg);
  }
  // jeder in den Captain-Büchern genannte Tafelweg ist ein Weg des Moduls oder dessen Anfang ("Tafel B, Ops" in einer Checklistenzeile); Tasten (Shift+X) dort nur die Direkttasten der Bots
  // (das Fliegen-Buch nennt Shift+A / D als Ausweichrolle am Steuer, das sind keine Bot-Befehle)
  const unbekannt = []; let gefunden = 0; const tasten = new Set();
  for (const buch of CAPTAIN) {
    for (const [k, t] of Object.entries(lesen(buch).texte || {})) {
      let i = -1;
      while ((i = String(t).indexOf('Tafel B, ', i + 1)) >= 0) {
        gefunden++;
        const ab = String(t).slice(i); const rest = ab.split(/[.;:]| oder | und |\)/)[0].trim();
        if (![...wege].some((x) => ab.startsWith(x) || x === rest || x.startsWith(rest + ', '))) unbekannt.push(buch + ' ' + k + ': ' + rest);   // ganzer Weg am Textstück oder ein Anfang davon
      }
      for (const m of String(t).matchAll(/Shift\+[A-Z]/g)) tasten.add(m[0]);
    }
  }
  ok(gefunden >= 10 && unbekannt.length === 0, gefunden + ' Tafelwege in den Captain-Büchern, jeder steht im Modul (nach den Tafelplätzen)' + (unbekannt.length ? ': ' + unbekannt.join(' | ') : ''));
  // Direkttasten: Modul = Tafelplätze (LAGE.direkt) = tasten.js; jede Taste im Text ist eine Direkttaste
  const quelleTasten = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'tasten.js'), 'utf8');
  const taste = {}; for (const m of quelleTasten.matchAll(/A\('captain\.bot\.(\w+)'[^\[]*\['Shift\+Key(\w)'/g)) taste['captain.bot.' + m[1]] = 'Shift+' + m[2];
  for (const d of Tokens.LAGE.direkt) {
    const befehl = d.key.replace(/:.*$/, '');
    ok(taste[d.aktion] != null && F.DIREKT[befehl] === taste[d.aktion] || !F.DIREKT[befehl], 'Direkttaste ' + d.aktion + ': tasten.js ' + taste[d.aktion] + ', Modul ' + (F.DIREKT[befehl] || '(nicht genannt)'));
  }
  ok([...tasten].every((t) => Object.values(F.DIREKT).includes(t)) && tasten.size >= 4, 'jede Taste in den Texten steht im Modul (' + [...tasten].join(' ') + ')');
});

console.log('\ntest-training-sprechformeln: ' + (fails ? fails + ' FEHLER von ' + n : n + '/' + n + ' ok'));
process.exit(fails ? 1 : 0);
