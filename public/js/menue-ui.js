// CHA-01 E: Oberfläche des Startmenüs nach MEN-01 Richtung A „Rampe“ (Frontend-Layer, Kais 3-Layer-Regel): Titelbild, Hauptmenü, Crew-Lobby, Einladung.
// Zeichnet nur und bildet Tasten auf Actions ab: Zustand und Regeln stehen in MenueFluss (public/js/menue.js), Charakterzustand in Charaktere,
// Lobby-Zusatzoptionen sind die Actions von Client.actions (toggleWellenKarte, laborWahl …). Gestaltung ausschließlich aus Menue.TOKENS (menue-tokens.js)
// und der Referenzzeichnung public/kammer-preview.html (Titel, Hauptmenü, Lobby); die Einladung folgt dem Mockup MEN-01 a-rampe-beitritt.
// Das Key-Art liegt als eigene Bildebene unter dem Canvas (<img id="keyart">, Client schaltet sie über ebene()); der Canvas ist hier durchsichtig und zeichnet
// nur Abdunklung (VERLAUF) und Daten.
// Globales `MenueUi`: zeichne(ctx, view), taste(e, view) -> true wenn verbraucht, ebene(view) -> { datei, hell, schirm } (Bildebene des aktuellen Bildschirms).
// TRA-01 A2: auch die Unterseite „Training“ (fünf Kacheln, Captain-Eingabewahl) ist ein Bildschirm dieser Datei; Zustand und Regeln stehen in MenueFluss (trainingKacheln, trainingStarte …).
// CHA-01 G: auch der Raumcode-Eingang (der Server hat den Beitritt mit badcode abgelehnt, es gibt noch keinen Spieler) ist ein Bildschirm dieser Datei (Stil A, Bild „beitritt“).
(function () {
  'use strict';
  const R = window.Render, P = window.Pult, ME = window.Menue, F = window.MenueFluss, H = window.Hud;
  const MT = ME.TOKENS, MF = MT.FARBE, MM = MT.MASS, MX = MT.TEXT, MS = MT.SCHRIFT, T = F.TEXT;
  const VW = 640, VH = 360;

  // ---------------------------------------------------------------- Grundformen (Referenz kammer-preview.html)
  const rect = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  const rand = (c, x, y, w, h, col) => { rect(c, x, y, w, 1, col); rect(c, x, y + h - 1, w, 1, col); rect(c, x, y, 1, h, col); rect(c, x + w - 1, y, 1, h, col); };
  const rand2 = (c, x, y, w, h, col, d) => { for (let i = 0; i < d; i++) rand(c, x + i, y + i, w - 2 * i, h - 2 * i, col); };
  const dash = (c, x, y, w, h, col, s) => { c.fillStyle = col; for (let i = 0; i < w; i += s) { c.fillRect(x + i, y, 1, 1); c.fillRect(x + i, y + h - 1, 1, 1); } for (let i = 0; i < h; i += s) { c.fillRect(x, y + i, 1, 1); c.fillRect(x + w - 1, y + i, 1, 1); } };
  const hatch = (c, x, y, w, h, col, s) => { c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.fillStyle = col; for (let d = -h; d < w; d += s) for (let r = 0; r < h; r++) c.fillRect(x + d + r, y + r, 1, 1); c.restore(); };
  const txt = (c, s, x, y, col, align, scale) => { R.text(c, String(s), x, y, { color: col, align: align || 'left', scale: scale || 1, shadow: false }); return x + R.measure(String(s), scale || 1); };
  function txtSp(c, s, x, y, col, sp, scale, align) {
    const L = ME.sperrung(s, sp, scale || 1, (z, sk) => R.measure(z, sk));
    const x0 = align === 'center' ? x - Math.round(L.w / 2) : align === 'right' ? x - L.w : x;
    for (const z of L.zeichen) R.text(c, z.z, x0 + z.x, y, { color: col, scale: scale || 1, shadow: false });
    return x0 + L.w;
  }
  const breite = (s, sk) => R.measure(String(s), sk || 1);
  const fit = (s, w, sk) => H.fit(s, w, sk || 1);
  function raster(c, zeilen, x, y, s, col, kern) { for (const r of ME.raster(zeilen, s)) rect(c, x + r.x, y + r.y, r.w, r.h, r.kern ? kern : col); }
  const klick = (r, label, fn) => R.ui.buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, label, onClick: fn });

  // ---------------------------------------------------------------- Bausteine
  const kachelM = (c, x, y, w, h) => { rect(c, x, y, w, h, P.rgba(MF.kachel, MM.kachelDeckkraft)); rand(c, x, y, w, h, MF.kachelRand); };
  function kappeM(c, x, y, k, bg, ink) {
    const K = MM.kappe, w = Math.max(K.minW, breite(k) + K.innen);
    P.cham(c, x, y, w, K.h, bg || MF.kappe, K.schraeg, 0, K.schraeg, 0); txt(c, k, x + w / 2, y + 3, ink || MF.kappeText, 'center');
    return x + w;
  }
  // Ein Hinweis der Leiste: Kappe + Text. Mit Action-ID (AKTION) ist er klickbar, solange die Taste in diesem Zustand etwas täte; die Klickfläche ist genau
  // das gezeichnete Rechteck (Kappe bis Textende) und ruft dieselbe Action wie die Taste (tue). Gibt das Ende des Textes zurück.
  function hinweisEintrag(c, view, x, y, k, t, id) {
    const w = Math.max(MM.kappe.minW, breite(k) + MM.kappe.innen) + 4 + breite(t), r = { x, y, w, h: MM.kappe.h };
    const an = !!id && gilt(id, view), m = R.ui && R.ui.mouse, hover = an && !!m && m.x >= r.x && m.y >= r.y && m.x < r.x + r.w && m.y < r.y + r.h;
    const tx = kappeM(c, x, y, k) + 4; txt(c, t, tx, y + 3, hover ? MF.text : MF.dim);
    if (an) klick(r, t, () => tue(id, view));
    return x + w;
  }
  // Hinweisreihe: [Kappe Text (Action-ID)] …; hoechstens bis maxX (was nicht mehr passt, entfällt). Gibt das Ende zurück
  function hinweise(c, view, x, y, liste, maxX) {
    for (const [k, t, id] of liste) {
      const w = Math.max(MM.kappe.minW, breite(k) + MM.kappe.innen) + 4 + breite(t);
      if (maxX && x + w > maxX) break;
      x = hinweisEintrag(c, view, x, y, k, t, id) + 12;
    }
    return x;
  }
  function knopfGold(c, x, y, w, k, t, onClick) {
    const K = MM.knopf; P.cham(c, x, y, w, K.h, MF.gold, K.schraeg, 0, K.schraeg, 0);
    const kw = Math.max(15, breite(k) + 8); P.cham(c, x + K.kappeInnen, y + K.kappeInnen, kw, K.kappeH, MF.tinte, 3, 0, 3, 0);
    txt(c, k, x + K.kappeInnen + kw / 2, y + 6, MF.gold, 'center'); txt(c, t, x + kw + 9, y + 7, MF.tinte);
    if (onClick) klick({ x, y, w, h: K.h }, t, onClick);
  }
  // Hauptknopf in einer schmalen Kachel: Kappe oben, Beschriftung darunter (nebeneinander passt in 88 px nicht)
  function knopfGoldHoch(c, x, y, w, h, k, t, onClick) {
    const K = MM.knopf; P.cham(c, x, y, w, h, MF.gold, K.schraeg, 0, K.schraeg, 0);
    const kw = Math.max(15, breite(k) + 8); P.cham(c, x + Math.round((w - kw) / 2), y + 2, kw, K.kappeH, MF.tinte, 3, 0, 3, 0);
    txt(c, k, x + w / 2, y + 5, MF.gold, 'center'); txt(c, t, x + w / 2, y + 18, MF.tinte, 'center');
    if (onClick) klick({ x, y, w, h }, t, onClick);
  }
  // Cursor wie in der Kleiderkammer: Messing 1 px nah am Rand, Creme 1 px weiter außen (MASS.cursor)
  function cursorRahmen(c, x, y, w, h) { const A = MM.cursor; rand(c, x - A.innen, y - A.innen, w + 2 * A.innen, h + 2 * A.innen, MF.messing); rand(c, x - A.aussen, y - A.aussen, w + 2 * A.aussen, h + 2 * A.aussen, MF.text); }
  function lockup(c) { const L = MM.lockup; raster(c, MT.MARKE, L.x, L.y, L.marke, MF.messing, MF.gold); raster(c, MT.SCHRIFTZUG.raster, L.x + 16 * L.marke + L.abstand, L.y + L.schriftzugY, 1, MF.text); }
  // Stempel: Rand 2 px (durchgezogen bzw. gestrichelt) + Wort; voll = Fläche + Tinte. links = linke Kante statt Mitte
  function stempel(c, art, x, y, links) {
    const S = MT.STEMPEL, st = S[art], col = MF[st.farbe], tw = ME.sperrung(st.wort, 1, 1, (z, sk) => R.measure(z, sk)).w, w = tw + 2 * S.innen;
    if (!links) x = Math.round(x - w / 2);
    if (st.voll) { rect(c, x, y, w, S.h, col); txtSp(c, st.wort, x + S.innen, y + S.textY, MF.tinte, 1); return; }
    rect(c, x, y, w, S.h, MF.karte);
    if (st.gestrichelt) { c.fillStyle = col; for (let i = 0; i < w; i += S.strich) { c.fillRect(x + i, y, Math.min(2, w - i), S.rand); c.fillRect(x + i, y + S.h - S.rand, Math.min(2, w - i), S.rand); } for (let i = 0; i < S.h; i += S.strich) { c.fillRect(x, y + i, S.rand, Math.min(2, S.h - i)); c.fillRect(x + w - S.rand, y + i, S.rand, Math.min(2, S.h - i)); } }
    else rand2(c, x, y, w, S.h, col, S.rand);
    txtSp(c, st.wort, x + S.innen, y + S.textY, col, 1);
  }
  // Abdunklung über dem Bild (VERLAUF): von links und von unten; das Bild selbst ist die Ebene darunter
  function verlauf(c, schirm) {
    const v = MT.VERLAUF[schirm];
    const gl = c.createLinearGradient(0, 0, VW, 0); v.links.forEach(([p, a]) => gl.addColorStop(p, P.rgba(MF.grund, a))); c.fillStyle = gl; c.fillRect(0, 0, VW, VH);
    const gu = c.createLinearGradient(0, v.unten.ab, 0, VH); gu.addColorStop(0, P.rgba(MF.grund, 0)); gu.addColorStop(1, P.rgba(MF.grund, v.unten.bis)); c.fillStyle = gu; c.fillRect(0, v.unten.ab, VW, VH - v.unten.ab);
  }

  // ---------------------------------------------------------------- Daten aus Spiel und Charakteren (nur lesen)
  const proto = () => window.Shared_Protocol || {};
  const lobbyVon = (view) => (view.state && view.state.lobby) || {};
  const spielerVon = (view) => ((view.state && view.state.players) || []);
  const ichVon = (view) => spielerVon(view).find((p) => p.id === view.pid) || null;
  const label = (modus) => F.modusTitel(modus);   // Eisenwald heißt immer „Kampagne Eisenwald“
  const hinweisText = (modus) => (proto().START_HINTS && proto().START_HINTS[modus]) || '';
  const code = () => (window.Net && Net.serverRoomCode) || null;
  const kartenMap = () => (window.Client && Client.karten) || {};
  const aktiveKarte = () => (window.Charaktere ? Charaktere.aktiveKarte() : null);
  const spielerFarbe = (p) => ME.spieler(p && p.color != null ? p.color : 0);
  function portraet(c, r, karte) { if (window.KammerBausteine) KammerBausteine.portraetIn(c, r, karte, MF.formPlatte); else rect(c, r.x, r.y, r.w, r.h, MF.formPlatte); }
  const oberteil = (karte) => (karte && karte.outfit && window.Charaktere ? Charaktere.teilName('oberteil', karte.outfit.oberteil) : '');

  // Modus der Lobby als Anzeigetext: { art, titel, satz }; mit gewähltem Weltstand der Weltstand
  function modusAnzeige(lob) {
    const welt = F.welten(lob).find((w) => w.id === lob.world) || null;
    if (welt) return { art: T.lobby.fortsetzenVon + ' · ' + String(H.missionLabel(welt.mission, welt.step)).toUpperCase(), titel: String(welt.name || welt.id), satz: H.playLabel(welt.playTime) + ' · ' + H.locLabel(welt.loc), welt };
    const modus = lob.startMission || 'm1', e = F.eintragZuModus(modus), ws = F.weltstaende(lob);
    const mitWelt = e && e.weltstand, voll = !!(mitWelt && ws.voll);
    const wert = mitWelt ? (voll ? ME.text(T.detail.weltstandVollKurz, { max: ws.max }) : ME.text(T.detail.neuerWeltstand, { n: ws.naechste, max: ws.max })) : T.detail.keinWeltstand;
    const m = { art: (e ? e.art : T.lobby.gruppeModus) + ' · ' + wert.toUpperCase(), titel: label(modus), satz: F.satzZeile(zusatzSatz(modus, lob).concat(hinweisText(modus)), breite, 400), welt: null,   // Stand zuerst, die Beschreibung zuletzt (sie entfällt als Erste, wenn der Platz fehlt)
    warnung: voll ? ME.text(T.detail.weltstandVollLang, { max: ws.max }) : modus === 'freie_fahrt' && lob.liveSpielleiter ? T.opt.liveHinweis : null };   // FRE-01 B: eingeschaltet steht der Kostenhinweis in Warnfarbe unter dem Titel
    if (modus === 'labor') {   // Labor: der Titel bleibt „Szenario-Labor“, die gewählte Umsetzung steht in der Satzzeile, ihre Position in der Gruppenzeile
      const la = F.laborAuswahl(lob), le = la.eintrag;
      if (le) { m.art = e.art + ' · ' + T.opt.umsetzung.toUpperCase() + ' ' + la.position + '/' + la.n; m.satz = F.laborSatz(le, { ort: (id) => H.locLabel(id), karte: (k) => T.opt.karteNamen[k] || H.wellenKarteName(k) }); }
    }
    return m;
  }
  // Was die Lobby zum Modus noch zeigte (Hinweiszeile unter dem Titel): Wellen Seed fest / neu je Start und letzter Stand, beim Grabenangriff die Abschnitte ohne Taste
  function zusatzSatz(modus, lob) {
    const letzter = (schluessel) => { const l = H.wellenErgebnis; return l && schluessel && l.karte === schluessel ? ME.text(T.opt.zuletzt, { n: l.welle }) : ''; };
    if (modus === 'arena_away') {
      const url = lob.arena && lob.arena.art ? lob.arena : null, k = lob.wellen || null;
      return [url && k ? ME.text(T.opt.seedFest, { n: url.seed }) : k ? T.opt.seedNeu : '', letzter(url ? url.art : k)];
    }
    if (modus === 'arena_space') return [letzter(lob.szene ? 'all:' + lob.szene : null)];
    if (modus === 'arena_graben') return F.grabenAbschnitte(lob).texte;   // Abschnitte ohne Taste: nur Text
    return [];
  }
  // Wert einer Zusatzoption (Lobby-Snapshot): nur Darstellung
  function optionWert(o, lob, ich) {
    switch (o.aktion) {
      case 'toggleWellenKarte':
        { const rek = (H.wellenRekorde || {}), zusatz = (k) => (rek[k] ? ' · ' + ME.text(T.opt.rekord, { n: rek[k].welle }) : '');   // bester Stand je Karte (nur in diesem Browser)
          if (lob.startMission === 'arena_space') { const z = lob.szene ? H.allSzene(lob.szene) : null; return z ? z.name + zusatz('all:' + z.id) : T.opt.altweg; }
          const k = lob.arena && lob.arena.art ? lob.arena.art : lob.wellen;
          return k ? H.wellenKarteName(k) + zusatz(k) : T.opt.keschKlassisch; }
      case 'toggleGraben': { const a = (lob.grabenListe || [])[o.arg], v = a && ((a.varianten || []).find((x) => x.id === (lob.graben || {})[a.abschnitt]) || (a.varianten || [])[0]); return v ? v.name : T.opt.leer; }
      case 'lobbyWaffe': { const w = ich && lob.waffen && lob.waffen[ich.id]; return w ? (H.WAFFE_NAME[w] || w) : T.opt.standard; }
      case 'laborWahl': { const la = F.laborAuswahl(lob); return la.n ? la.position + '/' + la.n : T.opt.leer; }   // der volle Name steht als Titel der Lobby
      case 'laborStaerke': return (lob.labor && lob.labor.staerke) || T.opt.standard;
      case 'laborSeed': return lob.labor && lob.labor.seed != null ? String(lob.labor.seed) : T.opt.zufaellig;
      case 'laborGod': return lob.labor && lob.labor.god ? T.opt.an : T.opt.aus;
      case 'menue.tutorialRunde': return lob.startMission === 'eisenwald' ? T.detail.an : T.detail.aus;   // in der Lobby gilt der Modus der Runde
      case 'toggleLiveSpielleiter': return lob.liveSpielleiter ? T.opt.liveAn : T.detail.aus;
      case 'toggleSkipDrill': return lob.skipDrill ? T.detail.an : T.detail.aus;
      case 'toggleTrainingSprache': return lob.trainingSprache ? T.training.sprache : T.training.tafel;   // TRA-01 A2
      default: return '';
    }
  }
  const sichtOptionen = (modus, lob, welt) => F.optionenFuer(modus, lob, welt).filter((o) => !o.versteckt);   // nur für die Tastenkappen der Detailkachel
  // Klick und Taste einer Lobby-Option lösen dieselbe Action aus
  function optionAusfuehren(o, view, lob) {
    if (o.aktion === 'menue.tutorialRunde') return F.schalteTutorialDerRunde(lob);
    const fn = view.actions[o.aktion]; return fn ? fn(o.arg) : null;
  }

  // ---------------------------------------------------------------- Bildebene
  // Raumcode-Eingang (null = nicht gezeigt): abgeleitet in MenueFluss aus Net (badCode, Verbindung) und dem Spielerstand
  const eingangVon = (view) => F.raumcodeEingang({ badCode: !!(window.Net && Net.badCode), verbunden: !!(window.Net && Net.status === 'open'), hatSpieler: !!ichVon(view), roomCode: window.Net && Net.roomCode });
  function schirmVon(view) {
    const s = F.lies().schirm;
    if (eingangVon(view)) return 'beitritt';
    return s === 'menue' || s === 'titel' || s === 'einladung' ? (s === 'einladung' ? 'beitritt' : s === 'titel' ? 'titel' : 'menue') : 'lobby';
  }
  function ebene(view) {
    const s = schirmVon(view);
    return { datei: MT.BILD.datei, hell: MT.BILD.hell[s], schirm: s };
  }

  // ---------------------------------------------------------------- Titelbild
  function charakterOben(c, view) {
    const K = MM.charakter; kachelM(c, K.x, K.y, K.w, K.h);
    const karte = aktiveKarte(), name = window.Charaktere ? Charaktere.aktiverName() : null;
    portraet(c, { x: K.x + 1, y: K.y + 1, w: K.bild, h: K.bild }, karte);
    txtSp(c, fit(String(name || '–').toUpperCase(), K.w - K.bild - 12, 1), K.x + K.bild + 6, K.y + 5, MF.text, 1); txt(c, MX.charakterWechseln, K.x + K.bild + 6, K.y + 17, MF.dim);
    klick(K, 'Charakter wechseln', () => view.actions.openKammer && view.actions.openKammer());
  }
  function titel(c, view) {
    const Tt = MM.titel;
    raster(c, MT.MARKE, Tt.x, Tt.marke.y, Tt.marke.s, MF.messing, MF.gold);
    raster(c, MT.SCHRIFTZUG.raster, Tt.x, Tt.schriftzug.y, Tt.schriftzug.s, MF.text);
    txtSp(c, MX.claim, Tt.x, Tt.claim, MF.gold, MS.claim.sp);
    txt(c, MX.unterzeile, Tt.x, Tt.unterzeile, MF.dim);
    knopfGold(c, Tt.x, Tt.knopf.y, Tt.knopf.w, T.tasten.enter, T.titel.knopf, () => tue('weiter', view));
    hinweise(c, view, Tt.x, Tt.hinweise, [['C', T.hinweise.charakter, 'charakter'], ['O', T.hinweise.optionen, 'optionen'], ['H', T.hinweise.hilfe, 'hilfe']]);
    txt(c, MX.fuss, Tt.x, Tt.fuss, MF.dim);
    charakterOben(c, view);
  }

  // ---------------------------------------------------------------- Hauptmenü (und Moduswahl-Überlagerung der Lobby)
  function welteZeile(w, maxB) { return F.satzZeile([H.playLabel(w.playTime), H.missionLabel(w.mission, w.step), w.savedAt ? H.relDate(w.savedAt) : ''], maxB ? breite : () => 0, maxB || 0); }   // mit maxB entfällt zuerst das Datum, nie ein halbes Wort
  function liste(c, view, lob) {
    const M = MM.menue, x = M.x, w = M.w, gs = F.gruppen(lob), auswahl = F.auswahlEintrag(lob);
    let y = M.y;
    function gruppe(t, rechts) {
      rect(c, x, y + 3, 3, 3, MF.messing); const e = txtSp(c, t, x + 8, y, MF.messing, MS.gruppe.sp);
      if (rechts) txt(c, rechts, x + w, y, MF.dim, 'right');
      rect(c, e + 6, y + 3, x + w - (rechts ? breite(rechts) + 6 : 0) - e - 6, 1, P.rgba(MF.messing, 0.35)); y += M.gruppe;
    }
    function zeile(e, text, sub) {
      const an = auswahl && auswahl.id === e.id, h = sub ? M.zeileSub : M.zeile, aktiv = F.eintragAktiv(e, lob);   // Moduswahl: der Modus der Lobby trägt „aktiv“
      if (an) { rect(c, x, y - 1, w, h, P.rgba(MF.gold, MM.auswahl.deckkraft)); rect(c, x, y - 1, MM.auswahl.balken, h, MF.gold); }
      const k = kappeM(c, x + 8, y, e.taste, an ? MF.gold : MF.kappe, an ? MF.tinte : MF.kappeText);
      if (aktiv) txt(c, T.modus.aktiv, x + w - 6, y + 3, MF.messing, 'right');
      txt(c, fit(text, w - (k - x) - 8 - (aktiv ? breite(T.modus.aktiv) + 8 : 0), 1), k + 6, y + 3, an ? MF.gold : MF.text);
      if (sub) txt(c, fit(sub, w - 27, 1), x + 27, y + 13, MF.dim);
      klick({ x, y: y - 1, w, h }, text, () => { F.waehleEintragId(e.id, lob); });
      y += h + M.fuge;
    }
    for (const g of gs) {
      if (g.id === 'spielen') { gruppe(T.gruppen.spielen); g.eintraege.forEach((e) => zeile(e, F.eintragTitel(e))); }
      else if (g.id === 'fortsetzen') {
        y += M.gruppenAbstand; const ws = F.welten(lob); gruppe(T.gruppen.fortsetzen, F.weltstaende(lob).zaehler);
        const neu = F.neuesteWelt(lob);
        if (neu) {
          zeile(g.eintraege[0], neu.name || neu.id, welteZeile(neu, w - 27));
          if (ws.length > 1) { txt(c, fit(ME.text(T.fortsetzen.weitere, { n: ws.length - 1 }), w - 8, 1), x + 8, y, MF.dim); y += 14; }
        } else { txt(c, T.fortsetzen.keiner, x + 8, y, MF.dim); y += 14; }
      } else if (g.id === 'uebung') { y += M.gruppenAbstand; gruppe(T.gruppen.uebung, MX.uebungRechts); g.eintraege.forEach((e) => zeile(e, F.eintragTitel(e))); }
      else if (g.id === 'debug') { y += M.gruppenAbstand; gruppe(T.gruppen.debug); g.eintraege.forEach((e) => zeile(e, F.eintragTitel(e))); }
    }
  }
  function detail(c, view, lob, e, knopfText, knopfFn) {
    const D = MM.menue.detail;
    const welt = e && e.fortsetzen ? F.neuesteWelt(lob) : null, modus = e ? F.modusVon(e) : null, ws = F.weltstaende(lob);
    // Titel: Skala 2, zu lang für eine Zeile → zwei Zeilen (nie Skala 1); die Kachel wächst nach oben, alles darunter behält seinen Platz
    const tu = e ? F.titelUmbruch(String(welt ? (welt.name || welt.id) : F.eintragTitel(e)).toUpperCase(), breite, D.w - 20, [MS.detail.skala]) : { skala: MS.detail.skala, zeilen: [] };
    const extra = Math.max(0, tu.zeilen.length - 1) * 16, top = D.y - extra;
    kachelM(c, D.x, top, D.w, D.h + extra); rect(c, D.x, top, D.w, 2, MF.gold);
    if (!e) return;
    txtSp(c, e.art, D.x + 10, top + 10, MF.messing, MS.gruppe.sp);
    tu.zeilen.forEach((z, i) => txt(c, fit(z, D.w - 20, tu.skala), D.x + 10, top + 24 + i * 16, MF.text, 'left', tu.skala));
    const beschr = welt ? welteZeile(welt) : e.unterseite ? T.training.beschreibung : hinweisText(modus);
    R.wrap(beschr, D.w - 20, 1).slice(0, 2).forEach((z, i) => txt(c, z, D.x + 10, D.y + 46 + i * 11, MF.dim));
    const crewListe = welt && Array.isArray(welt.spieler) && welt.spieler.length ? T.detail.crew + ': ' + welt.spieler.join(', ') : null;
    const voll = !e.fortsetzen && e.weltstand && ws.voll;
    const meta = e.fortsetzen ? (crewListe || T.detail.spieler) : e.solo ? T.detail.einSpieler + ' · ' + T.detail.keinWeltstand : voll ? ME.text(T.detail.weltstandVoll, { max: ws.max }) : T.detail.spieler + ' · ' + (e.weltstand ? ME.text(T.detail.neuerWeltstand, { n: ws.naechste, max: ws.max }) : T.detail.keinWeltstand);
    txt(c, fit(meta, D.w - 20, 1), D.x + 10, D.y + 70, voll ? MF.nichtBereit : MF.text);
    if (e.tutorial) {   // Tutorial-Schalter im Hauptmenü (Chip „Tutorial: aus“: Name gedämpft, Wert hell)
      const k = kappeM(c, D.x + 10, D.y + 79, 'U'), n = txt(c, T.detail.tutorial + ': ', k + 5, D.y + 82, MF.dim);
      txt(c, F.lies().tutorial ? T.detail.an : T.detail.aus, n, D.y + 82, MF.text); klick({ x: D.x + 10, y: D.y + 79, w: 120, h: 13 }, 'Tutorial', () => F.schalteTutorialMerker());
    } else {   // die Optionen gelten in der Lobby (gleiche Tasten), gezeigt als Tastenkappen
      const opt = sichtOptionen(modus, lob, welt);
      if (opt.length) { let x = txt(c, T.detail.inLobby + ':', D.x + 10, D.y + 82, MF.dim) + 6; for (const o of opt) { if (x + Math.max(MM.kappe.minW, breite(o.taste) + MM.kappe.innen) > D.x + D.w - 10) break; x = kappeM(c, x, D.y + 79, o.taste) + 4; } }
    }
    knopfGold(c, D.x + 10, D.y + 98, 170, T.tasten.enter, knopfText, knopfFn);
  }
  function hauptmenue(c, view) {
    const lob = lobbyVon(view); lockup(c);
    liste(c, view, lob);
    const e = F.auswahlEintrag(lob);
    detail(c, view, lob, e, e && e.fortsetzen ? T.detail.fortsetzen : e && e.unterseite ? T.training.oeffnen : T.detail.raumOeffnen, () => F.bestaetige(lob));
    hinweise(c, view, MM.menue.x, MM.menue.hinweise, [[T.tasten.auswahl, T.hinweise.waehlen], ['C', T.hinweise.charakter, 'charakter'], ['O', T.hinweise.optionen, 'optionen'], ['H', T.hinweise.hilfe, 'hilfe'], [T.tasten.esc, T.hinweise.zurueck, 'zurueck']]);
    charakterOben(c, view);
  }
  function modusWahl(c, view) {
    const lob = lobbyVon(view);
    rect(c, 0, 0, VW, VH, P.rgba(MF.grund, 0.985)); rect(c, 0, MM.menue.hinweise - 6, VW, VH - MM.menue.hinweise + 6, MF.grund);   // die Lobby dahinter ist nur noch zu ahnen; unten ganz zu (Hinweise der Überlagerung)
    txtSp(c, T.modus.titel, MM.lockup.x, MM.lockup.y + 2, MF.messing, MS.gruppe.sp);
    liste(c, view, lob);
    const e = F.auswahlEintrag(lob);
    detail(c, view, lob, e, e && e.unterseite ? T.training.oeffnen : T.modus.knopf, () => F.bestaetige(lob));
    hinweise(c, view, MM.menue.x, MM.menue.hinweise, [[T.tasten.auswahl, T.hinweise.waehlen], [T.tasten.enter, T.modus.enter, 'bestaetige'], ['F', T.modus.weltstaende, 'welten'], [T.tasten.esc, T.modus.esc, 'zurueck']]);
  }

  // ---------------------------------------------------------------- Unterseite TRAINING (TRA-01 A2)
  // Überlagerung wie die Moduswahl (nichts scheint durch): Kopf, fünf Kacheln, darunter die Kachel der Auswahl mit Start. Gesperrte Kacheln („folgt“) haben keine Klickfläche.
  const TK = { x: 32, y: 92, w: 108, h: 96, fuge: 9 }, TD = { x: 32, y: 204, w: 576, h: 116 };
  // Abzeichen (TRA-01 C): erreicht = Gold gefüllt mit Haken, Kleintext darunter nennt die Variante (Captain: Tafel, Sprache oder beide); sonst gestrichelter leerer Rahmen
  // (k.abzeichen kommt aus MenueFluss.abzeichenStand: false | { varianten })
  const HAKEN = [[1, 4], [2, 5], [3, 6], [4, 5], [5, 4], [6, 3], [7, 2]];
  function abzeichenFeld(c, x, y, k) {
    const s = 9, a = k.abzeichen;
    if (a) { rect(c, x, y, s, s, MF.gold); for (const [px, py] of HAKEN) rect(c, x + px, y + py, 1, 2, MF.tinte); } else dash(c, x, y, s, s, MF.dim, 2);
    txt(c, T.training.abzeichen, x + s + 5, y + 1, a ? MF.gold : MF.dim);
    const v = a && a.varianten ? a.varianten.map((n) => T.training.abzeichenVariante[n]).filter(Boolean).join(' + ') : '';
    if (v) txt(c, fit(v, TK.w - 16, 1), x, y + s + 4, MF.dim);
  }
  function trainingKachel(c, view, k, x, y, an) {
    const w = TK.w, h = TK.h, tx = T.training.kacheln[k.id];
    if (k.gesperrt) {
      rect(c, x, y, w, h, MF.karte); hatch(c, x, y, w, h, MF.freiSchraffur, 4); dash(c, x, y, w, h, MF.karteRand, 3);
      kappeM(c, x + 6, y + 6, k.taste, MF.karteRand, MF.dim);
      rect(c, x + 4, y + 24, w - 8, 32, MF.karte);   // deckende Unterlage unter dem Text (liegt auf der Schraffur)
      txtSp(c, fit(tx.name.toUpperCase(), w - 16, 1), x + 8, y + 28, MF.dim, MS.name.sp);   // K5: gleiche Grundlinie (y 28) wie die startbaren Kacheln
      txt(c, T.training.folgt, x + 8, y + 42, MF.dim);
      return;
    }
    kachelM(c, x, y, w, h); if (an) rect(c, x, y, w, 2, MF.gold);
    kappeM(c, x + 6, y + 6, k.taste, an ? MF.gold : MF.kappe, an ? MF.tinte : MF.kappeText);
    txtSp(c, fit(tx.name.toUpperCase(), w - 16, 1), x + 8, y + 28, an ? MF.gold : MF.text, MS.name.sp);
    R.wrap(tx.zeile, w - 16, 1).slice(0, 3).forEach((z, i) => txt(c, z, x + 8, y + 42 + i * 11, MF.dim));
    abzeichenFeld(c, x + 8, y + h - 24, k);
    if (an) cursorRahmen(c, x, y, w, h);
    klick({ x, y, w, h }, tx.name, () => { F.trainingWaehleId(k.id); });
  }
  // Eingabewahl des Captains: „S Eingabe:“ und zwei Felder, das aktive in Gold; Klick setzt direkt
  function trainingSprachwahl(c, x, y) {
    let cx = kappeM(c, x, y, 'S') + 5; cx = txt(c, T.training.eingabe + ':', cx, y + 3, MF.dim) + 8;
    for (const o of F.trainingSprachwahl()) {
      const w = breite(o.label) + 12, r = { x: cx, y: y - 1, w, h: 15 };
      rect(c, r.x, r.y, r.w, r.h, o.aktiv ? P.rgba(MF.gold, MM.auswahl.deckkraft) : MF.kappe); rand(c, r.x, r.y, r.w, r.h, o.aktiv ? MF.gold : MF.karteRand);
      txt(c, o.label, cx + 6, y + 3, o.aktiv ? MF.gold : MF.dim);
      klick(r, o.label, () => { F.setzeTrainingSprache(o.wert); });
      cx += w + 6;
    }
  }
  function trainingSeite(c, view) {
    const g = F.trainingGewaehlt(), ks = F.trainingKacheln();
    rect(c, 0, 0, VW, VH, P.rgba(MF.grund, 0.985)); rect(c, 0, MM.menue.hinweise - 6, VW, VH - MM.menue.hinweise + 6, MF.grund);
    lockup(c);
    txtSp(c, T.training.kopf, MM.menue.x, 54, MF.messing, MS.gruppe.sp); txt(c, T.training.untertitel, MM.menue.x, 68, MF.dim);
    ks.forEach((k, i) => trainingKachel(c, view, k, TK.x + i * (TK.w + TK.fuge), TK.y, !!g && g.id === k.id));
    kachelM(c, TD.x, TD.y, TD.w, TD.h); rect(c, TD.x, TD.y, TD.w, 2, MF.gold);
    if (g) {
      txtSp(c, T.training.art, TD.x + 10, TD.y + 10, MF.messing, MS.gruppe.sp);
      txt(c, fit(T.training.kacheln[g.id].name.toUpperCase(), TD.w - 220, MS.detail.skala), TD.x + 10, TD.y + 24, MF.text, 'left', MS.detail.skala);   // K6: „FLIEGEN“, der Kicker TRAINING steht darüber
      R.wrap(hinweisText(g.modus), TD.w - 220, 1).slice(0, 2).forEach((z, i) => txt(c, z, TD.x + 10, TD.y + 46 + i * 11, MF.dim));
      txt(c, T.detail.einSpieler + ' · ' + T.detail.keinWeltstand, TD.x + 10, TD.y + 70, MF.text);
      if (g.sprachwahl) trainingSprachwahl(c, TD.x + 10, TD.y + 88);
      knopfGold(c, TD.x + TD.w - 190, TD.y + TD.h - 32, 180, T.tasten.enter, T.training.start, () => tue('trainingStart', view));
    }
    hinweise(c, view, MM.menue.x, MM.menue.hinweise, [[T.tasten.stellen, T.training.waehlen], [T.tasten.enter, T.training.starten, 'trainingStart']].concat(g && g.sprachwahl ? [['S', T.training.eingabe, 'trainingSprache']] : [], [[T.tasten.esc, T.training.zurueck, 'zurueck']]));   // K4: „S Eingabe“ nur beim Captain
  }

  // ---------------------------------------------------------------- Crew-Lobby
  function kartenFlaeche(c, x, y, w, h, i, p, view) {   // eine Crew-Karte (Charakterliste, schmaler)
    const CR = MM.lobby.crew, KK = MM.karte, sp = spielerFarbe(p), karte = kartenMap()[p.id] || (p.id === view.pid ? aktiveKarte() : null);
    rect(c, x, y, w, h, MF.karte);
    portraet(c, { x: x + 1, y: y + 1, w: w - 2, h: CR.bild }, karte);
    kappeM(c, x + 4, y + 4, String(i + 1));
    rect(c, x + w - KK.formPlatte - 4, y + 4, KK.formPlatte, KK.formPlatte, P.rgba(MF.formPlatte, KK.formDeckkraft));
    R.shape(c, sp.form, x + w - 4 - KK.formPlatte / 2, y + 4 + KK.formPlatte / 2, 2 * KK.form + 1, sp.farbe);
    if (p.gastgeber) stempel(c, 'gastgeber', x + 1, y + 1 + CR.bild - MT.STEMPEL.h, true);
    const ty = y + CR.bild + 1 + KK.nameY, ich = p.id === view.pid;
    txtSp(c, fit(String(p.name || '?').toUpperCase(), w - 10 - (ich ? 20 : 0), 1), x + 5, ty, sp.farbe, MS.name.sp);
    if (ich) txt(c, T.karte.du, x + w - 6, ty, MF.dim, 'right');
    txt(c, fit(oberteil(karte), w - 10, 1), x + 5, y + CR.bild + 1 + KK.zeileY, MF.text);
    if (p.waffe) txt(c, fit(T.opt.waffe + ': ' + p.waffe, w - 10, 1), x + 5, y + CR.bild + 1 + KK.zeileY + 11, MF.dim);   // Wellen Boden, Grabenangriff, Labor: Waffe je Spieler
    if (p.bot) botKnoepfe(c, x, y, w, h, p, view);   // BOT-01 B2: ein Bot ist immer bereit, statt des Stempels die Knöpfe
    else stempel(c, p.ready ? 'anBord' : 'nichtBereit', x + w / 2, y + h - MT.STEMPEL.h - 7);
    rand(c, x, y, w, h, MF.karteRand);
  }
  // BOT-01 B2: kleiner Knopf auf der Karte (Kachelgrund, Karten-Rand, Messing/Text als Schrift); gesperrt = gedämpft ohne Klick
  function botKnopf(c, x, y, w, text, farbe, onClick, name) {
    rect(c, x, y, w, 11, MF.kappe); rand(c, x, y, w, 11, MF.karteRand);
    txt(c, fit(text, w - 4, 1), x + w / 2, y + 2, onClick ? farbe : MF.dim, 'center');
    if (onClick) klick({ x, y, w, h: 11 }, name || text, onClick);
  }
  // Bot-Zeile: Rolle (Klick: nächste freie Rolle), Entfernen (BOT-05 A1: kein Würfeln, jeder Bot ist eine feste Figur); Tasten P / Umschalt+P siehe Hinweise
  function botKnoepfe(c, x, y, w, h, p, view) {
    const a = view.actions, kx = x + 6, kw = w - 12, ky = y + h - 24, alle = spielerVon(view), naechste = F.botNaechsteRolle(alle, p);
    botKnopf(c, kx, ky, kw, (T.bot[p.rolle] || p.rolle || '?').toUpperCase(), MF.messing, naechste ? () => a.botRolleWechseln && a.botRolleWechseln(p.id, naechste) : null, T.bot.rolleWechseln);
    botKnopf(c, kx, ky + 12, kw, T.bot.entfernen, MF.nichtBereit, () => a.botEntfernen && a.botEntfernen(p.id));
  }
  // leerer Platz: ein Knopf je noch freie Rolle (nur für Spieler im Raum)
  function botHinzufuegenKnoepfe(c, x, y, w, h, view) {
    const a = view.actions, frei = F.botRollenFrei(spielerVon(view));
    if (!frei.length) return;
    txt(c, fit(T.bot.hinzufuegen, w - 8, 1), x + w / 2, y + h - 62, MF.dim, 'center');
    frei.forEach((r, i) => botKnopf(c, x + 6, y + h - 48 + i * 12, w - 12, T.bot[r], MF.messing, () => a.botHinzufuegen && a.botHinzufuegen(r), T.bot.hinzufuegen + ': ' + T.bot[r]));
  }
  // Chips unter dem Modus („M Modus ändern“ + Zusatzoptionen als „Name: Wert“, Name gedämpft, Wert hell): was ein Chip ist und wo er sitzt, entscheidet MenueFluss (lobbyChips, chipReihen), hier wird nur gezeichnet
  function lobbyChips(c, view, lob, ich, y0) {
    const L = MM.lobby, x0 = L.modus.x, maxX = 436, m = modusAnzeige(lob);
    let chips = F.lobbyChips(lob.startMission, lob, m.welt, (o) => optionWert(o, lob, ich));
    if (!ich) chips = chips.slice(0, 1);   // ohne eigenen Spieler nur „M Modus ändern“
    const mass = { kappe: (k) => Math.max(MM.kappe.minW, breite(k) + MM.kappe.innen) + 4, text: (s) => breite(s), kuerze: (s, w) => fit(s, w, 1) };
    F.chipReihen(chips, mass, { maxB: maxX - x0, maxReihen: 2 }).reihen.forEach((reihe, ri) => {
      const y = y0 + ri * 13;
      for (const ch of reihe) {
        const x = x0 + ch.x;
        rect(c, x - 2, y - 1, ch.w + 4, 15, P.rgba(MF.kachel, MM.kachelDeckkraft));   // deckende Unterlage: die Optionen laufen über die Textzone des Tokens hinaus
        let tx = x; if (ch.taste) tx = kappeM(c, x, y, ch.taste) + 4;
        if (ch.wert == null) txt(c, ch.name, tx, y + 3, MF.dim); else { tx = txt(c, ch.name + ': ', tx, y + 3, MF.dim); txt(c, ch.wert, tx, y + 3, ch.aktion === 'toggleLiveSpielleiter' && lob.liveSpielleiter ? MF.nichtBereit : MF.text); }   // FRE-01 B: live an = Warnfarbe (der Wortlaut „an (Claude, Abo)“ trägt es auch ohne Farbe)
        klick({ x, y, w: ch.w, h: 13 }, ch.name, () => (ch.aktion === 'menue.modusWahl' ? F.oeffneModusWahl(lob) : optionAusfuehren(ch, view, lob)));
      }
    });
  }
  // Farbe der Crew per Maus (die Tasten 1–4 gelten weiter): Kappe 1–4 und die vier Formen; vergebene Farben gedimmt, die eigene umrandet. Gibt das Ende zurück
  function farbWahl(c, view, ich, x, y) {
    const belegt = new Set(F.verbunden(spielerVon(view)).filter((p) => p.id !== view.pid).map((p) => p.color));
    x = kappeM(c, x, y, T.tasten.ziffern) + 5;
    for (let i = 0; i < 4; i++) {
      const sp = ME.spieler(i), cx = x + i * 11 + 5, mein = !!(ich && ich.color === i), weg = belegt.has(i);
      if (mein) rand(c, cx - 5, y + 1, 11, 11, MF.gold);
      R.shape(c, sp.form, cx, y + 6, 7, weg ? MF.dim : sp.farbe);
      klick({ x: cx - 5, y, w: 11, h: 13 }, 'Farbe ' + (i + 1), () => { if (!weg && view.actions.setColor) view.actions.setColor(i); });
    }
    return x + 4 * 11 + 8;
  }
  function lobby(c, view) {
    const lob = lobbyVon(view), L = MM.lobby, players = F.verbunden(spielerVon(view)).slice(0, 4), ich = ichVon(view), training = F.istTrainingLobby(lob);
    const gast = F.gastgeber(spielerVon(view)), z = F.zaehlung(spielerVon(view)), link = code() ? (window.Net ? Net.inviteLink() : '') : '';
    lockup(c);
    const m = modusAnzeige(lob), mitWaffe = !m.welt && ['arena_away', 'arena_graben', 'labor'].includes(lob.startMission);
    txtSp(c, fit(m.art, 248, 1), L.modus.x, L.modus.y, MF.messing, MS.gruppe.sp);   // Textzone des Tokens: bis x 280
    const tu = F.titelUmbruch(String(m.titel).toUpperCase(), breite, 400, [MS.modus.skala, 2]), kopf = F.lobbyKopf(tu.zeilen.length);   // Skala 3, dann 2, dann zweizeilig in 2 – nie Skala 1
    tu.zeilen.forEach((z, i) => txt(c, fit(z, 400, tu.skala), L.modus.x, L.modus.y + kopf.titelY[i], MF.text, 'left', tu.skala));
    if (kopf.satzY != null) { const satz = fit(m.warnung || m.satz, 400, 1); rect(c, L.modus.x - 3, L.modus.y + kopf.satzY - 2, breite(satz) + 6, 11, P.rgba(MF.kachel, MM.kachelDeckkraft)); txt(c, satz, L.modus.x, L.modus.y + kopf.satzY, m.warnung ? MF.nichtBereit : MF.dim); }   // lange Hinweise laufen über die Textzone hinaus: deckende Unterlage
    lobbyChips(c, view, lob, ich, L.modus.y + kopf.chipY);
    // Raumcode-Kachel
    const RC = L.raumcode; kachelM(c, RC.x, RC.y, RC.w, RC.h);
    txtSp(c, MX.raumcode, RC.x + 10, RC.y + 9, MF.messing, MS.gruppe.sp);
    if (training) { txt(c, T.training.allein[0], RC.x + RC.w / 2, RC.y + 30, MF.text, 'center'); txt(c, T.training.allein[1], RC.x + RC.w / 2, RC.y + 46, MF.dim, 'center'); }   // allein: kein Code, kein Link
    else if (code()) {
      txtSp(c, code(), RC.x + RC.w / 2, RC.y + 25, MF.gold, MS.raumcode.sp, MS.raumcode.skala, 'center');
      rect(c, RC.x + 10, RC.y + 60, RC.w - 20, 1, MF.kachelRand);
      const kopiert = window.Client && Client.inviteCopiedT && performance.now() - Client.inviteCopiedT < 2500;
      const e2 = kappeM(c, RC.x + 10, RC.y + 66, 'L'); txt(c, kopiert ? T.karte.linkKopiert : MX.linkKopieren, e2 + 6, RC.y + 69, kopiert ? MF.bereit : MF.text);
      const kurz = String(link).replace(/^https?:\/\//, ''); let s = kurz; while (s.length > 4 && breite('…' + s) > RC.w - 20 && s !== kurz.slice(-s.length + 1)) s = s.slice(1); if (s !== kurz) while (breite('…' + s) > RC.w - 20) s = s.slice(1);
      txt(c, s === kurz ? s : '…' + s, RC.x + 10, RC.y + 81, MF.dim);
      klick({ x: RC.x, y: RC.y + 62, w: RC.w, h: 16 }, 'Link kopieren', () => view.actions.copyInvite && view.actions.copyInvite());
    } else { txt(c, T.lobby.ohneCode, RC.x + RC.w / 2, RC.y + 30, MF.text, 'center'); txt(c, MX.laedtEin.replace(/^L /, ''), RC.x + RC.w / 2, RC.y + 46, MF.dim, 'center'); }
    // Crew
    const CR = L.crew;
    txtSp(c, ME.text(MX.crew, { n: players.length }), CR.x, CR.y - 9, MF.messing, MS.gruppe.sp);
    for (let i = 0; i < 4; i++) {
      const p = players[i], x = CR.x + i * (CR.w + CR.fuge), y = CR.y;
      if (!p) {
        rect(c, x, y, CR.w, CR.h, MF.karte); hatch(c, x, y, CR.w, CR.h, MF.freiSchraffur, 4); dash(c, x, y, CR.w, CR.h, MF.karteRand, 3);
        kappeM(c, x + 4, y + 4, String(i + 1), MF.karteRand, MF.dim);
        txtSp(c, MX.frei, x + CR.w / 2, y + CR.h / 2 - 14, MF.dim, 1, MS.detail.skala, 'center'); if (code() && !training) txt(c, MX.laedtEin, x + CR.w / 2, y + CR.h / 2 + 6, MF.dim, 'center');
        if (ich && !training) botHinzufuegenKnoepfe(c, x, y, CR.w, CR.h, view);   // Training: Bots setzt der Server
        continue;
      }
      kartenFlaeche(c, x, y, CR.w, CR.h, i, Object.assign({ gastgeber: gast && gast.id === p.id, waffe: mitWaffe && !p.bot ? ((lob.waffen && lob.waffen[p.id]) ? (H.WAFFE_NAME[lob.waffen[p.id]] || lob.waffen[p.id]) : T.opt.waffeStandard) : null }, p), view);
    }
    if (!spielerVon(view).length) txt(c, (window.Net && Net.status === 'open') ? T.lobby.warteServer : T.lobby.verbindet, CR.x, CR.y + 20, MF.dim);
    // START-Kachel
    const ST = L.start; kachelM(c, ST.x, ST.y, ST.w, ST.h);
    txtSp(c, MX.start, ST.x + 8, ST.y + 8, MF.messing, MS.gruppe.sp);
    txt(c, MX.startSatz[0], ST.x + 8, ST.y + 22, MF.text); txt(c, MX.startSatz[1], ST.x + 8, ST.y + 32, MF.text);
    if (z.wartend.length) { txt(c, MX.wartetAuf, ST.x + 8, ST.y + 50, MF.nichtBereit); z.wartend.slice(0, 4).forEach((p, i) => txt(c, fit(p.name || '?', ST.w - 14, 1), ST.x + 8, ST.y + 60 + i * 10, spielerFarbe(p).farbe)); }
    else if (z.an) txt(c, T.lobby.alleBereit, ST.x + 8, ST.y + 50, MF.bereit);
    const bk = F.bereitAnzeige(ich), bw = ST.w - 12, by = ST.y + 96, bh = 27, toggle = () => view.actions.toggleReady && view.actions.toggleReady();
    if (bk.art === 'gold') knopfGoldHoch(c, ST.x + 6, by, bw, bh, bk.kappe, bk.text, toggle);   // noch nicht bereit: der Hauptknopf der Kachel
    else {   // bereit: mintfarbene Fläche, Enter nimmt zurück
      P.cham(c, ST.x + 6, by, bw, bh, MF.bereit, 4, 0, 4, 0);
      txtSp(c, bk.titel, ST.x + ST.w / 2, by + 6, MF.tinte, 1, 1, 'center'); txt(c, bk.zeile, ST.x + ST.w / 2, by + 16, MF.tinte, 'center');
      klick({ x: ST.x + 6, y: by, w: bw, h: bh }, 'Bereit', toggle);
    }
    T.karte.escZeile.forEach((z, i) => txt(c, z, ST.x + 8, ST.y + 134 + i * 10, MF.dim));
    // Hinweise und Statuszeile
    const kappeBreite = (k) => Math.max(MM.kappe.minW, breite(k) + MM.kappe.innen);
    let rx = VW - 8; const rechts = [['H', T.hinweise.hilfe, 'hilfe'], ['O', T.hinweise.optionen, 'optionen']].map(([k, t, id]) => { const w = kappeBreite(k) + 4 + breite(t); rx -= w; const x0 = rx; rx -= 12; return { k, t, id, w, x: x0 }; });
    let hx = hinweise(c, view, L.modus.x, L.hinweise, [[T.tasten.enter, T.hinweise.bereit, 'bereit']], rx);
    hx = farbWahl(c, view, ich, hx, L.hinweise);
    hinweise(c, view, hx, L.hinweise, [['C', T.hinweise.charakter, 'charakter'], ['M', T.hinweise.modus, 'modus'], ['L', T.hinweise.link, 'link'], [T.tasten.esc, T.hinweise.menue, 'zurueck'], ['P', T.hinweise.bot, 'bot']].filter((h) => !training || (h[2] !== 'link' && h[2] !== 'bot')), rx);
    for (const r of rechts) { rect(c, r.x - 2, L.hinweise - 1, r.w + 4, 15, P.rgba(MF.kachel, MM.kachelDeckkraft)); hinweisEintrag(c, view, r.x, L.hinweise, r.k, r.t, r.id); }
    const SZ = MM.statuszeile; rect(c, 0, SZ.y, VW, SZ.h, MF.statuszeile); rect(c, 0, SZ.y, VW, 1, MF.kachelRand);
    let x = SZ.innen; const ty = SZ.y + Math.floor((SZ.h - 7) / 2);
    [[MX.status.modus, fit(m.welt ? String(m.titel) : label(lob.startMission || 'm1'), 200, 1), MF.text], [MX.status.crew, z.an + T.status.crewEinheit, MF.text], [MX.status.bereit, z.bereit + '/' + z.an, z.alleBereit ? MF.bereit : MF.nichtBereit]].concat(training ? [] : [[MX.status.raum, code() || '–', MF.gold]]).forEach(([l, v, col]) => {   // Training: kein Raumcode (niemand wird eingeladen)
      x = txtSp(c, l, x, ty, MF.dim, 1) + 6; x = txt(c, v, x, ty, col) + SZ.feldAbstand;
    });
    if (gast) { const gx = VW - SZ.innen - breite(gast.name || '?'); txt(c, gast.name || '?', gx, ty, spielerFarbe(gast).farbe); txtSp(c, MX.status.gastgeber, gx - 6, ty, MF.dim, 1, 1, 'right'); }
    if (!view.audioOn) { const kw = Math.max(MM.kappe.minW, breite(T.ton.kappe) + MM.kappe.innen), w = kw + 4 + breite(T.ton.hinweis); rect(c, L.crew.x - 3, 306, w + 6, 16, P.rgba(MF.kachel, MM.kachelDeckkraft)); txt(c, T.ton.hinweis, kappeM(c, L.crew.x, 307, T.ton.kappe) + 4, 310, MF.dim); }   // der Ton startet erst nach einer Eingabe (deckende Unterlage: liegt auf dem Bild)
  }

  // ---------------------------------------------------------------- Einladung (Beitritt per Link): Einladung → Charakter wählen → Lobby
  function einladung(c, view) {
    const lob = lobbyVon(view), ich = ichVon(view), bes = F.einladungBesatzung(spielerVon(view), view.pid), andere = bes.andere, gast = andere[0] || null;
    const C = window.Charaktere, cs = C ? C.lies() : { liste: [], gewaehlt: null }, cur = F.lies().einladungCursor;
    lockup(c);
    txtSp(c, T.einladung.gruppe, 32, 50, MF.messing, MS.gruppe.sp);
    if (gast) {
      const e = txt(c, fit(String(gast.name || '?').toUpperCase(), 290, MS.modus.skala), 32, 63, spielerFarbe(gast).farbe, 'left', MS.modus.skala); txt(c, T.einladung.holtDich, e + 6, 73, MF.text);
    } else txt(c, T.einladung.niemand, 32, 66, MF.text, 'left', 2);
    const m = modusAnzeige(lob); let y = 90;
    [[T.einladung.modus, fit(m.titel, 220, 1)], [T.einladung.raum, code() || (window.Net && Net.roomCode) || '–'], [T.einladung.anBord, bes.text]].forEach(([k, v]) => { txt(c, k, 32, y, MF.dim); txt(c, v, 104, y, MF.text); y += 11; });
    if (andere.length) {   // wer schon an Bord ist: kleines Porträt, Form und Name, auf einer deckenden Kachel
      rect(c, 28, 124, 300, 26, P.rgba(MF.kachel, MM.kachelDeckkraft));
      let ax = 32;
      andere.slice(0, 3).forEach((p) => { const sp = spielerFarbe(p); portraet(c, { x: ax, y: 127, w: 20, h: 20 }, kartenMap()[p.id]); R.shape(c, sp.form, ax + 28, 137, 7, sp.farbe); ax = txt(c, fit(p.name || '?', 62, 1), ax + 35, 134, sp.farbe) + 12; });
    }
    txtSp(c, T.einladung.wem, 32, 160, MF.messing, MS.gruppe.sp);
    // eigene Charaktere (die Liste liegt in diesem Browser)
    const cw = 82, ch = 140, cx0 = 32, cy = 174, fuge = 8, KK = MM.karte;
    for (let i = 0; i < 4; i++) {
      const x = cx0 + i * (cw + fuge), k = cs.liste[i], an = i === cur;
      klick({ x, y: cy, w: cw, h: ch }, 'Charakter ' + (i + 1), () => { F.setzeEinladungCursor(i); });
      if (!k) {
        rect(c, x, cy, cw, ch, MF.karte); hatch(c, x, cy, cw, ch, MF.freiSchraffur, 4); dash(c, x, cy, cw, ch, MF.karteRand, 3);
        kappeM(c, x + 4, cy + 4, String(i + 1), an ? MF.gold : MF.karteRand, an ? MF.tinte : MF.dim);
        txtSp(c, T.einladung.frei, x + cw / 2, cy + ch / 2 - 10, MF.dim, 1, MS.detail.skala, 'center'); txt(c, T.einladung.neuHinweis, x + cw / 2, cy + ch / 2 + 10, MF.dim, 'center');
        if (an) cursorRahmen(c, x, cy, cw, ch);
        continue;
      }
      rect(c, x, cy, cw, ch, MF.karte);
      portraet(c, { x: x + 1, y: cy + 1, w: cw - 2, h: 82 }, k.karte);
      kappeM(c, x + 4, cy + 4, String(i + 1), an ? MF.gold : MF.kappe, an ? MF.tinte : MF.kappeText);
      txtSp(c, fit(String(k.karte.name).toUpperCase(), cw - 10, 1), x + 5, cy + 87 + KK.nameY, MF.text, MS.name.sp);
      txt(c, fit(oberteil(k.karte), cw - 10, 1), x + 5, cy + 87 + KK.zeileY + 2, MF.dim);
      if (an) cursorRahmen(c, x, cy, cw, ch); else rand(c, x, cy, cw, ch, MF.karteRand);   // nur der Cursor bestimmt, wer an Bord geht
    }
    // „Dein Platz“
    const tx = cx0 + 4 * (cw + fuge) + 8, tw = 624 - tx; kachelM(c, tx, cy, tw, ch);
    txtSp(c, T.einladung.deinPlatz, tx + 10, cy + 10, MF.messing, MS.gruppe.sp);
    const farbe = ich && ich.color != null ? ME.spieler(ich.color) : null;
    if (farbe) { R.shape(c, farbe.form, tx + 14, cy + 28, 9, farbe.farbe); txt(c, T.einladung.farbe + ' S' + (ich.color + 1), tx + 26, cy + 25, MF.text); }
    txt(c, T.einladung.nameCharakter, tx + 10, cy + 42, MF.text);
    R.wrap(T.einladung.crewWaehlt, tw - 20, 1).forEach((z, i) => txt(c, z, tx + 10, cy + 62 + i * 11, MF.dim));
    const k = cs.liste[cur];
    if (k) knopfGold(c, tx + 10, cy + 100, tw - 20, T.tasten.enter, fit(ME.text(T.einladung.anBordMit, { name: k.karte.name }), tw - 56, 1), () => F.einladungAnnehmen());
    else txt(c, T.einladung.neuHinweis, tx + 10, cy + 104, MF.dim);
    txt(c, T.einladung.nichtBeitreten, tx + 10, cy + 126, MF.dim); klick({ x: tx + 10, y: cy + 124, w: tw - 20, h: 11 }, 'Einladung ablehnen', () => F.einladungAblehnen());
    hinweise(c, view, 32, 340, [[T.tasten.ziffern, T.hinweisEinladung.charakter], ['N', T.hinweisEinladung.neu, 'einladungNeu'], ['C', T.hinweisEinladung.liste, 'charakter'], [T.tasten.enter, T.hinweisEinladung.anBord, 'einladungAnnehmen'], [T.tasten.esc, T.hinweisEinladung.abbrechen, 'einladungAblehnen']], 560);
  }

  // ---------------------------------------------------------------- Raumcode-Eingang (Stil A): eine deckende Kachel links, das Eingabefeld ist ein DOM-Input (client.js, Maße MASS.eingang.feld)
  function eingang(c, view, e) {
    const G = MM.eingang;
    lockup(c);
    kachelM(c, G.x, G.y, G.w, G.h); rect(c, G.x, G.y, G.w, 2, MF.gold);
    txtSp(c, e.ueberschrift, G.x + 10, G.y + 10, MF.messing, MS.gruppe.sp);
    R.wrap(e.satz, G.w - 20, 1).forEach((z, i) => txt(c, z, G.x + 10, G.y + 26 + i * 11, MF.text));
    knopfGold(c, G.x + 10, G.y + G.knopfY, G.knopfW, T.tasten.enter, T.eingang.knopf, () => view.actions.submitCode());
    if (e.fehler) txt(c, fit(e.fehler, G.w - 20, 1), G.x + 10, G.y + G.fehlerY, MF.nichtBereit);
  }

  // ---------------------------------------------------------------- zeichnen
  function zeichne(ctx, view) {
    const s = F.lies().schirm, sk = schirmVon(view), ein = eingangVon(view);
    verlauf(ctx, sk);
    if (ein) eingang(ctx, view, ein);
    else if (s === 'titel') titel(ctx, view);
    else if (s === 'menue') { if (F.unterseiteOffen()) trainingSeite(ctx, view); else hauptmenue(ctx, view); }
    else if (s === 'einladung') einladung(ctx, view);
    else if (F.lies().modusOffen) { if (F.unterseiteOffen()) trainingSeite(ctx, view); else modusWahl(ctx, view); }   // die Überlagerung ersetzt die Lobby (nichts scheint durch)
    else lobby(ctx, view);
    if (!ein && (s === 'titel' || s === 'menue')) versionZeile(ctx);
  }
  // HYG-02 A: Versionsnummer unten rechts, nur auf Titel und Hauptmenü, Gold, ohne Interaktion; bleibt leer, solange sie nicht geladen ist.
  // Liegt auf dem Bild (die Zone prüft menue-tokens.js textzonen)
  function versionZeile(c) {
    const v = F.lies().version; if (!v) return;
    txt(c, T.version.praefix + v, VW - MM.statuszeile.innen, MM.statuszeile.y + 8, MF.gold, 'right');
  }

  // ---------------------------------------------------------------- Aktionen der Hinweisleiste
  // EINE Stelle je Aktion: die Taste (taste() unten) und der Klick auf den Hinweis der Leiste (hinweisEintrag) rufen beide tue(id, view).
  // gilt = löst die Taste in diesem Zustand etwas aus; nur dann ist der Hinweis klickbar.
  const sfx = (v, n) => { if (v.actions.sfx) v.actions.sfx(n); };
  const AKTION = {
    optionen: { gilt: (v) => !!v.actions.openOptions, tu: (v) => v.actions.openOptions() },
    hilfe: { gilt: (v) => !!v.actions.openHilfe, tu: (v) => v.actions.openHilfe() },
    charakter: { gilt: (v) => !!v.actions.openKammer, tu: (v) => v.actions.openKammer() },
    weiter: { gilt: () => true, tu: (v) => { F.weiter(); sfx(v, 'ui_click'); } },
    bestaetige: { gilt: () => true, tu: (v) => { const r = F.bestaetige(lobbyVon(v)); sfx(v, r.ok ? 'ui_click' : 'error'); } },
    zurueck: { gilt: () => true, tu: (v) => { F.zurueck(ichVon(v)); sfx(v, 'ui_back'); } },
    welten: { gilt: (v) => !!v.actions.openWorlds, tu: (v) => v.actions.openWorlds('list') },
    bereit: { gilt: (v) => !!v.actions.toggleReady, tu: (v) => v.actions.toggleReady() },
    modus: { gilt: (v) => !!ichVon(v), tu: (v) => { F.oeffneModusWahl(lobbyVon(v)); sfx(v, 'ui_click'); } },
    link: { gilt: (v) => !!(ichVon(v) && v.actions.copyInvite && window.Net && Net.serverRoomCode), tu: (v) => v.actions.copyInvite() },
    bot: { gilt: (v) => !!(ichVon(v) && v.actions.botPlatzFuellen), tu: (v) => v.actions.botPlatzFuellen() },   // Umschalt+P (Bot entfernen) bleibt eine reine Taste
    trainingStart: { gilt: () => !!F.trainingGewaehlt(), tu: (v) => { const r = F.trainingStarte(); sfx(v, r.ok ? 'ui_click' : 'error'); } },   // TRA-01 A2
    trainingSprache: { gilt: () => { const g = F.trainingGewaehlt(); return !!(g && g.sprachwahl); }, tu: (v) => { F.schalteTrainingSprache(); sfx(v, 'ui_click'); } },
    einladungNeu: { gilt: () => true, tu: () => F.einladungNeuerCharakter() },
    einladungAnnehmen: { gilt: () => true, tu: (v) => { const r = F.einladungAnnehmen(); sfx(v, r.ok ? 'ui_click' : 'error'); } },
    einladungAblehnen: { gilt: () => true, tu: (v) => { F.einladungAblehnen(); sfx(v, 'ui_back'); } },
  };
  const gilt = (id, view) => !!AKTION[id] && AKTION[id].gilt(view);
  function tue(id, view) { if (!gilt(id, view)) return false; AKTION[id].tu(view); return true; }

  // ---------------------------------------------------------------- Tasten
  // Unterseite Training (TRA-01 A2): Pfeile/Ziffern wählen nur startbare Kacheln, Enter startet, S schaltet die Captain-Eingabe, Esc zurück; Strg/Alt/Meta+Taste bleibt dem Browser
  function trainingTaste(e, view, gemeinsam) {
    const code = e.code, ton = (n) => sfx(view, n);
    if (gemeinsam()) return true;
    if (code === 'ArrowLeft' || code === 'ArrowRight' || code === 'ArrowUp' || code === 'ArrowDown') { F.trainingBewege(code === 'ArrowLeft' || code === 'ArrowUp' ? -1 : 1); ton('ui_click'); return true; }
    if (e.repeat) return true;
    if (code === 'Enter' || code === 'NumpadEnter') { tue('trainingStart', view); return true; }
    if (code === 'Escape') { tue('zurueck', view); return true; }
    if (e.ctrlKey || e.altKey || e.metaKey) return false;
    if (code === 'KeyS') { tue('trainingSprache', view); return true; }
    const z = /^(?:Digit|Numpad)([1-5])$/.exec(code);
    if (z) { const r = F.trainingWaehleTaste(z[1]); ton(r.ok ? 'ui_click' : 'error'); return true; }   // gesperrte Kacheln: nichts, nur der Fehlerton
    return true;
  }
  // true = Taste verbraucht. Navigation über MenueFluss, Lobby-Aktionen über view.actions; hier steht nur, welche Taste was auslöst.
  function taste(e, view) {
    const code = e.code, s = F.lies().schirm, lob = lobbyVon(view), ich = ichVon(view), a = view.actions, rep = e.repeat;
    const ton = (n) => sfx(view, n);
    const hilfe = code === 'KeyH' || !!(window.Tasten && Tasten.passt(e, 'allgemein.hilfe'));   // H wie bisher, ? wie an den Pulten
    const gemeinsam = () => {   // Optionen, Hilfe, Charakter – auf jedem Bildschirm
      if (rep) return code === 'KeyO' || hilfe || code === 'KeyC';
      if (code === 'KeyO') { tue('optionen', view); return true; }
      if (hilfe) { tue('hilfe', view); return true; }
      if (window.Tasten && Tasten.passt(e, 'charakter.oeffnen')) { tue('charakter', view); return true; }
      return false;
    };
    if (s === 'titel') {
      if (gemeinsam()) return true;
      if ((code === 'Enter' || code === 'NumpadEnter' || code === 'Space') && !rep) { tue('weiter', view); return true; }
      return true;
    }
    if (F.unterseiteOffen()) return trainingTaste(e, view, gemeinsam);
    if (s === 'menue' || (s === 'lobby' && F.lies().modusOffen)) {
      if (gemeinsam()) return true;
      if (code === 'ArrowUp' || code === 'ArrowDown') { F.bewege(code === 'ArrowUp' ? -1 : 1, lob); ton('ui_click'); return true; }
      if (rep) return true;
      if (code === 'Enter' || code === 'NumpadEnter') { tue('bestaetige', view); return true; }
      if (code === 'Escape') { tue('zurueck', view); return true; }
      if (code === 'KeyF') { tue('welten', view); return true; }
      if (code === 'KeyU') { const en = F.auswahlEintrag(lob); if (en && en.tutorial) { F.schalteTutorialMerker(); ton('ui_click'); } return true; }
      const d = /^(?:Digit|Numpad)(\d)$/.exec(code);
      if (d) { const r = F.waehleTaste(d[1], lob); if (r.ok) ton('ui_click'); return true; }
      const b = /^Key([A-Z])$/.exec(code);   // Einträge mit Buchstabentaste (UEB-01: S Forschungsstation); O/H/C/F/U sind oben schon vergeben
      if (b && (e.ctrlKey || e.altKey || e.metaKey)) return false;   // Strg/Alt/Meta+Buchstabe: Browser-Kürzel (Strg+S …) bleiben unberührt; Shift zählt wie bei den Ziffern nicht
      if (b) { const r = F.waehleTaste(b[1], lob); if (r.ok) ton('ui_click'); return true; }
      return true;
    }
    if (s === 'einladung') {
      if (gemeinsam()) return true;
      if (code === 'ArrowLeft' || code === 'ArrowRight') { F.bewegeEinladung(code === 'ArrowLeft' ? -1 : 1); ton('ui_click'); return true; }
      if (rep) return true;
      const d = /^(?:Digit|Numpad)([1-4])$/.exec(code);
      if (d) { F.setzeEinladungCursor(+d[1] - 1); ton('ui_click'); return true; }
      if (code === 'KeyN') { tue('einladungNeu', view); return true; }
      if (code === 'Enter' || code === 'NumpadEnter') { tue('einladungAnnehmen', view); return true; }
      if (code === 'Escape') { tue('einladungAblehnen', view); return true; }
      return true;
    }
    // Lobby
    if (gemeinsam()) return true;
    if (code === 'Escape') { if (!rep) tue('zurueck', view); return true; }
    if (code === 'Enter' || code === 'NumpadEnter') { if (!rep) tue('bereit', view); return true; }
    if (code === 'KeyM') { if (!rep) tue('modus', view); return true; }
    if (code === 'KeyF') { if (ich && !rep) tue('welten', view); return true; }
    if (code === 'KeyP') { if (ich && !rep && !F.istTrainingLobby(lob)) { if (e.shiftKey) a.botLetztenEntfernen && a.botLetztenEntfernen(); else tue('bot', view); } return true; }   // BOT-01 B2: P Bot auf den nächsten freien Platz, Umschalt+P letzten Bot entfernen
    if (code === 'KeyL') { if (!rep && !F.istTrainingLobby(lob)) tue('link', view); return true; }   // TRA-04 B R8: in der Training-Lobby gibt es weder Bots hinzufügen/entfernen (P) noch Einladung (L): nichts zeigt sie an, nichts reagiert
    const farbe = /^Digit([1-4])$/.exec(code);
    if (farbe) { if (!rep) a.setColor(+farbe[1] - 1); return true; }
    if (ich) {
      const welt = F.welten(lob).find((w) => w.id === lob.world) || null;
      const o = F.optionFuerTaste(code, lob.startMission, lob, welt);
      if (o && !(rep && code !== 'ArrowUp' && code !== 'ArrowDown')) { optionAusfuehren(o, view, lob); return true; }
    }
    return code.indexOf('Arrow') === 0 || code === 'Space';
  }

  window.MenueUi = { zeichne, taste, ebene };
})();
