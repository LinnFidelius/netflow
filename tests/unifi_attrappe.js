// Ersatz für das UniFi-Gateway in den Ablauftests
const AGT = Date.now();
require('http').createServer((q, r) => {
  const j = d => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ meta: { rc: 'ok' }, data: d })); };
  const bi = /^\/bild\/(\d+)_257x257\.png$/.exec(q.url); if (bi) { if (bi[1] !== '4711') { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': 'image/png' }); return r.end(require('fs').readFileSync(__dirname + '/../public/icons/icon-192.png')); }
  if (q.url === '/logos/tree.json') return r.end(JSON.stringify({ png: ['nginx-proxy-manager.png', 'nginx.png', 'synology.png', 'synology-dsm.png', 'home-assistant.png', 'jellyfin.png', 'google.png', 'netflix.png', 'amazon.png', 'steam.png'] }));
  if (q.url.startsWith('/logos/png/')) return r.end(require('fs').readFileSync(__dirname + '/../public/icons/favicon-32.png'));
  // Flaggen, Markenzeichen und Webseiten: eine Seite nennt ihr Symbol, alle übrigen haben keins
  if (/^\/marken\/.*(flags\/1x1\/(de|us|nl)|icons\/deutschetelekom)\.svg$/.test(q.url)) return r.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 0h9v9H0z"/></svg>');
  if (q.url === '/web/spieleladen.co.uk/') return r.end('<head><link rel="icon" href="/klein.ico"><link rel="apple-touch-icon" href="/gross.png"></head>'); if (q.url === '/web/spieleladen.co.uk/gross.png') return r.end(require('fs').readFileSync(__dirname + '/../public/icons/icon-192.png'));
  // AdGuard Home: 1.200 alte Abfragen, damit geblättert werden muss; danach die Namen zu den festen Adressen der Testdaten
  if (q.url.startsWith('/control/')) {
    if (q.headers.authorization !== 'Basic ' + Buffer.from('leser:dnspasswort').toString('base64')) { r.writeHead(401); return r.end(); }
    if (q.url === '/control/status') return r.end('{"version":"v1.0.3","running":true}'); if (q.url === '/control/querylog/config') return r.end('{"enabled":true,"anonymize_client_ip":false}');
    const e = (min, client, name, ...ips) => ({ time: new Date(AGT - min * 6e4).toISOString(), client, question: { name, type: 'A', class: 'IN' }, answer: [{ type: 'CNAME', value: 'x.example.' }, ...ips.map(value => ({ type: 'A', value }))], reason: 'NotFilteredNotFound' });
    const l = [e(1, '192.168.10.41', 'werbung.example', '0.0.0.0'), e(2, '192.168.10.20', 'intern.example', '192.168.10.5'), e(3, '192.168.10.41', 'anderes.example', '35.1.1.1'), e(5, '192.168.10.20', 'www.cdn.spieleladen.co.uk', '35.1.1.1'), e(90, '192.168.10.20', 'bilder.spieleladen.co.uk', '35.1.1.1'), ...Array.from({ length: 1200 }, (_, i) => e(100 + i, '192.168.10.48', `alt${i}.example`, `34.0.${i >> 8}.${i & 255}`)), e(1400, '192.168.10.41', 'tunnel.example', '100.90.7.7')];
    const u = new URL(q.url, 'http://x'), vor = u.searchParams.get('older_than'), a = l.filter(x => !vor || x.time < vor).slice(0, +u.searchParams.get('limit')); return r.end(JSON.stringify({ data: a, oldest: a.at(-1)?.time || '' }));
  }
  if (q.headers['x-api-key'] !== 'testschluessel') { r.writeHead(401); return r.end('{}'); }
  const z = b => Math.round(b * (0.7 + Math.random() * 0.6)), k = (ip, name, network, is_wired, d, u, i) => ({ ip, mac: '02:00:00:00:00:' + String(i).padStart(2, '0'), name, network, is_wired, dev_id: { 2: 4711, 3: 99 }[i], ...(is_wired ? { 'wired-tx_bytes-r': z(d), 'wired-rx_bytes-r': z(u) } : { 'tx_bytes-r': z(d), 'rx_bytes-r': z(u) }) });
  // Wie UniFi Network 11: der klassische Bericht ist leer, der Verlauf steht in der Übersicht (Raten in Byte/s, mit BITS in Bit/s)
  if (/stat\/report\//.test(q.url)) { q.resume(); return j([]); }
  const ue = /v2\/api\/site\/default\/aggregated-dashboard\?historySeconds=(\d+)/.exec(q.url);
  if (ue) { if (process.env.OHNE_BERICHT) { r.writeHead(404); return r.end('{}'); } const s = +ue[1] > 86400 ? 3600 : 300, e = Math.floor(Date.now() / 1000 / s) * s, k = process.env.BITS ? 8 : 1, h = []; for (let t = e - +ue[1]; t <= e; t += s) h.push({ timestamp: t * 1000, avg_rx_rate_bps: 1e6 * k, avg_tx_rate_bps: 2e5 * k }); return r.end(JSON.stringify({ wan_activity: { total_activity: { history: h } } })); }
  if (q.url.endsWith('stat/sta')) return j([k('192.168.10.20', 'Spiele-PC', 'Heimnetz', true, 1e7, 1e5, 1), k('192.168.20.27', 'Fernseher Wohnzimmer', 'IoT', true, 2e6, 4e4, 2), k('192.168.10.223', 'Datenspeicher Synology', 'Heimnetz', true, 3e5, 1.8e6, 3), k('192.168.10.41', 'Android Handy', 'Heimnetz', false, 2e5, 5e4, 4), k('192.168.10.48', 'iPhone', 'Heimnetz', false, 100, 40, 5), k('192.168.20.76', 'Kamera Garten', 'IoT', false, 4e3, 9e4, 6), k('192.168.30.8', 'Tablet', 'Gastnetz', false, 0, 0, 7)]);
  if (/stat\/device(\/02:00:00:00:00:99)?$/.test(q.url)) return j([{ type: 'udm', ip: '192.168.10.1', mac: '02:00:00:00:00:99', name: 'Gateway', uplink: { 'rx_bytes-r': z(1.25e7), 'tx_bytes-r': z(1.9e6) } }]);
  if (q.url.endsWith('rest/networkconf')) return j([['Heimnetz', '192.168.10.1/24'], ['IoT', '192.168.20.1/24'], ['Gastnetz', '192.168.30.1/24']].map(([name, ip_subnet]) => ({ name, ip_subnet, purpose: 'corporate' })));
  r.writeHead(404); r.end('{}');
}).listen(+process.env.PORT || 8597);
