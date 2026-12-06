'use strict';
// Gemeinsame Bausteine der Befehls-Registries der Rolle navigation (navigation.js, sprung.js): die Fehlerantworten und die Vorpruefung vorab. Nur lesen.
const Station = require('../../sim/station.js');
const Lauf = require('../lauf.js');

const NICHT_JETZT = { ok: false, code: 'nicht_jetzt' };
const KEIN_ZIEL = { ok: false, code: 'kein_ziel' };
const KEINE_ROUTE = { ok: false, code: 'keine_route' };
const SYSTEM = { ok: false, code: 'system' };
const OK = { ok: true };

const maschineAus = (game) => { const st = game.ship.systems && game.ship.systems.engines; return st === 'broken' || st === 'offline'; };

// Gemeinsame Vorpruefung. o.bewegt: der Befehl setzt das Schiff in Bewegung (Antrieb noetig); o.aussenteam: mit Aussenteam unten nicht (das Schiff muss in Beamreichweite bleiben,
// Entscheidung des Leiters aus Paket B, Bericht 8.3 Nr. 3); o.station: der Bot muss jetzt an der Steuer sitzen (direkte Befehle gehen als cmd sofort raus, ein Bot unterwegs koennte sie nicht ausfuehren).
// -> { agent } oder { fehler: { ok: false, code } }
function vorab(game, bot, o) {
  const agent = Lauf.agent(game, bot);
  if (!agent || bot.downed || bot.zone !== 'ship') return { fehler: NICHT_JETZT };
  if (o.station && Station.stationOf(bot) !== 'helm') return { fehler: NICHT_JETZT };
  if (o.aussenteam && (agent.aussenteamUnten() || agent.lauf.stoppNoetig())) return { fehler: NICHT_JETZT };   // stoppNoetig: auch das Pad-Signal (Mensch will beamen, Schiff zu schnell): ehrlich nicht_jetzt statt ok ohne Wirkung
  if (o.bewegt && maschineAus(game)) return { fehler: SYSTEM };
  return { agent };
}

module.exports = { NICHT_JETZT, KEIN_ZIEL, KEINE_ROUTE, SYSTEM, OK, vorab };
