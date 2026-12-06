'use strict';
// BOT-06: die Vorpruefung des Sprungs (nav.sprung per Sprache/Text), eigenes Modul statt Eintrag in der Registry: kein Befehl des Katalogs, wird ueber befehle/index.js angeboten (Befehle.sprungPruefen)
// und von navigation.js (nav.sprung) und annahme.js (Rueckfrage) genutzt.
const Sprung = require('../../sim/sprung.js');
const Navziel = require('../navziel.js');
const { NICHT_JETZT, KEIN_ZIEL, KEINE_ROUTE, vorab } = require('./gemeinsam.js');

// BOT-06 A: die Vorpruefung des Sprungs ohne Wirkung (setzt keine Absicht). { ok: true, agent, dest, schnell, art } | { ok: false, code }. schnell = { ziel, hops } nur, wenn der Sprung die ganze Route fliegt (Navziel.sprungBefehl = helm.schnellsprung; dieselbe Entscheidung nutzt die Ausfuehrung im Agenten); die Rueckfrage (rueckfrage.js) nennt damit Ziel und Sprungzahl, nav.sprung selbst nutzt dieselbe Pruefung.
// BOT-06 C1: args.art 'falt' (ein Hop, die Route bleibt wie im Spiel) oder 'schnell' (ganze Route; ohne gueltige schnellRoute abgelehnt keine_route); ohne art wie bisher (Schnellsprung, wenn die Route gilt). art kommt unveraendert mit zurueck, wirklich ist die Art, die jetzt gilt (falt | schnell).
function sprungPruefen(game, bot, args) {
  const v = vorab(game, bot, { bewegt: true, aussenteam: true });
  if (v.fehler) return v.fehler;
  if (args.ziel !== 'marke') return KEIN_ZIEL;
  const j = game.ship.jump || {};
  if (game.reise || Sprung.jammersPresent(game) || game.transfer.isBeaming(game)) return NICHT_JETZT;
  if (!j.dest) return KEIN_ZIEL;
  if (!Navziel.sprungGrundOffen(j.blockedReason)) return NICHT_JETZT;
  const art = args.art === 'falt' || args.art === 'schnell' ? args.art : null;
  const cmd = Navziel.sprungBefehl(game, art);
  if (!cmd) return KEINE_ROUTE;
  const schnell = cmd === 'helm.schnellsprung' ? Navziel.schnellRoute(game) : null;
  return { ok: true, agent: v.agent, dest: j.dest, schnell, art, wirklich: schnell ? 'schnell' : 'falt' };   // wirklich: die tatsaechlich gewaehlte Art (BOT-06 C Nacharbeit: wird mit dem Ziel der Route in die Absicht festgenagelt)
}

module.exports = { sprungPruefen };
