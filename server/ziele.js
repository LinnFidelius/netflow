// Gegenstellen im Internet: eigener Name, Rechnername aus dem DNS und der Dienst hinter dem Port
const dns = require('dns').promises, D = require('./db');
D.db.exec('CREATE TABLE IF NOT EXISTS ziele (ip TEXT PRIMARY KEY, name TEXT NOT NULL)');
const DIENST = { 80: 'Web', 443: 'Web', 53: 'DNS', 853: 'DNS', 123: 'Uhrzeit', 993: 'Mail', 995: 'Mail', 465: 'Mail', 587: 'Mail', 25: 'Mail', 143: 'Mail', 22: 'SSH', 1883: 'MQTT', 8883: 'MQTT', 51820: 'WireGuard-VPN', 51821: 'WireGuard-VPN', 1194: 'OpenVPN', 500: 'IPsec-VPN', 4500: 'IPsec-VPN', 41641: 'Tailscale', 3478: 'Verbindungsaufbau', 19302: 'Verbindungsaufbau', 5228: 'Google-Dienste', 3389: 'Fernzugriff', 6281: 'Hyper Backup', 5000: 'Synology DSM', 5001: 'Synology DSM', 6690: 'Synology Drive', 873: 'rsync', 21: 'FTP', 990: 'FTP', 8096: 'Jellyfin', 8920: 'Jellyfin', 32400: 'Plex', 8123: 'Home Assistant', 8007: 'Proxmox Backup', 9987: 'TeamSpeak', 30033: 'TeamSpeak', 554: 'Kamerabild', 6881: 'BitTorrent' };
const LISTE = '(' + Object.keys(DIENST).join(',') + ')';
// Welche Seite den Dienst anbietet: bekannter Port vor niedrigem Port; rein = Dienst liegt auf dem eigenen Gerät. Port 0 = beide Seiten zufällig.
function port(gp, zp) { const k = p => p in DIENST; return zp < 1024 && k(zp) ? [zp, false] : k(gp) ? [gp, true] : k(zp) ? [zp, false] : gp && gp < zp && gp < 10000 ? [gp, true] : zp < 32768 ? [zp, false] : [0, false]; }
const SQL = `multiIf(zp < 1024 AND zp IN ${LISTE}, (zp, 0), gp IN ${LISTE}, (gp, 1), zp IN ${LISTE}, (zp, 0), gp > 0 AND gp < zp AND gp < 10000, (gp, 1), zp < 32768, (zp, 0), (toUInt16(0), 0))`;
// Zwischen zwei Geräten ohne festen Anbieter (Tailscale) ist „von außen“ keine sinnvolle Angabe
const GEGEN = [41641, 51820, 51821];
const dienst = (p, pr) => ({ s: DIENST[p] || null, ...(GEGEN.includes(p) && pr === 17 ? { gegen: true } : {}) });
const eigene = () => Object.fromEntries(D.db.prepare('SELECT ip, name FROM ziele').all().map(x => [x.ip, x.name]));
function benennen(ip, n) { n = String(n || '').trim().slice(0, 60); if (n) D.db.prepare('INSERT INTO ziele(ip,name) VALUES(?,?) ON CONFLICT(ip) DO UPDATE SET name=excluded.name').run(ip, n); else D.db.prepare('DELETE FROM ziele WHERE ip=?').run(ip); return n || null; }
const R = new dns.Resolver({ timeout: 1000, tries: 1 }), M = new Map();
// Rechnernamen nachschlagen und einen Tag merken; länger als 1,2 s wird nie gewartet, der Rest steht beim nächsten Abruf da
async function hosts(ips) {
  const n = Date.now(), los = [...new Set(ips)].map(ip => { const e = M.get(ip); if (e && n - e.at < (e.h ? 864e5 : 36e5)) return e.p; const x = { at: n, h: null }; x.p = R.reverse(ip).then(a => { x.h = a[0] || null; }, () => {}); M.set(ip, x); if (M.size > 5000) M.delete(M.keys().next().value); return x.p; });
  await Promise.race([Promise.all(los), new Promise(r => setTimeout(r, 1200))]); return Object.fromEntries(ips.map(ip => [ip, M.get(ip)?.h || null]));
}
module.exports = { port, SQL, dienst, eigene, benennen, hosts };
