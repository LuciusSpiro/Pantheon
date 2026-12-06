'use strict';
// BOT-01 C2a: Mutationsproben zu tools/test-bot-befehle-nav.js. Jede Mutation (Umgebungsvariable BOT_NAV_MUT, die der Test selbst einhaengt) muss den Test rot machen:
//   mensch     die Absicht wird bei Menschenuebernahme nicht verworfen (Mensch gewinnt faellt)
//   kein_ziel  die Zielaufloesung findet immer ein Ziel (kein_ziel wird nicht mehr gemeldet)
//   abstand    nav.abstand tut nichts (der Abstand wird nicht gehalten)
//   wachposten_auf             erlaubt() laesst jede Nachricht durch (captain.*, hello ...)
//   jammer_reise_raus          nav.sprung ohne Vorpruefung Reise/Stoersender/Transfer (der noch alte blockedReason faengt es nicht)
//   ausweichen_im_befehl_raus  ein Befehl weicht Ladungen und Geschossen nicht aus
//   sprung_hex                 nav.sprung hex:<id> waehlt wieder das Sprungziel des Captains (W1)
//   sprung_blockiert_raus      die nav.sprung-Absicht ignoriert eine Blockade nach der Annahme (W2, Zombie-Absicht)
//   schub_aussenteam           die Schub-Absicht laeuft mit Aussenteam unten weiter (W3)
//   schub_ohne_fels            nav.schub weicht Felsen nicht aus (K1a)
//   schub_rueckwaerts_wie_viertel  rueckwaerts landet auf der Stufe viertel (BOT-01 D: das Schiff faehrt nicht rueckwaerts)
//   schub_rueckwaerts_vom_bug  rueckwaerts ohne Felsen- und Randsicht vom Heck (BOT-01 D)
// BOT-06 A (Test tools/test-bot-rueckfrage.js, laufen ohne Repo-Dateien zu aendern, Dauer je Lauf rund eine Minute):
//   sprache_direkt               nav.sprung per Sprache/Text setzt die Absicht sofort (Rueckfrage umgangen)
//   bestaetigen_ohne_rueckfrage  bot.bestaetigen ohne offene Rueckfrage fuehrt trotzdem aus
//   ablauf_ignoriert             die Rueckfrage laeuft nach 12 s nicht ab
//   anderer_befehl_verwirft_nicht  ein anderer Befehl (nav.stopp, bot.status, taste) laesst die Rueckfrage offen
//   veraltet_fehlt               ein inzwischen geaendertes Sprungziel wird bei bot.bestaetigen nicht bemerkt
// BOT-06 C1 (Test tools/test-bot-rueckfrage.js):
//   art_ignoriert                die Ausfuehrung des Sprungs ignoriert die gemerkte art (Faltsprung fliegt die Route, Schnellsprung nur einen Hop)
//   schnell_ohne_route           Schnellsprung ohne gueltige Route wird angenommen statt keine_route
// BOT-06 C Nacharbeit (Test tools/test-bot-rueckfrage.js):
//   art_nicht_festgenagelt       die Absicht traegt art wie im Befehl (bei "Sprung" null) und nie das Endziel der Route: die Ausfuehrung entscheidet neu nach der Lage (Szenarien a bis c)
// BOT-06 C2 (Test tools/test-bot-bojen.js):
//   boje_unbekannt_angenommen    nav.kurs nimmt jede Kante als Boje an (auch unbekannte und fremde Kanten, statt kein_ziel)
//   naechste_ohne_radius         boje:naechste nimmt die naechste Boje auch dann, wenn man schon an ihr steht
// --trocken: prueft nur, dass jede Mutation einen Angriffspunkt hat (Exporte vorhanden), ohne zu laufen.
// Ohne Mutation laeuft der Test gruen (Gegenprobe). Dauer: je Lauf rund eine Minute.   node tools/mutation-bot-befehle-nav.js [--trocken] [name ...]
const { spawnSync } = require('child_process');
const path = require('path');
const TEST_NAV = path.join(__dirname, 'test-bot-befehle-nav.js'), TEST_RF = path.join(__dirname, 'test-bot-rueckfrage.js'), TEST_BJ = path.join(__dirname, 'test-bot-bojen.js');
const alle = ['mensch', 'kein_ziel', 'abstand', 'wachposten_auf', 'jammer_reise_raus', 'ausweichen_im_befehl_raus', 'sprung_hex', 'sprung_blockiert_raus', 'schub_aussenteam', 'schub_ohne_fels', 'schub_rueckwaerts_wie_viertel', 'schub_rueckwaerts_vom_bug'];
const RF = ['sprache_direkt', 'bestaetigen_ohne_rueckfrage', 'ablauf_ignoriert', 'anderer_befehl_verwirft_nicht', 'veraltet_fehlt', 'art_ignoriert', 'schnell_ohne_route', 'art_nicht_festgenagelt'];
const BJ = ['boje_unbekannt_angenommen', 'naechste_ohne_radius'];
const trocken = process.argv.includes('--trocken');
const namen = process.argv.slice(2).filter((x) => x !== '--trocken');
const gewaehlt = namen.length ? namen : alle.concat(RF, BJ);
if (trocken) {   // Angriffspunkte: die Funktionen, die test-bot-rueckfrage.js ersetzt, muessen existieren; jede gewaehlte Mutation muss bekannt sein
  const Rf = require('../server/bots/rueckfrage.js'), Nav = require('../server/bots/befehle/navigation.js'), Bf = require('../server/bots/befehle/index.js');
  const da = ['oeffnen', 'bestaetigen', 'verwerfen', 'setzeUhr', 'offen'].every((k) => typeof Rf[k] === 'function') && typeof Bf.sprungPruefen === 'function' && typeof Nav['nav.sprung'] === 'function';
  const bekannt = gewaehlt.every((x) => alle.includes(x) || RF.includes(x) || BJ.includes(x));
  console.log(da && bekannt ? 'trocken: alle Angriffspunkte vorhanden (' + gewaehlt.length + ' Mutationen)' : 'trocken: FEHLER (Angriffspunkt fehlt oder Mutation unbekannt)');
  process.exit(da && bekannt ? 0 : 2);
}
let fails = 0;
for (const m of ['', ...gewaehlt]) {
  const test = BJ.includes(m) ? TEST_BJ : RF.includes(m) ? TEST_RF : TEST_NAV;
  const r = spawnSync(process.execPath, [test], { env: Object.assign({}, process.env, { BOT_NAV_MUT: m }), encoding: 'utf8', maxBuffer: 1 << 26 });
  const rot = r.status !== 0;
  const zeilen = (r.stdout || '').split('\n').filter((l) => l.includes('FEHLER'));
  const gut = m ? rot : !rot;
  if (!gut) fails++;
  console.log(`${gut ? 'ok  ' : 'FEHLER'} ${m ? 'Mutation ' + m + ': Test ist ' + (rot ? 'rot (' + zeilen.length + ' Fehler, z. B. ' + (zeilen[0] || '').trim().slice(0, 90) + ')' : 'GRUEN (nicht erkannt)') : 'ohne Mutation: Test ist ' + (rot ? 'ROT' : 'gruen')}`);
}
console.log(fails ? `\nmutation-bot-befehle-nav: ${fails} Fehler` : '\nmutation-bot-befehle-nav: alle ok');
if (fails) process.exit(1);
