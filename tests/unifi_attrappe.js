// Ersatz für das UniFi-Gateway in den Ablauftests
require('http').createServer((q, r) => {
  const j = d => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ meta: { rc: 'ok' }, data: d })); };
  const bi = /^\/bild\/(\d+)_257x257\.png$/.exec(q.url); if (bi) { if (bi[1] !== '4711') { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': 'image/png' }); return r.end(require('fs').readFileSync(__dirname + '/../public/icons/icon-192.png')); }
  if (q.url === '/logos/tree.json') return r.end(JSON.stringify({ png: ['nginx-proxy-manager.png', 'nginx.png', 'synology.png', 'synology-dsm.png', 'home-assistant.png', 'jellyfin.png'] }));
  if (q.url.startsWith('/logos/png/')) return r.end(require('fs').readFileSync(__dirname + '/../public/icons/favicon-32.png'));
  if (q.headers['x-api-key'] !== 'testschluessel') { r.writeHead(401); return r.end('{}'); }
  const z = b => Math.round(b * (0.7 + Math.random() * 0.6)), k = (ip, name, network, is_wired, d, u, i) => ({ ip, mac: '02:00:00:00:00:' + String(i).padStart(2, '0'), name, network, is_wired, dev_id: { 2: 4711, 3: 99 }[i], ...(is_wired ? { 'wired-tx_bytes-r': z(d), 'wired-rx_bytes-r': z(u) } : { 'tx_bytes-r': z(d), 'rx_bytes-r': z(u) }) });
  const be = /stat\/report\/(5minutes|hourly)\.(site|gw)$/.exec(q.url);
  if (be) { if (process.env.OHNE_BERICHT) { r.writeHead(404); return r.end('{}'); } let b = ''; q.on('data', x => { b += x; }); return q.on('end', () => { const f = JSON.parse(b), s = be[1] === 'hourly' ? 3600 : 300, l = []; if (q.method !== 'POST' || !f.attrs.includes('wan-rx_bytes')) return j([]); for (let t = Math.ceil(f.start / 1000 / s) * s; t + s <= f.end / 1000; t += s) l.push({ time: t * 1000, 'wan-rx_bytes': 1e6 * s, 'wan-tx_bytes': 2e5 * s }); j(l); }); }
  if (q.url.endsWith('stat/sta')) return j([k('192.168.10.20', 'Spiele-PC', 'Heimnetz', true, 1e7, 1e5, 1), k('192.168.20.27', 'Fernseher Wohnzimmer', 'IoT', true, 2e6, 4e4, 2), k('192.168.10.223', 'Datenspeicher Synology', 'Heimnetz', true, 3e5, 1.8e6, 3), k('192.168.10.41', 'Android Handy', 'Heimnetz', false, 2e5, 5e4, 4), k('192.168.10.48', 'iPhone', 'Heimnetz', false, 100, 40, 5), k('192.168.20.76', 'Kamera Garten', 'IoT', false, 4e3, 9e4, 6), k('192.168.30.8', 'Tablet', 'Gastnetz', false, 0, 0, 7)]);
  if (/stat\/device(\/02:00:00:00:00:99)?$/.test(q.url)) return j([{ type: 'udm', ip: '192.168.10.1', mac: '02:00:00:00:00:99', name: 'Gateway', uplink: { 'rx_bytes-r': z(1.25e7), 'tx_bytes-r': z(1.9e6) } }]);
  if (q.url.endsWith('rest/networkconf')) return j([['Heimnetz', '192.168.10.1/24'], ['IoT', '192.168.20.1/24'], ['Gastnetz', '192.168.30.1/24']].map(([name, ip_subnet]) => ({ name, ip_subnet, purpose: 'corporate' })));
  r.writeHead(404); r.end('{}');
}).listen(+process.env.PORT || 8597);
