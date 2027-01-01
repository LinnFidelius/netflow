// Netflow – Server (Node 22, ohne Abhängigkeiten)
const http = require('http'), fs = require('fs'), path = require('path');
const D = require('./db'), A = require('./auth'), V = require('./verbindung'), U = require('./unifi'), K = require('./verkehr'), B = require('./bilder');
const VERSION = fs.readFileSync(path.join(__dirname, '..', 'VERSION'), 'utf8').trim();
const PORT = +process.env.PORT || 8087, PUB = path.join(__dirname, '..', 'public'), ICONS = path.join(D.DATA, 'appicon');
const pad = n => String(n).padStart(2, '0');
const heute = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
// Antworten ab 1 KB komprimieren (2.71: Start und Updates bei schwachem Netz); die Oberfläche je Datei und Stand nur einmal
const GZ = new Map(), gzOk = res => /\bgzip\b/.test(String(res.req?.headers['accept-encoding'] || ''));
const gzFile = (key, buf) => { let z = GZ.get(key); if (!z) { z = require('node:zlib').gzipSync(buf, { level: 9 }); GZ.set(key, z); } return z; };
const GZ_EXT = ['.html', '.js', '.css', '.webmanifest', '.svg', '.json'];
function send(res, code, obj, headers) {
  let b = JSON.stringify(obj); const h = Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {});
  if (code === 200 && b.length > 1024 && gzOk(res)) { b = require('node:zlib').gzipSync(b, { level: 5 }); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; }
  res.writeHead(code, h); res.end(b);
}
function body(req) {
  return new Promise((ok, no) => { let b = []; let n = 0; req.on('data', c => { n += c.length; if (n > 24e6) { no(new Error('zu groß')); req.destroy(); } else b.push(c); }); req.on('end', () => { try { ok(b.length ? JSON.parse(Buffer.concat(b).toString('utf8')) : {}); } catch (e) { no(new Error('Ungültige Daten')); } }); });
}

// ---------- Sicherung (nur Konto, Namen, Einstellungen; der Verkehr liegt auf der NAS) ----------
function backup() {
  try {
    const dir = path.join(D.DATA, 'backup'); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, `netflow-${heute()}.sqlite`);
    if (!fs.existsSync(f)) { fs.rmSync(f + '.tmp', { force: true }); D.db.exec(`VACUUM INTO '${(f + '.tmp').replace(/'/g, "''")}'`); fs.renameSync(f + '.tmp', f); }
    const l = fs.readdirSync(dir).filter(x => x.endsWith('.sqlite')).sort(); while (l.length > 14) fs.unlinkSync(path.join(dir, l.shift()));
    D.set('backup_last', new Date().toISOString()); D.set('backup_error', null);
  } catch (e) { console.error('Sicherung fehlgeschlagen:', e.message); D.set('backup_error', e.message); }
}
let bkTag = ''; setInterval(() => { const d = new Date(), t = heute(); if (d.getHours() === 0 && d.getMinutes() >= 30 && bkTag !== t) { bkTag = t; backup(); } }, 60000);

// ---------- Statische Dateien ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon' };
function statisch(req, res, p) {
  if (p === '/') p = '/index.html';
  if (p.startsWith('/icons/')) {
    const own = path.join(ICONS, path.basename(p));
    if (fs.existsSync(own)) { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' }); return fs.createReadStream(own).pipe(res); }
  }
  const f = path.normalize(path.join(PUB, p));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    // Unbekannte Pfade -> App (Hash-Navigation)
    if (!path.extname(p)) return statisch(req, res, '/index.html');
    res.writeHead(404); return res.end('Nicht gefunden');
  }
  const ext = path.extname(f);
  const h = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'X-Robots-Tag': 'noindex, nofollow' };
  h['Cache-Control'] = (ext === '.html' || p === '/sw.js') ? 'no-cache' : 'no-cache';
  if (p === '/index.html' || p === '/sw.js') {
    let txt = fs.readFileSync(f, 'utf8').replace(/__VERSION__/g, VERSION);
    res.writeHead(200, h); return res.end(txt);
  }
  if (GZ_EXT.includes(ext) && gzOk(res)) { const st = fs.statSync(f), z = gzFile(f + st.size + st.mtimeMs, fs.readFileSync(f)); res.writeHead(200, { ...h, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }); return res.end(z); }
  res.writeHead(200, h); fs.createReadStream(f).pipe(res);
}

// ---------- API ----------
const PR = require('./protokoll'), NM = require('./namen');
const ipOk = x => (/^\d{1,3}(\.\d{1,3}){3}$/.test(x || '') ? x : undefined);
async function api(req, res, p, q) {
  const m = req.method;
  if (p === '/api/health') return send(res, 200, { ok: true, app: 'netflow', version: VERSION });
  if (p === '/api/login' && m === 'POST') { const b = await body(req), r = A.login(req, res, b.name, b.password); return send(res, r.status || 200, r); }
  const user = A.sessionUser(req);
  if (p === '/api/me') return send(res, 200, { user: user ? { name: user.name } : null, version: VERSION, hatKonto: !!D.db.prepare('SELECT 1 FROM users WHERE pw IS NOT NULL').get() });
  if (!user) return send(res, 401, { error: 'Bitte anmelden.' });
  // Änderungen nur aus der App selbst (fremde Seiten können kein JSON mit Anmeldung schicken)
  if (m !== 'GET' && m !== 'DELETE' && !/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Ungültige Anfrage.' });
  if (p === '/api/logout' && m === 'POST') { A.logout(req, res); return send(res, 200, { ok: true }); }
  if (p === '/api/password' && m === 'POST') { const b = await body(req), r = A.changePw(user, b.old, b.neu); return send(res, r.error ? 400 : 200, r); }
  if (p === '/api/sessions' && m === 'GET') return send(res, 200, D.db.prepare('SELECT id, last_seen, ua FROM sessions WHERE user_id=? ORDER BY last_seen DESC').all(user.id).map(s => ({ ...s, aktuell: s.id === user.sid })));
  let mm; if ((mm = /^\/api\/sessions\/(\d+)$/.exec(p)) && m === 'DELETE') { D.db.prepare('DELETE FROM sessions WHERE id=? AND user_id=?').run(+mm[1], user.id); return send(res, 200, { ok: true }); }
  if (p === '/api/verbindung' && m === 'GET') return send(res, 200, { ...V.offen(), leitung: require('./leitung').stand(), domains: NM.stand(), backup: D.get('backup_last', null), backup_err: D.get('backup_error', null) });
  if ((mm = /^\/api\/verbindung\/(ch|unifi|dns)$/.exec(p)) && m === 'PUT') { try { V.speichern(mm[1], await body(req)); return send(res, 200, { ok: true, text: await V.test(mm[1]) }); } catch (e) { return send(res, 200, { ok: false, text: e.message }); } }
  if (p === '/api/logos' && m === 'GET') { try { return send(res, 200, await require('./logos').suche(q.get('q'))); } catch (e) { return send(res, 424, { error: e.message }); } }
  if ((mm = /^\/api\/bild\/(u\d{1,9}|e[0-9a-f]{16}|l-[a-z0-9._-]{1,80})$/.exec(p)) && m === 'GET') { const b = await B.hole(mm[1]); if (!b) return send(res, 404, { error: 'Kein Bild vorhanden.' }); res.writeHead(200, { 'Content-Type': b.typ, 'Content-Length': b.daten.length, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' }); return res.end(Buffer.from(b.daten)); }
  // Bilder zu Anbietern, Domains und Ländern; nicht ewig merken, damit spätere bessere Bilder ankommen
  if ((mm = /^\/api\/marke\/([adf])$/.exec(p)) && m === 'GET') {
    const n = (q.get('n') || '').slice(0, 120), t = mm[1]; if (t === 'f' ? !/^[a-z]{2}$/.test(n) : t === 'd' ? !/^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/.test(n) : !n) return send(res, 400, { error: 'Ungültige Anfrage.' });
    const b = await B.zu(t, n, (q.get('a') || '').slice(0, 120)), c = b ? 'private, max-age=604800' : 'private, max-age=3600'; if (!b) { res.writeHead(404, { 'Cache-Control': c }); return res.end(); }
    res.writeHead(200, { 'Content-Type': b.typ, 'Content-Length': b.daten.length, 'Cache-Control': c, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }); return res.end(Buffer.from(b.daten));
  }
  if ((mm = /^\/api\/geraet\/([\d.]+)$/.exec(p)) && m === 'PUT' && ipOk(mm[1])) {
    const b = await body(req), n = String(b.name || '').trim().slice(0, 60) || null, t = U.typen.includes(b.typ) ? b.typ : null; let bild = ['foto', 'sym'].includes(b.bild) || /^(e[0-9a-f]{16}|l-[a-z0-9._-]{1,80})$/.test(b.bild || '') ? b.bild : null;
    if (b.daten) try { bild = B.eigenes(b.daten); } catch (e) { return send(res, 400, { error: e.message }); }
    D.db.prepare('INSERT INTO geraete(ip,eigen,typ_eigen,bild) VALUES(?,?,?,?) ON CONFLICT(ip) DO UPDATE SET eigen=excluded.eigen, typ_eigen=excluded.typ_eigen, bild=excluded.bild').run(mm[1], n, t, bild); B.aufraeumen(); return send(res, 200, { ok: true, geraete: U.geraete() });
  }
  if ((mm = /^\/api\/ziel\/([\d.]+)$/.exec(p)) && m === 'PUT' && ipOk(mm[1])) { const ZL = require('./ziele'); ZL.benennen(mm[1], (await body(req)).name); return send(res, 200, { ok: true, ziele: ZL.eigene() }); }
  if (p === '/api/protokoll' && m === 'POST') { try { return send(res, 200, PR.einlesen((await body(req)).text)); } catch (e) { if (!e.klar) console.error(e); return send(res, 400, { error: e.klar ? e.message : 'Das Protokoll ließ sich nicht einlesen: ' + e.message }); } }
  const Z = { r: Math.max(0, Math.min(4, Math.trunc(+q.get('r')) || 0)) }; if (Z.r === 4) { Z.von = Math.trunc(+q.get('von')); Z.bis = Math.trunc(+q.get('bis')); if (!(Z.von > 0 && Z.bis > Z.von && Z.bis < 4e9 && Z.von < Date.now() / 1000)) return send(res, 400, { error: 'Der Zeitraum ist ungültig.' }); }
  const f = { ip: ipOk(q.get('ip')), as: q.get('as') ? +q.get('as') || 0 : undefined, land: /^[A-Z]{2}$/.test(q.get('land') || '') ? q.get('land') : undefined, z: ipOk(q.get('z')) };
  try {
    if (p === '/api/daten') { const w = await K.wuerfel(Z), G = U.geraete(); for (const x of w.rows) G[x[0]] ||= { n: x[0], t: 'pc', z: U.netzVon(x[0]) || 'Unbekannt', o: '' }; return send(res, 200, { r: Z.r, ...w, geraete: G, ziele: require('./ziele').eigene() }); }
    if (p === '/api/groesste') return send(res, 200, (await K.groesste(Z, f, q.get('s'), q.get('nach') ? 1800 : 0)).map(PR.dazu));
    if (p === '/api/domains') return send(res, 200, { an: NM.stand().server.length > 0, ...await K.domains(Z, f) });
    if (p === '/api/adresse' && f.ip && f.z) return send(res, 200, PR.adresse(f.ip, f.z, Math.trunc(+q.get('t0')) || 0, Math.trunc(+q.get('t')) || 0));
    if (p === '/api/meldungen') { const z = q.has('r') ? K.zeitraum(Z) : {}; return send(res, 200, { stand: PR.stand(), rows: PR.liste({ ip: f.ip, art: q.get('art'), q: q.get('q'), ...z, max: Math.min(200, +q.get('max') || 60) }) }); }
    if (p === '/api/reihe') return send(res, 200, await (q.get('k') ? K.kurve(Z, f) : K.reihe(Z, f)));
    if (p === '/api/aktivitaet') return send(res, 200, await K.aktivitaet(Z));
    if (p === '/api/kurve') return send(res, 200, U.kurve());
    if (p === '/api/live') { const l = await U.live(+q.get('ab') || 0); let z = {}; try { z = await K.zuletzt(); } catch {} return send(res, 200, { ...l, ziel: z }); }
    if (p === '/api/verbindungen') { const l = k => (q.get(k) || '').split('|').filter(Boolean).slice(0, 20); return send(res, 200, await K.verbindungen({ q: q.get('q') || '', ...f, netze: l('netze'), ohne: l('ohne'), vor: +q.get('vor') || undefined, max: Math.min(200, +q.get('max') || 60) })); }
    if (p === '/api/speicher') return send(res, 200, await K.speicherInfo());
  } catch (e) { return send(res, 424, { error: e.message, fehlt: e.fehlt }); }
  if (p === '/api/appicon' && m === 'POST') { const b = await body(req); fs.mkdirSync(ICONS, { recursive: true }); for (const n of ['icon-512.png', 'icon-192.png', 'icon-maskable-512.png', 'apple-180.png', 'favicon-32.png']) { const d = /^data:image\/png;base64,(.+)$/.exec(b.icons?.[n] || ''); if (d) fs.writeFileSync(path.join(ICONS, n), Buffer.from(d[1], 'base64')); } return send(res, 200, { ok: true }); }
  if (p === '/api/appicon' && m === 'DELETE') { fs.rmSync(ICONS, { recursive: true, force: true }); return send(res, 200, { ok: true }); }
  return send(res, 404, { error: 'Unbekannte Anfrage.' });
}
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname.startsWith('/api/')) return await api(req, res, u.pathname, u.searchParams);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    statisch(req, res, decodeURIComponent(u.pathname));
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: 'Serverfehler: ' + e.message });
  }
});
server.listen(PORT, () => console.log(`Netflow ${VERSION} auf Port ${PORT}`));
