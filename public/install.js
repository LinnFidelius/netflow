// Installationshinweis (01.01.2027, in allen Apps identisch, Änderungen immer überall): Die App schlägt das Installieren selbst vor statt Chrome.
// Der Browser meldet „beforeinstallprompt“ nur, wenn die App auf dem Gerät nicht installiert ist. „Nein“ gilt, bis die App einmal installiert war;
// nach dem Entfernen kommt der Hinweis also wieder. Die Karte schwebt über der Navigation und eventuellen Leisten darüber, verschiebt nichts und
// ist nur zu sehen, wenn die Navigation frei liegt (angemeldet, kein Fenster offen, keine Eingabe). Einbindung: <script src="/install.js" data-name="App">
(() => {
  const NAME = document.currentScript?.dataset.name || document.title, KEY = 'install_nein', root = document.documentElement;
  const mem = { get: () => { try { return localStorage.getItem(KEY); } catch { return null; } }, set: v => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* ohne Speicher gilt „Nein“ bis zum Schließen */ } } };
  if (['standalone', 'fullscreen', 'minimal-ui'].some(m => matchMedia(`(display-mode:${m})`).matches) || navigator.standalone === true) mem.set('');
  let evt = null, el = null, zu = false, uhr = 0;
  const css = document.createElement('style');
  css.textContent = '.inst{position:fixed;left:12px;right:12px;max-width:560px;margin:0 auto;z-index:29;box-sizing:border-box;display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:18px;background:linear-gradient(180deg,#2a3249,#151a28);color:#fff;font-size:14px;line-height:1.3;box-shadow:inset 0 1px 0 rgba(255,255,255,.14),0 12px 28px -12px rgba(21,26,40,.75)}'
    + '.inst[hidden]{display:none}.inst img{width:36px;height:36px;border-radius:9px;flex:none}.inst span{flex:1;min-width:0}'
    + '.inst button{flex:none;min-height:38px;margin:0;padding:0 14px;border:0;border-radius:19px;font:inherit;font-weight:600;cursor:pointer;box-shadow:none}.inst .ja{background:#9AC1E4;color:#16181d}.inst .nein{background:none;color:#fff;padding:0 8px}@media print{.inst{display:none}}';
  document.head.appendChild(css);
  const vis = n => n.getClientRects().length > 0;
  // Unterkante der Karte in Bildschirmpunkten, 0 = gerade nicht zeigen
  function platz() {
    const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a?.isContentEditable) return 0;
    const nav = [...document.querySelectorAll('nav.bottom,#nav,#bnav,#app>nav,[data-areas]')].find(vis); if (!nav) return 0;
    const r = nav.getBoundingClientRect(), x = innerWidth / 2;
    if (!nav.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) return 0;
    let y = r.top > innerHeight / 2 ? r.top : innerHeight - 8;
    for (let i = 0; i < 4; i++) {
      let n = document.elementFromPoint(x, y - 12), b = null;
      for (; n && n !== document.body && n !== root; n = n.parentElement) if (/fixed|sticky/.test(getComputedStyle(n).position)) { const q = n.getBoundingClientRect(); if (q.height < innerHeight / 3 && q.top < y && q.top > innerHeight / 3) b = q; }
      if (!b) break; y = b.top;
    }
    return y - 8;
  }
  function pruefe() {
    if (!evt || zu || mem.get()) return weg();
    if (el) el.style.pointerEvents = 'none'; // sonst misst die Karte sich selbst
    const y = platz(); if (el) el.style.pointerEvents = '';
    if (!y) { if (el) el.hidden = true; return; }
    if (!el) {
      el = document.createElement('div'); el.className = 'inst'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'App installieren');
      const img = document.createElement('img'), t = document.createElement('span'), ja = document.createElement('button'), nein = document.createElement('button');
      img.src = document.querySelector('link[rel=apple-touch-icon]')?.href || ''; img.alt = '';
      t.textContent = `${NAME} als App installieren?`;
      ja.type = nein.type = 'button'; ja.className = 'ja'; ja.textContent = 'Installieren'; nein.className = 'nein'; nein.textContent = 'Nein';
      ja.onclick = e => { e.stopPropagation(); frage(); }; nein.onclick = e => { e.stopPropagation(); zu = true; mem.set('1'); weg(); };
      el.append(img, t, nein, ja); document.body.appendChild(el);
    }
    const z = parseFloat(getComputedStyle(root).zoom) || 1, b = Math.round((innerHeight - y) / z) + 'px';
    if (el.style.bottom !== b) el.style.bottom = b;
    el.hidden = false; // liegt eine Seite darüber (z. B. Mehr in Docs), nicht halb dahinter stehen lassen
    const k = el.getBoundingClientRect(); if (!el.contains(document.elementFromPoint(k.left + k.width / 2, k.top + k.height / 2))) el.hidden = true;
  }
  function weg() { el?.remove(); el = null; clearInterval(uhr); uhr = 0; }
  // Installationsfenster des Browsers öffnen; true = installiert, false = abgebrochen, null = nicht möglich
  async function frage() {
    if (!evt) return null; const e = evt; evt = null; zu = true; weg();
    try { await e.prompt(); return (await e.userChoice).outcome === 'accepted'; } catch { return null; }
  }
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); evt = e; if (!zu && !mem.get() && !uhr) { uhr = setInterval(pruefe, 400); pruefe(); } });
  addEventListener('appinstalled', () => { evt = null; zu = true; mem.set(''); weg(); });
  addEventListener('click', () => { if (uhr) setTimeout(pruefe, 30); }, true);
  addEventListener('resize', () => { if (uhr) pruefe(); });
  window.INSTALL = { bereit: () => !!evt, frage };
})();
