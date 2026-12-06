'use strict';
// Spielzustand, Spielerverwaltung, Nachrichten, Tick (30 Hz) und Snapshot (§5.3 + CONTRACT-M1 §10). Maßgeblich (autoritativ).
const Geld = require('./sim/geld.js');   // TEL-01 G: Marken nur über den Buchungsdienst
const Vorrat = require('./sim/vorrat.js');   // TEL-01 G: Verbrauchsgüter nur über den Buchungsdienst
const path = require('path');
const CONFIG = require('../shared/config.js');
const Protocol = require('../shared/protocol.js');
const Locations = require('../shared/locations.js');
const W = require('./world.js');
const interior = require('./sim/interior.js');
const space = require('./sim/space.js');
const Reise = require('./sim/reise.js');   // Spieltest: Schnellsprung
const TextePool = require('./sim/texte-pool.js');   // SUND-03b T: vorab erzeugte Live-Texte (nur mit Schalter TEXTE_POOL)
const bots = require('./sim/bots.js');
const Crew = require('./sim/crew.js');   // BOT-01 A1: zentrale Zählung (Menschen / Köpfe)
const Station = require('./sim/station.js');   // R1: aktive Station (Tab-Wechsel), Rechteprüfung
const damage = require('./sim/damage.js');   // M3b §4: Schild- und Schadenslogik, Eskalation, Rückschlag, Reaktor-Autostart
const Reaktortod = require('./sim/reaktortod.js');   // SYS-01 A2a: Reaktor-Countdown bis zum Tod der Lerche
const Alarm = require('./sim/alarm.js');   // EK2: Raum-Alarm, Minen, Schleichfahrt (Snapshot: space.mines, space.al, enemies[].pat, ship.sf)
const away = require('./sim/away.js');
const combat = require('./sim/combat.js');
const Zielsysteme = require('./sim/zielsysteme.js');
const Komponenten = require('./sim/komponenten.js');   // TEC-01 A1
const Gsys = require('./sim/gegnersystem.js');   // SYS-01 C1a-1: Systemzustand des anvisierten Ziels (ship.zielSys)
const Hauptschirm = require('./sim/hauptschirm.js');   // KUL-02 A: Hauptschirm-Ansicht (ship.hs)
const CaptainZiel = require('./sim/captainziel.js');   // OPS-01 C1: Anzeigeziel des Captains (ship.cz)
const Gegnertod = require('./sim/gegnertod.js');   // SYS-01 C1a-2: Tod der Gegner (Countdown, Kapern; Debug prise, Ziel-Snapshot)
const Verfolgung = require('./sim/verfolgung.js');   // SUND-04a-1 A: Szenentyp A6 (Snapshot space.vf, enemies[].sj/nm)
const FadenSzene = require('./sim/faden-szene.js');   // SUND-04a-2 P1: Faden-Szenen (nur mit FAEDEN=1 und Lage-Spielleiter; ohne Schalter tut der Takt nichts)
const FadenFracht = require('./sim/faden-fracht.js');   // SUND-04a-2 P1: Frachtauftrag light (Notsprung: die Ware geht verloren)
const FadenBoden = require('./sim/faden-boden.js');   // FAB-01 A: Boden-Ereignisse an laufende Faden-Beats (nur mit FAEDEN=1)
const Fracht = require('./sim/fracht.js');   // EK3 Teil A: Fracht im Raum, Beamen an Bord, Frachtraum
const Modul = require('./sim/module.js');   // PAN-01 A: Bordmodule (Frachtraum, Krankenstation, Werkstatt), je 1 Energie
const Ausbau = require('./sim/ausbau.js');   // PAN-01 B: Ausbaustufe der Lerche (0–3)
const Waffen = require('./sim/schiffswaffen.js');   // PAN-01 C: Waffenkatalog, neun Plätze, Ladepool, Torpedowerfer
const Werft = require('./sim/werft.js');   // PAN-01 D: Werft der Flottenbasen (Freischalten, Umbauen, Vorschau)
const Katalog = require('../shared/schiffskatalog.js');   // PAN-01 C
const Charakter = require('../shared/charakter.js');   // CHA-01 B1: Charakterkarte (Prüfung, Namen)
let charakterKatalog = null;   // CHA-01 B1: content/katalog/charakter.json (A4 überschreibt die Datei); fehlt sie, werden Karten ignoriert
try { charakterKatalog = require('../content/katalog/charakter.json'); } catch (e) { charakterKatalog = null; }
const Verrat = require('./sim/verrat.js');   // SUND-02b E: Beschuss auf römische Verbündete (Ops-Halteprozess, Umschaltung der Sim-Szene)
const Posten = require('./sim/posten.js');   // SUND-02b A1: Posten der Crew gründen/ausbauen
const Ladung = require('./sim/ladung.js');   // SL6: Deuterium schöpfen/abwerfen/verkaufen
const PersonenBord = require('./sim/personen-bord.js');   // SL0: Personen als Fracht (Ops beamt sie an Bord/ab, Betten im Frachtraum)
const Zonen = require('./sim/zonen.js');   // SL6: Zonen mit Wirkung
const Lpscan = require('./sim/lpscan.js');   // SL7b: Landepunkt per Scan (Karte am Planungstisch)
const Monster = require('./sim/monster.js');
const Glyphen = require('./sim/glyphen.js');   // SL10: Glyphen/Sternkarte (Adresse der Vorläufer-Boje)
const Boje = require('./sim/boje.js');   // SL10: Vorläufer-Boje wecken   // SL7c: Monster-Station (Zustandsmaschine, Pult-Reihenfolge)
const Sektorplan = require('./sim/sektorplan.js');   // SL4: Sektorplan des Captains (gesichtet, Marken, Schiffe; Snapshot world.sektoren.g/p)
const Notrufe = require('./sim/notrufe.js');   // SL8: Notrufe (game.notrufe, Snapshot nr, space.nro)
const Abspann = require('./sim/abspann.js');   // SUND-04a-3: Abspänne der Freien Fahrt Sund (Debug abspann)
const Ruf = require('./sim/ruf.js');   // SUND-02b B: Ruf je Fraktion und Dienstgrade von Rom (nur Freie Fahrt Sund)
const FunkAntwort = require('./sim/funk-antwort.js');   // SUND-03b A: Funk-Antworten mit Folgen (nur Freie Fahrt Sund, folgt dem Reise-Ereignis-Schalter)
const BotAnnahme = require('./bots/annahme.js');   // BOT-01 C1: Annahme der Bot-Befehle (bot.befehl)
const BotSpieler = require('./bots/spieler.js');   // BOT-01 B2: Bots als Spieler auf Slots (Lobby)
const BotGespraech = require('./bots/gespraech.js');   // BOT-05 B1: freies Gespräch mit einem Bot (bot.gespraech -> bot.rede), nur lesend, lokal; lädt weder Annahme noch Befehle noch lauf.js
const BotLauf = require('./bots/lauf.js');   // BOT-01 B3: Spielverhalten der Bots (Agenten je Bot-Spieler, Tick am Ende von tickKern)
BotGespraech.verdrahten({ agent: require('./bots/lauf.js').agent });   // BOT-05 B1: schmaler Lesezugang auf den Agenten (Absicht), damit gespraech.js lauf.js nicht laden muss
const Kontingent = require('./sim/kontingent.js');   // LIV-01: Schwelle des Token-Zählers, Befehle kontingent.freigeben/ablehnen, Frage an den Spieler mit color 0
const AbenteuerBrett = require('./sim/abenteuer-brett.js');   // SUND-04b C: Auftragsbrett (nur mit FAEDEN=1, Freie Fahrt Sund)
const FadenBitte = require('./sim/faden-bitte.js');   // SUND-04a-2 P2: Bitten der Geschichtsfäden (nur mit FAEDEN=1, Freie Fahrt Sund)
const Info = require('./sim/handel-info.js');   // SUND-03b I: Informationshandel des Konkordats (Gerücht, Beleg; nur Freie Fahrt Sund, nur an Konkordat-Häfen)
const FinaleBoden = require('./sim/finale-boden.js');   // SUND-04a-3 Boden: Treiber des Boden-Teils (Schrein von Asgard)
const AbenteuerOrte = require('./sim/abenteuer-orte.js');   // DYN-01 A: Orte für die Dauer eines Abenteuers (Landepunkt-Lebenszyklus)
const Finale = require('./sim/finale.js');   // SUND-04a-3: Finale-Kern (Entscheidungsschlacht um Hrafnheim, nur Freie Fahrt Sund)
const Absicht = require('./sim/absicht.js');   // SUND-02b D: Strategische Optionen ab Tribun (nur Freie Fahrt Sund)
const Kriegslage = require('./sim/kriegslage.js');   // SUND-01 B: Weltsimulation im Modus Freie Fahrt Sund (game.weltsim, game.weltBesitz)
const Spur = require('./sim/spur.js');   // SL5: Ionenspur über mehrere Hexe (game.spur, Snapshot sp)
const Sonden = require('./sim/sonden.js');   // SL4: Sonden der Ops (game.sonden, Snapshot space.so)
const Entschl = require('./sim/entschluesseln.js');   // SL5: Signal entschlüsseln (Ops-Minispiel, Snapshot en)
const SimSzene = require('./sim/kriegslage-szene.js');   // SUND-02a A2: Sim-Szene (Freie Fahrt Sund, game.simSzene)
const Flotte = require('./sim/flotte.js');   // EK4: Verbündete, Befehle des Legaten, Wellen (game.flotte, Snapshot flotte)
const arena = require('./sim/arena.js');
const Training = require('./sim/training.js');   // TRA-01 A1: Tabelle der Trainingsmodi
const Labor = require('./mission/labor.js');   // AP3a: Szenario-Labor (Lobby-Modus 'labor')
const shop = require('./sim/shop.js');
const Preise = require('./sim/preise.js');   // SUND-03b P: Preisfaktor der Verbrauchsgüter im Terminal
const onboard = require('./sim/onboard.js');
const { Explore } = require('./sim/explore.js');
const { Mission } = require('./sim/mission.js');
const store = require('./store.js');
const Weltstand = require('./weltstand.js');   // S1 §5: Speicherstand der Kampagne
const Welt = require('./sim/welt.js');   // SL1: Kartenwahl je Partie, Startort, Boden-Start
const Marken = require('./sim/marken.js');   // SL1B: Hex-Marken auf der Sternkarte (Snapshot world.marken)
const Gespraech = require('./sim/gespraech.js');   // SL2: Gespräche mit NSC am Boden (Snapshot gp, Befehle gespraech.*)
const KULISSE = (() => { try { return require('../content/welt/kulisse.json'); } catch (e) { return { karten: {} }; } })();   // SL2: Passanten je Landepunkt (awayMap `ku`)
const { makeRng, clamp, r1, r2, r3, f2 } = require('./util.js');
const Haken = require('./telemetrie/haken.js');   // TEL-01 B2: Haken (Deckung, Menschen, Wirtschaft, Technik, Zeitreihe)
const { Telemetrie } = require('./telemetrie/protokoll.js');   // TEL-01 A: Spielprotokoll (game.telemetrie)
const { Mitschnitt } = require('./telemetrie/mitschnitt.js');   // MIT-01 A: Mitschnitt simulierter Läufe (game.mitschnitt, nur mit MITSCHNITT=1)

const TUTORIAL_TITLES = { m1: 'Die stumme Boje', m2: 'Echo im Nebel', m3: 'Die Tafel von Kesh' };   // nur Ersatzstart ohne startCampaign
const CAMPAIGN_STARTS = Protocol.CAMPAIGN_STARTS || ['m1', 'free'];
// EK8: Lobby-Modi mit fester Kampagnenkette (content/kampagne): { kampagne, tutorial }. Ohne Spielleiter.
const CAMPAIGN_KETTEN = Protocol.CAMPAIGN_KETTEN || { eisenwald: { kampagne: 'eisenwald', tutorial: true }, eisenwald_ohne: { kampagne: 'eisenwald', tutorial: false } };
// UEB-01: Übungsplatz-Modi, die eine eigene Karte brauchen, ohne Kampagne (kein Weltstand) zu sein
const UEBUNG_WELTEN = { arena_forschung: 'sund' };

const SERVER_VERSION = require('../package.json').version;   // HYG-02 A: package.json ist die einzige Quelle der Versionsnummer
const CMD_CONSOLE = { helm: 'helm', captain: 'captain', weapons: 'weapons', technik: 'technik', transfer: 'transfer', shop: 'shop', werft: 'shop', absicht: 'shop', info: 'shop', deco: 'quartier', quartier: 'quartier', kustodenpult: 'kustodenpult', plan: 'plan', ausruestung: 'ausruestung', finale: 'shop' };   // AUS-01 B: ausruestung.* an der Ausrüstungsstation (AUS-01 C: der alte Waffenbefehl an der Transfer-Konsole ist entfallen)

// ---------- M3a: Naht zu SERVER-COMBAT (space.js, CONTRACT-M3 §9.4) ----------
// Alle neuen space.js-Funktionen werden defensiv aufgerufen; fehlt eine, greift ein schlichter Ersatz, damit der
// Server auch vor dem COMBAT-Stand läuft.
const MOUNT_ALIAS = { phase_l: 'port', phase_r: 'stbd', both: 'all' };
const hasFn = (name) => typeof space[name] === 'function';
function allocDefault(C, id, fb) {
  const d = C.spaceM3 && C.spaceM3.allocDefault;
  return d && Number.isFinite(d[id]) ? d[id] : fb;
}
function capFor(table, st, fb) {
  if (!table) return fb;
  const k = st === 'offline' ? 'broken' : st;
  return Number.isFinite(table[k]) ? table[k] : fb;
}
function fallbackTurnCaps(game) {
  const T = game.C.spaceM3 && game.C.spaceM3.turnCap; const s = game.ship.systems;
  return { port: capFor(T, s.thruster_port, 1), stbd: capFor(T, s.thruster_stbd, 1) };
}
function fallbackShieldCaps(game) {
  const E = game.C.spaceM3 && game.C.spaceM3.emitterCap; const s = game.ship.systems;
  const base = 4;
  if (interior.isDown(s.shields)) return [0, 0, 0, 0];
  return interior.EMITTERS.map((k) => Math.round(base * capFor(E, s[k], 1)));
}
function fallbackChargePoints(game) { const w = game.ship.power.weapons; return w > 0 ? w + 2 : 0; }

// ---------- S2: Nähte zu SPIELLEITER (server/mission/spielleiter.js) und SCHUETZLING (server/sim/escort.js) ----------
// Beide Module entstehen parallel; fehlen sie, läuft das Spiel ohne Spielleiter bzw. ohne Schützlinge weiter.
const optMods = {};
function optional(name, p) {
  if (name in optMods) return optMods[name];
  try { optMods[name] = require(p); } catch (e) {
    if (!(e && e.code === 'MODULE_NOT_FOUND' && String(e.message).includes(path.basename(p)))) console.error(`[Pantheon] ${p}:`, e && e.message);
    optMods[name] = null;
  }
  return optMods[name];
}
const escortMod = () => optional('escort', './sim/escort.js');
const spielleiterMod = () => optional('spielleiter', './mission/spielleiter.js');
// B1–B3: Module anderer Teams, die parallel entstehen (defensiv; fehlt eins, läuft das Spiel ohne diesen Teil)
const sprungMod = () => optional('sprung', './sim/sprung.js');            // SEKTOR (B3)
const sektorenMod = () => optional('sektoren', '../shared/sektoren.js'); // SEKTOR (B3)
const landepunkteMod = () => optional('landepunkte', './sim/landepunkte.js');   // BUEHNE (B1)
const ankerMod = () => optional('anker', './sim/anker.js');               // BUEHNE (B1)
const Loadout = require('./sim/loadout.js');   // AUS-01 A: Loadout-Slots
const Scanbar = require('./sim/scanbar.js');   // SCA-01 P2: scanbare Objekte und Scan-Wirkung (aw.sc)
const Fallen = require('./sim/fallen.js');   // ITM-01 C: Fallen (Auslösen, Wirkungs-Register, Enthüllen; meldet sich beim Scanner an)
require('./sim/fallen-typen.js');   // ITM-01 D: Wirkungen schott, druck (Gefahrenfeld), schuss im Register von Fallen
const Kreatur = require('./sim/kreatur.js');   // MON-01 P1: Kreaturen-Rahmen (aw.kreaturen)
const Scanner = require('./sim/scanner.js');   // SCA-01 P1: Scanner am Boden (meldet sich als Item `scanner` an)
require('./sim/medipack.js');   // ITM-01 A: Medipack als Slot-Item (meldet sich als Item `medipack` an, vor Loadout.restore)
const waffenMod = () => optional('waffen', './sim/waffen.js');            // WAFFEN (B2)
const enternMod = () => optional('entern', './sim/entern.js');            // ENTERN (B1)
const weltBausteine = () => optional('weltBausteine', './mission/bausteine/welt.js') || { personenNachruecken() {} };
const fnOf = (mod, name) => (mod && !mod.stub && typeof mod[name] === 'function' ? mod[name] : null);
// B3 §6: Sektorkarte für welcome (limes.json ohne praesenz), einmal je Prozess
let sektorkarteCache;   // { quelle: S.KARTE, karte } – SL1: gilt für die aktive Karte (wechselt beim Spielstart)
function sektorkarte() {
  const S = sektorenMod();
  if (!S || !S.KARTE) return null;   // noch nicht geladen: beim nächsten welcome erneut versuchen
  if (sektorkarteCache && sektorkarteCache.quelle === S.KARTE) return sektorkarteCache.karte;
  let k = null;
  if (typeof S.fuerClient === 'function') { try { k = S.fuerClient(); } catch (e) { k = null; } }
  if (!k) { k = Object.assign({}, S.KARTE); delete k.praesenz; }
  sektorkarteCache = { quelle: S.KARTE, karte: k };
  return k;
}
// B1 §3.1: Zustände je Kachelart (kind) aus content/buehnen/kacheln.json (für awayMap.kanten startZustandIdx)
let kachelZustaende = null;
function kantenZustaende(kind) {
  if (!kachelZustaende) {
    kachelZustaende = {};
    try {
      const k = require('../content/buehnen/kacheln.json');
      for (const t of Object.values(k.zeichen || {})) if (t && t.kind && Array.isArray(t.zustaende)) kachelZustaende[t.kind] = t.zustaende;
    } catch (e) { /* ohne Vokabular: Index 0 */ }
  }
  return kachelZustaende[kind] || [];
}
// Anker als Payload-Zeile [id, rolle, x, y, attr?] (awayMap.anker und Ereignis ankerEnthuellt; ohne this: Tests rufen awayMapPayload losgelöst auf)
function ankerZeileVon(a) {
  const attrKeys = ['art', 'paar', 'kette', 'schwer', 'ankunft', 'deck', 'kern', 'modus'];   // platz = Präfix der ID; bereich über plaetze/bereiche (Budget 8 KB)
  const row = [a.id, a.rolle, a.x, a.y];
  const attr = {};
  for (const key of attrKeys) if (a[key] != null && a[key] !== false) attr[key] = a[key];
  if (a.rolle === 'leit') { if (Array.isArray(a.fuss)) attr.fuss = a.fuss; if (a.modell) attr.modell = a.modell; }   // Leitstück: Grundfläche + Modell (BUEHNE)
  if (a.rolle === 'falle') { if (a.typ) attr.typ = a.typ; attr.sicht = a.sicht === 'passiv' ? 'passiv' : 'verborgen'; }   // ITM-01 C: Typ und Sicht (Start: passiv erkannt, sonst verborgen)
  if (Object.keys(attr).length) row.push(attr);
  return row;
}
const argList = (msg) => (typeof msg.args === 'string' ? msg.args.trim().split(/\s+/).filter(Boolean) : (Array.isArray(msg.args) ? msg.args.map(String) : []));

class Game {
  constructor(opts) {
    const o = opts || {};
    this.C = CONFIG;
    this.debug = !!o.debug;
    this.env = o.env || process.env;
    this.envBasis = this.env;   // FRE-01 A: Basis-Env des Servers; this.env ist in der Freien Fahrt (nur mit szenarioSchalter) eine Kopie mit den Szenario-Schaltern
    this.szenarioSchalter = !!o.szenarioSchalter;   // FRE-01 A: nur der echte Server (index.js) schaltet es ein; Tests und Bots laufen ohne
    this.logFn = o.log || ((...a) => console.log('[Pantheon]', ...a));
    this.storeDisabled = !!o.noStore;
    // S1 §5: Weltstände auf der Platte (Standard: an, außer noStore – Tests/Smoke schreiben nichts). worlds: true erzwingt.
    this.worldsEnabled = o.worlds != null ? !!o.worlds : !o.noStore;
    this.ruestphase = !!o.ruestphase;   // PAN-01 D (Kai 2026-10-22): Wellenmodi beginnen mit Rüstphase am Terminal; der echte Server schaltet es ein (index.js, RUESTPHASE=0 aus), Tests und Bots nicht
    this.worldDir = o.worldDir || Weltstand.dir(this.env);
    this.worldList = [];
    this.worldLock = null;        // { dir, id } solange dieser Prozess einen Weltstand offen hat
    this.worldSaveSync = !!o.worldSaveSync;   // Tests: synchron schreiben (sonst Schreiben per setImmediate)
    this.worldListT = 0;
    this.serverVersion = SERVER_VERSION;
    this.port = o.port || null;
    this.paused = false;
    this.fixedSeed = o.seed;
    this.world = W;
    this.transfer = away;
    this.conns = new Set();
    this.players = [];
    this.errors = 0;
    this.errorLog = {};
    this.idCounter = 0;
    this.runCounter = 0;
    this.telemetrie = new Telemetrie(this);   // TEL-01 A: vor reset() (reset beendet eine offene Session)
    this.mitschnitt = Mitschnitt.an(this) ? new Mitschnitt(this) : null;   // MIT-01 A: reiner Beobachter, ohne MITSCHNITT=1 null (jeder Haken: game.mitschnitt && …)
    this.roomCode = typeof o.roomCode === 'string' && o.roomCode ? o.roomCode.toUpperCase() : null;
    this.lobbyOpts = { skipDrill: false, liveSpielleiter: false, trainingSprache: false, startMission: 'm1', world: null, arena: null, wellen: null,   // wellen: Kartenwahl Bodenkampf: Wellen
      szene: null,   // W2 AP3b: Szenenwahl Wellen All (CONFIG.arena.szenen); null = Altweg Testgelände Raumkampf
      graben: null,   // BOD-01: Variantenwahl Grabenangriff { abschnitt: variante } (null = Standard der Karte)
      labor: { id: null, seed: null, staerke: null, god: false } };   // AP3a: Szenario-Labor (Auswahl und Parameter)
    this.reset();
  }

  // ---------- Weltstand (CONTRACT-S1 §5) ----------
  worldMax() { const m = this.C.weltstand && this.C.weltstand.max; return Number.isFinite(m) && m > 0 ? m : Weltstand.MAX; }
  refreshWorldList() {
    if (!this.worldsEnabled) { this.worldList = []; return; }
    try { this.worldList = Weltstand.list(this.worldDir, this); } catch (e) { this.countError('weltstand-list', e); this.worldList = []; }
    if (this.lobbyOpts.world && !this.worldList.some((w) => w.id === this.lobbyOpts.world && w.state === 'ok')) this.lobbyOpts.world = null;
  }
  releaseWorldLock() {
    const l = this.worldLock;
    if (!l) return;
    this.worldLock = null;
    try { Weltstand.unlock(l.dir, l.id); } catch (e) { this.countError('weltstand-unlock', e); }
  }
  // Speichern mit Ereignis worldSaved/worldSaveFailed. Nur Kampagne (persistent) und nur mit Ablage.
  saveWorld(reason, opts) {
    const ws = this.weltstand;
    if (!ws || !ws.persistent || !this.worldsEnabled) return { ok: false, skipped: true };
    if (this.zerstoertOffen) return { ok: false, skipped: true };   // SYS-01 A2b: nach dem Tod der Lerche wird nichts mehr geschrieben (der letzte Stand bleibt)
    const o = Object.assign({}, opts);
    // §5.3: Erfassen im Tick, Schreiben danach (setImmediate). Synchron nur, wo das Ergebnis sofort gebraucht wird
    // (Partie beenden) oder wenn der Server so gebaut ist (Tests: worldSaveSync).
    const sync = o.sync || this.worldSaveSync;
    const report = (r) => {
      if (r.unchanged || r.pending) return;
      if (r.ok) {
        this.lastSaveMs = r.ms;
        this.emit('worldSaved', { id: ws.id, name: ws.name, loc: r.loc });
        if (r.ms > 50) this.log(`Weltstand ${ws.id} gesichert (${reason}), Schreiben dauerte ${r.ms} ms.`);
      } else {
        this.emit('worldSaveFailed', { reason: r.error });
        this.log(`Weltstand ${ws.id} NICHT gesichert (${reason}): ${r.error}`);
      }
    };
    if (!sync) { o.async = true; o.onDone = report; }
    const r = Weltstand.save(this, o);
    if (!r.pending) report(r);
    if (r.captureMs != null) this.lastCaptureMs = r.captureMs;
    return r;
  }
  // §5.3: am Ende des Ticks. docked -> sofort; angedockt entprellt nur bei Änderung; missionDone -> auch ohne Dock.
  updateWeltstand(dt) {
    const ws = this.weltstand; const ship = this.ship;
    Werft.aufstehen(this);   // PAN-01 D: das Terminal gibt es nur angedockt
    if (!ws) return;
    if (ship.docked && ship.dockedAt) ws.lastDockedAt = ship.dockedAt;
    const pr = this.pendingRadio;
    if (pr && this.time >= pr.at) {
      this.pendingRadio = null;
      if (typeof this.mission.radio === 'function') this.mission.radio(pr.from, pr.text); else this.emit('radio', { from: pr.from, text: pr.text });
    }
    const due = this.saveDue; this.saveDue = null;
    if (!ws.persistent || !this.worldsEnabled) return;
    if (due && due.missionDone) { this.dockSaveT = 0; this.saveWorld('missionDone'); return; }
    if (!ship.docked) { this.dockSaveT = 0; return; }
    if (due && due.docked) { this.dockSaveT = 0; this.saveWorld('docked'); return; }
    this.dockSaveT = (this.dockSaveT || 0) + dt;
    const every = Number(this.C.weltstand && this.C.weltstand.dockedSaveEvery) || 10;
    if (this.dockSaveT >= every) { this.dockSaveT = 0; this.saveWorld('docked-periodic', { ifChanged: true }); }
  }
  markSaveDue(kind) { this.saveDue = Object.assign(this.saveDue || {}, { [kind]: true }); }

  // Start abgelehnt (z. B. 5 Weltstände): alle wieder „nicht bereit“ + Hinweis
  refuseStart(text) {
    for (const p of this.players) { p.ready = Crew.istBot(p); this.notice(p, text); }   // Bots sind immer bereit (BOT-01 B2)
    this.log('Start abgelehnt: ' + text);
  }

  // S2 §2.1: Spielleiter nur in der Kampagne (game.weltstand.persistent). Defensiv: fehlt das Modul, bleibt er null.
  createSpielleiter() {
    if (this.spielleiter || !this.weltstand || !this.weltstand.persistent || this.weltsim) return this.spielleiter || null;   // Freie Fahrt Sund: kein Spielleiter (SUND-03)
    const mod = spielleiterMod();
    const create = mod && (typeof mod.create === 'function' ? mod.create : (mod.Spielleiter && typeof mod.Spielleiter.create === 'function' ? mod.Spielleiter.create : null));
    if (!create) return null;
    try { this.spielleiter = create(this) || null; } catch (e) { this.countError('spielleiter-create', e); this.spielleiter = null; }
    return this.spielleiter;
  }
  // SUND-03 A2: Lage-Spielleiter der Freien Fahrt Sund (server/sim/lage-spielleiter.js): nur im Modus mit this.weltsim und nur mit LAGE_SPIELLEITER=1 UND SPIELLEITER_LLM ≠ off (Standard aus:
  // ohne Env läuft alles wie bisher, es entsteht kein Objekt). Eigene Klasse neben dem Spielleiter der Kampagne, der in der Freien Fahrt gesperrt bleibt.
  createLageSpielleiter() {
    if (this.lageSpielleiter || !this.weltsim) return this.lageSpielleiter || null;
    const mod = require('./sim/lage-spielleiter.js');
    if (this.lageSchalter === undefined) this.lageSchalter = mod.betriebAn(this.env);   // FRE-01 A: mit Modell oder im Rückfall-Betrieb (ohne Modell)
    if (!this.lageSchalter) return null;
    try { this.lageSpielleiter = mod.create(this); } catch (e) { this.countError('lage-create', e); this.lageSchalter = false; this.lageSpielleiter = null; }
    return this.lageSpielleiter;
  }
  // FRE-01 A: wirksames Env der Partie (Kopie; process.env bleibt unberührt). Nur mit Option szenarioSchalter und nur in der Freien Fahrt; sonst das Basis-Env.
  // Betriebsart live nur aus lobbyOpts.liveSpielleiter (Lobby-Schalter, FRE-01 B), beim Fortsetzen immer false.
  szenarioEnvSetzen(modus, live) {
    this.env = this.szenarioSchalter && modus === Kriegslage.MODUS ? require('./sim/szenario-schalter.js').wirksamesEnv(this.envBasis, modus, { live: live === true }) : this.envBasis;
  }
  // zwischen den Ticks (Game-Step): Antwort abholen, Frist prüfen, vorgemerkte Anfrage starten; legt den Lage-Spielleiter beim ersten Schritt im Modus an
  lageUpdate(dt) {
    if (!this.weltsim || this.lageSchalter === false) return;
    if (!this.lageSpielleiter && !this.createLageSpielleiter()) return;
    this.lageSpielleiter.update(dt);
  }
  // SUND-03b T: Text-Pool (Live-Texte von Sleipnir) zwischen den Ticks; ohne Schalter TEXTE_POOL geschieht nichts. Hat nichts mit dem Lage-Spielleiter (Claude) zu tun.
  texteUpdate(dt) { TextePool.update(this, dt); }
  // Tätigkeitsgrenze (szene_ende | andocken | absicht): benannter Hook, wirft nie in den Aufrufer
  lageGrenze(art) {
    try { require('./sim/faden.js').taetigkeit(this, art); } catch (e) { this.countError('faden-taetigkeit', e); }
    this.mitschnitt && this.mitschnitt.taetigkeit(art);   // MIT-01 A H2: Beobachter, liest den Zähler nur (wirft nie)
    // SUND-04a-1 B: jede Tätigkeitsgrenze zählt für die Geschichtsfäden (nur mit FAEDEN=1; der Spielleiter plant danach mit frischem Zähler)
    TextePool.beiGrenze(this, art);   // SUND-03b T: der Text-Pool füllt an Tätigkeitsgrenzen nach (nur mit TEXTE_POOL; nichts Schweres im Hook)
    const l = this.lageSpielleiter;
    if (!l) return null;
    try { return l.beiGrenze(art); } catch (e) { this.countError('lage-grenze', e); return null; }
  }
  // Aufruf in den Spielleiter: fehlt er oder die Methode -> undefined; Fehler werden gezählt (nichts wirft in den Tick)
  callSpielleiter(method, ...args) {
    const sl = this.spielleiter;
    if (!sl || typeof sl[method] !== 'function') return undefined;
    try { return sl[method](...args); } catch (e) { this.countError('spielleiter-' + method, e); return undefined; }
  }

  // Kampagne starten (ENGINE: mission.startCampaign). Fehlt sie: mit Tutorial das alte start(), ohne Tutorial ein Ersatz.
  startCampaignMission(tutorial, kampagne) {
    const m = this.mission;
    if (typeof m.startCampaign === 'function') {
      try { m.startCampaign(kampagne ? { tutorial, kampagne } : { tutorial }); return; } catch (e) { this.countError('weltstand-startCampaign', e); }
    }
    if (tutorial) { m.start(); return; }
    this.countError('weltstand-startCampaign', new Error('mission.startCampaign fehlt – Ersatzstart ohne Tutorial'));
    this.log('WARNUNG: mission.startCampaign fehlt – Ersatzstart „Kampagne ohne Tutorial“ (Tutorial-Missionen als erledigt markiert).');
    for (const id of ['m1', 'm2', 'm3']) {
      m.missions[id] = { id, title: TUTORIAL_TITLES[id], state: 'done' };
      this.stats.missions[id] = { start: 0, end: 0 };
    }
    const c = this.C.campaign || {};
    Geld.standSetzen(this, Number.isFinite(c.skipTutorialMarks) ? c.skipTutorialMarks : this.C.economy.startMarks, 'start');
    const file = Weltstand.readNpcFile(this, false);
    const ot = file && file.kampagne && file.kampagne.ohne_tutorial;
    if (ot && ot.fakten) for (const [k, v] of Object.entries(ot.fakten)) {
      const obj = v && typeof v === 'object';
      this.weltstand.fact(k, obj ? v.value : v, obj && v.quelle ? v.quelle : 'ohne_tutorial');
    }
    if (ot && ot.funk) this.pendingRadio = { at: this.time + (Number(c.teskRumorAt) || 0), from: ot.funk.from, text: ot.funk.text };
  }

  // Fortsetzen: laden -> reset -> sperren -> apply. Fehler: worldLoadFailed, zurück in die Lobby, kein Absturz.
  continueWorld(id) {
    const dir = this.worldDir;
    const fail = (reason) => {
      this.emit('worldLoadFailed', { id, reason });
      this.log(`Weltstand ${id} nicht geladen: ${reason}`);
      this.lobbyOpts.world = null;
      this.env = this.envBasis;   // FRE-01 A: kein Szenario-Env in der Lobby
      for (const p of this.players) p.ready = Crew.istBot(p);
      this.refreshWorldList();
    };
    const r = Weltstand.load(dir, id, this);
    if (!r.ok) return fail(r.error);
    Welt.waehle(this, Welt.kartenIdAusStand(r.data));   // SL1: Karte des Standes vor reset() (Startort, Wissen, Orte)
    // reset() spielt den Erstbesuch im Hafen ab (ODA, Logbuch, +20 Marken) – beim Fortsetzen ist das kein Erstbesuch
    this.muteEvents = true;
    try { this.reset(); } finally { this.muteEvents = false; }
    { const sim = r.data && r.data.welt && r.data.welt.sim; this.szenarioEnvSetzen(sim && typeof sim === 'object' ? sim.modus : null, false); }   // FRE-01 A: Freie-Fahrt-Stand -> Szenario-Env (nach reset(), vor apply und erstem Speichern), Betriebsart beim Fortsetzen immer Rückfall
    const lk = Weltstand.lock(dir, id, { port: this.port });
    if (!lk.ok) return fail(lk.error);
    this.worldLock = { dir, id };
    this.phase = 'play';
    this.stats.playTimeStart = this.time;
    this.players.forEach((p, i) => { this.resetPlayer(p, i); p.ready = true; });
    this.runId = 'run-' + Date.now() + '-' + (++this.runCounter);
    BotGespraech.vorwaermen(this);   // BOT-05 B1: nur mit BOT_GESPRAECH_VORWAERMEN=1
    this.telemetrie.sessionBeginnen();   // TEL-01 A: Kopfzeile reserviert, Ereignisse des Starts landen schon im Protokoll
    try {
      Weltstand.apply(this, r.data);
    } catch (e) {
      this.countError('weltstand-apply', e);
      Welt.waehle(this, Welt.STANDARD);
      this.reset();
      return fail('Der Weltstand ließ sich nicht übernehmen (' + e.message + ').');
    }
    if (this.weltMigriert) { this.weltMigriert = false; try { Weltstand.save(this); } catch (e) { this.countError('weltstand-migration-save', e); } }   // PAN-01 C: Migration (Erstattungen) nur einmal: der migrierte Stand wird sofort gespeichert
    this.emit('worldLoaded', { id, name: this.weltstand.name });
    if (r.fromBak) this.log(`Weltstand ${id} aus der Sicherung (.bak) geladen.`);
    this.log(`Weltstand ${id} („${this.weltstand.name}“) fortgesetzt mit ${this.players.length} Spieler(n), angedockt: ${this.ship.dockedAt}.`);
    this.logRun(false);
    this.telemetrie.kopfFuellen();   // TEL-01 A: Weltstand, Schiff und Tuning stehen jetzt
  }

  // §6 menu { op: 'end' }: Partie für alle beenden -> Lobby (Spieler bleiben verbunden, ready = false)
  // opts.grund: 'wellen' = Bodenkampf: Wellen ist vorbei (Server beendet, nicht ein Spieler)
  endSession(p, opts) {
    let saved = false;
    const ws = this.weltstand;
    const grund = opts && opts.grund ? String(opts.grund) : null;
    if (ws && ws.persistent && this.ship.docked) saved = !!this.saveWorld('end', { sync: true }).ok;
    this.emit('sessionEnded', { by: p ? p.id : null, byName: p ? p.name : null, saved, ...(grund ? { grund } : {}) });   // CLIENT: by = ID, byName = Anzeige
    this.log(`${p ? p.name : grund ? 'Runde (' + grund + ')' : 'Jemand'} hat die Partie beendet${saved ? ' (Weltstand gesichert)' : ''}.`);
    this.zurLobby();
  }

  // SYS-01 A2b: Schiff zerstört und alle verbundenen Spieler haben OK gedrückt -> Lobby. Ohne Speichern: der letzte Weltstand bleibt, wie er war.
  endeZerstoert() {
    if (!this.zerstoertOffen || this.phase === 'lobby') return false;
    this.emit('sessionEnded', { by: null, byName: null, saved: false, grund: 'zerstoert' });
    this.log('Schiff zerstört – Partie beendet, der Weltstand bleibt, wie er war.');
    this.zurLobby();
    return true;
  }
  // SYS-01 A2b: ein Spieler drückt OK in der Einblendung; die Partie endet, sobald alle verbundenen Spieler bestätigt haben
  zerstoertOk(p) {
    const z = this.zerstoertOffen;
    if (!z || !p) return false;
    z.ok.add(p.id);
    return this.zerstoertPruefen();
  }
  // SYS-01 A2 Nacharbeit: wie viele verbundene Menschen (Bots drücken nie OK, BOT-01 A1) das OK noch nicht gedrückt haben (Snapshot ship.reaktorTod.wartet)
  zerstoertWartet() {
    const z = this.zerstoertOffen;
    return z ? Crew.verbundene(this).filter((q) => !q.bot && !z.ok.has(q.id)).length : 0;
  }
  // Haben alle verbleibenden verbundenen Spieler bestätigt? Dann Lobby. Auch nach einem Verbindungsverlust (removeConnection). Ohne verbundenen Spieler bleibt der Tod stehen.
  zerstoertPruefen() {
    if (!this.zerstoertOffen || Crew.menschen(this) === 0) return false;
    return this.zerstoertWartet() === 0 ? this.endeZerstoert() : false;
  }

  // Gemeinsamer Weg in die Lobby (Partie beenden, Zerstörung): Spieler bleiben verbunden, bereit wird zurückgesetzt
  zurLobby() {
    const ws = this.weltstand;
    this.zerstoertOffen = null;   // SYS-01 A2b: die Einblendung endet mit der Partie
    if (this.phase !== 'end') { this.stats.elapsed = this.time - this.stats.playTimeStart; this.logRun(true); }
    const prevWorld = ws && ws.persistent && this.worldsEnabled ? ws.id : null;
    this.muteEvents = true;   // kein „Erstbesuch Hafen“ aus reset() in die Lobby
    Welt.waehle(this, Welt.STANDARD);   // SL1: Lobby und Nicht-Ketten-Modi laufen auf Limes
    try { this.reset(); } finally { this.muteEvents = false; }
    // QA-Abnahme S1: den gerade gespielten Stand in der Lobby vorauswählen (statt „Neu: Kampagne“), sofern er in der Liste ok ist
    this.lobbyOpts.world = prevWorld && this.worldList.some((w) => w.id === prevWorld && w.state === 'ok') ? prevWorld : null;
    this.lobbyOpts.liveSpielleiter = false;   // FRE-01 B: live gilt für eine Partie, nicht für die nächste
    Training.botsNachTrainingRaeumen(this);   // TRA-01 Nacharbeit W2: Trainings-Bots bleiben nicht als Lobby-Bots; die Sprachwahl des Captain-Trainings bleibt (N1: Wiederholen)
    for (const q of this.players) q.ready = Crew.istBot(q);   // Bots sind immer bereit (Snapshot und Zustand stimmen überein)
    BotSpieler.botsNachLetztemMenschenRaeumen(this);   // BOT-01 B2: eine Lobby ohne verbundenen Menschen behält keine Bots für die nächste Gruppe
  }

  onWorldMsg(conn, p, msg) {
    if (msg.op !== 'delete') return;
    if (this.phase !== 'lobby') return this.notice(p, 'Weltstände lassen sich nur in der Lobby löschen.');
    if (!this.worldsEnabled) return this.notice(p, 'Weltstände sind auf diesem Server aus.');
    const id = String(msg.id);
    const r = Weltstand.remove(this.worldDir, id);
    if (!r.ok) {
      if (r.code === 'worldbusy') this.sendTo(conn, { t: 'error', code: Protocol.ERR.WORLDBUSY || 'worldbusy', text: r.error });
      else this.notice(p, r.error);
      return;
    }
    if (this.lobbyOpts.world === id) this.lobbyOpts.world = null;
    this.log(`${p.name}: Weltstand ${id} gelöscht.`);
    this.refreshWorldList();
  }

  onMenuMsg(p, msg) {
    if (msg.op === 'end') {   // nach dem Tod nur über OK (zerstoertOk); in der Phase end (Endschirm/Abspann) führt end auch dann in die Lobby (SYS-01 A2 Nacharbeit)
      if (this.phase === 'lobby') return;
      if (!this.zerstoertOffen) this.endSession(p);
      else if (this.phase === 'end') this.endeZerstoert();
      return;
    }
    if (msg.op === 'zerstoertOk') { this.zerstoertOk(p); return; }   // SYS-01 A2b: OK in der Einblendung „Schiff zerstört“
    if (msg.op === 'pause') {
      if (this.phase === 'lobby') return;
      if (!msg.on) { this.paused = false; return; }
      if (Crew.menschen(this) === 1) this.paused = true;
    }
  }

  // ---------- Zustand ----------
  reset() {
    this.telemetrie.sessionBeenden('reset');   // TEL-01 A: eine offene Session endet hier (Grund aus sessionEnded, sonst 'reset'); ohne offene Session nichts
    BotLauf.beenden(this);   // BOT-01 B3: Lobby und neue Partie kennen keine Agenten der letzten
    this.zerstoertOffen = null;   // SYS-01 A2b: eine neue Partie beginnt ohne Einblendung
    Hauptschirm.zuruecksetzen(this);   // KUL-02 S1: eine neue Partie beginnt mit der klassischen Ansicht
    Reise.reset(this);
    Entschl.reset(this);
    Glyphen.reset(this); this.bojeSim = null;   // SL10
    Sonden.reset(this);
    Spur.reset(this);
    Notrufe.reset(this);
    Kriegslage.reset(this);
    FadenSzene.zuruecksetzen(this);   // SUND-04a-2 Nacharbeit L3: Szene, Warteschlangen und Spontanhilfe der Fäden gehören zur Partie
    Sektorplan.reset(this);
    const C = this.C;
    this.releaseWorldLock();   // S1: Sperre beim Beenden/Reset lösen
    // B1 F6: Landepunkte (Registrierungen, Laufzeitzustand, ausstehende Schritt-Aktionen) gehören zur Partie – vollständig leeren
    const lpReset = fnOf(landepunkteMod(), 'zuruecksetzen');
    if (lpReset) { try { lpReset(this); } catch (e) { this.countError('landepunkte-reset', e); } } else this.landepunkte = null;
    if (this.spielleiter) this.callSpielleiter('dispose');   // S2: laufende Anfragen verwerfen (optional)
    this.spielleiter = null;
    if (this.lageSpielleiter) { try { this.lageSpielleiter.dispose(); } catch (e) { this.countError('lage-dispose', e); } }   // SUND-03 A2: Anfrage in der Luft verwerfen, späte Antworten kommen nie an
    this.lageSpielleiter = null; this.lageSchalter = undefined;
    this.env = this.envBasis;   // FRE-01 A: zurück auf das Basis-Env; startGame/continueWorld setzen das Szenario-Env danach neu
    this.phase = 'lobby';
    this.paused = false;
    this.saveDue = null; this.dockSaveT = 0; this.pendingRadio = null;
    this.tick = 0; this.time = 0; this.snapCount = 0; this.emptyFor = 0;
    this.seed = this.fixedSeed != null ? this.fixedSeed : (Date.now() & 0x7fffffff);
    this.rng = makeRng(this.seed);
    this.god = false;
    this.labor = null;   // AP3a: laufendes Szenario-Labor (server/mission/labor.js)
    this.flags = {};
    this.werftUi = null;   // PAN-01 D: Ansicht am Werft-Terminal (für Zuschauer)
    this.abspann = null;
    this.odaSeen = new Set();
    this.scans = new Set();
    this.inventory = Object.assign({ loeschgelCharges: 0, marks: C.economy.startMarks, deko: [], tafel: 0 }, JSON.parse(JSON.stringify(C.economy.startInventory)));
    // TEL-01 G: die Anlage legt das Objekt an (Ausnahme der Grenzprüfung); den Startstand führen die Dienste durch ihre Kernfunktion (Art 'stand', Grund 'start'), Werte unverändert, kein Ereignis
    Geld.standSetzen(this, this.inventory.marks, 'start');
    for (const gut of Vorrat.GUETER) if (gut in this.inventory) Vorrat.standSetzen(this, gut, this.inventory[gut], 'start');
    this.upgrades = {};   // PAN-01 A: schildpool entfällt, bot2 = Modul Werkstatt (ship.module); PAN-01 C: seitenturm (Zusatzrohre) und bolzenwerfer gehen im Waffenkatalog auf (ship.waffen)
    this.deco = {};
    for (const b of W.Maps.BEDS) for (const s of b.slots) this.deco[s.id] = null;
    this.quarters = JSON.parse(JSON.stringify(C.quarters.defaults));
    this.plan = { pins: [], seq: 0 };
    this.ivo = null;
    this.support = { sensor: 0, strike: 0, supply: 0, recall: 0, kuppel: 0 };
    this.stats = { elapsed: 0, kills: 0, repairs: 0, firesOut: 0, hits: 0, emergencies: 0, playTimeStart: 0, stages: {}, missions: {}, locations: {},
      // M3a (CONTRACT-M3 §7.2/§8): Abnahme-Zähler
      flicks: 0, swaps: 0, minigames: 0, minigameErrors: 0, bridgeLeaves: 0, bursts: 0, burstsPerfect: 0,
      // M3b §4 (bursts/burstsPerfect bleiben eine Version als Altnamen, zählen nicht mehr)
      leakHits: 0, escalations: 0, repairSetbacks: 0, reactorAutoStarts: 0 };
    this.ship = {
      scene: Welt.startOrt(), docked: true, dockedAt: Welt.startOrt(), dockArmed: false, x: 0, y: 0, angle: 0, vx: 0, vy: 0, speed: 0,
      komp: {},   // TEC-01 A1: Komponenten der Schildkette (komponenten.js, legt sich aus dem Systemzustand an)
      integ: {}, alert: 'normal',   // SYS-01 A1a: keine Hülle; Integrität je System (interior.integOf, Start = Maximum)
      helm: { turn: 0, thrust: 0, manned: false, autoStop: false },   // §21.1 autoStop = Allstopp aktiv
      power: Object.assign({}, C.power.default), reactor: { state: 'online', output: C.power.reactor, used: 8, overloadLeft: 0, switches: { A: false, B: false }, restartProgress: 0 },
      reactorCtl: { state: 'online', overloadLeft: 0, warned: false, switches: { A: false, B: false }, restartProgress: 0, aloneT: 0, offlineT: 0, needBot: null },
      heat: { engines: 0, shields: 0, weapons: 0 },
      module: Modul.neu(C),   // PAN-01 A: Bestückung der Start-Lerche (Frachtraum, Krankenstation), je ein Modulraum
      stufe: 0,   // PAN-01 B: Ausbaustufe (0 Start, 3 voll ausgebaut), öffnet Plätze und Räume (sim/ausbau.js)
      freigeschaltet: Werft.startFrei(this),   // PAN-01 D: höchste gekaufte Stufe, freigeschaltete Waffen und Module (sim/werft.js)
      shields: { pool: 4, alloc: C.shields.default.slice(), current: C.shields.default.slice(), regenT: [0, 0, 0, 0] },
      // M3a: alle 14 Systeme; systems.weapons ist ein berechneter Altname (interior.makeSystems)
      systems: interior.makeSystems(),
      reaktorAusfaelle: 0, reaktorCountdown: null, schiffZerstoert: false,   // SYS-01 A2a: Reaktor-Countdown (sim/reaktortod.js); nicht im Weltstand
      fragile: {}, repairQueue: [], botAuto: false, botAutoChosen: false, sysAnnounce: { list: [], next: 0 },
      turnVel: 0,
      offline: {},
      fireList: [], breachList: [], groundItems: [],
      dodgeCd: 0, jump: { dest: null, charge: 0, ready: false, blockedReason: null },
      // PAN-01 C: Bestückung (Platz 1–9 -> Katalog-Id) und Laufzeitzustand je Mount (schiffswaffen.js legt ihn beim ersten Tick an: bow = 8, port = 4, stbd = 6, p5 p7 p9 p1 p3 p2)
      waffen: Object.assign({}, Katalog.START_BESTUECKUNG),
      mount: {},
      target: null, priority: null, scan: { progress: 0, done: false }, scanning: false, scanAt: 0,
      tscan: { targetId: null, progress: 0, on: false, at: 0 }, widescan: { cd: 0, pulseAt: -99 },
      markers: { captain: null, tactical: null },
      noPartT: {}, noPlateT: 0, asteroidImmune: {}, beaming: null, sysHitAt: {},
      escalateT: {}, escAnnounce: { list: [], next: 0 },   // M3b §4 Eskalation
    };
    Komponenten.erzeugeAlleAusZustand(this);   // TEC-01 A1: Komponenten der Schildkette von Anfang an (alle heil), damit der erste Treffer keine Wächterkorrektur zählt
    this.space = { w: 0, h: 0, enemies: [], projectiles: [], beams: [], asteroids: [], markers: [], salvage: [] };
    this.salvaged = 0;
    this.fracht = Fracht.neu();   // EK3 Teil A: { lager, draussen, halt, gesichert, abnehmer, … }
    this.flotte = null;           // EK4: { befehl, welle, hist, stats } – entsteht erst mit dem ersten Flottenbaustein
    this.notsprungIn = null;
    Marken.zuruecksetzen(this);   // SL1B: Hex-Marken (Notrufe, Spuren, Funde, Kontakte)
    this.gespraech = null;        // SL2: laufendes Gespräch { id, nid, map, pid, z, phase, … }
    this.notsprungVon = null; this.notsprungT = -1;   // EK2: Ort und Zeit des letzten Notfallsprungs (Prüfung rueckzug)
    this.betretenKeys = new Set();   // B1: Landepunkt-Besuche (lpId@missionId) in dieser Partie
    this.transferZiel = null;   // B1 §6.1: { lp, scene } – per transfer.ziel gewählter Landepunkt am aktuellen Ort
    this.finaleBoden = null;    // SUND-04a-3 Boden: Zustand des Boden-Teils der Entscheidungsschlacht (nie gespeichert)
    this.vorbauOrt = null;      // B1: Ort, dessen Landepunkte zuletzt vorgebaut wurden (vorbauBeiAnkunft)
    this.arena = null;   // Testgelände (server/sim/arena.js), nur bei Lobby-Start arena_space/arena_away
    this.explore = new Explore(this);
    this.aways = { platform: away.makeAway(this), wreck: away.makeWreck(this), kesh: away.makeKesh(this) };
    this.away = this.aways.platform;
    // S1 §5.4: Laufzeit-Weltstand existiert in jeder Partie; Kampagne ersetzt ihn beim Start (persistent)
    this.weltstand = Weltstand.create(this, { tutorial: false, persistent: false, dir: this.worldDir });
    this.mission = new Mission(this);
    space.enterScene(this, Welt.startOrt(), { docked: true });
    this.bots = [];
    bots.ensureBotCount(this);
    this.asteroidsDirty = true;
    this.sentFinaleKey = null; this.sentExploreVersion = -1; this.sentLogVersion = -1; this.sentBookVersion = -1; this.sentSektorenVersion = -1; this.sentTransferKey = null; this.sentLageKey = null; this.sentRufKey = null; this.sentAbsichtKey = null; this.sentFunkKey = null; this.sentBittenKey = null; this.sentAbenteuerKey = null; this.sentInfoKey = null;
    this.runId = null;
    for (const p of this.players) this.resetPlayer(p, this.players.indexOf(p));
    this.refreshWorldList();
  }

  setAwayMap(id) { if (this.aways[id] && this.away !== this.aways[id]) this.away = this.aways[id]; }

  resetPlayer(p, idx) {
    const sp = W.Maps.SHIP_SPAWNS[idx % W.Maps.SHIP_SPAWNS.length];
    const c = W.tileCenter(sp.x, sp.y);
    Object.assign(p, { zone: 'ship', x: c.x, y: c.y, dir: 'down', moving: false, console: null, carry: null, carryCharges: 0,
      hp: this.C.player.hp, downed: false, downedFor: 0, hold: null, beamLock: false, actDown: false,
      gear: { werkzeuggurt: false }, input: { mx: 0, my: 0 }, shootReadyAt: 0,
      shield: null, wound: false, bleed: null, medkit: 0, cv: 0, fl: false, crouch: false, lift: null, liftSel: null, stunBis: 0, schubsBereit: 0 });
  }

  nextId(prefix) { return prefix + (++this.idCounter); }
  playerById(id) { return this.players.find((p) => p.id === id); }

  // ---------- Ausgabe ----------
  broadcast(obj) {
    const s = JSON.stringify(obj);
    for (const c of this.conns) {
      if (!c.player && !c.observer) continue;
      try { c.sendRaw ? c.sendRaw(s) : c.send(obj); } catch (e) { this.countError('send', e); }
    }
  }
  sendTo(conn, obj) { try { conn.send(obj); } catch (e) { this.countError('send', e); } }
  emit(kind, data) {
    if (this.muteEvents) return;   // QA-Abnahme S1: reset() vor dem Laden meldet sonst „Erstbesuch Hafen (+20 Marken)“
    if (kind === 'missionDone') this.markSaveDue('missionDone');   // S1 §5.3: speichern am Tick-Ende (auch ohne Dock)
    this.telemetrie.vonEmit(kind, data);   // TEL-01 A: Übersetzer (Positivliste), wirft nie
    this.broadcast(Object.assign({ t: 'event', kind }, data));
    this.mitschnitt && this.mitschnitt.vonEmit(kind, data);   // MIT-01 A: Beobachter hinter dem Broadcast (wirft nie)
  }
  notice(p, text, dur) {
    const msg = { t: 'event', kind: 'notice', pid: p.id, text };
    if (dur > 0) msg.dur = dur;   // TRA-04 A: optionale Anzeigedauer in s (Client: Hud.pushNotice)
    if (p.conn) this.sendTo(p.conn, msg);
    this.mitschnitt && this.mitschnitt.anzeige(p, text);   // MIT-01 A H7: Beobachter (wirft nie)
  }
  oda(text, onceKey) {
    if (onceKey) { if (this.odaSeen.has(onceKey)) return; this.odaSeen.add(onceKey); }
    this.emit('oda', { text });
    this.emit('sfx', { name: 'oda_blip' });
  }
  missionEvent(name, data) {
    this.telemetrie.vonMissionEvent(name, data);   // TEL-01 A: vor allen Seiteneffekten, wirft nie
    // SUND-04a-2 P1: Andocken beendet Faden-Szenen und liefert Fracht ab (nur mit FAEDEN=1). Nacharbeit L2: das geschieht VOR dem Zählen der Tätigkeit (sonst läuft die Frist des Beats mit genau dieser
    // Tätigkeit ab und die Ware ist weg, bevor sie abgeliefert wird)
    if (name === 'docked') { this.markSaveDue('docked'); if (this.weltsim) { try { FadenSzene.andockenHook(this); } catch (e) { this.countError('faden-szene-andocken', e); } } if (this.weltsim && require('./sim/faden.js').aktiv(this)) { try { AbenteuerBrett.beiAndocken(this); } catch (e) { this.countError('abenteuer-brett-andocken', e); } } else this.lageGrenze('andocken'); }   // FRE-02 B2: mit Weltsim und FAEDEN=1 fuellt das Brett beim Andocken (beiAndocken ruft selbst genau einmal lageGrenze('andocken')); sonst wie bisher nur die Grenze   // SUND-03 A2: Andocken ist eine Tätigkeitsgrenze des Lage-Spielleiters
    if (name === 'notsprung' && this.weltsim) { try { FadenFracht.notsprung(this); } catch (x) { this.countError('faden-fracht-notsprung', x); } }   // SUND-04a-2 P1, Nacharbeit L5: ein gelungener Notsprung (Ereignis, auch der Debug-Befehl) verliert die Ware an Bord; ohne Fäden: nichts
    if (this.weltsim) { try { FadenBoden.ereignis(this, { name, data }); } catch (e) { this.countError('faden-boden', e); } }   // FAB-01 A: Boden-Ereignisse (beamedDown, beamedUp, npcRescued, personAnBord, personAbgegeben) an laufende Beats angemeldeter Art; ohne FAEDEN=1 und ohne Handler sofort zurueck
    if (name === 'notsprung') this.notsprungIn = this.mission ? this.mission.activeId || null : null;   // B3: Prüfung notgesprungen   // S1 §5.3: speichern am Tick-Ende, wenn noch angedockt
    if (name === 'enemyKilled' && this.flotte && data && data.enemy) { try { Flotte.onEnemyKilled(this, data.enemy); } catch (e) { this.countError('flotte-kill', e); } }   // EK4: Abschüsse zählen für Befehle
    if (this.simSzene && (name === 'enemyKilled' || name === 'allyLost')) { try { SimSzene.ereignis(this, name, data); } catch (e) { this.countError('sim-szene-ereignis', e); } }   // SUND-02a A2: Verluste der Sim-Szene
    // SUND-02a A2 (Takt): Ein erledigter Notruf ist ein Szenenende ohne Sprung – in Freie Fahrt Sund genau ein Tick (ohne Wirkungen). Ablaufen und Ablehnen sind keine
    // Szenen, der Sprung danach tickt selbst; während einer Sim-Szene tickt deren Ende.
    if (name === 'notrufErledigt' && this.weltsim && !this.simSzene) { try { Kriegslage.szeneAbschliessen(this, { wirkungen: [], wo: 'notruf' }); } catch (e) { this.countError('kriegslage-notruf', e); } }
    try { this.mission.onEvent(name, data || {}); } catch (e) { this.countError('mission-event', e); }
  }
  log(...a) { this.logFn(...a); }

  // SUND-02b B: Hook der Werft (Ruf-Feld an Ausbaustufen): Rang der Crew >= verlangter Rang; ohne Modus Freie Fahrt Sund immer wahr (kein Ruf-System)
  rufErreicht(rang) { return Ruf.rufErreicht(this, rang); }
  countError(where, err) {
    this.errors++;
    Haken.fehler(this, where);   // TEL-01 B2: Zaehler je Zeitreihen-Fenster (nur Zahl und Schluessel)
    const now = Date.now();
    const last = this.errorLog[where] || 0;
    if (now - last > 2000) { this.errorLog[where] = now; console.warn(`[Pantheon] Fehler in ${where} (gesamt ${this.errors}):`, err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err); }
  }
  safe(where, fn) { try { fn(); } catch (e) { this.countError(where, e); } }

  // ---------- Verbindungen ----------
  addConnection(conn) { this.conns.add(conn); conn.player = null; }

  removeConnection(conn) {
    this.conns.delete(conn);
    const p = conn.player;
    if (!p || p.conn !== conn) return;
    p.conn = null; p.connected = false;
    this.paused = false;   // S1 §6: Trennen beendet die Solo-Pause
    this.platzFreigeben(p, 'abgang');
    if (this.phase === 'lobby') {
      this.raeumeKarte(p);   // die ID wird neu vergeben, die Mitspieler räumen die alte Karte
      this.players = this.players.filter((o) => o !== p);
      BotSpieler.botsNachLetztemMenschenRaeumen(this);   // BOT-01 B2: eine Lobby ohne Mensch ist leer
      if (!this.players.length) { this.lobbyOpts.liveSpielleiter = false; this.lobbyOpts.trainingSprache = false; }   // FRE-01 Nacharbeit W1: leere Lobby, die nächste Gruppe entscheidet neu
      this.telemetrie.spielerWeg(p.id);   // TEL-01 A: nur Slot und Zahl; vor checkLobbyStart, sonst landet der Abgang als Phantom in der gerade begonnenen Session
      this.checkLobbyStart();
    } else {
      this.telemetrie.spielerWeg(p.id);   // TEL-01 A: nur Slot und Zahl
    }
    this.log(`Spieler ${p.name} getrennt.`);
    if (this.zerstoertOffen && this.phase !== 'lobby') this.zerstoertPruefen();   // SYS-01 A2 Nacharbeit: A hat OK gedrückt, B trennt -> Lobby
  }

  // Ein Platz wird frei (Mensch trennt, Bot macht Platz): Eingaben null (inkl. Rennen), Halteaktion und Aktionstaste weg, Konsole verlassen;
  // in der Partie am Boden: Fracht fallen lassen, aufs Schiffspad, Beam-Sperre weg. Einziger Weg dafür (removeConnection und zuFreiemPlatz in bots/spieler.js).
  platzFreigeben(p, grund) {
    p.input.mx = 0; p.input.my = 0; if (p.input.run) p.input.run = false; p.actDown = false; p.hold = null;
    if (p.console) interior.konsoleVerlassen(this, p, grund);
    if (this.phase !== 'lobby' && p.zone === 'away') {
      if (p.carry) interior.dropCarry(this, p);
      interior.placeOnShipPad(this, p);
      p.beamLock = false;
    }
  }

  handleRaw(conn, raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    this.handleMessage(conn, msg);
  }

  handleMessage(conn, msg) {
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    try {
      const C = Protocol.C;
      if (msg.t === C.PING) return this.sendTo(conn, { t: 'pong', ts: msg.ts });
      if (msg.t === C.HELLO) {
        this.onHello(conn, msg);
        if (Crew.menschen(this) !== 1) this.paused = false;   // S1 §6: zweiter Spieler beendet die Solo-Pause
        return;
      }
      const p = conn.player;
      if (!p || p.conn !== conn) return;
      if ('komp' in msg) msg.komp = Protocol.normKomp(msg.komp);   // TEC-01 Nacharbeit 1.3: der Komponentenwunsch (Typbuchstabe, act / repair.start / technik.repair) wird HIER an der einen Stelle normalisiert; unbekannt = kein Wunsch
      if (msg.t !== C.DEBUG && msg.t !== 'clientError') Haken.eingabe(this, p, msg.t === C.INPUT ? 'bew' : 'akt');   // TEL-01 B2: Eingaben je Slot und Fenster zaehlen (nur Anzahl und grobe Art, nie Inhalt)
      if (this.zerstoertOffen && msg.t !== C.MENU && msg.t !== C.PING && msg.t !== C.LEAVE && msg.t !== C.DEBUG) return;   // SYS-01 A2b: nach dem Tod der Lerche keine Befehle mehr, nur OK und Verlassen (Debug-Befehle bleiben für die Sichtprüfung)
      switch (msg.t) {
        case C.READY: if (this.phase === 'lobby') { p.ready = !!msg.ready; this.checkLobbyStart(); } break;
        case C.LOBBY_OPT:
          if (this.phase === 'lobby' && typeof msg.skipDrill === 'boolean' && msg.skipDrill !== this.lobbyOpts.skipDrill) {
            this.lobbyOpts.skipDrill = msg.skipDrill;
            this.log(`${p.name}: Hafen-Übung ${msg.skipDrill ? 'überspringen' : 'spielen'}.`);
          }
          // M2: Direktstart der Planetenmission (CONTRACT-M2 §3.3)
          if (this.phase === 'lobby' && this.startModi().includes(msg.startMission) && msg.startMission !== this.lobbyOpts.startMission) {
            this.lobbyOpts.startMission = msg.startMission;
            if (!Training.hatSprachwahl(msg.startMission)) this.lobbyOpts.trainingSprache = false;   // TRA-01 A1: Sprachwahl gilt nur für das Captain-Training
            if (msg.startMission !== Kriegslage.MODUS) this.lobbyOpts.liveSpielleiter = false;   // FRE-01 B: Wechsel weg von der Freien Fahrt setzt die Kostenentscheidung zurück
            this.log(`${p.name}: Start ${(Protocol.START_LABELS && Protocol.START_LABELS[msg.startMission]) || msg.startMission}.`);
          } else if (this.phase === 'lobby' && msg.startMission === 'labor' && !Labor.an(this.C)) this.notice(p, 'Das Szenario-Labor ist auf diesem Server aus.');
          // AP3a: Szenario-Labor – Auswahl und Parameter (Felder werden zusammengeführt; jeder darf umschalten)
          if (this.phase === 'lobby' && msg.labor && typeof msg.labor === 'object') this.setLaborOpts(p, msg.labor);
          // AP3a: Waffe je Spieler für Wellen Boden und Labor (gesetzt beim Start, vor dem Beamen); null = gespeicherte Wahl
          if (this.phase === 'lobby' && 'waffe' in msg) {
            const wf = msg.waffe == null ? null : String(msg.waffe);
            if (wf === null || (Protocol.WAFFEN_WAHL || []).includes(wf)) p.lobbyWaffe = wf;
          }
          // B1 §4: Direktstart Testgelände mit Kartenparametern { arena: { art, schablone?, seed, bauweise, besitz, zustand, fraktion?, staerke?, haltung? } }
          if (this.phase === 'lobby' && 'arena' in msg) this.lobbyOpts.arena = Game.arenaParams(msg.arena);
          // Bodenkampf: Wellen – Kartenwahl (null = Altweg ohne Wellen)
          if (this.phase === 'lobby' && 'wellen' in msg) {
            const k = msg.wellen == null ? null : String(msg.wellen);
            if (k === null || (Protocol.WELLEN_KARTEN || []).includes(k)) {
              if (k !== this.lobbyOpts.wellen && k) this.log(`${p.name}: Wellen-Karte ${(Protocol.WELLEN_KARTEN_NAMEN || {})[k] || k}.`);
              this.lobbyOpts.wellen = k;
            }
          }
          // W2 AP3b: Wellen All – Szenenwahl (null = Altweg ohne Wellen); jeder darf umschalten
          if (this.phase === 'lobby' && 'szene' in msg) {
            const z = msg.szene == null ? null : String(msg.szene);
            const def = z ? arena.szeneDef(this, z) : null;
            if (z === null || def) {
              if (def && z !== this.lobbyOpts.szene) this.log(`${p.name}: Wellen All – ${def.name}.`);
              this.lobbyOpts.szene = z;
            }
          }
          // BOD-01: Grabenangriff – Variantenwahl je Abschnitt der festen Karte (jeder darf umschalten)
          if (this.phase === 'lobby' && msg.graben && typeof msg.graben === 'object' && !Array.isArray(msg.graben)) {
            const r = require('./sim/graben.js').auswahlSetzen(this, this.lobbyOpts.graben, msg.graben);
            if (r.fehler) this.notice(p, r.fehler);
            else { if (JSON.stringify(r.auswahl) !== JSON.stringify(this.lobbyOpts.graben)) this.log(`${p.name}: Grabenangriff ${JSON.stringify(r.auswahl)}.`); this.lobbyOpts.graben = r.auswahl; }
          }
          // S1 §6: Weltstand zum Fortsetzen wählen (null = neu)
          if (this.phase === 'lobby' && 'world' in msg) {
            const id = msg.world == null || msg.world === '' ? null : String(msg.world);
            if (id === null) { if (this.lobbyOpts.world) this.log(`${p.name}: neuer Weltstand.`); this.lobbyOpts.world = null; }
            else {
              const w = this.worldList.find((o) => o.id === id);
              if (!w) this.notice(p, 'Diesen Weltstand gibt es nicht (mehr).');
              else if (w.state !== 'ok') this.notice(p, w.grund || 'Dieser Weltstand lässt sich nicht fortsetzen.');
              else if (this.lobbyOpts.world !== id) { this.lobbyOpts.world = id; this.lobbyOpts.liveSpielleiter = false; this.log(`${p.name}: Fortsetzen „${w.name}“ (${id}).`); }   // FRE-01 B: Fortsetzen läuft nie live
            }
          }
          // FRE-01 B: Live-Spielleiter (echter Claude auf dem Abo, Kostenentscheidung) – nur Freie Fahrt mit neuer Welt, nur in der Lobby, jeder darf umschalten; nach Modus und Weltstand verarbeitet, damit eine Sammelnachricht stimmt
          if (this.phase === 'lobby' && typeof msg.liveSpielleiter === 'boolean' && msg.liveSpielleiter !== this.lobbyOpts.liveSpielleiter
            && this.lobbyOpts.startMission === Kriegslage.MODUS && !this.lobbyOpts.world) {
            this.lobbyOpts.liveSpielleiter = msg.liveSpielleiter;
            this.log(`${p.name}: Live-Spielleiter ${msg.liveSpielleiter ? 'an (echter Claude)' : 'aus'}.`);
          }
          // TRA-01 A1: Sprachwahl des Captain-Trainings – nur Lobby, nur Modi mit Sprachwahl (training_captain), jeder darf umschalten (nach dem Modus verarbeitet)
          if (this.phase === 'lobby' && typeof msg.trainingSprache === 'boolean' && msg.trainingSprache !== this.lobbyOpts.trainingSprache
            && Training.hatSprachwahl(this.lobbyOpts.startMission)) {
            this.lobbyOpts.trainingSprache = msg.trainingSprache;
            this.log(`${p.name}: Training Captain ${msg.trainingSprache ? 'mit Sprache' : 'ohne Sprache'}.`);
          }
          break;
        case C.TRAINING_START: Training.direktStart(this, p, msg); break;   // TRA-02: Regeln in sim/training.js
        case C.LOBBY_BOT: BotSpieler.lobbyBotBefehl(this, p, msg); break;   // BOT-01 B2: nur Lobby, die Prüfung steht in den Funktionen
        case C.BOT_BEFEHL: BotAnnahme.annehmen(this, p, msg); break;   // BOT-01 C1: Regeln und Antwort in bots/annahme.js
        case C.BOT_GESPRAECH: BotGespraech.annehmen(this, p, msg); break;   // BOT-05 B1: Regeln, Antwort und Ablauf in bots/gespraech.js
        case C.WORLD: this.onWorldMsg(conn, p, msg); break;   // S1 §6
        case C.MENU: this.onMenuMsg(p, msg); break;           // S1 §6
        case C.INPUT: {
          if (this.phase === 'lobby') break;
          const mx = Number(msg.mx), my = Number(msg.my);
          p.input.mx = Number.isFinite(mx) ? clamp(mx, -1, 1) : 0;
          p.input.my = Number.isFinite(my) ? clamp(my, -1, 1) : 0;
          p.input.run = !!msg.run;   // Shift = rennen (C.player.runFactor)
          if (Number.isFinite(msg.seq)) p.lastSeq = msg.seq;
          away.setAim(this, p, msg.aim);   // FIX-ZIELEN: Zielwinkel (Grad) → Blickrichtung; fehlt = Laufrichtung
          break;
        }
        case C.ACT: if (this.phase !== 'lobby') interior.onAct(this, p, !!msg.down, msg.komp); break;   // TEC-01 B1: optionaler Komponentenwunsch (Typbuchstabe, schon normalisiert)
        case C.SHOOT: if (this.phase !== 'lobby') {   // B2: los = Lanze loslassen; dist = Zielabstand in Kacheln (Wurfweite)
          const dist = msg.dist == null ? NaN : Number(msg.dist);
          away.shoot(this, p, Number(msg.angle), msg.los === true ? { los: true } : Number.isFinite(dist) && dist >= 0 ? { dist } : undefined);
        } break;
        case C.MARK: if (this.phase !== 'lobby') away.setMarker(this, p, Number(msg.x), Number(msg.y)); break;
        case C.DROP: if (this.phase !== 'lobby') interior.onDrop(this, p); break;
        case C.LEAVE: interior.konsoleVerlassen(this, p, 'spieler'); break;
        case C.SCHUBS: if (this.phase !== 'lobby') { const why = interior.schubs(this, p); if (why) this.notice(p, why); } break;   // Spieltest: Schubs an Bord
        case C.CMD: if (this.phase !== 'lobby') this.onCmd(p, msg); break;
        case C.DEBUG: this.onDebug(p, msg); break;
        case 'clientError': {   // B1 (F7): gedrosselte Client-Fehlermeldung; nur Log, kein countError („Fehler Server“ bleibt sauber)
          this.log(`Client ${p.name}: ${String(msg.label).slice(0, 80)} ×${msg.n | 0} – ${String(msg.msg).slice(0, 300)}`);
          if (msg.stack) console.warn(`[Client ${p.name}] ${String(msg.stack).slice(0, 1500)}`);
          break;
        }
        default: break;
      }
    } catch (e) { this.countError('message:' + msg.t, e); }
  }

  onHello(conn, msg) {
    const C = this.C;
    if (this.roomCode) {
      const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase().slice(0, 16) : '';
      if (code !== this.roomCode) {
        this.sendTo(conn, { t: 'error', code: Protocol.ERR.BADCODE,
          text: code ? 'Falscher Raumcode – bitte nachfragen und neu eingeben.' : 'Dieser Server braucht einen Raumcode.' });
        return;
      }
    }
    const clientId = typeof msg.clientId === 'string' ? msg.clientId.slice(0, 64) : null;
    const name = typeof msg.name === 'string' ? msg.name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12) : '';
    let p = clientId ? this.players.find((o) => !Crew.istBot(o) && o.clientId === clientId) : null;   // BOT-01 B2 Nacharbeit: nie einen Bot kapern
    if (!p && conn.player) p = conn.player;
    if (p) {
      if (p.conn && p.conn !== conn) {
        // Gleiche clientId in einem zweiten Tab: alten Tab mit 'full' stilllegen (Client verbindet dann nicht neu),
        // sonst werfen sich beide Tabs endlos gegenseitig raus.
        const old = p.conn; old.player = null;
        this.sendTo(old, { t: 'full', text: 'Das Spiel wurde in einem anderen Tab geöffnet. Dieser Tab ist getrennt – bitte schließen.' });
        try { old.close && old.close(); } catch (e) { /* egal */ }
      }
      p.conn = conn; p.connected = true; conn.player = p;
      if (name) p.name = name;
      this.applyColorWish(p, msg.color);
      this.helloKarte(p, msg);
      this.sendTo(conn, this.welcomeMsg(p.id));
      this.sendeKarte(p);
      Kontingent.frageZustellen(this, p);   // LIV-02: offene Limit-Frage erneut, wenn der Spieler mit color 0 wieder da ist
      this.sentFinaleKey = null; this.sentExploreVersion = -1; this.sentLogVersion = -1; this.sentBookVersion = -1; this.sentSektorenVersion = -1; this.sentTransferKey = null; this.sentLageKey = null; this.sentRufKey = null; this.sentAbsichtKey = null; this.sentFunkKey = null; this.sentBittenKey = null; this.sentAbenteuerKey = null; this.sentInfoKey = null;
      this.telemetrie.spielerBei(p.id, 'wieder', false);   // TEL-01 A
      this.log(`Spieler ${p.name} wieder verbunden.`);
      if (p.zone === 'away') Loadout.standSenden(this, p);   // AUS-01 E: Wiederverbinden am Boden: das HUD braucht den Stand erneut
      return;
    }
    BotSpieler.botVerdraengtFuerMensch(this);   // BOT-01 B2: bei vollem Server räumt der zuletzt hinzugefügte Bot
    if (this.players.length >= C.maxPlayers) {
      const free = this.players.find((o) => !o.connected);
      if (!free) { this.sendTo(conn, { t: 'full', text: 'Server voll – es sind schon 4 Crewmitglieder an Bord.' }); try { conn.close && conn.close(); } catch (e) { /* egal */ } return; }
      free.clientId = clientId; free.conn = conn; free.connected = true; conn.player = free;
      if (name) free.name = name;
      this.applyColorWish(free, msg.color);
      const hatteKarte = !!free.karte;
      free.karte = null;   // CHA-01 B1: die Karte gehörte dem früheren Besitzer des Platzes
      this.helloKarte(free, msg);
      this.sendTo(conn, this.welcomeMsg(free.id));
      this.sendeKarte(free, hatteKarte);   // k = null nur, wenn die anderen eine alte Karte dieses Platzes räumen müssen
      Kontingent.frageZustellen(this, free);   // LIV-02: wie beim Wiederverbinden
      this.telemetrie.spielerBei(free.id, 'uebernahme', this.phase !== 'lobby');   // TEL-01 A
      try { Loadout.waffeAbgleichen(this, free); } catch (e) { this.countError('loadout', e); }   // AUS-01: Waffe des Vorbesitzers weicht evtl. vom Loadout des Neuen ab
      if (free.zone === 'away') Loadout.standSenden(this, free);   // AUS-01 E: wie beim Wiederverbinden: das Boden-HUD braucht den Stand
      this.sentFinaleKey = null; this.sentExploreVersion = -1; this.sentLogVersion = -1; this.sentBookVersion = -1; this.sentSektorenVersion = -1; this.sentTransferKey = null; this.sentLageKey = null; this.sentRufKey = null; this.sentAbsichtKey = null; this.sentFunkKey = null; this.sentBittenKey = null; this.sentAbenteuerKey = null; this.sentInfoKey = null;
      return;
    }
    const used = new Set(this.players.map((o) => o.id));
    let n = 1; while (used.has('p' + n)) n++;
    p = { id: 'p' + n, clientId, name: name || `Crew ${n}`, color: null, ready: false, connected: true, conn, lastSeq: 0 };
    this.resetPlayer(p, this.players.length);
    this.players.push(p);
    conn.player = p;
    this.applyColorWish(p, msg.color);
    this.helloKarte(p, msg);
    if (this.phase !== 'lobby') {
      p.ready = true;
      // BOT-01 B: Bots treten nicht über hello bei, dann ist hier nichts zu filtern
      this.oda(`${p.name} ist an Bord gekommen. Willkommen in der Schicht!`, null);
    }
    this.sendTo(conn, this.welcomeMsg(p.id));
    this.sendeKarte(p);
    Kontingent.frageZustellen(this, p);   // LIV-02: wie beim Wiederverbinden
    this.sentFinaleKey = null; this.sentExploreVersion = -1; this.sentLogVersion = -1; this.sentBookVersion = -1; this.sentSektorenVersion = -1; this.sentTransferKey = null; this.sentLageKey = null; this.sentRufKey = null; this.sentAbsichtKey = null; this.sentFunkKey = null; this.sentBittenKey = null; this.sentAbenteuerKey = null; this.sentInfoKey = null;
    this.telemetrie.spielerBei(p.id, 'neu', this.phase !== 'lobby');   // TEL-01 A: Nachzügler = Beitritt während der Partie
    this.log(`Spieler ${p.name} (${p.id}) beigetreten.`);
  }

  // ---------- CHA-01 B1: Charakterkarte ----------
  // Aus dem hello: Karte prüfen und speichern, Name aus der Karte (eindeutig in der Crew). Ohne Karte (oder ohne Katalog) passiert nichts – der Name bleibt, wie ihn die bisherige Logik gesetzt hat.
  helloKarte(p, msg) {
    if (!charakterKatalog) return;
    const andere = this.players.filter((o) => o !== p).map((o) => o.name);
    if (msg.karte == null) {
      // Wiederverbinden ohne Karte: die gespeicherte Karte bestimmt den Namen (nicht hello.name)
      if (p.karte) p.name = p.karte.name = Charakter.eindeutigerName(p.karte.name, andere);
      return;
    }
    const roh = msg.karte;
    p.karte = Charakter.pruefeKarte(roh, charakterKatalog);
    const wunsch = Charakter.pruefeName(typeof roh === 'object' ? roh.name : null);
    p.name = p.karte.name = Charakter.eindeutigerName(wunsch || Charakter.pruefeName(p.name) || Charakter.STANDARD_NAME, andere);
  }
  // BOT-05 A1: feste Karte einer Bot-Figur (figur.karte aus content/bots/figuren.json) für einen Bot, danach Ereignis karte. Der Name der Figur gilt; trägt ihn schon jemand in der Crew (ein Mensch behält seinen), hängt eindeutigerName einen Zählsuffix an den Bot.
  // Die Karte wird kopiert (die Figurendatei bleibt unberührt) und geht durch pruefeKarte; ohne Katalog nur der Name
  botKarteSetzen(p, figur) {
    const andere = this.players.filter((o) => o !== p).map((o) => o.name);
    const name = Charakter.eindeutigerName(figur.karte.name, andere);
    if (!charakterKatalog) { p.name = name; p.karte = null; return; }
    p.karte = Charakter.pruefeKarte(Object.assign(JSON.parse(JSON.stringify(figur.karte)), { name }), charakterKatalog);
    p.name = p.karte.name;
    this.sendeKarte(p);
  }
  // Ereignis karte an alle (nur mit Karte; nach Übernahme eines Platzes durch einen Spieler ohne Karte k = null)
  sendeKarte(p, auchLeer) {
    if (p.karte) this.emit(Protocol.EVT_KARTE, { pid: p.id, k: p.karte });
    else if (auchLeer) this.emit(Protocol.EVT_KARTE, { pid: p.id, k: null });
  }
  // Spieler verlässt die Lobby: Mitspieler vergessen seine Karte (k = null), sonst erbt der nächste mit derselben ID sie
  raeumeKarte(p) {
    if (p.karte) this.emit(Protocol.EVT_KARTE, { pid: p.id, k: null });
  }
  // Platz eines Bots wird frei für einen Menschen: die Karte gehörte dem Bot (Mitspieler räumen sie, k = null)
  karteVergessen(p) { this.raeumeKarte(p); p.karte = null; }
  hatCharakterkarte(p) { return !!p.karte; }   // Frage an game.js: die Karte selbst liest kein anderer Servercode (tools/test-trefferbox.js)
  karteOutfit(p, msg) {
    if (!charakterKatalog || !p.karte) return;
    if (p.console !== 'spind') return;   // CHA-01 D: nur am eigenen Spind-Pult (Konsole spind wird nur im eigenen Quartier geöffnet); Alarm blockiert nicht
    const outfit = Charakter.pruefeOutfit(msg.outfit, charakterKatalog);
    if (JSON.stringify(outfit) === JSON.stringify(p.karte.outfit)) return;   // unverändert: kein Ereignis
    p.karte.outfit = outfit;
    this.sendeKarte(p);
  }

  // ---------- B1 §9: gebaute Außenkarten an die Clients (Ereignis awayMap) ----------
  // Kompilierte Karte eines Landepunkts (Vertrag `Karte`, CONTRACT-B1 §2). Handkarten (art 'hand') kennt der Client statisch.
  karteOf(lpId) {
    if (!lpId) return null;
    const reg = (W.AWAY_MAPS || {})[lpId];
    const k = reg && (reg.karte || (Array.isArray(reg.rows) && reg.anker ? reg : null));
    if (k) return k;
    const fn = fnOf(landepunkteMod(), 'karte');
    if (fn) { try { return fn(this, lpId) || null; } catch (e) { this.countError('landepunkte-karte', e); } }
    return null;
  }
  // kv = Kartenversion (Seed + bauversion): ändert sich, wenn die Karte neu gebaut wird
  static kartenVersion(k) { return k ? `${k.seed != null ? k.seed : 0}.${k.bauversion || 'x'}` : null; }
  ankerZeile(a) { return ankerZeileVon(a); }   // ITM-01 C: Payload-Zeile eines Ankers (fallen.nachreichen)
  awayMapPayload(k) {
    const fnA = fnOf(ankerMod(), 'payloadAnker');
    const anker = (fnA ? fnA(k) : (k.anker || [])).map(ankerZeileVon);   // ITM-01 C: verborgene Fallen fehlen (anker.payloadAnker = einzige Quelle der Reihenfolge, auch für ao)
    const bereiche = {};
    for (const [id, b] of Object.entries(k.bereiche || {})) {   // rolle/gefecht nur, wenn gesetzt (Budget)
      const o = { name: b.name, rects: b.rects };
      if (b.rolle) o.rolle = b.rolle;
      if (b.gefecht) o.gefecht = true;
      bereiche[id] = o;
    }
    // plaetze: [[platzId, typ, x, y, w, h]] in Kacheln (aus karte.plaetze[].rect)
    const plaetze = Object.keys(k.plaetze || {}).sort().map((id) => { const pl = k.plaetze[id] || {}; const r = pl.rect || [0, 0, 0, 0]; return [id, pl.typ || null, r[0], r[1], r[2], r[3]]; });
    // kanten: [[kantenId, tiles, startZustandIdx]] nach kantenId sortiert (= kantenIdx im Snapshot ko)
    const kanten = Object.keys(k.kanten || {}).sort().map((id) => {
      const kk = k.kanten[id] || {};
      const zs = kantenZustaende(kk.typ);
      const i = zs.indexOf(kk.zustand);
      return [id, kk.tiles || [], i >= 0 ? i : 0];
    });
    const ku = (KULISSE.karten || {})[k.id];   // SL2: Passanten und Gebäudeschilder (shared/kulisse.js); Seed der Karte kommt vom Client aus `kv`
    return { id: k.id, erzeuger: k.erzeuger, art: k.art, bauweise: k.bauweise, besitz: k.besitz, zustand: k.zustand,
      w: k.w, h: k.h, rows: k.rows, anker, bereiche, decks: k.decks || null, kanten, plaetze, kv: Game.kartenVersion(k), huelle: k.meta && k.meta.huelle ? true : undefined,
      ...(k.meta && Array.isArray(k.meta.moebel) && k.meta.moebel.length ? { moebel: k.meta.moebel } : {}), ...(k.meta && k.meta.boden ? { boden: k.meta.boden } : {}), ...(k.meta && k.meta.boden2 ? { boden2: k.meta.boden2 } : {}),   // TA: Siedlungsausstattung + Bodenton (nur Generator mit ausstattung/boden)
      ...(ku ? { ku, seed: k.seed != null ? k.seed : 0 } : {}) };
  }
  // an einen Spieler senden (cmd awayMap.get bzw. syncAwayMaps). -> Fehlertext | null
  sendAwayMap(p, id) {
    const lp = id || (this.away && this.away.map);
    const k = this.karteOf(lp);
    if (!k) return (W.AWAY_MAPS || {})[lp] ? null : 'Karte unbekannt.';   // Handkarte: nichts zu senden
    if (k.art === 'hand') return null;
    const payload = this.awayMapPayload(k);
    const s = Buffer.byteLength(JSON.stringify(payload));
    if (s > (Protocol.AWAY_MAP_MAX_BYTES || 16384)) this.countError('awayMap-groesse', new Error(`${lp}: ${s} B > ${Protocol.AWAY_MAP_MAX_BYTES} B`));
    if (p.conn) this.sendTo(p.conn, Object.assign({ t: 'event', kind: Protocol.EVT_AWAY_MAP || 'awayMap' }, payload));
    p.awayKv = lp + '@' + payload.kv;
    (p.awayEnth || (p.awayEnth = {}))[lp] = { ep: -1, n: 0 };   // ITM-01 C: der Client hat die Liste neu, keine nachgereichten Anker (Fallen.nachreichen sendet sie nach)
    return null;
  }
  // SL7b: gescannte Landepunkte: ihre Karte geht einmal an jeden verbundenen Spieler (Planungstisch), auch wenn niemand dort unten ist.
  // Handkarten (platform/wreck/kesh) kennt der Client statisch; spätere Kartenversionen schickt syncAwayMaps beim Betreten.
  syncPlanMaps() {
    const ex = this.explore; if (!ex || !ex.lpScan.size) return;
    for (const p of this.players) {
      if (!p.connected || !p.conn) continue;
      const sent = p.planSent || (p.planSent = {});
      for (const lp of ex.lpScan) {
        if (sent[lp]) continue;
        const err = this.sendAwayMap(p, lp);
        if (!err) sent[lp] = true;
      }
    }
  }
  // Beim Betreten bzw. sobald der Transfer auf eine gebaute Karte zeigt: jedem verbundenen Spieler einmal je Kartenversion
  syncAwayMaps() {
    const aw = this.away; const lp = aw && aw.map;
    if (!lp || ['platform', 'wreck', 'kesh'].includes(lp)) return;
    const k = this.karteOf(lp);
    if (!k || k.art === 'hand') return;
    const key = lp + '@' + Game.kartenVersion(k);
    for (const p of this.players) if (p.connected && p.conn && p.awayKv !== key) this.sendAwayMap(p, lp);
    Fallen.nachreichen(this, aw, key, k);   // ITM-01 C: enthüllte verborgene Fallen an alle, die sie noch nicht kennen
  }

  // B1 §6.1 cmd transfer.ziel: Landepunkt am aktuellen Ort für den nächsten Transfer wählen. Prüfen und Bauen macht
  // landepunkte.js (BUEHNE): waehlen(game, lpId, p) -> Fehlertext | null, sonst get(game, lpId) (legt game.aways[lpId] an).
  chooseLandepunkt(p, lp) {
    if (!lp) return 'Kein Landepunkt angegeben.';
    if (this.players.some((o) => o.zone === 'away')) return 'Erst alle zurückbeamen.';
    const L = landepunkteMod();
    const waehlen = fnOf(L, 'waehlen');
    if (waehlen) {
      let e = null;
      try { e = waehlen(this, lp, p) || null; } catch (x) { this.countError('landepunkte-waehlen', x); return 'Landepunkt nicht verfügbar.'; }
      if (e) return e;
    } else {
      const get = fnOf(L, 'get');
      if (!get && !this.aways[lp]) return 'Landepunkte noch nicht verfügbar.';
      if (get) { try { get(this, lp); } catch (x) { this.countError('landepunkte-get', x); return 'Landepunkt nicht verfügbar.'; } }
    }
    if (!this.aways[lp]) return 'Landepunkt nicht verfügbar.';
    this.transferZiel = { lp, scene: this.ship.scene };
    this.setAwayMap(lp);
    return null;
  }

  // B1 §4: Parameter des Direktstarts prüfen (unbekannte Felder fallen weg) -> Objekt | null (= Kesh wie bisher)
  static arenaParams(a) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
    const out = {};
    for (const k of Protocol.ARENA_AWAY_FIELDS || []) {
      const v = a[k];
      if (v == null || v === '') continue;
      if (k === 'seed') { const n = Math.round(Number(v)); if (Number.isFinite(n) && n >= 0) out.seed = n; continue; }
      const s = String(v).toLowerCase().slice(0, 40);
      if (k === 'biom') { if ((Protocol.GELAENDE_BIOME || []).includes(s)) out.biom = s; continue; }   // GEL-01 D: nur gültige Werte, sonst ignoriert
      if (k === 'groesse') { if ((Protocol.GELAENDE_GROESSEN || []).includes(s)) out.groesse = s; continue; }
      if (k === 'hoehle') { if (s === '1' || s === 'true') out.hoehle = true; continue; }   // GEL-02 C: Höhle unter der Wildnis (Testgelände); alles andere = keine Höhle
      if (/^[a-z0-9_.-]+$/.test(s)) out[k] = s;
    }
    if (!out.art) return null;
    if (!(Protocol.KARTEN_ARTEN || []).includes(out.art) || out.art === 'hand') return null;
    if (out.seed == null) out.seed = 1;
    if (out.art !== 'wildnis') { delete out.biom; delete out.hoehle; }   // GEL-01 D: Biom gibt es nur für die Wildnis; GEL-02 C: die Höhle unter der Wildnis ebenso
    if (out.art !== 'wildnis' && out.art !== 'hoehle') delete out.groesse;   // GEL-02 B: Größe auch für die Höhle (Testgelände)
    return out;
  }

  // welcome (§5.1) + B3 §6 sektorkarte (nur hier, nie im Snapshot)
  welcomeMsg(pid) {
    const m = { t: 'welcome', pid, serverVersion: SERVER_VERSION, debug: this.debug, roomCode: this.roomCode };
    const pl = this.playerById(pid); if (pl) pl.awayKv = null;   // B1: gebaute Karte nach (Neu-)Verbindung erneut senden
    const k = sektorkarte();
    if (k) m[Protocol.WELCOME_SEKTORKARTE || 'sektorkarte'] = k;
    const typen = k && Welt.katalogFuerClient();   // KAC-01 C: Katalog nur für Karten mit typ-Hexen (sonst bleibt das welcome byteweise wie vorher)
    if (typen) m[Protocol.WELCOME_SEKTORTYPEN || 'sektortypen'] = typen;
    const karten = {};   // CHA-01 B1: Karten aller Spieler mit Karte (auch getrennter); ohne Karten fehlt das Feld (Nachricht wie bisher)
    for (const o of this.players) if (o.karte) karten[o.id] = o.karte;
    if (Object.keys(karten).length) m.karten = karten;
    return m;
  }

  applyColorWish(p, wish) {
    const taken = new Set(this.players.filter((o) => o !== p && o.color != null).map((o) => o.color));
    const w = Number.isInteger(wish) && wish >= 0 && wish < this.C.maxPlayers ? wish : null;
    if (w != null && !taken.has(w)) { p.color = w; return; }
    if (p.color != null && !taken.has(p.color)) return;
    for (let c = 0; c < this.C.maxPlayers; c++) if (!taken.has(c)) { p.color = c; return; }
  }

  // AP3a: gültige Lobby-Modi (Taste M); 'labor' nur mit CONFIG.lobby.labor
  startModi() {
    const l = Protocol.LOBBY_MODI || Protocol.START_MISSIONS;
    return Labor.an(this.C) ? l : l.filter((m) => m !== 'labor');
  }
  // AP3a: Labor-Liste für die Lobby (aus dem Katalog, einmal je Prozess berechnet)
  laborListe() {
    if (!Game.laborCache) { try { Game.laborCache = Labor.laborListe(); } catch (e) { this.countError('labor-liste', e); return []; } }
    return Game.laborCache;
  }
  setLaborOpts(p, o) {
    const L = this.lobbyOpts.labor;
    if ('id' in o) {
      const id = o.id == null ? null : String(o.id);
      if (id === null || this.laborListe().some((e) => e.id === id)) { if (id !== L.id && id) this.log(`${p.name}: Labor ${id}.`); L.id = id; }
    }
    if ('seed' in o) { const s = Number(o.seed); L.seed = o.seed == null || !Number.isFinite(s) ? null : Math.max(1, Math.min(999999, Math.round(s))); }
    if ('staerke' in o) L.staerke = o.staerke == null ? null : Labor.STAERKEN.includes(o.staerke) ? o.staerke : L.staerke;
    if ('god' in o) L.god = !!o.god;
  }
  // AP3a: Lobby-Snapshot (nur in der Lobby): laborAn, labor, laborListe (nur im Modus labor), waffen { pid: waffe }
  lobbyLaborSnap() {
    const o = { laborAn: Labor.an(this.C) };
    const L = this.lobbyOpts.labor;
    if (o.laborAn) {
      const liste = this.laborListe();
      o.labor = { id: L.id || (liste[0] || {}).id || null, seed: L.seed, staerke: L.staerke, god: !!L.god };
      if (this.lobbyOpts.startMission === 'labor') {
        o.laborListe = liste.map((e) => ({ id: e.id, name: e.name, schauplatz: e.schauplatz, kartenarten: e.kartenarten, landepunkt: e.landepunkt, ort: e.ort, staerke: e.staerke, ...(e.startzustand ? { startzustand: e.startzustand } : {}) }));
      }
    }
    const wf = {};
    for (const p of this.players) if (p.lobbyWaffe) wf[p.id] = p.lobbyWaffe;
    if (Object.keys(wf).length) o.waffen = wf;
    return o;
  }
  // BOD-01: Lobby-Block Grabenangriff (nur im Modus arena_graben): gewählte Varianten und die wählbaren Abschnitte aus den Kartendaten
  lobbyGrabenSnap() {
    if (this.lobbyOpts.startMission !== 'arena_graben') return {};
    try { const G = require('./sim/graben.js'); return { graben: G.auswahl(this, this.lobbyOpts.graben), grabenListe: G.liste(this) }; } catch (e) { this.countError('lobby-graben', e); return {}; }
  }
  // AP3a: Lobby-Waffe beim Start setzen (Wellen Boden, Labor), bevor jemand hinunterbeamt
  lobbyWaffenSetzen() {
    const fn = fnOf(waffenMod(), 'waffeSetzen');
    if (!fn) return;
    for (const p of this.players) {
      if (!p.lobbyWaffe) continue;
      try { const err = fn(this, p, p.lobbyWaffe); if (err) this.countError('lobby-waffe', new Error(`${p.lobbyWaffe}: ${err}`)); } catch (e) { this.countError('lobby-waffe', e); }
    }
  }
  startLabor() {
    const L = this.lobbyOpts.labor;
    const id = L.id || (this.laborListe()[0] || {}).id;
    // Ketten (L.kette = Name aus Labor.KETTEN) nur serverseitig (Bots, Tests) – nie über lobbyOpt, nie in der Lobby
    const k = L.kette ? Labor.kette(L.kette) : null;
    const r = k ? Labor.laborKette(this, k.ids, { seed: L.seed, staerke: L.staerke, god: L.god, map: k.map, loc: k.loc })
      : Labor.laborStart(this, id, { seed: L.seed, staerke: L.staerke, god: L.god, ...(L.buehne ? { buehne: L.buehne } : {}) });   // buehne nur serverseitig (Bots, Tests), nie über lobbyOpt
    if (!r.ok) {
      this.countError('labor-start', new Error(r.fehler));
      this.endSession(null, { grund: 'labor' });
      for (const p of this.players) this.notice(p, 'Labor-Start fehlgeschlagen: ' + r.fehler);
      return false;
    }
    return true;
  }

  checkLobbyStart() {
    if (this.phase !== 'lobby') return;
    const con = Crew.verbundene(this).filter((p) => !Crew.istBot(p));   // BOT-01 B2: Bots sind immer bereit, nur Menschen entscheiden; mit nur Bots startet nichts
    if (con.length && con.every((p) => p.ready)) this.startGame();
  }

  startGame() {
    const sm = this.lobbyOpts.startMission;
    if (!Training.botsVorStart(this)) return;   // TRA-01 E: Trainingsmodi: Ein-Spieler-Modus (sonst abgelehnt), Bots (Captain) in der Lobby-Phase anlegen; sonst ohne Wirkung
    Loadout.slotzahlFestsetzen(this);   // AUS-01 A: einmal je Partie, nach verbundenen Spielern; Nachzügler/Abgang ändern nichts mehr
    // S1 §6: gewählter Weltstand -> fortsetzen (startMission entfällt)
    if (this.lobbyOpts.world && this.worldsEnabled) return this.continueWorld(this.lobbyOpts.world);
    // Weltstand nur für die Kampagne (m1 = mit Tutorial, free = ohne); m3 und Testgelände nie (Kai)
    const campaign = CAMPAIGN_STARTS.includes(sm);
    if (sm === 'labor' && !Labor.an(this.C)) return this.refuseStart('Das Szenario-Labor ist auf diesem Server aus.');   // AP3a
    if (campaign && this.worldsEnabled) {
      this.refreshWorldList();
      if (this.worldList.length >= this.worldMax()) return this.refuseStart('Erst einen Weltstand löschen.');
    }
    // SL1: Karte der Partie wählen (Limes, Sund), bevor reset() Startort und Wissen daraus ableitet; nur die Ketten-Modi wählen eine eigene
    const freieFahrt = sm === Kriegslage.MODUS;   // SUND-01 B: Weltstand, aber ohne Kette und ohne Spielleiter
    Welt.waehle(this, freieFahrt ? Kriegslage.KARTE : UEBUNG_WELTEN[sm] || (campaign && CAMPAIGN_KETTEN[sm] && CAMPAIGN_KETTEN[sm].welt) || Welt.STANDARD);
    this.reset();
    this.szenarioEnvSetzen(freieFahrt ? sm : null, this.lobbyOpts.liveSpielleiter === true);   // FRE-01 A: nach reset() (das setzt das Basis-Env), vor dem ersten Schritt und dem Kopf
    this.phase = 'play';
    this.stats.playTimeStart = this.time;
    this.players.forEach((p, i) => { this.resetPlayer(p, i); p.ready = true; });
    Kontingent.frageZustellen(this);   // LIV-02: eine noch offene Limit-Frage (prozessweit) kommt beim Start der Live-Partie an den Spieler mit color 0; in der Lobby wurde nichts zugestellt
    this.runId = 'run-' + Date.now() + '-' + (++this.runCounter);
    BotGespraech.vorwaermen(this);   // BOT-05 B1: nur mit BOT_GESPRAECH_VORWAERMEN=1
    this.telemetrie.sessionBeginnen();   // TEL-01 A: Kopfzeile reserviert, Ereignisse des Starts landen schon im Protokoll
    if (campaign) {
      this.weltstand = Weltstand.create(this, { tutorial: sm === 'm1' || (!!CAMPAIGN_KETTEN[sm] && CAMPAIGN_KETTEN[sm].tutorial), persistent: true, dir: this.worldDir, countMissing: this.worldsEnabled });
      this.weltstand.lastDockedAt = Welt.startOrt();
      if (Welt.kartenId() !== Welt.STANDARD) this.weltstand.fact('welt_karte', Welt.kartenId(), 'start');   // SL1: Weltstand merkt eine andere Karte als Limes, Fortsetzen wählt sie vor reset()
      if (this.worldsEnabled) {
        const lk = Weltstand.lock(this.worldDir, this.weltstand.id, { port: this.port });
        if (lk.ok) this.worldLock = { dir: this.worldDir, id: this.weltstand.id }; else this.countError('weltstand-lock', new Error(lk.error));
      }
    }
    if (campaign && !CAMPAIGN_KETTEN[sm] && !freieFahrt) this.createSpielleiter();   // S2: vor startCampaign (onCampaignStart); die feste Kette (EK8) braucht keinen Spielleiter
    if (campaign) {   // B2 (Wunsch WAFFEN): neue Kampagne -> leerer Block crew.waffen
      const wr = fnOf(waffenMod(), 'restore');
      if (wr) { try { wr({}, this); Loadout.restore({}, this); } catch (e) { this.countError('weltstand-waffen', e); } }
    }
    if (sm === 'arena_away' || sm === 'arena_graben' || sm === 'labor') this.lobbyWaffenSetzen();   // AP3a: Waffe aus der Lobby vor dem Beamen
    if (!arena.isArena(sm) && sm !== 'labor') this.explore.arrive(Welt.startOrt());   // Testgelände/Labor: keine Hafen-Erstbesuchsansage
    if (campaign && Welt.bodenStart()) Welt.bodenStarten(this);   // SL1: Gruppe startet auf dem Planeten, Lerche im Orbit (vor dem ersten Kapitel)
    if (sm === 'labor') { if (!this.startLabor()) return; }   // AP3a: Szenario-Labor (server/mission/labor.js); Fehler -> Lobby
    else if (sm === 'm3') this.mission.startDirect('m3');
    else if (arena.isArena(sm)) arena.start(this, sm, this.lobbyOpts.arena || null, { wellen: this.lobbyOpts.wellen || null, szene: this.lobbyOpts.szene || null, graben: this.lobbyOpts.graben || null });   // Testgelände Raumkampf / Bodenkampf: Wellen (B1: Karte) / W2: Wellen All (Szene) / BOD-01: Grabenangriff (Variantenwahl)
    else if (freieFahrt) Kriegslage.starten(this);   // SUND-01 B: keine Mission, Crew angedockt am Start der Karte (reset), die Welt tickt ab dem ersten Sprung
    else if (CAMPAIGN_KETTEN[sm]) this.startCampaignMission(CAMPAIGN_KETTEN[sm].tutorial, CAMPAIGN_KETTEN[sm].kampagne);   // EK8
    else this.startCampaignMission(sm !== 'free');
    if ((arena.isArena(sm) && !arena.istUebungsszene(sm)) || sm === 'labor') Geld.standSetzen(this, this.C.werft.testmarken, 'testmarken');   // Testumgebung (Kai 2026-10-22): genug Marken, um alles auszubauen (UEB-01: Übungsszenen ausgenommen)
    this.log(`Partie gestartet mit ${this.players.length} Spieler(n). Seed ${this.seed}.${campaign && this.worldsEnabled ? ' Weltstand ' + this.weltstand.id + '.' : ''}`);
    if (campaign) this.saveWorld('start');   // §5.3: einmal direkt nach dem Start (damit der Stand in der Liste steht)
    this.logRun(false);
    this.telemetrie.kopfFuellen();   // TEL-01 A
  }

  endGame(opts) {
    if (this.phase === 'end') return;
    const o = opts || {};
    if (this.weltstand && this.weltstand.persistent && this.ship.docked) this.saveWorld('endGame');   // §5.3
    this.phase = 'end';
    this.stats.elapsed = this.time - this.stats.playTimeStart;
    this.abspann = o.abspann || null;   // EK8: Sieg und Abspann der Kampagnenkette – kein freies Spiel danach (Client: nur Hauptmenü)
    this.emit('ending', { title: o.title || 'Fortsetzung folgt', text: o.text || null, missions: this.stats.missions, ...(this.abspann ? { abspann: true } : {}) });
    this.logRun(true);
    this.telemetrie.sessionBeenden('kampagnenende');   // TEL-01 A
  }

  logRun(ended) {
    const t = this.mission.state.teaser;
    const f = this.mission.flags;
    store.logRun({
      id: this.runId, startedAt: new Date(Date.now() - (this.time - this.stats.playTimeStart) * 1000).toISOString(),
      endedAt: ended ? new Date().toISOString() : null, playerCount: this.players.length,
      stats: Object.assign({}, this.stats, { locations: this.locationStats() }), flags: { bribed: f.bribed, decision: f.decision, technikerRescued: f.technikerRescued },
      discoveries: this.explore.discoveries(),
      teaser: t && t.status === 'ready' ? { source: t.source, title: t.title } : null, errors: this.errors,
      worldId: this.weltstand && this.weltstand.persistent ? this.weltstand.id : null,   // S1 §5.2
    }, { disabled: this.storeDisabled });
  }
  locationStats() { const o = {}; for (const [k, v] of Object.entries(this.explore.locTime)) o[k] = Math.round(v); return o; }

  // ---------- Teaser (Claude-Bridge, „Fortsetzung folgt“) ----------
  teaserFlags() {
    const f = this.mission.flags;
    return { bribed: f.bribed, decision: f.decision, technikerRescued: f.technikerRescued };
  }
  // S2 Entscheidung 19: Der Teaser „Fortsetzung folgt“ ist durch den Spielleiter abgelöst. Altnamen bleiben als No-op.
  startTeaser() { /* S2: abgelöst (Spielleiter) */ }
  refreshTeaserForFlags() { /* S2: abgelöst */ }

  // ---------- Befehle ----------
  onCmd(p, msg) {
    const c = typeof msg.c === 'string' ? msg.c : (typeof msg.cmd === 'string' ? msg.cmd : '');   // M2: auch { cmd: '…' }
    if (c === Protocol.CMD_KARTE_OUTFIT) { this.karteOutfit(p, msg); return; }   // CHA-01 B1: nur Outfit, nur mit Karte
    // M2 §15: Ducken (Taste C) – ohne Konsole, nur Außenzone auf v2-Karten
    if (c === 'crouch') { const e = combat.setCrouch(this, p, !!msg.on); if (e) this.notice(p, e); return; }
    // M3a §8.1: Minispiel-Reparatur – ohne Konsole, nur Zone ship
    if (Protocol.CMD_REPAIR.includes(c)) { const e = interior.repairCmd(this, p, c, msg); if (e) this.notice(p, e); return; }
    // B3 §4/§6: Notfallsprung – Pilot (helm) oder Captain
    if (c === Protocol.CMD_HELM_NOTSPRUNG) {
      const st = Station.stationOf(p);
      if (st !== 'helm' && st !== 'captain') return this.notice(p, 'Dafür musst du am Steuer oder an der Captain-Konsole sein.');
      if (p.downed) return;
      const fn = fnOf(sprungMod(), 'notsprung');
      let e = fn ? null : 'Notfallsprung noch nicht verfügbar.';
      if (fn) { try { e = fn(this) || null; } catch (x) { this.countError('notsprung', x); e = null; } }
      if (e) this.notice(p, e);
      return;
    }
    // B1 §9: Karte nachfordern (ohne Konsole; Client fehlt die Karte oder kv passt nicht)
    // SL2: Gespräche am Boden brauchen keine Konsole (gespraech.next | pick { opt } | end)
    if (c === 'gespraech.next' || c === 'gespraech.pick' || c === 'gespraech.end') { const e = Gespraech.cmd(this, p, c, msg); if (e) this.notice(p, e); return; }
    if (c === Protocol.CMD_AWAY_MAP_GET) { const e = this.sendAwayMap(p, msg.id == null ? null : String(msg.id)); if (e) this.notice(p, e); return; }
    // R1 §4.4: Tab/Shift+Tab schaltet das Interface (Station), ohne den Ort zu wechseln
    if (c === Protocol.CMD_STATION_TAB) { const e = Station.tab(this, p, Number(msg.dir) < 0 ? -1 : 1); if (e) this.notice(p, e); return; }
    // PAN-01 D: Zusehen und Vorschau am Terminal brauchen keine Konsole (Zuschauer sehen die Ansicht des Nutzers, rein lesend)
    if (c === 'werft.zusehen' || c === 'werft.vorschau') {
      if (p.zone !== 'ship' || p.downed || !p.connected) { if (c === 'werft.zusehen') p.zusehen = false; return; }   // nur an Bord, nicht ausgeschaltet, nicht im Außenteam
      if (c === 'werft.zusehen') { Werft.zusehenSetzen(this, p, msg.on !== false); return; }
    }
    if (c === 'werft.vorschau') { if (p.conn) this.sendTo(p.conn, { t: 'event', kind: 'werftVorschau', pid: p.id, rid: typeof msg.rid === 'string' ? msg.rid.slice(0, 60) : null, vorschau: Werft.vorschau(this, { art: String(msg.art), platz: msg.platz, raum: msg.raum, id: msg.id == null ? (msg.waffe == null ? 'leer' : String(msg.waffe)) : msg.id }) }); return; }
    // SUND-03b A: Funk-Antwort am HUD (jeder, keine Konsole, keine Rolle; die erste Antwort gilt, jede weitere bekommt „schon beantwortet“). Antwort an den Absender: funkAntwort { ok, code?, text? }
    if (c === Protocol.CMD_FUNK_ANTWORT) {
      const r = p.downed ? FunkAntwort.weigerung('am_boden') : FunkAntwort.beantworten(this, String(msg.id), msg.nr == null ? null : Number(msg.nr));   // wer am Boden liegt, bekommt eine Weigerung statt Schweigen
      if (p.conn) this.sendTo(p.conn, Object.assign({ t: 'event', kind: 'funkAntwort', pid: p.id, ok: !r }, r ? { code: r.code, text: r.text } : {}));
      return;
    }
    // SUND-04a-2 P2: Bitte der Geschichtsfäden annehmen oder ablehnen (jeder, keine Konsole; die ERSTE Antwort gilt). Antwort an den Absender: fadenBitteAntwort { pid, ok, code?, text? }
    if (c === Protocol.CMD_FADEN_BITTE) {
      const r = p.downed ? FadenBitte.weigerung('am_boden') : FadenBitte.beantworten(this, String(msg.id), msg.nr == null ? null : Number(msg.nr));
      if (p.conn) this.sendTo(p.conn, Object.assign({ t: 'event', kind: 'fadenBitteAntwort', pid: p.id, ok: !r }, r ? { code: r.code, text: r.text } : {}));
      return;
    }
    // SUND-04b C: Auftragsbrett annehmen oder ablehnen (jeder Spieler, keine Konsole; die Crew entscheidet, die ERSTE Antwort gilt). Antwort an den Absender: abenteuerAntwort { pid, op, ok, code?, text? }
    if (Protocol.CMD_ABENTEUER.includes(c)) {
      const op = c === 'abenteuer.annehmen' ? 'annehmen' : 'ablehnen';
      let r;
      if (p.downed) r = AbenteuerBrett.weigerung('am_boden');
      else { try { r = AbenteuerBrett[op](this, typeof msg.id === 'string' ? msg.id : null); } catch (e) { this.countError('abenteuer-brett-' + op, e); r = AbenteuerBrett.weigerung('fehler'); } }
      if (p.conn) this.sendTo(p.conn, Object.assign({ t: 'event', kind: 'abenteuerAntwort', pid: p.id, op, ok: !r }, r ? { code: r.code, text: r.text } : {}));
      return;
    }
    // AUS-02 A: Slot am Boden benutzen (Waffenwechsel) – ohne Konsole; loadout.slotNutzen lehnt alles ab, was nicht am Boden und handlungsfähig ist (still)
    if (c === Protocol.CMD_SLOT_NUTZEN) { try { Loadout.slotNutzen(this, p, msg.slot); } catch (e) { this.countError('loadout', e); } return; }
    // SCA-01 P1: Scanner am Boden – Frequenz halten und Abbruch (der Start läuft über slot.nutzen); ohne laufenden Scan ohne Wirkung
    if (c === Protocol.CMD_SCAN_STIMME) { try { Scanner.scanStimme(this, p, Number(msg.dir)); } catch (e) { this.countError('scanner', e); } return; }
    if (c === Protocol.CMD_SCAN_ABBRUCH) { try { Scanner.scanAbbrechen(this, p); } catch (e) { this.countError('scanner', e); } return; }
    // LIV-02 P1: Antwort auf die Frage „Limit erhoehen?“ (kontingent.freigeben = Ja, kontingent.ablehnen = Nein): keine Konsole, NUR der Spieler mit p.color === 0 (blaue Markierung), andere bekommen die Absage.
    // Antwort an den Absender: kontingentAntwort { pid, op, ok, code? , text? } und, ausser bei code fehler, kontingentErledigt { pid } (der Client schliesst die Frage)
    if (c === Protocol.CMD_KONTINGENT_FREIGEBEN || c === Protocol.CMD_KONTINGENT_ABLEHNEN) {
      if (p.color !== 0) return this.notice(p, 'Über das Limit entscheidet der Spieler mit der blauen Markierung.');
      const op = c === Protocol.CMD_KONTINGENT_FREIGEBEN ? 'freigeben' : 'ablehnen';
      let r;
      try { r = Kontingent[op](this); } catch (e) { this.countError('kontingent-' + op, e); r = Kontingent.weigerung('fehler'); }
      if (p.conn) {
        this.sendTo(p.conn, Object.assign({ t: 'event', kind: 'kontingentAntwort', pid: p.id, op, ok: !r }, r ? { code: r.code, text: r.text } : {}));
        if (!r || r.code !== 'fehler') this.sendTo(p.conn, { t: 'event', kind: 'kontingentErledigt', pid: p.id });
      }
      return;
    }
    const [prefix] = c.split('.');
    const need = CMD_CONSOLE[prefix];
    if (!need) return this.notice(p, 'Unbekannter Befehl.');
    // R1 §4.4: Rechteprüfung gegen die aktive Station (Ort, solange nicht umgeschaltet) – die einzige Stelle
    if (Station.stationOf(p) !== need) return this.notice(p, 'Dafür musst du an der passenden Konsole sein.');
    if (p.downed) return;
    let err = null;
    const ship = this.ship;
    switch (c) {
      case 'helm.input':   // §21.1: Eingabe ≠ 0 beendet den Allstopp (space.helmInput)
        space.helmInput(this, clamp(Number(msg.turn) || 0, -1, 1), clamp(Number(msg.thrust) || 0, -1, 1));
        break;
      case 'helm.stop': err = space.helmStop(this); if (!err) this.missionEvent('allstopp', { p }); break;   // §21.1 Allstopp
      case 'helm.throttle':   // M3b §2: { delta: ±1 } oder { set: index } (SERVER-FLIGHT)
        err = hasFn('helmThrottle') ? space.helmThrottle(this, msg) : 'Temporegler noch nicht verfügbar.';
        break;
      case 'helm.dodge': { const dir = Number(msg.dir) >= 0 ? 1 : -1; err = space.dodge(this, dir); if (!err) this.missionEvent('ausweichen', { p, richtung: dir > 0 ? 'rechts' : 'links' }); break; }
      case Protocol.CMD_HELM_HAUPTSCHIRM: err = Hauptschirm.ansichtSetzen(this, p, String(msg.ansicht)); break;   // KUL-02 A: Hauptschirm für alle umschalten
      case 'helm.jump': err = space.doJump(this); break;
      case 'helm.schnellsprung': err = Reise.befehl(this); break;   // Spieltest: alle Hops der gewählten Route; während der Reise = abbrechen
      case 'captain.accept': err = this.mission.accept(); break;
      case 'captain.choice': err = this.mission.choice(String(msg.option)); break;
      case 'captain.selectDest': {   // B3 §6: zusätzlich { hex } erlaubt (sprung.js löst SSZZ auf)
        const dest = msg.dest != null ? String(msg.dest) : (msg.hex != null ? String(msg.hex) : '');
        err = space.selectDest(this, dest);
        break;
      }
      // R1 §4.2: Energie, Schilde, Reparaturliste, Bot-Automatik und Überladen gehören der Technik; die alten Namen weisen nur ab
      case 'captain.power': case 'captain.shield': case 'captain.priority': case 'captain.repair': case 'captain.botAuto': case 'captain.overload':
        err = 'Das macht jetzt die Technik.'; break;
      case 'technik.power': err = space.technikPower(this, String(msg.sys), Number(msg.delta)); break;
      case 'technik.module': err = space.technikModul(this, String(msg.id), !!msg.on, msg.raum == null ? null : Number(msg.raum)); break;   // PAN-01 A: Bordmodul ab-/anschalten
      case 'technik.shield': err = space.technikShield(this, Number(msg.sector), Number(msg.delta)); if (!err) this.missionEvent('shieldsChanged', {}); break;
      case 'technik.priority': {
        const t = msg.target;
        if (t === null || t === undefined || t === 'fire' || t === 'breach') ship.priority = t == null ? null : t;
        else if (Protocol.SYSTEMS.includes(t)) {   // M3a §8.2: System-ID -> flick-Eintrag an die Spitze der Reparaturliste
          err = bots.queueFront(this, t);
          if (!err) ship.priority = t;
        } else err = 'Unbekannte Priorität.';
        break;
      }
      case 'technik.repair': err = bots.queueRepairKomponente(this, msg.system, msg.mode == null ? null : String(msg.mode), msg.komp); break;   // TEC-01 E: optionale Zielkomponente (Art) im Eintrag
      case 'technik.botAuto': err = bots.setBotAuto(this, !!msg.on); break;
      case 'captain.burst': err = 'Den Schildstoß gibt es nicht mehr.'; break;   // M3b §0.4: entfallen (Altname)
      case 'weapons.alloc': {
        const mount = MOUNT_ALIAS[msg.mount] || String(msg.mount);
        err = hasFn('weaponsAlloc') ? space.weaponsAlloc(this, mount, Number(msg.delta) >= 0 ? 1 : -1) : 'Ladepunkte noch nicht verfügbar.';   // TODO M3 COMBAT
        break;
      }
      case 'weapons.hold': {
        const mount = MOUNT_ALIAS[msg.mount] || String(msg.mount);
        err = hasFn('weaponsHold') ? space.weaponsHold(this, mount, !!msg.hold) : 'Halten noch nicht verfügbar.';   // TODO M3 COMBAT
        break;
      }
      case 'captain.scan': err = this.mission.scan(p, !!msg.on); break;
      case 'captain.support': err = away.captainSupport(this, String(msg.kind)); break;
      case 'captain.listen': err = this.mission.listen(); break;
      case 'captain.sektorplan.marke': err = Sektorplan.markeSetzen(this, String(msg.hex), Number(msg.x), Number(msg.y), msg.art); break;   // SL4: Marke im Sektorplan
      case 'captain.sektorplan.entfernen': err = Sektorplan.markeEntfernen(this, String(msg.id)); break;
      case 'captain.anzeigeziel': err = CaptainZiel.setzen(this, msg.id == null ? null : String(msg.id)); break;   // OPS-01 C1: eigenes Anzeigeziel des Captains, ship.target bleibt unberührt
      case 'captain.marker': err = space.setMarker(this, 'captain', Number(msg.x), Number(msg.y), !!msg.clear); break;
      case 'technik.overload': err = space.technikOverload(this); break;
      case 'captain.order': err = combat.order(this, msg); break;   // M2: Befehle ans Außenteam
      case 'weapons.charge': {   // §20.3: Lanze aufladen (on: true) / feuern (on: false)
        const mount = msg.mount == null ? 'bow' : (MOUNT_ALIAS[msg.mount] || String(msg.mount));
        const mk = ship.mount[Waffen.normMount(mount, this)];
        const wasCharging = !!(mk && mk.charging);   // PAN-01 C: jede Lanze (Bug 8, Bug 5, Lanzenbatterien)
        err = space.weaponsCharge(this, mount, !!msg.on);
        if (!err && !msg.on && wasCharging) this.missionEvent('weaponsFired', {});
        break;
      }
      case 'weapons.target': err = space.weaponsTarget(this, msg.id == null ? null : String(msg.id)); break;
      case 'weapons.systemziel': err = Zielsysteme.waehle(this, msg.id == null ? null : String(msg.id)); break;   // SUND-04a-1 A: System am gescannten Ziel anvisieren (id) bzw. aufheben (null)
      case 'weapons.fire': {
        // M3a §5.1: Altnamen phase_l/phase_r/both -> port/stbd/all (nur sobald COMBAT die neue Logik liefert)
        const raw = String(msg.mount);
        const mount = hasFn('weaponsAlloc') ? (MOUNT_ALIAS[raw] || raw) : raw;
        err = space.weaponsFire(this, mount); if (!err) this.missionEvent('weaponsFired', {});
        break;
      }
      case 'weapons.reload': err = space.weaponsReload(this); break;
      case 'weapons.strike': err = away.weaponsStrike(this); break;
      case 'weapons.fracht':   // EK3 Teil A: { id? } nächste Fracht in Reichweite an Bord beamen (3 s halten), { off: true } abbrechen
        if (msg.off) Fracht.beamStop(this, 'abgebrochen'); else err = Fracht.beamStart(this, p, msg.id == null ? null : String(msg.id));
        break;
      case 'weapons.person':   // SL0: { id? } Person vom Landepunkt an Bord beamen (Halteprozess), { off: true } abbrechen
        if (msg.off) Fracht.beamStop(this, 'abgebrochen'); else err = PersonenBord.aufnehmenStart(this, p, msg.id == null ? null : String(msg.id));
        break;
      case 'weapons.person_ab': err = PersonenBord.abgebenStart(this, p, msg.id == null ? null : String(msg.id)); break;   // SL0: Person an Station/Landepunkt abgeben
      case 'weapons.abliefern': err = Fracht.abliefernStart(this, p); break;   // EK3 Teil A: beim Abnehmer bzw. an einer Station
      case 'weapons.glyphen.waehle': err = Glyphen.waehle(this, p, msg.i); break;   // SL10: Stern im Glyphenfeld setzen/lösen (Ops)
      case 'weapons.glyphen.senden': err = Glyphen.senden(this, p); break;   // SL10: Auswahl senden (Ops)
      case 'weapons.zonenscan': if (msg.off) Zonen.scanAbbrechen(this); else err = Zonen.scanStarten(this, p); break;   // SL7a: Verzerrungen scannen (Halten, Ops)
      case 'weapons.landescan': if (msg.off) Lpscan.abbrechen(this); else err = Lpscan.starten(this, p); break;   // SL7b: Landepunkt scannen (Halten) bzw. abbrechen
      case 'weapons.abwerfen': err = Ladung.abwerfen(this, msg.art == null ? null : String(msg.art)); break;   // SL6: eine Einheit Ware ins All (Ops)
      case 'weapons.schoepfen': if (msg.off) Ladung.schoepfAbbrechen(this); else err = Ladung.schoepfStart(this, p); break;   // U2: Gas schöpfen (Halteprozess bis zum Abbruch, Ops)
      case 'weapons.posten.gruenden': err = Posten.gruendenStart(this, p); break;   // SUND-02b A1: Posten gründen (Halteprozess an der Ops, Abbruch: weapons.fracht { off })
      case 'weapons.posten.ausbauen': err = Posten.ausbauenStart(this, p); break;   // SUND-02b A1: römischen Posten zum Stützpunkt ausbauen (Halteprozess)
      case 'weapons.posten.angreifen': err = Posten.angreifenStart(this, p); break;   // SUND-02b A2: Posten eines Gegners angreifen/sprengen (Halteprozess = Anlauf, danach die Angriffsszene)
      case 'weapons.verrat.beginnen': err = Verrat.verratStart(this, p); break;   // SUND-02b E: bewusste Aktion „Verrat“ (Halteprozess mit Warnung, Abbruch kostenlos: weapons.fracht { off }), nur in einer Sim-Szene mit römischen Verbündeten
      case 'weapons.verkaufen': err = Ladung.verkaufStart(this, p); break;   // SL6: Ware an einen Händler in Reichweite verkaufen (Halteprozess)
      case 'weapons.scan': err = space.weaponsScan(this, !!msg.on); break;
      case 'weapons.sonde.start': err = Sonden.starteInSzene(this, p, msg.x != null && Number.isFinite(Number(msg.x)) ? { x: Number(msg.x), y: Number(msg.y) } : null); break;   // SL4: Sonde zur Marke (oder x/y)
      case 'weapons.sonde.sprung': err = Sonden.starteDurchSprungpunkt(this, p, String(msg.nach)); break;   // SL4: Sonde durch den Sprungpunkt in den Nachbarsektor
      case 'weapons.notruf.entschluesseln': err = Notrufe.entschluesseln(this, p, String(msg.id)); break;   // SL8: verschlüsselten Ruf öffnen (Ops)
      case 'captain.notruf.fokus': err = Notrufe.fokus(this, String(msg.id)); break;   // SL8: Captain wählt einen Ruf
      case 'captain.notruf.befragen': err = Notrufe.befragen(this, String(msg.id), Number(msg.i)); break;
      case 'captain.notruf.hinfliegen': err = Notrufe.hinfliegen(this, String(msg.id)); break;
      case 'captain.notruf.ablehnen': err = Notrufe.ablehnen(this, String(msg.id)); break;
      case 'weapons.spur.lesen': err = Spur.lesen(this, p, msg.on !== false); break;   // SL5: Spur am Spurkern lesen (on:false = abbrechen)
      case 'weapons.entschl.start': err = Entschl.anlauf(this, p); break;   // SL5: Ops öffnet die Abstimmung
      case 'weapons.entschl.stimme': err = Entschl.stimme(this, p, Number(msg.dir)); break;   // SL5: Frequenz −1 | 0 | 1 (gehalten)
      case 'weapons.entschl.stopp': err = Entschl.abbrechen(this, p); break;   // SL5: abbrechen, Qualität aus dem Verlauf
      case 'weapons.widescan': {   // B1 §3.3 (W5): Weitscan deckt Verstecke der gebauten Karte am Ort auf (anker.markieren)
        err = space.weaponsWidescan(this);
        const mk = !err && fnOf(ankerMod(), 'markieren');
        const lp = this.away && this.away.map;
        if (mk && lp && !['platform', 'wreck', 'kesh'].includes(lp)) { try { mk(this, lp); } catch (e) { this.countError('anker-markieren', e); } }
        break;
      }
      case 'weapons.schilde': err = Alarm.schildeSchalten(this, !!msg.unten); break;   // EK2: Schilde hoch/runter (nur Schleichfahrt)
      case 'weapons.marker':
        if (msg.onTarget) err = space.markerOnTarget(this);
        else err = space.setMarker(this, 'tactical', Number(msg.x), Number(msg.y), !!msg.clear);
        break;
      case 'transfer.down': err = away.consoleBeam(this, p, 'down'); break;
      case 'transfer.up': err = away.consoleBeam(this, p, 'up'); break;
      case 'transfer.recall': err = away.recall(this, msg.pid); break;
      case 'transfer.ziel': err = this.chooseLandepunkt(p, msg.landepunkt == null ? '' : String(msg.landepunkt)); break;   // B1 §6.1
      case Protocol.CMD_LOADOUT_SLOT: {   // AUS-01 A/B: Loadout-Slot setzen (loadout.js), nur an der Ausrüstungsstation; Antwort: Ereignis ausruestungStand an den Absender
        const slot = msg.slot;
        const id = msg.id == null ? null : String(msg.id);
        try { err = Loadout.slotSetzen(this, p, slot, id) || null; } catch (e) { this.countError('loadout', e); err = null; }
        Loadout.standSenden(this, p, err);
        break;
      }
      case Protocol.CMD_AUSRUESTUNG_STAND: Loadout.standSenden(this, p); break;   // AUS-01 B: Stand erneut anfordern (z. B. nach Wiederverbinden an der Station)
      case 'transfer.supply': err = away.supply(this); break;
      case 'shop.buy': err = shop.buy(this, p, String(msg.item)); break;
      case 'werft.ansicht': Werft.ansichtSetzen(this, p, msg); break;
      case 'werft.start': { const r = Werft.szeneStarten(this, p); err = r ? r.text : null; break; }   // PAN-01 D: Rüstphase der Testumgebung beenden   // PAN-01 D: Ansicht des Nutzers für die Zuschauer
      case 'werft.freischalten': case 'werft.umbau': case 'werft.modul': {   // PAN-01 D: am Terminal (Konsole shop), jeder darf; Antwort an den Absender: werftAntwort { ok, op, code?, text? }
        const op = c.slice(6);
        const r = op === 'freischalten' ? Werft.freischalten(this, p, String(msg.art), msg.id)
          : op === 'umbau' ? Werft.umbau(this, p, msg.platz, msg.waffe == null ? 'leer' : String(msg.waffe))
            : Werft.modul(this, p, msg.raum, msg.id == null ? 'leer' : String(msg.id));
        if (p.conn) this.sendTo(p.conn, Object.assign({ t: 'event', kind: 'werftAntwort', pid: p.id, op, ok: !r }, r ? { code: r.code, text: r.text } : {}));
        err = r ? r.text : null;
        break;
      }
      case 'absicht.waehlen': case 'absicht.ablehnen': {   // SUND-02b D: am Terminal (Konsole shop), jeder darf, keine Rolle; die erste Wahl gilt, jede weitere bekommt „schon gewählt“. Antwort an den Absender: absichtAntwort { ok, op, code?, text? }
        const op = c.slice(8);
        const r = op === 'waehlen' ? Absicht.waehlen(this, String(msg.id)) : Absicht.ablehnen(this);
        if (!r && op === 'waehlen') { try { Absicht.meldeGewaehlt(this); } catch (e) { this.countError('absicht-funk', e); } }
        if (!r) this.lageGrenze('absicht');   // SUND-03 A2: Wahl oder Ablehnung einer Strategischen Option ist eine Tätigkeitsgrenze
        if (p.conn) this.sendTo(p.conn, Object.assign({ t: 'event', kind: 'absichtAntwort', pid: p.id, op, ok: !r }, r ? { code: r.code, text: r.text } : {}));
        err = r ? r.text : null;
        break;
      }
      case 'finale.waehlen': case 'finale.bestaetigen': case 'finale.ablehnen': {   // SUND-04a-3: am Terminal (Konsole shop), jeder darf, keine Rolle; zweistufig (waehlen = Anfrage, bestaetigen innerhalb der Frist), die erste Bestätigung gilt. Antwort an den Absender: finaleAntwort { ok, op, code?, text? }
        const op = c.slice(7);
        const r = op === 'waehlen' ? Finale.waehlen(this) : op === 'bestaetigen' ? Finale.bestaetigen(this) : Finale.ablehnen(this);
        if (p.conn) this.sendTo(p.conn, Object.assign({ t: 'event', kind: 'finaleAntwort', pid: p.id, op, ok: !r }, r ? { code: r.code, text: r.text } : {}));
        err = r ? r.text : null;
        break;
      }
      case 'info.kaufen': {   // Art und Kennung aus der Anzeige (msg.art, msg.k): ein inzwischen geändertes Angebot kauft nichts. SUND-03b I: am Terminal (Konsole shop), jeder darf, die Marken sind geteilt; Antwort an den Absender: infoAntwort { ok, op, stufe?, text, code? }, alle sehen Funk (Gerücht, Beleg) und Karte (Beleg)
        let r;
        try { r = Info.kaufen(this, p, String(msg.thema), String(msg.stufe), { art: msg.art, k: msg.k }); } catch (e) { this.countError('info-kaufen', e); r = { ok: false, code: 'fehler', text: Info.WERTE.texte.fehler }; }
        if (p.conn) this.sendTo(p.conn, Object.assign({ t: 'event', kind: 'infoAntwort', pid: p.id, op: 'kaufen', ok: !!r.ok }, r.ok ? { stufe: r.stufe, text: r.text, zuv: r.zuverlaessigkeit } : { code: r.code, text: r.text }));
        err = r.ok ? null : r.text;
        break;
      }
      case 'deco.place': err = shop.placeDeco(this, p, String(msg.slot), msg.item == null ? null : String(msg.item)); break;
      case 'quartier.style': err = shop.setStyle(this, p, String(msg.part), String(msg.value)); break;
      case 'plan.pin': err = onboard.pin(this, p, msg); break;
      case 'plan.unpin': err = onboard.unpin(this, p, String(msg.id)); break;
      // §21.2 Missionsbuch (direkt an mission.js; onboard.js gehört gerade dem CLIENT-Team)
      case 'plan.focus': err = this.mission.setFocus(msg.id == null || msg.id === '' ? null : String(msg.id)); break;
      case 'plan.accept': err = this.mission.acceptEntry(String(msg.id)); break;
      case 'plan.decline': err = this.mission.declineEntry(String(msg.id)); break;   // S2 §4
      case 'captain.escort': {   // S2 §4/§5: Befehl an einen Schützling (escort.js, SCHUETZLING)
        const E = escortMod();
        const befehl = String(msg.befehl);
        if (!Protocol.ESCORT_ORDERS.includes(befehl)) { err = 'Unbekannter Befehl an den Schützling.'; break; }
        if (!E || typeof E.order !== 'function') { err = 'Kein Schützling in Funkreichweite.'; break; }
        try { err = E.order(this, msg.tag == null ? null : String(msg.tag), befehl, p) || null; } catch (e) { this.countError('escort-order', e); err = null; }
        break;
      }
      case 'kustodenpult.input': err = away.kustodenpultInput(this, p, String(msg.color)); break;   // SL0: früher sonde.input
      default: err = 'Unbekannter Befehl.';
    }
    if (err) this.notice(p, err);
  }

  // Debug/Tests: Schiff an einen Ort versetzen (ohne Sprung). docked nur für Orte mit Liegeplatz.
  debugGoto(loc, docked) {
    if (!Locations.get(loc)) return 'Unbekannter Ort.';
    for (const p of this.players) if (p.zone === 'away') interior.placeOnShipPad(this, p);
    space.enterScene(this, loc, { docked: !!docked });
    this.explore.arrive(loc);
    this.missionEvent('jumped', { scene: loc, loc, debug: true });
    return null;
  }

  // SL6/7/10 Debug (Sichtprüfung, Labor, Bots): sl pos x y [grad] | glyphen | bekannt | karte [gruppe] | schalten <gruppe> on|off | lp <id> | beam <lpId> | energie | zaehler <id> <wert>
  onDebugSL(p, a) {
    const sub = a[0];
    if (sub === 'pos') { const sh = this.ship; sh.x = Number(a[1]); sh.y = Number(a[2]); if (a[3] != null) sh.angle = Number(a[3]) * Math.PI / 180; sh.vx = 0; sh.vy = 0; return null; }
    if (sub === 'glyphen') return Glyphen.starten(this, { id: a[1] || 'boje' });
    if (sub === 'bekannt') { Zonen.bekanntMachen(this, 'alle'); return null; }
    if (sub === 'karte') { Zonen.sichtbarMachen(this, a[1] || 'alle', true); return null; }
    if (sub === 'schalten') { Zonen.schalten(this, String(a[1]), a[2] !== 'off'); return null; }
    if (sub === 'lp') { Lpscan.markieren(this, String(a[1])); return null; }
    if (sub === 'beam') {
      Lpscan.markieren(this, String(a[1]));
      const err = this.chooseLandepunkt(p, String(a[1]));
      if (err) return err;
      away.executeBeam(this, [p.id], 'down');   // nur wer den Befehl gibt (die anderen bleiben an Bord, z. B. am Captain)
      return null;
    }
    if (sub === 'energie') { const pi = this.ship.powerIntent || (this.ship.powerIntent = {}); pi.weapons = 0; this.ship.power.weapons = 0; for (const m of this.ship.module.slice()) space.technikModul(this, m.id, false, m.raum); return null; }   // PAN-01 A: Waffen 0 und alle Module aus = 4 Punkte frei (Boje)
    if (sub === 'monster') { const M = this.away && this.away.monster; if (!M) return 'Kein Monster auf dieser Karte.'; M.x = p.x + Number(a[1] || 110); M.y = p.y + Number(a[2] || 0); M.pfad = []; M.pause = Number(a[3] || 0); return null; }   // sl monster [dx dy pause_s]: Monster neben den Spieler stellen (Sichtprüfung)
    if (sub === 'zaehler') { Zonen.zaehlerSetzen(this, String(a[1]), Number(a[2])); return null; }
    return 'sl: pos | glyphen | bekannt | karte | schalten | lp | beam | energie | zaehler';
  }

  onDebug(p, msg) {
    if (!this.debug) return this.notice(p, 'Debug-Befehle sind deaktiviert (Server mit --debug starten).');
    const cmd = msg.cmd;
    let err = null;
    switch (cmd) {
      case 'stage': if (this.phase === 'lobby') this.startGame(); err = this.mission.forceStage(String(msg.stage)); break;
      case 'mission': if (this.phase === 'lobby') this.startGame(); err = this.mission.forceStep(String(msg.id || 'm1'), msg.step ? String(msg.step) : null); break;
      case 'karte': if (this.phase === 'lobby') this.startGame(); err = Welt.waehle(this, String(msg.id || 'sund')) === String(msg.id || 'sund') ? null : 'Karte unbekannt.'; break;   // Debug/Sichtprüfung: Sektorkarte wechseln (sund | limes), danach goto
      case 'sl': err = ['pos', 'glyphen', 'bekannt', 'karte', 'schalten', 'lp', 'beam', 'energie', 'zaehler', 'monster'].includes(String(argList(msg)[0] || '')) ? this.onDebugSL(p, argList(msg)) : this.onDebugSl(p, msg); break;   // Kollision: 'sl' gehört auch dem Spielleiter (S2 §4); Unterbefehle der Sichtprüfung nur mit bekanntem ersten Argument   // SL6/7/10 Labor und Sichtprüfung: pos | glyphen | bekannt | karte | schalten | lp | beam | energie | zaehler
      case 'sitz': if (this.phase === 'lobby') this.startGame(); if (p.zone === 'ship') { const con = String(msg.console || 'weapons'); interior.enterConsole(this, p, con); if (msg.hin) { const sm = W.Maps.ship; for (let y = 0; y < sm.h; y++) for (let x = 0; x < sm.w; x++) if ((sm.info(x, y) || {}).console === con) { const f = [[-1, 0], [0, -1], [0, 1], [1, 0]].find(([dx, dy]) => !sm.solid(x + dx, y + dy)); if (f) { p.x = (x + f[0]) * 32 + 16; p.y = (y + f[1]) * 32 + 16; } } } } else err = 'Nur an Bord.'; break;   // Debug/Sichtprüfung: sofort an eine Konsole setzen (helm | captain | technik | weapons | plan | transfer | ausruestung)
      case 'goto': if (this.phase === 'lobby') this.startGame(); err = this.debugGoto(String(msg.loc), !!msg.docked); break;
      case 'reveal': {
        const loc = String(msg.loc);
        if (loc === 'all') { for (const l of Locations.LOCATIONS) this.explore.reveal(l.id, false); this.explore.openLink('nebel-relais'); this.explore.openLink('kesh'); break; }
        if (!Locations.get(loc)) { err = 'Unbekannter Ort.'; break; }
        this.explore.reveal(loc, false);
        if (loc === 'relais') this.explore.openLink('nebel-relais');
        if (loc === 'kesh') this.explore.openLink('kesh');
        break;
      }
      case 'reactor': {
        const st = String(msg.state);
        const rc = this.ship.reactorCtl;
        if (st === 'online') space.reactorOnline(this, 'Debug: Reaktor online.');
        else if (st === 'overload') { rc.state = 'online'; err = space.technikOverload(this); if (Number.isFinite(msg.left)) rc.overloadLeft = Number(msg.left); }
        else if (st === 'offline') { rc.state = 'overload'; rc.overloadLeft = 0; rc.warned = true; }
        else err = 'Zustand: online | overload | offline.';
        break;
      }
      case 'scanall': {
        for (const e of this.space.enemies) e.scanned = true;
        for (const h of this.explore.hiddenHere()) if (!this.explore.isRevealed(h.id)) this.explore.revealHidden(h, true);
        break;
      }
      case 'damage': {
        const sys = String(msg.system);
        if (!this.ship.systems[sys]) { err = 'Unbekanntes System.'; break; }
        const st = ['ok', 'damaged', 'broken', 'offline'].includes(msg.state) ? msg.state : null;
        if (st === 'ok') {
          interior.setzeZustand(this, sys, 'ok');   // Zustand und Integrität gemeinsam
          interior.pruneRepairQueue(this);
        } else if (st === 'offline') interior.setOffline(this, sys, this.C.emp.offlineTime);
        else interior.damageSystem(this, sys, st, msg.countdown ? {} : { debug: true });   // SYS-01 A2a: ein Debug-Schaden löst keinen Reaktor-Countdown aus; countdown: true (Sichtprüfung A2b) schon
        break;
      }
      // M3a §17: fragile <system>, tele [id] (sofort laden), burst <sector> (ohne Prüfung) – tele/burst liegen bei COMBAT
      case 'fragile': {
        const sys = String(msg.system != null ? msg.system : (typeof msg.args === 'string' ? msg.args.trim() : ''));
        if (!interior.SYSTEM_ORDER.includes(sys)) { err = 'Unbekanntes System.'; break; }
        if (Komponenten.hatKomponenten(this, sys)) {   // TEC-01 B1: auf der Schildkette sitzt der Flicken in einer Komponente
          const L = Komponenten.anlegen(this, sys);
          const k = L.find((q) => q.z === 'ok');
          if (k) Komponenten.setzeKomponente(this, sys, L.indexOf(k), 'geflickt');
          else err = 'Keine heile Komponente zu flicken.';   // TEC-01 Nacharbeit 1.4: nicht stumm
        } else this.ship.fragile[sys] = true;
        break;
      }
      case 'tele': {
        const id = msg.id != null ? String(msg.id) : (typeof msg.args === 'string' && msg.args.trim() ? msg.args.trim() : null);
        err = hasFn('debugTele') ? space.debugTele(this, id) : 'tele: noch nicht verfügbar (SERVER-COMBAT).';   // TODO M3 COMBAT
        break;
      }
      // M3b §4: debug burst entfällt (Schildstoß gibt es nicht mehr)
      case 'fire': {
        let x = Number(msg.x), y = Number(msg.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) { const t = interior.randomRegionFloor(this, this.rng.int(4), false); x = t.x; y = t.y; }
        if (!interior.addFire(this, x, y)) err = 'Dort kann kein Feuer entstehen.';
        break;
      }
      case 'breach': { const t = interior.randomRegionFloor(this, this.rng.int(4), true); interior.addBreach(this, t.x, t.y); break; }
      case 'spawn': {
        // PAN-01 C: spawn <kind> [volk=ger|rom|pirat] [<platz>=<waffe>…] – Platz bug|stbd|bb (Fregatte stbd1 …), Waffe = Altart (lanze|batterie|bolzen) oder Katalog-Id
        const sa = argList(msg); const kw = {};
        for (const a of sa.slice(msg.kind != null ? 0 : 1)) { const m = /^([a-z0-9_]+)=([a-z0-9_]+)$/i.exec(a); if (m) kw[m[1]] = m[2]; }
        const kindArg = msg.kind != null ? msg.kind : sa[0];
        const k = Protocol.ENEMY_KINDS.includes(kindArg) ? kindArg : 'raider';
        if (this.ship.docked) { err = 'Nicht angedockt.'; break; }
        const so = msg.volk || kw.volk ? { volk: String(msg.volk || kw.volk) } : {};
        const wf = Object.assign({}, msg.waffen && typeof msg.waffen === 'object' ? msg.waffen : {});
        for (const pk of Object.keys(kw)) if (pk !== 'volk') wf[pk] = kw[pk];
        for (const pk of Object.keys(wf)) if (!Katalog.gegnerWert(wf[pk])) { err = `Unbekannte Waffe „${wf[pk]}“ (lanze, batterie, bolzen oder ${Katalog.WAFFEN.map((x) => x.id).join(', ')}).`; break; }
        for (const pk of Object.keys(wf)) if (Katalog.verhaltenVon(wf[pk]) === 'torpedo' && !space.torpedoPlatzOk(pk)) { err = `Gegner-Torpedo nur auf Seitenplätzen (stbd, bb, stbd1 …), nicht auf „${pk}“: Der Bug zeigt bei Breitseiten-Schiffen nie auf die Lerche.`; break; }
        if (err) break;
        if (Object.keys(wf).length) so.waffen = wf;
        if (Number(msg.dist) > 0) { const wa = Number(msg.winkel) || 0, dd = Math.min(900, Number(msg.dist)); so.x = this.ship.x + Math.cos(wa) * dd; so.y = this.ship.y + Math.sin(wa) * dd; }   // Sichtprüfung: Abstand/Winkel zur Lerche (Gegner nah ins Bild)
        space.spawnEnemy(this, k, so);   // Sichtprüfung Kennung: volk ger|rom|pirat (sonst aus dem Sektor)
        break;
      }
      case 'marks': case 'marken': Geld.standSetzen(this, Math.max(0, Math.round(Number(msg.n != null ? msg.n : argList(msg)[0]) || 0)), 'debug'); break;   // PAN-01 D: marken <n>
      case 'inv': {
        const item = String(msg.item);
        if (!['ersatzteil', 'loeschgel', 'flickblech', 'bolzen', 'medipack', 'tafel'].includes(item)) { err = 'Unbekannter Gegenstand.'; break; }
        Vorrat.standSetzen(this, item, Math.max(0, Math.min(item === 'bolzen' ? Katalog.TORPEDO.lagerMax : 99, Math.round(Number(msg.n) || 0))), 'debug');   // PAN-01 C: Torpedo-Lager hart bei 12
        if (item === 'loeschgel') Vorrat.standSetzen(this, 'loeschgelCharges', 0, 'debug');
        break;
      }
      case 'verlust': space.verlustAusloesen(this, 'debug'); break;   // SYS-01 A1a: die Naht des Notfallprotokolls (kein Hüllenwert mehr)
      case 'skip': if (this.phase === 'lobby') this.startGame(); err = this.mission.skip(); break;
      case 'god': this.god = !!msg.on; break;
      case 'tp': {   // QA (EK5/EK6): tp <kachelX> <kachelY> – Spieler auf der Außenkarte an eine Kachel setzen (Karten ansehen, Methalle/Feldzeichen erreichen)
        const a = argList(msg); const x = Number(a[0]), y = Number(a[1]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) { err = 'tp <x> <y>: Kachelkoordinaten (Außeneinsatz, oder an Bord im Schiffsatlas: Mitteldeck y 0–12, Oberdeck 16–28, Unterdeck 32–44).'; break; }
        if (p.zone === 'ship') {   // PAN-01 B: an Bord auf eine begehbare Kachel (Decks ansehen, Lifts und Modulräume testen); Pforten gelten nach der Ausbaustufe
          const tx = Math.round(x), ty = Math.round(y);
          if (!W.shipWalkableFor(this.ship.stufe)(tx, ty)) { err = 'tp: Kachel (' + tx + ',' + ty + ') ist nicht begehbar.'; break; }
          p.x = tx * 32 + 16; p.y = ty * 32 + 16; p.lift = null; p.liftDest = null; p.liftSel = null; interior.konsoleLoesen(this, p, 'debug');
          break;
        }
        if (p.zone !== 'away') { err = 'tp <x> <y>: nur an Bord oder im Außeneinsatz.'; break; }
        p.x = Math.round(x) * 32 + 16; p.y = Math.round(y) * 32 + 16;
        break;
      }
      case 'tune': case 'kesh': case 'squad': case 'wake': case 'shield': case 'wound': err = this.onDebugM2(p, cmd, msg); break;
      case 'entschl': err = Entschl.starten(this, Entschl.testSignal(msg.id != null ? String(msg.id) : (typeof msg.args === 'string' && msg.args.trim() ? msg.args.trim() : 'test'))); break;   // SL5: Labor-Einstieg
      case 'notruf': err = Notrufe.freischalten(this, msg.ids != null ? msg.ids : (typeof msg.args === 'string' && msg.args.trim() ? msg.args.trim().replace(/\s+/g, ',') : 'sl_klar,sl_echt,sl_falle')); break;   // SL8: Labor-Einstieg: notruf [ids]
      case 'spur': err = Spur.starten(this, msg.id != null ? String(msg.id) : (typeof msg.args === 'string' && msg.args.trim() ? msg.args.trim() : 'bote')); break;   // SL5: Labor-Einstieg: spur [id]
      case 'sl': err = this.onDebugSl(p, msg); break;          // S2 §4: an game.spielleiter
      case 'escort': err = this.onDebugEscort(p, msg); break;   // S2 §4: an escort.js
      case 'hex': case 'boje': case 'notsprung': case 'erkunde': err = this.onDebugB3(p, cmd, msg); break;   // B3 §6
      case 'buehne': case 'anker': case 'lp': err = this.onDebugB1(p, cmd, msg); break;                       // B1 §9
      case 'waffe': case 'gegner': case 'alarm': case 'fang': err = this.onDebugB2(p, cmd, msg); break;      // B2 §8
      case 'szene': err = this.phase === 'lobby' ? 'Erst das Spiel starten.' : SimSzene.debug(this, argList(msg)); break;   // SUND-02a: szene [staerke] [ger|pirat] [belagerung] – Flotte der Sim im Hex der Lerche, löst die Szene aus
      case 'abspann': err = this.phase === 'lobby' ? 'Erst das Spiel starten.' : Abspann.debug(this, argList(msg)); break;   // SUND-04a-3: abspann palatina|sieg – zeigt den Abspann (ohne Marker, nur Freie Fahrt Sund)
      case 'ruf': err = this.phase === 'lobby' ? 'Erst das Spiel starten.' : Ruf.debug(this, argList(msg)); break;   // SUND-02b B: ruf [rom|ger|kon] [wert] – Ruf setzen/anzeigen (nur Freie Fahrt Sund)
      case 'flag': err = this.phase === 'lobby' ? 'Erst das Spiel starten.' : Training.debugFlagSetzen(this, p, argList(msg)); break;   // TRA-04 B O7: flag <name> <wert> setzt ein Missionsflag (Handtests)
      case 'lage': err = this.phase === 'lobby' ? 'Erst das Spiel starten.' : this.onDebugLage(p, argList(msg)); break;   // SUND-03 A2: lage [status | plan | fail] (nur Freie Fahrt Sund mit LAGE_SPIELLEITER=1)
      case 'absicht': err = this.phase === 'lobby' ? 'Erst das Spiel starten.' : Absicht.debug(this, argList(msg)); break;   // SUND-02b D: absicht [status | angebot | wahl <id> | ende | reset] (nur Freie Fahrt Sund)
      case 'finale': err = this.phase === 'lobby' ? 'Erst das Spiel starten.' : Finale.debug(this, argList(msg)); break;   // SUND-04a-3: finale [status | angebot | start | orbit <ausgang> | boden <ausgang> | reset] (nur Freie Fahrt Sund)
      case 'flotte': err = this.phase === 'lobby' ? 'Erst das Spiel starten.' : Flotte.debug(this, argList(msg)); break;   // EK4: flotte aufstellen [kind] [name] | befehl <art> | welle | neustart | status
      case 'kapitel': {   // EK8: kapitel <id> – Einstieg in ein Kapitel der Kette (Zustand davor wird hergestellt)
        if (this.phase === 'lobby') { this.lobbyOpts.startMission = 'eisenwald_ohne'; this.startGame(); }
        const id = msg.id != null ? String(msg.id) : (argList(msg)[0] || '');
        const k = this.mission.kette;
        err = k ? (id ? k.einstieg(id) : 'kapitel <id>: ' + [...k.kap.keys()].join(', ')) : 'Keine Kampagnenkette aktiv (Lobby-Modus Kampagne Eisenwald).';
        break;
      }
      case 'modul': err = Modul.debug(this, argList(msg)); break;   // PAN-01 A: modul status | start | voll | bau <id> [raum 1–4] | weg <id> [raum] | an|aus <id> [raum]
      case 'bestueck': err = Waffen.debug(this, argList(msg)); break;   // PAN-01 C: bestueck <platz 1–9> <waffe-id|leer> | alle [stufe] | start | status
      case 'werft': err = Werft.debug(this, argList(msg)); break;   // PAN-01 D: werft [status | freischalten alle | reset]
      case 'ausbau': err = Ausbau.debug(this, argList(msg)); break;   // PAN-01 B: ausbau [status | 0..3] – Ausbaustufe (Waffenplätze, Modulräume, Pforten, Lifts)
      case 'fracht': err = Fracht.debug(this, argList(msg)); break;   // EK3 Teil A: fracht abwerfen [art] [dx dy] | an [art] | leer | gesichert an|aus | abnehmer [ort] | status
      case 'zielsysteme': err = Zielsysteme.debug(this, argList(msg)); break;   // SUND-04a-1 A: zielsysteme [an|aus|frei] – Szenenschalter (beide Seiten gleiche Regeln), frei = Schäden der Gegner löschen
      case 'verfolgung': err = Verfolgung.debug(this, argList(msg)); break;   // SUND-04a-1 A: verfolgung [frachter|raider|korvette|fregatte|kreuzer] [ohne] – Zielschiff flieht zum Fluchtpunkt
      case 'konvoi': err = require('./sim/konvoi.js').debug(this, argList(msg)); break;   // EK3 Teil B: konvoi [n] [aufhalten|pluendern] [voll|jaeger|korvette|keine]
      case 'sprungpunkt': case 'ladung': case 'prise': err = this.onDebugQa(p, cmd, msg); break;           // QA-Nachzug (OFFEN-STUDIO)
      case 'falletest': err = Fallen.debugFalletest(this, p, msg.typ != null ? [String(msg.typ)].concat(msg.sicht != null ? [String(msg.sicht)] : []) : argList(msg)); break;   // ITM-01 C: falletest [typ] [sicht] – Test-Fallen (verborgen/passiv) neben dem Spieler
      case 'kreatur': err = Kreatur.debugKreatur(this, p, msg.typ != null ? String(msg.typ) : argList(msg)[0]); break;   // MON-01 P1: kreatur <typ> – Kreatur aus content/kampf/kreaturen.json in der Nähe (nur Boden)
      case 'scantest': err = Scanbar.debugScantest(this, p); break;   // SCA-01 P2: drei Testziele in Reichweite, eines außerhalb
      case 'scanfertig': err = Scanbar.debugScanfertig(this, p, msg.stufe != null ? msg.stufe : argList(msg)[0]); break;   // SCA-01 P4: scanfertig [stufe 0..3] – Scan-Wirkung ohne Minispiel
      case 'welle': err = this.phase === 'lobby' ? 'Erst das Spiel starten.' : require('./sim/wellen.js').debugWelle(this, argList(msg)[0] != null ? argList(msg)[0] : msg.n); break;   // Bodenkampf: Wellen
      case 'graben': err = this.phase === 'lobby' ? 'Erst das Spiel starten.' : require('./sim/graben.js').debug(this, argList(msg)[0]); break;   // BOD-01: graben [welle2|reset|status]
      default: err = 'Unbekannter Debug-Befehl.';
    }
    if (err) this.notice(p, err);
  }

  // SUND-03 A2: lage status | plan | fail (Antwort als Hinweis an den Absender)
  onDebugLage(p, args) {
    const l = this.lageSpielleiter;
    if (!l) return this.weltsim ? 'Kein Lage-Spielleiter (Freie Fahrt: die Lobby-Option Live-Spielleiter wählt Rückfall oder live; sonst LAGE_SPIELLEITER=1 und SPIELLEITER_LLM=mock|live setzen).' : 'Kein Lage-Spielleiter – nur in der Freien Fahrt Sund.';
    try { const r = l.debug(args, p); if (r) this.notice(p, String(r).slice(0, 400)); return null; } catch (e) { this.countError('lage-debug', e); return 'lage: Fehler (' + e.message + ')'; }
  }
  // S2: sl status | sl plan | sl fail grobplan|szene | sl archiv  (Text in msg.args oder msg.sub/msg.what)
  onDebugSl(p, msg) {
    const args = argList(msg);
    if (!args.length && msg.sub != null) { args.push(String(msg.sub)); if (msg.what != null) args.push(String(msg.what)); }
    const sl = this.spielleiter;
    if (!sl) return this.weltstand && this.weltstand.persistent ? 'Spielleiter nicht verfügbar (Modul fehlt).' : 'Kein Spielleiter – nur in der Kampagne.';
    if (typeof sl.debug !== 'function') return 'Spielleiter kennt keine Debug-Befehle.';
    try {
      const r = sl.debug(args, p);
      if (typeof r === 'string' && r) { this.notice(p, r); return null; }
      if (r && typeof r === 'object') { this.notice(p, (r.text || JSON.stringify(r)).slice(0, 400)); return null; }
      return null;
    } catch (e) { this.countError('spielleiter-debug', e); return 'sl: Fehler (' + e.message + ')'; }
  }
  // S2: escort <kind> [name] – Schützling zum Testen erscheinen lassen (escort.js)
  onDebugEscort(p, msg) {
    if (this.phase === 'lobby') return 'Erst das Spiel starten.';
    const args = argList(msg);
    if (!args.length && msg.kind != null) args.push(String(msg.kind));
    const E = escortMod();
    if (!E || typeof E.debug !== 'function') return 'escort: noch nicht verfügbar (SCHUETZLING).';
    try { const r = E.debug(this, args, p); if (typeof r === 'string' && r) return r; return null; } catch (e) { this.countError('escort-debug', e); return 'escort: Fehler (' + e.message + ')'; }
  }

  // B3 §6: hex <SSZZ> | boje <kante> | notsprung | erkunde alle  (sprung.js, SEKTOR)
  onDebugB3(p, cmd, msg) {
    if (this.phase === 'lobby') return 'Erst das Spiel starten.';
    const args = argList(msg); const S = sprungMod();
    const call = (name, ...a) => {
      const fn = fnOf(S, name);
      if (!fn) return `${cmd}: noch nicht verfügbar (SEKTOR).`;
      try { return fn(this, ...a) || null; } catch (e) { this.countError('debug-' + cmd, e); return `${cmd}: Fehler (${e.message})`; }
    };
    switch (cmd) {
      case 'hex': {
        const hex = String(msg.hex != null ? msg.hex : (args[0] || ''));
        if (!/^\d{4}$/.test(hex)) return 'hex <SSZZ>';
        for (const o of this.players) if (o.zone === 'away') interior.placeOnShipPad(this, o);
        return call('debugHex', hex);
      }
      case 'boje': { const k = String(msg.kante != null ? msg.kante : (args[0] || '')); return k ? call('bojeAufdecken', k) : 'boje <kante>'; }
      case 'notsprung': {
        // Debug: Voraussetzung „Reaktor ok“ bleibt, Station/Außenteam werden nicht umgangen (Grund kommt als Hinweis)
        return call('notsprung');
      }
      case 'erkunde': return (args[0] || msg.what || 'alle') === 'alle' ? call('debugErkundeAlle') : 'erkunde alle';
      default: return 'Unbekannter Debug-Befehl.';
    }
  }
  // B1 §9: buehne <art> <seed> [bauweise besitz zustand [methalle|eisenwald]] | anker <id> <zustand> | lp list | lp neu <ort> <art> | lp hin <id>
  // Ausführung in landepunkte.js (debug(game, cmd, args, p) -> Text | null), anker über anker.js setzen(game, map, id, zustand).
  onDebugB1(p, cmd, msg) {
    if (this.phase === 'lobby' && cmd !== 'buehne') return 'Erst das Spiel starten.';
    const args = argList(msg);
    const L = landepunkteMod();
    if (cmd === 'anker') {
      const fn = fnOf(ankerMod(), 'setzen');
      if (!fn) return 'anker: noch nicht verfügbar (BUEHNE).';
      if (args.length < 2) return 'anker <id> <zustand>';
      try { return fn(this, this.away && this.away.map, args[0], args[1], p.id) || null; } catch (e) { this.countError('debug-anker', e); return 'anker: Fehler (' + e.message + ')'; }
    }
    if (cmd === 'lp' && (args[0] || 'list') === 'list' && !fnOf(L, 'debug')) {
      const ids = Object.keys(this.aways || {});
      this.notice(p, 'Landepunkte geladen: ' + ids.join(', ') + (this.transferZiel ? ` · Ziel ${this.transferZiel.lp}` : ''));
      return null;
    }
    const fn = fnOf(L, 'debug');
    if (!fn) return `${cmd}: noch nicht verfügbar (BUEHNE).`;
    if (cmd === 'buehne' && this.phase === 'lobby') this.startGame();
    try {
      const r = fn(this, cmd, args, p);
      if (typeof r === 'string' && r) { this.notice(p, r.slice(0, 400)); }
      return null;
    } catch (e) { this.countError('debug-' + cmd, e); return `${cmd}: Fehler (${e.message})`; }
  }
  // B2 §8: waffe <id> | gegner <rolle> [fraktion] | alarm on|off | fang – Ausführung bei WAFFEN (waffe) bzw. BODENKAMPF
  // (combat.debugB2(game, cmd, args, p) -> Text | null). tune waffen.<waffe>.<wert> läuft über 'tune'.
  onDebugB2(p, cmd, msg) {
    if (this.phase === 'lobby') return 'Erst das Spiel starten.';
    const args = argList(msg);
    if (cmd === 'waffe') {
      const fn = fnOf(waffenMod(), 'waffeSetzen');
      const wf = String(msg.waffe != null ? msg.waffe : (args[0] || ''));
      if (!(Protocol.WAFFEN || []).includes(wf)) return 'waffe <' + (Protocol.WAFFEN || []).join('|') + '>';
      if (!fn) return 'waffe: noch nicht verfügbar (WAFFEN).';
      try { return fn(this, p, wf) || null; } catch (e) { this.countError('debug-waffe', e); return 'waffe: Fehler (' + e.message + ')'; }
    }
    const fn = typeof combat.debugB2 === 'function' ? combat.debugB2 : null;
    if (!fn) return `${cmd}: noch nicht verfügbar (BODENKAMPF).`;
    try { const r = fn(this, cmd, args, p, msg); if (typeof r === 'string' && r) this.notice(p, r.slice(0, 400)); return null; } catch (e) { this.countError('debug-' + cmd, e); return `${cmd}: Fehler (${e.message})`; }
  }

  // QA-Nachzug (OFFEN-STUDIO, nur mit --debug). Die Logik bleibt in den Modulen der Teams; hier nur Aufrufe ihrer Exporte.
  //   sprungpunkt auf <ziel> [temp] | sprungpunkt zu <ziel|kantenId>   (sprung.oeffnen/schliessen, SEKTOR; ziel = Hex SSZZ oder Ort-ID)
  //   ladung [ankerId] [sek]   Sprengladung auf der aktuellen gebauten Karte scharf schalten (anker.ladungScharf, BUEHNE);
  //                            ohne ankerId der erste intakte Sprengpunkt; sek setzt den Countdown (Snapshot away.cd)
  //   prise [kind]             Feindschiff am aktuellen Ort erscheinen lassen und den Schildgenerator zerstören -> <ort>.prise
  //                            (space.spawnEnemy + gegnertod.brechen -> entern.onSchildgeneratorZero, ENTERN; SYS-01 C1a-2)
  onDebugQa(p, cmd, msg) {
    if (this.phase === 'lobby') return 'Erst das Spiel starten.';
    const args = argList(msg);
    if (cmd === 'sprungpunkt') {
      const S = sprungMod(); const Sk = sektorenMod();
      const op = args[0]; const ziel = args[1];
      if (!['auf', 'zu'].includes(op) || !ziel) return 'sprungpunkt auf <hex|ort> [temp] | sprungpunkt zu <hex|ort|kantenId>';
      const hier = Sk && typeof Sk.hexVonOrt === 'function' ? Sk.hexVonOrt(this.ship.scene) : null;
      if (!hier) return 'sprungpunkt: Ort ohne Hex (SEKTOR fehlt?).';
      try {
        if (op === 'auf') {
          const fn = fnOf(S, 'oeffnen');
          if (!fn) return 'sprungpunkt: noch nicht verfügbar (SEKTOR).';
          const e = fn(this, { von: hier, nach: ziel, temp: args[2] === 'temp', bis: 'mission' });
          if (e) return 'sprungpunkt: ' + e;
          this.notice(p, `Sprungpunkt ${hier} → ${ziel} offen${args[2] === 'temp' ? ' (temporär)' : ''}.`);
          return null;
        }
        const fn = fnOf(S, 'schliessen');
        if (!fn) return 'sprungpunkt: noch nicht verfügbar (SEKTOR).';
        let kid = ziel;
        if (!/^\d{4}$/.test(ziel) && Sk.hexVonOrt(ziel)) kid = Sk.kanteId(hier, Sk.hexVonOrt(ziel));
        else if (/^\d{4}$/.test(ziel)) kid = Sk.kanteId(hier, ziel);
        const e = fn(this, kid);
        if (e) return 'sprungpunkt: ' + e;
        this.notice(p, `Sprungpunkt ${kid} geschlossen.`);
        return null;
      } catch (e) { this.countError('debug-sprungpunkt', e); return 'sprungpunkt: Fehler (' + e.message + ')'; }
    }
    if (cmd === 'ladung') {
      const A = ankerMod(); const fn = fnOf(A, 'ladungScharf');
      if (!fn) return 'ladung: noch nicht verfügbar (BUEHNE).';
      const map = this.away && this.away.map;
      const k = map && W.AWAY_MAPS[map] && W.AWAY_MAPS[map].karte;
      if (!k || !Array.isArray(k.anker)) return 'ladung: nur auf einer gebauten Karte (aktuelle Außenkarte).';
      const zst = fnOf(A, 'zustand');
      const sek = args.find((a) => /^\d+(\.\d+)?$/.test(a));
      const wunsch = args.find((a) => a !== sek);
      const a = wunsch ? { id: wunsch } : k.anker.find((x) => x.rolle === 'sprengpunkt' && (!zst || zst(this, map, x.id) === 'intakt'));
      if (!a) return `ladung: kein intakter Sprengpunkt auf ${map}.`;
      let e;
      try { e = fn(this, map, a.id, sek != null ? Math.max(0.5, Number(sek)) : undefined, p.id); } catch (x) { this.countError('debug-ladung', x); return 'ladung: Fehler (' + x.message + ')'; }
      if (e) return 'ladung: ' + e;
      this.notice(p, `Ladung an ${a.id} scharf${sek != null ? ' – ' + sek + ' s' : ''}.`);
      return null;
    }
    if (cmd === 'prise') {
      const E = enternMod(); const fn = fnOf(E, 'onSchildgeneratorZero');
      if (!fn) return 'prise: noch nicht verfügbar (ENTERN).';
      if (this.ship.docked) return 'prise: erst ablegen (angedockt).';
      const kind = Protocol.ENEMY_KINDS.includes(args[0]) && args[0] !== 'relay' ? args[0] : 'raider';
      const e = space.spawnEnemy(this, kind, {});
      if (!e) return 'prise: Gegner ließ sich nicht erzeugen.';
      const a = this.ship.angle || 0;   // 220 px vor dem Bug, ruhend: in Transferreichweite
      e.x = this.ship.x + Math.cos(a) * 220; e.y = this.ship.y + Math.sin(a) * 220; e.vx = 0; e.vy = 0;
      e.entern = true;
      if (!(e.sys && e.sys.schildgenerator)) { this.space.enemies = this.space.enemies.filter((o) => o !== e); return `prise: ${kind} hat keinen Schildgenerator (Kapern nur über den Schildgenerator).`; }   // SYS-01 C1a-2
      let ok = false;
      try { ok = !!Gegnertod.brechen(this, e, 'schildgenerator'); } catch (x) { this.countError('debug-prise', x); }   // Schildgenerator zerstört: Prise (entern.js)
      if (!ok) {
        this.space.enemies = this.space.enemies.filter((o) => o !== e);
        return 'prise: ENTERN lehnt ab (Tutorial läuft, Entern aus oder am Ort liegt schon eine Prise).';
      }
      this.notice(p, `Prise ${this.ship.scene}.prise (${kind}) treibt vor dem Bug – Transfer-Konsole.`);
      return null;
    }
    return 'Unbekannter Debug-Befehl.';
  }

  // M2 „Schildwall“: Debug-Befehle (CONTRACT-M2 §8). Argumente als Felder oder als Text in msg.args ('shield.regenDelay 3').
  onDebugM2(p, cmd, msg) {
    const args = typeof msg.args === 'string' ? msg.args.trim().split(/\s+/).filter(Boolean) : (Array.isArray(msg.args) ? msg.args.map(String) : []);
    switch (cmd) {
      case 'tune': {
        const path = msg.path != null ? String(msg.path) : (msg.key != null ? String(msg.key) : args[0]);
        const value = msg.value != null ? msg.value : args[1];
        const r = combat.tune(this, path || null, value);
        this.notice(p, r.text);
        if (r.ok && path) this.log(`tune ${r.text}`);
        if (r.ok && r.pfad) this.telemetrie.tune(r.pfad, r.alt, r.neu);   // TEL-01 A: Laufzeitänderung des Tunings im Protokoll
        return null;
      }
      case 'kesh': {
        if (this.phase === 'lobby') this.startGame();
        const err = this.mission.forceStep('m3', 'courtyard');
        if (err) return err;
        const down = this.players.filter((o) => o.connected && o.zone === 'ship' && o.console !== 'captain');
        for (const o of down) { if (o.console) interior.konsoleVerlassen(this, o, 'debug'); if (o.downed) interior.revivePlayer(this, o); }
        if (down.length) away.executeBeam(this, down.map((o) => o.id), 'down');
        return null;
      }
      case 'squad': {
        if (this.phase === 'lobby') return 'Erst das Spiel starten.';
        const w = String(msg.which != null ? msg.which : (msg.id != null ? msg.id : (msg.n != null ? msg.n : (args[0] || ''))));
        const name = { 1: 'squad1', 2: 'squad2', rear: 'rearguard', squad1: 'squad1', squad2: 'squad2', rearguard: 'rearguard' }[w];
        if (!name) return 'squad 1 | 2 | rear';
        const n = combat.spawnSquad(this, name, { force: true, alert: name === 'squad2' });
        this.notice(p, `Trupp ${name}: ${n} Plünderer.`);
        return null;
      }
      case 'wake': return combat.wakeWarden(this) ? null : 'Kein schlafender Wächter.';
      case 'shield': {
        if (!combat.playerOnV2(this, p)) return 'Nur unten auf Kesh.';
        const n = Number(msg.n != null ? msg.n : args[0]);
        if (!Number.isFinite(n)) return 'shield <n>';
        if (!p.shield) combat.fullShield(this, p);
        if (p.downed) combat.revive(this, p, n); else p.shield.seg = clamp(Math.round(n), 0, p.shield.max);
        return null;
      }
      case 'wound': {
        if (!combat.playerOnV2(this, p)) return 'Nur unten auf Kesh.';
        combat.woundPlayer(this, p, 'debug');
        return null;
      }
      default: return 'Unbekannter Debug-Befehl.';
    }
  }

  // ---------- Tick ----------
  // TEL-01 B2: misst die Dauer des Ticks (nur die Uhr lesen) und gibt dem Protokoll am Tickende die Zeitreihe
  step() {
    if (!this.telemetrie.offen || this.telemetrie.senke) { this.tickKern(); return; }   // MIT-01 A: Senkenbetrieb (offen, ohne Protokoll) misst die Tickdauer nicht
    const t0 = performance.now(); const z0 = this.time;
    this.tickKern();
    Haken.tickEnde(this, t0, this.time !== z0);
  }
  tickKern() {
    const dt = 1 / this.C.tickHz;
    this.tick++;
    // S1 §6: Solo-Pause – Simulation steht, Snapshots laufen weiter (paused: true)
    if (this.paused) {
      if (this.phase === 'lobby' || Crew.menschen(this) !== 1) this.paused = false;
      else return;   // SYS-01 A2a: der Reaktor-Countdown steht mit der Spielpause (er läuft nur im Zweig darunter)
    }
    this.time += dt;
    const connected = Crew.menschen(this) > 0;   // BOT-01 A1: Bots halten eine leere Partie nicht am Leben
    if (this.phase === 'lobby' && this.worldsEnabled) {
      // andere Prozesse (Sperren) und Löschungen sichtbar machen
      this.worldListT += dt;
      if (this.worldListT >= 3) { this.worldListT = 0; this.refreshWorldList(); }
    }
    if (this.phase !== 'lobby') {
      if (!connected) {
        this.emptyFor += dt;
        if (this.emptyFor >= this.C.net.emptyResetAfter) {
          this.log('Alle weg – Partie zurückgesetzt.');
          if (this.weltstand && this.weltstand.persistent && this.ship.docked) this.safe('weltstand', () => this.saveWorld('empty'));
          this.telemetrie.sessionBeenden('leer');   // TEL-01 A
          this.players = [];
          this.lobbyOpts.liveSpielleiter = false;   // FRE-01 Nacharbeit W1: Kostenentscheidung der leeren Runde gilt nicht für die nächste Gruppe (reset() selbst löscht sie nicht: startGame liest sie danach)
          Welt.waehle(this, Welt.STANDARD);
          this.reset();
          return;
        }
      } else this.emptyFor = 0;
      this.safe('players', () => interior.updatePlayers(this, dt));
      this.safe('bridge', () => this.trackBridgeLeaves());
      this.safe('space', () => space.update(this, dt));
      if (this.gespraech) this.safe('gespraech', () => Gespraech.update(this));   // SL2: Gespräch bricht beim Weggehen ab
      this.safe('fracht', () => Fracht.update(this, dt));   // EK3 Teil A: Halteprozess, Szenenwechsel
      this.safe('lpscan', () => Lpscan.update(this, dt));
      this.safe('boje', () => Boje.update(this, dt));   // SL10: Aktivierung der Vorläufer-Boje (nur in der Szene mit Boje)   // SL7b: Landepunkt-Scan der Ops (Halteprozess)
      this.safe('sonden', () => Sonden.update(this, dt));   // SL4: Flug, Senden, Beschuss
      if (this.spur) this.safe('spur', () => Spur.update(this, dt));   // SL5: Hexwechsel, Lesen, Teilung
      if (this.notrufe && this.notrufe.liste.length) this.safe('notrufe', () => Notrufe.update(this, dt));   // SL8: Ablauf, Ankunft, Bergung/Hinterhalt
      if (this.entschl) this.safe('entschl', () => Entschl.update(this, dt));   // SL5: Abstimmung, Drift, Fortschritt
      if (this.flotte) this.safe('flotte', () => Flotte.update(this, dt));   // EK4: Befehle (Ziele erreicht, Frist), Wellen
      if (this.simSzene) this.safe('simszene', () => SimSzene.update(this, dt));   // SUND-02a A2: Vorwarnung, Finale, Sieg/Niederlage der Sim-Szene
      if (this.fadenSzene || this.fadenHilfe || (this.fadenWarte && this.fadenWarte.length)) this.safe('fadenszene', () => FadenSzene.update(this, dt));   // SUND-04a-2 P1: Faden-Szenen (Vorlauf, Kampf, Warteschlange, Verbündeter der Spontanhilfe)
      { const ent = fnOf(enternMod(), 'update'); if (ent) this.safe('entern', () => ent(this, dt)); }   // B1 §7: treibende Prisen (ENTERN)
      this.safe('hazards', () => interior.updateHazards(this, dt));
      this.safe('damage', () => damage.update(this, dt));   // M3b §4: Eskalation, Reaktor-Autostart
      this.safe('reaktortod', () => Reaktortod.update(this, dt));   // SYS-01 A2a: Reaktor-Countdown, Rettung, Tod der Lerche
      this.safe('bots', () => bots.update(this, dt));
      this.safe('away', () => away.update(this, dt));
      this.safe('scanbar', () => Scanbar.update(this));   // SCA-01 P2: verschwundene Ziele fallen aus aw.sc (nur wenn aw.sc nicht leer)
      this.safe('scanner', () => Scanner.update(this, dt));   // SCA-01 P1: Scan am Boden (früher Rücksprung, solange niemand scannt)
      { const au = fnOf(ankerMod(), 'update'); if (au) this.safe('anker', () => au(this, dt)); }   // B1 §6.2: Anker (Download, Ladung, Rätsel)
      this.safe('fallen', () => Fallen.update(this, dt));   // ITM-01 C: Fallen auslösen (nur die fertige Fallenliste der Außenkarte), Zeitwirkungen
      if (this.weltsim && this.weltsim.finale && this.weltsim.finale.anfrage) this.safe('finale-verfall', () => Finale.verfall(this));   // K5: der Verfall der Anfrage kommt rechtzeitig, nicht erst im naechsten Sim-Tick
      if (this.finaleBoden) this.safe('finale-boden', () => FinaleBoden.update(this));   // SUND-04a-3 Boden: Landung, Freigabe, Sieg, Abbruch (nur solange ein Boden-Teil läuft)
      if (this.weltsim) this.safe('abenteuer-orte', () => AbenteuerOrte.update(this));   // DYN-01 A: Orte beendeter Abenteuer abräumen (Retry, solange jemand unten ist), fehlende Orte lebender Abenteuer neu
      this.safe('betreten', () => this.trackBetreten());
      this.safe('personen', () => weltBausteine().personenNachruecken(this));   // B1: wartende Personen auf gebauten Karten   // B1 §6.1: erstes Hinunterbeamen zählt den Besuch
      this.safe('explore', () => this.explore.update(dt));
      this.safe('onboard', () => onboard.updateIvo(this, dt));
      this.safe('spielleiter', () => this.spielleiter && this.spielleiter.update(dt));   // S2 §3.1: vor mission.update
      this.safe('kontingent', () => Kontingent.pruefen(this));   // LIV-01: Erreichen der Schwelle melden (einmal je Schwelle), auch wenn gerade kein Spielleiter fragt
      if (this.weltsim) this.safe('lage', () => this.lageUpdate(dt));   // SUND-03 A2: Lage-Spielleiter (nur mit Schalter), zwischen den Ticks
      if (this.weltsim) this.safe('texte', () => this.texteUpdate(dt));   // SUND-03b T: Text-Pool (nur mit Schalter TEXTE_POOL)
      this.safe('mission', () => this.mission.update(dt));
      if (this.arena) this.safe('arena', () => arena.update(this, dt));
      if (this.labor) this.safe('labor', () => Labor.update(this));   // AP3a: Ende der Labor-Mission melden
      this.safe('alert', () => this.updateAlert());
      if (this.phase === 'play') this.stats.elapsed = this.time - this.stats.playTimeStart;
      // Ohne Außenteam folgt der Transfer der Außenkarte des aktuellen Orts
      if (!this.players.some((p) => p.zone === 'away')) {
        // B1 §6.1: gewählter Landepunkt (transfer.ziel) gilt, solange das Schiff am Ort bleibt; sonst Karte des Orts
        const z = this.transferZiel;
        if (z && ((z.scene && z.scene !== this.ship.scene) || !z.lp || !this.aways[z.lp])) this.transferZiel = null;
        if (this.transferZiel) this.setAwayMap(this.transferZiel.lp);
        else { const spot = away.beamSpot(this); if (spot) this.setAwayMap(spot.map); }
      }
      this.safe('awayMap', () => this.syncAwayMaps());   // B1 §9: gebaute Karte vor dem Betreten an alle
      this.safe('planMaps', () => this.syncPlanMaps());   // SL7b: Karten gescannter Landepunkte an alle (Planungstisch); einmal je Spieler
      this.safe('vorbau', () => this.vorbauBeiAnkunft());   // B1: Landepunkte des neuen Orts vorbauen (nach dem Tick)
      this.safe('weltstand', () => this.updateWeltstand(dt));   // S1 §5.3: am Ende des Ticks
      this.safe('botlauf', () => BotLauf.tick(this));   // BOT-01 B3: Bot-Agenten (ohne Bot-Spieler sofort zurueck)
    }
  }

  // M3a §8.3: Raum 'bruecke' verlassen, während ein Gegner (kein relay) da ist -> stats.bridgeLeaves + 1 (je Verlassen)
  trackBridgeLeaves() {
    const hostile = this.space.enemies.some((e) => e.kind !== 'relay');
    for (const p of this.players) {
      let room = null;
      if (p.zone === 'ship') { const t = { x: Math.floor(p.x / 32), y: Math.floor(p.y / 32) }; const r = W.Maps.roomAt(t.x, t.y); room = r ? r.id : null; }
      if (p.lastRoom === 'bruecke' && room !== 'bruecke' && room !== null && hostile) this.stats.bridgeLeaves++;
      if (room !== null || p.zone !== 'ship') p.lastRoom = room;
    }
  }

  updateAlert() {
    const s = this.ship;
    let level = 'normal';
    const downSys = Object.values(s.systems).some((v) => v === 'broken' || v === 'offline');
    if (s.fireList.length || s.breachList.length || downSys || s.reactorCtl.state === 'offline') level = 'yellow';
    // SYS-01 A1a: Alarm Rot bei Gefecht, Reaktor oder Schildgenerator zerstört (Verlust in der Mitte)
    const mitteVerlust = s.systems.reactor === 'broken' || s.systems.shields === 'broken';
    if (this.space.enemies.some((e) => e.kind !== 'relay') || mitteVerlust) level = 'red';
    // SUND-02a Client-Runde S2: Alarm Rot für die Dauer einer Sim-Szene, auch in der Vorwarnung. Die Stufe ist reine Darstellung (Sirene, Raumlicht, Pult); sie kommt vor jedem
    // Tick neu aus dem Zustand, endet also mit der Szene von selbst. Nicht zu verwechseln mit dem Raum-Alarm (server/sim/alarm.js: Gegner-KI, Minen), der hier unberührt bleibt.
    if (this.simSzene && this.simSzene.phase !== 'ende') level = 'red';
    if (level !== s.alert) {
      s.alert = level;
      this.emit('alarm', { level });
      if (level !== 'normal') this.emit('sfx', { name: level === 'red' ? 'alarm_red' : 'alarm_yellow' });
    }
    // M4 §2.4, PAN-01 B: Gefechtsbeginn (erster Gegner außer Relais) – wer auf dem Oberdeck (Deck-Index 1) ist, bekommt eine ODA-Zeile, und der erste
    // Feindkontakt kommt frühestens CONFIG.lift.firstContactDelay s nach dem Alarm.
    const hostile = this.space.enemies.some((e) => e.kind !== 'relay');
    if (hostile && !s.hostilePrev) {
      const below = this.players.filter((p) => p.connected && p.zone === 'ship' && (W.deckOf(Math.floor(p.y / 32)) === 1 || (p.lift && p.lift.to === 1)));
      if (below.length) {
        this.oda('Alle auf Station – zum Brückenlift!', null);
        const delay = Number(this.C.lift && this.C.lift.firstContactDelay) || 0;
        if (delay > 0) s.holdFireUntil = this.time + delay;
      }
    }
    s.hostilePrev = hostile;
  }

  // players[].action: Halten (flick/swap/…) mit Fortschritt; Minispiel ohne Ende -> progress gegen die Mindestzeit
  holdSnap(h) {
    const C = this.C;
    if (h.kind === 'switch') return { kind: 'switch', progress: r2(Math.min(1, this.ship.reactorCtl.restartProgress / C.reactorM1.restartTime)) };
    if (h.kind === 'minigame') {
      const minT = (C.spaceM3 && C.spaceM3.repair && C.spaceM3.repair.minigameMinTime) || 2.5;
      return { kind: 'minigame', system: h.system, progress: r2(Math.min(1, h.t / minT)), ...(h.komp ? { komp: h.komp } : {}) };   // TEC-01 B2: Zielkomponente (Art) nur auf der Schildkette
    }
    if (h.kind === 'scan') return { kind: 'scan', progress: r2(Math.min(1, h.scan.halt)) };   // SCA-01 P1: Fortschritt aus dem Scan-Zustand
    const o = { kind: h.kind, progress: r2(Math.min(1, h.t / h.dur)) };
    if (h.system) o.system = h.system;
    if (h.komp) o.komp = h.komp;   // TEC-01 B2: Zielkomponente (Art) nur auf der Schildkette
    return o;
  }

  // ship.shields: über space.shieldsSnapshot (COMBAT), sonst Altfelder + cap aus Emitter-Zuständen
  shieldsSnap() {
    const sh = this.ship.shields;
    // M3b §4: Schildstoß entfallen – burst/burstCd bleiben eine Version lang als null/0 (Altnamen)
    const base = hasFn('shieldsSnapshot') ? space.shieldsSnapshot(this)
      : { pool: sh.pool, alloc: sh.alloc, current: sh.current, cap: hasFn('shieldCaps') ? space.shieldCaps(this) : fallbackShieldCaps(this) };
    return Object.assign({}, base, { burst: null, burstCd: 0 });
  }

  // ship.helm: Altfelder + M3b §2 stage/stages/autoStop aus space.helmSnapshot (SERVER-FLIGHT)
  helmSnap() {
    const h = this.ship.helm;
    const o = { turn: h.turn, thrust: h.thrust, manned: h.manned, autoStop: !!h.autoStop };
    if (hasFn('helmSnapshot')) { const x = space.helmSnapshot(this); if (x) Object.assign(o, x); }
    return o;
  }
  // ship.reactor + M3b §4 autoIn (s bis zum Gefechtsstart, nur solange er läuft)
  reactorSnap() {
    const left = damage.reactorAutoLeft(this);
    return left == null ? this.ship.reactor : Object.assign({}, this.ship.reactor, { autoIn: left });
  }

  // S2 §4: mission.planning aus spielleiter.planning() – nur { stage: 0|1|2, von }
  planningSnap() {
    const r = this.callSpielleiter('planning');
    if (!r || typeof r !== 'object') return null;
    const stage = [0, 1, 2].includes(r.stage) ? r.stage : 0;
    // QA-INTEGRATION S2: Anzeigename statt NSC-Kennung („Hafenmeisterin Tesk“ statt „tesk“)
    let von = r.von != null ? String(r.von) : null;
    try { if (von && this.mission && typeof this.mission.npcName === 'function') von = String(this.mission.npcName(von) || von); } catch (e) { this.countError('planningSnap', e); }
    return { stage, von: von != null ? von.slice(0, 40) : null };
  }

  // ship.jump + B3 §6 jp (Kante des gewählten Ziels), d (Abstand zum Sprungpunkt in m) – nur wenn sprung.js sie setzt;
  // anflug (boolean) immer
  jumpSnap() {
    const j = this.ship.jump;
    const o = { dest: j.dest, charge: f2(j.charge), ready: j.ready, blockedReason: j.blockedReason };
    if (j.jp != null) o.jp = j.jp;
    if (this.reisePlan && this.reisePlan.hops.length) o.rt = this.reisePlan.hops.slice();   // Schnellsprung-Route (Hexe ab dem ersten Hop)
    const rs = Reise.snap(this); if (rs) o.reise = rs;
    if (Number.isFinite(j.d)) o.d = Math.round(j.d);
    // B3-NACH: anflug = gilt die Anflugpflicht (sprung.anflugPflicht – dieselbe Regel wie die Sprunglogik)
    const af = fnOf(sprungMod(), 'anflugPflicht');
    if (af) { try { o.anflug = !!af(this); } catch (e) { this.countError('jumpSnap-anflug', e); } }
    return o;
  }

  // B1 §9: Snapshot away für gebaute Karten: kv + Anker-/Kantenabweichungen, Alarm, Countdown (anker.js, BUEHNE:
  // awaySnap(game, aw) -> { ao?, ko?, al?, cd?, sp?, ab?, oz? }). Handkarten: leer (Golden/Budget unverändert).
  awayB1Snap(aw) {
    if (!aw || ['platform', 'wreck', 'kesh'].includes(aw.map)) return {};
    const k = this.karteOf(aw.map);
    if (!k || k.art === 'hand') return {};
    const o = { kv: Game.kartenVersion(k) };
    const fn = fnOf(ankerMod(), 'awaySnap');
    if (fn) { try { const x = fn(this, aw); if (x && typeof x === 'object') for (const key of ['ao', 'ko', 'al', 'cd', 'sp', 'ab', 'oz']) if (x[key] != null) o[key] = x[key]; } catch (e) { this.countError('snapshot-anker', e); } }
    return o;
  }

  // B1 §6.1: erstes Hinunterbeamen auf eine gebaute Karte -> landepunkte.betreten (einmal je Mission bzw. Partie)
  trackBetreten() {
    const lp = this.away && this.away.map;
    if (!lp || ['platform', 'wreck', 'kesh'].includes(lp)) return;
    if (!this.players.some((p) => p.zone === 'away')) return;
    const key = lp + '@' + ((this.mission && this.mission.activeId) || '-');
    this.betretenKeys = this.betretenKeys || new Set();
    if (this.betretenKeys.has(key)) return;
    this.betretenKeys.add(key);
    const fn = fnOf(landepunkteMod(), 'betreten');
    if (fn) fn(this, lp);
  }

  // SYS-01 C1a-1: Systemzustand des anvisierten Gegners (gegnersystem.snapshotZiel). Nur mit gesetztem Ziel, sonst keine Zeile im Snapshot.
  // SYS-01 C1b-2: zielZon { z: Sektor der zugewandten Seite (-1 keiner), pct, leer } je Seite; zielWahl: Indizes der anwählbaren Systeme (Reihenfolge der Daten), beides nur mit gescanntem Ziel.
  zielSysSnap() {
    if (this.ship.target == null || !this.space) return {};
    return this.zielDetail(this.space.enemies.find((q) => q.id === this.ship.target)) || {};
  }
  // OPS-01 C1: Detailformat für EIN Ziel e (Ops-Ziel und Anzeigeziel des Captains): { zielSys, zielZon, zielWahl } oder null (kein Gegner, ungescannt, ohne Modell).
  zielDetail(e) {
    const z = e && e.scanned ? Gsys.snapshotZiel(e) : null;   // nur das gescannte Ziel: ungescannt verbirgt der Snapshot die Systeme (wie weapons und Schilde)
    if (!z) return null;
    const zug = Zielsysteme.zugewandteZone(this, e);
    const ids = Gsys.systemeVon(e.kind).map((d) => d.id);
    const wahl = Zielsysteme.waehlbar(this, e).map((id) => ids.indexOf(id));
    const zz = Gsys.zonenWerte(e);
    return { zielSys: z.concat([Gegnertod.restZehntel(e)]), zielZon: { z: Gsys.SEITE_ZONE.indexOf(zug), pct: zz.pct, leer: zz.leer }, zielWahl: wahl };   // SYS-01 C1a-2: letztes Element = Restzeit des Reaktor-Countdowns (Zehntelsekunden, -1 kein Countdown)
  }

  // B2 (Wunsch CLIENT): wf = gewählte Waffe auch außerhalb der Außenzone (Bord, Transfer-Konsole). Unten setzt combat.playerSnap
  // wf selbst (PLAYER_SNAP_B2). Nur zone 'ship', nur mit aktiven Waffen; ≈ 16 B je Spieler an Bord.
  wfAnBord(p) {
    if (p.zone !== 'ship') return null;
    const Wf = waffenMod();
    if (!Wf || Wf.stub || Wf.aktiv === false) return null;
    if (p.waffe) return { wf: p.waffe };
    const fn = fnOf(Wf, 'waffeFuer');
    if (!fn) return null;
    try { const wf = fn(this, p); return wf ? { wf } : null; } catch (e) { this.countError('snapshot-wf', e); return null; }
  }

  // B1 (OFFEN-STUDIO): Ankunft an einem Ort (Sprung, Notsprung, Debug, Spielstart) -> landepunkte.vorbauenOrt.
  // Ein Außenposten-Bau dauert bis 90 ms: nie im Tick bauen. Hier wird nur der Ortswechsel erkannt; Auswahl und Bau laufen
  // per setImmediate nach dem Tick (vorbauen baut je Landepunkt in einem eigenen setImmediate und füllt den Karten-Cache).
  vorbauBeiAnkunft() {
    const ort = this.ship && this.ship.scene;
    if (!ort || ort === this.vorbauOrt) return;
    this.vorbauOrt = ort;
    const fn = fnOf(landepunkteMod(), 'vorbauenOrt');
    if (!fn) return;
    setImmediate(() => {
      if (!this.ship || this.ship.scene !== ort) return;   // inzwischen weitergesprungen bzw. Partie zurückgesetzt
      try { fn(this, ort); } catch (e) { this.countError('landepunkte-vorbau', e); }
    });
  }

  // B1 §7: treibende Schiffe (space.treibend, ENTERN) reisen im Snapshot mit space.enemies[] (st: 'treibt')
  treibendeSnapList() {
    const fn = fnOf(enternMod(), 'treibende');
    if (!fn) return [];
    try { const l = fn(this); return Array.isArray(l) ? l : []; } catch (e) { this.countError('snapshot-entern', e); return []; }
  }

  // B1 Nachtrag (Transfer-Konsole): { lp: [[lpId, name, art, frei, grund, inReichweite]], ziel } aus landepunkte.liste;
  // nur mit Landepunkten am Ort, nur bei Änderung bzw. alle 15 Snapshots (wie world.locations); verliert der Ort seine Landepunkte, einmal die Leerform { lp: [], ziel: null }. -> Objekt | null
  transferSnap() {
    const fn = fnOf(landepunkteMod(), 'liste');
    if (!fn || this.phase === 'lobby') return null;
    let list;
    try { list = fn(this, this.ship.scene); } catch (e) { this.countError('snapshot-transfer', e); return null; }
    if (!Array.isArray(list) || !list.length) {   // keine Landepunkte (mehr): hat der Client schon eine Liste, bekommt er EINMAL die Leerform (sonst behielte er den alten Eintrag, z. B. nach dem Ende eines Abenteuer-Ortes); danach fehlt das Feld wie bisher
      const hatte = this.sentTransferKey !== null;
      this.sentTransferKey = null;
      return hatte ? { lp: [], ziel: null } : null;
    }
    const o = { lp: list.map((r) => [r.id, r.name || r.id, r.art, r.frei ? 1 : 0, r.grund || null, r.inReichweite ? 1 : 0]), ziel: (this.transferZiel && this.transferZiel.lp) || null };
    const key = JSON.stringify(o);
    if (key === this.sentTransferKey && this.snapCount % 15 !== 0) return null;
    this.sentTransferKey = key;
    return o;
  }

  wantsSnapshot() { return this.tick % this.C.net.snapEvery === 0; }

  // ---------- Snapshot (§5.3 + M1 §10) ----------
  // BOT-01 B3: der fuer das Broadcast gebaute Snapshot geht an den Bot-Lauf (nur wenn Bots laufen), der Inhalt bleibt byte-gleich
  snapshot() { const snap = this.snapshotBauen(); BotLauf.snapshotMerken(this, snap); return snap; }
  snapshotBauen() {
    const C = this.C; const ship = this.ship; const sp = this.space; const aw = this.away;
    const integSnap = interior.integritaetSnapshot(this);   // SYS-01 A1: einmal je Snapshot, ohne Schreibzugriff
    const kompSnap = Komponenten.snapshot(this);   // TEC-01 A1: ebenfalls nur lesend
    this.snapCount++;
    const includeAsteroids = this.asteroidsDirty || this.snapCount % C.net.asteroidSnapEvery === 0;
    this.asteroidsDirty = false;
    // Große, seltene Teile nie im selben Snapshot (Größe < 12 KB): Asteroiden (Slot 0), Ortsliste (Slot 5), Logbuch (Slot 10);
    // bei Änderung sofort bzw. im nächsten freien Snapshot.
    const slot = this.snapCount % C.net.asteroidSnapEvery;
    const includeWorld = (this.sentExploreVersion !== this.explore.version && !includeAsteroids) || slot === 5;
    if (includeWorld) this.sentExploreVersion = this.explore.version;
    const includeLog = (this.sentLogVersion !== this.explore.logVersion && !includeAsteroids && !includeWorld) || slot === 10;
    if (includeLog) this.sentLogVersion = this.explore.logVersion;
    // §21.2 Missionsbuch: eigener Slot (7), sonst nur bei Änderung und nie zusammen mit Asteroiden/Ortsliste/Logbuch
    const book = this.mission.bookSnapshot();
    const includeBook = (this.sentBookVersion !== book.version || slot === 7) && !includeAsteroids && !includeWorld && !includeLog;
    if (includeBook) this.sentBookVersion = book.version;
    const v2 = combat.isV2Away(aw);
    const mounts = space.mountsSnapshot(this);   // PAN-01 C: je offenem, bestücktem Platz ein Eintrag (typ fehlt = Startbestückung)
    const beam = ship.beaming;
    const m = this.mission.state;
    const rc = ship.reactorCtl;
    const spaceOut = {
      w: sp.w, h: sp.h,
      enemies: sp.enemies.filter((e) => Alarm.sichtbar(this, e)).concat(this.treibendeSnapList()).map((e) => {
        const o = { id: e.id, kind: e.kind, x: r1(e.x), y: r1(e.y), angle: r3(e.angle), hp: r1(e.hp), hpMax: e.hpMax,
          scanned: !!e.scanned, weapons: e.scanned ? space.waffenPlaetze(this, e, null).map((w) => (e.waffen ? { platz: w.platz, typ: e.waffen[w.platz] } : w)) : null };
        // EK1b (Snapshot kompakt, „fehlt = Standard“): shieldsMax entfällt (Aufbau der Klasse aus CONFIG.enemySchildSegmente/enemyShields, Leser: Shared_Schilde.fuellen),
        // shields entfällt bei vollen Schilden. Waffenplätze mit Namen tragen nur platz und typ (facing/arc/range aus CONFIG.enemyWeapons[kind]).
        if (e.shields && e.shields.some((v, i) => v < e.shieldsMax[i])) o.shields = e.shields.map(r1);
        // M3a §7.1: angekündigter Angriff (nur solange er lädt)
        const tele = hasFn('enemyTeleSnap') ? space.enemyTeleSnap(e) : (e.tele ? { kind: e.tele.kind, left: r2(e.tele.left), dur: e.tele.dur, sector: e.tele.sector } : null);
        if (tele) o.tele = tele;
        // M3b §3: vx, vy, state (SERVER-FLIGHT)
        if (hasFn('enemySnapExtra')) { const x = space.enemySnapExtra(e); if (x) Object.assign(o, x); }
        if (e.volk && e.volk !== ((C.kennung || {}).gegner || 'ger')) o.vk = e.volk;   // Kennung (Volk, space.volkFuer): fehlt = CONFIG.kennung.gegner bzw. Klasse ohne Kennung
        if (e.verratS && e.name) o.nm = String(e.name).slice(0, 20);   // SUND-02b E-Fix: ehemalige Verbündete behalten ihren Namen (nur dort gesetzt)
        if (e.flagg) o.fg = 1;   // SUND-02a Client-Runde S1: Flaggschiff der Sim-Szene (Randpfeil in der Frontsicht); nur dort gesetzt
        if (e.st) o.st = e.st;   // B1 §7/§9: 'treibt' = kampfunfähiges Feindschiff (entern.js, liegt in space.treibend)
        if (e.targetId != null) o.tgt = e.targetId;   // S2 §4: Gegner visiert einen Schützling an (sonst fehlt das Feld)
        if (e.pat) { const pr = Alarm.patrouillenSnap(this, e); if (pr != null) o.pat = pr; }   // EK2: Patrouille, Wert = wirksamer Sensorkreis (px)
        return o;
      }),
      projectiles: sp.projectiles.map((q) => ({ id: q.id, kind: q.kind, x: r1(q.x), y: r1(q.y), angle: r3(q.angle) })),
      // §20.1: ttlMax (Gesamtdauer), mount, miss, power mitschicken – der Client kennt so Alter und Flanke des Strahls
      beams: sp.beams.map((b) => {
        const o = { x1: r1(b.x1), y1: r1(b.y1), x2: r1(b.x2), y2: r1(b.y2), ttl: r2(b.ttl), kind: b.kind };
        if (b.ttlMax) o.ttlMax = r2(b.ttlMax);
        if (b.mount) o.mount = b.mount;
        if (b.miss) o.miss = true;
        if (b.power != null) o.power = b.power;
        return o;
      }),
      markers: sp.markers,
      salvage: (sp.salvage || []).map((s) => ({ id: s.id, x: s.x, y: s.y, kind: s.kind })),
      hidden: this.explore.hiddenSnapshot(),
    };
    // EK2 (kompakt, „fehlt = Standard“): Minen nur gesehene/nahe, Alarmstufe nur > 0
    { const so = Sonden.snapshot(this); if (so) spaceOut.so = so; }   // SL4: Sonden (≤ 3)
    { const vf = Verfolgung.snapshot(this); if (vf) spaceOut.vf = vf; }   // SUND-04a-1 A: Fluchtpunkt der Verfolgung (nur solange das Zielschiff flieht)
    { const no = Notrufe.snapshotOrt(this); if (no) spaceOut.nro = no; }   // SL8: Ruf-Ort in der Szene (neutral)
    { const sp = Spur.snapshot(this); if (sp) spaceOut.sp = sp; }
    if (this.weltsim) { try { const po = Posten.snapshot(this) || Verrat.snapshot(this); if (po) spaceOut.po = po; } catch (e) { this.countError('snapshot-posten', e); } }   // SUND-02b A1: Posten gründen/ausbauen (Ops), nur im Modus   // SL5: Spurkern der Szene (nur im Spur-Hex, ungelesen)
    { const mi = Alarm.minenSnap(this); if (mi) spaceOut.mines = mi; const al = Alarm.stufe(this); if (al > 0) spaceOut.al = al; }
    // W2 AP3b: bewegte Brocken (Feld b) nur mit Bahnparametern, ohne id (Netzbudget; der Client braucht sie nicht).
    // Stille Brocken (Kampagne) unverändert.
    if (includeAsteroids) spaceOut.asteroids = sp.asteroids.length && sp.asteroids[0].b ? sp.asteroids.map((a) => ({ x: a.x, y: a.y, r: a.r, seed: a.seed, b: a.b })) : sp.asteroids;
    // S2 §4: Schützlinge (≤ 2) – Feldliste aus escort.snapshot (SCHUETZLING), sonst nichts
    if (sp.escorts && sp.escorts.length) {
      const E = escortMod();
      let list = null;
      if (E && typeof E.snapshot === 'function') { try { list = E.snapshot(this); } catch (e) { this.countError('escort-snapshot', e); } }
      if (!Array.isArray(list)) list = sp.escorts.slice(0, 2).map((x) => ({ id: x.id, tag: x.tag, kind: x.kind, name: x.name, x: r1(x.x), y: r1(x.y), angle: r3(x.angle || 0),
        hp: r1(x.hp), hpMax: x.hpMax, state: x.state, befehl: x.befehl || null, distress: !!x.distress }));
      if (list.length) spaceOut.escorts = list.slice(0, 2 + (Number(this.C.flotte && this.C.flotte.max) || 12));   // EK4: dazu Verbündete (al: 1)
    }
    const scanT = this.mission.scanTarget();
    const world = { location: ship.scene };
    if (includeWorld) world.locations = this.explore.locationsSnapshot();
    // B3 §6: world.sektoren nur bei geänderter Version (wie world.locations)
    const ex = this.explore;
    if (ex && typeof ex.sektorenSnapshot === 'function') {
      const sv = typeof ex.sektorenVersion === 'function' ? ex.sektorenVersion() : null;
      if (sv !== this.sentSektorenVersion) { try { world.sektoren = Object.assign(ex.sektorenSnapshot(), Sektorplan.snapshotTeil(this)); this.sentSektorenVersion = sv; } catch (e) { this.countError('snapshot-sektoren', e); } }
    }
    // SL1B: world.marken (≤ 8) bei Änderung und immer zusammen mit world.sektoren (Neuverbindung sendet beides neu)
    try {
      const mk = Marken.key(this);
      if (world.sektoren !== undefined || mk !== this.sentMarkenKey) { world.marken = Marken.snapshot(this); this.sentMarkenKey = mk; }
    } catch (e) { this.countError('snapshot-marken', e); }
    // SUND-01 C: world.lage (Wissen von Rom, nur im Modus Freie Fahrt Sund) nur bei Änderung, für alle Clients gleich, nie im Snapshot mit den großen seltenen Teilen
    try {
      const lk = this.weltsim ? Kriegslage.lageSchluessel(this) : null;
      if (lk && lk !== this.sentLageKey && !includeAsteroids && !includeWorld && !includeLog && !includeBook) { world.lage = Kriegslage.lage(this); this.sentLageKey = lk; }
    } catch (e) { this.countError('snapshot-lage', e); }
    // SUND-02b B: world.ruf (Ruf je Fraktion, Rang von Rom; nur Freie Fahrt Sund) nur bei Änderung, für alle Clients gleich (nur der Server schreibt), nie mit den großen seltenen Teilen
    try {
      const rk = Ruf.schluessel(this);
      if (rk && rk !== this.sentRufKey && !includeAsteroids && !includeWorld && !includeLog && !includeBook) { world.ruf = Ruf.snapshot(this); this.sentRufKey = rk; }
      else if (!rk && this.sentRufKey) { world.ruf = null; this.sentRufKey = null; }   // Löschsignal (B-Fix 3): der Modus ist weg (Kampagne, Lobby), der Client leert den Ruf; einmal, nie ohne vorherigen Block
    } catch (e) { this.countError('snapshot-ruf', e); }
    // SUND-02b D: world.absicht (Angebot und laufende Absicht, Rang-Hinweis; nur Freie Fahrt Sund) nur bei Änderung, für alle gleich (nur der Server schreibt), nie mit den großen seltenen Teilen; Löschsignal null wie world.ruf
    try {
      const ak = Absicht.schluessel(this);
      if (ak && ak !== this.sentAbsichtKey && !includeAsteroids && !includeWorld && !includeLog && !includeBook) { world.absicht = Absicht.snapshot(this); this.sentAbsichtKey = ak; }
      else if (!ak && this.sentAbsichtKey) { world.absicht = null; this.sentAbsichtKey = null; }
    } catch (e) { this.countError('snapshot-absicht', e); }
    // SUND-04a-3: world.finale (Angebot der Entscheidungsschlacht, Anfrage, Phase; nur Freie Fahrt Sund ab Tribun) nur bei Änderung, für alle gleich, nie mit den großen seltenen Teilen; Löschsignal null wie world.absicht
    try {
      const fnk = Finale.schluessel(this);
      if (fnk && fnk !== this.sentFinaleKey && !includeAsteroids && !includeWorld && !includeLog && !includeBook) { world.finale = Finale.snapshot(this); this.sentFinaleKey = fnk; }
      else if (!fnk && this.sentFinaleKey) { world.finale = null; this.sentFinaleKey = null; }
    } catch (e) { this.countError('snapshot-finale', e); }
    // SUND-03b A: world.funkwahl (offenes Funk-Antwort-Angebot, nur Freie Fahrt Sund mit Reise-Ereignissen) nur bei Änderung, für alle gleich, nie mit den großen seltenen Teilen; null = Löschsignal (Angebot weg)
    try {
      const fk = FunkAntwort.schluessel(this);
      if (fk && fk !== this.sentFunkKey && !includeAsteroids && !includeWorld && !includeLog && !includeBook) { world.funkwahl = FunkAntwort.snapshot(this); this.sentFunkKey = fk; }
      else if (!fk && this.sentFunkKey) { world.funkwahl = null; this.sentFunkKey = null; }
    } catch (e) { this.countError('snapshot-funkwahl', e); }
    // SUND-04a-2 P2: world.bitte (offene Bitte der Geschichtsfäden, nur Freie Fahrt Sund mit FAEDEN=1) nur bei Änderung, für alle gleich; null = Löschsignal
    try {
      const bk = FadenBitte.schluessel(this);
      if (bk && bk !== this.sentBittenKey && !includeAsteroids && !includeWorld && !includeLog && !includeBook) { world.bitte = FadenBitte.snapshot(this); this.sentBittenKey = bk; }
      else if (!bk && this.sentBittenKey) { world.bitte = null; this.sentBittenKey = null; }
    } catch (e) { this.countError('snapshot-bitte', e); }
    // SUND-04b C: world.abenteuer (Auftragsbrett: offene Abenteuer-Angebote mit Vorschau und das laufende Abenteuer, nur Freie Fahrt Sund mit FAEDEN=1) nur bei Änderung, für alle gleich; null = Löschsignal
    try {
      const ak = AbenteuerBrett.schluessel(this);
      if (ak && ak !== this.sentAbenteuerKey && !includeAsteroids && !includeWorld && !includeLog && !includeBook) { world.abenteuer = AbenteuerBrett.snapshot(this); this.sentAbenteuerKey = ak; }
      else if (!ak && this.sentAbenteuerKey) { world.abenteuer = null; this.sentAbenteuerKey = null; }
    } catch (e) { this.countError('snapshot-abenteuer', e); }
    // SUND-03b I: world.info (Angebot des Konkordats; nur an einem Konkordat-Hafen und solange jemand am Terminal sitzt) nur bei Änderung, für alle gleich, nie mit den großen seltenen Teilen; Löschsignal null wie world.absicht
    try {
      const ik = Info.schluessel(this);
      if (ik && ik !== this.sentInfoKey && !includeAsteroids && !includeWorld && !includeLog && !includeBook) { world.info = Info.snapshot(this); this.sentInfoKey = ik; }
      else if (!ik && this.sentInfoKey) { world.info = null; this.sentInfoKey = null; }
    } catch (e) { this.countError('snapshot-info', e); }
    // B3 §6: space.jp (bekannte Bojen der Szene, ≤ 6)
    const jpFn = fnOf(sprungMod(), 'jpSnapshot');
    if (jpFn) { try { const jp = jpFn(this); if (Array.isArray(jp) && jp.length) spaceOut.jp = jp.slice(0, 6); } catch (e) { this.countError('snapshot-jp', e); } }
    const missionOut = {
      stage: m.stage, objectives: m.objectives, radio: m.radio, choice: m.choice,
      teaser: m.teaser ? { status: m.teaser.status, source: m.teaser.source, title: m.teaser.title, from: m.teaser.from, briefing: m.teaser.briefing, reward: m.teaser.reward } : null,
      flags: { bribed: m.flags.bribed, decision: m.flags.decision, technikerRescued: m.flags.technikerRescued },
      active: this.mission.activeId ? { id: this.mission.activeId, title: this.mission.def.title, objectives: m.objectives } : null,
      list: this.mission.snapshotList(),
      discoveries: this.explore.discoveries(),
      // §21.2: HUD-Ziele der fokussierten Mission (ohne Fokus: laufende Mission) – immer dabei, klein
      bookVersion: book.version,
      ...this.mission.focusSnapshot(),
      planning: this.planningSnap(),   // S2 §4: null | { stage, von } (immer, klein)
    };
    if (includeLog) missionOut.log = this.explore.log.slice(-30).map((e) => ({ id: e.id, text: e.text, loc: e.loc, t: e.t }));   // §21.2: + t (Spielzeit s)
    // S1 §6 (Kann): Chronik (letzte 10) im Log-Slot
    if (includeLog && this.weltstand && this.weltstand.data && this.weltstand.data.chronik.length) missionOut.chronik = this.weltstand.data.chronik.slice(-10);
    if (includeBook) missionOut.book = book;
    return {
      t: 'snap', tick: this.tick, time: r2(this.time), phase: this.phase,
      lobby: this.phase === 'lobby'
        ? { skipDrill: this.lobbyOpts.skipDrill, startMission: this.lobbyOpts.startMission,   // S1 §6: Weltstände nur in der Lobby
          ...(this.lobbyOpts.startMission === Kriegslage.MODUS ? { liveSpielleiter: this.lobbyOpts.liveSpielleiter === true } : {}),   // FRE-01 B: nur in der Freien Fahrt
          ...(Training.hatSprachwahl(this.lobbyOpts.startMission) ? { trainingSprache: this.lobbyOpts.trainingSprache === true } : {}),   // TRA-01 A1: nur im Captain-Training (Lobby-Snapshot, nicht der Spiel-Snapshot)
          worlds: this.worldList, world: this.lobbyOpts.world || null, worldsFull: this.worldsEnabled && this.worldList.length >= this.worldMax(),
          ...(this.lobbyOpts.arena ? { arena: this.lobbyOpts.arena } : {}),   // B1 §4: gewählte Testgelände-Karte
          ...(this.lobbyOpts.wellen ? { wellen: this.lobbyOpts.wellen } : {}),   // Bodenkampf: Wellen – Kartenwahl
          ...(this.lobbyOpts.szene ? { szene: this.lobbyOpts.szene } : {}),   // W2 AP3b: Wellen All – Szenenwahl
          ...this.lobbyGrabenSnap(),   // BOD-01: Grabenangriff – Variantenwahl und Liste
          ...this.lobbyLaborSnap() }   // AP3a: Labor, Lobby-Waffen
        : { skipDrill: this.lobbyOpts.skipDrill, startMission: this.lobbyOpts.startMission },
      paused: !!this.paused,
      ...(this.phase === 'end' && this.abspann ? { abspann: this.abspann } : {}),   // EK8: Abspann (Titel, Text, Blöcke), nur in Phase end
      campaign: !!(this.weltstand && this.weltstand.persistent),   // S1: Kampagne mit Weltstand (Hinweis beim Beenden)
      players: this.players.map((p) => ({
        id: p.id, name: p.name, color: p.color, ready: p.bot ? true : p.ready, connected: p.connected, ...(p.bot ? { bot: 1, rolle: p.rolle, botId: p.botId } : {}),   // BOT-05 A2: botId = feste Figur (Client: Sprechername, Name -> botId); Menschen tragen es nie
        zone: p.zone, x: r1(p.x), y: r1(p.y), dir: p.dir, moving: p.moving, console: p.console, ...Station.snapFelder(p), carry: p.carry,
        hp: Math.round(p.hp), downed: p.downed, downedFor: r1(p.downedFor), ...(this.time < (p.stunBis || 0) ? { stun: 1 } : {}),
        action: p.hold ? this.holdSnap(p.hold)
          : (beam && beam.pids.includes(p.id) ? { kind: 'beam', progress: r2(Math.min(1, beam.t / beam.dur)) } : null),
        gear: p.gear, lastSeq: p.lastSeq,
        ...combat.playerSnap(this, p),
        ...((sc) => (sc ? { sc } : {}))(Scanner.snapshotFuer(this, p)),   // SCA-01 P1: Frequenz/Signal/Fortschritt, nur solange p scannt
        ...this.wfAnBord(p),   // B2 (Wunsch CLIENT): gewählte Waffe auch an Bord
        ...interior.deckSnap(this, p),   // M4 §2.4: deck (Schiff), lift { to, t, T }, ladder { t, T } – nur wenn aktiv
      })),
      bots: this.bots.map((b) => {
        const tk = b.task && b.task.kind !== 'home' ? b.task : null;
        let task = null;
        if (tk) {
          const kind = tk.phase === 'fetch' ? 'fetch' : tk.kind;
          // M3a: Regalkachel aus dem Schiffslayout (kein festes y mehr)
          const shelf = tk.phase === 'fetch' ? W.SHELF_TILES.find((s) => s.item === tk.part) : null;
          const tx = shelf ? shelf.x : tk.tx;
          const ty = shelf ? shelf.y : tk.ty;
          task = { kind, x: tx * 32 + 16, y: ty * 32 + 16 };
        }
        const bo = { id: b.id, variant: b.variant, x: r1(b.x), y: r1(b.y), dir: b.dir, moving: b.moving, carry: b.carry, task, progress: r2(b.progress) };
        if (b.lift) bo.lift = { to: b.lift.to, t: r2(b.lift.t), T: b.lift.T };   // M4: Bot fährt Lift
        return bo;
      }),
      ship: {
        scene: ship.scene, docked: ship.docked, dockedAt: ship.dockedAt, x: r1(ship.x), y: r1(ship.y), angle: r3(ship.angle), vx: r1(ship.vx), vy: r1(ship.vy), speed: r1(ship.speed),
        ...(kompSnap ? { komp: kompSnap } : {}),   // TEC-01 A1: nur bei Abweichung, je System ein String (Zustandscodes o/d/g je Komponente, optional ;Ausfall;Sprung)
        integ: integSnap.pct, integPct: integSnap.gesamt, zonen: interior.zonenSnapshot(this), zielAuf: Zielsysteme.zielAuf(this), zielAufKl: Zielsysteme.zielAufKlasse(this), alert: ship.alert,
        helm: this.helmSnap(),
        power: ship.power, reactor: this.reactorSnap(), ...(Reaktortod.snapshotKompakt(this) ? { reaktorTod: Reaktortod.snapshotKompakt(this) } : {}),   // SYS-01 A2a: { rest (Zehntelsekunden, -1 kein Countdown), n, tot, wartet }; im Ruhezustand fehlt das Feld
        heat: { engines: Math.round(ship.heat.engines), shields: Math.round(ship.heat.shields), weapons: Math.round(ship.heat.weapons) },
        mod: Modul.snapshot(this),   // PAN-01 A: [[code, raum, an, läuft]]
        ...(ship.stufe ? { st: ship.stufe } : {}),   // PAN-01 B: Ausbaustufe 1–3 (fehlt = 0)
        shields: this.shieldsSnap(),
        // M3a §4.1/§9.3: 14 Systeme + berechneter Altname weapons (schlechteste der drei Waffen)
        systems: (() => { const so = Object.assign({}, ship.systems, { weapons: ship.systems.weapons }); for (const k of Object.keys(so)) if (!interior.systemAktiv(this, k)) delete so[k]; return so; })(),   // PAN-01 C: Lafetten ohne Waffe fehlen (Budget)
        fragile: interior.fragileSystems(this),   // TEC-01 B1: Schildkette abgeleitet aus den geflickten Komponenten
        repairQueue: ship.repairQueue.map((e) => ({ system: e.system, mode: e.mode, bot: e.bot || null, ...(e.komp ? { komp: e.komp } : {}) })),   // TEC-01 E: komp nur, wenn der Eintrag eine Zielkomponente trägt
        botAuto: !!ship.botAuto,
        turnVel: r3(ship.turnVel || 0),
        turnCap: hasFn('turnCaps') ? space.turnCaps(this) : fallbackTurnCaps(this),
        chargePoints: hasFn('chargePoints') ? space.chargePoints(this) : fallbackChargePoints(this),
        escalate: damage.escalateSnapshot(this),   // M3b §4: { [sys]: Restsekunden } laufender Eskalations-Zähler
        offline: Object.fromEntries(Object.entries(ship.offline).map(([k, v]) => [k, Math.ceil(v.t)])),
        fires: ship.fireList.map((f) => [f.tx, f.ty]),
        breaches: ship.breachList.map((b) => ({ tx: b.tx, ty: b.ty })),
        groundItems: ship.groundItems.map((i) => ({ id: i.id, kind: i.kind, x: i.x, y: i.y })),
        dodgeCd: r1(ship.dodgeCd),
        jump: this.jumpSnap(),
        mounts, target: ship.target, priority: ship.priority,
        scan: { progress: r2(ship.scan.progress), done: ship.scan.done, target: scanT ? { id: scanT.id, label: scanT.label, x: scanT.x, y: scanT.y, range: scanT.range } : null },
        markers: ship.markers,
        tscan: { targetId: ship.tscan.targetId, progress: r2(ship.tscan.progress) },
        ...(ship.zielsystem ? { zs: ship.zielsystem } : {}),   // SUND-04a-1 A: gewähltes Systemziel der Ops (fehlt = keins)
        ...((hs) => (hs ? { hs } : {}))(Hauptschirm.snapshot(this)),   // KUL-02 A: Hauptschirm-Ansicht (nur bei 'visier')
        ...((cz) => (cz ? { cz } : {}))(CaptainZiel.snapshot(this)),   // OPS-01 C1: Anzeigeziel des Captains (nur bei gesetztem Ziel und besetztem Captain-Pult)
        ...this.zielSysSnap(),   // SYS-01 C1a-1: Systeme des anvisierten Gegners (flach, nur bei gesetztem Ziel, ohne Modell fehlt es)
        widescan: { cd: r1(ship.widescan.cd), pulseAt: ship.widescan.pulseAt },
        ...(Alarm.schleichSnap(this) ? { sf: Alarm.schleichSnap(this) } : {}),   // EK2: Schleichfahrt: Signatur, Schilde unten, Ping
        npcs: onboard.npcsSnapshot(this).concat(PersonenBord.bordNpcs(this)),   // SL0: Personen an Bord liegen auf den Frachtbetten
      },
      ...(this.arena && this.arena.wellen ? { wellen: arena.wellenSnap(this) } : {}),   // Bodenkampf: Wellen (nur im Wellenmodus)
      space: spaceOut,
      ...((fr) => (fr ? { fracht: fr } : {}))(Fracht.snapshot(this)),   // EK3 Teil A: nur wenn etwas da ist (Snapshot kompakt)
      ...((zo) => (zo ? { zonen: zo } : {}))(Zonen.snapshot(this)),   // SL6: nur in Szenen mit Zonen
      ...((ls) => (ls ? { lpscan: ls } : {}))(Lpscan.snapshot(this)),
      ...((gl) => (gl ? { gl } : {}))(Glyphen.snapshot(this)),   // SL10: Glyphenfeld (nur solange eine Adresse einzugeben ist)
      ...((bj) => (bj ? { bj } : {}))(Boje.snapshot(this)),   // SL10: Aktivierung der Boje (nur in der Szene mit Boje)   // SL7b: { n scannbar, p Fortschritt } nur wenn etwas zu scannen ist
      ...((gp) => (gp ? { gp } : {}))(this.gespraech ? Gespraech.snapshot(this) : null),   // SL2: laufendes Gespräch (nur währenddessen)
      ...((nr) => (nr ? { nr } : {}))(Notrufe.snapshot(this)),   // SL8: offene Notrufe (Fokus mit Details), nur wenn vorhanden
      ...((en) => (en ? { en } : {}))(Entschl.snapshot(this)),   // SL5: Signal entschlüsseln (nur wenn ein Signal anliegt)
      ...((fl) => (fl ? { flotte: fl } : {}))(((fb, sz) => (sz ? Object.assign(fb || {}, { sz }) : fb))(this.flotte ? Flotte.snapshot(this) : null, this.weltsim ? SimSzene.snapshot(this) : null)),   // EK4: Befehl und Welle (fehlt ohne Flotte); SUND-02a: sz = Szenenzeile (nur Freie Fahrt Sund, nur während/kurz nach einer Sim-Szene)
      away: {
        map: aw.map, active: aw.active,
        // W1 AP1: Kampf v2 ohne revealed (Leser: time < away.sensorUntil) und alive (droneSnap sendet nur alive:false)
        drones: aw.drones.map((d) => (v2 ? combat.droneSnap(this, d, { id: d.id, kind: d.kind, x: r1(d.x), y: r1(d.y), hp: d.hp, dir: d.dir })
          : { id: d.id, kind: d.kind, x: r1(d.x), y: r1(d.y), hp: d.hp, dir: d.dir, revealed: d.revealed, alive: d.alive })),
        // B2 §8: Granaten zusätzlich tx, ty (Ziel, px), t (s seit dem Wurf, 0…flug), flug (Flugzeit in s)
        projectiles: aw.projectiles.map((q) => (q.kind === 'granate'
          ? { id: q.id, kind: q.kind, x: r1(q.x), y: r1(q.y), angle: r3(q.angle), tx: r1(q.tx), ty: r1(q.ty), t: r2(q.t || 0), flug: r2(q.flug || 0.8) }
          : { id: q.id, kind: q.kind, x: r1(q.x), y: r1(q.y), angle: r3(q.angle) })),
        npcs: away.personenSnap(aw),   // W2 AP6: NSC-Personen [{ id, name, x, y, dir?, following?, injured?, rescued? }]
        items: aw.items.map((i) => ({ id: i.id, kind: i.kind, x: i.x, y: i.y })),
        marker: aw.marker, strikes: aw.strikes.map((s) => ({ x: s.x, y: s.y, t: r2(s.t) })),
        kustodenpult: { disabled: aw.kustodenpult.disabled, symbols: aw.kustodenpult.symbols, entered: aw.kustodenpult.entered, lockout: r1(aw.kustodenpult.lockout) },   // SL0: früher away.sonde
        codeTable: aw.codeTable, odaCodeHelp: aw.odaCodeHelp, kuppelUntil: r2(aw.kuppelUntil), sensorUntil: r2(aw.sensorUntil), doorOpen: aw.doorOpen, coreRebooted: aw.coreRebooted,
        salvage: aw.salvage.map((s) => ({ x: s.x, y: s.y, done: s.done })),
        ...(aw.loreRead ? { loreRead: true } : {}),   // M4 (QA-AWAY): Logbuch-Terminal im Wrack als gelesen zeigen (nur wenn gelesen – Snapshot-Budget)
        hollow: aw.hollow ? { x: aw.hollow.x, y: aw.hollow.y, marked: aw.hollow.marked, open: aw.hollow.open } : null,
        ...combat.awaySnap(this, aw),
        ...(aw.monster ? { mo: Monster.snap(this), mp: Monster.pulteSnap(this) } : {}),   // SL7c: Monster (x, y, z, f) und Pult-Stand für den Captain (nur auf der Monster-Station)
        ...Kreatur.snapFeld(this),   // MON-01 P4: kr [[nr, typCode, x, y, f, bits]] (nur bei lebenden, sichtbaren Kreaturen)
        ...Scanbar.snapshot(aw),   // SCA-01 P2: sc [[id, art, typ, sk, x?, y?]] (nur bei nicht leerem aw.sc)
        ...this.awayB1Snap(aw),   // B1 §9: kv, ao, ko, al, cd (gebaute Karten)
      },
      support: { sensor: r1(this.support.sensor), strike: r1(this.support.strike), supply: r1(this.support.supply), recall: r1(this.support.recall), kuppel: r1(this.support.kuppel) },
      inventory: {
        ersatzteil: this.inventory.ersatzteil, loeschgel: this.inventory.loeschgel, loeschgelCharges: this.inventory.loeschgelCharges,
        flickblech: this.inventory.flickblech, bolzen: this.inventory.bolzen, medipack: this.inventory.medipack, ...(this.inventory.medipackCharges ? { medipackCharges: this.inventory.medipackCharges } : {}), ...(this.inventory.sonde ? { sonde: this.inventory.sonde } : {}), marks: this.inventory.marks, deko: this.inventory.deko, tafel: this.inventory.tafel || 0,
        ...(this.inventory.ladung ? { ladung: this.inventory.ladung } : {}),   // EK5: Sprengstoff (Gegenstand, nur wenn vorhanden; Budget)
      },
      upgrades: this.upgrades,
      deco: this.deco,
      quarters: this.quarters,
      plan: { seated: onboard.seated(this), pins: this.plan.pins },
      world,
      ...((tr) => (tr ? { transfer: tr } : {}))(this.transferSnap()),   // B1: Landepunkte für die Transfer-Konsole
      shopContext: shop.shopContext(this),
      ...((sp) => (sp ? { shopPreise: sp } : {}))(this.weltsim && !shop.sperreFuer(this) ? Preise.snapshot(this, shop.shopContext(this)) : null),   // SUND-03b P: nur Verbrauchsgüter mit Lagefaktor != 1 { id: [Preis, Hinweis] }; fehlt sonst
      ...(Werft.testumgebung(this) ? { werftTest: 1 } : {}),   // Testumgebung: Terminal und Werft auch abgedockt (Client)
      ...((wf) => (wf ? { werft: wf } : {}))(Werft.snapshot(this)),   // PAN-01 D: nur wenn jemand am Terminal sitzt
      mission: missionOut,
      stats: { elapsed: r1(this.stats.elapsed), kills: this.stats.kills, repairs: this.stats.repairs, firesOut: this.stats.firesOut, hits: this.stats.hits,
        emergencies: this.stats.emergencies,
        flicks: this.stats.flicks || 0, swaps: this.stats.swaps || 0, minigames: this.stats.minigames || 0, bridgeLeaves: this.stats.bridgeLeaves || 0,
        bursts: this.stats.bursts || 0, burstsPerfect: this.stats.burstsPerfect || 0,   // Altnamen (Schildstoß entfallen)
        leakHits: this.stats.leakHits || 0, escalations: this.stats.escalations || 0, repairSetbacks: this.stats.repairSetbacks || 0,
        reactorAutoStarts: this.stats.reactorAutoStarts || 0,
        playTimeStart: r2(this.stats.playTimeStart), stages: this.stats.stages, missions: this.stats.missions, locations: this.locationStats() },
      errors: this.errors,
    };
  }
}

module.exports = { Game, SERVER_VERSION };
