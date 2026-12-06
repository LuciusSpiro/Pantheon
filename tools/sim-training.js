'use strict';
// TRA-01 D: Bot-Lauf der Trainingsmodi mit einem scripted Mensch-Ersatz (wie ein Mensch, der die Checkliste abarbeitet).
//   node tools/sim-training.js [modus] [--seeds N] [--seed S] [--max-s SEK] [--verbose]
//   modus: training_fliegen (Standard); weitere Modi tragen sich in SKRIPTE ein (Paket E: training_captain)
// Der Mensch-Ersatz tippt nur, was ein Mensch tippen würde: helm.throttle, helm.input (Ruder), helm.stop, helm.dodge, helm.jump,
// helm.schnellsprung (Nachrichten wie handleMessage sie aus dem Client bekommt) und setzt sich per interior.enterConsole an die Konsole (Taste E).
// Er liest dazu das Spiel wie ein Mensch den Bildschirm (Position, Stufe, Sprungbereitschaft) und folgt dem aktuellen Schritt des Buchs
// (game.mission.state.stage), nicht den Zielen der Erkennung: ein Fehler in Buch oder Erkennung lässt den Lauf hängen statt ihn durchzuwinken.
// Ein Lauf spielt ZWEI Versuche: nach dem Abzeichen wartet er den Neustart ab (zweiter Versuch beginnt am Anfang des Buchs, alle Buchflags auf Standard, Checkliste leer) und spielt das Buch noch einmal
// bis zum zweiten Abzeichen, mit denselben Schritten ohne Sprung (TRA-01 Nacharbeit W1).
// Je Seed (game.seed und Entscheidungen des Mensch-Ersatzes wie Ruderrichtung, Reaktionszeit) ein Lauf; Ausgabe je Seed und die Zahl n.
// Als Bibliothek: { partie, lauf, laufe, SKRIPTE, hilfen }. Ein neuer Modus ist ein Eintrag in SKRIPTE: { bots, mensch, schritt(P, S) }.
//   bots     Rollen der Server-Bots (BotSpieler.botHinzufuegen vor dem Start), z. B. ['navigation', 'ops', 'technik']
//   mensch   Konsole, an die sich der Mensch-Ersatz setzt ('helm' | 'captain' | null = erst der Schritt)
//   schritt  (P, S) pro Tick: P = Partie (g, cmd, sitz …), S = Skriptzustand ({ rng, t, … } frei); Rückgabe true = fertig (nicht nötig, Ende steht im Spiel)
const fs = require('fs');
const path = require('path');
const CONFIG = require('../shared/config.js');
const Protocol = require('../shared/protocol.js');
const { Game } = require('../server/game.js');
const Interior = require('../server/sim/interior.js');
const Sprung = require('../server/sim/sprung.js');
const Training = require('../server/sim/training.js');
const Erk = require('../server/sim/training-erkennung.js');
const Drift = require('../shared/drift.js');
const BotSpieler = require('../server/bots/spieler.js');
const { makeRng } = require('../server/util.js');

const DT = 1 / CONFIG.tickHz;
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- Partie über den Lobby-Weg (wie ein Mensch am Rechner) ----------
function partie(modus, o) {
  o = o || {};
  const g = new Game({ noStore: true, worlds: false, seed: o.seed != null ? o.seed : 21, debug: true, env: { MISSION_SOURCE: 'fallback' }, log: () => {} });
  const c = { inbox: [], send(m) { if (this.inbox.length < 5000) this.inbox.push(m); }, sendRaw(s) { this.send(JSON.parse(s)); } };
  g.addConnection(c);
  g.handleMessage(c, { t: 'hello', clientId: 'T0', name: 'Tr0', color: 0 });
  for (const r of o.bots || []) BotSpieler.botHinzufuegen(g, null, r);
  g.handleMessage(c, { t: 'trainingStart', startMission: modus, ...(o.sprache ? { trainingSprache: true } : {}) });   // TRA-02: Direktstart wie die Unterseite des Menüs (ohne Lobby, ohne ready)
  const odas = []; const o0 = g.oda.bind(g); g.oda = (t, x) => { odas.push({ t: g.time, text: String(t) }); return o0(t, x); };
  const P = { g, c, h: c.player, odas };
  P.tick = () => g.step();
  P.cmd = (msg) => g.handleMessage(c, Object.assign({ t: 'cmd' }, msg));
  P.sitz = (kind) => { if (P.h.console !== kind) Interior.enterConsole(g, P.h, kind); };
  P.abzeichen = () => c.inbox.filter((m) => m.t === 'event' && m.kind === Protocol.EVT_ABZEICHEN);
  P.schritt = () => g.mission.state.stage;
  return P;
}

// ---------- Hilfen des Mensch-Ersatzes ----------
// Auf einen Punkt zuhalten: Ruder nach dem Winkelfehler, Stufe nach Abstand/Geschwindigkeit. opt.stufe = Reisestufe, opt.langsamAb = Abstand, ab dem gebremst wird
function ansteuern(P, x, y, opt) {
  opt = opt || {};
  const s = P.g.ship;
  const fehler = wrap(Math.atan2(y - s.y, x - s.x) - s.angle);
  // Flugmodell-Eigenheit (gemessen): wer im Stand mit Restdrift dreht, kommt trotz Stufe nicht vom Fleck (Vorwärtstempo bleibt <= 0): erst Fahrt aufnehmen, dann drehen
  const stand = s.speed < 6 && s.helm.stage > 1;
  P.cmd({ c: 'helm.input', turn: stand ? 0 : clamp(fehler * 2.5, -1, 1), thrust: 0 });
  const d = dist(s.x, s.y, x, y);
  let soll = opt.stufe != null ? opt.stufe : 4;
  if (opt.langsamAb != null && d < opt.langsamAb) soll = Math.abs(fehler) > 0.8 ? 1 : (s.speed > (opt.maxSpeed || 20) ? 1 : 2);
  if (Math.abs(fehler) > 1.2 && d > 150) soll = Math.min(soll, 2);   // erst eindrehen
  if (s.helm.stage !== soll) P.cmd({ c: 'helm.throttle', set: soll });
  return d;
}
function halt(P) { P.cmd({ c: 'helm.input', turn: 0, thrust: 0 }); }
function station(P) { const l = require('../shared/locations.js').get(P.g.ship.scene); return l.scene.station || { x: P.g.space.w / 2, y: P.g.space.h / 2 }; }
const bereit = (P) => !!P.g.ship.jump.ready;
// Aktion höchstens alle `sek` Spielsekunden (ein Mensch tippt nicht 30-mal pro Sekunde)
function gedrosselt(S, schluessel, g, sek, f) { if (g.time - (S[schluessel] || -99) >= sek) { S[schluessel] = g.time; f(); } }

// ---------- Skript Fliegen (TRA-03 P2a): spielt die Lektionsreihe im Normalfall ----------
// Slalom fliegen (Wegpunkte durch die Tormitten), rechtzeitig rollen, F/G an den richtigen Ringen, andocken. Wie ein Mensch liest er das Spiel (Position, Brocken, Sprungbereitschaft) und folgt dem Schritt des Buchs.
// Optionen je Lektion (Paket 2b spielt Fehlerwege und Varianten darüber): S.opt = o.optionen, z. B. { l3: { ohneRolle: 2 } } (die ersten 2 Versuche ohne Rolle).
const opt = (S, lektion, schluessel, standard) => (S.opt && S.opt[lektion] && S.opt[lektion][schluessel] !== undefined ? S.opt[lektion][schluessel] : standard);
// Wegpunkte der Reihe nach anfliegen (S[key] = Index): ein Punkt ist erledigt, wenn das Schiff ihm nahe kommt oder ihn auf dem Weg vom vorigen Punkt passiert hat; true, sobald der letzte erreicht ist
function wegpunkte(P, S, key, pts, o) {
  const s = P.g.ship; if (S[key] == null) S[key] = 0;
  const r = (o && o.r) || 80;
  const passiert = (i) => { if (i === 0) return false; const a = pts[i - 1], b = pts[i]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return ((s.x - b[0]) * (b[0] - a[0]) + (s.y - b[1]) * (b[1] - a[1])) / l > 0; };
  while (S[key] < pts.length - 1 && (dist(s.x, s.y, pts[S[key]][0], pts[S[key]][1]) < r || passiert(S[key]))) S[key]++;
  const p = pts[S[key]];
  ansteuern(P, p[0], p[1], o);
  return S[key] >= pts.length - 1 && dist(s.x, s.y, p[0], p[1]) < ((o && o.r) || 80);
}
const satz = (name) => Training.TRAININGSMODI.training_fliegen.brocken.hafen[name];
// Slalom: erst um die Gasse herum nach Osten, dann gerade (y = Mittelwert der Tormitten, in jedem Tor mit Luft) von Ost nach West durch alle Tore
function slalomPunkte(ab) {   // ab: Lage des Schiffs; wer schon östlich von x 1200 steht, muss nicht erst nach (1000,1000) zurück
  const sd = satz('slalom'); const b = (id) => sd.brocken.find((a) => a.id === id);
  const mitten = sd.tore.map(([p, q]) => [(b(p).x + b(q).x) / 2, (b(p).y + b(q).y) / 2]);
  const y = Math.round(mitten.reduce((s, m) => s + m[1], 0) / mitten.length);
  return ((ab && ab.x > 1200) ? [] : [[1000, 1000]]).concat([[1450, 1010], [1950, 900], [1950, y + 90], [1830, y]]).concat(mitten.map((m) => [m[0], y]), [[mitten[4][0] - 150, y]]);
}
function slalom(P, S) { wegpunkte(P, S, 'sl', S.slPunkte || (S.slPunkte = slalomPunkte(P.g.ship)), { stufe: 3, r: 45 }); }
// Ausweichen: hinter die Startlinie, dann mit 3/4 nach Osten; die Rolle, wenn der Übungsbrocken keine 150 m (Anhaltspunkt im Text kommentar.abstand) mehr vor dem Bug liegt, weg von der Seite, auf der er gerade steht
function ausweichen(P, S) {
  const g = P.g; const s = g.ship; const T = g.arena.training; const sd = satz('ausweichen'); const A = T.ausw;
  if (S.aPhase == null || (S.aPhase === 'lauf' && s.x > sd.brocken[0].x + 220)) { S.aPhase = 'weg'; S.aRolle = false; }
  // Nach einem Fehlversuch (Erkennung gesperrt, schärft sich erst hinter der Startlinie oder hinter dem Brocken wieder) fliegt der Mensch zurück hinter die Startlinie, statt am Brocken zu kleben
  if (A && A.z === 'sperre' && !S.aSperre) { S.aSperre = true; S.aPhase = 'weg'; S.aRolle = false; S.aAnlauf = false; } else if (A && A.z !== 'sperre') S.aSperre = false;
  if (S.aPhase === 'weg' && opt(S, 'l3', 'ausrichten', true)) {   // Paket 2b: sauberer Anlauf auf der Achse (y 700 + quer) von Westen: erst hinter die Startlinie, dann ruhig nach Osten, damit der Auslöser (höchstens 150 neben der Achse) greift
    const ay = 700 + opt(S, 'l3', 'quer', 0); S.aWeg = true;
    if (!S.aAnlauf) { if (dist(s.x, s.y, 760, ay) < 50) S.aAnlauf = true; else { ansteuern(P, 760, ay, { stufe: 3, langsamAb: 150, maxSpeed: 25 }); return; } }
    if (s.x < 960 || Math.abs(s.y - ay) > 40) { ansteuern(P, 1000, ay, { stufe: 2 }); return; }
    S.aPhase = 'lauf'; S.aRolle = false; S.aAnlauf = false;
  }
  if (S.aPhase === 'weg') { if (dist(s.x, s.y, 760, 720) < 110 && S.aWeg) { S.aPhase = 'lauf'; S.aRolle = false; } else { S.aWeg = true; ansteuern(P, 760, 720, { stufe: 3 }); return; } }
  const nurRuder = opt(S, 'l3', 'nurRuder', false) && A && A.z === 'laeuft' && (S.aVersuch || 0) < opt(S, 'l3', 'ohneRolle', 0);   // Variante: nur lenken (Vorbeiflug), 420 nach Norden
  if (opt(S, 'l3', 'zuFrueh', false) && !S.zf && !S.aVersuch && s.x > 900 && s.x < sd.start.x - 40) { S.zf = true; P.cmd({ c: 'helm.dodge', dir: 1 }); }   // Variante: Rolle vor der Startlinie
  if (nurRuder) { const u = Drift.jetzt(g.space.asteroids, g.time).find((o) => o.id === sd.uebung); const u2 = Drift.jetzt(g.space.asteroids, g.time + 0.5).find((o) => o.id === sd.uebung); const seite = u2.y >= u.y ? -1 : 1; ansteuern(P, s.x + 300, u.y + seite * 260, { stufe: 4 }); }   // nur lenken: auf die Seite, von der der Brocken herkommt (hinter ihm vorbei)
  else ansteuern(P, 1950, sd.start.y + opt(S, 'l3', 'quer', 0), { stufe: 4 });
  if (A && A.z === 'laeuft' && !S.aRolle) {
    const u = Drift.jetzt(g.space.asteroids, g.time).find((o) => o.id === sd.uebung);
    const dx = u.x - s.x; const seite = u.y - s.y;   // seite > 0: der Brocken steht südlich (y wächst nach unten)
    if (dx < 150 && dx > -40) {
      S.aRolle = true; S.aVersuch = (S.aVersuch || 0) + 1;
      if (S.aVersuch > opt(S, 'l3', 'ohneRolle', 0)) { S.aDir = (seite >= 0 ? -1 : 1) * (Math.cos(s.angle) >= 0 ? 1 : -1); P.cmd({ c: 'helm.dodge', dir: S.aDir }); }
    }
  }
  // TRA-03 P1 Nacharbeit: der Brocken pendelt auf der Flugachse; nach der Rolle bleibt der Mensch auf der Seite, auf die er gerollt ist, bis er am Brocken vorbei ist (zurück auf die Achse flöge er hinein)
  if (A && A.z === 'laeuft' && S.aRolle && S.aDir != null && !nurRuder) {
    const u = Drift.jetzt(g.space.asteroids, g.time).find((o) => o.id === sd.uebung);
    if (s.x < u.x + 120) ansteuern(P, 1950, sd.start.y + S.aDir * 120, { stufe: 4 });
  }
  if (!A || A.z !== 'laeuft') S.aRolle = false;
}
const ZUGEHOERIG = {   // je Buchschritt: was der Mensch jetzt tippt
  l1_hoch(P, S) {   // Platz nehmen, W (legt ab), dann vom Liegeplatz wegfliegen
    P.sitz('helm');
    if (P.g.ship.docked) gedrosselt(S, 'w', P.g, 1, () => P.cmd({ c: 'helm.throttle', delta: 1 }));
    else ansteuern(P, 1300, 760, { stufe: 3 });
  },
  // Steht die Lerche wieder am Liegeplatz (Stufe 1 gleitet zurück ins Dock), wartet der Mensch auf den Hinweis (20 s, hinweis.wieder_ab) und gibt mit W Schub
  l1_runter(P, S) { if (P.g.ship.docked) { if (P.g.time - S.schrittAb >= 21) gedrosselt(S, 'w', P.g, 1, () => P.cmd({ c: 'helm.throttle', delta: 1 })); return; } gedrosselt(S, 's', P.g, 1, () => P.cmd({ c: 'helm.throttle', delta: -1 })); },
  l1_ruder(P, S) { if (P.g.ship.docked) { if (P.g.time - S.schrittAb >= 21) gedrosselt(S, 'w', P.g, 1, () => P.cmd({ c: 'helm.throttle', delta: 1 })); return; } P.cmd({ c: 'helm.input', turn: S.richtung, thrust: 0 }); },
  l1_stopp(P, S) {   // mindestens 400 von der Station weg (Hafen-Ostseite), dann Allstopp und stehen bleiben
    const st = station(P); const s = P.g.ship;
    if (!S.stoppFern && dist(s.x, s.y, st.x, st.y) < 480) ansteuern(P, 1150, 860, { stufe: 3 });
    else { S.stoppFern = true; halt(P); gedrosselt(S, 'x', P.g, 1, () => P.cmd({ c: 'helm.stop' })); }
  },
  l2_tor1: slalom, l2_tor2: slalom, l2_tor3: slalom, l2_tor4: slalom, l2_tor5: slalom,
  l3_start: ausweichen, l3_fehl: ausweichen, l3_versuch: ausweichen,
  l4_ring(P, S) { const p = Sprung.sprungpunkt(P.g, '0207'); ansteuern(P, p.x, p.y, { stufe: 4, langsamAb: 400, maxSpeed: 40 }); },   // Faltsprung der Übung: Vaelen-Karawane (0207), nicht der Splittergürtel
  l4_falt(P, S) { halt(P); if (bereit(P)) gedrosselt(S, 'f', P.g, 1, () => P.cmd({ c: 'helm.jump' })); },
  l4_zurueck(P, S) { if (bereit(P)) gedrosselt(S, 'f', P.g, 1, () => P.cmd({ c: 'helm.jump' })); },
  l4_guertel(P, S) { if (bereit(P)) gedrosselt(S, 'f', P.g, 1, () => P.cmd({ c: 'helm.jump' })); },
  l5_hin(P, S) {   // Ankunft im Hafen ist auf der Seite der Karawane: erst zur Sprungboje Richtung Gürtel (0306), dann G
    const p = Sprung.sprungpunkt(P.g, '0306');
    if (P.g.reise) return;
    if (bereit(P)) { halt(P); gedrosselt(S, 'g', P.g, 1, () => P.cmd({ c: 'helm.schnellsprung' })); } else ansteuern(P, p.x, p.y, { stufe: 4, langsamAb: 400, maxSpeed: 40 });
  },
  l5_rueck(P, S) { if (bereit(P) && !P.g.reise) gedrosselt(S, 'g', P.g, 1, () => P.cmd({ c: 'helm.schnellsprung' })); },
  l6_dock(P, S) {
    const l = require('../shared/locations.js').get('hafen').scene.dock; const s = P.g.ship;
    ansteuern(P, l.x, l.y, { stufe: 4, langsamAb: 330, maxSpeed: 18 });
    if (dist(s.x, s.y, l.x, l.y) < 120 && s.speed > 18) P.cmd({ c: 'helm.stop' });
  },
  l6_ablegen(P, S) { halt(P); gedrosselt(S, 'w', P.g, 1, () => P.cmd({ c: 'helm.throttle', delta: 1 })); },
};
// Varianten desselben Handelns unter anderem Schritt-Namen (Wiederholungen, Nachholen)
Object.assign(ZUGEHOERIG, { l4_ring_wieder: ZUGEHOERIG.l4_ring, l5_hin_neu: ZUGEHOERIG.l5_hin, l5_hin_wieder: ZUGEHOERIG.l5_hin, l5_rueck_neu: ZUGEHOERIG.l5_rueck, l5_rueck_wieder: ZUGEHOERIG.l5_rueck,
  l5_heim: ZUGEHOERIG.l5_rueck, l5_heim_neu: ZUGEHOERIG.l5_rueck, l5_nach_hin: ZUGEHOERIG.l4_guertel, l5_nach_rueck: ZUGEHOERIG.l4_guertel });
// TRA-03 P2a Nacharbeit: der Mensch-Ersatz liest wie ein Mensch. Jede ODA-Zeile, die das Spiel spricht, liest er hintereinander mit LESE_ZEICHEN_S Zeichen/s (auch die Zeilen des Spiels selbst, z. B. Erstbesuch);
// in einem Schritt mit Ansagen handelt er erst, wenn die letzte Ansage des Schritts gesprochen UND gelesen ist (die Anweisung steht oft in der zweiten). Währenddessen hält er das Schiff an (Ruder neutral, Schub auf Stopp; nur in l1_hoch/l1_runter nicht, dort ist W bzw. S selbst das Ziel).
// Ohne das wäre er schneller als jeder Mensch und der Client müsste Zeilen verwerfen, die ein Mensch nie so überspringt.
const LESE_ZEICHEN_S = 15;
function lesen(P, S) {
  if (S.odaN == null) { S.odaN = 0; S.liestBis = 0; }
  for (; S.odaN < P.odas.length; S.odaN++) { const o = P.odas[S.odaN]; S.liestBis = Math.max(S.liestBis, o.t) + o.text.length / LESE_ZEICHEN_S; }
}
function letzteAnsage(g, id) {   // Zeit (ab Schrittstart) der letzten Ansage des Schritts im Buch, 0 ohne Ansage
  const d = g.mission.def; const st = d && d.steps && d.steps.find((x) => x.id === id);
  return st ? Math.max(0, ...(st.timers || []).filter((t) => /^@ansage[.]/.test(t.oda || '')).map((t) => t.at)) : 0;
}
function lesepause(P, S, id) {
  const g = P.g; const sh = g.ship;
  halt(P);
  if (id !== 'l1_hoch' && id !== 'l1_runter' && !sh.docked && sh.helm.stage !== 1) P.cmd({ c: 'helm.throttle', set: 1 });   // in l1_runter ist der Schub-zurück-Druck (S) selbst das Ziel
}
// TRA-03 Nacharbeit 2: lesender Mensch am Client-Modell (tools/oda-client-modell.js, S.client): Er handelt in einem Schritt mit neuer Anweisung erst, wenn die letzte Eröffnungszeile des Schritts (Eintritt, Ansage-Timer)
// im Client ANGEZEIGT, also voll getippt ist, plus 2 s. Eine verworfene oder verdrängte Zeile hält ihn nicht auf (er sieht sie nie). Nicht dabei: die Tore 2 bis 5 des Slaloms (nur Lob, der Flug geht weiter)
// und die Fehlerwege. Wer S.client nicht setzt, liest nach dem alten Modell (liestBis, 15 Zeichen/s).
const LESEN_NACH_ANZEIGE_S = 2;
const MIT_ANWEISUNG = new Set(['l1_hoch', 'l1_runter', 'l1_ruder', 'l1_stopp', 'l2_tor1', 'l3_start', 'l4_ring', 'l4_falt', 'l4_zurueck', 'l5_hin', 'l5_rueck', 'l6_dock', 'l6_ablegen']);
function liestAmClient(P, S, id) {   // true = der Mensch liest noch
  const g = P.g;
  if (g.time < S.schrittAb + S.ansageAt + 0.3) return true;   // die letzte Eröffnungszeile ist noch nicht einmal gesprochen
  if (!MIT_ANWEISUNG.has(id)) return false;
  const z = S.client.letzteZwischen(S.schrittAb - 0.05, S.schrittAb + S.ansageAt + 0.5);
  if (!z || z.status === 'doppelt' || z.status === 'verdraengt') return false;
  return z.voll == null || g.time < z.voll + LESEN_NACH_ANZEIGE_S;
}
function skriptFliegen(P, S) {
  const id = P.schritt();
  lesen(P, S);
  if (id !== S.letzterSchritt) { S.letzterSchritt = id; S.schrittAb = P.g.time; S.ansageAt = letzteAnsage(P.g, id); if (id === 'l1_hoch') { S.richtung = S.rng.chance(0.5) ? 1 : -1; S.stoppFern = false; S.sl = null; S.aPhase = null; S.aVersuch = 0; S.aWeg = false; } }   // neuer Versuch: Skriptzustand zurück
  if (P.g.time - S.schrittAb < S.reaktion) return;   // Lesezeit nach jedem neuen Schritt
  if (S.client && !(S.opt && S.opt.schnellspieler)) { if (liestAmClient(P, S, id)) { lesepause(P, S, id); return; } }   // liest am Client-Modell
  else if (S.ansageAt > 0 && !(S.opt && S.opt.schnellspieler) && (P.g.time - S.schrittAb < S.ansageAt + 0.3 || P.g.time < S.liestBis)) { lesepause(P, S, id); return; }   // liest noch
  if (id === 'l1_ruder' && S.richtung == null) S.richtung = 1;
  if (S.opt && S.opt.uebersteuern && S.opt.uebersteuern(P, S, id)) return;   // Paket 2b (mess-tra03-sackgassen): ein Fall übernimmt den Schritt
  const f = ZUGEHOERIG[id]; if (f) f(P, S);
}

const SKRIPTE = {
  training_fliegen: { bots: [], mensch: null, schritt: skriptFliegen },
};

// ---------- Ein Lauf ----------
// Rückgabe: { modus, seed, ok, grund, abzeichen, zeit, schritte, ziele, hinweise, gegner, fehler, versuch2, neustartOk }
function lauf(modus, seed, o) {
  o = o || {};
  const K = SKRIPTE[modus]; if (!K) throw new Error('Kein Skript für ' + modus);
  const maxS = o.maxS || 2400;
  const P = partie(modus, { seed, bots: K.bots, sprache: o.sprache });
  const rng = makeRng((seed * 2654435761) >>> 0);
  const S = { rng, reaktion: 0.6 + rng.range(0, 1.4), schrittAb: 0, opt: o.optionen || null };
  const g = P.g;
  const R = { modus, seed, ok: false, grund: '', abzeichen: 0, zeit: 0, schritte: [], schritte2: [], ziele: [], hinweise: [], gegner: 0, brocken: 0, brockenOrte: [], fehler: 0, neustartOk: false, ok2: false, schritteGleich: false };
  const me0 = g.missionEvent.bind(g); g.missionEvent = (name, d) => { if (name === 'asteroid') { R.brocken++; R.brockenOrte.push(g.mission.state.stage + '@' + Math.round(g.ship.x) + ',' + Math.round(g.ship.y)); } return me0(name, d); };   // jeder Brockentreffer der Lerche
  const hinweisTexte = o.hinweisTexte || hinweisTexteDes(g);
  let letzter = null; let erfolgT = null; let odaN = 0; let schrittT0 = g.time;   // schrittT0: Beginn des aktuellen Schritts (Hinweise: nach wie vielen Sekunden im Schritt)
  if (K.mensch) P.sitz(K.mensch);
  const t0 = g.time; let zielN = 0;
  while (g.time - t0 < maxS) {
    K.schritt(P, S);
    g.step();
    const stage = g.mission.state.stage;
    const vers = g.arena && g.arena.training ? g.arena.training.versuch : 0;
    if (stage !== letzter && (vers === 1 || vers === 2)) { (vers === 1 ? R.schritte : R.schritte2).push({ id: stage, t: +(g.time - t0).toFixed(1) }); letzter = stage; schrittT0 = g.time; }
    if (g.space.enemies.length) R.gegner = Math.max(R.gegner, g.space.enemies.length);
    for (; odaN < P.odas.length; odaN++) if (hinweisTexte.has(P.odas[odaN].text)) R.hinweise.push({ t: +(P.odas[odaN].t - t0).toFixed(1), nach: +(P.odas[odaN].t - schrittT0).toFixed(1), schritt: letzter, text: P.odas[odaN].text });
    const T = g.arena && g.arena.training;
    if (T && T.versuch === 1 && Erk.ziele(g).length !== zielN) { zielN = Erk.ziele(g).length; R.ziele = Erk.ziele(g).slice(); }
    if (T && T.versuch === 1 && T.gemeldet && erfolgT == null) { erfolgT = g.time; R.zeit = +(g.time - t0).toFixed(1); R.ok = true; R.abzeichen = P.abzeichen().length; R.zieleAmEnde = Erk.ziele(g).slice(); }
    if (T && T.versuch === 2 && !R.neustartGeprueft) { R.neustartGeprueft = true; R.neustartOk = g.mission.activeId === (Training.TRAININGSMODI[modus].buch) && Erk.ziele(g).length === 0 && !T.gemeldet && flagsStandard(g) && g.mission.state.objectives.every((o) => !o.done); }
    if (T && T.versuch === 2 && T.gemeldet && !R.ok2) { R.ok2 = P.abzeichen().length === 2; R.schritteGleich = R.schritte.map((x) => x.id).join() === R.schritte2.map((x) => x.id).join(); break; }
    if (T && T.versuch > 2) break;
    if (g.phase !== 'play') { R.grund = 'Phase ' + g.phase; break; }
  }
  R.fehler = g.errors; R.versuch = g.arena && g.arena.training ? g.arena.training.versuch : null;
  if (!R.ok) R.grund = R.grund || ('kein Abzeichen nach ' + maxS + ' s, hängt in Schritt ' + g.mission.state.stage + ', Ziele ' + Erk.ziele(g).join(','));
  else if (!R.ok2) R.grund = R.grund || ('zweiter Versuch ohne Abzeichen nach ' + maxS + ' s, hängt in Schritt ' + g.mission.state.stage + ', Ziele ' + Erk.ziele(g).join(','));
  R.letzterSchritt = g.mission.state.stage;
  return R;
}
// alle erwartet-Flags des laufenden Trainingsbuchs auf ihrem Standard (Neustart)
function flagsStandard(g) { const e = g.mission.def.erwartet || {}; return Object.keys(e).every((k) => g.mission.flags[k] === e[k]); }
// Texte der Hinweise des Buchs (texte.hinweis.*): ein ODA mit diesem Text ist ein Hänger-Hinweis
function hinweisTexteDes(g) {
  const buch = g.mission.def && g.mission.def.texte ? g.mission.def : null;
  const out = new Set();
  const doc = buch ? buch.texte : (g.mission.textDef && g.mission.textDef.texte) || {};
  for (const [k, v] of Object.entries(doc || {})) if (k.startsWith('hinweis.')) out.add(v);
  return out;
}

function laufe(modus, seeds, o) {
  return seeds.map((s) => lauf(modus, s, o));
}

function zeile(R) {
  return `seed ${String(R.seed).padStart(3)}  ${R.ok ? 'OK ' : 'FEHL'}  ${R.ok ? R.zeit + ' s' : R.grund}  abzeichen ${R.abzeichen}  ziele ${R.ziele.length}  hinweise ${R.hinweise.length}  gegner max ${R.gegner}  brocken ${R.brocken}  fehler ${R.fehler}  neustart ${R.neustartOk ? 'ok' : 'nein'}  versuch2 ${R.ok2 && R.schritteGleich ? 'ok' : 'nein'}`;
}

function main(argv) {
  const arg = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
  const modus = argv.find((a) => /^training_/.test(a)) || 'training_fliegen';
  const n = Number(arg('--seeds', 10)); const s0 = Number(arg('--seed', 1));
  const seeds = argv.includes('--seed') && !argv.includes('--seeds') ? [s0] : Array.from({ length: n }, (_, i) => s0 + i);
  const maxS = Number(arg('--max-s', 2400));
  const t0 = Date.now();
  const alle = [];
  for (const s of seeds) { const R = lauf(modus, s, { maxS }); alle.push(R); console.log(zeile(R)); if (argv.includes('--verbose')) { console.log('   schritte ' + R.schritte.map((x) => x.id + '@' + x.t).join(' ')); if (R.brockenOrte.length) console.log('   BROCKEN ' + R.brockenOrte.join(' ')); for (const h of R.hinweise) console.log('   HINWEIS ' + h.t + ' s (' + h.schritt + ' +' + h.nach + ' s): ' + h.text); } }
  const ok = alle.filter((R) => R.ok && R.abzeichen === 1 && R.neustartOk && R.ok2 && R.schritteGleich && R.gegner === 0 && R.brocken === 0 && R.fehler === 0 && R.hinweise.every((h) => h.nach >= 19.5)).length;   // TRA-03 P2a: Hinweise gehören zum Buch (20 s nach Schrittstart), vorher darf keiner kommen
  const zeiten = alle.filter((R) => R.ok).map((R) => R.zeit).sort((a, b) => a - b);
  console.log(`\n${modus}: n = ${alle.length} Seeds, sauber durchgespielt ${ok}/${alle.length}; Spielzeit bis Abzeichen min ${zeiten[0]} / Median ${zeiten[Math.floor(zeiten.length / 2)]} / max ${zeiten[zeiten.length - 1]} s; Rechenzeit ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  process.exit(ok === alle.length ? 0 : 1);
}

module.exports = { partie, lauf, laufe, zeile, SKRIPTE, hilfen: { ansteuern, halt, station, gedrosselt, dist, wrap, clamp, hinweisTexteDes } };
if (require.main === module) main(process.argv.slice(2));
