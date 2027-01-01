// Bilder für Anbieter, Domains und Länder. Reihenfolge: bekannte Marke, Logo-Sammlung, Symbol der Webseite selbst, bei Domains zuletzt der Anbieter.
// Der Server lädt alles selbst und hebt es auf. Das Symbol einer Webseite kommt direkt von ihr, kein fremder Dienst erfährt, welche Domains hier vorkommen.
const dns = require('dns').promises, LG = require('./logos');
const CDN = process.env.MARKEN_QUELLE || 'https://cdn.jsdelivr.net/npm/', WEB = process.env.WEB_QUELLE || '';
// l-… = Logo-Sammlung, s-… = einfarbiges Markenzeichen, w-… = Symbol dieser Webseite
const FARBE = { oneplus: 'F5010C', oppo: '046A38', samsung: '1428A0', fastly: 'FF282D', digitalocean: '0080FF', alibabacloud: 'FF6A00', valve: 'F74843', deutschetelekom: 'E20074', lumen: '0075C9', epson: '003399' };
const ANB = [[/google cloud/, 'l-google-cloud'], [/youtube/, 'l-youtube'], [/google/, 'l-google'], [/anthropic/, 'l-anthropic'], [/openai/, 'l-openai'], [/akamai|linode/, 'l-akamai'], [/amazon|\baws\b/, 'l-amazon'], [/azure/, 'l-microsoft-azure'], [/microsoft/, 'l-microsoft'], [/\bmeta\b|facebook/, 'l-meta'], [/telekom|t-mobile/, 's-deutschetelekom'], [/vodafone/, 'l-vodafone'], [/manitu/, 'w-manitu.de'], [/cloudflare/, 'l-cloudflare'], [/fastly/, 's-fastly'], [/hetzner/, 'l-hetzner'], [/valve|steam/, 'l-steam'], [/\bovh/, 'l-ovh'], [/netcup/, 'w-netcup.de'], [/1&1|\b1und1\b|ionos/, 'l-ionos'], [/strato/, 'l-strato'], [/contabo/, 'l-contabo'], [/digital ?ocean/, 's-digitalocean'], [/alibaba|aliyun/, 's-alibabacloud'], [/tencent/, 'w-tencent.com'], [/oracle/, 'l-oracle'], [/apple/, 'l-apple'], [/netflix/, 'l-netflix'], [/spotify/, 'l-spotify'], [/github/, 'l-github'], [/synology/, 'l-synology-dsm'], [/ubiquiti/, 'l-ubiquiti'], [/twitter|\bx corp/, 'l-x'], [/telegram/, 'l-telegram'], [/discord/, 'l-discord'], [/bunny/, 'l-bunny'], [/leaseweb/, 'w-leaseweb.com'], [/lumen|level ?3/, 'w-lumen.com'], [/cogent/, 'w-cogentco.com'], [/telef[oó]nica|\bo2\b/, 'w-o2online.de'], [/samsung/, 's-samsung'], [/oppo|heytap/, 's-oppo']];
// Technische Domains ohne eigene Webseite gehören zu einer Marke
const DOM = [[/^(claude\.(ai|com)|claudeusercontent\.com)$/, 'l-claude-ai'], [/^anthropic\.com$/, 'l-anthropic'], [/^(openai\.com|chatgpt\.com|oaistatic\.com|oaiusercontent\.com)$/, 'l-openai'], [/^(youtube(-nocookie)?\.com|ytimg\.com|googlevideo\.com|ggpht\.com|youtu\.be)$/, 'l-youtube'], [/^(google(\.[a-z.]+)|gstatic\.com|googleapis\.com|googleusercontent\.com|google-analytics\.com|googletagmanager\.com|googlesyndication\.com|googleadservices\.com|doubleclick\.net|gvt\d\.com|1e100\.net|app-measurement\.com|crashlytics\.com|android\.com|withgoogle\.com|goog)$/, 'l-google'], [/^(allawn\w*\.com|oneplus\.\w+|oneplusbbs\.com)$/, 's-oneplus'], [/^(heytap\w*\.com|oppo\w*\.com|coloros\.com)$/, 's-oppo'], [/^(spotify(cdn)?\.(com|net)|scdn\.co|spotifycdn\.com)$/, 'l-spotify'], [/^(instagram\.com|cdninstagram\.com)$/, 'l-instagram'], [/^(whatsapp\.(net|com)|wa\.me)$/, 'l-whatsapp'], [/^(facebook\.(com|net)|fbcdn\.net|fbsbx\.com|fb\.com)$/, 'l-facebook'], [/^(meta\.com|oculus\w*\.com)$/, 'l-meta'],
  [/^(microsoft(online)?(-\w+)?\.(com|us)|windows(update)?\.(com|net)|msftconnecttest\.com|msftncsi\.com|msedge\.net|msn\.com|live\.(com|net)|office(365)?\.(com|net)|office\.net|skype\.com|azureedge\.net|bing\.(com|net)|microsoft)$/, 'l-microsoft'], [/^(azure\.(com|net)|trafficmanager\.net|azurewebsites\.net|azurefd\.net)$/, 'l-microsoft-azure'], [/^(amazonaws\.com|cloudfront\.net|awsstatic\.com|aws\.dev)$/, 'l-amazon-web-services'], [/^(amazon(\.[a-z.]+|video\.com|-adsystem\.com|alexa\.com)|media-amazon\.com|ssl-images-amazon\.com|a2z\.com|amazontrust\.com|aiv-cdn\.net|aiv-delivery\.net)$/, 'l-amazon'], [/^(apple\.com|icloud(-content)?\.com|mzstatic\.com|cdn-apple\.com|aaplimg\.com|apple-dns\.net)$/, 'l-apple'], [/^(netflix\.(com|net)|nflx\w+\.(com|net))$/, 'l-netflix'], [/^(steam\w*\.(com|net)|valvesoftware\.com)$/, 'l-steam'], [/^(github(usercontent|assets)?\.(com|io)|ghcr\.io)$/, 'l-github'], [/^(akamai\w*\.(net|com)|edgekey\.net|edgesuite\.net)$/, 'l-akamai'], [/^(cloudflare\w*(-\w+)?\.(com|net)|one\.one)$/, 'l-cloudflare'], [/^(ui\.com|ubnt\.com|unifi-ai\.com)$/, 'l-ubiquiti'], [/^(synology\.(com|me)|quickconnect\.to)$/, 'l-synology-dsm'], [/^(discord(app)?\.(com|net|gg)|discord\.media)$/, 'l-discord'], [/^(telegram\.org|t\.me)$/, 'l-telegram'], [/^shelly\.cloud$/, 'l-shelly'], [/^(samsung\w*\.(com|net)|smartthings\.com)$/, 's-samsung'], [/^docker\.(io|com)$/, 'l-docker'], [/^(twitter\.com|x\.com|twimg\.com)$/, 'l-x'], [/^(home-assistant\.io|nabucasa\.com)$/, 'l-home-assistant'], [/^tiktok\w*\.com$/, 'l-tiktok'], [/^(paypal\w*\.com)$/, 'l-paypal'], [/^(fastly(lb)?\.net)$/, 's-fastly']];
const in_ = (l, t) => l.find(x => x[0].test(t))?.[1];
// Kennungen in der Reihenfolge, in der sie versucht werden
async function anbieter(n) {
  const t = String(n || '').toLowerCase().trim(), x = in_(ANB, t); if (x) return [x]; if (!t || /^as\d+$/.test(t)) return [];
  const s = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b(online|hosting|cloud|networks?|deutschland|germany|europe|emea|services?)\b/g, ' ').split(/[^a-z0-9]+/).filter(Boolean).join('-');
  try { if (s.length > 2 && (await LG.namen()).includes(s)) return ['l-' + s]; } catch { /* Sammlung gerade nicht erreichbar */ } return [];
}
async function domain(h, n) { const x = in_(DOM, h); return [x || 'w-' + h, ...(await anbieter(n))]; }
function url(id) { const k = id.slice(2); return id[0] === 'f' ? `${CDN}flag-icons@7/flags/1x1/${k}.svg` : `${CDN}simple-icons@15/icons/${k}.svg`; }
const faerben = (id, t) => (id[0] === 's' ? t.replace('<svg ', `<svg fill="#${FARBE[id.slice(2)] || '16181d'}" `) : t);

// ---------- Symbol einer Webseite ----------
const PRIV = /^(0|10|127|169\.254|192\.168|192\.0\.0|198\.1[89]|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|172\.(1[6-9]|2\d|3[01])|22[4-9]|2[3-5]\d)\./;
// Nur öffentliche Adressen: Eine Domain darf die App nicht auf Geräte im Heimnetz lenken. Gesperrte Domains beantwortet AdGuard mit 0.0.0.0, auch die entfallen.
async function oeffentlich(h) { if (!/^[a-z0-9.-]+\.[a-z][a-z0-9-]+$/i.test(h)) return false; const a = await dns.lookup(h, { all: true }); return a.length > 0 && a.every(x => x.family === 4 ? !PRIV.test(x.address) : /^[23]/.test(x.address)); }
async function holen(u, max) {
  for (let i = 0; i < 4; i++) {
    const x = new URL(u); if (!WEB) { if (x.protocol !== 'https:' || x.port || !(await oeffentlich(x.hostname))) return null; }
    const r = await fetch(WEB ? WEB + x.hostname + x.pathname : x, { redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Netflow', Accept: 'text/html,image/*' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { r.body?.cancel(); u = new URL(r.headers.get('location'), x).href.replace(/^http:/, 'https:'); continue; }
    if (!r.ok) { r.body?.cancel(); return null; }
    const t = []; let n = 0; for await (const c of r.body) { t.push(c); n += c.length; if (n > max) break; } return { u: x.href, b: Buffer.concat(t), voll: n <= max };
  }
  return null;
}
// Aus dem Kopf der Seite das Symbol wählen, das einer Kachel am nächsten kommt, sonst /favicon.ico
function symbole(html, basis) {
  const l = []; for (const m of html.matchAll(/<link\b[^>]*>/gi)) { const a = k => new RegExp(`\\b${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(m[0])?.slice(1).find(x => x !== undefined), rel = (a('rel') || '').toLowerCase(), href = a('href'); if (!/icon/.test(rel) || /mask/.test(rel) || !href || /^data:/.test(href) || /\.svg(\?|$)/i.test(href)) continue; const g = parseInt(a('sizes')) || (/apple/.test(rel) ? 180 : 16); try { l.push([new URL(href.replace(/&amp;/g, '&'), basis).href, g]); } catch { /* unbrauchbare Adresse */ } }
  const w = g => (g >= 64 && g <= 256 ? 1000 - g : g < 64 ? g : 100); return [...new Set(l.sort((a, b) => w(b[1]) - w(a[1])).map(x => x[0]))].slice(0, 3);
}
async function webseite(h, art) {
  for (const s of [h, 'www.' + h]) {
    let r = null; try { r = await holen(`https://${s}/`, 6e5); } catch { /* nicht erreichbar */ }
    const l = r ? symbole(r.b.toString('latin1'), r.u) : []; for (const u of [...l, `https://${s}/favicon.ico`]) { try { const x = await holen(u, 1e6), t = x?.voll && art(x.b); if (t) return { typ: t, daten: x.b }; } catch { /* nächstes */ } }
  }
  return null;
}
// Höchstens sechs Webseiten zugleich
let frei = 6; const warte = []; async function nacheinander(f) { if (!frei) await new Promise(r => warte.push(r)); else frei--; try { return await f(); } finally { const w = warte.shift(); if (w) w(); else frei++; } }
module.exports = { anbieter, domain, url, faerben, webseite: (h, art) => nacheinander(() => webseite(h, art)) };
