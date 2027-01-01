// Gerätenamen, Netze und Live-Raten aus UniFi
const D = require('./db'), V = require('./verbindung'), L = require('./leitung'), B = require('./bilder'), LG = require('./logos');
const S = { live: null, err: null, verlauf: [], at: 0, namen: 0, gefragt: 0, lauf: null };
V.beiAenderung(() => { S.at = 0; S.namen = 0; S.err = null; S.live = null; S.verlauf = []; D.db.exec('DELETE FROM livekurve'); });
// Symbol aus Name und Hersteller raten; von Hand änderbar
function typ(c) {
  const t = [c.name, c.hostname, c.oui, c.model].join(' ').toLowerCase();
  if (/kamera|camera|cam\b|g[3-6] |doorbell|klingel/.test(t)) return 'cam';
  if (/\btv\b|fernseh|fire ?tv|chromecast|shield|apple-?tv|roku|bravia|webos|sonos|receiver|avr/.test(t)) return 'tv';
  if (/nas|synology|proxmox|pve|server|docker/.test(t)) return 'nas';
  if (/homeassistant|home assistant|hue|bridge|gateway|zentrale/.test(t)) return 'hub';
  if (/shelly|plug|steckdose|esp|tasmota|tuya|espressif|sensor|wled|wallbox|go-e|sma|wasch|trockner|drucker|printer|epson/.test(t)) return 'iot';
  if (/iphone|ipad|android|galaxy|pixel|oneplus|handy|phone|tablet|watch/.test(t)) return 'ph';
  return 'pc';
}
const ins = D.db.prepare(`INSERT INTO geraete(ip,mac,name,typ,netz,gesehen,foto,oui) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(ip) DO UPDATE SET
  eigen=CASE WHEN geraete.mac IS NOT excluded.mac AND geraete.mac IS NOT NULL THEN NULL ELSE geraete.eigen END,
  typ_eigen=CASE WHEN geraete.mac IS NOT excluded.mac AND geraete.mac IS NOT NULL THEN NULL ELSE geraete.typ_eigen END,
  bild=CASE WHEN geraete.mac IS NOT excluded.mac AND geraete.mac IS NOT NULL THEN NULL ELSE geraete.bild END, foto=excluded.foto, oui=excluded.oui,
  mac=excluded.mac, name=excluded.name, typ=excluded.typ, netz=COALESCE(excluded.netz,geraete.netz), gesehen=excluded.gesehen`);
const umzug = D.db.prepare('SELECT eigen, typ_eigen, bild FROM geraete WHERE mac=? AND ip<>? AND (eigen IS NOT NULL OR typ_eigen IS NOT NULL OR bild IS NOT NULL) ORDER BY gesehen DESC LIMIT 1');
function merke(ip, mac, name, t, netz, foto, oui) {
  if (!ip || !/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return;
  ins.run(ip, mac || null, name || null, t, netz || null, Date.now(), foto || null, oui || null);
  // Bekommt ein Gerät eine neue Adresse, zieht der selbst vergebene Name mit
  if (mac) { const a = umzug.get(mac, ip); if (a) D.db.prepare('UPDATE geraete SET eigen=COALESCE(eigen,?), typ_eigen=COALESCE(typ_eigen,?), bild=COALESCE(bild,?) WHERE ip=?').run(a.eigen, a.typ_eigen, a.bild, ip); }
}
// Durchsatz der Internetleitung: läuft immer mit, damit die Kurve beim Öffnen schon gefüllt ist
const SPANNE = 3600000;
const wan = dev => { const gw = dev.find(d => /^(ugw|udm|uxg|ucg)/.test(d.type || '')) || dev.find(d => d.wan1); return gw ? [gw.uplink, gw.wan1].find(x => x && x['rx_bytes-r'] != null) || null : null; };
// Messpunkte der letzten Stunde auch in der Datenbank, damit die Kurve einen Neustart übersteht
D.db.exec('CREATE TABLE IF NOT EXISTS livekurve (t INTEGER PRIMARY KEY, dn REAL NOT NULL, up REAL NOT NULL)');
S.verlauf = D.db.prepare('SELECT dn, up, t FROM livekurve WHERE t>? AND t<=? ORDER BY t').all(Date.now() - SPANNE, Date.now()).map(x => [x.dn, x.up, x.t]);
const merkeP = D.db.prepare('INSERT OR REPLACE INTO livekurve(t,dn,up) VALUES(?,?,?)'), altP = D.db.prepare('DELETE FROM livekurve WHERE t<?'); let altAt = 0;
function punkt(w) { if (!w) return; L.messung(w); const t = Date.now(), v = S.verlauf; if (v.length && t - v.at(-1)[2] < 1500) return; v.push([bit(w['rx_bytes-r']), bit(w['tx_bytes-r']), t]); merkeP.run(t, v.at(-1)[0], v.at(-1)[1]); if (t - altAt > 60000) { altAt = t; altP.run(t - SPANNE); } while (v.length && t - v[0][2] > SPANNE) v.shift(); }
let misst = false;
async function messen() { if (misst || !V.conf().unifi.key || Date.now() - (S.verlauf.at(-1)?.[2] || 0) < 14000) return; misst = true; try { punkt(wan(await V.unifi('stat/device'))); } catch { /* nächster Versuch folgt */ } finally { misst = false; } }
setInterval(messen, 15000).unref();
// Zwischen den vollen Abrufen nur das Gateway fragen: wenig Last, dafür alle 2 s ein neuer Wert
let gwMac = null, eilt = null;
const schnell = () => (eilt ||= (async () => { try { const w = wan(await V.unifi('stat/device/' + gwMac)); if (w) { punkt(w); if (S.live) S.live = { ...S.live, at: Date.now(), dn: bit(w['rx_bytes-r']), up: bit(w['tx_bytes-r']) }; } else gwMac = null; } catch { gwMac = null; } finally { eilt = null; } })());
// Ältere Punkte ausdünnen, damit die Stundenkurve schlank bleibt
const duenn = v => { const g = Date.now() - 360000; let z = 0; return v.filter(x => x[2] > g || x[2] - z >= 10000 ? (z = x[2], true) : false); };
const bit = x => Math.max(0, Number(x) || 0) * 8;
async function abruf() {
  try {
    const [sta, dev] = await Promise.all([V.unifi('stat/sta'), V.unifi('stat/device')]);
    const w0 = wan(dev), w = w0 || {}; gwMac = dev.find(d => /^(ugw|udm|uxg|ucg)/.test(d.type || '') && d.mac)?.mac || null; punkt(w0);
    // Aus Sicht des Geräts: was Switch oder WLAN zum Gerät senden (tx), ist dessen Download
    const g = sta.filter(c => c.ip).map(c => ({ ip: c.ip, dn: bit(c.is_wired ? c['wired-tx_bytes-r'] ?? c['tx_bytes-r'] : c['tx_bytes-r']), up: bit(c.is_wired ? c['wired-rx_bytes-r'] ?? c['rx_bytes-r'] : c['rx_bytes-r']) }));
    S.live = { at: Date.now(), dn: bit(w['rx_bytes-r']), up: bit(w['tx_bytes-r']), g }; S.err = null;
    if (Date.now() - S.namen > 60000) {
      D.db.exec('BEGIN'); try { for (const c of sta) merke(c.ip, c.mac, c.name || c.hostname || c.oui, typ(c), c.network, Math.trunc(+(c.dev_id_override || c.dev_id)) || null, c.oui); for (const d of dev) merke(d.ip, d.mac, d.name || d.model, 'hub', null, null, 'Ubiquiti'); D.db.exec('COMMIT'); } catch (e) { D.db.exec('ROLLBACK'); throw e; }
      const nz = (await V.unifi('rest/networkconf')).filter(n => n.ip_subnet && n.purpose !== 'wan'); for (const n of nz) D.db.prepare('INSERT INTO netze(name,subnetz) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET subnetz=excluded.subnetz').run(n.name, n.ip_subnet);
      S.namen = Date.now();
    }
  } catch (e) { S.err = e.message; if (S.live && Date.now() - S.live.at > 60000) S.live = null; }
  S.at = Date.now(); S.lauf = null;
}
const auffrischen = max => (Date.now() - S.at < max ? null : (S.lauf ||= abruf()));
// Zuschauer: alle 5 s frisch; ohne Zuschauer nur alle 5 min die Namen
// Ganze Kurve ohne Wartezeit: eigene Punkte, Lücken über 2,5 Minuten aus den 5-Minuten-Werten der Leitung
function kurve() { const v = duenn(S.verlauf), fehl = L.vorher(Infinity).filter(x => !v.some(y => Math.abs(y[2] - x[2]) < 150000)); return fehl.length ? [...v, ...fehl].sort((a, b) => a[2] - b[2]) : v; }
async function live(ab = 0) { S.gefragt = Date.now(); const p = auffrischen(4500); if (p && !S.live) await p; else if (!p && gwMac && Date.now() - (S.verlauf.at(-1)?.[2] || 0) > 1600) await schnell(); return { live: S.live, err: S.err, verlauf: ab ? S.verlauf.filter(x => x[2] > ab) : kurve() }; }
setInterval(() => { if (V.conf().unifi.key) auffrischen(300000); }, 30000).unref();
const zahl = ip => ip.split('.').reduce((a, b) => a * 256 + +b, 0);
function netzVon(ip) { const n = zahl(ip); let best = null, bb = -1; for (const z of D.db.prepare('SELECT * FROM netze').all()) { const [a, b] = z.subnetz.split('/'), k = 2 ** (32 - b); if (Math.floor(n / k) === Math.floor(zahl(a) / k) && +b > bb) { best = z.name; bb = +b; } } return best; }
// Bild von selbst: Logo des Dienstes nach dem Namen, sonst das UniFi-Foto, sonst das Logo des Herstellers; w = was von Hand gewählt wurde
function geraete() {
  const m = {}, leer = B.fehlt(), da = x => (x && !leer.has(x) ? x : null);
  for (const g of D.db.prepare('SELECT * FROM geraete').all()) {
    const f = da(g.foto && 'u' + g.foto), l = da(LG.nachName(g.eigen, g.name)) || da(LG.nachHersteller(g.oui)), w = g.bild || null, b = w === 'sym' ? null : w === 'foto' ? f : w ? da(w) : da(LG.nachName(g.eigen, g.name)) || f || l; if (b) B.nutzt.add(b);
    m[g.ip] = { b, f, l, w, n: g.eigen || g.name || g.ip, t: g.typ_eigen || g.typ || 'pc', z: g.netz || netzVon(g.ip) || 'Unbekannt', o: g.name || '', e: !!g.eigen };
  }
  return m;
}
module.exports = { kurve, live, geraete, netzVon, auffrischen, typen: ['pc', 'ph', 'tv', 'nas', 'hub', 'cam', 'iot'] };
