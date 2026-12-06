// HUD, Lobby, Ende-Overlay, Verbindungs-Overlay, Crew-Übersicht (CONTRACT.md §9). Globales `Hud`.
(function () {
  'use strict';

  const R = window.Render;
  const Maps = window.Shared_Maps;
  const CFG = window.Shared_Config || {};
  const PROTO = window.Shared_Protocol || {};
  const PAL = R.PAL;
  // SYS-01 A1c: Lage der eigenen Zonen (PultSysteme.statusFeld: Reaktor zerstört > Mitte offen > schwächste Seite). Roter Text nur in zerText (≥ 4,5:1), Gelb beschädigt.
  const statusFeld = (ship) => (window.PultSysteme ? PultSysteme.statusFeld(ship) : null);
  const zonenFarbe = (sf) => { const T = window.PultSysteme ? PultSysteme.TOKENS.FARBE : null; return !sf || !T ? PAL.star : sf.zust === 'zer' ? T.zerText : sf.zust === 'besch' ? T.besch : PAL.panelLight; };
  // Balken (schwächste Seite, 0 bei offener Seite) plus Text in einer Zeile, nie breiter als maxW: der Balken gibt Platz ab, der Text hat Vorrang
  function zonenAnzeige(ctx, x, y, maxW, ship) {
    const sf = statusFeld(ship), sw = window.PultSysteme ? PultSysteme.schwaechsteSeite(ship) : null, col = zonenFarbe(sf), txt = sf ? sf.text : '–';
    const bw = Math.max(10, Math.min(48, maxW - R.measure(txt, 1) - 4));
    R.bar(ctx, x, y + 2, bw, 5, sw ? sw.pct / 100 : 0, col);
    R.text(ctx, txt, x + bw + 3, y, { color: col });
  }
  const TILE = 32, VW = 640, VH = 360;
  const KONT_LEISTE = { x: 356, y: 343, w: 274, h: 16 };   // LIV-02 Nacharbeit: Grundlage der Leiste „Limit erhöhen?“ (Canvas-Einheiten)
  // SYS-03 E: Anker des Schiffs-HUD oben rechts (Kopfzeile Marken + Schildmini, darunter Raumname, Sprungzeile, Reaktorhinweis); eine Lücke von 2 px zwischen den Blöcken
  // AUS-01 E: welches Feld der Slot-Leiste leuchtet: Index der getragenen Waffe (Snapshot wf) in den wirksamen Slots, -1 = keins
  // (Faust bei leerem Loadout, Gefangene, Debug-Waffe, Spieler ohne Kennung: wf steht dann nicht im Loadout, es wird nie ersatzweise Slot 1 markiert).
  const aktiverSlot = (slots, wf) => (Array.isArray(slots) && wf ? slots.indexOf(wf) : -1);
  const HUD_LAYOUT = { top: 2, kopfH: 28, marksY: 15, shieldY: 12, roomY: 32, jumpY: 45, hintY: 48 };
  const FUNK_W = 228, FUNK_BILD_W = 28;   // Breite der Funktafel (x 204) und des Funkporträts samt Rand
  const SPRECH_MAXZEICHEN = 300;   // BOT-04 C2: so viele Zeichen eines Untertitels werden höchstens umbrochen und gemessen
  const SPRECH_WARTE_MAX = 60;   // BOT-05 B-Nacharbeit W2: ein Untertitel, der auf seinen Ton wartet (wartet), bleibt höchstens so lange (Sicherung, falls Ton und Ausfallmeldung ausbleiben)
  const SPRECH_ABSTAND = 3;      // BOT-05 B-Nacharbeit (Designer): Abstand zwischen den Untertiteln der Sprechspalte
  const SPRECH_W = 284;   // BOT-04 C2: Breite der Sprechspalte = Breite der ODA-Zeile (x 178..462)
  // BOT-01 C3 (Designer-Review W3): benannter Slot der Sprechspalte je Captain-Reiter. 'oben' = ab y 20 (Standard), 'unten' = am unteren Rand der Anzeige, 4 px über der Frachtleiste des Pults.
  // Reiter Funk (0) und Außenteam (3) tragen im oberen Drittel Inhalt und Bedienflächen (Funksprüche, Orbit-Unterstützung): dort wandert die Spalte nach unten (tools/test-bot-sprache.js, Abschnitt h).
  const SPRECH_ORT_REITER = { captain: ['unten', 'mitte', 'oben', 'unten', 'oben', 'oben'] };   // Funk, Sternkarte, Lage, Außenteam, Sektorplan, Notrufe; mitte (TRA-01 Nacharbeit S6): Sternkarte, unter Ort/Sprung und über der Bojen-Legende, nicht auf „SEKTOR …“
  const SPRECH_MITTE_H = 61;   // höchste Spalte: offene Textzeile (15) + zwei Untertitel zu je zwei Zeilen (46)
  const SPRECH_MITTE_Y = 100;   // Oberkante der Spalte im Slot mitte (Sternkarte: der Text der Sprungzeile endet bei y 95, die Bojen-Legende beginnt bei y 185)
  const SPRECH_UNTEN_ABSTAND = 24;   // Unterkante der Spalte unten = S (Oberkante der Statusleiste) - 6 (Schirm) - 14 (Frachtleiste) - 4
  const FN_STD = { drive: '#FFC66B', sensor: '#A9D6E5', cmd: '#F4EEDC', warn: '#F2C94C', neutral: '#8EA3B5' };   // Notbehelf, falls menue-tokens.js fehlt (Werte wie Menue.TOKENS.FN)
  const fnFarben = () => (window.Menue && Menue.TOKENS && Menue.TOKENS.FN) || FN_STD;
  const LAGEFUNK_Y = 44;   // SUND-02a C: Oberkante des Lagefunk-Feldes an Konsolen und Terminals (unter deren Kopfzeile, die bis etwa y 40 reicht)

  // M3a, PAN-01 B: alle 13 Systeme (+ Altname weapons = schlechteste der drei Waffen); die Lebenserhaltung ist gestrichen
  const SYS_NAMES = {
    reactor: 'Reaktor', engines: 'Triebwerk', shields: 'Schildgenerator', weapons: 'Waffen', transfer: 'Transfer',
    // gleiche Namen wie der Server (interior.SYS_LABEL)
    thruster_port: 'Backbord-Düse', thruster_stbd: 'Steuerbord-Düse',
    emitter_bow: 'Bug-Emitter', emitter_stbd: 'Steuerbord-Emitter', emitter_aft: 'Heck-Emitter', emitter_port: 'Backbord-Emitter',
    weapon_bow: 'Bug-Waffe', battery_port: 'Backbord-Batterie', battery_stbd: 'Steuerbord-Batterie',
    // PAN-01 C: Lafetten der weiteren Waffenplätze (nur im Snapshot, wenn der Platz offen und bestückt ist; Ziffernblock-Platz im Namen)
    lafette_5: 'Lafette 5', lafette_7: 'Lafette 7', lafette_9: 'Lafette 9', lafette_1: 'Lafette 1', lafette_3: 'Lafette 3', lafette_2: 'Lafette 2',
    // SYS-01 A1c: Modulsysteme in der Mitte; der Name nach dem Modul im Raum kommt aus sysName (PultSysteme.modulName)
    modul_1: 'Modulraum 1', modul_2: 'Modulraum 2', modul_3: 'Modulraum 3', modul_4: 'Modulraum 4',
  };
  const SYS_SHORT = {
    reactor: 'Reaktor', engines: 'Triebwerk', shields: 'Schildgen.', weapons: 'Waffen', transfer: 'Transfer',
    thruster_port: 'Bb-Düse', thruster_stbd: 'Stb-Düse', emitter_bow: 'Bug-Emitter', emitter_stbd: 'Stb-Emitter', emitter_aft: 'Heck-Emitter',
    emitter_port: 'Bb-Emitter', weapon_bow: 'Bug-Waffe', battery_port: 'Bb-Batterie', battery_stbd: 'Stb-Batterie',
    lafette_5: 'Lafette 5', lafette_7: 'Lafette 7', lafette_9: 'Lafette 9', lafette_1: 'Lafette 1', lafette_3: 'Lafette 3', lafette_2: 'Lafette 2',
  };
  // Zwei Zeichen fürs HUD-Raster: Art + Seite (b Backbord, s Steuerbord, h Heck, v vorn/Bug)
  const SYS_CODE = {
    reactor: 'Re', shields: 'Sg', transfer: 'Tr', engines: 'Tw', weapon_bow: 'La',
    thruster_port: 'Db', thruster_stbd: 'Ds', emitter_bow: 'Ev', emitter_stbd: 'Es', emitter_aft: 'Eh', emitter_port: 'Eb', battery_port: 'Bb', battery_stbd: 'Bs',
    lafette_5: 'L5', lafette_7: 'L7', lafette_9: 'L9', lafette_1: 'L1', lafette_3: 'L3', lafette_2: 'L2',
  };
  // Reihenfolge nach Ort: Bug – Backbord – Steuerbord – Heck – Mitte
  const SYSTEM_ORDER = ['weapon_bow', 'lafette_5', 'emitter_bow', 'thruster_port', 'battery_port', 'lafette_7', 'lafette_1', 'emitter_port', 'thruster_stbd', 'battery_stbd', 'lafette_9', 'lafette_3',
    'emitter_stbd', 'transfer', 'engines', 'emitter_aft', 'lafette_2', 'reactor', 'shields', 'modul_1', 'modul_2', 'modul_3', 'modul_4'];   // SYS-01 A1c: Module zuletzt (Mitte)   // PAN-01 C: Lafetten nur anzeigen, wenn im Snapshot vorhanden (systemListe)
  // Systeme in Anzeigereihenfolge, die der Snapshot kennt (Lafetten fehlen, solange der Platz zu oder unbestückt ist)
  // SYS-01 A1c: Anzeigename eines Systems; modul_N heißt nach dem Modul im Raum N
  const sysName = (sys, ship) => (window.PultSysteme && PultSysteme.modulName(ship, sys)) || SYS_NAMES[sys] || sys;
  const systemListe = (ship) => SYSTEM_ORDER.filter((s) => !/^lafette_/.test(s) || (ship && ship.systems && s in ship.systems));
  // HUD-Raster: obere Zeile Heck/Mitte/Bug, untere Zeile Backbord | Steuerbord
  const HUD_ROWS = [['engines', 'emitter_aft', 'reactor', 'shields', 'weapon_bow', 'emitter_bow'],
    ['thruster_port', 'battery_port', 'emitter_port', 'thruster_stbd', 'battery_stbd', 'emitter_stbd', 'transfer']];
  const ITEM_NAMES = { ersatzteil: 'Ersatzteil', loeschgel: 'Löschgel', flickblech: 'Flickblech', bolzen: 'Torpedo', medipack: 'Medipack', erz: 'Erz', datenkern: 'Datenkern', tafel: 'Tafel von Kesh' };
  // WRK-01 A2: Erz ist Fracht (Snapshot fracht.mb = [[Art, Anzahl] | 0, ...] je Frachtraum-Modul); das alte Konto inventory.erz gibt es nicht mehr
  const erzImLager = (st) => ((st && st.fracht && st.fracht.mb) || []).reduce((s, m) => s + (Array.isArray(m) && m[0] === 'erz' ? (+m[1] || 0) : 0), 0);
  const STATE_NAMES = { ok: 'in Ordnung', damaged: 'beschädigt', broken: 'zerstört' };
  const CONSOLE_NAMES = { helm: 'Steuer', captain: 'Captain', weapons: 'Ops', technik: 'Technik', transfer: 'Transfer', shop: 'Terminal', quartier: 'Quartier', spind: 'Spind', kustodenpult: 'Kustodenpult', plan: 'Planungstisch', ausruestung: 'Ausrüstung' };
  const SECTOR_NAMES = ['Bug', 'Steuerbord', 'Heck', 'Backbord'];
  const SYSTEMS = PROTO.SYSTEMS || ['reactor', 'engines', 'shields', 'weapons', 'transfer'];
  // B2: Waffen- und Zustandsnamen (Snapshot wf / zs / bt)
  // EIN Kurzname je Waffe (Waffenzeile, Slot-Leiste, Ausrüstungsstation); die Station zeigt dahinter zusätzlich WAFFE_NAME
  const WAFFE_KURZ = { blaster: 'Blaster', sturmgewehr: 'Gewehr', granatwerfer: 'Werfer', lanze: 'Lanze', nahkampf: 'Klinge', betaeuber: 'Betäuber', faust: 'Fäuste', pistole: 'Pistole', schrottblaster: 'Schrottbl.', scanner: 'Scanner', medipack: 'Medipack' };
  const WAFFE_NAME = { blaster: 'Blaster', sturmgewehr: 'Sturmgewehr', granatwerfer: 'Granatwerfer', lanze: 'Lanze', nahkampf: 'Nahkampf', betaeuber: 'Betäuber', faust: 'Fäuste', pistole: 'Pistole', schrottblaster: 'Schrottblaster', scanner: 'Scanner', medipack: 'Medipack' };
  // SCA-01 P3: Items im Loadout-Slot (keine Waffen: nie „aktive Waffe“, kein Aktiv-Rahmen); Ausrüstungsstation und Slot-Leiste lesen diese Liste. Beschreibung nur für die Station.
  // ITM-01 B: Medipack (Ladungen aus Snapshot medkit; die Packgröße steht nicht im Protokoll, darum keine Zahl im Text).
  const SLOT_ITEMS = ['scanner', 'medipack'];
  const ITEM_INFO = { scanner: 'Scanner: findet Erz, scannt Monster und Fallen. Slot-Taste startet, A/D stimmt ab.',
    medipack: 'Medipack: beschleunigt das Wiederbeleben und verarztet Verletzte, je Einsatz eine Ladung. Das Pack kommt aus dem Lager; ohne Medipack im Slot bekommst du keins mit nach unten.' };
  // ITM-01 B: Zellzustand eines Items in der Slot-Leiste (me = eigener Spieler). Ein Item ist nie aktiv: Stahlblau; je Item eigene Zusätze.
  //   feld = Zellfarbe, rahmen = 1-px-Rahmen oder null, text = Namensfarbe, namen = Namenskandidaten von lang nach kurz (der erste, der in die Zelle passt; sonst der letzte, gekürzt) oder null = Kurzname
  const ITEM_ZELLE_STANDARD = { feld: '#27394A', rahmen: null, text: '#8FB3C4', namen: null };
  const ITEM_ZELLE = {
    scanner(me) {   // SCA-01: laufender Scan = hellere Zelle, Eisblau-Rahmen, weißer Name
      const l = !!(me.action && me.action.kind === 'scan');
      return { feld: l ? '#3F7F99' : '#27394A', rahmen: l ? PAL.ice : null, text: l ? '#FFFFFF' : '#8FB3C4', namen: null };
    },
    medipack(me) {   // ITM-01 B: Ladungen als Ziffer (3 Slots: 41 px Platz, „Medi ×3“ ist 35 px breit); leer = dunkle Zelle, graue Schrift
      const n = Math.max(0, Math.floor(+me.medkit || 0));
      return { feld: n > 0 ? '#27394A' : '#1B252F', rahmen: null, text: n > 0 ? PAL.star : '#5E6A78',
        namen: ['Medi ×' + n, 'Medi'] };   // ITM-01 F: überall die feste Kurzform „Medi“, Ladungen als „×n“ (leer: „Medi ×0“ auf dunkler Zelle)
    },
  };
  const itemZelle = (id, me) => (ITEM_ZELLE[id] || (() => ITEM_ZELLE_STANDARD))(me || {});
  // Icon je Waffe; schrottblaster (Rostmeute) = Blaster-Icon (Nachtrag Studioleitung)
  function waffeIcon(wf) { return wf === 'schrottblaster' ? 'blaster' : wf; }
  const ZS_TEXT = { betaeubt: 'BETÄUBT', bewusstlos: 'BEWUSSTLOS – niemand kann helfen', gefesselt: 'GEFESSELT – Kamerad: E halten', gefangen: 'GEFANGEN – Ausbruch!', verwundet: 'VERWUNDET' };
  const STATE_COL = { ok: PAL.moss, damaged: PAL.warn, broken: PAL.red, offline: '#9A7AE0' };
  STATE_NAMES.offline = 'offline (EMP)';

  // Räume der Lerche: M3a aus dem Schiffslayout (Maps.roomAt / SHIP_ROOMS), Fallback 'Gang'.
  // PAN-01 B: Modulräume heißen nach dem Modul darin (st = Snapshot, ship.mod), sonst „Modulraum n (leer)“; der Raumname nennt das Deck.
  const MODUL_NAMEN = { f: 'Frachtraum', k: 'Krankenstation', w: 'Werkstatt' };
  function roomOf(tx, ty, st) {
    try {
      const r = Maps && Maps.roomAt ? Maps.roomAt(tx, ty) : null;
      if (r && r.kind === 'modul' && st && st.ship) {
        const code = Maps.modulCodeImRaum(st.ship.mod, r.modul);
        return code ? (MODUL_NAMEN[code] || r.name) + ' (Raum ' + r.modul + ')' : r.name + ' (leer)';
      }
      return (r && r.name) || 'Gang';
    } catch (e) { return 'Gang'; }
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(+sec || 0));
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }

  // PAN-01 A: Sekunden bis zur Notrückholung eines Verwundeten. Läuft die Krankenstation (ship.mod) und ist der Transfer heil, holt sie nach
  // CONFIG.module.krankenstation.holNach s (kürzer als das Ausbluten); sonst gilt der Ausblut-Zähler (bleed).
  function holIn(st, p) {
    if (!p || p.bleed == null) return null;
    const ship = (st && st.ship) || {};
    const kr = (ship.mod || []).some((m) => m[0] === 'k' && m[3]) && ship.systems && ship.systems.transfer !== 'broken' && ship.systems.transfer !== 'offline';
    const hol = (CFG.module && CFG.module.krankenstation && CFG.module.krankenstation.holNach) || 10;
    return kr ? Math.min(p.bleed, Math.max(0, hol - (+p.downedFor || 0))) : p.bleed;
  }

  const Hud = {
    SYS_NAMES, SYS_SHORT, SYS_CODE, SYSTEM_ORDER, systemListe, sysName, zonenAnzeige, ITEM_NAMES, STATE_NAMES, CONSOLE_NAMES, SECTOR_NAMES, STATE_COL, roomOf, fmtTime, holIn,
    oda: { queue: [], cur: null },
    notices: [],
    radioFlash: null,
    radioNach: null,   // SUND-02a C: zurückgestellter Funkspruch, solange eine Lagemeldung läuft
    showCrew: false,

    // ---------------------------------------------------------------- Meldungen
    // Fixrunde (Kosmetik): Szenenende – die Meldungen der Szene (Ortung: Welle n von m, Erste Welle in n s, Nachschub) sind erledigt und bleiben nicht stehen
    // H-b: erkannt wird am Wortlaut (die ODA trägt keine Herkunft). Ändert sich ein Text der Szene (content/flotte/sim-szene.json vorwarnung.hinweis, funktexte.json meldungen.welle, flotte.js „Nachschub trifft ein“),
    // muss die Regex mit; tools/test-lagefunk.js prüft die echten Texte dagegen.
    odaWeg() {
      const alt = (m) => /^(Ortung: Welle |Erste Welle in |Nachschub trifft ein)/.test(m.text);
      this.oda.queue = this.oda.queue.filter((m) => !alt(m));
      if (this.oda.cur && alt(this.oda.cur)) this.oda.cur = null;
    },
    pushOda(text) {
      if (!text) return;
      const q = this.oda.queue;
      if ((this.oda.cur && this.oda.cur.text === text) || q.some(m => m.text === text)) return;
      q.push({ text: String(text) });
      while (q.length > 6) q.shift();
    },
    // Partie verlassen (Phase lobby oder Tickzähler springt zurück): ODA-Zeilen und Hinweise der alten Partie erscheinen nicht in der nächsten (z. B. „Training geschafft …“ nach Esc → Partie beenden und sofortigem Neustart)
    partieVerlassen() {
      this.oda.queue = []; this.oda.cur = null; this.notices = [];
    },
    pushNotice(text, color, dur) {
      if (!text) return;
      this.notices = this.notices.filter(n => n.text !== text);
      this.notices.push({ text: String(text), color: color || PAL.warn, t: performance.now() / 1000, d: dur > 0 ? +dur : 3 });   // S1: dur optional (s)
      if (this.notices.length > 3) this.notices.shift();
    },
    // SUND-01 C/F: Lagefunk (lage = true) mit rotem Akzentstreifen. Kommen mehrere Lagemeldungen kurz hintereinander (Schnellsprung), steht nur die
    // neueste mit „+n im Funk-Reiter“ (n = die davor, `mehr`); die Einblendung läuft höchstens LAGE_SERIE s ab der ersten Meldung der Serie
    // (die Meldungen stehen zusätzlich im Funk-Reiter und im Logbuch)
    // Fixrunde S-1: nurTafel = Szenenmeldung ohne Funk-Reiter-Eintrag (ev.sz && !ev.r, siehe KarteLage.funkMerken); sie zählt nicht in „+n im Funk-Reiter“
    // Nacharbeit SUND-04a-2 (F3a): fd = Funk eines Geschichtsfadens (1: Messing-Akzent und „FUNK“, 2: Gefahr wie der Notruf, bleibt Rot)
    // Welle 5 (M1): ton = 'meldung' (Oberkommando, Messing wie der Funk der Fäden) | 'gefahr' | leer (alter Lagefunk, Rot)
    onRadio(from, text, pid, lage, kz, nurTafel, fd, ton) {
      const now = performance.now() / 1000;
      const f = { from: from || 'Funk', text: text || '', t: now, pid: pid || null, lage: !!lage, mehr: 0, t0: now, imReiter: !nurTafel, fd: fd === 1 || fd === 2 ? fd : 0, ton: ton === 'meldung' || ton === 'gefahr' ? ton : '' };
      if (lage && kz) f.kz = String(kz).slice(0, 80);   // Kernaussage für die einzeilige Lagefunk-Zeile (Ort · Fraktion · Stärke)
      const cur = this.radioAktuell();
      if (lage && cur && cur.lage) { f.mehr = (cur.mehr || 0) + (cur.imReiter === false ? 0 : 1); f.t0 = cur.t0 || cur.t; }
      // SUND-02a C: Ein normaler Funkspruch verdrängt eine laufende Lagemeldung nicht: er wird zurückgestellt (der neueste) und danach eingeblendet
      if (!lage && cur && cur.lage) { this.radioNach = f; return; }
      this.radioFlash = f;
    },
    radioAktuell() {
      const now = performance.now() / 1000, cur = this.radioFlash;
      if (cur && now - cur.t < 6 && !(cur.lage && now - (cur.t0 || cur.t) >= 7)) return cur;
      const nach = this.radioNach;   // Lagemeldung abgelaufen: der zurückgestellte Funkspruch beginnt jetzt seine 6 s
      if (nach) { this.radioNach = null; nach.t = now; nach.t0 = now; this.radioFlash = nach; return nach; }
      return null;
    },
    // EK4: Funkporträt (legat) bzw. Symbol (mars, kein Gesicht) in einem Feld w×w bei (x, y); ohne Kennung nichts (false)
    // SUND-04a-2 P2: Porträt eines Fadens (pid f:<Variante 0..5>:<rom|ger|kon>, Daten: faden-bitte.js portraetPid). Einfacher Kopf im Stil von legat/mars: die Variante bestimmt
    // Haar, Helm, Kappe, Bart bzw. Kapuze (die Form trägt die Information), die Fraktion die Schulter (Farbe allein trägt nie)
    drawPortraetFaden(ctx, pid, x, y, w) {
      const m = typeof pid === 'string' ? /^f:([0-5]):(rom|ger|kon)$/.exec(pid) : null;
      if (!m) return false;
      const v = Number(m[1]), fr = m[2];
      const u = w / 24;
      ctx.save(); ctx.translate(Math.round(x), Math.round(y));
      ctx.fillStyle = 'rgba(11,14,26,0.9)'; ctx.fillRect(0, 0, w, w);
      const r = (a, b, c, d, col) => { ctx.fillStyle = col; ctx.fillRect(Math.round(a * u), Math.round(b * u), Math.max(1, Math.round(c * u)), Math.max(1, Math.round(d * u))); };
      const SKIN = '#E8C9A0', HAAR = '#3B2A1E', MESSING = '#C9974A', FARBE = window.KarteTokens ? window.KarteTokens.FARBE.fraktion[{ rom: 'r', ger: 'g', kon: 'k' }[fr]].flaeche : { rom: '#6B2E2E', ger: '#3F4A28', kon: '#4A4466' }[fr];   // Welle 5 (S7): Fraktionsflächen aus den Tokens (wie die Lagekarte)
      r(3, 20, 18, 4, FARBE);
      r(8, 16, 8, 4, SKIN);
      r(7, 7, 10, 10, SKIN);
      r(9, 11, 2, 2, '#0B0E1A'); r(13, 11, 2, 2, '#0B0E1A');
      if (v === 0) { r(6, 4, 12, 4, HAAR); r(6, 6, 2, 2, HAAR); r(16, 6, 2, 2, HAAR); }
      else if (v === 1) { r(5, 3, 14, 5, MESSING); r(11, 0, 2, 3, FARBE); }
      else if (v === 2) { r(6, 4, 12, 4, '#46556A'); r(4, 8, 16, 1, '#46556A'); }   // Mütze: #46556A wie die Tastenkappe, #2A3A52 hob sich kaum vom Grund ab (Design K1)
      else if (v === 3) { r(6, 4, 12, 4, '#5A3E2B'); r(6, 8, 2, 10, '#5A3E2B'); r(16, 8, 2, 10, '#5A3E2B'); }
      else if (v === 4) { r(7, 14, 10, 4, '#6B4A33'); }
      else { r(4, 3, 16, 6, '#3E3E4A'); r(5, 8, 2, 8, '#3E3E4A'); r(17, 8, 2, 8, '#3E3E4A'); }
      // 1-px-Messingrahmen wie beim Legaten (S4): ohne Rahmen löste sich das Porträt vom Messingrahmen der Leiste
      ctx.fillStyle = MESSING; ctx.fillRect(0, 0, w, 1); ctx.fillRect(0, w - 1, w, 1); ctx.fillRect(0, 0, 1, w); ctx.fillRect(w - 1, 0, 1, w);
      ctx.restore();
      return true;
    },
    drawFunkBild(ctx, pid, x, y, w) {
      if (typeof pid === 'string' && pid.charAt(0) === 'f') return this.drawPortraetFaden(ctx, pid, x, y, w);
      if (pid !== 'legat' && pid !== 'mars') return false;
      const u = w / 24;   // Rastereinheit
      ctx.save(); ctx.translate(Math.round(x), Math.round(y));
      ctx.fillStyle = 'rgba(11,14,26,0.9)'; ctx.fillRect(0, 0, w, w);
      if (pid === 'legat') {
        const r = (a, b, c, d, col) => { ctx.fillStyle = col; ctx.fillRect(Math.round(a * u), Math.round(b * u), Math.max(1, Math.round(c * u)), Math.max(1, Math.round(d * u))); };
        r(5, 20, 14, 4, '#7A2420');                 // Schulterumhang (Rom-Rot)
        r(8, 17, 8, 4, '#E8C9A0');                  // Hals
        r(7, 7, 10, 11, '#E8C9A0');                 // Gesicht
        r(6, 4, 12, 5, '#C9974A');                  // Helm (Messing)
        r(5, 8, 2, 8, '#C9974A'); r(17, 8, 2, 8, '#C9974A');   // Wangenklappen
        r(10, 0, 4, 5, '#B4322B');                  // Helmbusch
        r(9, 11, 2, 2, '#26313F'); r(13, 11, 2, 2, '#26313F');   // Augen
        r(10, 15, 4, 1, '#8A5A44');                 // Mund
        ctx.strokeStyle = '#C9974A'; ctx.lineWidth = 1; ctx.strokeRect(0.5, 0.5, w - 1, w - 1);
      } else {
        // Mars: Symbol (Schild und Speer), kein Porträt
        const cx = w / 2, cy = w / 2;
        ctx.strokeStyle = '#E0473C'; ctx.lineWidth = Math.max(1, Math.round(u * 1.5));
        ctx.beginPath(); ctx.arc(cx, cy + u, 7 * u, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx, 1 * u); ctx.lineTo(cx, 22 * u); ctx.stroke();
        ctx.fillStyle = '#E0473C'; ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx - 2.5 * u, 4 * u); ctx.lineTo(cx + 2.5 * u, 4 * u); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx - 5 * u, cy + u); ctx.lineTo(cx + 5 * u, cy + u); ctx.stroke();
        ctx.strokeStyle = '#7A2420'; ctx.lineWidth = 1; ctx.strokeRect(0.5, 0.5, w - 1, w - 1);
      }
      ctx.restore();
      return true;
    },
    // M2: Funkzeile (Untertitel 3 s) für Plünderer-Funksprüche und Captain-Befehle
    barks: [],
    pushBark(text, from) {
      if (!text) return;
      const now = performance.now() / 1000;
      this.barks = this.barks.filter(b => now - b.t < 3 && b.text !== text);
      this.barks.push({ text: String(text), from: String(from || 'Plünderer'), t: now });
      while (this.barks.length > 2) this.barks.shift();
    },
    drawBarks(ctx, view) {
      const now = performance.now() / 1000;
      this.barks = this.barks.filter(b => now - b.t < 3);
      if (!this.barks.length) return;
      const odaH = this.oda.cur ? 10 + R.wrap(this.oda.cur.text, 240, 1).length * 10 + 4 : 0;
      let y = VH - 20 - odaH - (this.barks.length - 1) * 13;
      for (const b of this.barks) {
        const captain = /^captain$/i.test(b.from);
        const who = captain ? 'CAPTAIN' : String(b.from).toUpperCase();
        const col = captain ? PAL.mint : PAL.rust;
        const wWho = R.measure(who + ':', 1), wTxt = R.measure(b.text, 1);
        const w = Math.min(VW - 20, wWho + wTxt + 16);
        const x = Math.round(VW / 2 - w / 2);
        const a = Math.max(0, Math.min(1, (3 - (now - b.t)) / 0.4));
        ctx.globalAlpha = a;
        R.backdrop(ctx, x, y, w, 12, 0.82);
        ctx.fillStyle = col; ctx.fillRect(x, y, 2, 12);
        R.text(ctx, who + ':', x + 6, y + 2, { color: col, shadow: false });
        R.text(ctx, b.text, x + 10 + wWho, y + 2, { color: PAL.star, shadow: false });
        ctx.globalAlpha = 1;
        y += 13;
      }
    },
    // ---------------------------------------------------------------- BOT-04 C2: Sprechspalte (Bot-Untertitel, Aufnahme-Anzeige, Textzeile)
    // Gezeichnet auf dem 640x360-Raster wie alles im HUD; die Bot-Sprache (public/js/bot-sprache.js, anzeigeHud) füllt den Zustand. Solange sprech.aktiv aus ist (Standard), läuft nichts und nichts wird angelegt.
    sprech: { aktiv: false, bots: false, tFrame: 0, naechste: 1, eintraege: [], aufnahme: false, verarbeitet: false, zeile: null },   // zeile: { offen, feld: { value, selectionStart }, platzhalter, platziere(rect), schliessen() }
    sprechAn(an) {
      const sp = this.sprech; sp.aktiv = !!an;
      if (!an) { sp.eintraege.length = 0; sp.aufnahme = false; sp.verarbeitet = false; sp.zeile = null; }
    },
    sprechBereit() { const sp = this.sprech; return sp.aktiv && performance.now() - sp.tFrame < 500; },   // das Spielbild wird gerade gezeichnet (nicht Lobby/Menü)
    // Eine gemeinsame Spalte deckungsgleich mit der ODA-Zeile (x 178..462). Zu Fuß: y = Unterkante, richtung 'hoch' (wächst nach oben), 4 px über der höchsten Oberkante der Elemente
    // unten Mitte (ODA, Funkwahl, Scanner-Overlay, Gesprächsfenster, Kontingent-Frage), sonst bei VH - 6. An der Konsole: y = Oberkante, richtung 'runter'; ab y 20 (unter der Kopfzeile), im Voxel-Sitz unter der ODA (y 16),
    // und unter der Lagetafel bzw. der Ausweich-Anzeige der Steuer, wenn eine steht (einzeilige Lagezeilen y 0–11 liegen darüber).
    // 'oben' | 'unten': der Slot der Spalte an der Konsole (nur wenn das Pult gerade gezeichnet wird: Sitz mit Blick VORN/CREW und Bord ohne Pult bleiben 'oben')
    sprechOrt(view) {
      const tabelle = view && view.me ? SPRECH_ORT_REITER[view.me.console] : null;
      if (!tabelle) return 'oben';
      if (window.Sitz && window.Sitz.station && window.Sitz.blick !== 'pult') return 'oben';
      const k = window.Pult && typeof window.Pult.konsole === 'function' ? window.Pult.konsole(view) : null;
      const tab = window.Consoles ? window.Consoles.tab : 0;
      return k && k.station === view.me.console && (tabelle[tab] === 'unten' || tabelle[tab] === 'mitte') ? tabelle[tab] : 'oben';
    },
    sprechSlot(view) {
      const x = Math.round(VW / 2 - SPRECH_W / 2);
      if (view && view.me && view.me.console) {
        if (this.sprechOrt(view) === 'unten') {
          let unten = window.Pult.konsole(view).S - SPRECH_UNTEN_ABSTAND;
          const fw = window.Funkwahl && Funkwahl.offen() ? Funkwahl.rechteck(Funkwahl.modell(), window.Pult.konsole(view)) : null;   // die aufgeklappte Antwortleiste (unten rechts auf dem Schirm) bleibt frei
          if (fw && fw.y > 20 && fw.x < x + SPRECH_W && fw.x + fw.w > x) unten = Math.min(unten, fw.y - 4);
          return { x, w: SPRECH_W, y: unten, richtung: 'hoch' };
        }
        if (this.sprechOrt(view) === 'mitte') {   // die aufgeklappte Funk-Antwortleiste (x 388.., y ab 141) liegt im Weg: dann wie oben (y 20)
          const fwm = window.Funkwahl && Funkwahl.offen() ? Funkwahl.rechteck(Funkwahl.modell(), window.Pult.konsole(view)) : null;
          const frei = !(fwm && fwm.y > 20 && fwm.y < SPRECH_MITTE_Y + SPRECH_MITTE_H && fwm.x < x + SPRECH_W && fwm.x + fwm.w > x);
          if (frei) return { x, w: SPRECH_W, y: SPRECH_MITTE_Y, richtung: 'runter' };
        }
        const oda = view.voxel && window.Sitz && Sitz.station ? this.odaHoeheOben() : 0;   // nur im Voxel-Sitz steht die ODA (y 16) sichtbar; die Konsole des 2D-Bilds deckt sie zu (leerer Streifen)
        // Darunter, was an der Konsole oben steht und Anzeige ist: Lagetafel (ab LAGEFUNK_Y) und Ausweich-/Lanzen-Anzeige der Steuer (consoles.js helmAlerts); beide sind gezeichnet, bevor die Spalte kommt
        const unter = Math.max(this.lagefunkTafelUnten(view), window.Consoles && Consoles.helmAlertUnten ? Consoles.helmAlertUnten(view) : 0);
        return { x, w: SPRECH_W, y: unter > 0 ? Math.max(20 + oda, unter + 4) : 20 + oda, richtung: 'runter' };
      }
      let oben = VH - 6;
      const oda = this.odaHoehe(view);
      if (oda > 0) oben = VH - 6 - oda;
      if (window.Scanner && Scanner.aktiv(view && view.me)) {
        const r = Scanner.rechteck();
        oben = Math.min(oben, this.oda.cur ? r.y - 14 : r.y);   // mit ODA steht die Marke „ODA +n“ 14 px über dem Overlay
      }
      if (window.Funkwahl && Funkwahl.offen()) oben = Math.min(oben, Funkwahl.rechteck(null, null, undefined, view).y);
      const gr = window.Gespraech && view && view.state ? Gespraech.rechteck(view.state) : null;
      if (gr) oben = Math.min(oben, gr.y);
      if (window.KontingentFrage && KontingentFrage.offen()) oben = Math.min(oben, this.kontingentLeiste(view).y);
      return { x, w: SPRECH_W, y: oben < VH - 6 ? oben - 4 : oben, richtung: 'hoch' };
    },
    crewFunkDauer(text) { return Math.max(3, Math.min(8, 2.5 + String(text == null ? '' : text).length / 15)); },
    // BOT-02 B4: so viele Untertitel stehen höchstens in der Sprechspalte: 2 wie bisher, 3 nur wenn Bots im Spiel sind (sprech.bots; Ansagen des Bord-Bots kommen zu den Antworten hinzu). Rein, nur der Zustand.
    sprechMax(sp) { return (sp || this.sprech).bots ? 3 : 2; },
    // Untertitel eines Bots: Name in Versalien und Farbe, Text creme; höchstens 2 Einträge, mit Bots im Spiel 3 (der älteste fällt raus). dauerS ohne Angabe nach crewFunkDauer. Liefert die Kennung (für crewFunkHalte).
    // opt (BOT-05 B-Nacharbeit, nur Bot-Sprache): { wartet: true } hält den Eintrag, bis crewFunkFrei(kennung) kommt (sein Ton ist gelaufen oder ausgefallen; Sicherung SPRECH_WARTE_MAX); { textFarbe } färbt den Satztext (sonst FN.cmd).
    pushCrewFunk(text, sprecher, farbe, dauerS, opt) {
      if (!text) return 0;
      const sp = this.sprech, E = sp.eintraege;
      text = String(text).slice(0, SPRECH_MAXZEICHEN);   // sehr lange Server-Texte: Messen und Umbrechen bleiben klein
      const who = sprecher ? String(sprecher).toUpperCase() : '';
      const wWho = who ? R.measure(who + ':', 1) : 0;
      const maxT = SPRECH_W - 10 - wWho - 6;
      let lines = R.wrap(text, maxT, 1);
      if (lines.length > 2) lines = [lines[0], this.fitWort(lines.slice(1).join(' '), maxT, 1)];
      let tw = 0; for (const l of lines) tw = Math.max(tw, R.measure(l, 1));
      for (let i = E.length - 1; i >= 0; i--) if (E[i].text === text && E[i].who === who) E.splice(i, 1);
      const e = { id: sp.naechste++, text, who, wWho, farbe: farbe || fnFarben().sensor, lines, w: Math.min(SPRECH_W, 10 + wWho + tw + 6), h: 2 + lines.length * 10, t: performance.now() / 1000, d: dauerS > 0 ? +dauerS : this.crewFunkDauer(text), halt: false, haltT: 0, bis: 0, wartet: !!(opt && opt.wartet), textFarbe: opt && opt.textFarbe ? opt.textFarbe : null };
      E.push(e);
      while (E.length > this.sprechMax(sp)) E.shift();
      return e.id;
    },
    // Der Clip zum Untertitel läuft (an = true: der Untertitel bleibt) bzw. ist zu Ende (an = false: noch 0,5 s, mindestens die Grunddauer). Höchstens 30 s Halt, falls das Ende ausbleibt.
    crewFunkHalte(id, an) {
      for (const e of this.sprech.eintraege) {
        if (e.id !== id) continue;
        if (an) { e.halt = true; e.haltT = performance.now() / 1000; } else { e.halt = false; e.bis = Math.max(e.bis, e.t + e.d, performance.now() / 1000 + 0.5); }
      }
    },
    // BOT-05 B-Nacharbeit W2: der Ton zu einem wartenden Untertitel ist gelaufen (ausfall false: noch 0,5 s, mindestens die Grunddauer) oder nie gekommen (ausfall true: die normale Dauer ab jetzt)
    crewFunkFrei(id, ausfall) {
      for (const e of this.sprech.eintraege) {
        if (e.id !== id) continue;
        const jetzt = performance.now() / 1000;
        e.wartet = false;
        e.bis = Math.max(e.bis, ausfall ? jetzt + e.d : Math.max(e.t + e.d, jetzt + 0.5));
      }
    },
    // BOT-05 B2: einen Untertitel sofort entfernen (z. B. „denkt nach …“, sobald der erste Satz kommt)
    crewFunkWeg(id) { const E = this.sprech.eintraege; for (let i = E.length - 1; i >= 0; i--) if (E[i].id === id) E.splice(i, 1); },
    crewFunkEnde(e) { return e.wartet ? e.t + SPRECH_WARTE_MAX : e.halt ? e.haltT + 30 : (e.bis || e.t + e.d); },   // höchstens 30 s Halt ab Tonbeginn, höchstens SPRECH_WARTE_MAX Warten auf den Ton
    zeichneSprechspalte(ctx, view) {
      const sp = this.sprech;
      sp.tFrame = performance.now();
      const E = sp.eintraege, z = sp.zeile && sp.zeile.offen ? sp.zeile : null, rec = sp.aufnahme || sp.verarbeitet;
      const now = sp.tFrame / 1000;
      for (let i = E.length - 1; i >= 0; i--) if (now >= this.crewFunkEnde(E[i])) E.splice(i, 1);
      if (!E.length && !rec && !z) return;
      const FN = fnFarben(), slot = this.sprechSlot(view), hoch = slot.richtung === 'hoch';
      let y = slot.y;
      const stelle = (h, ab) => { const g = ab == null ? 1 : ab; if (hoch) { y -= h; const r = y; y -= g; return r; } const r = y; y += h + g; return r; };
      if (z) this.zeichneTextzeile(ctx, view, z, slot.x, stelle(14), slot.w, FN);
      if (rec) {
        const aufn = sp.aufnahme, label = 'FUNK OFFEN', w = aufn ? 5 + 4 + 3 + R.measure(label, 1) + 7 : R.measure('…', 1) + 12, x = Math.round(slot.x + (slot.w - w) / 2), ry = stelle(12), col = aufn ? FN.drive : FN.neutral;
        R.backdrop(ctx, x, ry, w, 12, 0.85);
        ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, ry + 0.5, w - 1, 11);
        if (aufn) {   // Punkt als Pixel (die Pixelschrift kennt kein „●“), kein Blinken
          ctx.fillStyle = col; ctx.fillRect(x + 6, ry + 4, 2, 4); ctx.fillRect(x + 5, ry + 5, 4, 2);
          R.text(ctx, label, x + 12, ry + 2, { color: col, shadow: false });
        } else R.text(ctx, '…', x + 6, ry + 2, { color: col, shadow: false });
      }
      // Untertitel: gemeinsame linke Kante für alle gezeichneten Einträge (die Spalte ist so breit wie der breiteste, mittig im Slot), 3 px Abstand dazwischen (BOT-05 B-Nacharbeit, Designer)
      const sicht = []; let n = this.sprechMax(sp) - (rec ? 1 : 0);
      for (let i = E.length - 1; i >= 0 && n > 0; i--, n--) sicht.push(E[i]);
      let maxW = 0; for (const e of sicht) maxW = Math.max(maxW, e.w);
      const x = Math.round(slot.x + (slot.w - maxW) / 2);
      for (const e of sicht) {
        const ey = stelle(e.h, SPRECH_ABSTAND);
        ctx.globalAlpha = Math.max(0, Math.min(1, (this.crewFunkEnde(e) - now) / 0.4));
        R.backdrop(ctx, x, ey, e.w, e.h, 0.85);
        ctx.fillStyle = e.farbe; ctx.fillRect(x, ey, 2, e.h);
        if (e.who) R.text(ctx, e.who + ':', x + 6, ey + 2, { color: e.farbe, shadow: false });
        for (let k = 0; k < e.lines.length; k++) R.text(ctx, e.lines[k], x + 10 + e.wWho, ey + 2 + k * 10, { color: e.textFarbe || FN.cmd, shadow: false });
        ctx.globalAlpha = 1;
      }
    },
    // Kasten der offenen Textzeile (14 hoch); das echte <input> liegt unsichtbar darüber (z.platziere bekommt das Raster-Rechteck), Text und Cursor kommen von hier
    zeichneTextzeile(ctx, view, z, x, y, w, FN) {
      R.backdrop(ctx, x, y, w, 14, 0.92);
      ctx.strokeStyle = FN.drive; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 13);
      const wert = z.feld ? String(z.feld.value || '') : '', cur = z.feld && z.feld.selectionStart != null ? Math.min(wert.length, z.feld.selectionStart) : wert.length;
      // BOT-05 B-Nacharbeit W1: die Art der Zeile (BEFEHL | GESPRÄCH) steht immer vorn, auch mit Text im Feld (z.kopf, z.kopfArt)
      const kopf = z.kopf ? z.kopf + ' ' : '', kw = kopf ? R.measure(kopf, 1) + 2 : 0, tx = x + 5 + kw;
      const innen = w - 10 - kw;
      let von = 0;
      while (von < cur && R.measure(wert.slice(von, cur), 1) > innen - 6) von++;   // lange Eingabe: der Anfang scrollt heraus, der Cursor bleibt sichtbar
      ctx.save(); ctx.beginPath(); ctx.rect(x + 1, y + 1, w - 2, 12); ctx.clip();
      if (kopf) R.text(ctx, kopf, x + 5, y + 3, { color: z.kopfArt === 'gespraech' ? FN.sensor : FN.drive, shadow: false });
      if (!wert) R.text(ctx, z.platzhalter || '', tx, y + 3, { color: FN.neutral, shadow: false });
      else R.text(ctx, wert.slice(von), tx, y + 3, { color: FN.cmd, shadow: false });
      if (Math.floor(((view && view.time) || 0) * 3) % 2 === 0) { ctx.fillStyle = FN.drive; ctx.fillRect(tx + (wert ? R.measure(wert.slice(von, cur), 1) : 0) + 1, y + 3, 4, 7); }
      ctx.restore();
      if (z.platziere) z.platziere({ x, y, w, h: 14 });
    },
    // M1: Ortsname bei Ankunft (großes Banner, blendet aus)
    arrival: null,
    showArrival(name, sub) { if (name) this.arrival = { name: String(name), sub: sub || '', t: performance.now() / 1000 }; },
    drawArrival(ctx) {
      const a = this.arrival;
      if (!a) return;
      const age = performance.now() / 1000 - a.t;
      if (age > 4.5) { this.arrival = null; return; }
      const alpha = age < 0.4 ? age / 0.4 : age > 3.5 ? Math.max(0, 4.5 - age) : 1;
      ctx.globalAlpha = alpha;
      const w = Math.max(R.measure(a.name.toUpperCase(), 2), R.measure(a.sub, 1)) + 40;
      R.backdrop(ctx, VW / 2 - w / 2, 58, w, a.sub ? 40 : 30, 0.75);
      ctx.fillStyle = PAL.brass; ctx.fillRect(VW / 2 - w / 2, 58, w, 1); ctx.fillRect(VW / 2 - w / 2, (a.sub ? 97 : 87), w, 1);
      R.text(ctx, a.name.toUpperCase(), VW / 2, 65, { color: PAL.amber, scale: 2, align: 'center' });
      if (a.sub) R.text(ctx, a.sub, VW / 2, 84, { color: PAL.mint, align: 'center' });
      ctx.globalAlpha = 1;
    },

    update(dt) {
      const o = this.oda;
      if (!o.cur && o.queue.length) o.cur = { text: o.queue.shift().text, shown: 0, hold: 0 };
      if (o.cur) {
        const cps = o.queue.length > 1 ? 90 : 45;
        if (o.cur.shown < o.cur.text.length) {
          const before = Math.floor(o.cur.shown);
          o.cur.shown = Math.min(o.cur.text.length, o.cur.shown + cps * dt);
          if (Math.floor(o.cur.shown) !== before && before % 4 === 0 && this.onTypeTick) this.onTypeTick();
        } else {
          o.cur.hold += dt;
          const holdTime = (o.queue.length ? 1.6 : 3.5) + o.cur.text.length * 0.025;
          if (o.cur.hold > holdTime) o.cur = null;
        }
      }
      const now = performance.now() / 1000;
      this.notices = this.notices.filter(n => now - n.t < (n.d || 3));
      const sp = this.sprech;
      if (sp.aktiv && sp.zeile && sp.zeile.offen && performance.now() - sp.tFrame > 1500 && sp.zeile.schliessen) sp.zeile.schliessen();   // kein Spielbild (Lobby, Menü): eine unsichtbare Textzeile bliebe sonst offen
      if (sp.aktiv && sp.zeile && sp.zeile.offen && sp.zeile.schliessen && window.Client && Client.eingabeFrei && !Client.eingabeFrei()) sp.zeile.schliessen();   // ein Overlay (Menü, Minispiel, Terminal-Zusehen) ging auf: die Zeile schließt
    },

    // ---------------------------------------------------------------- Haupt-Zeichnen
    draw(ctx, view) {
      this.bodenOben = null;   // AUS-02 Nacharbeit: Oberkante des Boden-Panels dieses Frames (drawCombatHud setzt sie); ohne Panel bleibt das Siegel an der alten Stelle
      const st = view.state;
      if (!st || st.phase === 'lobby' || !view.me) return;
      const inConsole = !!view.me.console;
      if (!inConsole) {
        if (view.self.zone === 'away') this.drawAwayHud(ctx, view); else this.drawShipHud(ctx, view);
        const objBottom = this.drawObjectives(ctx, view);
        let planY = (objBottom || 30) + 2;
        Net.guard('Hud.abenteuerStreifen', () => { planY = this.drawAbenteuerStreifen(ctx, planY); });   // SUND-04b D: laufendes Abenteuer direkt unter den Zielen, davor die Planungszeile verschiebt sich
        Net.guard('Hud.planningLine', () => this.drawPlanningLine(ctx, view, planY));   // S2
        this.drawInteraction(ctx, view);
        this.drawCarry(ctx, view);
        const radioBottom = this.drawRadio(ctx, view, false);
        let ey = radioBottom ? radioBottom + 3 : 6;
        Net.guard('Hud.escortStrip', () => { ey = this.drawEscortStrip(ctx, view, ey); });   // S2
        Net.guard('Hud.alliesStrip', () => { ey = this.drawAlliesStrip(ctx, view, ey); });   // EK4
        Net.guard('Hud.befehlStrip', () => { ey = this.drawBefehlStrip(ctx, view, ey); });   // EK4
      } else {
        this.drawRadio(ctx, view, true);
      }
      if (!inConsole) this.drawReactorHint(ctx, view);
      this.drawArrival(ctx);
      if (!inConsole) this.drawBarks(ctx, view);
      if ((this.sprech.aktiv || this.sprech.bots) && !inConsole) Net.guard('Hud.sprechspalte', () => this.zeichneSprechspalte(ctx, view));   // BOT-04 C2: Bot-Untertitel, Aufnahme, Textzeile zu Fuß (an der Konsole zeichnet client.js sie NACH der Konsole, sonst läge die Konsole darüber; ohne Bot-Sprache läuft nichts)
      this.drawOda(ctx, view, inConsole);
      if (st.gp && !inConsole && window.Gespraech) Net.guard('Hud.gespraech', () => window.Gespraech.fenster(ctx, st));   // SL2: Gespräch am Boden
      this.drawNotices(ctx, view);
      if (this.showCrew && !inConsole) this.drawCrew(ctx, view);
      if (st.wellen) Net.guard('Hud.wellen', () => this.drawWellen(ctx, view, inConsole));   // Bodenkampf: Wellen
      if (view.verlust) Net.guard('Hud.verlust', () => this.drawVerlust(ctx, view.verlust));   // EK4b: Verlust eines Verbündeten (soll wehtun)
    },

    // ---------------------------------------------------------------- Bodenkampf: Wellen
    // Snapshot wellen { k, s, n, ph, t, r, l } (shared/protocol.js); Ereignisse welle/welleGeschafft/wellenEnde setzt client.js
    // in wellenBanner/wellenErgebnis. Rekorde je Karte: wellenRekorde (localStorage, client.js).
    wellenBanner: null, wellenErgebnis: null, wellenRekorde: {},
    wechselSperre: null,   // AUS-02 B: { bis, dauer } in view.time; gesetzt vom Ereignis loadout (eigener Spieler), nur lokal, kein Snapshot-Feld
    loadoutStand: null,   // AUS-01 E: letzter ausruestungStand { slotzahl, slots } für die Boden-HUD-Leiste (client.js setzt ihn)
    wellenKarteName(k) {
      const P = window.Shared_Protocol || {};
      if (/^all:/.test(k || '')) { const z = this.allSzene(k.slice(4)); return 'All: ' + (z ? z.name : k.slice(4)); }   // W2 AP3b: Wellen All
      return (P.WELLEN_KARTEN_NAMEN && P.WELLEN_KARTEN_NAMEN[k]) || k || '–';
    },
    // W2 AP3b: Szenen von Wellen All (CONFIG.arena.szenen)
    allSzene(id) { return ((CFG.arena && CFG.arena.szenen) || []).find(z => z.id === id) || null; },
    drawWellen(ctx, view, inConsole) {
      const w = view.state.wellen;
      const t = performance.now();
      if (!inConsole) {
        // Kasten oben Mitte (oben rechts liegt die Orbit-/Transfer-Anzeige): Welle, verbleibende Gegner bzw. Countdown
        const bw = 150, bx = Math.round(VW / 2 - bw / 2), by = 4;
        R.backdrop(ctx, bx, by, bw, 30, 0.62);
        R.text(ctx, w.n ? 'WELLE ' + w.n : 'WELLEN', bx + 6, by + 4, { color: PAL.amber });
        R.text(ctx, this.fit(this.wellenKarteName(w.k), 70, 1), bx + bw - 6, by + 4, { color: PAL.panelLight, align: 'right' });
        let line, col = PAL.star;
        if (w.ph === 'kampf') { line = 'Gegner übrig: ' + w.r + (w.r > w.l ? ' (' + w.l + ' da)' : ''); col = w.r ? PAL.star : PAL.mint; }
        else if (w.ph === 'vorbereitung') { line = 'Rüstphase: Terminal'; col = PAL.amber; }
        else if (w.ph === 'countdown') { line = 'Welle 1 in ' + w.t + ' s'; col = PAL.amber; }
        else if (w.ph === 'pause') { line = 'Nächste Welle in ' + w.t + ' s'; col = PAL.mint; }
        else line = this.wellenErgebnis && this.wellenErgebnis.sieg ? 'Sieg!' : 'Runde vorbei';
        R.text(ctx, line, bx + 6, by + 17, { color: col });
      }
      // Banner Mitte oben: Countdown/Pause dauerhaft, Wellenbeginn kurz
      let big = null, sub = null, bc = PAL.amber;
      const all = /^all:/.test(w.k || '');   // W2 AP3b: Wellen All
      if (w.ph === 'vorbereitung') { big = 'RÜSTPHASE'; sub = 'Am Terminal im Meetingraum ausbauen, dann dort „Szene starten“'; }
      else if (w.ph === 'countdown') { big = 'WELLE 1 IN ' + w.t; sub = all ? 'Steuer, Ops, Captain, Technik auf Station' : 'Deckung suchen – sie kommen von den Eingängen'; }
      else if (w.ph === 'pause') { big = 'Welle ' + w.n + ' überstanden – nächste in ' + w.t + ' s'; sub = all ? 'Schilde geladen – Systeme reparieren' : 'Alle wieder auf den Beinen, Wunden versorgt'; bc = PAL.mint; }
      else if (w.ph === 'kampf' && this.wellenBanner && t - this.wellenBanner.t0 < 2600) { big = this.wellenBanner.text; sub = this.wellenBanner.sub; }
      if (big && w.ph !== 'ende' && !(w.ph === 'vorbereitung' && inConsole)) {   // Rüstphase an der Konsole: das Terminal hat den Startknopf, der Banner würde die Liste verdecken
        const scale = R.measure(big, 2) > VW - 40 ? 1 : 2;
        const bh = scale === 2 ? 34 : 26;
        R.backdrop(ctx, VW / 2 - (R.measure(big, scale) / 2 + 14), 52, R.measure(big, scale) + 28, bh, 0.6);
        R.text(ctx, big, VW / 2, 56, { color: bc, scale, align: 'center' });
        if (sub) R.text(ctx, sub, VW / 2, 56 + (scale === 2 ? 20 : 12), { color: PAL.panelLight, align: 'center' });
      }
      if (w.ph === 'ende') this.drawWellenErgebnis(ctx, view, w);
    },
    drawWellenErgebnis(ctx, view, w) {
      const e = this.wellenErgebnis && this.wellenErgebnis.karte === w.k && this.wellenErgebnis.seed === w.s ? this.wellenErgebnis : null;
      const x = 170, y = 60, bw = 300, bh = 220;
      ctx.fillStyle = 'rgba(11,14,26,0.55)'; ctx.fillRect(0, 0, VW, VH);
      R.panel(ctx, x, y, bw, bh, { style: 'brass' });
      R.text(ctx, e && e.sieg ? 'SIEG' : 'RUNDE VORBEI', VW / 2, y + 12, { color: e && e.sieg ? PAL.mint : PAL.amber, scale: 2, align: 'center' });
      R.text(ctx, this.wellenKarteName(w.k) + (e && e.sieg ? '' : ' · Seed ' + w.s), VW / 2, y + 32, { color: PAL.mint, align: 'center' });
      const welle = e ? e.welle : w.n;
      const rows = e && e.sieg ? [['Ergebnis', (((CFG.graben || {}).texte || {}).ergebnis_sieg) || 'Bunker gesprengt'], ['Zeit', fmtTime(e.zeit)], ['Versuche', String(e.versuche || 1)]]   // BOD-01: Siegbild des Grabenangriffs
        : [['Erreicht', 'Welle ' + welle + (welle > 1 ? ' (' + (welle - 1) + ' überstanden)' : '')], ['Zeit', e ? fmtTime(e.zeit) : '–']];
      let ly = y + 50;
      for (const [k, v] of rows) { R.text(ctx, k, x + 30, ly, { color: PAL.panelLight }); R.text(ctx, String(v), x + bw - 30, ly, { color: PAL.star, align: 'right' }); ly += 12; }
      ly += 4;
      R.text(ctx, 'ABSCHÜSSE', x + 30, ly, { color: PAL.brass }); ly += 12;
      const players = view.state.players || [];
      for (const [pid, name, n] of (e ? e.kills : [])) {
        const p = players.find(q => q.id === pid);
        const col = p ? PAL.players[p.color || 0] : PAL.star;
        R.text(ctx, String(name || '?').slice(0, 14) + (pid === view.pid ? ' (du)' : ''), x + 40, ly, { color: col });
        R.text(ctx, String(n), x + bw - 30, ly, { color: PAL.star, align: 'right' });
        ly += 11;
      }
      if (e && e.brocken) {   // W2 AP3b: Wellen All – Treffer durch Brocken
        const b = e.brocken;
        R.text(ctx, 'Brocken: Lerche ' + (b.lerche || 0) + ' · Gegner ' + (b.gegner || 0) + ' · Schüsse ' + ((b.schuesse || 0) + (b.strahlen || 0)), VW / 2, ly + 2, { color: PAL.panelLight, align: 'center' });
        ly += 12;
      }
      ly += 6;
      const rek = (this.wellenRekorde || {})[w.k];
      if (e && e.sieg) { /* kein Wellenrekord */ } else if (e && e.debug) R.text(ctx, 'Debug-Sprung – zählt nicht als Rekord', VW / 2, ly, { color: PAL.panelLight, align: 'center' });
      else if (e && e.rekordNeu) R.text(ctx, 'NEUER REKORD auf dieser Karte!', VW / 2, ly, { color: PAL.amber, align: 'center' });
      else if (rek) R.text(ctx, 'Rekord hier: Welle ' + rek.welle + ' · ' + fmtTime(rek.zeit), VW / 2, ly, { color: PAL.panelLight, align: 'center' });
      R.text(ctx, 'Zurück in die Lobby in ' + w.t + ' s', VW / 2, y + bh - 40, { color: PAL.panelLight, align: 'center' });
      R.button(ctx, VW / 2 - 70, y + bh - 26, 140, 18, 'Zur Lobby', { hotkey: 'Enter', onClick: () => view.actions.wellenLobby && view.actions.wellenLobby() });
    },

    // §21.2: Titel und Ziele der HUD-Liste: die fokussierte Mission aus dem Missionsbuch (Planungstisch), ohne Fokus die laufende. drawObjectives und die Trainingsliste an der Konsole (training-hud.js) lesen dieselbe Quelle.
    zieleVon(st) {
      const mi = (st && st.mission) || {};
      const book = mi.book, fe = book && book.focus != null && Array.isArray(book.entries) ? book.entries.find(e => e.id === book.focus) : null;
      // Server liefert focusTitle/focusObjectives (immer, klein) – sonst aus dem zwischengespeicherten Buch
      const srvFocus = Array.isArray(mi.focusObjectives) ? mi.focusObjectives : null;
      const focusObjs = srvFocus || (fe && Array.isArray(fe.objectives) && fe.objectives.length ? fe.objectives : null);
      const objs = focusObjs || (mi.active && Array.isArray(mi.active.objectives) && mi.active.objectives.length ? mi.active.objectives : mi.objectives) || [];
      const title = srvFocus ? (mi.focusTitle || (mi.active && mi.active.title)) : fe && fe.title ? fe.title : (mi.active && mi.active.title);
      const q = { title, objs };
      return typeof window !== 'undefined' && window.TrainingHud ? window.TrainingHud.ziele(st, q) : q;   // TRA-01 Nacharbeit S3: im Training die Liste des Buchs, nach dem Abschluss bis zum Neustart die abgehakte (training-hud.js)
    },
    drawObjectives(ctx, view) {
      const st = view.state;
      const alert = (st.ship && st.ship.alert) || 'normal';
      const t = view.time;
      const lampCol = alert === 'red' ? PAL.red : alert === 'yellow' ? PAL.warn : PAL.moss;
      const on = alert === 'normal' || Math.floor(t * (alert === 'red' ? 2 : 1)) % 2 === 0;
      const label = alert === 'red' ? 'ALARM ROT' : alert === 'yellow' ? 'ALARM GELB' : 'NORMALBETRIEB';
      const { title, objs, rest } = this.zieleVon(st);
      const lines = [];
      // M1: Ort und aktiver Auftrag als Kopfzeilen
      if (st.world) {
        const dock = st.ship && st.ship.dockedAt;
        lines.push({ text: R.locName(st, R.worldOf(st).location) + (dock ? ' · angedockt' : ''), head: true, color: PAL.mint });
      }
      if (title) for (const l of R.wrap(title, 180, 1).slice(0, 1)) lines.push({ text: l, head: true, color: PAL.amber });
      for (const o of objs) {
        const wrapped = R.wrap(o.text, 172, 1);
        wrapped.forEach((l, i) => lines.push({ text: l, first: i === 0, done: o.done, optional: o.optional }));
      }
      if (rest) lines.push({ text: rest, head: true, color: PAL.mint });   // nach dem Training-Abschluss: „Abzeichen erreicht · Neustart in N s“
      const h = 16 + Math.min(lines.length, 9) * 10 + (lines.length ? 4 : 0);
      R.backdrop(ctx, 4, 4, 192, h, 0.62);
      ctx.fillStyle = on ? lampCol : '#2A303A';
      ctx.beginPath(); ctx.arc(12, 11, 4, 0, Math.PI * 2); ctx.fill();
      if (on && alert !== 'normal') { ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(10, 8, 2, 2); }
      R.text(ctx, label, 20, 7, { color: lampCol });
      let y = 20;
      for (const l of lines.slice(0, 9)) {
        if (l.head) { R.text(ctx, l.text, 8, y, { color: l.color }); y += 10; continue; }
        if (l.first) {
          ctx.strokeStyle = l.done ? PAL.moss : PAL.panelLight; ctx.lineWidth = 1;
          ctx.strokeRect(8.5, y + 0.5, 6, 6);
          if (l.done) { ctx.fillStyle = PAL.moss; ctx.fillRect(10, y + 2, 3, 3); }
        }
        R.text(ctx, l.text, 18, y, { color: l.done ? '#6E8A6A' : l.optional ? PAL.panelLight : PAL.star });
        y += 10;
      }
      return 4 + h;   // S2: Unterkante (Planungszeile darunter)
    },

    // M3a: 14 Systeme als 7×2-Raster (Kürzel Art+Seite, Zustand über Farbe/Muster), Reparaturliste = Bernstein-Strich
    drawSystems(ctx, view, x, y) {
      const st = view.state;
      const ship = st.ship || {};
      const sys = ship.systems || {};
      const queued = {};
      for (const q of ship.repairQueue || []) if (q && q.system) queued[q.system] = q;
      if (ship.priority) queued[ship.priority] = queued[ship.priority] || { mode: 'flick' };
      const t = view.time;
      HUD_ROWS.forEach((row, ri) => row.forEach((s, i) => {
        const off = ship.offline && ship.offline[s];
        const state = off ? 'offline' : (sys[s] || 'ok');
        const fr = R.fragileOf(st, s);
        const bx = x + i * 16, by = y + ri * 15;
        const blink = state === 'broken' && Math.floor(t * 3) % 2 === 0;
        ctx.fillStyle = state === 'broken' ? (blink ? '#5A1E1A' : '#2A1514') : state === 'damaged' ? '#4A3E16' : state === 'offline' ? '#2A2240' : fr ? '#3A2414' : 'rgba(21,27,43,0.85)';
        ctx.fillRect(bx, by, 15, 13);
        if (state === 'damaged') R.hatch(ctx, bx, by, 15, 13, 'rgba(242,201,76,0.35)', 4);
        if (state === 'broken') R.crossX(ctx, bx, by, 15, 13, 'rgba(224,71,60,0.7)', 1);
        if (fr && state !== 'broken') R.tape(ctx, bx, by, 15, 13);
        const col = R.stateColor(state, fr);
        ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, by + 0.5, 14, 12);
        R.text(ctx, SYS_CODE[s] || '?', bx + 8, by + 3, { color: state === 'ok' && !fr ? PAL.mint : col, align: 'center' });
        if (queued[s]) { ctx.fillStyle = PAL.amber; ctx.fillRect(bx + 2, by + 12, 11, 1); }
      }));
    },

    drawShieldMini(ctx, view, x, y) {
      const st = view.state;
      const cur = (st.ship && st.ship.shields && st.ship.shields.current) || [0, 0, 0, 0];
      const capA = (st.ship && st.ship.shields && st.ship.shields.cap) || null;
      // Schiffssymbol (Bug rechts) mit 4 Sektor-Balken; M3a: über cap = dunkelrot (½), cap 0 = rot
      ctx.fillStyle = PAL.panelLight;
      ctx.beginPath(); ctx.moveTo(x + 14, y + 6); ctx.lineTo(x + 4, y + 2); ctx.lineTo(x + 4, y + 10); ctx.closePath(); ctx.fill();
      const maxS = (CFG.shields && CFG.shields.maxPerSector) || 4, ps = maxS > 4 ? 2 : 3, pl = maxS > 4 ? 1 : 2;   // SYS-01 B2: Segmente aus der Config; ab Kappe 5 (Pool 8: Kappe 8) enger (Schritt 2, Länge 1), damit das Mini gleich hoch bleibt
      let capNow = maxS;
      const pips = (n, px, py, vertical, sec) => {
        capNow = capA ? +capA[sec] : maxS;
        for (let k = 0; k < maxS; k++) {
          ctx.fillStyle = k < n ? PAL.mint : k >= capNow ? (capNow <= 0 ? PAL.red : '#6A4A1A') : '#2E3A4A';
          if (vertical) ctx.fillRect(px, py + k * ps, 2, pl); else ctx.fillRect(px + k * ps, py, pl, 2);
        }
      };
      // SYS-03 C1: bei Kappe 8 sind die Leisten 16 px lang (bei 6: 12): Bug/Heck rücken um ex nach außen, die Seiten-Leisten bleiben mittig über dem Schiff, Leisten mittig zur Schiffsachse
      const ex = Math.max(0, (maxS * ps - 12) / 2), vy = maxS > 4 ? y + 7 - maxS * ps / 2 : y + 1;
      pips(cur[0] || 0, x + 17 + ex, vy, true, 0);   // Bug rechts
      pips(cur[2] || 0, x - ex, vy, true, 2);        // Heck links
      pips(cur[3] || 0, x + 3 - ex, y - 3, false, 3);   // Backbord oben
      pips(cur[1] || 0, x + 3 - ex, y + 13, false, 1);  // Steuerbord unten
    },

    WAFFE_NAME, WAFFE_KURZ, SLOT_ITEMS, ITEM_INFO, ZS_TEXT, waffeIcon, HUD_LAYOUT, aktiverSlot,
    drawShipHud(ctx, view) {
      const st = view.state;
      const ship = st.ship || {};
      const x0 = VW - 7 * 16 - 4;
      // SYS-03 E (Kai: „brauchen wir nicht“): Hüllen-Symbol, Zonenbalken und Sauerstoff entfallen; es bleiben Marken links und Schildmini rechts in einer Kopfzeile
      const L = HUD_LAYOUT;
      R.backdrop(ctx, x0 - 4, L.top, 7 * 16 + 6, L.kopfH, 0.62);
      this.drawShieldMini(ctx, view, x0 + 90, L.shieldY);
      const inv = st.inventory || {};
      if (!(window.TrainingHud && window.TrainingHud.laeuft(st))) {   // im Training ohne Marken (kein Handel, keine Wirkung)
        R.icon(ctx, 'marks', x0 + 6, L.marksY + 3);
        R.text(ctx, (inv.marks || 0) + ' Marken', x0 + 14, L.marksY, { color: PAL.brass });
      }
      // M3a: Raumname über Maps.roomAt (oben links unter den Aufträgen wäre zu voll -> unter dem Systemraster)
      const tx = Math.floor(view.self.x / TILE), ty = Math.floor(view.self.y / TILE);
      const rn = roomOf(tx, ty, view.state);
      const rw = Math.max(7 * 16 + 6, R.measure(rn, 1) + 8);
      R.backdrop(ctx, VW - 2 - rw, L.roomY, rw, 11, 0.62);
      R.text(ctx, rn, VW - 6, L.roomY + 2, { color: PAL.star, align: 'right' });
      this.drawJumpLine(ctx, view, L.jumpY);
      // PAN-01 B (Feedback 1): der Mini-Schiffsplan unten rechts im Schiffsinnern entfällt (Decksplan nur noch in den Konsolen Captain/Technik)
      this.drawEdgeArrows(ctx, view);
    },

    // B3: Sprungstatus unter dem Raumnamen (Ziel, Abstand zum Sprungpunkt ship.jump.d, bereit). -> Höhe der Zeile (0 = keine)
    jumpLineH: 0,
    drawJumpLine(ctx, view, y) {
      const st = view.state, j = (st.ship && st.ship.jump) || {};
      this.jumpLineH = 0;
      if (st.phase === 'lobby') return 0;
      if (j.reise) {   // Schnellsprung unterwegs
        const txt = 'SCHNELLSPRUNG ' + (j.reise.i + 1) + '/' + j.reise.n + ' · ' + Math.round((j.reise.p || 0) * 100) + ' % · Steuer: G bricht ab';
        const w = R.measure(txt, 1) + 8;
        R.backdrop(ctx, VW - 2 - w, y - 1, w, 11, 0.62);
        R.text(ctx, txt, VW - 6, y, { color: PAL.mint, align: 'right' });
        this.jumpLineH = 12;
        return 12;
      }
      if (!j.dest) return 0;
      const r = (CFG.sektoren && CFG.sektoren.sprungpunktRadius) || 250;
      let txt, col;
      if (j.ready) { txt = 'SPRUNG BEREIT → ' + R.locName(st, j.dest); col = PAL.mint; }
      else if (j.d != null && j.blockedReason && /^Sprungpunkt/.test(j.blockedReason)) { txt = 'SPRUNGPUNKT ' + R.locName(st, j.dest) + ': ' + j.d + ' m'; col = PAL.amber; }
      else if (j.d != null && j.d <= r) { txt = 'AM SPRUNGPUNKT → ' + R.locName(st, j.dest); col = PAL.mint; }
      else { txt = 'SPRUNG → ' + R.locName(st, j.dest) + (j.charge > 0 && !j.blockedReason ? ' · lädt ' + Math.round(j.charge * 100) + ' %' : ''); col = PAL.star; }
      const w = R.measure(txt, 1) + 8;
      R.backdrop(ctx, VW - 2 - w, y - 1, w, 11, 0.62);
      R.text(ctx, txt, VW - 6, y, { color: col, align: 'right' });
      this.jumpLineH = 12;
      return 12;
    },

    // M1: Reaktor überladen / offline – Anzeige und Neustart-Hinweise (§6)
    drawReactorHint(ctx, view) {
      const st = view.state;
      const r = (st.ship && st.ship.reactor) || {};
      const onShip = view.self.zone === 'ship';
      const x = VW - 232, y = (onShip ? HUD_LAYOUT.hintY + this.jumpLineH : 50), w = 228;
      if (r.state === 'overload') {
        const left = +r.overloadLeft || 0;
        const warn = left <= 30;
        R.backdrop(ctx, x, y, w, 14, 0.75);
        const col = warn && Math.floor(view.time * 2) % 2 ? PAL.red : PAL.amber;
        R.text(ctx, 'REAKTOR ÜBERLADEN · ' + fmtTime(left), x + 4, y + 3, { color: col });
        R.text(ctx, warn ? 'gleich Abschaltung!' : '+4 Energie', x + w - 4, y + 3, { color: col, align: 'right' });
        return;
      }
      if (r.state !== 'offline') return;
      const sw = r.switches || {};
      const h = 46;
      R.backdrop(ctx, x, y, w, h, 0.82);
      ctx.strokeStyle = Math.floor(view.time * 2) % 2 ? PAL.red : '#7A2A24'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      R.text(ctx, 'REAKTOR OFFLINE · Notstrom', x + 5, y + 3, { color: PAL.red });
      R.text(ctx, 'Neustart: Schalter A (oben) und B (unten)', x + 5, y + 13, { color: PAL.star });
      R.text(ctx, 'im Maschinenraum gleichzeitig halten', x + 5, y + 22, { color: PAL.star });
      R.text(ctx, 'A', x + 5, y + 33, { color: sw.A ? PAL.mint : PAL.panelLight });
      ctx.fillStyle = sw.A ? PAL.mint : '#2E3A4A'; ctx.fillRect(x + 13, y + 33, 7, 7);
      R.text(ctx, 'B', x + 26, y + 33, { color: sw.B ? PAL.mint : PAL.panelLight });
      ctx.fillStyle = sw.B ? PAL.mint : '#2E3A4A'; ctx.fillRect(x + 34, y + 33, 7, 7);
      R.bar(ctx, x + 48, y + 35, w - 54, 5, +r.restartProgress || 0, PAL.mint);
    },

    drawAwayHud(ctx, view) {
      const st = view.state;
      const ship = st.ship || {};
      const me = view.me;
      const away = st.away || {};
      const alert = ship.alert || 'normal';
      // Schiffsstatus-Mini oben rechts
      const x0 = VW - 116;
      R.backdrop(ctx, x0 - 4, 2, 118, 44, 0.62);
      R.text(ctx, 'LERCHE', x0, 5, { color: PAL.brass });
      const ac = alert === 'red' ? PAL.red : alert === 'yellow' ? PAL.warn : PAL.moss;
      ctx.fillStyle = ac; ctx.beginPath(); ctx.arc(x0 + 48, 8, 3, 0, Math.PI * 2); ctx.fill();
      R.text(ctx, alert === 'red' ? 'Alarm rot' : alert === 'yellow' ? 'Alarm gelb' : 'normal', x0 + 54, 5, { color: ac });
      zonenAnzeige(ctx, x0, 17, 80, ship);   // SYS-01 A1c: Lage der Zonen mit Text, ohne Hull-Icon (es gibt keine Hülle mehr)
      this.drawShieldMini(ctx, view, x0 + 84, 18);
      const tr = (ship.systems && ship.systems.transfer) || 'ok';
      R.icon(ctx, 'transfer', x0 + 6, 37, { color: STATE_COL[tr] });
      R.text(ctx, 'Transfer ' + ({ ok: 'ok', damaged: 'beschädigt', broken: 'kaputt' }[tr] || tr), x0 + 14, 34, { color: STATE_COL[tr] });

      Net.guard('Hud.personen', () => this.drawPersonen(ctx, view, 50));   // W2 AP6: Personen-Liste + Randpfeil

      // HP + Hinweise unten links (M2: auf v2-Karten Schildsegmente statt HP)
      let topY = VH - 44;
      if (Array.isArray(me.sh)) topY = this.drawCombatHud(ctx, view);
      else {
        const hp = me.hp == null ? 100 : me.hp;
        R.backdrop(ctx, 4, VH - 44, 166, 40, 0.62);
        R.text(ctx, 'HP', 8, VH - 40, { color: PAL.star });
        R.bar(ctx, 24, VH - 39, 100, 6, hp / ((CFG.player && CFG.player.hp) || 100), hp < 40 ? PAL.red : PAL.moss);
        R.text(ctx, Math.round(hp) + '', 130, VH - 40, { color: PAL.star });
        let y = VH - 28;
        R.text(ctx, 'Q: Markierung (Maus)', 8, y, { color: PAL.amber }); y += 10;
        R.text(ctx, 'Leertaste/Klick: Blaster', 8, y, { color: PAL.panelLight });
      }
      if (away.kuppelUntil && st.time < away.kuppelUntil) {
        R.text(ctx, 'Schildkuppel aktiv ' + Math.ceil(away.kuppelUntil - st.time) + ' s', 8, topY - 16, { color: PAL.mint });
      }
      if (away.sensorUntil && st.time < away.sensorUntil) R.text(ctx, (R.isV2(st) ? 'Sensor: Gegner sichtbar ' : 'Sensor: Drohnen sichtbar ') + Math.ceil(away.sensorUntil - st.time) + ' s', 8, topY - 6, { color: PAL.amber });
      const map = R.mapFor('away', st);
      const mc = map.w > 48 || map.h > 30 ? 2 : 3;   // B1: große gebaute Karten kleiner
      R.drawMiniPlan(ctx, view, VW - map.w * mc - 6, VH - map.h * mc - 6, { zone: 'away', cell: mc });
      // M1: Wrack-Hinweise (Bergung, Hohlraum) und Plan-Pins dieser Karte
      const pins = ((st.plan && st.plan.pins) || []).filter(p => p.map === map.id);
      let hy = VH - map.h * mc - 20;
      if (map.id === 'wreck') {
        const sal = away.salvage || [];
        const hv = away.hollow;
        const lines = ['WRACK „ZAUNKÖNIG“', 'Bergung ' + sal.filter(s => s.done).length + '/' + sal.length + ' (E halten am Container)',
          !hv ? 'Hohlraum: ? – Weitscan aus dem Orbit' : hv.open ? 'Hohlraum geöffnet' : hv.marked ? 'Hohlraum markiert: E 4 s halten' : 'Hohlraum: ? – Weitscan aus dem Orbit'];
        if (pins.length) lines.push('Plan-Pins: ' + pins.length);
        hy = VH - map.h * 3 - 12 - lines.length * 10;
        R.backdrop(ctx, VW - 196, hy - 2, 192, lines.length * 10 + 4, 0.7);
        lines.forEach((l, i) => R.text(ctx, l, VW - 192, hy + i * 10, { color: i === 0 ? PAL.brass : hv && hv.marked && !hv.open && i === 2 ? PAL.amber : PAL.star }));
      } else if (map.id === 'kesh') {
        // M2: Kesh-Lage (Tor, Tafel, Störrelais)
        const jam = away.jammers || [];
        const open = !!(away.vault && away.vault.open);
        const lines = [['MOND KESH · ARCHIV', PAL.brass],
          [open ? 'Tor zum Gewölbe: offen' : 'Tor: 2 Schlüssel gleichzeitig drehen', open ? PAL.mint : PAL.star],
          [away.tablet && away.tablet.taken ? 'Tafel: geborgen – zurück zu den Pads' : 'Tafel: im Gewölbe', away.tablet && away.tablet.taken ? PAL.amber : PAL.star]];
        if (jam.length) lines.push(['Störrelais aus: ' + jam.filter(j => j.off).length + '/' + jam.length, jam.every(j => j.off) ? PAL.mint : PAL.panelLight]);
        if (pins.length) lines.push(['Plan-Pins: ' + pins.length, PAL.panelLight]);
        hy = VH - map.h * 3 - 12 - lines.length * 10;
        R.backdrop(ctx, VW - 196, hy - 2, 192, lines.length * 10 + 4, 0.7);
        lines.forEach((l, i) => R.text(ctx, l[0], VW - 192, hy + i * 10, { color: l[1] }));
      } else if (R.isBuehne(map)) {
        // B1: gebaute Karte – Alarm, Countdown der Ladung (away.cd), offene Anker
        const lines = [];
        if (away.al) lines.push(['ALARM – Besatzung gewarnt', Math.floor(view.time * 2) % 2 ? PAL.red : '#FF8A7A']);
        if (away.cd) {
          const a = map.anker && map.anker[away.cd.i];
          lines.push(['LADUNG SCHARF · ' + Math.ceil(+away.cd.t || 0) + ' s', Math.floor(view.time * 4) % 2 ? PAL.red : PAL.amber]);
          // gut sichtbarer Countdown oben mittig (away.cd { i, t })
          const txt = 'LADUNG SCHARF ' + Math.ceil(+away.cd.t || 0) + ' s';
          const w = R.measure(txt, 2) + 16;
          R.backdrop(ctx, Math.round(VW / 2 - w / 2), 4, w, 22, 0.8);
          R.text(ctx, txt, VW / 2, 8, { color: Math.floor(view.time * 4) % 2 ? PAL.red : PAL.amber, align: 'center', scale: 2 });
        }
        for (const w of R.fallenLaufend(st)) lines.push([w.name + ' · ' + w.rest + ' s', w.art === 'feld' ? (Math.floor(view.time * 2) % 2 ? PAL.red : '#FF8A7A') : PAL.warn]);   // ITM-01 E: Druckverlust, gesperrte Schotts (Restzeit)
        const cnt = {};
        (map.anker || []).forEach((a, i) => {
          if (['terminal', 'sprengpunkt', 'beute', 'fund', 'zelle', 'abbau'].indexOf(a[1]) < 0) return;
          const z = R.ankerZustand(map, st, i);
          if (a[1] === 'abbau' && z === 'leer') return;   // GEL-03 A2: kein Vorkommen in dieser Runde zählt nicht mit
          const c = cnt[a[1]] || (cnt[a[1]] = [0, 0]); c[1]++;
          if (['geladen', 'zerstoert', 'leer', 'genommen', 'offen', 'abgebaut'].indexOf(z) >= 0) c[0]++;
          if (a[1] === 'terminal' && z === 'laedt') c.laedt = true;
        });
        if (!away.oz) for (const r of Object.keys(cnt)) lines.push([(R.ANKER_NAME[r] || r) + ': ' + cnt[r][0] + '/' + cnt[r][1] + (cnt[r].laedt ? ' · lädt' : ''), cnt[r][0] === cnt[r][1] ? PAL.mint : PAL.star]);
        const erzL = erzImLager(st);
        if (erzL > 0) lines.push(['Erz: ' + erzL, PAL.star]);   // GEL-03 Nacharbeit HUD, WRK-01 A2: Erz im Frachtraum unter dem Zielzähler (aus fracht.mb)
        if (pins.length) lines.push(['Plan-Pins: ' + pins.length, PAL.panelLight]);
        if (lines.length) {
          hy = VH - map.h * mc - 12 - lines.length * 10;
          R.backdrop(ctx, VW - 196, hy - 2, 192, lines.length * 10 + 4, 0.7);
          lines.forEach((l, i) => R.text(ctx, l[0], VW - 192, hy + i * 10, { color: l[1] }));
        }
      } else if (pins.length) {
        R.backdrop(ctx, VW - 130, hy - 2, 126, 12, 0.7);
        R.text(ctx, 'Plan-Pins: ' + pins.length + ' (Tisch)', VW - 126, hy, { color: PAL.panelLight });
      }
      // Fadenkreuz an der Maus
      if (view.mouse && view.mouse.x >= 0) {
        const mx = Math.round(view.mouse.x), my = Math.round(view.mouse.y);
        ctx.fillStyle = PAL.mint;
        ctx.fillRect(mx - 5, my, 3, 1); ctx.fillRect(mx + 3, my, 3, 1); ctx.fillRect(mx, my - 5, 1, 3); ctx.fillRect(mx, my + 3, 1, 3);
        // BOD-02 P2: Zielfenster der Lanze – Balken 0–100 % mit Marke bei Fensterbeginn, ab dort BEREIT (Loslassen schießt, bei Fensterende von selbst)
        const lm = view.me;
        if (lm && lm.zone === 'away' && lm.wf === 'lanze' && +lm.ch > 0 && R.lanzeFenster) {
          const z = R.lanzeFenster(), bereit = R.lanzeBereit(lm.ch), frac = Math.max(0, Math.min(1, +lm.ch / 100));
          const bw = 30, bx = mx - bw / 2, by = my + 12;
          ctx.fillStyle = 'rgba(11,14,26,0.8)'; ctx.fillRect(bx - 1, by - 1, bw + 2, 6);
          ctx.fillStyle = bereit ? '#FF5A4A' : '#8A2F26'; ctx.fillRect(bx, by, Math.round(bw * frac), 4);
          ctx.fillStyle = '#FFFFFF'; ctx.fillRect(bx + Math.round(bw * z.min / z.max), by - 2, 1, 8);
          if (bereit) R.text(ctx, 'BEREIT', mx, by + 8, { color: Math.floor(view.time * 12) % 2 ? '#FFFFFF' : PAL.red, align: 'center' });
        }
      }
    },

    // M2: Kampf v2 – eigene Schildsegmente, Deckung/Flanke, Team-Schilde, Medipack, Verwundet-Anzeige.
    // Rückgabe: Oberkante des Panels (für Zusatzzeilen darüber).
    drawCombatHud(ctx, view) {
      const st = view.state, me = view.me, t = view.time;
      const sh = me.sh || [0, 3];
      const team = (st.players || []).filter(p => p.id !== me.id && p.zone === 'away' && p.connected !== false);
      const crouched = !!me.cr && !me.downed;   // §15
      const waffeZeile = me.wf != null;   // B2: Waffe mit Hitze (Snapshot wf/ht/ov/ch/wu)
      const zsZeile = !!(me.bt || (me.zs && me.zs !== 'ok' && me.zs !== 'verwundet'));
      // BOD-02 P4: in einer Stellung (Sicht 16) bzw. auf dem Posten (22) steht eine dezente Zeile; abgeleitet aus Karte + eigener Position (kein Snapshot-Feld)
      const sichtN = R.sichtVon && !me.downed ? R.sichtVon(R.mapFor('away', st), me) : 0;
      const stelleZeile = sichtN > (+(CFG.awayCombat && CFG.awayCombat.sightTiles) || 10);
      const slotZeile = waffeZeile && !!(this.loadoutStand && this.loadoutStand.slotzahl > 0);   // AUS-01 E: Loadout-Leiste (Stand vom Server, kein Snapshot-Feld)
      const h = 44 + team.length * 11 + (crouched ? 11 : 0) + (waffeZeile ? 12 : 0) + (slotZeile ? 12 : 0) + (zsZeile ? 11 : 0) + (stelleZeile ? 11 : 0);
      const y0 = VH - h - 4;
      this.bodenOben = y0;
      R.backdrop(ctx, 4, y0, 170, h, 0.68);   // schmal genug, dass die ODA-Box (unten mittig) nichts verdeckt
      // Schild
      R.text(ctx, 'SCHILD', 8, y0 + 5, { color: R.SHIELD_COL });
      R.drawShieldPips(ctx, 46, y0 + 3, sh[0], sh[1], me.downed ? 0 : (+me.shR || 0), 12, 3);
      // B2: Wunden-Pip im Raster der Schildsegmente (Spieler: 1 Wunde; fällt = 0)
      let wx = 46 + sh[1] * 15;
      if (waffeZeile && window.IconsB && typeof IconsB.wundenPips === 'function') {
        const wm = Math.max(1, +me.wm || 1), wn = me.downed || (me.zs && me.zs !== 'ok') ? 0 : (me.wn != null ? +me.wn : wm);
        wx += 2 + IconsB.wundenPips(ctx, wx + 2, y0 + 3, wn, wm, 12, 3);
      }
      const mx = wx + 8;
      // Medipack-Symbol. ITM-01 F: nur ohne Slot-Leiste; die Zelle „Medi ×n“ der Leiste zeigt dieselbe Ladungszahl (medkit > 0 gibt es nur mit Medipack im wirksamen Slot, server/sim/medipack.js ausgeben),
      // die Zeile hier wäre die Doppelung. Ohne Loadout-Stand (Leiste fehlt, z. B. vor der ersten Serverantwort) bleibt sie als Rückfall.
      if (slotZeile) { /* Leiste zeigt das Medipack */ } else if (me.medkit) {
        if (!R.art('drawItem', 'drawItem:medipack', [ctx, 'medipack', mx + 6, y0 + 9, { time: t }])) {
          ctx.fillStyle = PAL.star; ctx.fillRect(mx, y0 + 3, 12, 12);
          ctx.fillStyle = PAL.red; ctx.fillRect(mx + 5, y0 + 5, 2, 8); ctx.fillRect(mx + 2, y0 + 8, 8, 2);
        }
        R.text(ctx, 'Medi ×' + Math.max(0, Math.floor(+me.medkit || 0)), mx + 15, y0 + 5, { color: PAL.star });
      } else {
        ctx.strokeStyle = '#4A5260'; ctx.lineWidth = 1; ctx.strokeRect(mx + 0.5, y0 + 3.5, 11, 11);
      }
      // Deckung / Flanke bzw. Verwundet
      let y = y0 + 20;
      if (waffeZeile) { this.drawWaffeZeile(ctx, view, 8, y); y += 12; }
      if (slotZeile) { this.drawSlotZeile(ctx, view, 8, y); y += 12; }
      if (zsZeile) {
        const id = me.bt ? 'betaeubt' : me.zs;
        R.statusIcon(ctx, id, 14, y + 3);
        R.text(ctx, ZS_TEXT[id] || id, 24, y, { color: PAL.warn });
        y += 11;
      }
      if (stelleZeile) {
        R.text(ctx, (sichtN >= 22 ? 'POSTEN' : 'STELLUNG') + ' · Sicht ' + sichtN, 8, y, { color: PAL.mint });
        y += 11;
      }
      if (me.downed) {
        const b = me.bleed != null ? fmtTime(Math.ceil(me.bleed)) : '–';
        R.text(ctx, 'VERWUNDET · Rückholung in ' + b, 8, y, { color: Math.floor(t * 2) % 2 ? PAL.red : '#FF8A7A' });
      } else {
        const cv = +me.cv || 0;
        const lab = cv >= 2 ? 'VOLL' : cv === 1 ? 'HALB' : 'KEINE';
        const col = cv >= 2 ? PAL.mint : cv === 1 ? PAL.amber : PAL.panelLight;
        R.text(ctx, 'DECKUNG:', 8, y, { color: PAL.panelLight });
        R.text(ctx, lab, 56, y, { color: col });
        if (me.fl) {
          const on = Math.floor(t * 4) % 2 === 0;
          ctx.fillStyle = on ? PAL.red : '#7A2420'; ctx.fillRect(90, y - 2, 82, 11);
          R.text(ctx, 'FLANKE OFFEN', 131, y, { color: PAL.star, align: 'center', shadow: false });
        }
        if (crouched) {
          // §15: Duck-Zustand gut sichtbar, mit Taste zum Aufstehen
          y += 11;
          ctx.fillStyle = 'rgba(127,243,255,0.18)'; ctx.fillRect(6, y - 2, 166, 11);
          R.text(ctx, 'GEDUCKT – C: aufstehen', 8, y, { color: R.SHIELD_COL || PAL.mint });
        }
      }
      y += 11;
      // Team-Schilde
      for (const p of team) {
        const col = PAL.players[p.color || 0];
        R.shape(ctx, R.SHAPES[p.color || 0], 12, y + 4, 7, col);
        R.text(ctx, String(p.name || '?').slice(0, 9), 19, y, { color: col });
        const ps = Array.isArray(p.sh) ? p.sh : null;
        if (p.zs && p.zs !== 'ok' && p.zs !== 'verwundet') { R.statusIcon(ctx, p.zs, 88, y + 4); R.text(ctx, (ZS_TEXT[p.zs] || p.zs).split(' ')[0], 96, y, { color: PAL.warn }); }
        else if (p.downed) R.text(ctx, 'VERWUNDET' + (p.bleed != null ? ' ' + Math.ceil(p.bleed) + ' s' : ''), 82, y, { color: PAL.red });
        else if (ps) R.drawShieldPips(ctx, 82, y + 1, ps[0], ps[1], +p.shR || 0, 7, 2);
        if (p.medkit && !p.downed) { ctx.fillStyle = PAL.star; ctx.fillRect(ps ? 82 + ps[1] * 9 + 4 : 150, y + 1, 7, 7); ctx.fillStyle = PAL.red; ctx.fillRect((ps ? 82 + ps[1] * 9 + 4 : 150) + 3, y + 2, 1, 5); ctx.fillRect((ps ? 82 + ps[1] * 9 + 4 : 150) + 1, y + 4, 5, 1); }
        y += 11;
      }
      R.text(ctx, me.downed ? 'Klick: Pistole · Q: Markieren' : this.bodenHilfe(waffeZeile && slotZeile && me.zs !== 'gefangen'), 8, y, { color: PAL.panelLight });
      if (me.downed) this.drawDownedBanner(ctx, view);
      return y0;
    },
    // AUS-02 B: Hilfezeile am Boden. Mit Slot-Leiste und mindestens zwei belegten Slots steht die Waffentaste vorn (echte, ggf. umbelegte Tasten); sonst wie bisher.
    // Nacharbeit: gefangen (Server lehnt den Wechsel ab) und downed (eigener Text im Aufrufer) zeigen den Waffenhinweis nicht – der Aufrufer übergibt dann false.
    bodenHilfe(slotZeile) {
      const s = this.loadoutStand;
      const belegt = slotZeile && s ? (s.slots || []).slice(0, Math.min(3, s.slotzahl | 0)).filter(Boolean).length : 0;
      if (belegt < 2) return 'Klick feuern · Q Mark. · C ducken';
      return this.slotKappe(0) + '-' + this.slotKappe(Math.min(3, s.slotzahl | 0) - 1) + ' Slot · Q Mark. · C ducken';
    },
    // AUS-02 B: Taste des Slots (0..2) aus dem Tastenregister (umbelegt zeigt die neue Taste), sonst die Ziffer
    slotKappe(i) {
      try { const T = window.Tasten; const k = T && T.kappe ? T.kappe('boden.slot' + (i + 1)) : null; if (k && k !== '–') return k; } catch (e) { /* Ziffer */ }
      return String(i + 1);
    },
    // AUS-02 B: darf Slot i (0..2) gesendet werden? Ohne bekannten Stand entscheidet allein der Server; mit Stand zählt die Slotzahl.
    slotErlaubt(i) {
      if (!(i >= 0 && i <= 2)) return false;
      const s = this.loadoutStand;
      return !s || i < Math.min(3, s.slotzahl | 0);
    },
    // AUS-02 B: Ereignis loadout (eigener Spieler): Wechselzeit läuft bis t + sperre (view.time)
    wechselStart(t, sperre) {
      const d = +sperre;
      this.wechselSperre = d > 0 && isFinite(d) ? { bis: t + d, dauer: d } : null;
    },
    // Anteil 0..1 der verstrichenen Wechselzeit, null = keine Sperre (mehr)
    wechselAnteil(t) {
      const w = this.wechselSperre;
      if (!w || !(t < w.bis)) return null;
      return Math.max(0, Math.min(1, 1 - (w.bis - t) / w.dauer));
    },
    // AUS-01 E: Slot-Leiste: immer genau n Felder (2 oder 3 wirksame Slots). Aktive Waffe (Snapshot wf) rot, andere belegte dunkel, leer = „–“ gedämpft.
    // Steckt die getragene Waffe in keinem Slot, ist kein Feld aktiv; „Fäuste“ steht dann nur in der Waffenzeile darüber.
    drawSlotZeile(ctx, view, x, y) {
      const s = this.loadoutStand, wf = view.me.wf;
      const n = Math.max(1, Math.min(3, s.slotzahl | 0));
      const slots = Array.from({ length: n }, (_, i) => s.slots[i] || null);
      const aktiv = aktiverSlot(slots, wf);
      const breite = 164, cw = Math.floor(breite / n);
      slots.forEach((id, i) => {
        const cx = x - 2 + i * cw;
        const item = !!id && SLOT_ITEMS.indexOf(id) >= 0;   // SCA-01 P3: Item – nie aktive Waffe (kein Aktiv-Rahmen); kühles Stahlblau statt Waffenrot, beim laufenden Scan Eisblau
        const on = i === aktiv && !item;
        const iz = item ? itemZelle(id, view.me) : null;   // ITM-01 B: item-spezifischer Zellzustand (Scanner: laufender Scan; Medipack: Ladungen)
        const sp = on ? this.wechselAnteil(view.time) : null;   // AUS-02 B: Wechselzeit der aktiven Waffe
        if (on && sp != null) { ctx.fillStyle = '#5A2A28'; ctx.fillRect(cx, y - 2, cw - 2, 11); ctx.fillStyle = '#B83A2E'; ctx.fillRect(cx, y - 2, Math.round((cw - 2) * sp), 11); }
        else if (on) { ctx.fillStyle = '#B83A2E'; ctx.fillRect(cx, y - 2, cw - 2, 11); }
        else if (item) { ctx.fillStyle = iz.feld; ctx.fillRect(cx, y - 2, cw - 2, 11); if (iz.rahmen) { ctx.strokeStyle = iz.rahmen; ctx.lineWidth = 1; ctx.strokeRect(cx + 0.5, y - 1.5, cw - 3, 10); } }   // SCA-01 Nacharbeit D10: laufender Scan = 1-px-Eisblau-Rahmen um die Zelle
        else if (id) { ctx.fillStyle = '#46282B'; ctx.fillRect(cx, y - 2, cw - 2, 11); }
        else { ctx.strokeStyle = '#4A5260'; ctx.lineWidth = 1; ctx.strokeRect(cx + 0.5, y - 1.5, cw - 3, 10); }
        const txt = !id ? '–' : iz && iz.namen ? this.fit(iz.namen.find((nm) => R.measure(nm, 1) <= cw - 13) || iz.namen[iz.namen.length - 1], cw - 13, 1) : this.fit(WAFFE_KURZ[id] || WAFFE_NAME[id] || id, cw - 13, 1);   // Nacharbeit: nie über die Zelle hinaus (3 Slots: 41 px; „Betäuber“ ist 45 px breit und wird gekürzt)
        R.text(ctx, this.slotKappe(i), cx + 2, y, { color: on ? '#FFE9B0' : item ? '#A9D6E5' : id ? '#C9B27A' : '#6B7380', shadow: !on });   // AUS-02 B: Tastenziffer links in der Zelle
        R.text(ctx, txt, cx + 10, y, { color: on ? (sp != null ? '#D8C4C0' : '#FFFFFF') : item ? iz.text : id ? '#9A8F90' : '#6B7380', shadow: !on });   // Nacharbeit: Name immer linksbündig hinter der Ziffer (2 und 3 Slots sehen gleich aus)
      });
    },
    // B2: Waffe (Icon, Name), Hitzebalken; überhitzt, Lanze lädt, Ausholen
    drawWaffeZeile(ctx, view, x, y) {
      const me = view.me, IB = window.IconsB;
      const wf = me.wf || 'blaster';
      const wi = waffeIcon(wf);
      if (!(IB && IB.draw && IB.has && IB.has('waffe', wi) && IB.draw(ctx, 'waffe', wi, x + 6, y + 4, {}) !== false)) { ctx.fillStyle = PAL.star; ctx.fillRect(x, y, 10, 8); }
      R.text(ctx, WAFFE_KURZ[wf] || WAFFE_NAME[wf] || wf, x + 15, y, { color: PAL.star });
      const bx = x + 68, bw = 54;
      const ht = Math.max(0, Math.min(100, +me.ht || 0)) / 100;
      const ov = !!me.ov;
      const ibOk = !!(IB && typeof IB.hitzebalken === 'function' && IB.hitzebalken(ctx, bx, y + 1, bw, 6, ht, { ueberhitzt: ov, t: view.time }) !== false);
      if (!ibOk) {
        ctx.fillStyle = '#1A2230'; ctx.fillRect(bx, y + 1, bw, 6);
        ctx.fillStyle = ov ? PAL.red : ht > 0.7 ? '#FF8A4C' : PAL.amber; ctx.fillRect(bx, y + 1, Math.round(bw * ht), 6);
      }
      // Zustand rechts neben dem Balken (kurz): überhitzt, Lanze lädt, Ausholen
      const tx = bx + bw + (ibOk && ov ? 12 : 4);   // IconsB setzt beim Überhitzen eine Flamme rechts an den Balken
      if (ov) R.text(ctx, 'HEISS', tx, y, { color: Math.floor(view.time * 4) % 2 ? PAL.red : PAL.star });
      else if (+me.ch > 0) R.text(ctx, R.lanzeBereit && R.lanzeBereit(me.ch) ? 'BEREIT' : 'ZIELT', tx, y, { color: R.lanzeBereit && R.lanzeBereit(me.ch) ? PAL.red : '#FFF1B8' });
      else if (+me.wu > 0) R.text(ctx, 'HOLT', tx, y, { color: '#FFF1B8' });
    },
    drawDownedBanner(ctx, view) {
      const me = view.me, t = view.time;
      // oben mittig zwischen Zielliste (links) und Schiffsstatus (rechts)
      // liegt ein Funkspruch oben, rutscht die Tafel darunter
      // Client-Runde S6: die Tafel übernimmt die Unterkante ALLER Funktafeln (Missionsfunk und darunter die Lagemeldung, wie drawRadio sie zeichnet), nicht nur die des ersten Funkspruchs
      const st = view.state;
      const unten = this.radioUnterkante(view);
      const w = 300, x = Math.round(VW / 2 - w / 2) + 38, y = unten ? unten + 4 : 24, cx = x + w / 2;
      R.backdrop(ctx, x, y, w, 40, 0.82);
      ctx.strokeStyle = Math.floor(t * 2) % 2 ? PAL.red : '#7A2420'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 39);
      // W2 AP6 (Wellen-Abnahme): im Wellenmodus gibt es keine Notrückholung (alle unten = Ende der Runde); ohne stehenden
      // Kameraden kein „E halten“-Hinweis
      const wellen = !!st.wellen;
      const kamerad = (st.players || []).some(q => q.id !== me.id && q.zone === 'away' && !q.downed && q.connected !== false);
      R.text(ctx, 'VERWUNDET' + (!wellen && me.bleed != null ? ' – Notrückholung in ' + fmtTime(Math.ceil(this.holIn(st, me))) : ''), cx, y + 4, { color: PAL.red, align: 'center' });
      R.text(ctx, kamerad ? 'Kameraden: neben dir E halten' : wellen ? 'Niemand steht mehr – die Runde endet' : 'Allein unten – warte auf die Notrückholung', cx, y + 16, { color: PAL.star, align: 'center' });
      R.text(ctx, 'Du: mit der Maus zielen, Klick = Pistole', cx, y + 27, { color: R.SHIELD_COL, align: 'center' });
    },

    // W2 AP6 (E6): Personen der Außenkarte (bis 3 gleichzeitig) – Liste mit Name und Zustandssymbol oben rechts unter dem
    // Schiffsstatus, dazu ein Randpfeil zur nächsten nicht geretteten Person außerhalb des Bildes (2D und 3D über worldToScreen).
    drawPersonen(ctx, view, y0) {
      const st = view.state, me = view.me;
      const list = R.personenListe(st);
      if (!list.length) return;
      const w = 150, x = VW - w - 4;
      R.backdrop(ctx, x - 2, y0 - 2, w + 4, 12 + list.length * 10, 0.62);
      R.text(ctx, 'PERSONEN', x + 2, y0, { color: PAL.brass });
      R.text(ctx, list.filter(n => n.z === 'gerettet').length + '/' + list.length + ' gerettet', x + w - 2, y0, { color: PAL.panelLight, align: 'right' });
      R.drawPersonenListe(ctx, list, x + 2, y0 + 11, w - 4, me && me.id);
      // Randpfeil: nächste offene Person, die nicht schon mir folgt
      const self = view.self;
      const offen = list.filter(n => n.z !== 'gerettet' && !(me && n.following === me.id));
      if (!offen.length || !R.worldToScreen) return;
      offen.sort((a, b) => Math.hypot(a.x - self.x, a.y - self.y) - Math.hypot(b.x - self.x, b.y - self.y));
      const tg = offen[0];
      const sp = R.worldToScreen(tg.x, tg.y);
      if (sp.x > 8 && sp.y > 8 && sp.x < VW - 8 && sp.y < VH - 8) return;
      const cx = VW / 2, cy = VH / 2;
      const ang = Math.atan2(sp.y - cy, sp.x - cx);
      const k = Math.min((VW / 2 - 18) / Math.abs(Math.cos(ang) || 1e-6), (VH / 2 - 18) / Math.abs(Math.sin(ang) || 1e-6));
      const ex = cx + Math.cos(ang) * k, ey = cy + Math.sin(ang) * k;
      const col = tg.z === 'verletzt' ? PAL.red : PAL.ice;
      R.edgeArrow(ctx, ex, ey, ang, col);
      const lx = ex - Math.cos(ang) * 16, ly = ey - Math.sin(ang) * 16 - 4;
      R.text(ctx, tg.name.slice(0, 12), Math.max(4, Math.min(VW - 4, lx)), Math.max(4, Math.min(VH - 12, ly)), { color: col, align: Math.cos(ang) > 0.3 ? 'right' : Math.cos(ang) < -0.3 ? 'left' : 'center' });
    },

    drawEdgeArrows(ctx, view) {
      const st = view.state;
      if (!st.ship || view.self.zone !== 'ship') return;
      const cam = R.camera;
      const targets = [];
      for (const f of st.ship.fires || []) targets.push({ x: f[0] * TILE + 16, y: f[1] * TILE + 16, col: PAL.red, icon: 'fire' });
      for (const b of st.ship.breaches || []) targets.push({ x: b.tx * TILE + 16, y: b.ty * TILE + 16, col: PAL.ice, icon: 'breach' });
      const sys = st.ship.systems || {};
      for (const ch in R.SYS_BY_CHAR) {
        const s = R.SYS_BY_CHAR[ch];
        if (sys[s] !== 'broken') continue;
        for (const p of Maps.ship.find(ch)) targets.push({ x: p.x * TILE + 16, y: p.y * TILE + 16, col: PAL.warn, icon: s });
      }
      // M1: Reaktor offline -> Pfeile zu beiden Neustartschaltern (zuerst, damit sie nie wegfallen)
      const rs = st.ship.reactor || {};
      if (rs.state === 'offline') for (const sw of Maps.REACTOR_SWITCHES || []) {
        if (rs.switches && rs.switches[sw.id]) continue;
        targets.unshift({ x: sw.x * TILE + 16, y: sw.y * TILE + 16, col: PAL.mint, icon: 'reactor' });
      }
      const cx = VW / 2, cy = VH / 2;
      let n = 0;
      const used = [];
      for (const tg of targets) {
        // M4/QA: Projektion über R.worldToScreen – in 3D die Voxel-Kamera, in 2D wie bisher (x − camera.x)
        const sp = R.worldToScreen ? R.worldToScreen(tg.x, tg.y) : { x: tg.x - cam.x, y: tg.y - cam.y };
        const sx = sp.x, sy = sp.y;
        if (sx > 8 && sy > 8 && sx < VW - 8 && sy < VH - 8) continue;
        const ang = Math.atan2(sy - cy, sx - cx);
        const k = Math.min((VW / 2 - 18) / Math.abs(Math.cos(ang) || 1e-6), (VH / 2 - 18) / Math.abs(Math.sin(ang) || 1e-6));
        const ex = cx + Math.cos(ang) * k, ey = cy + Math.sin(ang) * k;
        if (used.some(u => Math.abs(u.x - ex) < 16 && Math.abs(u.y - ey) < 16)) continue;
        used.push({ x: ex, y: ey });
        R.edgeArrow(ctx, ex, ey, ang, tg.col);
        R.icon(ctx, tg.icon, ex - Math.cos(ang) * 14, ey - Math.sin(ang) * 14, { color: tg.col });
        if (++n >= 6) break;
      }
    },

    drawInteraction(ctx, view) {
      const ia = view.interaction;
      const me = view.me;
      // GEL-03 Nacharbeit HUD: läuft mein Abbau, zeigt der Fortschrittsring (unten) den Stand: der Hinweistext darunter verschwindet, statt vom Ring überdeckt zu werden
      const abbauHaelt = !!(me && me.action && me.action.kind === 'anker:abbau');
      if (ia && !abbauHaelt) {
        const v3 = !!(R.overlay3d && R.overlay3d.on);
        // M4/QA: in 3D über dem Objekt (≈ Socket label, 2,1 m), sonst verdeckt der Hinweis die Figur davor
        const s = v3 ? R.worldToScreen(ia.tx * TILE + 16, ia.ty * TILE + 16, 2.1) : R.worldToScreen(ia.tx * TILE + 16, ia.ty * TILE);
        const label = ia.label;
        // M3a: zweite Zeile (z. B. „R: reparieren (Minispiel)“) – Stationsmarke sitzt darüber, daher Hinweis darunter/daneben
        const alt = ia.alt || null;
        const info = !!ia.info;   // reiner Namenshinweis (heiles System): ohne Tastensymbol
        const versiegelt = !!ia.versiegelt;   // Welle 5 (S6): gesperrter Anker (Schrein): keine Tastenkappe, nur „Versiegelt“ gedämpft in dünnem Messingrahmen
        const alt2 = ia.alt2 || null;   // TEC-01 B2: dritte Zeile (Q: Ziel wechseln) an Stationen mit mehreren möglichen Komponenten
        const w = Math.max(R.measure(label, 1), alt ? R.measure(alt.label, 1) : 0, alt2 ? R.measure(alt2.label, 1) : 0) + (info || versiegelt ? 8 : 20);
        const h = alt2 ? 37 : alt ? 25 : 13;
        const yy = v3 ? s.y - h - (ia.sys ? 16 : 4) : ia.sys ? s.y + 34 : s.y - 22;   // 2D: an Stationen unter die Kachel; 3D: darüber, Platz für die Zustandsmarke
        const x = Math.round(Math.max(2, Math.min(VW - w - 2, s.x - w / 2))), y = Math.round(Math.max(2, Math.min(VH - h - 2, yy)));
        R.backdrop(ctx, x, y, w, h, 0.8);
        if (versiegelt) { const C = window.KarteTokens && window.KarteTokens.PULT; ctx.strokeStyle = C ? C.messing : '#C9974A'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); this.iaOben = { y, t: performance.now() }; }
        const key = (k, kx, ky, on) => { ctx.fillStyle = on ? PAL.amber : '#2A303A'; ctx.fillRect(kx, ky, 9, 9); R.text(ctx, k, kx + 2, ky + 1, { color: on ? PAL.space : '#939AA7', shadow: false }); };   // gesperrt: Kappe #2A303A, Buchstabe #939AA7 (Kontrast 4,69:1; #8C93A0 hätte nur 4,30:1)
        if (versiegelt) R.text(ctx, label, x + 4, y + 3, { color: window.KarteTokens ? window.KarteTokens.PULT.grau : '#9AA6B8', shadow: false });
        else if (info) R.text(ctx, label, x + 4, y + 3, { color: PAL.star, shadow: false });
        else {
          key(ia.key || 'E', x + 2, y + 2, ia.ok);
          R.text(ctx, label, x + 15, y + 3, { color: ia.ok ? PAL.star : '#8C93A0', shadow: false });
        }
        if (alt) {
          key(alt.key, x + 2, y + 14, alt.ok !== false);
          R.text(ctx, alt.label, x + 15, y + 15, { color: alt.ok !== false ? PAL.star : '#8C93A0', shadow: false });
        }
        if (alt2) {
          key(alt2.key, x + 2, y + 26, alt2.ok !== false);
          R.text(ctx, alt2.label, x + 15, y + 27, { color: alt2.ok !== false ? PAL.star : '#8C93A0', shadow: false });
        }
      }
      if (me && me.action && !(me.action.kind === 'flick' || me.action.kind === 'swap' || me.action.kind === 'minigame' || me.action.kind === 'scan')) {
        const v3 = !!(R.overlay3d && R.overlay3d.on);
        const s = v3 ? R.worldToScreen(view.self.x, view.self.y, 2.0) : R.worldToScreen(view.self.x, view.self.y);
        R.ring(ctx, s.x, v3 ? s.y - 8 : s.y - 46, 7, me.action.progress || 0, PAL.mint);
      }
    },

    // M3a §8.1: Reparatur-Minispiel (mittig, für 640×360). mg = Zustand aus client.js (Minigame)
    drawMinigame(ctx, view, mg) {
      if (!mg) return;
      const t = view.time;
      const w = 300, h = 104, x = Math.round(VW / 2 - w / 2), y = Math.round(VH / 2 - h / 2) - 20;
      ctx.fillStyle = 'rgba(11,14,26,0.45)'; ctx.fillRect(0, 0, VW, VH);
      R.panel(ctx, x, y, w, h, { style: 'screen', title: 'REPARATUR' });
      const st = view.state;
      const state = R.sysState(st, mg.system);
      const KFm = window.Shared_KomponentenFormat, sn = SYS_NAMES[mg.system] || mg.system;
      R.text(ctx, KFm ? KFm.minispielTitel(sn, CFG.systemModell && CFG.systemModell.komponenten, mg.system) : sn, x + 12, y + 12, { color: PAL.star });   // Schildkette: „Backbord-Emitter · Relais“ (Titel unter der Reiterkante, nicht an ihr)
      R.stateBadge(ctx, x + w - 46, y + 11, 34, 10, state, R.fragileOf(st, mg.system));
      R.text(ctx, 'Leertaste im grünen Feld · 3 Treffer', x + 12, y + 24, { color: PAL.panelLight });
      // Leiste
      const bx = x + 20, bw = w - 40, by = y + 40, bh = 16;
      ctx.fillStyle = '#151B2B'; ctx.fillRect(bx, by, bw, bh);
      const locked = mg.lockUntil > t;
      const zx = bx + Math.round(mg.zone.a * bw), zw = Math.max(4, Math.round(mg.zone.w * bw));
      ctx.fillStyle = locked ? '#2E3A30' : '#3D7A4A'; ctx.fillRect(zx, by, zw, bh);
      ctx.fillStyle = locked ? '#4A5A4C' : PAL.moss; ctx.fillRect(zx, by, zw, 2); ctx.fillRect(zx, by + bh - 2, zw, 2);
      ctx.strokeStyle = PAL.brass; ctx.lineWidth = 1; ctx.strokeRect(bx - 0.5, by - 0.5, bw + 1, bh + 1);
      const px = bx + Math.round(mg.pos * bw);
      ctx.fillStyle = locked ? '#6B7380' : PAL.star; ctx.fillRect(px - 1, by - 4, 3, bh + 8);
      ctx.fillStyle = locked ? '#6B7380' : PAL.amber; ctx.fillRect(px - 3, by - 6, 7, 3);
      if (locked) {
        R.hatch(ctx, bx, by, bw, bh, 'rgba(224,71,60,0.35)', 5);
        R.text(ctx, 'Fehlgriff – Sperre ' + R.fmt1(mg.lockUntil - t) + ' s', x + w / 2, by + bh + 6, { color: PAL.warn, align: 'center' });
      }
      // Treffer-Pips + Fehler
      for (let k = 0; k < 3; k++) {
        const cx = x + 20 + k * 14;
        ctx.fillStyle = k < mg.hits ? PAL.mint : '#26313F'; ctx.fillRect(cx, y + h - 24, 10, 10);
        ctx.strokeStyle = PAL.mint; ctx.strokeRect(cx + 0.5, y + h - 23.5, 9, 9);
      }
      R.text(ctx, mg.phase === 'wait' ? 'Verbinde mit der Station …' : mg.phase === 'done' ? 'Fertig – wird übernommen …' : 'Treffer ' + mg.hits + '/3' + (mg.errors ? ' · Fehlgriffe ' + mg.errors : ''),
        x + 70, y + h - 23, { color: mg.phase === 'done' ? PAL.mint : PAL.star });
      if (!locked && mg.phase !== 'wait' && mg.phase !== 'done' && Math.floor(t * 2) % 2 === 0 && mg.hits === 0) R.text(ctx, 'LEERTASTE', x + w / 2, by + bh + 6, { color: PAL.amber, align: 'center' });
      R.text(ctx, 'Esc abbrechen', x + w - 12, y + h - 23, { color: PAL.panelLight, align: 'right' });
    },

    drawCarry(ctx, view) {
      const me = view.me;
      if (!me || !me.carry || view.self.zone === 'away' && false) return;
      const y = view.self.zone === 'away' ? VH - 62 : VH - 24;
      const name = ITEM_NAMES[me.carry] || me.carry;
      const st = view.state;
      let extra = '';
      if (me.carry === 'loeschgel' && st.inventory && st.inventory.loeschgelCharges != null) extra = ' (' + st.inventory.loeschgelCharges + ' Ladungen)';
      const label = 'Trägt: ' + name + extra;
      const w = Math.max(R.measure(label, 1), R.measure('G: ablegen', 1)) + 32;
      R.backdrop(ctx, 4, y, w, 20, 0.72);
      if (!R.art('drawItem', 'drawItem:' + me.carry, [ctx, me.carry, 14, y + 10, { time: view.time }])) R.itemFallback(ctx, me.carry, 14, y + 10);
      R.text(ctx, label, 26, y + 3, { color: PAL.star });
      R.text(ctx, 'G: ablegen', 26, y + 11, { color: PAL.panelLight });
    },

    // SUND-01 C: Lagefunk an der Konsole: die Konsole deckt den HUD-Bereich, deshalb zeichnet client.js dieses Feld nach der Konsole darüber (6 s, roter Streifen)
    // SUND-02a C: Das Feld sitzt unter dem Konsolen-/Terminal-Kopf (LAGEFUNK_Y statt 6/16: dort lag es über Ort, Marken und Bereichsname) und läuft auch
    // weiter, wenn ein normaler Funkspruch ansteht (an der Konsole steht der Funkspruch nicht im HUD, die Lagemeldung ginge sonst verloren).
    drawLagefunk(ctx, view) {
      const f = this.lagefunkAnKonsole(view);
      if (!f) return;
      // Handel und Werft am Hafenterminal: die Tafel deckte Infotext, Modulplätze und den Preis der gewählten Ware. Dort steht sie einzeilig ganz oben über der Kopfzeile (y 0–11,
      // der Kopf des Terminals beginnt bei y 12); die ganze Meldung bleibt im Funk-Reiter und im Logbuch.
      if (this.lagefunkEinzeilig(view)) return this.zeichneFunkZeile(ctx, view, f);
      this.zeichneFunkTafel(ctx, view, f, null, LAGEFUNK_Y + this.sitzVersatz(view));
    },
    // Die Lagemeldung, die drawLagefunk an dieser Konsole zeichnet (null, wenn keine steht); Zeichnen und Sprechspalte (lagefunkTafelUnten) teilen sich diese Entscheidung
    lagefunkAnKonsole(view) {
      const f = this.radioAktuell();
      if (!f || !f.lage || !view.me || !view.me.console) return null;
      if (view.me.console === 'captain' && window.Consoles && window.Consoles.tab === 0) return null;   // SUND-01 F: im offenen Funk-Reiter steht der Lagefunk dort selbst (das Feld überdeckte ihn)
      // Client-Runde S5: auf der Sternkarte des Captains (Reiter 2) deckte die Tafel das gemeldete Hex ab. Dort gilt der Neu-Strich der Meldeliste (KarteLage: neue Meldungen
      // des Hex), die Meldung selbst steht im Funk-Reiter und im Logbuch. Nur in der Lage-Ansicht (Freie Fahrt Sund), sonst bliebe sie ganz aus.
      if (view.me.console === 'captain' && window.Consoles && window.Consoles.tab === 1 && window.StarMap && window.StarMap.lageAktiv && window.StarMap.lageAktiv()) return null;
      return f;
    },
    // BOT-04 C2: Unterkante der Lagetafel (4-zeilig, ab LAGEFUNK_Y) an der Konsole, 0 wenn keine Tafel steht (keine Meldung, einzeilig oben, oder vom Reiter verdeckt)
    lagefunkTafelUnten(view) {
      const f = this.lagefunkAnKonsole(view);
      if (!f || this.lagefunkEinzeilig(view)) return 0;
      return LAGEFUNK_Y + this.sitzVersatz(view) + this.funkTafelHoehe(f, null);
    },
    // Zeigt die Konsole die Lagemeldung einzeilig (y 0–11, der RUF-SLOT) statt als Tafel? Terminal (shop), Ops (weapons) und Steuer (helm), außer im Voxel-Sitz mit Blick VORN/CREW. Nacharbeit SUND-04a-2 (F4):
    // die Funk-Antwortleiste (Streifen) teilt sich diesen Slot und weicht dem Lagefunk (Funkwahl.zeichne).
    //   shop: Handel und Werft am Hafenterminal: die Tafel deckte Infotext, Modulplätze und den Preis der gewählten Ware; die ganze Meldung bleibt im Funk-Reiter und im Logbuch.
    //   weapons (SUND-02b UI, Review A1): an der Ops liegen oben links die Leisten (Fracht, Höhe, Posten gründen) und mittig das Schiff; die 4-zeilige Tafel (x 204–432) deckte beides.
    //   helm (Fixrunde S-2): Frontsicht mittig bei x 252–443 mit der AUSWEICHEN-Warnung bei y 26–70, links und rechts Tempo/Kurs und Ort/Sprungziel: für eine 4-zeilige Tafel bleibt kein freier Platz.
    lagefunkEinzeilig(view) {
      const f = this.radioAktuell();
      if (!f || !f.lage || !view || !view.me || !view.me.console) return false;
      const c = view.me.console;
      if (c === 'shop') return true;
      const pult = !(window.Sitz && window.Sitz.station && window.Sitz.blick !== 'pult');
      return (c === 'weapons' || c === 'helm') && pult;
    },
    // Höhe der ODA-Zeile unten in der Bordansicht (0 ohne ODA oder an einer Konsole, dort steht sie oben): die Antwortleiste steht darüber (Nacharbeit S3)
    odaHoehe(view) {
      const cur = this.oda.cur;
      if (!cur || (view && view.me && view.me.console)) return 0;
      return 10 + R.wrap(cur.text, 284 - 44, 1).length * 10;
    },
    // Höhe der ODA-Zeile an der Konsole, wo sie oben bei y 16 steht (drawOda top = true); odaHoehe liefert dort 0 (die Leisten unten brauchen nichts)
    odaHoeheOben() { return this.odaHoehe({ me: {} }); },
    // Einzeilige Lagemeldung ohne Inhaltsfläche zu berühren: roter Streifen, „LAGE ·“, Sprecher (nur wenn nicht die eigenen Sensoren), Kernaussage (Ort · Fraktion · Stärke, Server-Feld kz),
    // danach die Prosa (gekürzt), „+n“ bei einer Serie. Fixrunde N5: flache Fläche (Tisch) mit 1 px Messing als Unterkante wie die Szenenzeile statt der 2-px-Fase von R.panel (die Schrift
    // saß in dem 11-px-Feld auf dem Rahmen); die Kürzung trifft nur noch die Prosa.
    // Akzentfarbe des Funks: Gefahr (Lagemeldung, Faden-Notruf, ton 'gefahr') Rot, Meldung (Funk der Fäden fd 1, Oberkommando ton 'meldung') Messing
    funkAkzent(f) {
      return f && (f.fd === 1 || f.ton === 'meldung') ? (window.KarteTokens ? KarteTokens.FARBE.funk.akzentLage : '#C9974A') : (window.KarteTokens ? KarteTokens.FARBE.funk.akzentFeind : '#E0473C');
    },
    lagefunkZeilenText(f) {
      const von = String(f.from || '');
      const eigen = /^(sensoren lerche|aufklärung)$/i.test(von.trim());
      const text = String(f.text || '');
      const kern = f.kz ? String(f.kz) + ' · ' : '';
      if (f.fd) return 'FUNK · ' + (von ? von + ' · ' : '') + text;   // Faden-Funk: kein „LAGE“, der Absender immer
      return 'LAGE · ' + (eigen || !von ? '' : von + ' · ') + kern + text;
    },
    // SUND-02b UI2: Unterkante der einzeiligen Lagefunk-Zeile an der Ops (0, wenn keine steht); Beschriftungen oben rechts in der Karte („Zoom 35 %“) rücken darunter
    // Nacharbeit SUND-04a-2 (F4): auch der Streifen der Funk-Antwortleiste im Ruf-Slot (nach „Einklappen“) zählt: die Zoom-Beschriftung der Karte entfällt dann ebenso
    funkZeileUnten(view) {
      if (!view || !view.me || view.me.console !== 'weapons' || (window.Sitz && window.Sitz.station && window.Sitz.blick !== 'pult')) return 0;
      const f = this.radioAktuell();
      if (f && f.lage) return this.szeneVon(view) ? 9 : 11;
      return window.Funkwahl && typeof Funkwahl.streifenUnten === 'function' ? Funkwahl.streifenUnten(view) : 0;
    },
    // SUND-02b UI2 (Review D): endet der Modus (Löschsignal world.ruf = null bzw. world.absicht = null), ist eine laufende Lagemeldung überholt („Rom bietet Euch …“ stand sonst
    // noch Sekunden über Kampagne oder Lobby); ein zurückgestellter normaler Funkspruch läuft danach wie sonst an
    modusEnde(msg) {
      if (!msg || msg.t !== 'snap' || !msg.world || typeof msg.world !== 'object') return false;
      const w = msg.world, has = (k) => Object.prototype.hasOwnProperty.call(w, k);
      if (!((has('ruf') && w.ruf === null) || (has('absicht') && w.absicht === null))) return false;
      if (this.radioFlash && this.radioFlash.lage) { this.radioFlash = null; return true; }
      return false;
    },
    zeichneFunkZeile(ctx, view, f) {
      const dbg = this.radioOberkante(view) > 6;   // Debug-Modus: die FPS-Zeile steht mittig oben (x 242–397), die Zeile rückt rechts daneben und wird kürzer
      const w = dbg ? 232 : 440, x = dbg ? 404 : Math.round(VW / 2 - w / 2), h = this.szeneVon(view) ? 9 : 11;   // S-2: mit Szenenzeile (beginnt bei y 9) 9 hoch, sonst deckte die Zeile deren Oberkante
      const T = (window.KarteTokens && KarteTokens.PULT) || {};
      const mehr = f.mehr > 0 ? ' +' + f.mehr : '';
      const txt = this.fitWort(this.lagefunkZeilenText(f), w - 12 - R.measure(mehr, 1), 1) + mehr;
      ctx.fillStyle = T.tisch || '#0B0E1A'; ctx.fillRect(x, 0, w, h);
      ctx.fillStyle = T.messing || PAL.brass; ctx.fillRect(x, h - 1, w, 1);
      ctx.fillStyle = this.funkAkzent(f); ctx.fillRect(x, 0, 3, h);
      R.text(ctx, txt, x + 7, 1, { color: PAL.star, shadow: false });
      return h;
    },

    // Oberkante der Funktafeln im HUD (an der Konsole liegt im Debug-Modus die FPS-Zeile oben, das Panel rückt)
    radioOberkante(view) { return view.me && view.me.console && /[?&]debug=1(&|$)/.test((typeof location !== 'undefined' && location.search) || '') ? 16 : 6; },
    // Höhe einer Funktafel (radio = Missionsfunk, sonst Lagemeldung); Zeichnen und Messen (drawDownedBanner) teilen sich diese Rechnung
    funkTafelHoehe(r, radio) {
      const pw = r.pid ? FUNK_BILD_W : 0;
      const lines = R.wrap(r.text || '', FUNK_W - 12 - pw, 1).slice(0, 4);
      const mehrZ = !radio && r.mehr > 0 ? 1 : 0;
      return Math.max(pw ? 16 + 24 : 0, 16 + (lines.length + mehrZ) * 10 + (radio && radio.needsAccept ? 11 : 2));
    },
    // Unterkante dessen, was drawRadio(…, false) zeichnet (0 = nichts)
    radioUnterkante(view) {
      const radio = view.state && view.state.mission && view.state.mission.radio;
      const flash = this.radioAktuell();
      const r = radio || flash;
      if (!r) return 0;
      // Fixrunde S4: ohne Lagemeldung rechnet die Tafel bitgenau wie vor der Client-Runde (Umbruch 216, keine Porträtbreite, keine Mindesthöhe): Kampagne, Limes, Eisenwald unverändert
      if (!(flash && flash.lage)) return this.radioOberkante(view) + 16 + R.wrap(r.text || '', FUNK_W - 12, 1).slice(0, 4).length * 10 + (radio && radio.needsAccept ? 11 : 2);
      let ende = this.radioOberkante(view) + this.funkTafelHoehe(r, radio);
      if (radio && flash && flash.lage) ende += 4 + this.funkTafelHoehe(flash, null);
      return ende;
    },
    drawRadio(ctx, view, compact) {
      const st = view.state;
      const radio = st.mission && st.mission.radio;
      const flash = this.radioAktuell();
      const r = radio || flash;
      if (!r) return;
      if (compact) {
        if (!radio || !radio.needsAccept) return;
        const label = 'FUNK: ' + (radio.from || '') + ' – Captain-Konsole';
        const w = R.measure(label, 1) + 10;
        R.backdrop(ctx, VW / 2 - w / 2, 2, w, 11, 0.85);
        R.text(ctx, label, VW / 2, 4, { color: PAL.amber, align: 'center' });
        return;
      }
      const oy = this.radioOberkante(view);   // SUND-01 F: an der Konsole liegt im Debug-Modus die FPS-Zeile oben (y 1–11), das Panel rückt
      const ende = this.zeichneFunkTafel(ctx, view, r, radio, oy);
      // SUND-02a C: Eine laufende Lagemeldung geht nicht verloren, wenn ein normaler Funkspruch ansteht: sie steht darunter (r ist dann der Funkspruch)
      if (radio && flash && flash.lage) return this.zeichneFunkTafel(ctx, view, flash, null, ende + 4);
      return ende;   // S2: Unterkante (Schützling-Zeile darunter)
    },

    // Funktafel (Funkspruch oder Lagemeldung r) bei y = oy; radio = der Missions-Funkspruch (null für die Lagemeldung). -> Unterkante
    zeichneFunkTafel(ctx, view, r, radio, oy) {
      const x = 204, w = FUNK_W;
      const pw = r.pid ? FUNK_BILD_W : 0;   // EK4: Funkporträt / Symbol
      const lines = R.wrap(r.text || '', w - 12 - pw, 1).slice(0, 4);
      const mehrZ = !radio && r.mehr > 0 ? 1 : 0;   // SUND-01 F: „+n im Funk-Reiter“
      const h = this.funkTafelHoehe(r, radio);
      R.panel(ctx, x, oy, w, h, { style: 'brass' });
      if (r.lage) { ctx.fillStyle = this.funkAkzent(r); ctx.fillRect(x, oy, 3, h); }   // SUND-01 C: roter Akzentstreifen der Lagemeldung (Funk der Fäden: Messing)
      R.text(ctx, 'FUNK · ' + (r.from || ''), x + 6, oy + 4, { color: PAL.amber });
      if (pw) this.drawFunkBild(ctx, r.pid, x + 6, oy + 14, 24);
      let y = oy + 15;
      for (const l of lines) { R.text(ctx, l, x + 6 + pw, y, { color: PAL.star }); y += 10; }
      if (mehrZ) { R.text(ctx, '+' + r.mehr + ' im Funk-Reiter', x + 6 + pw, y, { color: PAL.panelLight }); y += 10; }
      if (radio && radio.needsAccept) {
        const blink = Math.floor(view.time * 2) % 2 === 0;
        R.text(ctx, '> Captain-Konsole: annehmen', x + 6 + pw, y + 1, { color: blink ? PAL.mint : PAL.panelLight });
      }
      return oy + h;
    },

    drawOda(ctx, view, top) {
      const cur = this.oda.cur;
      if (!cur) return;
      // SCA-01 Nacharbeit D5: während des Scans steht das Scanner-Overlay an fester Stelle unten – die ODA-Zeile wird nicht gezeichnet (sie läuft weiter und erscheint danach wieder); nur eine kleine Marke „ODA +n“ über dem Overlay zeigt, dass etwas ansteht
      if (!top && window.Scanner && Scanner.aktiv(view && view.me)) {
        const r = Scanner.rechteck(), t = 'ODA' + (this.oda.queue.length ? ' +' + this.oda.queue.length : ''), w = R.measure(t, 1) + 8;
        ctx.fillStyle = 'rgba(14,26,31,0.92)'; ctx.fillRect(r.x + r.w - w, r.y - 14, w, 10);
        ctx.strokeStyle = PAL.mint; ctx.lineWidth = 1; ctx.strokeRect(r.x + r.w - w + 0.5, r.y - 13.5, w - 1, 9);
        R.text(ctx, t, r.x + r.w - w + 4, r.y - 13, { color: PAL.mint, shadow: false });
        return;
      }
      const shown = cur.text.slice(0, Math.floor(cur.shown));
      const w = 284;
      const lines = R.wrap(cur.text, w - 44, 1);
      const shownLines = R.wrap(shown, w - 44, 1);
      const h = 10 + lines.length * 10;
      const x = Math.round(VW / 2 - w / 2);
      const y = top ? 16 : VH - h - 6;
      ctx.fillStyle = 'rgba(14,26,31,0.92)'; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = PAL.mint; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.fillStyle = PAL.mint; ctx.fillRect(x + 1, y + 1, 30, h - 2);
      R.text(ctx, 'ODA', x + 16, y + h / 2 - 4, { color: PAL.space, align: 'center', shadow: false });
      let ly = y + 5;
      for (const l of shownLines) { R.text(ctx, l, x + 38, ly, { color: PAL.mint }); ly += 10; }
      if (cur.shown < cur.text.length && Math.floor(view.time * 6) % 2 === 0) {
        const last = shownLines[shownLines.length - 1] || '';
        ctx.fillStyle = PAL.mint; ctx.fillRect(x + 38 + R.measure(last, 1) + 1, ly - 10, 4, 7);
      }
      if (this.oda.queue.length) R.text(ctx, '+' + this.oda.queue.length, x + w - 4, y + h - 10, { color: PAL.panelLight, align: 'right' });
    },

    drawNotices(ctx, view, y0, max) {
      const now = performance.now() / 1000;
      let y = y0 == null ? 96 + this.sitzVersatz(view) : y0;
      // N1: die verschobene Lagefunk-Tafel kann (4 Zeilen + „+n im Funk-Reiter“) länger sein als der Abstand zum Hinweis: der Hinweis steht darunter
      const lf = y0 == null && this.sitzVersatz(view) > 0 ? this.radioAktuell() : null;
      if (lf && lf.lage) y = Math.max(y, LAGEFUNK_Y + this.sitzVersatz(view) + this.funkTafelHoehe(lf, null) + 4);
      let all = this.notices.slice();
      if (R.uiDenied && performance.now() - R.uiDenied.t < 1800) all.push({ text: R.uiDenied.text, color: PAL.warn, t: R.uiDenied.t / 1000, d: 1.8 });   // d: blendet in den letzten Sekunden aus und endet mit dem Fenster von 1,8 s
      if (max > 0) all = all.slice(-max);   // S1: über Overlays nur der neueste Hinweis
      // QA-Abnahme S2: lange Hinweise (z. B. Logbuch-Notizen) umbrechen statt abschneiden – höchstens 2 Zeilen
      const maxW = Math.min(VW - 40, 440);
      const bloecke = all.map((n) => {
        let lines = [n.text];
        if (R.measure(n.text, 1) > maxW) {
          lines = [''];
          for (const word of String(n.text).split(' ')) {
            const cur = lines[lines.length - 1];
            const next = cur ? cur + ' ' + word : word;
            if (cur && R.measure(next, 1) > maxW) lines.push(word); else lines[lines.length - 1] = next;
          }
          if (lines.length > 2) { lines = [lines[0], this.fit(lines.slice(1).join(' '), maxW, 1)]; }
        }
        return { n, lines, w: Math.max(...lines.map((l) => R.measure(l, 1))) + 12, h: 13 + (lines.length - 1) * 10 };
      });
      // Welle 5 (S6): steht der Hinweis „Versiegelt“ am Schirm (Label des gesperrten Ankers), sitzen die Hinweise relativ dazu 11 px über seiner Oberkante (ein einzeiliger: 24 px) statt auf den Wandobjekten
      const io = this.iaOben;
      if (y0 == null && io && performance.now() - io.t < 120 && bloecke.length) y = Math.max(2, Math.round(io.y - 11 - (bloecke.reduce((a, b) => a + b.h, 0) + 3 * (bloecke.length - 1))));
      for (const { n, lines, w, h } of bloecke) {
        const a = Math.max(0, Math.min(1, (n.d || 3) - (now - n.t)));
        ctx.globalAlpha = a;
        R.backdrop(ctx, VW / 2 - w / 2, y, w, h, 0.85);
        ctx.strokeStyle = n.color; ctx.strokeRect(VW / 2 - w / 2 + 0.5, y + 0.5, w - 1, h - 1);
        lines.forEach((l, i) => R.text(ctx, l, VW / 2, y + 3 + i * 10, { color: n.color, align: 'center' }));
        ctx.globalAlpha = 1;
        y += h + 3;
      }
    },

    drawCrew(ctx, view) {
      const st = view.state;
      const x = 120, y = 50, w = 400, h = 250;
      R.panel(ctx, x, y, w, h, { style: 'plain', title: 'CREW & STATUS (Tab)' });
      let ly = y + 14;
      for (const p of st.players || []) {
        const col = PAL.players[p.color || 0];
        R.shape(ctx, R.SHAPES[p.color || 0], x + 14, ly + 4, 8, col);
        let where = p.zone === 'away' ? 'Außenteam' : roomOf(Math.floor(p.x / TILE), Math.floor(p.y / TILE));
        if (p.console) where = 'an ' + (CONSOLE_NAMES[p.console] || p.console) + (p.station && p.station !== p.console ? ' (' + (CONSOLE_NAMES[p.station] || p.station) + ')' : '');   // R1: per Tab auf andere Station geschaltet
        R.text(ctx, String(p.name || '?').slice(0, 12), x + 24, ly, { color: col });
        R.text(ctx, where, x + 120, ly, { color: PAL.star });
        if (Array.isArray(p.sh) && !p.downed) R.drawShieldPips(ctx, x + 260, ly + 1, p.sh[0], p.sh[1], +p.shR || 0, 7, 2);
        else R.text(ctx, p.downed ? (Array.isArray(p.sh) ? 'verwundet' : 'außer Gefecht') : 'HP ' + Math.round(p.hp == null ? 100 : p.hp), x + 260, ly, { color: p.downed ? PAL.red : PAL.moss });
        if (p.connected === false) R.text(ctx, 'getrennt', x + 330, ly, { color: PAL.grey });
        ly += 12;
      }
      ly += 6;
      const inv = Object.assign({}, st.inventory, { erz: erzImLager(st) });   // WRK-01 A2: Erz kommt aus dem Frachtraum (fracht.mb), nicht aus dem Konto
      R.text(ctx, 'LAGER', x + 10, ly, { color: PAL.brass }); ly += 11;
      const items = ['ersatzteil', 'loeschgel', 'flickblech', 'bolzen', 'medipack'];
      if (inv.erz > 0) items.push('erz');   // GEL-03 N1: Erz aus dem Abbau (WRK-01 A2: Anzahl aus dem Frachtraum, nur wenn > 0): sechster Platz der Lagerzeile
      items.forEach((it, i) => R.text(ctx, ITEM_NAMES[it] + ': ' + (inv[it] || 0), x + 10 + (i % 3) * 130, ly + Math.floor(i / 3) * 11, { color: PAL.star }));
      ly += 26;
      R.text(ctx, 'Marken: ' + (inv.marks || 0), x + 10, ly, { color: PAL.brass });
      // PAN-01 C: Zusatzrohre und Bolzenwerfer sind im Waffenkatalog aufgegangen (state.upgrades ist leer); hier steht die Bestückung je Platz
      const SU = window.SchiffsUI, mts = ((st.ship || {}).mounts || []);
      const best = SU ? mts.map((m) => { const w = SU.waffeVon(m); return w ? SU.platzVon(m) + ' ' + w.kurz : null; }).filter(Boolean) : [];
      let wtxt = 'Waffen: ' + (best.join(' · ') || 'keine'); if (R.measure(wtxt, 1) > 255) { while (wtxt.length > 14 && R.measure(wtxt + '…', 1) > 255) wtxt = wtxt.slice(0, -1); wtxt += '…'; }
      R.text(ctx, wtxt, x + 140, ly, { color: PAL.star });
      ly += 14;
      const sys = (st.ship && st.ship.systems) || {};
      R.text(ctx, 'SYSTEME', x + 10, ly, { color: PAL.brass }); ly += 11;
      systemListe(st.ship).forEach((s, i) => {
        const state = sys[s] || 'ok';
        const fr = R.fragileOf(st, s);
        const cx = x + 10 + (i % 3) * 128, cy = ly + Math.floor(i / 3) * 10;
        R.text(ctx, SYS_SHORT[s], cx, cy, { color: PAL.star });
        R.text(ctx, R.stateCode(state, fr), cx + 120, cy, { color: R.stateColor(state, fr), align: 'right' });
      });
      ly += 10 * Math.ceil(systemListe(st.ship).length / 3) + 2;
      R.text(ctx, (st.world ? 'Ort: ' + R.locName(st, R.worldOf(st).location) : 'Abschnitt: ' + ((st.mission && st.mission.stage) || '-')) + '   Spielzeit: ' + fmtTime(st.stats && st.stats.elapsed != null ? st.stats.elapsed : st.time), x + 10, ly, { color: PAL.panelLight });
      R.text(ctx, 'Steuerung: WASD laufen · E interagieren (halten) · G ablegen · V Schubs · C ducken · Esc Menü', x + 10, y + h - 14, { color: PAL.panelLight });
    },

    // ---------------------------------------------------------------- Lobby-Rückfall (Canvas): nur noch der Hintergrund hinter der Kleiderkammer. CHA-01 E/G: Titel, Hauptmenü, Lobby, Einladung und Raumcode-Eingang → public/js/menue-ui.js
    drawLobby(ctx, view) {
      const st = view.state || {};
      const t = view.time;
      if (!R.art('drawStarfield', null, [ctx, t * 20, 0, VW, VH, t])) { ctx.fillStyle = PAL.space; ctx.fillRect(0, 0, VW, VH); }
      ctx.fillStyle = 'rgba(11,14,26,0.55)'; ctx.fillRect(0, 0, VW, VH);
      this.drawNotices(ctx, view, 4);
    },

    // ================================================================ S1: Weltstand, Hauptmenü, Spielmenü
    MISSION_TITLES: { m1: 'Die stumme Boje', m2: 'Echo im Nebel', m3: 'Die Tafel von Kesh',
      // EK8: Kapitel der Kampagne Eisenwald (ohne Schrittnamen, die sind intern)
      k1_anwerbung: 'Eisenwald 1: Anwerbung', k2_konvoi: 'Eisenwald 2: Konvoi', k3_nebelheim: 'Eisenwald 3: Nebelheim', k4_methalle: 'Eisenwald 4: Methalle',
      k5_legat: 'Eisenwald 5: Castra Martis', k6_orbit: 'Eisenwald 6: Orbitschlacht', k7_siedlung: 'Eisenwald 7: Siedlung', k8_sieg: 'Eisenwald 8: Sieg' },
    WORLD_STATE_TEXT: { kaputt: 'Datei beschädigt', neuer: 'Aus einer neueren Version', belegt: 'In einer anderen Runde geöffnet' },
    lobbyWorlds(st) { const l = st && st.lobby; return l && Array.isArray(l.worlds) ? l.worlds.filter(w => w && w.id != null) : []; },
    worldsMax() { return (CFG.weltstand && CFG.weltstand.max) || 5; },
    locLabel(id) {
      if (!id) return '—';
      const SL = window.Shared_Locations;
      const l = SL && Array.isArray(SL.LOCATIONS) ? SL.LOCATIONS.find(q => q.id === id) : null;
      if (l) return l.name;
      const SS = window.Shared_Sektoren;   // Orte der Sektorkarte (Sund)
      try { const hx = SS && SS.hexVonOrt && SS.hexVonOrt(id); if (hx) return SS.hexName(hx); } catch (e) { /* Name bleibt lesbar gemacht */ }
      return String(id).split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');   // kantenstein → Kantenstein (nie die rohe Kennung)
    },
    missionLabel(mission, step) {
      if (!mission) return 'Freie Fahrt Sund';
      const t = this.MISSION_TITLES[mission] || String(mission);
      return t + (step && !/^kd_/.test(String(mission)) ? ' · Schritt ' + step : '');
    },
    relDate(v) {
      let t = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v);
      if (!isFinite(t)) return '';
      const s = (Date.now() - t) / 1000;
      const pad = (n) => String(n).padStart(2, '0');
      if (s < 90) return 'gerade eben';
      if (s < 3600) return 'vor ' + Math.round(s / 60) + ' Min.';
      const d = new Date(t), now = new Date();
      const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
      const days = Math.round((day(now) - day(d)) / 86400000);
      if (days <= 0) { const h = Math.round(s / 3600); return 'vor ' + h + (h === 1 ? ' Stunde' : ' Stunden'); }
      if (days === 1) return 'gestern ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
      if (days < 7) return 'vor ' + days + ' Tagen';
      return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear();
    },
    playLabel(sec) {
      sec = Math.max(0, +sec || 0);
      if (sec < 3600) return Math.max(sec > 0 ? 1 : 0, Math.round(sec / 60)) + ' Min.';
      return Math.floor(sec / 3600) + ':' + String(Math.floor(sec / 60) % 60).padStart(2, '0') + ' h';
    },
    fit(str, w, scale) {
      str = String(str == null ? '' : str);
      if (R.measure(str, scale || 1) <= w) return str;
      while (str.length > 1 && R.measure(str + '…', scale || 1) > w) str = str.slice(0, -1);
      return str + '…';
    },
    // SUND-04a-1 Fix4 (Prüfbefund 3a): Kürzung am WORTENDE, mit Messung der Pixelbreite. fit() schneidet mitten im Wort („… – d…“);
    // nur ein einzelnes Wort, das allein zu breit ist, wird zeichenweise gekürzt.
    fitWort(str, w, scale) {
      const s = scale || 1;
      str = String(str == null ? '' : str);
      if (R.measure(str, s) <= w) return str;
      const teile = str.split(' ');
      while (teile.length > 1 && R.measure(teile.join(' ') + ' …', s) > w) teile.pop();
      if (teile.length <= 1) return this.fit(str, w, s);
      return teile.join(' ') + ' …';
    },
    // ⚠-Zeichen (die Pixelschrift kennt kein ⚠): gelbes Dreieck mit Ausrufezeichen
    warnIcon(ctx, x, y) {
      ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x + 6, y + 5); ctx.lineTo(x - 6, y + 5); ctx.closePath();
      ctx.fillStyle = PAL.warn; ctx.fill();
      ctx.fillStyle = PAL.space; ctx.fillRect(x - 0.5, y - 2, 1.5, 4); ctx.fillRect(x - 0.5, y + 3, 1.5, 1);
    },

    // ---------------------------------------------------------------- Overlays (Menü, Optionen, Steuerung, Weltstände)
    MENU_ITEMS: [['resume', 'Weiterspielen'], ['options', 'Optionen'], ['controls', 'Steuerung'], ['end', 'Partie beenden']],
    OPTION_ITEMS: ['volume', 'mute', 'render', 'fullscreen', 'sprache', 'back'],
    // Einträge je Seite (für die Tastatur-Navigation in client.js)
    pageItems(page, view) {
      if (page === 'menu') return this.MENU_ITEMS.map(i => i[0]);
      if (page === 'options') return this.OPTION_ITEMS.slice();
      if (page === 'confirmEnd') return ['cancel', 'end'];
      if (page === 'controls') return ['back'];
      if (page === 'worlds') return this.worldRows(view && view.state, view && view.ui).map(r => r.id);
      return [];
    },
    worldRows(st, ui) {
      const worlds = this.lobbyWorlds(st);
      const rows = worlds.map(w => ({ id: w.id, w }));
      return ui && ui.worldsMode === 'full' ? rows : [{ id: null, neu: true }].concat(rows);
    },
    drawUi(ctx, view, ui) {
      const page = ui && ui.stack.length ? ui.stack[ui.stack.length - 1] : null;
      if (!page) return;
      // alles darunter ist nicht mehr klickbar, Tooltips von unten verschwinden
      R.ui.buttons.length = 0; R.ui.tooltip = null;
      ctx.fillStyle = 'rgba(11,14,26,0.62)'; ctx.fillRect(0, 0, VW, VH);
      const sel = ui.sel[page] || 0;
      if (page === 'menu') this.drawMenuMain(ctx, view, sel);
      else if (page === 'confirmEnd') this.drawConfirmEnd(ctx, view, sel);
      else if (page === 'options') this.drawOptions(ctx, view, sel);
      else if (page === 'controls') this.drawControls(ctx, view, ui);
      else if (page === 'worlds') this.drawWorlds(ctx, view, ui);
      this.drawNotices(ctx, view, 2, 1);   // Hinweise bleiben über dem Overlay lesbar
      R.drawTooltip(ctx);
    },
    drawMenuMain(ctx, view, sel) {
      const st = view.state || {};
      const w = 200, x = VW / 2 - w / 2, y = 92;
      const h = 30 + 12 + this.MENU_ITEMS.length * 22 + 14;
      R.panel(ctx, x, y, w, h, { style: 'brass', title: 'MENÜ' });
      const solo = PROTO.menschenZahl(st) <= 1;   // BOT-01 A1: Pause gehört den Menschen
      R.text(ctx, st.paused ? 'PAUSE – das Spiel ruht' : solo ? 'Pause wird angefragt …' : 'Das Spiel läuft weiter', VW / 2, y + 12, { color: st.paused ? PAL.ice : PAL.panelLight, align: 'center' });
      let yy = y + 28;
      this.MENU_ITEMS.forEach(([id, label], i) => {
        R.button(ctx, x + 16, yy, w - 32, 18, label, { active: sel === i, color: id === 'end' && sel !== i ? PAL.rust : null, onClick: () => view.actions.uiActivate('menu', id) });
        yy += 22;
      });
      R.text(ctx, 'W/S wählen · Enter · Esc zurück', VW / 2, y + h - 13, { color: PAL.panelLight, align: 'center' });
    },
    drawConfirmEnd(ctx, view, sel) {
      const info = view.endInfo || {};
      const w = 320, x = VW / 2 - w / 2, y = 112, h = 104;
      R.panel(ctx, x, y, w, h, { style: 'brass', title: 'PARTIE BEENDEN' });
      R.text(ctx, 'Für alle beenden?', VW / 2, y + 12, { color: PAL.amber, scale: 2, align: 'center' });
      let line, col;
      if (!info.campaign) { line = 'Testlauf – hier wird nichts gespeichert.'; col = PAL.panelLight; }
      else if (info.docked) { line = 'Angedockt: Der Weltstand wird gesichert.'; col = PAL.mint; }
      else { line = 'Fortschritt seit dem letzten Andocken geht verloren.'; col = PAL.warn; }
      R.text(ctx, line, VW / 2, y + 36, { color: col, align: 'center' });
      R.text(ctx, 'Die ganze Crew kehrt ins Hauptmenü zurück.', VW / 2, y + 48, { color: PAL.panelLight, align: 'center' });
      R.button(ctx, x + 16, y + h - 32, 136, 18, 'Abbrechen', { hotkey: 'Esc', active: sel === 0, onClick: () => view.actions.uiActivate('confirmEnd', 'cancel') });
      R.button(ctx, x + w - 152, y + h - 32, 136, 18, 'Partie beenden', { active: sel === 1, color: sel === 1 ? null : PAL.rust, onClick: () => view.actions.uiActivate('confirmEnd', 'end') });
      R.text(ctx, 'A/D wählen · Enter bestätigen', VW / 2, y + h - 11, { color: PAL.panelLight, align: 'center' });
    },
    drawOptions(ctx, view, sel) {
      const o = view.optionsInfo || {};
      const w = 320, x = VW / 2 - w / 2, y = 78, h = 200;
      R.panel(ctx, x, y, w, h, { style: 'brass', title: 'OPTIONEN' });
      const rows = this.OPTION_ITEMS;
      const lx = x + 14, cx = x + 112, cw = w - 126;
      rows.forEach((id, i) => {
        const ry = y + 16 + i * 24;
        const on = sel === i;
        if (on) { ctx.fillStyle = 'rgba(255,198,107,0.12)'; ctx.fillRect(x + 6, ry - 3, w - 12, 22); ctx.strokeStyle = PAL.amber; ctx.lineWidth = 1; ctx.strokeRect(x + 6.5, ry - 2.5, w - 13, 21); }
        const act = (dir) => () => { view.actions.uiSelect('options', i); view.actions.uiOption(id, dir); };
        if (id === 'volume') {
          R.text(ctx, 'Lautstärke', lx, ry + 4, { color: PAL.star });
          R.button(ctx, cx, ry, 18, 16, '−', { onClick: act(-1) });
          const v = Math.round((o.volume == null ? 0.8 : o.volume) * 100);
          R.bar(ctx, cx + 24, ry + 5, cw - 82, 6, v / 100, o.muted ? '#6B7380' : PAL.mint);
          R.button(ctx, cx + cw - 52, ry, 18, 16, '+', { onClick: act(1) });
          R.text(ctx, v + ' %', cx + cw, ry + 4, { color: o.muted ? PAL.grey : PAL.star, align: 'right' });
        } else if (id === 'mute') {
          R.text(ctx, 'Ton', lx, ry + 4, { color: PAL.star });
          R.button(ctx, cx, ry, cw, 16, o.muted ? 'Stumm' : 'An', { active: !o.muted, onClick: act(0) });
        } else if (id === 'render') {
          R.text(ctx, 'Darstellung', lx, ry + 4, { color: PAL.star });
          const lab = o.render === 'voxel' ? 'Voxel (3D)' : '2D (Pixel)';
          R.button(ctx, cx, ry, cw, 16, lab + '  · F8', { active: o.render === 'voxel', disabled: !o.renderAvailable, reason: 'Umschalter noch nicht geladen', onClick: act(0) });
        } else if (id === 'fullscreen') {
          R.text(ctx, 'Vollbild', lx, ry + 4, { color: PAL.star });
          R.button(ctx, cx, ry, cw, 16, o.fullscreen ? 'An' : 'Aus', { active: !!o.fullscreen, onClick: act(0) });
        } else if (id === 'sprache') {
          R.text(ctx, 'Bot-Sprache', lx, ry + 4, { color: PAL.star });   // BOT-04 C: Opt-in, Standard aus (Mikrofon erst nach dem Einschalten)
          R.button(ctx, cx, ry, cw, 16, o.sprache ? 'An' : 'Aus', { active: !!o.sprache, onClick: act(0) });
        } else if (id === 'back') {
          R.button(ctx, x + w / 2 - 60, ry, 120, 16, 'Zurück', { hotkey: 'Esc', onClick: () => view.actions.uiActivate('options', 'back') });
        }
      });
      R.text(ctx, '←/→ ändern · Enter umschalten · Esc zurück', VW / 2, y + h - 24, { color: PAL.panelLight, align: 'center' });
      R.text(ctx, o.saved === false ? 'Speichern im Browser nicht möglich – gilt bis zum Neuladen.' : 'Wird in diesem Browser gespeichert (Vollbild nicht).', VW / 2, y + h - 13, { color: o.saved === false ? PAL.warn : PAL.panelLight, align: 'center' });
    },
    // Tasten außerhalb der Konsolen (nicht umbelegbar) – Reiter „Sonstiges“ der Steuerungsseite
    CONTROLS: [
      ['Laufen', 'WASD/Pfeile · E interagieren (halten: löschen, flicken, beamen) · G ablegen · V Schubs (betäubt Mitspieler 1 s, holt sie von der Konsole) · R Minispiel an einer Station · Q Ziel wechseln (Schilde/Emitter: welche Komponente E flickt oder tauscht) · Tab Crew · Esc Menü'],
      ['Außenteam', 'Leertaste/Linksklick Blaster (zielt auf die Maus) · Q Markierung für Hilfe von oben · Waffe wechseln: Reiter Boden (umbelegbar) · C ducken (Kesh) · E halten: wiederbeleben'],
      ['Station', 'Tab / Shift+Tab an Steuer, Ops, Captain oder Technik: Interface wechseln, du bleibst stehen. Ohne Ops schießt die Automatik nur bei 1–2 Spielern'],
      ['Planungstisch', '1–5 Pin-Art · Klick Pin · Enter Detailkarte · D Decksplan · Backspace zurück · M Missionsbuch (Enter annehmen · Entf ablehnen)'],
      ['Minispiel', 'Leertaste, wenn der Zeiger im grünen Feld steht · Esc bricht ab'],
      ['Reaktor offline', 'Schalter A und B im Maschinenraum gleichzeitig E halten (3 s)'],
      ['Ansicht', 'F8 Voxel/2D · +/− oder Mausrad Zoom (Voxel) · Esc: erst Konsole/Minispiel verlassen, dann Menü'],
      ['Hauptmenü', 'Enter bereit · 1–4 Farbe · C Charakter · F Weltstand · M Start · U Übung · L Einladung · O Optionen'],
    ],
    // Reiter der Steuerungsseite: die Gruppen aus Tasten plus „Sonstiges“ (Text oben)
    tastenReiter() {
      const T = window.Tasten;
      return (T ? T.GRUPPEN.map(g => ({ id: g.id, name: g.name })) : []).concat([{ id: 'sonstiges', name: 'Sonstiges' }]);
    },
    // Zeilen einer Gruppe: Kopfzeilen je Bereich ({ kopf }) und Aktionen ({ id, a }); wahl = Index unter den Aktionszeilen
    tastenZeilen(gruppe) {
      const T = window.Tasten;
      if (!T || gruppe === 'sonstiges') return [];
      const akt = T.AKTIONEN.filter(a => a.gruppe === gruppe);
      const bereiche = [''];
      for (const a of akt) if (a.bereich && bereiche.indexOf(a.bereich) < 0) bereiche.push(a.bereich);
      const zeilen = [];
      let wahl = 0;
      for (const b of bereiche) {
        const in_b = akt.filter(a => a.bereich === b);
        if (!in_b.length) continue;
        if (b) zeilen.push({ kopf: (T.BEREICHE[b] && T.BEREICHE[b].name) || b });
        for (const a of in_b) zeilen.push({ id: a.id, a, wahl: wahl++ });
      }
      return zeilen;
    },
    TASTEN_SLOTS: 5,   // Belegungen je Aktion (die letzte Spalte ist „+ neu“, solange Platz ist)
    TASTEN_ZEILE: 12,
    drawControls(ctx, view, ui) {
      const T = window.Tasten;
      const st = ui.tasten || (ui.tasten = { g: 0, sel: 0, slot: 0, scroll: 0, fang: false });
      const x = 24, y = 18, w = VW - 48, h = VH - 36;
      R.panel(ctx, x, y, w, h, { style: 'brass', title: 'STEUERUNG' });
      const reiter = this.tastenReiter();
      const g = reiter[Math.max(0, Math.min(reiter.length - 1, st.g))] || { id: 'sonstiges' };
      // Reiter
      const rw = Math.floor((w - 20) / reiter.length);
      reiter.forEach((r, i) => {
        const n = r.id !== 'sonstiges' && T ? T.konflikte(r.id).length : 0;
        R.button(ctx, x + 10 + i * rw, y + 10, rw - 4, 14, r.name + (n ? ' (!)' : ''), { active: r.id === g.id, color: n && r.id !== g.id ? PAL.red : null, onClick: () => view.actions.tastenReiter(i) });
      });
      const unten = y + h - 36;
      if (g.id === 'sonstiges' || !T) {
        const tx = x + 104, tw = w - 116;
        let yy = y + 32;
        for (const [k, v] of this.CONTROLS) {
          const lines = R.wrap(v, tw, 1);
          if (yy + lines.length * 10 > unten) break;
          R.text(ctx, k, x + 10, yy, { color: PAL.brass });
          for (const l of lines) { R.text(ctx, l, tx, yy, { color: PAL.star }); yy += 10; }
          yy += 5;
        }
        R.text(ctx, 'Diese Tasten sind fest. Q/E Reiter · Esc zurück', VW / 2, y + h - 34, { color: PAL.panelLight, align: 'center' });
        R.button(ctx, VW / 2 - 60, y + h - 22, 120, 16, 'Zurück', { hotkey: 'Esc', onClick: () => view.actions.uiActivate('controls', 'back') });
        return;
      }
      // doppelt belegte Tasten dieser Gruppe: id -> { taste: true }
      const konf = T.konflikte(g.id);
      const rot = {};
      for (const k of konf) for (const id of k.ids) (rot[id] = rot[id] || {})[k.taste] = true;
      const zeilen = this.tastenZeilen(g.id);
      const nWahl = zeilen.filter(z => z.id).length;
      const sel = Math.max(0, Math.min(nWahl - 1, st.sel));
      const zh = this.TASTEN_ZEILE, top = y + 30, sichtbar = Math.floor((unten - 4 - (top + 10)) / zh);
      // Scroll so, dass die gewählte Zeile (samt ihrer Bereichs-Kopfzeile) sichtbar bleibt
      const selZeile = zeilen.findIndex(z => z.id && z.wahl === sel);
      let scroll = Math.max(0, Math.min(Math.max(0, zeilen.length - sichtbar), st.scroll | 0));
      if (selZeile >= 0) {
        const vorn = selZeile > 0 && zeilen[selZeile - 1].kopf ? selZeile - 1 : selZeile;
        if (vorn < scroll) scroll = vorn;
        if (selZeile >= scroll + sichtbar) scroll = selZeile - sichtbar + 1;
      }
      st.scroll = scroll;
      const nx = x + 10, sx = x + 254, sw = 64, sstep = 66;
      R.text(ctx, 'Aktion', nx, top - 1, { color: PAL.panelLight });
      R.text(ctx, 'Tasten', sx + 2, top - 1, { color: PAL.panelLight });
      for (let i = 0; i < sichtbar && scroll + i < zeilen.length; i++) {
        const z = zeilen[scroll + i];
        const ry = top + 10 + i * zh;
        if (z.kopf) { R.text(ctx, z.kopf, nx, ry + 2, { color: PAL.brass }); ctx.fillStyle = 'rgba(201,151,74,0.35)'; ctx.fillRect(nx + R.measure(z.kopf, 1) + 6, ry + 6, sx + this.TASTEN_SLOTS * sstep - nx - R.measure(z.kopf, 1) - 8, 1); continue; }
        const on = z.wahl === sel;
        if (on) { ctx.fillStyle = 'rgba(255,198,107,0.10)'; ctx.fillRect(x + 6, ry - 1, w - 12, zh); }
        const geaendert = T.geaendert(z.id);
        const hatRot = !!rot[z.id];
        R.text(ctx, this.fit((geaendert ? '* ' : '') + z.a.name, sx - nx - 8, 1), nx + (z.a.bereich ? 6 : 0), ry + 1, { color: hatRot ? PAL.red : on ? PAL.amber : geaendert ? PAL.ice : PAL.star });
        const bel = T.belegung(z.id);
        const slots = Math.min(this.TASTEN_SLOTS, bel.length + 1);
        for (let s = 0; s < slots; s++) {
          const bx = sx + s * sstep, t = bel[s];
          const aktiv = on && st.slot === s;
          const fang = aktiv && st.fang;
          const konfl = t && rot[z.id] && rot[z.id][t];
          ctx.fillStyle = fang ? '#4A3A1E' : aktiv ? '#3D5A55' : t ? '#26313F' : 'rgba(38,49,63,0.45)';
          ctx.fillRect(bx, ry - 1, sw, zh - 1);
          ctx.strokeStyle = konfl ? PAL.red : fang ? PAL.amber : aktiv ? PAL.mint : PAL.panel;
          ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, ry - 0.5, sw - 1, zh - 2);
          const lab = fang ? 'Taste …' : t ? T.name(t) : '+ neu';
          R.text(ctx, this.fit(lab, sw - 6, 1), bx + sw / 2, ry + 1, { color: konfl ? PAL.red : fang ? PAL.amber : t ? (aktiv ? PAL.mint : PAL.star) : PAL.panelLight, align: 'center', shadow: false });
          R.ui.buttons.push({ x: bx, y: ry - 1, w: sw, h: zh - 1, label: '', disabled: false, onClick: () => view.actions.tastenKlick(z.wahl, s) });
        }
        // Klick auf den Namen wählt die Zeile
        R.ui.buttons.push({ x: x + 6, y: ry - 1, w: sx - x - 10, h: zh, label: '', disabled: false, onClick: () => view.actions.tastenKlick(z.wahl, null) });
      }
      // Bildlauf-Leiste
      if (zeilen.length > sichtbar) {
        const lh = sichtbar * zh, bh = Math.max(10, Math.round(lh * sichtbar / zeilen.length));
        const by = top + 9 + Math.round((lh - bh) * scroll / Math.max(1, zeilen.length - sichtbar));
        ctx.fillStyle = 'rgba(79,97,120,0.5)'; ctx.fillRect(x + w - 6, top + 9, 2, lh);
        ctx.fillStyle = PAL.brass; ctx.fillRect(x + w - 6, by, 2, bh);
      }
      // Fußzeile: Konflikte, Hinweis, Knöpfe
      let info, col = PAL.panelLight;
      if (st.fang) { info = 'Neue Taste drücken (Shift erlaubt) · Esc bricht ab'; col = PAL.amber; }
      else if (konf.length) {
        const k = konf[0];
        info = 'Doppelt belegt: ' + T.name(k.taste) + ' – ' + k.ids.map(id => (T.aktion(id) || {}).name || id).join(' / ') + (konf.length > 1 ? ' (+' + (konf.length - 1) + ')' : '');
        col = PAL.red;
      } else info = 'W/S Aktion · A/D Taste · Enter neu belegen · Entf entfernen · Q/E Reiter';
      R.text(ctx, this.fit(info, w - 20, 1), VW / 2, y + h - 34, { color: col, align: 'center' });
      if (T.gespeichert() === false) R.text(ctx, 'Nicht gespeichert', x + w - 10, y + h - 17, { color: PAL.warn, align: 'right' });
      R.button(ctx, VW / 2 - 140, y + h - 22, 150, 16, 'Gruppe zurücksetzen', { hotkey: 'R', onClick: () => view.actions.tastenZuruecksetzen() });
      R.button(ctx, VW / 2 + 20, y + h - 22, 120, 16, 'Zurück', { hotkey: 'Esc', onClick: () => view.actions.uiActivate('controls', 'back') });
    },
    drawWorlds(ctx, view, ui) {
      const st = view.state || {};
      const lob = st.lobby || {};
      const full = ui.worldsMode === 'full';
      const rows = this.worldRows(st, ui);
      const sel = Math.max(0, Math.min(rows.length - 1, ui.sel.worlds || 0));
      const x = 34, y = 20, w = VW - 68, h = VH - 34;
      R.panel(ctx, x, y, w, h, { style: 'brass', title: full ? 'WELTSTAND LÖSCHEN' : 'WELTSTÄNDE' });
      const count = this.lobbyWorlds(st).length;
      R.text(ctx, full ? 'Höchstens ' + this.worldsMax() + ' Weltstände. Einen löschen, dann startet die neue Kampagne.' : 'Fortsetzen oder neu beginnen – gilt für die ganze Crew.', x + 10, y + 12, { color: full ? PAL.warn : PAL.panelLight });
      R.text(ctx, count + '/' + this.worldsMax(), x + w - 10, y + 12, { color: count >= this.worldsMax() ? PAL.warn : PAL.panelLight, align: 'right' });
      const holdMax = (CFG.menu && CFG.menu.deleteHold) || 1;
      const hold = ui.hold;
      let yy = y + 25;
      const rx = x + 8, rw = w - 16;
      rows.forEach((r, i) => {
        const on = i === sel;
        const rh = r.neu ? 16 : 44;
        const chosen = r.neu ? lob.world == null : lob.world === r.id;
        if (on) { ctx.fillStyle = 'rgba(255,198,107,0.12)'; ctx.fillRect(rx, yy, rw, rh); ctx.strokeStyle = PAL.amber; ctx.lineWidth = 1; ctx.strokeRect(rx + 0.5, yy + 0.5, rw - 1, rh - 1); }
        else { ctx.fillStyle = 'rgba(46,58,74,0.35)'; ctx.fillRect(rx, yy, rw, rh); }
        R.ui.buttons.push({ x: rx, y: yy, w: rw, h: rh, label: '', disabled: false, onClick: () => view.actions.uiPick('worlds', i) });
        if (chosen) R.shape(ctx, 'diamond', rx + 8, yy + 8, 7, PAL.mint);
        if (r.neu) {
          const startId = lob.startMission || 'm1';
          const lab = startId === 'free' ? '+ Neue Kampagne (ohne Tutorial)' : startId === 'eisenwald' ? '+ Neue Kampagne Eisenwald' : startId === 'eisenwald_ohne' ? '+ Neu: Eisenwald ohne Tutorial' : startId === 'schuld_der_lerche' ? '+ Neu: Die Schuld der Lerche' : startId === 'freie_fahrt' ? '+ Neu: Freie Fahrt Sund' : startId === 'm1' ? '+ Neue Kampagne' : '+ Ohne Weltstand starten (' + ((window.Shared_Protocol && Shared_Protocol.START_LABELS && Shared_Protocol.START_LABELS[startId]) || startId) + ')';
          R.text(ctx, lab, rx + 18, yy + 4, { color: on ? PAL.amber : PAL.star });
          if (chosen) R.text(ctx, 'GEWÄHLT', rx + rw - 8, yy + 4, { color: PAL.mint, align: 'right' });
          yy += rh + 4;
          return;
        }
        const wd = r.w;
        const ok = !wd.state || wd.state === 'ok';
        const date = this.relDate(wd.savedAt);
        const dw = R.measure(date, 1);
        R.text(ctx, this.fit(wd.name || wd.id, rw - dw - 90, 1), rx + 18, yy + 3, { color: ok ? (on ? PAL.amber : PAL.star) : PAL.grey });
        R.text(ctx, date, rx + rw - 8, yy + 3, { color: PAL.panelLight, align: 'right' });
        if (chosen) R.text(ctx, 'GEWÄHLT', rx + rw - 16 - dw, yy + 3, { color: PAL.mint, align: 'right' });
        if (ok) {
          R.text(ctx, this.fit(this.locLabel(wd.loc) + ' · ' + this.missionLabel(wd.mission, wd.step), rw - 26, 1), rx + 18, yy + 13, { color: PAL.mint });
          const crew = Array.isArray(wd.spieler) && wd.spieler.length ? 'Crew: ' + wd.spieler.join(', ') : 'Crew: –';
          const pt = 'Spielzeit ' + this.playLabel(wd.playTime);
          R.text(ctx, this.fit(crew, rw - R.measure(pt, 1) - 40, 1), rx + 18, yy + 23, { color: PAL.star });
          R.text(ctx, pt, rx + rw - 8, yy + 23, { color: PAL.panelLight, align: 'right' });
          if (wd.chronikLast) R.text(ctx, this.fit('„' + (typeof wd.chronikLast === 'string' ? wd.chronikLast : (wd.chronikLast.text || '')) + '“', rw - 26, 1), rx + 18, yy + 33, { color: PAL.ice });
        } else {
          this.warnIcon(ctx, rx + 8, yy + 18);
          R.text(ctx, 'Nicht ladbar: ' + (this.WORLD_STATE_TEXT[wd.state] || wd.state), rx + 18, yy + 13, { color: PAL.warn });
          if (wd.grund) R.wrap(String(wd.grund), rw - 26, 1).slice(0, 2).forEach((l, k) => R.text(ctx, l, rx + 18, yy + 23 + k * 10, { color: PAL.star }));
        }
        if (hold && hold.id === wd.id) {
          const f = Math.min(1, hold.t / holdMax);
          R.backdrop(ctx, rx + rw - 132, yy + rh - 10, 126, 9, 0.85);
          R.bar(ctx, rx + rw - 86, yy + rh - 7, 78, 4, f, PAL.red);
          R.text(ctx, hold.sent ? 'gelöscht …' : 'LÖSCHEN', rx + rw - 90, yy + rh - 10, { color: PAL.red, align: 'right', shadow: false });
        }
        yy += rh + 4;
      });
      if (!rows.length) R.text(ctx, 'Keine Weltstände.', x + 14, yy + 4, { color: PAL.panelLight });
      // Knöpfe unten
      const cur = rows[sel];
      const by = y + h - 24;
      const cont = !cur ? null : cur.neu ? 'Neu beginnen' : 'Fortsetzen';
      const contR = !cur ? 'Nichts gewählt' : cur.neu ? null : (cur.w.state && cur.w.state !== 'ok') ? 'Dieser Weltstand ist nicht ladbar' : null;
      R.button(ctx, x + 10, by, 150, 16, cont || 'Fortsetzen', { hotkey: 'Enter', disabled: !!contR, reason: contR, onClick: () => view.actions.uiActivate('worlds', cur ? cur.id : null) });
      const delR = !cur || cur.neu ? 'Erst einen Weltstand wählen' : cur.w.state === 'belegt' ? 'Gerade in einer anderen Runde geöffnet' : null;
      R.button(ctx, x + 170, by, 190, 16, 'Löschen (gedrückt halten)', { hotkey: 'Entf', disabled: !!delR, reason: delR, color: delR ? null : PAL.rust, onClick: () => view.actions.holdDelete(cur.id) });
      R.button(ctx, x + w - 110, by, 100, 16, 'Zurück', { hotkey: 'Esc', onClick: () => view.actions.uiActivate('worlds', 'back') });
      R.text(ctx, 'W/S wählen · Enter ' + (full ? 'fortsetzen statt neu' : 'wählen') + ' · Entf ' + String(holdMax).replace('.', ',') + ' s halten: löschen', VW / 2, by - 12, { color: PAL.panelLight, align: 'center' });
    },

    // ---------------------------------------------------------------- S2: Spielleiter, Kapitelkarte, Schützling
    PLANNING_WORDS: ['peilt', 'berät', 'siegelt'],
    planningOf(st) { const p = st && st.mission && st.mission.planning; return p && typeof p === 'object' ? p : null; },
    // Drei kleine Prägemarken neben dem Siegel: Stufe lesbar, auch wenn Art.drawSeal die Stufe nicht kennt
    drawStagePips(ctx, x, y, stage) {
      for (let i = 0; i < 3; i++) {
        const on = i <= stage;
        ctx.fillStyle = on ? PAL.brass : '#2E3A4A'; ctx.fillRect(x + i * 5, y, 3, 3);
        if (!on) { ctx.strokeStyle = '#4F6178'; ctx.lineWidth = 1; ctx.strokeRect(x + i * 5 + 0.5, y + 0.5, 2, 2); }
      }
    },
    planningText(p) { return 'Funk: ' + String(p.von || 'Hafenmeisterei') + ' ' + (this.PLANNING_WORDS[Math.max(0, Math.min(2, +p.stage || 0))]) + ' …'; },
    // HUD-Zeile (dezent, kein Countdown) unter der Auftragsliste
    // SUND-04b D: schmaler Status des laufenden Abenteuers (nur mit world.abenteuer.laufend, also Freie Fahrt Sund mit FAEDEN=1); gibt die neue Oberkante für die Planungszeile zurück
    drawAbenteuerStreifen(ctx, y) {
      const BR = window.Brett && Brett.modell ? Brett.modell() : null, T = window.PultTerminal;
      if (!BR || !BR.laufend || !BR.laufend.length || !T || !T.zeichneAbenteuerHud) return y;   // SPT-02 3: bei mehreren laufenden Abenteuern zeigt der Streifen das erste (die Liste steht im Terminal-Brett)
      return T.zeichneAbenteuerHud(ctx, y, Object.assign({}, BR.laufend[0], { neu: Brett.frisch(BR.laufend[0]) })) + 2;
    },
    drawPlanningLine(ctx, view, y) {
      const p = this.planningOf(view.state);
      if (!p) return y;
      const stage = Math.max(0, Math.min(2, +p.stage || 0));
      const text = this.fit(this.planningText(p), 160, 1);
      const w = Math.min(200, R.measure(text, 1) + 40);
      R.backdrop(ctx, 4, y, w, 14, 0.55);
      Net.guard('Hud.drawSeal', () => this.drawSeal(ctx, 12, y + 7, 10, 'ok', { stage }));
      R.text(ctx, text, 21, y + 3, { color: PAL.panelLight });
      this.drawStagePips(ctx, 4 + w - 17, y + 6, stage);
      return y + 16;
    },
    escortsOf(view) {
      const l = view.escorts || (view.state && view.state.space && view.state.space.escorts) || [];
      return Array.isArray(l) ? l.filter(e => e && e.id != null && !e.al).slice(0, 2) : [];
    },
    // EK4: Verbündete (al: 1) und Befehl des Legaten
    alliesOf(view) {
      const l = view.escorts || (view.state && view.state.space && view.state.space.escorts) || [];
      return Array.isArray(l) ? l.filter(e => e && e.id != null && e.al) : [];
    },
    // „VERBÜNDET · Fulminata ▮▮▮▮ · Audax ▮▮▯▯“; mehr als 3: „+N“. y0 = Oberkante, liefert die Unterkante
    // opts.measure: nur die Breite liefern (0 = nichts zu zeigen); opts.x: linke Kante statt mittig (zwei Zeilen nebeneinander)
    drawAlliesStrip(ctx, view, y0, opts) {
      const list = this.alliesOf(view);
      if (!list.length || this.szeneVon(view)) return opts && opts.measure ? 0 : y0;   // SUND-02a Client-Runde M2: während einer Sim-Szene ersetzt die Szenenzeile VERBÜNDET und BEFEHL
      const t = view.time; const shown = list.slice(0, 3);
      const head = 'VERBÜNDET';
      const parts = shown.map(e => {
        const down = e.state === 'kampfunfaehig';
        const nm = this.fit(R.escortName(e), opts && opts.row ? 64 : 80, 1);
        return { e, nm, down, w: R.measure(nm, 1) + 6 + 32 + (e.distress && !down ? R.measure('NOTRUF', 1) + 6 : 0) };
      });
      const more = list.length > shown.length ? '+' + (list.length - shown.length) : '';
      const wHead = R.measure(head, 1);
      const w = 8 + wHead + parts.reduce((s, p) => s + 10 + p.w, 0) + (more ? R.measure(more, 1) + 6 : 0) + 6;
      if (opts && opts.measure) return w;
      let x = opts && opts.x != null ? Math.round(opts.x) : Math.round(VW / 2 - w / 2);
      R.backdrop(ctx, x, y0, w, 13, 0.82);
      const anyDistress = parts.some(p => p.e.distress && !p.down);
      ctx.strokeStyle = R.ESCORT_COL.ally; ctx.lineWidth = 1;
      if (anyDistress) { ctx.setLineDash([3, 2]); ctx.strokeRect(x + 0.5, y0 + 0.5, w - 1, 12); ctx.setLineDash([]); } else { ctx.fillStyle = R.ESCORT_COL.ally; ctx.fillRect(x, y0, 2, 13); }
      R.text(ctx, head, x + 6, y0 + 3, { color: PAL.brass, shadow: false });
      x += 6 + wHead;
      for (const p of parts) {
        x += 10;
        R.text(ctx, p.nm, x, y0 + 3, { color: R.ESCORT_COL.ally, shadow: false });
        const bx = x + R.measure(p.nm, 1) + 6, frac = R.escortHpFrac(p.e);
        R.escortSegBar(ctx, bx, y0 + 4, frac, 32, 5, R.escortBarCol(p.e, frac));
        if (p.e.distress && !p.down) { const blink = Math.floor(t * 3) % 2 === 0; R.text(ctx, 'NOTRUF', bx + 38, y0 + 3, { color: blink ? PAL.star : PAL.amber, shadow: false }); }
        x += p.w;
      }
      if (more) R.text(ctx, more, x + 6, y0 + 3, { color: PAL.panelLight, shadow: false });
      return y0 + 14;
    },
    // EK4b: großes Banner „<Schiff> VERLOREN“ (5 s, rot, pulsierend) – der Verlust soll wehtun
    drawVerlust(ctx, v) {
      const a = Math.max(0, Math.min(1, v.age < 0.4 ? v.age / 0.4 : v.age > 4 ? 5 - v.age : 1));
      const text = String(v.name).toUpperCase() + ' VERLOREN';
      const w = Math.max(210, R.measure(text, 2) + 40), x = Math.round(VW / 2 - w / 2), y = 70;
      ctx.save(); ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(40,10,12,0.88)'; ctx.fillRect(x, y, w, 34);
      ctx.strokeStyle = Math.floor(v.age * 3) % 2 ? PAL.red : '#7A2420'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, w - 2, 32);
      R.text(ctx, text, VW / 2, y + 5, { color: PAL.red, align: 'center', scale: 2 });
      R.text(ctx, 'Die Besatzung ist in Kapseln entkommen.', VW / 2, y + 23, { color: PAL.star, align: 'center', shadow: false });
      ctx.restore();
    },
    // „BEFEHL · Durchbrechen 1/2 · 2:30“ (Zeile unter dem Funk bzw. im Titelbalken der Konsolen); y0 = Oberkante, liefert die Unterkante
    flotteBefehl(view) { const f = view.state && view.state.flotte; return f && f.b ? f.b : null; },
    // SUND-02a Client-Runde M2: Szenenzeile der Sim-Szene (Freie Fahrt Sund) statt VERBÜNDET/BEFEHL, an derselben Stelle auf allen Konsolen, im HUD und auf dem Hauptschirm.
    // Daten: state.flotte.sz (Server: kriegslage-szene.js snapshot) und flotte.wl (Welle k/n). -> null ohne Sim-Szene (dann alles wie bisher)
    // Fixrunde H6: ein unbrauchbares sz (unbekannte Phase, Vorwarnung ohne [Rest, Dauer]) gilt als nicht vorhanden: VERBÜNDET/BEFEHL und alle Leisten bleiben wie vorher
    szeneVon(view) {
      const f = view && view.state && view.state.flotte;
      const sz = f && f.sz;
      if (!sz || typeof sz !== 'object' || !'vkfsn'.includes(sz.p) || String(sz.p).length !== 1) return null;
      if (sz.p === 'v' && !(Array.isArray(sz.v) && sz.v.length >= 2 && Number.isFinite(+sz.v[0]) && Number.isFinite(+sz.v[1]))) return null;
      return sz;
    },
    // Konstanten der Szenenzeile: x an den Konsolen, Mindestbreite der Vorwarnung, Höhen
    SZ_X_KONSOLE: 264, SZ_MIN_W: 198, SZ_H_HOCH: 27, SZ_H_FLACH: 14,
    // SUND-02b UI2 (Review A2): rechte Grenzen der Zeile: an den Konsolen das Ende der Ops-Karte (x 466, danach Zielkasten „ZIEL“; an der Steuer endet die Frontsicht bei 443),
    // im Captain-Funk-Reiter der Beginn von MISSION (x 431, 2 px Luft). „ANGRIFF AUF POSTEN · WELLE 1/3 · 1 Gegner“ ist 232 px breit und lief über beide hinaus.
    SZ_X_RECHTS: 466, SZ_X_RECHTS_FUNK: 429,
    // x der Szenenzeile: Konsolen bei SZ_X_KONSOLE, nach links gerückt, wenn sie sonst über SZ_X_RECHTS liefe; Captain-Funk-Reiter, HUD und Schirm mittig (Funk-Reiter: höchstens bis MISSION)
    szeneStripX(view, w) {
      const konsole = view && view.me && view.me.console;
      const funk = konsole === 'captain' && window.Consoles && window.Consoles.tab === 0;
      if (konsole && !funk) return Math.max(0, Math.min(this.SZ_X_KONSOLE, this.SZ_X_RECHTS - w));
      const mitte = Math.round(VW / 2 - w / 2);
      return funk ? Math.max(0, Math.min(mitte, this.SZ_X_RECHTS_FUNK - w)) : mitte;
    },
    // Zeilen der Szenenzeile: { kopf, kopfFarbe, text?, textFarbe, sek?, anteil?, hoch } – nur Inhalt, kein Zeichnen (prüfbar)
    szeneZeile(view) {
      const sz = this.szeneVon(view); if (!sz) return null;
      // Fixrunde S-3: Die Köpfe (FEINDKONTAKT, WELLE, FLAGGSCHIFF, NIEDERLAGE) stehen im helleren PULT.notruf (#FF6B5E): auf Tisch #0B0E1A 5,3 : 1 unter Protanopie (PULT.rot #E0473C nur 3,4 : 1);
      // der Streifen bleibt PULT.rot (akzentFeind)
      const KT = window.KarteTokens, T = KT && KT.PULT || {}, f = view.state.flotte, wl = f.wl;
      const welle = wl ? (wl[2] ? 'Überdruck' : 'Welle ' + wl[0] + '/' + wl[1]) : '';
      const wellenZahl = wl ? wl[1] + (wl[1] === 1 ? ' Welle' : ' Wellen') : '';   // N8: in der Vorwarnung „3 Wellen“ statt „Welle 0/3“ (las sich wie ein Fehler)
      const rot = T.notruf || T.rot || PAL.red, hell = T.hell || PAL.star, mint = T.mint || PAL.mint;
      if (Array.isArray(sz.w) && sz.w.length >= 2 && Number.isFinite(+sz.w[0]) && Number.isFinite(+sz.w[1])) {   // SUND-02b E: der Halteprozess des Verrats läuft (Warnung an alle Spieler; Abbruch an der Ops kostet nichts)
        return { hoch: true, kopf: 'HOCHVERRAT AN ROM', kopfFarbe: rot, text: 'Ruf sinkt bei Beginn · Abbruch kostenlos', textFarbe: hell, sek: +sz.w[0], anteil: +sz.w[1] > 0 ? Math.max(0, Math.min(1, +sz.w[0] / +sz.w[1])) : 0 };
      }
      if (sz.p === 'v') {
        const fa = KT && KT.FARBE && KT.FARBE.fraktion && KT.FARBE.fraktion[{ ger: 'g', pirat: 'p', rom: 'r' }[sz.f]];   // Namen aus den Karten-Tokens (eine Quelle)
        const fr = (fa && fa.name) || 'Feind';
        const v = sz.v;
        return { hoch: true, kopf: sz.x ? 'ANGRIFF AUF POSTEN' : 'FEINDKONTAKT', kopfFarbe: rot, text: fr + ' · ' + (KT ? KT.staerkeName(sz.k) : '') + (wellenZahl ? ' · ' + wellenZahl : ''), textFarbe: hell, sek: v[0], anteil: v[1] > 0 ? Math.max(0, Math.min(1, v[0] / v[1])) : 0 };
      }
      if (sz.p === 'k' && sz.vt) return { hoch: false, kopf: 'VERRAT', kopfFarbe: rot, text: sz.g != null ? (sz.g === 1 ? ' · 1 Gegner' : ' · ' + sz.g + ' Gegner') : '', textFarbe: hell };   // SUND-02b E: Beschuss auf römische Verbündete
      if (sz.p === 'k') return { hoch: false, kopf: sz.x ? 'ANGRIFF AUF POSTEN' : (welle ? welle.toUpperCase() : 'GEFECHT'), kopfFarbe: rot, text: (sz.x && welle ? ' · ' + welle.toUpperCase() : '') + (sz.g != null ? (sz.g === 1 ? ' · 1 Gegner' : ' · ' + sz.g + ' Gegner') : ''), textFarbe: hell };
      if (sz.p === 'f') return { hoch: false, kopf: 'FLAGGSCHIFF', kopfFarbe: rot, text: sz.kd ? ' · ' + sz.kd : '', textFarbe: hell };
      if (sz.p === 's') return { hoch: false, akzent: mint, kopf: 'SIEG', kopfFarbe: mint, text: ' · ' + (sz.vt ? 'Römische Schiffe vernichtet' : sz.x ? 'Posten gesprengt' : sz.o ? sz.o + ' hält' : 'Flotte bricht ab'), textFarbe: hell };
      if (sz.p === 'n') return { hoch: false, kopf: 'NIEDERLAGE', kopfFarbe: rot, text: ' · ' + (sz.vt || sz.x ? 'Angriff gescheitert' : sz.o ? sz.o + ' verloren' : 'Feind hält den Sektor'), textFarbe: hell };
      return null;
    },
    // Fixrunde N4: Unterkante der Szenenzeile an den Konsolen (y 9 + Höhe + 1; 0 ohne Szene) und der Einzug, den Kartenbeschriftungen (Rand-Marker, Zoom-Anzeige) darunter brauchen
    szeneUnten(view) { return this.szeneVon(view) ? 9 + this.szenenHoehe(view) + 1 : 0; },
    szeneRandOben(view, kartenY) { const u = this.szeneUnten(view); return u ? Math.max(0, u + 2 - kartenY) : 0; },
    // Höhe der Szenenzeile (0 ohne Szene): Vorwarnung 27, sonst 14
    szenenHoehe(view) { const Z = this.szeneZeile(view); return Z ? (Z.hoch ? this.SZ_H_HOCH : this.SZ_H_FLACH) : 0; },
    // Fixrunde N1: Voxel-Sitz, Blick auf den Hauptschirm mit Szenenzeile: Lagefunk-Tafel und Hinweise rücken unter die Zeile (Sitz.szeneUnten); sonst 0
    sitzVersatz(view) {
      const u = window.Sitz && Sitz.szeneUnten ? Sitz.szeneUnten(view) : 0;
      return u > 0 ? Math.max(0, u + 3 - LAGEFUNK_Y) : 0;
    },
    drawSzenenStrip(ctx, view, y0, opts) {
      const Z = this.szeneZeile(view); if (!Z) return opts && opts.measure ? 0 : y0;
      const T = (window.KarteTokens && KarteTokens.PULT) || {};
      const tisch = T.tisch || '#0B0E1A', messing = T.messing || PAL.brass, warn = T.warn || PAL.warn, aus = T.lampeAus || '#18202F';
      let w, h;
      if (Z.hoch) { w = Math.max(this.SZ_MIN_W, 14 + Math.max(R.measure(Z.kopf, 1), R.measure(Z.text, 1)) + 6 + R.measure(String(Z.sek) + ' s', 2)); h = this.SZ_H_HOCH; }
      else { w = 10 + R.measure(Z.kopf, 1) + R.measure(Z.text, 1) + 6; h = this.SZ_H_FLACH; }
      if (opts && opts.measure) return w;
      // an den Konsolen links bei x 264 (Mock des Designers: rechts neben dem Bildmittelpunkt, die Konsolen-Anzeige reicht bis x ~465), im HUD und auf dem Schirm mittig
      const x = opts && opts.x != null ? Math.round(opts.x) : this.szeneStripX(view, w);
      ctx.fillStyle = tisch; ctx.fillRect(x, y0, w, h);
      ctx.strokeStyle = messing; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y0 + 0.5, w - 1, h - 1);
      ctx.fillStyle = Z.akzent || (window.KarteTokens && KarteTokens.FARBE.funk.akzentFeind) || T.rot || PAL.red; ctx.fillRect(x, y0, 3, h);   // roter Akzentstreifen wie beim Lagefunk, bei SIEG Mint wie der Kopf (N6)
      if (Z.hoch) {
        R.text(ctx, Z.kopf, x + 7, y0 + 3, { color: Z.kopfFarbe, shadow: false });
        R.text(ctx, Z.text, x + 7, y0 + 13, { color: Z.textFarbe, shadow: false });
        R.text(ctx, Z.sek + ' s', x + w - 6, y0 + 3, { color: warn, align: 'right', scale: 2, shadow: false });
        const bw = w - 13;
        ctx.fillStyle = aus; ctx.fillRect(x + 7, y0 + h - 4, bw, 2);
        ctx.fillStyle = warn; ctx.fillRect(x + 7, y0 + h - 4, Math.round(bw * Z.anteil), 2);
      } else {
        R.text(ctx, Z.kopf, x + 7, y0 + 3, { color: Z.kopfFarbe, shadow: false });
        if (Z.text) R.text(ctx, Z.text, x + 7 + R.measure(Z.kopf, 1), y0 + 3, { color: Z.textFarbe, shadow: false });
      }
      return y0 + h + 1;
    },
    drawBefehlStrip(ctx, view, y0, opts) {
      if (this.szeneVon(view)) return this.drawSzenenStrip(ctx, view, y0, opts);
      const b = this.flotteBefehl(view); const f = view.state.flotte;
      if (!b && !(f && (f.wl || f.nq))) return opts && opts.measure ? 0 : y0;
      const t = view.time;
      let text = '', col = PAL.amber;
      if (b) {
        const art = R.FLOTTE_ART_NAMEN[b.a] || b.a;
        if (b.st === 1) { text = art + ' – erfüllt'; col = PAL.mint; }
        else if (b.st === 2) { text = art + ' – gescheitert' + (b.g === 'zeit' ? ' (zu langsam)' : b.g === 'schiff' ? ' (Schiff verloren)' : ''); col = PAL.red; }
        else {
          text = art;
          if (b.w) text += ' ' + Math.min(b.i, b.w.length) + '/' + b.w.length;
          else if (b.n) text += ' ' + b.k + '/' + b.n;
          if (b.r != null) { const m = Math.floor(b.r / 60), s = b.r % 60; text += ' · ' + m + ':' + (s < 10 ? '0' : '') + s; if (b.r <= 20 && Math.floor(t * 3) % 2 === 0) col = PAL.red; }
        }
      }
      if (f && f.wl) text += (text ? ' · ' : '') + (f.wl[2] ? 'ÜBERDRUCK' : 'Welle ' + f.wl[0] + '/' + f.wl[1]);
      if (f && f.nq) text += ' · Nachschub ' + f.nq;
      const head = 'BEFEHL · ';
      const w = Math.min(300, 8 + R.measure(head, 1) + R.measure(text, 1) + 6);
      if (opts && opts.measure) return w;
      const x = opts && opts.x != null ? Math.round(opts.x) : Math.round(VW / 2 - w / 2);
      R.backdrop(ctx, x, y0, w, 13, 0.82);
      ctx.fillStyle = col; ctx.fillRect(x, y0, 2, 13);
      R.text(ctx, head, x + 6, y0 + 3, { color: PAL.brass, shadow: false });
      R.text(ctx, text, x + 6 + R.measure(head, 1), y0 + 3, { color: col, shadow: false });
      return y0 + 14;
    },
    // „SCHÜTZLING · Name ▮▮▮▯“ oben mittig. y0 = Oberkante; liefert die Unterkante
    drawEscortStrip(ctx, view, y0, opts) {
      const list = this.escortsOf(view);
      if (!list.length) return y0;
      const t = view.time;
      if (opts && opts.row && list.length > 1) return this.drawEscortRow(ctx, view, y0, list, t);
      let y = y0;
      for (const e of list) {
        const down = e.state === 'kampfunfaehig', safe = e.state === 'entkommen';
        const name = R.escortName(e);
        const tag = down ? 'KAMPFUNFÄHIG' : safe ? 'IN SICHERHEIT' : e.distress ? 'NOTRUF' : '';
        const head = 'SCHÜTZLING · ';
        const nm = this.fit(name, 120, 1);
        const wHead = R.measure(head, 1), wName = R.measure(nm, 1), wTag = tag ? R.measure(tag, 1) + 6 : 0;
        const w = 8 + wHead + wName + 6 + 34 + wTag + 6;
        const x = Math.round(VW / 2 - w / 2);
        R.backdrop(ctx, x, y, w, 13, 0.82);
        const ring = down ? R.ESCORT_COL.wreck : R.escortRingCol(e, t);
        ctx.strokeStyle = ring; ctx.lineWidth = 1;
        if (e.distress && !down) { ctx.setLineDash([3, 2]); ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 12); ctx.setLineDash([]); }
        else { ctx.fillStyle = ring; ctx.fillRect(x, y, 2, 13); }
        R.text(ctx, head, x + 6, y + 3, { color: PAL.brass, shadow: false });
        R.text(ctx, nm, x + 6 + wHead, y + 3, { color: down ? R.ESCORT_COL.wreck : R.ESCORT_COL.ice, shadow: false });
        const frac = R.escortHpFrac(e);
        const bx = x + 6 + wHead + wName + 6;
        R.escortSegBar(ctx, bx, y + 4, frac, 32, 5, down ? R.ESCORT_COL.wreck : frac < 0.3 ? PAL.red : frac < 0.6 ? PAL.amber : R.ESCORT_COL.ice);
        if (tag) {
          const blink = e.distress && !down && Math.floor(t * 3) % 2 === 0;
          R.text(ctx, tag, bx + 38, y + 3, { color: down ? PAL.red : safe ? PAL.mint : blink ? PAL.star : PAL.amber, shadow: false });
        }
        y += 14;
      }
      return y;
    },
    // Konsolen (Titelbalken): mehrere Schützlinge nebeneinander, kompakt
    drawEscortRow(ctx, view, y, list, t) {
      const head = 'SCHÜTZLING';
      const parts = list.map(e => {
        const down = e.state === 'kampfunfaehig', safe = e.state === 'entkommen';
        const tag = down ? 'KAMPFUNF.' : safe ? 'SICHER' : e.distress ? 'NOTRUF' : '';
        const nm = this.fit(R.escortName(e), 84, 1);
        return { e, down, safe, tag, nm, w: R.measure(nm, 1) + 6 + 32 + (tag ? R.measure(tag, 1) + 6 : 0) };
      });
      const wHead = R.measure(head, 1);
      const w = 8 + wHead + parts.reduce((s, p) => s + 10 + p.w, 0) + 6;
      let x = Math.round(VW / 2 - w / 2);
      R.backdrop(ctx, x, y, w, 13, 0.82);
      const any = parts.some(p => p.e.distress && !p.down);
      ctx.strokeStyle = any ? R.escortRingCol(parts.find(p => p.e.distress && !p.down).e, t) : R.ESCORT_COL.ice; ctx.lineWidth = 1;
      if (any) { ctx.setLineDash([3, 2]); ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 12); ctx.setLineDash([]); } else { ctx.fillStyle = R.ESCORT_COL.ice; ctx.fillRect(x, y, 2, 13); }
      R.text(ctx, head, x + 6, y + 3, { color: PAL.brass, shadow: false });
      x += 6 + wHead;
      for (const p of parts) {
        x += 10;
        ctx.fillStyle = '#4F6178'; ctx.fillRect(x - 6, y + 3, 1, 7);
        R.text(ctx, p.nm, x, y + 3, { color: p.down ? R.ESCORT_COL.wreck : R.ESCORT_COL.ice, shadow: false });
        const bx = x + R.measure(p.nm, 1) + 6, frac = R.escortHpFrac(p.e);
        R.escortSegBar(ctx, bx, y + 4, frac, 32, 5, p.down ? R.ESCORT_COL.wreck : frac < 0.3 ? PAL.red : frac < 0.6 ? PAL.amber : R.ESCORT_COL.ice);
        if (p.tag) { const blink = p.e.distress && !p.down && Math.floor(t * 3) % 2 === 0; R.text(ctx, p.tag, bx + 38, y + 3, { color: p.down ? PAL.red : p.safe ? PAL.mint : blink ? PAL.star : PAL.amber, shadow: false }); }
        x += p.w;
      }
      return y + 14;
    },
    // Kapitelkarte (Overlay, Enter schließt)
    drawChapter(ctx, view, ch) {
      if (!ch) return;
      const age = (performance.now() - (ch.t0 || 0)) / 1000;
      const a = Math.max(0, Math.min(1, age / 0.5));
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(11,14,26,0.78)'; ctx.fillRect(0, 0, VW, VH);
      const w = 400, x = Math.round(VW / 2 - w / 2);
      const lines = R.wrap(ch.text || '', w - 48, 1).slice(0, 10);
      const titleLines = R.wrap(String(ch.title || '').toUpperCase(), w - 40, 2).slice(0, 2);
      const h = 96 + titleLines.length * 17 + lines.length * 11;
      const y = Math.round(VH / 2 - h / 2);
      R.panel(ctx, x, y, w, h, { style: 'brass' });
      Net.guard('Hud.drawSeal', () => this.drawSeal(ctx, VW / 2, y + 22, 24, 'ok', { stage: 2 }));
      R.text(ctx, String(ch.kopf || 'KAPITEL ABGESCHLOSSEN').toUpperCase(), VW / 2, y + 40, { color: PAL.brass, align: 'center' });   // EK8: Kette sagt „Neues Kapitel“
      let ly = y + 54;
      for (const l of titleLines) { R.text(ctx, l, VW / 2, ly, { color: PAL.amber, scale: 2, align: 'center' }); ly += 17; }
      ly += 4;
      for (const l of lines) { R.text(ctx, l, VW / 2, ly, { color: PAL.star, align: 'center' }); ly += 11; }
      R.button(ctx, VW / 2 - 70, y + h - 26, 140, 18, 'Weiterspielen', { hotkey: 'Enter', onClick: () => view.actions.closeChapter && view.actions.closeChapter() });
      ctx.globalAlpha = 1;
    },

    // ---------------------------------------------------------------- Siegel „Weltstand gesichert“, Pause
    saveSeal: null,
    showSaveSeal(ok, text) { this.saveSeal = { t: performance.now() / 1000, ok: !!ok, text: String(text || '') }; },
    // Art.drawSeal(ctx, x, y, size, variant) – Mittelpunkt x/y; ohne Art eine kleine Raute in Siegelrot mit Messingkante
    // S2: opts.stage 0|1|2 = Prägestufen (0 Peilung, 1 Rat berät, 2 gesiegelt) – Art.drawSeal(..., { stage }), sonst Fallback
    drawSeal(ctx, x, y, size, variant, opts) {
      const staged = opts && opts.stage != null;
      if (R.art('drawSeal', 'drawSeal', staged ? [ctx, x, y, size, variant, opts] : [ctx, x, y, size, variant])) return;
      const s = size / 2;
      if (staged && opts.stage < 2) {
        // 0: nur gestrichelter Messingrand (Peilung); 1: Rand + halb geprägte Füllung (Rat berät)
        ctx.save();
        if (opts.stage >= 1) { ctx.fillStyle = PAL.seal; ctx.beginPath(); ctx.moveTo(x - s, y); ctx.arc(x, y, s, Math.PI, 0); ctx.closePath(); ctx.fill(); }
        ctx.strokeStyle = PAL.brass; ctx.lineWidth = 1; ctx.setLineDash(opts.stage >= 1 ? [] : [2, 2]);
        ctx.beginPath(); ctx.arc(x, y, s - 0.5, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
        return;
      }
      const diamond = (r) => { ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); };
      diamond(s); ctx.fillStyle = variant === 'warn' ? '#6A5320' : PAL.seal; ctx.fill();
      ctx.strokeStyle = variant === 'warn' ? PAL.warn : PAL.brass; ctx.lineWidth = 1; ctx.stroke();
      diamond(Math.max(1.5, s * 0.4)); ctx.fillStyle = variant === 'warn' ? PAL.warn : PAL.brass; ctx.fill();
    },
    drawSaveSeal(ctx, view) {
      const s = this.saveSeal;
      if (!s) return;
      const dur = (CFG.menu && CFG.menu.savedNoticeTime) || 2.5;
      const life = s.ok ? dur : dur + 1.5;
      const age = performance.now() / 1000 - s.t;
      if (age > life) { this.saveSeal = null; return; }
      const a = age < 0.15 ? age / 0.15 : age > life - 0.5 ? Math.max(0, (life - age) / 0.5) : 1;
      const st = view.state || {};
      const me = view.me;
      const inGame = st.phase && st.phase !== 'lobby' && me;
      const carry = !!(inGame && me.carry && !me.console);
      const kons = !!(inGame && me.console);   // an einer Konsole: kompaktes Siegel rechts neben der Statusleiste (Höhe 14, x 270), damit „AM GERÄT“ und die Hilfe frei bleiben
      const h = kons ? 14 : 22;
      let y = kons ? VH - 18 : VH - h - 4 - (carry ? (view.self && view.self.zone === 'away' ? 62 : 24) : 0);
      if (kons && window.PultBefehl && PultBefehl.einblendungOben) { const eb = PultBefehl.einblendungOben(); if (eb) y = Math.min(y, eb - h - 4); }   // BOT-01 C3: die offene Befehlstafel (Einblendung im Ego-Sitz, y 261 bis 346) bleibt frei, das Siegel sitzt darüber
      if (inGame && !kons && this.bodenOben != null) y = Math.min(y, this.bodenOben - h - 4);   // AUS-02 Nacharbeit: das Boden-Panel (Hilfezeile ganz unten) bleibt frei, das Siegel sitzt darüber
      if (inGame && !kons && window.Funkwahl && Funkwahl.offen()) y = Math.min(y, Funkwahl.rechteck(null, null, undefined, view).y - h - 4);   // SUND-03b UI (S9): steht unten mittig eine Funk-Antwortleiste, kommt das Siegel darüber
      // Lobby (QA-Abnahme S1): Siegel eine Zeile höher, links neben „Ton aktiv“ – dort ist Platz für den Ort.
      // Passt der volle Text nicht, dann „Gesichert · <Ort>“, sonst nur „Weltstand gesichert“; die Hinweiszeile bleibt frei.
      let text;
      if (inGame) {
        // QA-INTEGRATION S2: läuft unten eine ODA-Zeile (nicht an der Konsole), darf das Siegel nicht hineinragen
        const odaBottom = this.oda && this.oda.cur && !(me && me.console);
        let room = odaBottom ? Math.max(80, Math.round(VW / 2 - 142) - 4 - 34 - 6) : 300;
        const parts = s.text.split(' · ');
        const short = parts[0].split(' – ')[0];
        const cands = [s.text, parts.length > 1 ? 'Gesichert · ' + parts.slice(1).join(' · ') : null, short];
        // LIV-02 Nacharbeit: steht die Frage „Limit erhöhen?“ (DOM-Leiste x 356..630, y 343..359), endet das kompakte Siegel (x 270, Breite Text + 24) spätestens bei x 352: Kurzform „Gesichert“, Raum höchstens 58
        if (kons && window.KontingentFrage && KontingentFrage.offen()) { room = Math.min(room, KONT_LEISTE.x - 4 - 270 - 24); cands.push('Gesichert'); }
        text = cands.find(c => c && R.measure(c, 1) <= room) || this.fit(short, room, 1);
      } else {
        y = VH - h - 26;
        const short = s.text.split(' · ')[0].split(' – ')[0];
        const parts = s.text.split(' · ');
        const cands = [s.text, parts.length > 1 ? 'Gesichert · ' + parts.slice(1).join(' · ') : null, short];
        const tone = view.audioOn ? 'Ton aktiv' : 'Klick oder Taste aktiviert den Ton';
        const room = Math.max(96, Math.floor((VW - R.measure(tone, 1)) / 2) - 4 - 34 - 6);
        text = cands.find(c => c && R.measure(c, 1) <= room) || this.fit(short, room, 1);
      }
      const w = R.measure(text, 1) + (kons ? 24 : 34), x = kons ? 270 : 4;
      const col = s.ok ? PAL.mint : PAL.warn;
      ctx.globalAlpha = a;
      R.backdrop(ctx, x, y, w, h, 0.85);
      ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      const stamp = s.ok ? 1 + 0.35 * Math.max(0, 1 - age / 0.3) : 1;   // kurzer „Stempel“-Effekt
      Net.guard('Hud.drawSeal', () => this.drawSeal(ctx, x + (kons ? 9 : 12), y + h / 2, Math.round((kons ? 10 : 16) * stamp), s.ok ? 'ok' : 'warn'));
      R.text(ctx, text, x + (kons ? 18 : 24), y + h / 2 - 4, { color: col });
      ctx.globalAlpha = 1;
    },
    // LIV-02 Nacharbeit: Lage der Leiste „Limit erhöhen?“ in Canvas-Einheiten (das Element ist DOM, kontingent-frage-ui.js rechnet mit Client.scale um). Unten rechts im Streifen y 343..359 (an den Konsolen frei);
    // zu Fuß (ohne Konsole) darüber, wenn unten das Boden-Panel, die ODA-Zeile oder die Funkwahl steht (wie drawSaveSeal). Der Client ruft das je Frame auf, solange die Frage offen ist.
    kontingentLeiste(view) {
      const st = (view && view.state) || {}, me = view && view.me;
      const inGame = !!(st.phase && st.phase !== 'lobby' && me);
      let y = KONT_LEISTE.y;
      if (inGame && !me.console) {
        if (this.bodenOben != null) y = Math.min(y, this.bodenOben - KONT_LEISTE.h - 4);
        const o = this.odaHoehe(view);
        if (o > 0) y = Math.min(y, VH - o - 6 - KONT_LEISTE.h - 4);
        if (window.Funkwahl && Funkwahl.offen()) y = Math.min(y, Funkwahl.rechteck(null, null, undefined, view).y - KONT_LEISTE.h - 4);
      }
      return { x: KONT_LEISTE.x, y, w: KONT_LEISTE.w, h: KONT_LEISTE.h };
    },
    drawPause(ctx, view, menuOpen) {
      const st = view.state;
      if (!st || !st.paused || menuOpen || st.phase === 'lobby') return;
      const label = 'PAUSE';
      const w = R.measure(label, 1) + 16;
      R.backdrop(ctx, VW / 2 - w / 2, VH / 2 - 40, w, 13, 0.8);
      R.text(ctx, label, VW / 2, VH / 2 - 37, { color: PAL.ice, align: 'center' });
    },

    // ---------------------------------------------------------------- Ende
    // EK8: Abspann der Kampagnenkette (Snapshot abspann { titel, text, bloecke: [{ kopf, zeilen }] }, nur in Phase end). Die Zeilen
    // laufen von unten durch das Bild und bleiben stehen, sobald der Anfang oben angekommen ist. Kein freies Spiel danach: Enter
    // führt über das Hauptmenü zurück in die Lobby (beendet die Partie für alle).
    drawAbspann(ctx, view) {
      const st = view.state, ab = st.abspann, s = st.stats || {};
      const key = (ab.titel || '') + '|' + (ab.text || '');
      if (this.abspannKey !== key) { this.abspannKey = key; this.abspannT0 = view.time; }
      const cx = VW / 2, colW = 400, top = 30, bottom = 306;
      ctx.fillStyle = 'rgba(8,10,20,0.95)'; ctx.fillRect(0, 0, VW, VH);
      // Inhalt als Liste (Art, Text, Höhe)
      const items = [];
      items.push({ k: 'titel', t: String(ab.titel || 'Abspann').toUpperCase(), h: 26 });
      if (this.endTitle) items.push({ k: 'sub', t: String(this.endTitle), h: 14 });
      for (const l of R.wrap(String(ab.text || this.endText || ''), colW, 1).slice(0, 4)) items.push({ k: 'text', t: l, h: 11 });
      items.push({ k: 'luft', t: '', h: 12 });
      for (const b of ab.bloecke || []) {
        items.push({ k: 'kopf', t: String(b.kopf || ''), h: 14 });
        for (const z of b.zeilen || []) items.push({ k: 'zeile', t: String(z), h: 11 });
        items.push({ k: 'luft', t: '', h: 12 });
      }
      items.push({ k: 'kopf', t: 'BILANZ', h: 14 });
      items.push({ k: 'zeile', t: 'Spielzeit  ' + fmtTime(s.elapsed != null ? s.elapsed : st.time), h: 11 });
      items.push({ k: 'zeile', t: 'Abschüsse  ' + (s.kills || 0) + '   Reparaturen  ' + (s.repairs || 0), h: 11 });
      // SUND-04a-3: optionaler Schlusssatz (abspann.schluss) als letzte Zeile NACH der Bilanz; fehlt das Feld, bleibt der Abspann der Kampagne unverändert
      if (ab.schluss) {
        items.push({ k: 'luft', t: '', h: 14 });
        for (const l of R.wrap(String(ab.schluss), colW, 1).slice(0, 3)) items.push({ k: 'schluss', t: l, h: 12 });
      }
      // Welle 5 (M2): Titel und Untertitel (die ersten Einträge: Art 'titel' und 'sub') stehen fest, sobald der Lauf oben angekommen ist; nur der Rest läuft darunter weiter (und endet
      // unten bündig, wenn er nicht ganz hineinpasst). Passt alles ins Bild, ist das Ergebnis dasselbe wie die eine Liste vorher. Der Ausschnitt bleibt 3 px innerhalb der Linien.
      const kopfN = items.findIndex((i) => i.k !== 'titel' && i.k !== 'sub');
      const kopfH = items.slice(0, kopfN).reduce((a, i) => a + i.h, 0), restH = items.slice(kopfN).reduce((a, i) => a + i.h, 0);
      const t = Math.max(0, view.time - this.abspannT0);
      const runY = bottom - t * 18;                 // Anfang der Liste: startet unten, steigt
      const kopfY = Math.max(top + 8, runY);        // oben angekommen: der Titel bleibt stehen
      const restOben = top + 8 + kopfH;             // Der Scrollbereich beginnt unter dem Kopf
      const restY = Math.max(Math.min(restOben, bottom - restH), runY + kopfH);
      ctx.save();
      ctx.beginPath(); ctx.rect(0, top - 3, VW, bottom - top + 6); ctx.clip();
      let y = kopfY;
      for (let n = 0; n < items.length; n++) {
        const i = items[n];
        if (n === kopfN) {   // ab hier der Scrollbereich: er wird unter dem Kopf abgeschnitten
          y = restY; ctx.restore(); ctx.save();
          ctx.beginPath(); ctx.rect(0, restOben - 3, VW, bottom + 3 - (restOben - 3)); ctx.clip();
        }
        if (y + i.h >= top - 6 && y <= bottom + 6) {
          if (i.k === 'titel') R.text(ctx, i.t, cx, y, { color: PAL.amber, scale: 2, align: 'center' });
          else if (i.k === 'sub') R.text(ctx, i.t, cx, y, { color: PAL.mint, align: 'center' });
          else if (i.k === 'text') R.text(ctx, i.t, cx, y, { color: PAL.star, align: 'center' });
          else if (i.k === 'kopf') R.text(ctx, i.t, cx, y + 2, { color: PAL.brass, align: 'center' });
          else if (i.k === 'zeile') R.text(ctx, i.t, cx, y, { color: PAL.panelLight, align: 'center' });
          else if (i.k === 'schluss') R.text(ctx, i.t, cx, y, { color: PAL.star, align: 'center' });   // Welle 5 (K2): nicht Mint, auch nicht beim Fall von Palatina
        }
        y += i.h;
      }
      ctx.restore();
      ctx.fillStyle = PAL.brass; ctx.fillRect(cx - colW / 2, top - 8, colW, 1); ctx.fillRect(cx - colW / 2, bottom + 8, colW, 1);
      R.button(ctx, cx - 100, 322, 200, 18, 'Zum Hauptmenü', { hotkey: 'Enter', onClick: () => view.actions.abspannEnde() });
      R.text(ctx, 'Beendet die Partie für alle. Der Weltstand bleibt gespeichert.', cx, 345, { color: PAL.panelLight, align: 'center' });
    },
    // SYS-01 A2b: Einblendung „SCHIFF ZERSTÖRT – Ihr habt verloren“ über allen Stationen, solange ship.reaktorTod.tot gesetzt ist (nicht bei phase end: dann hat der Endschirm der
    // Partie das Wort). OK (Klick, Enter, E) schickt menu zerstoertOk; die Partie endet, wenn alle verbundenen Spieler bestätigt haben (game.zerstoertOk).
    drawSchiffZerstoert(ctx, view) {
      const PS = window.PultSysteme; if (!PS) return;
      const T = PS.TOKENS, M = T.MASS.banderole, F = PS.farben(window.Pult ? Pult.skinId(view) : 'rom');
      const w = 420, h = 70, x = (VW - w) / 2, y = (VH - h) / 2;
      ctx.fillStyle = window.Pult ? Pult.rgba(F.grund, 0.9) : F.grund; ctx.fillRect(0, 0, VW, VH);
      ctx.fillStyle = F.grund; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = F.kachelRand; ctx.fillRect(x, y, w, 1); ctx.fillRect(x, y + h - 1, w, 1); ctx.fillRect(x, y, 1, h); ctx.fillRect(x + w - 1, y, 1, h);   // 1-px-Rahmen
      ctx.fillStyle = F.banderole; ctx.fillRect(x, y, w, M.h);   // rote Kopfleiste wie die Banderole
      R.text(ctx, T.TEXT.schiffZerstoert, VW / 2, y + 5, { color: F.banderoleText, align: 'center', shadow: false });
      const rt = (view.state && view.state.ship && view.state.ship.reaktorTod) || {};
      const mehrere = PROTO.menschenZahl(view.state) > 1;   // BOT-01 A1: Zerstört-Einblendung wartet auf Menschen
      // SYS-01 A2 Nacharbeit: „wartet auf n Spieler“, solange nicht alle bestätigt haben (nach meinem OK, oder immer bei mehreren Spielern)
      if (rt.wartet > 0 && (view.zerstoertOkGesendet || mehrere)) R.text(ctx, PS.text(T.TEXT.schiffWartet, { n: rt.wartet }), VW / 2, view.zerstoertOkGesendet ? y + h - 20 : y + h - 38, { color: F.text, align: 'center', shadow: false });
      if (!view.zerstoertOkGesendet) R.button(ctx, VW / 2 - 50, y + h - 26, 100, 18, T.TEXT.schiffOk, { hotkey: 'Enter', onClick: () => view.actions.zerstoertOk && view.actions.zerstoertOk() });
    },
    drawEnd(ctx, view) {
      const st = view.state;
      if (st.abspann) return this.drawAbspann(ctx, view);   // EK8
      const s = st.stats || {};
      const x = 130, y = 40, w = 380, h = 280;
      ctx.fillStyle = 'rgba(11,14,26,0.6)'; ctx.fillRect(0, 0, VW, VH);
      R.panel(ctx, x, y, w, h, { style: 'brass' });
      if (st.world) return this.drawEndM1(ctx, view, x, y, w, h);
      R.text(ctx, 'ENDE DER DEMO', VW / 2, y + 12, { color: PAL.amber, scale: 2, align: 'center' });
      R.text(ctx, 'Die stumme Boje', VW / 2, y + 32, { color: PAL.mint, align: 'center' });
      const rows = [
        ['Spielzeit', fmtTime(s.elapsed != null ? s.elapsed : st.time)],
        ['Abschüsse', s.kills || 0], ['Reparaturen', s.repairs || 0], ['Gelöschte Feuer', s.firesOut || 0],
        ['Treffer kassiert', s.hits || 0], ['Notfallprotokolle', s.emergencies || 0],
      ];
      let ly = y + 50;
      for (const [k, v] of rows) {
        R.text(ctx, k, x + 40, ly, { color: PAL.panelLight });
        R.text(ctx, String(v), x + w - 40, ly, { color: PAL.star, align: 'right' });
        ly += 11;
      }
      ly += 6;
      const tz = st.mission && st.mission.teaser;
      R.text(ctx, 'NÄCHSTER AUFTRAG', x + 20, ly, { color: PAL.brass }); ly += 11;
      if (tz && tz.status === 'ready') {
        R.text(ctx, tz.title || '—', x + 20, ly, { color: PAL.amber }); ly += 10;
        R.text(ctx, 'von ' + (tz.from || '?') + ' · Quelle: ' + (tz.source === 'claude' ? 'Claude (live erzeugt)' : 'Archiv') + (tz.reward ? ' · ' + tz.reward + ' Marken' : ''), x + 20, ly, { color: PAL.panelLight }); ly += 11;
        for (const l of R.wrap(tz.briefing || '', w - 40, 1).slice(0, 5)) { R.text(ctx, l, x + 20, ly, { color: PAL.star }); ly += 10; }
      } else {
        R.text(ctx, 'Funkspruch wird noch empfangen …', x + 20, ly, { color: PAL.panelLight }); ly += 10;
      }
      R.text(ctx, 'Der Folgeauftrag ist in dieser Demo nur als Text enthalten.', VW / 2, y + h - 40, { color: PAL.panelLight, align: 'center' });
      R.button(ctx, VW / 2 - 70, y + h - 26, 140, 18, 'Weiter erkunden', { hotkey: 'Enter', onClick: () => view.actions.dismissEnd() });
    },
    // M1: Ende-Screen „Fortsetzung folgt“ (Mission 2 abgeschlossen; Erkunden bleibt möglich)
    drawEndM1(ctx, view, x, y, w, h) {
      const st = view.state, s = st.stats || {}, m = st.mission || {};
      // M2: eigenes Ende nach „Die Tafel von Kesh“ (Text vom Server, falls er einen schickt)
      const m3 = (m.list || []).some(q => q.id === 'm3' && q.state === 'done');
      const endTitle = this.endTitle || (this.endText && this.endText.length <= 28 ? this.endText : null) || 'Die Tafel ist sicher';
      R.text(ctx, m3 ? String(endTitle).toUpperCase() : 'FORTSETZUNG FOLGT', VW / 2, y + 12, { color: PAL.amber, scale: 2, align: 'center' });
      const sub = m.endText || (m3 && this.endText && this.endText !== endTitle ? this.endText : null) || (m3 ? 'Die Vertragstafel ist in Sicherheit. Kesh wird man nicht so schnell vergessen.' : 'Das Kustoden-Relais spricht. Der Saumraum ist größer, als ihr dachtet.');
      R.wrap(sub, w - 30, 1).slice(0, 2).forEach((l, i) => R.text(ctx, l, VW / 2, y + 30 + i * 9, { color: PAL.mint, align: 'center' }));
      const disc = m.discoveries || {};
      const done = (m.list || []).filter(q => q.state === 'done');
      const rows = [
        ['Spielzeit', fmtTime(s.elapsed != null ? s.elapsed : st.time)],
        ['Aufträge erledigt', done.length ? done.map(q => q.title || q.id).join(', ') : '–'],
        ['Entdeckungen', (disc.found || 0) + ' / ' + (disc.total || 0)],
        ['Abschüsse', s.kills || 0], ['Reparaturen', s.repairs || 0], ['Gelöschte Feuer', s.firesOut || 0],
        ['Notfallprotokolle', s.emergencies || 0],
      ];
      let ly = y + 50;
      for (const [k, v] of rows) {
        R.text(ctx, k, x + 30, ly, { color: PAL.panelLight });
        let val = String(v);
        while (R.measure(val, 1) > w - 170 && val.length > 4) val = val.slice(0, -2);
        R.text(ctx, val, x + w - 30, ly, { color: PAL.star, align: 'right' });
        ly += 11;
      }
      ly += 6;
      const log = (m.log || []).slice(-4);
      if (log.length) {
        R.text(ctx, 'AUS DEM LOGBUCH', x + 20, ly, { color: PAL.brass }); ly += 11;
        for (const e of log) for (const l of R.wrap('· ' + (e.text || ''), w - 40, 1).slice(0, 1)) { R.text(ctx, l, x + 20, ly, { color: PAL.star }); ly += 10; }
      }
      R.text(ctx, m3 ? 'Ausbaustufe „Schildwall“ geschafft.' : 'Meilenstein 1 geschafft – in M2 füllt sich die Welt.', VW / 2, y + h - 40, { color: PAL.panelLight, align: 'center' });
      R.button(ctx, VW / 2 - 70, y + h - 26, 140, 18, 'Weiter erkunden', { hotkey: 'Enter', onClick: () => view.actions.dismissEnd() });
    },

    // ---------------------------------------------------------------- Verbindung
    drawConnection(ctx, view) {
      const s = Net.status;
      let msg = null, sub = '';
      if (s === 'lost') { msg = 'Verbindung verloren – verbinde neu …'; sub = 'Versuch ' + Math.max(1, Net.attempts); }
      else if (s === 'connecting' && !view.state) { msg = 'Verbinde mit dem Schiff …'; sub = Net.attempts > 1 ? 'Versuch ' + Net.attempts : ''; }
      else if (s === 'full') { msg = 'Server voll'; sub = Net.fullText || 'Es sind bereits 4 Spieler an Bord.'; }
      else if (s === 'nofile') { msg = 'Bitte über den Server öffnen'; sub = 'npm start, dann http://localhost:3300 (oder ?mock=1 zum Testen)'; }
      if (!msg) return;
      ctx.fillStyle = 'rgba(11,14,26,0.78)'; ctx.fillRect(0, 0, VW, VH);
      R.panel(ctx, 140, 140, 360, 70, { style: 'screen' });
      R.text(ctx, msg, VW / 2, 158, { color: s === 'full' ? PAL.red : PAL.amber, align: 'center' });
      R.text(ctx, sub, VW / 2, 176, { color: PAL.panelLight, align: 'center' });
      const dots = '.'.repeat(1 + Math.floor(view.time * 2) % 3);
      if (s === 'lost' || s === 'connecting') R.text(ctx, dots, VW / 2, 190, { color: PAL.mint, align: 'center' });
    },
  };

  window.Hud = Hud;
  if (window.Net && typeof window.Net.on === 'function') window.Net.on((m) => Hud.modusEnde(m));   // SUND-02b UI2: Lagemeldung endet mit dem Modus
})();
