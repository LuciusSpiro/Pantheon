'use strict';
// TRA-04 C / TRA-03 P2a: erzeugt das Regiebuch des Fliegen-Trainings aus EINER Beschreibung (das Buch ist kein Handwerk mehr, siehe tools/gen-tra-captain.js):
//   content/regiebuecher/tra_fliegen.regiebuch.json
// TRA-03 P2a: das Buch ist eine Lektionsreihe mit Ausbilder-Stimme (der Ausbilder ist ODA), keine Abhakliste. Ein Schritt je Ziel, jeder Schritt zeigt die ganze Checkliste seiner Lektion.
//   L1 Ablegen und Gefühl fürs Schiff   l1_hoch, l1_runter, l1_ruder, l1_stopp                 (Satz keine)
//   L2 Slalom                           l2_tor1 … l2_tor5                                      (Satz slalom, Zwischenlob je Tor, Treffer: Kommentar statt Abbruch)
//   L3 Ausweichen                       l3_start, l3_fehl (durchlaufender Schritt), l3_versuch  (Satz ausweichen, Fehlversuche zählen über die Flags fehl1 bis fehl3)
//   L4 Faltsprung                       l4_ring, l4_falt, l4_zurueck; S1: l4_guertel, l4_ring_wieder (Satz keine)
//   L5 Schnellsprung                    l5_hin (+ _neu, _wieder), l5_rueck (+ _neu, _wieder), l5_heim (+ _neu), l5_nach_hin, l5_nach_rueck   (S2)
//   L6 Rückkehr                         l6_dock, l6_ablegen, l6_fertig
// Ziel-Ids der Erkennung und Prüfungen: server/sim/training-erkennung.js, server/mission/bausteine/training.js. Regeln des Buchs:
//   - jede Lektion beginnt mit einer Ansage (timer at <= 1, Schlüssel ansage.*), die sagt, WARUM man das braucht; Ton: ein Ausbilder, der erklärt (wir-Form)
//   - jedes erreichte Ziel: abgehakt (objectives) UND eine Bestätigung des Ausbilders (ok.<ziel>, im enter des Folgeschritts, auch bei Autopilot/Kurs)
//   - Hinweise (hinweis.*, garantie hinweis) kommen 20 s nach Schrittstart, wenn das Ziel fehlt, und BEGLEITEN (Taste, Konsole, Bedeutung in einem Satz); nach einem Fehlschlag kommt sofort ein Kommentar (kommentar.*)
//   - Satzwechsel der Brocken (training_brocken) an den Lektionsgrenzen
//   - Warteschlange des Clients (6 Zeilen, Anzeigedauer anzeigeDauer): höchstens 2 Ansagen je Schritt, die zweite erst nach Ende der ersten, der Hinweis (20 s) erst nach der letzten; Erklärungen stehen dort, wo sie passieren (Regeln: ok.ring5 beim Ring, ansage.l5d beim Zwischenhalt)
// Der Erkennung der Ziele nach: Faltsprung = ein Hop (sprung), Schnellsprung = Reise über mindestens 2 Hops (schnellsprung, nie über den Ortswechsel).
//   node tools/gen-tra-fliegen.js           schreibt das Buch
//   node tools/gen-tra-fliegen.js --check   prüft, dass die Datei auf der Platte der Erzeugung entspricht (tools/test-training-fliegen.js)
const fs = require('fs');
const path = require('path');
const Training = require('../server/sim/training.js');
const Locations = require('../shared/locations.js');
const Erk = require('../server/sim/training-erkennung.js');

const DATEI = path.join(__dirname, '..', 'content', 'regiebuecher', 'tra_fliegen.regiebuch.json');

// ---------- Bedingungen ----------
const z = (id) => ({ check: { name: 'training_ziel', id } });
const alle = (...l) => ({ all: l });
const eines = (...l) => ({ any: l });
const nicht = (c) => ({ not: c });
const flag = (name) => ({ flag: name });
const nahe = (station) => ({ near: { station } });
const angedockt = (b) => ({ docked: b });
const ort = (id) => ({ atLocation: id });
const ziel = (id) => ({ dest: id });
const route = (id) => ({ check: { name: 'training_route', ziel: id } });
const steht = (ab) => ({ check: { name: 'training_steht', ab } });
const reiseLaeuft = { check: 'reise_laeuft' };   // Spielzustand, kein Trainingsziel
const brockenWartet = { check: 'training_brocken_wartet' };   // ein gewählter Brockensatz steht noch nicht, weil die Lerche einem Brocken im Weg liegt (TRA-03 P1 Nacharbeit)

// ---------- Aktionen ----------
const oda = (key) => ({ oda: '@' + key });
const wenn = (c, a) => Object.assign({ if: c }, a);
const setze = (name) => ({ setFlag: { [name]: true } });
const sprungziel = (id) => ({ do: 'training_sprungziel', ziel: id });
const brocken = (satz) => ({ do: 'training_brocken', satz });
const vergessen = (praefix) => ({ do: 'training_vergessen', praefix });

// ---------- Zahlen ----------
// Die Abstände in den Texten stehen NICHT frei im Text, sondern kommen aus der Tabelle (server/sim/training.js TRAININGSMODI.training_fliegen.brocken.hafen.*) und der Lage von Station und Liegeplatz
// (shared/locations.js), gerundet; tools/test-training-fliegen.js rechnet sie unabhängig nach. Die Tabellenfelder punkte werden nirgends gelesen (siehe Bericht), die Quelle ist brocken.
const ALLSTOPP_AB = 400;        // Abstand zur Station, ab dem der Allstopp der Lektion 1 gilt (Prüfung training_steht und Text, eine Zahl)
const ROLLE_RICHTWERT = 150;    // Anhaltspunkt im Text „näher als … vor dem Bug“; muss innerhalb der Erkennung liegen (ROLLE_NAH 450, tools/test-training-fliegen.js)
function zahlen() {
  const T = Training.TRAININGSMODI.training_fliegen.brocken.hafen;
  const szene = Locations.get('hafen').scene; const station = szene.station; const dock = szene.dock;
  const sl = T.slalom; const bro = (id) => sl.brocken.find((b) => b.id === id);
  const tormitte = sl.tore.map(([a, b]) => (bro(a).x + bro(b).x) / 2);
  const start = T.ausweichen.start;
  if (Math.abs(start.y - dock.y) > 1) throw new Error('Die Flugachse des Ausweichens liegt nicht auf Höhe des Liegeplatzes: der Text „auf Höhe des Liegeplatzes“ stimmte nicht mehr');
  return {
    startlinie: Math.round((start.x - station.x) / 10) * 10,              // östlich der Station
    tor1: Math.floor((tormitte[0] - station.x) / 100) * 100,              // „gut …“ östlich der Station
    torAbstand: Math.round((tormitte[0] - tormitte[1]) / 10) * 10,        // Abstand der Tore voneinander
    quer: Erk.AUSWEICH_QUER,                                              // höchstens so weit neben der Flugachse löst die Startlinie aus
  };
}
const Z = zahlen();

// ---------- Texte ----------
// Schlüssel: buch.*, ziel.* (Checkliste, höchstens 44 Zeichen), ok.<ziel> (Bestätigung), ansage.* (Lektionsbeginn und Erklärung), hinweis.* (Begleitung bei fehlendem Ziel), kommentar.* (Fehlschlag, Ereignis).
// Alle ODA-Zeilen höchstens 120 Zeichen (Checker), keine Zitate in „…“ (tools/test-training-sprechformeln.js liest sie als Sprechformeln).
// Regeln aller Texte (tools/test-training-fliegen.js prüft sie): Abstände „400 m“, Zeiten „8 s“; Stufen ¼ ½ ¾ voll; Tasten voll („Shift+A oder Shift+D“); Hinweise beginnen nie mit „Noch“/„Wieder“ und rügen nicht;
// keine Prüflogik; „Sektor“ statt „Hop“; die Rolle ist der Ausweg zur Seite, nicht die Notbremse; Sektorname „Boje B-7“.
const TEXTE = {
  'buch.briefing': 'Training Fliegen: Ablegen, Slalom, Ausweichen, Faltsprung, Schnellsprung und Andocken, ohne Gegner.',
  'buch.belohnung': 'Abzeichen Fliegen',

  // ----- Checkliste (HUD, höchstens 44 Zeichen) -----
  'ziel.hoch': 'Ablegen: Schub hoch (W)',
  'ziel.runter': 'Schub zurücknehmen (S)',
  'ziel.ruder': 'Ruder legen (A / D)',
  'ziel.stopp': `Allstopp (X), ${ALLSTOPP_AB} m von der Station`,
  'ziel.tor1': 'Slalom: Tor 1 von 5',
  'ziel.tor2': 'Slalom: Tor 2 von 5',
  'ziel.tor3': 'Slalom: Tor 3 von 5',
  'ziel.tor4': 'Slalom: Tor 4 von 5',
  'ziel.tor5': 'Slalom: Tor 5 von 5',
  'ziel.ausweichen': 'Dem Brocken ausweichen (Shift+A / Shift+D)',
  'ziel.ring': 'Sprungring nach Vaelen anfliegen',
  'ziel.falt': 'Faltsprung nach Vaelen (F)',
  'ziel.zurueck': 'Faltsprung zurück zum Hafen (F)',
  'ziel.heim4': 'Zurück zum Hafen springen (F)',
  'ziel.ring5': 'Sprungring zum Gürtel anfliegen',
  'ziel.hin': 'Schnellsprung nach Boje B-7 (G)',
  'ziel.rueck': 'Schnellsprung zurück zum Hafen (G)',
  'ziel.nachholen': 'Zurückspringen und neu starten (F)',
  'ziel.heim': 'Schnellsprung zum Hafen (G)',
  'ziel.dock': 'Im Hafen andocken',
  'ziel.ablegen': 'Wieder ablegen (W)',

  // ----- Lektion 1: Ablegen und Gefühl fürs Schiff -----
  'ansage.l1a': 'Wir fliegen heute selbst. Erst das Gefühl: Die Lerche ist träge, und wer das kennt, trifft später, wohin er will.',
  'ansage.l1b': 'Dafür setzen wir uns mit E an die Steuerkonsole ganz vorn auf der Brücke. Ein W gibt Schub, und die Lerche legt ab.',
  'hinweis.hoch': 'Die Steuerkonsole steht ganz vorn auf der Brücke: Mit E setzt du dich dran, mit W gibt die Lerche Schub und legt ab.',
  'ok.hoch': 'Abgelegt. Das erste W löst die Leinen, jedes weitere W gibt eine Stufe mehr Schub.',
  'ansage.l1c': 'Mehr Tempo ist nicht immer besser. Nimm mit S eine Stufe zurück und achte darauf, wie träge die Lerche reagiert.',
  'hinweis.runter': 'Mit S an der Steuerkonsole nehmen wir eine Stufe Schub zurück; der Temporegler zeigt sie, die Lerche gleitet nach.',
  'ok.runter': 'Gut. Sie bremst nicht sofort, sie gleitet noch ein Stück. Merk dir das für enge Stellen.',
  'ansage.l1d': 'Jetzt lenken: A dreht nach links, D nach rechts. Erst dreht sich die Nase, dann folgt der Kurs; das braucht Gefühl.',
  'hinweis.ruder': 'A dreht die Lerche nach links, D nach rechts; kurz halten genügt, die Nase folgt träge.',
  'ok.ruder': 'So fühlt sich Lenken an: erst die Drehung, dann der Kurs. Das brauchen wir gleich im Slalom.',
  'ansage.l1e': `Zum Anhalten gibt es den Allstopp: Flieg mindestens ${ALLSTOPP_AB} m von der Station weg, dann X, und wir warten, bis sie steht.`,
  'hinweis.stopp': `X ist der Allstopp: Schub auf null, die Lerche bremst von selbst. Dafür brauchen wir ${ALLSTOPP_AB} m Abstand zur Station.`,
  'hinweis.stopp_nah': `Wir stehen noch zu nah an der Station. Flieg weiter raus, mindestens ${ALLSTOPP_AB} m, und drück dort noch einmal X.`,
  'hinweis.wieder_ab': 'Wir liegen wieder am Liegeplatz, das passiert beim Rangieren. W gibt Schub und legt ab, dann geht es weiter.',
  'ok.stopp': 'Sie steht. So bremsen wir, wenn es eng wird. Und eng wird es gleich: der Slalom.',

  // ----- Lektion 2: Slalom -----
  'ansage.l2a': 'Slalom: Im Osten stehen fünf Tore aus je zwei Brocken. Wer hier sauber fliegt, kommt später überall durch.',
  'ansage.l2b': `Wir fliegen von Ost nach West. Tor 1 ist das östlichste, gut ${Z.tor1} m östlich der Station; ruhig, die Lerche ist träge.`,
  'kommentar.parcours_wartet': 'Flieg ein Stück weiter, dann bauen wir den Parcours auf.',
  'hinweis.tor1': `Tor 1 liegt gut ${Z.tor1} m östlich der Station, etwa auf Höhe des Liegeplatzes. Mit Stufe ½ kommen wir ruhig hin.`,
  'hinweis.tor2': `Tor 2 liegt ${Z.torAbstand} m weiter westlich. Wir drehen früh mit A oder D ein und nehmen Tempo raus, wenn es eng wird.`,
  'hinweis.tor3': `Tor 3 liegt ${Z.torAbstand} m weiter westlich. Wir drehen früh mit A oder D ein und nehmen Tempo raus, wenn es eng wird.`,
  'hinweis.tor4': `Tor 4 liegt ${Z.torAbstand} m weiter westlich. Wir drehen früh mit A oder D ein und nehmen Tempo raus, wenn es eng wird.`,
  'hinweis.tor5': `Tor 5 ist das letzte, ${Z.torAbstand} m weiter westlich. Auch hier drehen wir früh mit A oder D ein und bleiben ruhig.`,
  'ok.tor1': `Tor 1 geschafft. Weiter nach Westen, das nächste Tor liegt ${Z.torAbstand} m dahinter.`,
  'ok.tor2': 'Tor 2 sitzt. Kurs halten und früh eindrehen, dann bleiben wir in der Mitte.',
  'ok.tor3': 'Tor 3 geschafft, mehr als die Hälfte. Das Tempo bestimmen wir, nicht die Lerche.',
  'ok.tor4': 'Tor 4 sitzt. Noch eins, dann ist die Gasse geschafft.',
  'ok.tor5': 'Slalom geschafft. Kurs halten und Tempo dosieren: genau das haben wir geübt.',
  'kommentar.treffer1': 'Ein Treffer: Der Schild fängt ihn ab und wirft uns zurück. Kein Schaden, aber wir wollen die Mitte der Tore treffen.',
  'kommentar.treffer2': 'Wieder ein Brocken. Tempo runter und früher eindrehen, dann bleiben wir in der Mitte.',

  // ----- Lektion 3: Ausweichen -----
  // Zwei Ansagen zum Lektionsbeginn (mehr passen vor den Hinweis nicht); wo die Startlinie liegt, sagt der Hinweis ausweichen1 (nach 20 s), jeder Fehlversuch bekommt einen Kommentar
  'ansage.l3a': 'Ausweichen: Treibt uns ein Brocken vor den Bug, kommt Lenken oft zu spät. Dann ist die Rolle unser Ausweg zur Seite.',
  'ansage.l3b': 'Shift+A rollt nach links, Shift+D nach rechts: ein Ruck zur Seite, danach lädt die Rolle 7 s. Wir fliegen Stufe ¾.',
  'kommentar.brocken_wartet': 'Flieg ein Stück weiter, dann setzen wir den Übungsbrocken.',
  'hinweis.ausweichen1': `Wir brauchen Anlauf: mit ¾ von Westen über die Startlinie, ${Z.startlinie} m östlich der Station auf Höhe des Liegeplatzes.`,
  'hinweis.ausweichen2': 'Shift+A oder Shift+D an der Steuerkonsole rollt die Lerche ruckartig zur Seite, kurz bevor der Brocken uns erreicht.',
  'kommentar.vorbei': 'Sauber vorbeigelenkt, aber das war das Ruder. Hier üben wir die Rolle: Shift+A oder Shift+D, kurz vor dem Brocken.',
  'kommentar.treffer': 'Erwischt, der Schild hat es abgefangen. Die Rolle muss kommen, bevor der Brocken da ist; genau das üben wir.',
  'kommentar.knapp': 'Das hat noch nicht gepasst. Shift+A oder Shift+D, wenn der Brocken nah vor dem Bug steht, nicht viel früher.',
  'kommentar.wieder': 'Die Rolle lädt 7 s. Wir fliegen hinter die Startlinie zurück und mit ¾ noch einmal nach Osten, dann von vorn.',
  'kommentar.abstand': `Ein Anhaltspunkt: Ist der Brocken näher als ${ROLLE_RICHTWERT} m vor dem Bug, sofort Shift+A oder Shift+D. Etwas früher schadet nicht.`,
  'hinweis.ausweichen3': 'Neuer Anlauf: hinter die Startlinie, mit Stufe ¾ nach Osten darüber und kurz vor dem Brocken Shift+A oder Shift+D.',
  'ok.ausweichen': 'Ausgewichen. Mit der Rolle haben wir uns Platz verschafft, ohne zu bremsen.',

  // ----- Lektion 4: Faltsprung -----
  // Am Lektionsbeginn die Leitformel und der Weg (zwei Ansagen); die Ladung wird im Ring erklärt (l4_falt), woher das Ziel kommt, beim Rückweg (l4_zurueck)
  'ansage.l4a': 'Der Faltsprung ist das, was wir tun, wenn wir den Sektor wechseln: ein Sprung, sofort, in den Nachbarsektor.',
  'ansage.l4d': 'Heute springen wir nach Vaelen und zurück. Der Ring nach Vaelen liegt unten am Südrand, der Randpfeil zeigt hin.',
  'hinweis.ring': 'Der Randpfeil zeigt zum Ring nach Vaelen, unten am Südrand. Flieg hinein: Im Ring lädt der Antrieb, 8 s.',
  'kommentar.falscher_ring': 'Achtung, das ist der Ring zum Gürtel: F springt von hier in den Gürtel. Nach Vaelen geht es am Ring unten.',
  'ok.ring': 'Im Ring. Hier lädt der Antrieb, das Ziel Vaelen ist gesetzt. Wir bleiben im Ring, bis der Antrieb geladen ist.',
  'ansage.l4b': 'Der Antrieb braucht dafür 8 s Ladung, und das geht nur am Sprungpunkt: im Ring um die Boje am Sektorrand.',
  'kommentar.bereit_f': 'Antrieb geladen. Jetzt F: ein Sprung in den Nachbarsektor, sofort.',
  'hinweis.falt': 'Im Ring lädt der Antrieb 8 s; ist er geladen, löst F an der Steuerkonsole den Faltsprung nach Vaelen aus.',
  'hinweis.falt_ring': 'Wir sind aus dem Ring nach Vaelen gerutscht, von hier ginge F woandershin. Zurück in den Ring unten am Südrand.',
  'ok.falt': 'Vaelen. Ein Sprung, ein Sektor: So ist der Faltsprung gedacht.',
  'ansage.l4c': 'Das Ziel kommt vom Ring, in dem wir stehen, die Automatik setzt es; sonst wählt es der Captain auf der Sternkarte.',
  'hinweis.zurueck': 'Das Ziel Hafen steht. Sobald der Antrieb geladen ist, springt F an der Steuerkonsole zurück in den Hafen.',
  'kommentar.guertel': 'Du standst am Ring zum Gürtel. Dort geht F in den Gürtel. Wir wollen nach Vaelen: der Ring unten.',
  'kommentar.guertel_weg': 'Kein Problem: Wir springen mit F zurück in den Hafen und nehmen dort den Ring nach Vaelen.',
  'hinweis.guertel': 'Wir stehen im Ring zurück zum Hafen: Ist der Antrieb geladen, löst F an der Steuerkonsole den Sprung aus.',
  'kommentar.wieder_hafen': 'Wieder im Hafen. Jetzt den Ring unten nehmen, nach Vaelen: Der Randpfeil zeigt hin.',
  'ok.zurueck': 'Zurück im Hafen. Der Faltsprung sitzt: ein Sprung, ein Sektor.',

  // ----- Lektion 5: Schnellsprung -----
  // Am Lektionsbeginn zwei Ansagen (Weg, Leitformel); der Rest kommt dort, wo er passiert: 8 s Ladung beim Erreichen des Rings (ok.ring5),
  // 4 s je Sektor, Zwischensektoren und Abfangen beim ersten Zwischenhalt (ansage.l5d), „Wann welcher“ als Rückblick nach dem Rückweg (Eintritt von l6_dock)
  'ansage.l5a': 'Die Koordinaten für den Schnellsprung sind gesetzt: Boje B-7. Flieg zur Boje und aktiviere den Schnellsprung, G.',
  'ansage.l5b': 'Der Schnellsprung ist eine schnelle Abfolge von Faltsprüngen: die ganze Route in einem Zug.',
  'hinweis.hin1': 'Der Randpfeil zeigt zum Ring Richtung Gürtel, oben rechts. Im Ring lädt der Antrieb 8 s, dann löst G die Route aus.',
  'hinweis.hin2': 'Sind wir im Ring und der Antrieb geladen, startet G an der Steuerkonsole die ganze Route nach Boje B-7 in einem Zug.',
  'ok.ring5': 'Im Ring, die Route steht. Der Antrieb lädt 8 s; geführt wird nur über Sektoren, in denen wir schon waren.',
  'kommentar.bereit_g': 'Antrieb geladen. Jetzt G: die ganze Route in einem Zug.',
  'ansage.l5d': '4 s je Sektor. Die Zwischensektoren fliegen wir real durch; Gegner könnten uns abfangen, im Training sind sie aus.',
  'kommentar.route_weg_b7': 'Die Route war weg. Ich habe das Ziel B-7 neu gesetzt.',
  'kommentar.route_weg_hafen': 'Die Route war weg. Ich habe das Ziel Hafen neu gesetzt.',
  'kommentar.route_weg_warum': 'Ein F in die falsche Richtung verwirft die Route. Wir fliegen zum richtigen Ring und nehmen G.',
  'kommentar.nach_f': 'Das war F, ein Sprung in den Nachbarsektor. Der Schnellsprung geht über die ganze Route, mit G. Das holen wir nach.',
  'kommentar.nach_abbruch': 'Die Reise ist abgebrochen: Ein G unterwegs stoppt sie. Mit F zurück an den Anfang, dann holen wir sie nach.',
  'hinweis.nachholen': 'Wir stehen im Ring zurück: Ist der Antrieb geladen, springt F an der Steuerkonsole in den vorigen Sektor.',
  'kommentar.wieder_b7': 'Wieder bei Boje B-7. Noch einmal zurück, diesmal ganz mit G: Antrieb laden, dann G.',
  'kommentar.heim': 'Das waren Faltsprünge, kein Schnellsprung. Von hier holt uns G über den Gürtel in einem Zug zurück in den Hafen.',
  'hinweis.heim': 'Im Ring bei Boje B-7: Ist der Antrieb geladen, bringt G an der Steuerkonsole die ganze Route zurück in den Hafen.',
  'kommentar.wieder_hin': 'Wieder im Hafen. Noch einmal hin, diesmal ganz mit G: Ring zum Gürtel, laden, G.',
  'ok.hin': 'Boje B-7. Mehrere Sektoren in einem Zug, ohne anzuhalten: Das war der Schnellsprung.',
  'ansage.l5f': 'Zurück ebenso: Das Ziel Hafen ist gesetzt. Sobald der Antrieb geladen ist, G.',
  'ansage.l5e': 'Wann welcher: F für den Nachbarsektor, G für eine Strecke über mehrere erkundete Sektoren; bei nur einem geht G nicht.',
  'hinweis.rueck': 'G an der Steuerkonsole bringt uns über den Gürtel zurück in den Hafen, sobald der Antrieb geladen ist.',
  'ok.rueck': 'Zurück im Hafen. Hin und zurück, beides mit G: Jetzt kennst du den Unterschied zu F.',

  // ----- Lektion 6: Rückkehr -----
  'ansage.l6a': 'Zum Schluss das Andocken: Wer sauber anlegt, schont die Hülle. Langsam heran, der Rest geht von selbst.',
  'hinweis.dock': 'Der Liegeplatz liegt rechts der Station. Langsam heranfliegen, Temporegler runter: Angedockt wird von selbst.',
  'ok.dock': 'Fest. Sanft angelegt, so schonen wir Schiff und Nerven.',
  'ansage.l6b': 'Noch einmal ablegen, W: Dann ist das Training geschafft.',
  'hinweis.ablegen': 'W an der Steuerkonsole gibt Schub und legt ab.',
  'ok.ablegen': 'Abgelegt. Das war das Flugtraining: Du kannst die Lerche fliegen.',
};

// ---------- Zeitgeber ----------
const HINWEIS_S = 20;   // spätestens so viele Sekunden nach Schrittstart kommt der erste Hinweis (Begleitung), wenn das Ziel fehlt
// Anzeigedauer einer ODA-Zeile im Client (public/js/hud.js update): Tippen 45 Zeichen/s plus Haltezeit 3,5 s + 0,025 s je Zeichen, bei leerer Warteschlange. Zwei Ansagen eines Schritts liegen
// mindestens so weit auseinander, der Hinweis kommt erst nach der letzten (tools/test-training-fliegen.js). Die Warteschlange des Clients fasst 6 Zeilen, die älteste fliegt raus.
const anzeigeDauer = (text) => text.length / 45 + 3.5 + text.length * 0.025;
const ansage = (at, key) => ({ at, oda: '@' + key });
function ansagenFolge(keys, ab) {   // Ansagen hintereinander: jede erst, wenn die vorige ausgezeigt ist (ganze Sekunden)
  const out = []; let at = ab == null ? 1 : ab;
  for (const key of keys) { out.push(ansage(at, key)); at = Math.ceil(at + anzeigeDauer(TEXTE[key])); }
  return out;
}
const hinweis = (at, bedingung, key) => ({ at, if: bedingung, oda: '@hinweis.' + key, garantie: 'hinweis' });
const wiederAb = () => hinweis(HINWEIS_S, angedockt(true), 'wieder_ab');   // wer noch/wieder am Liegeplatz steht, bekommt den Ablege-Hinweis
const kommentar = (at, key, bedingung) => (bedingung === undefined ? { at, oda: '@kommentar.' + key } : { at, if: bedingung, oda: '@kommentar.' + key });

// ---------- Checklisten ----------
// Eine Lektion ist eine Liste von Zielen; ein Schritt zeigt sie alle: Ziele davor abgehakt (true), das aktuelle mit seiner Bedingung, die späteren offen (false)
const punkt = (id, done) => ({ id, text: '@ziel.' + id, done });
function liste(ziele, aktuell, bedingungen) {   // ziele: Ids, aktuell: Index des Ziels dieses Schritts (oder Liste von Indizes), bedingungen: { id: Bedingung }
  const akt = [].concat(aktuell);
  return ziele.map((id, i) => punkt(id, akt.includes(i) ? bedingungen[id] : i < Math.min(...akt) ? true : false));
}

// ---------- Schritte ----------
// Schlüsselreihenfolge wie im Buch: id, loc, enter, timers, rules, objectives, on, next, skip.
const weiter = (wennBed, goto) => ({ if: wennBed, goto });
function schritt(id, o) {
  const s = { id };
  if (o.loc) s.loc = o.loc;
  if (o.enter) s.enter = o.enter;
  if (o.timers) s.timers = o.timers;
  if (o.rules) s.rules = o.rules;
  s.objectives = o.objectives;
  if (o.on) s.on = o.on;
  s.next = o.next;
  s.skip = [];
  return s;
}

// ---------- Lektion 1: Ablegen und Gefühl fürs Schiff ----------
const L1 = ['hoch', 'runter', 'ruder', 'stopp'];
const stoppErreicht = alle(z('allstopp'), steht(ALLSTOPP_AB));   // Allstopp gedrückt UND die Lerche steht, mindestens ALLSTOPP_AB (400 m) von der Station (aus jeder Lage lösbar; training_steht ist Zustand)
const unterwegs = angedockt(false);                      // wer wieder am Liegeplatz steht, bekommt statt des Lenk-Hinweises den Ablege-Hinweis (wieder_ab)
const zuNah = alle(steht(0), nahe(ALLSTOPP_AB));         // steht, aber noch innerhalb der 400 m
const L1_BED = { hoch: z('tempo_hoch'), runter: z('tempo_runter'), ruder: z('ruder'), stopp: stoppErreicht };
function lektion1() {
  const l1 = (i, id, nach, o) => schritt(id, Object.assign({ loc: 'hafen', objectives: liste(L1, i, L1_BED), next: [weiter(L1_BED[L1[i]], nach)] }, o));
  return [
    l1(0, 'l1_hoch', 'l1_runter', {
      enter: [brocken('keine')],
      timers: ansagenFolge(['ansage.l1a', 'ansage.l1b']).concat([hinweis(HINWEIS_S, nicht(z('tempo_hoch')), 'hoch')]),
    }),
    l1(1, 'l1_runter', 'l1_ruder', {
      enter: [oda('ok.hoch')],
      timers: [ansage(1, 'ansage.l1c'), hinweis(HINWEIS_S, alle(nicht(z('tempo_runter')), unterwegs), 'runter'), wiederAb()],
    }),
    l1(2, 'l1_ruder', 'l1_stopp', {
      enter: [oda('ok.runter')],
      timers: [ansage(1, 'ansage.l1d'), hinweis(HINWEIS_S, alle(nicht(z('ruder')), unterwegs), 'ruder'), wiederAb()],
    }),
    l1(3, 'l1_stopp', 'l2_tor1', {
      enter: [oda('ok.ruder'), vergessen('allstopp')],   // Allstopp frisch: er zählt hier, an der genannten Stelle
      timers: [ansage(1, 'ansage.l1e'), hinweis(HINWEIS_S, zuNah, 'stopp_nah'), hinweis(HINWEIS_S, alle(nicht(zuNah), unterwegs), 'stopp'), wiederAb()],
    }),
  ];
}

// ---------- Lektion 2: Slalom ----------
const L2 = ['tor1', 'tor2', 'tor3', 'tor4', 'tor5'];
const L2_BED = Object.fromEntries(L2.map((id, i) => [id, z('slalom_tor:' + (i + 1))]));
function lektion2() {
  const out = [];
  for (let i = 0; i < 5; i++) {
    const n = i + 1; const id = 'l2_tor' + n;
    const vorher = i === 0 ? 'ok.stopp' : 'ok.tor' + i;
    out.push(schritt(id, {
      loc: 'hafen',
      enter: i === 0 ? [oda(vorher), brocken('slalom')] : [oda(vorher)],
      timers: (i === 0 ? ansagenFolge(['ansage.l2a', 'ansage.l2b']) : []).concat([hinweis(HINWEIS_S, nicht(L2_BED['tor' + n]), 'tor' + n)]),
      rules: i === 0 ? [{ if: brockenWartet, do: [oda('kommentar.parcours_wartet')] }] : undefined,   // der Satz steht erst, wenn die Lerche dem Brocken nicht mehr im Weg liegt: das sagen wir an
      objectives: liste(L2, i, L2_BED),
      on: { asteroid: [wenn(nicht(flag('slalomTreffer')), oda('kommentar.treffer1')), wenn(flag('slalomTreffer'), oda('kommentar.treffer2')), setze('slalomTreffer')] },
      next: [weiter(L2_BED['tor' + n], n < 5 ? 'l2_tor' + (n + 1) : 'l3_start')],
    }));
  }
  return out;
}

// ---------- Lektion 3: Ausweichen ----------
const L3 = ['ausweichen'];
const ausgewichen = z('ausgewichen');
const L3_BED = { ausweichen: ausgewichen };
const fehlschlag = z('ausweich_fehl');   // JEDER nicht gelungene Versuch (Treffer, Vorbeiflug mit dem Ruder, zu nah, Umweg, Zeitüberschreitung)
function lektion3() {
  const gemeinsam = (o) => Object.assign({ loc: 'hafen', objectives: liste(L3, 0, L3_BED) }, o);
  const naechste = () => [weiter(ausgewichen, 'l4_ring'), weiter(fehlschlag, 'l3_fehl')];
  return [
    schritt('l3_start', gemeinsam({
      enter: [oda('ok.tor5'), brocken('ausweichen')],
      timers: ansagenFolge(['ansage.l3a', 'ansage.l3b']).concat([hinweis(HINWEIS_S, nicht(ausgewichen), 'ausweichen1'), hinweis(45, nicht(ausgewichen), 'ausweichen2')]),
      rules: [{ if: brockenWartet, do: [oda('kommentar.brocken_wartet')] }],
      next: naechste(),
    })),
    // Durchlaufender Schritt nach einem Fehlschlag (ausweich_fehl: Treffer, Vorbeiflug mit dem Ruder, zu nah, Umweg, Zeitüberschreitung): zählt den Fehlversuch (fehl1 bis fehl3 reichen von unten nach oben durch),
    // kommentiert SOFORT jeden Fall und nimmt die Fehlschlag-Ziele zurück, damit der nächste Fehlschlag wieder zählt. Danach geht es im Schritt l3_versuch weiter.
    schritt('l3_fehl', gemeinsam({
      enter: [
        wenn(z('vorbeigeflogen'), oda('kommentar.vorbei')),
        wenn(alle(z('brocken_treffer'), nicht(z('vorbeigeflogen'))), oda('kommentar.treffer')),
        wenn(alle(nicht(z('brocken_treffer')), nicht(z('vorbeigeflogen'))), oda('kommentar.knapp')),   // zu nah ohne Treffer, Umweg, Zeitüberschreitung
        wenn(flag('fehl2'), setze('fehl3')), wenn(flag('fehl1'), setze('fehl2')), setze('fehl1'),
        vergessen('vorbeigeflogen'), vergessen('brocken_treffer'), vergessen('ausweich_fehl'),
      ],
      timers: [hinweis(HINWEIS_S, nicht(ausgewichen), 'ausweichen3')],
      next: [weiter(true, 'l3_versuch')],
    })),
    schritt('l3_versuch', gemeinsam({
      timers: [kommentar(3, 'wieder'), kommentar(9, 'abstand', flag('fehl3')), hinweis(HINWEIS_S, nicht(ausgewichen), 'ausweichen3')],
      next: naechste(),
    })),
  ];
}

// ---------- Lektion 4: Faltsprung ----------
const L4 = ['ring', 'falt', 'zurueck'];
const ringVaelen = alle(z('sprungpunkt'), ziel('vaelen'));   // im Ring, und die Automatik hat Vaelen gesetzt (am Ring zum Gürtel steht dort der Gürtel)
const L4_BED = { ring: ringVaelen, falt: ort('vaelen'), zurueck: ort('hafen') };
const imGuertelOhneReise = alle(ort('splitter'), nicht(reiseLaeuft));
const bereitF = { jumpReady: [oda('kommentar.bereit_f')] };
function lektion4() {
  const ringSchritt = (id, enter, ansagen) => schritt(id, {
    loc: 'hafen',
    enter,
    timers: ansagen.concat([hinweis(HINWEIS_S, nicht(ringVaelen), 'ring')]),
    rules: [{ if: alle(z('sprungpunkt'), nicht(ziel('vaelen'))), do: [oda('kommentar.falscher_ring')] }],   // S1: Ring zum Gürtel statt Vaelen, sofort erklären (einmal je Schritt)
    objectives: liste(L4, 0, L4_BED),
    next: [weiter(ringVaelen, 'l4_falt'), weiter(imGuertelOhneReise, 'l4_guertel')],   // S1: auch vor dem Ring (F am falschen Ring, bevor der Schritt weiterschaltet) landet man im Gürtel
  });
  return [
    ringSchritt('l4_ring', [oda('ok.ausweichen'), brocken('keine'), vergessen('sprungpunkt'), sprungziel('vaelen')],
      ansagenFolge(['ansage.l4a', 'ansage.l4d'])),
    schritt('l4_falt', {
      enter: [oda('ok.ring')],
      timers: [ansage(1, 'ansage.l4b'), hinweis(HINWEIS_S, alle(nicht(ort('vaelen')), nicht(ziel('vaelen'))), 'falt_ring'), hinweis(HINWEIS_S, alle(nicht(ort('vaelen')), ziel('vaelen')), 'falt')],
      objectives: liste(L4, 1, L4_BED),
      on: bereitF,
      next: [weiter(ort('vaelen'), 'l4_zurueck'), weiter(imGuertelOhneReise, 'l4_guertel')],   // S1: im Splittergürtel gelandet (falscher Ring)
    }),
    schritt('l4_zurueck', {
      enter: [oda('ok.falt'), sprungziel('hafen')],
      timers: [ansage(1, 'ansage.l4c'), hinweis(HINWEIS_S, nicht(ort('hafen')), 'zurueck')],
      objectives: liste(L4, 2, L4_BED),
      on: bereitF,
      next: [weiter(ort('hafen'), 'l5_hin')],
    }),
    // S1: Rückweg aus dem Gürtel. Wir stehen im Gürtel am Ring zurück zum Hafen; das Ziel Hafen ist gesetzt, F bringt uns zurück
    schritt('l4_guertel', {
      enter: [oda('kommentar.guertel'), vergessen('sprung'), sprungziel('hafen')],
      timers: [kommentar(2, 'guertel_weg'), hinweis(HINWEIS_S, nicht(ort('hafen')), 'guertel')],
      objectives: [punkt('heim4', ort('hafen'))],
      on: bereitF,
      next: [weiter(ort('hafen'), 'l4_ring_wieder')],
    }),
    ringSchritt('l4_ring_wieder', [oda('kommentar.wieder_hafen'), vergessen('sprungpunkt'), sprungziel('vaelen')], []),
  ];
}

// ---------- Lektion 5: Schnellsprung ----------
// Hin B-7 und zurück zum Hafen, beides mit G. Schnellsprung zählt NUR über das Ziel schnellsprung (Reise über mindestens 2 Hops), nie über den Ortswechsel (S2).
// Fehlerwege: Route verfallen (neu setzen), F oder Abbruch im Zwischenhalt (Gürtel, keine laufende Reise): mit F weiter, nachholen. Das Buch kann sie nicht verfehlen:
//   hin:  Ziel B-7 (von Hafen), Erfolg = Ziel schnellsprung      rueck: Ziel Hafen (von B-7), nach Erfolg zählt hinOk      heim: der Weg B-7 -> Hafen nach F,F (Ziel zählt als Schnellsprung)
const L5 = ['ring5', 'hin', 'rueck'];
const schnell = z('schnellsprung');
const ringZumGuertel = alle(z('sprungpunkt'), route('b7'), nicht(ziel('vaelen')));   // im Ring, die Route nach B-7 steht und die Automatik hat nicht Vaelen gesetzt
const L5_BED = { ring5: ringZumGuertel, hin: schnell, rueck: schnell };
const bereitG = { jumpReady: [oda('kommentar.bereit_g')] };
const routeVerloren = (wohin) => alle(nicht(route(wohin)), nicht(reiseLaeuft), nicht(ort(wohin)), nicht(ort('splitter')));   // Route zum Ziel verfallen, nicht gerade angekommen, nicht im Zwischenhalt
// o: { ziel (Ort-Id des Sprungziels), enter (Aktionen des Eintritts), ansagen, hinweise, erfolg (Folgeschritt), ueberF (Schritt, wenn das Ziel über Faltsprünge erreicht ist), nachholen (Schritt bei F/Abbruch im Zwischenhalt), neu (Schritt bei verfallener Route) }
function gSchritt(id, o) {
  return schritt(id, {
    enter: o.enter,
    timers: (o.ansagen || []).concat(o.hinweise),
    rules: o.regeln,
    objectives: o.objectives,
    on: bereitG,
    // Reihenfolge zählt: Erfolg nur über das Ziel schnellsprung; am Ziel angekommen, aber über Faltsprünge (sprung ohne Schnellsprung, F,F): die Lektion ist NICHT abgeschlossen (o.ueberF);
    // im Zwischenhalt ohne laufende Reise: nachholen; Route verfallen: neu setzen
    next: [weiter(schnell, o.erfolg), weiter(alle(ort(o.ziel), z('sprung'), nicht(schnell)), o.ueberF), weiter(imGuertelOhneReise, o.nachholen), weiter(routeVerloren(o.ziel), o.neu)],
  });
}
const neuEnter = (wohin, key) => [vergessen('sprungpunkt'), vergessen('sprung'), vergessen('schnellsprung'), sprungziel(wohin), oda(key), oda('kommentar.route_weg_warum')];
function lektion5() {
  const hinObj = liste(L5, [0, 1], L5_BED);
  const hinHinweise = [hinweis(HINWEIS_S, nicht(ringZumGuertel), 'hin1'), hinweis(40, alle(ringZumGuertel, nicht(schnell)), 'hin2')];
  const hinRegeln = [{ if: ringZumGuertel, do: [oda('ok.ring5')] },   // 8 s Ladung und erkundete Sektoren: dort, wo es passiert
    { if: alle(ort('splitter'), reiseLaeuft), do: [oda('ansage.l5d')] }];   // 4 s je Sektor, Zwischensektoren real, Gegner könnten abfangen: beim ersten Zwischenhalt (der erste Sektor hat dann 4 s gedauert)
  const hinVon = (id, enter, ansagen) => gSchritt(id, { ziel: 'b7', enter, ansagen, hinweise: hinHinweise, regeln: hinRegeln, objectives: hinObj, erfolg: 'l5_rueck', ueberF: 'l5_heim', nachholen: 'l5_nach_hin', neu: 'l5_hin_neu' });
  const rueckObj = [punkt('ring5', true), punkt('hin', flag('hinOk')), punkt('rueck', schnell)];
  const rueckHinweise = [hinweis(HINWEIS_S, nicht(schnell), 'rueck')];
  const rueckVon = (id, enter, ansagen) => gSchritt(id, { ziel: 'hafen', enter, ansagen, hinweise: rueckHinweise, objectives: rueckObj, erfolg: 'l6_dock', ueberF: 'l5_hin_wieder', nachholen: 'l5_nach_rueck', neu: 'l5_rueck_neu' });
  const heimObj = [punkt('heim', schnell)];
  const heimVon = (id, enter) => gSchritt(id, { ziel: 'hafen', enter, hinweise: [hinweis(HINWEIS_S, nicht(schnell), 'heim')], objectives: heimObj, erfolg: 'l5_hin_wieder', ueberF: 'l5_hin_wieder', nachholen: 'l5_nach_rueck', neu: 'l5_heim_neu' });
  const vergiss = [vergessen('sprungpunkt'), vergessen('sprung'), vergessen('schnellsprung')];
  // Nachholen: wir stehen im Gürtel am Ring, an dem wir angekommen sind (gemessen: nach F wie nach einem Abbruch der Reise ist das der Ring zurück zum Herkunftsort); F bringt uns zurück, dann beginnt die Strecke von vorn.
  // herkunft = Ort, aus dem wir kamen. Wer stattdessen quer durch den Gürtel zum anderen Ring fliegt und dort springt, landet auf der Gegenseite (der Folgeschritt fängt es ab).
  const nach = (id, herkunft) => schritt(id, {
    enter: [wenn(z('sprung'), oda('kommentar.nach_f')), wenn(nicht(z('sprung')), oda('kommentar.nach_abbruch')),
      sprungziel(herkunft), vergessen('sprung'), vergessen('schnellsprung')],
    timers: [hinweis(HINWEIS_S, nicht(eines(ort('hafen'), ort('b7'))), 'nachholen')],
    objectives: [punkt('nachholen', eines(ort('hafen'), ort('b7')))],
    on: bereitF,
    next: id === 'l5_nach_hin' ? [weiter(ort('b7'), 'l5_heim'), weiter(ort('hafen'), 'l5_hin_wieder')] : [weiter(ort('b7'), 'l5_rueck_wieder'), weiter(ort('hafen'), 'l5_hin_wieder')],
  });
  return [
    hinVon('l5_hin', [oda('ok.zurueck')].concat(vergiss, [sprungziel('b7')]),
      ansagenFolge(['ansage.l5a', 'ansage.l5b'])),
    hinVon('l5_hin_neu', neuEnter('b7', 'kommentar.route_weg_b7'), []),
    hinVon('l5_hin_wieder', [oda('kommentar.wieder_hin')].concat(vergiss, [sprungziel('b7')]), []),
    rueckVon('l5_rueck', [oda('ok.hin'), setze('hinOk'), vergessen('schnellsprung'), vergessen('sprung'), sprungziel('hafen')], [ansage(1, 'ansage.l5f')]),
    rueckVon('l5_rueck_neu', neuEnter('hafen', 'kommentar.route_weg_hafen'), []),
    rueckVon('l5_rueck_wieder', [oda('kommentar.wieder_b7')].concat(vergiss, [sprungziel('hafen')]), []),
    heimVon('l5_heim', [oda('kommentar.heim')].concat(vergiss, [sprungziel('hafen')])),
    heimVon('l5_heim_neu', neuEnter('hafen', 'kommentar.route_weg_hafen')),
    nach('l5_nach_hin', 'hafen'),
    nach('l5_nach_rueck', 'b7'),
  ];
}

// ---------- Lektion 6: Rückkehr ----------
const L6 = ['dock', 'ablegen'];
const L6_BED = { dock: angedockt(true), ablegen: alle(flag('dockOk'), angedockt(false)) };
function lektion6() {
  return [
    schritt('l6_dock', {
      loc: 'hafen',
      enter: [oda('ok.rueck'), oda('ansage.l5e')],   // „Wann welcher“ als Rückblick, wenn beide Sprungarten geflogen sind
      timers: [ansage(1, 'ansage.l6a'), hinweis(HINWEIS_S, angedockt(false), 'dock')],
      objectives: liste(L6, 0, L6_BED),
      next: [weiter(angedockt(true), 'l6_ablegen')],
    }),
    schritt('l6_ablegen', {
      loc: 'hafen',
      enter: [oda('ok.dock'), setze('dockOk')],
      timers: [ansage(1, 'ansage.l6b'), hinweis(HINWEIS_S, angedockt(true), 'ablegen')],
      objectives: liste(L6, 1, L6_BED),
      next: [weiter(angedockt(false), 'l6_fertig')],
    }),
    schritt('l6_fertig', {
      enter: [oda('ok.ablegen'), setze('trainingFertig')],
      objectives: [],
      next: [],
    }),
  ];
}

function schritte() { return [].concat(lektion1(), lektion2(), lektion3(), lektion4(), lektion5(), lektion6()); }

// ---------- Buch ----------
function buch() {
  const steps = schritte();
  return {
    $schema: '../regiebuch/regiebuch.schema.json',
    _kommentar: 'TRA-04 C / TRA-03 P2a: ERZEUGT von tools/gen-tra-fliegen.js (nicht von Hand ändern; node tools/gen-tra-fliegen.js). TRA-01 D: Training Fliegen (Abzeichen Fliegen), kopf.art intern: nie im Angebotsbrett, nie in der Kampagne. Rahmen und Start in server/sim/training.js (Tabelle TRAININGSMODI: vorerkunden, reise, brocken, brockenSchaden, odaKommentareAus). Lektionsreihe mit Ausbilder-Stimme (der Ausbilder ist ODA): L1 Ablegen und Gefühl fürs Schiff, L2 Slalom, L3 Ausweichen, L4 Faltsprung, L5 Schnellsprung, L6 Rückkehr. Ein Schritt je Ziel, jeder Schritt zeigt die ganze Checkliste seiner Lektion; erreichte Ziele bleiben abgehakt (training_ziel ist dauerhaft) und bekommen eine Bestätigung des Ausbilders (ok.*). Jede Lektion beginnt mit einer Ansage (Timer bis 1 s), der Hinweis-Timer eines Schritts zählt ab dem Schrittstart (20 s) und begleitet nur, wenn das Ziel fehlt. Brockensätze und Satzwechsel an den Lektionsgrenzen (training_brocken). Das Sprungziel setzt der Modus (training_sprungziel). Schnellsprung zählt nur über das Ziel schnellsprung, nie über den Ortswechsel. Gegnerfrei: im Hafen, bei der Vaelen-Karawane (Faltsprung der Übung), bei B-7 und im Splittergürtel (nur Zwischenhalt des Schnellsprungs, kein Aufenthalt) spawnt nichts; die Tabelle schaltet das Abfangen im Schnellsprung ab und hält Brocken schildschonend.',
    format: 'regiebuch/1',
    id: 'tra_fliegen',
    kopf: { titel: 'Training Fliegen', art: 'intern', auftraggeber: 'tesk', zielspieldauer_min: 8, feldzug: null },
    erwartet: { trainingFertig: false, hinOk: false, dockOk: false, slalomTreffer: false, fehl1: false, fehl2: false, fehl3: false },
    buch: { von: [{ npc: 'tesk' }], briefing: '@buch.briefing', belohnung: '@buch.belohnung' },
    buehne: { orte: ['hafen', 'splitter', 'b7', 'vaelen'] },
    steps,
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
module.exports = { buch, erzeugen, anzeigeDauer };
