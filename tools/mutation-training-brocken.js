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
const SPACE = 'server/sim/space.js';
const REISE = 'server/sim/reise.js';
const EXPLORE = 'server/sim/explore.js';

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
  { name: 'Erkennung zählt den Tastendruck der Rolle als ausgewichen', datei: ERKENNUNG, aendern: ersetzen("const A = stand(game).ausw; if (A && A.z === 'laeuft' && brockenNahVoraus(game, A)) A.rolle = true;", "markieren(game, 'ausgewichen'); const A = stand(game).ausw; if (A && A.z === 'laeuft' && brockenNahVoraus(game, A)) A.rolle = true;") },
  { name: 'Ruder allein zählt als ausgewichen (Rolle im Intervall nicht verlangt)', datei: ERKENNUNG, aendern: ersetzen('A.min <= grenze + AUSWEICH_UMWEG_MAX + (A.quer0 || 0) && A.rolle) {', 'A.min <= grenze + AUSWEICH_UMWEG_MAX + (A.quer0 || 0)) {') },
  { name: 'Ein Treffer ignoriert das Scheitern des Versuchs (A.treffer greift nicht)', datei: ERKENNUNG, aendern: ersetzen('if (A.treffer) ausweichFehl(game, A);', "if (false) A.z = 'sperre';") },
  { name: 'Tor zählt ohne Durchflug (Kreuzung der Torstrecke nicht geprüft)', datei: ERKENNUNG, aendern: ersetzen('if (!a || !b || !kreuzt(v, s, a, b)) return;', 'if (!a || !b) return;') },
  { name: 'Hook greift ausserhalb des Trainings (brockenFuerSzene ohne laeuft-Prüfung)', datei: TRAINING, aendern: ersetzen(`  if (!laeuft(game)) return null;
  const o = def(game).brocken && def(game).brocken[loc.id];
  if (!o) return null;
  stand(game).brockenOffen = false;`, `  const o = TRAININGSMODI.training_fliegen.brocken[loc.id];
  if (!o) return null;
  if (stand(game)) stand(game).brockenOffen = false;`) },
  { name: 'odaKommentareAus wirkt in allen Modi (Kampagne, Freie Fahrt, Captain werden stumm)', datei: TRAINING, aendern: ersetzen('function odaKommentareAus(game) { const d = def(game); return !!(d && d.odaKommentareAus); }', 'function odaKommentareAus(game) { return true; }') },
  { name: 'Schnellsprung-Zeilen entfallen in allen Modi (trainingStumm ohne Modusabfrage)', datei: REISE, aendern: ersetzen("const trainingStumm = (game) => require('./training.js').odaKommentareAus(game);", 'const trainingStumm = (game) => true;') },
  { name: 'Schnellsprung-Zeilen entfallen im Fliegen-Training nicht (Abschluss/Start gesprochen)', datei: REISE, aendern: ersetzen("const trainingStumm = (game) => require('./training.js').odaKommentareAus(game);", 'const trainingStumm = (game) => false;') },
  { name: 'Erstbesuch-Zeile entfällt in allen Modi', datei: EXPLORE, aendern: ersetzen("if (!require('./training.js').odaKommentareAus(g)) g.oda(loc.first + (wasKnown", "if (false) g.oda(loc.first + (wasKnown") },
  { name: 'Neustart behält den Brockensatz', datei: TRAINING, aendern: ersetzen('  T.brockenSatz = SATZ_KEINE; T.brockenOffen = false;   // TRA-03 P1: vor enterScene (ausgangszustand): die Szene beginnt ohne Brocken', '') },
  { name: 'Satzwechsel füllt die Schilde nicht', datei: TRAINING, aendern: ersetzen(`  Erkennung.saetzeVergessen(game);
  schildeFuellen(game);`, `  Erkennung.saetzeVergessen(game);`) },
  { name: 'Satzwechsel vergisst den Erkennungsstand nicht', datei: TRAINING, aendern: ersetzen('  Erkennung.saetzeVergessen(game);\n', '') },
  { name: 'Satz wird gesetzt, auch wenn das Schiff im Weg liegt', datei: TRAINING, aendern: ersetzen('  if (roh.some((a) => imWeg(game, a))) return false;\n', '') },
  { name: 'Ausweichversuch schärft sich nicht wieder (Fehlversuche hängen)', datei: ERKENNUNG, aendern: ersetzen("if (s.dodgeCd <= 0 && (L.lang < 0 || lang > grenze + 8)) A.z = 'bereit';", "if (false) A.z = 'bereit';") },
  { name: 'Wiederholung ohne Abklingzeit der Rolle', datei: ERKENNUNG, aendern: ersetzen('if (s.dodgeCd <= 0 && (L.lang < 0 || lang > grenze + 8)) A.z', 'if ((L.lang < 0 || lang > grenze + 8)) A.z') },
  { name: 'Auslösen setzt die Phase des Übungsbrockens neu (Positionssprung)', datei: ERKENNUNG, aendern: ersetzen('// der Brocken wird nie angefasst: seine Lage ist eine stetige Funktion der Spielzeit', 'game.space.asteroids = game.space.asteroids.map((o) => (o.b ? Object.assign({}, o, { b: [o.b[0], o.b[1], o.b[2], o.b[3] + 1500, o.b[4]] }) : o));') },
  { name: 'Weiter Umweg plus Rolle zählt als ausgewichen (kein Höchstabstand)', datei: ERKENNUNG, aendern: ersetzen('A.min <= grenze + AUSWEICH_UMWEG_MAX + (A.quer0 || 0) && A.rolle', 'A.rolle') },
  { name: 'Rolle zählt auch, wenn der Brocken weit weg ist (kein Nah-Fenster)', datei: ERKENNUNG, aendern: ersetzen(' && brockenNahVoraus(game, A)) A.rolle = true;', ') A.rolle = true;') },
  { name: 'Treffer markiert kein ausweich_fehl', datei: ERKENNUNG, aendern: ersetzen('if (A.treffer) ausweichFehl(game, A);', "if (A.treffer) A.z = 'sperre';") },
  { name: 'Vorbeiflug nur mit Ruder markiert kein ausweich_fehl', datei: ERKENNUNG, aendern: ersetzen("markieren(game, 'vorbeigeflogen'); ausweichFehl(game, A); }", "markieren(game, 'vorbeigeflogen'); A.z = 'sperre'; }") },
  { name: 'Zeitüberschreitung markiert kein ausweich_fehl', datei: ERKENNUNG, aendern: ersetzen('AUSWEICH_MAX_S) ausweichFehl(game, A);', "AUSWEICH_MAX_S) A.z = 'sperre';") },
  { name: 'Satzwechsel vergisst ausweich_fehl nicht', datei: ERKENNUNG, aendern: ersetzen("'vorbeigeflogen', 'brocken_treffer', 'ausweich_fehl'])", "'vorbeigeflogen', 'brocken_treffer'])") },
  { name: 'Brockentreffer im Training fehlen in der Telemetrie', datei: SPACE, aendern: ersetzen('  Tel.trefferLerche(game, sector, dmg, { brocken: true }, r);   // TEL-01 B1: wie im normalen Weg (verbraucht die Quelle brocken)\n', '') },
  { name: 'training_brocken_wartet meldet nie', datei: TRAINING, aendern: ersetzen('return !!(T && T.brockenOffen); }', 'return false; }') },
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
