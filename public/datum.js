/* Kalender und Scrollrad statt der Systemauswahl (Bedienelemente-Katalog 1 und 4). In Tanken und Haushaltsbuch identisch, Vorbild Tasting.
   Rüstet jedes <input type="date"> und <input type="time"> von selbst um: Das Feld bleibt mit value, change und .hide wie bisher nutzbar,
   zu sehen ist ein Knopf. DATUM.push(el, onClose) legt das Fenster auf den Fensterstapel der App (Zurück-Geste, Esc) und liefert close().
   data-must = Pflichtfeld ohne „Leeren“, data-kurz = Anzeige ohne Wochentag (enge Zeilen). */
(function () {
  const p2 = n => String(n).padStart(2, '0'), today = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
  const DESC = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const I = d => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const CAL = 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', CLK = 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4.500l3 2', L = 'M15 5l-7 7 7 7', R = 'M9 5l7 7-7 7';
  const text = (v, time, kurz) => { if (!v) return ''; if (time) return v.slice(0, 5) + ' Uhr'; const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('de-DE', { weekday: kurz ? undefined : 'short', day: '2-digit', month: '2-digit', year: 'numeric' }); };
  function up(inp) {
    if (inp.dataset.dk) return; inp.dataset.dk = '1'; const time = inp.type === 'time';
    const w = document.createElement('span'); w.className = 'dkf'; const b = document.createElement('button'); b.type = 'button'; b.className = 'dkb ' + (inp.classList.contains('in') ? 'in' : '');
    inp.parentNode.insertBefore(w, inp); w.append(b, inp); inp.tabIndex = -1; inp.setAttribute('aria-hidden', 'true');
    const lab = inp.closest('div, .fld'), name = (lab && lab.querySelector('label, span:not(.dkf)') || {}).textContent || (time ? 'Uhrzeit' : 'Datum');
    const show = () => { const v = DESC.get.call(inp); b.innerHTML = `<span class="${v ? '' : 'no'}">${text(v, time, inp.dataset.kurz != null) || 'wählen'}</span>${I(time ? CLK : CAL)}`; b.setAttribute('aria-label', `${name.trim()}: ${text(v, time) || 'wählen'}`); b.disabled = inp.disabled; w.style.display = inp.classList.contains('hide') || inp.classList.contains('hidden') ? 'none' : ''; };
    Object.defineProperty(inp, 'value', { configurable: true, get() { return DESC.get.call(this); }, set(v) { DESC.set.call(this, v); show(); } });
    if (inp.style.marginTop) w.style.marginTop = inp.style.marginTop;
    new MutationObserver(show).observe(inp, { attributes: true, attributeFilter: ['class', 'disabled', 'value'] });
    b.onclick = e => { e.preventDefault(); e.stopPropagation(); pick(inp, b, time); }; show();
  }
  function wheel(n, cur, label) { let h = ''; for (let r = 0; r < 5; r++) for (let i = 0; i < n; i++) h += `<div>${p2(i)}</div>`; return `<div class="dkc"><small>${label}</small><div class="dkw" data-n="${n}" data-cur="${cur}" tabindex="0" role="spinbutton" aria-label="${label}">${h}</div></div>`; }
  function wheelOn(w) { const H = 40, n = +w.dataset.n, at = () => Math.round(w.scrollTop / H); let t; w.scrollTop = (2 * n + +w.dataset.cur) * H;
    /* endlos: nach dem Auslaufen lautlos in die mittlere Runde zurück */
    w.addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(() => { const k = at(), i = ((k % n) + n) % n; if (k < n || k >= 4 * n) w.scrollTop = (2 * n + i) * H; }, 120); }, { passive: true });
    w.addEventListener('click', e => { const k = [...w.children].indexOf(e.target); if (k >= 0) w.scrollTo({ top: k * H, behavior: 'smooth' }); });
    w.addEventListener('keydown', e => { const s = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (s) { e.preventDefault(); w.scrollTop = (at() + s) * H; } });
    w.val = () => ((at() % n) + n) % n; }
  function pick(inp, btn, time) {
    if (document.querySelector('.dkbg')) return; const bg = document.createElement('div'); bg.className = 'dkbg'; bg.innerHTML = '<div class="dkp" role="dialog" aria-modal="true"></div>'; document.body.append(bg); const el = bg.firstChild;
    const close = window.DATUM && window.DATUM.push ? window.DATUM.push(bg, () => bg.remove()) : () => bg.remove();
    bg.addEventListener('mousedown', e => e.stopPropagation()); bg.addEventListener('click', e => { e.stopPropagation(); if (e.target === bg) close(); });
    const set = v => { inp.value = v; ['input', 'change'].forEach(n => inp.dispatchEvent(new Event(n, { bubbles: true }))); close(); };
    const cur = inp.value, clr = !inp.required && inp.dataset.must == null && cur ? '<button type="button" data-k="clr">Leeren</button>' : '';
    if (time) { const n = new Date(), [h, m] = (cur || `${p2(n.getHours())}:${p2(n.getMinutes())}`).split(':').map(Number);
      el.innerHTML = `<div class="dkt"><i></i>${wheel(24, h, 'Std')}<b>:</b>${wheel(60, m, 'Min')}</div><div class="dkx">${clr}<button type="button" data-k="now">Jetzt</button><button type="button" class="pri" data-k="ok">Übernehmen</button></div>`; el.querySelectorAll('.dkw').forEach(wheelOn);
      el.onclick = e => { const k = (e.target.closest('[data-k]') || { dataset: {} }).dataset.k, [a, b] = el.querySelectorAll('.dkw'); if (k === 'clr') set(''); else if (k === 'now') { const d = new Date(); set(`${p2(d.getHours())}:${p2(d.getMinutes())}`); } else if (k === 'ok') set(`${p2(a.val())}:${p2(b.val())}`); }; }
    else { const s = (cur || today()).split('-').map(Number); let y = s[0], m = s[1] - 1; const mn = inp.min, mx = inp.max;
      const draw = () => { const lead = (new Date(y, m, 1).getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate(), td = today(); let c = '<span></span>'.repeat(lead);
        for (let d = 1; d <= days; d++) { const k = `${y}-${p2(m + 1)}-${p2(d)}`; c += `<button type="button" data-d="${k}" class="${k === cur ? 'on' : ''}${k === td ? ' td' : ''}"${(mn && k < mn) || (mx && k > mx) ? ' disabled' : ''}>${d}</button>`; } c += '<span></span>'.repeat(42 - lead - days);
        el.innerHTML = `<div class="dkh"><button type="button" data-m="-12" aria-label="Voriges Jahr">${I(L)}${I(L)}</button><button type="button" data-m="-1" aria-label="Voriger Monat">${I(L)}</button><b>${new Date(y, m, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</b><button type="button" data-m="1" aria-label="Nächster Monat">${I(R)}</button><button type="button" data-m="12" aria-label="Nächstes Jahr">${I(R)}${I(R)}</button></div><div class="dkg wd">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(x => `<span>${x}</span>`).join('')}</div><div class="dkg">${c}</div><div class="dkx">${clr}<button type="button" data-k="now">Heute</button></div>`; };
      el.onclick = e => { const q = e.target.closest('button'); if (!q) return; const d = q.dataset; if (d.m) { const n = new Date(y, m + +d.m, 1); y = n.getFullYear(); m = n.getMonth(); draw(); } else if (d.d) set(d.d); else if (d.k === 'clr') set(''); else if (d.k === 'now') set(today()); }; draw(); }
    const r = btn.getBoundingClientRect(), z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1, W = Math.min(340, innerWidth / z - 24), h = el.offsetHeight, vh = innerHeight / z; el.style.width = W + 'px';
    el.style.left = Math.max(12, Math.min(r.left / (CSS.supports('zoom', '1') ? z : 1), innerWidth / z - W - 12)) + 'px'; const top = r.bottom / z + 6; el.style.top = Math.max(8, top + h > vh - 8 ? r.top / z - h - 6 : top) + 'px'; if (parseFloat(el.style.top) + h > vh - 8) el.style.top = Math.max(8, vh - h - 8) + 'px';
  }
  const st = document.createElement('style'); st.textContent = `.dkf{display:block;position:relative;min-width:0;flex:1 1 auto}.dkf>input{position:absolute!important;left:50%;bottom:0;width:1px!important;height:1px!important;min-height:0!important;opacity:0!important;pointer-events:none!important;padding:0!important;border:0!important}
.dkb{display:flex!important;align-items:center;justify-content:space-between;gap:8px;width:100%;min-height:44px;padding:9px 12px;border:0;border-radius:14px;background:var(--input);color:inherit;font:inherit;font-size:16px;text-align:left;cursor:pointer;box-sizing:border-box}.dkb span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dkb .no{color:var(--faint)}.dkb svg{flex:none;opacity:.7}.dkb:disabled{opacity:.5}
.dkbg{position:fixed;inset:0;z-index:9000;background:rgba(16,20,32,.28);touch-action:none}.dkp{position:fixed;background:var(--card,var(--panel));color:var(--fg,var(--text));border-radius:20px;padding:14px;box-shadow:0 14px 40px rgba(0,0,0,.3);box-sizing:border-box}
.dkh{display:flex;align-items:center;gap:2px;margin-bottom:6px}.dkh b{flex:1;text-align:center;font-size:15px}.dkp button{border:0;background:none;color:inherit;font:inherit;cursor:pointer}.dkh button{height:38px;min-width:34px;display:inline-flex;align-items:center;justify-content:center;padding:0;border-radius:12px}.dkh svg+svg{margin-left:-11px}
.dkg{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center}.dkg.wd span{font-size:12px;color:var(--faint);padding:2px 0}.dkg button{width:38px;height:38px;margin:0 auto;border-radius:50%;padding:0;font-size:15px}.dkg button.td{box-shadow:inset 0 0 0 1px var(--faint)}.dkg button.on{background:#5B9BD5;color:#16181d;font-weight:600}.dkg button:disabled{opacity:.3}.dkg:not(.wd)>span{height:38px}
.dkx{display:flex;gap:8px;margin-top:10px}.dkx button{flex:1;height:42px;border-radius:21px;background:var(--input);font-weight:600;font-size:14.5px}.dkx .pri{flex:2;background:#5B9BD5;color:#16181d}
.dkt{position:relative;display:flex;justify-content:center;align-items:flex-end;gap:10px}.dkt>b{height:200px;line-height:200px;font-size:22px}.dkt>i{position:absolute;left:0;right:0;bottom:80px;height:40px;border-radius:12px;background:var(--input)}.dkc{text-align:center;position:relative}.dkc small{display:block;color:var(--faint);padding-bottom:4px}.dkw{height:200px;width:84px;overflow-y:auto;scroll-snap-type:y mandatory;padding:80px 0;box-sizing:border-box;scrollbar-width:none;overscroll-behavior:contain;touch-action:pan-y;outline:0;-webkit-mask:linear-gradient(transparent,#000 35%,#000 65%,transparent);mask:linear-gradient(transparent,#000 35%,#000 65%,transparent)}.dkw::-webkit-scrollbar{display:none}.dkw div{height:40px;line-height:40px;font-size:21px;scroll-snap-align:center;font-variant-numeric:tabular-nums;cursor:pointer}`;
  document.head.append(st);
  const scan = r => { if (r.nodeType !== 1) return; if (r.matches('input[type=date],input[type=time]')) up(r); r.querySelectorAll('input[type=date],input[type=time]').forEach(up); };
  new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(scan))).observe(document.documentElement, { childList: true, subtree: true });
  if (document.body) scan(document.body); window.DATUM = window.DATUM || {}; window.DATUM.scan = scan;
})();
