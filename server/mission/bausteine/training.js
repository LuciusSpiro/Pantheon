'use strict';
// TRA-01 B2: Baustein für die Trainingsbücher (Registry-Plugin, Logik in server/sim/training-erkennung.js; Ziel-Ids dort im Kopfkommentar).
//   training_ziel { id }   Prüfung (intern: nur Bücher mit kopf.art "intern"): das Trainingsziel id ist in diesem Versuch erreicht und bleibt es bis zum Neustart
//   reise_laeuft           Prüfung (intern): ein Schnellsprung ist unterwegs (zwischen den Hops steht die Lerche kurz im Zwischenort; abgebrochen oder fertig: nein)
//   training_sprungziel { ziel }   Aktion (intern): der Modus setzt das Sprungziel (Ort-Id; liegt es nicht nebenan, legt selectDest die Schnellsprung-Route an); zählt nicht als sprungziel_gewaehlt
//   training_aktion { name }     Aktion (intern): benannte Aktion des Trainingsmodus (server/sim/training-captain.js AKTIONEN: uebungsziele, uebungsziele_weg, schaeden)
//   training_vergessen { praefix } Aktion (intern): Ziele mit diesem Präfix zurücknehmen (der Schritt verlangt die Handlung frisch, training-erkennung.js vergessen)
//   training_brocken { satz }      Aktion (intern, TRA-03 P1): Brockensatz der Partie wählen (slalom | ausweichen | keine; Tabellenfeld brocken des Modus), am Ort sofort setzen (wartet, bis das Schiff nicht im Weg liegt),
//                                  Schilde voll, Ziele slalom/slalom_tor/ausgewichen/vorbeigeflogen/brocken_treffer vergessen. Idempotent
//   training_route { ziel }        Prüfung (intern, TRA-03 P1): eine Schnellsprung-Route zum Ort ziel steht (game.reisePlan, wie selectDest sie anlegt)
//   (training_marke entfällt: die Captain-Marke ist im Hauptschirm-Visier nicht sichtbar, Bericht TRA-03 P1 M3)
//   training_steht { ab }          Prüfung (intern, TRA-03 P2a): das Schiff steht jetzt (nicht angedockt, Tempo höchstens STEHT_MAX) und ist mindestens ab px von der Station entfernt. Zustand, kein Ziel (nicht dauerhaft):
//                                  Lektion 1 „Allstopp mindestens 400 von der Station“ ist so aus jeder Lage lösbar
const E = () => require('../../sim/training-erkennung.js');
const T = () => require('../../sim/training.js');

module.exports = (Registry) => {
  Registry.define({ id: 'training_ziel', art: 'pruefung', intern: true,
    beschreibung: 'Trainingsziel ist erreicht (dauerhaft bis zum Neustart der Szene; Ziel-Ids siehe server/sim/training-erkennung.js)',
    params: { id: { typ: 'string', pflicht: true } },
    argsPruefen: (args) => (E().istZielId(args.id) ? [] : [{ code: 'PARAM-WERT', text: `kennt das Trainingsziel '${args.id}' nicht (server/sim/training-erkennung.js)` }]),
    test: (m, a) => E().erreicht(m.game, a.id) });
  Registry.define({ id: 'reise_laeuft', art: 'pruefung', intern: true, beschreibung: 'Ein Schnellsprung ist unterwegs (game.reise)', params: {},
    test: (m) => !!m.game.reise });
  Registry.define({ id: 'training_sprungziel', art: 'aktion', intern: true,
    beschreibung: 'Der Trainingsmodus setzt das Sprungziel (selectDest; der Navigator wählt nie selbst, der Captain braucht es im Fliegen-Training nicht)',
    params: { ziel: { typ: 'loc', pflicht: true } },
    run: (m, a) => { T().sprungzielSetzen(m.game, a.ziel); } });
  Registry.define({ id: 'training_aktion', art: 'aktion', intern: true, effekt: 'gegner',
    beschreibung: 'Benannte Aktion des Trainingsmodus (Übungsziele stellen oder abräumen, Systeme beschädigen; server/sim/training-captain.js AKTIONEN)',
    params: { name: { typ: 'string', pflicht: true } },
    run: (m, a) => { T().aktion(m.game, a.name); } });
  Registry.define({ id: 'training_vergessen', art: 'aktion', intern: true,
    beschreibung: 'Trainingsziele mit diesem Präfix zurücknehmen (z. B. bot_befehl:ops.feuer_halt): der Schritt verlangt die Handlung frisch',
    params: { praefix: { typ: 'string', pflicht: true } },
    run: (m, a) => { E().vergessen(m.game, a.praefix); } });
  Registry.define({ id: 'training_brocken', art: 'aktion', intern: true,
    beschreibung: 'Der Trainingsmodus setzt den festen Brockensatz (slalom, ausweichen oder keine), füllt die Schilde und vergisst die Ziele der Sätze (TRA-03 P1); liegt das Schiff einem Brocken im Weg, erscheint der Satz erst nach dem Wegfliegen (Prüfung training_brocken_wartet)',
    params: { satz: { typ: 'string', pflicht: true } },
    argsPruefen: (args) => (T().satzNamen().includes(args.satz) ? [] : [{ code: 'PARAM-WERT', text: `kennt den Brockensatz '${args.satz}' nicht (Tabellenfeld brocken in server/sim/training.js: ${T().satzNamen().join(', ')})` }]),
    run: (m, a) => { T().brockenSetzen(m.game, a.satz); } });
  Registry.define({ id: 'training_brocken_wartet', art: 'pruefung', intern: true,
    beschreibung: 'Der gesetzte Brockensatz wartet noch, weil das Schiff einem seiner Brocken im Weg liegt (er erscheint erst nach dem Wegfliegen; Zustand jetzt, kein dauerhaftes Ziel; TRA-03 P1)', params: {},
    test: (m) => T().brockenWartet(m.game) });
  Registry.define({ id: 'training_route', art: 'pruefung', intern: true,
    beschreibung: 'Eine Schnellsprung-Route zum Ort ziel steht (selectDest hat sie angelegt, noch nicht verfallen)',
    params: { ziel: { typ: 'loc', pflicht: true } },
    test: (m, a) => T().routeSteht(m.game, a.ziel) });
  Registry.define({ id: 'training_steht', art: 'pruefung', intern: true,
    beschreibung: 'Das Schiff steht (nicht angedockt) und ist mindestens ab px von der Station entfernt (Zustand jetzt, kein dauerhaftes Ziel; TRA-03 P2a)',
    params: { ab: { typ: 'number', pflicht: true, min: 0 } },
    test: (m, a) => {
      const g = m.game; const s = g.ship; if (!s || s.docked) return false;
      const st = require('../../sim/space.js').stationPoint(g);
      return Math.abs(Number(s.speed) || 0) <= E().STEHT_MAX && Math.hypot(s.x - st.x, s.y - st.y) >= a.ab;
    } });
};
