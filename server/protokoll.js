// Empfängt die Protokolle eines NAS (Synology: Protokoll-Center › Protokollversand, Syslog) und ordnet sie dem Verkehr zu: Sicherungen,
// Anmeldungen und übertragene Dateien. Es braucht dafür keinen Zugang zum NAS, das NAS schickt von sich aus.
const net = require('net'), dgram = require('dgram'), D = require('./db'), U = require('./unifi');
D.db.exec(`CREATE TABLE IF NOT EXISTS meldung (id INTEGER PRIMARY KEY, t INTEGER NOT NULL, ip TEXT, host TEXT, art TEXT NOT NULL, akt TEXT, wer TEXT, von TEXT, was TEXT, bytes REAL);
CREATE INDEX IF NOT EXISTS meldung_t ON meldung(t); CREATE INDEX IF NOT EXISTS meldung_von ON meldung(von, t);`);
const PORT = +process.env.SYSLOG_PORT || 5514, S = { fehler: null, roh: [], weg: 0 }, jetzt = () => Math.floor(Date.now() / 1000);
const intern = a => /^(10\.|192\.168\.|127\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a || ''), IP4 = /\b(\d{1,3}(?:\.\d{1,3}){3})\b/;
const GR = { B: 1, BYTES: 1, KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776 };
// Kopfzeile lesen: BSD (RFC 3164) oder IETF (RFC 5424)
function kopf(z) {
  let m; z = z.replace(/^\d+ (?=<\d+>)/, '').replace(/^<\d+>/, '').replace(/^\uFEFF/, '');
  if ((m = /^1 (\S+) (\S+) (\S+) \S+ \S+ (?:-|(?:\[(?:[^\]\\]|\\.)*\])+) ?\uFEFF?([\s\S]*)$/.exec(z))) { const pr = m[3] === '-' ? '' : m[3]; return { d: new Date(m[1]), host: m[2], text: pr && !m[4].startsWith(pr) ? `${pr}: ${m[4]}` : m[4] }; }
  if ((m = /^([A-Z][a-z]{2}) +(\d+) (\d\d:\d\d:\d\d) (\S+) ([\s\S]*)$/.exec(z))) { const j = new Date().getFullYear(); let d = new Date(`${m[1]} ${m[2]} ${j} ${m[3]}`); if (d - Date.now() > 864e5) d = new Date(`${m[1]} ${m[2]} ${j - 1} ${m[3]}`); return { d, host: m[4], text: m[5] }; }
  return null;
}
function deuten(x) {
  let m; x = x.trim();
  if ((m = /^Hyper[_ ]?Backup(?:\[\d+\])?:\s*(?:([^:\[\]]+):)?\s*([\s\S]*)$/i.exec(x))) {
    const k = /^\[([^\]]*)\]\s*\[([^\]]*)\]\s*([\s\S]*)$/.exec(m[2]); if (!k) return null; const t = k[3];
    const akt = /integrit|rotation/i.test(t) ? null : /fail|cancel|suspen|exception|skipp|busy|fehlgeschl|fehler|abgebroch|übersprung|ausgesetzt/i.test(t) ? 'fehler' : /finished|completed|erfolgreich|abgeschlossen/i.test(t) ? 'ende' : /start|resume|gestartet|fortgesetzt/i.test(t) ? 'start' : null;
    return akt && { art: 'sicherung', akt, wer: m[1]?.trim() || null, was: k[2], von: /^(local|lokal)/i.test(k[1]) ? 'lokal' : null };
  }
  if ((m = /^(\w+) Event: ([^,]+), Path: ([\s\S]+), File\/Folder: (\w+), Size: ([\d.,]+|\S+)\s*(\w*), User: ([^,]*), IP: (\S*)/.exec(x))) {
    const von = IP4.exec(m[8])?.[1] || null; if (m[1] === 'WinFileService' && intern(von)) return null; // Dateizugriffe im Heimnetz wären zu viele
    return { art: 'datei', akt: m[2].trim(), was: m[3], wer: m[7] || null, von, bytes: (parseFloat(m[5].replace(',', '.')) || 0) * (GR[m[6].toUpperCase()] || 1) };
  }
  if ((m = /^Connection(?:\[\d+\])?:\s*([\s\S]*)$/.exec(x))) { const b = [...m[1].matchAll(/\[([^\]]*)\]/g)].map(q => q[1]), i = b.findIndex(q => IP4.test(q)); if (i < 0) return null; const von = IP4.exec(b[i])[1], s = b.slice(i + 1).find(q => !/^(password|passwort|otp|passkey)/i.test(q)); return { art: 'anmeldung', akt: /fail|fehlgeschl|nicht|denied|block/i.test(m[1]) ? 'abgelehnt' : 'ok', wer: i ? b[0] || null : null, von, was: s || null }; }
  return null;
}
const neu = D.db.prepare('INSERT INTO meldung(t,ip,host,art,akt,wer,von,was,bytes) VALUES(?,?,?,?,?,?,?,?,?)');
function zeile(z, quelle) {
  z = z.trim(); if (!z) return; const k = kopf(z.slice(0, 4000)); if (!k) { S.weg++; return; }
  const G = U.geraete(), nn = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, ''), h = nn(k.host.split('.')[0]), ip = G[quelle] ? quelle : Object.keys(G).find(i => h && [G[i].n, G[i].o].some(n => nn(n) === h)) || (intern(quelle) ? quelle : null), e = deuten(k.text);
  D.set('protokoll', { t: jetzt(), host: k.host, ip, n: (D.get('protokoll', {}).n || 0) + 1 }); S.roh.unshift(k.text.slice(0, 300)); S.roh.length = Math.min(S.roh.length, 15);
  if (!e) return; const t = Math.abs(k.d - Date.now()) < 2 * 864e5 ? Math.floor(k.d / 1000) : jetzt(); neu.run(t, ip, k.host, e.art, e.akt, e.wer, e.von || null, e.was, e.bytes || null);
}
const sicher = (z, q) => { try { zeile(z, q); } catch (e) { S.fehler = e.message; } }, rein = a => String(a || '').replace(/^::ffff:/, '');
const tcp = net.createServer(c => {
  const q = rein(c.remoteAddress); if (!intern(q)) return c.destroy(); let b = '', t; c.setEncoding('utf8'); c.setTimeout(36e5, () => c.destroy()); const leer = () => { if (b) sicher(b, q); b = ''; };
  c.on('data', d => { clearTimeout(t); b += d; const l = b.split(/[\n\0]+|(?=(?<!\d)\d{1,4} <\d{1,3}>)/); b = l.pop(); for (const z of l) sicher(z, q); if (b.length > 8000) b = ''; t = setTimeout(leer, 400); }); c.on('error', () => {}); c.on('close', () => { clearTimeout(t); leer(); });
}); tcp.maxConnections = 20;
const udp = dgram.createSocket('udp4'); udp.on('message', (m, r) => { if (intern(r.address)) for (const z of m.toString('utf8').split(/[\n\0]+/)) sicher(z, rein(r.address)); });
for (const s of [tcp, udp]) s.on('error', e => { S.fehler = `Port ${PORT}: ${e.message}`; }); tcp.listen(PORT); udp.bind(PORT);
const putzen = () => D.db.prepare('DELETE FROM meldung WHERE t < ? OR id < (SELECT max(id) FROM meldung) - 300000').run(jetzt() - 800 * 86400); setInterval(putzen, 864e5).unref(); putzen();
// Läufe einer Sicherung aus Beginn und Ende zusammensetzen; ohne Ende läuft sie noch (höchstens zwei Tage)
function laeufe(ip, von, bis) {
  const o = new Map(), l = []; for (const m of D.db.prepare("SELECT t, akt, was, von FROM meldung WHERE art='sicherung' AND ip=? AND t BETWEEN ? AND ? ORDER BY t, id").all(ip, von - 2 * 86400, bis + 2 * 86400)) { const a = o.get(m.was); if (m.akt === 'start') { if (!a) { const x = { was: m.was, lokal: m.von === 'lokal', a: m.t, e: null }; o.set(m.was, x); l.push(x); } } else if (a) { a.e = m.t; a.ok = m.akt === 'ende'; o.delete(m.was); } }
  return l.filter(x => x.a <= bis && (x.e || Math.min(jetzt(), x.a + 2 * 86400)) >= von);
}
// Erklärung zu einer Übertragung: Anmeldungen und Dateien derselben Gegenstelle, sonst zeitgleiche Sicherung zu einem entfernten Ziel
function dazu(c) {
  const v = c.t0 - 2400, b = c.t + 600, o = {};
  const d = D.db.prepare("SELECT akt, wer, was, bytes FROM meldung WHERE art='datei' AND von=? AND ip=? AND t BETWEEN ? AND ? ORDER BY bytes DESC LIMIT 200").all(c.z, c.ip, v, b); if (d.length) o.dateien = { n: d.length, wer: [...new Set(d.map(x => x.wer).filter(Boolean))].slice(0, 3), liste: d.slice(0, 8).map(x => ({ akt: x.akt, was: x.was, b: x.bytes })) };
  const a = D.db.prepare("SELECT DISTINCT wer, was FROM meldung WHERE art='anmeldung' AND akt='ok' AND von=? AND ip=? AND t BETWEEN ? AND ? LIMIT 5").all(c.z, c.ip, c.t0 - 86400, b); if (a.length) o.benutzer = a;
  if (!c.rein || c.gegen) { if (c.up > 2e7 && c.up > c.dn) { const s = laeufe(c.ip, v, c.t).filter(x => !x.lokal); if (s.length) o.sicherung = s.slice(0, 2).map(x => ({ was: x.was, a: x.a, e: x.e })); } }
  return Object.keys(o).length ? { ...c, x: o } : c;
}
const liste = ({ ip, von = 0, bis = 4e9, max = 60 }) => D.db.prepare(`SELECT t, ip, host, art, akt, wer, von, was, bytes FROM meldung WHERE t BETWEEN ? AND ?${ip ? ' AND ip=?' : ''} ORDER BY t DESC, id DESC LIMIT ?`).all(...[von, bis, ...(ip ? [ip] : []), max]);
module.exports = { dazu, liste, stand: () => ({ port: PORT, fehler: S.fehler, unlesbar: S.weg, roh: S.roh, ...D.get('protokoll', {}) }) };
