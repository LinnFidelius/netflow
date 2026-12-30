// Eigene kleine Datenbank (node:sqlite): Konto, Einstellungen, Gerätenamen. Der Verkehr selbst liegt in ClickHouse auf der NAS.
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'netflow.sqlite'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, pw TEXT, role TEXT NOT NULL DEFAULT 'admin', locked INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS sessions (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, token TEXT UNIQUE NOT NULL, created_at TEXT DEFAULT (datetime('now')), last_seen TEXT DEFAULT (datetime('now')), ua TEXT, ip TEXT);
CREATE TABLE IF NOT EXISTS geraete (ip TEXT PRIMARY KEY, mac TEXT, name TEXT, eigen TEXT, typ TEXT, typ_eigen TEXT, netz TEXT, gesehen INTEGER);
CREATE TABLE IF NOT EXISTS netze (name TEXT PRIMARY KEY, subnetz TEXT);`);
const get = (k, d) => { const r = db.prepare('SELECT value FROM settings WHERE key=?').get(k); return r ? JSON.parse(r.value) : d; };
const set = (k, v) => db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, JSON.stringify(v));
// Zugangsdaten verschlüsselt ablegen; der Schlüssel liegt als eigene Datei daneben
const KF = path.join(DATA, 'schluessel');
if (!fs.existsSync(KF)) fs.writeFileSync(KF, crypto.randomBytes(32), { mode: 0o600 });
const KEY = fs.readFileSync(KF);
const enc = t => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv), b = Buffer.concat([c.update(t, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64'); };
const dec = s => { try { const b = Buffer.from(s, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); } catch { return ''; } };
module.exports = { db, DATA, get, set, enc, dec };
