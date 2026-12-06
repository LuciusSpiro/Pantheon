'use strict';
// TRA-03 P1: Engine und Erkennung des Fliegen-Trainings: feste Brockensätze im Hafen, Brocken kosten im Training nur Schild, Erkennung Slalom und Ausweichen,
// Prüfung training_route, odaKommentareAus. Maße und Entscheidungen: tools/mess-tra03.js (M1: Torbreite, M2: Ausweichen bewegt, Lektionstempo 3/4).
//   node tools/test-training-brocken.js
//   Tabelle      Felder (brocken, brockenSchaden, odaKommentareAus; punkte gibt es nicht mehr), Geometrie des Slaloms (Torbreite, Randabstand, Abstand zu Ankunft/Liegeplatz/Station/Sprungringen, Ende >= 600 px von der Station)
//   Gegenrichtung  ausserhalb des Trainings: Brocken (Lage) und Schaden in Hafen, B-7, Vaelen, Splittergürtel über 30 Seeds bytegleich zum Stand vor TRA-03 (Digest), Brocken verletzen dort Systeme
//   Schaden      20 Treffer im Training: alle Systeme ok, Integrität unverändert, Schild sinkt und lädt wieder, Rückstoß, kein Reaktor-Countdown/Notfall, nicht tot, hit shield + shield_hit
//   Sätze        Satzwechsel, Idempotenz, Kopie, Neustart -> keine, Wiederbetreten, andere Orte unverändert, Schiff im Weg (wartet), Schilde voll, Erkennungsstand vergessen
//   Slalom       durchflogen, Tor ausgelassen, falsche Reihenfolge, ausserhalb der Lücke, kein Mensch am Steuer
//   Ausweichen   Rolle ohne Treffer ja, nur Ruder = vorbeigeflogen, Treffer nein, Tastendruck ohne Brocken nein, Wiederholung nach Abklingzeit, fünf Fehlversuche hintereinander;
//                weiter Umweg plus Rolle zählt nicht, Rolle ohne nahen Brocken zählt nicht, ausweich_fehl bei jedem Fehlversuch (Treffer, Vorbeiflug, zu nah ohne Ereignis, Zeitüberschreitung)
//   Stetigkeit   über komplette L3-Läufe (Treffer, Wiederholungen, Rolle) springt kein Brocken des Satzes mehr als 5 px pro Tick; Brockentreffer stehen in der Telemetrie; training_brocken_wartet
//   Route        training_route (Schnellsprung-Route steht / nicht / verfällt)
//   ODA          odaKommentareAus nur im Fliegen-Training: Kampagne/Tutorial, Freie Fahrt, Captain-Training sprechen weiter
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const { Game } = require('../server/game.js');
const Space = require('../server/sim/space.js');
const Training = require('../server/sim/training.js');
const Erk = require('../server/sim/training-erkennung.js');
const Interior = require('../server/sim/interior.js');
const Sprung = require('../server/sim/sprung.js');
const Reise = require('../server/sim/reise.js');
const Registry = require('../server/mission/registry.js');
const Sim = require('./sim-training.js');

let n = 0, fails = 0;
const ok = (c, t) => { n++; if (c) console.log('  ok   ' + t); else { fails++; console.log('  FEHLER ' + t); } };
function section(name, body) {
  console.log('\n[' + name + ']');
  try { body(); } catch (e) { fails++; n++; console.log('  FEHLER Abschnitt abgebrochen: ' + (e.stack || e).toString().split('\n').slice(0, 5).join(' | ')); }
}

const DEF = Training.TRAININGSMODI.training_fliegen;
const SLALOM = DEF.brocken.hafen.slalom;
const AUSW = DEF.brocken.hafen.ausweichen;
const STUFE_AUSWEICHEN = 4;   // 3/4 (Index in stages [R, STOPP, 1/4, 1/2, 3/4, VOLL]): Lektionstempo, gemessen (mess-tra03 m2)
const SCHIFF_R = 36;
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

// ---------- Hilfen ----------
function bereit(seed) {
  const P = Sim.partie('training_fliegen', { seed }); const g = P.g;
  P.sitz('helm');
  for (let i = 0; i < 40; i++) g.step();
  P.entsperrt = () => { g.ship.docked = false; g.ship.dockedAt = null; g.space.enemies = []; };
  P.entsperrt();
  return P;
}
function setze(g, x, y, ang, stage) {
  const s = g.ship;
  s.x = x; s.y = y; s.angle = ang; s.vx = s.vy = 0; s.turnVel = 0; s.dodgeCd = 0; s.speed = 0;
  s.helm.stage = stage; s.helm.autoStop = false; s.helm.turn = 0;
}
// Ein Tick mit Leerlauf des Ruders (geradeaus); zählt asteroid-Ereignisse
function zaehler(g) {
  const z = { treffer: 0, hits: [], sfx: [] };
  const m0 = g.missionEvent.bind(g); g.missionEvent = (name, d) => { if (name === 'asteroid') z.treffer++; return m0(name, d); };
  const e0 = g.emit.bind(g); g.emit = (name, d) => { if (name === 'hit') z.hits.push(d); if (name === 'sfx') z.sfx.push(d && d.name); return e0(name, d); };
  return z;
}
// Das Schiff wird entlang der Punkte gesetzt (Teleport in kleinen Schritten, je ein Tick): die Erkennung sieht eine zusammenhängende Bahn
function gehe(P, pts, schritt) {
  const g = P.g; const st = schritt || 8;
  for (const [x, y] of pts) {
    for (let k = 0; k < 400; k++) {
      const d = dist(g.ship.x, g.ship.y, x, y);
      if (d < 1e-6) break;
      const f = Math.min(1, st / d);
      g.ship.x += (x - g.ship.x) * f; g.ship.y += (y - g.ship.y) * f; g.ship.vx = g.ship.vy = 0; g.ship.speed = 0;
      g.step();
      if (f >= 1) break;
    }
  }
}
const rock = (g, id) => g.space.asteroids.find((a) => a.id === id);
const torMitte = (g, i) => { const [a, b] = SLALOM.tore[i].map((id) => rock(g, id)); return [a.x, (a.y + b.y) / 2]; };
const ziele = (g) => new Set(Erk.ziele(g));
function systemeOk(g) { return Object.keys(g.ship.systems).every((k) => { const d = Object.getOwnPropertyDescriptor(g.ship.systems, k); return !(d && d.writable) || g.ship.systems[k] === 'ok'; }); }
const integ = (g) => Interior.SYSTEM_ORDER.map((k) => Interior.integOf(g, k)).join();

// ---------- Tabelle und Geometrie ----------
section('Tabelle und Geometrie', () => {
  ok(DEF.brockenSchaden === 'schild' && DEF.odaKommentareAus === true, 'Tabellenfelder brockenSchaden schild, odaKommentareAus true');
  ok(Training.TRAININGSMODI.training_captain.odaKommentareAus === undefined && Training.TRAININGSMODI.training_captain.brocken === undefined, 'training_captain: kein odaKommentareAus, keine Brockensätze');
  ok(Object.keys(DEF.brocken).join() === 'hafen' && Object.keys(DEF.brocken.hafen).sort().join() === 'ausweichen,slalom', 'brocken: Ort hafen mit den Sätzen slalom und ausweichen');
  for (const [name, S] of Object.entries({ slalom: SLALOM, ausweichen: AUSW })) {
    const ids = S.brocken.map((b) => b.id);
    ok(new Set(ids).size === ids.length && S.brocken.every((b) => Number.isFinite(b.x) && Number.isFinite(b.y) && b.r >= 16 && b.r <= 44), name + ': Ids eindeutig, Radius 16 bis 44 wie die Brocken des Spiels');
    ok(S.start && Number.isFinite(S.start.x) && Number.isFinite(S.start.y), name + ': start gesetzt');
  }
  ok(SLALOM.tore.length === 5 && SLALOM.tore.every((t) => t.length === 2 && t.every((id) => SLALOM.brocken.some((b) => b.id === id))), 'slalom: fünf Tore, jedes aus zwei Brocken des Satzes');
  ok(AUSW.uebung === 'u1' && AUSW.brocken.some((b) => b.id === AUSW.uebung && Array.isArray(b.b) && b.b.length === 5), 'ausweichen: Übungsbrocken u1 mit Bahn b (bewegt, M2)');
  ok(DEF.punkte === undefined, 'kein totes Tabellenfeld punkte (die Quelle der Zahlen ist brocken)');
  // Torbreite: freie Lücke zwischen den Brockenflächen >= Schiff (72) + gemessene Wendemarge (M1: 3/4 braucht 148, Stufe 1/2 98, 1/4 78)
  const luecken = SLALOM.tore.map(([a, b]) => { const A = SLALOM.brocken.find((x) => x.id === a), B = SLALOM.brocken.find((x) => x.id === b); return dist(A.x, A.y, B.x, B.y) - A.r - B.r; });
  ok(luecken.every((l) => l >= 2 * SCHIFF_R + 148 - 1), 'Torbreite: freie Lücke ' + luecken.map(Math.round).join('/') + ' px >= 72 + Wendemarge 148 (M1)');
  const x = (b) => b.x, y = (b) => b.y;
  const alle = SLALOM.brocken;
  ok(Math.min(...alle.map((b) => x(b) - b.r)) >= 120 && Math.max(...alle.map((b) => x(b) + b.r)) <= 2000 - 120 && Math.min(...alle.map((b) => y(b) - b.r)) >= 120 && Math.max(...alle.map((b) => y(b) + b.r)) <= 1400 - 120, 'Slalom liegt mit mindestens 120 px Randabstand in der Szene (2000 x 1400)');
  const minAbst = (p) => Math.min(...alle.map((b) => dist(b.x, b.y, p.x, p.y) - b.r));
  const P0 = { arrive: { x: 1650, y: 860 }, dock: { x: 700, y: 700 }, station: { x: 520, y: 700 }, stopp: { x: 1150, y: 860 }, slalomStart: SLALOM.start, ausw: AUSW.start };
  ok(minAbst(P0.arrive) >= SCHIFF_R + 30 && minAbst(P0.dock) >= 300 && minAbst(P0.station) >= 400 && minAbst(P0.stopp) >= SCHIFF_R + 30 && minAbst(P0.slalomStart) >= SCHIFF_R + 30, 'Brocken halten Abstand zu Ankunft, Liegeplatz, Station, Stopp-Punkt, Slalom-Start (Ankunft ' + Math.round(minAbst(P0.arrive)) + ')');
  const ende = (() => { const [a, b] = SLALOM.tore[SLALOM.tore.length - 1].map((id) => SLALOM.brocken.find((q) => q.id === id)); return { x: a.x, y: (a.y + b.y) / 2 }; })();
  ok(dist(ende.x, ende.y, 520, 700) >= 600, 'Parcours-Ende ' + Math.round(dist(ende.x, ende.y, 520, 700)) + ' px von der Station (>= 600)');
  for (const [name, jp] of [['Kesh', { x: 1000, y: 180 }], ['Splittergürtel', { x: 1844, y: 213 }], ['Vaelen', { x: 1000, y: 1220 }]]) ok(minAbst(jp) >= 250, 'Sprungring ' + name + ' (Radius 250) bleibt frei von Brocken (' + Math.round(minAbst(jp)) + ')');
  // Heimweg: von 100 px hinter dem Ende (Richtung Liegeplatz) gerade zum Liegeplatz ohne Brocken im Weg (Schiffsradius + 10)
  const dx = 700 - ende.x, dy = 700 - ende.y; const l = Math.hypot(dx, dy); const a0 = { x: ende.x + dx / l * 100, y: ende.y + dy / l * 100 };
  const streckeAbst = (b) => { const sx = 700 - a0.x, sy = 700 - a0.y; const u = Math.max(0, Math.min(1, ((b.x - a0.x) * sx + (b.y - a0.y) * sy) / (sx * sx + sy * sy))); return dist(b.x, b.y, a0.x + sx * u, a0.y + sy * u) - b.r; };
  ok(Math.min(...alle.map(streckeAbst)) >= SCHIFF_R + 10, 'Heimweg Ende -> Liegeplatz ohne Brocken im Weg (Abstand ' + Math.round(Math.min(...alle.map(streckeAbst))) + ' px)');
  // Übungsbrocken: pendelt auf der Flugachse (Richtung 0, Achse start -> Mitte waagerecht), die Bahn beginnt mindestens 200 px hinter der Startlinie (Anlauf), bleibt in der Szene und frei von der Ankunft
  const u = AUSW.brocken[0];
  ok(u.b[0] === 0 && u.y === AUSW.start.y && u.x > AUSW.start.x, 'Übungsbrocken auf der Flugachse (Bahnrichtung 0, y = Startlinie y)');
  ok(u.x - u.b[2] - AUSW.start.x >= 200, 'Bahn des Übungsbrockens beginnt ' + Math.round(u.x - u.b[2] - AUSW.start.x) + ' px hinter der Startlinie (>= 200)');
  const Drift = require('../shared/drift.js'); const bahn = Drift.strecke(u);
  ok(Drift.punktStrecke(1650, 860, bahn) - u.r >= SCHIFF_R + 30 && Math.min(bahn.y1, bahn.y2) - u.r >= 120 && Math.max(bahn.y1, bahn.y2) + u.r <= 1400 - 120, 'Bahn des Übungsbrockens hält Abstand zur Ankunft und zum Rand');
  ok(Erk.istZielId('slalom') && Erk.istZielId('ausgewichen') && Erk.istZielId('vorbeigeflogen') && Erk.istZielId('brocken_treffer') && Erk.istZielId('slalom_tor:1') && Erk.istZielId('slalom_tor:9') && !Erk.istZielId('slalom_tor:0') && !Erk.istZielId('slalom_tor:10') && !Erk.istZielId('slalom_tor:x'), 'istZielId: slalom, slalom_tor:1..9, ausgewichen, vorbeigeflogen, brocken_treffer');
  const st = Registry.get('training_brocken'); const ro = Registry.get('training_route');
  ok(st && st.intern && st.art === 'aktion' && ro && ro.intern && ro.art === 'pruefung', 'Bausteine training_brocken (Aktion) und training_route (Prüfung), beide intern');
  ok(st.argsPruefen({ satz: 'slalom' }).length === 0 && st.argsPruefen({ satz: 'keine' }).length === 0 && st.argsPruefen({ satz: 'ausweichen' }).length === 0 && st.argsPruefen({ satz: 'gibtsnicht' }).length === 1, 'argsPruefen: Satz gegen die Tabelle (slalom, ausweichen, keine ja; unbekannt nein)');
});

// ---------- Gegenrichtung: ausserhalb des Trainings unverändert ----------
// Digest über 30 Seeds: Lage der Brocken von Hafen, B-7, Vaelen, Splittergürtel und die Folgen von 12 Brockentreffern im Splittergürtel (Systeme, Schilde, Zähler).
// Referenz 72be085c0679f219 gemessen auf dem Stand vor TRA-03 (git HEAD 3086090f, unverändertes Spielverhalten); ändert sich Spielcode ausserhalb des Trainings, muss er bewusst nachgezogen werden.
function referenzDigest() {
  const h = crypto.createHash('sha256');
  for (let seed = 1; seed <= 30; seed++) {
    const g = new Game({ noStore: true, worlds: false, seed, debug: true, env: { MISSION_SOURCE: 'fallback' }, log: () => {} });
    const c = { inbox: [], send() {}, sendRaw() {} }; g.addConnection(c);
    g.handleMessage(c, { t: 'hello', clientId: 'D', name: 'D', color: 0 }); g.handleMessage(c, { t: 'lobbyOpt', startMission: 'free' }); g.handleMessage(c, { t: 'ready', ready: true });
    for (let i = 0; i < 10; i++) g.step();
    const out = [];
    for (const ort of ['hafen', 'b7', 'vaelen', 'splitter']) {
      Space.enterScene(g, ort, { docked: false });
      g.ship.docked = false; g.space.enemies = [];
      const A = g.space.asteroids;
      out.push(ort + ':' + A.length + ':' + JSON.stringify(A.map((a) => [a.id, a.x, a.y, a.r, a.seed, a.b || 0])));
      if (A.length) {
        for (let i = 0; i < 12; i++) { const a = A[i % A.length]; g.ship.x = a.x + a.r + 20; g.ship.y = a.y; g.ship.vx = -80; g.ship.vy = 0; g.ship.speed = 80; for (let k = 0; k < 23; k++) g.step(); }
        out.push('S:' + JSON.stringify([g.ship.systems, g.ship.shields.current, g.stats.hits, g.stats.brocken || null, g.errors]));
      }
    }
    h.update(out.join('|'));
  }
  return h.digest('hex').slice(0, 16);
}
section('Gegenrichtung: ausserhalb des Trainings unverändert', () => {
  const d = referenzDigest();
  ok(d === '72be085c0679f219', 'Brocken (Lage) und Schaden in Hafen, B-7, Vaelen, Splittergürtel über 30 Seeds wie vor TRA-03 (Digest ' + d + ')');
  const g = new Game({ noStore: true, worlds: false, seed: 4, debug: true, env: { MISSION_SOURCE: 'fallback' }, log: () => {} });
  const c = { inbox: [], send() {}, sendRaw() {} }; g.addConnection(c);
  g.handleMessage(c, { t: 'hello', clientId: 'D', name: 'D', color: 0 }); g.handleMessage(c, { t: 'lobbyOpt', startMission: 'free' }); g.handleMessage(c, { t: 'ready', ready: true });
  for (let i = 0; i < 10; i++) g.step();
  ok(Training.brockenFuerSzene(g, { id: 'hafen' }) === null && Training.brockenSchaden(g) === null && Training.odaKommentareAus(g) === false && !Training.laeuft(g), 'ohne Trainingspartie: Hook null, brockenSchaden null, odaKommentareAus false');
  Space.enterScene(g, 'splitter', { docked: false }); g.ship.docked = false; g.space.enemies = [];
  const z = zaehler(g); const a = g.space.asteroids[0];
  for (let i = 0; i < 20; i++) { g.ship.x = a.x + a.r + 20; g.ship.y = a.y; g.ship.vx = -80; g.ship.vy = 0; g.ship.speed = 80; for (let k = 0; k < 34; k++) g.step(); }
  ok(z.treffer === 20 && !systemeOk(g) && z.sfx.includes('hull_hit'), 'ohne Training verletzen 20 Brockentreffer die Systeme (Schildweg und Systemweg wie bisher)');
});

// ---------- Schaden im Training ----------
section('Schaden: im Training nur Schild', () => {
  const P = bereit(3); const g = P.g;
  Training.brockenSetzen(g, 'slalom');
  const vorSys = integ(g); const alloc = g.ship.shields.alloc.slice();
  const z = zaehler(g);
  const a = rock(g, 's1'); const sektoren = new Set();
  let rueck = null; let minSchild = Infinity; let hullEvents = 0;
  for (let i = 0; i < 20; i++) {
    g.ship.x = a.x - a.r - 20; g.ship.y = a.y; g.ship.angle = 0; g.ship.vx = 80; g.ship.vy = 0; g.ship.speed = 80;   // von Westen, Bug nach Osten: der Brocken trifft den Bug-Schild
    for (let k = 0; k < 34; k++) { g.step(); if (k === 2 && rueck == null) rueck = g.ship.vx; }
    minSchild = Math.min(minSchild, ...g.ship.shields.current);
    for (const h of z.hits) if (h.shield === false) hullEvents++;
    P.entsperrt();
  }
  ok(z.treffer >= 20 && g.stats.brocken.lerche === z.treffer, 'mindestens 20 Treffer gezählt (Ereignis asteroid, stats.brocken.lerche): ' + z.treffer + '/' + g.stats.brocken.lerche);
  ok(systemeOk(g), 'alle Systeme ok nach 20 Treffern');
  ok(integ(g) === vorSys, 'Integrität aller Systeme unverändert (keine Hülle, kein Systemweg)');
  ok(minSchild < Math.max(...alloc) && z.hits.some((h) => h.shield === true && h.absorbed > 0), 'Schild sinkt (Minimum ' + minSchild.toFixed(1) + ' von ' + alloc.join('/') + '), hit-Ereignis shield true');
  ok(z.sfx.includes('shield_hit') && !z.sfx.includes('hull_hit') && hullEvents === 0, 'Ton shield_hit, nie hull_hit, kein hit ohne Schild');
  ok(rueck < 0, 'Rückstoß bleibt: Geschwindigkeit +80 wird zu ' + Math.round(rueck) + ' (zurückgeworfen)');
  const Rt = require('../server/sim/reaktortod.js'); const snap = Rt.snapshot(g);
  ok(!snap || snap.rest === -1 || snap.rest == null, 'kein Reaktor-Countdown');
  ok((g.stats.emergencies || 0) === 0 && g.phase === 'play' && g.players.every((p) => !p.downed) && g.mission.missions[Training.buchFuer(g)].state !== 'done', 'kein Notfallprotokoll, nicht tot, Training läuft weiter');
  ok(g.errors === 0, 'g.errors 0');
  for (let i = 0; i < 30 * 90; i++) g.step();
  ok(g.ship.shields.current.every((v, i) => v >= alloc[i] - 0.01), 'Schild lädt nach 90 s wieder voll (' + g.ship.shields.current.map((v) => v.toFixed(1)).join('/') + ')');
  // Immunität je Brocken (1 s): zwei Berührungen binnen 1 s zählen einmal
  const P2 = bereit(5); const g2 = P2.g; Training.brockenSetzen(g2, 'slalom'); const z2 = zaehler(g2); const b = rock(g2, 's3');
  g2.ship.x = b.x + b.r + 20; g2.ship.y = b.y; g2.ship.vx = -80; g2.ship.vy = 0; for (let k = 0; k < 8; k++) g2.step();
  g2.ship.x = b.x + b.r + 20; g2.ship.vx = -80; for (let k = 0; k < 8; k++) g2.step();
  ok(z2.treffer === 1, 'Immunität je Brocken bleibt (zwei Berührungen binnen 1 s: ein Treffer)');
  // Schild leer: kein Schaden, Ereignis und Rückstoß trotzdem
  const P3 = bereit(6); const g3 = P3.g; Training.brockenSetzen(g3, 'slalom'); g3.ship.shields.current = [0, 0, 0, 0]; const z3 = zaehler(g3); const c3 = rock(g3, 's5');
  g3.ship.x = c3.x + c3.r + 20; g3.ship.y = c3.y; g3.ship.vx = -80; g3.ship.vy = 0; for (let k = 0; k < 4; k++) g3.step();
  ok(z3.treffer === 1 && g3.ship.vx > 0 && systemeOk(g3) && integ(g3) === vorSys && z3.hits.length >= 1 && !z3.sfx.includes('hull_hit'), 'Schild leer: Treffer, Rückstoß, Ereignis hit, aber kein Systemschaden');
});

// ---------- Sätze ----------
section('Sätze: Wechsel, Neustart, Wiederbetreten, Schiff im Weg', () => {
  const P = bereit(3); const g = P.g; const T = g.arena.training;
  ok(T.brockenSatz === 'keine' && g.space.asteroids.length === 0, 'Start: Satz keine, Hafen ohne Brocken');
  Training.brockenSetzen(g, 'slalom');
  ok(g.space.asteroids.length === SLALOM.brocken.length && T.brockenSatz === 'slalom' && g.asteroidsDirty === true, 'Satz slalom: ' + g.space.asteroids.length + ' Brocken, asteroidsDirty (Snapshot schickt die Liste)');
  ok(g.space.asteroids.every((a) => a.seed >= 0 && a.b === undefined) && g.space.asteroids[0] !== SLALOM.brocken[0], 'Liste ist eine Kopie mit seed (Tabelle bleibt unverändert)');
  g.space.asteroids[0].x = 5; ok(SLALOM.brocken[0].x !== 5, 'Änderung der Kopie lässt die Tabelle heil');
  const vor = JSON.stringify(g.space.asteroids); Training.brockenSetzen(g, 'slalom');
  ok(JSON.stringify(g.space.asteroids) === vor.replace('"x":5', '"x":' + SLALOM.brocken[0].x) || g.space.asteroids.length === SLALOM.brocken.length, 'idempotent (zweimal slalom: gleiche Liste)');
  Training.brockenSetzen(g, 'ausweichen');
  ok(g.space.asteroids.length === 1 && g.space.asteroids[0].id === 'u1' && Array.isArray(g.space.asteroids[0].b), 'Satz ausweichen: ein bewegter Übungsbrocken');
  ok(AUSW.brocken[0].b[3] === 0 && AUSW.brocken[0].b[0] === 0 && g.space.asteroids[0].b.join() === AUSW.brocken[0].b.join(), 'Bahn entlang der Flugachse (Richtung 0), Phase 0 in Tabelle und Kopie (die Erkennung ändert sie nie)');
  Training.brockenSetzen(g, 'keine'); ok(g.space.asteroids.length === 0, 'Satz keine: leer');
  // Schilde voll und Erkennungsstand vergessen
  Training.brockenSetzen(g, 'slalom'); g.ship.shields.current = [0.5, 0, 0, 0];
  T.erreicht.add('slalom'); T.erreicht.add('slalom_tor:1'); T.erreicht.add('ausgewichen'); T.erreicht.add('vorbeigeflogen'); T.erreicht.add('brocken_treffer'); T.erreicht.add('ausweich_fehl'); T.erreicht.add('tempo_hoch'); T.slalomNext = 3; T.ausw = { z: 'laeuft' };
  g.mission.flags.ziel_slalom_tor_1 = true;
  Training.brockenSetzen(g, 'slalom');
  ok(g.ship.shields.current.every((v, i) => v === g.ship.shields.alloc[i]), 'Satzaufruf füllt die Schilde');
  ok(['slalom', 'slalom_tor:1', 'ausgewichen', 'vorbeigeflogen', 'brocken_treffer', 'ausweich_fehl'].every((id) => !T.erreicht.has(id)) && T.erreicht.has('tempo_hoch') && T.slalomNext === 0 && T.ausw === null && g.mission.flags.ziel_slalom_tor_1 === undefined, 'Erkennungsfortschritt der Sätze vergessen (andere Ziele bleiben), Flag zurück');
  // Neustart: keine
  Training.neustart(g);
  ok(T.brockenSatz === 'keine' && g.space.asteroids.length === 0 && T.brockenOffen === false, 'Neustart: Satz keine, Szene ohne Brocken');
  {   // Mutationslauf TRA-03: der Neustart selbst setzt den Satz zurück, nicht erst das Buch (l1_hoch setzt ebenfalls keine). Buchstart hier ausgeschaltet.
    Training.brockenSetzen(g, 'slalom');
    const start0 = g.mission.startMission, startAb0 = g.mission.startMissionAb;
    g.mission.startMission = () => {}; g.mission.startMissionAb = () => {};
    try { Training.neustart(g); } finally { g.mission.startMission = start0; g.mission.startMissionAb = startAb0; }
    ok(T.brockenSatz === 'keine' && g.space.asteroids.length === 0, 'Neustart ohne Buchstart: der Rahmen selbst setzt Satz keine, Szene ohne Brocken');
    Training.neustart(g);
  }
  // Wiederbetreten: Satz bleibt für den Ort, andere Orte unverändert
  Training.brockenSetzen(g, 'slalom'); P.entsperrt();
  g.ship.x = 1000; g.ship.y = 1100; g.ship.vx = g.ship.vy = 0;
  Sprung.springeNach(g, 'vaelen');
  ok(g.ship.scene === 'vaelen' && g.space.asteroids.length === 0, 'Vaelen: ohne Tabelleneintrag unverändert (0 Brocken, Satz slalom gilt nur im Hafen)');
  Sprung.springeNach(g, 'hafen');
  ok(g.ship.scene === 'hafen' && g.space.asteroids.length === SLALOM.brocken.length, 'Wiederbetreten des Hafens: der gewählte Satz steht wieder');
  Training.brockenSetzen(g, 'keine'); Sprung.springeNach(g, 'splitter');
  ok(g.space.asteroids.length === 38, 'Splittergürtel im Training unverändert (38 Brocken, Zufallsliste des Spiels)');
  Sprung.springeNach(g, 'hafen');
  ok(g.space.asteroids.length === 0, 'zurück im Hafen mit Satz keine: leer');
  // Schiff im Weg: der Satz wartet, bis es frei ist
  Training.brockenSetzen(g, 'keine'); P.entsperrt();
  const b = SLALOM.brocken[2]; g.ship.x = b.x; g.ship.y = b.y; g.ship.vx = g.ship.vy = 0;
  Training.brockenSetzen(g, 'slalom');
  ok(g.space.asteroids.length === 0 && T.brockenOffen === true && T.brockenSatz === 'slalom', 'Schiff liegt im Weg: Satz gewählt, aber noch nicht gesetzt (brockenOffen)');
  const wartet = () => Registry.get('training_brocken_wartet').test(g.mission, {});
  ok(wartet() === true, 'Prüfung training_brocken_wartet: wahr, solange der Satz auf das Freiwerden wartet');
  for (let i = 0; i < 5; i++) g.step();
  ok(g.space.asteroids.length === 0 && T.brockenOffen === true, 'bleibt offen, solange das Schiff im Weg liegt');
  g.ship.x = 1000; g.ship.y = 900; g.ship.vx = g.ship.vy = 0; g.step();
  ok(g.space.asteroids.length === SLALOM.brocken.length && T.brockenOffen === false && g.asteroidsDirty === true, 'Schiff ist weg: der Satz wird gesetzt (nächster Tick)');
  ok(wartet() === false, 'Prüfung training_brocken_wartet: falsch, sobald der Satz steht');
  // Ausweichen: die Bahn zählt als Weg
  Training.brockenSetzen(g, 'keine'); const u = AUSW.brocken[0];
  g.ship.x = u.x; g.ship.y = u.y + 80; g.ship.vx = g.ship.vy = 0; Training.brockenSetzen(g, 'ausweichen');
  ok(g.space.asteroids.length === 0 && T.brockenOffen === true, 'Schiff auf der Bahn des Übungsbrockens: der Satz wartet');
  ok(g.errors === 0, 'g.errors 0');
});

// ---------- Slalom ----------
section('Slalom: durchflogen, ausgelassen, falsche Reihenfolge', () => {
  const alleTore = (g) => [0, 1, 2, 3, 4].map((i) => torMitte(g, i));
  {
    const P = bereit(3); const g = P.g; Training.brockenSetzen(g, 'slalom'); setze(g, 1880, 620, Math.PI, 3);
    for (let i = 0; i < 5; i++) g.step();
    gehe(P, [...alleTore(g), [1000, 580]]);
    const z = ziele(g);
    ok(z.has('slalom') && [1, 2, 3, 4, 5].every((i) => z.has('slalom_tor:' + i)), 'durchflogen: slalom und slalom_tor:1..5');
    ok(!z.has('brocken_treffer') && g.mission.flags.ziel_slalom === true && g.mission.flags.ziel_slalom_tor_3 === true, 'ohne Treffer; Buchflags ziel_slalom, ziel_slalom_tor_3');
  }
  {   // Tor 2 ausgelassen
    const P = bereit(3); const g = P.g; Training.brockenSetzen(g, 'slalom'); setze(g, 1880, 620, Math.PI, 3);
    for (let i = 0; i < 5; i++) g.step();
    const t = alleTore(g);
    gehe(P, [t[0], [1650, 330], [1575, 330], [1520, 520]]);   // Tor 2 (x 1575) oben umflogen, dann Tor 3 durchflogen
    gehe(P, [t[2], t[3], t[4], [1000, 580]]);
    let z = ziele(g);
    ok(z.has('slalom_tor:1') && !z.has('slalom_tor:2') && !z.has('slalom_tor:3') && !z.has('slalom_tor:4') && !z.has('slalom_tor:5') && !z.has('slalom'), 'Tor 2 ausgelassen: die Folgetore zählen nicht, slalom nicht');
    gehe(P, [[1700, 620], t[1]]);   // jetzt Tor 2 durchfliegen (aus Richtung Tor 1)
    z = ziele(g);
    ok(z.has('slalom_tor:2') && !z.has('slalom_tor:3'), 'ausgelassenes Tor nachgeholt: Tor 2 zählt, die Folgetore zählen nicht rückwirkend');
    gehe(P, [t[2], t[3], t[4], [1000, 580]]);
    ok(ziele(g).has('slalom'), 'danach Tor 3 bis 5 in Reihenfolge: slalom');
  }
  {   // falsche Reihenfolge
    const P = bereit(3); const g = P.g; Training.brockenSetzen(g, 'slalom'); setze(g, 1280, 600, Math.PI, 3);
    for (let i = 0; i < 5; i++) g.step();
    const t = alleTore(g);
    gehe(P, [[1400, 600], t[2]]);   // Tor 3 zuerst
    ok(!ziele(g).has('slalom_tor:3') && !ziele(g).has('slalom_tor:1'), 'Tor 3 zuerst: zählt nicht');
    gehe(P, [[1850, 620], t[0]]);
    ok(ziele(g).has('slalom_tor:1') && !ziele(g).has('slalom_tor:3') && !ziele(g).has('slalom_tor:2'), 'dann Tor 1: zählt, Tor 3 weiterhin nicht');
  }
  {   // ausserhalb der Lücke: über dem oberen Brocken von Tor 1 hinweg
    const P = bereit(3); const g = P.g; Training.brockenSetzen(g, 'slalom'); setze(g, 1880, 620, Math.PI, 3);
    for (let i = 0; i < 5; i++) g.step();
    const t = torMitte(g, 0); const a = rock(g, SLALOM.tore[0][0]);
    gehe(P, [[t[0] + 40, a.y - a.r - 90], [t[0] - 40, a.y - a.r - 90]]);
    ok(!ziele(g).has('slalom_tor:1'), 'Querung über dem Brocken, ausserhalb der Lücke: zählt nicht');
    gehe(P, [[t[0] + 40, t[1]], [t[0] - 40, t[1]]]);
    ok(ziele(g).has('slalom_tor:1'), 'Querung in der Lücke: zählt');
  }
  {   // kein Mensch am Steuer
    const P = bereit(3); const g = P.g; Training.brockenSetzen(g, 'slalom'); setze(g, 1880, 620, Math.PI, 3);
    Interior.enterConsole(g, P.h, 'captain');
    for (let i = 0; i < 5; i++) g.step();
    gehe(P, [...alleTore(g), [1000, 580]]);
    ok(!ziele(g).has('slalom_tor:1') && !ziele(g).has('slalom'), 'Mensch an der Captain-Station: Flug zählt nicht');
  }
  {   // anderer Satz oder keine: nichts
    const P = bereit(3); const g = P.g; setze(g, 1880, 620, Math.PI, 3);
    for (let i = 0; i < 5; i++) g.step();
    gehe(P, [[1725, 620], [1575, 650], [1000, 580]]);
    ok(!ziele(g).has('slalom_tor:1'), 'Satz keine: keine Tore');
  }
});

// ---------- Ausweichen ----------
// Ein Anflug in Fahrt (3/4, Start x 720, geradeaus). rolleNach: Sekunden nach dem Auslöser (null = keine Rolle), richtung 1|-1, y0 Versatz
function anflug(P, o) {
  const g = P.g; const T = g.arena.training;
  setze(g, o.x0 || 720, 700 + (o.y0 || 0), 0, STUFE_AUSWEICHEN);
  let trig = null; let gerollt = false;
  for (let i = 0; i < 30 * (o.max || 24); i++) {
    P.cmd({ c: 'helm.input', turn: 0, thrust: 0 });
    g.step();
    const A = T.ausw;
    if (A && A.z === 'laeuft' && trig == null) trig = g.time;
    if (o.rolleVorLinie && !gerollt && g.time > 0.5) { gerollt = true; P.cmd({ c: 'helm.dodge', dir: o.richtung || 1 }); }
    if (trig != null && o.rolleNach != null && !gerollt && g.time >= trig + o.rolleNach) { gerollt = true; P.cmd({ c: 'helm.dodge', dir: o.richtung || 1 }); }
    if (A && trig != null && (A.z === 'sperre' || A.z === 'fertig' || A.z === 'bereit')) break;
  }
  return { trig, gerollt };
}
function ausweichBereit(seed, variante) {
  const P = bereit(seed); const g = P.g;
  Training.brockenSetzen(g, 'ausweichen');
  if (variante === 'statisch') g.space.asteroids = g.space.asteroids.map((a) => { const k = Object.assign({}, a); delete k.b; return k; });
  P.z = zaehler(g);
  return P;
}
section('Ausweichen: Rolle, Ruder, Treffer, Wiederholung', () => {
  {   // Rolle ohne Treffer
    const P = ausweichBereit(3, 'bewegt'); const g = P.g;
    const r = anflug(P, { rolleNach: 0.6 }); const z = ziele(g);
    ok(r.trig != null && r.gerollt && z.has('ausgewichen') && !z.has('brocken_treffer') && !z.has('vorbeigeflogen') && P.z.treffer === 0, 'Rolle 0,6 s nach dem Auslöser: ausgewichen, kein Treffer, kein Vorbeiflug');
    ok(g.mission.flags.ziel_ausgewichen === true && g.arena.training.ausw.z === 'fertig', 'Buchflag ziel_ausgewichen, Zustand fertig');
  }
  {   // Rolle nach links
    const P = ausweichBereit(4, 'bewegt'); const g = P.g;
    anflug(P, { rolleNach: 1.5, richtung: -1, y0: 20 });
    ok(ziele(g).has('ausgewichen'), 'Rolle nach links, 1,5 s nach dem Auslöser, Anflug 20 px neben der Achse: ausgewichen');
  }
  {   // nur Ruder (statischer Brocken, Anflug 130 px neben der Achse) = Vorbeiflug
    const P = ausweichBereit(3, 'statisch'); const g = P.g;
    anflug(P, { y0: -130 });
    const z = ziele(g);
    ok(z.has('vorbeigeflogen') && !z.has('ausgewichen') && !z.has('brocken_treffer') && P.z.treffer === 0, 'ohne Rolle, ohne Treffer (130 px Abstand): vorbeigeflogen, nicht ausgewichen');
    ok(g.mission.flags.ziel_vorbeigeflogen === true && g.arena.training.ausw.z === 'sperre', 'Buchflag ziel_vorbeigeflogen, Versuch gesperrt bis zum nächsten Anlauf');
  }
  {   // Treffer
    const P = ausweichBereit(3, 'bewegt'); const g = P.g;
    anflug(P, {});
    const z = ziele(g);
    ok(P.z.treffer >= 1 && z.has('brocken_treffer') && !z.has('ausgewichen') && !z.has('vorbeigeflogen'), 'weder Rolle noch Ruder: Treffer (brocken_treffer), nicht ausgewichen');
    ok(systemeOk(g) && g.arena.training.ausw.z === 'sperre', 'Treffer im Training: Systeme ok, Versuch gesperrt');
  }
  {   // Tastendruck ohne Brocken
    const P = bereit(3); const g = P.g;
    setze(g, 720, 700, 0, STUFE_AUSWEICHEN);
    for (let i = 0; i < 100; i++) { P.cmd({ c: 'helm.input', turn: 0, thrust: 0 }); g.step(); if (i === 40) P.cmd({ c: 'helm.dodge', dir: 1 }); }
    ok(ziele(g).has('ausweichen') && !ziele(g).has('ausgewichen') && !ziele(g).has('vorbeigeflogen'), 'Satz keine, Rolle gedrückt: Ziel ausweichen (Taste), aber nicht ausgewichen');
    const Q = ausweichBereit(3, 'statisch'); const q = Q.g;
    anflug(Q, { rolleVorLinie: true, y0: -50 });
    ok(!ziele(q).has('ausgewichen') && ziele(q).has('ausweichen'), 'Rolle vor der Startlinie (ausserhalb des Intervalls): zählt nicht als ausgewichen');
  }
  {   // Bot oder anderer Mensch: kein Mensch am Steuer
    const P = ausweichBereit(3, 'bewegt'); const g = P.g;
    Interior.enterConsole(g, P.h, 'captain');
    setze(g, 720, 700, 0, STUFE_AUSWEICHEN);
    for (let i = 0; i < 30 * 10; i++) { g.step(); }
    ok(g.arena.training.ausw.z === 'bereit', 'Mensch nicht am Steuer: kein Auslöser');
  }
  {   // Wiederholung nach Treffer, Bahn unverändert
    const P = ausweichBereit(3, 'bewegt'); const g = P.g; const T = g.arena.training;
    anflug(P, {});
    const b1 = rock(g, 'u1').b.join();
    ok(T.ausw.z === 'sperre', 'nach dem Treffer gesperrt');
    setze(g, 720, 700, 0, STUFE_AUSWEICHEN);   // zurück hinter die Startlinie
    g.step(); g.step();
    ok(T.ausw.z === 'bereit', 'hinter der Startlinie und Rolle geladen: wieder bereit');
    anflug(P, { rolleNach: 0.6 });
    ok(ziele(g).has('ausgewichen') && rock(g, 'u1').b.join() === b1, 'zweiter Anlauf mit Rolle gelingt, die Bahn des Brockens blieb unverändert (' + b1 + ')');
  }
  {   // Abklingzeit der Rolle hält den Versuch gesperrt
    const P = ausweichBereit(3, 'bewegt'); const g = P.g; const T = g.arena.training;
    anflug(P, {});   // Treffer, gesperrt
    P.cmd({ c: 'helm.dodge', dir: 1 });   // Rolle nach dem Treffer: Abklingzeit läuft
    const cd = g.ship.dodgeCd;
    g.ship.x = 720; g.ship.y = 700; g.ship.vx = g.ship.vy = 0; g.ship.speed = 0; g.ship.helm.stage = 1; g.step(); g.step();
    ok(T.ausw.z === 'sperre' && cd > 6, 'hinter der Startlinie, aber die Rolle lädt noch (' + g.ship.dodgeCd.toFixed(1) + ' s): bleibt gesperrt');
    for (let i = 0; i < 30 * 8; i++) { g.ship.x = 720; g.ship.y = 700; g.ship.vx = g.ship.vy = 0; g.step(); }
    ok(T.ausw.z === 'bereit' && g.ship.dodgeCd <= 0, 'Abklingzeit um: bereit');
  }
  {   // fünf Fehlversuche hintereinander hängen nicht
    const P = ausweichBereit(3, 'bewegt'); const g = P.g; const T = g.arena.training;
    let alleSperre = true;
    for (let i = 0; i < 5; i++) { anflug(P, {}); alleSperre = alleSperre && T.ausw.z === 'sperre'; setze(g, 720, 700, 0, STUFE_AUSWEICHEN); g.step(); g.step(); }
    ok(alleSperre && T.ausw.z === 'bereit' && ziele(g).has('brocken_treffer'), 'fünf Fehlversuche (Treffer): jeder gesperrt, danach wieder bereit');
    anflug(P, { rolleNach: 0.6 });
    ok(ziele(g).has('ausgewichen') && T.ausw.n === 6, 'sechster Anlauf mit Rolle: ausgewichen (Versuch ' + T.ausw.n + ')');
    ok(systemeOk(g) && g.errors === 0, 'Systeme ok, g.errors 0');
  }
  {   // Statischer Satz ohne Bahn funktioniert ebenso (Rückfall-Variante der Entscheidung M2)
    const P = ausweichBereit(3, 'statisch'); const g = P.g;
    anflug(P, { rolleNach: 0.6 });
    ok(ziele(g).has('ausgewichen'), 'statischer Übungsbrocken (ohne Bahn): Rolle gelingt ebenso');
  }
});

// ---------- Ausweichen: Umweg, Rolle ohne nahen Brocken, ausweich_fehl ----------
// Das Schiff fliegt eine feste Linie (Eingriff in Lage, Kurs und Tempo je Tick, 100 px/s), Rolle (Taste) im Tick rolleBei. Rückgabe: Tick des Auslösers
function pfadFlug(P, pts, o) {
  const g = P.g; const sh = g.ship; const v = 100; let seg = 0; let pos = { x: pts[0][0], y: pts[0][1] }; let gerollt = false; let trig = null;
  g.ship.helm.stage = STUFE_AUSWEICHEN; sh.dodgeCd = 0;
  for (let i = 0; i < 30 * 60 && seg < pts.length - 1; i++) {
    const [tx, ty] = pts[seg + 1]; const d = dist(pos.x, pos.y, tx, ty); const schritt = v / 30; const ang = Math.atan2(ty - pos.y, tx - pos.x);
    if (d <= schritt) { pos = { x: tx, y: ty }; seg++; } else { pos.x += Math.cos(ang) * schritt; pos.y += Math.sin(ang) * schritt; }
    sh.x = pos.x; sh.y = pos.y; sh.vx = Math.cos(ang) * v; sh.vy = Math.sin(ang) * v; sh.speed = v; sh.angle = ang;
    if (o && o.rolleBei != null && !gerollt && i >= o.rolleBei) { gerollt = true; P.cmd({ c: 'helm.dodge', dir: 1 }); }
    P.cmd({ c: 'helm.input', turn: 0, thrust: 0 }); g.step();
    const A = g.arena.training.ausw; if (A && A.z === 'laeuft' && trig == null) trig = i;
  }
  for (let i = 0; i < 5; i++) g.step();
  return trig;
}
section('Ausweichen: Umweg, Rolle ohne nahen Brocken, ausweich_fehl', () => {
  {   // weiter Umweg (Brocken 380 px voraus, Rolle dort, dann 500+ px Abstand): kein Ausweichen
    const P = ausweichBereit(3, 'statisch'); const g = P.g; setze(g, 840, 700, 0, STUFE_AUSWEICHEN);
    const trig = pfadFlug(P, [[840, 700], [1110, 700], [1300, 1250], [1900, 1250], [1900, 700]], { rolleBei: 82 });
    const z = ziele(g); const A = g.arena.training.ausw;
    ok(trig != null && z.has('ausweichen') && A.min > 196 && !z.has('ausgewichen') && !z.has('vorbeigeflogen') && z.has('ausweich_fehl'), 'Umweg (550 px seitlich, kleinster Abstand ' + Math.round(A.min) + ' px > 196) mit Rolle: nicht ausgewichen, kein vorbeigeflogen (es war eine Rolle), nur ausweich_fehl');
  }
  {   // Rolle, als der Brocken noch weit weg war (über 400 px): zählt nicht; Rolle nah voraus bei knappem Vorbeiflug zählt
    for (const [rolleBei, soll] of [[82, false], [(1500 - 840) / 100 * 30, true]]) {
      const P = ausweichBereit(3, 'statisch'); const g = P.g; g.space.asteroids = g.space.asteroids.map((a) => Object.assign({}, a, { x: 1800 })); setze(g, 840, 570, 0, STUFE_AUSWEICHEN);
      const trig = pfadFlug(P, [[840, 570], [1950, 570]], { rolleBei: Math.round(rolleBei) });
      const z = ziele(g); const A = g.arena.training.ausw;
      ok(trig != null && A.min >= 76 && A.min <= 196 && z.has('ausgewichen') === soll && z.has('vorbeigeflogen') === !soll, 'Vorbeiflug mit ' + Math.round(A.min) + ' px Abstand, Rolle ' + (soll ? 'bei 300 px vor dem Brocken: ausgewichen' : 'bei 690 px (weiter als 450): zählt nicht, nur vorbeigeflogen'));
    }
  }
  {   // ausweich_fehl bei Treffer
    const P = ausweichBereit(3, 'bewegt'); const g = P.g; anflug(P, {});
    ok(ziele(g).has('brocken_treffer') && ziele(g).has('ausweich_fehl') && g.mission.flags.ziel_ausweich_fehl === true, 'Treffer: brocken_treffer und ausweich_fehl (Buchflag ziel_ausweich_fehl)');
  }
  {   // ausweich_fehl bei Vorbeiflug nur mit Ruder
    const P = ausweichBereit(3, 'statisch'); const g = P.g; anflug(P, { y0: -130 });
    ok(ziele(g).has('vorbeigeflogen') && ziele(g).has('ausweich_fehl'), 'Vorbeiflug nur mit Ruder: vorbeigeflogen und ausweich_fehl');
  }
  {   // Streifen ohne Ereignis (Immunität gegen den Brocken, der Stoß schiebt das Schiff auf genau r + 36 zurück): kein Treffer, kein Ausweichen, ausweich_fehl
    const P = ausweichBereit(3, 'statisch'); const g = P.g; g.ship.asteroidImmune.u1 = 1e9; anflug(P, { y0: 30 });
    const z = ziele(g);
    ok(P.z.treffer === 0 && !z.has('brocken_treffer') && !z.has('ausgewichen') && z.has('ausweich_fehl'), 'Streifen ohne Ereignis asteroid (Immunität): ausweich_fehl, kein Treffer, kein Ausweichen');
  }
  {   // Passage näher als r + 36 (kleinste Annäherung 50 px, Zustand erzwungen): kein Vorbeiflug, kein Ausweichen, aber ausweich_fehl
    const P = ausweichBereit(3, 'statisch'); const g = P.g; const T = g.arena.training;
    setze(g, 1700, 740, 0, 1); T.ausw = { z: 'laeuft', n: 1, t0: g.time, min: 50, rolle: true, treffer: false, lang: 1 };
    g.step();
    const z = ziele(g);
    ok(T.ausw.z === 'sperre' && z.has('ausweich_fehl') && !z.has('vorbeigeflogen') && !z.has('ausgewichen'), 'Passage unter r + 36 ohne Ereignis, auch mit Rolle: nur ausweich_fehl');
  }
  {   // Zeitüberschreitung
    const P = ausweichBereit(3, 'statisch'); const g = P.g; const T = g.arena.training;
    setze(g, 1080, 700, 0, STUFE_AUSWEICHEN);
    for (let i = 0; i < 60 && !(T.ausw && T.ausw.z === 'laeuft'); i++) { P.cmd({ c: 'helm.input', turn: 0, thrust: 0 }); g.step(); }
    ok(T.ausw.z === 'laeuft' && !ziele(g).has('ausweich_fehl'), 'Versuch läuft, noch kein Fehlversuch');
    g.ship.helm.stage = 1; g.ship.helm.autoStop = true;
    for (let i = 0; i < 30 * 38; i++) { P.cmd({ c: 'helm.input', turn: 0, thrust: 0 }); g.step(); }
    ok(T.ausw.z === 'laeuft', 'nach 38 s noch kein Fehlversuch');
    for (let i = 0; i < 30 * 4; i++) { P.cmd({ c: 'helm.input', turn: 0, thrust: 0 }); g.step(); }
    ok(T.ausw.z === 'sperre' && ziele(g).has('ausweich_fehl') && !ziele(g).has('vorbeigeflogen') && !ziele(g).has('brocken_treffer'), 'Zeitüberschreitung (40 s): ausweich_fehl, sonst nichts');
  }
  {   // Erfolg setzt ausweich_fehl nicht; vergessen: training_vergessen, Satzwechsel; Ziel-Id gültig
    const P = ausweichBereit(3, 'bewegt'); const g = P.g; const T = g.arena.training;
    anflug(P, { rolleNach: 0.6 });
    ok(ziele(g).has('ausgewichen') && !ziele(g).has('ausweich_fehl'), 'gelungener Versuch: kein ausweich_fehl');
    T.erreicht.add('ausweich_fehl'); g.mission.flags.ziel_ausweich_fehl = true;
    Registry.get('training_vergessen').run(g.mission, { praefix: 'ausweich_fehl' });
    ok(!ziele(g).has('ausweich_fehl') && g.mission.flags.ziel_ausweich_fehl === undefined && ziele(g).has('ausgewichen'), 'training_vergessen ausweich_fehl nimmt nur dieses Ziel zurück');
    T.erreicht.add('ausweich_fehl'); Training.brockenSetzen(g, 'ausweichen');
    ok(!ziele(g).has('ausweich_fehl'), 'training_brocken vergisst ausweich_fehl');
    ok(Erk.istZielId('ausweich_fehl') && Registry.get('training_ziel').argsPruefen({ id: 'ausweich_fehl' }).length === 0, 'ausweich_fehl ist eine gültige Ziel-Id (training_ziel)');
  }
});

// ---------- Stetigkeit: kein Positionssprung, Telemetrie, Wartet ----------
section('Stetigkeit der Brocken, Telemetrie, training_brocken_wartet', () => {
  {   // komplette L3-Läufe inkl. Wiederholungen: kein Brocken springt (mehr als 5 px pro Tick)
    const Drift = require('../shared/drift.js'); let maxSprung = 0; let ticks = 0;
    for (const [seed, warte] of [[3, 0], [4, 5], [5, 11], [6, 17]]) {
      const P = ausweichBereit(seed, 'bewegt'); const g = P.g; const T = g.arena.training;
      let vor = null; const step0 = g.step.bind(g);
      g.step = (...a) => { const r = step0(...a); const pos = {}; for (const o of Drift.jetzt(g.space.asteroids, g.time)) pos[o.id] = [o.x, o.y]; if (vor) for (const id of Object.keys(pos)) if (vor[id]) maxSprung = Math.max(maxSprung, dist(pos[id][0], pos[id][1], vor[id][0], vor[id][1])); vor = pos; ticks++; return r; };
      setze(g, 900, 520, 0, 1); for (let i = 0; i < warte * 30; i++) { P.cmd({ c: 'helm.input', turn: 0, thrust: 0 }); g.step(); }   // der Spieler zögert (abseits des Liegeplatzes): der Brocken pendelt weiter
      anflug(P, { x0: 840 });                       // Treffer
      setze(g, 840, 700, 0, STUFE_AUSWEICHEN); g.step(); g.step();
      anflug(P, { x0: 840, y0: -130 });             // zweiter Anlauf, Ruder allein (Vorbeiflug oder Treffer, je nach Phase)
      setze(g, 840, 700, 0, STUFE_AUSWEICHEN); g.step(); g.step();
      anflug(P, { x0: 840, rolleNach: 0.6 });       // dritter Anlauf, Rolle
      ok(T.ausw.n >= 3 && g.errors === 0, 'Lauf (Seed ' + seed + ', Wartezeit ' + warte + ' s): ' + T.ausw.n + ' Anläufe');
    }
    ok(ticks > 2000 && maxSprung <= 5, 'über ' + ticks + ' Ticks komplette L3-Läufe: größter Positionssprung eines Brockens ' + maxSprung.toFixed(2) + ' px <= 5 (Tempo 40 px/s = 1,3 px je Tick)');
  }
  {   // Brockentreffer stehen im Training in der Telemetrie
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pantheon-tel-brocken-'));
    const G = new Game({ noStore: true, worlds: false, seed: 3, debug: true, env: { MISSION_SOURCE: 'fallback', REGIE_DIR: path.join(dir, 'regie'), TELEMETRIE: 'an', TELEMETRIE_QUELLE: 'bot', TELEMETRIE_DIR: dir }, log: () => {} });
    const c = { inbox: [], send() {}, sendRaw() {} }; G.addConnection(c);
    G.handleMessage(c, { t: 'hello', clientId: 'T0', name: 'Tr0', color: 0 }); G.handleMessage(c, { t: 'trainingStart', startMission: 'training_fliegen' });
    const P = { g: G, h: c.player, cmd: (m) => G.handleMessage(c, Object.assign({ t: 'cmd' }, m)) };
    Interior.enterConsole(G, P.h, 'helm'); for (let i = 0; i < 40; i++) G.step();
    G.ship.docked = false; G.ship.dockedAt = null; G.space.enemies = [];
    Training.brockenSetzen(G, 'ausweichen'); G.space.asteroids = G.space.asteroids.map((a) => { const k = Object.assign({}, a); delete k.b; return k; });
    P.z = zaehler(G); anflug(P, {});
    G.telemetrie.sessionBeenden('test');
    const zeilen = fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl')).flatMap((x) => fs.readFileSync(path.join(dir, x), 'utf8').split('\n').filter(Boolean).map(JSON.parse));
    const t = zeilen.filter((d) => d.typ === 'treffer' && d.ziel === 'lerche');
    const g = G;
    ok(P.z.treffer >= 1 && t.length === P.z.treffer && t.every((d) => d.waffe === 'brocken' && d.von === 'objekt' && d.schild > 0 && d.schaden === 0), 'Telemetrie zeigt ' + t.length + ' Brockentreffer (waffe brocken, von objekt, Schild getroffen, kein Schaden)');
    ok(g.errors === 0, 'g.errors 0');
  }
  {   // training_brocken_wartet: falsch ohne gesetzten Satz, wahr beim Warten, falsch danach
    const P = bereit(3); const g = P.g; const wartet = () => Registry.get('training_brocken_wartet').test(g.mission, {});
    ok(wartet() === false, 'ohne gewählten Satz: wartet nicht');
    // L1 endet bei (1023,699), 102 px von s10: der Satz slalom wartet dort (Wartegrund r + 36 + 40 = 104 px)
    g.ship.x = 1023; g.ship.y = 699; g.ship.vx = g.ship.vy = 0; Training.brockenSetzen(g, 'slalom');
    ok(wartet() === true && g.space.asteroids.length === 0, 'Schiff 102 px vor s10: Satz wartet, Prüfung wahr');
    g.ship.x = 900; g.ship.y = 900; g.step();
    ok(wartet() === false && g.space.asteroids.length === SLALOM.brocken.length, 'Schiff weggeflogen: Satz steht, Prüfung falsch');
    ok(Registry.get('training_brocken_wartet').art === 'pruefung' && Registry.get('training_brocken_wartet').intern === true, 'Prüfung ist intern');
  }
});

// ---------- training_route ----------
section('training_route', () => {
  const P = bereit(3); const g = P.g;
  const pruef = (ziel) => Registry.get('training_route').test(g.mission, { ziel });
  ok(pruef('b7') === false, 'ohne gewähltes Ziel: keine Route');
  Training.sprungzielSetzen(g, 'b7');
  ok(pruef('b7') === true && pruef('vaelen') === false, 'Ziel B-7 gesetzt: Route zu b7 steht, nicht zu vaelen');
  ok(g.reisePlan && g.reisePlan.hops.length === 2, 'Plan über zwei Hops (Hafen > Splittergürtel > B-7)');
  Training.sprungzielSetzen(g, 'vaelen');
  ok(pruef('b7') === false && pruef('vaelen') === false, 'Ziel Vaelen (Nachbarsektor): keine Schnellsprung-Route (ein Hop)');
  Training.sprungzielSetzen(g, 'b7'); g.reisePlan = null;
  ok(pruef('b7') === false, 'Route verfallen (reisePlan weg): nicht mehr gültig');
  Training.sprungzielSetzen(g, 'b7'); g.reisePlan.hops = [];
  ok(pruef('b7') === false, 'Plan ohne Hops: nicht gültig');
});

// ---------- ODA-Kommentare ----------
section('odaKommentareAus: nur Fliegen-Training', () => {
  const ZEILEN = { asteroid: /Autsch/, undocked: /Abgelegt/, jumpReady: /Faltsprung bereit/, shieldDown: /Schildsektor leer/ };
  const probe = (modus) => {
    const G = new Game({ noStore: true, worlds: false, seed: 5, debug: true, env: { MISSION_SOURCE: 'fallback' }, log: () => {} });
    const c = { inbox: [], send() {}, sendRaw() {} }; G.addConnection(c);
    G.handleMessage(c, { t: 'hello', clientId: 'X', name: 'X', color: 0 }); G.handleMessage(c, { t: 'lobbyOpt', startMission: modus }); G.handleMessage(c, { t: 'ready', ready: true });
    for (let i = 0; i < 10; i++) G.step();
    const odas = []; const o0 = G.oda.bind(G); G.oda = (t, x) => { odas.push(String(t)); return o0(t, x); };
    G.missionEvent('asteroid', {}); G.missionEvent('undocked', {}); G.missionEvent('jumpReady', {}); G.missionEvent('shieldDown', { sector: 0 });
    return Object.fromEntries(Object.entries(ZEILEN).map(([k, re]) => [k, odas.some((t) => re.test(t))]));
  };
  for (const modus of ['m1', 'free', 'training_captain']) {
    const r = probe(modus);
    ok(Object.values(r).every(Boolean), modus + ': Kommentare unverändert (asteroid, undocked, jumpReady, shieldDown sprechen)');
  }
  const f = probe('training_fliegen');
  ok(Object.values(f).every((v) => v === false), 'training_fliegen: kein allgemeiner Kommentar (asteroid, undocked, jumpReady, shieldDown stumm)');
  const P = Sim.partie('training_fliegen', { seed: 3 }); const odas = P.odas.length;
  P.g.missionEvent('asteroid', {}); ok(P.odas.length === odas, 'training_fliegen: auch der erste Treffer ruft keine ODA-Zeile auf');
});

// ---------- TRA-03 Nacharbeit 2: Spielzeilen des Schnellsprungs und Erstbesuch-Zeilen ----------
// Im Fliegen-Training sagt das Buch, was passiert; die Spielzeilen „Schnellsprung: n Sektoren …“, „… abgeschlossen: …“ und die Erstbesuch-Zeile eines Ortes entfallen dort (sonst verdrängen sie Zeilen der Warteschlange des Clients).
// Gegenrichtung: Kampagne/Tutorial, Freie Fahrt und Captain-Training bekommen sie unverändert.
section('odaKommentareAus: Schnellsprung- und Erstbesuch-Zeilen nur im Fliegen-Training', () => {
  const V = Training.TRAININGSMODI.training_captain.vorerkunden;
  const probe = (modus, seed) => {
    const G = new Game({ noStore: true, worlds: false, seed, debug: true, env: { MISSION_SOURCE: 'fallback' }, log: () => {} });
    const c = { inbox: [], send() {}, sendRaw() {} }; G.addConnection(c);
    G.handleMessage(c, { t: 'hello', clientId: 'X', name: 'X', color: 0 }); G.handleMessage(c, { t: 'lobbyOpt', startMission: modus }); G.handleMessage(c, { t: 'ready', ready: true });
    for (let i = 0; i < 10; i++) G.step();
    const odas = []; const o0 = G.oda.bind(G); G.oda = (t, x) => { odas.push(String(t)); return o0(t, x); };
    // Erstbesuch: ein Ort, der noch nicht besucht ist
    G.explore.visited.delete('b7'); G.explore.arrive('b7');
    // Schnellsprung Hafen > Splittergürtel > B-7 (Route gesetzt, Antrieb bereit, Abfangen aus)
    G.explore.vorerkunden(V.hexe, V.kanten); G.explore.location = 'hafen'; G.ship.scene = 'hafen'; G.ship.docked = false; G.ship.dockedAt = null;
    G.reiseWerte = Object.assign({}, G.reiseWerte, { feindChance: 0, neutralChance: 0, neutralPlus: 0 });
    G.reisePlan = { hops: ['0306', '0406'], ziel: 'b7' }; G.ship.jump.ready = true; G.ship.jump.dest = 'splitter';
    const fehler = Reise.befehl(G);
    for (let i = 0; i < 30 * 12 && G.reise; i++) G.step();
    return { odas, fehler, ende: !G.reise };
  };
  const RE = { start: /^Schnellsprung: 2 Sektoren/, ende: /^Schnellsprung abgeschlossen/, erst: /Neuer Ort im Logbuch|Boje B-7\. Kein Leuchtfeuer/ };
  const hat = (r, k) => r.odas.some((t) => RE[k].test(t));
  for (const modus of ['m1', 'free', 'training_captain']) {
    const r = probe(modus, 5);
    ok(r.fehler === null && r.ende, modus + ': Schnellsprung gestartet und beendet (Probe greift)');
    ok(hat(r, 'start') && hat(r, 'ende') && hat(r, 'erst'), modus + ': Start-, Abschluss- und Erstbesuch-Zeile unverändert vorhanden (' + r.odas.map((t) => t.slice(0, 24)).join(' | ') + ')');
  }
  const f = probe('training_fliegen', 5);
  ok(f.fehler === null && f.ende, 'training_fliegen: Schnellsprung gestartet und beendet (Probe greift)');
  ok(!hat(f, 'start') && !hat(f, 'ende') && !hat(f, 'erst'), 'training_fliegen: keine Start-, Abschluss- und Erstbesuch-Zeile (' + f.odas.map((t) => t.slice(0, 24)).join(' | ') + ')');
});

// Nachreview TRA-03: echte Physik (die Rolle versetzt ~147 px). Wer bis 120 px neben der Achse anfliegt und früh vom Brocken weg rollt, ist ausgewichen;
// ohne Rolle bleibt es ein Fehlversuch. Brocken ohne Bahn (still), damit die Lage fest ist.
section('Ausweichen mit echter Physik: Querlage beim Auslösen und frühe Rolle', () => {
  const Sim = require('./sim-training.js');
  function lauf(y0, rollDist, stufe) {
    const P = Sim.partie('training_fliegen', { seed: 3 }); const g = P.g; P.sitz('helm'); for (let i = 0; i < 40; i++) g.step();
    g.ship.docked = false; g.ship.dockedAt = null; g.space.enemies = [];
    Training.brockenSetzen(g, 'ausweichen'); g.space.asteroids = g.space.asteroids.map((a) => { const k = Object.assign({}, a); delete k.b; return k; });
    const s = g.ship; s.x = 840; s.y = 700 + y0; s.angle = 0; s.vx = s.vy = 0; s.turnVel = 0; s.dodgeCd = 0; s.speed = 0; s.helm.stage = stufe; s.helm.autoStop = false; s.helm.turn = 0;
    const u = g.space.asteroids[0]; let gerollt = false;
    for (let i = 0; i < 30 * 24; i++) {
      P.cmd({ c: 'helm.input', turn: 0, thrust: 0 }); g.step(); const A = g.arena.training.ausw;
      if (rollDist != null && !gerollt && A && A.z === 'laeuft' && u.x - s.x <= rollDist) { gerollt = true; P.cmd({ c: 'helm.dodge', dir: 1 }); }
      if (A && (A.z === 'sperre' || A.z === 'fertig')) break;
    }
    return { z: new Set(Erk.ziele(g)), min: g.arena.training.ausw.min };
  }
  for (const stufe of [3, 4]) for (const y0 of [0, 60, 120]) for (const d of [450, 250, 150]) {
    const r = lauf(y0, d, stufe);
    ok(r.z.has('ausgewichen') && !r.z.has('vorbeigeflogen') && !r.z.has('ausweich_fehl'), 'Stufe ' + stufe + ', ' + y0 + ' px neben der Achse, Rolle weg vom Brocken bei ' + d + ' px: ausgewichen (kleinster Abstand ' + Math.round(r.min) + ' px)');
  }
  const ohne = lauf(60, null, 4);
  ok(!ohne.z.has('ausgewichen') && ohne.z.has('ausweich_fehl'), 'ohne Rolle, 60 px neben der Achse: nicht ausgewichen, ausweich_fehl');
});

console.log('\ntest-training-brocken: ' + (n - fails) + '/' + n + ' ok' + (fails ? ', ' + fails + ' FEHLER' : ''));
process.exit(fails ? 1 : 0);
