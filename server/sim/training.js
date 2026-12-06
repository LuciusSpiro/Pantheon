'use strict';
// TRA-01 A1: Rahmen der Trainingsmodi (Lobby-Modi training_fliegen, training_captain) nach dem Muster arena_forschung (UEB-01),
// aber tabellengesteuert: ein neuer Modus ist ein Eintrag in TRAININGSMODI, kein neuer if-Zweig im Spielcode.
//   TRAININGSMODI        Tabelle Modus -> { buch, ort, angedockt, consoleHelpAus, sprachwahl, abzeichen, startSchritt?, buchSprache?, bots?, konsole?, vorerkunden?, halter?, brocken?, brockenSchaden?, punkte?, odaKommentareAus? }
//                        TRA-01 E (Captain): buchSprache = Buch der Sprachvariante (Lobby-Option trainingSprache), bots = Rollen der Bots (vor dem Start angelegt, botsVorStart),
//                        konsole = Konsole, an die sich der Mensch setzt, vorerkunden = { hex: [...], kanten: [[a, b], ...] } (Sprungvorerkundung, explore.vorerkunden),
//                        halter = je Tick laufende Wächter aus training-captain.js (HALTER)
//   KINDS                Schlüssel der Tabelle (arena.js hängt sie an seine KINDS)
//   istTraining(kind)    Ist dies ein Trainingsmodus?
//   hatSprachwahl(kind)  Kennt der Modus die Lobby-Option trainingSprache?
//   laeuft(game)         Läuft gerade eine Trainingspartie (game.arena.training gesetzt)?
//   buchFuer(game)       Id des laufenden Trainingsbuchs (Standardbuch oder Sprachvariante buchSprache)
//   consoleHelpAus(game) Soll die ODA-Zeile CONSOLE_HELP (mission.js, consoleEnter) unterbleiben?
//   odaKommentareAus(game) TRA-03 P1: Sollen die allgemeinen ODA-Kommentare (mission.js, onEvent: abgelegt, Brocken, Sprung bereit …) unterbleiben? Nur Modi, deren Buch selbst erklärt
//   brockenFuerSzene(game, loc)  TRA-03 P1 Hook von space.enterScene: feste Brockenliste (Kopie) des aktuellen Satzes für den Ort, wenn der Modus dafür einen Tabelleneintrag hat; sonst null (Spiel baut wie bisher)
//   brockenSchaden(game)  TRA-03 P1: Tabellenfeld brockenSchaden ('schild': ein Brocken kostet nur Schild, kein Systemschaden; space.js Brocken-Callback) | null
//   brockenSetzen(game, satz)    TRA-03 P1 Buchaktion training_brocken: Satz der Partie merken, am Ort sofort setzen (wartet, bis das Schiff nicht im Weg liegt), Schilde voll, Erkennungsstand der Sätze vergessen
//   satzDaten(game, satz?)  TRA-03 P1: Daten des Satzes (Standard: der aktuelle) für den Ort des Schiffs | null
//   routeSteht(game, ziel)  TRA-03 P1 Prüfung training_route: eine Schnellsprung-Route (game.reisePlan, selectDest) zum Ort ziel steht
//   uebungAusloesen(game, id, x, y, eta)  TRA-03 P1: bewegter Übungsbrocken id bekommt die Phase, in der er nach eta s in (x, y) steht (Auslöser der Erkennung, nur Tabelleneinträge mit Bahn b)
//   botsVorStart(game)   TRA-01 E: Aufruf am Anfang von startGame (Lobby-Phase), Rückgabe false = Start abgelehnt (refuseStart). Trainingsmodi sind Ein-Spieler-Modi: mehr als ein Mensch -> abgelehnt;
//                        sonst alle Lobby-Bots räumen und die Bots des Modus (Tabellenfeld bots) in fester Reihenfolge neu anlegen (Fliegen: keine). Anderer Modus oder gewählter Weltstand: ohne Wirkung, true
//   direktStart(game, p, msg)  TRA-02: Start aus der Trainings-Unterseite ohne Lobby-Phase
//   botsNachTrainingRaeumen(game)  Weg in die Lobby (game.js zurLobby): die Trainings-Bots verlassen die Lobby
//   buchflagsZuruecksetzen(game)   Neustart: alle erwartet-Flags des Trainingsbuchs zurück auf ihren Standard
//   spracheVorStartPruefen(game, opt?)  TRA-04 A: Probe des Sprachdienstes beim Start mit Sprache, Meldung an die Menschen (12 s) wenn er fehlt/nicht erreichbar; verzögert den Start nicht
//   start(game, kind)    Ausgangszustand herstellen, Platzhalter-/Trainingsbuch direkt starten (startMissionAb), ohne Kette
//   update(game)         Tick: Erkennung pollen (training-erkennung.js), Szenenende melden, Neustart nach Verlust und NEUSTART_NACH_ERFOLG s nach Erfolg
//   ereignis(game, n, d) Weiterleitung von mission.onEvent an die Erkennung (flüchtige Ereignisse)
//   neustart(game)       Szene von vorn
//   vorerkundenAnwenden(game)  Tabellenfeld vorerkunden { hexe, kanten } (explore.vorerkunden): Start und Neustart; ohne Feld nichts
//   reiseWerteSetzen(game)     Tabellenfeld reise (Überlagerung von C.reise in game.reiseWerte, z. B. kein Abfangen im Schnellsprung); Start
//   sprungzielSetzen(game, ort)  Der Modus setzt das Sprungziel (selectDest, zählt nicht als sprungziel_gewaehlt); Buch-Aktion training_sprungziel
//   abzeichenVergeben(game, id)  Abzeichen-Meldung (Broadcast EVT_ABZEICHEN { id, variante? }) plus ODA-Zeile, genau einmal je Versuch
// Direktstart ohne Kampagnenkette, ohne persistenten Weltstand (g.weltstand ist nie persistent, damit tutorialLaeuft true: Sprünge nur im
// Saumraum, bewusst), kein Testgeld (arena.istUebungsszene). Karte ist der Standard limes: kein Eintrag in UEBUNG_WELTEN (game.js).
// Neues Buch eintragen: Datei content/regiebuecher/<buch>.regiebuch.json mit kopf.art 'intern', in TRAININGSMODI unter buch nennen.
// game.arena.training = { modus, sprache, start, versuch, verlustAb, gemeldet, erfolgAb, abzeichenVersuch, erreicht, erk, repariere, uebung, uebungOrt }; Lobby-Option trainingSprache (nur Captain) landet in sprache.
// Tabellenfelder (optional): vorerkunden { hexe: [Hex…], kanten: [Kanten-Id…] } und reise { feindChance, neutralChance, … } (TRA-01 D, Fliegen; Captain nutzt dieselben Felder).
//   TRA-03 P1 (Fliegen): brocken { <ort>: { <satz>: { brocken: [{ id, x, y, r, b? }], tore?: [[idA, idB]…], uebung?: id, start: { x, y } } } } feste Brockensätze (slalom: Tore = Paare, ausweichen: ein Übungsbrocken, b = Bahn nach shared/drift.js),
//   brockenSchaden 'schild', punkte { <ort>: { <name>: { x, y } } } (Zahlen für die Texte), odaKommentareAus true. Der Satz der Partie steht in game.arena.training.brockenSatz ('keine' = leer, Standard und nach Neustart),
//   brockenOffen = der Satz ist gewählt, aber noch nicht gesetzt (das Schiff liegt im Weg).
//   erreicht = Set der erkannten Ziel-Ids, erk = Ausgangslage des letzten Ticks, repariere = befohlene Reparaturen (alles training-erkennung.js), uebung = Übungsziele (training-captain.js); kein Snapshot-Feld.
const Erkennung = require('./training-erkennung.js');
const Crew = require('./crew.js');
const lazy = (p) => { let m = null; return () => m || (m = require(p)); };
const Captain = lazy('./training-captain.js');   // TRA-01 E: Bots, Übungsziele, Wächter (schwere Abhängigkeiten erst beim Gebrauch)
const NEUSTART_MAX_WARTEN = 30;   // s nach dem Verlust (wie uebung-forschung.js)
const NEUSTART_NACH_ERFOLG = require('../../shared/protocol.js').TRAINING_NEUSTART_S;   // s nach Erfolg (8; der Client zeigt dieselbe Zahl) und Abzeichen-Meldung: Szene von vorn, damit man wiederholen kann
const FERTIG_FLAG = 'trainingFertig';   // Buchflag (erwartet im Buch): gesetzt = Training geschafft, update() schließt das Buch mit erfolg ab

const TRAININGSMODI = {
  training_fliegen: { buch: 'tra_fliegen', ort: 'hafen', angedockt: true, consoleHelpAus: true, sprachwahl: false, abzeichen: 'fliegen',
    vorerkunden: { hexe: ['0206', '0306', '0406', '0405', '0207'], kanten: ['0206-0306', '0306-0406', '0306-0405', '0206-0207'] },   // Faltsprung der Übung hafen <-> vaelen (0207, ruhig: Händler, keine Brocken), Schnellsprung hafen -> b7 über splitter (nur Zwischenhalt) und zurück: erkundete Hexe, bekannte Bojen
    reise: { feindChance: 0, neutralChance: 0, neutralPlus: 0, neutralMax: 0 },   // kein Abfangen im Schnellsprung: Fliegen ist gegnerfrei
    // TRA-03 P1: feste Brocken im Hafen (Szene 2000 x 1400, Station (520,700), Liegeplatz (700,700), Ankunft (1650,860), Sprungpunkte Kesh (1000,180), Splittergürtel (1844,213), Vaelen (1000,1220), Ring 250).
    // Slalom: fünf Tore (je zwei Brocken senkrecht zur Flugrichtung) von Ost nach West, das Ende (x 1220) liegt über 600 px von der Station und blickt zum Liegeplatz. Ausweichen: ein Übungsbrocken 380 px hinter der Startlinie.
    brocken: { hafen: {
      slalom: { start: { x: 1880, y: 620 }, tore: [['s1', 's2'], ['s3', 's4'], ['s5', 's6'], ['s7', 's8'], ['s9', 's10']], brocken: [
          { id: "s1", x: 1725, y: 482, r: 28 },
          { id: "s2", x: 1725, y: 762, r: 32 },
          { id: "s3", x: 1575, y: 516, r: 34 },
          { id: "s4", x: 1575, y: 796, r: 26 },
          { id: "s5", x: 1425, y: 440, r: 30 },
          { id: "s6", x: 1425, y: 720, r: 30 },
          { id: "s7", x: 1275, y: 524, r: 26 },
          { id: "s8", x: 1275, y: 804, r: 34 },
          { id: "s9", x: 1125, y: 438, r: 32 },
          { id: "s10", x: 1125, y: 718, r: 28 } ] },
      ausweichen: { start: { x: 1100, y: 700 }, uebung: 'u1', brocken: [{ id: 'u1', x: 1480, y: 700, r: 40, b: [1571, 40, 170, 0, 600] }] },
    } },
    brockenSchaden: 'schild',   // ein Brocken kostet nur Schild (Rückstoß bleibt), keine Hülle, kein Systemschaden
    punkte: { hafen: { stopp: { x: 1150, y: 860 }, slalom: { x: 1880, y: 620 }, ausweichen: { x: 1100, y: 700 } } },
    odaKommentareAus: true },   // das Buch erklärt selbst: keine allgemeinen ODA-Kommentare
  training_captain: { buch: 'tra_captain', buchSprache: 'tra_captain_sprache', ort: 'hafen', angedockt: true, consoleHelpAus: true, sprachwahl: true, abzeichen: 'captain',
    bots: ['navigation', 'ops', 'technik'], konsole: 'captain', halter: ['feuersperre', 'uebungsziele', 'reiseruhe', 'sicherheitsstopp', 'reparaturnachlegen'],
    // Saumraum: hafen (0206) -> splitter (0306) -> b7 (0406), wrack (0405), vaelen (0207): Schnellsprung braucht erkundete Hexe und bekannte Bojen (E0 F4)
    vorerkunden: { hexe: ['0206', '0306', '0406', '0405', '0207'], kanten: ['0206-0306', '0306-0406', '0306-0405', '0405-0406', '0206-0207'] } },
};
// Abzeichen: Name für die ODA-Zeile; Varianten (nur Captain: Tafel/Tasten oder Sprache) mit Anhang. Ohne Wirkung im Spiel, der Client merkt sie sich.
const ABZEICHEN = {
  fliegen: { name: 'Fliegen' },
  captain: { name: 'Captain', varianten: { tafel: 'Befehlstafel', sprache: 'mit Sprache' } },
};
const KINDS = Object.keys(TRAININGSMODI);

const Protocol = require('../../shared/protocol.js');
function arena() { return require('./arena.js'); }   // lazy: arena.js bindet dieses Modul beim Start ein
function istTraining(kind) { return typeof kind === 'string' && Object.prototype.hasOwnProperty.call(TRAININGSMODI, kind); }
function hatSprachwahl(kind) { return istTraining(kind) && TRAININGSMODI[kind].sprachwahl === true; }
function stand(game) { return game && game.arena && game.arena.training || null; }
function laeuft(game) { return !!(game && game.arena && istTraining(game.arena.kind) && game.arena.training); }
function def(game) { const T = stand(game); return T ? TRAININGSMODI[T.modus] : null; }
// Buch der laufenden Partie: die Sprachvariante, wenn der Modus eines hat und trainingSprache gewählt war, sonst das Standardbuch
function buchFuer(game) { const d = def(game); return game.arena.training.sprache && d.buchSprache ? d.buchSprache : d.buch; }
function consoleHelpAus(game) { const d = def(game); return !!(d && d.consoleHelpAus); }
function odaKommentareAus(game) { const d = def(game); return !!(d && d.odaKommentareAus); }   // TRA-03 P1 (mission.js onEvent)
function brockenSchaden(game) { const d = def(game); return d && d.brockenSchaden || null; }   // TRA-03 P1 (space.js Brocken-Callback)

// ---------- TRA-03 P1: feste Brockensätze ----------
const SATZ_KEINE = 'keine';
const BROCKEN_MARGE = 40;   // px: ein Satz wird erst gesetzt, wenn kein Brocken (bei Bahn: seine Strecke) näher als r + Schiffsradius + Marge am Schiff liegt
function satzName(game) { const T = stand(game); return T && T.brockenSatz || SATZ_KEINE; }
function idSeed(id) { let h = 7; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 100000; return h; }
function brockenKopie(liste) { return liste.map((a) => { const k = { id: a.id, x: a.x, y: a.y, r: a.r, seed: idSeed(a.id) }; if (a.b) k.b = a.b.slice(); return k; }); }
// Satzname aller Modi und Orte der Tabelle (Prüfung der Buchparameter, training_brocken)
function satzNamen() {
  const out = new Set([SATZ_KEINE]);
  for (const d of Object.values(TRAININGSMODI)) for (const o of Object.values(d.brocken || {})) for (const k of Object.keys(o)) out.add(k);
  return [...out];
}
function satzDaten(game, satz) {
  const d = def(game); const o = d && d.brocken && d.brocken[game.ship.scene];
  const name = satz || satzName(game); const s = o && o[name];
  return s ? Object.assign({ ort: game.ship.scene, name }, s) : null;
}
// Hook von space.enterScene: Liste (Kopie) des aktuellen Satzes für Orte mit Tabelleneintrag ('keine' = leer), sonst null
function brockenFuerSzene(game, loc) {
  if (!laeuft(game)) return null;
  const o = def(game).brocken && def(game).brocken[loc.id];
  if (!o) return null;
  stand(game).brockenOffen = false;   // die Szene entsteht neu: der gewählte Satz steht jetzt vollständig
  const s = o[satzName(game)];
  return s ? brockenKopie(s.brocken) : [];
}
function imWeg(game, a) {
  const Drift = require('../../shared/drift.js'); const ship = game.ship;
  const min = a.r + game.C.flight.radius + BROCKEN_MARGE;
  return (a.b ? Drift.punktStrecke(ship.x, ship.y, Drift.strecke(a)) : Math.hypot(ship.x - a.x, ship.y - a.y)) < min;
}
// Satz am Ort des Schiffs setzen, sobald das Schiff keinem seiner Brocken im Weg liegt (sonst bleibt brockenOffen gesetzt, update versucht es jeden Tick wieder)
function brockenAnwenden(game) {
  const T = stand(game); if (!T || !T.brockenOffen) return false;
  const d = def(game); const o = d.brocken && d.brocken[game.ship.scene];
  if (!o) { T.brockenOffen = false; return false; }   // Ort ohne Tabelleneintrag: der Satz gilt ab dem nächsten Betreten
  const s = o[satzName(game)]; const roh = s ? s.brocken : [];
  if (roh.some((a) => imWeg(game, a))) return false;
  game.space.asteroids = brockenKopie(roh); game.asteroidsDirty = true;
  game.ship.asteroidImmune = {};
  T.brockenOffen = false;
  return true;
}
function schildeFuellen(game) {
  const ship = game.ship;
  ship.shields.current = ship.shields.alloc.slice();
  require('../../shared/schilde.js').pause.loeschen(ship.shields);
}
// Buchaktion training_brocken: Satz merken, setzen, Schilde voll, Erkennung der Sätze vergessen. Idempotent
function brockenSetzen(game, satz) {
  const T = stand(game); if (!T) return false;
  T.brockenSatz = satz; T.brockenOffen = true;
  Erkennung.saetzeVergessen(game);
  schildeFuellen(game);
  brockenAnwenden(game);
  return true;
}
// Der bewegte Übungsbrocken id steht nach eta s in (x, y) (Punkt der Bahn, der der Zielstelle am nächsten liegt, innerhalb 90 % der Amplitude); er kommt dort in +Bahnrichtung an, bei richtung -1 in der Gegenrichtung
function uebungAusloesen(game, id, x, y, eta, richtung) {
  const list = game.space.asteroids; const a = list.find((o) => o.id === id);
  if (!a || !a.b) return false;
  const b = a.b; const dir = b[0] / 1000; const amp = Math.max(1, b[2]); const w = b[1] / amp;
  const sig = Math.max(-0.9 * amp, Math.min(0.9 * amp, (x - a.x) * Math.cos(dir) + (y - a.y) * Math.sin(dir)));
  let arg = Math.asin(sig / amp); if (richtung < 0) arg = Math.PI - arg;
  let ph = arg - w * (game.time + eta);
  ph = ((ph + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  game.space.asteroids = list.map((o) => (o === a ? Object.assign({}, o, { b: [b[0], b[1], b[2], Math.round(ph * 1000), b[4]] }) : o));   // neue Liste: Drift.jetzt merkt sich je Liste
  game.asteroidsDirty = true;
  return true;
}
// Prüfung training_route: Schnellsprung-Route zum Ort ziel steht (selectDest legt game.reisePlan { ziel, hops } an)
function routeSteht(game, ziel) { const p = game.reisePlan; return !!(p && p.ziel === ziel && Array.isArray(p.hops) && p.hops.length > 0); }

// Der Ausgangszustand der Szene, eine Funktion für Start und Neustart (wiederholbar)
function ausgangszustand(game) {
  const A = arena();
  const interior = require('./interior.js');
  const space = require('./space.js');
  const Locations = require('../../shared/locations.js');
  const d = def(game);
  for (const p of game.players) {
    if (p.downed) interior.revivePlayer(game, p);
    p.hp = game.C.player.hp;
    if (p.zone === 'away') interior.placeOnShipPad(game, p);
  }
  const loc = Locations.get(d.ort) ? d.ort : 'hafen';
  const ex = game.explore;   // Ort still bekannt/besucht (keine Erstbesuch-Ansage, keine Marken)
  if (!ex.known.has(loc)) { ex.known.add(loc); ex.version++; }
  if (!ex.visited.has(loc)) { ex.visited.add(loc); ex.version++; }
  space.enterScene(game, loc, { docked: d.angedockt === true });
  vorerkundenAnwenden(game);
  A.repairShip(game);
  A.placeOnBridge(game);
  if (d.konsole) Captain().konsoleBesetzen(game, d.konsole);   // TRA-01 E: Mensch an die Konsole (Captain), nach placeOnBridge
}

// TRA-01 E: Aufruf am Anfang von startGame (Lobby-Phase, vor Loadout.slotzahlFestsetzen): Trainingsmodi mit Tabellenfeld bots bekommen ihre Bots; nur danach lässt botHinzufuegen die Phase 'play' nicht ab
function botsVorStart(game) {
  const kind = game.lobbyOpts && game.lobbyOpts.startMission;
  if (!istTraining(kind) || game.lobbyOpts.world) return true;   // ein gewählter Weltstand setzt die Partie fort (startGame), kein Trainingsstart
  if (Crew.menschen(game) > 1) { game.refuseStart('Training ist ein Ein-Spieler-Modus: Mit mehreren Spielern startet es nicht.'); return false; }
  require('../bots/spieler.js').alleBotsRaeumen(game);
  if (TRAININGSMODI[kind].bots) Captain().botsAnlegen(game, TRAININGSMODI[kind].bots);
  return true;
}
const EINSPIELER_HINWEIS_S = 6;   // TRA-04 B O2: der Hinweis steht im Hauptmenü (Hud.drawNotices achtet auf dur) länger als die üblichen 3 s: er erklärt, warum nichts passiert
// TRA-02: Direktstart aus der Trainings-Unterseite (Nachricht trainingStart): Modus und Sprachwahl setzen, den Menschen bereit melden, der normale Lobbystart (checkLobbyStart -> startGame -> botsVorStart) läuft sofort.
// Nur in der Lobby-Phase und nur für Trainingsmodi; mehrere Menschen im Raum: Start abgelehnt (Hinweis nur an den Absender, Bereitschaft und Raum unverändert). Rückgabe: true, wenn der Start angestoßen wurde
function direktStart(game, p, msg) {
  const kind = msg && msg.startMission;
  if (game.phase !== 'lobby' || !istTraining(kind)) return false;
  if (Crew.menschen(game) > 1) { game.notice(p, 'Training ist ein Ein-Spieler-Modus: Mit mehreren Spielern startet es nicht.', EINSPIELER_HINWEIS_S); game.log(`${p.name}: Training-Direktstart abgelehnt (mehrere Menschen im Raum).`); return false; }   // TRA-02: nur dem Absender, Bereitschaft der anderen bleibt
  const o = game.lobbyOpts;
  o.startMission = kind; o.world = null; o.liveSpielleiter = false;
  o.trainingSprache = hatSprachwahl(kind) && msg.trainingSprache === true;
  game.log(`${p.name}: Training ${kind === 'training_captain' ? 'Captain' : 'Fliegen'} startet direkt${o.trainingSprache ? ' (mit Sprache)' : ''}.`);
  p.ready = true; game.checkLobbyStart();
  return true;
}
// TRA-04 B O7: Debug-Befehl "flag <name> <wert>" (Handtests, z. B. "flag trainingFertig true"): setzt ein Missionsflag der laufenden Partie. Werte: true/false, Zahl, sonst Text (Rest der Zeile).
// game.js ruft das nur hinter dem Debug-Schalter und nicht in der Lobby-Phase auf (onDebug). Rückgabe: Fehlertext | null; bei Erfolg geht ein Hinweis an den Absender
function debugFlagSetzen(game, p, args) {
  const a = Array.isArray(args) ? args.map(String) : [];
  const name = a[0] || '';
  if (!/^[A-Za-z][A-Za-z0-9_.:]*$/.test(name) || a.length < 2 || name in Object.prototype) return 'flag <name> <wert>: Name und Wert nötig (Wert true, false, Zahl oder Text).';
  const roh = a.slice(1).join(' ');
  const wert = roh === 'true' ? true : roh === 'false' ? false : /^-?\d+(\.\d+)?$/.test(roh) ? Number(roh) : roh;
  game.mission.flags[name] = wert;
  game.notice(p, 'Flag ' + name + ' = ' + JSON.stringify(wert));
  return null;
}
// Weg in die Lobby: nur Trainings-Bots (Markierung trainingBot) gehen; ohne solche Bots wird training-captain.js nicht geladen
function botsNachTrainingRaeumen(game) {
  return game.players.some((p) => p.trainingBot) ? Captain().botsNachTrainingRaeumen(game) : 0;
}

// Start-Setup aus der Tabelle (TRA-01 D): Hexe/Bojen still als erkundet vormerken, damit der Schnellsprung eine Route findet (explore.vorerkunden, SUND-01 E)
function vorerkundenAnwenden(game) {
  const d = def(game); const v = d && d.vorerkunden;
  if (v) game.explore.vorerkunden(v.hexe, v.kanten);
}
// Überlagerung von C.reise für diese Partie (Reise.reset leert sie beim Verlassen)
function reiseWerteSetzen(game) {
  const d = def(game);
  game.reiseWerte = d && d.reise ? Object.assign({}, d.reise) : null;
}
// Der Modus setzt das Sprungziel (Buch-Aktion training_sprungziel). Der Mensch am Steuer wählt nie selbst; der Wechsel des Ziels zählt nicht als sprungziel_gewaehlt.
// Rückgabe: Fehlertext von selectDest | null
function sprungzielSetzen(game, ort) {
  const err = require('./space.js').selectDest(game, ort);
  if (err) { game.countError('training', new Error('Sprungziel ' + ort + ': ' + err)); return err; }
  const T = stand(game);
  if (T && T.erk) T.erk.dest = game.ship.jump.dest || null;   // Ausgangslage nachziehen: das Pollen sieht keine Zielwahl
  return null;
}

function buchStarten(game) {
  const m = game.mission; const d = def(game);
  const buch = buchFuer(game);
  if (d.startSchritt) m.startMissionAb(buch, d.startSchritt);   // optional: mitten im Buch beginnen (wie UEB-01)
  else m.startMission(buch);
  if (m.activeId !== buch) { game.countError('training', new Error('Buch ' + buch + ' startet nicht')); return false; }
  return true;
}

// TRA-04 A: Training mit Sprache sagt beim Start, wenn die Sprache nicht geht (STT_URL fehlt oder Dienst nicht erreichbar), statt erst im Spiel stumm zu scheitern.
// Asynchron und ohne den Start zu verzögern; das Training läuft mit dem Sprachbuch weiter (Textzeile #). Die Meldung geht nur an die Menschen der Partie, und nur wenn es noch
// dieselbe Trainingspartie ist (kein Neuaufbau der Arena in der Zwischenzeit). Env kommt aus game.env, opt = { env, fetch } nur für Tests. Rückgabe: Promise (nie abgelehnt) mit dem Ergebnis von sttBereit
const SPRACHE_MELDUNG = {
  fehlt: 'Sprache ist auf diesem Server nicht eingerichtet (STT_URL fehlt). Befehle per Textzeile #.',
};
// Adresse (Host:Port) aus STT_URL für die Meldung; bei unlesbarer URL leer
function sttAdresse(env) {
  try { return new URL(String((env || {}).STT_URL || '').trim()).host; } catch (e) { return ''; }
}
function spracheMeldungText(grund, env) {
  if (grund !== 'unerreichbar') return SPRACHE_MELDUNG[grund];
  const a = sttAdresse(env);
  return 'Sprachdienst nicht erreichbar (' + (a ? a + ', ' : '') + 'Tunnel zu Sleipnir?). Befehle per Textzeile #.';
}
const SPRACHE_MELDUNG_SEKUNDEN = 12;
function spracheVorStartPruefen(game, opt) {
  const T = stand(game), o = opt || {};
  if (!(T && T.sprache)) return Promise.resolve(null);
  const env = o.env || game.env;
  return require('../stt.js').sttBereit(env, o.fetch).then((r) => {
    if (r.ok || stand(game) !== T) return r;
    const text = spracheMeldungText(r.grund, env);
    for (const p of game.players) if (!p.bot) game.notice(p, text, SPRACHE_MELDUNG_SEKUNDEN);
    game.log('Training mit Sprache: ' + text);
    return r;
  }).catch(() => null);
}

function start(game, kind) {
  const d = TRAININGSMODI[kind];
  const sprache = !!(d.sprachwahl && game.lobbyOpts && game.lobbyOpts.trainingSprache === true);
  game.arena = { kind, training: { modus: kind, sprache, start: game.time, versuch: 1, verlustAb: null, gemeldet: false, erfolgAb: null, abzeichenVersuch: 0, brockenSatz: SATZ_KEINE, brockenOffen: false } };
  reiseWerteSetzen(game);
  ausgangszustand(game);
  Erkennung.zuruecksetzen(game);   // nach dem Ausgangszustand: was beim Herrichten der Szene geschah, zählt nicht
  buchStarten(game);
  if (d.bots) Captain().ansagenStummschalten(game);   // TRA-01 E: nach dem Start des Buchs (Schrittnamen), Schlüssel gelten für die Partie
  game.log('Training gestartet: ' + kind + (sprache ? ' (mit Sprache)' : '') + '.');
  if (sprache) spracheVorStartPruefen(game);   // TRA-04 A: Probe läuft nebenher
}

// Alle Flags, die das Buch unter erwartet deklariert, auf ihren Standard (applyExpected setzt nur fehlende Flags): ein zweiter Versuch beginnt mit leerer Checkliste
function buchflagsZuruecksetzen(game) {
  const buch = game.mission.loadDef(buchFuer(game));
  for (const [k, v] of Object.entries((buch && buch.erwartet) || {})) game.mission.flags[k] = v;
}

function neustart(game) {
  const T = stand(game);
  T.brockenSatz = SATZ_KEINE; T.brockenOffen = false;   // TRA-03 P1: vor enterScene (ausgangszustand): die Szene beginnt ohne Brocken
  if (def(game).bots) Captain().neuAufsetzen(game);   // TRA-01 E: Übungsziele weg, Absicht der Bots zurück (die Bots bleiben)
  ausgangszustand(game);
  T.versuch++; T.verlustAb = null; T.gemeldet = false; T.erfolgAb = null;
  buchflagsZuruecksetzen(game);   // enthält FERTIG_FLAG
  Erkennung.zuruecksetzen(game);
  buchStarten(game);
  game.log('Training ' + T.modus + ': Neustart (Versuch ' + T.versuch + ').');
}

// Abzeichen für das geschaffte Training: Broadcast + ODA-Zeile, einmal je Versuch (auch bei direktem Aufruf). Rückgabe: wurde gesendet?
function abzeichenVergeben(game, id) {
  const T = stand(game); const a = ABZEICHEN[id];
  if (!T || !a || T.abzeichenVersuch === T.versuch) return false;
  T.abzeichenVersuch = T.versuch;
  const variante = a.varianten ? (T.sprache ? 'sprache' : 'tafel') : null;
  game.emit(Protocol.EVT_ABZEICHEN, variante ? { id, variante } : { id });
  game.oda('Abzeichen erreicht: ' + a.name + (variante ? ' (' + a.varianten[variante] + ')' : '') + '.', null);
  return true;
}

// TRA-01 E: benannte Buchaktion (Baustein training_aktion) aus training-captain.js; kennt der Modus sie nicht, ist es ein Fehler des Buchs
function aktion(game, name) {
  const fn = Captain().AKTIONEN[name];
  if (!fn) { game.countError('training', new Error('Unbekannte Trainingsaktion ' + name)); return false; }
  fn(game); return true;
}

function szeneDurch(game) {
  const T = stand(game);
  if (T.gemeldet) return;
  T.gemeldet = true; T.erfolgAb = game.time;
  game.oda('Training geschafft. In ' + NEUSTART_NACH_ERFOLG + ' s geht es von vorn los; Esc → „Partie beenden“ führt zurück ins Trainingsmenü.', null);
  abzeichenVergeben(game, def(game).abzeichen);
}

// Erkennung nie den Tick abbrechen lassen
function erkennen(game) { try { Erkennung.update(game); } catch (e) { game.countError('training-erkennung', e); } }
function ereignis(game, name, data) { if (laeuft(game)) Erkennung.ereignis(game, name, data); }

// TRA-01 E: die Wächter des Modus (Tabellenfeld halter), nie den Tick abbrechen lassen
function halten(game, d) {
  if (!d.halter) return;
  for (const name of d.halter) { try { Captain().HALTER[name](game); } catch (e) { game.countError('training-halter', e); } }
}

function update(game) {
  const T = stand(game);
  if (!T || game.phase !== 'play') return;
  if (T.brockenOffen) brockenAnwenden(game);   // TRA-03 P1: gewählter Satz wartet, bis das Schiff nicht im Weg liegt
  const m = game.mission; const d = TRAININGSMODI[T.modus]; const buch = buchFuer(game);
  const ms = m.missions[buch];
  if (ms && ms.state === 'done') {
    if (ms.ausgang === 'verloren') {
      if (T.verlustAb == null) T.verlustAb = game.time;
      const obenAlle = game.players.every((p) => p.zone !== 'away' && !p.downed);
      if (obenAlle || game.time - T.verlustAb >= NEUSTART_MAX_WARTEN) neustart(game);
    } else {
      szeneDurch(game);
      if (game.time - T.erfolgAb >= NEUSTART_NACH_ERFOLG) neustart(game);
    }
    return;
  }
  if (m.activeId === buch) { erkennen(game); halten(game, d); }
  if (m.activeId === buch && m.flags[FERTIG_FLAG] === true) { m.completeMission('erfolg'); szeneDurch(game); }
}

module.exports = { TRAININGSMODI, ABZEICHEN, NEUSTART_NACH_ERFOLG, KINDS, istTraining, hatSprachwahl, laeuft, consoleHelpAus, odaKommentareAus, brockenFuerSzene, brockenSchaden, brockenSetzen, satzDaten, satzNamen, routeSteht, uebungAusloesen, buchFuer, botsVorStart, direktStart, debugFlagSetzen, botsNachTrainingRaeumen, buchflagsZuruecksetzen, spracheVorStartPruefen, start, update, ereignis, neustart, abzeichenVergeben, aktion, vorerkundenAnwenden, reiseWerteSetzen, sprungzielSetzen };
