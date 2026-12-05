'use strict';
// BOT-06: die Vorpruefung des Sprungs (nav.sprung per Sprache/Text), eigenes Modul statt Eintrag in der Registry: kein Befehl des Katalogs, wird ueber befehle/index.js angeboten (Befehle.sprungPruefen)
// und von navigation.js (nav.sprung) und annahme.js (Rueckfrage) genutzt.
const Sprung = require('../../sim/sprung.js');
const Navziel = require('../navziel.js');
const { NICHT_JETZT, KEIN_ZIEL, vorab } = require('./gemeinsam.js');

// BOT-06 A: die Vorpruefung des Sprungs ohne Wirkung (setzt keine Absicht). { ok: true, agent, dest, schnell } | { ok: false, code }. schnell = { ziel, hops } nur, wenn die Schnellsprung-Route des Captains zum aktuellen Sprungziel gehoert (eine Quelle: Navziel.schnellRoute, auch die Ausfuehrung im Agenten nutzt sie); die Rueckfrage (rueckfrage.js) nennt damit Ziel und Sprungzahl, nav.sprung selbst nutzt dieselbe Pruefung.
function sprungPruefen(game, bot, args) {
  const v = vorab(game, bot, { bewegt: true, aussenteam: true });
  if (v.fehler) return v.fehler;
  if (args.ziel !== 'marke') return KEIN_ZIEL;
  const j = game.ship.jump || {};
  if (game.reise || Sprung.jammersPresent(game) || game.transfer.isBeaming(game)) return NICHT_JETZT;
  if (!j.dest) return KEIN_ZIEL;
  if (!Navziel.sprungGrundOffen(j.blockedReason)) return NICHT_JETZT;
  return { ok: true, agent: v.agent, dest: j.dest, schnell: Navziel.schnellRoute(game) };
}

module.exports = { sprungPruefen };
