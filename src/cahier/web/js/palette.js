// The command palette (Ctrl+Shift+P): every command, the app's own and the plugins', searchable by
// name. Commands come from the registry (registry.js); running one is N.commands.run.
(function (N) {
  // Every command, the app's own and the plugins', searchable by name (Ctrl+Shift+P).
  N.app.openPalette = function () {
    if (document.querySelector('.palette-backdrop')) return;
    N.ui.closeTransient();
    const ctx = { inEditor: false, inInput: false };
    const all = N.commands.all().filter((c) => c.run && c.palette !== false && !c.describe && c.title);
    const backdrop = N.el('<div class="palette-backdrop"><div class="palette" role="dialog" aria-label="Command Palette">' +
      '<div class="palette-search">' + N.icon('command') + '<input type="text" placeholder="Type a command" spellcheck="false" autocomplete="off" aria-label="Command"></div>' +
      '<div class="palette-list" role="listbox"></div></div></div>');
    document.getElementById('overlay-root').appendChild(backdrop);
    N.ui.movable(backdrop.querySelector('.palette'));
    const input = backdrop.querySelector('input');
    const listEl = backdrop.querySelector('.palette-list');
    const before = document.activeElement;
    let items = [];
    let index = 0;
    const sourceName = (c) => {
      if (c.source === 'core') return '';
      const info = N.plugins.info(c.source);
      return info ? info.name : c.source;
    };
    // Words in order, each the start of a word in the title or anywhere in it: "ch li" finds Checklist.
    const score = (c, q) => {
      const t = c.title.toLowerCase();
      if (!q) return 1;
      if (t.startsWith(q)) return 3;
      if (t.split(/\s+/).some((w) => w.startsWith(q))) return 2;
      let at = 0;
      for (const part of q.split(/\s+/)) {
        const i = t.indexOf(part, at);
        if (i < 0) return 0;
        at = i + part.length;
      }
      return 1;
    };
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      items = all.map((c) => [c, score(c, q)]).filter(([, sc]) => sc > 0).sort((a, b) => b[1] - a[1]).map(([c]) => c).slice(0, 60);
      index = Math.min(index, Math.max(0, items.length - 1));
      // html-safe: the index is a number; titles, sources and keys below go through N.esc
      listEl.innerHTML = items.length ? items.map((c, i) => `<div class="palette-item${i === index ? ' active' : ''}" role="option" data-i="${i}">` + // html-safe: see above
        `<span class="palette-icon">${N.icon(c.icon || 'command')}</span><span class="palette-title">${N.esc(c.title)}</span>` +
        `${sourceName(c) ? `<span class="palette-source">${N.esc(sourceName(c))}</span>` : ''}` +
        `${c.keys.length ? `<kbd>${N.esc(c.keys[0])}</kbd>` : ''}</div>`).join('')
        : '<div class="palette-empty">No commands found</div>';
      const active = listEl.querySelector('.active');
      if (active) active.scrollIntoView({ block: 'nearest' });
    };
    const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey, true); };
    const run = async (c) => {
      close();
      if (before && before.focus) before.focus({ preventScroll: true });
      try { await N.commands.run(c.id, ctx); } catch (err) { N.send('log', `command ${c.id} failed`, String(err)); }
    };
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); index = Math.min(items.length - 1, index + 1); draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); index = Math.max(0, index - 1); draw(); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (items[index]) run(items[index]); }
    }
    document.addEventListener('keydown', onKey, true);
    input.addEventListener('input', () => { index = 0; draw(); });
    listEl.addEventListener('mousedown', (e) => e.preventDefault());
    listEl.addEventListener('click', (e) => { const row = e.target.closest('[data-i]'); if (row) run(items[+row.dataset.i]); });
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
    draw();
    requestAnimationFrame(() => input.focus());  // once it is laid out
  };
})(window.N = window.N || {});
