// Pickers: a search field over a list, chosen with the arrow keys and Enter. The command palette
// (Ctrl+Shift+P) is one: every command, the app's own and the plugins'. N.ui.pickNote is another, for
// Link to Note
// and for plugins that open notes.
(function (N) {
  // Words in order, each the start of a word in the text or anywhere in it: "ch li" finds Checklist.
  N.ui.matchScore = (text, q) => {
    const t = text.toLowerCase();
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

  // opts: { label, placeholder, icon, empty, items(query) -> [{ title, icon, detail, key, value }] }.
  // Resolves to the chosen item's value, or null when closed. Focus goes back where it was before.
  N.ui.pick = function (opts) {
    document.querySelectorAll('.palette-backdrop').forEach((b) => b.remove());
    N.ui.closeTransient();
    return new Promise((resolve) => {
      const backdrop = N.el(`<div class="palette-backdrop"><div class="palette" role="dialog" aria-label="${N.esc(opts.label)}">` +
        `<div class="palette-search">${N.icon(opts.icon || 'command')}<input type="text" placeholder="${N.esc(opts.placeholder)}" spellcheck="false" autocomplete="off" aria-label="${N.esc(opts.label)}"></div>` +
        '<div class="palette-list" role="listbox"></div></div></div>');
      document.getElementById('overlay-root').appendChild(backdrop);
      N.ui.movable(backdrop.querySelector('.palette'));
      const input = backdrop.querySelector('input');
      const listEl = backdrop.querySelector('.palette-list');
      const before = document.activeElement;
      let items = [];
      let index = 0;
      const draw = () => {
        items = opts.items(input.value.trim().toLowerCase(), input.value.trim()).slice(0, 60);
        index = Math.min(index, Math.max(0, items.length - 1));
        // html-safe: the index is a number; titles, details and keys below go through N.esc
        listEl.innerHTML = items.length ? items.map((c, i) => `<div class="palette-item${i === index ? ' active' : ''}" role="option" data-i="${i}">` + // html-safe: see above
          `<span class="palette-icon">${N.icon(c.icon || opts.icon || 'command')}</span><span class="palette-title">${N.esc(c.title)}</span>` +
          `${c.detail ? `<span class="palette-source">${N.esc(c.detail)}</span>` : ''}` +
          `${c.key ? `<kbd>${N.esc(c.key)}</kbd>` : ''}</div>`).join('')
          : `<div class="palette-empty">${N.esc(opts.empty || 'Nothing found')}</div>`;
        const active = listEl.querySelector('.active');
        if (active) active.scrollIntoView({ block: 'nearest' });
      };
      const close = (value) => {
        backdrop.remove();
        document.removeEventListener('keydown', onKey, true);
        if (before && before.focus) before.focus({ preventScroll: true });
        resolve(value);
      };
      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); index = Math.min(items.length - 1, index + 1); draw(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); index = Math.max(0, index - 1); draw(); }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (items[index]) close(items[index].value); }
      }
      document.addEventListener('keydown', onKey, true);
      input.addEventListener('input', () => { index = 0; draw(); });
      listEl.addEventListener('mousedown', (e) => e.preventDefault());
      listEl.addEventListener('click', (e) => { const row = e.target.closest('[data-i]'); if (row) close(items[+row.dataset.i].value); });
      backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(null); });
      if (opts.query) input.value = opts.query;
      draw();
      requestAnimationFrame(() => input.focus());  // once it is laid out
    });
  };

  // A note of this computer, by title. With create: true, a title that no note has can be chosen too,
  // as { create: title }. Resolves to { id } or { create } or null.
  N.ui.pickNote = function (opts = {}) {
    const notes = () => Array.from(N.state.notes.values()).filter((n) => !n.deletedAt && !n.source && !n.locked);
    const folder = (n) => { const f = N.state.folders.find((x) => x.id === n.folderId); return f ? f.name : ''; };
    return N.ui.pick({
      label: opts.label || 'Choose a Note', placeholder: opts.placeholder || 'Note title', icon: 'note', query: opts.query,
      empty: 'No notes with that title',
      items(q, typed) {
        const found = notes().map((n) => [n, N.ui.matchScore(n.title || 'New Note', q)]).filter(([, s]) => s > 0)
          .sort((a, b) => b[1] - a[1] || b[0].updatedAt - a[0].updatedAt)
          .map(([n]) => ({ title: n.title || 'New Note', detail: folder(n), value: { id: n.id } }));
        if (opts.create && typed && !notes().some((n) => (n.title || '').toLowerCase() === q)) {
          found.push({ title: `New Note “${typed}”`, icon: 'compose', value: { create: typed } });
        }
        return found;
      },
    });
  };

  // Link to Note: a link at the caret (or in place of the selection) to a note picked by title, or to a
  // new one with the title typed.
  N.app.linkToNote = async function () {
    const range = N.editor.saveRange();
    const picked = await N.ui.pickNote({ label: 'Link to Note', placeholder: 'Link to a note', create: true, query: N.editor.selectedText() });
    if (!picked) { N.editor.internals.useRange(range); return; }  // closed without a choice: back to writing
    let target = N.state.notes.get(picked.id);
    if (!picked.id) {
      const current = N.app.currentNote();
      target = await N.app.createNote({ title: picked.create, folderId: current ? current.folderId : undefined });
    }
    N.editor.insertHtml(N.convert.noteLinkHtml(target.id, target.title || picked.create || 'New Note') + ' ', range);
    N.editor.changed();
  };

  N.app.openPalette = async function () {
    if (document.querySelector('.palette-backdrop')) return;
    const all = N.commands.all().filter((c) => c.run && c.palette !== false && !c.describe && c.title);
    const sourceName = (c) => {
      if (c.source === 'core') return '';
      const info = N.plugins.info(c.source);
      return info ? info.name : c.source;
    };
    const id = await N.ui.pick({
      label: 'Command Palette', placeholder: 'Type a command', icon: 'command', empty: 'No commands found',
      items: (q) => all.map((c) => [c, N.ui.matchScore(c.title, q)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1])
        .map(([c]) => ({ title: c.title, icon: c.icon, detail: sourceName(c), key: c.keys[0], value: c.id })),
    });
    if (id == null) return;
    try { await N.commands.run(id, { inEditor: false, inInput: false }); } catch (err) { N.send('log', `command ${id} failed`, String(err)); }
  };
})(window.N = window.N || {});
