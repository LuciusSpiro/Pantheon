'use strict';
// Schnellsprung (Spieltest 2026-10-12): mehrere Sektoren in einem Zug. Der Captain wählt auf der Sternkarte einen Sektor, in dem die Crew
// schon war (sprung.selectDest legt die Route an: reisePlan { ziel, hops }), der Steuermann löst „Faltsprung“ (ein Hop, helm.jump) oder
// „Schnellsprung“ (alle Hops, helm.schnellsprung) aus. Nur bekannte Strecken: jeder Zwischensektor ist erkundet, jede Boje bekannt und offen.
//   - Je Hop `reise.hopZeit` Sekunden (4). Jede Ankunft läuft wie ein echter Sprung (sprung.springeNach): Szene, Ankunft am Gegen-Sprungpunkt,
//     Erstbesuch, Boje gefunden, Ereignis `jumped` – die Kampagne merkt keinen Unterschied.
//   - Abbruch (helm.schnellsprung während der Reise): der laufende Hop wird sofort beendet; die Lerche steht an der Boje des nächsten
//     Sektors, als wäre sie natürlich hineingesprungen.
//   - Abfangen: Nach jeder Ankunft würfelt die Region (Fraktion des Hexes): feindlich viel, neutral wenig (wächst mit jedem ereignislosen Hop),
//     befreundet nie. Abgefangen heißt: Reise endet, die Lerche steht mitten im Sektor, Jäger greifen an.
//   Zustand: game.reisePlan | null, game.reise | null, game._reiseOhne (ereignislose Hops am Stück)
const Locations = require('../../shared/locations.js');
const Crew = require('./crew.js');   // BOT-01 A2: Zählung über crew.js (Köpfe/Verbundene)
const Sektoren = require('../../shared/sektoren.js');
const ReiseEreignis = require('./reise-ereignis.js');   // SUND-03 D
const Besitz = require('./besitz.js');   // SUND-01 D: aktueller Besitzer statt statischer Hex-Fraktion (ohne Overlay identisch)

let sprungMod = null;
const sprung = () => sprungMod || (sprungMod = require('./sprung.js'));
// TRA-03 Nacharbeit 2: ein Trainingsmodus mit odaKommentareAus (Fliegen-Training) spricht nur mit seinem Buch: die Spielzeilen des Schnellsprungs (Start, abgeschlossen, abgebrochen) entfallen dort
const trainingStumm = (game) => require('./training.js').odaKommentareAus(game);
let spaceMod = null;
const space = () => spaceMod || (spaceMod = require('./space.js'));
// TRA-01 D: game.reiseWerte (Training, nur Tabelle TRAININGSMODI in training.js) überlagert game.C.reise je Partie; Reise.reset leert es
const RC = (game) => (game.reiseWerte ? Object.assign({}, game.C && game.C.reise, game.reiseWerte) : (game.C && game.C.reise) || {});
const hexOf = (game) => Sektoren.hexVonOrt(game.ship.scene);

function fraktionArt(game, hex) {
  return (RC(game).fraktionArt || {})[Besitz.besitzer(game, hex)] || 'neutral';
}

// Route über erkundete Hexe und bekannte, offene Kanten (Breitensuche). -> [Hex …] ab dem ersten Hop bis zum Ziel | null
function planen(game, vonHex, zielHex) {
  const ex = game.explore;
  if (!vonHex || !zielHex || vonHex === zielHex || !ex.hexErkundet(zielHex)) return null;
  const prev = { [vonHex]: null }; const q = [vonHex];
  while (q.length) {
    const h = q.shift();
    if (h === zielHex) break;
    for (const n of Sektoren.nachbarn(h)) {
      if (n in prev || !Sektoren.spielbar(n) || Sektoren.istLeerraum(n) || !ex.hexErkundet(n) || !Sektoren.hatSzene(n) || !sprung().tutorialZielErlaubt(game, n)) continue;
      const id = Sektoren.kanteId(h, n);
      if (!ex.bojeBekannt(id) || !ex.kanteOffen(id)) continue;
      prev[n] = h; q.push(n);
    }
  }
  if (!(zielHex in prev)) return null;
  const out = [];
  for (let h = zielHex; h && h !== vonHex; h = prev[h]) out.unshift(h);
  return out;
}

// Weiche Route (nur für die Zielwahl, kein Schnellsprung): kürzester Weg über bekannte, offene Kanten – Zwischensektoren dürfen noch
// unerkundet sein. Im Tutorial gelten die Ort-Links (Boje muss nicht bekannt sein). -> [Hex …] ab dem ersten Hop | null
function weich(game, vonHex, zielHex, ortLinks) {
  const ex = game.explore;
  if (!vonHex || !zielHex || vonHex === zielHex) return null;
  const prev = { [vonHex]: null }; const q = [vonHex];
  while (q.length) {
    const h = q.shift();
    if (h === zielHex) break;
    for (const n of Sektoren.nachbarn(h)) {
      if (n in prev || !Sektoren.spielbar(n) || Sektoren.istLeerraum(n) || !sprung().tutorialZielErlaubt(game, n)) continue;
      if (!Sektoren.hatSzene(h) || !Sektoren.hatSzene(n)) continue;
      const a = Sektoren.ortVonHex(h), b = Sektoren.ortVonHex(n);
      const id = Sektoren.kanteId(h, n);
      const frei = ortLinks ? (ex.isLinked(a, b) && ex.known.has(b)) : (ex.bojeBekannt(id) && ex.kanteOffen(id));   // Tutorial: nur über bekannte Orte (nicht über „Unbekanntes Signal“)
      if (!frei) continue;
      prev[n] = h; q.push(n);
    }
  }
  if (!(zielHex in prev)) return null;
  const out = [];
  for (let h = zielHex; h && h !== vonHex; h = prev[h]) out.unshift(h);
  return out;
}

// Nach einem normalen Sprung: die Route rückt nach, wenn die Lerche genau den nächsten Hop gesprungen ist, sonst verfällt sie
function nachSprung(game, nachHex) {
  const p = game.reisePlan;
  if (!p) return;
  if (p.hops[0] === nachHex) { p.hops.shift(); if (!p.hops.length) game.reisePlan = null; } else game.reisePlan = null;
}

function planGueltig(game) {
  const p = game.reisePlan; const here = hexOf(game);
  if (!p) return null;
  if (!here || !p.hops.length || !Sektoren.sindNachbarn(here, p.hops[0])) { game.reisePlan = null; return null; }
  return p;
}

// Steuermann: starten bzw. abbrechen. -> Fehlertext | null
function befehl(game) {
  if (game.reise) { game.reise.abbruch = true; return null; }
  const p = planGueltig(game);
  const j = game.ship.jump;
  if (!p) return 'Keine Route gewählt – der Captain wählt auf der Sternkarte einen Sektor, in dem ihr schon wart.';
  if (!j.ready) return j.blockedReason || 'Sprungantrieb lädt noch.';
  if (j.dest !== Sektoren.ortVonHex(p.hops[0])) return 'Erst zum Sprungpunkt Richtung ' + Sektoren.hexName(p.hops[0]) + ' fliegen.';
  game.reise = { hops: p.hops.slice(), i: 0, t: 0, ziel: p.ziel, abbruch: false };
  game.emit('sfx', { name: 'jump_charge' });
  game.emit('schnellsprung', { phase: 'start', n: p.hops.length });
  if (!trainingStumm(game)) game.oda(`Schnellsprung: ${p.hops.length} Sektor${p.hops.length === 1 ? '' : 'en'} bis ${Sektoren.hexName(p.hops[p.hops.length - 1])}. Steuer: G bricht ab.`, null);
  return null;
}

function stop(game, text) {
  const r = game.reise; game.reise = null;
  if (text) game.oda(text, null);
  game.emit('schnellsprung', { phase: 'ende', i: r ? r.i : 0 });
}

function update(game, dt) {
  ReiseEreignis.update(game, dt);   // SUND-03 D: Vorlauf und Eintreffen der angekündigten Gefahren (auch ohne Schnellsprung)
  const r = game.reise;
  if (!r) { planGueltig(game); return; }
  r.t += dt;
  if (!r.abbruch && r.t < (RC(game).hopZeit || 4)) return;
  hop(game, r);
}

function befreiungHalt(game, hex) {
  try { return require('./faden-szene.js').befreiungHalt(game, hex); } catch (e) { if (game.countError) game.countError('reise-befreiung', e); return null; }
}
function hinterhaltHalt(game, hex) {
  try { return require('./faden-hinterhalt.js').halt(game, hex); } catch (e) { if (game.countError) game.countError('reise-hinterhalt', e); return null; }
}
function hop(game, r) {
  const here = hexOf(game); const next = r.hops[r.i];
  const ort = Sektoren.hatSzene(next) ? Sektoren.ortVonHex(next) : null;
  const grund = !here || !next ? 'Kein Sprungpunkt dorthin.' : sprung().hexGrund(game, here, next) || (ort && (game.mission.destBlocked(ort) || game.mission.jumpBlocked(ort)));   // GEG-01 D: jeder Hop prüft auch destBlock
  if (grund || !ort) { game.reisePlan = null; return stop(game, `Schnellsprung beendet: ${grund || 'Ziel nicht erreichbar.'}`); }
  const ereignis = sprung().springeNach(game, ort);   // SUND-03 D: Reise-Ereignis dieses Hops (reise-ereignis.js) oder null
  r.i++; r.t = 0;
  if (game.reisePlan) nachSprung(game, next);
  if (game.simSzene) { game.reisePlan = null; return stop(game, null); }   // SUND-02a A2: Feindkontakt (Sim-Szene) beendet den Schnellsprung wie ein Abfangen
  if (ereignis) return stop(game, `Schnellsprung unterbrochen: ${ereignis.kurz}`);   // SUND-03 D: ein Reise-Ereignis bricht ab; die Rest-Route bleibt gewählt (Faltsprung setzt sie fort), das Abfangen wird in diesem Hop nicht gewürfelt (kein zweites Ereignis)
  const halt = befreiungHalt(game, next) || hinterhaltHalt(game, next);   // SUND-04a-2 Welle 4 (S4): am Ort eines wartenden Befreiungs-Beats haelt der Schnellsprung an; BEA-03: ebenso am Sektor eines wartenden Hinterhalts (ohne FAEDEN=1 immer null)
  if (halt) return stop(game, halt);   // BEA-03: der Halt kommt VOR dem Abfangen (kein Zufallswurf, kein Doppelkampf aus Zufalls-Jaegern und Szenen-Gegnern); ohne Halt bleibt der Ablauf unveraendert
  if (abfangen(game, next)) { game.reisePlan = null; return stop(game, null); }
  if (r.abbruch || r.i >= r.hops.length) {   // (die Rest-Route bleibt bei einem Abbruch gewählt: Faltsprung setzt sie fort)
    if (trainingStumm(game)) return stop(game, null);   // TRA-03 Nacharbeit 2: im Fliegen-Training sagt das Buch, dass die Reise zu Ende ist
    return stop(game, r.i >= r.hops.length ? `Schnellsprung abgeschlossen: ${Sektoren.hexName(next)}.` : `Schnellsprung abgebrochen: ${Sektoren.hexName(next)}.`);
  }
}

// Zufallsbegegnung beim Eintritt in `hex`: true = abgefangen (Jäger sind da, die Lerche steht mitten im Sektor)
function abfangen(game, hex) {
  const R = RC(game); const art = fraktionArt(game, hex);
  let p = 0;
  if (art === 'feind') p = R.feindChance != null ? R.feindChance : 0.5;
  else if (art === 'neutral') p = Math.min(R.neutralMax != null ? R.neutralMax : 0.6, (R.neutralChance != null ? R.neutralChance : 0.08) + (R.neutralPlus != null ? R.neutralPlus : 0.08) * (game._reiseOhne || 0));
  const treffer = game.rng.chance(p);   // der Wurf wird immer gezogen (game.rng bleibt wie ohne Reise-Ereignisse)
  if (!treffer || !ReiseEreignis.abstandFrei(game)) { game._reiseOhne = (game._reiseOhne || 0) + 1; return false; }   // SUND-03 D-Fix2: nie näher als 3 Sprünge nach einem Reise-Ereignis
  game._reiseOhne = 0;
  ReiseEreignis.abfangenVermerken(game);   // SUND-03 D: das Abfangen zählt für den Abstand der Reise-Ereignisse (höchstens 1 je 3 Sprünge)
  const loc = Locations.get(game.ship.scene); const sc = loc.scene; const ship = game.ship;
  ship.x = Math.round(sc.w / 2); ship.y = Math.round(sc.h / 2); ship.vx = 0; ship.vy = 0; ship.speed = 0;
  const n = Math.max(R.jaegerMin || 2, Math.min(R.jaegerMax || 4, Crew.koepfe(game) + 1));
  const w0 = game.rng.range(-Math.PI, Math.PI);
  for (let i = 0; i < n; i++) {
    const a = w0 + (i - (n - 1) / 2) * 0.35;
    const e = space().spawnEnemy(game, 'raider', { x: ship.x + Math.cos(a) * (R.abstand || 650), y: ship.y + Math.sin(a) * (R.abstand || 650), facing: a + Math.PI, tag: 'abfang' });
    if (e) e.eingesprungen = true;
  }
  game.emit('schnellsprung', { phase: 'abgefangen', hex });
  game.oda(`Abgefangen im Sektor ${Sektoren.hexName(hex)}! ${n} Jäger greifen an.`, null);
  game.missionEvent('abgefangen', { hex, n });
  return true;
}

// Snapshot ship.reise (während der Reise) – Karte, Kartentisch und Steuer zeigen den Fortschritt
function snap(game) {
  const r = game.reise;
  if (!r) return null;
  return { i: r.i, n: r.hops.length, p: Math.min(1, Math.round(r.t / (RC(game).hopZeit || 4) * 100) / 100), von: r.i ? r.hops[r.i - 1] : hexOf(game), nach: r.hops[r.i], ziel: r.hops[r.hops.length - 1] };
}
function reset(game) { game.reisePlan = null; game.reise = null; game._reiseOhne = 0; game.reiseWerte = null; }

module.exports = { planen, weich, nachSprung, planGueltig, befehl, update, snap, reset, abfangen, fraktionArt };
