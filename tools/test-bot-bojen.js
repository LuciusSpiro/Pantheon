'use strict';
// BOT-06 C2: Kurs auf Bojen (nav.kurs ziel boje:<kante> / boje:naechste, server/bots/navziel.js, annahme.js, mannschaft.js). Echtes Game mit Server-Bot, Befehle ueber bot.befehl.
//  1. Kurs auf eine bekannte Sprungboje (per Sprache/Text): Flug, Ankunft im Ring (Abstand und Geschwindigkeit gemessen), jump.dest durch die Sprungpunkt-Automatik, danach nennt die "Sprung"-Rueckfrage diesen Sektor und ja springt
//  2. unbekannte, fremde und kaputte Ziele: kein_ziel bzw. argument; hex:/objekt: per Sprache weiter abgelehnt, per Taste wie bisher kein_ziel; menu/taste duerfen boje:<kante>
//  3. boje:naechste: die naechste Boje, an der man nicht schon steht (Sprungboje und Navigationsboje getrennt geprueft), festgelegt bei der Annahme; Flug zur Navigationsboje
//  4. Sprungziel des Captains und Kurs auf eine Boje; Status-Text
//   node tools/test-bot-bojen.js
//   Mutationsproben: BOT_NAV_MUT=<name> node tools/test-bot-bojen.js (muss rot sein, Namen und Wirkung in tools/mutation-bot-befehle-nav.js)
const fs = require('fs');
const os = require('os');
const path = require('path');
process.chdir(path.join(__dirname, '..'));
const { Game } = require('../server/game.js');
const Station = require('../server/sim/station.js');
const Sprung = require('../server/sim/sprung.js');
const Space = require('../server/sim/space.js');
const BotSpieler = require('../server/bots/spieler.js');
const Lauf = require('../server/bots/lauf.js');
const Rueckfrage = require('../server/bots/rueckfrage.js');
const Navziel = require('../server/bots/navziel.js');
const Sektoren = require('../shared/sektoren.js');
const Locations = require('../shared/locations.js');
const Config = require('../shared/config.js');
const { STOP } = require('../server/bots/kern.js');

// Mutationsproben (BOT_NAV_MUT, Namen und Wirkung in tools/mutation-bot-befehle-nav.js): jede muss diesen Test rot machen
const MUT = process.env.BOT_NAV_MUT || '';
if (MUT === 'boje_unbekannt_angenommen') { const alt = Navziel.aufloesen; Navziel.aufloesen = function (game, name) { const r = alt.apply(this, arguments); const m = /^boje:(\d{4}-\d{4})$/.exec(String(name)); return r || (m ? { art: 'boje', kante: m[1] } : null); }; }   // jede Kante gilt als Boje
if (MUT === 'naechste_ohne_radius') {   // boje:naechste nimmt die naechste Boje, auch die, an der man steht
  const alt = Navziel.aufloesen;
  Navziel.aufloesen = function (game, name) {
    if (name !== 'boje:naechste') return alt.apply(this, arguments);
    const sh = game.ship, l = Locations.get(game.ship.scene); let best = null;
    for (const b of Sprung.jpSnapshot(game)) { const d = Math.hypot(b.x - sh.x, b.y - sh.y); if (!best || d < best.d) best = { d, z: { art: 'boje', kante: b.k } }; }
    for (const b of (l.scene.bojen || [])) { const d = Math.hypot(b.x - sh.x, b.y - sh.y); if (!best || d < best.d) best = { d, z: { art: 'fest', x: b.x, y: b.y } }; }
    return best ? best.z : null;
  };
}

let fails = 0, n = 0;
const ok = (c, t) => { n++; if (c) console.log('  ok   ' + t); else { fails++; console.log('  FEHLER ' + t); } };
const section = (t) => console.log('\n' + t);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pantheon-botboje-'));
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* egal */ } });
let seq = 0;

// ---------- Aufbau (wie test-bot-rueckfrage.js) ----------
const mkConn = () => ({ inbox: [], send(o) { this.inbox.push(o); }, sendRaw(s) { this.inbox.push(JSON.parse(s)); } });
let rf = 1e12;
Rueckfrage.setzeUhr(() => rf);
function partie(seed) {
  const dir = path.join(TMP, 'w' + (++seq)); fs.mkdirSync(dir, { recursive: true });
  const g = new Game({ noStore: true, worlds: true, worldSaveSync: true, worldDir: dir, seed: seed || 7, env: { MISSION_SOURCE: 'fallback', SPIELLEITER_LLM: 'off', REGIE_DIR: path.join(TMP, 'regie') }, log: () => {} });
  g.botZufall = (() => { let a = 42; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
  const c = mkConn(); g.addConnection(c);
  g.handleMessage(c, { t: 'hello', clientId: 'K0', name: 'K0', color: 0 });
  BotSpieler.botHinzufuegen(g, null, 'navigation');
  BotSpieler.botHinzufuegen(g, null, 'technik');
  g.lobbyOpts.startMission = 'free';
  g.handleMessage(c, { t: 'ready', ready: true });
  g.space.enemies = []; g.C.reise.neutralChance = 0; g.C.reise.neutralPlus = 0;
  const P = { g, c, uhr: 1e12, ereignisse: [] };
  const me = g.missionEvent.bind(g);
  g.missionEvent = (name, d) => { if (name === 'botBefehl') P.ereignisse.push(d); return me(name, d); };
  lauf(P, 30, () => Station.stationOf(bot(P)) === 'helm'); lauf(P, 1);
  g.explore.erkunde('0306'); g.explore.erkunde('0406'); g.explore.erkunde('0205');
  return P;
}
const lauf = (P, sec, bis) => { const g = P.g; const t1 = g.time + sec; while (g.time < t1) { g.step(); if (g.wantsSnapshot()) g.snapshot(); if (bis && bis()) return true; } return bis ? !!bis() : true; };
const bot = (P) => P.g.players.find((p) => p.bot && p.rolle === 'navigation');
const agent = (P) => Lauf.agent(P.g, bot(P));
function setze(P, x, y) { const s = P.g.ship; s.docked = false; s.dockedAt = null; s.dockArmed = true; s.x = x; s.y = y; s.angle = 0; s.vx = 0; s.vy = 0; s.speed = 0; s.helm.stage = STOP; s.helm.autoStop = false; lauf(P, 1.5); }
function sende(P, name, args, quelle, an) {
  P.uhr += 5000;
  const m = { t: 'bot.befehl', an: an || 'navigation', befehl: name, quelle: quelle || 'sprache' }; if (args !== undefined) m.args = args;
  const n0 = P.c.inbox.length; const echt = Date.now; Date.now = () => P.uhr;
  try { P.g.handleMessage(P.c, m); } finally { Date.now = echt; }
  const a = P.c.inbox.slice(n0).filter((x) => x.t === 'bot.antwort');
  return a.length === 1 ? a[0] : { textId: 'ANTWORTEN:' + a.length, status: '?' };
}
const kurs = (P, ziel, quelle) => sende(P, 'nav.kurs', { ziel }, quelle);
const name = (ort) => Locations.get(ort).name;
const kante = (P, hex) => Sektoren.kanteId(Sektoren.hexVonOrt(P.g.ship.scene), hex);
const befehl = (P) => agent(P).absicht.befehl;
const keineAbsicht = (P) => !befehl(P);
const abstand = (P, x, y) => Math.hypot(P.g.ship.x - x, P.g.ship.y - y);
const ANKUNFT_RING = (Config.sektoren || (Config.CONFIG && Config.CONFIG.sektoren) || {}).sprungpunktRadius || 250;
// Szenenwechsel fuer die Navigationsbojen (nur im Test: Szene betreten, Boje der Nachbarn bekannt)
function szene(P, ort) {
  Space.enterScene(P.g, ort, {});
  const hier = Sektoren.hexVonOrt(ort);
  for (const h of Sektoren.nachbarn(hier)) P.g.explore.markBoje(Sektoren.kanteId(hier, h));
  lauf(P, 30, () => Station.stationOf(bot(P)) === 'helm'); lauf(P, 1);
}

// ---------- 1 Kurs auf eine Sprungboje, Ankunft im Ring, Sprung ----------
section('1 Kurs auf eine bekannte Sprungboje: Flug, Ankunft im Ring, danach "Sprung" nennt diesen Sektor');
for (const q of ['sprache', 'text']) {
  const P = partie(7); const { g } = P;
  setze(P, 1344, 413);   // weit weg von jeder Sprungboje der Szene
  const K = kante(P, '0306');
  ok(Sprung.jpSnapshot(g).some((b) => b.k === K) && !g.ship.jump.dest, q + ': Vorbereitung: Boje ' + K + ' ist bekannt, kein Sprungziel');
  const a = kurs(P, 'boje:' + K, q);
  ok(a.status === 'ok' && a.textId === 'nav.kurs.ok' && befehl(P) && befehl(P).name === 'nav.kurs' && befehl(P).ziel.art === 'boje' && befehl(P).ziel.kante === K, q + ': nav.kurs ok, Absicht mit Ziel Sprungboje ' + K);
  ok(P.ereignisse.some((e) => e.befehl === 'nav.kurs' && e.args.ziel === 'boje:' + K && e.quelle === q), q + ': botBefehl-Ereignis mit Ziel und Quelle ' + q);
  const b = sende(P, 'bot.status', undefined, q, 'navigation');
  ok(/Boje/.test(b.text || ''), q + ': Status nennt die Boje (' + b.text + ')');
  const nachbar = Sprung.jpSnapshot(g).find((x) => x.k === K);
  ok(b.text === `Kurs auf Boje ${name(Sektoren.ortVonHex(nachbar.n))}.` && b.text.length <= 90, q + ': Status nennt den Sektor hinter der Boje (' + b.text + ')');
  const ziel = befehl(P).ziel;
  const angekommen = lauf(P, 150, () => keineAbsicht(P));
  ok(angekommen && agent(P).befehlGrund === 'angekommen', q + ': Absicht endet mit angekommen (' + agent(P).befehlGrund + ')');
  lauf(P, 6);
  const d = Sprung.abstandSprungpunkt(g, K), v = Math.hypot(g.ship.vx || 0, g.ship.vy || 0);
  console.log(`  Ankunft: Abstand zur Sprungboje ${d.toFixed(1)} px (Ring ${ANKUNFT_RING}), Ankunftsradius ${Navziel.ankunft(ziel)} px, Geschwindigkeit nach 6 s ${v.toFixed(1)}`);
  ok(d != null && d <= ANKUNFT_RING && d <= Navziel.ankunft(ziel) + 40, q + ': das Schiff steht im Ring der Boje (' + d.toFixed(1) + ' px <= ' + ANKUNFT_RING + ')');
  ok(v < 5, q + ': das Schiff steht (Geschwindigkeit ' + v.toFixed(2) + ')');
  ok(g.ship.jump.dest === 'splitter', q + ': die Sprungpunkt-Automatik hat das Sprungziel gesetzt (' + g.ship.jump.dest + ')');
  const s = sende(P, 'nav.sprung', { ziel: 'marke' }, q);
  ok(s.status === 'rueckfrage' && s.text === `Sprung nach ${name('splitter')}, bestätigen?`, q + ': "Sprung" fragt nach dem Sektor der Boje (' + s.text + ')');
  const j = sende(P, 'bot.bestaetigen', {}, q);
  ok(j.status === 'ok' && lauf(P, 150, () => g.ship.scene !== 'hafen') && g.ship.scene === 'splitter', q + ': ja springt in den Sektor der Boje (Szene ' + g.ship.scene + ')');
  ok(g.errors === 0, q + ': keine Spielfehler');
}

// ---------- 2 unbekannte, fremde, kaputte Ziele ----------
section('2 unbekannte, fremde und kaputte Ziele; hex: und objekt: per Sprache');
{
  const P = partie(7); const { g } = P; setze(P, 1344, 413);
  const hier = Sektoren.hexVonOrt(g.ship.scene);
  const bekannt = Sprung.jpSnapshot(g).map((b) => b.k);
  const unbekannt = Sektoren.nachbarn(hier).map((h) => Sektoren.kanteId(hier, h)).filter((k) => !bekannt.includes(k));
  for (const [text, k] of [['fremde Kante (nicht dieser Sektor)', '0306-0406'], ['Kante ohne Bezug', '0204-0205'], ...unbekannt.map((u) => ['Nachbarkante mit unbekannter Boje', u])]) {
    const a = kurs(P, 'boje:' + k, 'sprache');
    ok(a.status === 'abgelehnt' && a.textId === 'nav.kurs.abgelehnt.kein_ziel' && keineAbsicht(P), text + ' ' + k + ': abgelehnt kein_ziel, keine Absicht');
  }
  console.log('  Nachbarkanten ohne bekannte Boje in dieser Szene: ' + (unbekannt.length ? unbekannt.join(',') : 'keine'));
  for (const z of ['boje:', 'boje:xyz', 'boje:03060406', 'boje:0306-040', 'boje:0306-0406-1', 'boje:Naechste', 'boje: naechste', 'hex:0306', 'objekt:feind', 'hex:0306-0406']) {
    const a = kurs(P, z, 'sprache');
    ok(a.status === 'abgelehnt' && a.textId === 'nav.kurs.abgelehnt.argument' && keineAbsicht(P), z + ' per Sprache: abgelehnt argument');
  }
  ok(kurs(P, 'hex:0306', 'text').textId === 'nav.kurs.abgelehnt.argument' && kurs(P, 'objekt:feind', 'text').textId === 'nav.kurs.abgelehnt.argument', 'hex:/objekt: auch per Text: argument');
  ok(kurs(P, 'hex:0306', 'taste').textId === 'nav.kurs.abgelehnt.kein_ziel' && keineAbsicht(P), 'hex: per Taste wie bisher angenommen und mit kein_ziel abgelehnt (kein Ziel in der Szene)');
  const K = kante(P, '0306');
  const m = kurs(P, 'boje:' + K, 'menu');
  ok(m.status === 'ok' && befehl(P) && befehl(P).ziel.kante === K, 'menu: boje:<kante> gilt fuer jede Quelle (Menue/Taste/Sprache/Text)');
  const t = kurs(P, 'boje:naechste', 'taste');
  ok(t.status === 'ok', 'taste: boje:naechste ok');
  ok(sende(P, 'nav.abstand', { ziel: 'boje:naechste' }, 'sprache').textId === 'nav.abstand.abgelehnt.argument' && sende(P, 'nav.andocken', { ziel: 'boje:' + K }, 'sprache').textId === 'nav.andocken.abgelehnt.argument', 'Bojen sind nur Ziele von nav.kurs (nav.abstand, nav.andocken: argument)');
  ok(g.errors === 0, 'keine Spielfehler');
}

// ---------- 3 naechste Boje ----------
section('3 boje:naechste: die naechste Boje, an der man nicht schon steht (Sprungboje und Navigationsboje)');
{
  // Sektor hafen: nur Sprungbojen (Szene ohne Navigationsbojen)
  const P = partie(7); const { g } = P;
  const jp = Sprung.jpSnapshot(g); const K = kante(P, '0306'); const bp = jp.find((b) => b.k === K);
  const R = Navziel.ankunft({ art: 'boje' });
  const naechste = (x, y, ausser) => jp.filter((b) => Math.hypot(b.x - x, b.y - y) > R).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  ok(jp.length >= 3 && !((Locations.get(g.ship.scene).scene || {}).bojen || []).length, 'Vorbereitung: hafen hat ' + jp.length + ' bekannte Sprungbojen und keine Navigationsbojen');
  setze(P, bp.x - 300, bp.y);
  let a = kurs(P, 'boje:naechste', 'sprache');
  ok(a.status === 'ok' && befehl(P).ziel.art === 'boje' && befehl(P).ziel.kante === K && befehl(P).ziel.kante === naechste(g.ship.x, g.ship.y).k, 'Sprungboje 300 px entfernt: naechste Boje ist sie (' + (befehl(P) && befehl(P).ziel.kante) + ')');
  ok(befehl(P).args.ziel === 'boje:naechste' && befehl(P).ziel.kante === K, 'bei der Annahme auf eine feste Boje gesetzt (Absicht traegt ziel boje:naechste und die Kante)');
  const b = sende(P, 'bot.status', undefined, 'sprache', 'navigation');
  ok(/nächste Boje/.test(b.text || ''), 'Status: ' + b.text);
  lauf(P, 150, () => keineAbsicht(P)); lauf(P, 6);
  ok(Sprung.abstandSprungpunkt(g, K) <= ANKUNFT_RING && g.ship.jump.dest === 'splitter', 'angekommen im Ring von ' + K + ' (' + Sprung.abstandSprungpunkt(g, K).toFixed(1) + ' px), Sprungziel ' + g.ship.jump.dest);
  // an der Boje: die naechste ist eine andere
  setze(P, bp.x - 60, bp.y);
  const erw = naechste(g.ship.x, g.ship.y);
  a = kurs(P, 'boje:naechste', 'text');
  ok(erw && erw.k !== K && a.status === 'ok' && befehl(P).ziel.kante === erw.k, 'steht man 60 px an der Boje, ist die naechste nicht sie, sondern die naechste weiter weg (' + (befehl(P) && befehl(P).ziel.kante) + ', erwartet ' + (erw && erw.k) + ')');
  ok(Math.hypot(bp.x - g.ship.x, bp.y - g.ship.y) <= R, 'Vorbereitung gilt: die Lerche stand innerhalb des Ankunftsradius (' + R + ') der Boje ' + K);
}
{
  // Sektor tiberis: zwei Navigationsbojen und vier Sprungbojen
  const P = partie(7); const { g } = P; szene(P, 'tiberis');
  const nb = Locations.get('tiberis').scene.bojen; const jp = Sprung.jpSnapshot(g);
  ok(g.ship.scene === 'tiberis' && nb.length === 2 && jp.length >= 3, 'Vorbereitung: tiberis, ' + nb.length + ' Navigationsbojen, ' + jp.length + ' Sprungbojen');
  // a) naechste ist eine Navigationsboje
  const N1 = nb[0];
  setze(P, N1.x, N1.y + 300);
  const dMin = Math.min(...jp.map((b) => Math.hypot(b.x - g.ship.x, b.y - g.ship.y)), Math.hypot(nb[1].x - g.ship.x, nb[1].y - g.ship.y));
  ok(dMin > 300, 'Vorbereitung a: die Navigationsboje (300 px) ist die naechste Boje (naechste andere ' + dMin.toFixed(0) + ' px)');
  let a = kurs(P, 'boje:naechste', 'sprache');
  ok(a.status === 'ok' && befehl(P).ziel.art === 'fest' && befehl(P).ziel.x === N1.x && befehl(P).ziel.y === N1.y, 'a) Navigationsboje als festes Ziel (Punkt ' + N1.x + ',' + N1.y + ')');
  lauf(P, 150, () => keineAbsicht(P)); lauf(P, 4);
  const dn = abstand(P, N1.x, N1.y);
  console.log(`  Ankunft Navigationsboje: Abstand ${dn.toFixed(1)} px (Ankunftsradius ${Navziel.ankunft({ art: 'fest' })})`);
  ok(agent(P).befehlGrund === 'angekommen' && dn <= Navziel.ankunft({ art: 'fest' }) + 40, 'a) Flug zur Navigationsboje endet mit angekommen (' + dn.toFixed(1) + ' px)');
  // b) naechste ist eine Sprungboje
  const S1 = jp.find((b) => b.k === Sektoren.kanteId('0303', '0304'));
  setze(P, S1.x, S1.y - 300);
  const dAndere = Math.min(Math.hypot(nb[0].x - g.ship.x, nb[0].y - g.ship.y), Math.hypot(nb[1].x - g.ship.x, nb[1].y - g.ship.y), ...jp.filter((b) => b !== S1).map((b) => Math.hypot(b.x - g.ship.x, b.y - g.ship.y)));
  ok(dAndere > 300, 'Vorbereitung b: die Sprungboje 0303-0304 (300 px) ist die naechste (naechste andere ' + dAndere.toFixed(0) + ' px)');
  a = kurs(P, 'boje:naechste', 'sprache');
  ok(a.status === 'ok' && befehl(P).ziel.art === 'boje' && befehl(P).ziel.kante === S1.k, 'b) Sprungboje ' + S1.k + ' als Ziel');
  lauf(P, 150, () => keineAbsicht(P)); lauf(P, 6);
  ok(Sprung.abstandSprungpunkt(g, S1.k) <= ANKUNFT_RING && g.ship.jump.dest === Sektoren.ortVonHex('0304'), 'b) im Ring der Sprungboje (' + Sprung.abstandSprungpunkt(g, S1.k).toFixed(1) + ' px), Sprungziel ' + g.ship.jump.dest);
  // c) an der Navigationsboje: die naechste ist eine andere
  setze(P, N1.x + 80, N1.y);
  a = kurs(P, 'boje:naechste', 'text');
  const z = a.status === 'ok' && befehl(P).ziel;
  ok(z && !(z.art === 'fest' && z.x === N1.x && z.y === N1.y), 'c) steht man 80 px an der Navigationsboje, ist die naechste eine andere Boje (' + JSON.stringify(z) + ')');
  // d) nichts ausser der Boje, an der man steht: kein_ziel
  const alt = Navziel.aufloesen;   // eine Szene mit genau einer Boje, an der man steht
  const jpAlt = Sprung.jpSnapshot, scene = Locations.get('tiberis').scene, bojenAlt = scene.bojen;
  scene.bojen = [{ x: N1.x, y: N1.y }]; Sprung.jpSnapshot = () => [];
  try {
    setze(P, N1.x + 50, N1.y);
    const e = kurs(P, 'boje:naechste', 'sprache');
    ok(e.status === 'abgelehnt' && e.textId === 'nav.kurs.abgelehnt.kein_ziel', 'd) steht man an der einzigen Boje: kein_ziel (nicht dieselbe Boje)');
    scene.bojen = []; const e2 = kurs(P, 'boje:naechste', 'sprache');
    ok(e2.textId === 'nav.kurs.abgelehnt.kein_ziel', 'd) keine Boje in der Szene: kein_ziel');
  } finally { scene.bojen = bojenAlt; Sprung.jpSnapshot = jpAlt; }
  ok(Navziel.aufloesen === alt && g.errors === 0, 'keine Spielfehler');
}

// ---------- 4 Sprungziel des Captains ----------
section('4 Sprungziel des Captains und Kurs auf eine Boje');
{
  const P = partie(7); const { g } = P; setze(P, 1344, 413);
  const K = kante(P, '0306');
  Sprung.selectDest(g, '0205'); lauf(P, 1);
  const wahl = g.ship.jump.dest;
  kurs(P, 'boje:' + K, 'sprache');
  lauf(P, 150, () => keineAbsicht(P)); lauf(P, 6);
  const dest = g.ship.jump.dest;
  console.log(`  Captain-Wahl ${wahl}, nach Ankunft an der Boje ${K} (Ring) steht jump.dest auf ${dest}`);
  ok(Sprung.abstandSprungpunkt(g, K) <= ANKUNFT_RING && !!dest, 'im Ring der Boje, Sprungziel gesetzt (' + dest + ')');
  const s = sende(P, 'nav.sprung', { ziel: 'marke' }, 'sprache');
  ok(s.status === 'rueckfrage' && s.text === `Sprung nach ${name(dest)}, bestätigen?`, '"Sprung" fragt nach dem Ziel, das das Spiel gesetzt hat (' + s.text + ')');
  ok(g.errors === 0, 'keine Spielfehler');
}

console.log(`\ntest-bot-bojen: ${n - fails}/${n} ok`);
process.exit(fails ? 1 : 0);
