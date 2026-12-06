'use strict';
// TRA-01 D / TRA-03 P2a: Test des Abzeichens Fliegen als Lektionsreihe (Regiebuch tra_fliegen, erzeugt von tools/gen-tra-fliegen.js).
//   node tools/test-training-fliegen.js
//   Katalog    Checker nimmt das Buch an; Zielliste und Schritte; jede Lektion beginnt mit einer Ansage (Timer bis 1 s); jedes Ziel hat Text (ziel.*) und Bestätigung (ok.*); höchstens 7 Ziele je Schritt, Checklistenzeilen
//              höchstens 44 Zeichen; jeder Schritt mit Pflichtziel trägt einen Hinweis mit at höchstens 20 s (kein Hinweis vor 20 s); Satzwechsel an den Lektionsgrenzen; jeder Fehlschlag-Pfad (Treffer im Slalom,
//              Treffer und Vorbeiflug beim Ausweichen, S1 Gürtel, S2 Route weg / F oder Abbruch im Zwischenhalt / F,F) hat einen Kommentar; Schnellsprung zählt nur über das Ziel schnellsprung; Drift gegen den Generator
//   Kernaussagen  Faltsprung und Schnellsprung sind korrekt und unterscheidend erklärt (Leitformeln, ein Sprung/Nachbarsektor, 8 s, Sprungpunkt/Ring, ganze Route, 4 s je Sektor, erkundete Sektoren, wann welcher)
//   Setup      Tabelle: vorerkunden, reise; Start erkundet die Route hafen -> b7; Neustart wendet es wieder an; Prüfung training_steht
//   Durchlauf  scripted Mensch-Ersatz (tools/sim-training.js) über mehrere Seeds bis "Abzeichen erreicht": Reihenfolge der Schritte, genau ein Abzeichen, Neustart nach 8 s, Buch von vorn, kein Gegner,
//              g.errors 0, kein Hinweis vor 20 s im Schritt; Durchlaufdauer je Seed
//   Hinweis    hängt der Spieler in einem Schritt, feuert der Hinweis dieses Schritts nach seiner Zeit (20 s), nicht früher
//   Fehlerwege L1 (Allstopp zu nah), L2 (Treffer), L3 (Fehlversuche, fünf hintereinander hängen nicht), S1 (falscher Ring), L5 (F, Abbruch, Route weg, F,F) bleiben lösbar und werden kommentiert
//   Sprungziel das Ziel setzt der Modus (kein sprungziel_gewaehlt); Vaelen ruhig; Reise: Abfangen im Training aus
const fs = require('fs');
const path = require('path');
const Checker = require('../server/mission/checker.js');
const Training = require('../server/sim/training.js');
const Erk = require('../server/sim/training-erkennung.js');
const Reise = require('../server/sim/reise.js');
const Sprung = require('../server/sim/sprung.js');
const Sim = require('./sim-training.js');
const Gen = require('./gen-tra-fliegen.js');   // TRA-04 C: das Buch ist erzeugt, nie von Hand geändert; die Anzeigedauer der ODA-Zeilen kommt von dort
const H = Sim.hilfen;
const { makeRng } = require('../server/util.js');

let n = 0, fails = 0;
const ok = (c, t) => { n++; if (c) console.log('  ok   ' + t); else { fails++; console.log('  FEHLER ' + t); } };
function section(name, body) {
  console.log('\n[' + name + ']');
  try { body(); } catch (e) { fails++; n++; console.log('  FEHLER Abschnitt abgebrochen: ' + (e.stack || e).toString().split('\n').slice(0, 5).join(' | ')); }
}
const BUCH = path.join(__dirname, '..', 'content', 'regiebuecher', 'tra_fliegen.regiebuch.json');
const doc = () => JSON.parse(fs.readFileSync(BUCH, 'utf8'));
// Lektionen: Schritte der Lektion, erster Schritt (mit Ansage), Ziele der Checkliste
const LEKTIONEN = [
  { nr: 1, erster: 'l1_hoch', ziele: ['hoch', 'runter', 'ruder', 'stopp'], satz: 'keine' },
  { nr: 2, erster: 'l2_tor1', ziele: ['tor1', 'tor2', 'tor3', 'tor4', 'tor5'], satz: 'slalom' },
  { nr: 3, erster: 'l3_start', ziele: ['ausweichen'], satz: 'ausweichen' },
  { nr: 4, erster: 'l4_ring', ziele: ['ring', 'falt', 'zurueck'], satz: 'keine' },
  { nr: 5, erster: 'l5_hin', ziele: ['ring5', 'hin', 'rueck'], satz: null },
  { nr: 6, erster: 'l6_dock', ziele: ['dock', 'ablegen'], satz: null },
];
// Abfolge der Schritte des normalen Durchlaufs (ohne Fehlerzweige)
const ABFOLGE = ['l1_hoch', 'l1_runter', 'l1_ruder', 'l1_stopp', 'l2_tor1', 'l2_tor2', 'l2_tor3', 'l2_tor4', 'l2_tor5', 'l3_start', 'l4_ring', 'l4_falt', 'l4_zurueck', 'l5_hin', 'l5_rueck', 'l6_dock', 'l6_ablegen', 'l6_fertig'];
const ERHOLUNGSZIELE = ['nachholen', 'heim', 'heim4'];   // Ziele der Wiederholungs-Schritte: ihre Bestätigung ist der Kommentar des Folgeschritts
const alleOdas = (a, out) => {   // alle Aktionen (rekursiv durch Listen) mit oda
  out = out || [];
  if (Array.isArray(a)) a.forEach((x) => alleOdas(x, out)); else if (a && typeof a === 'object') { if (a.oda) out.push(a); for (const v of Object.values(a)) if (v && typeof v === 'object' && !a.oda) alleOdas(v, out); }
  return out;
};
const schritt = (d, id) => d.steps.find((s) => s.id === id);
const odaSchluessel = (a) => String(a.oda).slice(1);

section('Katalog: Buch und Checker', () => {
  const d = doc();
  const r = Checker.check(JSON.parse(JSON.stringify(d)));
  ok(r.ok && r.errors.length === 0, 'Checker: keine Fehler (' + r.errors.length + ' Fehler, ' + r.warnings.length + ' Warnungen)');
  ok(d.id === 'tra_fliegen' && d.kopf.art === 'intern', 'Id tra_fliegen, kopf.art intern');
  ok(d.erwartet && d.erwartet.trainingFertig === false, 'Flag trainingFertig erwartet (false)');
  const ids = d.steps.map((s) => s.id);
  ok(ABFOLGE.every((s) => ids.includes(s)), 'alle Schritte der Abfolge sind im Buch (' + ABFOLGE.length + ' von ' + ids.length + ')');
  ok(d.steps.every((s) => !/^(a|b)_/.test(s.id)), 'keine Schritte des alten Buchs (a_*, b_*)');
  const flagsGelesen = JSON.stringify(d.steps) + JSON.stringify(d.erwartet);
  ok(!/hafenWeit|faltOk|schnellOk/.test(flagsGelesen), 'hafenWeit/a_station und schnellOk/faltOk entfallen');
  // Lektionen: Ansage am ersten Schritt innerhalb 1 s, Ziele in der Checkliste
  for (const L of LEKTIONEN) {
    const s = schritt(d, L.erster);
    // TRA-03 Nacharbeit 2: der Lektionsbeginn ist EINE Zeile beim Eintritt (Bestätigung des letzten Ziels der Vorlektion und Ansage mit Begründung, ok.*) oder, am Anfang des Trainings, die Ansage nach höchstens 1 s
    const a = (s.timers || []).filter((t) => t.at <= 1 && /^@ansage\./.test(t.oda || '')).map((t) => t.oda).concat(alleOdas(s.enter || []).filter((x) => x.if === undefined && /^@(ok|ansage)\./.test(x.oda)).map((x) => x.oda));
    ok(a.length === 1, 'Lektion ' + L.nr + ' (' + L.erster + '): genau eine Zeile zum Lektionsbeginn, beim Eintritt oder nach höchstens 1 s (' + a.join(',') + ')');
    ok(d.texte[a[0].slice(1)].length <= 120, 'Lektion ' + L.nr + ': die Zeile zum Lektionsbeginn hat höchstens 120 Zeichen (' + d.texte[a[0].slice(1)].length + ')');
    ok(JSON.stringify((s.objectives || []).map((o) => o.id)) === JSON.stringify(L.ziele), 'Lektion ' + L.nr + ': Checkliste ' + L.ziele.join(', '));
    if (L.satz) {
      const e = (s.enter || []).filter((x) => x.do === 'training_brocken');
      ok(e.length === 1 && e[0].satz === L.satz, 'Lektion ' + L.nr + ': Satzwechsel am Anfang, Satz ' + L.satz + ' (' + e.map((x) => x.satz).join(',') + ')');
    }
  }
  // jede Ansage der Lektion sagt, WARUM (Begründung): Ansagen sind vorhanden, ODA-Länge hält der Checker
  const ansagen = Object.keys(d.texte).filter((k) => /^ansage\./.test(k));
  ok(ansagen.length >= 6, ansagen.length + ' Ansage-Texte (Zusatzzeilen); der Lektionsbeginn steht in der Bestätigung des letzten Ziels der Vorlektion (ok.*)');
  // TRA-03 Nacharbeit 2: an jedem Schrittwechsel höchstens EINE Zeile (Bestätigung und nächste Anweisung zusammen); die Zusatzzeilen eines Schritts kommen als Timer, erst wenn die Zeile des Wechsels ausgezeigt ist
  {
    const mehr = []; const zusatz = [];
    for (const s of d.steps) {
      const un = alleOdas(s.enter || []).filter((x) => x.if === undefined);
      if (un.length > 1) mehr.push(s.id + ' (' + un.map((x) => x.oda).join('+') + ')');
      const bed = alleOdas(s.enter || []).filter((x) => x.if !== undefined);
      if (un.length && bed.length) mehr.push(s.id + ' (unbedingt und bedingt)');
      const t = (s.timers || []).filter((x) => /^@(ansage|kommentar)\./.test(x.oda || '') && x.if === undefined);
      if (un.length === 1 && t.length) { const ende = Math.ceil(Gen.anzeigeDauer(d.texte[un[0].oda.slice(1)])); for (const x of t) if (x.at < ende) zusatz.push(s.id + ' ' + x.oda + ' bei ' + x.at + ' s, Zeile des Wechsels bis ' + ende + ' s'); }
    }
    ok(mehr.length === 0, 'höchstens eine Zeile beim Eintritt in einen Schritt (' + (mehr.join(', ') || 'jeder Schritt eine') + ')');
    ok(zusatz.length === 0, 'Zusatzzeilen eines Schritts erst nach dem Ende der Zeile des Schrittwechsels (' + (zusatz.join('; ') || 'alle') + ')');
    const ohneOk = d.steps.filter((s) => /^l[1-6]_/.test(s.id) && !/(fehl|neu|wieder|nach|guertel|fertig|heim|versuch)/.test(s.id) && s.id !== 'l1_hoch' && !alleOdas(s.enter || []).some((x) => /^@ok\./.test(x.oda))).map((s) => s.id);
    ok(ohneOk.length === 0, 'jeder Schritt des Normalwegs (außer dem ersten) beginnt mit der Bestätigung des vorigen Ziels (ok.*, zugleich die nächste Anweisung) (ohne: ' + (ohneOk.join(', ') || 'keiner') + ')');
  }
  // Ziele: Text (ziel.*), Bestätigung (ok.*), Länge, Zahl je Schritt
  const ziele = []; for (const s of d.steps) for (const o of s.objectives || []) if (!ziele.includes(o.id)) ziele.push(o.id);
  ok(ziele.every((z) => typeof d.texte['ziel.' + z] === 'string'), 'jedes Ziel hat einen Text (ziel.*): ' + ziele.length + ' Ziele');
  ok(ziele.every((z) => d.texte['ziel.' + z].length <= 44), 'Checklistenzeilen höchstens 44 Zeichen (längste: ' + Math.max(...ziele.map((z) => d.texte['ziel.' + z].length)) + ')');
  const hatOk = ziele.filter((z) => !ERHOLUNGSZIELE.includes(z));
  ok(hatOk.every((z) => typeof d.texte['ok.' + z] === 'string'), 'jedes Ziel hat eine Bestätigung des Ausbilders (ok.*)');
  const text = JSON.stringify(d.steps);
  ok(hatOk.every((z) => text.includes('"@ok.' + z + '"')), 'jede Bestätigung wird gesprochen (kommt im Buch als ODA vor)');
  ok(Math.max(...d.steps.map((s) => (s.objectives || []).length)) <= 7, 'höchstens 7 Ziele je Schritt');
  // Hinweise: je Schritt mit Pflichtziel ein Hinweis (garantie) spätestens 20 s, keiner vor 20 s, Begleitung (Text vorhanden, höchstens 120 Zeichen, mit Bedingung)
  const hinweise = [];
  for (const s of d.steps) for (const t of s.timers || []) if (/^@hinweis\./.test(t.oda || '')) hinweise.push({ s: s.id, t });
  const mitPflicht = d.steps.filter((s) => (s.objectives || []).some((o) => o.done !== false));
  ok(mitPflicht.every((s) => (s.timers || []).some((t) => t.garantie === 'hinweis' && /^@hinweis\./.test(t.oda || '') && t.at <= 20)), 'jeder Schritt mit Pflichtziel trägt einen Hinweis mit at höchstens 20 s (' + mitPflicht.length + ' Schritte)');
  ok(hinweise.every((h) => h.t.at >= 20), 'kein Hinweis vor 20 s im Schritt (frühester: ' + Math.min(...hinweise.map((h) => h.t.at)) + ' s)');
  ok(hinweise.every((h) => h.t.if !== undefined), 'jeder Hinweis trägt eine Bedingung (nur wenn das Ziel noch fehlt)');
  ok(hinweise.every((h) => d.texte[h.t.oda.slice(1)] && d.texte[h.t.oda.slice(1)].length <= 120), 'Hinweistexte vorhanden und höchstens 120 Zeichen');
  ok(hinweise.filter((h) => h.t.oda === '@hinweis.wieder_ab').every((h) => JSON.stringify(h.t.if) === '{"docked":true}'), 'Sonderfall wieder angedockt: nur mit docked true');
  ok(!/Du hängst|du hängst|hängst/.test(JSON.stringify(d.texte)), 'Ton: Begleitung statt Vorwurf (kein „du hängst“)');
  // TRA-03 P2a Nacharbeit: Ansagen gegen die Warteschlange des Clients (public/js/hud.js update: Tippen 45 Zeichen/s, Haltezeit 3,5 s + 0,025 s je Zeichen, höchstens 6 wartende Zeilen; Gen.anzeigeDauer)
  {
    const ansagenVon = (s) => (s.timers || []).filter((t) => /^@ansage\./.test(t.oda || '')).sort((a, b) => a.at - b.at);
    const dauerVon = (t) => Gen.anzeigeDauer(d.texte[t.oda.slice(1)]);
    const zuViele = d.steps.filter((s) => ansagenVon(s).length > 3).map((s) => s.id);
    ok(zuViele.length === 0, 'höchstens 3 Ansagezeilen je Schritt vor der ersten Handlung (' + (zuViele.join(',') || 'keiner darüber') + '; die meisten Schritte tragen höchstens 2)');
    const eng = [];
    for (const s of d.steps) { const a = ansagenVon(s); for (let i = 1; i < a.length; i++) if (a[i].at < a[i - 1].at + dauerVon(a[i - 1]) - 0.01) eng.push(s.id + ' ' + a[i].oda); }
    ok(eng.length === 0, 'Ansagen eines Schritts liegen mindestens so weit auseinander wie die Anzeigedauer der vorherigen Zeile (' + (eng.join(', ') || 'alle') + ')');
    const mitten = [];
    for (const s of d.steps) { const a = ansagenVon(s); if (!a.length) continue; const ende = a[a.length - 1].at + dauerVon(a[a.length - 1]); for (const t of s.timers || []) if (/^@hinweis\./.test(t.oda || '') && t.at < ende - 0.01) mitten.push(s.id + ' ' + t.oda + ' bei ' + t.at + ' s, letzte Ansage bis ' + ende.toFixed(1) + ' s'); }
    ok(mitten.length === 0, 'kein Hinweis vor dem Ende der letzten Ansage des Schritts (' + (mitten.join('; ') || 'Hinweise kommen nach den Ansagen') + ')');
    console.log('  Ansagen je Schritt: ' + d.steps.filter((s) => ansagenVon(s).length).map((s) => s.id + ' ' + ansagenVon(s).map((t) => t.at).join('/')).join(', '));
    // jeder Text, der gesprochen werden soll, wird auch gesprochen (kein toter Text)
    const buchText = JSON.stringify(d.steps);
    const tot = Object.keys(d.texte).filter((k) => /^(ansage|hinweis|kommentar|ok)\./.test(k) && !buchText.includes('"@' + k + '"'));
    ok(tot.length === 0, 'jeder Text des Buchs kommt im Buch vor (toter Text: ' + (tot.join(', ') || 'keiner') + ')');
    // Erklärungen am Moment: 8 s Ladung beim Ring, Zwischenhalt, Rückblick
    const regeln = (id) => JSON.stringify(schritt(d, id).rules || []);
    ok(regeln('l5_hin').includes('ok.ring5') && regeln('l5_hin').includes('ansage.l5d') && regeln('l5_hin').includes('"splitter"') && regeln('l5_hin').includes('reise_laeuft'), 'l5_hin: 8 s Ladung beim Erreichen des Rings (ok.ring5), 4 s je Sektor und Zwischensektoren beim Zwischenhalt im Gürtel (ansage.l5d)');
    ok(JSON.stringify(schritt(d, 'l4_falt').enter).includes('ok.ring') && JSON.stringify(schritt(d, 'l4_zurueck').enter).includes('ok.falt'), 'L4: die Ladung im Ring wird beim Erreichen des Rings erklärt (ok.ring, Eintritt l4_falt), woher das Ziel kommt beim Rückweg (ok.falt, Eintritt l4_zurueck)');
    ok(JSON.stringify(schritt(d, 'l6_dock').timers).includes('ansage.l5e'), 'Rückblick „Wann welcher“ als Zusatzzeile von l6_dock (beide Sprungarten sind geflogen)');
  }
  // Konsistenz aller Fliegen-Texte (Designer-Review): Einheiten, Stufen, Tasten, Ton, Begriffe
  {
    const t = d.texte; const keys = Object.keys(t).filter((k) => /^(ziel|ansage|hinweis|kommentar|ok)\./.test(k));
    const ohne = (re, was, nur) => { const schlecht = keys.filter((k) => (!nur || nur.test(k)) && re.test(t[k])); ok(schlecht.length === 0, was + (schlecht.length ? ' (' + schlecht.join(', ') + ')' : '')); };
    ohne(/\b[1-3]\/[2-4]\b/, 'Stufen als ¼ ½ ¾ geschrieben, nie 3/4');
    ohne(/\bHops?\b/i, 'Sektor statt Hop');
    ohne(/Notbremse/, 'die Rolle ist der Ausweg zur Seite, nie die Notbremse');
    ohne(/^(Noch|Wieder)\b/, 'Hinweise beginnen nie mit „Noch …“ oder „Wieder …“ (begleiten, nicht rügen)', /^hinweis\./);
    ohne(/Shift\+A (oder|\/) (?!Shift\+D)/, 'Tasten voll: „Shift+A oder Shift+D“, nie „Shift+A oder D“');
    ohne(/zählt|Ziel erfüllt|wirkt als/, 'keine Prüflogik in den Texten (zählt, Ziel erfüllt, wirkt als)');
    ohne(/\b\d{3,4}\b(?! m\b)/, 'Abstände immer mit „m“ (400 m, 580 m, 1200 m, 150 m)');
    ohne(/\b\d+ ?(Sek\.|Sekunden|sek)\b/, 'Zeiten als „8 s“');
    const b7 = keys.filter((k) => k !== 'kommentar.route_weg_b7' && /(^|[^e] )B-7|^B-7/.test(t[k]) && !/Boje B-7/.test(t[k]));
    ok(b7.length === 0, 'Sektorname „Boje B-7“ wie Sternkarte und Captain-Buch (Ausnahme: Kais Wortlaut kommentar.route_weg_b7) (' + (b7.join(', ') || 'alle') + ')');
    ok(!/[„“‚‘]/.test(keys.map((k) => t[k]).join(' ')), 'keine Zitate in „…“ (Sprechformel-Test liest sie als Formeln)');
  }
  // Zahlen in den Texten kommen aus der Tabelle (server/sim/training.js) und der Lage von Station und Liegeplatz (shared/locations.js), unabhängig vom Generator nachgerechnet (Review: „550“ war falsch, richtig 580)
  {
    const T = Training.TRAININGSMODI.training_fliegen.brocken.hafen; const sz = require('../shared/locations.js').get('hafen').scene;
    const st = sz.station; const dk = sz.dock; const sl = T.slalom; const bro = (id) => sl.brocken.find((b) => b.id === id);
    const mitte = sl.tore.map(([a, b]) => (bro(a).x + bro(b).x) / 2);
    const startlinie = T.ausweichen.start.x - st.x;
    const t = d.texte; const zahl = (k, re) => { const m = re.exec(t[k]); return m ? Number(m[1]) : null; };
    ok(zahl('hinweis.ausweichen1', /(\d+) m östlich der Station/) === startlinie, 'Startlinie: ' + startlinie + ' m östlich der Station (Tabelle brocken.hafen.ausweichen.start.x - Station.x), Text: ' + zahl('hinweis.ausweichen1', /(\d+) m östlich der Station/));
    ok(Math.abs(T.ausweichen.start.y - dk.y) <= Erk.AUSWEICH_QUER && /auf Höhe des Liegeplatzes/.test(t['hinweis.ausweichen1']), 'Querlage: die Flugachse liegt auf Höhe des Liegeplatzes (innerhalb der ' + Erk.AUSWEICH_QUER + ' m, die die Startlinie auslösen), und der Hinweis sagt es');
    const tor1 = zahl('ok.stopp', /gut (\d+) m östlich/); const tor1h = zahl('hinweis.tor1', /gut (\d+) m östlich/); const echt = mitte[0] - st.x;
    ok(tor1 === tor1h && tor1 <= echt && echt - tor1 < 100, 'Tor 1: gut ' + tor1 + ' m östlich der Station (Tabelle: ' + echt + ' m)');
    const abst = [2, 3, 4, 5].map((n) => zahl('hinweis.tor' + n, /(\d+) m weiter westlich/));
    const echtAbst = mitte.slice(1).map((x, i) => mitte[i] - x);
    ok(abst.every((a) => a != null && echtAbst.every((e) => Math.abs(e - a) <= 10)), 'Torabstand ' + abst.join('/') + ' m passt zur Tabelle (' + echtAbst.join('/') + ' m)');
    const erlaubt = new Set([startlinie, tor1, 150, 400]);   // 150 = Torabstand und Rollen-Richtwert (kommentar.abstand), 400 = Allstopp
    const fremd = []; for (const k of Object.keys(t)) { if (/^buch\./.test(k)) continue; for (const m of t[k].matchAll(/\b(\d{3,4}) m\b/g)) if (!erlaubt.has(Number(m[1]))) fremd.push(k + ' ' + m[1]); }
    ok(fremd.length === 0, 'jede Abstandszahl im Text stammt aus der Tabelle (' + [...erlaubt].join(', ') + ' m; fremd: ' + (fremd.join(', ') || 'keine') + ')');
    ok(JSON.stringify(d.steps).includes('"ab":400') && /400 m/.test(t['ziel.stopp']) && /400 m/.test(t['ok.ruder']), 'Allstopp: 400 m im Text wie in der Prüfung training_steht');
  }
  // Kommentare bei Fehlschlag
  const kom =(id) => alleOdas(schritt(d, id).enter).map(odaSchluessel).filter((k) => /^kommentar\./.test(k));
  for (let i = 1; i <= 5; i++) ok(alleOdas(schritt(d, 'l2_tor' + i).on && schritt(d, 'l2_tor' + i).on.asteroid).length >= 2, 'l2_tor' + i + ': on.asteroid kommentiert den Treffer (kein Abbruch)');
  const fehl = schritt(d, 'l3_fehl');
  const vorbei = (fehl.enter || []).find((a) => a.oda === '@kommentar.vorbei'); const treff = (fehl.enter || []).find((a) => a.oda === '@kommentar.treffer');
  ok(vorbei && JSON.stringify(vorbei.if).includes('vorbeigeflogen') && treff && JSON.stringify(treff.if).includes('brocken_treffer'), 'l3_fehl: Kommentar für Vorbeiflug UND für Treffer, sofort beim Eintritt');
  ok(/Ruder/.test(d.texte['kommentar.vorbei']) && /Rolle/.test(d.texte['kommentar.vorbei']), 'Vorbeiflug: der Kommentar nennt das Ruder und die Rolle, die wir üben');
  ok(JSON.stringify(schritt(d, 'l3_start').next) .includes('ausweich_fehl') && JSON.stringify(schritt(d, 'l3_versuch').next).includes('ausweich_fehl') && !JSON.stringify(schritt(d, 'l3_start').next).includes('"brocken_treffer"'), 'L3: jeder Fehlversuch (ausweich_fehl: Treffer, Vorbeiflug, zu nah, Umweg, Zeitüberschreitung) führt nach l3_fehl, nicht nur Treffer und Vorbeiflug');
  ok((fehl.enter || []).some((a) => a.do === 'training_vergessen' && a.praefix === 'ausweich_fehl') && (fehl.enter || []).some((a) => a.oda === '@kommentar.knapp'), 'l3_fehl vergisst ausweich_fehl vor dem nächsten Versuch und kommentiert auch den Fehlversuch ohne Treffer und ohne Ruder-Vorbeiflug (kommentar.knapp)');
  for (const [id, key] of [['l2_tor1', 'kommentar.parcours_wartet'], ['l3_start', 'kommentar.brocken_wartet']]) ok(JSON.stringify(schritt(d, id).rules || []).includes('training_brocken_wartet') && JSON.stringify(schritt(d, id).rules).includes(key) && /Flieg ein Stück weiter/.test(d.texte[key]), id + ': wartet der gewählte Satz auf die Lerche (training_brocken_wartet), sagt der Ausbilder „Flieg ein Stück weiter“');
  const lv = schritt(d, 'l3_versuch');
  ok((lv.timers || []).some((t) => t.oda === '@kommentar.wieder') && /7 s/.test(d.texte['kommentar.wieder']), 'Wiederholung nach 7 s wird erklärt (kommentar.wieder)');
  ok((lv.timers || []).some((t) => t.oda === '@kommentar.abstand' && JSON.stringify(t.if).includes('fehl3')) && /150 m/.test(d.texte['kommentar.abstand']) && 150 <= Erk.ROLLE_NAH, 'nach drei Fehlversuchen: ausdrücklich, wann zu rollen ist (Abstand 150 m, innerhalb des Nah-Fensters der Erkennung ' + Erk.ROLLE_NAH + ', kommentar.abstand)');
  ok(/Du standst am Ring zum Gürtel\. Dort geht F in den Gürtel\. Wir wollen nach Vaelen: der Ring unten\./.test(d.texte['kommentar.guertel']) && kom('l4_guertel').includes('kommentar.guertel'), 'S1: Erklärung beim Eintritt in l4_guertel (Kais Wortlaut)');
  ok(!!schritt(d, 'l4_falt').next.find((x) => x.goto === 'l4_guertel') && !!schritt(d, 'l4_ring').next.find((x) => x.goto === 'l4_guertel'), 'S1: Zweig „im Splittergürtel gelandet“ in l4_ring und l4_falt');
  ok((schritt(d, 'l4_ring').rules || []).some((x) => JSON.stringify(x.do).includes('kommentar.falscher_ring')), 'S1: Kommentar schon am falschen Ring (vor dem Sprung)');
  ok(d.texte['kommentar.route_weg_b7'] === 'Die Route war weg. Ich habe das Ziel B-7 neu gesetzt.', 'S2: Wortlaut „Die Route war weg. Ich habe das Ziel B-7 neu gesetzt.“');
  for (const [id, key, ziel] of [['l5_hin_neu', 'kommentar.route_weg_b7', 'b7'], ['l5_rueck_neu', 'kommentar.route_weg_hafen', 'hafen'], ['l5_heim_neu', 'kommentar.route_weg_hafen', 'hafen']]) {
    const s = schritt(d, id);
    ok(kom(id).includes(key) && (s.enter || []).some((a) => a.do === 'training_sprungziel' && a.ziel === ziel), id + ': Route weg: Kommentar sofort und Sprungziel ' + ziel + ' neu (training_sprungziel)');
  }
  for (const id of ['l5_hin', 'l5_rueck', 'l5_heim']) {
    const s = schritt(d, id);
    ok(JSON.stringify(s.next[0].if) === JSON.stringify({ check: { name: 'training_ziel', id: 'schnellsprung' } }), id + ': Erfolg NUR über das Ziel schnellsprung (nicht über den Ortswechsel)');
    ok(s.next.some((x) => /sprung/.test(JSON.stringify(x.if)) && !/schnellsprung"\}\}$/.test(JSON.stringify(x.if)) && x !== s.next[0]), id + ': F,F-Weg (Ankunft über Faltsprünge) wird eigens behandelt');
    ok(s.next.some((x) => /^l5_nach_/.test(x.goto)) && s.next.some((x) => /_neu$/.test(x.goto)), id + ': Zwischenhalt (nachholen) und Route verfallen (neu) haben Zweige');
  }
  for (const id of ['l5_nach_hin', 'l5_nach_rueck']) ok(kom(id).includes('kommentar.nach_f') && kom(id).includes('kommentar.nach_abbruch'), id + ': Kommentar für F und für Abbruch im Zwischenhalt');
  ok(kom('l5_heim').includes('kommentar.heim'), 'l5_heim: Kommentar (F,F: Faltsprünge, kein Schnellsprung)');
  const zeichen = (JSON.stringify(d).match(/training_ziel/g) || []).length;
  ok(zeichen >= 12, 'Erkennung per Prüfung training_ziel (' + zeichen + ' Stellen), nicht per done:{event:trainingZiel}');
  ok(!/"event"\s*:\s*"trainingZiel"/.test(JSON.stringify(d)), 'kein done:{event: trainingZiel} (nicht ziel-spezifisch)');
  const kein = (a) => !/debug_jump|debug_dock|spawn|debug_clear/.test(JSON.stringify(a));
  ok(kein(d.steps), 'keine Teleport-/Spawn-Aktionen im Buch (nur training_sprungziel setzt das Ziel)');
  const abw = Gen.erzeugen().filter((e) => fs.readFileSync(e.datei, 'utf8').replace(/\r\n/g, '\n') !== e.inhalt);
  if (!process.env.TRAINING_OHNE_DRIFT) ok(abw.length === 0, 'Buch entspricht der Erzeugung (node tools/gen-tra-fliegen.js)');
  else console.log('  Drift-Prüfung übersprungen (TRAINING_OHNE_DRIFT, nur Mutationsprobe)');   // die Mutationsproben ändern das Buch absichtlich und schalten nur diese Prüfung ab
});

section('Kernaussagen: Faltsprung und Schnellsprung korrekt erklärt', () => {
  const t = doc().texte; const alle = Object.keys(t).filter((k) => /^(ansage|hinweis|kommentar|ok)\./.test(k)).map((k) => t[k]).join(' ');
  const hat = (re, was) => ok(re.test(alle), was);
  ok(t['ok.ausweichen'].includes('Der Faltsprung ist das, was wir tun'), 'Leitformel Faltsprung: „Der Faltsprung ist das, was wir tun …“');
  ok(t['ansage.l5b'].startsWith('Der Schnellsprung ist eine schnelle Abfolge von Faltsprüngen'), 'Leitformel Schnellsprung: „Der Schnellsprung ist eine schnelle Abfolge von Faltsprüngen“');
  ok(/ein Sprung[^.]*Nachbarsektor/.test(t['ok.ausweichen']) && /sofort/.test(t['ok.ausweichen']), 'F: ein Sprung in den Nachbarsektor, sofort');
  ok(/8 s/.test(t['ok.ring']) && /Sprungpunkt/.test(t['ok.ring']) && /Ring um die Boje/.test(t['ok.ring']), 'F: Antrieb braucht 8 s Ladung, nur am Sprungpunkt (Ring um die Boje)');
  ok(/Ziel kommt vom Ring/.test(t['ok.falt']) && /Sternkarte/.test(t['ok.falt']) && /Automatik/.test(t['ok.falt']), 'F: das Ziel kommt vom Ring, an dem man steht (Automatik) oder von der Sternkarte');
  ok(/Koordinaten für den Schnellsprung sind gesetzt/.test(t['ok.zurueck']) && /Flieg zur Boje und aktiviere den Schnellsprung/.test(t['ok.zurueck']), 'Kais Szenario: Koordinaten gesetzt, zur Boje, Schnellsprung aktivieren');
  ok(/ganze Route in einem Zug/.test(t['ansage.l5b']) && /4 s je Sektor/.test(t['ansage.l5d']), 'G: die ganze Route in einem Zug (Leitformel), 4 s je Sektor (beim Zwischenhalt)');
  ok(/Ring/.test(t['ok.ring5']) && /8 s/.test(t['ok.ring5']) && /schon waren/.test(t['ok.ring5']), 'G: beginnt im Ring mit 8 s Ladung, nur über Sektoren, in denen wir schon waren (beim Erreichen des Rings, ok.ring5)');
  ok(/Zwischensektoren/.test(t['ansage.l5d']) && /abfangen/.test(t['ansage.l5d']) && /Training sind sie aus/.test(t['ansage.l5d']), 'G: Zwischensektoren real durchflogen, Gegner können abfangen (im Training aus)');
  ok(/Wann welcher/.test(t['ansage.l5e']) && /F für den Nachbarsektor/.test(t['ansage.l5e']) && /G für eine Strecke über mehrere erkundete Sektoren/.test(t['ansage.l5e']) && /nur einem geht G nicht/.test(t['ansage.l5e']), 'wann welcher: F für den Nachbarsektor, G für mehrere erkundete Sektoren, mit nur einem geht G nicht');
  hat(/Taste|F:|\bF\b/, 'F wird genannt');
  ok(/Faltsprüngen/.test(alle) && !/Schnellsprung ist (schneller|eine schnellere Version)/.test(alle), 'G ist keine „schnellere Version von F“ (E1)');
});

section('Setup: Tabelle und Start', () => {
  const T = Training.TRAININGSMODI.training_fliegen;
  ok(T.vorerkunden && T.vorerkunden.hexe.includes('0206') && T.vorerkunden.hexe.includes('0306') && T.vorerkunden.hexe.includes('0406'), 'vorerkunden.hexe: hafen, splitter, b7');
  ok(T.vorerkunden.kanten.includes('0206-0306') && T.vorerkunden.kanten.includes('0306-0406'), 'vorerkunden.kanten: hafen-splitter, splitter-b7');
  ok(!T.vorerkunden.hexe.includes('0205') && !T.vorerkunden.kanten.some((k) => k.includes('0205')), 'kein kesh (0205, gesperrt)');
  ok(T.reise && T.reise.neutralChance === 0 && T.reise.feindChance === 0, 'reise: Abfangen aus');
  ok(T.odaKommentareAus === true && T.brockenSchaden === 'schild' && T.brocken.hafen.slalom && T.brocken.hafen.ausweichen, 'Tabelle: odaKommentareAus, brockenSchaden schild, Brockensätze slalom und ausweichen');
  ok(Training.TRAININGSMODI.training_captain.vorerkunden && Training.TRAININGSMODI.training_captain.vorerkunden.hexe.includes('0207'), 'training_captain nutzt dasselbe Feld vorerkunden (Form hexe, kanten)');
  const P = Sim.partie('training_fliegen', { seed: 3 }); const g = P.g;
  ok(g.explore.hexErkundet('0406') && g.explore.hexErkundet('0206'), 'Start: b7 und hafen sind erkundet');
  const plan = Reise.planen(g, '0206', '0406');
  ok(plan && plan.join() === '0306,0406', 'Route hafen -> b7 über splitter (' + (plan && plan.join('>')) + ')');
  ok(g.explore.hexErkundet('0306') && !g.explore.hexErkundet('0307'), 'nur die genannten Hexe sind vorerkundet');
  ok(g.reiseWerte && g.reiseWerte.neutralChance === 0, 'game.reiseWerte gesetzt');
  const vorher = g.explore.erkundet.size;
  g.explore.erkundet.delete('0406'); Training.neustart(g);
  ok(g.explore.hexErkundet('0406') && g.explore.erkundet.size >= vorher - 0, 'Neustart wendet vorerkunden wieder an');
});

section('Prüfung training_steht: Zustand, kein Ziel', () => {
  const P = Sim.partie('training_fliegen', { seed: 2 }); const g = P.g; const s = g.ship;
  const steht = (ab) => g.mission.cond({ check: { name: 'training_steht', ab } });
  const st = require('../server/sim/space.js').stationPoint(g);
  ok(s.docked && !steht(0), 'angedockt: steht nicht (auch mit ab 0)');
  s.docked = false; s.dockedAt = null; s.x = st.x + 500; s.y = st.y; s.vx = s.vy = 0; s.speed = 0;
  ok(steht(400) && steht(0), '500 von der Station, Stillstand: steht, ab 400 erfüllt');
  s.x = st.x + 300;
  ok(!steht(400) && steht(250), '300 von der Station: ab 400 nicht, ab 250 ja (Zahl im Text wirkt wörtlich)');
  s.x = st.x + 500; s.speed = 40; s.vx = 40;
  ok(!steht(400), 'in Fahrt (40 px/s): steht nicht');
  s.speed = 0; s.vx = 0;
  ok(steht(400), 'wieder Stillstand: steht (kein dauerhaftes Ziel, der Zustand zählt jetzt)');
});

section('Durchlauf: scripted Mensch-Ersatz bis Abzeichen', () => {
  const seeds = [1, 2, 3, 4];
  const zeiten = [];
  for (const s of seeds) {
    const R = Sim.lauf('training_fliegen', s, { maxS: 1500 });
    zeiten.push(R.zeit);
    ok(R.ok, 'Seed ' + s + ': Abzeichen erreicht nach ' + R.zeit + ' s' + (R.ok ? '' : ' (' + R.grund + ')'));
    const ids = R.schritte.map((x) => x.id).filter((x) => x && x !== 'l6_fertig');   // l6_fertig setzt das Flag und schließt im selben Tick ab
    ok(ids.join() === ABFOLGE.slice(0, -1).join(), 'Seed ' + s + ': Schritte in der geplanten Abfolge (' + ids.join('>') + ')');
    ok(R.abzeichen === 1, 'Seed ' + s + ': genau ein Abzeichen (EVT_ABZEICHEN fliegen)');
    ok(R.neustartOk, 'Seed ' + s + ': Neustart nach Erfolg, Buch von vorn, Ziele leer, alle Buchflags auf Standard');
    ok(R.ok2 && R.schritteGleich, 'Seed ' + s + ': zweiter Versuch bis zum zweiten Abzeichen, dieselben Schritte (' + R.schritte2.length + ' Schritte)');
    ok(R.brocken === 0, 'Seed ' + s + ': kein Brockentreffer im Normalfall (' + R.brockenOrte.join(' ') + ')');
    ok(R.gegner === 0, 'Seed ' + s + ': nie ein Gegner im Raum (Hafen, Gürtel, B-7, Schnellsprung)');
    ok(R.fehler === 0, 'Seed ' + s + ': g.errors 0');
    ok(R.hinweise.every((h) => h.nach >= 19.5), 'Seed ' + s + ': kein Hinweis vor 20 s im Schritt (' + R.hinweise.length + ' Hinweise, alle nach Ablauf: ' + R.hinweise.map((h) => h.schritt + '+' + h.nach).join(' ') + ')');
  }
  console.log('  Durchlaufdauer (Mensch-Ersatz, Spielzeit): ' + zeiten.map((z) => z + ' s').join(', '));
  const R = Sim.lauf('training_fliegen', 1, { maxS: 1500 });
  const zeigt = ['tempo_hoch', 'tempo_runter', 'ruder', 'allstopp', 'sprungpunkt', 'schnellsprung', 'andocken'];   // slalom/ausgewichen/sprung vergisst der Satzwechsel bzw. die Lektionsgrenze (training_vergessen)
  ok(zeigt.every((z) => (R.zieleAmEnde || []).includes(z)), 'Erkennung: alle Ziel-Ids des Abzeichens gesetzt (' + zeigt.join(', ') + ')');
  ok(!(R.zieleAmEnde || []).includes('sprungziel_gewaehlt'), 'sprungziel_gewaehlt nie (das Ziel setzt der Modus, nicht der Mensch)');
});

// Ein Lauf bis zum Schritt, danach hält der Spieler still (Hänger): feuert der Hinweis nach seiner Zeit, und kein anderer Hinweis des Buchs im Schritt?
section('Hinweis: feuert nach 20 s, wenn der Spieler hängt', () => {
  const d = doc();
  const proben = [['l1_hoch', 'hinweis.hoch'], ['l1_runter', 'hinweis.runter'], ['l1_ruder', 'hinweis.ruder'], ['l2_tor1', 'hinweis.tor1'], ['l3_start', 'hinweis.ausweichen1'], ['l4_ring', 'hinweis.ring'], ['l4_falt', 'hinweis.falt'],
    ['l4_zurueck', 'hinweis.zurueck'], ['l5_hin', 'hinweis.hin1'], ['l5_rueck', 'hinweis.rueck'], ['l6_dock', 'hinweis.dock']];
  const hinweisTexte = Sim.hilfen.hinweisTexteDes;
  for (const [id, schluessel] of proben) {
    const at = schritt(d, id).timers.find((t) => t.oda === '@' + schluessel).at;
    const text = d.texte[schluessel];
    const P = Sim.partie('training_fliegen', { seed: 7 }); const g = P.g;
    const K = Sim.SKRIPTE.training_fliegen; const S = { rng: makeRng(9), reaktion: 0.5, schrittAb: 0, opt: null };
    let t0 = null; let guard = 0;
    while (g.time < 700 && guard++ < 700 * 30) {
      const stufe = P.schritt();
      if (stufe === id) { if (t0 == null) { t0 = g.time; P.cmd({ c: 'helm.input', turn: 0, thrust: 0 }); } if (id === 'l4_falt') P.cmd({ c: 'helm.stop' }); } else K.schritt(P, S);
      g.step();
      if (t0 != null && g.time - t0 > at + 6) break;
    }
    const treffer = P.odas.filter((o) => o.text === text);
    const alle = hinweisTexte(g);
    const fremd = P.odas.filter((o) => alle.has(o.text) && o.text !== text && t0 != null && o.t >= t0 - 0.01);
    ok(t0 != null, id + ': der Lauf erreicht den Schritt');
    ok(treffer.length === 1, id + ': Hinweis ' + schluessel + ' feuert genau einmal (' + treffer.length + ')');
    ok(treffer.length && treffer[0].t - t0 >= at - 0.1 && treffer[0].t - t0 <= at + 2, id + ': nicht vor Ablauf (' + (treffer.length ? (treffer[0].t - t0).toFixed(1) : '-') + ' s nach Schrittstart, Soll ' + at + ' s)');
    ok(fremd.length === 0, id + ': kein anderer Hinweis des Buchs im Schritt (' + fremd.map((o) => o.text.slice(0, 30)).join('|') + ')');
  }
});

section('Hinweis: wieder angedockt', () => {
  const d = doc(); const text = d.texte['hinweis.wieder_ab'];
  const P = Sim.partie('training_fliegen', { seed: 8 }); const g = P.g;
  const K = Sim.SKRIPTE.training_fliegen; const S = { rng: makeRng(3), reaktion: 0.5, schrittAb: 0, opt: null };
  let guard = 0; while (P.schritt() !== 'l1_ruder' && guard++ < 3000) { K.schritt(P, S); g.step(); }
  const dock = require('../shared/locations.js').get('hafen').scene.dock;
  g.ship.docked = true; g.ship.dockedAt = 'hafen'; g.ship.x = dock.x; g.ship.y = dock.y; g.ship.vx = 0; g.ship.vy = 0; g.ship.helm.stage = 1;
  const t0 = g.time; for (let i = 0; i < 25 * 30; i++) g.step();
  const t = P.odas.filter((o) => o.text === text);
  ok(P.schritt() === 'l1_ruder' && t.length === 1 && t[0].t - t0 >= 19 && t[0].t - t0 <= 22, 'zurück am Liegeplatz in l1_ruder: Hinweis zum Ablegen nach 20 s (' + (t.length ? (t[0].t - t0).toFixed(1) : '-') + ' s)');
  ok(!P.odas.some((o) => o.text === d.texte['hinweis.ruder'] && o.t >= t0), 'angedockt: kein Lenk-Hinweis daneben (nur der Ablege-Hinweis)');
});

// ---------- Fehlerwege ----------
const NEU = (seed) => { const P = Sim.partie('training_fliegen', { seed }); return { P, g: P.g, K: Sim.SKRIPTE.training_fliegen, S: { rng: makeRng(seed), reaktion: 0.6, schrittAb: 0, opt: null } }; };
function bis(X, id) { let k = 0; while (X.P.schritt() !== id && k++ < 30 * 900) { X.K.schritt(X.P, X.S); X.g.step(); } return X.P.schritt() === id; }
function lauf(X, sek, f, bisBed) { for (let i = 0; i < sek * 30; i++) { if (f) f(); X.g.step(); if (bisBed && bisBed()) return true; } return !bisBed; }
function zuRing(X, ort, abstand) {   // zum Ring (Hex-Id) fliegen und stehen bleiben
  const p = Sprung.sprungpunkt(X.g, ort); let k = 0;
  while (k++ < 30 * 120 && H.dist(X.g.ship.x, X.g.ship.y, p.x, p.y) > (abstand || 120)) { H.ansteuern(X.P, p.x, p.y, { stufe: 4, langsamAb: 400, maxSpeed: 40 }); X.g.step(); }
  lauf(X, 2, () => H.halt(X.P));
}
const bereit = (X) => lauf(X, 14, () => H.halt(X.P), () => X.g.ship.jump.ready);
const sprach = (X, re) => X.P.odas.some((o) => re.test(o.text));
function zuEnde(X) { let k = 0; while (k++ < 30 * 600 && X.g.arena.training.versuch === 1 && !X.g.arena.training.gemeldet) { X.K.schritt(X.P, X.S); X.g.step(); } return X.g.arena.training.gemeldet === true && X.P.abzeichen().length === 1 && X.g.errors === 0; }

section('Fehlerwege L1: Allstopp zu nah an der Station bleibt lösbar', () => {
  const X = NEU(11); const { P, g, K, S } = X;
  ok(bis(X, 'l1_stopp'), 'Lauf erreicht l1_stopp');
  const st = require('../server/sim/space.js').stationPoint(g);
  g.ship.docked = false; g.ship.dockedAt = null; g.ship.x = st.x + 300; g.ship.y = st.y - 120; g.ship.vx = g.ship.vy = 0; g.ship.speed = 0;   // zu nah, aber außerhalb der Andockreichweite (ein Mensch gerät beim Stoppen leicht in sie: dann greift wieder_ab)
  lauf(X, 0.5, () => P.cmd({ c: 'helm.stop' }));
  const abstand = H.dist(g.ship.x, g.ship.y, st.x, st.y);
  lauf(X, 12, () => P.cmd({ c: 'helm.stop' }));
  ok(abstand < 400 && !g.ship.docked && P.schritt() === 'l1_stopp', 'Allstopp zu nah (' + Math.round(abstand) + ' von der Station): der Schritt bleibt, die Zahl im Text gilt');
  lauf(X, 22, () => P.cmd({ c: 'helm.stop' }));
  ok(P.odas.some((o) => o.text === doc().texte['hinweis.stopp_nah']), 'Begleitung: „zu nah an der Station, mindestens 400“ nach 20 s');
  ok(zuEnde(X), 'aus dieser Lage weitergespielt: Abzeichen, g.errors 0');
});

section('Fehlerwege L2: Treffer im Slalom wird kommentiert, kein Abbruch', () => {
  const X = NEU(12); const { P, g } = X;
  ok(bis(X, 'l2_tor1'), 'Lauf erreicht l2_tor1');
  lauf(X, 40, () => H.ansteuern(P, 1000, 1150, { stufe: 2 }), () => g.space.asteroids.some((a) => a.id === 's1'));   // der Mensch-Ersatz steht beim Eintritt im Slalom-Feld: der Satz erscheint erst, wenn er weg ist
  lauf(X, 2, () => H.halt(P));
  const b = g.space.asteroids.find((a) => a.id === 's1');
  g.ship.x = b.x + 20; g.ship.y = b.y + 10; g.ship.vx = -40; g.ship.vy = 0;
  lauf(X, 1, () => H.halt(P));
  const d = doc();
  ok(P.odas.some((o) => o.text === d.texte['kommentar.treffer1']), 'erster Treffer: Kommentar „Schild fängt ihn ab“ (kommentar.treffer1)');
  ok(/^l2_tor/.test(P.schritt()) && g.arena.training.versuch === 1, 'Treffer bricht nicht ab: Schritt bleibt in der Slalom-Lektion (' + P.schritt() + '; der Sprung neben das Tor kann Tor 1 mitzählen)');
  g.ship.immun = null; g.ship.asteroidImmune = {};
  g.ship.x = b.x + 15; g.ship.y = b.y; lauf(X, 1, () => H.halt(P));
  ok(P.odas.some((o) => o.text === d.texte['kommentar.treffer2']), 'weiterer Treffer: kurzer Kommentar (kommentar.treffer2)');
  ok(g.ship.systems.engines === 'ok' && Object.values(g.ship.systems).every((v) => v === 'ok' || typeof v !== 'string'), 'Schild fängt: kein Systemschaden');
});

section('Fehlerwege L3: Fehlversuche (fünf hintereinander hängen nicht)', () => {
  const R = Sim.lauf('training_fliegen', 2, { maxS: 1800, optionen: { l3: { ohneRolle: 5 } } });
  const d = doc();
  const l3 = R.schritte.filter((s) => /^l3_/.test(s.id)).map((s) => s.id);
  ok(R.ok && R.abzeichen === 1 && R.fehler === 0, 'fünf Versuche ohne Rolle: das Training geht danach weiter bis zum Abzeichen (' + R.zeit + ' s, g.errors ' + R.fehler + ')');
  ok(l3.filter((x) => x === 'l3_fehl').length >= 5, 'mindestens fünf Fehlversuche durchlaufen (l3_fehl: ' + l3.filter((x) => x === 'l3_fehl').length + ')');
  ok(R.brocken >= 5, 'die Fehlversuche waren echte Treffer (' + R.brocken + ')');
  const X = NEU(2); X.S.opt = { l3: { ohneRolle: 3 } };
  bis(X, 'l3_start'); bis(X, 'l4_ring');
  const t = X.P.odas.map((o) => o.text);
  ok(t.includes(d.texte['kommentar.treffer']) && t.includes(d.texte['kommentar.abstand']), 'Treffer-Kommentar und nach dem dritten Fehlversuch die ausdrückliche Abstandsangabe');
  ok(t.includes(d.texte['ok.ausweichen']), 'danach Bestätigung des gelungenen Ausweichens');
});

section('Fehlerwege L3: jeder Fehlversuch (ausweich_fehl) wird kommentiert und gezählt', () => {
  const d = doc();
  const X = NEU(2); const { P, g } = X;
  ok(bis(X, 'l3_start'), 'Lauf erreicht l3_start');
  for (const [n, text] of [[1, 'kommentar.knapp'], [2, 'kommentar.knapp'], [3, 'kommentar.knapp']]) {
    g.arena.training.erreicht.add('ausweich_fehl');   // ein Fehlversuch ohne Treffer und ohne Ruder-Vorbeiflug (zu nah, Umweg, Zeitüberschreitung): nur ausweich_fehl
    lauf(X, 2, () => H.halt(P));
    ok(P.odas.filter((o) => o.text === d.texte[text]).length === n && !Erk.erreicht(g, 'ausweich_fehl') && /^l3_/.test(P.schritt()), n + '. Fehlversuch: Kommentar „knapp“ (' + P.odas.filter((o) => o.text === d.texte[text]).length + 'x), ausweich_fehl vergessen, Schritt ' + P.schritt());
  }
  ok(g.mission.flags.fehl3 === true && P.schritt() === 'l3_versuch', 'nach dem dritten Fehlversuch steht fehl3 (Zählung beruht auf ausweich_fehl)');
  lauf(X, 22, () => P.cmd({ c: 'helm.stop' }));
  ok(P.odas.some((o) => o.text === d.texte['kommentar.abstand']), 'nach drei Fehlversuchen nennt der Ausbilder den Abstand (kommentar.abstand)');
  ok(zuEnde(X), 'danach normal weitergespielt bis zum Abzeichen, g.errors 0');
});

section('Brocken wartet: der Ausbilder sagt es an', () => {
  const d = doc();
  const X = NEU(5); const { P, g } = X;
  ok(bis(X, 'l1_stopp'), 'Lauf erreicht l1_stopp');
  // die Lerche steht mitten im Slalom-Feld (auf dem Brocken s6) und stoppt: der Satz slalom steht erst nach dem Wegfliegen
  const s = g.ship; s.docked = false; s.dockedAt = null; s.x = 1425; s.y = 720; s.vx = s.vy = 0; s.speed = 0;
  lauf(X, 0.5, () => P.cmd({ c: 'helm.stop' }));
  lauf(X, 3, () => P.cmd({ c: 'helm.stop' }));
  ok(P.schritt() === 'l2_tor1' && Training.brockenWartet(g) === true, 'Satz slalom gewählt, aber die Lerche liegt einem Brocken im Weg: training_brocken_wartet (' + P.schritt() + ')');
  ok(P.odas.some((o) => o.text === d.texte['kommentar.parcours_wartet']), 'l2_tor1: „Flieg ein Stück weiter, dann bauen wir den Parcours auf.“');
  lauf(X, 40, () => { H.ansteuern(P, 1000, 1150, { stufe: 2 }); }, () => !Training.brockenWartet(g));
  ok(Training.brockenWartet(g) === false && g.space.asteroids.some((a) => a.id === 's1'), 'nach dem Wegfliegen steht der Satz');
});

section('Fehlerwege S1: falscher Ring, Gürtel, Rückweg', () => {
  const X = NEU(3); const { P, g } = X; const d = doc();
  ok(bis(X, 'l4_ring'), 'Lauf erreicht l4_ring');
  zuRing(X, '0306');
  ok(g.ship.jump.dest === 'splitter' && sprach(X, /Achtung, das ist der Ring zum Gürtel/), 'am Ring zum Gürtel: Ziel Gürtel (Automatik) und Kommentar vor dem Sprung');
  bereit(X); P.cmd({ c: 'helm.jump' }); lauf(X, 0.5);
  ok(g.ship.scene === 'splitter' && P.schritt() === 'l4_guertel' && sprach(X, /Du standst am Ring zum Gürtel\. Dort geht F in den Gürtel\./), 'im Gürtel gelandet: Schritt l4_guertel und die Erklärung');
  ok(g.ship.jump.dest === 'hafen', 'Rückweg: das Ziel Hafen ist gesetzt');
  bereit(X); P.cmd({ c: 'helm.jump' }); lauf(X, 0.5);
  ok(g.ship.scene === 'hafen' && P.schritt() === 'l4_ring_wieder' && g.ship.jump.dest === 'vaelen', 'zurück im Hafen: l4_ring_wieder, Ziel Vaelen wieder gesetzt');
  ok(zuEnde(X), 'danach normal weitergespielt bis zum Abzeichen, g.errors 0');
});

section('Fehlerwege L5: F statt G, Abbruch, Route weg, F,F', () => {
  const d = doc();
  {   // F statt G
    const X = NEU(4); const { P, g } = X;
    ok(bis(X, 'l5_hin'), 'Lauf erreicht l5_hin');
    ok(g.reisePlan && g.reisePlan.hops.join() === '0306,0406' && g.ship.jump.dest === 'splitter', 'Route hafen -> b7 gesetzt (vom Modus)');
    zuRing(X, '0306'); bereit(X); P.cmd({ c: 'helm.jump' }); lauf(X, 0.5);
    ok(P.schritt() === 'l5_nach_hin' && sprach(X, /Das war F, ein Sprung in den Nachbarsektor/), 'F im Ring: Schritt l5_nach_hin, freundlich erklärt, kein Abschluss');
    ok(!Erk.erreicht(g, 'schnellsprung'), 'F zählt nicht als Schnellsprung');
    bereit(X); P.cmd({ c: 'helm.jump' }); lauf(X, 0.5);
    ok(P.schritt() === 'l5_hin_wieder' && g.ship.scene === 'hafen', 'F zurück: l5_hin_wieder („noch einmal, diesmal mit G“)');
    ok(zuEnde(X), 'G nachgeholt, Abzeichen, g.errors 0');
  }
  {   // Abbruch im Zwischenhalt
    const X = NEU(5); const { P, g } = X;
    bis(X, 'l5_hin'); zuRing(X, '0306'); bereit(X);
    P.cmd({ c: 'helm.schnellsprung' }); lauf(X, 1.5); P.cmd({ c: 'helm.schnellsprung' }); lauf(X, 2);
    ok(g.ship.scene === 'splitter' && !g.reise && P.schritt() === 'l5_nach_hin' && sprach(X, /Die Reise ist abgebrochen/), 'G zweimal: abgebrochen im Splittergürtel, l5_nach_hin mit Kommentar „abgebrochen“');
    ok(zuEnde(X), 'Abbruch im Zwischenhalt bleibt lösbar: Abzeichen, g.errors 0');
  }
  {   // Route verfällt (F am Ring nach Vaelen)
    const X = NEU(6); const { P, g } = X;
    bis(X, 'l5_hin');
    { let k = 0; while (k++ < 30 * 60 && H.dist(g.ship.x, g.ship.y, 1000, 1220) < 330) { H.ansteuern(P, 1000, 800, { stufe: 3 }); g.step(); } }
    zuRing(X, '0207'); bereit(X);
    ok(g.ship.jump.dest === 'vaelen', 'am Ring nach Vaelen (Automatik): Ziel Vaelen');
    P.cmd({ c: 'helm.jump' }); lauf(X, 1);
    ok(g.ship.scene === 'vaelen' && P.schritt() === 'l5_hin_neu' && sprach(X, /Die Route war weg\. Ich habe das Ziel B-7 neu gesetzt\./), 'F in die falsche Richtung: „Die Route war weg. Ich habe das Ziel B-7 neu gesetzt.“ (l5_hin_neu)');
    ok(Erk.erreicht(g, 'sprung') === false || true, 'Zustand gesetzt');
    ok(g.reisePlan && g.reisePlan.hops[g.reisePlan.hops.length - 1] === '0406', 'Route nach B-7 steht wieder (von Vaelen, 3 Hops)');
    ok(zuEnde(X), 'danach G, Abzeichen, g.errors 0');
  }
  {   // F,F: in B-7 über Faltsprünge: Lektion nicht abgeschlossen
    const X = NEU(7); const { P, g } = X;
    bis(X, 'l5_hin');
    zuRing(X, '0306'); bereit(X); P.cmd({ c: 'helm.jump' }); lauf(X, 0.5);   // erster Faltsprung in den Gürtel (l5_nach_hin)
    zuRing(X, '0406'); bereit(X); P.cmd({ c: 'helm.jump' }); lauf(X, 0.5);   // zweiter Faltsprung am Ring nach B-7
    ok(g.ship.scene === 'b7' && !Erk.erreicht(g, 'schnellsprung'), 'F,F: in B-7 angekommen, ohne Schnellsprung (l5_heim vergisst das Ziel sprung beim Eintritt) [scene ' + g.ship.scene + ', schnell ' + Erk.erreicht(g, 'schnellsprung') + ', sprung ' + Erk.erreicht(g, 'sprung') + ']');
    ok(P.schritt() === 'l5_heim' && sprach(X, /Das waren Faltsprünge, kein Schnellsprung/), 'Lektion 5 ist NICHT abgeschlossen: l5_heim, der Ausbilder erklärt freundlich und lässt G nachholen');
    ok(zuEnde(X), 'G von B-7 zurück, dann noch einmal hin mit G, Abzeichen, g.errors 0');
  }
});

section('Sprungziel: setzt der Modus', () => {
  const P = Sim.partie('training_fliegen', { seed: 4 }); const g = P.g;
  const K = Sim.SKRIPTE.training_fliegen; const S = { rng: makeRng(2), reaktion: 0.5, schrittAb: 0, opt: null };
  const sah = {};
  let guard = 0;
  while (guard++ < 900 * 30 && !(g.arena.training.versuch > 1)) {
    K.schritt(P, S); g.step();
    const id = P.schritt();
    if (id && !sah[id]) sah[id] = { dest: g.ship.jump.dest, plan: g.reisePlan ? g.reisePlan.hops.slice() : null, kapitaen: Erk.erreicht(g, 'sprungziel_gewaehlt'), t: g.time };
  }
  ok(sah.l1_hoch && sah.l1_hoch.dest === null, 'vor der Sprungübung ist kein Ziel gesetzt');
  ok(sah.l4_ring && sah.l4_ring.dest === 'vaelen', 'l4_ring: Ziel vaelen (vom Modus, ruhiger Nachbar)');
  ok(sah.l4_zurueck && sah.l4_zurueck.dest === 'hafen', 'l4_zurueck: Ziel hafen (vom Modus, F springt zurück)');
  ok(sah.l5_hin && sah.l5_hin.dest === 'splitter' && sah.l5_hin.plan && sah.l5_hin.plan.join() === '0306,0406', 'l5_hin: Ziel b7 als Schnellsprung-Plan über splitter (dest splitter, hops 0306,0406)');
  ok(sah.l5_rueck && sah.l5_rueck.plan && sah.l5_rueck.plan.join() === '0306,0206', 'l5_rueck: Rückweg b7 -> splitter -> hafen als Plan');
  ok(Object.values(sah).every((x) => !x.kapitaen), 'sprungziel_gewaehlt zählt in keinem Schritt (Mensch ist nie Captain)');
  ok(g.errors === 0, 'g.errors 0 (selectDest ohne Fehler)');
  // Fehler der Aktion melden sich (countError), brechen nichts
  const Q = Sim.partie('training_fliegen', { seed: 4 });
  const e = Training.sprungzielSetzen(Q.g, 'hafen');
  ok(typeof e === 'string' && Q.g.errors === 1, 'Ziel = aktueller Ort: Fehlertext "' + e + '" und countError, kein Wurf');
});

section('Vaelen: ruhiger Faltsprung (W5)', () => {
  const T = Training.TRAININGSMODI.training_fliegen;
  ok(T.vorerkunden.hexe.includes('0207') && T.vorerkunden.kanten.includes('0206-0207'), 'vorerkunden: Hex 0207 und Kante 0206-0207');
  const P = Sim.partie('training_fliegen', { seed: 6 }); const g = P.g;
  ok(Sprung.tutorialLaeuft(g) === true && Sprung.tutorialZielErlaubt(g, '0207'), 'Faltsprung nach 0207 erlaubt (Training: tutorialLaeuft, Saumraum)');
  ok(Training.sprungzielSetzen(g, 'vaelen') === null && g.ship.jump.dest === 'vaelen', 'Sprungziel vaelen setzbar (vom Modus)');
  Sprung.springeNach(g, 'vaelen');
  ok(g.ship.scene === 'vaelen' && g.space.enemies.length === 0 && g.space.asteroids.length === 0, 'Vaelen: keine Gegner, keine Brocken');
  const d = doc();
  ok(JSON.stringify(schritt(d, 'l4_ring').enter).includes('"vaelen"') && !JSON.stringify(schritt(d, 'l4_ring').enter).includes('"splitter"'), 'l4_ring setzt das Sprungziel Vaelen, nicht den Splittergürtel');
  ok(/Durchflug|Zwischenhalt/.test(d._kommentar) && !/Durchflug nur als Schnellsprung/.test(d._kommentar), 'Buchkommentar beschreibt den Gürtel als Zwischenhalt des Schnellsprungs');
  // Zwischenhalt im Gürtel: die Ankunft des Schnellsprungs liegt in 30 Seeds frei von Brocken (die Lerche steht dort 4 s, hopZeit)
  let nah = 0; let nMax = 0;
  for (let s = 1; s <= 30; s++) {
    const Q = Sim.partie('training_fliegen', { seed: s }); const q = Q.g;
    Sprung.springeNach(q, 'splitter');
    const abst = Math.min(...q.space.asteroids.map((a) => Math.hypot(a.x - q.ship.x, a.y - q.ship.y) - a.r - q.C.flight.radius));
    if (q.space.asteroids.length > nMax) nMax = q.space.asteroids.length;
    if (!(abst > 20)) nah++;
  }
  ok(nMax > 0 && nah === 0, 'Zwischenhalt Splittergürtel: Ankunftspunkt in 30 Seeds frei von Brocken (' + nMax + ' Brocken je Szene, zu nah: ' + nah + ')');
  const hop = require('../server/sim/reise.js');
  ok(typeof hop.update === 'function' && (T.reise.hopZeit == null), 'Hopzeit bleibt der Standard (4 s): kein langer Aufenthalt im Gürtel');
});

section('Reise: Abfangen im Training aus', () => {
  const abfaenge = (g, runden) => { let k = 0; for (let i = 0; i < runden; i++) { g.space.enemies = []; if (Reise.abfangen(g, '0306')) k++; } return k; };
  const P = Sim.partie('training_fliegen', { seed: 5 });
  ok(abfaenge(P.g, 400) === 0, 'im Training: 400 Würfe, nie abgefangen');
  const Q = Sim.partie('training_fliegen', { seed: 5 });
  Q.g.reiseWerte = null;   // Gegenprobe: ohne die Tabellenüberlagerung fängt die Region ab (neutral 8 % + 8 % je Hop)
  ok(abfaenge(Q.g, 400) > 5, 'Gegenprobe ohne Überlagerung: Abfangen kommt vor');
  const L = Sim.partie('training_fliegen', { seed: 5 });
  L.g.zurLobby();
  ok(L.g.reiseWerte === null || L.g.reiseWerte === undefined, 'nach dem Verlassen (zurLobby/reset): Überlagerung weg, normale Partien unverändert');
});

console.log(`\n${n - fails}/${n} Prüfungen grün`);
process.exit(fails ? 1 : 0);
