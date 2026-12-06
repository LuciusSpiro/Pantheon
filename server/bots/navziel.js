'use strict';
// BOT-01 C2a: Ziele der Navigations-Befehle (Katalog v1: nav.kurs, nav.abstand, nav.andocken). Nur lesen, nie schreiben; kein Zustand.
// Die Aufloesung nimmt das Vorhandene: Captain-Marke (CaptainZiel), Ops-Marke (ship.target), Dock und Station der Szene (Besitz.dockLage, Szenendaten), Objekte per space.resolveTarget.
//   aufloesen(game, name)    name = marke | ziel | basis | objekt:<id> | boje:<kanteId> | boje:naechste -> { art, id?, dock? } oder null (hex:<id> ist kein Ziel in der Szene: null)
//                            BOT-06 C2: boje:<kanteId> = die Sprungboje dieser Kante, nur wenn sie zu den bekannten Bojen der aktuellen Szene gehoert (Sprung.jpSnapshot, wie der Client sie kennt), als { art: 'boje', kante };
//                            boje:naechste = die naechste Boje jeder Art (Sprungboje oder Navigationsboje der Szene), die weiter als IHR Ankunftsradius entfernt ist (Sprungboje 120, Navigationsboje 200; nicht die, an der man steht), schon bei der Annahme
//                            auf eine feste Boje gesetzt: { art: 'boje', kante } bzw. { art: 'fest', x, y } (Navigationsboje: nur Lage, ohne Namen)
//                            marke (BOT-02 B5): der Positions-Marker des Captains (ship.markers.captain, Sh+X loescht ihn) als { art: 'punkt' }, sonst das Anzeigeziel (ship.capZiel) als Objekt;
//                            der taktische Marker (ship.markers.tactical, Ops) und die Ops-Marke ship.target (name ziel) sind nicht marke
//   standort(game, z)        aktuelle Lage des Ziels { x, y, typ, obj? } oder null (Ziel gibt es nicht mehr; eine Sprungboje, die nicht mehr bekannt ist, auch nicht)
//   ankunft(z)               BOT-06 C2: Ankunftsradius von nav.kurs in px (Objekt 200, Basis 150, Sprungboje 120: im Ring der Sprungboje, sprungpunktRadius 250, bleibt auch ein ausrollendes Schiff; die Navigationsboje, art fest, ohne Ring, wie ein Objekt 200)
//   bojeName(game, kante)    BOT-06 C Nacharbeit: Name des Sektors hinter der Sprungboje dieser Kante (fuer den Status) oder null
//   dockLage(game)           Liegeplatz der Szene, wenn die Crew hier andocken darf, sonst null
//   stationLage(game)        Mitte der Station der Szene (sonst der Liegeplatz) oder null
//   schnellRoute(game)       Schnellsprung-Route des Captains, wenn ihr erster Hop das aktuelle Sprungziel ist: { ziel, hops } oder null
//   sprungBefehl(game, art)  BOT-06 C1: der Spielbefehl des Sprungs (eine Quelle fuer Rueckfrage, Vorpruefung und Ausfuehrung): art 'falt' = helm.jump (ein Hop), 'schnell' = helm.schnellsprung (nur mit schnellRoute, sonst null),
//                            ohne art wie bisher: helm.schnellsprung, wenn schnellRoute gilt, sonst helm.jump
//   sprungGrundOffen(grund)  ship.jump.blockedReason: true, wenn der Grund der Anflug selbst ist (Sprungpunkt anfliegen, ablegen, Abstand zur Station) und der Bot ihn beheben kann; sonst false (Stoersender, Antrieb, Aussenteam, Transfer, Missionssperre)
// basis ist nur das Dock der aktuellen Szene (kein "naechste freundliche Station" ueber Sektorgrenzen): im fremden Sektor ist kein_ziel das richtige Ergebnis. Folgepunkt Reise (BOT-01 Bericht).
const Locations = require('../../shared/locations.js');
const Sektoren = require('../../shared/sektoren.js');
const Space = require('../sim/space.js');
const CaptainZiel = require('../sim/captainziel.js');
const Besitz = require('../sim/besitz.js');
const Sprung = require('../sim/sprung.js');   // nur lesen: jpSnapshot (bekannte Sprungbojen der Szene)

const OBJEKT = /^objekt:(.+)$/;
const BOJE = /^boje:(naechste|\d{4}-\d{4})$/;
const ANKUNFT = { objekt: 200, basis: 150, boje: 120 };   // nav.kurs: Ankunftsabstand in px (steer, mannschaft.js kursAusfuehren); die Sprungboje (art boje, nicht art fest: die nimmt 200) enger, damit die Lerche sicher im Ring der Sprungboje steht

function ortHier(game) { const l = Locations.get(game.ship.scene); return l && l.scene ? l : null; }

function dockLage(game) {
  const l = ortHier(game);
  if (!l || !Besitz.dockbar(game, l.id)) return null;
  if (game.space && game.space.dockOk === false) return null;   // Besitzer verweigert das Andocken (space.updateFlight)
  return Besitz.dockLage(game, l.scene, l.hex || Sektoren.hexVonOrt(l.id)) || null;
}
function stationLage(game) {
  const l = ortHier(game);
  if (!l) return null;
  return l.scene.station || dockLage(game);
}

// Positions-Marker des Captains (captain.marker): { x, y } im Schiffsraum der Szene oder null. Die Szene setzt ihn beim Betreten zurueck (space.js).
function markerLage(game) {
  const m = game.ship.markers && game.ship.markers.captain;
  return m && Number.isFinite(m.x) && Number.isFinite(m.y) ? m : null;
}

// BOT-06 C2: Sprungbojen der Szene (bekannt, wie space.jp) und Navigationsbojen (scene.bojen, nur Lage) als Ziele mit Lage
function sprungBojen(game) { return Sprung.jpSnapshot(game).filter((b) => Number.isFinite(b.x) && Number.isFinite(b.y)); }
function navBojen(game) { const l = ortHier(game); return l && Array.isArray(l.scene.bojen) ? l.scene.bojen.filter((b) => b && Number.isFinite(b.x) && Number.isFinite(b.y)) : []; }
function bojeAufloesen(game, was) {
  if (was !== 'naechste') return sprungBojen(game).some((b) => b.k === was) ? { art: 'boje', kante: was } : null;
  const sh = game.ship; let best = null;
  const pruefe = (z, x, y) => { const d = Math.hypot(x - sh.x, y - sh.y); if (d > ankunft(z) && (!best || d < best.d)) best = { d, z }; };
  for (const b of sprungBojen(game)) pruefe({ art: 'boje', kante: b.k }, b.x, b.y);
  for (const b of navBojen(game)) pruefe({ art: 'fest', x: b.x, y: b.y }, b.x, b.y);
  return best ? best.z : null;
}
// BOT-06 C Nacharbeit: Name des Sektors hinter einer bekannten Sprungboje (die Kante kennt ihr Nachbarhex, derselbe Name wie in der Rueckfrage) oder null; nur lesen
function bojeName(game, kante) {
  const b = sprungBojen(game).find((q) => q.k === kante);
  const id = b && b.n ? Sektoren.ortVonHex(b.n) : null;
  const l = id && Locations.get(id);
  return l && l.name ? l.name : null;
}
const ankunft = (z) => (z && z.art === 'basis' ? ANKUNFT.basis : z && z.art === 'boje' ? ANKUNFT.boje : ANKUNFT.objekt);

function aufloesen(game, name) {
  if (name === 'marke') {
    if (markerLage(game)) return { art: 'punkt' };
    const cz = CaptainZiel.gueltig(game); return cz ? { art: 'objekt', id: cz.id } : null;
  }
  if (name === 'ziel') { const t = game.ship.target; return t != null && Space.resolveTarget(game, t) ? { art: 'objekt', id: t } : null; }
  if (name === 'basis') return dockLage(game) ? { art: 'basis' } : null;
  const bj = typeof name === 'string' ? BOJE.exec(name) : null;
  if (bj) return bojeAufloesen(game, bj[1]);
  const m = typeof name === 'string' ? OBJEKT.exec(name) : null;
  if (m) return Space.resolveTarget(game, m[1]) ? { art: 'objekt', id: m[1] } : null;
  return null;   // hex:<id>: ein anderer Sektor, kein Ziel fuer Kurs und Abstand
}

// Lage jetzt. Kurs auf die Basis zielt auf den Liegeplatz, Abstand zur Basis misst von der Station.
function standort(game, z, fuer) {
  if (!z) return null;
  if (z.art === 'basis') { const p = fuer === 'abstand' ? stationLage(game) : dockLage(game); return p ? { x: p.x, y: p.y, typ: 'basis' } : null; }
  if (z.art === 'fest') return { x: z.x, y: z.y, typ: 'boje' };   // Navigationsboje: feste Lage
  if (z.art === 'boje') { const b = sprungBojen(game).find((q) => q.k === z.kante); return b ? { x: b.x, y: b.y, typ: 'boje' } : null; }   // keine bekannte Boje mehr (Szenenwechsel verwirft den Befehl ohnehin): wie ein verschwundenes Ziel
  if (z.art === 'punkt') { const m = markerLage(game); return m ? { x: m.x, y: m.y, typ: 'marke' } : null; }   // Marker weg (Sh+X): wie ein verschwundenes Objekt (ziel_weg); versetzt der Captain ihn, folgt der Bot
  const rt = Space.resolveTarget(game, z.id);
  return rt ? { x: rt.x, y: rt.y, typ: rt.type, obj: rt.obj } : null;
}

// Schnellsprung-Route des Captains (game.reisePlan), wenn sie zum aktuellen Sprungziel gehoert: { ziel, hops } oder null. Die Route gilt nur, solange der erste Hop der Sprungpunkt ist, auf den
// ship.jump.dest steht (Reise.befehl lehnt sonst ab); die Sprungpunkt-Automatik kann dest auf eine Boje setzen und laesst den Plan stehen. Einzige Quelle fuer Rueckfrage und Ausfuehrung (helm.schnellsprung oder helm.jump).
function schnellRoute(game) {
  const p = game.reisePlan, j = game.ship.jump || {};
  return p && Array.isArray(p.hops) && p.hops.length >= 2 && j.dest && Sektoren.ortVonHex(p.hops[0]) === j.dest ? { ziel: p.ziel, hops: p.hops.slice() } : null;
}

function sprungBefehl(game, art) {
  if (art === 'falt') return 'helm.jump';
  if (art === 'schnell') return schnellRoute(game) ? 'helm.schnellsprung' : null;
  return schnellRoute(game) ? 'helm.schnellsprung' : 'helm.jump';
}

const SPRUNG_OFFEN = /^(Sprungpunkt|Erst ablegen|Zu nah an der Station)/;
const sprungGrundOffen = (grund) => !grund || SPRUNG_OFFEN.test(grund);

module.exports = { aufloesen, standort, dockLage, stationLage, sprungGrundOffen, schnellRoute, sprungBefehl, ankunft, bojeName };
