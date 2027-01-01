// Offizielle Logos von Diensten und Herstellern aus der Sammlung „dashboard-icons“ (wie in Home). Der Server lädt sie und liefert sie selbst aus.
const D = require('./db');
const QUELLE = process.env.LOGO_QUELLE || 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/', TAG = 864e5;
// Bekannte Namen → Logo; die erste passende Zeile gilt. Der Hersteller aus UniFi zählt nur in der zweiten Liste.
const NAME = [
  [/\bnpm\b|nginx[\s_-]*proxy|proxy[\s_-]*manager/, 'nginx-proxy-manager'], [/home[\s_-]*assistant|\bhaos\b|\bhassio\b/, 'home-assistant'], [/proxmox[\s_-]*backup|\bpbs\b/, 'proxmox-backup-server'], [/proxmox|\bpve\d*\b/, 'proxmox'],
  [/synology|diskstation|rackstation/, 'synology-dsm'], [/jellyfin/, 'jellyfin'], [/jellyseerr/, 'jellyseerr'], [/\bseerr\b/, 'seerr'], [/immich/, 'immich'], [/vaultwarden|bitwarden/, 'vaultwarden'], [/\bevcc\b/, 'evcc'], [/pi[\s_-]?hole/, 'pi-hole'], [/adguard/, 'adguard-home'],
  [/portainer/, 'portainer'], [/docker/, 'docker'], [/dawarich/, 'dawarich'], [/paperless/, 'paperless-ngx'], [/nextcloud/, 'nextcloud'], [/teamspeak|\bts3\b/, 'teamspeak'], [/satisfactory/, 'satisfactory'], [/stirling/, 'stirling-pdf'], [/\bplex\b/, 'plex'], [/\bemby\b/, 'emby'], [/\bkodi\b/, 'kodi'],
  [/grafana/, 'grafana'], [/truenas/, 'truenas'], [/unraid/, 'unraid'], [/\bqnap\b/, 'qnap'], [/openmediavault/, 'openmediavault'], [/traefik/, 'traefik'], [/\bcaddy\b/, 'caddy'], [/opnsense/, 'opnsense'], [/pfsense/, 'pfsense'], [/zigbee2mqtt/, 'zigbee2mqtt'], [/node-?red/, 'node-red'], [/\bn8n\b/, 'n8n'], [/ollama/, 'ollama'],
  [/octoprint/, 'octoprint'], [/klipper/, 'klipper'], [/mainsail/, 'mainsail'], [/bambu/, 'bambu-lab'], [/uptime[\s_-]?kuma/, 'uptime-kuma'], [/frigate/, 'frigate'], [/\bwled\b/, 'wled'], [/tasmota/, 'tasmota'], [/esphome/, 'esphome'], [/raspberry/, 'raspberry-pi'], [/\bw(?:in)?[\s_-]?11\b|windows[\s_-]?11/, 'windows-11'], [/\bw(?:in)?[\s_-]?10\b|windows[\s_-]?10/, 'windows-10'], [/debian/, 'debian-linux'], [/ubuntu/, 'ubuntu-linux'], [/fritz[\s!.]*(?:box|repeater)/, 'fritzbox'], [/playstation|\bps[45]\b/, 'playstation'], [/\bxbox\b/, 'xbox'], [/nintendo/, 'nintendo-switch']];
const HERST = [[/synology/, 'synology-dsm'], [/shelly|allterco/, 'shelly'], [/sonos/, 'sonos'], [/qnap/, 'qnap'], [/ubiquiti/, 'ubiquiti'], [/brother/, 'brother'], [/reolink/, 'reolink'], [/raspberry/, 'raspberry-pi'], [/garmin/, 'garmin'], [/bambu/, 'bambu-lab']];
const such = (l, t) => (t && l.find(x => x[0].test(t.toLowerCase()))?.[1]) || null;
const nachName = (...n) => { for (const t of n) { const x = such(NAME, t); if (x) return 'l-' + x; } return null; }, nachHersteller = o => { const x = such(HERST, o); return x ? 'l-' + x : null; };
let liste = null, laeuft = null;
const alt = D.get('logos', null); if (alt?.l?.length) liste = alt;
async function namen() {
  if (liste && Date.now() - liste.at < 7 * TAG) return liste.l;
  laeuft ||= (async () => { try { const r = await fetch(QUELLE + 'tree.json', { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('Status ' + r.status); const l = ((await r.json()).png || []).map(x => x.replace(/\.png$/, '')).filter(x => /^[a-z0-9._-]{1,80}$/.test(x)); if (!l.length) throw new Error('leer'); liste = { l, at: Date.now() }; D.set('logos', liste); } catch (e) { if (!liste) throw new Error('Die Logo-Sammlung ist gerade nicht erreichbar.'); liste.at = Date.now() - 6 * TAG; } finally { laeuft = null; } })();
  if (!liste) await laeuft; else laeuft?.catch(() => {}); return liste.l;
}
async function suche(q) {
  const l = await namen(), t = String(q || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').slice(0, 60), w = t.split(/[^a-z0-9]+/).filter(Boolean), s = w.join('-'), erst = such(NAME, t) || such(HERST, t);
  if (!w.length) return [...new Set([...NAME, ...HERST].map(x => x[1]))].filter(x => l.includes(x)).slice(0, 48);
  const tr = l.filter(x => w.every(y => x.includes(y))).sort((a, b) => (b === s) - (a === s) || b.startsWith(s) - a.startsWith(s) || a.length - b.length || a.localeCompare(b)); return [...new Set([...(erst && l.includes(erst) ? [erst] : []), ...tr])].slice(0, 48);
}
module.exports = { namen, nachName, nachHersteller, suche, url: id => `${QUELLE}png/${id.slice(2)}.png` };
