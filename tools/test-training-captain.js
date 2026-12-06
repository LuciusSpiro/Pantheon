'use strict';
// TRA-01 E: Captain-Training (Setup, Übungsziele, Wächter, Bücher, Läufe), headless über den echten Lobby-Weg.
//   node tools/test-training-captain.js
//   Bücher       tra_captain / tra_captain_sprache: Checker, Katalog (nie im Brett), Erzeugung (gen-tra-captain.js --check), Quellen je Variante, Ziel-Ids, Hinweise (<= 120 Zeichen)
//   Setup        1 Mensch an der Captain-Konsole + 3 Bots an Navigation/Ops/Technik (Livia/Cassius/Titus), errors 0; andere Modi bekommen keine Bots; Lobby-Bots werden nicht doppelt angelegt
//   Ops-Sperre   Cassius schießt nicht unkommandiert (auch nicht nach bot.automatik), erst nach ops.feuer_frei; Abschuss, Nachrücken an dieselbe Stelle, keine Marken
//   Ziele        zwei stationäre, unbewaffnete Relais (Drift 0, hp 2, kein Schuss), einzeln anvisierbar (objekt / markiert / naechstes), Neustart räumt sie
//   Reparatur    tech.reparieren zieht ein System nach vorn; "repariert" nur mit Befehl, nie durch Eigenreparatur
//   Sprünge      normaler Sprung und Schnellsprung (Route), vorerkunden nötig, keine Zufallsbegegnung im Schnellsprung
//   Tab          im Stand: tab:helm und tab:captain; Tab-Falle: Sicherheitsstopp am Szenenrand, nur ohne Mensch am Steuer und ohne Bot-Kurs
//   Abzeichen    beide Varianten über den scripted Lauf (sim-training-captain.js), richtige Variante; Neustart behält die Bots
//   Zwei Seiten  Befehle mit der Quelle der anderen Variante zählen nicht; nav.sprung zählt wie alle sprechbaren Befehle über die Quellen der Variante (TRA-03 P3)
//   Sprung       Tafel/Taste ohne Rückfrage; Sprache/Text: Rückfrage, das Ziel zählt erst nach "Ja" (nicht beim Öffnen, nicht nach "Nein"), mit der Quelle der Frage
//   Abbruch      der Sprung-Schritt hängt nicht, wenn Livia den Ring nicht erreicht (sprungNachAbbruch, tools/sim-training-captain.js --abbruch): Tafel und Sprache
//   Texte        genaue Eingabe je Ziel (Formeln aus tools/tra-sprechformeln.js), Checklistenzeilen höchstens ZIEL_MAX Zeichen, erster Hinweis je Schritt spätestens HINWEIS_MAX s
//   Breite       Zeilenbudget je Darstellung bei 1280 px (HUD zu Fuß, Captain-Liste Lage, Titel, Tab-Ziel am Streifen), gemessen mit der echten Pixelschrift und dem echten Zeilenaufbau
//   Hinweise     Begleithinweise erlaubt, Hänger-Hinweise erst bei Stillstand; ein Hänger bekommt genau einen Hinweis; keine Doppelansage durch CONSOLE_HELP
const fs = require('fs');
const path = require('path');
const Checker = require('../server/mission/checker.js');
const Mission = require('../server/sim/mission.js');
const Training = require('../server/sim/training.js');
const Captain = require('../server/sim/training-captain.js');
const Erk = require('../server/sim/training-erkennung.js');
const Station = require('../server/sim/station.js');
const Lauf = require('../server/bots/lauf.js');
const Crew = require('../server/sim/crew.js');
const Sim = require('./sim-training-captain.js');
const Gen = require('./gen-tra-captain.js');   // ZIEL_MAX, Erzeugung
const HINWEIS_GRENZE = 20;   // Abnahme 7 (TRA-03): erster Hinweis je Schritt spätestens nach 20 s. Bewusst NICHT Gen.HINWEIS_MAX: sonst zieht eine Änderung im Generator die Grenze mit und der Test bleibt grün

let n = 0, fails = 0;
const ok = (c, t) => { n++; if (c) console.log('  ok   ' + t); else { fails++; console.log('  FEHLER ' + t); } };
function section(name, body) {
  console.log('\n[' + name + ']');
  try { body(); } catch (e) { fails++; n++; console.log('  FEHLER Abschnitt abgebrochen: ' + (e.stack || e).toString().split('\n').slice(0, 5).join(' | ')); }
}
const DIR = path.join(__dirname, '..', 'content', 'regiebuecher');
const lesen = (id) => JSON.parse(fs.readFileSync(path.join(DIR, id + '.regiebuch.json'), 'utf8'));

// Partie bis die Bots an ihren Stationen sitzen
function bereit(seed, sprache) {
  const P = Sim.partie(seed || 3, !!sprache);
  P.run(20, () => ['helm', 'weapons', 'technik'].every((k) => P.g.players.some((p) => p.bot && Station.stationOf(p) === k)));
  P.hat = (id) => Erk.erreicht(P.g, id);
  P.bot = (rolle) => P.g.players.find((p) => p.bot && p.rolle === rolle);
  P.agent = (rolle) => Lauf.agent(P.g, P.bot(rolle));
  P.ziele = () => P.g.arena.training.uebung;
  P.ziel = (k) => P.g.space.enemies.find((e) => e.id === P.ziele()[k].id);
  P.objektiv = (id) => (P.g.mission.state.objectives.find((o) => o.id === id) || {}).done;
  P.nav = (ziel) => Sim.befehlen(P, 'navigation', 'nav.kurs', 'menu', { ziel });
  return P;
}
// bis zum Schritt step (die Pflichtziele davor werden mit Sim-Handgriffen erfüllt)
function bis(P, step, sprache) {   // sprache: Sprachvariante (Quelle text, Navigation als "Livia" mit der botId b0)
  const g = P.g; const T = g.arena.training;
  const Q = sprache ? 'text' : 'menu', NAV = sprache ? 'b0' : 'navigation';
  const stufen = ['stand', 'kurs', 'ziele', 'kampf', 'reparatur', 'sprung'];
  const ziel = stufen.indexOf(step);
  const im = () => stufen.indexOf(g.mission.step ? g.mission.step.id : 'sprung');
  if (im() < ziel) {   // stand -> kurs
    P.cmd({ c: 'captain.selectDest', dest: 'splitter' }); P.run(0.5); P.cmd({ c: 'captain.marker', x: 1100, y: 450 }); P.run(0.5);
    for (let i = 0; i < 4; i++) { P.cmd({ c: 'station.tab', dir: 1 }); P.run(1); }
    P.run(2);
  }
  if (im() < ziel) {   // kurs -> ziele
    Sim.befehlen(P, NAV, 'nav.kurs', Q, { ziel: 'marke' });
    Sim.warten(P, 'Anflug', 120, () => P.hat('marke_erreicht'));
    Sim.befehlen(P, NAV, 'nav.stopp', Q); P.run(2);
  }
  if (im() < ziel) {   // ziele -> kampf
    for (const k of Object.keys(T.uebung)) { P.cmd({ c: 'captain.anzeigeziel', id: T.uebung[k].id }); Sim.befehlen(P, 'ops', 'ops.ziel', Q, { ziel: 'markiert' }); P.run(1.5); }
    P.run(2);
  }
  if (im() < ziel) {   // kampf -> reparatur
    P.run(1.5);
    Sim.befehlen(P, NAV, 'nav.abstand', Q, { ziel: 'ziel', meter: 250 });
    const e = () => g.space.enemies.find((q) => q.id === T.uebung.b.id);
    Sim.warten(P, 'Schussposition', 60, () => { const z = e(); return z && Math.hypot(g.ship.x - z.x, g.ship.y - z.y) < 330; });
    Sim.befehlen(P, 'ops', 'ops.scan', Q); P.run(2);
    Sim.befehlen(P, 'ops', 'ops.feuer_frei', Q);
    Sim.warten(P, 'Abschuss', 60, () => P.hat('abschuss'));
    Sim.befehlen(P, 'ops', 'ops.feuer_halt', Q); P.run(2);
  }
  return P;
}

// ---------- Bücher ----------
section('Bücher: Checker, Katalog, Erzeugung, Quellen', () => {
  const katalog = Mission.catalog();
  for (const [id, quellen] of [['tra_captain', ['menu', 'taste']], ['tra_captain_sprache', ['text', 'sprache']]]) {
    const doc = lesen(id); const r = Checker.check(doc);
    ok(r.ok && !r.errors.length, id + ': Checker akzeptiert das Buch (' + (r.errors || []).map((e) => e.code).join(',') + ')');
    ok(doc.kopf.art === 'intern' && doc.erwartet.trainingFertig === false && doc.steps.map((s) => s.id).join() === 'stand,kurs,ziele,kampf,reparatur,sprung', id + ': intern, Flag trainingFertig, Schritte stand..sprung');
    ok(!!katalog.books[id] && !katalog.invalid.some((x) => x.id === id) && !katalog.order.includes(id), id + ': im Katalog geladen, nicht im Angebotsbrett');
    const text = JSON.stringify(doc);
    const ids = [...text.matchAll(/"id":"((?:bot_befehl|bot_quelle|bot_name|ziel_angewaehlt|repariert)[^"]*)"/g)].map((m) => m[1]);
    ok(ids.length > 10 && ids.every((x) => Erk.istZielId(x)), id + ': alle ' + ids.length + ' Ziel-Ids kennt die Erkennung');
    const fremd = ids.filter((x) => /:(menu|taste|text|sprache)$/.test(x)).filter((x) => !quellen.includes(x.split(':').pop()));
    ok(fremd.length === 0, id + ': Quellen nur ' + quellen.join('/') + ' (auch nav.sprung, TRA-03 P3); fremde: ' + fremd.join(','));
    const sprungIds = ids.filter((x) => /^bot_befehl:nav\.sprung/.test(x));
    ok(sprungIds.length > 0 && sprungIds.every((x) => quellen.includes(x.split(':').pop())), id + ': nav.sprung über die Quellen der Variante (' + sprungIds.join(',') + ')');
    const odas = Object.entries(doc.texte).filter(([k]) => /^(h\.|a\.|e\.|.*\.start\d?$|ende|reparatur\.nochmal)/.test(k));
    ok(odas.length > 40 && odas.every(([, t]) => t.length <= 120), id + ': alle ' + odas.length + ' ODA-Zeilen höchstens 120 Zeichen');
    // TRA-03 P3: Checkliste kurz (1280 px, TRA-04 F4), keine Klammer am Ende (der Streifen an fremder Konsole streicht Klammern mit Eingabehinweis, test-training-hud), kein veralteter Sprung-Text
    const zeilen = Object.entries(doc.texte).filter(([k]) => /^ziel\./.test(k));
    const lang = zeilen.filter(([, t]) => t.length > Gen.ZIEL_MAX);
    ok(zeilen.length >= 18 && lang.length === 0, id + ': ' + zeilen.length + ' Checklistenzeilen höchstens ' + Gen.ZIEL_MAX + ' Zeichen (längste ' + Math.max(...zeilen.map(([, t]) => t.length)) + ')' + (lang.length ? ': ' + lang.map(([k, t]) => k + '=' + t.length).join(',') : ''));
    ok(zeilen.every(([, t]) => !/\)$/.test(t)), id + ': keine Checklistenzeile endet mit einer Klammer');
    ok(!/nicht sprechbar|nur über Befehlstafel oder Taste/.test(JSON.stringify(doc.texte)), id + ': kein Text sagt mehr, der Sprung sei nicht sprechbar');
    // erster Hinweis je Schritt spätestens HINWEIS_MAX s nach Schrittstart; zweite Zeilen und Erinnerungen (e.*) dürfen später kommen
    const spaet = []; const ohne = [];
    for (const st of doc.steps) {
      const h = (st.timers || []).filter((t) => t.garantie === 'hinweis' && /^@h\./.test(t.oda) && !/2$/.test(t.oda));
      if (!h.length || Math.min(...h.map((t) => t.at)) > HINWEIS_GRENZE) ohne.push(st.id);
      for (const t of h) if (t.at > HINWEIS_GRENZE) spaet.push(st.id + ':' + t.oda + '@' + t.at);
    }
    ok(ohne.length === 0 && spaet.length === 0, id + ': jeder Schritt hat einen Hinweis h.* spätestens nach ' + HINWEIS_GRENZE + ' s (feste Grenze), keiner später' + (ohne.concat(spaet).length ? ': ' + ohne.concat(spaet).join(',') : ''));
    // TRA-03 P3 Nacharbeit (Designer-Review): Hinweise begleiten und fragen nicht nach; "Sektor" statt "Hop"; keine Prüflogik im Spielertext
    const hinweise = Object.entries(doc.texte).filter(([k]) => /^h\./.test(k));
    const schlecht = hinweise.filter(([, t]) => /^(Noch kein|Noch am|Wieder)\b/.test(t));
    ok(hinweise.length >= 15 && schlecht.length === 0, id + ': kein Hinweis h.* beginnt mit „Noch kein“, „Noch am“, „Wieder“ (' + hinweise.length + ' geprüft)' + (schlecht.length ? ': ' + schlecht.map(([k]) => k).join(',') : ''));
    const hop = Object.entries(doc.texte).filter(([, t]) => /\bHops?\b/i.test(t));
    ok(hop.length === 0, id + ': kein Spielertext enthält „Hop“ (Sektor)' + (hop.length ? ': ' + hop.map(([k]) => k).join(',') : ''));
    const logik = Object.entries(doc.texte).filter(([k, t]) => /^(h|a|e|ziel)\./.test(k) && /\bzählt\b|Ziel erfüllt/.test(t));
    ok(logik.length === 0, id + ': keine Prüflogik im Spielertext („zählt“, „Ziel erfüllt“)' + (logik.length ? ': ' + logik.map(([k]) => k).join(',') : ''));
    const ansagen = doc.steps.flatMap((st) => (st.rules || []).flatMap((r) => (r.do || []).filter((a) => a.oda && /^@a\./.test(a.oda)).map((a) => a.oda)));
    ok(ansagen.length >= 9 && ansagen.every((a) => !!doc.texte[a.slice(1)]), id + ': ' + ansagen.length + ' Teilziel-Ansagen (Regeln), jede mit Text');
  }
  ok(!lesen('tra_captain').texte['ziel.name'] && !!lesen('tra_captain_sprache').texte['ziel.name'], 'Namensadresse ("Livia, …") nur in der Sprachvariante');
  const T = Training.TRAININGSMODI.training_captain;
  ok(T.buch === 'tra_captain' && T.buchSprache === 'tra_captain_sprache' && JSON.stringify(T.bots) === '["navigation","ops","technik"]' && T.konsole === 'captain' && T.vorerkunden.hexe.includes('0406'), 'Tabelle: buch, buchSprache, bots, konsole, vorerkunden');
  const abw = Gen.erzeugen().filter((e) => fs.readFileSync(e.datei, 'utf8').replace(/\r\n/g, '\n') !== e.inhalt);
  // Die Mutationsprobe ändert den Generator in einer Kopie und erzeugt die Bücher dort neu; die Drift-Prüfung schaltet sie ab, damit die fachlichen Prüfungen allein rot werden müssen
  if (process.env.TRAINING_OHNE_DRIFT) console.log('  Drift-Prüfung übersprungen (TRAINING_OHNE_DRIFT, nur Mutationsprobe)');
  else ok(abw.length === 0, 'Bücher entsprechen der Erzeugung (node tools/gen-tra-captain.js)');
});

// ---------- Setup ----------
section('Setup: Mensch, drei Bots, Konsole', () => {
  const P = bereit(3); const g = P.g;
  ok(g.phase === 'play' && g.mission.activeId === 'tra_captain' && g.mission.step.id === 'stand', 'Tafel-Buch aktiv im Schritt stand');
  const bots = g.players.filter((p) => Crew.istBot(p));
  ok(bots.length === 3 && Crew.menschen(g) === 1, '1 Mensch + 3 Bots (menschen ' + Crew.menschen(g) + ', Bots ' + bots.length + ')');
  ok(P.bot('navigation').name === 'Livia' && P.bot('ops').name === 'Cassius' && P.bot('technik').name === 'Titus', 'Figuren Livia (Navigation), Cassius (Ops), Titus (Technik): ' + bots.map((b) => b.name + '/' + b.rolle).join(' '));
  ok(Station.stationOf(P.bot('navigation')) === 'helm' && Station.stationOf(P.bot('ops')) === 'weapons' && Station.stationOf(P.bot('technik')) === 'technik', 'Bots sitzen an Steuer, Ops und Technik');
  ok(P.h.console === 'captain' && Station.stationOf(P.h) === 'captain', 'Mensch an der Captain-Konsole');
  ok(Lauf.agenten(g).length === 3 && g.errors === 0, 'drei Agenten, g.errors 0 (' + g.errors + ')');
  ok(g.ship.scene === 'hafen' && g.ship.docked === true && g.space.enemies.length === 0, 'Start angedockt im Hafen, keine Gegner');
  ok(['0206', '0306', '0406', '0207'].every((h) => g.explore.hexErkundet(h)), 'Sprungvorerkundung angewendet (vorerkunden)');
  ok(P.agent('ops').absicht.feuer === 'halt', 'Cassius startet mit Feuer halt (intern, kein gezählter Befehl)');
  ok(!P.hat('bot_befehl') && !P.hat('konsole:captain'), 'Herrichten der Szene zählt nicht als Ziel');
  // andere Modi: keine Bots
  for (const modus of ['training_fliegen', 'arena_space', 'm1']) {
    const G = new (require('../server/game.js').Game)({ noStore: true, worlds: false, seed: 5, debug: true, env: { MISSION_SOURCE: 'fallback' }, log: () => {} });
    const c = { inbox: [], send() {}, sendRaw() {} }; G.addConnection(c);
    G.handleMessage(c, { t: 'hello', clientId: 'X', name: 'X', color: 0 }); G.handleMessage(c, { t: 'lobbyOpt', startMission: modus }); G.handleMessage(c, { t: 'ready', ready: true });
    ok(G.phase === 'play' && G.players.filter((p) => Crew.istBot(p)).length === 0, modus + ': startet ohne Bots');
  }
  // Bots aus der Lobby werden nicht verdoppelt
  const BS = require('../server/bots/spieler.js');
  const G = new (require('../server/game.js').Game)({ noStore: true, worlds: false, seed: 5, debug: true, env: { MISSION_SOURCE: 'fallback' }, log: () => {} });
  const c = { inbox: [], send() {}, sendRaw() {} }; G.addConnection(c);
  G.handleMessage(c, { t: 'hello', clientId: 'X', name: 'X', color: 0 }); BS.botHinzufuegen(G, null, 'ops');
  G.handleMessage(c, { t: 'lobbyOpt', startMission: 'training_captain' }); G.handleMessage(c, { t: 'ready', ready: true });
  ok(G.players.filter((p) => Crew.istBot(p)).map((p) => p.rolle).sort().join() === 'navigation,ops,technik', 'Bot aus der Lobby bleibt, die übrigen kommen dazu (je Rolle genau einer)');
});

// ---------- Ops-Sperre und Übungsziele ----------
section('Ops-Sperre, Abschuss, Nachrücken, keine Marken', () => {
  const P = bereit(3); const g = P.g;
  bis(P, 'ziele');
  ok(!!P.ziele() && P.ziele().a && P.ziele().b, 'Schritt ziele: zwei Übungsziele gestellt');
  const A = P.ziel('a'), B = P.ziel('b');
  const posA = [A.x, A.y], posB = [B.x, B.y];
  ok(A.kind === 'relay' && B.kind === 'relay' && A.tag === 'training' && A.ohneBeute === true && A.orbitDir === 0 && A.hp === 2, 'Störrelais, tag training, ohne Beute, orbitDir 0, hp 2');
  ok(Math.hypot(A.x - B.x, A.y - B.y) > 150, 'die beiden Ziele stehen an verschiedenen Ringpositionen (' + Math.round(Math.hypot(A.x - B.x, A.y - B.y)) + ' px)');
  const sh = g.ship; const treffer0 = g.stats.hits;
  // Ziel A anvisieren, Livia in den Bogen, ohne Freigabe: kein Schuss
  P.cmd({ c: 'captain.anzeigeziel', id: A.id }); Sim.befehlen(P, 'ops', 'ops.ziel', 'menu', { ziel: 'markiert' }); P.run(1.5);
  Sim.befehlen(P, 'navigation', 'nav.abstand', 'menu', { ziel: 'ziel', meter: 250 });
  Sim.warten(P, 'in Reichweite', 60, () => Math.hypot(sh.x - A.x, sh.y - A.y) < 330);
  const kills0 = g.stats.kills; const marken0 = g.inventory.marks;
  P.run(20);
  ok(A.hp === 2 && g.space.enemies.includes(A) && g.stats.kills === kills0, 'in Reichweite, Feuer halt: Cassius schießt 20 s nicht (hp ' + A.hp + ')');
  Sim.befehlen(P, 'alle', 'bot.automatik', 'menu');   // verwirft alle Befehle und den Feuerzustand der Bots
  P.run(0.5);
  Sim.befehlen(P, 'navigation', 'nav.abstand', 'menu', { ziel: 'ziel', meter: 250 });   // das Ops-Ziel (ship.target) bleibt A
  P.run(15);
  ok(A.hp === 2 && P.agent('ops').absicht.feuer === 'halt' && Math.hypot(sh.x - A.x, sh.y - A.y) < 330, 'nach bot.automatik bleibt die Sperre (der Wächter setzt Feuer halt zurück): 15 s in Reichweite ohne Schuss');
  ok(Math.hypot(A.x - posA[0], A.y - posA[1]) < 0.5 && Math.hypot(B.x - posB[0], B.y - posB[1]) < 0.5, 'beide Relais stationär (Drift 0 über ' + Math.round(g.time) + ' s)');
  ok(g.stats.hits === treffer0 && Object.values(sh.systems).filter((s) => s !== 'ok').length === 0, 'Relais schießen nie auf die Lerche (keine Treffer, alle Systeme heil)');
  P.run(0.5);
  Sim.befehlen(P, 'ops', 'ops.feuer_frei', 'menu');
  Sim.warten(P, 'Abschuss', 30, () => P.hat('abschuss'));
  ok(P.hat('abschuss') && g.inventory.marks === marken0, 'nach ops.feuer_frei: Abschuss; keine Marken für das Training (' + marken0 + ' -> ' + g.inventory.marks + ')');
  const neu = () => g.space.enemies.filter((e) => e.tag === 'training' && e !== A && e !== B);
  Sim.warten(P, 'Nachrücken', 15, () => neu().length > 0);
  const N = neu()[0];
  ok(!!N && Math.hypot(N.x - posA[0], N.y - posA[1]) < 2 && N.orbitDir === 0, 'nach dem Abschuss rückt ein neues Ziel an dieselbe Stelle nach, stationär');
  ok(g.space.enemies.filter((e) => e.tag === 'training').length === 2 && g.errors === 0, 'immer genau zwei Übungsziele; g.errors 0');
});

section('Ziele einzeln anvisierbar (objekt, markiert, naechstes)', () => {
  const P = bereit(3); const g = P.g; bis(P, 'ziele');
  const A = P.ziele().a.id, B = P.ziele().b.id;
  Sim.befehlen(P, 'ops', 'ops.ziel', 'menu', { ziel: 'objekt:' + A }); P.run(1);
  ok(P.hat('ziel_angewaehlt:a') && P.hat('ziel_angewaehlt:a:menu') && !P.hat('ziel_angewaehlt:b'), 'objekt:<Id A>: nur Ziel A (a, a:menu), B nicht');
  ok(g.ship.target === A, 'Cassius hat A aufgeschaltet');
  P.cmd({ c: 'captain.anzeigeziel', id: B }); Sim.befehlen(P, 'ops', 'ops.ziel', 'taste', { ziel: 'markiert' }); P.run(1);
  ok(P.hat('ziel_angewaehlt:b:taste') && g.ship.target === B, 'markiert (Anzeigeziel B): Ziel B (b:taste), Ops-Ziel B');
  const Q = bereit(3); bis(Q, 'ziele');
  Sim.befehlen(Q, 'ops', 'ops.ziel', 'text', { ziel: 'naechstes' }); Q.run(1);
  const k = ['a', 'b'].filter((x) => Q.hat('ziel_angewaehlt:' + x));
  ok(k.length === 1, 'naechstes: genau ein Ziel (das nächste: ' + k.join() + ')');
  const R = bereit(3); bis(R, 'kurs');   // vor dem Schritt ziele gibt es keine Übungsziele: nichts anvisierbar
  ok(R.g.arena.training.uebung == null && R.g.space.enemies.length === 0, 'vor dem Schritt ziele: keine Übungsziele, keine Gegner');
});

section('Neustart räumt die Übungsziele, die Bots bleiben', () => {
  const P = bereit(3); const g = P.g; bis(P, 'kampf');
  const botIds = g.players.filter((p) => p.bot).map((p) => p.id + p.botId).join();
  ok(g.space.enemies.some((e) => e.tag === 'training'), 'Übungsziele stehen');
  g.mission.completeMission('verloren');
  P.run(8, () => g.arena.training.versuch === 2); P.run(1);
  ok(g.arena.training.versuch === 2 && g.mission.step.id === 'stand', 'Neustart: Versuch 2, Schritt stand');
  ok(!g.space.enemies.some((e) => e.tag === 'training') && g.arena.training.uebung == null, 'nichts übrig: keine Übungsziele, keine Gegner');
  ok(g.players.filter((p) => p.bot).map((p) => p.id + p.botId).join() === botIds && P.agent('ops').absicht.feuer === 'halt', 'dieselben drei Bots, Cassius wieder auf Feuer halt');
  ok(P.h.console === 'captain' && g.ship.docked === true && g.explore.hexErkundet('0306'), 'Mensch wieder an der Captain-Konsole, angedockt, Vorerkundung bleibt');
  ok(P.agent('navigation').absicht.befehl == null, 'Befehle der Bots verworfen');
  P.run(10);
  ok(g.errors === 0, 'g.errors 0 (' + g.errors + ')');
});

// ---------- Reparatur ----------
section('Reparatur: Befehlswirkung und Erkennung', () => {
  const zeit = (befohlen, seed) => {
    const P = bereit(seed || 3); const g = P.g; bis(P, 'reparatur');
    const t0 = g.time; P.run(0.5);
    const schaden = Object.keys(g.ship.systems).filter((s) => g.ship.systems[s] !== 'ok').sort();
    if (befohlen) Sim.befehlen(P, 'technik', 'tech.reparieren', 'menu', { system: 'transfer' });
    P.run(120, () => g.ship.systems.transfer === 'ok'); P.run(1);
    return { t: g.time - t0, schaden, P };
  };
  const a = zeit(true), b = zeit(false);
  ok(a.schaden.join() === [...Captain.SCHAEDEN].sort().join(), 'vier Systeme gleichzeitig beschädigt: ' + a.schaden.join(','));
  ok(a.t + 10 < b.t, 'tech.reparieren transfer heilt früher als ohne Befehl (' + a.t.toFixed(1) + ' s gegen ' + b.t.toFixed(1) + ' s)');
  ok(a.P.hat('repariert') && a.P.hat('repariert:menu') && a.P.g.mission.step.id === 'sprung', 'mit Befehl: repariert, repariert:menu, Ziel erledigt (Schritt sprung folgt)');
  ok(!b.P.hat('repariert') && b.P.objektiv('reparieren') === false, 'ohne Befehl (Eigenreparatur von Titus): kein "repariert", Ziel offen');
  ok(a.P.g.errors === 0 && b.P.g.errors === 0, 'g.errors 0');
  // TRA-04 B R11: Verhalten, nicht nur Struktur: das befohlene System wird repariert (vor den anderen), das Ziel "reparieren" zählt
  ok(a.P.g.mission.step.id === 'sprung' && b.P.g.mission.step.id === 'reparatur' && b.P.objektiv('reparieren') === false, 'Pflichtziel "reparieren" der Mission: mit Befehl erledigt (Schritt sprung), ohne Befehl offen (Schritt reparatur)');
  for (const system of ['engines', 'shields']) {
    const R = bereit(3); const gr = R.g; bis(R, 'reparatur'); R.run(0.5);
    const vorher = Object.keys(gr.ship.systems).filter((s) => gr.ship.systems[s] !== 'ok');
    const tR = gr.time;
    Sim.befehlen(R, 'technik', 'tech.reparieren', 'menu', { system });
    R.run(120, () => gr.ship.systems[system] === 'ok');
    const rest = vorher.filter((s) => s !== system && gr.ship.systems[s] !== 'ok');
    ok(vorher.includes(system) && gr.ship.systems[system] === 'ok' && rest.length >= 1, 'tech.reparieren ' + system + ': genau dieses System ist nach ' + (gr.time - tR).toFixed(1) + ' s heil, davon unabhängig noch offen: ' + rest.join(','));
    R.run(1);
    ok(R.hat('repariert') && gr.mission.step.id === 'sprung', 'tech.reparieren ' + system + ': Trainingsziel erfüllt, Schritt sprung folgt');
  }
  // ein schon heiles System befohlen zählt nicht
  const P = bereit(3); bis(P, 'reparatur'); P.run(0.5);
  P.g.ship.systems.shields = 'ok'; Sim.befehlen(P, 'technik', 'tech.reparieren', 'menu', { system: 'shields' }); P.run(2);
  ok(!P.hat('repariert'), 'tech.reparieren auf ein heiles System: kein "repariert"');
});

// ---------- Sprünge ----------
section('Sprünge: normal, Schnellsprung, vorerkunden, keine Zufallsbegegnung', () => {
  const P = bereit(3); const g = P.g; bis(P, 'sprung');
  P.cmd({ c: 'captain.selectDest', dest: 'b7' }); P.run(1);
  ok(!!g.reisePlan && g.reisePlan.hops.length === 2 && g.reisePlan.hops[1] === '0406', 'Route hafen -> b7 über splitter (Reiseplan mit ' + (g.reisePlan ? g.reisePlan.hops.join('>') : '-') + ')');
  // der Schnellsprung hält keine Zufallsbegegnung: jeder Wurf mit Wahrscheinlichkeit > 0 träfe
  g.rng.chance = (p) => p > 0;
  Sim.befehlen(P, 'navigation', 'nav.sprung', 'menu', { ziel: 'marke' });
  Sim.warten(P, 'Schnellsprung', 150, () => g.ship.scene === 'b7' && !g.reise);
  ok(P.hat('schnellsprung') && !P.hat('sprung') && g.ship.scene === 'b7' && g.space.enemies.length === 0, 'Schnellsprung: Ziel schnellsprung, kein "sprung", angekommen in b7, keine Jäger (Wurf wäre überall ein Treffer)');
  P.run(2); P.cmd({ c: 'captain.selectDest', dest: 'splitter' }); P.run(1);
  ok(g.reisePlan == null, 'Nachbarsektor: keine Route, ein normaler Sprung');
  Sim.befehlen(P, 'navigation', 'nav.sprung', 'taste', { ziel: 'marke' });
  Sim.warten(P, 'normaler Sprung', 150, () => g.ship.scene === 'splitter');
  ok(P.hat('sprung') && P.hat('bot_befehl:nav.sprung:taste') && P.hat('schnellsprung'), 'normaler Sprung: Ziel sprung, nav.sprung über taste');
  P.run(8);
  ok(g.errors === 0, 'g.errors 0');
  // TRA-04 B R11: durch den echten Missionsfluss (Faltsprung hafen -> vaelen der Übung; ein Ziel b7/splitter überschriebe die Sprungwahl unterwegs an der Boje von vaelen): Reparaturbefehl öffnet den Schritt sprung, der Sprung erfüllt das Missionsziel "normal"
  { const F = bereit(3); const gf = F.g; bis(F, 'reparatur'); F.run(0.5);
    Sim.befehlen(F, 'technik', 'tech.reparieren', 'menu', { system: 'transfer' });
    F.run(150, () => gf.mission.step && gf.mission.step.id === 'sprung');
    ok(gf.mission.step.id === 'sprung' && F.objektiv('schnell') === false && F.objektiv('normal') === false, 'Fluss: nach dem Reparaturbefehl steht der Schritt sprung, beide Sprungziele offen');
    for (const k of Object.keys(gf.ship.systems)) gf.ship.systems[k] = 'ok';   // Titus braucht noch Zeit für die anderen Schäden; ein beschädigter Antrieb flöge den Sprungpunkt nicht an
    F.cmd({ c: 'captain.selectDest', dest: 'vaelen' }); F.run(1); gf.rng.chance = (pp) => pp > 0;   // wie oben: keine Zufallsbegegnung
    Sim.befehlen(F, 'navigation', 'nav.sprung', 'taste', { ziel: 'marke' });
    Sim.warten(F, 'normaler Sprung', 150, () => gf.ship.scene === 'vaelen'); F.run(3);
    ok(F.objektiv('normal') === true && F.objektiv('schnell') === false && !gf.mission.flags.trainingFertig, 'Fluss: nach dem normalen Sprung (nav.sprung über taste, Sektor vaelen) zählt das Ziel "normal", "schnell" und das Ende stehen noch aus');
    ok(gf.errors === 0, 'Fluss: g.errors 0'); }
  // ohne Vorerkundung gibt es keine Route (nur Zeile in der Tabelle, die die Probe entfernt)
  const Q = bereit(3); const ex = Q.g.explore;
  ex.erkundet.clear();
  Q.cmd({ c: 'captain.selectDest', dest: 'b7' }); Q.run(1);
  ok(Q.g.reisePlan == null, 'Gegenprobe: ohne erkundete Hexe keine Route (also kein Schnellsprung)');
  // Tabellenfeld wirkt bei Neustart erneut
  Q.g.mission.completeMission('verloren'); Q.run(8, () => Q.g.arena.training.versuch === 2);
  ok(Q.g.explore.hexErkundet('0306') && Q.g.explore.hexErkundet('0406'), 'vorerkunden wird beim Neustart erneut angewendet');
});

section('Schnellsprung-Erkennung: Hops, Abbruch', () => {
  const P = bereit(3); const g = P.g; bis(P, 'sprung');
  const poll = (reise, scene) => { g.reise = reise; if (scene) g.ship.scene = scene; Erk.update(g); };
  const zu = g.ship.scene;
  poll({ hops: ['0306'], i: 0, t: 0, ziel: 'x', abbruch: false }); poll(null, 'splitter');
  ok(!P.hat('schnellsprung'), 'Reise über einen einzelnen Hop: kein Schnellsprung');
  g.ship.scene = zu; Erk.update(g);
  poll({ hops: ['0306', '0406'], i: 0, t: 0, ziel: 'x', abbruch: true }); poll(null, 'b7');
  ok(!P.hat('schnellsprung'), 'abgebrochene Reise: kein Schnellsprung');
  g.ship.scene = zu; Erk.update(g);
  poll({ hops: ['0306', '0406'], i: 0, t: 0, ziel: 'x', abbruch: false }); poll(null, 'splitter');
  ok(!P.hat('schnellsprung'), 'Reise endet nicht am letzten Hop (abgefangen): kein Schnellsprung');
  g.ship.scene = zu; Erk.update(g);
  poll({ hops: ['0306', '0406'], i: 0, t: 0, ziel: 'x', abbruch: false }); poll(null, 'b7');
  ok(P.hat('schnellsprung'), 'Reise mit zwei Hops endet in b7: schnellsprung');
});

// ---------- Tab ----------
section('Tab im Stand und Sicherheitsstopp', () => {
  const P = bereit(3); const g = P.g;
  P.cmd({ c: 'station.tab', dir: 1 }); P.run(1); P.cmd({ c: 'station.tab', dir: 1 }); P.run(1);
  ok(Station.stationOf(P.h) === 'helm' && P.hat('tab:helm') && !P.hat('tab:captain'), 'zwei Tabs: Steuer (tab:helm), noch nicht zurück');
  P.cmd({ c: 'station.tab', dir: 1 }); P.run(1); P.cmd({ c: 'station.tab', dir: 1 }); P.run(1);
  ok(Station.stationOf(P.h) === 'captain' && P.hat('tab:captain'), 'zurück am Captain: tab:captain');
  ok(P.g.errors === 0, 'g.errors 0');
  // Tab-Falle: Livia fliegt mit Kurs, der Mensch übernimmt das Steuer und gibt es zurück, das Schiff läuft mit Schubstufe weiter
  const F = (stop) => {
    const Q = bereit(3); const G = Q.g; const sh = G.ship;
    bis(Q, 'kurs');
    if (!stop) G.arena.training.def = null;
    const HALTER = Captain.HALTER; const orig = HALTER.sicherheitsstopp;
    if (!stop) HALTER.sicherheitsstopp = () => {};
    try {
      Sim.befehlen(Q, 'navigation', 'nav.schub', 'menu', { stufe: 'voll' });
      Q.run(4);
      Q.cmd({ c: 'station.tab', dir: 1 }); Q.run(1); Q.cmd({ c: 'station.tab', dir: 1 }); Q.run(1);   // Steuer: Livia weicht, Kurs weg
      Q.cmd({ c: 'station.tab', dir: 1 }); Q.run(1); Q.cmd({ c: 'station.tab', dir: 1 }); Q.run(1);
      const kurs = Q.agent('navigation').absicht.befehl;
      let minRand = 1e9;
      for (let i = 0; i < 90; i++) { Q.run(1); minRand = Math.min(minRand, sh.x, sh.y, G.space.w - sh.x, G.space.h - sh.y); }
      return { kurs, minRand, speed: sh.speed, autoStop: sh.helm.autoStop, errors: G.errors };
    } finally { HALTER.sicherheitsstopp = orig; }
  };
  const mit = F(true), ohne = F(false);
  ok(mit.kurs == null, 'nach dem Tab ist der Kurs der Bots weg (Tab-Falle ist real)');
  ok(ohne.minRand < 60, 'ohne Sicherheitsstopp läuft das Schiff bis an den Rand (Randabstand ' + Math.round(ohne.minRand) + ' px)');
  ok(mit.minRand > 100 && mit.speed < 5 && mit.errors === 0, 'mit Sicherheitsstopp hält es vor dem Rand (Randabstand ' + Math.round(mit.minRand) + ' px, Tempo ' + Math.round(mit.speed) + ')');
  // Gegenproben: Mensch am Steuer, Kurs der Bots, angedockt -> kein Eingriff
  const S = bereit(3); const sh = S.g.ship; bis(S, 'kurs');
  S.g.ship.docked = false; sh.x = 80; sh.y = 700; sh.speed = 100; sh.helm.stage = 5; sh.helm.autoStop = false;
  const am = (k) => { for (let i = 0; i < 4; i++) { if (Station.stationOf(S.h) === k) break; S.cmd({ c: 'station.tab', dir: 1 }); S.run(0.4); } };
  am('helm'); sh.speed = 100; sh.helm.autoStop = false; Captain.sicherheitsstoppPruefen(S.g);
  ok(sh.helm.autoStop === false, 'Mensch am Steuer: kein Sicherheitsstopp');
  am('captain'); Sim.befehlen(S, 'navigation', 'nav.schub', 'menu', { stufe: 'voll' }); sh.speed = 100; sh.x = 80; sh.helm.autoStop = false; Captain.sicherheitsstoppPruefen(S.g);
  ok(sh.helm.autoStop === false, 'Kurs/Schubbefehl der Bots läuft: kein Sicherheitsstopp');
  const D = bereit(3); D.g.ship.x = 80; D.g.ship.speed = 100; Captain.sicherheitsstoppPruefen(D.g);
  ok(D.g.ship.helm.autoStop !== true, 'angedockt: kein Sicherheitsstopp');
});

// ---------- Erkennung, Zwei Seiten, Gespräch ----------
section('Zwei Seiten: Quellen der Variante, Namensadresse, Gespräch', () => {
  const Tafel = bereit(3, false); const Spr = bereit(3, true);
  ok(Tafel.g.mission.activeId === 'tra_captain' && Spr.g.mission.activeId === 'tra_captain_sprache' && Spr.g.arena.training.sprache === true, 'Variante wählt das Buch (buch / buchSprache)');
  for (const P of [Tafel, Spr]) { P.cmd({ c: 'captain.selectDest', dest: 'splitter' }); P.run(0.5); P.cmd({ c: 'captain.marker', x: 1100, y: 450 }); P.run(0.5); for (let i = 0; i < 4; i++) { P.cmd({ c: 'station.tab', dir: 1 }); P.run(1); } P.run(2); }
  ok(Tafel.g.mission.step.id === 'kurs' && Spr.g.mission.step.id === 'kurs', 'beide im Schritt kurs');
  // falsche Quelle: Tafel-Buch mit text, Sprach-Buch mit menu/taste
  Sim.befehlen(Tafel, 'navigation', 'nav.kurs', 'text', { ziel: 'marke' }); Tafel.run(1);
  ok(Tafel.hat('bot_befehl:nav.kurs:text') && Tafel.objektiv('kurs') === false, 'Tafel-Variante: nav.kurs über text zählt nicht');
  Sim.befehlen(Spr, 'navigation', 'nav.kurs', 'menu', { ziel: 'marke' }); Spr.run(1);
  ok(Spr.hat('bot_befehl:nav.kurs:menu') && Spr.objektiv('kurs') === false, 'Sprach-Variante: nav.kurs über menu zählt nicht');
  Sim.befehlen(Spr, 'navigation', 'nav.kurs', 'taste', { ziel: 'marke' }); Spr.run(1);
  ok(Spr.objektiv('kurs') === false, 'Sprach-Variante: auch taste zählt nicht');
  Sim.befehlen(Spr, 'navigation', 'nav.kurs', 'text', { ziel: 'marke' }); Spr.run(1);
  ok(Spr.objektiv('kurs') === true && Spr.objektiv('name') === false, 'Sprach-Variante: text zählt (Rolle navigation); "mit Namen ansprechen" noch nicht');
  Sim.befehlen(Spr, 'b0', 'nav.kurs', 'text', { ziel: 'marke' }); Spr.run(1);
  ok(Spr.hat('bot_name:text') && Spr.objektiv('name') === true, 'Namensadresse (an = botId b0, "Livia, …") per Text: Ziel "Bot mit Namen ansprechen"');
  Sim.befehlen(Tafel, 'navigation', 'nav.kurs', 'taste', { ziel: 'marke' }); Tafel.run(1);
  ok(Tafel.objektiv('kurs') === true && Tafel.hat('bot_quelle:taste') && !Tafel.hat('bot_name'), 'Tafel-Variante: taste zählt, keine Namensadresse');
  // nav.sprung per text/sprache: nur Rueckfrage (BOT-06 A), keine Ausfuehrung, kein botBefehl-Ereignis (auch nicht in der Tafel-Variante, die text ohnehin nicht zählt)
  const ant = Tafel.befehl('navigation', 'nav.sprung', 'text', { ziel: 'marke' });
  ok(ant.join() === 'rueckfrage' && !Tafel.hat('bot_befehl:nav.sprung'), 'nav.sprung über text: Rückfrage und nicht gezählt');
  const ant2 = Spr.befehl('navigation', 'nav.sprung', 'sprache', { ziel: 'marke' });
  ok(ant2.join() === 'rueckfrage' && !Spr.hat('bot_befehl:nav.sprung'), 'nav.sprung über sprache: Rückfrage und nicht gezählt');
  // Gespräch: Versuch zählt als freiwilliges Ziel, auch ohne Dienst
  Spr.g.handleMessage(Spr.c, { t: 'bot.gespraech', an: 'b0', text: 'Hallo Livia', quelle: 'text' }); Spr.run(0.5);
  ok(Spr.hat('bot_gespraech'), 'Gespräch (bot.gespraech) wird erkannt, auch wenn der Dienst nicht erreichbar ist');
  ok(Tafel.g.errors === 0 && Spr.g.errors === 0, 'g.errors 0');
});

section('Checkliste im HUD', () => {
  const P = bereit(3); const g = P.g;
  const ziele = () => g.mission.state.objectives.map((o) => o.id + (o.optional ? '?' : '') + (o.done ? '+' : '-')).join(' ');
  ok(ziele() === 'sprungziel- marker- tab-', 'stand: ' + ziele());
  bis(P, 'ziele'); ok(ziele() === 'ziel1- ziel2-', 'ziele: ' + ziele());
  bis(P, 'reparatur');
  ok(ziele().startsWith('reparieren- status?- automatik?- gespraech?-'), 'reparatur: Pflichtziel und drei freiwillige Ziele (optional): ' + ziele());
  const S = bereit(3, true);
  for (let i = 0; i < 1; i++) { S.cmd({ c: 'captain.selectDest', dest: 'splitter' }); S.run(0.5); S.cmd({ c: 'captain.marker', x: 1100, y: 450 }); S.run(0.5); for (let k = 0; k < 4; k++) { S.cmd({ c: 'station.tab', dir: 1 }); S.run(1); } S.run(2); }
  ok(S.g.mission.state.objectives.map((o) => o.id).join() === 'kurs,name,anflug,stopp', 'Sprachvariante, Schritt kurs: ' + S.g.mission.state.objectives.map((o) => o.id).join());
});

// ---------- Sprung: Quellen der Variante, Rückfrage, Zählzeitpunkt (TRA-03 P3) ----------
section('Sprung: Tafel ohne Rückfrage, Sprache erst nach "Ja"', () => {
  // bis zum Schritt sprung: Reparaturbefehl mit der Quelle der Variante, alles heil (ein beschädigter Antrieb flöge den Sprungpunkt nicht an), keine Zufallsbegegnung
  const zumSprung = (sprache, q) => {
    const P = bereit(3, sprache); const g = P.g; bis(P, 'reparatur', sprache); P.run(0.5);
    Sim.befehlen(P, 'technik', 'tech.reparieren', q, { system: 'transfer' });
    P.run(150, () => g.mission.step && g.mission.step.id === 'sprung');
    for (const k of Object.keys(g.ship.systems)) g.ship.systems[k] = 'ok';
    g.rng.chance = (pp) => pp > 0;
    P.cmd({ c: 'captain.selectDest', dest: 'vaelen' }); P.run(1);
    return P;
  };
  // Sprachvariante: Rückfrage, nicht gezählt, nach "Ja" gezählt mit der Quelle der Frage
  { const P = zumSprung(true, 'text'); const g = P.g;
    ok(g.mission.step.id === 'sprung' && P.objektiv('normal') === false, 'Sprachvariante: Schritt sprung, Ziel "normal" offen');
    const frage = P.befehl('b0', 'nav.sprung', 'text', { ziel: 'marke' });
    ok(frage.join() === 'rueckfrage' && !P.hat('bot_befehl:nav.sprung'), '"Livia, Sprung" (text): Livia fragt nach, nichts gezählt');
    const txt = P.c.inbox.filter((m) => m.t === 'bot.antwort').slice(-1)[0];
    ok(/bestätigen\?$/.test(txt.text || ''), 'die Rückfrage nennt den Sprung und fragt (' + txt.text + ')');
    P.run(4);
    ok(!P.hat('bot_befehl:nav.sprung') && P.objektiv('normal') === false && g.ship.scene === 'hafen', 'offene Rückfrage nach 4 s: weiter nichts gezählt, kein Sprung');
    const ja = P.befehl('b0', 'bot.bestaetigen', 'text');
    ok(ja.join() === 'ok' && P.hat('bot_befehl:nav.sprung') && P.hat('bot_befehl:nav.sprung:text') && !P.hat('bot_befehl:nav.sprung:sprache'), '"Ja": der Sprung zählt jetzt, mit der Quelle der Frage (text)');
    Sim.warten(P, 'Sprung nach Vaelen', 150, () => g.ship.scene === 'vaelen' && !g.reise); P.run(3);
    ok(P.objektiv('normal') === true && g.errors === 0, 'Sprachvariante: nach dem Sprung zählt das Ziel "normal" (Quelle text, Bestätigung)'); }
  // "Nein": kein Sprung, nicht gezählt, Frage vorbei
  { const P = zumSprung(true, 'text'); const g = P.g;
    P.befehl('b0', 'nav.sprung', 'sprache', { ziel: 'marke' });
    const nein = P.befehl('b0', 'bot.verwerfen', 'sprache');
    ok(nein.join() === 'ok', '"Nein" verwirft die Rückfrage');
    P.run(20);
    ok(!P.hat('bot_befehl:nav.sprung') && g.ship.scene === 'hafen' && P.objektiv('normal') === false, 'nach "Nein": nichts gezählt, das Schiff springt nicht');
    ok(P.befehl('b0', 'bot.bestaetigen', 'sprache').join() === 'abgelehnt', '"Ja" ohne offene Rückfrage: abgelehnt (keine_rueckfrage), nichts gezählt');
    ok(!P.hat('bot_befehl:nav.sprung'), 'abgelehntes "Ja" zählt nicht');
    // Menü/Taste zählen in der Sprachvariante nicht (Quelle der anderen Variante)
    Sim.befehlen(P, 'b0', 'nav.sprung', 'taste', { ziel: 'marke' }); P.run(2);
    ok(P.hat('bot_befehl:nav.sprung:taste') && P.objektiv('normal') === false, 'Sprachvariante: Shift+J (taste) springt zwar, zählt für das Ziel aber nicht'); }
  // Tafelvariante: Menü und Taste ohne Rückfrage, sofort gezählt; text/sprache nicht
  for (const q of ['menu', 'taste']) {
    const P = zumSprung(false, q); const g = P.g;
    const a = P.befehl('navigation', 'nav.sprung', q, { ziel: 'marke' });
    ok(a.join() === 'ok' && P.hat('bot_befehl:nav.sprung:' + q), 'Tafelvariante ' + q + ': Sprung ohne Rückfrage, sofort gezählt');
    Sim.warten(P, 'Sprung nach Vaelen', 150, () => g.ship.scene === 'vaelen' && !g.reise); P.run(3);
    ok(P.objektiv('normal') === true && g.errors === 0, 'Tafelvariante ' + q + ': Ziel "normal" erfüllt');
  }
  { const P = zumSprung(false, 'menu');
    ok(P.befehl('navigation', 'nav.sprung', 'text', { ziel: 'marke' }).join() === 'rueckfrage', 'Tafelvariante: text öffnet nur eine Rückfrage');
    P.befehl('navigation', 'bot.bestaetigen', 'text'); P.run(2);
    ok(P.hat('bot_befehl:nav.sprung:text') && P.objektiv('normal') === false, 'Tafelvariante: Sprung per text (nach "Ja") zählt nicht für das Ziel (Quelle der anderen Variante)'); }
});

// ---------- Abbruch: der Sprung-Schritt hängt nicht, wenn Livia den Ring nicht erreicht ----------
section('Sprung nach abgebrochenem Anflug von Livia: lösbar (Tafel und Sprache)', () => {
  // Messlauf mit allen Fällen: node tools/sim-training-captain.js --abbruch (17 Fälle); hier die tragenden
  const faelle = [['tafel', 'menu', 'ziel', 'neu'], ['tafel', 'taste', 'absicht', 'neu'], ['tafel', 'taste', 'ring', 'hier'], ['tafel', 'menu', 'ziel', 'naechste'],
    ['sprache', 'text', 'ziel', 'neu'], ['sprache', 'sprache', 'absicht', 'boje'], ['sprache', 'text', 'ring', 'hier'], ['sprache', 'text', 'ring', 'boje']];
  for (const [variante, quelle, abbruch, erholung] of faelle) {
    const r = Sim.sprungNachAbbruch({ seed: 3, variante, quelle, abbruch, erholung });
    ok(r.imFlug && r.absichtEnde && r.ok, variante + '/' + quelle + ', Abbruch ' + abbruch + ', Erholung ' + erholung + ': Anflug abgebrochen (Absicht weg), Schritt danach gelöst (' + r.spruenge + ' Sprünge, ' + r.t + ' s)' + (r.grund ? ' – ' + r.grund : ''));
  }
});

// ---------- Hinweise ----------
section('Hinweise: Begleitung früh, Hänger nur bei Stillstand, keine Doppelansage', () => {
  const P = bereit(3); const g = P.g;
  const odas = P.odas;   // seit dem Start mitgeschrieben (Sim.partie)
  P.run(Math.max(0, 19 - g.time));
  const buch = lesen('tra_captain').texte;
  const hinweise = (l) => l.filter((t) => Object.entries(buch).some(([k, v]) => /^[he]\./.test(k) && v === t));
  ok(odas.length === 3 && odas[0] === buch['stand.start'] && odas[1] === buch['stand.start2'] && odas[2] === buch['stand.start3'], 'die ersten 19 s: nur die drei Einführungszeilen (' + odas.length + ' Zeilen, keine CONSOLE_HELP-Doppelung)');
  ok(hinweise(odas).length === 0, 'vor Ablauf von ' + Gen.HINWEIS_MAX + ' s: kein Hinweis');
  P.run(Math.max(0, 23 - g.time));
  ok(hinweise(odas).join() === buch['h.sprungziel'], 'nach ' + Gen.HINWEIS_MAX + ' s Stillstand genau ein Hinweis (Sprungziel), als Begleitung formuliert (' + buch['h.sprungziel'].slice(0, 40) + '…)');
  P.run(40);
  ok(hinweise(odas).filter((t) => t === buch['h.sprungziel']).length === 1 && hinweise(odas).includes(buch['e.marker']), 'jeder Hinweis nur einmal; der nächste Hänger (Marker) bekommt seine Erinnerung');
  // Hänger-Hinweis nach Teilziel: Sprungziel gewählt, dann kommt der Marker-Hinweis nach 20 s (nicht erst nach 70 s)
  { const Q = bereit(3); const gq = Q.g; Q.cmd({ c: 'captain.selectDest', dest: 'splitter' }); Q.run(Math.max(0, 24 - gq.time));
    ok(Q.odas.includes(buch['h.marker']) && !Q.odas.includes(buch['h.sprungziel']), 'Sprungziel gewählt: nach 20 s der Hinweis zum Marker (nicht der zum Sprungziel)'); }
  // ein gelaufener Lauf ohne Hänger: höchstens Begleithinweise (Warten auf Livia, Titus, den Sprung), keine Hänger-Hinweise
  const BEGLEIT = ['h.anflug', 'h.anflug2', 'h.scan', 'h.sprung'];
  for (const variante of ['tafel', 'sprache']) {
    const r = Sim.lauf({ seed: 7, variante });
    ok(r.ok && r.hinweisIds.every((k) => BEGLEIT.includes(k)), variante + ': ein Lauf ohne Hänger (Seed 7): Abzeichen, nur Begleithinweise (' + r.hinweisIds.join(' ') + ')');
  }
  // Teilziel-Ansagen kommen sofort, auch im Lauf (Regel, einmal je Schritt)
  const R = bereit(3); bis(R, 'reparatur');
  ok(['a.anflug', 'a.ziel2', 'a.scan', 'a.frei', 'a.abschuss'].every((k) => R.odas.includes(buch[k])), 'Teilziel-Ansagen kommen im Lauf (kurs, ziele, kampf): ' + ['a.anflug', 'a.ziel2', 'a.scan', 'a.frei', 'a.abschuss'].filter((k) => !R.odas.includes(buch[k])).join(',') + ' fehlen');
  const Q = bereit(3); bis(Q, 'kurs'); Sim.befehlen(Q, 'navigation', 'nav.kurs', 'menu', { ziel: 'marke' }); Sim.warten(Q, 'Anflug', 120, () => Q.hat('marke_erreicht')); Q.run(2);
  ok(Q.odas.includes(buch['a.stopp']) && !Q.odas.includes(buch['e.stopp']), 'Marke erreicht, Stopp noch offen: die Ansage zum Stopp kommt sofort (nicht erst die Erinnerung nach 60 s)');
});

// ---------- Läufe: Abzeichen je Variante ----------
section('Abzeichen: scripted Lauf, beide Varianten', () => {
  for (const variante of ['tafel', 'sprache']) {
    for (const seed of [1, 2]) {
      const r = Sim.lauf({ seed, variante });
      ok(r.ok && r.errors === 0, variante + ' seed ' + seed + ': Abzeichen Captain mit Variante ' + (variante === 'sprache' ? 'sprache' : 'tafel') + ' nach ' + r.t + ' s' + (r.grund ? ' (' + r.grund + ')' : ''));
    }
  }
  // nach dem Abzeichen: Neustart nach NEUSTART_NACH_ERFOLG, Bots bleiben
  const P = Sim.partie(4, true); const g = P.g;
  const r = Sim.lauf({ seed: 4, variante: 'sprache' });
  ok(r.ok, 'Lauf Sprache seed 4');
  const O = bereit(5, false); bis(O, 'sprung'); O.g.mission.flags.trainingFertig = true; O.run(1);
  ok(O.abzeichenEreignisse().length === 1 && O.abzeichenEreignisse()[0].variante === 'tafel', 'trainingFertig: ein Abzeichen, variante tafel');
  O.run(Training.NEUSTART_NACH_ERFOLG + 2);
  ok(O.g.arena.training.versuch === 2 && O.g.players.filter((p) => p.bot).length === 3 && O.g.mission.step.id === 'stand', 'Neustart nach dem Abzeichen: Versuch 2, drei Bots, Schritt stand');
});

// ---------- Checkliste: Zeilenbudget je Darstellung (TRA-03 Nacharbeit 2, Abnahme 7: bei 1280 px nichts abgeschnitten) ----------
// Gemessen wird mit der echten Pixelschrift (Art.measureText, dieselbe wie Render.measure im Browser) und dem echten Zeilenaufbau der Konsolenliste (TrainingHud.aufbau); die Grenzen kommen aus den Quellen
// (SLOTS in training-hud.js, Zeilenzahl und Umbruchbreite der HUD-Liste aus hud.js), nicht aus Zahlen im Test. Warum die Tafel-Variante früher abgeschnitten war und die Sprache nicht: die Konsolenliste UMBRICHT jedes Ziel;
// nur wenn die umbrochene Liste höher ist als der freie Bereich (hoeheMax), kürzt sie alle Ziele außer dem aktuellen auf eine Zeile mit „…“. Die Sprachliste war nie höher als hoeheMax (10 Zeilen), die Tafelliste schon (12).
//   HUD zu Fuß              Ort + Titel + alle Ziele umbrochen auf 172 px, höchstens so viele Zeilen wie das HUD zeichnet (hud.js: slice(0, 9)); Titel auf einer Zeile (180 px)
//   Captain-Konsole (Lage)  Liste 122 px breit (Text 102 px): kein Ziel gekürzt UND mindestens eine Hinweiszeile übrig (Ziele verdrängen den Hinweis nie ganz)
//   Titel                   passt in Liste und in alle Streifen (Titel + Stand „0/6“)
//   fremde Konsole          Streifen „am Captain: <Ziel>“ ist einzeilig und kürzt von Natur aus (kuerze); das Tab-Ziel steht genau dort (der Schritt schickt den Spieler zum Steuer) und muss in den Streifen des Steuers passen
section('Checkliste: Zeilenbudget je Darstellung (1280 px)', () => {
  const Art = require('../public/js/art.js').Art;
  const TH = require('../public/js/training-hud.js');
  const messen = (t) => Art.measureText(String(t), 1);
  const umbruch = (str, maxW) => { const l = []; let z = ''; for (const w of String(str || '').split(/\s+/)) { const t = z ? z + ' ' + w : w; if (messen(t) > maxW && z) { l.push(z); z = w; } else z = t; } if (z) l.push(z); return l; };   // = Render.wrap
  const api = TH.erzeuge({ R: { measure: messen, wrap: umbruch } });
  const hud = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'hud.js'), 'utf8');
  const HUD_MAX = Number((/lines\.slice\(0, (\d+)\)/.exec(hud) || [])[1]), HUD_B = Number((/R\.wrap\(o\.text, (\d+), 1\)/.exec(hud) || [])[1]), HUD_TITEL = Number((/R\.wrap\(title, (\d+), 1\)/.exec(hud) || [])[1]);
  ok(HUD_MAX >= 5 && HUD_B >= 100 && HUD_TITEL >= 100, 'Grenzen aus hud.js gelesen: ' + HUD_MAX + ' Zeilen, Ziele ' + HUD_B + ' px, Titel ' + HUD_TITEL + ' px');
  const lage = api.SLOTS.captain; const LAGE_B = lage.w;
  const HINWEIS = 'Das ist ein langer Hinweis der Ansage, der in der Liste über mehrere Zeilen laufen würde, wenn dort Platz bliebe, und dann eben gekürzt wird.';
  ok(LAGE_B === 122 && lage.hoeheMax === 128, 'Captain-Liste: Breite ' + LAGE_B + ' px, freie Höhe ' + lage.hoeheMax + ' px (SLOTS)');
  for (const v of ['tafel', 'sprache']) {
    const b = Gen.buch(v); const t = b.texte;
    const hudFehl = [], lageFehl = [], gekuerzt = []; let hudMax = 0, lageMax = 0, hinweisMin = 99;
    for (const st of b.steps) {
      const objs = st.objectives.map((o) => ({ text: t[o.text.slice(1)], optional: !!o.optional }));
      const hudZeilen = objs.reduce((s, o) => s + umbruch(o.text, HUD_B).length, 0) + 2;   // Ort + Titel
      hudMax = Math.max(hudMax, hudZeilen); if (hudZeilen > HUD_MAX) hudFehl.push(st.id + '=' + hudZeilen);
      const erstes = objs.findIndex((o) => !o.optional);
      const m = { zeilen: objs.map((o, i) => ({ text: o.text, done: false, optional: o.optional, aktuell: i === erstes })), mehr: Math.max(0, objs.length - api.MAX_ZIELE), hinweis: HINWEIS, abschluss: false };
      const voll = objs.reduce((s, o) => s + umbruch(o.text + (o.optional ? ' (opt.)' : ''), LAGE_B - 20).length, 0);
      const a = api.aufbau(m, LAGE_B, false, lage.hoeheMax);
      const zeilen = a.zeilen.flat();
      lageMax = Math.max(lageMax, voll); hinweisMin = Math.min(hinweisMin, a.hint.length);
      if (zeilen.length !== voll || zeilen.some((l) => /…$/.test(l))) gekuerzt.push(st.id + '=' + voll + ' Zeilen');
      if (a.hint.length < 1 || a.h > lage.hoeheMax) lageFehl.push(st.id + ': ' + voll + ' Zeilen, Hinweis ' + a.hint.length + ', Höhe ' + a.h);
    }
    ok(hudFehl.length === 0, v + ': HUD zu Fuß höchstens ' + HUD_MAX + ' Zeilen in jedem Schritt (Ort, Titel, Ziele auf ' + HUD_B + ' px; größte ' + hudMax + ')' + (hudFehl.length ? ': ' + hudFehl.join(', ') : ''));
    ok(gekuerzt.length === 0, v + ': Captain-Liste (Lage) kürzt in keinem Schritt ein Ziel (umbrochen höchstens ' + lageMax + ' Zeilen bei ' + (LAGE_B - 20) + ' px)' + (gekuerzt.length ? ': ' + gekuerzt.join(', ') : ''));
    ok(lageFehl.length === 0, v + ': Captain-Liste (Lage) lässt in jedem Schritt mindestens eine Hinweiszeile (kleinste ' + hinweisMin + ') und bleibt in ' + lage.hoeheMax + ' px' + (lageFehl.length ? ': ' + lageFehl.join(' | ') : ''));
    // Titel: Liste (Breite - 2 * Rand) und Streifen (Breite - 2 * Rand - Stand - 6), jede Konsole mit Streifen
    const titelBreite = messen(b.kopf.titel); const stand = messen('0/6');
    const grenzen = [['Liste', LAGE_B - 10], ['Streifen Sternkarte', lage.kw - 10 - stand - 6], ['Streifen Steuer', api.SLOTS.helm.w - 10 - stand - 6], ['Streifen Waffen', api.SLOTS.weapons.w - 10 - stand - 6]];
    const zuBreit = grenzen.filter(([, w]) => titelBreite > w);
    ok(zuBreit.length === 0, v + ': Titel „' + b.kopf.titel + '“ (' + titelBreite + ' px) passt in ' + grenzen.map(([n2, w]) => n2 + ' ' + w).join(', ') + (zuBreit.length ? ': zu breit in ' + zuBreit.map(([n2]) => n2).join(', ') : ''));
    // Tab-Ziel am Streifen des Steuers: „am Captain: “ + Ziel (ohne Taste), einzeilig
    const tab = t['ziel.tab']; const streifen = 'am Captain: ' + api.ohneTaste(tab);
    ok(messen(streifen) <= api.SLOTS.helm.w - 10, v + ': Tab-Ziel am Streifen des Steuers ungekürzt („' + streifen + '“ ' + messen(streifen) + ' px, höchstens ' + (api.SLOTS.helm.w - 10) + ')');
  }
});

console.log('\ntest-training-captain: ' + (fails ? fails + ' FEHLER von ' + n : n + '/' + n + ' ok'));
process.exit(fails ? 1 : 0);
