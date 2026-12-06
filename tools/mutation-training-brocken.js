'use strict';
// TRA-03 P1: Mutationsproben zu tools/test-training-brocken.js. Jede Mutation bricht genau eine Zusicherung der Brockensätze, des Brockenschadens oder der Erkennung
// (Slalom, Ausweichen); der Test muss rot werden (Exit != 0), sonst ist er zu lasch. Die Datei wird nur für den Lauf geändert und im finally wiederhergestellt.
//   node tools/mutation-training-brocken.js            alle Proben (je ein Testlauf, rund 6 s)
//   node tools/mutation-training-brocken.js --trocken  nur prüfen, dass jede Mutation anwendbar ist (Muster einmal gefunden, Datei ändert sich)
//   node tools/mutation-training-brocken.js --nur <nr> eine Probe
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const TRAINING = 'server/sim/training.js';
const ERKENNUNG = 'server/sim/training-erkennung.js';

// Eine Mutation: { name, datei, aendern(text) -> neuer Text }. Der Text wird zeilenendeunabhängig gesucht (Arbeitskopie teils CRLF) und mit dem alten Zeilenende zurückgegeben.
const ersetzen = (von, nach) => (t) => {
  const crlf = t.includes('\r\n'); const lf = t.replace(/\r\n/g, '\n');
  const teile = lf.split(von);
  if (teile.length !== 2) throw new Error('Muster nicht genau einmal gefunden: ' + von.split('\n')[0]);
  const neu = teile.join(nach);
  return crlf ? neu.replace(/\n/g, '\r\n') : neu;
};

const MUTATIONEN = [
  { name: 'Brocken verletzen im Training die Systeme (brockenSchaden nicht mehr schild)', datei: TRAINING, aendern: ersetzen("brockenSchaden: 'schild',", "brockenSchaden: 'systeme',") },
  { name: 'Erkennung zählt den Tastendruck der Rolle als ausgewichen', datei: ERKENNUNG, aendern: ersetzen("const A = stand(game).ausw; if (A && A.z === 'laeuft') A.rolle = true;", "markieren(game, 'ausgewichen'); const A = stand(game).ausw; if (A && A.z === 'laeuft') A.rolle = true;") },
  { name: 'Ruder allein zählt als ausgewichen (Rolle im Intervall nicht verlangt)', datei: ERKENNUNG, aendern: ersetzen('if (A.min >= grenze - 0.01 && A.rolle) {', 'if (A.min >= grenze - 0.01) {') },
  { name: 'Ein Treffer ignoriert das Scheitern des Versuchs (A.treffer greift nicht)', datei: ERKENNUNG, aendern: ersetzen("if (A.treffer) A.z = 'sperre';", "if (false) A.z = 'sperre';") },
  { name: 'Tor zählt ohne Durchflug (Kreuzung der Torstrecke nicht geprüft)', datei: ERKENNUNG, aendern: ersetzen('if (!a || !b || !kreuzt(v, s, a, b)) return;', 'if (!a || !b) return;') },
  { name: 'Hook greift ausserhalb des Trainings (brockenFuerSzene ohne laeuft-Prüfung)', datei: TRAINING, aendern: ersetzen(`  if (!laeuft(game)) return null;
  const o = def(game).brocken && def(game).brocken[loc.id];
  if (!o) return null;
  stand(game).brockenOffen = false;`, `  const o = TRAININGSMODI.training_fliegen.brocken[loc.id];
  if (!o) return null;
  if (stand(game)) stand(game).brockenOffen = false;`) },
  { name: 'odaKommentareAus wirkt in allen Modi (Kampagne, Freie Fahrt, Captain werden stumm)', datei: TRAINING, aendern: ersetzen('function odaKommentareAus(game) { const d = def(game); return !!(d && d.odaKommentareAus); }', 'function odaKommentareAus(game) { return true; }') },
  { name: 'Neustart behält den Brockensatz', datei: TRAINING, aendern: ersetzen('  T.brockenSatz = SATZ_KEINE; T.brockenOffen = false;   // TRA-03 P1: vor enterScene (ausgangszustand): die Szene beginnt ohne Brocken', '') },
  { name: 'Satzwechsel füllt die Schilde nicht', datei: TRAINING, aendern: ersetzen(`  Erkennung.saetzeVergessen(game);
  schildeFuellen(game);`, `  Erkennung.saetzeVergessen(game);`) },
  { name: 'Satzwechsel vergisst den Erkennungsstand nicht', datei: TRAINING, aendern: ersetzen('  Erkennung.saetzeVergessen(game);\n', '') },
  { name: 'Satz wird gesetzt, auch wenn das Schiff im Weg liegt', datei: TRAINING, aendern: ersetzen('  if (roh.some((a) => imWeg(game, a))) return false;\n', '') },
  { name: 'Ausweichversuch schärft sich nicht wieder (Fehlversuche hängen)', datei: ERKENNUNG, aendern: ersetzen("if (s.dodgeCd <= 0 && (L.lang < 0 || lang > grenze + 8)) A.z = 'bereit';", "if (false) A.z = 'bereit';") },
  { name: 'Wiederholung ohne Abklingzeit der Rolle', datei: ERKENNUNG, aendern: ersetzen('if (s.dodgeCd <= 0 && (L.lang < 0 || lang > grenze + 8)) A.z', 'if ((L.lang < 0 || lang > grenze + 8)) A.z') },
  { name: 'Bewegter Brocken behält die alte Phase (Phase wird beim Anlauf nicht neu gesetzt)', datei: ERKENNUNG, aendern: ersetzen('  Training().uebungAusloesen(game, a.id, ziel.x, ziel.y, Math.min(20, tau), A.n % 2 ? 1 : -1);', '') },
  { name: 'training_route gilt auch für ein anderes Ziel', datei: TRAINING, aendern: ersetzen('return !!(p && p.ziel === ziel && Array.isArray(p.hops) && p.hops.length > 0); }', 'return !!(p && Array.isArray(p.hops) && p.hops.length > 0); }') },
];

function lauf(m) {
  const pfad = path.join(ROOT, m.datei);
  const original = fs.readFileSync(pfad);
  try {
    const neu = m.aendern(original.toString('utf8'));
    if (neu === original.toString('utf8')) throw new Error('Mutation ändert nichts');
    fs.writeFileSync(pfad, neu);
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'test-training-brocken.js')], { cwd: ROOT, encoding: 'utf8', timeout: 240000 });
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
    const r = lauf(m);
    if (r.rot) { rot++; console.log(`  rot (gut)  ${i + 1}: ${m.name}\n             ${r.erster}`); } else { schlecht++; console.log(`  GRUEN (schlecht) ${i + 1}: ${m.name}`); }
  });
  console.log(`\n${argv.includes('--trocken') ? 'anwendbar' : 'rot'}: ${rot}/${gesamt}`);
  process.exit(schlecht ? 1 : 0);
}
if (require.main === module) main(process.argv.slice(2));
module.exports = { MUTATIONEN };
