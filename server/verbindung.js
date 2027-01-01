// Zugangsdaten und Abrufe zu ClickHouse (NAS) und UniFi (Gateway). Test und Nutzung gehen denselben Weg.
const http = require('http'), https = require('https');
const D = require('./db');
const STD = { ch: { url: 'http://192.168.10.223:8123', user: 'netflow' }, unifi: { url: 'https://192.168.10.1' }, dns: { url: 'http://192.168.10.223:3000', url2: 'http://192.168.10.254:3000', user: '' } };
const conf = () => { const c = D.get('verbindung', {}); return { ch: { ...STD.ch, ...c.ch }, unifi: { ...STD.unifi, ...c.unifi }, dns: (d => ({ ...d, urls: [...new Set([d.url, d.url2].filter(Boolean))] }))({ ...STD.dns, ...c.dns }) }; };
const offen = () => { const c = conf(); return { ch: { url: c.ch.url, user: c.ch.user, key: !!c.ch.key }, unifi: { url: c.unifi.url, key: !!c.unifi.key }, dns: { url: c.dns.url, url2: c.dns.url2, user: c.dns.user, key: !!c.dns.key } }; };
function speichern(art, b) {
  if (!STD[art]) throw new Error('Unbekannte Verbindung.');
  const c = D.get('verbindung', {}), n = { ...STD[art], ...c[art] };
  for (const k of ['url', 'url2']) if (b[k] !== undefined && k in STD[art]) { let u = String(b[k]).trim().replace(/\/+$/, ''); if (!u && k === 'url2') { n[k] = ''; continue; } if (u && !/^https?:\/\//i.test(u)) u = (art === 'unifi' ? 'https://' : 'http://') + u; try { new URL(u); } catch { throw new Error(k === 'url2' ? 'Die zweite Adresse ist ungültig.' : 'Die Adresse ist ungültig.'); } n[k] = u; }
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
// AdGuard Home: nur lesend genutzt (Anfragenprotokoll und Zustand)
async function adguard(url, pfad) {
  const c = conf().dns; let r; try { r = await holen(`${url}/control/${pfad}`, { headers: { Authorization: 'Basic ' + Buffer.from(c.user + ':' + D.dec(c.key)).toString('base64'), Accept: 'application/json' }, ms: 20000 }); } catch (e) { throw new Error(netz(e)); }
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error('Name oder Passwort passt nicht'), { halt: true }); if (r.status === 429) throw Object.assign(new Error('zu viele falsche Anmeldungen, bitte 15 Minuten warten'), { halt: true }); if (r.status !== 200) throw new Error('Fehler ' + r.status);
  try { return JSON.parse(r.text); } catch { throw new Error('dort antwortet kein AdGuard Home'); }
}
async function test(art) {
  if (art === 'dns') {
    const c = conf().dns; if (!c.key || !c.user) throw new Error('Bitte Name und Passwort eintragen.'); if (!c.urls.length) throw new Error('Bitte eine Adresse eintragen.');
    const l = await Promise.all(c.urls.map(async u => { const h = new URL(u).host; try { const s = await adguard(u, 'status'), q = await adguard(u, 'querylog/config'); return { h, v: s.version, f: !s.version ? 'dort antwortet kein AdGuard Home' : q.enabled === false ? 'das Anfragenprotokoll ist ausgeschaltet' : q.anonymize_client_ip ? 'Client-IP-Adressen werden anonymisiert, bitte ausschalten' : null }; } catch (e) { return { h, f: e.message }; } }));
    const x = l.filter(s => s.f); if (x.length) throw new Error(l.map(s => `${s.h}: ${s.f || 'verbunden'}`).join('\n')); return l.map(s => `${s.h}: verbunden, AdGuard Home ${s.v}`).join('\n');
  }
  if (art === 'ch') { const [[n, t]] = await ch('SELECT count(), toUnixTimestamp(min(TimeReceived)) FROM flows'); return `Verbunden, ${Number(n).toLocaleString('de-DE')} Einträge` + (+n ? ` seit ${new Date(t * 1000).toLocaleDateString('de-DE')}` : ''); }
  return `Verbunden, ${(await unifi('stat/sta')).length} Geräte online`;
}
module.exports = { conf, offen, speichern, ch, unifi, adguard, test, beiAenderung: f => leerer.push(f) };
