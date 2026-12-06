'use strict';
// TRA-04 A: Das Captain-Training "mit Sprache" sagt beim Start, wenn die Sprache nicht geht. Kein Test geht gegen Sleipnir oder Port 8300 (lokaler Stub, Port 0; tote Adresse 127.0.0.1:1).
//   node tools/test-training-sprache-start.js
//   sttBereit        mit Dienst (jede HTTP-Antwort, auch 404), Basis-URL ohne /v1/audio/transcriptions, ohne STT_URL (fehlt), tote URL (unerreichbar), hängender Dienst (Timeout)
//   Server           spracheVorStartPruefen: Meldung (Wortlaut, mindestens 10 s) nur bei fehlt/unerreichbar, nur Captain mit Sprache, nur an Menschen, Start nicht verzögert,
//                    alte Partie bekommt keine verspätete Meldung, Meldung im Log; die Textzeile # läuft nicht über /api/stt
//   O1 (Client)      abgelehnter Start schaltet die Bot-Sprache nicht ein, die laufende Partie schon (einmal je Partie)
//   R7 (Client)      ^ und # bei ausgeschalteter Sprache: nur im Captain-Training mit Sprache eine Meldung (nicht Fliegen, nicht Captain-Tafel)
const fs = require('fs');
const path = require('path');
const http = require('http');
const vm = require('vm');
const CONFIG = require('../shared/config.js');
const { Game } = require('../server/game.js');
const Stt = require('../server/stt.js');
const Training = require('../server/sim/training.js');
const Protocol = require('../shared/protocol.js');
const TOKENS = require('../public/js/menue-tokens.js');
const MenueApi = require('../public/js/menue.js');

const DT = 1 / CONFIG.tickHz;
const PUB = path.join(__dirname, '..', 'public', 'js');
let fails = 0, n = 0;
const ok = (c, t) => { n++; if (c) console.log('  ok   ' + t); else { fails++; console.log('  FEHLER ' + t); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function section(name, body) {
  console.log('\n[' + name + ']');
  try { await body(); } catch (e) { fails++; n++; console.log('  FEHLER Abschnitt abgebrochen: ' + (e.stack || e).toString().split('\n').slice(0, 5).join(' | ')); }
}
const stub = (handler) => new Promise((r) => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => r(s)); });
const zu = (s) => new Promise((r) => { s.closeAllConnections && s.closeAllConnections(); s.close(r); });
const TOT = 'http://127.0.0.1:1';

const TEXT_FEHLT = 'Sprache ist auf diesem Server nicht eingerichtet (STT_URL fehlt). Befehle per Textzeile #.';
const TEXT_TOT = 'Sprachdienst nicht erreichbar (127.0.0.1:1, Tunnel zu Sleipnir?). Befehle per Textzeile #.';
const TEXT_OHNE_ADRESSE = 'Sprachdienst nicht erreichbar (Tunnel zu Sleipnir?). Befehle per Textzeile #.';

function raum(env, np) {
  const g = new Game({ noStore: true, worlds: false, seed: 31, debug: true, env: Object.assign({ MISSION_SOURCE: 'fallback', SPIELLEITER_LLM: 'off', LLM_LIVE: '0' }, env), log: () => {} });
  const cs = [];
  for (let i = 0; i < (np || 1); i++) {
    const c = { inbox: [], send(m) { if (this.inbox.length < 3000) this.inbox.push(m); }, sendRaw(s) { this.send(JSON.parse(s)); } };
    g.addConnection(c); g.handleMessage(c, { t: 'hello', clientId: 'S' + i, name: 'S' + i, color: i }); cs.push(c);
  }
  const logs = []; g.log = (t) => logs.push(String(t));
  return { g, cs, logs, run: (s) => { for (let k = 0; k < Math.round(s / DT); k++) g.step(); } };
}
const meldungen = (c) => c.inbox.filter((m) => m.kind === 'notice' && /Textzeile #|STT_URL|Sprachdienst/.test(m.text || ''));
const starte = (r, modus, sprache) => r.g.handleMessage(r.cs[0], { t: 'trainingStart', startMission: modus, trainingSprache: sprache });

(async () => {
  await section('sttBereit', async () => {
    const pfade = [];
    const dienst = await stub((req, res) => { pfade.push(req.method + ' ' + req.url); res.writeHead(404); res.end('nichts'); });
    const url = 'http://127.0.0.1:' + dienst.address().port;
    let r = await Stt.sttBereit({ STT_URL: url });
    ok(r.ok === true, 'Dienst antwortet (auch mit 404): ok');
    r = await Stt.sttBereit({ STT_URL: url + '/v1/audio/transcriptions' });
    ok(r.ok === true && pfade.every((p) => p === 'GET /'), 'volle Adresse: geprüft wird die Basis, nicht die Transkriptionsroute (' + pfade.join(', ') + ')');
    r = await Stt.sttBereit({ STT_URL: url + '/' });
    ok(r.ok === true && pfade[pfade.length - 1] === 'GET /', 'Basis mit Schrägstrich am Ende: GET /');
    let aufrufe = 0;
    r = await Stt.sttBereit({}, () => { aufrufe++; return Promise.reject(new Error('nie')); });
    ok(r.ok === false && r.grund === 'fehlt' && aufrufe === 0, 'ohne STT_URL: fehlt, kein Netzaufruf');
    r = await Stt.sttBereit({ STT_URL: '   ' });
    ok(r.ok === false && r.grund === 'fehlt', 'STT_URL nur Leerzeichen: fehlt');
    r = await Stt.sttBereit({ STT_URL: TOT });
    ok(r.ok === false && r.grund === 'unerreichbar', 'tote URL (127.0.0.1:1): unerreichbar');
    r = await Stt.sttBereit({ STT_URL: 'http://127.0.0.1:8300' }, () => Promise.resolve({ status: 405 }));
    ok(r.ok === true, 'jede HTTP-Antwort (405) zählt als erreichbar (Fetch-Stub, kein Netz)');
    let signal = null;
    await Stt.sttBereit({ STT_URL: 'http://x' }, (u, o) => { signal = o && o.signal; return Promise.resolve({}); });
    ok(signal && typeof signal.aborted === 'boolean', 'Probe trägt ein Abbruchsignal (Timeout)');
    for (const code of [502, 503, 504]) {
      r = await Stt.sttBereit({ STT_URL: 'http://127.0.0.1:8300' }, () => Promise.resolve({ status: code }));
      ok(r.ok === false && r.grund === 'unerreichbar', 'HTTP ' + code + ' (Proxy ohne Dienst dahinter): unerreichbar');
    }
    for (const code of [200, 400, 404, 500]) {
      r = await Stt.sttBereit({ STT_URL: 'http://127.0.0.1:8300' }, () => Promise.resolve({ status: code }));
      ok(r.ok === true, 'HTTP ' + code + ': erreichbar');
    }
    { const s502 = await stub((req, res) => { res.writeHead(502); res.end('bad gateway'); });
      r = await Stt.sttBereit({ STT_URL: 'http://127.0.0.1:' + s502.address().port });
      ok(r.ok === false && r.grund === 'unerreichbar', 'echter Stub mit 502: unerreichbar');
      await zu(s502); }
    await zu(dienst);
    const haengt = await stub(() => { /* antwortet nie */ });
    const t0 = Date.now();
    r = await Stt.sttBereit({ STT_URL: 'http://127.0.0.1:' + haengt.address().port });
    const dauer = Date.now() - t0;
    ok(r.ok === false && r.grund === 'unerreichbar' && dauer >= 1300 && dauer < 4000, 'hängender Dienst: nach etwa 1,5 s unerreichbar (' + dauer + ' ms)');
    await zu(haengt);
  });

  await section('Server: Meldung beim Start (Captain mit Sprache)', async () => {
    {
      const x = raum({});
      starte(x, 'training_captain', true);
      ok(x.g.phase === 'play' && x.g.arena.training.sprache === true, 'Start nicht verzögert: sofort phase play, Sprache gewählt');
      ok(meldungen(x.cs[0]).length === 0, 'die Probe ist asynchron: im Start-Aufruf selbst noch keine Meldung');
      await sleep(50);
      const m = meldungen(x.cs[0]);
      ok(m.length === 1 && m[0].text === TEXT_FEHLT && m[0].pid === x.g.players[0].id, 'ohne STT_URL: genau eine Meldung "fehlt" an den Menschen');
      ok(m[0] && m[0].dur >= 10, 'Meldung steht mindestens 10 s (dur ' + (m[0] && m[0].dur) + ')');
      ok(x.logs.some((l) => l.includes(TEXT_FEHLT)), 'game.log nennt den Grund');
      x.run(2);
      ok(x.g.phase === 'play' && x.g.mission.activeId === 'tra_captain_sprache', 'das Training läuft mit dem Sprachbuch weiter');
      ok(x.g.players.filter((p) => p.bot).length === 3, 'drei Trainings-Bots, die Partie ist unverändert');
    }
    {
      const x = raum({ STT_URL: TOT });
      starte(x, 'training_captain', true);
      await sleep(300);
      const m = meldungen(x.cs[0]);
      ok(m.length === 1 && m[0].text === TEXT_TOT && m[0].dur >= 10, 'tote URL: genau eine Meldung "unerreichbar", mindestens 10 s');
      ok(x.logs.some((l) => l.includes(TEXT_TOT)), 'game.log nennt den Grund');
    }
    {
      const anfragen = [];
      const dienst = await stub((req, res) => { anfragen.push(req.method + ' ' + req.url); res.writeHead(404); res.end(); });
      const x = raum({ STT_URL: 'http://127.0.0.1:' + dienst.address().port });
      starte(x, 'training_captain', true);
      await sleep(150);
      ok(anfragen.length === 1 && anfragen[0] === 'GET /' && meldungen(x.cs[0]).length === 0, 'Dienst erreichbar: eine Probe (GET /), keine Meldung');
      await zu(dienst);
    }
    {
      const anfragen = [];
      const dienst = await stub((req, res) => { anfragen.push(req.url); res.writeHead(200); res.end(); });
      const env = { STT_URL: 'http://127.0.0.1:' + dienst.address().port };
      for (const [label, modus, sprache] of [['Captain mit Befehlstafel', 'training_captain', false], ['Fliegen', 'training_fliegen', false]]) {
        const x = raum({});
        starte(x, modus, sprache);
        await sleep(50);
        ok(x.g.phase === 'play' && meldungen(x.cs[0]).length === 0, label + ': keine Meldung ohne Sprache, auch ohne STT_URL');
      }
      for (const modus of ['training_fliegen']) {
        const x = raum(env);
        starte(x, modus, true);   // trainingSprache nur beim Captain wirksam
        await sleep(50);
        ok(meldungen(x.cs[0]).length === 0, 'Fliegen: trainingSprache wird ignoriert, keine Meldung');
      }
      ok(anfragen.length === 0, 'ohne Sprachvariante geht keine Probe ans Netz');
      await zu(dienst);
    }
    {
      // reiner Aufruf: Rückgabe, Wortlaut, nur Menschen
      const x = raum({});
      starte(x, 'training_captain', true);
      await sleep(30);
      const vor = x.cs[0].inbox.length;
      const r = await Training.spracheVorStartPruefen(x.g, { env: { STT_URL: TOT } });
      ok(r && r.ok === false && r.grund === 'unerreichbar', 'spracheVorStartPruefen gibt das Ergebnis zurück');
      const neu = x.cs[0].inbox.slice(vor).filter((m) => m.kind === 'notice');
      ok(neu.length === 1 && neu[0].text === TEXT_TOT, 'Meldung geht über game.notice an den Menschen');
      ok(await Training.spracheVorStartPruefen({ arena: null, players: [] }) === null, 'ohne Trainingspartie: nichts (null), kein Wurf');
      const y = raum({});
      starte(y, 'training_captain', false);
      ok(await Training.spracheVorStartPruefen(y.g, { env: {} }) === null, 'Training ohne Sprache: nichts (null)');
    }
    {
      const x = raum({ STT_URL: 'http://127.0.0.1:8300' }); starte(x, 'training_captain', true); await sleep(5);
      const vor = x.cs[0].inbox.length;
      await Training.spracheVorStartPruefen(x.g, { env: { STT_URL: 'http://stt.example.test:9' }, fetch: () => Promise.reject(new Error('x')) });
      await Training.spracheVorStartPruefen(x.g, { env: { STT_URL: 'kein url' }, fetch: () => Promise.reject(new Error('x')) });
      const neu = x.cs[0].inbox.slice(vor).filter((m) => m.kind === 'notice').map((m) => m.text);
      ok(neu[0] === 'Sprachdienst nicht erreichbar (stt.example.test:9, Tunnel zu Sleipnir?). Befehle per Textzeile #.', 'Meldung nennt Host:Port aus STT_URL (' + neu[0] + ')');
      ok(neu[1] === TEXT_OHNE_ADRESSE, 'unlesbare STT_URL: Meldung ohne Adresse (' + neu[1] + ')');
    }
    {
      // verspätete Antwort: die Partie ist inzwischen eine andere
      const x = raum({ STT_URL: 'http://127.0.0.1:1' });
      starte(x, 'training_captain', true);
      await sleep(300);   // die Probe des Starts ist durch
      const vor = x.cs[0].inbox.length;
      let loese = null; const spaet = new Promise((r) => { loese = r; });
      const p = Training.spracheVorStartPruefen(x.g, { env: { STT_URL: 'http://127.0.0.1:2' }, fetch: () => spaet });
      x.g.arena = { kind: 'training_captain', training: Object.assign({}, x.g.arena.training, { versuch: 1 }) };   // neue Trainingspartie (andere Identität)
      loese(Promise.reject(new Error('weg')));
      const r = await p;
      ok(r && r.ok === false && x.cs[0].inbox.slice(vor).filter((m) => m.kind === 'notice').length === 0, 'Antwort kommt nach Wechsel der Partie: keine Meldung an die neue Partie');
      const z = raum({});
      starte(z, 'training_captain', true);
      z.g.arena = null;   // Partie vorbei (Weg in die Lobby)
      await sleep(50);
      ok(meldungen(z.cs[0]).length === 0, 'Partie vor der Antwort beendet: keine verspätete Meldung');
    }
    {
      // Neustart nach Verlust: dieselbe Partie, die Meldung kam nur einmal
      const x = raum({});
      starte(x, 'training_captain', true);
      await sleep(50);
      Training.neustart(x.g);
      await sleep(50);
      ok(meldungen(x.cs[0]).length === 1, 'Neustart derselben Partie wiederholt die Meldung nicht');
    }
  });

  await section('Server: die Textzeile # läuft nicht über /api/stt', async () => {
    const q = fs.readFileSync(path.join(PUB, 'bot-sprache.js'), 'utf8');
    const treffer = q.split("fetch('/api/stt'").length - 1;
    ok(treffer === 1, 'bot-sprache.js ruft /api/stt genau an einer Stelle (Aufnahme per Sprechtaste), die Textzeile nicht (' + treffer + ')');
    const i = q.indexOf("fetch('/api/stt'");
    const davor = q.slice(Math.max(0, q.lastIndexOf('async function', i)), i);
    ok(/blob|mime|aufnahme/i.test(davor), 'diese Stelle gehört zur Aufnahme (Blob), nicht zur Textzeile');
  });

  // ---------- Client ----------
  const noop = () => {};
  const menue = (sp) => { const gesendet = []; const F = MenueApi.erzeuge({ protokoll: Protocol, senden: (m) => { gesendet.push(m); return true; }, debug: false, szenenIds: () => [], weltstandMax: 5, verlasseRaum: () => true, oeffneKammer: () => true, charaktere: null, botSprache: sp });
    const lob = { startMission: 'm1', worlds: [], laborAn: true }; F.starte({}); F.weiter(); F.synchronisiere(lob); F.waehleEintragId('training', lob); F.bestaetige(lob); return { F, gesendet }; };
  const schalter = (an) => ({ an: () => an, aufrufe: [], setze(b) { this.aufrufe.push(b); return Promise.resolve(); } });
  const snap = (id, phase) => ({ phase: phase || 'play', mission: { active: id ? { id } : null } });

  await section('O1: Bot-Sprache erst bei laufender Partie', async () => {
    {
      const sp = schalter(false), m = menue(sp); m.F.trainingWaehleId('captain'); m.F.setzeTrainingSprache(true);
      const r = m.F.trainingStarte();
      ok(r.ok && m.gesendet.some((g) => g.trainingSprache === true) && sp.aufrufe.length === 0, 'Startknopf sendet trainingStart, schaltet aber nichts ein');
      m.F.trainingSpracheNachStart(snap(null, 'lobby'));
      ok(sp.aufrufe.length === 0, 'abgelehnt (zwei Menschen): der Client bleibt in der Lobby, die Sprache bleibt aus');
      m.F.trainingSpracheNachStart(snap('tra_captain_sprache', 'play'));
      ok(sp.aufrufe.length === 1 && sp.aufrufe[0] === true, 'Partie läuft (phase play, tra_captain_sprache): Sprache wird eingeschaltet');
      m.F.trainingSpracheNachStart(snap('tra_captain_sprache', 'play')); m.F.trainingSpracheNachStart(snap('tra_captain_sprache', 'play'));
      ok(sp.aufrufe.length === 1, 'weitere Snapshots derselben Partie schalten nicht erneut (Spieler darf sie wieder ausschalten)');
      m.F.trainingSpracheNachStart(snap(null, 'lobby')); m.F.trainingSpracheNachStart(snap('tra_captain_sprache', 'play'));
      ok(sp.aufrufe.length === 2, 'nächste Partie nach der Lobby: wieder eingeschaltet');
    }
    {
      // Nacharbeit 1: Erfolg -> mission.active leer bis zum Neustart (gleiche Partie, Phase play) -> Neustart; der Spieler hat die Sprache in der Partie ausgeschaltet
      const sp = schalter(false), m = menue(sp); m.F.trainingWaehleId('captain'); m.F.setzeTrainingSprache(true); m.F.trainingStarte();
      const mitTick = (id, phase, tick) => Object.assign(snap(id, phase), { tick });
      m.F.trainingSpracheNachStart(mitTick('tra_captain_sprache', 'play', 100));
      ok(sp.aufrufe.length === 1, 'Partie läuft: eingeschaltet');
      sp.an = () => false;   // der Spieler schaltet in der Partie aus
      m.F.trainingSpracheNachStart(mitTick(null, 'play', 400));
      m.F.trainingSpracheNachStart(mitTick('tra_captain_sprache', 'play', 560));
      ok(sp.aufrufe.length === 1, 'Neustart nach Erfolg (active war leer, gleiche Partie): bleibt aus, schaltet nicht erneut ein');
      m.F.trainingSpracheNachStart(mitTick('tra_captain_sprache', 'play', 20));
      ok(sp.aufrufe.length === 2, 'neue Partie erkennbar am Rücksprung des Tickzählers: wieder eingeschaltet');
      sp.an = () => false;
      m.F.trainingSpracheNachStart(mitTick(null, 'lobby', 50)); m.F.trainingSpracheNachStart(mitTick('tra_captain_sprache', 'play', 60));
      ok(sp.aufrufe.length === 3, 'Lobby dazwischen: neue Partie schaltet wieder ein');
    }
    for (const [label, id] of [['Captain mit Befehlstafel', 'tra_captain'], ['Fliegen', 'tra_fliegen'], ['Kampagne', 'm1']]) {
      const sp = schalter(false), m = menue(sp); m.F.trainingSpracheNachStart(snap(id));
      ok(sp.aufrufe.length === 0, label + ': Sprache bleibt aus');
    }
    { const sp = schalter(true), m = menue(sp); m.F.trainingSpracheNachStart(snap('tra_captain_sprache')); ok(sp.aufrufe.length === 0, 'Sprache schon an: nichts zu tun'); }
    { const m = menue(null); let e = null; try { m.F.trainingSpracheNachStart(snap('tra_captain_sprache')); m.F.trainingSpracheNachStart(undefined); m.F.trainingSpracheNachStart({}); } catch (x) { e = x; } ok(e === null, 'ohne Schalter und mit leerem Snapshot: kein Fehler'); }
  });

  await section('R7: Meldung bei ausgeschalteter Sprache nur im Captain-Training mit Sprache', async () => {
    const baue = (id) => {
      const notizen = [];
      const win = { location: { search: '' }, localStorage: { getItem: () => null, setItem: noop }, document: { activeElement: null, createElement: () => ({}), head: { appendChild: noop } },
        Client: { state: { mission: { active: id ? { id } : null } } }, Hud: { pushNotice: (t) => notizen.push(t) }, Render: { PAL: { warn: '#w' } },
        Tasten: { passt: (e, i) => (i === 'allgemein.sprechen' && e.code === 'Backquote') || (i === 'allgemein.botText' && e.code === 'Backslash') }, addEventListener: noop };
      win.URLSearchParams = URLSearchParams; win.Date = Date; win.window = win; vm.createContext(win);
      vm.runInContext(fs.readFileSync(path.join(PUB, 'bot-sprache-start.js'), 'utf8'), win);
      return { S: win.BotSpracheStart, notizen };
    };
    for (const [label, id] of [['Fliegen', 'tra_fliegen'], ['Captain-Tafel', 'tra_captain'], ['Kampagne', 'm1'], ['kein Buch', null]]) {
      const x = baue(id); x.S.ausMeldung({ code: 'Backslash' }); x.S.ausMeldung({ code: 'Backquote' });
      ok(x.notizen.length === 0, label + ': # und ^ bei ausgeschalteter Sprache melden nichts');
    }
    { const x = baue('tra_captain_sprache'); x.S.ausMeldung({ code: 'Backslash' });
      ok(x.notizen.length === 1 && /Bot-Sprache ist aus/.test(x.notizen[0]), 'Captain mit Sprache: # meldet, wie es weitergeht'); }
    { const x = baue('tra_captain_sprache'); x.S.ausMeldung({ code: 'Backquote' });
      ok(x.notizen.length === 1, 'Captain mit Sprache: ^ meldet ebenfalls'); }
  });

  console.log('\nTEST-TRAINING-SPRACHE-START: ' + (fails ? fails + ' FEHLER von ' + n : 'alle ' + n + ' bestanden'));
  process.exit(fails ? 1 : 0);
})();
