'use strict';
// TRA-04 C: erzeugt das Regiebuch des Fliegen-Trainings aus EINER Beschreibung (das Buch ist kein Handwerk mehr, siehe tools/gen-tra-captain.js):
//   content/regiebuecher/tra_fliegen.regiebuch.json
// Ablauf: Abschnitt A (Steuer im Hafen): a_hoch, a_runter, a_ruder, a_stopp, a_rolle, a_station; Abschnitt B (Sprünge und Andocken): b_sprungpunkt, b_falt, b_zurueck, b_schnell,
// b_rueckflug, b_zurueck_b7, b_andocken, b_ablegen, b_fertig. Ein Schritt je Ziel, jeder Schritt zeigt die ganze Checkliste des Abschnitts. Ziel-Ids und Bedeutung: server/sim/training-erkennung.js.
//   node tools/gen-tra-fliegen.js           schreibt das Buch
//   node tools/gen-tra-fliegen.js --check   prüft, dass die Datei auf der Platte der Erzeugung entspricht (tools/test-training-fliegen.js)
const fs = require('fs');
const path = require('path');

const DATEI = path.join(__dirname, '..', 'content', 'regiebuecher', 'tra_fliegen.regiebuch.json');

// ---------- Bedingungen ----------
const z = (id) => ({ check: { name: 'training_ziel', id } });
const alle = (...l) => ({ all: l });
const nicht = (c) => ({ not: c });
const flag = (name) => ({ flag: name });
const nahe = (station) => ({ near: { station } });
const angedockt = (b) => ({ docked: b });
const ort = (id) => ({ atLocation: id });
const reiseLaeuft = { check: 'reise_laeuft' };   // Spielzustand, kein Trainingsziel

// ---------- Aktionen ----------
const oda = (key) => ({ oda: '@' + key });
const setze = (name) => ({ setFlag: { [name]: true } });
const sprungziel = (ziel) => ({ do: 'training_sprungziel', ziel });

// ---------- Texte (ODA-Zeilen: intro.*, hinweis.*; Checkliste: ziel.*) ----------
const TEXTE = {
  'buch.briefing': 'Training Fliegen: Temporegler, Ruder, Allstopp, Ausweichrolle, Sprünge und Andocken, ohne Gegner.',
  'buch.belohnung': 'Abzeichen Fliegen',
  // Checkliste (HUD)
  'ziel.hoch': 'Ablegen, Schub hoch (W)',
  'ziel.runter': 'Temporegler runter (S)',
  'ziel.ruder': 'Ruder legen (A / D)',
  'ziel.stopp': 'Allstopp (X)',
  'ziel.rolle': 'Ausweichrolle (Shift+A / D)',
  'ziel.station': 'Hafenstation anfliegen',
  'ziel.sprungpunkt': 'Sprungpunkt anfliegen',
  'ziel.falt': 'Faltsprung (F) zur Karawane',
  'ziel.schnell': 'Schnellsprung (G) zu B-7',
  'ziel.dock': 'Im Hafen andocken',
  'ziel.ablegen': 'Wieder ablegen (W)',
  // Einführung beim Schrittstart
  'intro.start': 'Fliegen üben. Steuerkonsole ganz vorn auf der Brücke: E. Dann W – Schub hoch, die Lerche legt ab.',
  'intro.sprung': 'Sprungübung. Ziel Vaelen-Karawane ist gesetzt. Steuer in den Ring der Sprungboje – der Randpfeil zeigt hin.',
  'intro.zurueck': 'Das Ziel Hafen ist gesetzt – gleich wieder F, wir bleiben nicht hier.',
  'intro.schnell': 'Neues Ziel: Boje B-7. Erst zur Sprungboje Richtung Gürtel (Randpfeil), dann G: alle Sektoren in einem Zug.',
  'intro.zurueck_b7': 'Du bist im Splittergürtel statt am Hafen. Das Ziel B-7 ist gesetzt: F springt zurück, dann G noch einmal.',
  'intro.rueckflug': 'Boje B-7. Das Ziel Hafen ist gesetzt – G holt uns über den Gürtel zurück.',
  // Hänger-Hinweise
  'hinweis.hoch': 'Steuerkonsole vorn auf der Brücke: E. W gibt Schub, das erste W legt ab. Dann vom Liegeplatz wegfliegen.',
  'hinweis.runter': 'S nimmt eine Stufe zurück. Die Stufe steht am Temporegler.',
  'hinweis.ruder': 'A dreht nach links, D nach rechts. Kurz halten genügt.',
  'hinweis.stopp': 'X ist der Allstopp: Schub auf Null, das Schiff bremst von selbst.',
  'hinweis.rolle': 'Shift+A rollt nach links, Shift+D nach rechts – ein Ruck zur Seite, danach lädt die Rolle kurz.',
  'hinweis.station': 'Erst ein Stück von der Station wegfliegen, dann wieder heran: Abstand unter 260.',
  'hinweis.sprungpunkt': 'Der Randpfeil zeigt zur Sprungboje. Steuer in den Ring um die Boje; mehr Schub spart Zeit.',
  'hinweis.falt': 'Steht das Schiff im Ring, lädt der Sprungantrieb. Ist er voll, löst F den Faltsprung aus.',
  'hinweis.zurueck': 'Das Ziel Hafen steht. F springt zurück, sobald der Antrieb geladen ist.',
  'hinweis.zurueck_b7': 'Das Ziel B-7 steht. F springt zurück, sobald der Antrieb geladen ist.',
  'hinweis.schnell': 'Steuer in den Ring der Sprungboje Richtung Gürtel; ist der Antrieb voll, löst G die ganze Route aus.',
  'hinweis.rueckflug': 'G bringt uns über den Gürtel zurück zum Hafen, sobald der Antrieb geladen ist.',
  'hinweis.andocken': 'Der Liegeplatz liegt rechts der Station. Langsam heranfliegen, Temporegler runter – angedockt wird von selbst.',
  'hinweis.ablegen': 'W gibt Schub und legt ab.',
  'hinweis.wieder_ab': 'Wieder am Liegeplatz? W gibt Schub und legt ab, dann geht es weiter.',
};

// ---------- Zeitgeber ----------
const intro = (key) => ({ at: 0.5, oda: '@' + key });
const hinweis = (at, wenn, key) => ({ at, if: wenn, oda: '@hinweis.' + key, garantie: 'hinweis' });
const wiederAb = () => hinweis(20, angedockt(true), 'wieder_ab');   // Abschnitt A nach dem ersten Schritt: wer noch/wieder am Liegeplatz steht, bekommt den Ablege-Hinweis

// ---------- Checklisten ----------
const hochErreicht = alle(z('tempo_hoch'), nicht(nahe(400)));   // erst vom Liegeplatz weg zählt Schub hoch
const stationErreicht = alle(flag('hafenWeit'), nahe(260));     // erst weit weg (Regel in a_station), dann wieder heran
const ziel = (id, done) => ({ id, text: '@ziel.' + id, done });

const checklisteA = () => [
  ziel('hoch', hochErreicht),
  ziel('runter', z('tempo_runter')),
  ziel('ruder', z('ruder')),
  ziel('stopp', z('allstopp')),
  ziel('rolle', z('ausweichen')),
  ziel('station', stationErreicht),
];
const checklisteB = () => [
  ziel('sprungpunkt', z('sprungpunkt')),
  ziel('falt', flag('faltOk')),
  ziel('schnell', flag('schnellOk')),
  ziel('dock', flag('dockOk')),
  ziel('ablegen', alle(flag('dockOk'), angedockt(false))),
];

// ---------- Schritte ----------
// Schlüsselreihenfolge wie im Buch: id, loc, enter, timers, rules, objectives, next, skip. Weiter-Bedingungen: weiter(bedingung, schrittId), mehrere nacheinander geprüft.
const weiter = (wenn, goto) => ({ if: wenn, goto });
function schritt(id, o) {
  const s = { id };
  if (o.loc) s.loc = o.loc;
  if (o.enter) s.enter = o.enter;
  if (o.timers) s.timers = o.timers;
  if (o.rules) s.rules = o.rules;
  s.objectives = o.objectives;
  s.next = o.next;
  s.skip = [];
  return s;
}

// Abschnitt A: ein Schritt je Ziel im Hafen; der Hinweis-Timer zählt ab Schrittstart, also ab dem letzten erreichten Ziel
const aSchritt = (id, nach, bedingung, hinweisKey, o) => schritt(id, {
  loc: 'hafen',
  timers: [].concat(o && o.intro ? [intro(o.intro)] : [], [hinweis(o && o.hinweisAt || 45, nicht(bedingung), hinweisKey)], o && o.ohneWiederAb ? [] : [wiederAb()]),
  rules: o && o.rules,
  objectives: checklisteA(),
  next: [weiter(bedingung, nach)],
});

// Abschnitt B: Schritte mit eigener Bedingung für den Hinweis und das Weiter
const bSchritt = (id, o) => schritt(id, Object.assign({ objectives: checklisteB() }, o));
const splitterOhneReise = alle(ort('splitter'), nicht(reiseLaeuft));   // Schnellsprung abgebrochen: Zwischenhalt im Splittergürtel

function schritte() {
  return [
    aSchritt('a_hoch', 'a_runter', hochErreicht, 'hoch', { intro: 'intro.start', ohneWiederAb: true }),
    aSchritt('a_runter', 'a_ruder', z('tempo_runter'), 'runter'),
    aSchritt('a_ruder', 'a_stopp', z('ruder'), 'ruder'),
    aSchritt('a_stopp', 'a_rolle', z('allstopp'), 'stopp'),
    aSchritt('a_rolle', 'a_station', z('ausweichen'), 'rolle'),
    schritt('a_station', {
      loc: 'hafen',
      timers: [hinweis(60, nicht(stationErreicht), 'station')],
      rules: [{ if: nicht(nahe(500)), do: [setze('hafenWeit')] }],   // weit genug weg: ab jetzt zählt das Anfliegen
      objectives: checklisteA(),
      next: [weiter(stationErreicht, 'b_sprungpunkt')],
    }),
    bSchritt('b_sprungpunkt', {
      loc: 'hafen',
      enter: [sprungziel('vaelen'), oda('intro.sprung')],
      timers: [hinweis(60, nicht(z('sprungpunkt')), 'sprungpunkt')],
      next: [weiter(z('sprungpunkt'), 'b_falt')],
    }),
    bSchritt('b_falt', {
      timers: [hinweis(40, nicht(ort('vaelen')), 'falt')],
      next: [weiter(ort('vaelen'), 'b_zurueck')],
    }),
    bSchritt('b_zurueck', {
      enter: [setze('faltOk'), sprungziel('hafen'), oda('intro.zurueck')],
      timers: [hinweis(40, nicht(ort('hafen')), 'zurueck')],
      next: [weiter(ort('hafen'), 'b_schnell')],
    }),
    bSchritt('b_schnell', {
      enter: [sprungziel('b7'), oda('intro.schnell')],
      timers: [hinweis(90, nicht(ort('b7')), 'schnell')],
      next: [weiter(ort('b7'), 'b_rueckflug'), weiter(splitterOhneReise, 'b_zurueck')],
    }),
    bSchritt('b_rueckflug', {
      enter: [setze('schnellOk'), sprungziel('hafen'), oda('intro.rueckflug')],
      timers: [hinweis(90, nicht(ort('hafen')), 'rueckflug')],
      next: [weiter(ort('hafen'), 'b_andocken'), weiter(splitterOhneReise, 'b_zurueck_b7')],
    }),
    bSchritt('b_zurueck_b7', {
      enter: [sprungziel('b7'), oda('intro.zurueck_b7')],
      timers: [hinweis(40, nicht(ort('b7')), 'zurueck_b7')],
      next: [weiter(ort('b7'), 'b_rueckflug')],
    }),
    bSchritt('b_andocken', {
      loc: 'hafen',
      timers: [hinweis(60, angedockt(false), 'andocken')],
      next: [weiter(angedockt(true), 'b_ablegen')],
    }),
    bSchritt('b_ablegen', {
      loc: 'hafen',
      enter: [setze('dockOk')],
      timers: [hinweis(30, angedockt(true), 'ablegen')],
      next: [weiter(angedockt(false), 'b_fertig')],
    }),
    schritt('b_fertig', {
      enter: [setze('trainingFertig')],
      objectives: [],
      next: [],
    }),
  ];
}

// ---------- Buch ----------
function buch() {
  return {
    $schema: '../regiebuch/regiebuch.schema.json',
    _kommentar: 'TRA-04 C: ERZEUGT von tools/gen-tra-fliegen.js (nicht von Hand ändern; node tools/gen-tra-fliegen.js). TRA-01 D: Training Fliegen (Abzeichen Fliegen), kopf.art intern: nie im Angebotsbrett, nie in der Kampagne. Rahmen und Start in server/sim/training.js (Tabelle TRAININGSMODI: vorerkunden, reise). Ein Schritt je Ziel, jeder Schritt zeigt die ganze Checkliste (Abschnitt A: Steuer im Hafen, B: Sprünge und Andocken); erreichte Ziele bleiben abgehakt (training_ziel ist dauerhaft). Der Hinweis-Timer eines Schritts zählt ab dem Schrittstart, also ab dem letzten erreichten Ziel: er feuert nur, wenn der Spieler dort hängt. Das Sprungziel setzt der Modus (training_sprungziel). Gegnerfrei: im Hafen, bei der Vaelen-Karawane (Faltsprung der Übung), bei B-7 und im Splittergürtel (nur Zwischenhalt des Schnellsprungs, kein Aufenthalt) spawnt nichts, Brocken treffen im Zwischenhalt nicht (gemessen, tools/test-training-fliegen.js); die Tabelle schaltet das Abfangen im Schnellsprung ab.',
    format: 'regiebuch/1',
    id: 'tra_fliegen',
    kopf: { titel: 'Training Fliegen', art: 'intern', auftraggeber: 'tesk', zielspieldauer_min: 8, feldzug: null },
    erwartet: { trainingFertig: false, hafenWeit: false, faltOk: false, schnellOk: false, dockOk: false },
    buch: { von: [{ npc: 'tesk' }], briefing: '@buch.briefing', belohnung: '@buch.belohnung' },
    buehne: { orte: ['hafen', 'splitter', 'b7', 'vaelen'] },
    steps: schritte(),
    ausgaenge: {
      erfolg: { beschreibung: 'Training geschafft (Flag trainingFertig, Abzeichen Fliegen).', folgen: [] },
      verloren: { beschreibung: 'Training abgebrochen (nur von Tests ausgelöst).', folgen: [] },
    },
    texte: TEXTE,
  };
}

function erzeugen() { return [{ datei: DATEI, inhalt: JSON.stringify(buch(), null, 2) + '\n' }]; }

if (require.main === module) {
  const pruefen = process.argv.includes('--check');
  let abweichend = 0;
  for (const { datei, inhalt } of erzeugen()) {
    if (pruefen) {
      const ist = fs.existsSync(datei) ? fs.readFileSync(datei, 'utf8').replace(/\r\n/g, '\n') : null;
      if (ist !== inhalt) { abweichend++; console.log('ABWEICHEND: ' + path.relative(process.cwd(), datei)); }
    } else { fs.writeFileSync(datei, inhalt); console.log('geschrieben: ' + path.relative(process.cwd(), datei)); }
  }
  if (pruefen) { console.log(abweichend ? abweichend + ' Datei(en) weichen von der Erzeugung ab' : 'Buch entspricht der Erzeugung'); process.exit(abweichend ? 1 : 0); }
}
module.exports = { buch, erzeugen };
