// Auswertungen aus der ClickHouse-Tabelle flows. NetFlow liefert je Richtung einen Eintrag; hier wird alles aus Sicht des eigenen Geräts gerechnet.
const V = require('./verbindung'), U = require('./unifi'), L = require('./leitung'), ZL = require('./ziele'), N = require('./namen');
const eigen = c => '(' + [['192.168.0.0', '192.168.255.255'], ['10.0.0.0', '10.255.255.255'], ['172.16.0.0', '172.31.255.255']].map(([a, b]) => `${c} BETWEEN toIPv6('::ffff:${a}') AND toIPv6('::ffff:${b}')`).join(' OR ') + ')';
const VERK = `(SELECT TimeReceived t, ${eigen('DstAddr')} AS rein, if(rein, DstAddr, SrcAddr) AS g, if(rein, SrcAddr, DstAddr) AS z, if(rein, DstPort, SrcPort) AS gp, if(rein, SrcPort, DstPort) AS zp,
  if(rein, SrcAS, DstAS) AS asn, if(rein, SrcCountry, DstCountry) AS land, Proto AS proto, if(rein, Bytes, 0) AS dn, if(rein, 0, Bytes) AS up
  FROM flows WHERE TimeReceived >= toDateTime({von:UInt32}) AND TimeReceived < toDateTime({bis:UInt32}) AND ${eigen('DstAddr')} != ${eigen('SrcAddr')})`;
const IP = "replaceOne(IPv6NumToString(g), '::ffff:', '')", ZIP = "replaceOne(IPv6NumToString(z), '::ffff:', '')", LAND = "replaceAll(toString(land), '\\0', '')", NAME = "dictGetOrDefault('asns', 'name', toUInt64(asn), '')";
const TAGE = { 0: 1, 1: 7, 2: 30 };
// Zeitraum: 0 letzte 24 Stunden, 1 sieben Tage, 2 dreißig Tage, 3 letzte Stunde, 4 frei gewählt (von, bis in Sekunden)
const zk = Z => (Z.r === 4 ? `4:${Z.von}:${Z.bis}` : Z.r), jetztS = () => Math.floor(Date.now() / 1000);
function zeitraum(Z) { const r = Z.r; if (r === 3 || r === 0) return { von: jetztS() - (r ? 3600 : 86400), bis: jetztS() + 60 }; if (r === 4) return { von: Z.von, bis: Z.bis }; const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (TAGE[r] || 1) + 1); return { von: Math.floor(d / 1000), bis: Math.floor(Date.now() / 1000) + 60 }; }
const ALIAS = { 'Amazon.com': 'Amazon', 'Facebook': 'Meta', 'Akamai Technologies': 'Akamai', 'Netflix Streaming Services': 'Netflix', 'Valve': 'Steam (Valve)', 'Datacamp': 'Datacamp (CDN77)' };
// Firmenzusätze weglassen, damit der bekannte Name übrig bleibt
const kurz = n => { let s = String(n || '').replace(/^[A-Z0-9-]{2,} - /, '').replace(/[,.]? ?\b(LLC|PBC|Inc|Ltd|Limited|GmbH( & Co\.? ?(KG|OHG)?)?|AG|SE|S\.?A\.?S?|B\.?V\.?|N\.?V\.?|Corporation|Corp|Co|Company|AB|Oy|A\/S|S\.?r\.?l|Pty|PLC|International|Communications?)\b\.?/gi, '').replace(/[\s,.-]+$/, '').trim(); return ALIAS[s] || s || String(n || ''); };
const speicher = new Map(); V.beiAenderung(() => speicher.clear());
// Ergebnis merken: sofort das letzte zeigen und im Hintergrund erneuern
function gemerkt(k, ms, f) {
  let e = speicher.get(k); const jetzt = Date.now();
  if (!e || (jetzt - e.at > ms && !e.p)) { const p = f().then(v => { speicher.set(k, { v, at: Date.now() }); return v; }, x => { const a = speicher.get(k); if (a) a.p = null; if (a && a.v === undefined) speicher.delete(k); throw x; }); if (!e) speicher.set(k, e = { at: 0 }); e.p = p; p.catch(() => {}); }
  if (speicher.size > 300) speicher.delete(speicher.keys().next().value);
  return e.v !== undefined && jetzt - e.at < ms * 6 ? Promise.resolve(e.v) : e.p || Promise.resolve(e.v);
}
const tagKey = () => new Date().toDateString(), ms = Z => (Z.r === 0 || Z.r === 3 || (Z.r === 4 && Z.bis > jetztS() - 600) ? 20000 : 300000);
// Würfel Gerät × Anbieter × Land; viele kleine Reste (z. B. Portscans) werden je Gerät zusammengefasst
const wuerfel = Z => gemerkt(`w${zk(Z)}|${tagKey()}`, ms(Z), async () => {
  const rows = await V.ch(`SELECT ${IP} AS ip, asn, ${LAND} AS l, any(${NAME}) AS nm, sum(dn) AS d, sum(up) AS u, count() AS n FROM ${VERK} GROUP BY g, asn, land ORDER BY d + u DESC`, zeitraum(Z)), as = {}, out = [], rest = new Map();
  rows.forEach(([ip, a, l, nm, d, u, n], i) => { d = +d; u = +u; n = +n; if (i < 1500) { if (a) as[a] ||= kurz(nm) || 'AS' + a; out.push([ip, a, l, d, u, n]); } else { const x = rest.get(ip) || [ip, -1, '', 0, 0, 0]; x[3] += d; x[4] += u; x[5] += n; rest.set(ip, x); } });
  const [[t]] = await V.ch('SELECT toUnixTimestamp(min(TimeReceived)) FROM flows');
  return { rows: [...out, ...rest.values()], as, seit: +t || null, at: Date.now() };
});
const filter = f => { const w = [], p = {}; if (f.ip) { w.push('g = toIPv6({ip:String})'); p.ip = '::ffff:' + f.ip; } if (f.as != null) { w.push('asn = {as:UInt32}'); p.as = f.as; } if (f.land) { w.push('land = {land:String}'); p.land = f.land; } if (f.z) { w.push('z = toIPv6({zip:String})'); p.zip = '::ffff:' + f.z; } return { w: w.length ? ' WHERE ' + w.join(' AND ') : '', p }; };
const lokal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// Balken für letzte Stunde und freien Zeitraum: Länge der Abschnitte passt sich an
async function reiheFrei(Z, f) {
  const { w, p } = filter(f), { von, bis } = zeitraum(Z), LG = bis - von, H = 3600, ganz = !w, s = ganz && LG <= 2 * H + 60 ? 300 : ganz && LG <= 6 * H ? 900 : LG <= 12 * H ? 1800 : LG <= 48 * H ? H : LG <= 62 * 86400 ? 't' : LG <= 430 * 86400 ? 'w' : 'm';
  // Unter einer Stunde Schrittweite sind die Leitungswerte genauer; je Gerät gibt es nur NetFlow, deshalb dort mindestens 30 Minuten
  if (ganz && s < H) { const a = Math.floor(von / s) * s, r = await L.werte(a, Math.min(bis, jetztS()), s, async () => new Map()); if (r.seit) return { s, rows: r.rows.map(x => x.slice(0, 3)) }; }
  const b = typeof s === 'number' ? `intDiv(toUnixTimestamp(t), ${s}) * ${s}` : `toString(${{ t: 'toDate', w: 'toMonday', m: 'toStartOfMonth' }[s]}(t, 'Europe/Berlin'))`;
  const m = new Map((await V.ch(`SELECT ${b} AS b, sum(dn), sum(up) FROM ${VERK}${w} GROUP BY b`, { von, bis, ...p })).map(x => [String(x[0]), [+x[1], +x[2]]])), rows = [], ende = Math.min(bis, jetztS());
  if (typeof s === 'number') for (let t = Math.floor(von / s) * s; t < ende; t += s) rows.push([t, ...(m.get(String(t)) || [0, 0])]);
  else { const d = new Date(von * 1000); d.setHours(0, 0, 0, 0); if (s === 'w') d.setDate(d.getDate() - (d.getDay() + 6) % 7); if (s === 'm') d.setDate(1); for (; d / 1000 < ende; s === 'm' ? d.setMonth(d.getMonth() + 1) : d.setDate(d.getDate() + (s === 'w' ? 7 : 1))) rows.push([lokal(d), ...(m.get(lokal(d)) || [0, 0])]); }
  return { s, rows };
}
const reihe = (Z, f) => gemerkt(`r${zk(Z)}|${tagKey()}|${JSON.stringify(f)}`, ms(Z), async () => {
  const r = Z.r; if (r > 2) return reiheFrei(Z, f);
  const { w, p } = filter(f); if (!r) { // 24 ganze Stunden, die laufende zuletzt
    const h = Math.floor(jetztS() / 3600) * 3600 - 23 * 3600, m = new Map((await V.ch(`SELECT intDiv(toUnixTimestamp(t), 3600) * 3600 AS b, sum(dn), sum(up) FROM ${VERK}${w} GROUP BY b`, { von: h, bis: jetztS() + 60, ...p })).map(x => [+x[0], [+x[1], +x[2]]]));
    return { s: 3600, rows: Array.from({ length: 24 }, (_, i) => [h + i * 3600, ...(m.get(h + i * 3600) || [0, 0])]) };
  }
  const rows = await V.ch(`SELECT toString(toDate(t, 'Europe/Berlin')) AS b, sum(dn), sum(up) FROM ${VERK}${w} GROUP BY b`, { ...zeitraum(Z), ...p }), m = new Map(rows.map(x => [String(x[0]), [+x[1], +x[2]]])), out = [];
  for (let i = TAGE[r] - 1; i >= 0; i--) { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - i); const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; out.push([k, ...(m.get(k) || [0, 0])]); }
  return { s: 't', rows: out };
});
// Kurve für Gerät, Anbieter oder Land. Lange Verbindungen kommen nur etwa alle 30 Minuten gesammelt an, kürzere Abschnitte ergäben deshalb
// falsche Spitzen; nur bei bis zu zwei Stunden sind es 10 Minuten, sonst bliebe keine Kurve übrig. Abschnitte enden am letzten vollen Zehner.
const kurve = (Z, f) => gemerkt(`g${zk(Z)}|${tagKey()}|${JSON.stringify(f)}`, ms(Z), async () => {
  const z = zeitraum(Z), voll = Math.floor(jetztS() / 600) * 600, offen = z.bis > voll, LG = z.bis - z.von, s = Z.r === 1 ? 3600 : Z.r === 2 ? 14400 : LG <= 7260 ? 600 : [1800, 3600, 7200, 14400, 43200, 86400].find(x => LG / x <= 200) || Math.ceil(LG / 86400 / 200) * 86400;
  const bis = offen ? Math.max(voll, z.von + 1) : z.bis, n = Math.max(1, Z.r === 0 || Z.r === 3 ? Math.round((LG - 60) / s) : Math.ceil((bis - z.von) / s)), von = offen ? bis - n * s : z.von, { w, p } = filter(f);
  const m = new Map((await V.ch(`SELECT intDiv(toUnixTimestamp(t) - {von:UInt32}, ${s}) AS b, sum(dn), sum(up) FROM ${VERK}${w} GROUP BY b`, { von, bis, ...p })).map(x => [+x[0], [+x[1], +x[2]]]));
  return { schritt: s, rows: Array.from({ length: n }, (_, i) => [von + i * s, ...(m.get(i) || [0, 0]), Math.min(s, bis - von - i * s)]) };
});
// Internetaktivität: Rate in gleich langen Abschnitten bis zum letzten vollen Abschnitt
const TAKT = { 0: [600, 144], 1: [3600, 168], 2: [14400, 180], 3: [300, 12] };
function takt(Z) {
  if (Z.r !== 4) { const [s, n] = TAKT[Z.r], bis = Math.floor(jetztS() / s) * s; return { s, bis, von: bis - s * n }; }
  const bis = Math.min(Z.bis, jetztS()), L = bis - Z.von, s = [300, 600, 1800, 3600, 7200, 14400, 43200, 86400].find(x => L / x <= 200) || Math.ceil(L / 86400 / 200) * 86400;
  return { s, bis, von: Z.von };
}
const aktivitaet = Z => gemerkt(`k${zk(Z)}`, Z.r === 0 || Z.r === 3 ? 60000 : ms(Z), async () => {
  const { s, von, bis } = takt(Z);
  const w = await L.werte(von, bis, s, async (a, b) => { try { return new Map((await V.ch(`SELECT intDiv(toUnixTimestamp(t), 3600) * 3600 AS b, sum(dn), sum(up) FROM ${VERK} GROUP BY b`, { von: a, bis: b })).map(x => [+x[0], [+x[1], +x[2]]])); } catch (e) { if (e.fehlt) return new Map(); throw e; } });
  return { schritt: s, ...w };
});
// Wohin ein Gerät zuletzt am meisten geschickt oder geladen hat (für „Was gerade läuft“)
const zuletzt = () => gemerkt('z', 20000, async () => { const n = Math.floor(Date.now() / 1000), m = {}; for (const [ip, a, nm] of await V.ch(`SELECT ${IP} AS ip, asn, any(${NAME}), sum(dn + up) AS s FROM ${VERK} WHERE asn > 0 GROUP BY g, asn ORDER BY s DESC LIMIT 1 BY g`, { von: n - 900, bis: n + 60 })) m[ip] = { as: a, n: kurz(nm) || 'AS' + a }; return m; });
// Größte Übertragungen eines Zeitraums: wer, mit welcher Gegenstelle, über welchen Dienst. nach = so viele Sekunden länger suchen,
// weil das Gateway lange Verbindungen erst verspätet meldet.
const ART = { 6: 'TCP', 17: 'UDP', 1: 'ICMP' }, SORT = { d: 'd', u: 'u' };
const groesste = (Z, f, sort, nach = 0) => gemerkt(`m${zk(Z)}|${tagKey()}|${JSON.stringify(f)}|${sort}|${nach}`, ms(Z), async () => {
  const { w, p } = filter(f), z = zeitraum(Z), l = await V.ch(`SELECT ${IP} AS ip, ${ZIP} AS zi, asn, any(${NAME}), ${LAND} AS l, proto, ${ZL.SQL} AS sp, sum(dn) AS d, sum(up) AS u, toUnixTimestamp(min(t)), toUnixTimestamp(max(t)) FROM ${VERK}${w} GROUP BY g, z, asn, land, proto, sp HAVING d + u > 0 ORDER BY ${SORT[sort] || 'd + u'} DESC LIMIT 20`, { von: z.von, bis: z.bis + nach, ...p });
  const H = await ZL.hosts(l.map(x => x[1]));
  return l.map(([ip, zi, a, nm, la, pr, sp, d, u, t0, t1]) => ({ ip, z: zi, as: a, n: a ? kurz(nm) || 'AS' + a : zi, l: la, pr: ART[pr] || 'Protokoll ' + pr, p: +sp[0], rein: !!+sp[1], ...ZL.dienst(+sp[0], +pr), h: H[zi], dn: +d, up: +u, t0: +t0, t: +t1 })).map(N.dazu);
});
// Datenmenge je Domain. Was niemand im Haus über AdGuard nachgefragt hat, steht als Rest ohne Namen da.
const domains = (Z, f) => gemerkt(`d${zk(Z)}|${tagKey()}|${JSON.stringify(f)}`, ms(Z), async () => {
  const { w, p } = filter(f), q = { ...zeitraum(Z), ...p }, [l, [[gd, gu]]] = await Promise.all([V.ch(`SELECT ${IP} AS ip, ${ZIP} AS zi, asn, any(${NAME}), sum(dn) AS d, sum(up) AS u, toUnixTimestamp(min(t)), toUnixTimestamp(max(t)) FROM ${VERK}${w} GROUP BY g, z, asn HAVING d + u > 0 ORDER BY d + u DESC LIMIT 6000`, q), V.ch(`SELECT sum(dn), sum(up) FROM ${VERK}${w}`, q)]);
  const m = new Map(); let d0 = 0, u0 = 0; for (const [ip, z, a, nm, d, u, t0, t1] of l) { const x = N.finde(ip, z, +t0, +t1); if (!x) continue; const h = N.haupt(x.h), e = m.get(h) || { h, n: a ? kurz(nm) : '', d: 0, u: 0, g: new Set() }; e.d += +d; e.u += +u; e.g.add(ip); m.set(h, e); d0 += +d; u0 += +u; }
  return { rows: [...m.values()].map(e => ({ ...e, g: [...e.g] })).sort((a, b) => b.d + b.u - a.d - a.u), rest: { d: Math.max(0, +gd - d0), u: Math.max(0, +gu - u0) } };
});
// ---------- Einzelverbindungen ----------
const nrm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), LN = new Intl.DisplayNames(['de'], { type: 'region' });
const LAENDER = (() => { const o = []; for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) { const c = String.fromCharCode(a, b), n = LN.of(c); if (n !== c) o.push([c, nrm(n)]); } for (const [c, n] of [['US', 'usa'], ['GB', 'grossbritannien großbritannien england']]) o.push([c, n]); return o; })();
const FENSTER = [2, 24, 168, 720, 87600];
async function verbindungen({ q = '', ip, as, land, netze, ohne, vor, max = 60 }) {
  const G = U.geraete(), EN = ZL.eigene(), w = [], p = { max: max + 1 }; let k = 0, rest = 2800; // rest: begrenzt die Länge der Abfrage
  const ips = l => l.length ? `g IN (${l.map(x => { p['i' + ++k] = '::ffff:' + x; return `toIPv6({i${k}:String})`; }).join(',')})` : '0';
  const f = filter({ ip, as, land }); if (f.w) w.push(f.w.slice(7)); Object.assign(p, f.p);
  const imNetz = l => Object.keys(G).filter(x => l.includes(G[x].z)); if (netze?.length) w.push(ips(imNetz(netze))); if (ohne?.length) w.push(`NOT (${ips(imNetz(ohne))})`);
  for (let wort of String(q).slice(0, 200).match(/-?"[^"]+"|\S+/g) || []) {
    const nicht = wort.length > 1 && wort[0] === '-'; if (nicht) wort = wort.slice(1); wort = wort.replace(/"/g, ''); const t = nrm(wort); if (!t) continue; const o = [];
    const gi = Object.keys(G).filter(x => nrm(G[x].n + ' ' + G[x].z).includes(t)); if (gi.length) o.push(ips(gi)); const zi = Object.keys(EN).filter(x => nrm(EN[x]).includes(t)); if (zi.length) o.push(`z IN (${zi.map(x => { p['i' + ++k] = '::ffff:' + x; return `toIPv6({i${k}:String})`; }).join(',')})`);
    if (t.length > 2) { const l = LAENDER.filter(x => x[1].includes(t)).map(x => `'${x[0]}'`); if (l.length) o.push(`land IN (${l.join(',')})`); }
    if (/^\d{1,5}$/.test(t) && +t < 65536) { p['n' + ++k] = +t; o.push(`gp = {n${k}:UInt16} OR zp = {n${k}:UInt16}`); }
    if (/^[\d.]+$/.test(t) && t.includes('.')) { p['s' + ++k] = t + '%'; o.push(`${IP} LIKE {s${k}:String} OR ${ZIP} LIKE {s${k}:String}`); } else if (!/^\d+$/.test(t)) { p['s' + ++k] = '%' + wort.replace(/[%_\\]/g, '\\$&') + '%'; o.push(`${NAME} ILIKE {s${k}:String}`); for (const [a, b] of Object.entries(ALIAS)) if (nrm(b).includes(t)) { p['s' + ++k] = a + '%'; o.push(`${NAME} ILIKE {s${k}:String}`); } }
    if (t.length > 2 && !/^[\d.]+$/.test(t) && rest > 0) { const l = N.suche(t, Math.min(rest, 1200)); rest -= l.length; if (l.length) o.push(`(g, z) IN (${l.map(x => `(toIPv6('::ffff:${x.c}'),toIPv6('::ffff:${x.z}'))`).join(',')})`); }
    w.push(`${nicht ? 'NOT ' : ''}(${o.join(' OR ') || '0'})`);
  }
  const bis = vor || Math.floor(Date.now() / 1000) + 60; let rows = [];
  for (const h of FENSTER) { // erst kurz zurück, nur bei zu wenigen Treffern weiter
    rows = await V.ch(`SELECT toUnixTimestamp(max(t)) AS te, ${IP}, ${ZIP}, gp, zp, asn, any(${NAME}), ${LAND}, any(proto), sum(dn), sum(up) FROM ${VERK}${w.length ? ' WHERE ' + w.map(x => `(${x})`).join(' AND ') : ''} GROUP BY g, z, gp, zp, asn, land, toStartOfFiveMinutes(t) ORDER BY te DESC LIMIT {max:UInt32}`, { ...p, von: Math.max(0, bis - h * 3600), bis });
    if (rows.length > max) break;
  }
  const mehr = rows.length > max; rows = rows.slice(0, max);
  return { mehr, vor: mehr ? rows.at(-1)[0] : null, rows: rows.map(([t, g, z, gp, zp, a, nm, l, pr, d, u]) => { const [po, rein] = ZL.port(gp, zp); return { t: +t, ip: g, z, p: po, rein, ...ZL.dienst(po, pr), as: a, n: a ? kurz(nm) || 'AS' + a : z, l, pr: ART[pr] || 'Protokoll ' + pr, dn: +d, up: +u }; }).map(N.dazu) };
}
const speicherInfo = () => gemerkt('sp', 300000, async () => { const [[b]] = await V.ch("SELECT sum(bytes_on_disk) FROM system.parts WHERE active AND database = currentDatabase()"), [[n, a]] = await V.ch('SELECT count(), toUnixTimestamp(min(TimeReceived)) FROM flows'); return { bytes: +b, n: +n, seit: +a }; });
module.exports = { wuerfel, reihe, kurve, aktivitaet, zuletzt, verbindungen, groesste, domains, zeitraum, speicherInfo, kurz };
