'use strict';
// TRA-03 P3/P4: Sprechformeln des Captain-Trainings an EINER Stelle. Die Trainingsbücher (tools/gen-tra-captain.js, später tra_fliegen) schreiben keine Sprechformel
// als freien Text, sondern bauen sie hier aus content/bots/kanon.json (der einzigen Quelle der Sprechformen: anzeige, werte.<x>.wort, kurz, dynamisch) und aus den
// Bot-Namen der Trainings-Bots (Livia Navigation, Cassius Ops, Titus Technik). tools/test-training-sprechformeln.js schickt jede so gebaute und jede in den Büchern
// genannte Formel durch den Matcher (shared/bot-matcher.js).
//   f(id)                    Sprechformel mit Adresse ("Livia, Kurs auf die Markierung"), id aus FORMELN
//   zitat(id)                dieselbe Formel in „…“ (so steht sie in den Texten)
//   ja() / nein()            Antwortformen der Rückfrage ("Ja", "Nein"), ohne Adresse
//   boje(ort, zielOrt)       "Livia, Kurs auf Boje <Name>" für die Boje am Ort zum Nachbarort (Name = Sektorname der Sternkarte, wie ihn der Client dem Matcher gibt)
//   bojenFuer(ort)           [{ wert: 'boje:<kante>', namen: [Name] }] der Trainings-Bojen am Ort: die Option bojen von match()
//   tafel(id)                Weg in der Befehlstafel ("Tafel B, Navigation, Kurs, die Markierung"), aus den Plätzen in public/js/pult-befehl-tokens.js und dem Kanon
//   taste(id)                Direkttaste ("Shift+J") oder null
//   FORMELN                  id -> { rolle, befehl, args, form } (form: anzeige | kurz:<n> | wertkurz:<arg>), alles, was die Bücher an Formeln nennen dürfen
const Kanon = require('../content/bots/kanon.json');
const Tokens = require('../public/js/pult-befehl-tokens.js');
const Sektoren = require('../shared/sektoren.js');

const BOTS = { navigation: 'Livia', ops: 'Cassius', technik: 'Titus' };   // Figuren der Trainings-Bots (content/bots/figuren.json, Reihenfolge der Anlage in training-captain.js botsAnlegen)

// id -> Befehl. form: 'anzeige' (Standard) | 'kurz:<n>' (n-te Kurzform des Eintrags) | 'wertkurz:<arg>' (erste Kurzform des Wertes, ganze Form); klein: erstes Zeichen klein ("markiertes Ziel");
// name: false = ohne Adresse (Ja, Nein, Statusbericht an alle)
const FORMELN = {
  'kurs.marke': { rolle: 'navigation', befehl: 'nav.kurs', args: { ziel: 'marke' } },
  'kurs.naechste': { rolle: 'navigation', befehl: 'nav.kurs', args: { ziel: 'boje:naechste' }, form: 'wertkurz:ziel' },
  'stopp': { rolle: 'navigation', befehl: 'nav.stopp', args: {} },
  'abstand.ziel': { rolle: 'navigation', befehl: 'nav.abstand', args: { ziel: 'ziel' } },
  'sprung': { rolle: 'navigation', befehl: 'nav.sprung', args: { ziel: 'marke' } },
  'faltsprung': { rolle: 'navigation', befehl: 'nav.sprung', args: { art: 'falt', ziel: 'marke' } },
  'schnellsprung': { rolle: 'navigation', befehl: 'nav.sprung', args: { art: 'schnell', ziel: 'marke' } },
  'ziel.markiert': { rolle: 'ops', befehl: 'ops.ziel', args: { ziel: 'markiert' }, form: 'kurz:0', klein: true },
  'scan': { rolle: 'ops', befehl: 'ops.scan', args: {}, form: 'kurz:0' },
  'feuer.frei': { rolle: 'ops', befehl: 'ops.feuer_frei', args: {} },
  'feuer.halt': { rolle: 'ops', befehl: 'ops.feuer_halt', args: {}, form: 'kurz:0' },
  'reparieren.antrieb': { rolle: 'technik', befehl: 'tech.reparieren', args: { system: 'engines' } },
  'status': { rolle: 'alle', befehl: 'bot.status', args: {}, name: false },
  'automatik': { rolle: 'alle', befehl: 'bot.automatik', args: {}, name: false },
  'ja': { rolle: 'navigation', befehl: 'bot.bestaetigen', args: {}, name: false },
  'nein': { rolle: 'navigation', befehl: 'bot.verwerfen', args: {}, name: false },
};
const DIREKT = { 'nav.stopp': 'Shift+X', 'ops.feuer_frei': 'Shift+F', 'ops.feuer_halt': 'Shift+G', 'bot.status': 'Shift+S', 'nav.sprung': 'Shift+J' };   // tasten.js (captain.bot.*), der Test prüft es

const fuelle = (s, werte) => String(s).replace(/\{(\w+)\}/g, (m, k) => (werte && werte[k] != null ? werte[k] : m));
const gross = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const klein = (s) => s.charAt(0).toLowerCase() + s.slice(1);

// Kanon-Eintrag zu Befehl und Argumenten: feste Werte gleich, Platzhalter {x} nehmen den Wert aus werte.x
function eintrag(befehl, args) {
  const sch = Object.keys(args || {}).sort().join();
  for (const e of Kanon.befehle) {
    if (e.befehl !== befehl) continue;
    const ea = e.args || {};
    if (Object.keys(ea).sort().join() !== sch) continue;
    let gleich = true; const platz = {};
    for (const [k, v] of Object.entries(ea)) {
      const m = typeof v === 'string' ? /^\{(\w+)\}$/.exec(v) : null;
      if (m) { const w = e.werte && e.werte[m[1]] && e.werte[m[1]][args[k]]; if (!w) { gleich = false; break; } platz[m[1]] = { arg: k, wert: args[k], eintrag: w }; }
      else if (v !== args[k]) { gleich = false; break; }
    }
    if (gleich) return { e, platz };
  }
  throw new Error('tra-sprechformeln: kein Kanon-Eintrag für ' + befehl + ' ' + JSON.stringify(args));
}

function sprechform(d) {
  const { e, platz } = eintrag(d.befehl, d.args);
  const woerter = {}; for (const [n, p] of Object.entries(platz)) woerter[n] = p.eintrag.wort;
  const form = d.form || 'anzeige';
  let s;
  if (form === 'anzeige') s = fuelle(e.anzeige, woerter);
  else if (/^kurz:\d+$/.test(form)) { const k = (e.kurz || [])[Number(form.slice(5))]; if (k == null) throw new Error('tra-sprechformeln: keine Kurzform ' + form + ' bei ' + d.befehl); s = fuelle(k, woerter); }
  else if (/^wertkurz:\w+$/.test(form)) {
    const p = Object.values(platz).find((x) => x.arg === form.slice(9)); const k = p && (p.eintrag.kurz || [])[0];
    if (!k) throw new Error('tra-sprechformeln: keine Wert-Kurzform ' + form + ' bei ' + d.befehl); s = k;
  } else throw new Error('tra-sprechformeln: unbekannte Form ' + form);
  return d.klein ? klein(s) : s;
}

const def = (id) => { const d = FORMELN[id]; if (!d) throw new Error('tra-sprechformeln: unbekannte Formel ' + id); return d; };
const adresse = (d) => (d.name === false || !BOTS[d.rolle] ? '' : BOTS[d.rolle] + ', ');
const f = (id) => { const d = def(id); return adresse(d) + sprechform(d); };
const zitat = (id) => '„' + f(id) + '“';
const ja = () => f('ja');
const nein = () => f('nein');

// ---------- Bojen der Trainingsstrecke: Sektorname der Sternkarte (Sektoren.hexName = StarMap.bojeZielName für bekannte Ziele), nur die Bojen, die die Vorerkundung des Trainings kennt ----------
const BOJEN_ORT = { hafen: ['splitter', 'vaelen'], splitter: ['hafen', 'b7', 'wrack'], b7: ['splitter', 'wrack'] };
function bojenFuer(ort) {
  const hier = Sektoren.hexVonOrt(ort);
  return (BOJEN_ORT[ort] || []).map((z) => { const h = Sektoren.hexVonOrt(z); return { ort: z, wert: 'boje:' + Sektoren.kanteId(hier, h), namen: [Sektoren.hexName(h)] }; });
}
function bojeName(ort, zielOrt) {
  const b = bojenFuer(ort).find((x) => x.ort === zielOrt);
  if (!b) throw new Error('tra-sprechformeln: keine Trainings-Boje ' + ort + ' -> ' + zielOrt);
  return b.namen[0];
}
const dyn = () => { const z = (Kanon.dynamisch || []).find((x) => x.befehl === 'nav.kurs'); if (!z) throw new Error('tra-sprechformeln: Kanon ohne dynamische Zeile nav.kurs'); return z; };
const boje = (ort, zielOrt) => BOTS.navigation + ', ' + fuelle(dyn().anzeige, { boje: bojeName(ort, zielOrt) });
const bojeZitat = (ort, zielOrt) => '„' + boje(ort, zielOrt) + '“';

// ---------- Tafel: Weg zum Feld (Plätze aus den Tokens, Beschriftung aus dem Kanon wie im Menü) ----------
const FELD_PRAEP = /\s+(auf|zum|zur)$/;
function tafelFeldName(e) {   // Beschriftung der Stufe 2: anzeige bis zum Platzhalter ("Kurs auf {ziel}" -> "Kurs"), steht der Platzhalter vorn, das Rest-Wort ("{system} reparieren" -> "Reparieren")
  const i = e.anzeige.indexOf('{');
  if (i < 0) return e.anzeige;
  const vor = e.anzeige.slice(0, i).trim().replace(FELD_PRAEP, '');
  return vor || gross(e.anzeige.replace(/\{\w+\}/g, '').trim());
}
function tafel(id) {
  const d = def(id); const LAGE = Tokens.LAGE;
  const buchst = Object.keys(LAGE.stufe1).find((k) => LAGE.stufe1[k] === d.rolle);
  if (!buchst) throw new Error('tra-sprechformeln: Tafel ohne Rolle ' + d.rolle);
  const { e, platz } = eintrag(d.befehl, d.args);
  const schluessel = Object.keys(d.args).map((k) => (typeof (e.args || {})[k] === 'string' && /^\{/.test(e.args[k]) ? k : k + '=' + d.args[k]));
  const kandidaten = [d.befehl + (schluessel.length ? ':' + schluessel[0] : ''), d.befehl];
  const stufe2 = Object.values(LAGE.stufe2[d.rolle] || {});
  const platzKey = kandidaten.find((k) => stufe2.includes(k)) || null;
  if (!platzKey) throw new Error('tra-sprechformeln: kein Tafelfeld für ' + d.befehl + ' ' + JSON.stringify(d.args));
  const weg = ['Tafel B', Tokens.TEXT.rolle[d.rolle]];
  const MENUE_NAME = { 'nav.sprung:ziel=marke': 'Sprung' };   // BotMenue.MENUE_ZUSATZ zeigt "Sprung (gewähltes Ziel)", kurz "Sprung"
  weg.push(MENUE_NAME[platzKey] || tafelFeldName(e));
  const p = Object.values(platz)[0];
  if (p && platzKey.indexOf(':' + p.arg) >= 0 && !platzKey.includes('=')) {
    const stufe3 = (LAGE.stufe3 || {})[platzKey]; const seiten = Array.isArray(stufe3) ? stufe3 : [stufe3];
    if (!seiten.some((v) => v && Object.values(v).includes(p.wert))) throw new Error('tra-sprechformeln: kein Tafelfeld für Wert ' + p.wert + ' bei ' + platzKey);
    weg.push(p.eintrag.wort);
  }
  return weg.join(', ');
}
const taste = (id) => DIREKT[def(id).befehl] || null;

module.exports = { BOTS, FORMELN, DIREKT, BOJEN_ORT, f, zitat, ja, nein, boje, bojeZitat, bojeName, bojenFuer, tafel, taste, sprechform, eintrag };
