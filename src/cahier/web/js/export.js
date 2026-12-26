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

  // A note as a web page of its own.
  N.convert.toHtmlDocument = function (title, bodyHtml) {
    // The editor's player needs its scripts; an exported page gets the browser's own.
    const tmp = document.createElement('div');
    tmp.innerHTML = bodyHtml;
    // Formulas as the Math plugin exports them (MathML, which browsers show on their own); without it,
    // as their TeX.
    for (const m of tmp.querySelectorAll('.nt-math')) {
      const display = m.getAttribute('data-display') === 'true';
      const out = document.createElement(display ? 'div' : 'span');
      const tex = m.getAttribute('data-tex') || '';
      if (N.convert.formulaToExport) out.innerHTML = N.convert.formulaToExport(tex, display);  // html-safe: KaTeX's MathML
      else out.textContent = tex;
      m.replaceWith(out);
    }
    for (const a of tmp.querySelectorAll('a.nt-audio')) {
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.setAttribute('src', a.getAttribute('href'));
      a.replaceWith(audio);
    }
    bodyHtml = tmp.innerHTML;
    return `<!doctype html>
<html><head><meta charset="utf-8"><title>${N.esc(title || 'Note')}</title>
<style>
:root { --mono-font: ui-monospace, "SF Mono", "JetBrains Mono", "DejaVu Sans Mono", monospace; }
body { font: 15px/1.45 -apple-system, "SF Pro Text", Inter, Cantarell, "Noto Sans", sans-serif; color: #1d1d1f; max-width: 760px; margin: 40px auto; padding: 0 24px; }
h1 { font-size: 28px; } h2 { font-size: 21px; } h3 { font-size: 17px; } h1 b, h2 b, h3 b { font-weight: inherit; }
pre { font-family: var(--mono-font); font-size: 13px; white-space: pre-wrap; }
blockquote { border-left: 3px solid #d0d0d5; margin: 0; padding-left: 12px; }
hr { border: 0; height: 1px; margin: 14px 0; background: #d0d0d5; }
ul.dashed { list-style: none; padding-left: 22px; } ul.dashed > li::before { content: "–"; margin-left: -16px; width: 16px; display: inline-block; }
ul.checklist { list-style: none; padding-left: 4px; } ul.checklist > li::before { content: "○"; margin-right: 8px; color: #999; }
ul.checklist > li[data-checked="true"]::before { content: "●"; color: #e5a900; }
table { border-collapse: collapse; } td { border: 1px solid #ddd; padding: 6px 10px; vertical-align: top; }
img { max-width: 100%; border-radius: 6px; } a { color: #b8860b; }
</style></head><body>${bodyHtml}</body></html>`;
  };
})(window.N = window.N || {});
