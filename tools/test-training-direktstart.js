'use strict';
// TRA-02: Direktstart des Trainings aus der Unterseite (Nachricht trainingStart), headless gegen die Game-Klasse. Kein lobbyOpt, kein ready, keine Lobby-Phase.
//   node tools/test-training-direktstart.js
//   Direktstart    Fliegen, Captain Tafel, Captain Sprache: aus der Lobby-Phase DIREKT in phase play (Modus und Sprache gesetzt); Captain: drei Bots, Mensch an der Captain-Konsole
//   Grenzen        zwei Menschen: abgelehnt, bleibt Lobby, Raum unverändert; kein Trainingsmodus oder laufende Partie: ignoriert; ein vorher gewählter Weltstand wird verworfen
//   Gegenrichtung  normaler Weg (lobbyOpt + ready) für Training und andere Modi startet unverändert; Client-Menü sendet für alle übrigen Einträge weiter lobbyOpt
const fs = require('fs');
const path = require('path');
const CONFIG = require('../shared/config.js');
const { Game } = require('../server/game.js');

const DT = 1 / CONFIG.tickHz;
let fails = 0, n = 0;
const ok = (c, t) => { n++; if (c) console.log('  ok   ' + t); else { fails++; console.log('  FEHLER ' + t); } };
function section(name, body) {
  console.log('\n[' + name + ']');
  try { body(); } catch (e) { fails++; n++; console.log('  FEHLER Abschnitt abgebrochen: ' + (e.stack || e).toString().split('\n').slice(0, 5).join(' | ')); }
}
function raum(np, debug) {
  const g = new Game({ noStore: true, worlds: false, seed: 31, debug: debug !== false, env: { MISSION_SOURCE: 'fallback', SPIELLEITER_LLM: 'off', LLM_LIVE: '0' }, log: () => {} });
  const cs = [];
  for (let i = 0; i < np; i++) {
    const c = { inbox: [], send(m) { if (this.inbox.length < 3000) this.inbox.push(m); }, sendRaw(s) { this.send(JSON.parse(s)); } };
    g.addConnection(c); g.handleMessage(c, { t: 'hello', clientId: 'D' + i, name: 'D' + i, color: i }); cs.push(c);
  }
  return { g, cs, run: (s) => { for (let k = 0; k < Math.round(s / DT); k++) g.step(); } };
}

for (const [label, msg, modus, sprache, bots] of [
  ['Fliegen', { t: 'trainingStart', startMission: 'training_fliegen' }, 'training_fliegen', false, 0],
  ['Captain Befehlstafel', { t: 'trainingStart', startMission: 'training_captain', trainingSprache: false }, 'training_captain', false, 3],
  ['Captain mit Sprache', { t: 'trainingStart', startMission: 'training_captain', trainingSprache: true }, 'training_captain', true, 3],
]) {
  section('Direktstart ' + label, () => {
    const { g, cs, run } = raum(1);
    ok(g.phase === 'lobby' && !g.players[0].ready, 'Ausgang: Lobby-Phase, nicht bereit');
    g.handleMessage(cs[0], msg);
    ok(g.phase === 'play', 'ohne Lobby-Zwischenschritt: sofort phase play (' + g.phase + ')');
    run(2);
    ok(g.phase === 'play' && g.arena && g.arena.kind === modus && g.arena.training.sprache === sprache, 'Modus ' + modus + ', Sprache ' + sprache);
    ok(g.lobbyOpts.startMission === modus && g.lobbyOpts.world === null, 'lobbyOpts folgen dem Modus (Wiederholen nach dem Training bleibt im Modus)');
    const bs = g.players.filter((p) => p.bot);
    ok(bs.length === bots, bots + ' Bots (' + bs.length + ')');
    const mensch = g.players.find((p) => !p.bot);
    if (modus === 'training_captain') ok(/captain/.test(JSON.stringify(mensch.console)), 'Mensch an der Captain-Konsole (' + JSON.stringify(mensch.console) + ')');
    ok(g.mission.activeId === (modus === 'training_fliegen' ? 'tra_fliegen' : sprache ? 'tra_captain_sprache' : 'tra_captain'), 'Trainingsbuch aktiv (' + g.mission.activeId + ')');
    ok(g.errors === 0, 'g.errors 0 (' + g.errors + ')');
  });
}

section('Grenzen', () => {
  const z = raum(2);
  z.g.handleMessage(z.cs[0], { t: 'trainingStart', startMission: 'training_fliegen' });
  ok(z.g.phase === 'lobby', 'zwei Menschen: bleibt in der Lobby (' + z.g.phase + ')');
  ok(z.g.lobbyOpts.startMission !== 'training_fliegen' && z.g.players.every((p) => !p.ready), 'Raum unverändert (Modus nicht gesetzt, niemand bereit)');
  ok(z.cs[0].inbox.some((m) => /Ein-Spieler-Modus/.test(JSON.stringify(m))), 'Hinweis „Ein-Spieler-Modus“ kommt an');
  ok(z.cs[0].inbox.some((m) => /Ein-Spieler-Modus/.test(JSON.stringify(m)) && m.dur >= 6), 'TRA-04 B O2: der Hinweis trägt eine Anzeigedauer von mindestens 6 s (dur)');
  { // TRA-02: B ist bereit, A sendet trainingStart: nur A bekommt den Hinweis, B bleibt bereit (kein refuseStart)
    const y = raum(2); y.g.handleMessage(y.cs[1], { t: 'ready', ready: true });
    const hinweis = (c) => c.inbox.some((m) => /Ein-Spieler-Modus/.test(JSON.stringify(m)));
    ok(y.g.phase === 'lobby' && y.g.players[1].ready === true && !y.g.players[0].ready, 'Ausgang: nur B bereit, Lobby');
    y.g.handleMessage(y.cs[0], { t: 'trainingStart', startMission: 'training_fliegen' });
    ok(y.g.phase === 'lobby' && y.g.lobbyOpts.startMission !== 'training_fliegen', 'zwei Menschen, B bereit: bleibt Lobby, Modus nicht gesetzt');
    ok(y.g.players[1].ready === true, 'B bleibt bereit (Bereitschaft anderer unberührt)');
    ok(hinweis(y.cs[0]) && !hinweis(y.cs[1]), 'Hinweis nur an den Absender A, B bekommt keinen');
  }
  const a = raum(1); a.g.handleMessage(a.cs[0], { t: 'trainingStart', startMission: 'arena_space' });
  ok(a.g.phase === 'lobby' && a.g.lobbyOpts.startMission !== 'arena_space', 'kein Trainingsmodus: ignoriert (andere Modi starten nicht über diesen Weg)');
  const b = raum(1); b.g.handleMessage(b.cs[0], { t: 'trainingStart' }); b.g.handleMessage(b.cs[0], { t: 'trainingStart', startMission: 42 });
  ok(b.g.phase === 'lobby', 'ohne/mit falschem Modus: ignoriert');
  const c = raum(1); c.g.handleMessage(c.cs[0], { t: 'trainingStart', startMission: 'training_fliegen' }); c.run(1);
  const runId = c.g.runId; c.g.handleMessage(c.cs[0], { t: 'trainingStart', startMission: 'training_captain', trainingSprache: true }); c.run(1);
  ok(c.g.phase === 'play' && c.g.runId === runId && c.g.arena.kind === 'training_fliegen', 'in laufender Partie ignoriert (kein Neustart, kein Moduswechsel)');
  ok(c.g.lobbyOpts.startMission === 'training_fliegen' && c.g.lobbyOpts.trainingSprache === false, 'in laufender Partie: lobbyOpts unverändert (Modus und Sprachwahl werden nicht überschrieben)');
  const d = raum(1); d.g.lobbyOpts.world = 'w-fremd'; d.g.handleMessage(d.cs[0], { t: 'trainingStart', startMission: 'training_fliegen' });
  ok(d.g.phase === 'play' && d.g.arena.kind === 'training_fliegen', 'ein vorher gewählter Weltstand setzt das Training nicht fort (Direktstart verwirft ihn)');
  ok(d.g.lobbyOpts.world === null, 'Direktstart setzt lobbyOpts.world auf null (' + JSON.stringify(d.g.lobbyOpts.world) + ')');
  const e = raum(1); e.g.handleMessage(e.cs[0], { t: 'trainingStart', startMission: 'training_fliegen', trainingSprache: true });
  ok(e.g.lobbyOpts.trainingSprache === false, 'Fliegen kennt keine Sprachwahl: trainingSprache bleibt false');
});

section('Verbindungsabbruch', () => {   // TRA-02: removeConnection ist unverändert (TRA-01-Verhalten): Partie läuft ohne Verbindung weiter, 'hello' mit gleicher clientId übernimmt den Spieler wieder
  const { g, cs, run } = raum(1);
  g.handleMessage(cs[0], { t: 'trainingStart', startMission: 'training_captain', trainingSprache: true }); run(1);
  const kind = g.arena.kind, runId = g.runId, mensch = g.players.find((p) => !p.bot);
  g.removeConnection(cs[0]);
  ok(g.phase === 'play' && g.runId === runId && g.arena.kind === kind, 'a) Trennen in der Trainingspartie: Partie läuft weiter (phase ' + g.phase + ')');
  ok(g.players.includes(mensch) && mensch.connected === false, 'a) Spieler bleibt im Raum, nur getrennt');
  run(5);
  ok(g.errors === 0 && g.phase === 'play', 'a) fünf Sekunden Ticks ohne Fehler (g.errors ' + g.errors + ')');
  const c2 = { inbox: [], send(m) { this.inbox.push(m); }, sendRaw(s) { this.send(JSON.parse(s)); } };
  g.addConnection(c2); g.handleMessage(c2, { t: 'hello', clientId: 'D0', name: 'D0', color: 0 }); run(1);
  const wieder = g.players.find((p) => !p.bot && p.connected);
  ok(wieder === mensch && g.players.filter((p) => !p.bot).length === 1, 'b) Wiederverbinden mit gleicher clientId: derselbe Spieler');
  ok(g.phase === 'play' && g.runId === runId && g.arena.kind === kind, 'b) Trainingspartie unverändert (phase ' + g.phase + ', ' + g.arena.kind + ')');
  ok(g.players.filter((p) => p.bot).length === 3, 'b) Bots unverändert 3');
  run(3); ok(g.errors === 0, 'b) weiter fehlerfrei');
  // c) Trennen vor dem Start (Lobby), danach neue Verbindung
  const l = raum(1);
  l.g.handleMessage(l.cs[0], { t: 'lobbyOpt', startMission: 'training_captain', trainingSprache: true });
  l.g.removeConnection(l.cs[0]);
  ok(l.g.phase === 'lobby' && l.g.lobbyOpts.trainingSprache === false, 'c) Lobby leer: trainingSprache zurückgesetzt');
  const c3 = { inbox: [], send(m) { this.inbox.push(m); }, sendRaw(s) { this.send(JSON.parse(s)); } };
  l.g.addConnection(c3); l.g.handleMessage(c3, { t: 'hello', clientId: 'N1', name: 'N1', color: 0 });
  l.g.handleMessage(c3, { t: 'trainingStart', startMission: 'training_captain', trainingSprache: false }); l.run(1);
  ok(l.g.phase === 'play' && l.g.arena.kind === 'training_captain' && l.g.arena.training.sprache === false, 'c) trainingStart der neuen Verbindung startet normal, ohne Altlast Sprache');
  ok(l.g.errors === 0, 'c) g.errors 0');
});

section('Gegenrichtung: der Lobby-Weg bleibt', () => {
  for (const [modus, test] of [['training_fliegen', (g) => g.arena.kind === 'training_fliegen'], ['arena_space', (g) => g.arena && g.arena.kind === 'arena_space'], ['m1', (g) => !g.arena || !/^training_/.test(g.arena.kind || '')]]) {
    const { g, cs, run } = raum(1);
    g.handleMessage(cs[0], { t: 'lobbyOpt', startMission: modus });
    ok(g.phase === 'lobby', modus + ': nach lobbyOpt noch Lobby (kein Direktstart)');
    g.handleMessage(cs[0], { t: 'ready', ready: true }); run(1);
    ok(g.phase === 'play' && test(g), modus + ': ready startet wie bisher');
  }
  const l = raum(1); l.g.handleMessage(l.cs[0], { t: 'lobbyOpt', startMission: 'labor' }); l.g.handleMessage(l.cs[0], { t: 'ready', ready: true }); l.run(1);
  ok(l.g.phase === 'play' && l.g.lobbyOpts.startMission === 'labor', 'labor: Lobby-Weg unverändert (phase ' + l.g.phase + ')');
});

// TRA-04 B O7: Debug-Befehl flag <name> <wert>: nur mit Debug-Schalter und in laufender Partie
section('Debug-Befehl flag (nur mit Debug, nicht in der Lobby)', () => {
  const sende = (r, args) => r.g.handleMessage(r.cs[0], { t: 'debug', cmd: 'flag', args });
  const hinweis = (r, re) => r.cs[0].inbox.some((m) => re.test(JSON.stringify(m)));
  { const r = raum(1, false); r.g.handleMessage(r.cs[0], { t: 'trainingStart', startMission: 'training_fliegen' }); r.run(1);
    sende(r, 'trainingFertig true');
    ok(r.g.mission.flags.trainingFertig === false && hinweis(r, /Debug-Befehle sind deaktiviert/), 'ohne Debug (Produktivbetrieb): abgelehnt, Flag trainingFertig bleibt false, Hinweis "deaktiviert"');
    sende(r, 'neu 5'); ok(!('neu' in r.g.mission.flags), 'ohne Debug: auch kein neues Flag'); }
  { const r = raum(1); sende(r, 'trainingFertig true');
    ok(r.g.phase === 'lobby' && hinweis(r, /Erst das Spiel starten\./) && !('trainingFertig' in r.g.mission.flags && r.g.mission.flags.trainingFertig === true), 'mit Debug in der Lobby-Phase: "Erst das Spiel starten.", nichts gesetzt'); }
  { const r = raum(1); r.g.handleMessage(r.cs[0], { t: 'trainingStart', startMission: 'training_fliegen' }); r.run(1);
    sende(r, 'trainingFertig true');
    ok(r.g.mission.flags.trainingFertig === true && hinweis(r, /Flag trainingFertig = true/), 'mit Debug in der Partie: trainingFertig true gesetzt, Rückmeldung an den Absender');
    sende(r, 'trainingFertig false'); ok(r.g.mission.flags.trainingFertig === false, 'false gesetzt');
    sende(r, 'zaehler 7'); sende(r, 'minus -2.5'); sende(r, 'text Hallo Welt');
    ok(r.g.mission.flags.zaehler === 7 && r.g.mission.flags.minus === -2.5 && r.g.mission.flags.text === 'Hallo Welt', 'Zahl, negative Kommazahl und Text (Rest der Zeile) als Wert');
    const vorher = JSON.stringify(r.g.mission.flags);
    sende(r, 'nurName'); sende(r, ''); sende(r, '__proto__.x 1'); sende(r, 'a-b 1');
    for (const nm of ['constructor', 'hasOwnProperty', 'toString', 'valueOf', '__proto__', 'isPrototypeOf']) sende(r, nm + ' 1');
    ok(Object.getPrototypeOf(r.g.mission.flags) === Object.prototype && Object.keys(r.g.mission.flags).join() === Object.keys(JSON.parse(vorher)).join() && typeof r.g.mission.flags.constructor === 'function', 'Namen aus Object.prototype (constructor, hasOwnProperty, toString, __proto__ …) werden abgelehnt, nichts überschrieben');
    ok(JSON.stringify(r.g.mission.flags) === vorher && hinweis(r, /flag <name> <wert>/), 'fehlender Wert oder ungültiger Name: Hinweis zur Syntax, Flags unverändert');
    r.run(3); ok(r.g.errors === 0, 'g.errors 0 (' + r.g.errors + ')'); }
  { const gsrc = fs.readFileSync(path.join(__dirname, '../server/game.js'), 'utf8');
    ok(/case 'flag': err = this\.phase === 'lobby' \? 'Erst das Spiel starten\.' : Training\.debugFlagSetzen\(this, p, argList\(msg\)\); break;/.test(gsrc), 'game.js: ein dünnes case in onDebug (Logik in training.js, hinter dem Debug-Schalter)'); }
});

section('Client: nur die Trainingskacheln senden trainingStart', () => {
  const src = fs.readFileSync(path.join(__dirname, '../public/js/menue.js'), 'utf8');
  ok((src.match(/TRAINING_START\(\)/g) || []).length === 1, 'genau eine Stelle sendet trainingStart (trainingNachricht)');
  ok(/const modus = modusVon\(e\), msg = \{ t: LOBBY_OPT\(\), startMission: modus, world: null \}/.test(src), 'normale Menüeinträge senden weiter lobbyOpt');
  const P = require('../shared/protocol.js');
  ok(P.C.TRAINING_START === 'trainingStart', 'Protokoll: C.TRAINING_START');
});

console.log('\n' + (fails ? fails + ' FEHLER von ' + n : 'alle ' + n + ' bestanden'));
process.exit(fails ? 1 : 0);
