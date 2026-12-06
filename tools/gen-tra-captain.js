'use strict';
// TRA-01 E: erzeugt die beiden Regiebücher des Captain-Trainings aus EINER Beschreibung (kein doppelt gepflegter Text, kein Drift zwischen den Varianten):
//   content/regiebuecher/tra_captain.regiebuch.json          Tafel-Variante  (Befehle über Befehlstafel B und Direkttasten: Quelle menu | taste)
//   content/regiebuecher/tra_captain_sprache.regiebuch.json  Sprachvariante  (Befehle über Textzeile # und Sprache ^: Quelle text | sprache)
// Unterschiede der Varianten: die Quellen der Befehlsziele (bot_befehl:<befehl>:<quelle>, Oder-Verknüpfung) und die Texte (genaue Eingabe der Variante). TRA-03 P3: nav.sprung ist seit BOT-06 sprechbar und zählt wie alle
// Befehle über die Quellen der Variante; in der Sprachvariante öffnet "Livia, Sprung" nur eine Rückfrage, das Ereignis botBefehl (und damit das Ziel) kommt erst nach "Ja" mit der ursprünglichen Quelle (annahme.js
// rueckfrageBestaetigen). Sprechformeln und Tafelwege kommen aus tools/tra-sprechformeln.js (Kanon), nie als freier Text. Ablauf: stand -> kurs -> ziele -> kampf -> reparatur -> sprung.
// Ziel-Ids und Bedeutung: server/sim/training-erkennung.js.
//   node tools/gen-tra-captain.js           schreibt die Bücher
//   node tools/gen-tra-captain.js --check   prüft, dass die Dateien auf der Platte der Erzeugung entsprechen (tools/test-training-captain.js)
const fs = require('fs');
const path = require('path');
const F = require('./tra-sprechformeln.js');

const DIR = path.join(__dirname, '..', 'content', 'regiebuecher');
const VARIANTEN = {
  tafel: { id: 'tra_captain', datei: 'tra_captain.regiebuch.json', quellen: ['menu', 'taste'], titel: 'Training Captain' },
  sprache: { id: 'tra_captain_sprache', datei: 'tra_captain_sprache.regiebuch.json', quellen: ['text', 'sprache'], titel: 'Training Captain mit Sprache' },
};

const z = (id) => ({ check: { name: 'training_ziel', id } });
const alle = (...l) => ({ all: l });
const eines = (...l) => ({ any: l });
const nicht = (c) => ({ not: c });
// Befehl über die Quellen der Variante (TRA-03 P3: auch nav.sprung; in der Sprachvariante zählt er erst nach der Bestätigung "Ja"), optional mit einer Zusatzkennung je Quelle (ziel_angewaehlt:a, repariert)
const bef = (v, befehl) => eines(...v.quellen.map((q) => z(`bot_befehl:${befehl}:${q}`)));
const mitQuelle = (v, praefix) => eines(...v.quellen.map((q) => z(`${praefix}:${q}`)));

// ---------- Texte je Variante: T(Tafel, Sprache) ----------
// ODA-Zeilen (start*, a.*, h.*, e.*, nochmal, ende) höchstens 120 Zeichen (Checker ODA_MAX). Ton: der Ausbilder ist ODA, erklärt und begründet, gern im "Wir", begleitet statt zu rügen.
// Eingaben: Sprechformeln und Tafelwege kommen aus tools/tra-sprechformeln.js (Kanon, Tafelplätze), nie als freier Text. Checklistenzeilen (ziel.*) höchstens ZIEL_MAX Zeichen (1280 px, TRA-04 F4), ohne Klammer am Ende
// (der Streifen an fremder Konsole streicht sonst Klammern mit Eingabehinweis, test-training-hud). Schlüssel: start* = Ansage beim Schrittstart, a.* = Ansage bei einem Teilziel (Regel), h.* = Hinweis (spätestens HINWEIS_MAX s
// nach Schrittstart, begleitend), e.* = Erinnerung später im Schritt (Zeit je nach Schritt).
const ZIEL_MAX = 44;
const HINWEIS_MAX = 20;   // s: der erste Hinweis jedes Schritts kommt spätestens dann
const T = (tafel, sprache) => ({ tafel, sprache });
const DAS = (a) => T(a, a);   // gleicher Text in beiden Varianten
const Z = F.zitat, TB = F.tafel, TS = F.taste;
const BOJE = (() => { const a = F.bojeZitat('hafen', 'splitter'), b = F.bojeZitat('b7', 'splitter'); if (a !== b) throw new Error('Boje Splittergürtel: vom Hafen und von B-7 aus verschieden benannt'); return a; })();   // gilt an beiden Ringen
const TEXTE = {
  'buch.briefing': T('Captain-Training: Du führst Livia (Navigation), Cassius (Ops) und Titus (Technik) mit Befehlstafel und Direkttasten.',
    'Captain-Training: Du führst Livia (Navigation), Cassius (Ops) und Titus (Technik) per Textzeile oder Sprache.'),
  'buch.belohnung': DAS('Abzeichen Captain'),
  // ---- stand ----
  'stand.start': DAS('Willkommen an Bord, Captain. Du führst Livia (Navigation), Cassius (Ops) und Titus (Technik).'),
  'stand.start2': T('Die Crew hört auf die Befehlstafel (B) und die Direkttasten. Erst üben wir die Grundlagen im Stand.',
    'Die Crew hört auf Textzeile (#) und Sprechtaste (^), Option „Sprache“ an. Erst üben wir die Grundlagen im Stand.'),
  'stand.start3': DAS('Wir beginnen mit dem Sprungziel: Reiter 2 (Sternkarte), Sektor anklicken, Enter.'),
  'h.sprungziel': DAS('Sprungziel: Reiter 2 (Sternkarte) der Captain-Konsole, Sektor anklicken, Enter. Das Ziel brauchen wir später.'),
  'h.marker': DAS('Jetzt der Marker: Reiter 3 (Lagekarte), eine leere Stelle anklicken. Dorthin schickt Livia gleich das Schiff.'),
  'h.tab': DAS('Zuletzt Tab: einmal zum Steuer und weiter zurück zum Captain. So übernimmst du im Notfall selbst das Ruder.'),
  'h.tab2': DAS('Merk dir: Wer am Steuer sitzt, verdrängt Livia, ihr Kurs ist weg. Im Flug darum vorher Allstopp.'),
  'e.marker': DAS('Der Marker fehlt noch: Reiter 3 (Lagekarte), leere Stelle anklicken, ein Stück vom Schiff entfernt.'),
  'e.tab': DAS('Fehlt nur noch Tab: einmal rund bis zum Steuer und zurück zum Captain.'),
  // ---- kurs ----
  'kurs.start': DAS('Navigation: Livia fliegt, wohin du sie schickst, und bremst vor dem Ziel von selbst.'),
  'kurs.start2': T(`Gib ihr den Kurs: ${TB('kurs.marke')}. Die Marke hast du eben gesetzt.`,
    `Sag es ihr: ${Z('kurs.marke')}. Mit Namen vorn weiß Livia, dass sie gemeint ist.`),
  'a.anflug': DAS('Livia fliegt los. Wir sehen zu: Sie bremst vor der Marke von selbst, du musst nichts tun.'),
  'a.stopp': T(`Marke erreicht. Jetzt sichern wir das Schiff: ${TS('stopp')} oder ${TB('stopp')}.`, `Marke erreicht. Jetzt sichern wir das Schiff: ${Z('stopp')}.`),
  'h.kurs': T(`Den Kurs gibst du über die Befehlstafel: ${TB('kurs.marke')}. Ziel ist dein Marker aus Reiter 3.`,
    `Den Kurs gibst du per Textzeile: # drücken, ${Z('kurs.marke')} tippen, Enter. Oder ^ halten und sprechen.`),
  'h.anflug': DAS('Das dauert, Livia fliegt vorsichtig. Kommt sie gar nicht an: Marke neu setzen (Reiter 3), Kurs noch einmal geben.'),
  'h.anflug2': DAS('Den Kurs gibst du genauso wie eben. Die neue Marke ersetzt die alte.'),
  'h.name': DAS('Sprich Livia mit Namen an, zum Beispiel ' + Z('kurs.marke') + '. So ist klar, wer gemeint ist.'),
  'e.stopp': T(`Das Schiff läuft noch. Stopp: ${TS('stopp')} oder ${TB('stopp')}.`, `Das Schiff läuft noch. Stopp: ${Z('stopp')} per Textzeile (#) oder Sprechtaste (^).`),
  // ---- ziele ----
  'ziele.start': DAS('Zwei Störrelais stehen still bei der Station und schießen nie. Cassius feuert erst auf dein Kommando.'),
  'ziele.start2': T(`Erst anvisieren: Relais in der Lagekarte (Reiter 3) anklicken, dann ${TB('ziel.markiert')}.`,
    `Erst anvisieren: Relais in der Lagekarte (Reiter 3) anklicken, dann ${Z('ziel.markiert')}.`),
  'a.ziel2': T(`Eins ist erfasst. Jetzt das andere: Relais anklicken, dann wieder ${TB('ziel.markiert')}.`,
    `Eins ist erfasst. Jetzt das andere: Relais anklicken, dann wieder ${Z('ziel.markiert')}.`),
  'h.ziel1': T(`Zum Anvisieren das Relais in der Lagekarte (Reiter 3) anklicken, dann ${TB('ziel.markiert')}.`, `Zum Anvisieren das Relais in der Lagekarte (Reiter 3) anklicken, dann ${Z('ziel.markiert')}.`),
  'h.ziel2': T(`Anderes Relais: in der Lagekarte anklicken, dann wieder ${TB('ziel.markiert')}.`, `Anderes Relais: in der Lagekarte anklicken, dann wieder ${Z('ziel.markiert')}.`),
  'e.ziel2': DAS('Das zweite Relais fehlt noch. Du brauchst beide, damit du später wählen kannst, worauf Cassius schießt.'),
  // ---- kampf ----
  'kampf.start': DAS('Kampf: Livia bringt das Schiff in Reichweite, Cassius schießt auf dein Kommando.'),
  'kampf.start2': T(`Erst in den Schussbogen: ${TB('abstand.ziel')}. Sonst ist Cassius außer Reichweite.`,
    `Erst in den Schussbogen: ${Z('abstand.ziel')}. Sonst ist Cassius außer Reichweite.`),
  'a.scan': T(`Livia fliegt hin. Ist das Ziel in Reichweite, scannt Cassius: ${TB('scan')}.`, `Livia fliegt hin. Ist das Ziel in Reichweite, scannt Cassius: ${Z('scan')}.`),
  'a.frei': T(`Scan steht. Jetzt dein Kommando: ${TS('feuer.frei')} oder ${TB('feuer.frei')}. Vorher schießt Cassius nie.`,
    `Scan steht. Jetzt dein Kommando: ${Z('feuer.frei')}. Vorher schießt Cassius nie.`),
  'a.abschuss': DAS('Cassius schießt. Treffer gibt es nur im Bogen: Hält Livia zu weit weg, den Abstand kleiner wählen.'),
  'a.halt': T(`Getroffen! Jetzt Feuer einstellen: ${TS('feuer.halt')} oder ${TB('feuer.halt')}. Sonst schießt Cassius weiter.`,
    `Getroffen! Jetzt Feuer einstellen: ${Z('feuer.halt')}. Sonst schießt Cassius weiter.`),
  'h.abstand': T(`Livia muss uns in den Schussbogen bringen: ${TB('abstand.ziel')}.`, `Livia muss uns in den Schussbogen bringen: ${Z('abstand.ziel')}.`),
  'h.scan': T(`Scan braucht Reichweite. Livia bringt uns hin, dann ${TB('scan')}.`, `Scan braucht Reichweite. Livia bringt uns hin, dann ${Z('scan')}.`),
  'h.frei': T(`Bis zu deinem Kommando schießt Cassius nicht: ${TS('feuer.frei')} oder ${TB('feuer.frei')}.`, `Bis zu deinem Kommando schießt Cassius nicht: ${Z('feuer.frei')}.`),
  'e.abschuss': DAS('Kein Treffer? Cassius trifft nur im Bogen: Gib Livia einen kleineren Abstand, dann bringt sie uns näher heran.'),
  'e.halt': T(`Feuer einstellen: ${TS('feuer.halt')} oder ${TB('feuer.halt')}.`, `Feuer einstellen: ${Z('feuer.halt')}.`),
  // ---- reparatur ----
  'reparatur.start': DAS('Mehrere Systeme sind beschädigt. Titus repariert von selbst, du bestimmst die Reihenfolge.'),
  'reparatur.start2': T(`Sag Titus, was zuerst dran ist: ${TB('reparieren.antrieb')}, oder ein anderes beschädigtes System.`,
    `Sag Titus, was zuerst dran ist: ${Z('reparieren.antrieb')}, oder ein anderes beschädigtes System.`),
  'reparatur.start3': T(`Danach, freiwillig: ${TS('status')} (Statusbericht) und Tafel B, Alle, Automatik.`, `Danach, freiwillig: ${Z('status')} und ${Z('automatik')}.`),
  'reparatur.nochmal': DAS('Titus war schneller. Noch einmal: mehrere Systeme beschädigt, wähle eines für Titus.'),
  'a.reparatur': DAS('Titus legt los und schweißt eins nach dem anderen. Wir warten, bis das System wieder läuft.'),
  'h.reparieren': T(`Du bestimmst, was Titus zuerst repariert: ${TB('reparieren.antrieb')}, oder ein anderes beschädigtes System.`, `Du bestimmst, was Titus zuerst repariert: ${Z('reparieren.antrieb')} oder ein anderes beschädigtes System.`),
  'h.reparieren2': DAS('Wähle ein System, das noch beschädigt ist. Was Titus schon repariert hat, braucht keinen Befehl mehr.'),
  // ---- sprung ----
  'sprung.start': DAS('Zum Schluss springen wir. Ein Faltsprung führt in den Nachbarsektor, ein Schnellsprung ist eine Folge von Faltsprüngen.'),
  'sprung.start2': DAS('Erst das Ziel: Reiter 2 (Sternkarte), Sektor wählen, Enter. Boje B-7 liegt zwei Sektoren weit: ein Schnellsprung.'),
  'sprung.start3': T(`Dann springt Livia: Shift+J oder ${TB('sprung')}. Sie fliegt zum Sprungring und lädt dort 8 s.`,
    `Dann sag ${Z('sprung')}. Sie fragt nach: Ein Sprung ist nicht rückgängig, und sie könnte dich verhört haben.`),
  'sprung.start4': T('Die Tafel springt ohne Rückfrage, eine bewusste Eingabe braucht keine. Per Sprache fragt Livia vorher nach.',
    `Antworte ${Z('ja')}. Mit ${Z('faltsprung')} geht es einen Sektor weit, mit ${Z('schnellsprung')} die ganze Route.`),
  'a.sprung': T('Livia fliegt zum Sprungring und lädt den Antrieb. Wir warten, bis der Sprung läuft, das dauert bis zu einer Minute.',
    'Livia fliegt zum Sprungring und lädt den Antrieb. Wir warten, bis der Sprung läuft, das dauert bis zu einer Minute.'),
  'a.normal': DAS('Das war der Schnellsprung: mehrere Sektoren am Stück. Jetzt ein einzelner Faltsprung, ein Nachbarsektor als Ziel.'),
  'a.schnell': DAS('Faltsprung geschafft. Jetzt die Route: ein Ziel mindestens zwei Sektoren weit, Boje B-7 vom Hafen aus.'),
  'h.sprungziel2': DAS('Wir brauchen erst ein Ziel: Reiter 2 (Sternkarte), Sektor anklicken, Enter. Danach der Sprungbefehl.'),
  'h.sprung': DAS('Livia fliegt zum Sprungring und lädt dort 8 s, dann springen wir. Beim Schnellsprung folgt alle 4 s der nächste Sektor.'),
  'e.verfehlt': T(`Springt Livia nicht? Ziel noch einmal wählen (Reiter 2), dann zum Ring: Tafel B, Navigation, Kurs, nächste Boje.`,
    `Springt Livia nicht? Ziel noch einmal wählen (Reiter 2), dann zum Ring: ${BOJE}.`),
  'e.verfehlt2': T('Die Randpfeile nennen den Sektor hinter jeder Boje, die nächste ist nicht immer die richtige. Am Ring: Shift+J.',
    `Livia verfehlt den Ring manchmal. Dann am Ring noch einmal ${Z('sprung')}, ${Z('ja')}. Oder Shift+J.`),
  'e.schnell': DAS('Schnellsprung: Sternkarte (Reiter 2), ein Ziel mindestens zwei Sektoren weit wählen, z. B. Boje B-7, Enter.'),
  'e.normal': DAS('Faltsprung: einen Nachbarsektor wählen (Reiter 2, Enter). Am Ring nutzt Livia das Ziel des Rings.'),
  'ende': DAS('Alle Aufgaben erledigt. Gut gemacht, Captain: Deine Crew folgt dir.'),
  // ---- Checkliste (HUD) ----
  'ziel.sprungziel': DAS('Sprungziel: Reiter 2, Sektor, Enter'),
  'ziel.marker': DAS('Marker: Reiter 3, Lagekarte anklicken'),
  'ziel.tab': DAS('Tab: zum Steuer und zurück zum Captain'),
  'ziel.kurs': T(TB('kurs.marke'), `Sag ${Z('kurs.marke')}`),
  'ziel.name': DAS('Livia mit Namen ansprechen'),
  'ziel.anflug': DAS('Livia fliegt zur Markierung'),
  'ziel.stopp': T(`Stopp: ${TS('stopp')} oder Tafel B, Navigation`, `Sag ${Z('stopp')}`),
  'ziel.ziel1': T('Relais klicken, Tafel B, Ops, Ziel markieren', `Relais anklicken, ${Z('ziel.markiert')}`),
  'ziel.scan': T(`Scan befehlen: ${TB('scan')}`, `Scan befehlen: ${Z('scan')}`),
  'ziel.ziel2': T('Anderes Relais, Tafel B, Ops, Ziel markieren', `Anderes Relais, ${Z('ziel.markiert')}`),
  'ziel.abstand': T(TB('abstand.ziel'), `Sag ${Z('abstand.ziel')}`),
  'ziel.frei': T(`Feuer frei: ${TS('feuer.frei')} oder Tafel B, Ops`, `Sag ${Z('feuer.frei')}`),
  'ziel.abschuss': DAS('Ein Störrelais abschießen'),
  'ziel.halt': T(`Feuer einstellen: ${TS('feuer.halt')} oder Tafel B`, `Sag ${Z('feuer.halt')}`),
  'ziel.reparieren': T(TB('reparieren.antrieb'), `Sag ${Z('reparieren.antrieb')}`),
  'ziel.status': T(`Statusbericht abfragen: ${TS('status')}`, `Sag ${Z('status')}`),
  'ziel.automatik': T('Automatik: Tafel B, Alle, Automatik', `Sag ${Z('automatik')}`),
  'ziel.gespraech': DAS('Mit einem Bot reden: Ö tippen, Ä sprechen'),
  'ziel.schnell': T('Schnellsprung: Boje B-7, dann Shift+J', `Schnellsprung: ${Z('schnellsprung')}, ${Z('ja')}`),
  'ziel.normal': T('Faltsprung: Nachbarsektor, dann Shift+J', `Faltsprung: ${Z('faltsprung')}, ${Z('ja')}`),
};
const NUR_VARIANTE = { 'ziel.name': 'sprache', 'h.name': 'sprache' };   // Namensadresse: nur in der Sprachvariante
function texte(v) {
  const t = {};
  for (const [k, o] of Object.entries(TEXTE)) if (!NUR_VARIANTE[k] || NUR_VARIANTE[k] === v) t[k] = o[v];
  return t;
}

// ---------- Aufbau ----------
function buch(v) {
  const V = VARIANTEN[v];
  const hinweis = (at, ifc, text) => ({ at, if: ifc, oda: '@' + text, garantie: 'hinweis' });
  const ZWEITE = { 'h.anflug': 'h.anflug2', 'h.tab': 'h.tab2', 'h.reparieren': 'h.reparieren2', 'e.verfehlt': 'e.verfehlt2' };   // lange Hinweise: zweite Zeile 6 s später (darf nach HINWEIS_MAX kommen)
  const hint = (at, ifc, text) => (ZWEITE[text] ? [hinweis(at, ifc, text), hinweis(at + 6, ifc, ZWEITE[text])] : [hinweis(at, ifc, text)]);
  // Ansagen beim Schrittstart: erste Zeile 0,5 s, jede weitere 6 s später (zeilen = Zahl der Zeilen, Schlüssel k.start, k.start2, ...)
  const start = (k, zeilen) => Array.from({ length: zeilen || 1 }, (_, i) => ({ at: 0.5 + 6 * i, oda: '@' + k + (i === 0 ? '.start' : '.start' + (i + 1)) }));
  const ansage = (ifc, text) => ({ if: ifc, do: [{ oda: '@' + text }] });   // Regel: Ansage, sobald das Teilziel erreicht ist (einmal je Schritt)
  const vergessen = (...praefixe) => praefixe.map((p) => ({ do: 'training_vergessen', praefix: p }));   // Buchaktion: der Schritt verlangt die Handlung frisch
  const obj = (id, textKey, done, extra) => Object.assign({ id, text: '@ziel.' + textKey, done }, extra || {});

  const sprungziel = z('sprungziel_gewaehlt'), marker = z('marker'), tab = alle(z('tab:helm'), z('tab:captain'));
  const stand = {
    id: 'stand',
    timers: [start('stand', 3),
      hint(HINWEIS_MAX, nicht(sprungziel), 'h.sprungziel'),
      hint(HINWEIS_MAX, alle(sprungziel, nicht(marker)), 'h.marker'),
      hint(HINWEIS_MAX, alle(sprungziel, marker, nicht(tab)), 'h.tab'),
      hint(45, nicht(marker), 'e.marker'),
      hint(70, nicht(tab), 'e.tab')],
    objectives: [obj('sprungziel', 'sprungziel', sprungziel), obj('marker', 'marker', marker), obj('tab', 'tab', tab)],
  };
  stand.next = [{ if: alle(...stand.objectives.map((o) => o.done)), goto: 'kurs' }];

  const kursGegeben = bef(V, 'nav.kurs'), stopp = bef(V, 'nav.stopp');
  const kursDone = alle(kursGegeben, z('marke_erreicht'));
  const kurs = {
    id: 'kurs',
    enter: vergessen('bot_befehl:nav.kurs', 'bot_befehl:nav.stopp', 'marke_erreicht', 'bot_name'),   // nur was NACH Beginn des Schritts kommt, zählt (ein früherer Stopp aus dem Tab-Schritt erfüllt nichts)
    timers: [start('kurs', 2),
      hint(HINWEIS_MAX, nicht(kursGegeben), 'h.kurs'),
      hint(HINWEIS_MAX, alle(kursGegeben, nicht(z('marke_erreicht'))), 'h.anflug'),
      hint(60, alle(z('marke_erreicht'), nicht(stopp)), 'e.stopp')],
    rules: [ansage(alle(kursGegeben, nicht(z('marke_erreicht'))), 'a.anflug'), ansage(alle(z('marke_erreicht'), nicht(stopp)), 'a.stopp')],
    objectives: [obj('kurs', 'kurs', kursGegeben), obj('anflug', 'anflug', kursDone), obj('stopp', 'stopp', alle(z('marke_erreicht'), stopp))],
  };
  if (v === 'sprache') {   // Namensadresse ("Livia, Kurs auf die Markierung"): Pflichtziel der Sprachvariante
    const name = eines(z('bot_name:text'), z('bot_name:sprache'));
    kurs.objectives.splice(1, 0, obj('name', 'name', name));
    kurs.timers.push(hint(HINWEIS_MAX, alle(kursGegeben, nicht(name)), 'h.name'));
  }
  kurs.next = [{ if: alle(...kurs.objectives.map((o) => o.done)), goto: 'ziele' }];

  const zielAn = (kennung) => mitQuelle(V, 'ziel_angewaehlt:' + kennung);
  const ziel1 = eines(zielAn('a'), zielAn('b'));
  const ziel2 = alle(zielAn('a'), zielAn('b'));
  const ziele = {
    id: 'ziele',
    enter: [{ do: 'training_aktion', name: 'uebungsziele' }],
    timers: [start('ziele', 2),
      hint(HINWEIS_MAX, nicht(ziel1), 'h.ziel1'),
      hint(HINWEIS_MAX, alle(ziel1, nicht(ziel2)), 'h.ziel2'),
      hint(60, alle(ziel1, nicht(ziel2)), 'e.ziel2')],
    rules: [ansage(alle(ziel1, nicht(ziel2)), 'a.ziel2')],
    objectives: [obj('ziel1', 'ziel1', ziel1), obj('ziel2', 'ziel2', ziel2)],
  };
  ziele.next = [{ if: alle(...ziele.objectives.map((o) => o.done)), goto: 'kampf' }];

  const scan = bef(V, 'ops.scan'); const frei = bef(V, 'ops.feuer_frei'); const halt = bef(V, 'ops.feuer_halt'); const abstand = bef(V, 'nav.abstand');
  const kampf = {
    id: 'kampf',
    enter: vergessen('bot_befehl:ops.feuer_frei', 'bot_befehl:ops.feuer_halt', 'bot_befehl:nav.abstand', 'bot_befehl:ops.scan', 'abschuss'),
    timers: [start('kampf', 2),
      hint(HINWEIS_MAX, nicht(abstand), 'h.abstand'),
      hint(HINWEIS_MAX, alle(abstand, nicht(scan)), 'h.scan'),
      hint(HINWEIS_MAX, alle(abstand, scan, nicht(frei)), 'h.frei'),
      hint(110, alle(frei, nicht(z('abschuss'))), 'e.abschuss'),
      hint(60, alle(z('abschuss'), nicht(halt)), 'e.halt')],
    rules: [{ if: z('abschuss'), do: [{ do: 'training_vergessen', praefix: 'bot_befehl:ops.feuer_halt' }] },   // Feuer einstellen zählt erst NACH dem Abschuss
      ansage(alle(abstand, nicht(scan)), 'a.scan'), ansage(alle(scan, nicht(frei)), 'a.frei'), ansage(alle(frei, nicht(z('abschuss'))), 'a.abschuss'), ansage(alle(z('abschuss'), nicht(halt)), 'a.halt')],
    objectives: [obj('abstand', 'abstand', abstand), obj('scan', 'scan', scan), obj('frei', 'frei', frei), obj('abschuss', 'abschuss', alle(frei, z('abschuss'))), obj('halt', 'halt', alle(z('abschuss'), halt))],
  };
  kampf.next = [{ if: alle(...kampf.objectives.map((o) => o.done)), goto: 'reparatur' }];

  const repBefehl = bef(V, 'tech.reparieren');
  const rep = alle(repBefehl, mitQuelle(V, 'repariert'));
  // Neue Schäden, solange das Ziel offen und alles heil ist: Wächter reparaturnachlegen (server/sim/training-captain.js), keine festen Timer (Sackgasse nach der letzten Runde)
  const reparatur = {
    id: 'reparatur',
    enter: [{ do: 'training_aktion', name: 'uebungsziele_weg' }, { do: 'training_aktion', name: 'schaeden' }].concat(vergessen('bot_befehl:tech.reparieren', 'repariert', 'bot_befehl:bot.status', 'bot_befehl:bot.automatik')),
    timers: [start('reparatur', 3),
      hint(HINWEIS_MAX, nicht(repBefehl), 'h.reparieren')],   // nur wenn der Befehl fehlt: ist er gegeben, repariert Titus gerade
    rules: [ansage(alle(repBefehl, nicht(mitQuelle(V, 'repariert'))), 'a.reparatur')],
    objectives: [obj('reparieren', 'reparieren', rep),
      obj('status', 'status', z('bot_befehl:bot.status'), { optional: true }),
      obj('automatik', 'automatik', z('bot_befehl:bot.automatik'), { optional: true }),
      obj('gespraech', 'gespraech', z('bot_gespraech'), { optional: true })],
  };
  const pflichtRep = reparatur.objectives.filter((o) => !o.optional);
  reparatur.next = [{ if: alle(...pflichtRep.map((o) => o.done)), goto: 'sprung' }];

  // Sprung: der Befehl zählt über die Quellen der Variante; in der Sprachvariante erst nach "Ja" (Rückfrage), die Tafel springt sofort. Die Ziele "schnell" und "normal" bleiben wie sie waren.
  const sprungBefehl = bef(V, 'nav.sprung');
  const schnell = alle(sprungBefehl, z('schnellsprung'));
  const normal = alle(sprungBefehl, z('sprung'));
  const sprung = {
    id: 'sprung',
    enter: vergessen('bot_befehl:nav.sprung', 'sprung', 'schnellsprung'),
    timers: [start('sprung', 4),
      hint(HINWEIS_MAX, alle(nicht(sprungBefehl), nicht(schnell), nicht(normal)), 'h.sprungziel2'),
      hint(HINWEIS_MAX, alle(sprungBefehl, nicht(schnell), nicht(normal)), 'h.sprung'),
      hint(110, alle(sprungBefehl, nicht(schnell), nicht(normal)), 'e.verfehlt'),   // erst wenn noch kein Sprung gelang (Anflug und Aufladen brauchen bis zu 90 s): Livia erreicht den Sprungring nicht immer (fremder Ring, die Absicht endet still, BOT-06 §6 Nr. 3), der Schritt hängt nicht, der Hinweis sagt, was zu tun ist
      hint(240, alle(normal, nicht(schnell)), 'e.schnell'),
      hint(240, alle(schnell, nicht(normal)), 'e.normal')],
    rules: [ansage(alle(sprungBefehl, nicht(schnell), nicht(normal)), 'a.sprung'),
      ansage(alle(schnell, nicht(normal)), 'a.normal'), ansage(alle(normal, nicht(schnell)), 'a.schnell'),
      { if: alle(schnell, normal), do: [{ oda: '@ende' }, { setFlag: { trainingFertig: true } }] }],
    objectives: [obj('schnell', 'schnell', schnell), obj('normal', 'normal', normal)],
  };

  const steps = [stand, kurs, ziele, kampf, reparatur, sprung];
  for (const s of steps) s.timers = s.timers.flat();   // hint() und start() liefern Listen

  return {
    $schema: '../regiebuch/regiebuch.schema.json',
    _kommentar: 'TRA-01 E: ERZEUGT von tools/gen-tra-captain.js (nicht von Hand ändern; node tools/gen-tra-captain.js). ' + (v === 'tafel' ? 'Tafel-Variante des Captain-Trainings' : 'Sprachvariante des Captain-Trainings') + ' (Lobby-Option trainingSprache, Tabelle TRAININGSMODI in server/sim/training.js: buch / buchSprache). Ablauf stand, kurs, ziele, kampf, reparatur, sprung; Ziel-Ids in server/sim/training-erkennung.js.',
    format: 'regiebuch/1',
    id: V.id,
    kopf: { titel: V.titel, art: 'intern', auftraggeber: 'tesk', zielspieldauer_min: 10, feldzug: null },
    erwartet: { trainingFertig: false },
    buch: { von: [{ npc: 'tesk' }], briefing: '@buch.briefing', belohnung: '@buch.belohnung' },
    buehne: { orte: ['hafen', 'splitter', 'b7', 'vaelen'] },
    steps,
    ausgaenge: {
      erfolg: { beschreibung: 'Training geschafft (Abzeichen Captain).', folgen: [] },
      verloren: { beschreibung: 'Training abgebrochen.', folgen: [] },
    },
    texte: texte(v),
  };
}

function erzeugen() { return Object.keys(VARIANTEN).map((v) => ({ datei: path.join(DIR, VARIANTEN[v].datei), inhalt: JSON.stringify(buch(v), null, 2) + '\n' })); }

if (require.main === module) {
  const pruefen = process.argv.includes('--check');
  let abweichend = 0;
  for (const { datei, inhalt } of erzeugen()) {
    if (pruefen) {
      const ist = fs.existsSync(datei) ? fs.readFileSync(datei, 'utf8').replace(/\r\n/g, '\n') : null;
      if (ist !== inhalt) { abweichend++; console.log('ABWEICHEND: ' + path.relative(process.cwd(), datei)); }
    } else { fs.writeFileSync(datei, inhalt); console.log('geschrieben: ' + path.relative(process.cwd(), datei)); }
  }
  if (pruefen) { console.log(abweichend ? abweichend + ' Datei(en) weichen von der Erzeugung ab' : 'Bücher entsprechen der Erzeugung'); process.exit(abweichend ? 1 : 0); }
}
module.exports = { VARIANTEN, buch, erzeugen, ZIEL_MAX, HINWEIS_MAX };
