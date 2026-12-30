// Anmeldung: ein Konto (Linn), scrypt, Sitzungen als „Angemeldete Geräte“, Login-Bremse
const crypto = require('crypto');
const { db } = require('./db');

const COOKIE = 'nf_sess';
const MAX_AGE = 400 * 24 * 3600; // Sitzungen bleiben lange gültig (App am Handy)

function hashPw(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return 'scrypt$' + salt.toString('hex') + '$' + h.toString('hex');
}
function checkPw(pw, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, s, h] = stored.split('$');
  const calc = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(calc, Buffer.from(h, 'hex'));
}
const sha = t => crypto.createHash('sha256').update(t).digest('hex');

function parseCookies(req) {
  const out = {}; (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return out;
}
function clientIp(req) { return (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || ''; }

function sessionUser(req) {
  const t = parseCookies(req)[COOKIE];
  if (!t) return null;
  const s = db.prepare('SELECT s.id sid, u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?').get(sha(t));
  if (!s || s.locked) return null;
  db.prepare("UPDATE sessions SET last_seen=datetime('now') WHERE id=?").run(s.sid);
  return { id: s.id, name: s.name, role: s.role, sid: s.sid };
}

// Login-Bremse je IP
const fails = new Map();
function bremse(ip) {
  const f = fails.get(ip); if (!f) return 0;
  const wait = f.until - Date.now(); return wait > 0 ? Math.ceil(wait / 1000) : 0;
}
function fehlversuch(ip) {
  const f = fails.get(ip) || { n: 0, until: 0 }; f.n++;
  if (f.n >= 5) f.until = Date.now() + Math.min(3600, 30 * Math.pow(2, f.n - 5)) * 1000;
  fails.set(ip, f);
}

function login(req, res, name, pw) {
  const ip = clientIp(req);
  const w = bremse(ip); if (w) return { error: `Zu viele Fehlversuche. Bitte in ${w} s erneut versuchen.`, status: 429 };
  const u = db.prepare('SELECT * FROM users WHERE lower(name)=lower(?)').get(String(name || '').trim());
  if (!u || !u.pw) { fehlversuch(ip); return { error: u ? 'Für dieses Konto ist noch kein Passwort gesetzt (siehe Anleitung).' : 'Name oder Passwort falsch.', status: 401 }; }
  if (u.locked) return { error: 'Konto gesperrt.', status: 403 };
  if (!checkPw(String(pw || ''), u.pw)) { fehlversuch(ip); return { error: 'Name oder Passwort falsch.', status: 401 }; }
  fails.delete(ip);
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions(user_id,token,ua,ip) VALUES(?,?,?,?)').run(u.id, sha(token), String(req.headers['user-agent'] || '').slice(0, 300), ip);
  const secure = (req.headers['x-forwarded-proto'] === 'https') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}${secure}`);
  return { ok: true, user: { name: u.name, role: u.role } };
}
function logout(req, res) {
  const t = parseCookies(req)[COOKIE];
  if (t) db.prepare('DELETE FROM sessions WHERE token=?').run(sha(t));
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}
function changePw(user, oldPw, newPw) {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
  if (!checkPw(String(oldPw || ''), u.pw)) return { error: 'Das bisherige Passwort stimmt nicht.' };
  if (String(newPw || '').length < 8) return { error: 'Das neue Passwort braucht mindestens 8 Zeichen.' };
  db.prepare('UPDATE users SET pw=? WHERE id=?').run(hashPw(newPw), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id=? AND id<>?').run(u.id, user.sid);
  return { ok: true };
}
function setPassword(name, pw) {
  let u = db.prepare('SELECT * FROM users WHERE lower(name)=lower(?)').get(name);
  if (!u) { db.prepare("INSERT INTO users(name,role) VALUES(?, 'admin')").run(name); u = db.prepare('SELECT * FROM users WHERE name=?').get(name); }
  db.prepare('UPDATE users SET pw=?, locked=0 WHERE id=?').run(hashPw(pw), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
}

module.exports = { sessionUser, login, logout, changePw, setPassword, clientIp };
