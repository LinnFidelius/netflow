// Auge zum Aufdecken in allen Passwortfeldern (30.12.2026, in allen Apps identisch, Änderungen immer überall).
// Rüstet input[type=password] von selbst um, auch später eingefügte Felder. Gespeicherte Werte kommen vom Server nur als Punkte (••••);
// dort gibt es nichts aufzudecken, das Auge erscheint erst beim Neueintippen.
(() => {
  const css = document.createElement('style');
  css.textContent = '.pwe{position:relative;display:block;flex:1 1 auto;width:100%;min-width:0}.pwe>input.pwi{width:100%;padding-right:46px!important}'
    + 'button.pwb{position:absolute;right:2px;top:0;bottom:0;margin:auto 0;width:42px;height:40px;min-width:0;min-height:0;padding:0;border:0;background:none;box-shadow:none;color:inherit;opacity:.65;display:flex;align-items:center;justify-content:center;cursor:pointer;-webkit-tap-highlight-color:transparent}'
    + 'button.pwb:hover,button.pwb:focus-visible{opacity:1}button.pwb[hidden]{display:none}button.pwb svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}.pwi::-ms-reveal{display:none}';
  document.head.appendChild(css);
  const AUGE = '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>';
  const svg = zu => `<svg viewBox="0 0 24 24" aria-hidden="true">${AUGE}${zu ? '' : '<path d="M4 4l16 16"/>'}</svg>`;
  function rueste(i) {
    if (i.classList.contains('pwi') || !i.parentNode) return;
    const w = document.createElement('span'), b = document.createElement('button'), fokus = document.activeElement === i;
    w.className = 'pwe'; b.type = 'button'; b.className = 'pwb'; b.tabIndex = -1; i.classList.add('pwi'); i.dataset.noclr = '1'; i.dataset.skip = '1'; i.setAttribute('autocapitalize', 'off'); i.spellcheck = false;
    i.parentNode.insertBefore(w, i); if (w.moveBefore) try { w.moveBefore(i, null); } catch { w.appendChild(i); } else w.appendChild(i);
    w.appendChild(b); if (fokus && document.activeElement !== i) i.focus({ preventScroll: true });
    const zeige = () => { const auf = i.type === 'text'; b.innerHTML = svg(!auf); b.title = auf ? 'Passwort verbergen' : 'Passwort anzeigen'; b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', auf); };
    const maske = () => { b.hidden = /^•+/.test(i.value); if (b.hidden && i.type === 'text') { i.type = 'password'; zeige(); } };
    b.addEventListener('pointerdown', e => e.preventDefault()); b.addEventListener('mousedown', e => e.preventDefault()); // Tastatur bleibt offen, Schreibmarke bleibt stehen
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); const s = i.selectionStart, z = i.selectionEnd, f = document.activeElement === i; i.type = i.type === 'text' ? 'password' : 'text'; zeige(); if (f && s !== null) try { i.setSelectionRange(s, z); } catch {} });
    i.addEventListener('input', maske); if (i.form) i.form.addEventListener('submit', () => { i.type = 'password'; zeige(); }, true); // beim Absenden wieder verdeckt, damit der Passwortmanager das Feld erkennt
    zeige(); maske();
  }
  const suche = n => { if (n.nodeType !== 1) return; if (n.matches('input[type=password]')) rueste(n); else n.querySelectorAll('input[type=password]').forEach(rueste); };
  new MutationObserver(l => { for (const m of l) m.addedNodes.forEach(suche); }).observe(document.documentElement, { childList: true, subtree: true });
  suche(document.documentElement);
})();
