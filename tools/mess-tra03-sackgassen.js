'use strict';
// TRA-03 P2b: Sackgassen-Beleg des Fliegen-Trainings (Abnahme 4, 5, 6) und Länge des Normaldurchlaufs. Kein Test, nicht in der Kette (nur --schnell, siehe testliste).
// Echtes Game ohne Netz und Ports über tools/sim-training.js (Mensch-Ersatz). Je Fall spielt der Ersatz die Lektionen davor normal und verhält sich in der Zielllektion wie beschrieben (Variante).
// "gelöst" = die Lektion ist abgeschlossen (erster Schritt der Folgelektion, bei L6 das Abzeichen). Zeit = Spielzeit vom Beginn der Lektion bis dahin.
// Ein Lauf zählt nur dann als sauber, wenn g.errors 0 ist, kein Hänger-Hinweis (hinweis.*) vor 19,5 s nach Schrittstart kam und der erwartete Fehlerweg wirklich betreten wurde (erwartet: Schritte).
//   node tools/mess-tra03-sackgassen.js                 alle Fälle, 3 Seeds (--seeds N), Tabelle auf stdout und in die Datei (--aus Pfad)
//   node tools/mess-tra03-sackgassen.js --fall l5       nur Fälle, deren Kennung mit l5 beginnt (l1 … l6, laenge)
//   node tools/mess-tra03-sackgassen.js --schnell       kurzer Teil für die Kette (je ein Fehlerweg von L1, L4, L5, ein Seed; dazu ein Normaldurchlauf des lesenden Spielers am Client-Modell mit der harten Prüfung 0 verdrängte Zeilen und Lektionsstart-Latenz höchstens 2 s), Exit 1 bei Hänger, verlorener Zeile oder zu später Lektionsansage
const path = require('path'); process.chdir(path.join(__dirname, '..'));
const fs = require('fs');
const Sim = require('./sim-training.js');
const Training = require('../server/sim/training.js');
const Sprung = require('../server/sim/sprung.js');
const Locations = require('../shared/locations.js');
const Drift = require('../shared/drift.js');
const { makeRng } = require('../server/util.js');

const H = Sim.hilfen;
const { ansteuern, halt, dist, gedrosselt, wrap, clamp } = H;
const bereit = (P) => !!P.g.ship.jump.ready;
const TEMPO = { '1/4': 2, '1/2': 3, '3/4': 4 };   // Stufenindex der Lerche (mess-tra03.js)
const LEKTIONEN = ['l1_', 'l2_', 'l3_', 'l4_', 'l5_', 'l6_'];

// ---------- Hilfen des Falls ----------
const stationPos = (P) => H.station(P);
const dockPos = () => Locations.get('hafen').scene.dock;
function teleport(P, x, y, winkel, stufe) {   // Anflugzustand herstellen (Lage, Stand, Stufe): wie m1b in mess-tra03.js
  const s = P.g.ship;
  s.x = x; s.y = y; s.angle = winkel; s.vx = s.vy = 0; s.turnVel = 0; s.speed = 0; s.dodgeCd = 0;
  s.helm.stage = stufe; s.helm.autoStop = false; s.helm.turn = 0;
}
const dreh = (P, ziel) => P.cmd({ c: 'helm.input', turn: clamp(wrap(ziel - P.g.ship.angle) * 2.5, -1, 1), thrust: 0 });
// Ring der ersten Etappe der Route (Schnellsprung) oder zu einem Hex (Faltsprung)
const ringZu = (P, hex) => Sprung.sprungpunkt(P.g, hex);
function ringImSprung(P, S, hex, taste) {   // anfliegen, im Ring warten, bei Bereitschaft die Sprungtaste (helm.jump | helm.schnellsprung)
  const p = ringZu(P, hex); const g = P.g, sh = g.ship;
  if (g.reise) return;
  if (bereit(P)) { halt(P); gedrosselt(S, 'tasteR', g, 1, () => P.cmd({ c: taste })); return; }
  // Steht das Schiff im Ring und lädt nicht (charge bleibt 0, z. B. das Ziel liegt woanders), fliegt der Mensch erst hinaus und von außen wieder hinein. Gemessen (TRA-03 P2a Nacharbeit): am Gegenring der Ankunft lädt der Antrieb mit einem vom Modus gesetzten Ziel sofort (die Sprungsperre 250 px wirkt nur auf die Zielautomatik); lädt er, bleibt der Mensch stehen
  const imRing = dist(sh.x, sh.y, p.x, p.y) < 70;
  if (imRing && S.rwT == null) S.rwT = g.time; if (!imRing && !S.rwRaus) S.rwT = null;
  if (S.rwRaus || (S.rwT != null && g.time - S.rwT > 4 && sh.jump.charge <= 0.01)) { S.rwRaus = true; ansteuern(P, g.space.w / 2, g.space.h / 2, { stufe: 3 }); if (dist(sh.x, sh.y, p.x, p.y) > 420) { S.rwRaus = false; S.rwT = null; } return; }
  // Hängt das Schiff an einem Brocken fest (Splittergürtel), weicht der Mensch 4 s seitlich aus
  if (g.time < (S.frT || 0)) { if (g.time < S.frT - 3) { P.cmd({ c: 'helm.input', turn: clamp(wrap(Math.atan2(S.frY - sh.y, S.frX - sh.x) - sh.angle) * 3, -1, 1), thrust: 0 }); if (sh.helm.stage !== 3) P.cmd({ c: 'helm.throttle', set: 3 }); } else ansteuern(P, S.frX, S.frY, { stufe: 3 }); return; }
  if (sh.speed < 8 && dist(sh.x, sh.y, p.x, p.y) > 150) { S.frN = (S.frN || 0) + 1; if (S.frN > 45) { S.frN = 0; S.frT = g.time + 5; const d = S.rng.chance(0.5) ? 1 : -1; S.frX = clamp(sh.x - 250 * Math.sign(p.x - sh.x), 80, g.space.w - 80); S.frY = clamp(sh.y - d * 260, 80, g.space.h - 80); } } else S.frN = 0;
  ansteuern(P, p.x, p.y, { stufe: 4, langsamAb: 400, maxSpeed: 40 });
}

// ---------- Fälle ----------
// Ein Fall: { id (Kennung, Gruppe), name, variante, lektion (0..5), u (übersteuern(P, S, schrittId)), erwartet: [Schritte, die der Fehlerweg betreten muss], treffer: true (Brockentreffer sind hier Teil des Falls), nachlauf, bem }
const FAELLE = [];
const fall = (f) => FAELLE.push(f);

// L1 Ablegen und Stopp: ein Stopp bei Abstand d, zu nah (<400) gibt Hinweis, danach weiter raus
function stoppAn(d, modus, langsam) {   // modus 'x' (Allstopp bei d), 'drossel' (Regler auf Stopp ohne X, gedrosselt vor dem Radius), 'dock' (zurück zum Liegeplatz, Wiederandocken)
  return (P, S, id) => {
    if (id !== 'l1_stopp') return false;
    const g = P.g, s = g.ship, st = stationPos(P); const F = S.f1 || (S.f1 = { ph: 'an', d, modus });
    if (s.docked) { F.ph = 'andocken'; if (g.time - S.schrittAb >= 21) gedrosselt(S, 'w', g, 1, () => P.cmd({ c: 'helm.throttle', delta: 1 })); return true; }   // der Mensch wartet auf den Hinweis (20 s), dann W
    if (F.ph === 'andocken') { F.ph = 'an'; F.d = 520; F.modus = 'x'; }
    const wink = 0.4; const ziel = F.modus === 'dock' ? { x: dockPos().x - 40, y: dockPos().y + 30 } : { x: st.x + F.d * Math.cos(wink), y: st.y + F.d * Math.sin(wink) };
    if (F.ph === 'an') {
      const dz = ansteuern(P, ziel.x, ziel.y, langsam ? { stufe: 3, langsamAb: 220, maxSpeed: 22 } : { stufe: 3, langsamAb: 100, maxSpeed: 40 });
      const nah = F.modus === 'drossel' ? dz < 70 : dz < 18;
      if (nah && F.modus !== 'dock') {
        halt(P);
        if (F.modus === 'x') P.cmd({ c: 'helm.stop' }); else P.cmd({ c: 'helm.throttle', set: 1 });
        F.ph = 'steht'; F.stehtAb = null;
      }
      return true;
    }
    if (F.ph === 'steht') {   // steht (oder gleitet noch); löst das Buch den Schritt nicht, liest der Mensch den Hinweis (20 s) und fliegt weiter raus
      halt(P);
      if (s.speed < 2) { if (F.stehtAb == null) F.stehtAb = g.time; if (g.time - Math.max(F.stehtAb, S.schrittAb + 20) >= 1.5) { F.ph = 'an'; F.d = 520; F.modus = 'x'; } }
      return true;
    }
    return true;
  };
}
for (const d of [250, 420, 800]) fall({ id: 'l1', name: 'L1 Ablegen und Stopp', variante: 'Stopp (X) bei ' + d + ' Abstand zur Station, zügig angeflogen', lektion: 0, u: stoppAn(d, 'x', false), hinweis: d < 400 ? 'noch zu nah' : null, schnellspieler: d < 400 });   // schnellspieler: handelt vor dem 20-s-Hinweis, ohne die Ansagen auszulesen (sonst käme der Stopp erst nach dem Hinweis)
fall({ id: 'l1', name: 'L1 Ablegen und Stopp', variante: 'Stopp (X) bei 250 Abstand, langsam angeflogen (steht erst nach dem 20-s-Hinweis)', lektion: 0, u: stoppAn(250, 'x', true) });
fall({ id: 'l1', name: 'L1 Ablegen und Stopp', variante: 'gedrosselt auf Stopp ohne X, rutscht vor dem 400er Radius aus (Ziel 340), danach X bei 520', lektion: 0, u: stoppAn(340, 'drossel', false), hinweis: 'noch zu nah', schnellspieler: true });
fall({ id: 'l1', name: 'L1 Ablegen und Stopp', variante: 'zurück zum Liegeplatz, dockt beim Anhalten wieder an, W, dann X bei 520', lektion: 0, u: stoppAn(0, 'dock', false), hinweis: 'wieder am Liegeplatz', bem: 'Wiederandocken (nahe Liegeplatz)', schnellspieler: true });

// L2 Slalom: Zeiger-Pilot (Linie durch die Torachsen mit Vorhalt, mess-tra03 m1b) aus Anflugwinkel und Tempostufe; Ausnahmen: Tor ausgelassen, Brockentreffer
const WINKEL = [{ n: 'gerade', y0: 620, a: Math.PI }, { n: 'von Norden', y0: 520, a: Math.PI * 0.85 }, { n: 'von Süden', y0: 720, a: -Math.PI * 0.85 }];
function slalomPilot(o) {
  return (P, S, id) => {
    if (!/^l2_tor[1-5]$/.test(id)) return false;
    const g = P.g, s = g.ship, T = g.arena.training; const sd = Training.satzDaten(g, 'slalom'); if (!sd) return true;
    if (!g.space.asteroids.some((r) => r.id === 's1')) { if (!S.f2w) S.f2w = { t: g.time, x: Math.round(s.x), y: Math.round(s.y) }; if (g.time - S.f2w.t > 3) ansteuern(P, 1300, 1050, { stufe: 3 }); return true; }   // Satz wartet, weil das Schiff einem Brocken im Weg liegt (training.imWeg): der Mensch hört 'Tor 1 liegt östlich' und fliegt los
    const F = S.f2 || (S.f2 = { init: false, ph: 'normal', treffer0: null });
    if (!F.init) { F.init = true; teleport(P, 1880, o.y0 + (S.rng.range(-1, 1)) * 18, o.a, o.stufe); P.cmd({ c: 'helm.throttle', set: o.stufe }); S.f2t0 = g.time; }
    const k = T.slalomNext || 0;
    const br = (bid) => g.space.asteroids.find((r) => r.id === bid);
    const pts = [{ x: sd.start.x, y: sd.start.y }].concat(sd.tore.map(([ia, ib]) => ({ x: br(ia).x, y: (br(ia).y + br(ib).y) / 2 })));
    const yAt = (x) => { for (let i = 0; i + 1 < pts.length; i++) if (x <= pts[i].x && x >= pts[i + 1].x) { const u = (pts[i].x - x) / (pts[i].x - pts[i + 1].x); return pts[i].y + (pts[i + 1].y - pts[i].y) * u; } return x > pts[0].x ? pts[0].y : pts[pts.length - 1].y; };
    const carrot = () => {
      const L = 40 + s.speed * 1.2; const cx = s.x - L, cy = yAt(cx);
      const kurs = s.speed > 8 ? Math.atan2(s.vy, s.vx) : s.angle;
      P.cmd({ c: 'helm.input', turn: clamp(wrap(Math.atan2(cy - s.y, cx - s.x) - kurs) * 1.5 - (s.turnVel || 0), -1, 1), thrust: 0 });
    };
    if (o.treffer && F.ph === 'normal') {   // direkt auf den Brocken s1 des ersten Tores zuhalten, bis er getroffen ist
      if (S.treffer === undefined) S.treffer = 0;
      if (S.brockenN > 0) { F.ph = 'danach'; } else { const b = br('s1'); const fehler = wrap(Math.atan2(b.y - s.y, b.x - s.x) - s.angle); P.cmd({ c: 'helm.input', turn: clamp(fehler * 2.5, -1, 1), thrust: 0 }); return true; }
    }
    if (o.aus) {   // Tor 2 auslassen: um die Brocken des Tors 2 im Norden herum, dann zurück und von Westen durch Tor 2, dann normal weiter
      if (F.ph === 'normal' && k >= 1) { F.ph = 'um'; F.i = 0; }
      const ptsAus = { um: [[1660, 580], [1620, 330], [1500, 330], [1490, 600]], zurueck: [[1520, 656], [1650, 656], [1725, 622], [1860, 622], [1880, 560]] };
      if (F.ph === 'um' || F.ph === 'zurueck') {
        const liste = ptsAus[F.ph];
        const p = liste[F.i];
        ansteuern(P, p[0], p[1], { stufe: 2 });
        if (dist(s.x, s.y, p[0], p[1]) < 40) { F.i++; if (F.i >= liste.length) { if (F.ph === 'um') { F.ph = 'zurueck'; F.i = 0; F.ausgelassen = T.slalomNext || 0; } else F.ph = 'nachher'; } }
        return true;
      }
    }
    if (k < sd.tore.length) carrot(); else P.cmd({ c: 'helm.input', turn: 0, thrust: 0 });
    return true;
  };
}
for (const w of WINKEL) for (const [tn, tv] of Object.entries(TEMPO)) fall({ id: 'l2', name: 'L2 Slalom', variante: `Anflug ${w.n}, Tempo ${tn}`, lektion: 1, u: slalomPilot({ y0: w.y0, a: w.a, stufe: tv }), treffer: true, mind: tv === 4 ? 6 : 3 });
fall({ id: 'l2', name: 'L2 Slalom', variante: 'Tor 2 ausgelassen (außen vorbei), zurück und nachgeholt, Tempo 1/4', lektion: 1, u: slalomPilot({ y0: 620, a: Math.PI, stufe: 2, aus: true }), erwartet: ['l2_tor2'], treffer: true });
fall({ id: 'l2', name: 'L2 Slalom', variante: 'Brockentreffer an Tor 1 (Brocken s1), dann normal, Tempo 1/2', lektion: 1, u: slalomPilot({ y0: 620, a: Math.PI, stufe: 3, treffer: true }), treffer: true, mussTreffer: true });

// L3 Ausweichen (Optionen in sim-training.ausweichen: ohneRolle, nurRuder, zuFrueh)
const l3 = (o) => (P, S, id) => { S.opt = Object.assign({}, S.opt, { l3: Object.assign({ ausrichten: true }, o) }); return false; };
fall({ id: 'l3', name: 'L3 Ausweichen', variante: 'gelungen (Rolle im ersten Versuch)', lektion: 2, u: l3({}) });
fall({ id: 'l3', name: 'L3 Ausweichen', variante: 'Treffer, keine Rolle (1. Versuch), dann gelungen', lektion: 2, u: l3({ ohneRolle: 1 }), treffer: true, mussTreffer: true, erwartet: ['l3_fehl'] });
fall({ id: 'l3', name: 'L3 Ausweichen', variante: 'nur Ruder: vorbeigeflogen (1. Versuch), dann gelungen', lektion: 2, u: l3({ ohneRolle: 1, nurRuder: true }), erwartet: ['l3_fehl'], treffer: true, bem: 'Treffer = Rückweg des Ersatzes durch die Brockenbahn' });
fall({ id: 'l3', name: 'L3 Ausweichen', variante: 'Anflug 200 neben der Achse (außerhalb der +-150 des Auslösers), Hinweis, dann auf der Achse', lektion: 2, u: (P, S, id) => { S.opt = Object.assign({}, S.opt, { l3: { ausrichten: true, quer: id === 'l3_start' && P.g.time - S.schrittAb < 30 ? 200 : 0 } }); return false; }, treffer: true, hinweis: 'Anlauf' });
fall({ id: 'l3', name: 'L3 Ausweichen', variante: 'fünf Fehlversuche hintereinander (ohne Rolle), sechster mit Rolle', lektion: 2, u: l3({ ohneRolle: 5 }), treffer: true, mussTreffer: true, erwartet: ['l3_fehl'] });
fall({ id: 'l3', name: 'L3 Ausweichen', variante: 'Rolle zu früh (vor der Startlinie), danach richtig', lektion: 2, u: l3({ zuFrueh: true }), treffer: true });

// L4 Faltsprung
const falscherRing = (P, S, id) => {   // F am Ring zum Gürtel (0306) statt Vaelen (S1)
  if (id !== 'l4_ring' && id !== 'l4_falt') return false;
  if (S.f4 === 'fertig') return false;
  ringImSprung(P, S, '0306', 'helm.jump'); return true;
};
fall({ id: 'l4', name: 'L4 Faltsprung', variante: 'richtiger Ring (Vaelen)', lektion: 3, u: () => false });
fall({ id: 'l4', name: 'L4 Faltsprung', variante: 'falscher Ring (S1): Ring zum Gürtel, F in den Gürtel, Rückweg, dann richtig', lektion: 3, u: (P, S, id) => (id === 'l4_ring' && !S.f4ring ? falscherRing(P, S, id) : (id === 'l4_ring_wieder' ? (S.f4ring = true, false) : false)), erwartet: ['l4_guertel', 'l4_ring_wieder'] });
fall({ id: 'l4', name: 'L4 Faltsprung', variante: 'Ring verlassen vor dem Laden (400 weg, 25 s), zurück, dann F', lektion: 3, erwartet: ['l4_falt'], u: (P, S, id) => {
  if (id !== 'l4_falt') return false;
  const g = P.g, s = g.ship; const F = S.f4b || (S.f4b = { ph: 'warte', t: g.time });
  if (F.ph === 'warte') { halt(P); if (g.time - F.t > 2) { F.ph = 'weg'; F.t = g.time; } return true; }
  if (F.ph === 'weg') { ansteuern(P, 1000, 760, { stufe: 3 }); if (g.time - F.t > 25 && dist(s.x, s.y, 1000, 760) < 80) F.ph = 'zurueck'; return true; }
  if (F.ph === 'zurueck') { if (bereit(P)) { halt(P); gedrosselt(S, 'f', g, 1, () => P.cmd({ c: 'helm.jump' })); return true; } const p = Sprung.sprungpunkt(g, '0207'); ansteuern(P, p.x, p.y, { stufe: 4, langsamAb: 400, maxSpeed: 40 }); return true; }
  return false;
} });

// L5 Schnellsprung
fall({ id: 'l5', name: 'L5 Schnellsprung', variante: 'richtiger Weg: G hin (B-7) und G zurück', lektion: 4, u: () => false });
fall({ id: 'l5', name: 'L5 Schnellsprung', variante: 'Route verfällt (S2): F am Vaelen-Ring, Ziel neu gesetzt, dann G über 3 Hops', lektion: 4, erwartet: ['l5_hin_neu'], u: (P, S, id) => {
  const g = P.g;
  if (id === 'l5_hin' && !S.f5v) { ringImSprung(P, S, '0207', 'helm.jump'); return true; }
  if (id === 'l5_hin_neu') {   // in Vaelen: der Ring der ersten Etappe der neuen Route, dann G
    S.f5v = true; const p = g.reisePlan; const hex = p && p.hops && p.hops[0];
    if (!hex) return true;
    ringImSprung(P, S, hex, 'helm.schnellsprung'); return true;
  }
  return false;
} });
fall({ id: 'l5', name: 'L5 Schnellsprung', variante: 'F,F-Weg nach B-7 schließt L5 nicht ab (Beleg), danach G nachgeholt', lektion: 4, erwartet: ['l5_nach_hin', 'l5_heim'], pruefe: 'ffbeleg', treffer: true, bem: 'Treffer = Flug durch den Splittergürtel (nur Schild)', u: (P, S, id) => {
  if (id === 'l5_hin' && !S.ff) { ringImSprung(P, S, '0306', 'helm.jump'); return true; }
  if (id === 'l5_nach_hin' && !S.ff) { ringImSprung(P, S, '0406', 'helm.jump'); return true; }   // der Mensch ignoriert den Hinweis und springt am anderen Ring weiter
  if (id === 'l5_heim') S.ff = true;
  return false;
} });
// Abbruch: G während der Reise (Reise.befehl: game.reise.abbruch). Der Abbruch führt den nächsten Hop noch aus und hält dann: in der ersten Etappe landet das Schiff im Gürtel (Zwischenhalt), in der zweiten am Ziel
const abbruchIn = (etappe) => (P, S, id) => {
  const g = P.g;
  if (id === 'l5_hin' && !S.ab && g.reise && g.reise.i === etappe && g.reise.t > 1) { S.ab = true; P.cmd({ c: 'helm.schnellsprung' }); return true; }
  return false;
};
fall({ id: 'l5', name: 'L5 Schnellsprung', variante: 'Abbruch in der 1. Etappe (G 1 s nach dem Start): Landung im Gürtel, F zurück, neu', lektion: 4, erwartet: ['l5_nach_hin'], u: abbruchIn(0) });
fall({ id: 'l5', name: 'L5 Schnellsprung', variante: 'Abbruch im Zwischenhalt (G im Gürtel, 1 s nach dem ersten Hop): letzter Hop läuft noch, Ankunft in B-7 als Abbruch', lektion: 4, u: abbruchIn(1), bem: 'Abbruch im letzten Hop: die Reise gilt als abgeschlossen (Meldung abgeschlossen), L5 läuft normal weiter' });

// L6 Andocken aus drei Anflugabständen (Szene 2000 x 1400, Liegeplatz (700,700): größter Abstand erreichbar ~1420)
for (const [dd, nn] of [[300, 300], [800, 800], [1400, 1400]]) fall({ id: 'l6', name: 'L6 Andocken', variante: `Anflug aus ${nn} Abstand zum Liegeplatz`, lektion: 5, u: (P, S, id) => {
  if (id !== 'l6_dock') return false;
  if (!S.f6) {
    S.f6 = true; const dk = dockPos(); const w = [0.45, -0.45, 0.1][S.seedIndex % 3];
    const x = clamp(dk.x + dd * Math.cos(w), 60, 1940), y = clamp(dk.y + dd * Math.sin(w), 60, 1340);
    teleport(P, x, y, Math.atan2(dk.y - y, dk.x - x) + (S.rng.range(-0.5, 0.5)), 1); S.f6abstand = Math.round(dist(x, y, dk.x, dk.y));
  }
  return false;
} });

// ---------- Ein Lauf ----------
// Rückgabe: { ok, t, fehler, frueh, hinweise, treffer, besucht, endSchritt, grund, odas, spiel }
function lauf(f, seed, o) {
  o = o || {};
  const P = Sim.partie('training_fliegen', { seed }); const g = P.g;
  const rng = makeRng((seed * 2654435761) >>> 0);
  const S = { rng, reaktion: 0.6 + rng.range(0, 1.4), schrittAb: 0, opt: { uebersteuern: null, schnellspieler: !!f.schnellspieler }, seedIndex: seed - 1, brockenN: 0 };
  if (f.u) S.opt.uebersteuern = (P2, S2, id) => f.u(P2, S2, id);
  const K = Sim.SKRIPTE.training_fliegen;
  const me0 = g.missionEvent.bind(g); g.missionEvent = (n, d) => { if (n === 'asteroid') S.brockenN++; return me0(n, d); };
  const hinweisTexte = Sim.hilfen.hinweisTexteDes(g);
  const R = { ok: false, t: null, fehler: 0, frueh: [], hinweise: [], treffer: 0, besucht: [], endSchritt: null, grund: '', odas: P.odas, spiel: null, ff: null };
  let letzter = null; let schrittT0 = 0; let lekT0 = null; let odaN = 0; const t0 = g.time; const maxS = o.maxS || 2400; const lekMax = o.lekMax || 700;
  const zielPrefix = f.lektion < 5 ? LEKTIONEN[f.lektion + 1] : null;
  const T = () => g.arena && g.arena.training;
  let ffL5Heim = false, ffL6VorHeim = false;
  while (g.time - t0 < maxS) {
    K.schritt(P, S); g.step();
    const stage = g.mission.state.stage;
    if (stage !== letzter) {
      letzter = stage; schrittT0 = g.time;
      if (stage && stage.startsWith(LEKTIONEN[f.lektion]) && lekT0 == null) { lekT0 = g.time; S.brockenN = 0; }
      if (lekT0 != null && stage && !R.besucht.includes(stage)) R.besucht.push(stage);
      if (stage === 'l5_heim') ffL5Heim = true;
      if (stage === 'l6_dock' && !ffL5Heim) ffL6VorHeim = true;
    }
    if (lekT0 != null) {
      for (; odaN < P.odas.length; odaN++) if (hinweisTexte.has(P.odas[odaN].text)) { const h = { nach: +(P.odas[odaN].t - schrittT0).toFixed(1), schritt: letzter, text: P.odas[odaN].text }; R.hinweise.push(h); if (h.nach < 19.5) R.frueh.push(h); }
      if (zielPrefix && stage && stage.startsWith(zielPrefix)) { R.ok = true; R.t = +(g.time - lekT0).toFixed(1); break; }
      if (!zielPrefix && T() && T().gemeldet) { R.ok = true; R.t = +(g.time - lekT0).toFixed(1); break; }
      if (g.time - lekT0 > lekMax) { R.grund = 'Hänger: Lektion nach ' + lekMax + ' s nicht gelöst'; break; }
    } else odaN = P.odas.length;
    if (g.phase !== 'play') { R.grund = 'Phase ' + g.phase; break; }
  }
  R.fehler = g.errors; R.treffer = S.brockenN; R.verzoegert = S.f2w || null; R.endSchritt = g.mission.state.stage;
  if (!R.ok && !R.grund) R.grund = 'Hänger: kein Ende nach ' + maxS + ' s';
  R.ff = f.pruefe === 'ffbeleg' ? { heimBetreten: ffL5Heim, l6VorHeim: ffL6VorHeim } : null;
  R.ziele = Sim.hilfen && require('../server/sim/training-erkennung.js').ziele(g);
  return R;
}

// ---------- Auswertung ----------
const median = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : null; };
function bewerte(f, runs) {
  const gel = runs.filter((r) => r.ok);
  const fehler = runs.reduce((a, r) => a + r.fehler, 0);
  const frueh = runs.reduce((a, r) => a + r.frueh.length, 0);
  const probleme = [];
  if (gel.length < runs.length) probleme.push(`${runs.length - gel.length} HÄNGER (${[...new Set(runs.filter((r) => !r.ok).map((r) => r.endSchritt))].join(',')})`);
  if (fehler) probleme.push('g.errors ' + fehler);
  if (frueh) probleme.push(frueh + 'x Hinweis vor 20 s');
  const treffer = runs.reduce((a, r) => a + r.treffer, 0);
  if (treffer && !f.treffer) probleme.push(treffer + ' unerwartete Brockentreffer');
  if (f.mussTreffer && runs.some((r) => !r.treffer)) probleme.push('Variante griff nicht (kein Treffer)');
  if (f.hinweis) { const n = runs.filter((r) => r.hinweise.some((h) => h.text.includes(f.hinweis))).length; if (n < runs.length) probleme.push(`erwarteter Hinweis "${f.hinweis}" fehlte (${n}/${runs.length})`); }
  if (f.erwartet) for (const s of f.erwartet) { const n = runs.filter((r) => r.besucht.includes(s)).length; if (n < runs.length) probleme.push(`Fehlerweg nicht betreten: ${s} (${n}/${runs.length})`); }
  if (f.pruefe === 'ffbeleg') { const schlecht = runs.filter((r) => r.ff && (!r.ff.heimBetreten || r.ff.l6VorHeim)).length; if (schlecht) probleme.push('F,F hat L5 abgeschlossen oder l5_heim nicht betreten: ' + schlecht); }
  const zeiten = gel.map((r) => r.t);
  const hint = runs.reduce((a, r) => a + r.hinweise.length, 0);
  const bem = [];
  if (f.bem) bem.push(f.bem);
  if (f.treffer && treffer) bem.push(`Brockentreffer in ${runs.filter((r) => r.treffer).length}/${runs.length} Läufen (${treffer}, nur Schild, Lektion trotzdem gelöst)`);
  const vz = runs.filter((r) => r.verzoegert); if (vz.length) bem.push(`Brockensatz erschien erst nach dem Wegfliegen (Schiff im Weg, Stopp bei ${vz.map((r) => r.verzoegert.x + ',' + r.verzoegert.y).join(' / ')}) in ${vz.length}/${runs.length} Läufen`);
  if (hint) bem.push(hint + ' Hinweise nach >= 20 s');
  const besucht = [...new Set([].concat(...runs.map((r) => r.besucht)))].filter((s) => /neu|wieder|nach|guertel|fehl|versuch|heim/.test(s));
  if (besucht.length) bem.push('Schritte ' + besucht.join(' '));
  return { ok: probleme.length === 0, probleme, zeile: { fall: f.name, variante: f.variante, seeds: runs.length, ergebnis: probleme.length === 0 ? `gelöst ${gel.length}/${runs.length}` : `gelöst ${gel.length}/${runs.length} - PROBLEM`, zeit: zeiten.length ? `${median(zeiten)} s (${Math.min(...zeiten)}-${Math.max(...zeiten)})` : '-', bem: bem.concat(probleme).join('; ') } };
}

// ---------- Länge, Warteschlange und Latenz des Normaldurchlaufs (Client-Modell) ----------
// TRA-03 Nacharbeit 2: Die Zeilen des Normaldurchlaufs laufen durch den Nachbau der Client-Schlange (tools/oda-client-modell.js, nach public/js/hud.js pushOda und update). Gespeist wird mit ALLEN Zeilen, die der Client
// bekäme: jede g.oda des Servers (Buch, Spielzeilen wie Erstbesuch und Reise, soweit das Training sie nicht stumm schaltet), ohne „Abzeichen erreicht: …“ (blendet der Client aus). Selbst erzeugte Zeilen des Clients
// (sceneWait, enternFrei, lore) gibt es im Fliegen-Training nicht (siehe oda-client-modell.js).
// Zwei Spielerprofile:
//   lesend         handelt in einem Schritt mit neuer Anweisung erst, wenn deren Zeile im Client voll getippt ist, plus 2 s (sim-training.js liestAmClient)  -> harte Prüfung: 0 verdrängte und 0 als gleicher Text verworfene Zeilen,
//                  Latenz Push -> Anzeige der ersten Zeile jedes Lektionsstarts höchstens LATENZ_START_MAX s
//   schnellspieler handelt ohne zu lesen (0,6-2 s nach jedem Schritt)  -> nur berichtet; Ziel: keine verlorene Bestätigung eines Pflichtziels (ok.*)
const LESE_ZEICHEN_S = 15;
const LATENZ_START_MAX = 2;   // s: Latenz Push -> Beginn der Anzeige der ersten Zeile eines Lektionsstarts (lesender Spieler)
const { OdaClient } = require('./oda-client-modell.js');
const BUCHTEXTE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content', 'regiebuecher', 'tra_fliegen.regiebuch.json'), 'utf8')).texte;
const SCHLUESSEL = Object.fromEntries(Object.entries(BUCHTEXTE).map(([k, t]) => [t, k]));   // Text -> Schlüssel (ok.*, ansage.*, ...)
const PFLICHT = /^ok\.|^ansage\./;   // Bestätigungen der Ziele (zugleich Anweisung) und Zusatzzeilen: wer sie verliert, verliert Erklärung
function odaClientLauf(P, S, g, client) {   // nach jedem g.step(): neue Zeilen speisen, den Client einen Takt weiterlaufen lassen
  if (S.odaFeed == null) S.odaFeed = 0;
  for (; S.odaFeed < P.odas.length; S.odaFeed++) { const o = P.odas[S.odaFeed]; if (!/^Abzeichen erreicht/.test(o.text)) client.speisen(o.t, o.text); }
  client.tick(g.time);
}
function laenge(seeds, o) {   // o.schnellspieler: der Ersatz liest nicht (Profil Schnellspieler)
  const ergebnisse = [];
  for (const seed of seeds) {
    const P = Sim.partie('training_fliegen', { seed }); const g = P.g;
    const client = new OdaClient();
    const rng = makeRng((seed * 2654435761) >>> 0); const S = { rng, reaktion: 0.6 + rng.range(0, 1.4), schrittAb: 0, opt: o && o.schnellspieler ? { schnellspieler: true } : null, client };
    const K = Sim.SKRIPTE.training_fliegen; const T = () => g.arena.training;
    const t0 = g.time; const lek = {}; let letzterLek = null; let fertigT = null;
    while (g.time - t0 < 2400) {
      K.schritt(P, S); g.step(); odaClientLauf(P, S, g, client);
      const st = g.mission.state.stage; const l = st && /^l\d_/.test(st) ? st.slice(0, 2) : null;
      if (l && l !== letzterLek) { letzterLek = l; lek[l] = g.time - t0; }
      if (T().versuch === 1 && T().gemeldet) { fertigT = g.time - t0; break; }
    }
    if (fertigT == null) { ergebnisse.push({ seed, fehl: true }); continue; }
    for (let t = g.time; (client.cur || client.q.length) && t < g.time + 600; t += 1 / 30) client.tick(t);   // den Rest ausschreiben lassen
    const zeilen = client.zeilen.filter((z) => z.t - t0 <= fertigT && !/^Training geschafft/.test(z.text));
    const gezeigt = zeilen.filter((z) => z.status === 'gezeigt');
    const zeichen = zeilen.reduce((a, z) => a + z.text.length, 0);
    const grenzen = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6'];
    const proLek = grenzen.map((l, i) => {
      const a = lek[l]; const b = i < 5 ? lek[grenzen[i + 1]] : fertigT; const z = zeilen.filter((x) => x.t - t0 >= a && x.t - t0 < b);
      const erste = zeilen.find((x) => x.t - t0 >= a - 0.05);   // erste Zeile des Lektionsstarts
      return { l, spiel: +(b - a).toFixed(1), zeilen: z.length, lese: +(z.reduce((s, x) => s + x.text.length, 0) / LESE_ZEICHEN_S).toFixed(1), startLatenz: erste && erste.start != null ? +(erste.start - erste.t).toFixed(1) : null, startText: erste ? erste.text.slice(0, 40) : null, startStatus: erste ? erste.status : null };
    });
    const verloren = [].concat(client.verdraengt.map((v) => ({ art: 'verdrängt', t: v.t - t0, text: v.text })), client.doppelt.map((v) => ({ art: 'doppelt', t: v.t - t0, text: v.text }))).filter((v) => v.t <= fertigT);
    const lat = gezeigt.map((z) => z.start - z.t);
    ergebnisse.push({ zz: zeilen.map((z) => [+(z.t - t0).toFixed(1), z.start == null ? null : +(z.start - t0).toFixed(1), z.ende == null ? null : +(z.ende - t0).toFixed(1), z.status, (SCHLUESSEL[z.text] || z.text.slice(0, 20))]), seed, spiel: +fertigT.toFixed(1), zeilen: zeilen.length, zeichen, lese: +(zeichen / LESE_ZEICHEN_S).toFixed(1), anzeige: +gezeigt.reduce((a, z) => a + (z.ende - z.start), 0).toFixed(1),
      verworfen: verloren.filter((v) => v.art === 'verdrängt').length, doppelt: verloren.filter((v) => v.art === 'doppelt').length, verdraengt: verloren.filter((v) => v.art === 'verdrängt').map((v) => ({ t: v.t, text: v.text })), gleich: verloren.filter((v) => v.art === 'doppelt').map((v) => ({ t: v.t, text: v.text })),
      verlorenPflicht: verloren.filter((v) => PFLICHT.test(SCHLUESSEL[v.text] || '')).map((v) => ({ art: v.art, t: v.t, schluessel: SCHLUESSEL[v.text] })),
      maxWarte: +Math.max(0, ...lat).toFixed(1), maxVoll: +Math.max(0, ...gezeigt.map((z) => (z.voll == null ? z.start : z.voll) - z.t)).toFixed(1), proLek, fehler: g.errors,
      anzeigeEnde: gezeigt.length ? +(gezeigt[gezeigt.length - 1].ende - t0).toFixed(1) : 0, odas: zeilen.map((z) => ({ t: z.t - t0, text: z.text })) });
  }
  return ergebnisse;
}
// Harte Prüfung für den lesenden Spieler: im Normaldurchlauf geht KEINE Zeile verloren (verdrängt, als gleicher Text verworfen) und jede erste Zeile eines Lektionsstarts erscheint höchstens LATENZ_START_MAX s nach dem Push.
function verlorenePruefen(ergebnisse) {
  const probleme = [];
  for (const e of ergebnisse) {
    if (e.fehl) { probleme.push('Seed ' + e.seed + ': Normaldurchlauf ohne Abzeichen'); continue; }
    if (e.verworfen) probleme.push('Seed ' + e.seed + ': ' + e.verworfen + ' verdrängte Zeile(n): ' + e.verdraengt.map((v) => v.t.toFixed(0) + ' s ' + v.text.slice(0, 40)).join(' | '));
    if (e.doppelt) probleme.push('Seed ' + e.seed + ': ' + e.doppelt + ' Zeile(n) als gleicher Text verworfen: ' + e.gleich.map((v) => v.t.toFixed(0) + ' s ' + v.text.slice(0, 40)).join(' | '));
    for (const l of e.proLek) if (l.startLatenz == null || l.startLatenz > LATENZ_START_MAX) probleme.push('Seed ' + e.seed + ': Lektionsstart ' + l.l + ' erscheint ' + (l.startLatenz == null ? 'nie (' + l.startStatus + ')' : l.startLatenz + ' s') + ' nach dem Push (' + l.startText + ')');
  }
  return probleme;
}
function laengeText(ergebnisse, schnellEr) {
  const ok = ergebnisse.filter((e) => !e.fehl); const md = (k) => median(ok.map((e) => e[k]));
  const L = [];
  L.push(`Normaldurchlauf, lesender Spieler (Mensch-Ersatz am Client-Modell, ${ergebnisse.length} Seeds, ${ok.length} bis zum Abzeichen, g.errors ${ok.reduce((a, e) => a + e.fehler, 0)}):`);
  L.push('');
  L.push('| Größe | Median | min-max |');
  L.push('|---|---|---|');
  const mm = (k) => `${Math.min(...ok.map((e) => e[k]))}-${Math.max(...ok.map((e) => e[k]))}`;
  L.push(`| Spielzeit bis Abzeichen (liest die Anweisung zu Ende, plus 2 s) | ${md('spiel')} s (${(md('spiel') / 60).toFixed(1)} min) | ${mm('spiel')} s |`);
  L.push(`| ODA-Zeilen | ${md('zeilen')} | ${mm('zeilen')} |`);
  L.push(`| Zeichen aller ODA-Zeilen | ${md('zeichen')} | ${mm('zeichen')} |`);
  L.push(`| Lesezeit bei ${LESE_ZEICHEN_S} Zeichen/s | ${md('lese')} s (${(md('lese') / 60).toFixed(1)} min) | ${mm('lese')} s |`);
  L.push(`| Anzeigedauer im Client (Nachbau von HUD.update) | ${md('anzeige')} s (${(md('anzeige') / 60).toFixed(1)} min) | ${mm('anzeige')} s |`);
  L.push(`| Ende der letzten ODA-Anzeige | ${md('anzeigeEnde')} s | ${mm('anzeigeEnde')} s |`);
  L.push(`| größte Latenz Push -> Beginn der Anzeige (irgendeine Zeile) | ${md('maxWarte')} s | ${mm('maxWarte')} s |`);
  L.push(`| größte Latenz Push -> voll getippt | ${md('maxVoll')} s | ${mm('maxVoll')} s |`);
  L.push(`| verdrängte Zeilen (mehr als 6 wartend) | ${md('verworfen')} | ${mm('verworfen')} |`);
  L.push(`| als gleicher Text verworfene Zeilen | ${md('doppelt')} | ${mm('doppelt')} |`);
  L.push('');
  L.push(`Latenz Push -> Beginn der Anzeige der ersten Zeile eines Lektionsstarts (Grenze ${LATENZ_START_MAX} s), je Lektion Median/Maximum über die Seeds:`);
  L.push('');
  L.push('| Lektion | Median s | Maximum s |');
  L.push('|---|---|---|');
  for (let i = 0; i < 6; i++) { const a = ok.map((e) => e.proLek[i].startLatenz).filter((x) => x != null); L.push(`| L${i + 1} | ${median(a)} | ${a.length ? Math.max(...a) : '-'} |`); }
  L.push('');
  L.push('Je Lektion (Median über die Seeds): Spielzeit der Lektion, ODA-Zeilen, Lesezeit bei ' + LESE_ZEICHEN_S + ' Zeichen/s:');
  L.push('');
  L.push('| Lektion | Spielzeit s | ODA-Zeilen | Lesezeit s |');
  L.push('|---|---|---|---|');
  for (let i = 0; i < 6; i++) { const a = ok.map((e) => e.proLek[i]); L.push(`| L${i + 1} | ${median(a.map((x) => x.spiel))} | ${median(a.map((x) => x.zeilen))} | ${median(a.map((x) => x.lese))} |`); }
  if (schnellEr && schnellEr.length) {
    const s = schnellEr.filter((e) => !e.fehl); const ms = (k) => median(s.map((e) => e[k]));
    L.push('');
    L.push(`Profil Schnellspieler (handelt ohne zu lesen, 0,6-2 s nach jedem Schritt; berichtet, nicht geprüft; ${schnellEr.length} Seeds): Spielzeit ${ms('spiel')} s (${Math.min(...s.map((e) => e.spiel))}-${Math.max(...s.map((e) => e.spiel))}), größte Latenz Push -> Anzeige ${ms('maxWarte')} s (max ${Math.max(...s.map((e) => e.maxWarte))}), `
      + `verdrängt ${s.map((e) => e.verworfen).join('/')}, als gleich verworfen ${s.map((e) => e.doppelt).join('/')} (je Seed); Lektionsstart-Latenz Maximum je Lektion ${[0, 1, 2, 3, 4, 5].map((i) => 'L' + (i + 1) + ' ' + Math.max(...s.map((e) => e.proLek[i].startLatenz == null ? 0 : e.proLek[i].startLatenz))).join(', ')} s.`);
    const verl = [].concat(...s.map((e) => e.verlorenPflicht.map((v) => 'Seed ' + e.seed + ' ' + v.t.toFixed(0) + ' s ' + v.schluessel + ' (' + v.art + ')')));
    L.push(`Verlorene Zeilen mit Bestätigung eines Ziels oder Zusatzzeile (ok.*, ansage.*) beim Schnellspieler: ${verl.length ? verl.join('; ') : 'keine'}.`);
    const alleVerl = [].concat(...s.map((e) => e.verdraengt.concat(e.gleich).map((v) => 'Seed ' + e.seed + ' ' + v.t.toFixed(0) + ' s ' + (SCHLUESSEL[v.text] || v.text.slice(0, 30)))));
    if (alleVerl.length) L.push('Alle verlorenen Zeilen des Schnellspielers: ' + alleVerl.join('; ') + '.');
  }
  return L.join('\n');
}

// ---------- Hauptprogramm ----------
function main(argv) {
  const arg = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
  const schnell = argv.includes('--schnell');
  const n = Number(arg('--seeds', schnell ? 1 : 3));
  const filter = arg('--fall', null);
  const aus = arg('--aus', 'C:/Users/Luciu/AppData/Local/Temp/claude/s/896693343320/scratchpad/tra03-sackgassen.md');
  const t0 = Date.now();
  let faelle = FAELLE;
  if (schnell) faelle = FAELLE.filter((f) => /Stopp \(X\) bei 250|falscher Ring|F,F-Weg|Route verfällt|Abbruch in der 1/.test(f.variante));
  else if (filter && filter !== 'laenge') faelle = FAELLE.filter((f) => f.id.startsWith(filter));
  const tabelle = []; let schlecht = 0; const details = [];
  const seeds = Array.from({ length: n }, (_, i) => i + 1);
  if (!(filter === 'laenge')) for (const f of faelle) {
    const runs = Array.from({ length: Math.max(n, schnell ? 0 : f.mind || 0) }, (_, i) => lauf(f, i + 1));
    const b = bewerte(f, runs); tabelle.push(b.zeile); if (!b.ok) { schlecht++; for (const r of runs.filter((x) => !x.ok)) details.push(`${f.name} / ${f.variante}: Hänger in ${r.endSchritt} (${r.grund}), Ziele ${(r.ziele || []).join(',')}`); }
    if (!schnell) console.error(`${b.ok ? 'ok  ' : 'FEHL'} ${f.name} | ${f.variante} | ${b.zeile.zeit}${b.ok ? '' : ' | ' + b.probleme.join('; ')}`);
  }
  let text = '';
  if (tabelle.length) {
    text += '| Fall | Variante | Seeds | Ergebnis | Zeit | Bemerkung |\n|---|---|---|---|---|---|\n';
    for (const z of tabelle) text += `| ${z.fall} | ${z.variante} | ${z.seeds} | ${z.ergebnis} | ${z.zeit} | ${z.bem.replace(/\|/g, '/')} |\n`;
  }
  let verloren = [];
  if (!schnell && (!filter || filter === 'laenge')) {
    const erg = laenge(Array.from({ length: 10 }, (_, i) => i + 1)); verloren = verlorenePruefen(erg);
    const schnellEr = laenge(Array.from({ length: 10 }, (_, k) => k + 1), { schnellspieler: true });
    text += '\n' + laengeText(erg, schnellEr) + '\n';
  } else if (schnell) verloren = verlorenePruefen(laenge([1]));   // kurzer Teil der Kette: ein Seed Normaldurchlauf, 0 verdrängte Zeilen
  schlecht += verloren.length; for (const v of verloren) details.push('Länge: ' + v);
  const fuss = `\nRechenzeit ${((Date.now() - t0) / 1000).toFixed(0)} s, ${tabelle.length} Fälle, ${n} Seed(s), Probleme: ${schlecht}\n` + (details.length ? details.join('\n') + '\n' : '');
  console.log(text + fuss);
  if (!schnell && !filter) { try { fs.writeFileSync(aus, text + fuss); } catch (e) { console.error('Datei nicht geschrieben: ' + e.message); } }
  process.exit(schlecht ? 1 : 0);
}
module.exports = { FAELLE, lauf, bewerte, laenge, verlorenePruefen };
if (require.main === module) main(process.argv.slice(2));
