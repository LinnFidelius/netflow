// Zugangsdaten und Abrufe zu ClickHouse (NAS) und UniFi (Gateway). Test und Nutzung gehen denselben Weg.
const http = require('http'), https = require('https');
const D = require('./db');
const STD = { ch: { url: 'http://192.168.10.223:8123', user: 'netflow' }, unifi: { url: 'https://192.168.10.1' } };
const conf = () => { const c = D.get('verbindung', {}); return { ch: { ...STD.ch, ...c.ch }, unifi: { ...STD.unifi, ...c.unifi } }; };
const offen = () => { const c = conf(); return { ch: { url: c.ch.url, user: c.ch.user, key: !!c.ch.key }, unifi: { url: c.unifi.url, key: !!c.unifi.key } }; };
function speichern(art, b) {
  if (!STD[art]) throw new Error('Unbekannte Verbindung.');
  const c = D.get('verbindung', {}), n = { ...STD[art], ...c[art] };
  if (b.url !== undefined) { let u = String(b.url).trim().replace(/\/+$/, ''); if (u && !/^https?:\/\//i.test(u)) u = (art === 'ch' ? 'http://' : 'https://') + u; try { new URL(u); } catch { throw new Error('Die Adresse ist ungültig.'); } n.url = u; }
  if (b.user !== undefined) n.user = String(b.user).trim();
  if (b.key && !/^•+$/.test(b.key)) n.key = D.enc(String(b.key).trim());
  c[art] = n; D.set('verbindung', c); leeren();
}
const leerer = []; const leeren = () => leerer.forEach(f => f());
function holen(url, { headers = {}, body, ms = 30000 } = {}) {
  return new Promise((ok, no) => {
    const u = new URL(url), m = u.protocol === 'https:' ? https : http;
    // Das Gateway hat ein selbst ausgestelltes Zertifikat; die Verbindung bleibt im Heimnetz
    const r = m.request(u, { method: body === undefined ? 'GET' : 'POST', headers, timeout: ms, rejectUnauthorized: false }, res => { const p = []; res.on('data', x => p.push(x)); res.on('end', () => ok({ status: res.statusCode, text: Buffer.concat(p).toString('utf8') })); res.on('error', no); });
    r.on('timeout', () => r.destroy(new Error('Zeitüberschreitung'))); r.on('error', no); r.end(body);
  });
}
const netz = e => ({ ECONNREFUSED: 'nicht erreichbar', EHOSTUNREACH: 'nicht erreichbar', ENETUNREACH: 'nicht erreichbar', ENOTFOUND: 'Adresse nicht gefunden', ECONNRESET: 'Verbindung abgebrochen' }[e.code] || e.message);
async function ch(sql, par = {}) {
  const c = conf().ch; if (!c.key) throw Object.assign(new Error('Die Datenbank ist noch nicht verbunden.'), { fehlt: 'ch' });
  const q = new URLSearchParams(Object.entries(par).map(([k, v]) => ['param_' + k, String(v)]));
  let r; try { r = await holen(c.url + '/?' + q, { headers: { 'X-ClickHouse-User': c.user, 'X-ClickHouse-Key': D.dec(c.key) }, body: sql + ' FORMAT JSONCompact' }); } catch (e) { throw new Error('Datenbank: ' + netz(e)); }
  if (r.status !== 200) { const t = r.text.slice(0, 300); throw new Error(/AUTHENTICATION_FAILED|Code: 516/.test(t) || r.status === 403 ? 'Datenbank: Name oder Passwort passt nicht' : /TIMEOUT_EXCEEDED/.test(t) ? 'Datenbank: Abfrage dauerte zu lange' : 'Datenbank: ' + t); }
  return JSON.parse(r.text).data;
}
async function unifi(pfad, frage) {
  const c = conf().unifi; if (!c.key) throw Object.assign(new Error('UniFi ist noch nicht verbunden.'), { fehlt: 'unifi' });
  let r; try { r = await holen(c.url + '/proxy/network/' + (pfad.startsWith('v2/') ? '' : 'api/s/default/') + pfad, { headers: { 'X-API-KEY': D.dec(c.key), Accept: 'application/json', ...(frage ? { 'Content-Type': 'application/json' } : {}) }, body: frage && JSON.stringify(frage), ms: frage ? 25000 : 10000 }); } catch (e) { throw new Error('UniFi: ' + netz(e)); }
  if (r.status === 401 || r.status === 403) throw new Error('UniFi: Schlüssel passt nicht'); if (r.status !== 200) throw new Error('UniFi: Fehler ' + r.status + (frage ? ' ' + (/"msg"\s*:\s*"([^"]{1,80})"/.exec(r.text)?.[1] || '') : ''));
  try { const j = JSON.parse(r.text); return pfad.startsWith('v2/') ? j : j.data || []; } catch { throw new Error('UniFi: Unter der Adresse antwortet kein UniFi'); }
}
async function test(art) {
  if (art === 'ch') { const [[n, t]] = await ch('SELECT count(), toUnixTimestamp(min(TimeReceived)) FROM flows'); return `Verbunden, ${Number(n).toLocaleString('de-DE')} Einträge` + (+n ? ` seit ${new Date(t * 1000).toLocaleDateString('de-DE')}` : ''); }
  return `Verbunden, ${(await unifi('stat/sta')).length} Geräte online`;
}
module.exports = { conf, offen, speichern, ch, unifi, test, beiAenderung: f => leerer.push(f) };
