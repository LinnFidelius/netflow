// Auslastung der Internetleitung in 5-Minuten- und Stundenwerten. Quelle ist der Verlauf, den UniFi selbst führt; dazwischen und
// ersatzweise zählt die App mit. NetFlow taugt dafür nicht: Lange Verbindungen meldet das Gateway nur etwa alle 30 Minuten auf einmal.
const D = require('./db'), V = require('./verbindung');
D.db.exec(`CREATE TABLE IF NOT EXISTS leitung (s INTEGER NOT NULL, t INTEGER NOT NULL, dn REAL NOT NULL, up REAL NOT NULL, sek REAL NOT NULL, unifi INTEGER NOT NULL, PRIMARY KEY (s, t)) WITHOUT ROWID`);
const F = 300, H = 3600, S = { last: null, bericht: null, at5: 0, atH: 0, lauf: null };
V.beiAenderung(() => { S.last = null; S.at5 = 0; S.atH = 0; S.bericht = null; });
const jetzt = () => Math.floor(Date.now() / 1000);
const eigen = D.db.prepare(`INSERT INTO leitung(s,t,dn,up,sek,unifi) VALUES(${F},?,?,?,?,0) ON CONFLICT(s,t) DO UPDATE SET dn=dn+excluded.dn, up=up+excluded.up, sek=sek+excluded.sek WHERE unifi=0`);
const fertig = D.db.prepare('INSERT INTO leitung(s,t,dn,up,sek,unifi) VALUES(?,?,?,?,?,1) ON CONFLICT(s,t) DO UPDATE SET dn=excluded.dn, up=excluded.up, sek=excluded.sek, unifi=1');
// Eigene Messung: Zählerstände der Leitung, ersatzweise die gemeldete Rate
function messung(w) {
  const t = Date.now() / 1000, a = S.last, z = { t, rx: Number(w.rx_bytes), tx: Number(w.tx_bytes) }; S.last = z; if (!a) return; const dt = t - a.t; if (dt <= 0 || dt > 120) return;
  const d = k => { const x = z[k] - a[k]; return x >= 0 ? x : Math.max(0, Number(w[k + '_bytes-r']) || 0) * dt; };
  eigen.run(Math.floor(t / F) * F, d('rx'), d('tx'), dt);
}
async function bericht(art, s, zurueck) {
  const ende = Date.now(), K = ['wan', 'wan2'], at = k => k.flatMap(x => [x + '-rx_bytes', x + '-tx_bytes']); let grund = null;
  // Je nach Version kennt UniFi die Werte am Standort oder am Gateway und lehnt unbekannte Felder ab
  for (const [o, k] of [['site', K], ['gw', K], ['site', ['wan']], ['gw', ['wan']]]) {
    let alle; try { alle = await V.unifi(`stat/report/${art}.${o}`, { attrs: ['time', ...at(k)], start: ende - zurueck * 1000, end: ende }); } catch (e) { grund = e.message; continue; }
    const l = alle.filter(x => x.time && K.some(q => x[q + '-rx_bytes'] != null)); if (!l.length) { grund = `${art}.${o}: ${alle.length} Zeilen` + (alle[0] ? ', Felder ' + Object.keys(alle[0]).slice(0, 12).join(' ') : ''); continue; } const n = jetzt();
    D.db.exec('BEGIN'); try { for (const x of l) { const t = Math.floor(x.time / 1000 / s) * s, sum = r => K.reduce((a, q) => a + (Number(x[`${q}-${r}_bytes`]) || 0), 0); if (t + s <= n) fertig.run(s, t, sum('rx'), sum('tx'), s); } D.db.exec('COMMIT'); } catch (e) { D.db.exec('ROLLBACK'); throw e; }
    return 'ok';
  }
  return grund || 'UniFi liefert keine Werte';
}
async function holen() {
  if (!V.conf().unifi.key) return; const n = jetzt(), a5 = n - S.at5 >= 240, aH = n - S.atH >= 1800; if (!a5 && !aH) return;
  try {
    if (a5) { S.at5 = n; S.bericht = await bericht('5minutes', F, S.voll5 ? 7200 : 7 * 86400); if (S.bericht === 'ok') S.voll5 = true; }
    if (aH) { S.atH = n; if (await bericht('hourly', H, S.vollH ? 86400 : 366 * 86400) === 'ok') S.vollH = true; }
  } catch (e) { S.bericht = e.message; }
}
const auffrischen = () => (S.lauf ||= holen().finally(() => { S.lauf = null; }));
setInterval(auffrischen, 60000).unref(); setTimeout(auffrischen, 3000).unref();
// Werte je Abschnitt; Stunden ohne Leitungswerte kommen als Durchschnitt aus nf(von, bis) → Map(Stunde → [dn, up])
const lese = D.db.prepare('SELECT t, dn, up, sek FROM leitung WHERE s=? AND t>=? AND t<?');
async function werte(von, bis, s, nf) {
  await Promise.race([auffrischen(), new Promise(r => setTimeout(r, 6000))]);
  const a = Math.floor(von / F) * F, h0 = Math.floor(von / H) * H, m5 = new Map(), mH = new Map(); for (const x of lese.all(F, a, bis)) if (x.sek > 30) m5.set(x.t, [x.dn * F / x.sek, x.up * F / x.sek]); for (const x of lese.all(H, h0, bis)) mH.set(x.t, [x.dn / 12, x.up / 12]);
  const st = t => Math.floor(t / H) * H; let fehlt = false; for (let t = a; t < bis && !fehlt; t += F) fehlt = !m5.has(t) && !mH.has(st(t)) && t + F <= jetzt() - F;
  const mN = fehlt ? await nf(h0, bis) : new Map(), rows = []; let erst = null;
  for (let t = von; t < bis; t += s) {
    const e = Math.min(t + s, bis); let d = 0, u = 0, alt = null;
    for (let x = Math.floor(t / F) * F; x < e; x += F) { const n = mN.get(st(x)), v = m5.get(x) || mH.get(st(x)) || (n ? [n[0] / 12, n[1] / 12] : null), k = (Math.min(e, x + F) - Math.max(t, x)) / F; if (v) { d += v[0] * k; u += v[1] * k; alt = v; } }
    if (alt && erst === null) erst = t; rows.push([t, Math.round(d), Math.round(u), e - t, alt ? 1 : 0]);
  }
  while (rows.length > 1 && !rows.at(-1)[4]) rows.pop(); // letzter Abschnitt ist noch nicht gemeldet
  return { rows: rows.map(r => r.slice(0, 4)), seit: erst };
}
// Füllt die Live-Kurve vor dem ersten eigenen Messpunkt auf (Bit/s, Mitte des Abschnitts in ms)
const vorher = bisMs => { const n = jetzt(); return lese.all(F, n - H - F, n).filter(x => x.sek > 30).map(x => [x.dn * 8 / x.sek, x.up * 8 / x.sek, (x.t + F / 2) * 1000]).filter(x => x[2] < bisMs - 20000); };
module.exports = { messung, werte, vorher, auffrischen, stand: () => S.bericht };
