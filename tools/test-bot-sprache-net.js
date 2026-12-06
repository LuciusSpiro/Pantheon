'use strict';
// BOT-04 D1: die Bot-Sprache über die echte Spielverbindung (Net) – Client ohne Browser und ohne Server (Fake-Net, echter Matcher, echtes BotMenue).
//  a) transportNet: send/onMessage/netz/Filter, getrennte Verbindung -> keine falsche Erfolgsmeldung, schliessen() lässt Net in Ruhe
//  b) Sprach- und Textbefehl setzen Quittung und „gilt“ im Menü; Tabelle über ALLE sprechbaren Befehle des Kanons (Sprechform -> Matcher -> bot.befehl -> „gilt“ mit Schlüssel, Wert, Sprechform)
//  c) nicht abbildbare Werte: kein „gilt“ (und die alte Absicht fällt weg), unbekannter Befehl: kein Eintrag; Sendefehler: Eintrag zurück; Adressat botId / Rolle / alle
//  d) Sprache aus: nichts angelegt, kein Net-Zuhörer, kein Net.send, keine Nachladung; starte() am Net, mit ?botmock= (Vorrang), mit verbotenem Mock (Stub)
//  e) genau ein Verarbeiter je Antwort (Sprache an: nur die Sprache zeigt, das Menü führt den Zustand; Sprache aus: das Menü zeigt), letzterBot auch aus Menü-/Tastenantworten
//  g) BOT-06 B: Rückfrage des Servers (nav.sprung per Sprache/Text): Zustand, Ja/Nein über den Matcher mit { rueckfrage: true }, Ablauf 12 s (Fake-Uhr, Fake-Timer), jeder andere Befehl schließt, Quittung/„gilt“ im Menü
//   node tools/test-bot-sprache-net.js
const fs = require('fs');
const path = require('path');
const BS = require('../public/js/bot-sprache.js');
const BM = require('../public/js/bot-menue.js');
const TK = require('../public/js/pult-befehl-tokens.js');
const M = require('../shared/bot-matcher.js');
const Protocol = require('../shared/protocol.js');
const KANON = require('../content/bots/kanon.json');
const MUSTER = require('../content/bots/muster.json');

let n = 0, fails = 0;
const ok = (c, msg) => { n++; if (!c) { fails++; console.log('  FEHLER ' + msg); } else console.log('  ok ' + msg); };
const section = (t) => console.log('\n[' + t + ']');
const tick = () => new Promise((r) => setImmediate(r));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
M.setzeMuster(Object.assign({}, MUSTER, { kanon: KANON }));

// Fake-Net wie public/js/net.js: send -> false bei geschlossener Verbindung, on(fn) -> abmelden
function fakeNet(o) {
  o = o || {};
  const N = { offen: o.offen !== false, gesendet: [], zuhoerer: [], onAufrufe: 0, sendAufrufe: 0, wirft: !!o.wirft };
  N.isOpen = () => N.offen;
  N.send = (m) => { N.sendAufrufe++; if (N.wirft) throw new Error('kaputt'); if (!N.offen) return false; N.gesendet.push(m); return true; };
  N.on = (fn) => { N.onAufrufe++; N.zuhoerer.push(fn); return () => { const i = N.zuhoerer.indexOf(fn); if (i >= 0) N.zuhoerer.splice(i, 1); }; };
  N.ein = (m) => { for (const f of N.zuhoerer.slice()) f(m); };   // Nachricht vom Server
  return N;
}
const antwort = (befehl, status, extra) => Object.assign({ t: 'bot.antwort', botId: 'b0', befehl, status: status || 'ok', textId: befehl + '.' + (status || 'ok'), text: 'Aye' }, extra);

// Kern + Menü an einem Fake-Net; das Menü sendet über dasselbe Net
let botNr = 0;
const bot = (rolle) => ({ id: 'b' + (botNr++), bot: 1, rolle, connected: true });
function bauen(o) {
  o = o || {};
  const net = o.net || fakeNet();
  const L = { sprUntertitel: [], menUntertitel: [], meldung: [], clips: [] };
  let t = 100000;
  let kern = null;
  const transport = BS.transportNet(net);
  const menue = BM.erzeuge({
    kanon: KANON, tokens: TK, uhr: () => t,
    senden: (m) => net.send(m) !== false,
    anzeige: { untertitel: (text, info) => L.menUntertitel.push({ text, info }), denied() {}, ton() {} },
    antwortenAnzeigen: () => !(kern && kern.istAn() && transport.netz === true),
    befehlTyp: Protocol.C.BOT_BEFEHL,
    beiGesendet: (m) => { if (kern) kern.befehlGesendet(m); },   // wie pult-befehl.js: Tafel/Taste schließen die Rückfrage der Sprache
  });
  menue.synchron(o.crew || [bot('navigation'), bot('ops'), bot('technik'), bot('bord')], 'play');
  net.on((m) => { if (m && m.t === 'bot.antwort') menue.antwort(m); });   // wie pult-befehl.js: das Menü hört selbst an Net (Zustand)
  const text = { v: 'Schilde Steuerbord' };
  const timer = { liste: [], weg: [] };   // Fake-Timer (nur mit o.fakeTimer): der Test löst sie selbst aus
  const fake = o.fakeTimer ? { uhr: () => t, setTimeout: (f, ms) => { timer.liste.push({ f, ms }); return timer.liste.length; }, clearTimeout: (id) => { if (timer.liste[id - 1]) timer.liste[id - 1].f = null; } } : {};
  const env = Object.assign({
    transport, matcher: () => M, bojen: o.bojen, stt: () => Promise.resolve(text.v),
    mikrofon: { start: () => Promise.resolve({ stop: async () => ({ blob: { size: 5000 }, mime: 'audio/webm', dauerMs: 800 }), abbruch() {} }) },
    audio: { spiele: (urls) => { L.clips.push(urls); return Promise.resolve(null); }, stumm() {}, stopp() {} },
    anzeige: { aufnahme() {}, untertitel: (x, info) => { L.sprUntertitel.push({ text: x, info }); return L.sprUntertitel.length; }, untertitelWeg: (id) => timer.weg.push(id), meldung: (x) => L.meldung.push(x) },
  }, fake, BS.menueAnschluss(() => menue));
  kern = BS.erzeuge(env);
  if (o.an !== false) kern.schalte(true);
  return { net, menue, kern, L, text, transport, timer, zeit: (ms) => { t += ms; } };
}
const sprechen = async (k) => { k.tasteRunter(); await tick(); return k.tasteHoch(); };

// unabhängige Erwartung aus dem Kanon (nicht über BotMenue-Funktionen): Schlüssel, Wert-ID, ganze Sprechform
const ph = (v) => /^\{(\w+)\}$/.exec(String(v));
function erwartung(e, id) {
  const args = e.args || {}, namen = Object.keys(args);
  const fest = namen.filter((a) => !ph(args[a])), platz = namen.filter((a) => ph(args[a]));
  const key = fest.length ? e.befehl + ':' + fest[0] + '=' + args[fest[0]] : platz.length ? e.befehl + ':' + platz[0] : e.befehl;
  const zusatz = BM.MENUE_ZUSATZ.find((z) => z.befehl === e.befehl && key === z.befehl + ':ziel=marke');   // die Tafel nennt nav.sprung „Sprung (gewähltes Ziel)“ (Zusatz-Eintrag überschreibt die Kanon-Zeile)
  const sagt = platz.length ? e.anzeige.replace('{' + ph(args[platz[0]])[1] + '}', e.werte[ph(args[platz[0]])[1]][id].wort) : e.anzeige;   // die Sprechform des Kanons (was der Captain sagt)
  return { key, wert: platz.length ? String(id) : null, sprech: zusatz ? zusatz.anzeige : sagt, sagt };
}
const sprechbar = [];   // alle Kanon-Einträge mit jedem Wert, die ohne offene Rückfrage sprechbar sind (Ja/Nein = nurRueckfrage: eigener Abschnitt g)
for (const e of KANON.befehle) {
  if (e.nurRueckfrage) continue;
  const p = Object.keys(e.args || {}).map((a) => ph(e.args[a])).find((x) => x);
  for (const id of p ? Object.keys(e.werte[p[1]]) : [null]) sprechbar.push({ e, id });
}

(async () => {
  section('a) transportNet: Net.send, Net.on, Filter, getrennte Verbindung');
  {
    const N = fakeNet(), T = BS.transportNet(N);
    ok(T.netz === true && T.stub === undefined, 'netz: true (die Sprache zeigt die Antworten), kein Stub');
    const msg = { t: 'bot.befehl', an: 'ops', befehl: 'ops.scan', quelle: 'text' };
    ok(T.send(msg) === true && eq(N.gesendet, [msg]) && T.offen() === true, 'send geht an Net.send, Ergebnis true');
    const Nu = fakeNet(); Nu.send = () => undefined;   // Net.send ohne Rückgabewert, Verbindung offen
    ok(BS.transportNet(Nu).send(msg) === true, 'Net.send ohne Rückgabewert und offene Verbindung: true');
    const N2 = fakeNet({ offen: false }), T2 = BS.transportNet(N2);
    ok(T2.send(msg) === false && N2.sendAufrufe === 0 && T2.offen() === false, 'Verbindung getrennt (isOpen false): send false, Net.send gar nicht gerufen (keine falsche Erfolgsmeldung)');
    const N3 = fakeNet(); N3.send = () => false;
    ok(BS.transportNet(N3).send(msg) === false, 'Net.send liefert false: send false');
    ok(BS.transportNet(fakeNet({ wirft: true })).send(msg) === false, 'Net.send wirft: send false, keine Ausnahme');
    const N4 = fakeNet(); delete N4.isOpen; N4.send = () => false;
    ok(BS.transportNet(N4).send(msg) === false, 'ohne isOpen zählt das Ergebnis von Net.send');
    const N5 = fakeNet(), T5 = BS.transportNet(N5), got = [];
    const weg = T5.onMessage((m) => got.push(m));
    N5.ein({ t: 'snapshot' }); N5.ein(null); N5.ein({ t: 'event', kind: 'x' }); N5.ein({ t: 'bot.befehl' });
    ok(got.length === 0, 'Filter: nur bot.antwort kommt durch (Snapshot, Ereignis, null, bot.befehl nicht)');
    N5.ein(antwort('ops.scan')); ok(got.length === 1 && got[0].befehl === 'ops.scan', 'bot.antwort kommt durch');
    weg(); N5.ein(antwort('ops.scan')); ok(got.length === 1 && N5.zuhoerer.length === 0, 'abmelden meldet bei Net ab');
    T5.onMessage(() => {}); const vorher = [N5.zuhoerer.length, N5.sendAufrufe, N5.isOpen()];
    T5.schliessen(); ok(eq([N5.zuhoerer.length, N5.sendAufrufe, N5.isOpen()], vorher), 'schliessen() lässt Net unberührt (Verbindung und Zuhörer bleiben)');
    ok(typeof BS.transportNet({}).onMessage(() => {}) === 'function', 'Net ohne on: abmelden ist eine leere Funktion');
  }

  section('b) Sprach- und Textbefehl: Quittung und „gilt“ im Menü');
  {
    const B = bauen();
    ok(await B.kern.sendeText('Schilde Steuerbord') === true, 'Textzeile: gesendet');
    ok(B.net.gesendet.length === 1 && B.net.gesendet[0].t === 'bot.befehl' && B.net.gesendet[0].quelle === 'text' && B.net.gesendet[0].befehl === 'tech.schild' && B.net.gesendet[0].args.sektor === 'stb', 'bot.befehl quelle text, tech.schild stb');
    ok(B.menue.lies().ausstehend === 1 && B.menue.crew()[0].quittung === 'gesendet', 'Eintrag angelegt, Quittung „gesendet“ vor der Antwort');
    B.net.ein(antwort('tech.schild', 'ok', { botId: 'b2' }));
    ok(B.menue.crew()[0].quittung === 'aye', 'Antwort ok: Quittung „aye“');
    ok(eq(B.menue.giltVon('technik'), { key: 'tech.schild:sektor', wert: 'stb', sprech: 'Schilde Steuerbord' }), '„gilt“ Technik: Schilde Steuerbord');
    B.text.v = 'Schub halbe Kraft';
    ok(await sprechen(B.kern) === true && B.net.gesendet[1].quelle === 'sprache' && B.net.gesendet[1].befehl === 'nav.schub' && B.net.gesendet[1].args.stufe === 'halb', 'Sprechtaste: bot.befehl quelle sprache, nav.schub halb');
    B.net.ein(antwort('nav.schub', 'ok'));
    ok(B.menue.giltVon('navigation').key === 'nav.schub:stufe' && B.menue.giltVon('navigation').wert === 'halb', '„gilt“ Navigation: nav.schub halb');
    B.text.v = 'Alle Maschinen stopp'; await sprechen(B.kern); B.net.ein(antwort('nav.stopp', 'ok'));
    ok(eq(B.menue.giltVon('navigation'), { key: 'nav.stopp', wert: null, sprech: 'Alle Maschinen stopp' }), 'Befehl ohne Argument: „gilt“ ohne Wert');
    await B.kern.sendeText('Feuer frei Bugwaffen'); B.net.ein(antwort('ops.feuer_frei', 'ok', { botId: 'b1' }));
    ok(eq(B.menue.giltVon('ops'), { key: 'ops.feuer_frei:waffen', wert: 'bug', sprech: 'Feuer frei Bugwaffen' }), 'Feuer frei Bugwaffen: Schlüssel mit Argument, Wert bug');
    await B.kern.sendeText('Feuer frei'); B.net.ein(antwort('ops.feuer_frei', 'ok', { botId: 'b1' }));
    ok(eq(B.menue.giltVon('ops'), { key: 'ops.feuer_frei', wert: null, sprech: 'Feuer frei' }), 'Feuer frei ohne Waffen: der Eintrag ohne Argument');
    await B.kern.sendeText('Mehr Energie auf Schilde'); B.net.ein(antwort('tech.energie', 'ok', { botId: 'b2' }));
    ok(eq(B.menue.giltVon('technik'), { key: 'tech.energie:delta=1', wert: 'shields', sprech: 'Mehr Energie auf Schilde' }), 'tech.energie: delta=1 im Schlüssel, Wert = System');
    await B.kern.sendeText('Abstand halten 500 Meter'); B.net.ein(antwort('nav.abstand', 'ok'));
    ok(B.menue.giltVon('navigation').key === 'nav.abstand' && B.menue.giltVon('navigation').wert === null, 'nav.abstand mit meter: Eintrag ohne Argument (meter ist kein Menüwert)');
    // Ablehnung: Quittung „nein“, „gilt“ bleibt
    const vor = B.menue.giltVon('ops');
    await B.kern.sendeText('Scannen'); B.net.ein(antwort('ops.scan', 'abgelehnt', { botId: 'b1', textId: 'ops.scan.abgelehnt.nicht_jetzt', text: 'Geht jetzt nicht.' }));
    ok(B.menue.crew()[0].quittung === 'nein' && B.menue.giltVon('ops') === vor, 'Ablehnung: Quittung „nein“, „gilt“ unverändert');
  }

  section('b2) Tabelle: jede Sprechform des Kanons -> Matcher -> bot.befehl -> „gilt“ (Schlüssel, Wert, Sprechform)');
  {
    const B = bauen();
    let falsch = 0, stumm = 0;
    for (const { e, id } of sprechbar) {
      const x = erwartung(e, id);
      B.net.gesendet.length = 0;
      await B.kern.sendeText(x.sagt);
      const m = B.net.gesendet[0];
      if (!m) { stumm++; console.log('  FEHLER kein Befehl für „' + x.sagt + '“'); continue; }
      B.net.ein(antwort(m.befehl, 'ok', { botId: 'b0' }));
      const rolle = e.an, g = rolle === 'alle' ? null : B.menue.giltVon(rolle);
      const richtig = m.befehl === e.befehl && m.quelle === 'text' && (rolle === 'alle' || /^bot\./.test(e.befehl) ? true : !!g && g.key === x.key && g.wert === x.wert && g.sprech === x.sprech);
      if (!richtig) { falsch++; console.log('  FEHLER „' + x.sprech + '“ -> ' + JSON.stringify(m) + ' gilt ' + JSON.stringify(g) + ' erwartet ' + JSON.stringify(x)); }
    }
    ok(sprechbar.length >= 70 && stumm === 0 && falsch === 0, 'alle ' + sprechbar.length + ' Sprechformen des Kanons: richtiger Befehl, „gilt“ mit Schlüssel, Wert und Sprechform (' + falsch + ' falsch, ' + stumm + ' ohne Befehl)');
    ok(sprechbar.filter((s) => s.e.befehl === 'tech.reparieren').length >= 20 && sprechbar.filter((s) => s.e.befehl === 'nav.schub').length === 5, 'die Tabelle enthält alle Werte (tech.reparieren >= 20, nav.schub 5)');
    // direkt: jeder Wert des Kanons als bot.befehl der Sprache (unabhängig vom Matcher)
    const M2 = BM.erzeuge({ kanon: KANON, tokens: TK, senden: () => true }); M2.synchron([bot('navigation'), bot('ops'), bot('technik'), bot('bord')], 'play');
    let direkt = 0;
    for (const { e, id } of sprechbar) {
      const args = {}; for (const a of Object.keys(e.args || {})) args[a] = ph(e.args[a]) ? id : e.args[a];
      const x = erwartung(e, id), v = M2.sprachBefehl({ t: 'bot.befehl', an: e.an, befehl: e.befehl, args, quelle: 'sprache' });
      if (v && v.gilt && v.gilt.key === x.key && v.gilt.wert === x.wert && v.gilt.sprech === x.sprech) direkt++;
      else console.log('  FEHLER direkt ' + JSON.stringify({ e: e.befehl, args }) + ' -> ' + JSON.stringify(v && v.gilt));
    }
    ok(direkt === sprechbar.length, 'ohne Matcher: jedes Argument des Kanons (' + direkt + ' von ' + sprechbar.length + ') wird auf den Menüwert abgebildet');
  }

  section('c) nicht abbildbar, unbekannt, Sendefehler, Adressat');
  {
    const B = bauen();
    await B.kern.sendeText('Schilde Steuerbord'); B.net.ein(antwort('tech.schild', 'ok', { botId: 'b2' }));
    ok(B.menue.giltVon('technik') !== null, 'Ausgangslage: „gilt“ Technik gesetzt');
    const v = B.menue.sprachBefehl({ t: 'bot.befehl', an: 'technik', befehl: 'tech.schild', args: { sektor: 'oben' }, quelle: 'sprache' });
    ok(v && v.gilt === null, 'Wert nicht im Menü (sektor oben): Eintrag ohne „gilt“');
    B.net.ein(antwort('tech.schild', 'ok', { botId: 'b2' }));
    ok(B.menue.giltVon('technik') === null && !('technik' in B.menue.lies().gilt), 'ok ohne abbildbaren Wert: kein falsches „gilt“ (auch kein leerer Eintrag), die alte Absicht fällt weg');
    const w = B.menue.sprachBefehl({ t: 'bot.befehl', an: 'technik', befehl: 'tech.schild', args: { sektor: 'bug', fremd: 1 }, quelle: 'sprache' });
    ok(w && w.gilt === null, 'fremdes Argument: nicht abbildbar, kein „gilt“');
    const z0 = B.menue.lies().ausstehend;
    ok(B.menue.sprachBefehl({ t: 'bot.befehl', an: 'ops', befehl: 'gibt.es.nicht', quelle: 'sprache' }) === null && B.menue.sprachBefehl(null) === null && B.menue.sprachBefehl({ t: 'x', befehl: 'ops.scan' }) === null && B.menue.lies().ausstehend === z0, 'unbekannter Befehl, null, falscher Typ: kein Eintrag');
    // Sendefehler: Eintrag zurück
    const K = bauen({ net: fakeNet({ offen: false }) });
    ok(await K.kern.sendeText('Schilde Steuerbord') === false && K.L.meldung.includes(BS.TEXT.keinBotServer), 'Verbindung zu: „Kein Bot-Server verbunden.“');
    ok(K.menue.lies().ausstehend === 0 && K.menue.crew()[0].quittung === null, 'kein Eintrag, keine Quittung nach Sendefehler');
    const K2 = bauen(); K2.net.send = () => false;
    await K2.kern.sendeText('Schilde Steuerbord'); ok(K2.menue.lies().ausstehend === 0 && K2.menue.crew()[0].quittung === null, 'Net.send false: Eintrag und Quittung zurückgenommen');
    // Adressat botId, Rolle, alle
    const A = bauen();
    const b = A.menue.sprachBefehl({ t: 'bot.befehl', an: 'b1', befehl: 'ops.feuer_frei', args: {}, quelle: 'sprache' });
    ok(b.an === 'ops' && b.erwartet === 1, 'an botId: die Rolle des Befehls, eine Antwort erwartet');
    A.menue.antwort(antwort('ops.feuer_frei', 'ok', { botId: 'b1' }));
    ok(!!A.menue.giltVon('ops') && A.menue.giltVon('ops').key === 'ops.feuer_frei' && A.menue.giltVon('b1') === null && A.menue.crew()[0].quittung === 'aye', '„gilt“ unter der Rolle, nicht unter der botId');
    const al = A.menue.sprachBefehl({ t: 'bot.befehl', an: 'alle', befehl: 'bot.status', args: {}, quelle: 'text' });
    ok(al.erwartet === A.menue.botsZahl() && al.erwartet === 4, 'an alle: so viele Antworten wie Bots');
    A.menue.antwort(antwort('bot.status', 'ok', { botId: 'b0' })); ok(A.menue.crew()[0].quittung !== 'aye', 'an alle: nach der ersten von vier Antworten noch kein „aye“');
    for (const i of [1, 2, 3]) A.menue.antwort(antwort('bot.status', 'ok', { botId: 'b' + i }));
    ok(A.menue.crew()[0].quittung === 'aye', 'an alle: nach der letzten „aye“');
    const ro = A.menue.sprachBefehl({ t: 'bot.befehl', an: 'ops', befehl: 'bot.status', args: {}, quelle: 'text' });
    ok(ro.an === 'ops' && ro.erwartet === 1, 'bot.status an eine Rolle: eine Antwort');
  }

  section('d) Sprache aus: nichts angelegt, kein Net, keine Nachladung');
  {
    const B = bauen({ an: false });
    ok(B.net.onAufrufe === 1 && B.net.zuhoerer.length === 1, 'aus: kein Zuhörer der Sprache an Net (nur der des Menüs)');
    ok(await B.kern.sendeText('Schilde Steuerbord') === false && B.net.sendAufrufe === 0 && B.menue.lies().ausstehend === 0, 'aus: Textzeile sendet nichts, kein Eintrag im Menü');
    ok(await sprechen(B.kern) === false && B.net.sendAufrufe === 0, 'aus: Sprechtaste tut nichts');
    B.net.ein(antwort('tech.schild')); ok(B.L.sprUntertitel.length === 0 && B.L.clips.length === 0, 'aus: Antworten zeigt die Sprache nicht');
    B.kern.schalte(true); ok(B.net.zuhoerer.length === 2, 'an: genau ein Zuhörer der Sprache dazu'); B.kern.schalte(false); ok(B.net.zuhoerer.length === 1, 'wieder aus: abgemeldet');
    const O = bauen({ an: false }); O.net.ein(antwort('ops.scan', 'ok'));
    ok(O.menue.lies().ausstehend === 0 && O.menue.giltVon('ops') === null, 'Antwort ohne Eintrag (Menschenpartie ohne Sprache): kein „gilt“ aus dem Nichts');
    const q = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'bot-sprache.js'), 'utf8').replace(/\r\n/g, '\n');
    const kernText = q.slice(q.indexOf('function erzeuge(env)'), q.indexOf('// ====='));
    ok(!/\bNet\b|fetch|\/api\/stt/.test(kernText.replace(/\/\/.*$/gm, '')), 'Kern greift nie selbst auf Net, fetch oder /api/stt zu (nur über den Transport)');
    const pb = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'pult-befehl.js'), 'utf8');
    ok(!/BotSprache\.starte|sprachBefehl/.test(pb), 'pult-befehl.js startet die Sprache nie und legt keine Sprach-Einträge an');
  }

  section('d2) starte() im (Fake-)Fenster: Net, ?botmock= Vorrang, verbotener Mock; e) ein Verarbeiter je Antwort');
  {
    const fensterBauen = (search, o) => {
      o = o || {};
      const net = fakeNet(); const L = { fetch: [], ws: [], titel: [] };
      const elem = () => ({ style: {}, children: [], appendChild() {}, addEventListener() {}, setAttribute() {}, remove() {}, focus() {}, blur() {} });
      const doc = { createElement: elem, body: elem(), activeElement: null, getElementById: () => null, head: elem() };
      class WS { constructor(u) { L.ws.push(u); this.readyState = 0; } send() {} close() {} }
      const hud = { sprech: { aktiv: false, aufnahme: false, verarbeitet: false }, notices: [], sprechAn(b) { this.sprech.aktiv = !!b; }, sprechBereit: () => true, pushNotice() {}, pushCrewFunk(t, wer) { L.titel.push({ t, wer }); return L.titel.length; }, crewFunkHalte() {} };
      const win = {
        location: { search }, document: doc, Net: o.ohneNet ? undefined : net, Hud: hud, WebSocket: WS,
        Shared_BotMatcher: M, addEventListener() {}, removeEventListener() {},
        fetch: (u) => { L.fetch.push(u); const j = /muster/.test(u) ? MUSTER : /kanon/.test(u) ? KANON : /figuren/.test(u) ? require('../content/bots/figuren.json') : null; return Promise.resolve({ ok: !!j, json: () => Promise.resolve(j) }); },
      };
      return { win, net, L, hud };
    };
    // das Menü wie pult-befehl.js: eigener Net.on-Zuhörer, Anzeige nur wenn die Sprache nicht am Spielnetz zeigt
    const menueFuer = (win) => {
      const men = [];
      const m = BM.erzeuge({ kanon: KANON, tokens: TK, uhr: () => 1, senden: (x) => win.Net.send(x) !== false, antwortenAnzeigen: () => !BS.netAntworten(), anzeige: { untertitel: (t) => men.push(t), denied() {}, ton() {} }, befehlTyp: Protocol.C.BOT_BEFEHL });
      m.synchron([bot('navigation'), bot('ops'), bot('technik')], 'play'); win.PultBefehl = { menue: m };
      win.Net.on((x) => { if (x && x.t === 'bot.antwort') m.antwort(x); });
      return { m, men };
    };
    // 1) am Spielnetz
    let F = fensterBauen('?botsprache=1'); let { m, men } = menueFuer(F.win);
    const k = await BS.starte(F.win);
    ok(BS.laeuft() && BS.netAntworten() === true && F.L.ws.length === 0, 'starte am Net: Net-Transport (netz: true), kein WebSocket');
    ok(F.net.zuhoerer.length === 2, 'Net hat genau zwei Zuhörer: das Menü (Zustand) und die Sprache (Anzeige)');
    ok(F.hud.sprech.aktiv === true, 'Sprechspalte an');
    await k.sendeText('Schilde Heck');
    ok(F.net.gesendet.length === 1 && F.net.gesendet[0].quelle === 'text' && F.net.gesendet[0].args.sektor === 'heck' && m.lies().ausstehend === 1, 'Textzeile über starte(): bot.befehl am Net, Eintrag im Menü (PultBefehl.menue)');
    F.net.ein(antwort('tech.schild', 'ok', { botId: 'b2', text: 'Aye, Schilde umgelegt.' }));
    ok(eq(F.L.titel.map((x) => x.t), ['Aye, Schilde umgelegt.']) && men.length === 0, 'e) genau EIN Untertitel je Antwort: die Sprache (HUD), das Menü bleibt still');
    ok(m.crew()[0].quittung === 'aye' && m.giltVon('technik').wert === 'heck' && m.giltVon('technik').sprech === 'Schilde Heck', 'das Menü führt Quittung und „gilt“ für den Sprachbefehl');
    F.net.ein(antwort('nav.stopp', 'ok', { botId: 'b0', text: 'Maschinen stehen.' }));
    ok(F.L.titel.length === 2 && men.length === 0, 'Antwort auf einen Menü-/Tastenbefehl bei Sprache an: ein Untertitel, von der Sprache');
    BS.stoppe();
    ok(!BS.laeuft() && BS.netAntworten() === false && F.net.zuhoerer.length === 1, 'stoppe: die Sprache meldet sich ab, das Menü bleibt an Net');
    F.net.ein(antwort('nav.stopp', 'ok', { botId: 'b0', text: 'Maschinen stehen.' }));
    ok(F.L.titel.length === 2 && men.length === 1, 'Sprache aus: das Menü zeigt die Antwort (wie vorher), die Sprache nicht');
    // 2) ?botmock= hat Vorrang
    F = fensterBauen('?botmock=ws://localhost:8710'); menueFuer(F.win);
    await BS.starte(F.win);
    ok(F.L.ws.length === 1 && F.L.ws[0] === 'ws://localhost:8710' && BS.netAntworten() === false && F.net.zuhoerer.length === 1, '?botmock=: WebSocket zum Mock, KEIN Net-Transport (nur das Menü hört an Net)');
    BS.stoppe();
    // 3) verbotener Mock: nie still die echte Verbindung
    F = fensterBauen('?botmock=ws://fremd.example:8710'); menueFuer(F.win);
    const k3 = await BS.starte(F.win);
    ok(F.L.ws.length === 0 && BS.netAntworten() === false, 'verbotener Mock: kein WebSocket, kein Net-Transport');
    await k3.sendeText('Schilde Heck'); ok(F.net.gesendet.length === 0, 'verbotener Mock: Befehle gehen nicht an den Spielserver');
    BS.stoppe();
    // 4) kein Net im Fenster
    F = fensterBauen('?botsprache=1', { ohneNet: true });
    const k4 = await BS.starte(F.win);
    ok(BS.laeuft() && BS.netAntworten() === false && (await k4.sendeText('Schilde Heck')) === false, 'ohne Net im Fenster: Stub, „Kein Bot-Server verbunden“');
    BS.stoppe();
    ok(!BS.laeuft() && F.L.fetch.every((u) => /^\/content\/bots\//.test(u)) && !F.L.fetch.some((u) => /stt/.test(u)), 'kein Request an /api/stt (nur der Matcher holt Kanon und Muster)');
  }

  section('e) letzterBot aus Antworten des Servers (Menü-/Tastenbefehle), Stimme von bot.unklar');
  {
    const B = bauen();
    B.net.ein(antwort('nav.stopp', 'ok', { botId: 'b2' }));   // vom Menü oder einer Taste ausgelöst: die Sprache hört mit
    ok(B.L.sprUntertitel.length === 1 && B.L.sprUntertitel[0].info.botId === 'b2', 'Antwort ohne Sprachbefehl: Untertitel der Sprache');
    B.text.v = 'Quatsch mit Sosse'; await sprechen(B.kern);
    ok(B.L.clips.length === 2 && /\/b2\/bot\.unklar/.test(B.L.clips[1][0]), 'bot.unklar mit der Stimme des zuletzt antwortenden Bots (b2): ' + (B.L.clips[1] && B.L.clips[1][0]));
    const C = bauen(); C.text.v = 'Quatsch mit Sosse'; await sprechen(C.kern);
    ok(/\/b0\/bot\.unklar/.test(C.L.clips[0][0]), 'ohne Antwort und ohne Anrede: Stimme b0');
    await C.kern.sendeText('Schilde Steuerbord'); C.net.ein(antwort('tech.schild', 'ok', { botId: 'b1' }));
    await C.kern.sendeText('Quatsch mit Sosse'); ok(/\/b1\/bot\.unklar/.test(C.L.clips[C.L.clips.length - 1][0]), 'nach einer Antwort von b1: Stimme b1');
  }

  section('f) mehrere offene Befehle: FIFO-Zuordnung, „gilt“ nie falsch, toter Eintrag, bot.status an eine botId');
  {
    const crew4 = () => ['navigation', 'ops', 'technik', 'bord'].map((r, i) => ({ id: 'b' + i, bot: 1, rolle: r, connected: true }));
    const schub = (B, stufe) => B.menue.sprachBefehl({ t: 'bot.befehl', an: 'navigation', befehl: 'nav.schub', args: { stufe }, quelle: 'sprache' });
    const gw = (B) => { const g = B.menue.giltVon('navigation'); return g ? g.wert : null; };
    const kombi = (a1, a2) => { const B = bauen({ crew: crew4() }); const p1 = schub(B, 'voll'), p2 = schub(B, 'halb'); B.menue.antwort(antwort('nav.schub', a1)); B.menue.antwort(antwort('nav.schub', a2)); return { B, p1, p2 }; };
    // Antworten in Eingangsreihenfolge: die erste gehört zum ÄLTESTEN Eintrag (Server antwortet je Verbindung synchron)
    let r = kombi('ok', 'abgelehnt');
    ok(r.p1.ok === 1 && r.p1.nein === 0 && r.p2.ok === 0 && r.p2.nein === 1, 'FIFO: ok gehört zu „voll“ (älteste), abgelehnt zu „halb“ (Zähler ' + [r.p1.ok, r.p1.nein, r.p2.ok, r.p2.nein] + ')');
    ok(gw(r.B) !== 'halb' && r.B.menue.crew()[0].text === 'NAVIGATION abgelehnt', 'ok(voll), abgelehnt(halb): nie „halb“ als „gilt“ (' + gw(r.B) + '), Quittung nein');
    ok(gw(r.B) === null, 'zwei offene beim ersten ok: lieber kein „gilt“ (Stand ' + gw(r.B) + ')');
    r = kombi('abgelehnt', 'ok');
    ok(r.p1.nein === 1 && r.p2.ok === 1 && gw(r.B) === 'halb' && r.B.menue.crew()[0].text === 'NAVIGATION aye', 'abgelehnt(voll), ok(halb): „gilt“ halb (einziger offener Eintrag bei der Antwort), Quittung aye');
    r = kombi('ok', 'ok');
    ok(r.p1.ok === 1 && r.p2.ok === 1 && gw(r.B) === 'halb', 'ok, ok: erstes ohne „gilt“ (zwei offene), zweites setzt halb (zuletzt gesendet, stimmt)');
    r = kombi('abgelehnt', 'abgelehnt');
    ok(gw(r.B) === null && r.p1.nein === 1 && r.p2.nein === 1, 'abgelehnt, abgelehnt: kein „gilt“');
    // altes „gilt“ voll, dann zwei offene Befehle (halb, stopp wäre anderer Befehl): ein Treffer mit zwei offenen löscht das alte „gilt“ statt ein falsches zu setzen
    const V = bauen({ crew: crew4() }); schub(V, 'voll'); V.menue.antwort(antwort('nav.schub', 'ok')); ok(gw(V) === 'voll', 'Einzelbefehl (Normalfall): „gilt“ voll');
    schub(V, 'halb'); schub(V, 'dreiviertel'); V.menue.antwort(antwort('nav.schub', 'ok'));
    ok(gw(V) === null, 'zwei offene mit altem „gilt“: das alte „gilt“ fällt weg, kein falsches (' + gw(V) + ')');
    // Befehle mit anderem Namen stören die Zählung nicht
    const W = bauen({ crew: crew4() }); schub(W, 'voll'); W.menue.sprachBefehl({ t: 'bot.befehl', an: 'ops', befehl: 'ops.feuer_frei', args: {}, quelle: 'sprache' });
    W.menue.antwort(antwort('nav.schub', 'ok')); ok(gw(W) === 'voll', 'offener Befehl eines anderen Namens: „gilt“ wird gesetzt');
    // toter Eintrag (keine Antwort, z. B. Rate-Limit still): fängt keine spätere Antwort als „gilt“
    const T = bauen({ crew: crew4() }); const tot = schub(T, 'voll'); T.zeit(1000); const neu = schub(T, 'halb');
    T.menue.antwort(antwort('nav.schub', 'ok'));
    ok(gw(T) === null && tot.ok === 1 && neu.ok === 0, 'toter Eintrag noch nicht verfallen: Antwort geht an den älteren, „gilt“ bleibt leer (Genau-ein-offener-Regel)');
    const T2 = bauen({ crew: crew4() }); const tot2 = schub(T2, 'voll'); T2.zeit(13000); const neu2 = schub(T2, 'halb');
    T2.menue.antwort(antwort('nav.schub', 'ok'));
    ok(gw(T2) === 'halb' && T2.menue.lies().ausstehend === 1 && tot2.ok === 0 && neu2.ok === 1, 'toter Eintrag verfallen (12 s): die Antwort gehört zum neuen Befehl, „gilt“ halb');
    // bot.status an eine botId
    const S = bauen({ crew: crew4() });
    const b0 = S.menue.sprachBefehl({ t: 'bot.befehl', an: 'b1', befehl: 'bot.status', args: {}, quelle: 'text' });
    ok(b0.erwartet === 1 && b0.an === 'alle', 'bot.status an botId (Rolle unbekannt): eine Antwort erwartet, Quittung wie bisher bei „alle“ (' + b0.an + ', ' + b0.erwartet + ')');
    S.menue.antwort(antwort('bot.status', 'ok', { botId: 'b1' }));
    ok(S.menue.crew()[0].text === 'ALLE aye' && b0.fertig, 'bot.status an botId: nach einer Antwort „aye“ (nicht erst nach vier)');
    S.menue.sprachBefehl({ t: 'bot.befehl', an: 'b1', befehl: 'ops.feuer_frei', args: {}, quelle: 'sprache' }); S.menue.antwort(antwort('ops.feuer_frei', 'ok', { botId: 'b1' }));   // lernt: b1 ist Ops
    const b1 = S.menue.sprachBefehl({ t: 'bot.befehl', an: 'b1', befehl: 'bot.status', args: {}, quelle: 'text' });
    ok(b1.an === 'ops' && b1.erwartet === 1, 'bot.status an botId (Rolle bekannt): Quittung bei der Rolle des Bots (' + b1.an + ')');
    S.menue.antwort(antwort('bot.status', 'ok', { botId: 'b1' })); ok(S.menue.crew()[0].text === 'OPS aye', 'bot.status an b1: „OPS aye“ (' + S.menue.crew()[0].text + ')');
    // Verwerfen stellt die vorige Quittung wieder her
    const Q = bauen({ crew: crew4() }); Q.menue.sprachBefehl({ t: 'bot.befehl', an: 'ops', befehl: 'ops.feuer_frei', args: {}, quelle: 'sprache' }); Q.menue.antwort(antwort('ops.feuer_frei', 'ok'));
    ok(Q.menue.crew()[0].text === 'OPS aye', 'Vorstand: „OPS aye“');
    const q2 = schub(Q, 'voll'); ok(Q.menue.crew()[0].text.indexOf('NAVIGATION') === 0, 'neuer Eintrag überschreibt die Quittung');
    ok(Q.menue.sprachBefehlVerworfen(q2) && Q.menue.crew()[0].text === 'OPS aye', 'verworfen: vorige Quittung „OPS aye“ wieder da, nicht leer');
    const q3 = schub(Q, 'halb'); schub(Q, 'voll'); Q.menue.sprachBefehlVerworfen(q3); ok(Q.menue.crew()[0].text.indexOf('NAVIGATION') === 0, 'verworfen, aber jüngere Quittung eines anderen Eintrags: bleibt');
  }

  section('g) BOT-06 B: Rückfrage des Servers (Sprung)');
  {
    const SPRUNG = { ziel: 'marke' };
    const frage = (extra) => antwort('nav.sprung', 'rueckfrage', Object.assign({ textId: 'nav.sprung.rueckfrage', text: 'Sprung nach Mars, bestätigen?' }, extra));
    const letzte = (B) => B.net.gesendet[B.net.gesendet.length - 1];
    const offen = async (B) => { await B.kern.sendeText('Livia, Sprung'); B.net.ein(frage()); };
    const B = bauen({ fakeTimer: true });
    // 1. Livia, Sprung -> nav.sprung gesendet; Menü legt den Eintrag an
    ok(await B.kern.sendeText('Livia, Sprung') === true && eq(letzte(B), { t: 'bot.befehl', an: 'b0', befehl: 'nav.sprung', quelle: 'text', args: SPRUNG }), '„Livia, Sprung“ sendet nav.sprung (ziel marke) an b0, quelle text');
    ok(B.menue.lies().ausstehend === 1 && B.kern.rueckfrage() === null, 'vor der Antwort: Eintrag im Menü, noch keine Rückfrage');
    // 2. Antwort rueckfrage -> Zustand offen, Untertitel mit Hinweis, keine Ablehnung, kein „gilt“
    const clips0 = B.L.clips.length;
    B.net.ein(frage());
    const r = B.kern.rueckfrage();
    ok(r && r.botId === 'b0' && r.befehl === 'nav.sprung' && r.text === 'Sprung nach Mars, bestätigen?' && r.bis === 100000 + 12000, 'Antwort rueckfrage: Zustand { botId, befehl, text, bis = jetzt + 12 s } offen');
    const u = B.L.sprUntertitel[B.L.sprUntertitel.length - 1];
    ok(u.text === 'Sprung nach Mars, bestätigen? · ja · nein · Shift+J' && u.info.botId === 'b0' && u.info.dauerS === 12, 'Untertitel der Figur: Fragetext + Hinweis „ja · nein · Shift+J“, 12 s');
    ok(B.L.clips.length === clips0, 'die Frage hat keinen Clip');
    ok(B.menue.crew()[0].quittung !== 'nein' && B.menue.giltVon('navigation') === null && B.menue.lies().ausstehend === 1, 'Menü: Rückfrage ist keine Ablehnung und kein „gilt“; der Sprung-Eintrag wartet weiter');
    // 3. „Ja“ -> bot.bestaetigen an die Figur, die gefragt hat; Frage bleibt bis zur Antwort offen
    ok(await B.kern.sendeText('Ja') === true && eq(letzte(B), { t: 'bot.befehl', an: 'b0', befehl: 'bot.bestaetigen', quelle: 'text', args: {} }) && B.kern.rueckfrage() !== null, '„Ja“ sendet bot.bestaetigen (an b0), die Frage bleibt bis zur Antwort');
    ok(B.menue.lies().ausstehend === 1, '„Ja“ legt keinen eigenen Menü-Eintrag an');
    // 4. Erfolg kommt als nav.sprung ok: schließt, trifft den Sprung-Eintrag (gilt, Quittung aye)
    B.net.ein(antwort('nav.sprung', 'ok', { textId: 'nav.sprung.ok', text: 'Sprung eingeleitet' }));
    const g = B.menue.giltVon('navigation');
    ok(B.kern.rueckfrage() === null && B.timer.weg.length >= 1, 'nav.sprung ok: Rückfrage zu, Untertitel der Frage weg');
    ok(g && g.key === 'nav.sprung:ziel=marke' && B.menue.crew()[0].quittung === 'aye' && B.menue.lies().ausstehend === 1 && B.menue.crew()[0].text === 'NAVIGATION aye', 'nav.sprung ok nach Ja: Quittung aye und „gilt“ Sprung wie bei Taste/Menü (Zuordnung an den Sprung-Eintrag)');
    // 5. „Nein“ -> bot.verwerfen; Antwort schließt und räumt den Eintrag
    const N = bauen({ fakeTimer: true }); await offen(N);
    ok(await N.kern.sendeText('Nein') === true && eq(letzte(N), { t: 'bot.befehl', an: 'b0', befehl: 'bot.verwerfen', quelle: 'text', args: {} }), '„Nein“ sendet bot.verwerfen');
    N.net.ein(antwort('bot.verwerfen', 'ok', { textId: 'bot.verwerfen.ok' }));
    ok(N.kern.rueckfrage() === null && N.menue.lies().ausstehend === 0 && N.menue.giltVon('navigation') === null, 'bot.verwerfen ok: zu, Sprung-Eintrag geräumt, kein „gilt“');
    // 6. „Ja“ ohne offene Rückfrage -> nichts gesendet, bot.unklar
    const J = bauen({ fakeTimer: true }); const n0 = J.net.gesendet.length;
    await J.kern.sendeText('Ja'); await tick();
    ok(J.net.gesendet.length === n0 && J.L.sprUntertitel.some((x) => /wiederholen|verstanden/.test(x.text)), '„Ja“ ohne Rückfrage: nichts gesendet, bot.unklar (Untertitel)');
    await J.kern.sendeText('Nein'); ok(J.net.gesendet.length === n0, '„Nein“ ohne Rückfrage: nichts gesendet');
    // 7. Ablauf 12 s: Fake-Uhr UND Timer
    const A = bauen({ fakeTimer: true }); await offen(A);
    A.zeit(11999); ok(A.kern.rueckfrage() !== null, 'nach 11,999 s noch offen');
    A.zeit(2); ok(A.kern.rueckfrage() === null, 'nach 12 s zu (Uhr)');
    const n1 = A.net.gesendet.length; await A.kern.sendeText('Ja'); ok(A.net.gesendet.length === n1, '„Ja“ nach Ablauf: nichts gesendet');
    const A2 = bauen({ fakeTimer: true }); await offen(A2);
    const tm = A2.timer.liste.find((x) => x.ms === 12000 && x.f);
    ok(!!tm, 'Timer über 12 s gesetzt'); tm.f();
    ok(A2.kern.rueckfrage() === null && A2.timer.weg.length === 1, 'Timer lief ab: Frage zu, Untertitel weg');
    // 8. jeder andere erkannte Befehl schließt (Sprache), ohne Option-Rückfall: normale Befehle gehen weiter
    const O = bauen({ fakeTimer: true }); await offen(O);
    ok(await O.kern.sendeText('Alle Maschinen stopp') === true && letzte(O).befehl === 'nav.stopp' && O.kern.rueckfrage() === null && O.menue.lies().ausstehend === 1, 'anderer Befehl (Alle Maschinen stopp) wird normal gesendet und schließt; der Rückfrage-Eintrag fällt weg');
    O.net.ein(frage()); ok(O.kern.rueckfrage() !== null, 'eine neue Frage des Servers öffnet wieder (der Client folgt dem Server)');
    // 9. Tafel/Taste (auch Shift+J) schließen
    const T = bauen({ fakeTimer: true }); await offen(T);
    ok(T.menue.taste('captain.bot.sprung').ok === true && T.kern.rueckfrage() === null && letzte(T).befehl === 'nav.sprung' && letzte(T).quelle === 'taste', 'Shift+J (taste): sendet sofort und schließt die Rückfrage');
    T.net.ein(antwort('nav.sprung', 'ok', { textId: 'nav.sprung.ok' }));
    ok(T.menue.giltVon('navigation') && T.menue.lies().ausstehend === 1, 'Antwort der Taste trifft den Taste-Eintrag, „gilt“ Sprung');
    const T2 = bauen({ fakeTimer: true }); await offen(T2);
    ok(typeof BS.befehlGesendet === 'function' && BS.befehlGesendet({ befehl: 'nav.sprung' }) === false, 'BotSprache.befehlGesendet exportiert (ohne laufende Sprache: false, kein Fehler)');
    // 10. zweiter „Sprung“ ersetzt die Frage
    const Z = bauen({ fakeTimer: true }); await offen(Z);
    await Z.kern.sendeText('Livia, Sprung'); ok(Z.kern.rueckfrage() === null && Z.menue.lies().ausstehend === 1, 'zweiter Sprung: alte Frage zu, nur ein Eintrag');
    Z.net.ein(frage({ text: 'Schnellsprung nach Venus, 3 Sprünge, bestätigen?' }));
    ok(Z.kern.rueckfrage().text === 'Schnellsprung nach Venus, 3 Sprünge, bestätigen?', 'neue Frage offen mit neuem Text');
    // 11. bot.bestaetigen abgelehnt (veraltet / keine_rueckfrage): schließt, räumt, kein „gilt“
    const V = bauen({ fakeTimer: true }); await offen(V); await V.kern.sendeText('Ja');
    V.net.ein(antwort('bot.bestaetigen', 'abgelehnt', { textId: 'bot.bestaetigen.abgelehnt.veraltet' }));
    ok(V.kern.rueckfrage() === null && V.menue.lies().ausstehend === 0 && V.menue.giltVon('navigation') === null, 'bot.bestaetigen abgelehnt: zu, Eintrag geräumt, kein „gilt“');
    // 12. Ausschalten schließt; Sprung abgelehnt (kein_ziel) öffnet nichts
    const X = bauen({ fakeTimer: true }); await offen(X); X.kern.schalte(false); ok(X.kern.rueckfrage() === null, 'Sprache aus: Rückfrage zu');
    const K = bauen({ fakeTimer: true }); await K.kern.sendeText('Livia, Sprung'); K.net.ein(antwort('nav.sprung', 'abgelehnt', { textId: 'nav.sprung.abgelehnt.kein_ziel' }));
    ok(K.kern.rueckfrage() === null && K.menue.crew()[0].quittung === 'nein', 'kein_ziel: keine Rückfrage, Quittung abgelehnt');
    // 13. Matcher-Aufruf: Option nur bei offener Rückfrage
    const calls = []; const spy = { match: (t, o) => { calls.push(o); return M.match(t, o); }, figurAnrede: M.figurAnrede };
    const P2 = (() => { const net = fakeNet(); const k = BS.erzeuge({ transport: BS.transportNet(net), matcher: () => spy, stt: () => Promise.resolve(''), mikrofon: {}, audio: { spiele: () => Promise.resolve(null), stumm() {}, stopp() {} }, anzeige: { aufnahme() {}, untertitel: () => 1, meldung() {} } }); k.schalte(true); return { net, k }; })();
    await P2.k.sendeText('Schilde Steuerbord'); P2.net.ein(frage()); await P2.k.sendeText('Ja');
    ok(calls.length === 2 && calls[0] === undefined && calls[1] && calls[1].rueckfrage === true, 'Matcher: ohne Rückfrage match(text) ohne Option, mit offener Rückfrage { rueckfrage: true }');
  }
  {
    // 14. Ja/Nein an eine andere Figur als die fragende ("Titus, ja"): unklar, nichts gesendet, Frage bleibt offen; Adresse der fragenden Figur oder keine Adresse: an sie
    const offen = async (B) => { await B.kern.sendeText('Livia, Sprung'); B.net.ein(antwort('nav.sprung', 'rueckfrage', { textId: 'nav.sprung.rueckfrage', text: 'Sprung nach Mars, bestätigen?' })); };
    const letzte = (B) => B.net.gesendet[B.net.gesendet.length - 1];
    const F = bauen({ fakeTimer: true }); await offen(F);
    const n0 = F.net.gesendet.length;
    const r1 = await F.kern.sendeText('Titus, ja'); const r2 = await F.kern.sendeText('Ja, Titus'); const r3 = await F.kern.sendeText('Titus, nein');
    ok(F.net.gesendet.length === n0 && F.kern.rueckfrage() !== null && r1 !== true && r2 !== true && r3 !== true, '„Titus, ja“ / „Ja, Titus“ / „Titus, nein“ bei Frage von b0: nichts gesendet (unklar), Frage bleibt offen');
    ok(await F.kern.sendeText('Livia, ja') === true && eq(letzte(F), { t: 'bot.befehl', an: 'b0', befehl: 'bot.bestaetigen', quelle: 'text', args: {} }), '„Livia, ja“: an die fragende Figur b0');
    const G = bauen({ fakeTimer: true }); await offen(G);
    ok(await G.kern.sendeText('Navigation, ja') === true && letzte(G).an === 'b0' && letzte(G).befehl === 'bot.bestaetigen', '„Navigation, ja“ (Rolle der Figur): an b0');
    const H = bauen({ fakeTimer: true }); await offen(H);
    ok(await H.kern.sendeText('Nein') === true && letzte(H).an === 'b0' && letzte(H).befehl === 'bot.verwerfen', '„Nein“ ohne Adresse: an b0');
  }

  section('h) BOT-06 C2: Kurs auf Boje (Sprungbojen der Szene als Namen an den Matcher)');
  {
    let liste = [{ wert: 'boje:0206-0306', namen: ['Splittergürtel'] }, { wert: 'boje:0205-0206', namen: ['Boje B-7'] }];
    const B = bauen({ bojen: () => liste });
    const letzte = () => B.net.gesendet[B.net.gesendet.length - 1];
    ok(await B.kern.sendeText('Livia, Kurs auf Boje Splittergürtel') === true && eq(letzte(), { t: 'bot.befehl', an: 'b0', befehl: 'nav.kurs', quelle: 'text', args: { ziel: 'boje:0206-0306' } }), '„Kurs auf Boje Splittergürtel“ sendet nav.kurs ziel boje:0206-0306 an b0');
    B.net.ein(antwort('nav.kurs', 'ok'));
    ok(B.menue.crew()[0].quittung === 'aye' && B.menue.giltVon('navigation') === null, 'Antwort ok: Quittung aye, kein „gilt“ (die dynamische Boje steht nicht in der Tafel: lieber nichts als falsch)');
    ok(await B.kern.sendeText('Kurs auf Boje B sieben') === true && letzte().args.ziel === 'boje:0205-0206', '„Kurs auf Boje B sieben“ -> boje:0205-0206');
    B.net.ein(antwort('nav.kurs', 'ok'));
    liste = [];
    const n1 = B.net.gesendet.length;
    ok(await B.kern.sendeText('Kurs auf Boje Splittergürtel') === false && B.net.gesendet.length === n1, 'Die Liste wird je Aufruf gelesen: ohne bekannte Boje wird nichts gesendet (unklar)');
    ok(await B.kern.sendeText('Kurs auf die nächste Boje') === true && eq(letzte().args, { ziel: 'boje:naechste' }), '„Kurs auf die nächste Boje“ braucht keine Namen');
    B.net.ein(antwort('nav.kurs', 'ok'));
    const gl = B.menue.giltVon('navigation');
    ok(gl && gl.key === 'nav.kurs:ziel' && gl.wert === 'boje:naechste', 'nächste Boje: „gilt“ mit Schlüssel nav.kurs:ziel und Wert boje:naechste (Tafelfeld A)');
    const C = bauen({});
    const n2 = C.net.gesendet.length;
    ok(await C.kern.sendeText('Kurs auf Boje Splittergürtel') === false && C.net.gesendet.length === n2, 'ohne env.bojen: keine Namensform (unklar)');
    const win = (st, sm) => ({ Client: { state: st }, StarMap: sm });
    const jp = [{ k: '0206-0306', n: '0306' }, { k: '0206-0307', n: '0307' }, { k: '0206-0207', n: '0207' }, { k: 'kaputt', n: '0100' }, null];
    const sm = { bojeZielName: (st, b) => ({ '0206-0306': 'Splittergürtel', '0206-0307': 'Leer', '0206-0207': null }[b.k] || null) };
    ok(eq(BS.bojenBrowser(win({ phase: 'play', space: { jp } }, sm)), [{ wert: 'boje:0206-0306', namen: ['Splittergürtel'] }]), 'bojenBrowser: nur bekannte Namen (nicht Leer, nicht unbekannt, nicht kaputte Kante) mit dem Namen der Oberfläche (StarMap.bojeZielName)');
    ok(eq(BS.bojenBrowser(win({ phase: 'lobby', space: { jp } }, sm)), []) && eq(BS.bojenBrowser(win({ phase: 'play', space: { jp } }, undefined)), []) && eq(BS.bojenBrowser({}), []) && eq(BS.bojenBrowser(win({ phase: 'play' }, sm)), []), 'bojenBrowser: Lobby, ohne StarMap, ohne Client oder ohne space.jp: leer');
    ok(eq(BS.bojenBrowser(win({ phase: 'play', space: { jp } }, { bojeZielName() { throw new Error('x'); } })), []), 'bojenBrowser: ein Fehler in StarMap macht keine Namen (kein Absturz)');
  }


  console.log('\n' + (fails ? 'FEHLER: ' + fails + ' von ' + n : 'test-bot-sprache-net: ' + n + ' Pruefungen gruen'));
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FEHLER ' + (e && e.stack || e)); process.exit(1); });
