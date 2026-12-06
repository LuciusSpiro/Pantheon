'use strict';
// TRA-01 B2: Erkennung der Trainingsziele. Pro Tick (training.update) pollt dieses Modul den Spielzustand, dazu nimmt es drei Ereignisse
// (allstopp, ausweichen, botBefehl) und consoleEnter aus mission.js (onEvent -> Training.ereignis) entgegen. Jedes Ziel gilt DAUERHAFT, sobald es
// einmal erreicht ist (bis Neustart der Szene): game.arena.training.erreicht ist ein Set benannter Ziel-Ids. Für jedes neu erreichte Ziel
//   1. missionEvent('trainingZiel', { id })        (Telemetrie, Handler on.trainingZiel eines Buchs; mission.events ist je Schritt flüchtig, nicht dafür gedacht)
//   2. Buchflag ziel_<id>  (id mit [^a-z0-9_] -> '_': 'bot_befehl:ops.scan' -> ziel_bot_befehl_ops_scan); im Buch unter "erwartet" deklarieren
// Ein Regiebuch prüft ein Ziel mit der Prüfung (intern, nur Bücher mit kopf.art "intern"):
//   { "check": { "name": "training_ziel", "id": "tempo_hoch" } }      z. B. in objectives[].done oder steps[].next
// Menschen zählen, Bots nie: Flugziele nur, solange ein Mensch die Station Navigation (helm) aktiv hat und kein Bot an der Navigation sitzt;
// Captain-Ziele nur mit einem Menschen an der Captain-Station. Bots lösen keine Ziele aus (ihre Befehle sind botBefehl, vom Menschen gegeben).
// Zählstelle: crew.js (verbundene/istBot), Station: station.js (stationOf). Bewusst kein Darstellungswissen hier.
//
//   Ziel-Id                         erreicht, wenn
//   tempo_hoch                      ship.helm.stage steigt (Temporegler hoch; auch das erste W am Steg, das ablegt), Szene unverändert, nicht durch Andocken
//   tempo_runter                    ship.helm.stage sinkt, ohne dass Allstopp aktiv ist (X zählt nur als allstopp)
//   ruder                           |ship.helm.turn| >= RUDER_MIN (nicht angedockt)
//   ruder_backbord / _steuerbord    dasselbe mit Vorzeichen (turn < 0 Backbord, > 0 Steuerbord)
//   in_fahrt                        ship.speed >= FAHRT_MIN (nicht angedockt)
//   gestoppt                        in_fahrt war erreicht und ship.speed <= STEHT_MAX (nicht angedockt)
//   allstopp                        Ereignis allstopp { p } von einem Menschen (Annahme von helm.stop, game.js)
//   ausweichen                      Ereignis ausweichen { p, richtung } von einem Menschen
//   ausweichen_links / _rechts      dasselbe nach Richtung
//   sprungziel_gewaehlt             ship.jump.dest ändert sich auf ein Ziel, vom Menschen an der Captain-Station gewählt
//                                   (die Sprungpunkt-Automatik, ship._jumpAuto, und Ziele, die der Modus setzt, zählen nicht)
//   sprungpunkt                     mit gewähltem Ziel im Anflug-Radius des Sprungpunkts (sprung.amSprungpunkt, nicht angedockt)
//   andocken                        ship.docked wechselt false -> true
//   ablegen                         ship.docked wechselt true -> false
//   marker                          ship.markers.captain wird gesetzt (null -> Marke), Mensch an der Captain-Station
//   konsole:<kind>                  Ereignis consoleEnter: ein Mensch betritt die Konsole <kind> (helm, captain, weapons, technik …)
//   tab_wechsel                     ein Mensch schaltet per Tab die aktive Station (station.js, p.station)
//   tab:<kind>                      dasselbe, gelandet auf Station <kind>
//   bot_befehl                      Ereignis botBefehl: irgendein Bot-Befehl wurde angenommen (ok-Pfad von annahme.js)
//   bot_befehl:<befehl>             … dieser Befehl (z. B. bot_befehl:ops.scan, KATALOG von annahme.js)
//   bot_befehl:<befehl>:<quelle>    … dieser Befehl über diese Quelle (menu | taste | text | sprache)
//   bot_quelle:<quelle>             irgendein Befehl über diese Quelle
// TRA-01 E (Captain-Training), eigene Ziele:
//   bot_name / bot_name:<quelle>    ein Befehl an einen Bot mit Namen (an = botId b0..b3 statt Rolle: "Livia, …"), nach Quelle
//   ziel_angewaehlt:<kennung>[:<quelle>]  ops.ziel hat das Übungsziel <kennung> (a | b, game.arena.training.uebung, training-captain.js) angewählt: objekt:<id>, markiert (Captain-Anzeigeziel) oder naechstes; mit Quelle
//   bot_gespraech                   ein Mensch hat ein Gespräch mit einem Bot begonnen (Ö/Ä, Nachricht bot.gespraech; auch wenn der Dienst nicht erreichbar ist: der Versuch zählt)
//   abschuss                        ein Übungsziel (tag training) wurde zerstört (Ereignis enemyKilled)
//   marke_erreicht                  nach bot_befehl:nav.kurs: das Schiff ist nach dem Befehl so weit gefahren, wie die Marke vom Start entfernt war (kursStrecke: bis zum Anflug-Radius, höchstens KURS_MIN_STRECKE) und (nicht angedockt) höchstens ANFLUG_R px von der Captain-Marke entfernt; nimmt bot_befehl:nav.stopp von vorher zurück
//   repariert[:<quelle>]            ein mit tech.reparieren befohlenes, beschädigtes System ist wieder heil (Befehl: nur der ok-Pfad, args.system; Eigenreparatur ohne Befehl zählt nicht); mit Quelle des Befehls
//   sprung                          normaler Sprung (jumped ohne laufende Reise) – wer ihn befohlen hat, sagt bot_befehl:nav.sprung
//   schnellsprung                   Reise (game.reise) mit mindestens SCHNELL_MIN_HOPS Hops ist ohne Abbruch am letzten Hop angekommen
// TRA-03 P1 (Fliegen-Lektionen, feste Brockensätze aus training.js, Tabellenfeld brocken; nur ein Mensch am Steuer zählt, rein geometrisch):
//   slalom                          alle Tore des Satzes slalom sind in Reihenfolge durchflogen
//   slalom_tor:<n>                  das n-te Tor (1-basiert) ist durchflogen, nur in Reihenfolge: ein Tor ist die Strecke zwischen den Mittelpunkten seiner zwei Brocken, durchflogen = die Bahn des Schiffs
//                                   kreuzt die Strecke (je Richtung). Wer ein Tor auslässt, dem zählen die Folgetore erst, wenn das ausgelassene durchflogen ist (kein Rückwirken)
//   ausgewichen                     Satz ausweichen: Der Übungsbrocken (uebung) wird nach dem Auslöser mit Mindestabstand r + 36 passiert, ohne Ereignis asteroid seit dem Auslöser, mit Ereignis ausweichen
//                                   (Rolle eines Menschen) zwischen Auslöser und Passage. Auslöser: das Schiff überfliegt die Startlinie (Senkrechte zur Achse start -> Brocken durch start) von hinten, in Fahrt (FAHRT_MIN)
//                                   und höchstens AUSWEICH_QUER px neben der Achse; der Brocken pendelt auf der Achse und wird beim Auslösen nie verändert (kein Positionssprung)
//   vorbeigeflogen                  dieselbe Passage ohne (zählende) Rolle und ohne Treffer (Ruder allein)
//   brocken_treffer                 Ereignis asteroid, während ein Mensch fliegt (der Hinweis nach einem Treffer; Tabelle brockenSchaden hält den Treffer harmlos)
//   ausweich_fehl                   JEDER nicht gelungene Versuch (zusätzlich zu brocken_treffer / vorbeigeflogen): Treffer, Vorbeiflug nur mit Ruder, zu nah (unter r + 36) ohne Ereignis asteroid, Zeitüberschreitung (AUSWEICH_MAX_S), Umweg mit Rolle
//   ausgewichen zählt nur bei Abstand der größten Annäherung zwischen r + 36 und r + 36 + AUSWEICH_UMWEG_MAX + Querlage beim Auslösen UND einer Rolle, als der Brocken höchstens ROLLE_NAH px entfernt und vor dem Schiff lag
//   Der Ausweichversuch schärft sich selbst wieder: nach Treffer, Vorbeiflug oder Zeitüberschreitung, sobald die Rollen-Abklingzeit (ship.dodgeCd) vorbei ist und das Schiff hinter der Startlinie
//   oder hinter dem Brocken liegt. Die Buchaktion training_brocken (Satzwechsel) vergisst alle diese Ziele (saetzeVergessen).
// vergessen(game, praefix) nimmt Ziele wieder zurück (Buchaktion training_vergessen): ein Schritt kann damit eine frische Handlung verlangen (z. B. Feuer halt NACH Feuer frei).
const Crew = require('./crew.js');

const RUDER_MIN = 0.5;       // |helm.turn| (Eingabe -1..1), ab dem „Ruder gelegt“ gilt
const FAHRT_MIN = 20;        // px/s: darüber ist das Schiff in Fahrt (Stufe VOLL der Lerche 130 px/s)
const STEHT_MAX = 2;         // px/s: darunter steht es
const KURS_MIN_STRECKE = 150;   // px: Obergrenze der Strecke, die das Schiff nach dem Kursbefehl gefahren sein muss, bevor „Marke erreicht“ gilt (eine Marke weit weg soll wirklich angeflogen werden); liegt die Marke näher, genügt die Strecke bis zum Anflug-Radius (kursStrecke), sonst Sackgasse
const ANFLUG_R = 220;        // px: nav.kurs auf die Captain-Marke gilt als angekommen (der Bot hält ab 200 px, navziel.js ankunft: Objekt 200)
const SCHNELL_MIN_HOPS = 2;  // ein Schnellsprung über einen einzelnen Hop ist ein normaler Sprung
const AUSWEICH_QUER = 150;   // px: höchstens so weit neben der Achse start -> Übungsbrocken löst die Startlinie aus
const AUSWEICH_UMWEG_MAX = 120;   // px über r + Schiffsradius + Querlage beim Auslösen: weiter weg war kein Ausweichen, sondern ein Umweg (Rolle zählt dann nicht). Die Querlage zählt mit, weil die Rolle selbst ~147 px versetzt: wer 60 px neben der Achse anfliegt und vom Brocken weg rollt, landet bei ~210 px (Nachreview TRA-03)
const ROLLE_NAH = 450;       // px: die Rolle zählt als Ausweichen nur, wenn der Brocken dabei höchstens so weit und vor dem Schiff liegt (Sicht des Hauptschirms 417 px)
const AUSWEICH_MAX_S = 40;   // s: nach dem Auslöser ohne Passage gilt der Versuch als abgelaufen
const SCHIFF_R = 36;         // px: Schiffsradius (C.flight.radius)
const BOT_ID = /^b[0-3]$/;
const FLAG_PRAEFIX = 'ziel_';

const FESTE_ZIELE = ['tempo_hoch', 'tempo_runter', 'ruder', 'ruder_backbord', 'ruder_steuerbord', 'in_fahrt', 'gestoppt', 'allstopp', 'ausweichen',
  'ausweichen_links', 'ausweichen_rechts', 'sprungziel_gewaehlt', 'sprungpunkt', 'andocken', 'ablegen', 'marker', 'tab_wechsel', 'bot_befehl',
  'bot_name', 'bot_gespraech', 'abschuss', 'marke_erreicht', 'repariert', 'sprung', 'schnellsprung', 'slalom', 'ausgewichen', 'vorbeigeflogen', 'brocken_treffer', 'ausweich_fehl'];
const QUELLEN = ['menu', 'taste', 'text', 'sprache'];

const lazy = (p) => { let m = null; return () => m || (m = require(p)); };
const Station = lazy('./station.js');
const Sprung = lazy('./sprung.js');
const Annahme = lazy('../bots/annahme.js');
const Protocol = lazy('../../shared/protocol.js');
const Sektoren = lazy('../../shared/sektoren.js');
const CaptainZiel = lazy('./captainziel.js');
const Training = lazy('./training.js');   // TRA-03 P1: Brockensätze (satzDaten), Phase des Übungsbrockens
const Drift = lazy('../../shared/drift.js');
const { dist } = require('../util.js');

function stand(game) { const T = game && game.arena && game.arena.training; return T && T.erreicht instanceof Set ? T : null; }
function flagName(id) { return FLAG_PRAEFIX + String(id).replace(/[^a-z0-9_]/g, '_'); }

// Ziel-Ids, die ein Buch nennen darf (Prüfer, Tests): feste Liste oder konsole:/tab:<Konsole>, bot_befehl:<Katalogbefehl>[:<Quelle>], bot_quelle:<Quelle>
function istZielId(id) {
  if (typeof id !== 'string') return false;
  if (FESTE_ZIELE.includes(id)) return true;
  const kreis = Protocol().STATION_KREIS; const konsolen = Protocol().CONSOLES;
  let m;
  if ((m = /^slalom_tor:([1-9][0-9]*)$/.exec(id))) return Number(m[1]) <= MAX_TORE;
  if ((m = /^konsole:([a-z]+)$/.exec(id))) return konsolen.includes(m[1]);
  if ((m = /^tab:([a-z]+)$/.exec(id))) return kreis.includes(m[1]);
  if ((m = /^bot_quelle:([a-z]+)$/.exec(id))) return QUELLEN.includes(m[1]);
  if ((m = /^bot_name:([a-z]+)$/.exec(id))) return QUELLEN.includes(m[1]);
  if (/^ziel_angewaehlt:[a-z]+$/.test(id)) return true;
  if ((m = /^(ziel_angewaehlt:[a-z]+|repariert):([a-z]+)$/.exec(id))) return QUELLEN.includes(m[2]);
  if ((m = /^bot_befehl:([a-z]+\.[a-z_]+)(?::([a-z]+))?$/.exec(id))) return Annahme().KATALOG.has(m[1]) && (m[2] == null || QUELLEN.includes(m[2]));
  return false;
}

const MAX_TORE = 9;   // slalom_tor:<n>: Obergrenze der Torzahl eines Satzes (Prüfung der Buchparameter)
function zuruecksetzen(game) {
  const T = game && game.arena && game.arena.training; if (!T) return;
  T.erreicht = new Set(); T.erk = null; T.repariere = []; T.kursFahrt = false; T.kursStart = null; T.slalomNext = 0; T.ausw = null;
  const flags = game.mission && game.mission.flags;
  if (flags) for (const k of Object.keys(flags)) if (k.startsWith(FLAG_PRAEFIX)) delete flags[k];
}
// Ziele mit diesem Präfix zurücknehmen (Menge und Buchflag); die Prüfung training_ziel meldet sie wieder als offen. -> Anzahl
function vergessen(game, praefix) {
  const T = stand(game); if (!T) return 0;
  let n = 0;
  for (const id of [...T.erreicht]) if (id === praefix || id.startsWith(praefix + ':')) { T.erreicht.delete(id); n++; if (game.mission && game.mission.flags) delete game.mission.flags[flagName(id)]; }
  return n;
}
// TRA-03 P1: Ziele und innerer Zustand der Brockensätze zurücknehmen (Buchaktion training_brocken über training.brockenSetzen)
function saetzeVergessen(game) {
  const T = stand(game); if (!T) return 0;
  let n = 0;
  for (const p of ['slalom', 'slalom_tor', 'ausgewichen', 'vorbeigeflogen', 'brocken_treffer', 'ausweich_fehl']) n += vergessen(game, p);
  T.slalomNext = 0; T.ausw = null;
  return n;
}
function erreicht(game, id) { const T = stand(game); return !!T && T.erreicht.has(id); }
function ziele(game) { const T = stand(game); return T ? [...T.erreicht] : []; }

// Neues Ziel setzen (einmal je Versuch): Menge, Flag, Missionsereignis
function markieren(game, id) {
  const T = stand(game);
  if (!T || T.erreicht.has(id)) return false;
  T.erreicht.add(id);
  if (game.mission && game.mission.flags) game.mission.flags[flagName(id)] = true;
  game.missionEvent('trainingZiel', { id });
  return true;
}

// ---------- Wer sitzt wo (nur Menschen zählen) ----------
const menschen = (game) => Crew.verbundene(game).filter((p) => !Crew.istBot(p));
const menschAn = (game, kind) => menschen(game).some((p) => Station().stationOf(p) === kind);
const botAn = (game, kind) => Crew.verbundene(game).some((p) => Crew.istBot(p) && Station().stationOf(p) === kind);
const menschFliegt = (game) => menschAn(game, 'helm') && !botAn(game, 'helm');
const istMensch = (p) => !!p && !Crew.istBot(p);

// ---------- Pollen ----------
// Reise (Schnellsprung): Zahl der Hops, Abbruch und der Ort des letzten Hops (nur lesen: game.reise, reise.js)
function reiseLesen(game) {
  const r = game.reise; if (!r) return null;
  const letzter = r.hops[r.hops.length - 1];
  return { n: r.hops.length, abbruch: r.abbruch === true, ziel: letzter ? Sektoren().ortVonHex(letzter) : null };
}
function lesen(game) {
  const ship = game.ship; const h = ship.helm || {}; const j = ship.jump || {};
  const stationen = {};
  for (const p of menschen(game)) stationen[p.id] = Station().stationOf(p);
  return {
    stage: h.stage, autoStop: h.autoStop === true, turn: Number(h.turn) || 0, speed: Math.abs(Number(ship.speed) || 0),
    dest: j.dest || null, jp: j.jp || null, docked: !!ship.docked, scene: ship.scene,
    marker: !!(ship.markers && ship.markers.captain), stationen,
    fliegt: menschFliegt(game), kapitaen: menschAn(game, 'captain'), auto: game._jumpAuto === true,
    markerPos: ship.markers && ship.markers.captain || null, reise: reiseLesen(game),
    x: Number(ship.x) || 0, y: Number(ship.y) || 0, vx: Number(ship.vx) || 0, vy: Number(ship.vy) || 0, dodgeCd: Number(ship.dodgeCd) || 0,
  };
}

function pruefeTempo(game, s, v) {
  if (!v || !s.fliegt || s.scene !== v.scene || (s.docked && !v.docked)) return;   // Andocken und Szenenwechsel stellen die Stufe selbst auf Stopp
  if (typeof s.stage !== 'number' || typeof v.stage !== 'number') return;
  if (s.stage > v.stage) markieren(game, 'tempo_hoch');
  else if (s.stage < v.stage && !s.autoStop) markieren(game, 'tempo_runter');
}
function pruefeRuder(game, s) {
  if (!s.fliegt || s.docked || Math.abs(s.turn) < RUDER_MIN) return;
  markieren(game, 'ruder');
  markieren(game, s.turn < 0 ? 'ruder_backbord' : 'ruder_steuerbord');
}
function pruefeFahrt(game, s) {
  if (!s.fliegt || s.docked) return;
  if (s.speed >= FAHRT_MIN) markieren(game, 'in_fahrt');
  else if (s.speed <= STEHT_MAX && erreicht(game, 'in_fahrt')) markieren(game, 'gestoppt');
}
function pruefeSprung(game, s, v) {
  if (v && s.dest && s.dest !== v.dest && !s.auto && s.kapitaen) markieren(game, 'sprungziel_gewaehlt');
  if (s.fliegt && !s.docked && s.dest && s.jp && Sprung().amSprungpunkt(game, s.jp)) markieren(game, 'sprungpunkt');
}
function pruefeAndocken(game, s, v) {
  if (!v || !s.fliegt) return;
  if (!v.docked && s.docked) markieren(game, 'andocken');
  else if (v.docked && !s.docked) markieren(game, 'ablegen');
}
function pruefeMarker(game, s, v) {
  if (v && !v.marker && s.marker && s.kapitaen) markieren(game, 'marker');
}
function pruefeTab(game, s, v) {
  if (!v) return;
  for (const pid of Object.keys(s.stationen)) {
    const vor = v.stationen[pid]; const nun = s.stationen[pid];
    if (vor && nun && vor !== nun) { markieren(game, 'tab_wechsel'); markieren(game, 'tab:' + nun); }
  }
}

// TRA-01 E: Anflug an die Captain-Marke nach nav.kurs; Reise (Schnellsprung) angekommen; befohlene Reparatur geheilt
// Die Marke zählt nur, wenn das Schiff nach dem Kursbefehl mindestens KURS_MIN_STRECKE px gefahren ist (kursFahrt) und dann ankommt. Ein Stopp-Befehl VOR der Ankunft zählt nicht für das Ziel "stopp" (vergessen).
// Nötige Fahrstrecke seit dem Kursbefehl: bis zum Anflug-Radius, höchstens KURS_MIN_STRECKE. Der Bot hält ab 200 px an (ANFLUG_R 220), eine Marke unter ~370 px Abstand wäre mit fester Mindeststrecke nie erreichbar (Hard Lock); eine Marke im Radius zählt sofort.
function kursStrecke(start, marker) { return Math.max(0, Math.min(KURS_MIN_STRECKE, dist(start.x, start.y, marker.x, marker.y) - ANFLUG_R)); }
function pruefeAnflug(game, s) {
  const T = stand(game);
  if (!s.markerPos || s.docked || !erreicht(game, 'bot_befehl:nav.kurs')) return;
  if (!T.kursFahrt && T.kursStart && dist(game.ship.x, game.ship.y, T.kursStart.x, T.kursStart.y) >= kursStrecke(T.kursStart, s.markerPos)) T.kursFahrt = true;
  if (!T.kursFahrt || dist(game.ship.x, game.ship.y, s.markerPos.x, s.markerPos.y) > ANFLUG_R) return;
  if (!erreicht(game, 'marke_erreicht')) vergessen(game, 'bot_befehl:nav.stopp');
  markieren(game, 'marke_erreicht');
}
function pruefeReise(game, s, v) {
  if (v && v.reise && !s.reise && v.reise.n >= SCHNELL_MIN_HOPS && !v.reise.abbruch && v.reise.ziel && s.scene === v.reise.ziel) markieren(game, 'schnellsprung');
}
// ---------- TRA-03 P1: Slalom und Ausweichen (Geometrie, keine neuen Zustände im Spiel; Zustand nur im Trainingsstand T.slalomNext, T.ausw) ----------
const brockenVon = (game, id) => (game.space.asteroids || []).find((a) => a.id === id) || null;
// Die Strecke p -> q kreuzt die Strecke a -> b (Kreuzung innerhalb der Lücke)?
function kreuzt(p, q, a, b) {
  const ex = b.x - a.x, ey = b.y - a.y;
  const d1 = ex * (p.y - a.y) - ey * (p.x - a.x); const d2 = ex * (q.y - a.y) - ey * (q.x - a.x);
  if (d1 === d2 || (d1 > 0 && d2 > 0) || (d1 < 0 && d2 < 0)) return false;
  const t = d1 / (d1 - d2);   // Anteil auf p -> q
  const sx = p.x + (q.x - p.x) * t, sy = p.y + (q.y - p.y) * t;
  const u = ((sx - a.x) * ex + (sy - a.y) * ey) / (ex * ex + ey * ey);
  return u >= 0 && u <= 1;
}
function pruefeSlalom(game, s, v) {
  const T = stand(game); const sd = Training().satzDaten(game);   // der Satz der Partie am Ort
  if (!sd || sd.name !== 'slalom' || !sd.tore || !v || !s.fliegt || s.docked || v.docked || v.scene !== s.scene) return;
  const k = T.slalomNext || 0;
  if (k >= sd.tore.length) return;
  const a = brockenVon(game, sd.tore[k][0]); const b = brockenVon(game, sd.tore[k][1]);
  if (!a || !b || !kreuzt(v, s, a, b)) return;
  T.slalomNext = k + 1;
  markieren(game, 'slalom_tor:' + (k + 1));
  if (T.slalomNext >= sd.tore.length) markieren(game, 'slalom');
}
// Lage zur Achse start -> Übungsbrocken: lang = Strecke ab Startlinie in Richtung Brocken, quer = seitlicher Abstand
function ausweichLage(sd, x, y) {
  const u = sd.brocken.find((a) => a.id === sd.uebung);
  const ax = u.x - sd.start.x, ay = u.y - sd.start.y; const l = Math.hypot(ax, ay) || 1;
  const ux = ax / l, uy = ay / l;
  return { u, ux, uy, lang: (x - sd.start.x) * ux + (y - sd.start.y) * uy, quer: -(x - sd.start.x) * uy + (y - sd.start.y) * ux };
}
function ausweichAusloesen(game, sd, s, A) {
  A.z = 'laeuft'; A.t0 = game.time; A.min = Infinity; A.rolle = false; A.quer0 = Math.abs(ausweichLage(sd, s.x, s.y).quer); A.treffer = false; A.n = (A.n || 0) + 1;   // der Brocken wird nie angefasst: seine Lage ist eine stetige Funktion der Spielzeit
}
// Nicht gelungener Versuch (Treffer, Vorbeiflug nur mit Ruder, zu nah ohne Ereignis, Zeitüberschreitung): Ziel ausweich_fehl, Versuch gesperrt bis zum nächsten Anlauf
function ausweichFehl(game, A) { markieren(game, 'ausweich_fehl'); A.z = 'sperre'; }
// Liegt der Übungsbrocken jetzt höchstens ROLLE_NAH px entfernt und vor dem Schiff (Bug des Schiffs, ship.angle)?
function brockenNahVoraus(game, A) {
  const sd = Training().satzDaten(game); const u = sd && sd.uebung && brockenVon(game, sd.uebung); if (!u) return false;
  const now = Drift().jetzt(game.space.asteroids, game.time).find((o) => o.id === u.id) || u; const sh = game.ship;
  const dx = now.x - sh.x, dy = now.y - sh.y;
  return Math.hypot(dx, dy) <= ROLLE_NAH && dx * Math.cos(sh.angle) + dy * Math.sin(sh.angle) > 0;
}
function pruefeAusweichen(game, s, v) {
  const T = stand(game); const sd = Training().satzDaten(game);
  if (!sd || sd.name !== 'ausweichen' || !sd.uebung) { T.ausw = null; return; }
  if (erreicht(game, 'ausgewichen')) return;
  const A = T.ausw || (T.ausw = { z: 'bereit', n: 0 });
  const L = ausweichLage(sd, s.x, s.y); const a = L.u;
  const grenze = a.r + SCHIFF_R;
  if (A.z === 'bereit') {
    if (v && s.fliegt && !s.docked && !v.docked && v.scene === s.scene && A.lang < 0 && L.lang >= 0 && Math.hypot(s.vx, s.vy) >= FAHRT_MIN && Math.abs(L.quer) <= AUSWEICH_QUER) ausweichAusloesen(game, sd, s, A);
  } else if (A.z === 'laeuft') {
    const j = brockenVon(game, a.id); const now = (Drift().jetzt(game.space.asteroids, game.time).find((o) => o.id === a.id)) || j;
    const lang = (s.x - now.x) * L.ux + (s.y - now.y) * L.uy;
    A.min = Math.min(A.min, Math.hypot(s.x - now.x, s.y - now.y));
    if (A.treffer) ausweichFehl(game, A);
    else if (lang > grenze + 8) {   // passiert
      if (A.min >= grenze - 0.01 && A.min <= grenze + AUSWEICH_UMWEG_MAX + (A.quer0 || 0) && A.rolle) { markieren(game, 'ausgewichen'); A.z = 'fertig'; }   // knapp vorbei UND Rolle im richtigen Moment; ein weiter Umweg zählt nur als Vorbeiflug
      else { if (A.min >= grenze - 0.01 && !A.rolle) markieren(game, 'vorbeigeflogen'); ausweichFehl(game, A); }   // vorbeigeflogen nur ohne Rolle (Ruder); Rolle zu früh/zu weit weg: nur ausweich_fehl (Buch: kommentar.knapp)
    } else if (L.lang < -40) A.z = 'bereit';   // zurück hinter die Startlinie: kein Versuch
    else if (game.time - A.t0 > AUSWEICH_MAX_S) ausweichFehl(game, A);
  } else if (A.z === 'sperre') {
    const j = brockenVon(game, a.id);
    const lang = j ? (s.x - j.x) * L.ux + (s.y - j.y) * L.uy : 0;
    if (s.dodgeCd <= 0 && (L.lang < 0 || lang > grenze + 8)) A.z = 'bereit';
  }
  A.lang = L.lang;   // Seite der Startlinie im letzten Tick
}
function pruefeReparatur(game) {
  const T = stand(game); const sys = game.ship.systems || {};
  T.repariere = T.repariere.filter((r) => {
    if (sys[r.system] !== 'ok') return true;
    markieren(game, 'repariert'); if (r.quelle) markieren(game, 'repariert:' + r.quelle);
    return false;
  });
}

// Ein Tick: Zustand lesen, mit dem des letzten Ticks vergleichen. Der erste Tick nach (Neu-)Start ist nur Ausgangslage (v null).
function update(game) {
  const T = stand(game); if (!T) return;
  const v = T.erk; const s = lesen(game); T.erk = s;
  pruefeTempo(game, s, v);
  pruefeRuder(game, s);
  pruefeFahrt(game, s);
  pruefeSprung(game, s, v);
  pruefeAndocken(game, s, v);
  pruefeMarker(game, s, v);
  pruefeTab(game, s, v);
  pruefeAnflug(game, s);
  pruefeReise(game, s, v);
  pruefeSlalom(game, s, v);
  pruefeAusweichen(game, s, v);
  pruefeReparatur(game);
}

// ---------- Ereignisse (flüchtig: Pollen sähe sie nicht) ----------
// Kennung (a | b) des Übungsziels mit dieser Objekt-Id oder null (game.arena.training.uebung: kennung -> { id })
function kennungVon(game, id) {
  const u = stand(game).uebung || {};
  return Object.keys(u).find((k) => u[k] && u[k].id === id) || null;
}
// ops.ziel (ok-Pfad): welches Übungsziel wurde angewählt? objekt:<id>; markiert = Captain-Anzeigeziel; naechstes = das dem Schiff nächste Objekt
function zielAngewaehlt(game, args, quelle) {
  const z = args && args.ziel; let id = null; let m;
  if (z === 'markiert') { const cz = CaptainZiel().gueltig(game); id = cz ? cz.id : null; }
  else if (z === 'naechstes') {
    const sh = game.ship; const e = game.space.enemies.slice().sort((a, b) => dist(a.x, a.y, sh.x, sh.y) - dist(b.x, b.y, sh.x, sh.y))[0];
    id = e ? e.id : null;
  } else if ((m = /^objekt:(.+)$/.exec(String(z)))) id = m[1];
  const k = id == null ? null : kennungVon(game, id);
  if (!k) return;
  markieren(game, 'ziel_angewaehlt:' + k);
  if (typeof quelle === 'string') markieren(game, 'ziel_angewaehlt:' + k + ':' + quelle);
}
// tech.reparieren (ok-Pfad): nur ein jetzt beschädigtes System zählt, geheilt wird es im Pollen (pruefeReparatur)
function reparaturMerken(game, args, quelle) {
  const s = args && args.system; const st = s && (game.ship.systems || {})[s];
  const T = stand(game);
  if (typeof st === 'string' && st !== 'ok' && !T.repariere.some((r) => r.system === s)) T.repariere.push({ system: s, quelle: typeof quelle === 'string' ? quelle : null });
}

const EREIGNIS = {
  allstopp(game, d) { if (istMensch(d.p)) markieren(game, 'allstopp'); },
  ausweichen(game, d) {
    if (!istMensch(d.p)) return;
    const A = stand(game).ausw; if (A && A.z === 'laeuft' && brockenNahVoraus(game, A)) A.rolle = true;   // TRA-03 P1: Rolle im Intervall Auslöser .. Passage, als der Brocken nah voraus war
    markieren(game, 'ausweichen');
    if (d.richtung === 'links' || d.richtung === 'rechts') markieren(game, 'ausweichen_' + d.richtung);
  },
  consoleEnter(game, d) { if (istMensch(d.p) && typeof d.kind === 'string') markieren(game, 'konsole:' + d.kind); },
  botBefehl(game, d) {
    if (typeof d.befehl !== 'string') return;
    markieren(game, 'bot_befehl');
    markieren(game, 'bot_befehl:' + d.befehl);
    if (typeof d.quelle === 'string') { markieren(game, 'bot_quelle:' + d.quelle); markieren(game, 'bot_befehl:' + d.befehl + ':' + d.quelle); }
    if (BOT_ID.test(d.an)) { markieren(game, 'bot_name'); if (typeof d.quelle === 'string') markieren(game, 'bot_name:' + d.quelle); }
    if (d.befehl === 'nav.kurs') { const T = stand(game); T.kursFahrt = false; T.kursStart = { x: game.ship.x, y: game.ship.y }; }   // neuer Kurs: die Fahrt dahin muss neu stattfinden (pruefeAnflug)
    if (d.befehl === 'ops.ziel') zielAngewaehlt(game, d.args, d.quelle);
    if (d.befehl === 'tech.reparieren') reparaturMerken(game, d.args, d.quelle);
  },
  botGespraech(game, d) { if (istMensch(d.p)) markieren(game, 'bot_gespraech'); },
  jumped(game) { if (!game.reise) markieren(game, 'sprung'); },
  asteroid(game) {   // TRA-03 P1: Brockentreffer der Lerche, während ein Mensch fliegt
    if (!menschFliegt(game)) return;
    markieren(game, 'brocken_treffer');
    const A = stand(game).ausw; if (A && A.z === 'laeuft') A.treffer = true;
  },
  enemyKilled(game, d) { if (d.enemy && d.enemy.tag === 'training') markieren(game, 'abschuss'); },
};
function ereignis(game, name, data) {
  if (!stand(game) || !Object.prototype.hasOwnProperty.call(EREIGNIS, name)) return;
  try { EREIGNIS[name](game, data || {}); } catch (e) { game.countError('training-erkennung', e); }
}

module.exports = { AUSWEICH_QUER, ROLLE_NAH, RUDER_MIN, FAHRT_MIN, STEHT_MAX, ANFLUG_R, KURS_MIN_STRECKE, kursStrecke, SCHNELL_MIN_HOPS, FLAG_PRAEFIX, FESTE_ZIELE, istZielId, flagName, zuruecksetzen, vergessen, saetzeVergessen, erreicht, ziele, update, ereignis };
