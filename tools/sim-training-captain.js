'use strict';
// TRA-01 E: scripted Mensch-Ersatz für das Captain-Training (Abzeichen Captain, beide Varianten), headless gegen die Game-Klasse über den echten Lobby-Weg.
//   node tools/sim-training-captain.js [--seeds N] [--variante tafel|sprache|beide] [--stt] [--verbose]
// Ein Lauf spielt alle Pflichtziele durch: Sprungziel, Marker, Tab zum Steuer und zurück (im Stand) · Kurs auf die Marke, Anflug, Stopp · zwei Übungsziele anvisieren (Anzeigeziel + ops.ziel markiert) ·
// Abstand, Scan, Feuer frei, Abschuss, Feuer halt · Reparatur · Schnellsprung und normaler Sprung (je nach Seed in anderer Reihenfolge). Befehle gehen als echte Nachricht bot.befehl durch die Annahme,
// Quellen je Variante: Tafel menu | taste (nach Seed), Sprache text | sprache (sprache nur mit --stt: ohne erreichbares STT bleibt es bei der Textzeile), auch für nav.sprung (TRA-03 P3: in der Sprachvariante
// öffnet "Livia, Sprung" nur eine Rückfrage, der Lauf antwortet bot.bestaetigen mit derselben Quelle; erst dann zählt der Befehl).
// Jeder Lauf spielt ZWEI Versuche (TRA-01 Nacharbeit W1): nach dem Abzeichen den Neustart abwarten (Buch von vorn, Flags auf Standard, Checkliste leer) und alles noch einmal bis zum zweiten Abzeichen.
// Die Sprachvariante spricht den Navigations-Bot mit der botId an (Namensadresse "Livia, …"). Ausgabe: je Lauf eine Zeile, am Ende Summe mit n.
//   node tools/sim-training-captain.js --abbruch   Messlauf TRA-03 P3: der Sprung-Schritt nach einem abgebrochenen Anflug von Livia (Tabelle je Variante, Abbruch und Erholung, sprungNachAbbruch)
const CONFIG = require('../shared/config.js');
const Protocol = require('../shared/protocol.js');
const { Game } = require('../server/game.js');
const Station = require('../server/sim/station.js');

const DT = 1 / CONFIG.tickHz;
const WARTE = { bots: 20, anflug: 120, ziel: 8, kampf: 60, reparatur: 150, sprung: 150 };   // Obergrenzen in Spielsekunden je Abschnitt

class Haenger extends Error {}

// Partie über den Lobby-Weg; sprache = Lobby-Option trainingSprache
function partie(seed, sprache) {
  const g = new Game({ noStore: true, worlds: false, seed, debug: true, env: { MISSION_SOURCE: 'fallback', SPIELLEITER_LLM: 'off' }, log: () => {} });
  const c = { inbox: [], send(m) { if (this.inbox.length < 20000) this.inbox.push(m); }, sendRaw(s) { this.send(JSON.parse(s)); } };
  g.addConnection(c);
  g.handleMessage(c, { t: 'hello', clientId: 'S' + seed, name: 'Sim', color: 0 });
  g.handleMessage(c, { t: 'trainingStart', startMission: 'training_captain', ...(sprache ? { trainingSprache: true } : {}) });   // TRA-02: Direktstart wie die Unterseite des Menüs (ohne Lobby, ohne ready)
  const odas = []; const o0 = g.oda.bind(g); g.oda = (t, x) => { odas.push(String(t)); return o0(t, x); };   // alle ODA-Zeilen seit dem Start
  const P = { g, c, h: c.player, odas };
  let jetzt = 1e12;   // die Annahme begrenzt die Rate nach Date.now: je Befehl 5 s weiter
  P.run = (sek, bis) => { for (let k = 0; k < Math.round(sek / DT); k++) { g.step(); if (g.wantsSnapshot && g.wantsSnapshot()) g.snapshot(); if (bis && bis()) return true; } return bis ? !!bis() : true; };
  P.cmd = (msg) => g.handleMessage(c, Object.assign({ t: 'cmd' }, msg));
  P.befehl = (an, befehl, quelle, args) => {
    jetzt += 5000; const n0 = c.inbox.length; const echt = Date.now; Date.now = () => jetzt;
    try { const m = { t: 'bot.befehl', an, befehl, quelle }; if (args) m.args = args; g.handleMessage(c, m); } finally { Date.now = echt; }
    return c.inbox.slice(n0).filter((m) => m.t === 'bot.antwort').map((m) => m.status);
  };
  P.abzeichenEreignisse = () => c.inbox.filter((m) => m.t === 'event' && m.kind === Protocol.EVT_ABZEICHEN);
  return P;
}

const erreicht = (P, id) => P.g.arena.training.erreicht.has(id);
const schritt = (P) => (P.g.mission.step ? P.g.mission.step.id : null);

// ein Befehl, bis er angenommen wird (z. B. kein_ziel/nicht_jetzt: kurz warten und wiederholen)
function befehlen(P, an, befehl, quelle, args, versuche) {
  let letzte = [];
  for (let i = 0; i < (versuche || 6); i++) {
    letzte = P.befehl(an, befehl, quelle, args);
    if (letzte.length && letzte.every((s) => s === 'ok')) return true;
    P.run(1.5);
  }
  throw new Haenger('Befehl ' + befehl + ' (' + quelle + ') nicht angenommen: ' + letzte.join(','));
}
function warten(P, was, max, bis) {
  if (!P.run(max, bis)) throw new Haenger('hängt: ' + was + ' (Schritt ' + schritt(P) + ', t ' + P.g.time.toFixed(0) + ')');
}

// nav.sprung: Menü und Taste springen sofort; Text und Sprache öffnen eine Rückfrage (annahme.js), erst bot.bestaetigen ("Ja") führt aus und zählt (mit der Quelle der Frage)
function sprungBefehlen(P, an, quelle, args) {
  const a = args || { ziel: 'marke' };
  if (quelle !== 'text' && quelle !== 'sprache') return befehlen(P, an, 'nav.sprung', quelle, a);
  let letzte = [];
  for (let i = 0; i < 6; i++) {
    letzte = P.befehl(an, 'nav.sprung', quelle, a);
    if (letzte.length && letzte.every((s) => s === 'rueckfrage')) {
      const b = P.befehl(an, 'bot.bestaetigen', quelle);
      if (b.length && b.every((s) => s === 'ok')) return true;
      throw new Haenger('Bestätigung nicht angenommen: ' + b.join(','));
    }
    P.run(1.5);
  }
  throw new Haenger('Sprung (' + quelle + ') ohne Rückfrage: ' + letzte.join(','));
}

// Ein Lauf. o: { seed, variante: 'tafel' | 'sprache', stt }
function lauf(o) {
  const sprache = o.variante === 'sprache';
  const P = partie(o.seed, sprache); const g = P.g; const sh = g.ship; const T = g.arena.training;
  const ungerade = o.seed % 2 === 1;
  const quelle = sprache ? (ungerade && o.stt ? 'sprache' : 'text') : (ungerade ? 'menu' : 'taste');
  const nav = sprache ? 'b0' : 'navigation';   // Namensadresse: Livia ist die Figur b0 (erste Figur, Navigation zuerst angelegt)
  const res = { seed: o.seed, variante: o.variante, ok: false, schritt: null, t: 0, grund: null };
  const durchlauf = (nr) => {
    warten(P, 'Bots an den Stationen', WARTE.bots, () => ['helm', 'weapons', 'technik'].every((k) => g.players.some((p) => p.bot && Station.stationOf(p) === k)));
    // --- stand: Sprungziel, Marker, Tab (das Schiff steht, vorher gilt Allstopp)
    P.cmd({ c: 'captain.selectDest', dest: 'splitter' });
    const mx = 1000 + (o.seed * 97) % 500, my = 350 + (o.seed * 53) % 250;
    P.cmd({ c: 'captain.marker', x: mx, y: my });
    P.run(0.5);   // ein Mensch tippt nicht alles im selben Tick: die Erkennung vergleicht Tick mit Tick
    for (let i = 0; i < 4; i++) { P.cmd({ c: 'station.tab', dir: 1 }); P.run(1); }   // Captain -> Technik -> Steuer -> Ops -> Captain
    warten(P, 'stand abgeschlossen', 10, () => schritt(P) === 'kurs');
    // --- kurs
    befehlen(P, nav, 'nav.kurs', quelle, { ziel: 'marke' });
    warten(P, 'Anflug an die Marke', WARTE.anflug, () => erreicht(P, 'marke_erreicht'));
    befehlen(P, nav, 'nav.stopp', quelle);
    warten(P, 'Schritt ziele', 10, () => schritt(P) === 'ziele');
    // --- ziele: beide Übungsziele nacheinander anvisieren (Anzeigeziel des Captains, dann ops.ziel markiert), dazwischen Scan
    const ids = Object.keys(T.uebung).sort(); const reihe = ungerade ? ids.slice().reverse() : ids;
    P.cmd({ c: 'captain.anzeigeziel', id: T.uebung[reihe[0]].id });
    befehlen(P, 'ops', 'ops.ziel', quelle, { ziel: 'markiert' });
    P.run(1.5);
    P.cmd({ c: 'captain.anzeigeziel', id: T.uebung[reihe[1]].id });
    befehlen(P, 'ops', 'ops.ziel', quelle, { ziel: 'markiert' });
    warten(P, 'Schritt kampf', 10, () => schritt(P) === 'kampf');
    // --- kampf: Abstand zum Ziel (ein Tick nach ops.ziel), Feuer frei, Abschuss, Feuer halt
    P.run(1.5);
    befehlen(P, 'navigation', 'nav.abstand', quelle, { ziel: 'ziel', meter: 250 });
    const ziel = () => g.space.enemies.find((e) => e.id === T.uebung[reihe[1]].id);
    warten(P, 'Schussposition', WARTE.kampf, () => { const e = ziel(); return e && Math.hypot(sh.x - e.x, sh.y - e.y) < 330; });
    befehlen(P, 'ops', 'ops.scan', quelle);   // der Scan braucht Reichweite: erst nach dem Anflug
    P.run(2);
    befehlen(P, 'ops', 'ops.feuer_frei', quelle);
    warten(P, 'Abschuss', WARTE.kampf, () => erreicht(P, 'abschuss'));
    befehlen(P, 'ops', 'ops.feuer_halt', quelle);
    warten(P, 'Schritt reparatur', 10, () => schritt(P) === 'reparatur');
    // --- reparatur: ein beschädigtes System wählen (das am längsten dauernde), dazu freiwillig Status und Automatik
    P.run(0.5);
    const system = ['transfer', 'engines', 'weapon_bow', 'shields'].find((s) => sh.systems[s] !== 'ok');
    if (!system) throw new Haenger('keine Schäden zum Reparieren');
    befehlen(P, 'technik', 'tech.reparieren', quelle, { system });
    befehlen(P, 'alle', 'bot.status', quelle);
    warten(P, 'Reparatur', WARTE.reparatur, () => erreicht(P, 'repariert'));
    befehlen(P, 'alle', 'bot.automatik', quelle);
    warten(P, 'Schritt sprung', 10, () => schritt(P) === 'sprung');
    // --- sprung: Schnellsprung (Route über mehrere Sektoren) und normaler Sprung; ungerade Seeds zuerst normal
    const normalZuerst = ungerade;
    const springen = (dest, bis, was) => {
      P.cmd({ c: 'captain.selectDest', dest }); P.run(1);
      sprungBefehlen(P, nav, quelle);
      warten(P, was, WARTE.sprung, () => sh.scene === bis && !g.reise);
      P.run(2);
    };
    if (normalZuerst) { springen('splitter', 'splitter', 'normaler Sprung'); springen('vaelen', 'vaelen', 'Schnellsprung'); }
    else { springen('b7', 'b7', 'Schnellsprung'); springen('splitter', 'splitter', 'normaler Sprung'); }
    warten(P, 'Abzeichen', 6, () => P.abzeichenEreignisse().length >= nr);
    const a = P.abzeichenEreignisse();
    res.ok = a.length === nr && a[nr - 1].id === 'captain' && a[nr - 1].variante === (sprache ? 'sprache' : 'tafel') && g.errors === 0;
    if (!res.ok) res.grund = 'Abzeichen (Versuch ' + nr + ') ' + JSON.stringify(a.map((x) => [x.id, x.variante])) + ', errors ' + g.errors;
  };
  try {
    durchlauf(1);
    if (res.ok) {   // zweiter Versuch: Neustart nach Erfolg, alles auf Anfang
      warten(P, 'Neustart nach Erfolg', 30, () => T.versuch === 2);
      const e = g.mission.def.erwartet || {};
      const flagsStandard = Object.keys(e).every((k) => g.mission.flags[k] === e[k]);
      res.neustartOk = flagsStandard && schritt(P) === g.mission.def.steps[0].id && g.mission.state.objectives.every((o) => !o.done) && T.erreicht.size === 0;
      if (!res.neustartOk) { res.ok = false; res.grund = 'Neustart: Flags ' + flagsStandard + ', Schritt ' + schritt(P) + ', erreicht ' + T.erreicht.size; } else durchlauf(2);
    }
  } catch (e) {
    if (e instanceof Haenger) res.grund = e.message; else throw e;
  }
  res.schritt = schritt(P); res.t = Math.round(g.time); res.errors = g.errors;
  const texte = require('./gen-tra-captain.js').buch(o.variante).texte;   // Hinweise (h.*) und Erinnerungen (e.*), die im Lauf angesprungen sind
  res.hinweisIds = Object.entries(texte).filter(([k, v]) => /^[he]\./.test(k) && P.odas.includes(v)).map(([k]) => k);
  res.hinweise = res.hinweisIds.length;
  return res;
}

// ---------- TRA-03 P3: der Sprung-Schritt nach einem abgebrochenen Anflug von Livia ----------
// Livia erreicht den Sprungring nicht immer (BOT-06 §6 Nr. 3: sie kreuzt einen fremden Ring, die Sprungpunkt-Automatik setzt dort ein anderes Sprungziel, ihre Absicht endet still). Der Schritt darf dann nicht hängen:
// der Hinweis (e.verfehlt) sagt, was zu tun ist. Der Lauf stellt den Schritt sprung her (setStep), startet den Anflug zum Ring Splittergürtel (Ziel B-7, Route über zwei Hops), bricht ihn nach 6 s ab und erholt sich so, wie der Hinweis es sagt.
//   abbruch  'ziel'     das Sprungziel kippt unterwegs auf Vaelen (was die Automatik am fremden Ring tut), die Absicht endet (ziel_geaendert)
//            'absicht'  die Absicht endet ohne Änderung des Ziels (bot.automatik, der Captain verwirft die Befehle)
//            'ring'     das Schiff steht am FALSCHEN Ring (Vaelen), Ziel Vaelen, die Absicht ist weg
//   erholung 'neu'      Ziel noch einmal wählen (Reiter 2), Sprungbefehl noch einmal (Tafel: Menü/Taste; Sprache: Text/Sprache und "Ja")
//            'boje'     Sprache: Ziel neu wählen, "Livia, Kurs auf Boje Splittergürtel" (nav.kurs boje:<Kante>), dann Sprung und "Ja"
//            'naechste' Tafel: Ziel neu wählen, Tafel Navigation, Kurs, nächste Boje (nav.kurs boje:naechste), dann Sprung (in der Regel der Ring Vaelen: der Faltsprung zählt, danach geht es weiter)
//            'hier'     am Ring, an dem das Schiff steht (Ring Vaelen, Ziel Vaelen): der Sprungbefehl springt von dort, ohne neue Zielwahl (Shift+J am Ring; Sprache: Sprung und "Ja"); dort zählt der Faltsprung
//            'taste'    Tafel: Ziel neu wählen, zum Ring fliegen (Kurs auf die Boje) und dort Shift+J (nav.sprung über taste)
// Danach löst der Lauf die übrigen Ziele des Schritts (Schnellsprung über mindestens zwei Hops, Faltsprung in einen Nachbarn) und erwartet trainingFertig. Ergebnis { ok, t, sprünge, ... }.
const NACHBAR = { hafen: 'splitter', splitter: 'b7', b7: 'splitter', vaelen: 'hafen', wrack: 'b7' };   // ein Nachbarsektor je Ort (Faltsprung)
const WEIT = { hafen: 'b7', splitter: 'vaelen', b7: 'vaelen', vaelen: 'b7', wrack: 'vaelen' };         // ein Sektor über mindestens zwei Hops je Ort (Schnellsprung)
function sprungNachAbbruch(o) {
  const sprache = o.variante === 'sprache';
  const quelle = o.quelle || (sprache ? 'text' : 'menu');
  const P = partie(o.seed || 3, sprache); const g = P.g; const sh = g.ship;
  const nav = sprache ? 'b0' : 'navigation';
  const res = Object.assign({ seed: o.seed || 3, variante: o.variante, quelle, abbruch: o.abbruch, erholung: o.erholung }, { ok: false, grund: null, spruenge: 0 });
  const ziel = (id) => (g.mission.state.objectives.find((x) => x.id === id) || {}).done === true;
  const ring = (kante) => { const b = require('../server/sim/sprung.js').jpSnapshot(g).find((x) => x.k === kante); if (!b) throw new Haenger('Boje ' + kante + ' nicht in der Szene ' + sh.scene); return b; };
  const Fm = require('./tra-sprechformeln.js');
  const kanteNach = (ort) => Fm.bojenFuer(sh.scene).find((x) => x.ort === ort).wert;   // 'boje:<Kante>' der Boje zum Nachbarort
  try {
    warten(P, 'Bots an den Stationen', WARTE.bots, () => ['helm', 'weapons', 'technik'].every((k) => g.players.some((p) => p.bot && Station.stationOf(p) === k)));
    g.mission.setStep('sprung'); P.run(1);
    g.rng.chance = (p) => p > 0;   // keine Zufallsbegegnung (wie test-training-captain)
    const abs = () => { const a = require('../server/bots/lauf.js').agent(g, g.players.find((p) => p.bot && p.rolle === 'navigation')); return a && a.absicht && a.absicht.befehl; };
    // 1. Anflug zum Ring Splittergürtel (Route B-7) starten
    P.cmd({ c: 'captain.selectDest', dest: 'b7' }); P.run(1);
    sprungBefehlen(P, nav, quelle); P.run(6);
    res.imFlug = !sh.docked && sh.scene === 'hafen' && !!abs();
    if (!res.imFlug) throw new Haenger('kein Anflug nach dem Sprungbefehl');
    // 2. Abbruch
    if (o.abbruch === 'ziel') P.cmd({ c: 'captain.selectDest', dest: 'vaelen' });
    else if (o.abbruch === 'absicht') befehlen(P, 'alle', 'bot.automatik', quelle);
    else if (o.abbruch === 'ring') {
      const v = ring('0206-0207'); sh.x = v.x + 60; sh.y = v.y; sh.vx = 0; sh.vy = 0; sh.speed = 0; sh.helm.stage = 0;
      P.cmd({ c: 'captain.selectDest', dest: 'vaelen' });
    }
    P.run(2);
    res.absichtEnde = !abs() && !g.reise && sh.scene === 'hafen';
    if (!res.absichtEnde) throw new Haenger('die Absicht endet nicht (Abbruch ' + o.abbruch + ')');
    if (ziel('schnell') || ziel('normal')) throw new Haenger('Ziel schon erreicht, obwohl der Anflug abgebrochen wurde');
    // 3. Erholung nach dem Hinweis
    const springe = (dest, was) => { P.cmd({ c: 'captain.selectDest', dest }); P.run(1); sprungBefehlen(P, nav, quelle); warten(P, was, WARTE.sprung, () => !g.reise && sh.scene !== res.von); P.run(2); res.spruenge++; };
    res.von = sh.scene;
    const er = o.erholung || 'neu';
    if (er === 'hier') { /* nichts: der Sprungbefehl gilt dem Ziel des Rings */ }
    else if (er === 'neu') { P.cmd({ c: 'captain.selectDest', dest: 'b7' }); P.run(1); }
    else if (er === 'boje') { P.cmd({ c: 'captain.selectDest', dest: 'b7' }); P.run(1); befehlen(P, nav, 'nav.kurs', quelle, { ziel: kanteNach('splitter') }); warten(P, 'Anflug an den Ring Splittergürtel', WARTE.anflug, () => { const b = ring('0206-0306'); return Math.hypot(sh.x - b.x, sh.y - b.y) < 140; }); }
    else if (er === 'naechste') { P.cmd({ c: 'captain.selectDest', dest: 'b7' }); P.run(1); befehlen(P, nav, 'nav.kurs', quelle, { ziel: 'boje:naechste' }); P.run(WARTE.anflug, () => { for (const b of require('../server/sim/sprung.js').jpSnapshot(g)) if (Math.hypot(sh.x - b.x, sh.y - b.y) < 140) return true; return false; }); }
    else if (er === 'taste') { P.cmd({ c: 'captain.selectDest', dest: 'b7' }); P.run(1); befehlen(P, nav, 'nav.kurs', quelle, { ziel: kanteNach('splitter') }); warten(P, 'Anflug an den Ring', WARTE.anflug, () => { const b = ring('0206-0306'); return Math.hypot(sh.x - b.x, sh.y - b.y) < 140; }); sprungBefehlen(P, nav, 'taste'); warten(P, 'Sprung am Ring', WARTE.sprung, () => !g.reise && sh.scene !== res.von); P.run(2); res.spruenge++; }
    if (er !== 'taste') { sprungBefehlen(P, nav, quelle); warten(P, 'Sprung nach der Erholung (' + er + ')', WARTE.sprung, () => !g.reise && sh.scene !== res.von); P.run(2); res.spruenge++; }   // 'boje' und 'naechste' stehen am Ring: der Sprungbefehl springt von dort
    res.erstesZiel = ziel('schnell') ? 'schnell' : ziel('normal') ? 'normal' : 'keins';
    // 4. übrige Ziele des Schritts
    for (let i = 0; i < 4 && !g.mission.flags.trainingFertig; i++) {
      const hier = sh.scene; res.von = hier;
      const dest = !ziel('schnell') ? WEIT[hier] : NACHBAR[hier];
      if (!dest) throw new Haenger('kein Ziel von ' + hier);
      P.cmd({ c: 'captain.selectDest', dest }); P.run(1);
      sprungBefehlen(P, nav, quelle);
      warten(P, 'Sprung ' + hier + ' -> ' + dest, WARTE.sprung, () => !g.reise && sh.scene === dest); P.run(3); res.spruenge++;
    }
    res.ok = g.mission.flags.trainingFertig === true && g.errors === 0;   // trainingFertig setzt das Buch erst, wenn schnell UND normal erfüllt sind
    if (!res.ok) res.grund = 'schnell ' + ziel('schnell') + ', normal ' + ziel('normal') + ', trainingFertig ' + g.mission.flags.trainingFertig + ', errors ' + g.errors;
  } catch (e) {
    if (e instanceof Haenger) res.grund = e.message; else throw e;
  }
  res.t = Math.round(g.time); res.szene = sh.scene;
  return res;
}
const ABBRUCH_FAELLE = [   // Messlauf TRA-03 P3: Variante, Quelle, Abbruch, Erholung
  ['tafel', 'menu', 'ziel', 'neu'], ['tafel', 'taste', 'ziel', 'neu'], ['tafel', 'menu', 'absicht', 'neu'], ['tafel', 'taste', 'absicht', 'neu'],
  ['tafel', 'menu', 'ring', 'neu'], ['tafel', 'taste', 'ring', 'neu'], ['tafel', 'menu', 'ziel', 'naechste'], ['tafel', 'taste', 'ziel', 'taste'],
  ['sprache', 'text', 'ziel', 'neu'], ['sprache', 'sprache', 'ziel', 'neu'], ['sprache', 'text', 'absicht', 'neu'], ['sprache', 'text', 'ring', 'neu'],
  ['sprache', 'text', 'ziel', 'boje'], ['sprache', 'sprache', 'absicht', 'boje'], ['sprache', 'text', 'ring', 'boje'],
  ['tafel', 'taste', 'ring', 'hier'], ['sprache', 'text', 'ring', 'hier'],
];

if (require.main === module) {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
  const n = Number(arg('--seeds', 10)); const wahl = arg('--variante', 'beide'); const stt = process.argv.includes('--stt'); const laut = process.argv.includes('--verbose');
  if (process.argv.includes('--abbruch')) {   // Messlauf TRA-03 P3
    let fehl = 0;
    console.log('variante  quelle   abbruch  erholung  | Anflug  Absicht-Ende  1. Ziel  Sprünge  Schritt gelöst  t');
    for (const [variante, q, abbruch, erholung] of ABBRUCH_FAELLE) {
      const r = sprungNachAbbruch({ seed: Number(arg('--seed', 3)), variante, quelle: q, abbruch, erholung });
      if (!r.ok) fehl++;
      console.log([variante, q, abbruch, erholung].map((x) => String(x).padEnd(9)).join(' ') + '| ' + (r.imFlug ? 'ja' : 'nein').padEnd(7) + ' ' + (r.absichtEnde ? 'ja' : 'nein').padEnd(13) + ' ' + String(r.erstesZiel || '-').padEnd(8) + ' ' + String(r.spruenge).padEnd(8) + ' ' + (r.ok ? 'ja' : 'NEIN ' + r.grund).padEnd(15) + ' ' + r.t + ' s');
    }
    console.log('SIM-TRAINING-CAPTAIN abbruch: ' + (ABBRUCH_FAELLE.length - fehl) + '/' + ABBRUCH_FAELLE.length + ' gelöst');
    process.exit(fehl ? 1 : 0);
  }
  const varianten = wahl === 'beide' ? ['tafel', 'sprache'] : [wahl];
  const summe = {};
  for (const variante of varianten) {
    summe[variante] = { n: 0, ok: 0, t: 0 };
    for (let seed = 1; seed <= n; seed++) {
      const r = lauf({ seed, variante, stt });
      summe[variante].n++; if (r.ok) summe[variante].ok++; summe[variante].t += r.t;
      console.log((r.ok ? 'ok   ' : 'FEHL ') + variante + ' seed ' + seed + ' t ' + r.t + ' s, Schritt ' + r.schritt + ', errors ' + r.errors + ', Hinweise ' + r.hinweise + (r.hinweise ? ' (' + r.hinweisIds.join(' ') + ')' : '') + (r.grund ? ', ' + r.grund : ''));
      if (laut && !r.ok) console.log(JSON.stringify(r));
    }
  }
  let fehl = 0;
  for (const v of varianten) { const s = summe[v]; fehl += s.n - s.ok; console.log('SIM-TRAINING-CAPTAIN ' + v + ': n=' + s.n + ', Abzeichen ' + s.ok + '/' + s.n + ', mittlere Dauer ' + Math.round(s.t / s.n) + ' s' + (stt ? ' (mit Quelle sprache)' : '')); }
  process.exit(fehl ? 1 : 0);
}
module.exports = { partie, lauf, erreicht, befehlen, warten, sprungBefehlen, sprungNachAbbruch, ABBRUCH_FAELLE, WARTE };
