// Actions on notes (delete, recover, move, pin, duplicate) and their undo, and selecting several notes.
// Part of the app (N.app), loaded after app.js.
(function (N) {
  const A = N.app;
  const S = N.state;
  const _ = A._;

  // ------------------------------------------- undo for actions on notes
  // Ctrl+Z outside the editor undoes moving, pinning, deleting, recovering and duplicating notes.

  const undoStack = [];
  const redoStack = [];

  function record(label, undo, redo) {
    undoStack.push({ label, undo, redo });
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
  }

  A.undo = async function () {
    const step = undoStack.pop();
    if (!step) { N.ui.toast('Nothing to undo'); return; }
    await step.undo();
    redoStack.push(step);
    N.ui.toast(`Undo ${step.label}`);
  };

  A.redo = async function () {
    const step = redoStack.pop();
    if (!step) { N.ui.toast('Nothing to redo'); return; }
    await step.redo();
    undoStack.push(step);
    N.ui.toast(`Redo ${step.label}`);
  };

  // Where notes are: folder, pin and Recently Deleted. Moves, pins, deletes and recovers only change these.
  const placeOf = (ids) => ids.map((id) => S.notes.get(id)).filter(Boolean)
    .map((n) => ({ id: n.id, folderId: n.folderId, pinned: n.pinned, deletedAt: n.deletedAt }));

  async function putBack(places) {
    if (N.editor.noteId() != null) await N.editor.flush();
    const ids = [];
    for (const p of places) {
      if (!S.notes.has(p.id)) continue;  // deleted permanently since
      S.notes.set(p.id, await N.call('restoreNoteState', p.id, p.folderId, p.pinned, p.deletedAt));
      ids.push(p.id);
    }
    S.selection = new Set();
    A.refresh();
    const visible = N.notelist.order.filter((id) => ids.includes(id));
    if (visible.length > 1) await showSelection(visible, visible[0]);
    else await A.selectNote(visible[0] ?? (N.notelist.order.includes(S.currentNoteId) ? S.currentNoteId : N.notelist.order[0] ?? null), { force: true });
  }

  function recordPlaces(label, before) {
    const after = placeOf(before.map((p) => p.id));
    record(label, () => putBack(before), () => putBack(after));
  }

  A.deleteNote = async function (id = S.currentNoteId) {
    const n = S.notes.get(id);
    if (!n) return;
    const before = placeOf([id]);
    if (n.deletedAt) {
      const ok = await N.ui.confirm('Are you sure you want to delete this note?',
        "This note will be deleted immediately. You can't undo this action.", 'Delete', true);
      if (!ok) return;
    }
    const next = _.neighbourOf(id);
    if (N.editor.noteId() === id) {
      await N.editor.flush();
      N.editor.unmount();
    }
    if (n.deletedAt) {
      await N.call('deleteNote', id, true);
      S.notes.delete(id);
    } else {
      S.notes.set(id, await N.call('deleteNote', id, false));
      recordPlaces('Delete', before);
    }
    const step = !n.deletedAt && undoStack[undoStack.length - 1];
    if (S.currentNoteId === id) S.currentNoteId = null;
    A.refresh();
    if (S.view === 'gallery' && S.galleryOpen) { S.galleryOpen = false; _.applyLayout(); }
    await A.selectNote(N.notelist.order.includes(next) ? next : N.notelist.order[0] ?? null, { force: true });
    if (step) N.ui.toast(`“${n.title || 'New Note'}” moved to Recently Deleted`, { label: 'Undo', run: () => undoStep(step) });
  };

  // Undo one recorded step from a toast's Undo button, also when other steps came after it.
  async function undoStep(step) {
    const i = undoStack.lastIndexOf(step);
    if (i === -1) return;
    undoStack.splice(i, 1);
    await step.undo();
    redoStack.push(step);
  }

  A.recoverNote = async function (id = S.currentNoteId) {
    const n = S.notes.get(id);
    if (!n || !n.deletedAt) return;
    const next = _.neighbourOf(id);
    const before = placeOf([id]);
    S.notes.set(id, await N.call('recoverNote', id));
    recordPlaces('Recover', before);
    A.refresh();
    if (S.scope.type === 'trash') await A.selectNote(N.notelist.order.includes(next) ? next : N.notelist.order[0] ?? null, { force: true });
    else await _.openNote(id);
    N.ui.toast('Note recovered');
  };

  A.moveNote = async function (id, folderId) {
    const n = S.notes.get(id);
    if (!n || (n.folderId === folderId && !n.deletedAt)) return;
    if (n.readOnly) { _.readOnlyToast(); return; }
    if (N.editor.noteId() === id) await N.editor.flush();
    const next = _.neighbourOf(id);
    const before = placeOf([id]);
    S.notes.set(id, await N.call('moveNote', id, folderId));
    recordPlaces('Move', before);
    A.refresh();
    if (id === S.currentNoteId && !N.notelist.order.includes(id)) {
      await A.selectNote(N.notelist.order.includes(next) ? next : N.notelist.order[0] ?? null);
    } else if (id === S.currentNoteId) {
      await _.openNote(id);
    }
    const f = S.folders.find((x) => x.id === folderId);
    N.ui.toast(`Moved to “${f ? f.name : 'Notes'}”`);
  };

  A.togglePin = async function (id = S.currentNoteId) {
    const n = S.notes.get(id);
    if (!n || n.deletedAt) return;
    if (n.readOnly) { _.readOnlyToast(); return; }
    const before = placeOf([id]);
    S.notes.set(id, await N.call('setPinned', id, !n.pinned));
    recordPlaces(n.pinned ? 'Unpin' : 'Pin', before);
    N.notelist.render();
  };

  A.duplicateNote = async function (id = S.currentNoteId) {
    if (N.editor.noteId() === id) await N.editor.flush();
    const meta = await N.call('duplicateNote', id);
    S.notes.set(meta.id, meta);
    let copy = meta;
    record('Duplicate', async () => {
      const cur = S.notes.get(copy.id);
      if (!cur) return;
      if (N.editor.noteId() === copy.id) { await N.editor.flush(); N.editor.unmount(); }
      const edited = (S.notes.get(copy.id) || cur).updatedAt !== copy.updatedAt;
      // An untouched copy simply disappears; one edited since goes to Recently Deleted, so nothing is lost.
      if (edited) S.notes.set(copy.id, await N.call('deleteNote', copy.id, false));
      else { await N.call('deleteNote', copy.id, true); S.notes.delete(copy.id); }
      if (S.currentNoteId === copy.id) S.currentNoteId = null;
      A.refresh();
      await A.selectNote(N.notelist.order.includes(id) ? id : N.notelist.order[0] ?? null, { force: true });
    }, async () => {
      if (!S.notes.has(id)) return;
      copy = await N.call('duplicateNote', id);
      S.notes.set(copy.id, copy);
      A.refresh();
      await A.selectNote(copy.id);
    });
    A.refresh();
    await A.selectNote(meta.id);
  };

  // ------------------------------------------------------ multi-selection

  async function showSelection(ids, anchor = S.currentNoteId) {
    await _.leaveCurrent();  // may discard an empty new note
    ids = ids.filter((id) => S.notes.has(id));
    if (ids.length < 2) { await A.selectNote(ids[0] ?? null, { force: true }); return; }
    N.editor.unmount();
    S.selection = new Set(ids);
    S.currentNoteId = anchor;
    document.getElementById('multi-title').textContent = `${ids.length} Notes Selected`;
    _.showView('multi');
    N.notelist.updateSelection();
    _.updateToolbar();
  }

  A.selectAll = () => showSelection(N.notelist.order.slice());

  A.toggleSelect = function (id) {
    const ids = new Set(S.selection.size > 1 ? S.selection : S.currentNoteId != null ? [S.currentNoteId] : []);
    if (ids.has(id)) ids.delete(id); else ids.add(id);
    const list = N.notelist.order.filter((x) => ids.has(x));
    return list.length > 1 ? showSelection(list, id) : A.selectNote(list[0] ?? id, { force: true });
  };

  A.selectRange = function (id) {
    const order = N.notelist.order;
    const a = order.indexOf(S.currentNoteId);
    const b = order.indexOf(id);
    if (a === -1 || b === -1 || a === b) return A.selectNote(id);
    return showSelection(order.slice(Math.min(a, b), Math.max(a, b) + 1), S.currentNoteId);
  };

  A.deleteNotes = async function (ids) {
    if (ids.length === 1 && S.selection.size < 2) return A.deleteNote(ids[0]);
    const notes = ids.map((id) => S.notes.get(id)).filter(Boolean);
    if (!notes.length) return;
    if (notes.some((n) => n.deletedAt)) {
      const ok = await N.ui.confirm(`Are you sure you want to delete ${notes.length} notes?`,
        "Notes in Recently Deleted are deleted immediately. You can't undo this action.", 'Delete', true);
      if (!ok) return;
    }
    if (ids.includes(N.editor.noteId())) { await N.editor.flush(); N.editor.unmount(); }
    const before = placeOf(notes.filter((n) => !n.deletedAt).map((n) => n.id));
    for (const n of notes) {
      if (n.deletedAt) { await N.call('deleteNote', n.id, true); S.notes.delete(n.id); }
      else S.notes.set(n.id, await N.call('deleteNote', n.id, false));
    }
    if (before.length) recordPlaces('Delete', before);
    S.selection = new Set();
    S.currentNoteId = null;
    A.refresh();
    await A.selectNote(N.notelist.order[0] ?? null, { force: true });
  };
  A.deleteSelected = () => A.deleteNotes(N.notelist.order.filter((id) => S.selection.has(id)));

  A.moveNotes = async function (ids, folderId) {
    if (ids.length === 1 && S.selection.size < 2) return A.moveNote(ids[0], folderId);
    const movable = ids.map((id) => S.notes.get(id)).filter((n) => n && !n.readOnly);
    if (!movable.length) { _.readOnlyToast(); return; }
    if (ids.includes(N.editor.noteId())) await N.editor.flush();
    const before = placeOf(movable.map((n) => n.id));
    for (const n of movable) S.notes.set(n.id, await N.call('moveNote', n.id, folderId));
    recordPlaces('Move', before);
    S.selection = new Set();
    A.refresh();
    await A.selectNote(N.notelist.order.includes(S.currentNoteId) ? S.currentNoteId : N.notelist.order[0] ?? null, { force: true });
    const f = S.folders.find((x) => x.id === folderId);
    const skipped = ids.length - movable.length;
    N.ui.toast(`Moved ${movable.length} ${movable.length === 1 ? 'note' : 'notes'} to “${f ? f.name : 'Notes'}”` +
      (skipped ? `. ${skipped} read-only ${skipped === 1 ? 'note stays' : 'notes stay'} where ${skipped === 1 ? 'it is' : 'they are'}` : ''));
  };

  async function recoverSelected() {
    const ids = [...S.selection];
    const before = placeOf(ids);
    for (const id of ids) S.notes.set(id, await N.call('recoverNote', id));
    recordPlaces('Recover', before);
    S.selection = new Set();
    A.refresh();
    await A.selectNote(N.notelist.order[0] ?? null, { force: true });
    N.ui.toast(`${ids.length} notes recovered`);
  }

  A.selectionMenuItems = function () {
    const ids = N.notelist.order.filter((id) => S.selection.has(id));
    const notes = ids.map((id) => S.notes.get(id)).filter(Boolean);
    const count = `${notes.length} Notes`;
    if (notes.every((n) => n.deletedAt)) {
      return [
        { label: `Recover ${count}`, action: () => recoverSelected() },
        '-',
        { label: `Delete ${count} Permanently…`, danger: true, action: () => A.deleteSelected() },
      ];
    }
    return N.menus.build('selection', [
      ...(notes.some((n) => !n.readOnly) ? [{ label: 'Move to', icon: 'folder', submenu: _.folderMenu((f) => A.moveNotes(ids, f.id)) }, '-'] : []),
      N.menus.SLOT,
      { label: `Delete ${count}`, icon: 'trash', shortcut: 'Ctrl+⌫', action: () => A.deleteSelected() },
    ], { noteIds: ids });
  };
})(window.N);
