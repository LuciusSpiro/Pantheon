'use strict';
// TRA-03 P1: Messungen zur Engine des Fliegen-Trainings (kein Test, nicht in der Kette). Echtes Game ohne Netz wie sim-training.partie.
//   node tools/mess-tra03.js m1     Wenderadius und Querversatz der Lerche je Tempostufe (volles Ruder); Stufen sind Indizes der Lerche: 2 = 1/4, 3 = 1/2, 4 = 3/4, 5 = VOLL (tickHz 30)
//   node tools/mess-tra03.js m1b [versatz] [luecken,...]  Slalom loesbar? Mensch-Ersatz (Linie durch die Torachsen mit Vorhalt) je Stufe 1/4, 1/2, 3/4 und drei Anfluegen; freie Luecke zwischen den Brockenflaechen variiert -> Torbreite
//   node tools/mess-tra03.js m2     Reaktionsfenster Ausweichen (Rolle) fuer statischen und bewegten Brocken (Stufen 1/2, 3/4, VOLL), Entscheidung bewegt/statisch.
//                                   Der bewegte Brocken pendelt auf der Flugachse und wird nie angefasst: seine Lage beim Ueberfliegen der Startlinie haengt davon ab, wann der Spieler losfliegt.
//                                   Darum variiert jeder Anflug die Wartezeit (warte, 0..18 s Schritt 1,9 s ueber die Pendelperiode 18,8 s) und den Seed; Phase 'Seeds' = diese 10 Kombinationen
// Ergebnisse und Entscheidungen: Bericht TRA-03 Paket 1 (Vault). Die Tabelle TRAININGSMODI.training_fliegen.brocken in server/sim/training.js traegt die Masse.
const path = require('path'); process.chdir(path.join(__dirname, '..'));
const Sim = require('./sim-training.js');
const Space = require('../server/sim/space.js');

const STUFEN = [2, 3, 4, 5];   // Index in stages [R, STOPP, 1/4, 1/2, 3/4, VOLL]
const NAMEN = { 2: '1/4', 3: '1/2', 4: '3/4', 5: 'VOLL' };
function neu(seed) {
  const P = Sim.partie('training_fliegen', { seed }); const g = P.g;
  P.sitz('helm');
  for (let i = 0; i < 40; i++) g.step();
  g.ship.docked = false; g.ship.dockedAt = null; g.space.enemies = [];
  return P;
}
function setze(g, x, y, ang, stage) {
  const s = g.ship;
  s.x = x; s.y = y; s.angle = ang; s.vx = s.vy = 0; s.turnVel = 0; s.dodgeCd = 0; s.speed = 0;
  s.helm.stage = stage; s.helm.autoStop = false; s.helm.turn = 0;
}
const rad = (g) => g.C.flight.radius;

function m1() {
  console.log('M1: Wenderadius und Querversatz (Hafen, freie Flaeche, Schiffsradius ' + 36 + ')');
  const aus = {};
  for (const stage of STUFEN) {
    const P = neu(3); const g = P.g;
    setze(g, 600, 700, 0, stage);
    for (let i = 0; i < 30 * 10; i++) { P.cmd({ c: 'helm.input', turn: 0, thrust: 0 }); g.step(); }   // einschwingen (geradeaus)
    const v0 = g.ship.speed; const x0 = g.ship.x, y0 = g.ship.y, a0 = g.ship.angle;
    // Querversatz bei Ruder voll ab "jetzt" nach Laengsstrecke L
    const marks = [40, 70, 100, 150]; const quer = {}; let hand = false;
    const pts = [];
    for (let i = 0; i < 30 * 40; i++) {
      P.cmd({ c: 'helm.input', turn: 1, thrust: 0 }); g.step();
      const dx = (g.ship.x - x0) * Math.cos(a0) + (g.ship.y - y0) * Math.sin(a0);
      const dy = -(g.ship.x - x0) * Math.sin(a0) + (g.ship.y - y0) * Math.cos(a0);
      pts.push([g.ship.x, g.ship.y]);
      for (const L of marks) if (quer[L] == null && dx >= L) quer[L] = Math.round(Math.abs(dy));
      if (pts.length > 40 && !hand) {   // Kreis ist durchlaufen, wenn die Bahn nahe dem Startpunkt der Kreisphase zurueckkehrt
        // nach 40 s genug
      }
    }
    // Wenderadius aus den letzten 20 s (Dauerkreis): Mittel der Entfernung zum Schwerpunkt
    const last = pts.slice(-30 * 20);
    const cx = last.reduce((a, p) => a + p[0], 0) / last.length, cy = last.reduce((a, p) => a + p[1], 0) / last.length;
    const R = last.reduce((a, p) => a + Math.hypot(p[0] - cx, p[1] - cy), 0) / last.length;
    const vk = g.ship.speed;
    aus[stage] = { v0: Math.round(v0), vKreis: Math.round(vk), R: Math.round(R), quer };
    console.log(`  Stufe ${stage} (${NAMEN[stage]}): v ${Math.round(v0)} px/s (im Kreis ${Math.round(vk)}), Wenderadius ${Math.round(R)} px, Querversatz nach Laengsstrecke 40/70/100/150 px: ${marks.map((L) => (quer[L] == null ? '-' : quer[L])).join('/')} px`);
  }
  console.log('Wendemarge (Torbreite = 72 + Wendemarge) folgt aus m1b: kleinste freie Luecke, bei der der Mensch-Ersatz alle Stufen und Anfluege loest');
  return aus;
}

// ---------- M2: Reaktionsfenster Ausweichen ----------
const Training = require('../server/sim/training.js');
const Erk = require('../server/sim/training-erkennung.js');
const Drift = require('../shared/drift.js');
const SICHT = 417;   // px voraus (Sichtbereich des Hauptschirms)
// Ein Anflug: Schiff geradeaus (Stufe), startet bei x 840; nach dem Auslöser der Erkennung rollt es tau s nach dem Zeitpunkt "als Gefahr erkennbar" (tau null = keine Rolle).
// variante 'bewegt' (Tabelle) | 'statisch' (Brocken ohne Bahn). Rueckgabe { treffer, min, rolleOk, visT, ausgeloest, z, rolleT, ausgewichen, vorbei }
function anflug(o) {
  const P = neu(o.seed || 3); const g = P.g;
  Training.brockenSetzen(g, 'ausweichen');
  if (o.variante === 'statisch') { g.space.asteroids = g.space.asteroids.map((a) => { const k = Object.assign({}, a); delete k.b; return k; }); }
  if (o.warte) { setze(g, 900, 520, 0, 1); for (let i = 0; i < Math.round(o.warte * 30); i++) { P.cmd({ c: 'helm.input', turn: 0, thrust: 0 }); g.step(); } }   // der Spieler zoegert: der Brocken pendelt weiter
  setze(g, 840, 700 + (o.y0 || 0), 0, o.stufe);
  const sd = Training.satzDaten(g, 'ausweichen'); const u = sd.brocken.find((a) => a.id === sd.uebung);
  let trig = null; let visT = null; let treffer = 0; let rolleT = null; let min = Infinity;
  const me0 = g.missionEvent.bind(g); g.missionEvent = (n, d) => { if (n === 'asteroid') treffer++; return me0(n, d); };
  for (let i = 0; i < 30 * 40; i++) {
    P.cmd({ c: 'helm.input', turn: 0, thrust: 0 });
    g.step();
    const T = g.arena.training; const A = T.ausw;
    if (A && A.z === 'laeuft' && trig == null) trig = g.time;
    if (trig != null && visT == null) {
      // erkennbar: Brocken im Sichtbereich voraus und auf Kollisionskurs (Schiff konstant weiter, Brocken auf seiner echten Bahn)
      const s = g.ship; const now = Drift.jetzt(g.space.asteroids, g.time).find((a) => a.id === u.id);
      const fw = (now.x - s.x) * Math.cos(s.angle) + (now.y - s.y) * Math.sin(s.angle);
      let kurs = false;
      if (fw > 0 && fw <= SICHT) for (let tt = 0; tt <= 12; tt += 0.1) {
        const bl = Drift.jetzt(g.space.asteroids, g.time + tt).find((a) => a.id === u.id);
        if (Math.hypot(s.x + s.vx * tt - bl.x, s.y + s.vy * tt - bl.y) < u.r + 36) { kurs = true; break; }
      }
      if (kurs) visT = g.time;
    }
    if (visT != null && o.tau != null && rolleT == null && g.time >= visT + o.tau) { rolleT = g.time; Space.dodge(g, o.dir || 1); g.missionEvent('ausweichen', { p: P.h, richtung: (o.dir || 1) > 0 ? 'rechts' : 'links' }); }
    const now = Drift.jetzt(g.space.asteroids, g.time).find((a) => a.id === u.id);
    if (trig != null) min = Math.min(min, Math.hypot(g.ship.x - now.x, g.ship.y - now.y));
    if (T.erreicht.has('ausgewichen') || T.erreicht.has('vorbeigeflogen') || (trig != null && A.z === 'sperre')) break;
    if (g.ship.x > now.x + 200) break;
  }
  const T = g.arena.training;
  return { treffer, min: Math.round(min), visT, trig, rolleT, ausgewichen: T.erreicht.has('ausgewichen'), vorbei: T.erreicht.has('vorbeigeflogen'), z: T.ausw && T.ausw.z, errors: g.errors };
}
function m2() {
  const OFFS = [-36, -28, -20, -12, -4, 4, 12, 20, 28, 36];
  for (const variante of ['statisch', 'bewegt']) for (const stufe of [3, 4, 5]) {
    const W = (i) => +(i * 1.9).toFixed(1);   // Wartezeit je Lauf (s)
    const ohne = OFFS.map((y0, i) => anflug({ variante, stufe, y0, seed: 3 + i, warte: W(i) }));
    const nTreff = ohne.filter((r) => r.treffer > 0).length;
    // Fenster: je Versatz und Richtung der spaeteste tau (ab erkennbar), bis zu dem die Rolle noch ohne Treffer gelingt (ausgewichen); aufsteigend bis zum ersten Versagen nach einem Erfolg
    const fenster = []; let r06 = 0; let r06n = 0;
    let jj = 0;
    for (const y0 of [-36, -12, 4, 20, 36]) for (const dir of [1, -1]) {
      let letzter = -1; let ersterFehl = null; const w = W(jj++);
      for (let tau = 0; tau <= 6; tau += 0.25) {
        const r = anflug({ variante, stufe, y0, tau, dir, seed: 3 + jj, warte: w });
        if (r.ausgewichen) letzter = tau; else if (letzter >= 0 && ersterFehl == null) { ersterFehl = tau; break; }
      }
      fenster.push(letzter);
      }
    for (const [i, y0] of OFFS.entries()) for (const dir of [1, -1]) { const r = anflug({ variante, stufe, y0, tau: 0.6, dir, seed: 3 + i, warte: W(i) }); r06n++; if (r.ausgewichen) r06++;
    }
    const sicht = ohne.map((r) => r.visT != null && r.trig != null ? +(r.visT - r.trig).toFixed(2) : null);
    console.log(variante.padEnd(9), 'Stufe', NAMEN[stufe], '| ohne Rolle: Treffer', nTreff + '/' + OFFS.length, '| Rolle mit 0,6 s Reaktion ausgewichen', r06 + '/' + r06n, '| Fenster (s ab erkennbar bis zur letzten gelingenden Rolle) min', Math.min(...fenster).toFixed(1), 'median', fenster.sort((a, b) => a - b)[Math.floor(fenster.length / 2)].toFixed(1), 'max', Math.max(...fenster).toFixed(1), '| erkennbar nach Ausloeser (s)', sicht.slice(0, 3).join('/'));
  }
}

// ---------- M1b: Slalom lösbar? Zeiger-Pilot (steuert auf die Mitte des nächsten Tores) bei Tempostufe und Anflugwinkel, Torbreite (freie Lücke zwischen den Brockenflächen) variiert ----------
function slalomMitLuecke(luecke, versatz) {   // Tabelleneintrag des Satzes mit anderer Lücke (gleiche Lage der Torachsen und Radien)
  const sd = Training.TRAININGSMODI.training_fliegen.brocken.hafen.slalom;
  const neu2 = { start: sd.start, tore: sd.tore, brocken: [] };
  sd.tore.forEach(([ia, ib], i) => {
    const a = sd.brocken.find((b) => b.id === ia), b = sd.brocken.find((x) => x.id === ib);
    const yc = versatz == null ? (a.y + a.r + b.y - b.r) / 2 : 620 + (i === 0 ? 0 : (i % 2 ? versatz : -versatz));
    neu2.brocken.push(Object.assign({}, a, { y: Math.round(yc - luecke / 2 - a.r) }), Object.assign({}, b, { y: Math.round(yc + luecke / 2 + b.r) }));
  });
  return neu2;
}
function slalomLauf(o) {
  const P = neu(o.seed || 3); const g = P.g;
  const tab = Training.TRAININGSMODI.training_fliegen.brocken.hafen; const orig = tab.slalom;
  try {
    if (o.luecke) tab.slalom = slalomMitLuecke(o.luecke, o.versatz);
    Training.brockenSetzen(g, 'slalom');
    const sd = Training.satzDaten(g, 'slalom');
    setze(g, o.x0, o.y0, o.winkel, o.stufe);
    let treffer = 0; const me0 = g.missionEvent.bind(g); g.missionEvent = (n, d) => { if (n === 'asteroid') treffer++; return me0(n, d); };
    const T = g.arena.training;
    for (let i = 0; i < 30 * 90; i++) {
      const k = T.slalomNext || 0; const s = g.ship;
      if (o.carrot && k < sd.tore.length) {   // Mensch-Ersatz: folgt der Linie durch die Torachsen mit Vorhalt
        const pts = [{ x: sd.start.x, y: sd.start.y }].concat(sd.tore.map(([ia, ib]) => { const a = g.space.asteroids.find((r) => r.id === ia), b = g.space.asteroids.find((r) => r.id === ib); return { x: a.x, y: (a.y + b.y) / 2 }; }));
        const yAt = (x) => { for (let i = 0; i + 1 < pts.length; i++) if (x <= pts[i].x && x >= pts[i + 1].x) { const u = (pts[i].x - x) / (pts[i].x - pts[i + 1].x); return pts[i].y + (pts[i + 1].y - pts[i].y) * u; } return x > pts[0].x ? pts[0].y : pts[pts.length - 1].y; };
        const L = o.vorhalt || (40 + s.speed * 1.2);
        const cx = s.x - L, cy = yAt(cx);
        const kurs = s.speed > 8 ? Math.atan2(s.vy, s.vx) : s.angle;
        const fehler = Sim.hilfen.wrap(Math.atan2(cy - s.y, cx - s.x) - kurs);
        P.cmd({ c: 'helm.input', turn: Sim.hilfen.clamp(fehler * (o.k || 2.5) - (o.kd || 0) * (s.turnVel || 0), -1, 1), thrust: 0 });
      } else if (k < sd.tore.length) {
        const a = g.space.asteroids.find((r) => r.id === sd.tore[k][0]); const b = g.space.asteroids.find((r) => r.id === sd.tore[k][1]);
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        const kurs = o.vkurs && s.speed > 8 ? Math.atan2(s.vy, s.vx) : s.angle; const fehler = Sim.hilfen.wrap(Math.atan2(cy - s.y, cx - s.x) - kurs);
        P.cmd({ c: "helm.input", turn: Sim.hilfen.clamp(fehler * (o.k || 2.5) - (o.kd || 0) * (s.turnVel || 0), -1, 1), thrust: 0 });
      } else P.cmd({ c: 'helm.input', turn: 0, thrust: 0 });
      g.step();
      if (T.erreicht.has('slalom')) break;
    }
    return { ok: T.erreicht.has('slalom') && treffer === 0, tore: T.slalomNext, treffer, t: +g.time.toFixed(1) };
  } finally { tab.slalom = orig; }
}
function m1b(versatz, gaps) {
  const starts = [{ n: 'A', x0: 1880, y0: 620, winkel: Math.PI }, { n: 'B', x0: 1880, y0: 520, winkel: Math.PI * 0.85 }, { n: 'C', x0: 1880, y0: 720, winkel: -Math.PI * 0.85 }];
  for (const luecke of gaps || [110, 130, 150, 170, 190, 220]) {
    const zeile = [];
    for (const stufe of [2, 3, 4]) {
      let ok = 0, n = 0;
      for (const st of starts) for (let j = 0; j < 4; j++) { n++; const r = slalomLauf(Object.assign({ luecke, versatz, stufe, seed: 3 + j, k: 1.5, kd: 1, vkurs: true, carrot: true }, st, { y0: st.y0 + (j - 1.5) * 12 })); if (r.ok) ok++; }
      zeile.push('Stufe ' + NAMEN[stufe] + ' ' + ok + '/' + n);
    }
    console.log('Luecke', luecke, 'px, Versatz +-' + (versatz == null ? 'Tabelle' : versatz), '(Schiff 72 + Marge ' + (luecke - 72) + ')', zeile.join(' | '));
  }
}

if (require.main === module) {
  const w = process.argv[2] || 'm1';
  if (w === 'm1') m1();
  if (w === 'm2') m2();
  if (w === 'm1b') m1b(process.argv[3] != null ? Number(process.argv[3]) : undefined, process.argv[4] ? process.argv[4].split(',').map(Number) : undefined);
}
module.exports = { neu, setze, m1, anflug, m2, slalomLauf, m1b };
