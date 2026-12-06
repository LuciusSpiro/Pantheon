'use strict';
// BOT-06 A: Rueckfrage des Servers (Action-Layer, Vertrag Bot-Befehle). "Livia, Sprung" per Sprache/Text fuehrt nicht aus, sondern fragt nach ("Sprung nach <Ziel>, bestaetigen?"); erst bot.bestaetigen
// ("Ja") fuehrt den gemerkten Befehl ueber den normalen Weg aus, bot.verwerfen ("Nein"), Ablauf (12 s) oder jeder andere Befehl desselben Spielers verwirft sie.
//   oeffnen(game, spieler, bot, befehl, args, quelle, daten)  speichert die Rueckfrage (je Spieler hoechstens eine, eine neue ersetzt die alte); daten: { an, dest, schnell?, art? } (art: falt | schnell | null, BOT-06 C1)
//   offen(game, spieler)                                      die offene Rueckfrage oder null (abgelaufene gelten als nicht offen und werden entfernt: Ablauf lazy beim naechsten Eingang, kein Tick)
//   bestaetigen(game, spieler) / verwerfen(game, spieler)     liefern die Rueckfrage (oder null) und schliessen sie
//   text(daten)                                               der Fragetext aus dem Zustand ("Sprung nach X, bestaetigen?", "Faltsprung nach X, bestaetigen?" bzw. "Schnellsprung nach X, n Spruenge, bestaetigen?")
// Zustand nur je Game in einer WeakMap, nie Modulzustand der Partie. Die Uhr ist austauschbar (setzeUhr), damit der Test den Ablauf ohne Warten pruefen kann. Schreibt nie Spielzustand.
const Locations = require('../../shared/locations.js');

const FRIST_MS = 12000;
const MAX_TEXT = 90;
const STAND = new WeakMap();   // game -> Map(spieler.id -> Rueckfrage)

let uhr = () => Date.now();
function setzeUhr(f) { uhr = typeof f === 'function' ? f : () => Date.now(); }

const karte = (game) => { let m = STAND.get(game); if (!m) { m = new Map(); STAND.set(game, m); } return m; };

function oeffnen(game, spieler, bot, befehl, args, quelle, daten) {
  const d = daten || {};
  const r = { spielerId: spieler.id, botId: bot.botId, befehl, args: Object.assign({}, args), quelle, an: d.an || null, dest: d.dest || null, schnell: d.schnell || null, art: d.art || null, bis: uhr() + FRIST_MS };
  karte(game).set(spieler.id, r);
  return r;
}

function offen(game, spieler) {
  const m = karte(game);
  const r = m.get(spieler.id);
  if (!r) return null;
  if (uhr() > r.bis) { m.delete(spieler.id); return null; }
  return r;
}

function verwerfen(game, spieler) {
  const r = offen(game, spieler);
  if (r) karte(game).delete(spieler.id);
  return r;
}
const bestaetigen = verwerfen;   // beide schliessen die Rueckfrage; was danach geschieht, entscheidet der Aufrufer (annahme.js)

const ortName = (id) => { const l = id && Locations.get(id); return l && l.name ? l.name : null; };
function text(r) {
  const einfach = ortName(r.dest);
  let t = null;
  if (r.schnell) {
    const z = ortName(r.schnell.ziel) || einfach;
    if (z) t = `Schnellsprung nach ${z}, ${r.schnell.hops.length} Sprünge, bestätigen?`;
  } else if (einfach) t = `${r.art === 'falt' ? 'Faltsprung' : 'Sprung'} nach ${einfach}, bestätigen?`;
  return t ? t.replace(/[\r\n]+/g, ' ').trim().slice(0, MAX_TEXT) : null;
}

module.exports = { oeffnen, offen, bestaetigen, verwerfen, text, setzeUhr, FRIST_MS };
