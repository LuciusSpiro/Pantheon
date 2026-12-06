'use strict';
// TRA-03 Nacharbeit 2: Nachbau der ODA-Warteschlange des Clients (public/js/hud.js), Zeile für Zeile nach pushOda und update:
//   pushOda(text)  ein leerer Text zählt nicht; ein Text, der gerade läuft oder in der Schlange wartet, wird verworfen (Duplikat); danach höchstens 6 wartende Zeilen, die älteste fällt raus
//   update(dt)     läuft nichts und wartet etwas, wird die nächste Zeile die laufende; getippt wird mit 45 Zeichen/s, bei mehr als einer wartenden Zeile mit 90; danach Halten
//                  3,5 s (1,6 s, wenn die Schlange nicht leer ist) + 0,025 s je Zeichen, dann ist die Zeile weg
// Der Server schickt jede g.oda(...) als Ereignis oda (client.js case 'oda': nur „Abzeichen erreicht: …“ blendet der Client aus, die zeigt Abzeichen.beiEreignis). Zeilen, die der Client SELBST aus Ereignissen
// erzeugt (client.js H.pushOda außerhalb von case 'oda': sceneWait „Kurs wird berechnet …“, enternFrei, lore), kommen im Fliegen-Training nicht vor: sceneWait nur mit dem Spielleiter der Abenteuer-Szenen
// (server/mission/spielleiter.js), enternFrei nur beim Entern eines Feindschiffs, lore wird vom Server nirgends ausgesendet. Wo ein Modell sie braucht, gibt es speisen(t, text) wie für jede andere Zeile.
// Zeit t ist Spielzeit in Sekunden; tick(t) wird je Spieltakt gerufen (30 Hz), der Client rendert mit 60 Hz, die Zeitschritte ändern das Ergebnis nur um Hundertstel.
const MAX_WARTEND = 6;
const TIPP_CPS = 45, TIPP_CPS_SCHLANGE = 90;
const HALTEN = 3.5, HALTEN_SCHLANGE = 1.6, HALTEN_JE_ZEICHEN = 0.025;

class OdaClient {
  constructor() {
    this.q = []; this.cur = null; this.t = null;
    this.zeilen = [];      // jede gespeiste Zeile: { id, t (Push), text, status: 'wartet'|'laeuft'|'gezeigt'|'verdraengt'|'doppelt', start, voll, ende }
    this.verdraengt = []; this.doppelt = [];
  }
  speisen(t, text) {
    if (!text) return null;
    const z = { id: this.zeilen.length, t, text: String(text), status: 'wartet', start: null, voll: null, ende: null };
    this.zeilen.push(z);
    if ((this.cur && this.cur.z.text === z.text) || this.q.some((m) => m.text === z.text)) { z.status = 'doppelt'; this.doppelt.push(z); return z; }
    this.q.push(z);
    while (this.q.length > MAX_WARTEND) { const w = this.q.shift(); w.status = 'verdraengt'; this.verdraengt.push({ t, text: w.text, push: w.t }); }
    return z;
  }
  tick(t) {
    const dt = this.t == null ? 0 : t - this.t; this.t = t;
    if (!this.cur && this.q.length) { const z = this.q.shift(); z.status = 'laeuft'; z.start = t; this.cur = { z, shown: 0, hold: 0 }; }
    const c = this.cur; if (!c) return;
    const cps = this.q.length > 1 ? TIPP_CPS_SCHLANGE : TIPP_CPS;
    if (c.shown < c.z.text.length) { c.shown = Math.min(c.z.text.length, c.shown + cps * dt); if (c.shown >= c.z.text.length) c.z.voll = t; }
    else {
      c.hold += dt;
      if (c.hold > (this.q.length ? HALTEN_SCHLANGE : HALTEN) + c.z.text.length * HALTEN_JE_ZEICHEN) { c.z.status = 'gezeigt'; c.z.ende = t; this.cur = null; }
    }
  }
  // die zuletzt gespeiste Zeile aus [von, bis] (Push-Zeit), null ohne
  letzteZwischen(von, bis) { for (let i = this.zeilen.length - 1; i >= 0; i--) { const z = this.zeilen[i]; if (z.t >= von && z.t <= bis) return z; } return null; }
  // alle Zeilen, die vom Schritt ab gespeist wurden (Push-Zeit in [von, bis]) und nicht verworfen sind, sind voll getippt?
  eroeffnungVoll(von, bis) { const z = this.letzteZwischen(von, bis); return z ? { z, voll: z.voll } : null; }
}
module.exports = { OdaClient, MAX_WARTEND };
