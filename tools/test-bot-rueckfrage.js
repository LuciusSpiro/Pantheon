'use strict';
// BOT-06 A: Rueckfrage bei "Livia, Sprung" (server/bots/rueckfrage.js, annahme.js, navigation.js sprungPruefen). Echtes Game mit Server-Bot, Befehle ueber bot.befehl.
//  1. Sprache/Text oeffnen eine Rueckfrage (Status rueckfrage, Text mit Sektorname), das Schiff springt nicht, kein botBefehl-Ereignis; bot.bestaetigen fuehrt aus (nav.sprung.ok, Absicht, Ereignis mit quelle sprache/text)
//  2. bot.verwerfen, Ablauf nach 12 s (Uhr austauschbar), jeder andere Befehl (auch nav.sprung per Taste) verwirft, eine neue Rueckfrage ersetzt die alte, bestaetigen/verwerfen ohne Rueckfrage
//  3. veraltet (Sprungziel geaendert), Schnellsprung (Text mit Spruengezahl)
//  4. kein Ziel / nicht jetzt: keine Rueckfrage, konkreter Text; Sprungboje in Reichweite (Automatik), Captain-Wahl an der Boje
//  5. menu/taste unveraendert: sofort ok, keine Rueckfrage; Notsprung bleibt unberuehrt
//  6. BOT-06 C1: Faltsprung / Schnellsprung per Sprache (art falt | schnell): ein Hop bzw. ganze Route, keine_route ohne Route, art bis zur Ausfuehrung, veraltet bei Routenverlust
//   node tools/test-bot-rueckfrage.js
//   Mutationsproben: BOT_NAV_MUT=<name> node tools/test-bot-rueckfrage.js (muss rot sein, Namen und Wirkung in tools/mutation-bot-befehle-nav.js)
const fs = require('fs');
const os = require('os');
const path = require('path');
process.chdir(path.join(__dirname, '..'));
const { Game } = require('../server/game.js');
const Station = require('../server/sim/station.js');
const Sprung = require('../server/sim/sprung.js');
const BotSpieler = require('../server/bots/spieler.js');
const Lauf = require('../server/bots/lauf.js');
const Rueckfrage = require('../server/bots/rueckfrage.js');
const Sektoren = require('../shared/sektoren.js');
const Locations = require('../shared/locations.js');
const Config = require('../shared/config.js');
const GRUENDE = require('../content/bots/gruende.json');
const TEXTE = require('../content/bots/texte.json');
const { STOP } = require('../server/bots/kern.js');

// Mutationsproben (BOT_NAV_MUT, Namen und Wirkung in tools/mutation-bot-befehle-nav.js): jede muss diesen Test rot machen
const MUT = process.env.BOT_NAV_MUT || '';
const Befehle = require('../server/bots/befehle/index.js');
const Navziel = require('../server/bots/navziel.js');
if (MUT === 'sprache_direkt') { const alt = Rueckfrage.oeffnen; Rueckfrage.oeffnen = function (game, spieler, bot, befehl, args) { const r = alt.apply(this, arguments); Befehle.REGISTER.navigation['nav.sprung'](game, bot, args); return r; }; }   // Rueckfrage umgangen: die Sprache setzt die Absicht sofort
if (MUT === 'bestaetigen_ohne_rueckfrage') { const alt = Rueckfrage.bestaetigen; Rueckfrage.bestaetigen = function (game, spieler) { const r = alt.apply(this, arguments); const b = game.players.find((p) => p.bot && p.rolle === 'navigation'); return r || { botId: b.botId, befehl: 'nav.sprung', args: { ziel: 'marke' }, quelle: 'sprache', an: 'navigation', dest: game.ship.jump.dest, schnell: null }; }; }   // ja ohne offene Rueckfrage fuehrt aus
if (MUT === 'ablauf_ignoriert') Rueckfrage.setzeUhr = () => {};   // die Frist laeuft nicht ab (echte Uhr statt der des Tests)
if (MUT === 'anderer_befehl_verwirft_nicht') { const alt = Rueckfrage.verwerfen; Rueckfrage.verwerfen = function () { return /rueckfrageVerwerfen/.test(new Error().stack) ? alt.apply(this, arguments) : null; }; }   // nur bot.verwerfen verwirft, andere Befehle nicht
if (MUT === 'art_ignoriert') { const alt = Navziel.sprungBefehl; Navziel.sprungBefehl = function (game, art) { return alt.call(this, game, /sprungAusfuehren/.test(new Error().stack) ? undefined : art); }; }   // BOT-06 C1: die Ausfuehrung ignoriert die gemerkte art (immer wie ohne art)
if (MUT === 'schnell_ohne_route') { const alt = Navziel.sprungBefehl; Navziel.sprungBefehl = function (game, art) { return art === 'schnell' ? 'helm.schnellsprung' : alt.apply(this, arguments); }; }   // BOT-06 C1: Schnellsprung ohne Route wird nicht abgelehnt
if (MUT === 'veraltet_fehlt') { const alt = Rueckfrage.bestaetigen; Rueckfrage.bestaetigen = function (game, spieler) { const r = alt.apply(this, arguments); if (r) r.dest = game.ship.jump.dest; return r; }; }   // das gemerkte Ziel folgt dem aktuellen: keine veraltet-Pruefung

// BOT-06 C Nacharbeit: die Absicht traegt art/Endziel nicht festgenagelt (art wie im Befehl, Ziel weg): Ausfuehrung entscheidet neu nach der Lage
if (MUT === 'art_nicht_festgenagelt') { const { BotMannschaft } = require('../server/bots/mannschaft.js'); const alt = BotMannschaft.prototype.befehlSetzen; BotMannschaft.prototype.befehlSetzen = function (name, args, extra) { return alt.call(this, name, args, name === 'nav.sprung' ? Object.assign({}, extra, { art: args.art || null, ziel: null }) : extra); }; }

let fails = 0, n = 0;
const ok = (c, t) => { n++; if (c) console.log('  ok   ' + t); else { fails++; console.log('  FEHLER ' + t); } };
const section = (t) => console.log('\n' + t);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pantheon-botrf-'));
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* egal */ } });
let seq = 0;

// ---------- Aufbau (wie test-bot-befehle-nav.js) ----------
const mkConn = () => ({ inbox: [], send(o) { this.inbox.push(o); }, sendRaw(s) { this.inbox.push(JSON.parse(s)); } });
let rf = 1e12;   // Uhr der Rueckfrage (austauschbar: der 12-s-Ablauf wird ohne Warten geprueft)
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
const fern = (P) => { const p = Sprung.sprungpunkt(P.g, '0306'); setze(P, p.x - 500, p.y + 200); };   // weit weg von jeder Sprungboje
// bot.befehl mit stehender Rate-Uhr; liefert die eine Antwort
function sende(P, name, args, quelle, an) {
  P.uhr += 5000;
  const m = { t: 'bot.befehl', an: an || 'navigation', befehl: name, quelle: quelle || 'sprache' }; if (args !== undefined) m.args = args;
  const n0 = P.c.inbox.length; const echt = Date.now; Date.now = () => P.uhr;
  try { P.g.handleMessage(P.c, m); } finally { Date.now = echt; }
  const a = P.c.inbox.slice(n0).filter((x) => x.t === 'bot.antwort');
  return a.length === 1 ? a[0] : { textId: 'ANTWORTEN:' + a.length, status: '?' };
}
const sprung = (P, quelle) => sende(P, 'nav.sprung', { ziel: 'marke' }, quelle);
const ja = (P, quelle) => sende(P, 'bot.bestaetigen', {}, quelle);
const nein = (P, quelle) => sende(P, 'bot.verwerfen', {}, quelle);
const name = (ort) => Locations.get(ort).name;
const ortHex = (hex) => Sektoren.ortVonHex(hex);
const keineAbsicht = (P) => !agent(P).absicht.befehl;
const sprungEreignisse = (P) => P.ereignisse.filter((e) => e.befehl === 'nav.sprung');

// ---------- 1 Rueckfrage und Bestaetigung ----------
section('1 Sprache und Text: Rueckfrage statt Ausfuehrung, bot.bestaetigen fuehrt aus');
for (const q of ['sprache', 'text']) {
  const P = partie(7); const { g } = P; fern(P);
  Sprung.selectDest(g, '0306'); lauf(P, 1);
  const a = sprung(P, q);
  ok(a.status === 'rueckfrage' && a.textId === 'nav.sprung.rueckfrage' && a.befehl === 'nav.sprung' && a.botId === bot(P).botId, q + ': Antwort Status rueckfrage, textId nav.sprung.rueckfrage');
  ok(a.text === `Sprung nach ${name('splitter')}, bestätigen?` && a.text.length <= 90 && !/[\r\n]/.test(a.text), q + ': Text nennt den Sektor des Ziels (' + a.text + ')');
  lauf(P, 3);
  ok(keineAbsicht(P) && g.ship.scene === 'hafen' && sprungEreignisse(P).length === 0, q + ': das Schiff springt nicht, keine Absicht, kein botBefehl-Ereignis');
  ok(Rueckfrage.offen(g, g.players.find((p) => p.conn)) !== null, q + ': die Rueckfrage ist offen');
  const b = ja(P, q);
  ok(b.status === 'ok' && b.textId === 'nav.sprung.ok' && b.befehl === 'nav.sprung', q + ': ja -> Antwort nav.sprung.ok (normaler Weg)');
  ok(agent(P).absicht.befehl && agent(P).absicht.befehl.name === 'nav.sprung', q + ': die Absicht nav.sprung ist gesetzt');
  const e = sprungEreignisse(P);
  ok(e.length === 1 && e[0].quelle === q && e[0].an === 'navigation' && e[0].botId === bot(P).botId, q + ': botBefehl-Ereignis mit der urspruenglichen Quelle ' + q);
  ok(lauf(P, 150, () => g.ship.scene !== 'hafen') && g.ship.scene === 'splitter', q + ': der Bot springt nach Bestaetigung (Szene ' + g.ship.scene + ')');
  ok(Rueckfrage.offen(g, g.players.find((p) => p.conn)) === null && g.errors === 0, q + ': Rueckfrage geschlossen, keine Spielfehler');
}

// ---------- 2 Verwerfen, Ablauf, andere Befehle ----------
section('2 bot.verwerfen, Ablauf nach 12 s, andere Befehle verwerfen, Ersetzen, ohne Rueckfrage');
{
  const P = partie(7); const { g } = P; fern(P);
  Sprung.selectDest(g, '0306'); lauf(P, 1);
  sprung(P, 'sprache');
  const v = nein(P, 'sprache');
  ok(v.status === 'ok' && v.textId === 'bot.verwerfen.ok' && typeof v.text === 'string' && /verworfen/.test(v.text), 'verwerfen: Antwort bot.verwerfen.ok "' + v.text + '"');
  const j = ja(P, 'sprache');
  ok(j.status === 'abgelehnt' && j.textId === 'bot.bestaetigen.abgelehnt.keine_rueckfrage' && keineAbsicht(P), 'nach verwerfen: bestaetigen -> keine_rueckfrage, nichts ausgefuehrt');
  ok(nein(P, 'text').textId === 'bot.verwerfen.abgelehnt.keine_rueckfrage', 'verwerfen ohne Rueckfrage: keine_rueckfrage');
  // Ablauf
  const t0 = rf;
  sprung(P, 'sprache');
  rf = t0 + 11000;
  ok(Rueckfrage.offen(g, g.players.find((p) => p.conn)) !== null, 'nach 11 s ist die Rueckfrage noch offen');
  rf = t0 + 12001;
  const abl = ja(P, 'sprache');
  ok(abl.textId === 'bot.bestaetigen.abgelehnt.keine_rueckfrage' && keineAbsicht(P) && sprungEreignisse(P).length === 0, 'nach 12 s: bestaetigen -> keine_rueckfrage (abgelaufen), nichts ausgefuehrt');
  // anderer Befehl
  sprung(P, 'sprache');
  const st = sende(P, 'nav.stopp', undefined, 'sprache');
  ok(st.status === 'ok' && Rueckfrage.offen(g, g.players.find((p) => p.conn)) === null, 'nav.stopp verwirft die offene Rueckfrage');
  ok(ja(P, 'sprache').textId === 'bot.bestaetigen.abgelehnt.keine_rueckfrage' && keineAbsicht(P), 'danach ja: keine_rueckfrage, kein Sprung');
  sprung(P, 'sprache');
  sende(P, 'bot.status', undefined, 'sprache', 'alle');
  ok(Rueckfrage.offen(g, g.players.find((p) => p.conn)) === null, 'auch bot.status (anderer Befehl) verwirft');
  // neue ersetzt alte
  sprung(P, 'sprache'); const r0 = Rueckfrage.offen(g, g.players.find((p) => p.conn));
  sprung(P, 'text'); const r1 = Rueckfrage.offen(g, g.players.find((p) => p.conn));
  ok(r0 && r1 && r1 !== r0 && r1.quelle === 'text', 'eine neue nav.sprung-Rueckfrage ersetzt die alte (je Spieler hoechstens eine)');
  ok(ja(P, 'sprache').status === 'ok' && sprungEreignisse(P).length === 1 && sprungEreignisse(P)[0].quelle === 'text', 'bestaetigt wird die neue (Quelle text), genau ein Ereignis');
  ok(g.errors === 0, 'keine Spielfehler');
}

// ---------- 3 veraltet, Schnellsprung ----------
section('3 veraltet (Sprungziel geaendert), Schnellsprung');
{
  const P = partie(7); const { g } = P; fern(P);
  Sprung.selectDest(g, '0306'); lauf(P, 1);
  sprung(P, 'sprache');
  Sprung.selectDest(g, '0205'); lauf(P, 1);   // der Captain waehlt um (Wahl nicht ueber bot.befehl)
  const dest = g.ship.jump.dest;
  const a = ja(P, 'sprache');
  ok(dest && dest !== 'splitter' && a.status === 'abgelehnt' && a.textId === 'bot.bestaetigen.abgelehnt.veraltet' && keineAbsicht(P), 'Ziel geaendert: bestaetigen -> veraltet, nichts ausgefuehrt (neues Ziel ' + dest + ')');
  ok(Rueckfrage.offen(g, g.players.find((p) => p.conn)) === null && ja(P, 'sprache').textId === 'bot.bestaetigen.abgelehnt.keine_rueckfrage', 'bei veraltet ist die Rueckfrage weg');
  const b = sprung(P, 'sprache');
  ok(b.status === 'rueckfrage' && b.text === `Sprung nach ${name(dest)}, bestätigen?`, 'neue Rueckfrage nennt das neue Ziel (' + b.text + ')');
  ok(GRUENDE.befehle['bot.bestaetigen'].includes('veraltet') && GRUENDE.befehle['bot.bestaetigen'].includes('keine_rueckfrage') && GRUENDE.befehle['bot.verwerfen'].includes('keine_rueckfrage') && GRUENDE.gruende.veraltet === 'abgelehnt', 'gruende.json kennt veraltet und keine_rueckfrage');
}
{
  const P = partie(11); const { g } = P; fern(P);
  Sprung.selectDest(g, '0406'); lauf(P, 1);
  ok(!!g.reisePlan && g.reisePlan.hops.join() === '0306,0406', 'Vorbereitung: Route 0306,0406 vom Captain gewaehlt');
  const a = sprung(P, 'sprache');
  ok(a.status === 'rueckfrage' && a.text === `Schnellsprung nach ${name(ortHex('0406'))}, 2 Sprünge, bestätigen?` && a.text.length <= 90, 'Schnellsprung: Text mit Ziel und Spruengezahl (' + a.text + ')');
  const b = ja(P, 'sprache');
  ok(b.status === 'ok' && b.textId === 'nav.sprung.ok', 'bestaetigt: ok');
  lauf(P, 150, () => g.ship.scene !== 'hafen'); lauf(P, 12);
  ok(g.ship.scene === 'b7' && g.errors === 0, 'Schnellsprung laeuft ueber alle Hops (Szene ' + g.ship.scene + ')');
}
{
  // Route gewaehlt, die Lerche steht an einer anderen Boje (Sprungpunkt-Automatik setzt dest auf die Boje, reisePlan bleibt): gesprungen wird dorthin (helm.jump), nie helm.schnellsprung (haengt)
  for (const quelle of ['sprache', 'taste']) {
    const P = partie(11); const { g } = P; fern(P);
    Sprung.selectDest(g, '0406'); lauf(P, 1);
    const bp = Sprung.sprungpunkt(g, '0205'); setze(P, bp.x - 60, bp.y + 30); lauf(P, 1);
    const dest = g.ship.jump.dest;
    ok(!!g.reisePlan && dest === ortHex('0205') && dest !== ortHex(g.reisePlan.hops[0]), quelle + ': Vorbereitung: Route 0306,0406 steht, Sprungziel ist die Boje 0205 (' + dest + ')');
    const a = sprung(P, quelle);
    if (quelle === 'sprache') { ok(a.status === 'rueckfrage' && a.text === `Sprung nach ${name(dest)}, bestätigen?`, 'Rueckfrage nennt die Boje, keinen Schnellsprung (' + a.text + ')'); ok(ja(P, quelle).status === 'ok', 'ja: ok'); }
    else ok(a.status === 'ok' && a.textId === 'nav.sprung.ok', 'taste: sofort ok');
    const befehle = []; const cmd0 = agent(P).cmd.bind(agent(P)); agent(P).cmd = (c, x) => { befehle.push(c); return cmd0(c, x); };
    lauf(P, 90, () => g.ship.scene !== 'hafen');
    ok(g.ship.scene === dest && !g.reise && g.errors === 0, quelle + ': der Bot springt in den Boje-Sektor (' + g.ship.scene + ')');
    ok(befehle.includes('helm.jump') && !befehle.includes('helm.schnellsprung'), quelle + ': ausgefuehrt als helm.jump (' + [...new Set(befehle)].join(',') + ')');
  }
}

// ---------- 4 kein Ziel, Boje ----------
section('4 kein Ziel / Sprungboje in Reichweite / Wahl des Captains an der Boje');
{
  const P = partie(7); const { g } = P; fern(P);
  const a = sprung(P, 'sprache');
  ok(a.status === 'abgelehnt' && a.textId === 'nav.sprung.abgelehnt.kein_ziel' && a.text && /Sprungziel/.test(a.text) && /boje/i.test(a.text), 'kein Ziel und nicht auf der Boje: abgelehnt kein_ziel, konkreter Text (' + a.text + ')');
  ok(Rueckfrage.offen(g, g.players.find((p) => p.conn)) === null, 'keine Rueckfrage geoeffnet');
  ok(TEXTE['nav.sprung.abgelehnt.kein_ziel'].length === 2 && TEXTE['nav.sprung.abgelehnt.kein_ziel'].every((t) => /Sprungziel/.test(t) && /boje/i.test(t)), 'texte.json: kein_ziel nennt Sprungziel und Boje (beide Varianten)');
  ok(sprung(P, 'text').textId === 'nav.sprung.abgelehnt.kein_ziel', 'auch per Text');
}
{
  // Lerche im Radius einer Sprungboje, keine Wahl des Captains: die Automatik setzt j.dest
  const P = partie(7); const { g } = P;
  const p = Sprung.sprungpunkt(g, '0306'); setze(P, p.x - 100, p.y + 50);
  ok(g.ship.jump.dest === 'splitter' && !g.reisePlan, 'Vorbereitung: die Automatik hat die Boje als Ziel gesetzt (' + g.ship.jump.dest + ')');
  const a = sprung(P, 'sprache');
  ok(a.status === 'rueckfrage' && a.text === `Sprung nach ${name('splitter')}, bestätigen?`, 'an der Boje ohne Captain-Wahl: Rueckfrage nennt den Sektor der Boje (' + a.text + ')');
  const b = ja(P, 'sprache');
  ok(b.status === 'ok' && lauf(P, 150, () => g.ship.scene !== 'hafen') && g.ship.scene === 'splitter', 'ja: springt dorthin (Szene ' + g.ship.scene + ')');
}
{
  // Lerche steht an der Boje von 0306, der Captain hat 0206 gewaehlt: die Rueckfrage nennt das gewaehlte Ziel
  const P = partie(7); const { g } = P;
  const p = Sprung.sprungpunkt(g, '0306'); setze(P, p.x - 100, p.y + 50);
  Sprung.selectDest(g, '0205'); lauf(P, 1);
  const dest = g.ship.jump.dest;
  const a = sprung(P, 'sprache');
  ok(dest && dest !== 'splitter' && a.status === 'rueckfrage' && a.text === `Sprung nach ${name(dest)}, bestätigen?`, 'an der Boje mit anderer Captain-Wahl: Rueckfrage nennt das gewaehlte Ziel (' + a.text + ')');
}
{
  // nicht jetzt: Reise laeuft -> keine Rueckfrage
  const P = partie(7); const { g } = P; fern(P);
  Sprung.selectDest(g, '0306'); lauf(P, 1);
  g.reise = { aktiv: true };
  try {
    const a = sprung(P, 'sprache');
    ok(a.status === 'abgelehnt' && a.textId === 'nav.sprung.abgelehnt.nicht_jetzt' && Rueckfrage.offen(g, g.players.find((p) => p.conn)) === null, 'Reise laeuft: abgelehnt nicht_jetzt, keine Rueckfrage');
  } finally { g.reise = null; }
}

// ---------- 5 menu/taste unveraendert, Notsprung ----------
section('5 menu und taste springen sofort wie bisher; Notsprung bleibt unberuehrt');
{
  const P = partie(7); const { g } = P; fern(P);
  Sprung.selectDest(g, '0306'); lauf(P, 1);
  for (const q of ['menu', 'taste']) {
    const a = sprung(P, q);
    ok(a.status === 'ok' && a.textId === 'nav.sprung.ok' && Rueckfrage.offen(g, g.players.find((p) => p.conn)) === null, q + ': sofort ok, keine Rueckfrage');
  }
  ok(sprungEreignisse(P).length === 2 && sprungEreignisse(P).map((e) => e.quelle).join() === 'menu,taste', 'zwei botBefehl-Ereignisse mit Quelle menu und taste');
}
{
  // taste waehrend offener Rueckfrage: springt sofort und raeumt die Rueckfrage ab
  const P = partie(7); const { g } = P; fern(P);
  Sprung.selectDest(g, '0306'); lauf(P, 1);
  sprung(P, 'sprache');
  const a = sprung(P, 'taste');
  ok(a.status === 'ok' && a.textId === 'nav.sprung.ok' && Rueckfrage.offen(g, g.players.find((p) => p.conn)) === null && keineAbsicht(P) === false, 'taste bei offener Rueckfrage: ok (Shift+J bestaetigt), Rueckfrage weg');
  ok(ja(P, 'sprache').textId === 'bot.bestaetigen.abgelehnt.keine_rueckfrage' && sprungEreignisse(P).length === 1, 'danach ja: keine_rueckfrage, kein zweiter Sprung');
  const Katalog = require('../server/bots/annahme.js').KATALOG;
  ok(!Array.from(Katalog.keys()).some((k) => /not/i.test(k)) && sende(P, 'nav.notsprung', {}, 'sprache').status === 'abgelehnt', 'Notsprung ist kein Bot-Befehl (unbekannt), keine Rueckfrage');
  ok(g.errors === 0, 'keine Spielfehler');
}

// ---------- 7 Faltsprung und Schnellsprung (BOT-06 C1) ----------
section('7 Faltsprung / Schnellsprung: art wird gefragt, gemerkt und ausgefuehrt');
const sprungArt = (P, art, quelle) => sende(P, 'nav.sprung', { ziel: 'marke', art }, quelle || 'sprache');
const rfOffen = (P) => Rueckfrage.offen(P.g, P.g.players.find((p) => p.conn));
const mitBefehlen = (P) => { const a = agent(P); const l = []; const c0 = a.cmd.bind(a); a.cmd = (c, x) => { l.push(c); return c0(c, x); }; return l; };
{
  // Route 0306,0406 geplant, die Lerche steht an der Boje des ersten Hops: Faltsprung = ein Hop, die Route rueckt vor
  const P = partie(11); const { g } = P; fern(P);
  Sprung.selectDest(g, '0406'); lauf(P, 1);
  const bp = Sprung.sprungpunkt(g, '0306'); setze(P, bp.x - 60, bp.y + 30); lauf(P, 1);
  ok(!!g.reisePlan && g.reisePlan.hops.join() === '0306,0406' && g.ship.jump.dest === ortHex('0306'), 'Vorbereitung: Route 0306,0406, an der Boje des ersten Hops, Sprungziel ' + g.ship.jump.dest);
  const a = sprungArt(P, 'falt');
  ok(a.status === 'rueckfrage' && a.text === `Faltsprung nach ${name(ortHex('0306'))}, bestätigen?` && a.text.length <= 90, 'Faltsprung bei Route: Rueckfrage nennt den ersten Hop, keinen Schnellsprung (' + a.text + ')');
  ok(rfOffen(P) && rfOffen(P).art === 'falt' && rfOffen(P).args.art === 'falt' && rfOffen(P).schnell === null, 'die Rueckfrage speichert art falt (und keine Schnellroute)');
  const befehle = mitBefehlen(P);
  const b = ja(P, 'sprache');
  ok(b.status === 'ok' && b.textId === 'nav.sprung.ok' && agent(P).absicht.befehl && agent(P).absicht.befehl.art === 'falt', 'ja: ok, die Absicht traegt art falt');
  ok(sprungEreignisse(P).length === 1 && sprungEreignisse(P)[0].args.art === 'falt', 'botBefehl-Ereignis mit art falt');
  lauf(P, 90, () => g.ship.scene !== 'hafen'); lauf(P, 12);
  ok(g.ship.scene === ortHex('0306') && !g.reise && g.errors === 0, 'der Bot springt genau einen Hop (Szene ' + g.ship.scene + ')');
  ok(befehle.includes('helm.jump') && !befehle.includes('helm.schnellsprung'), 'ausgefuehrt als helm.jump (' + [...new Set(befehle)].join(',') + ')');
  ok(!!g.reisePlan && g.reisePlan.hops.join() === '0406', 'die Route bleibt wie im Spiel und rueckt um einen Hop vor (' + (g.reisePlan && g.reisePlan.hops.join()) + ')');
}
{
  // Schnellsprung bei Route: ganze Route bis zum Ziel, auch von der Boje des ersten Hops aus
  const P = partie(11); const { g } = P; fern(P);
  Sprung.selectDest(g, '0406'); lauf(P, 1);
  const bp = Sprung.sprungpunkt(g, '0306'); setze(P, bp.x - 60, bp.y + 30); lauf(P, 1);
  const a = sprungArt(P, 'schnell', 'text');
  ok(a.status === 'rueckfrage' && a.text === `Schnellsprung nach ${name(ortHex('0406'))}, 2 Sprünge, bestätigen?`, 'Schnellsprung bei Route: Text mit Ziel und Spruengezahl (' + a.text + ')');
  ok(rfOffen(P).art === 'schnell' && rfOffen(P).schnell && rfOffen(P).schnell.hops.length === 2, 'die Rueckfrage speichert art schnell und die Route');
  const befehle = mitBefehlen(P);
  ok(ja(P, 'text').status === 'ok' && agent(P).absicht.befehl.art === 'schnell', 'ja: ok, die Absicht traegt art schnell');
  lauf(P, 150, () => g.ship.scene !== 'hafen'); lauf(P, 12);
  ok(g.ship.scene === 'b7' && g.errors === 0 && befehle.includes('helm.schnellsprung') && !befehle.includes('helm.jump'), 'ganze Route als helm.schnellsprung (Szene ' + g.ship.scene + '; ' + [...new Set(befehle)].join(',') + ')');
}
{
  // Schnellsprung ohne Route: keine_route, keine Rueckfrage; Faltsprung ohne Route geht (ein Hop zum gewaehlten Ziel); ohne art wie bisher
  const P = partie(7); const { g } = P; fern(P);
  Sprung.selectDest(g, '0306'); lauf(P, 1);
  ok(!Navziel.schnellRoute(g), 'Vorbereitung: ein Ziel, keine Route mit zwei Hops');
  const a = sprungArt(P, 'schnell');
  ok(a.status === 'abgelehnt' && a.textId === 'nav.sprung.abgelehnt.keine_route' && /Route/.test(a.text || '') && rfOffen(P) === null && keineAbsicht(P), 'Schnellsprung ohne Route: abgelehnt keine_route, konkreter Text, keine Rueckfrage (' + a.text + ')');
  ok(GRUENDE.befehle['nav.sprung'].includes('keine_route') && GRUENDE.gruende.keine_route === 'abgelehnt' && TEXTE['nav.sprung.abgelehnt.keine_route'].length === 2, 'gruende.json und texte.json kennen keine_route');
  ok(sprungArt(P, 'schnell', 'taste').textId === 'nav.sprung.abgelehnt.keine_route' && keineAbsicht(P), 'auch per Taste/Menue mit art schnell: keine_route (kein stilles Falt)');
  const f = sprungArt(P, 'falt');
  ok(f.status === 'rueckfrage' && f.text === `Faltsprung nach ${name('splitter')}, bestätigen?`, 'Faltsprung ohne Route: Rueckfrage mit dem gewaehlten Ziel (' + f.text + ')');
  nein(P, 'sprache');
  const o = sprung(P, 'sprache');
  ok(o.status === 'rueckfrage' && o.text === `Sprung nach ${name('splitter')}, bestätigen?` && rfOffen(P).art === null, 'Sprung ohne art wie bisher (art null)');
}
{
  // Route nach der Frage weg: Schnellsprung bestaetigen -> veraltet, nichts ausgefuehrt; Faltsprung bleibt gueltig
  const P = partie(11); const { g } = P; fern(P);
  Sprung.selectDest(g, '0406'); lauf(P, 1);
  sprungArt(P, 'schnell');
  Sprung.selectDest(g, '0306'); lauf(P, 1);   // der Captain waehlt nur den ersten Hop: keine Route mehr
  const v = ja(P, 'sprache');
  ok(v.status === 'abgelehnt' && v.textId === 'bot.bestaetigen.abgelehnt.veraltet' && keineAbsicht(P) && rfOffen(P) === null && sprungEreignisse(P).length === 0, 'Route weg: bestaetigen -> veraltet (Premisse der Frage ist weg), nichts ausgefuehrt, Rueckfrage geschlossen');
  Sprung.selectDest(g, '0406'); lauf(P, 1);
  sprungArt(P, 'falt');
  Sprung.selectDest(g, '0306'); lauf(P, 1);
  const w = ja(P, 'sprache');
  ok(w.status === 'ok' && w.textId === 'nav.sprung.ok', 'Faltsprung bleibt gueltig, solange das Sprungziel (der eine Hop) gleich ist, auch wenn die Route inzwischen anders ist: ja fuehrt aus');
}
{
  // Ausfuehrung: die Route verschwindet, nachdem der Schnellsprung bestaetigt wurde (Bot fliegt noch an): die Absicht endet mit route_weg, kein Falt-Ersatzsprung
  const P = partie(11); const { g } = P; fern(P);
  Sprung.selectDest(g, '0406'); lauf(P, 1);
  sprungArt(P, 'schnell'); ja(P, 'sprache');
  lauf(P, 0.5);
  ok(agent(P).absicht.befehl && agent(P).absicht.befehl.art === 'schnell', 'Vorbereitung: Absicht nav.sprung art schnell, Bot fliegt an');
  g.reisePlan = null;   // die Route des Captains ist weg (das Sprungziel bleibt)
  lauf(P, 2);
  ok(!agent(P).absicht.befehl && agent(P).befehlGrund === 'route_weg' && g.ship.scene === 'hafen', 'Route weg waehrend des Anflugs: Absicht endet (' + agent(P).befehlGrund + '), kein Sprung');
}

{
  // BOT-06 C Nacharbeit: Bestaetigtes gilt bis zur Ausfuehrung. Die effektive Art (und beim Schnellsprung das Endziel) werden bei Annahme festgenagelt; eine Aenderung der Lage danach macht nie einen anderen Sprung daraus.
  // a) "Sprung nach X" ohne Route bestaetigt, der Captain plant im Anflug eine Route mit erstem Hop X: es bleibt der eine Hop (kein Schnellsprung ueber die ganze Route)
  const P = partie(11); const { g } = P; fern(P); g.explore.erkunde('0405');
  Sprung.selectDest(g, '0306'); lauf(P, 1);
  ok(!Navziel.schnellRoute(g), 'a) Vorbereitung: Ziel ohne Route');
  ok(sprung(P, 'sprache').status === 'rueckfrage' && rfOffen(P).art === null && ja(P, 'sprache').status === 'ok', 'a) "Sprung" ohne Route gefragt und bestaetigt');
  ok(agent(P).absicht.befehl && agent(P).absicht.befehl.art === 'falt' && agent(P).absicht.befehl.ziel === null, 'a) die Absicht traegt die festgenagelte art falt (nicht null)');
  Sprung.selectDest(g, '0406'); lauf(P, 0.2);
  ok(!!Navziel.schnellRoute(g) && g.ship.jump.dest === ortHex('0306') && !!agent(P).absicht.befehl, 'a) Vorbereitung: der Captain hat im Anflug die Route 0306,0406 geplant, Sprungziel unveraendert');
  const befehle = mitBefehlen(P);
  lauf(P, 90, () => g.ship.scene !== 'hafen'); lauf(P, 12);
  ok(g.ship.scene === ortHex('0306') && g.errors === 0 && befehle.includes('helm.jump') && !befehle.includes('helm.schnellsprung'), 'a) genau ein Hop als helm.jump, kein Schnellsprung (Szene ' + g.ship.scene + '; ' + [...new Set(befehle)].join(',') + ')');
}
{
  // b) Schnellsprung nach Z bestaetigt, der Captain plant um (gleicher erster Hop, anderes Endziel): die Absicht endet mit ziel_geaendert, der Bot fliegt nicht nach Z'
  const P = partie(11); const { g } = P; fern(P); g.explore.erkunde('0405');
  Sprung.selectDest(g, '0406'); lauf(P, 1);
  const z = g.reisePlan.ziel;
  ok(sprung(P, 'sprache').status === 'rueckfrage' && ja(P, 'sprache').status === 'ok', 'b) "Sprung" bei Route gefragt und bestaetigt');
  ok(agent(P).absicht.befehl && agent(P).absicht.befehl.art === 'schnell' && agent(P).absicht.befehl.ziel === z, 'b) die Absicht traegt art schnell und das Endziel ' + z);
  Sprung.selectDest(g, '0405'); lauf(P, 0.2);
  ok(!!g.reisePlan && g.reisePlan.ziel !== z && g.ship.jump.dest === ortHex('0306'), 'b) Vorbereitung: umgeplant auf ' + (g.reisePlan && g.reisePlan.ziel) + ', gleicher erster Hop');
  lauf(P, 3);
  ok(!agent(P).absicht.befehl && agent(P).befehlGrund === 'ziel_geaendert' && g.ship.scene === 'hafen', 'b) Absicht endet mit ziel_geaendert (' + agent(P).befehlGrund + '), kein Sprung');
}
{
  // c) "Sprung" (ohne art) bei Route bestaetigt = Schnellsprung; die Route verschwindet: route_weg, kein stiller Ein-Hop-Sprung. Menue/Taste nageln die Art genauso fest.
  const P = partie(11); const { g } = P; fern(P);
  Sprung.selectDest(g, '0406'); lauf(P, 1);
  ok(sprung(P, 'sprache').status === 'rueckfrage' && ja(P, 'sprache').status === 'ok' && agent(P).absicht.befehl.art === 'schnell', 'c) "Sprung" ohne art bei Route: bestaetigt als Schnellsprung');
  g.reisePlan = null; lauf(P, 3);
  ok(!agent(P).absicht.befehl && agent(P).befehlGrund === 'route_weg' && g.ship.scene === 'hafen', 'c) Route weg: route_weg (' + agent(P).befehlGrund + '), kein Sprung');
  const Q = partie(11); Sprung.selectDest(Q.g, '0406'); fern(Q); lauf(Q, 1);
  ok(sprung(Q, 'taste').status === 'ok' && agent(Q).absicht.befehl.art === 'schnell' && agent(Q).absicht.befehl.ziel === Q.g.reisePlan.ziel, 'c) Taste ohne art bei Route: Absicht art schnell + Endziel (gleiche Quelle wie die Frage)');
  const R = partie(7); Sprung.selectDest(R.g, '0306'); fern(R); lauf(R, 1);
  ok(sprung(R, 'taste').status === 'ok' && agent(R).absicht.befehl.art === 'falt' && agent(R).absicht.befehl.ziel === null, 'c) Taste ohne art ohne Route: Absicht art falt');
}

// ---------- 6 Abstandsbeleg ----------
section('6 Abstandsbeleg: Sprungpunkte einer Szene liegen weiter als 2 x sprungpunktRadius auseinander');
{
  const SK = Config.sektoren || (Config.CONFIG && Config.CONFIG.sektoren) || {};
  const radius = SK.sprungpunktRadius || 250, rand = SK.randAbstand || 180;
  let klein = { d: Infinity, ort: null, a: null, b: null }, szenen = 0;
  for (const hex of Object.keys((Sektoren.KARTE && Sektoren.KARTE.hexe) || {})) {
    if (!Sektoren.hatSzene(hex)) continue;
    const ort = Sektoren.ortVonHex(hex); const loc = ort && Locations.get(ort);
    if (!loc || !loc.scene) continue;
    szenen++;
    const pts = [0, 1, 2, 3, 4, 5].map((ri) => Sektoren.sprungpunktLage(loc.scene.w, loc.scene.h, ri, rand));
    for (let i = 0; i < 6; i++) for (let k = i + 1; k < 6; k++) {
      const d = Math.hypot(pts[i].x - pts[k].x, pts[i].y - pts[k].y);
      if (d < klein.d) klein = { d, ort, a: i, b: k };
    }
  }
  console.log(`  Abstandsbeleg: ${szenen} Szenen, kleinster Abstand ${klein.d.toFixed(1)} px in "${klein.ort}" (Richtungen ${klein.a}/${klein.b}), Grenze ${2 * radius} px (2 x ${radius})`);
  ok(szenen >= 8 && klein.d > 2 * radius, `kleinster Abstand ${klein.d.toFixed(1)} px (Szene ${klein.ort}) > ${2 * radius} px`);
}

console.log(`\ntest-bot-rueckfrage: ${n - fails}/${n} ok`);
process.exit(fails ? 1 : 0);
