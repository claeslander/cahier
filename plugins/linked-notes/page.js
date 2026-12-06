// Linked Notes, in Cahier's own page (a native plugin's page code: trusted, see plugin.json). Links
// between notes as in a personal wiki: [[ links to a note, the notes that link here are listed under a
// note, and the graph shows them all. The links are the core's (N.convert.noteLinkHtml); this plugin
// makes them easy to make and to follow. plugin.py reads them from the notes.
(function (N) {
  const ID = 'io.github.claeslander.cahier.links';
  const call = (method, ...args) => N.call(`plugin.${ID}.${method}`, ...args);
  const titleOf = (id) => { const n = N.state.notes.get(id); return (n && n.title) || 'New Note'; };
  const editable = () => N.editor.isMounted() && !N.editor.isReadOnly();

  // ------------------------------------------------------------ [[ links

  // The note a [[ link goes to: one picked, or a new one with the title typed.
  async function chooseNote(query) {
    const picked = await N.ui.pickNote({ label: 'Link to Note', placeholder: 'Link to a note', create: true, query });
    if (!picked) return null;
    if (picked.id) return { id: picked.id, title: titleOf(picked.id) };
    const current = N.app.currentNote();
    const meta = await N.app.createNote({ title: picked.create, folderId: current ? current.folderId : undefined });
    return { id: meta.id, title: picked.create };
  }

  async function insertLink(range, query = '') {
    const target = await chooseNote(query);
    if (!target) {
      N.editor.insertText('[[', range);  // closed without a choice: the brackets were meant as text
      return;
    }
    N.editor.insertHtml(N.convert.noteLinkHtml(target.id, target.title) + ' ', range);
    N.editor.changed();
  }

  // Typing the second "[" of "[[" opens the note picker; the brackets make way for the link.
  function onInput(e) {
    if (e.data !== '[' || !editable()) return false;
    const r = getSelection().rangeCount ? getSelection().getRangeAt(0) : null;
    if (!r || !r.collapsed || r.startContainer.nodeType !== 3 || r.startOffset < 2) return false;
    const node = r.startContainer;
    if (node.nodeValue.slice(r.startOffset - 2, r.startOffset) !== '[[') return false;
    if (node.parentElement.closest('pre, a, .nt-math')) return false;
    const brackets = document.createRange();
    brackets.setStart(node, r.startOffset - 2);
    brackets.setEnd(node, r.startOffset);
    brackets.deleteContents();
    insertLink(N.editor.saveRange()).catch(N.logError('linking a note'));
    return true;
  }

  N.editor.extend({ input: onInput });

  // [[Title]] typed as text, or brought along from another app (Obsidian, Markdown): links to the notes
  // with those titles. Titles that no note has yet can become new notes.
  async function convertBracketLinks() {
    const root = N.editor.root();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found = [];
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      if (t.parentElement.closest('pre, a, .nt-math')) continue;
      for (const m of t.nodeValue.matchAll(/\[\[([^[\]|#]+)(?:#[^[\]|]*)?(?:\|([^[\]]+))?\]\]/g)) {
        found.push({ node: t, index: m.index, length: m[0].length, title: m[1].trim(), label: (m[2] || m[1]).trim() });
      }
    }
    if (!found.length) { N.ui.toast('This note has no [[links]] to turn into links.'); return; }
    const ids = await call('resolve', Array.from(new Set(found.map((f) => f.title))));
    const missing = Array.from(new Set(found.filter((f) => !(f.title in ids)).map((f) => f.title)));
    if (missing.length) {
      const make = await N.ui.confirm(`${missing.length === 1 ? 'One note doesn\'t' : `${missing.length} notes don't`} exist yet`,
        `Make ${missing.length === 1 ? 'it' : 'them'}, so every link leads somewhere? ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`,
        'Make Notes');
      if (make) {
        const current = N.app.currentNote();
        for (const title of missing) ids[title] = (await N.app.createNote({ title, folderId: current.folderId })).id;
      }
    }
    // From the last to the first, so the positions of the earlier ones stay right.
    let made = 0;
    for (const f of found.reverse()) {
      if (!(f.title in ids)) continue;
      const r = document.createRange();
      r.setStart(f.node, f.index);
      r.setEnd(f.node, f.index + f.length);
      r.deleteContents();
      r.insertNode(N.el(N.convert.noteLinkHtml(ids[f.title], f.label)));
      made++;
    }
    if (made) N.editor.changed();
    N.ui.toast(`${made} ${made === 1 ? 'link' : 'links'} made.`);
  }

  // ---------------------------------------------------- linked mentions

  const panel = N.el('<section id="ln-backlinks" class="ln-panel" hidden aria-label="Links to this note"></section>');
  const scroll = document.getElementById('editor-scroll');
  scroll.insertBefore(panel, document.getElementById('table-tools'));
  let showing = null;

  function lines(list) {
    return list.map((n) => `<button class="ln-item" data-note="${Number(n.id)}"><span class="ln-item-title">${N.icon('note')}${N.esc(n.title || 'New Note')}</span>` +
      n.lines.map((l) => `<span class="ln-line">${N.esc(l)}</span>`).join('') + '</button>').join('');
  }

  async function refreshPanel() {
    const note = N.app.currentNote();
    if (!note || note.locked || note.deletedAt) { panel.hidden = true; showing = null; return; }
    const id = note.id;
    const [linked, unlinked] = await Promise.all([call('backlinks', id), call('mentions', id)]);
    if (!N.app.currentNote() || N.app.currentNote().id !== id) return;  // another note opened meanwhile
    showing = id;
    panel.hidden = !linked.length && !unlinked.length;
    const open = panel.querySelector('details.ln-unlinked[open]') !== null;
    panel.innerHTML = (linked.length ? `<h4>${N.icon('link')}Linked from ${linked.length} ${linked.length === 1 ? 'note' : 'notes'}</h4>${lines(linked)}` : '') + // html-safe: counts are numbers; lines() escapes
      (unlinked.length ? `<details class="ln-unlinked"${open ? ' open' : ''}><summary>Mentioned without a link in ${unlinked.length} ${unlinked.length === 1 ? 'note' : 'notes'}</summary>${lines(unlinked)}</details>` : ''); // html-safe: see above
  }
  const refreshSoon = N.debounce(() => refreshPanel().catch(N.logError('listing links to the note')), 400);

  panel.addEventListener('click', (e) => {
    const item = e.target.closest('[data-note]');
    if (item) N.app.openNote(Number(item.dataset.note)).catch(N.logError('opening a note'));
  });
  N.events.on('noteOpened', () => { panel.hidden = true; refreshSoon(); });
  N.events.on('noteSaved', ({ id }) => { if (showing != null && id !== showing) refreshSoon(); });

  // ---------------------------------------------------- renamed notes

  // A link that shows a note's title follows it when the note is renamed; a link with a label of its own
  // ([[Title|label]]) keeps the label. While a title is being typed it changes with every key, so the
  // links are updated once typing pauses, or when another note opens.
  const renamed = new Map();  // note id -> its title before the renaming began

  N.events.on('noteSaved', ({ id, title, previousTitle }) => {
    if (previousTitle == null || title === previousTitle) return;
    if (!renamed.has(id)) renamed.set(id, previousTitle);
    renameSoon();
  });

  async function updateRenamedLinks() {
    const jobs = Array.from(renamed);
    renamed.clear();
    let changed = 0;
    for (const [id, before] of jobs) {
      const after = (N.state.notes.get(id) || {}).title;
      if (!after || after === before) continue;
      const fix = (root) => {
        let n = 0;
        for (const a of root.querySelectorAll('a.nt-note-link')) {
          if (N.convert.noteIdOf(a) === id && a.textContent === before) { a.textContent = after; n++; }
        }
        return n;
      };
      for (const from of await call('backlinks', id)) {
        const note = N.state.notes.get(from.id);
        if (!note || note.readOnly || note.locked) continue;
        if (N.editor.noteId() === from.id && N.editor.isMounted()) {
          if (fix(N.editor.root())) { N.editor.changed(); changed++; }
          continue;
        }
        const { body } = await N.call('getNote', from.id);
        let n = 0;
        const data = N.editor.serializeHtml(body, (el) => { n = fix(el); });
        if (!n) continue;
        N.app.noteSaved(await N.call('saveNote', from.id, data));
        changed++;
      }
    }
    if (changed) N.ui.toast(`Links updated in ${changed} ${changed === 1 ? 'note' : 'notes'}`);
  }
  const renameSoon = N.debounce(() => updateRenamedLinks().catch(N.logError('updating links to a renamed note')), 2500);
  N.events.on('noteOpened', () => { if (renamed.size) updateRenamedLinks().catch(N.logError('updating links to a renamed note')); });

  // ------------------------------------------------------------- outline

  async function openOutline() {
    const root = N.editor.root();
    const heads = Array.from(root.querySelectorAll('h1, h2, h3')).filter((h) => h.textContent.trim());
    if (!heads.length) { N.ui.toast('This note has no headings.'); return; }
    const pad = { H1: '', H2: '   ', H3: '      ' };
    const at = await N.ui.pick({
      label: 'Outline', placeholder: 'Go to a heading', icon: 'outline', empty: 'No heading with that name',
      items: (q) => heads.map((h, i) => ({ h, i })).filter(({ h }) => N.ui.matchScore(h.textContent, q) > 0)
        .map(({ h, i }) => ({ title: pad[h.tagName] + h.textContent.trim(), icon: 'outline', value: i })),
    });
    if (at == null) return;
    const h = heads[at];
    h.scrollIntoView({ block: 'start', behavior: 'smooth' });
    const r = document.createRange();
    r.selectNodeContents(h);
    r.collapse(false);
    root.focus({ preventScroll: true });
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  }

  // -------------------------------------------------------------- opening

  async function quickOpen() {
    const picked = await N.ui.pickNote({ label: 'Open Note', placeholder: 'Open a note, or make one', create: true });
    if (!picked) return;
    if (picked.id) { await N.app.openNote(picked.id); return; }
    await N.app.openNote((await N.app.createNote({ title: picked.create })).id);
  }

  async function randomNote() {
    const all = Array.from(N.state.notes.values()).filter((n) => !n.deletedAt && !n.locked && !n.source);
    if (all.length) await N.app.openNote(all[Math.floor(Math.random() * all.length)].id);
  }

  // ------------------------------------------------------------ commands

  const command = (c) => N.commands.register(Object.assign({ source: ID }, c));
  command({ id: 'links.open', title: 'Open Note…', icon: 'search', key: 'Ctrl+O', run: quickOpen, shortcutTitle: 'Open a note by title' });
  command({ id: 'links.link', title: 'Link to Note…', icon: 'link', key: 'Ctrl+Alt+K', when: editable,
    run: () => insertLink(N.editor.saveRange(), N.editor.selectedText()), shortcutTitle: 'Link to a note ([[)' });
  command({ id: 'links.graph', title: 'Show Graph', icon: 'graph', key: 'Ctrl+Alt+G', run: () => N.linksGraph.open() });
  command({ id: 'links.outline', title: 'Outline', icon: 'outline', key: 'Ctrl+Alt+O', when: () => N.editor.isMounted(), run: openOutline });
  command({ id: 'links.random', title: 'Open a Random Note', icon: 'shuffle', run: randomNote });
  command({ id: 'links.convert', title: 'Turn [[Links]] Into Links', icon: 'link', when: editable, run: convertBracketLinks });
  N.menus.contribute('more', () => [
    { label: 'Show Graph', icon: 'graph', action: () => N.linksGraph.open() },
    { label: 'Open Note…', icon: 'search', action: quickOpen },
  ], ID);
  N.slash.register({ id: 'notelink', label: 'Link to Note', icon: 'link', source: ID, keys: 'link note page wiki koppeling verwijzing',
    run: () => insertLink(N.editor.saveRange()) });
})(window.N = window.N || {});
