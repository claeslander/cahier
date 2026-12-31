// Application controller: state, navigation, places, folders, search, the layout, shortcuts and boot. Actions
// on notes, the toolbar menus, locking, settings and export are modules of their own, loaded after this file.
(function (N) {
  const S = (N.state = {
    folders: [],
    notes: new Map(),
    settings: {},
    defaultFolderId: null,
    scope: { type: 'local' },
    mode: 'local',  // the place shown: 'local' (the notes on this computer) or one a plugin adds
    currentNoteId: null,
    selection: new Set(),  // more than one id while several notes are selected
    view: 'list',
    galleryOpen: false,
    search: '',
    searchIds: null,
    systemTheme: 'light',
    lock: { configured: false, unlocked: false, hint: '' },
    version: '',
  });
  const A = (N.app = {});
  const body = document.body;

  // ------------------------------------------------------------- settings

  A.setSetting = function (key, value) {
    S.settings[key] = value;
    N.send('setSetting', key, value);
  };

  function resolvedTheme() {
    const a = S.settings.appearance || 'system';
    return a === 'system' ? S.systemTheme : a;
  }

  function applyTheme() {
    const t = resolvedTheme();
    document.documentElement.dataset.theme = t;
    N.send('setTheme', t);
  }

  function applyTextSize() {
    document.documentElement.style.setProperty('--editor-size', (S.settings.textSize || 15) + 'px');
  }

  // Transparency is off unless turned on in Settings.
  const noTransparency = () => S.settings.noTransparency !== false;

  // Sidebar transparency: 0 (off) .. 0.2. Older setting `translucentSidebar: false` means off.
  function sidebarGlass() {
    if (noTransparency() || styleName() === 'system') return 0;  // a see-through sidebar is a Classic thing
    if (S.settings.sidebarGlass !== undefined) return +S.settings.sidebarGlass || 0;
    return S.settings.translucentSidebar === false ? 0 : 0.04;
  }

  function applyLayout() {
    const app = document.getElementById('app');
    app.style.setProperty('--sidebar-w', (S.settings.sidebarWidth || 220) + 'px');
    app.style.setProperty('--list-w', (S.settings.listWidth || 300) + 'px');
    body.classList.toggle('sidebar-hidden', !!S.settings.sidebarHidden);
    const glass = sidebarGlass();
    body.classList.toggle('glass', glass > 0);
    body.classList.toggle('no-transparency', noTransparency());
    document.documentElement.style.setProperty('--glass', String(glass));
    body.classList.toggle('view-gallery', S.view === 'gallery');
    body.classList.toggle('gallery-open', S.view === 'gallery' && S.galleryOpen);
    N.$('[data-action="viewList"]').classList.toggle('active', S.view === 'list');
    N.$('[data-action="viewGallery"]').classList.toggle('active', S.view === 'gallery');
    updateDragRegionsSoon();
  }

  N.onSystemTheme = (t) => { S.systemTheme = t; applyTheme(); };

  // Style: "system" (default) follows the desktop: its window buttons, font, accent colour and icon
  // theme (look.py). "classic" is the app's original macOS-like look, with its own icons.
  const styleName = () => (S.settings.style === 'classic' ? 'classic' : 'system');

  async function applyStyle(redraw = false) {
    const st = styleName();
    const look = S.look || {};
    const root = document.documentElement;
    root.dataset.style = st;
    const quote = (f) => `"${String(f || '').replace(/["\\]/g, '')}"`;
    if (look.font) root.style.setProperty('--system-font', quote(look.font));
    if (look.mono) root.style.setProperty('--system-mono', quote(look.mono));
    if (look.accent && /^#[0-9a-f]{6}$/i.test(look.accent)) root.style.setProperty('--system-accent', look.accent);
    root.classList.toggle('high-contrast', !!look.highContrast);
    root.classList.toggle('reduce-motion', look.animations === false);
    await N.setIconStyle(st);
    N.ui.renderWindowButtons(st, look.buttons);
    if (redraw) {
      N.sidebar.render();
      N.notelist.render();
      N.notelist.updateSelection();
      updateDragRegionsSoon();
    }
  }

  N.onDesktopLook = (look) => { S.look = look; applyStyle(true); };
  N.onWindowActive = (active) => {
    if (active) A.checkAutoLock();
    body.classList.toggle('window-inactive', !active);
    if (!active) {
      veiled = true;
      if (!overlay) working = false;  // with a picker or dialog open, finishing that is work in the note
    }
    applyPrivacy();
    // Leaving the window also takes the caret out of an open locked note, so you can't type into
    // it blurred when you come back: a click puts the caret back and reveals it.
    if (!active && body.classList.contains('privacy-blur') && inNote(document.activeElement)) {
      document.activeElement.blur();
      window.getSelection().removeAllRanges();
      leftNote = N.editor.noteId();
    }
  };
  N.onWindowState = (st) => { body.classList.toggle('maximized', !!st.maximized); updateDragRegionsSoon(); };

  // ------------------------------------------------------------ rendering

  // Re-read folders and notes from disk (after an import).
  A.reloadData = async function (opts = {}) {
    const data = await N.call('bootstrap');
    S.folders = data.folders;
    S.notes = new Map(data.notes.map((n) => [n.id, n]));
    A.refresh();
    N.notelist.updateSelection();
    if (S.currentNoteId != null && !S.notes.has(S.currentNoteId)) {
      await A.selectNote(N.notelist.order[0] ?? null, { force: true });
    } else if (opts.changed && opts.changed.includes(S.currentNoteId) && !N.editor.isDirty()) {
      await openNote(S.currentNoteId);  // updated from elsewhere while open and not being edited
    }
  };

  const readOnlyToast = () => N.ui.toast('This note is read-only here. Make a local copy to edit it');

  function versionMenuItems(id = S.currentNoteId) {
    const n = id != null ? S.notes.get(id) : null;
    if (!n || n.deletedAt || n.readOnly || (n.locked && !S.lock.unlocked)) return [];  // a locked note's: encrypted
    return ['-', { label: 'Version History…', icon: 'undo', action: () => showVersions(id) }];
  }

  // ------------------------------------------------------------ version history

  const REASONS = {
    edit: 'Edited here', 'before-push': 'iCloud version before sending', pushed: 'Sent to iCloud',
    'before-sync': 'Before an update from elsewhere', 'before-restore': 'Before restoring',
  };

  async function showVersions(id) {
    if (S.currentNoteId !== id) await A.selectNote(id);
    await N.editor.flush();
    const list = await N.call('noteVersions', id);
    if (!list.length) {
      N.ui.alert('No earlier versions yet', 'Versions are saved automatically while you edit (at most every 10 minutes).');
      return;
    }
    const fmt = (ts) => N.date.long(ts);
    let selected = list[0].id;
    const html = `<div class="versions">
      <div class="versions-list">${list.map((v) => `<button class="version-row" data-v="${v.id}">
        <b>${N.esc(fmt(v.createdAt))}</b><span>${N.esc(REASONS[v.reason] || v.reason)}</span></button>`).join('')}</div>
      <div class="versions-preview editor"></div></div>`;
    const res = await N.ui.sheet({
      title: 'Version History', icon: false, wide: true, html,
      buttons: [{ label: 'Close', value: null }, { label: 'Restore This Version', value: 'restore', primary: true }],
      onOpen(sheet) {
        sheet.classList.add('versions-sheet');
        if (S.notes.get(id).locked) sheet.classList.add('locked-history');  // closed with the locked notes (locking.js)
        const preview = sheet.querySelector('.versions-preview');
        const pick = async (vid) => {
          selected = vid;
          sheet.querySelectorAll('.version-row').forEach((b) => b.classList.toggle('active', +b.dataset.v === vid));
          preview.innerHTML = (await N.call('noteVersion', vid)).body;
          preview.scrollTop = 0;
        };
        sheet.querySelector('.versions-list').addEventListener('click', (e) => {
          const b = e.target.closest('[data-v]');
          if (b) pick(+b.dataset.v);
        });
        pick(selected);
      },
    });
    if (res.button !== 'restore') return;
    const v = await N.call('noteVersion', selected);
    await N.call('snapshotNote', id, 'before-restore');
    const n = S.notes.get(id);
    N.editor.mount(n, v.body, { readOnly: false });
    N.editor.changed();
    await N.editor.flush();
    N.ui.toast('Version restored');
  }

  A.refresh = function () {
    N.sidebar.render();
    N.notelist.render();
    updateToolbar();
  };

  function currentNote() {
    return S.currentNoteId != null ? S.notes.get(S.currentNoteId) : null;
  }

  function updateToolbar() {
    const n = S.selection.size > 1 ? null : currentNote();
    const editable = !!n && !n.deletedAt && N.editor.isMounted() && !N.editor.isReadOnly();
    N.$$('[data-needs-note]').forEach((b) => { b.disabled = !editable; });
    N.$$('[data-needs-note-any]').forEach((b) => { b.disabled = !n || !!n.deletedAt; });
    N.$$('[data-needs-view]').forEach((b) => { b.disabled = !n || !!n.deletedAt || !N.editor.isMounted(); });
    N.$('[data-action="lockMenu"]').disabled = !n || !!n.deletedAt || n.readOnly;
    N.$('[data-action="deleteNote"]').disabled = !n && S.selection.size < 2;
    const lockBtn = N.$('[data-action="lockMenu"]');
    const icon = n && n.locked ? (S.lock.unlocked ? 'lockOpen' : 'lock') : 'lock';
    lockBtn.dataset.icon = icon;
    lockBtn.classList.toggle('is-locked', !!(n && n.locked));
    N.renderIcons(lockBtn.parentElement);
    updatePrivacy();
  }

  // An open locked note is blurred unless you're working in it. Leaving it (another window, or
  // focus in the note list or sidebar) veils it, and it stays veiled until you click in
  // it or move focus into it from elsewhere in the window: coming back with Alt+Tab isn't enough.
  // No transition: WebKit pauses those in an inactive window, which would leave the text readable.
  //
  // What Cahier opens on top of the note (in #overlay-root: a picker, dialog, popover or menu) takes the focus
  // but isn't leaving the note: it stays as it was meanwhile, and gets the caret back after. Anything new
  // put there works the same without doing anything for it (tests/page/privacy.test.js).
  let veiled = true;
  let working = false;  // in the note, or in something opened on top of it from there
  let overlay = false;  // something is open on top; until overlayChanged has seen it close
  const inNote = (el) => document.getElementById('editor-scroll').contains(el);

  function updatePrivacy(focused = document.activeElement) {
    if (!overlay && !N.ui.overlayOpen() && !inNote(focused) && focused !== searchInput()) {  // searching keeps the hits in view
      veiled = true;
      working = false;
    }
    applyPrivacy();
  }

  function overlayChanged() {
    const was = overlay;
    overlay = N.ui.overlayOpen();
    if (!was || overlay) return;
    const n = currentNote();
    if (working && n && n.locked && N.editor.noteId() === n.id && !body.classList.contains('window-inactive')) {
      if (document.activeElement === body && !N.editor.isReadOnly()) N.editor.internals.useRange(N.editor.saveRange());
      if (inNote(document.activeElement)) { revealNote(); return; }
    }
    updatePrivacy();
  }

  function applyPrivacy() {
    const n = currentNote();
    const open = !!n && n.locked && N.editor.noteId() === n.id;
    body.classList.toggle('privacy-blur', open && veiled);
  }

  // Not updatePrivacy: on mousedown the caret isn't in the note yet, that happens right after.
  function revealNote() {
    veiled = false;
    working = true;
    applyPrivacy();
  }

  // The open locked note whose caret was taken out when the window was left, until you click or focus
  // something. Undo and Redo then still mean its text, not the note list: they bring the note back first.
  let leftNote = null;
  function undoOrRedo(what) {
    if (leftNote == null || leftNote !== N.editor.noteId()) return A[what]();
    N.editor.focus();
    revealNote();
    return N.editor[what]();
  }

  function showView(which) {
    document.getElementById('editor-scroll').hidden = which !== 'editor';
    document.getElementById('locked-view').hidden = which !== 'locked';
    document.getElementById('empty-view').hidden = which !== 'empty';
    document.getElementById('multi-view').hidden = which !== 'multi';
  }

  // ----------------------------------------------------------- navigation

  A.setScope = async function (scope, opts = {}) {
    if (S.search) clearSearch(false);
    S.scope = scope;
    if (S.view === 'gallery' && S.galleryOpen) { S.galleryOpen = false; applyLayout(); }
    N.sidebar.render();
    N.notelist.render();
    if (opts.keepNote && N.notelist.order.includes(S.currentNoteId)) return;
    const first = N.notelist.order[0];
    await A.selectNote(first ?? null);
  };

  async function leaveCurrent() {
    const prevId = N.editor.noteId();
    if (prevId == null) return;
    N.editor.dropEmptyItem();
    const prev = S.notes.get(prevId);
    const discard = prev && !prev.deletedAt && !prev.locked && !prev.readOnly && N.editor.isEmpty();
    if (discard) {
      N.editor.unmount();
      // Python erases it only if it never held anything; otherwise it goes to Recently Deleted.
      const kept = await N.call('discardEmptyNote', prevId);
      if (kept) S.notes.set(prevId, kept); else S.notes.delete(prevId);
      N.sidebar.render();
      N.notelist.render();
    } else {
      await N.editor.flush();
    }
  }

  A.selectNote = async function (id, opts = {}) {
    if (S.selection.size) {
      if (S.selection.size > 1) opts = Object.assign({}, opts, { force: true });
      S.selection = new Set();
    }
    if (id === S.currentNoteId && !opts.force && N.editor.noteId() === id) {
      if (opts.focus) N.editor.focus();
      return;
    }
    await leaveCurrent();
    S.currentNoteId = id;
    N.notelist.updateSelection();
    A.setSetting('lastNote', id);
    await openNote(id, opts);
  };

  async function openNote(id, opts = {}) {
    const n = id != null ? S.notes.get(id) : null;
    document.getElementById('trash-banner').hidden = true;
    document.getElementById('readonly-banner').hidden = true;
    if (!n) {
      N.editor.unmount();
      showView('empty');
      updateToolbar();
      return;
    }
    document.getElementById('note-date').textContent = N.date.long(n.updatedAt);
    if (n.locked && !S.lock.unlocked) {
      N.editor.unmount();
      A.showLockedView();
      updateToolbar();
      return;
    }
    let content = N.editor.pendingBody(id);
    try {
      if (content == null) content = (await N.call('getNote', id)).body;
    } catch (err) {
      if (err.message === 'locked') {
        S.lock.unlocked = false;
        N.editor.unmount();
        A.showLockedView();
        updateToolbar();
        return;
      }
      throw err;
    }
    if (S.currentNoteId !== id) return;
    N.editor.mount(n, content, { readOnly: !!n.deletedAt || n.readOnly, focus: opts.focus && !n.readOnly, caret: opts.caret });
    document.getElementById('trash-banner').hidden = !n.deletedAt;
    document.getElementById('readonly-banner').hidden = !n.readOnly || !!n.deletedAt;
    showView('editor');
    // A note that opens is only readable when the caret lands in it, also when search opens it.
    working = inNote(document.activeElement);
    veiled = !working;
    document.getElementById('editor-scroll').scrollTop = 0;
    if (S.search) N.editor.refreshHighlights(true);
    updateToolbar();
    N.plugins.emit('noteOpened', { id });
  }

  A.noteSaved = function (meta) {
    const old = S.notes.get(meta.id);
    S.notes.set(meta.id, meta);
    N.plugins.emit('noteSaved', { id: meta.id });
    // Page code also learns whether the title changed (Linked Notes keeps link text current).
    N.events.emit('noteSaved', { id: meta.id, title: meta.title, previousTitle: old ? old.title : null });
    if (meta.id === S.currentNoteId) document.getElementById('note-date').textContent = N.date.long(meta.updatedAt);
    N.notelist.render();
    N.notelist.updateSelection();
    if (!old || old.tags.join() !== meta.tags.join()) N.sidebar.render();
  };

  // ---------------------------------------------------------------- notes

  // A new note in the folder shown (or opts.folderId), opened for typing. opts.body: its content (from a
  // template, say); without it, the note starts with the style set in Settings.
  A.newNote = async function (opts = {}) {
    if (S.search) clearSearch(false);
    const folderId = opts.folderId || (S.scope.type === 'folder' ? S.scope.id : S.scope.type === 'folders' ? S.scope.ids[0] : S.defaultFolderId);
    let initial = opts.body || '';
    if (S.scope.type === 'trash') await A.setScope({ type: 'folder', id: folderId });
    if (S.mode !== 'local') await A.setMode('local');  // new notes are always made here
    if (S.scope.type === 'alltags') await A.setScope({ type: 'local' });  // it has no tags yet, so it wouldn't show
    if (S.scope.type === 'tag' && !opts.body) initial = N.editor.initialHtml() + `<div>#${N.esc(S.scope.tag)}</div>`;
    if (opts.folderId && (S.scope.type !== 'folder' || S.scope.id !== opts.folderId)) await A.setScope({ type: 'folder', id: opts.folderId });
    await leaveCurrent();
    const meta = await N.call('createNote', folderId, initial);
    S.notes.set(meta.id, meta);
    if (S.view === 'gallery') S.galleryOpen = true;
    applyLayout();
    N.sidebar.render();
    N.notelist.render();
    await A.selectNote(meta.id, { focus: true, caret: 'start', force: true });
  };

  // A note made without opening it (a linked note, a daily note): it is in the list right away. Its
  // content is opts.body, or a title line with opts.title.
  A.createNote = async function (opts = {}) {
    const data = N.editor.serializeHtml(opts.body || `<h1>${N.esc(opts.title || '')}</h1><div><br></div>`);
    const meta = await N.call('importNote', opts.folderId || S.defaultFolderId, data);
    S.notes.set(meta.id, meta);
    A.refresh();
    return meta;
  };

  // Opens any note of this computer, wherever it is: its place and folder are shown first. Resolves to
  // false for a note that no longer exists (a link to a deleted note).
  A.openNote = async function (id) {
    const n = S.notes.get(id);
    if (!n || n.deletedAt) { N.ui.toast('That note has been deleted.'); return false; }
    if (S.search) clearSearch(false);
    if (S.mode !== 'local') await A.setMode('local');
    if (!N.notelist.order.includes(id)) await A.setScope({ type: 'folder', id: n.folderId });
    await A.selectNote(id, { focus: true, force: true });
    return true;
  };

  function neighbourOf(id) {
    const order = N.notelist.order;
    const i = order.indexOf(id);
    if (i === -1) return order[0] ?? null;
    return order[i + 1] ?? order[i - 1] ?? null;
  }

  // ------------------------------------------------------------- places
  // The places at the top left (registry.js): Local, and any a plugin adds. A place with a view of its own
  // (iCloud) takes the place of the notes: the plugin shows its view, the core hides the notes.

  A.setMode = async function (id) {
    const place = N.places.get(id);
    if (!place || !place.enabled()) return;
    if (id === S.mode && body.dataset.place === id) return;
    const previous = N.places.get(S.mode);
    if (place.view) await leaveCurrent();
    if (previous && previous !== place && previous.view) previous.view.hide();
    S.mode = id;
    N.send('placeChanged', id, N.places.enabled().map((p) => p.id));
    A.setSetting('lastMode', id);  // the app opens where it was closed
    body.dataset.place = id;
    body.classList.toggle('place-view', !!place.view);
    N.places.markActive(id);
    if (place.view) place.view.show();
    updateDragRegionsSoon();
    if (!place.view) {
      A.refresh();
      await A.selectNote(N.notelist.order.includes(S.currentNoteId) ? S.currentNoteId : N.notelist.order[0] ?? null, { force: true });
    }
  };

  A.localCopy = async function (id = S.currentNoteId) {
    await A.duplicateNote(id);
    N.ui.toast('Local copy made. You can edit this one');
  };

  A.emptyTrash = async function () {
    const ok = await N.ui.confirm('Permanently delete all notes in Recently Deleted?', "You can't undo this action.", 'Delete All', true);
    if (!ok) return;
    if (currentNote() && currentNote().deletedAt) N.editor.unmount();
    await N.call('emptyTrash');
    for (const [id, n] of S.notes) if (n.deletedAt) S.notes.delete(id);
    if (S.scope.type === 'trash') await A.setScope({ type: 'local' });
    else A.refresh();
  };

  A.noteMenuItems = function (id) {
    const n = S.notes.get(id);
    if (!n) return [];
    if (n.deletedAt) {
      return [
        { label: 'Recover', action: () => A.recoverNote(id) },
        ...(n.readOnly ? [] : [{ label: 'Move to', submenu: folderMenu((f) => A.moveNote(id, f.id)) }]),
        '-',
        { label: 'Delete Permanently…', danger: true, action: () => A.deleteNote(id) },
      ];
    }
    if (n.readOnly) {
      return [
        { label: 'Make Local Copy', action: () => A.localCopy(id) },
        '-',
        { label: 'Delete', icon: 'trash', shortcut: 'Ctrl+⌫', action: () => A.deleteNote(id) },
      ];
    }
    return [
      { label: n.pinned ? 'Unpin Note' : 'Pin Note', icon: 'pinOutline', action: () => A.togglePin(id) },
      { label: n.locked ? 'Remove Lock' : 'Lock Note', icon: 'lock', shortcut: 'Ctrl+L', action: () => (n.locked ? A.removeLock(id) : A.lockNote(id)) },
      '-',
      { label: 'Move to', icon: 'folder', submenu: folderMenu((f) => A.moveNote(id, f.id), n.folderId) },
      { label: 'Duplicate Note', action: () => A.duplicateNote(id) },
      ...versionMenuItems(id),
      N.menus.SLOT,
      { label: 'Delete', icon: 'trash', shortcut: 'Ctrl+⌫', action: () => A.deleteNote(id) },
    ];
  };
  const coreNoteMenuItems = A.noteMenuItems;
  A.noteMenuItems = (id) => {
    const n = S.notes.get(id);
    return n && !n.deletedAt && !n.readOnly ? N.menus.build('note', coreNoteMenuItems(id), { noteId: id, note: n })
      : coreNoteMenuItems(id).filter((i) => i !== N.menus.SLOT);
  };

  function folderMenu(onPick, currentId) {
    const out = [];
    const walk = (parent, depth) => {
      S.folders.filter((f) => (f.parentId ?? null) === parent)
        .sort((a, b) => (b.isDefault - a.isDefault) || a.name.localeCompare(b.name))
        .forEach((f) => {
          out.push({ label: ' '.repeat(depth) + f.name, icon: 'folder', disabled: f.id === currentId, action: () => onPick(f) });
          walk(f.id, depth + 1);
        });
    };
    walk(null, 0);
    return out;
  }

  // -------------------------------------------------------------- folders

  A.newFolder = async function (parentId = null) {
    const f = await N.call('createFolder', 'New Folder', parentId);
    S.folders.push(f);
    if (parentId != null) {
      const set = new Set(S.settings.collapsedFolders || []);
      set.delete(parentId);
      A.setSetting('collapsedFolders', Array.from(set));
    }
    if (S.settings.accountCollapsed) A.setSetting('accountCollapsed', false);
    if (S.settings.sidebarHidden) A.toggleSidebar();  // its name is typed there
    await A.setScope({ type: 'folder', id: f.id });
    N.sidebar.beginRename(f.id);
  };

  A.deleteFolder = async function (id) {
    const f = S.folders.find((x) => x.id === id);
    if (!f) return;
    const ok = await N.ui.confirm(`Are you sure you want to delete the folder “${f.name}”?`,
      'All notes and subfolders in this folder will be moved to Recently Deleted.', 'Delete Folder', true);
    if (!ok) return;
    await N.editor.flush();
    const res = await N.call('deleteFolder', id);
    S.folders = res.folders;
    S.notes = new Map(res.notes.map((n) => [n.id, n]));
    const scopeGone = (S.scope.type === 'folder' && !S.folders.some((x) => x.id === S.scope.id)) ||
      (S.scope.type === 'folders' && S.scope.ids.some((id) => !S.folders.some((x) => x.id === id)));
    if (scopeGone) await A.setScope({ type: 'local' });
    else { A.refresh(); await A.selectNote(S.currentNoteId, { force: true }); }
  };

  A.deleteFolders = async function (ids) {
    const ok = await N.ui.confirm(`Are you sure you want to delete ${ids.length} folders?`,
      'All notes and subfolders in these folders will be moved to Recently Deleted.', 'Delete Folders', true);
    if (!ok) return;
    await N.editor.flush();
    let res = null;
    for (const id of ids) {
      if (!S.folders.some((x) => x.id === id)) continue;  // already gone as a subfolder of another
      res = await N.call('deleteFolder', id);
      S.folders = res.folders;
    }
    if (res) S.notes = new Map(res.notes.map((n) => [n.id, n]));
    await A.setScope({ type: 'local' });
  };

  // --------------------------------------------------------------- search

  const searchInput = () => document.getElementById('search-input');

  const runSearch = N.debounce(async () => {
    const q = searchInput().value.trim();
    S.search = q;
    document.getElementById('tb-search').classList.toggle('has-text', !!q);
    if (!q) { clearSearch(true); return; }
    const ids = await N.call('search', q);
    if (S.search !== q) return;  // cleared (Escape) or changed while the search ran
    S.searchIds = new Set(ids);
    N.sidebar.render();
    N.notelist.render();
    if (!N.notelist.order.includes(S.currentNoteId)) await A.selectNote(N.notelist.order[0] ?? null);
    else N.editor.refreshHighlights(true);
  }, 160);

  function clearSearch(reselect) {
    const had = !!S.searchIds;
    searchInput().value = '';
    document.getElementById('tb-search').classList.remove('has-text');
    S.search = '';
    S.searchIds = null;
    N.editor.refreshHighlights(false);
    if (reselect && had) A.setScope(S.scope, { keepNote: true });
  }


  A.currentNote = () => currentNote();

  // ---------------------------------------------------------- view modes

  // The folders at the left, shown or hidden. Hidden, the list names the folder it shows and has the places switch.
  A.toggleSidebar = function () {
    const hide = !S.settings.sidebarHidden;
    const focused = document.getElementById('sidebar').contains(document.activeElement);
    A.setSetting('sidebarHidden', hide);
    applyLayout();
    N.notelist.render();
    N.notelist.updateSelection();
    if (hide && focused) document.getElementById('note-list').focus({ preventScroll: true });
  };

  function setView(view) {
    S.view = view;
    S.galleryOpen = false;
    A.setSetting('view', view);
    applyLayout();
    N.notelist.render();
    N.notelist.updateSelection();
  }

  A.openGalleryNote = async function (id) {
    await A.selectNote(id);
    S.galleryOpen = true;
    applyLayout();
  };

  async function galleryBack() {
    await leaveCurrent();
    S.galleryOpen = false;
    applyLayout();
    N.notelist.render();
    N.notelist.updateSelection();
    document.getElementById('note-list').focus();
  }

  // ---------------------------------------------------------- dividers

  function initDividers() {
    N.$$('[data-divider]').forEach((d) => {
      d.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const which = d.dataset.divider;
        const key = which === 'sidebar' ? 'sidebarWidth' : 'listWidth';
        const start = S.settings[key] || (which === 'sidebar' ? 220 : 300);
        const x0 = e.clientX;
        const [min, max] = which === 'sidebar' ? [160, 360] : [220, 520];
        body.classList.add('resizing');
        let w = start;
        const move = (ev) => {
          w = N.clamp(start + ev.clientX - x0, min, max);
          document.getElementById('app').style.setProperty(which === 'sidebar' ? '--sidebar-w' : '--list-w', w + 'px');
        };
        const up = () => {
          document.removeEventListener('mousemove', move);
          document.removeEventListener('mouseup', up);
          body.classList.remove('resizing');
          A.setSetting(key, w);
          updateDragRegionsSoon();
        };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
      });
    });
  }

  // --------------------------------------------------- window drag regions

  function updateDragRegions() {
    const overlayOpen = document.querySelector('#overlay-root .sheet-backdrop, #overlay-root .menu, #overlay-root .popover, #overlay-root .palette-backdrop');
    const rect = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; };
    const visible = (el) => el.offsetParent !== null && el.getBoundingClientRect().width > 0;
    const areas = overlayOpen ? [] : N.$$('.toolbar').filter(visible).map(rect);
    const exclude = N.$$('.toolbar button, .toolbar input, .tb-search, .segmented, .traffic, .wm-buttons').filter(visible).map(rect);
    N.send('setDragRegions', { areas, exclude, width: window.innerWidth });  // width: page pixels to screen pixels
  }
  const updateDragRegionsSoon = N.debounce(updateDragRegions, 60);

  // ----------------------------------------------------------- shortcuts

  function keyContext(e) {
    const ed = N.editor.root();
    return {
      event: e,
      inEditor: !!(ed && ed.contains(e.target)),
      inInput: !!(e.target.matches && e.target.matches('input, textarea, select')),
    };
  }

  function onGlobalKey(e) {
    if (document.querySelector('#overlay-root .sheet-backdrop')) return;
    if (e.key === 'Escape' && e.target === searchInput()) {
      clearSearch(true);
      searchInput().blur();
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const ctx = keyContext(e);
    const cmd = N.keymap.match(e, ctx);
    if (!cmd) return;
    e.preventDefault();
    e.stopPropagation();
    Promise.resolve(cmd.run(ctx)).catch((err) => N.send('log', `command ${cmd.id} failed`, String(err && err.stack || err)));
  }

  // The app's own commands. Order matters twice: the first command whose key and condition match a key
  // press runs, and the Keyboard Shortcuts sheet lists them in this order.
  function registerCoreCommands() {
    const outside = (c) => !c.inEditor && !c.inInput;  // in the note list: the key acts on notes, not text
    const cmd = (id, title, key, run, extra = {}) => N.commands.register(Object.assign({ id, title, key, run }, extra));
    const describe = (id, title, keyLabel) => N.commands.register({ id, title, keyLabel, describe: true, palette: false });

    cmd('note.new', 'New Note', 'Ctrl+N', () => A.newNote());
    cmd('folder.new', 'New Folder', 'Ctrl+Shift+N', () => A.newFolder());
    cmd('search.focus', 'Search', 'Ctrl+F', () => { searchInput().focus(); searchInput().select(); });
    cmd('search.focusAlt', 'Search', 'Ctrl+Alt+F', () => searchInput().focus(), { palette: false, shortcutTitle: null });
    cmd('note.delete', 'Delete Note', ['Ctrl+Backspace', 'Ctrl+Delete'], () => ACTIONS.deleteNote(), { when: outside });
    cmd('note.toggleLock', 'Lock Note', 'Ctrl+L', () => { const n = currentNote(); if (n) (n.locked ? A.removeLock() : A.lockNote()); });
    cmd('note.print', 'Print', 'Ctrl+P', () => N.send('print'));
    cmd('style.title', 'Title', 'Ctrl+Shift+T', () => N.editor.setStyle('title'));
    cmd('style.heading', 'Heading', 'Ctrl+Shift+H', () => N.editor.setStyle('heading'));
    cmd('style.subheading', 'Subheading', 'Ctrl+Shift+J', () => N.editor.setStyle('subheading'));
    cmd('style.body', 'Body', 'Ctrl+Shift+B', () => N.editor.setStyle('body'));
    cmd('style.mono', 'Monostyled', 'Ctrl+Shift+M', () => N.editor.setStyle('mono'));
    cmd('list.checklist', 'Checklist', 'Ctrl+Shift+L', () => N.editor.toggleList('checklist'));
    cmd('checklist.toggleChecked', 'Mark as Checked', 'Ctrl+Shift+U', () => N.editor.toggleCheckedAtCaret());
    cmd('list.bullet', 'Bulleted List', 'Ctrl+Shift+7', () => N.editor.toggleList('bullet'));
    cmd('list.dashed', 'Dashed List', 'Ctrl+Shift+8', () => N.editor.toggleList('dashed'));
    cmd('list.numbered', 'Numbered List', 'Ctrl+Shift+9', () => N.editor.toggleList('numbered'));
    cmd('insert.noteLink', 'Link to Note…', 'Ctrl+Alt+K', () => A.linkToNote(),
      { icon: 'link', when: () => N.editor.isMounted() && !N.editor.isReadOnly(), shortcutTitle: 'Link to a note' });
    cmd('block.quote', 'Block Quote', "Ctrl+'", () => N.editor.toggleQuote());
    cmd('table.insert', 'Table', 'Ctrl+Alt+T', () => N.editor.insertTable());
    cmd('text.indent', 'Indent', 'Ctrl+]', () => N.editor.indent(), { shortcutTitle: 'Indent / outdent', keyLabel: 'Ctrl+] / Ctrl+[' });
    cmd('text.outdent', 'Outdent', 'Ctrl+[', () => N.editor.outdent(), { shortcutTitle: null });
    describe('text.inline', 'Bold / italic / underline', 'Ctrl+B / I / U');
    describe('text.scripts', 'Superscript / subscript', 'Ctrl+Alt+= / Ctrl+Alt+-');
    describe('text.plainPaste', 'Paste and match style', 'Ctrl+Shift+V');
    cmd('view.list', 'View as List', 'Ctrl+1', () => setView('list'), { shortcutTitle: 'List / gallery view', keyLabel: 'Ctrl+1 / Ctrl+2' });
    cmd('view.gallery', 'View as Gallery', 'Ctrl+2', () => setView('gallery'), { shortcutTitle: null });
    cmd('view.sidebar', 'Show or Hide Folders', 'Ctrl+Alt+S', () => A.toggleSidebar(), { icon: 'sidebar', when: () => !body.classList.contains('place-view') });
    cmd('view.foldAll', 'Fold or Unfold All Headings', 'Ctrl+Alt+E', () => N.editor.toggleAllFolds(), { when: () => N.editor.isMounted() });
    cmd('text.bigger', 'Bigger Text', ['Ctrl+=', 'Ctrl++'], () => setTextSize(1), { shortcutTitle: 'Bigger / smaller text', keyLabel: 'Ctrl+= / Ctrl+-' });
    cmd('text.smaller', 'Smaller Text', 'Ctrl+-', () => setTextSize(-1), { shortcutTitle: null });
    cmd('text.resetSize', 'Default Text Size', 'Ctrl+0', () => { A.setSetting('textSize', 15); applyTextSize(); }, { shortcutTitle: null });
    cmd('notes.selectAll', 'Select All Notes', 'Ctrl+A', () => A.selectAll(), { when: outside, shortcutTitle: null });
    cmd('notes.undo', 'Undo', 'Ctrl+Z', () => undoOrRedo('undo'), { when: outside, shortcutTitle: null });
    cmd('notes.redo', 'Redo', ['Ctrl+Shift+Z', 'Ctrl+Y'], () => undoOrRedo('redo'), { when: outside, shortcutTitle: null });
    describe('place.switch', 'Places at the top left (when a plugin adds one)', 'Ctrl+← / Ctrl+→, or Ctrl+Tab');
    cmd('app.palette', 'Command Palette', 'Ctrl+Shift+P', () => A.openPalette(), { palette: false });
    cmd('app.import', 'Import from Another App…', null, () => N.welcome.open());
    cmd('app.settings', 'Settings', 'Ctrl+,', () => A.openSettings());
    cmd('app.shortcuts', 'Keyboard Shortcuts', null, () => A.showShortcuts());
    cmd('app.about', 'About Cahier', null, () => A.showAbout());
    describe('app.quit', 'Quit', 'Ctrl+Q');
    describe('slash.menu', 'Command menu (enable in Settings)', '/');
  }

  function setTextSize(delta) {
    A.setSetting('textSize', N.clamp((S.settings.textSize || 15) + delta, 10, 32));
    applyTextSize();
  }

  // -------------------------------------------------------------- actions

  const ACTIONS = {
    place: (b) => A.setMode(b.dataset.place),
    newFolder: () => A.newFolder(),
    showUpdate: () => N.updates.open(),
    newNote: () => A.newNote(),
    retrySaves: () => N.editor.retrySaves(),
    deleteNote: () => (S.selection.size > 1 ? A.deleteSelected() : A.deleteNote()),
    deleteSelected: () => A.deleteSelected(),
    localCopy: () => A.localCopy(),
    recoverNote: () => A.recoverNote(),
    toggleSidebar: () => A.toggleSidebar(),
    viewList: () => setView('list'),
    viewGallery: () => setView('gallery'),
    galleryBack,
    checklist: () => N.editor.toggleList('checklist'),
    table: () => N.editor.insertTable(),
    clearSearch: () => { clearSearch(true); searchInput().focus(); },
    showHint: () => {
      const h = document.getElementById('unlock-hint');
      h.textContent = S.lock.hint ? `Hint: ${S.lock.hint}` : 'No hint was set.';
      h.hidden = false;
    },
  };

  function initActions() {
    // Toolbar buttons keep the editor selection intact.
    document.addEventListener('mousedown', (e) => {
      const b = e.target.closest('.toolbar button, .table-tools button');
      if (b) e.preventDefault();
    });
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-action]');
      if (!b || b.disabled) return;
      const fn = ACTIONS[b.dataset.action];
      if (!fn) return;
      if (b.classList.contains('pressed') && N.ui.popoverOpen()) { N.ui.closePopover(); return; }
      fn(b);
    });
    document.addEventListener('contextmenu', (e) => {
      const ed = N.editor.root();
      if (ed && ed.contains(e.target)) return; // native menu with spelling suggestions
      if (e.target.matches('input, textarea')) return;
      e.preventDefault();
    });
    searchInput().addEventListener('input', runSearch);
    document.addEventListener('mousedown', () => { leftNote = null; }, true);
    document.addEventListener('focusin', (e) => {
      leftNote = null;
      if (e.relatedTarget && inNote(e.target)) revealNote();  // null when the window regains focus
      updatePrivacy();
    });
    document.getElementById('editor-scroll').addEventListener('mousedown', revealNote, true);
    document.addEventListener('focusout', (e) => {
      // Still the active element: the window lost the focus, not the note. onWindowActive tells about that,
      // and knows Cahier's own menus, dialogs and drags from another window.
      if (document.activeElement !== e.target) updatePrivacy(e.relatedTarget);
    });
    // Python needs to know whether typing is going on, so Ctrl+Left/Right move the cursor instead of switching modes.
    const reportTextFocus = () => setTimeout(() => {
      const el = document.activeElement;
      N.send('setTextFocus', !!el && (el.isContentEditable || el.matches('input, textarea')));
    });
    document.addEventListener('focusin', reportTextFocus);
    document.addEventListener('focusout', reportTextFocus);
    document.getElementById('unlock-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('unlock-input');
      if (await N.call('unlock', input.value)) {
        S.lock.unlocked = true;
        await openNote(S.currentNoteId);
        N.editor.focus();  // focus was in the password field: land in the note, unblurred
        revealNote();
      } else {
        input.value = '';
        const form = e.target;
        form.classList.remove('shake');
        void form.offsetWidth;
        form.classList.add('shake');
      }
    });
  }

  // The app's own helpers for its other modules (noteactions.js, menus.js, locking.js, settings.js): not for
  // plugins.
  A._ = {
    actions: ACTIONS, neighbourOf, leaveCurrent, folderMenu, versionMenuItems, setView, showView, readOnlyToast,
    openNote, updateToolbar, currentNote, applyLayout, applyStyle, applyTextSize, applyTheme, noTransparency,
    sidebarGlass, styleName,
  };

  // ----------------------------------------------------------------- boot

  // Background mode hides the window instead of closing it: save what is being edited.
  N.beforeHide = async function () {
    await N.editor.flush().catch(N.logError('saving before hiding'));
  };

  N.beforeQuit = async function () {
    await leaveCurrent().catch(N.logError('leaving the note before quitting'));  // unsaved edits are checked next
    if (N.editor.hasUnsaved() && !(await N.editor.retrySaves())) {
      N.send('holdQuit');  // Python would otherwise close the window after a few seconds
      const quit = await N.ui.confirm('Some changes couldn’t be saved',
        'If you quit now, the latest edits are lost. Keep Cahier open to let it try again.', 'Quit Anyway', true);
      if (!quit) return;
    }
    N.send('quitReady');
  };

  async function boot() {
    const data = await N.call('bootstrap');
    S.version = data.version;
    S.folders = data.folders;
    S.notes = new Map(data.notes.map((n) => [n.id, n]));
    S.settings = data.settings || {};
    S.defaultFolderId = data.defaultFolderId;
    S.systemTheme = data.systemTheme;
    S.lock = { configured: data.lockConfigured, unlocked: false, hint: data.lockHint };
    S.view = S.settings.view === 'gallery' ? 'gallery' : 'list';
    N.onWindowActive(data.windowActive);
    body.classList.toggle('rounded', !!data.rounded);
    body.classList.toggle('maximized', !!data.maximized);

    applyTheme();
    applyTextSize();
    S.look = data.look || {};
    await applyStyle();
    N.renderIcons();
    N.editor.init();
    N.sidebar.init();
    N.notelist.init();
    initActions();
    initDividers();
    applyLayout();
    registerCoreCommands();
    await N.plugins.init();
    document.addEventListener('keydown', onGlobalKey);
    for (const ev of ['keydown', 'mousedown', 'wheel']) document.addEventListener(ev, A.noteActivity, true);
    setInterval(A.checkAutoLock, 15000);
    window.addEventListener('resize', updateDragRegionsSoon);
    new MutationObserver(() => { overlayChanged(); updateDragRegionsSoon(); }).observe(document.getElementById('overlay-root'), { childList: true });

    N.places.register({ id: 'local', label: 'Local', title: 'Notes on this computer', order: 20 });

    // The app opens in the place where it was closed, if that place can start (iCloud: once set up), and
    // chooses before anything is drawn so another place never flashes first.
    S.scope = { type: 'local' };
    const last = N.places.get(S.settings.lastMode);
    const startOn = last && last.enabled() && (!last.canStart || await last.canStart()) ? last.id : 'local';
    await A.setMode(startOn);
    N.sidebar.render();
    N.notelist.render();
    const lastNote = S.settings.lastNote;
    const start = N.notelist.order.includes(lastNote) ? lastNote : N.notelist.order[0] ?? null;
    await A.selectNote(start, { force: true });
    document.getElementById('note-list').focus({ preventScroll: true });
    body.classList.add('ready');
    updateDragRegions();
    if (data.startAction === 'new-note') A.newNote();
    N.plugins.emit('appReady', {});
    A.reopenSettings();
  }

  // Once every script of the page has run: the app's other modules (noteactions.js, menus.js, export.js,
  // locking.js, settings.js, palette.js, welcome.js) load after this file, and boot uses them.
  document.addEventListener('DOMContentLoaded', () => {
    boot().catch((err) => N.send('log', 'boot failed', String(err && err.stack || err)));
  });
})(window.N = window.N || {});
