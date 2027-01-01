// Bilder der Geräte: Produktfotos, die UniFi über die Gerätekennung zuordnet (u<Kennung>), selbst hochgeladene (e<Prüfsumme>) und Logos (l-<Name>).
// Alles liegt in der eigenen Datenbank, damit die tägliche Sicherung es mitnimmt und das Handy nichts von außen lädt.
const crypto = require('crypto'), D = require('./db'), LG = require('./logos'), M = require('./marken');
const QUELLE = process.env.BILD_QUELLE || 'https://static.ui.com/fingerprint/0/', MAX = 3e6, WOCHE = 6048e5;
D.db.exec('CREATE TABLE IF NOT EXISTS bilder (id TEXT PRIMARY KEY, typ TEXT NOT NULL, daten BLOB, at INTEGER NOT NULL)');
for (const [n, t] of [['foto', 'INTEGER'], ['bild', 'TEXT'], ['oui', 'TEXT']]) if (!D.db.prepare("SELECT 1 FROM pragma_table_info('geraete') WHERE name=?").get(n)) D.db.exec(`ALTER TABLE geraete ADD COLUMN ${n} ${t}`);
const lese = D.db.prepare('SELECT typ, daten, at FROM bilder WHERE id=?'), schreibe = D.db.prepare('INSERT INTO bilder(id,typ,daten,at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET typ=excluded.typ, daten=excluded.daten, at=excluded.at');
const ART = b => (b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : b.length > 40 && b.readUInt32LE(0) === 0x10000 ? 'image/x-icon' : b.subarray(0, 4).toString() === 'GIF8' ? 'image/gif' : null);
const laufend = new Map();
// Logos, die nur in der Suche erscheinen, bleiben im Arbeitsspeicher und landen nicht in der Datenbank
const nutzt = new Set(), kurz = new Map();
// Markenzeichen und Flaggen (SVG) sowie Symbole von Webseiten; ein Fehlschlag gilt eine Woche
async function ladeMarke(id) {
  let r = null; if (id[0] === 'w') r = await M.webseite(id.slice(2), ART);
  else { try { const a = await fetch(M.url(id), { signal: AbortSignal.timeout(10000) }); if (a.ok) { const t = await a.text(); if (/^\s*(<\?xml[^>]*>\s*)?<svg /.test(t) && t.length < 3e5) r = { typ: 'image/svg+xml', daten: Buffer.from(M.faerben(id, t)) }; } else if (a.status !== 404) return null; } catch { return null; } }
  schreibe.run(id, r ? r.typ : '', r ? r.daten : null, Date.now()); return r;
}
// Bild zu Anbieter (a), Domain (d) oder Land (f): das erste, das es gibt
async function zu(art, n, anb) { for (const id of art === 'f' ? ['f-' + n] : art === 'd' ? await M.domain(n, anb) : await M.anbieter(n)) { if (id[0] === 'l') nutzt.add(id); const b = await hole(id); if (b) return b; } return null; }
async function lade(id) {
  if (/^[swf]-/.test(id)) return ladeMarke(id);
  try { const r = await fetch(id[0] === 'l' ? LG.url(id) : QUELLE + id.slice(1) + '_257x257.png', { signal: AbortSignal.timeout(10000) }); if (r.status === 404 || r.status === 403) { schreibe.run(id, '', null, Date.now()); return null; } if (!r.ok) return null; const b = Buffer.from(await r.arrayBuffer()), t = ART(b); if (!t || b.length > MAX) { schreibe.run(id, '', null, Date.now()); return null; } if (id[0] === 'l' && !nutzt.has(id)) { kurz.set(id, { typ: t, daten: b }); if (kurz.size > 150) kurz.delete(kurz.keys().next().value); } else schreibe.run(id, t, b, Date.now()); return { typ: t, daten: b }; } catch { return null; }
}
async function hole(id) {
  const r = lese.get(id); if (r?.daten) return r; const k = kurz.get(id); if (k) { if (nutzt.has(id)) { schreibe.run(id, k.typ, k.daten, Date.now()); kurz.delete(id); } return k; } if (id[0] === 'e' || (r && Date.now() - r.at < WOCHE)) return null;
  if (!laufend.has(id)) laufend.set(id, lade(id).finally(() => laufend.delete(id))); return laufend.get(id);
}
function eigenes(url) {
  const m = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(url || ''), b = m && Buffer.from(m[1], 'base64'), t = b && ART(b); if (!t) throw new Error('Das Bild ist nicht lesbar.'); if (b.length > MAX) throw new Error('Das Bild ist zu groß.');
  const id = 'e' + crypto.createHash('sha256').update(b).digest('hex').slice(0, 16); schreibe.run(id, t, b, Date.now()); return id;
}
const aufraeumen = () => D.db.exec("DELETE FROM bilder WHERE id LIKE 'e%' AND id NOT IN (SELECT bild FROM geraete WHERE bild IS NOT NULL)");
const fehlt = () => new Set(D.db.prepare('SELECT id FROM bilder WHERE daten IS NULL').all().map(x => x.id));
module.exports = { zu, nutzt, hole, eigenes, aufraeumen, fehlt };
