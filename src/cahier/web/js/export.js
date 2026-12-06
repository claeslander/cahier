// Exporting and importing notes: one note as HTML, Markdown, text or PDF; every note as files in a folder;
// .txt, .md and .html files as new notes. Part of the app (N.app), loaded after app.js.
(function (N) {
  const A = N.app;
  const S = N.state;

  A.exportNote = async function (fmt) {
    const n = A.currentNote();
    if (!n || !N.editor.root()) return;
    await N.editor.flush();
    const root = N.editor.root();
    const title = n.title || 'New Note';
    let content = '';
    if (fmt === 'html') content = N.convert.toHtmlDocument(title, root.innerHTML);
    else if (fmt === 'markdown') content = N.convert.toMarkdown(root);
    else if (fmt === 'text') content = N.editor.plainText();
    const ok = await N.call('exportNote', fmt, content, title);
    if (ok && fmt !== 'pdf') N.ui.toast('Note exported');
  };

  // Every note (not the Recently Deleted ones) as files in a new folder, with its folders as
  // subfolders and its photos and files next to it: a copy that opens without the app.
  // Locked notes are left out: their content must not end up on disk unencrypted.
  A.exportAll = async function (fmt) {
    await N.editor.flush();
    const dir = await N.call('chooseExportFolder');
    if (!dir) return;
    const folders = new Map(S.folders.map((f) => [f.id, f]));
    const pathOf = (id) => {
      const out = [];
      for (let f = folders.get(id), guard = 0; f && guard < 50; f = folders.get(f.parentId), guard++) out.unshift(f.name);
      return out;
    };
    const notes = Array.from(S.notes.values()).filter((n) => !n.deletedAt);
    let written = 0;
    let locked = 0;
    const failed = [];
    N.ui.toast(`Exporting ${notes.length} notes…`);
    for (const n of notes) {
      if (n.locked) { locked++; continue; }
      try {
        const body = N.editor.pendingBody(n.id) ?? (await N.call('getNote', n.id)).body;
        // An inert document: nothing in the note loads or runs while it is converted.
        const doc = document.implementation.createHTMLDocument('');
        doc.body.innerHTML = body;
        const title = n.title || 'New Note';
        const content = fmt === 'md' ? N.convert.toMarkdown(doc.body) : N.convert.toHtmlDocument(title, doc.body.innerHTML);
        await N.call('exportWrite', pathOf(n.folderId), title, fmt, content, n.updatedAt);
        written++;
      } catch (err) {
        failed.push(n.title || 'New Note');
        N.send('log', 'export failed', n.id, String(err && err.message || err));
      }
    }
    N.send('finishExport', true);
    const extra = [locked && `${locked} locked ${locked === 1 ? 'note was' : 'notes were'} left out.`,
      failed.length && `Couldn’t export: ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? '…' : ''}`].filter(Boolean);
    if (extra.length) N.ui.alert(`Exported ${written} ${written === 1 ? 'note' : 'notes'} to “${dir}”`, extra.join(' '));
    else N.ui.toast(`Exported ${written} ${written === 1 ? 'note' : 'notes'}`);
  };

  A.copyText = function (text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    N.ui.toast('Copied');
  };

  A.importNotes = async function () {
    const files = await N.call('importFiles');
    if (!files.length) return;
    const folderId = S.scope.type === 'folder' ? S.scope.id : S.defaultFolderId;
    const scratch = document.createElement('div');
    scratch.className = 'editor import-scratch';
    document.body.appendChild(scratch);
    let last = null;
    for (const f of files) {
      let html;
      if (f.ext === 'md' || f.ext === 'markdown') html = N.convert.markdownToHtml(f.text);
      else if (f.ext === 'html' || f.ext === 'htm') html = N.convert.sanitize(f.text);
      else html = N.convert.textToHtml(f.text);
      scratch.innerHTML = html;
      const first = scratch.firstElementChild;
      if (!first || first.tagName !== 'H1') scratch.insertAdjacentHTML('afterbegin', `<h1>${N.esc(f.name)}</h1>`);
      last = await N.call('importNote', folderId, N.editor.serialize(scratch));
      S.notes.set(last.id, last);
    }
    scratch.remove();
    A.refresh();
    if (last) await A.selectNote(last.id);
    N.ui.toast(`Imported ${files.length} ${files.length === 1 ? 'note' : 'notes'}`);
  };
})(window.N = window.N || {});
