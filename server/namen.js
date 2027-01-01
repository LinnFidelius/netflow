// Domains zu den Gegenstellen: NetFlow kennt nur IP-Adressen. AdGuard Home protokolliert, welches Gerät nach welchem Namen gefragt und welche
// Adresse es bekommen hat. Die App liest diese Protokolle regelmäßig mit und merkt sich die Zuordnung dauerhaft.
const V = require('./verbindung'), D = require('./db');
D.db.exec(`CREATE TABLE IF NOT EXISTS domains (z TEXT NOT NULL, c TEXT NOT NULL, h TEXT NOT NULL, t0 INTEGER NOT NULL, t1 INTEGER NOT NULL, PRIMARY KEY (z, c, h)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS domains_t ON domains (t1);`);
const PRIV = /^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01])|22[4-9]|2[3-5]\d)\./, IP4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const S = {}; let lauf = null, sperre = 0; // Zustand je AdGuard
const rein = D.db.prepare('INSERT INTO domains(z,c,h,t0,t1) VALUES(?,?,?,?,?) ON CONFLICT(z,c,h) DO UPDATE SET t0=min(t0,excluded.t0), t1=max(t1,excluded.t1)');
function merken(rows) {
  const m = new Map(); for (const r of rows) {
    const t = Math.floor(Date.parse(r.time) / 1000), h = String(r.question?.name || '').toLowerCase().replace(/\.$/, ''), c = String(r.client || '').replace(/^::ffff:/, '');
    if (!t || !h || h.length > 253 || !IP4.test(c)) continue;
    for (const a of r.answer || []) { if (a.type !== 'A' || !IP4.test(a.value) || PRIV.test(a.value)) continue; const k = `${a.value} ${c} ${h}`, e = m.get(k); if (e) { e[3] = Math.min(e[3], t); e[4] = Math.max(e[4], t); } else m.set(k, [a.value, c, h, t, t]); }
  }
  D.db.exec('BEGIN'); try { for (const e of m.values()) rein.run(...e); D.db.exec('COMMIT'); } catch (e) { D.db.exec('ROLLBACK'); throw e; }
}
// Seitenweise rückwärts bis zum zuletzt gelesenen Eintrag. Erst wenn alles da ist, rückt die Marke vor; nach einem Abbruch wird nichts übersprungen.
async function lesen(url) {
  const k = 'dns_marke:' + url, bis = D.get(k, 0); let alt = '', neu = 0, n = 0;
  for (let s = 0; s < 4000; s++) {
    const j = await V.adguard(url, `querylog?limit=500${alt ? '&older_than=' + encodeURIComponent(alt) : ''}`), a = j.data || []; if (!a.length) break;
    neu ||= Date.parse(a[0].time) || 0; merken(a); n += a.length; if (Date.parse(a.at(-1).time) < bis || !j.oldest || j.oldest === alt) break; alt = j.oldest;
  }
  if (neu > bis) D.set(k, neu); return n;
}
function abgleich() {
  return lauf ||= (async () => {
    const c = V.conf().dns; if (!c.key) return;
    await Promise.all(c.urls.map(async u => { const s = S[u] ||= {}; if (s.halt) return; try { await lesen(u); s.fehler = null; s.at = Date.now(); } catch (e) { s.fehler = e.message; if (e.halt) s.halt = true; } }));
  })().catch(e => console.error('Domains:', e.message)).finally(() => { lauf = null; });
}
// Bei falschem Passwort nicht weiter anklopfen, sonst sperrt AdGuard die Anmeldung
V.beiAenderung(() => { for (const k in S) delete S[k]; clearTimeout(sperre); sperre = setTimeout(abgleich, 300); });
setInterval(abgleich, 30000).unref(); setTimeout(abgleich, 2000).unref();
const stand = () => { const c = V.conf().dns, r = D.db.prepare('SELECT count(*) n, min(t0) s FROM domains').get(); return { n: r.n, seit: r.s, server: c.key ? c.urls.map(u => ({ url: u, fehler: S[u]?.fehler || null, at: S[u]?.at || null })) : [] }; };
// ---------- Zuordnen ----------
const VOR = 86400, NACH = 3 * 86400, zuZ = D.db.prepare('SELECT c, h, t0, t1 FROM domains WHERE z=?');
// Name zu einer Verbindung: am besten die Abfrage desselben Geräts, die zeitlich passt; sonst die eines anderen Geräts (fremd = nur wahrscheinlich)
function finde(ip, z, a, b = a) {
  const l = zuZ.all(z); if (!l.length) return null; const ab = r => (b < r.t0 - 60 ? r.t0 - b : a > r.t1 ? a - r.t1 : 0), ok = r => (b < r.t0 ? r.t0 - b <= VOR : a - r.t1 <= NACH);
  const s = x => x.filter(ok).sort((p, q) => ab(p) - ab(q) || q.t1 - p.t1), e = s(l.filter(r => r.c === ip)), w = e.length ? e : s(l); if (!w.length) return null;
  const namen = [...new Set(w.map(r => r.h))]; return { h: namen[0], auch: namen.slice(1, 6), fremd: !e.length };
}
// An Zeilen aus verkehr.js anhängen; bei Zugriffen von außen hat niemand im Haus nach dem Namen gefragt
const dazu = c => { if (c.rein && !c.gegen) return c; const f = finde(c.ip, c.z, c.t0 || c.t, c.t); return f ? { ...c, dm: f.h, ...(f.auch.length ? { da: f.auch } : {}), ...(f.fremd ? { df: 1 } : {}) } : c; };
// Hauptname: www.shop.beispiel.co.uk -> beispiel.co.uk
const ZWEI = /^(co|com|net|org|gov|edu|ac|or|ne|go|gv)\.[a-z]{2}$/;
const haupt = h => { const p = h.split('.'), n = ZWEI.test(p.slice(-2).join('.')) ? 3 : 2; return p.slice(-n).join('.'); };
// Für die Suche: Paare aus Gerät und Adresse, zu denen ein passender Name bekannt ist
const suche = (t, max) => D.db.prepare("SELECT DISTINCT c, z FROM domains WHERE h LIKE ? ESCAPE '\\' ORDER BY t1 DESC LIMIT ?").all('%' + t.replace(/[%_\\]/g, '\\$&') + '%', max);
module.exports = { stand, abgleich, finde, dazu, haupt, suche, merken };
