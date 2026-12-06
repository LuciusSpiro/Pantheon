'use strict';
// TRA-01 D: Mutationsproben zu tools/test-training-fliegen.js. Jede Mutation bricht genau eine Zusicherung des Abzeichens Fliegen;
// der Test muss rot werden (Exit != 0), sonst ist er zu lasch. Die Datei wird nur für den Lauf geändert und im finally wiederhergestellt.
//   node tools/mutation-training-fliegen.js            alle Proben (je ein Testlauf, einige Sekunden)
//   node tools/mutation-training-fliegen.js --trocken  nur prüfen, dass jede Mutation anwendbar ist (Muster einmal gefunden, Datei ändert sich)
//   node tools/mutation-training-fliegen.js --nur <nr> eine Probe
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const BUCH = 'content/regiebuecher/tra_fliegen.regiebuch.json';
const TRAINING = 'server/sim/training.js';

// Eine Mutation: { name, datei, aendern(text) -> neuer Text }
const ersetzen = (von, nach) => (t) => { const teile = t.split(von); if (teile.length !== 2) throw new Error('Muster nicht genau einmal gefunden: ' + von); return teile.join(nach); };
const buch = (f) => (t) => { const crlf = t.includes('\r\n'); const d = JSON.parse(t); f(d); const s = JSON.stringify(d, null, 2); return (crlf ? s.replace(/\n/g, '\r\n') : s) + (crlf ? '\r\n' : '\n'); };
const schritt = (d, id) => d.steps.find((s) => s.id === id);

const MUTATIONEN = [
  { name: 'Ziel entfällt: Allstopp wird übersprungen (l1_ruder -> l2_tor1)', datei: BUCH, aendern: buch((d) => { const s = schritt(d, 'l1_ruder'); s.next.find((x) => x.goto === 'l1_stopp').goto = 'l2_tor1'; }) },
  { name: 'Flag trainingFertig wird nicht gesetzt', datei: BUCH, aendern: ersetzen('"trainingFertig": true', '"trainingFertig": false') },
  { name: 'Hinweis ohne Timer (l1_hoch hat keinen Hänger-Hinweis mehr)', datei: BUCH, aendern: buch((d) => { const s = schritt(d, 'l1_hoch'); s.timers = s.timers.filter((t) => !/^@hinweis\./.test(t.oda || '')); }) },
  { name: 'Hinweis feuert zu früh (l1_hoch nach 3 s statt 20 s)', datei: BUCH, aendern: buch((d) => { const s = schritt(d, 'l1_hoch'); s.timers.find((t) => t.oda === '@hinweis.hoch').at = 3; }) },
  { name: 'vorerkunden entfernt: kein Schnellsprung hafen -> b7', datei: TRAINING, aendern: ersetzen("vorerkunden: { hexe: ['0206', '0306', '0406', '0405', '0207'], kanten: ['0206-0306', '0306-0406', '0306-0405', '0206-0207']", "vorerkundenX: { hexe: ['0206', '0306', '0406', '0405', '0207'], kanten: ['0206-0306', '0306-0406', '0306-0405', '0206-0207']") },
  { name: 'Abzeichen fehlt: Tabelle verweist auf ein unbekanntes Abzeichen', datei: TRAINING, aendern: ersetzen("sprachwahl: false, abzeichen: 'fliegen',", "sprachwahl: false, abzeichen: 'fliegenX',") },
  { name: 'Abfangen im Schnellsprung bleibt an (Tabellenfeld reise entfällt)', datei: TRAINING, aendern: ersetzen('reise: { feindChance: 0,', 'reiseX: { feindChance: 0,') },
  { name: 'Der Modus setzt das Sprungziel nicht (l4_ring ohne training_sprungziel)', datei: BUCH, aendern: buch((d) => { const s = schritt(d, 'l4_ring'); s.enter = s.enter.filter((a) => a.do !== 'training_sprungziel'); }) },
  { name: 'Rückweg ohne Sprungziel (l5_rueck setzt das Ziel Hafen nicht)', datei: BUCH, aendern: buch((d) => { const s = schritt(d, 'l5_rueck'); s.enter = s.enter.filter((a) => a.do !== 'training_sprungziel'); }) },
  // TRA-03 P2a: die vier Fehlerbilder der Lektionsreihe
  { name: 'schnellOk über den Ort: l5_hin schließt ab, sobald die Lerche in B-7 ist (atLocation b7 statt Ziel schnellsprung)', datei: BUCH, aendern: buch((d) => { schritt(d, 'l5_hin').next[0].if = { atLocation: 'b7' }; }) },
  { name: 'Satz nicht gewechselt: l2_tor1 stellt den Slalom-Satz nicht', datei: BUCH, aendern: buch((d) => { const s = schritt(d, 'l2_tor1'); s.enter = s.enter.filter((a) => a.do !== 'training_brocken'); }) },
  { name: 'Ansage fehlt: Lektion 4 beginnt ohne Zeile (l4_ring spricht ok.ausweichen nicht)', datei: BUCH, aendern: buch((d) => { const s = schritt(d, 'l4_ring'); s.enter = s.enter.filter((a) => a.oda !== '@ok.ausweichen'); }) },
  { name: 'Zweig S1 fehlt: l4_falt kennt den Gürtel nicht (kein l4_guertel)', datei: BUCH, aendern: buch((d) => { const s = schritt(d, 'l4_falt'); s.next = s.next.filter((x) => x.goto !== 'l4_guertel'); }) },
  { name: 'Route weg bleibt ohne neues Ziel (l5_hin_neu setzt Sprungziel b7 nicht neu)', datei: BUCH, aendern: buch((d) => { const s = schritt(d, 'l5_hin_neu'); s.enter = s.enter.filter((a) => a.do !== 'training_sprungziel'); }) },
  { name: 'Treffer im Slalom ohne Kommentar (l2_tor1 on.asteroid leer)', datei: BUCH, aendern: buch((d) => { delete schritt(d, 'l2_tor1').on; }) },
  { name: 'Kein Kommentar bei F statt G (l5_nach_hin ohne kommentar.nach_f)', datei: BUCH, aendern: buch((d) => { const s = schritt(d, 'l5_nach_hin'); s.enter = s.enter.filter((a) => !(a.oda === '@kommentar.nach_f' || JSON.stringify(a).includes('kommentar.nach_f'))); }) },
  // TRA-03 P2a Nacharbeit: Warteschlange, Zahlen, Fehlversuche
  { name: 'Zusatzzeile zu dicht (ansage.l4d in l4_ring schon bei 3 s, vor dem Ende der Zeile des Schrittwechsels)', datei: BUCH, aendern: buch((d) => { schritt(d, 'l4_ring').timers.find((t) => t.oda === '@ansage.l4d').at = 3; }) },
  { name: 'Zwei Zeilen beim Schrittwechsel (l1_runter spricht zusätzlich ansage.l1a)', datei: BUCH, aendern: buch((d) => { schritt(d, 'l1_runter').enter.push({ oda: '@ansage.l1a' }); }) },
  { name: 'Hinweis mitten in den Ansagen (hinweis.ring in l4_ring bei 20 s, zweite Ansage erst bei 26 s)', datei: BUCH, aendern: buch((d) => { schritt(d, 'l4_ring').timers.find((t) => t.oda === '@ansage.l4d').at = 26; }) },
  { name: 'Falsche Zahl im Text (580 m wird 550 m)', datei: BUCH, aendern: ersetzen('Startlinie, 580 m östlich', 'Startlinie, 550 m östlich') },
  { name: 'Fehlversuch zählt nur als Treffer oder Vorbeiflug (l3_start: ausweich_fehl entfällt)', datei: BUCH, aendern: buch((d) => { const s = schritt(d, 'l3_start'); s.next.find((x) => x.goto === 'l3_fehl').if = { check: { name: 'training_ziel', id: 'brocken_treffer' } }; }) },
];

function lauf(m, i) {
  const pfad = path.join(ROOT, m.datei);
  const original = fs.readFileSync(pfad);
  try {
    const neu = m.aendern(original.toString('utf8'));
    if (neu === original.toString('utf8')) throw new Error('Mutation ändert nichts');
    fs.writeFileSync(pfad, neu);
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'test-training-fliegen.js')], { cwd: ROOT, encoding: 'utf8', timeout: 240000, env: Object.assign({}, process.env, { TRAINING_OHNE_DRIFT: '1' }) });
    const rot = r.status !== 0;
    const erster = ((r.stdout || '').split('\n').find((z) => /FEHLER/.test(z)) || (r.stderr || '').split('\n').find((z) => z.trim()) || '').trim();
    return { rot, erster };
  } finally { fs.writeFileSync(pfad, original); }
}
function trocken(m) {
  const t = fs.readFileSync(path.join(ROOT, m.datei), 'utf8');
  const neu = m.aendern(t);
  if (neu === t) throw new Error('Mutation ändert nichts');
  return true;
}

function main(argv) {
  const nur = argv.includes('--nur') ? Number(argv[argv.indexOf('--nur') + 1]) : null;
  let rot = 0; let gesamt = 0; let schlecht = 0;
  MUTATIONEN.forEach((m, i) => {
    if (nur != null && nur !== i + 1) return;
    gesamt++;
    if (argv.includes('--trocken')) { try { trocken(m); rot++; console.log(`  anwendbar ${i + 1}: ${m.name}`); } catch (e) { schlecht++; console.log(`  FEHLER ${i + 1}: ${m.name}: ${e.message}`); } return; }
    const r = lauf(m, i);
    if (r.rot) { rot++; console.log(`  rot (gut)  ${i + 1}: ${m.name}\n             ${r.erster}`); } else { schlecht++; console.log(`  GRUEN (schlecht) ${i + 1}: ${m.name}`); }
  });
  console.log(`\n${argv.includes('--trocken') ? 'anwendbar' : 'rot'}: ${rot}/${gesamt}`);
  process.exit(schlecht ? 1 : 0);
}
if (require.main === module) main(process.argv.slice(2));
module.exports = { MUTATIONEN };
