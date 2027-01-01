// Empfängt die Protokolle eines NAS (Synology: Protokoll-Center › Protokollversand, Syslog) und ordnet sie dem Verkehr zu: Sicherungen,
// Anmeldungen und übertragene Dateien. Es braucht dafür keinen Zugang zum NAS, das NAS schickt von sich aus.
const net = require('net'), dgram = require('dgram'), D = require('./db'), U = require('./unifi');
D.db.exec(`CREATE TABLE IF NOT EXISTS meldung (id INTEGER PRIMARY KEY, t INTEGER NOT NULL, ip TEXT, host TEXT, art TEXT NOT NULL, akt TEXT, wer TEXT, von TEXT, was TEXT, bytes REAL);
CREATE INDEX IF NOT EXISTS meldung_t ON meldung(t); CREATE INDEX IF NOT EXISTS meldung_von ON meldung(von, t);`);
try { D.db.exec('ALTER TABLE meldung ADD COLUMN link INTEGER'); } catch { /* schon da */ }
const PORT = +process.env.SYSLOG_PORT || 5514, S = { fehler: null, roh: [], weg: 0 }, jetzt = () => Math.floor(Date.now() / 1000);
const intern = a => /^(10\.|192\.168\.|127\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a || ''), IP4 = /\b(\d{1,3}(?:\.\d{1,3}){3})\b/;
const GR = { B: 1, BYTES: 1, KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776 };
// Downloads über einen Freigabelink stehen mit „Shared by <Besitzer>“ im Protokoll; der Besitzer kommt in „wer“
function freigabe(o) { for (const k of ['wer', 'was']) { const m = /^(?:shared by|shared link(?: by)?|freigegeben von|geteilt von)\s+([^,]+?)(?:\s*,\s*([\s\S]+))?$/i.exec(o[k] || ''); if (m) { o.link = 1; o.wer = m[1]; if (m[2]) o.was = m[2]; else if (k === 'was') o.was = null; } } return o; }
const groesse = s => { const m = /([\d.,]+)\s*([a-z]*)/i.exec(s || ''); return m ? (parseFloat(/,\d{1,2}$/.test(m[1]) ? m[1].replace(/\./g, '').replace(',', '.') : m[1].replace(/,/g, '')) || 0) * (GR[m[2].toUpperCase()] || 1) : 0; };
const aktion = s => { s = s.trim().toLowerCase(); return /^(download|herunter)/.test(s) ? 'download' : /^(upload|hochl)/.test(s) ? 'upload' : /^(delete|lösch)/.test(s) ? 'delete' : /^(rename|umben)/.test(s) ? 'rename' : /^(move|versch)/.test(s) ? 'move' : /^(copy|kopi)/.test(s) ? 'copy' : /^(read|lesen)/.test(s) ? 'read' : /^(write|schreib)/.test(s) ? 'write' : /^(create|mkdir|erstell)/.test(s) ? 'create' : s; };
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
    return freigabe({ art: 'datei', akt: aktion(m[2]), was: m[3], wer: m[7] || null, von, bytes: groesse(m[5] + ' ' + m[6]) });
  }
  if ((m = /^Connection(?:\[\d+\])?:\s*([\s\S]*)$/.exec(x))) { const b = [...m[1].matchAll(/\[([^\]]*)\]/g)].map(q => q[1]), i = b.findIndex(q => IP4.test(q)); if (i < 0) return null; const von = IP4.exec(b[i])[1], s = b.slice(i + 1).find(q => !/^(password|passwort|otp|passkey)/i.test(q)); if (intern(von) && /cifs|smb|nfs|afp|accessed shared folder/i.test(m[1])) return null; /* Laufwerke im Heimnetz melden sich im Minutentakt */ return { art: 'anmeldung', akt: /fail|fehlgeschl|nicht|denied|block/i.test(m[1]) ? 'abgelehnt' : 'ok', wer: i ? b[0] || null : null, von, was: s || null }; }
  return null;
}
const neuS = D.db.prepare('INSERT INTO meldung(t,ip,host,art,akt,wer,von,was,bytes,link) SELECT ?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM meldung WHERE t=? AND art=? AND akt IS ? AND von IS ? AND was IS ?)');
const neu = (t, ip, host, e) => neuS.run(t, ip, host, e.art, e.akt, e.wer || null, e.von || null, e.was || null, e.bytes || null, e.link || null, t, e.art, e.akt, e.von || null, e.was || null).changes;
// Von Version 0.7/0.8 noch gespeicherte Laufwerks-Anmeldungen aus dem Heimnetz entfernen
for (const a of ['10.', '192.168.', '127.', ...Array.from({ length: 16 }, (_, i) => `172.${16 + i}.`)]) D.db.prepare("DELETE FROM meldung WHERE art='anmeldung' AND von LIKE ? AND (was LIKE 'CIFS%' OR was LIKE 'SMB%' OR was LIKE 'NFS%' OR was LIKE 'AFP%')").run(a + '%');
// ---------- Export aus dem Protokoll-Center oder Hyper Backup (CSV) einlesen, für die Zeit vor dem Protokollversand ----------
function csv(x) {
  const k = x.slice(0, x.search(/[\r\n]|$/)), tz = [',', ';', '\t'].sort((a, b) => k.split(b).length - k.split(a).length)[0], R = []; let r = [], f = '', q = false;
  for (let i = 0; i < x.length; i++) { const c = x[i]; if (q) { if (c === '"') { if (x[i + 1] === '"') { f += c; i++; } else q = false; } else f += c; } else if (c === '"') q = true; else if (c === tz) { r.push(f); f = ''; } else if (c === '\n') { r.push(f.replace(/\r$/, '')); R.push(r); r = []; f = ''; } else f += c; }
  if (f || r.length) { r.push(f); R.push(r); } return R.filter(z => z.some(Boolean));
}
function zeitpunkt(s, us) {
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[T ,]+(\d{1,2}):(\d\d)(?::(\d\d))?/.exec(s), j, mo, t; if (m) [, j, mo, t] = m; else { m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})[T ,]+(\d{1,2}):(\d\d)(?::(\d\d))?/.exec(s); if (!m) return null; j = m[3]; [t, mo] = us ? [m[2], m[1]] : [m[1], m[2]]; }
  let h = +m[4]; if (/pm\b/i.test(s) && h < 12) h += 12; if (/am\b/i.test(s) && h === 12) h = 0; const d = new Date(+j, mo - 1, +t, h, +m[5], +(m[6] || 0)); return isNaN(d) ? null : Math.floor(d / 1000);
}
function einlesen(text) {
  const R = csv(String(text || '').replace(/^\uFEFF/, '')), i0 = R.slice(0, 10).findIndex(r => r.length > 2 && r.some(c => /^(time|date|zeit|datum|uhrzeit)/i.test(c.trim()))), fehler = t => Object.assign(new Error(t), { klar: true });
  if (i0 < 0) throw fehler('Das ist kein Protokoll-Export im Format CSV.'); const K = R[i0].map(c => c.trim()), sp = re => K.findIndex(c => re.test(c)), S1 = { t: sp(/^(time|date|zeit|datum|uhrzeit)/i), ip: sp(/\bip\b/i), wer: sp(/^(user|benutzer|nutzer|konto|account)/i), ev: sp(/^(event|ereignis|aktion|action)/i), gr: sp(/(size|größe)/i), was: sp(/(file ?name|dateiname|^name$|path|pfad)/i), log: sp(/^(log|protokoll)/i) };
  if (S1.ev < 0) throw fehler('Die Spalten sind nicht bekannt: ' + K.join(', ').slice(0, 200)); const Z = R.slice(i0 + 1), us = Z.some(r => { const m = /^(\d{1,2})\/(\d{1,2})\/\d{4}/.exec(r[S1.t] || ''); return (m && +m[2] > 12) || /\b[ap]m\b/i.test(r[S1.t] || ''); });
  let host = ''; try { host = new URL(require('./verbindung').conf().ch.url).hostname; } catch { /* ohne */ } const ip = D.get('protokoll', {}).ip || (U.geraete()[host] ? host : null); if (!ip) throw fehler('Es ist noch nicht bekannt, zu welchem NAS das Protokoll gehört. Bitte zuerst im NAS „Protokoll senden“ einschalten.');
  let n = 0, da = 0, x = 0; D.db.exec('BEGIN');
  try { for (const r of Z) {
    const t = zeitpunkt((r[S1.t] || '').trim(), us), v = k => (S1[k] < 0 ? '' : (r[S1[k]] || '').trim()); let e = null; if (!t) { x++; continue; }
    if (S1.ip >= 0 && S1.was >= 0) { const von = IP4.exec(v('ip'))?.[1] || null; if (!(/smb|cifs|windows|afp/i.test(v('log')) && intern(von))) e = freigabe({ art: 'datei', akt: aktion(v('ev')), was: v('was'), wer: v('wer'), von, bytes: groesse(v('gr')) }); }
    else e = /^\[[^\]]*\]\s*\[/.test(v('ev')) ? deuten(`Hyper_Backup: ${v('wer').replace(/[:[\]]/g, '') || 'SYSTEM'}: ${v('ev')}`) : deuten('Connection: ' + v('ev'));
    if (!e) { x++; continue; } neu(t, ip, 'Import', e) ? n++ : da++;
  } D.db.exec('COMMIT'); } catch (e) { D.db.exec('ROLLBACK'); throw e; }
  return { neu: n, vorhanden: da, ohne: x };
}
function zeile(z, quelle) {
  z = z.trim(); if (!z) return; const k = kopf(z.slice(0, 4000)); if (!k) { S.weg++; return; }
  const G = U.geraete(), nn = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, ''), h = nn(k.host.split('.')[0]), ip = G[quelle] ? quelle : Object.keys(G).find(i => h && [G[i].n, G[i].o].some(n => nn(n) === h)) || (intern(quelle) ? quelle : null), e = deuten(k.text);
  D.set('protokoll', { t: jetzt(), host: k.host, ip, n: (D.get('protokoll', {}).n || 0) + 1 }); S.roh.unshift(k.text.slice(0, 300)); S.roh.length = Math.min(S.roh.length, 15);
  if (!e) return; const t = Math.abs(k.d - Date.now()) < 2 * 864e5 ? Math.floor(k.d / 1000) : jetzt(); neu(t, ip, k.host, e);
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
  const v = c.t0 - 2400, b = c.t + 1800, o = {};
  const d = D.db.prepare("SELECT akt, wer, was, bytes, link FROM meldung WHERE art='datei' AND von=? AND ip=? AND t BETWEEN ? AND ? ORDER BY bytes DESC LIMIT 200").all(c.z, c.ip, v, b); if (d.length) o.dateien = { n: d.length, wer: [...new Set(d.map(x => x.wer).filter(Boolean))].slice(0, 3), liste: d.slice(0, 8).map(x => ({ akt: x.akt, was: x.was, b: x.bytes, wer: x.wer, link: !!x.link })), link: d.some(x => x.link) };
  const a = D.db.prepare("SELECT DISTINCT wer, was FROM meldung WHERE art='anmeldung' AND akt='ok' AND von=? AND ip=? AND t BETWEEN ? AND ? LIMIT 5").all(c.z, c.ip, c.t0 - 86400, b); if (a.length) o.benutzer = a;
  // Ohne Anmeldung derselben Adresse bleibt praktisch nur ein Freigabelink; gilt nur, wenn Anmeldungen in der Zeit auch erfasst wurden
  if (o.dateien && !a.length && !o.dateien.link && D.db.prepare("SELECT 1 FROM meldung WHERE art='anmeldung' AND ip=? AND t < ? LIMIT 1").get(c.ip, c.t0 - 86400)) o.ohne = true;
  if (!c.rein || c.gegen) { if (c.up > 2e7 && c.up > c.dn) { const s = laeufe(c.ip, v, c.t).filter(x => !x.lokal); if (s.length) o.sicherung = s.slice(0, 2).map(x => ({ was: x.was, a: x.a, e: x.e })); } }
  return Object.keys(o).length ? { ...c, x: o } : c;
}
const ARTEN = { aussen: `von IS NOT NULL AND ${['10.%', '192.168.%', '127.%', ...Array.from({ length: 16 }, (_, i) => `172.${16 + i}.%`)].map(a => `von NOT LIKE '${a}'`).join(' AND ')}`, datei: "art='datei'", anmeldung: "art='anmeldung'", sicherung: "art='sicherung'" };
function liste({ ip, z, art, q, von = 0, bis = 4e9, max = 60 }) {
  const w = ['t BETWEEN ? AND ?'], p = [von, bis]; if (ip) { w.push('ip=?'); p.push(ip); } if (z) { w.push('von=?'); p.push(z); } if (ARTEN[art]) w.push(ARTEN[art]);
  for (const x of String(q || '').slice(0, 100).split(/\s+/).filter(Boolean)) { w.push("(coalesce(wer,'') || ' ' || coalesce(was,'') || ' ' || coalesce(von,'')) LIKE ? ESCAPE '\\'"); p.push('%' + x.replace(/[%_\\]/g, '\\$&') + '%'); }
  return D.db.prepare(`SELECT t, ip, host, art, akt, wer, von, was, bytes, link FROM meldung WHERE ${w.join(' AND ')} ORDER BY t DESC, id DESC LIMIT ?`).all(...p, max);
}
// Alles, was das Protokoll über eine Gegenstelle weiß; ohne Treffer: seit wann überhaupt erfasst wird und wer sich aus demselben Adressbereich angemeldet hat
function adresse(ip, z, t0, t1) {
  const rows = liste({ ip, z, max: 50 }), seit = a => D.db.prepare('SELECT min(t) m FROM meldung WHERE art=? AND ip=?').get(a, ip).m, b = z.split('.').slice(0, 2).join('.') + '.%';
  const nah = D.db.prepare("SELECT wer, von, max(t) t FROM meldung WHERE art='anmeldung' AND akt='ok' AND ip=? AND von LIKE ? AND von<>? AND wer IS NOT NULL GROUP BY wer ORDER BY t DESC LIMIT 5").all(ip, b, z);
  // Freigabelinks und Proxys stehen mitunter unter einer anderen Adresse im Protokoll
  const zeitgleich = t0 > 0 && t1 >= t0 ? D.db.prepare("SELECT t, akt, wer, von, was, bytes, link FROM meldung WHERE art='datei' AND akt IN ('download','upload') AND ip=? AND von IS NOT ? AND t BETWEEN ? AND ? ORDER BY bytes DESC LIMIT 5").all(ip, z, t0 - 2400, t1 + 1800) : [];
  return { rows, nah, zeitgleich, anm: seit('anmeldung'), dat: seit('datei') };
}
module.exports = { einlesen, adresse, dazu, liste, stand: () => ({ port: PORT, fehler: S.fehler, unlesbar: S.weg, roh: S.roh, ...D.get('protokoll', {}) }) };
