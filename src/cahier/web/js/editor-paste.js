// Pasting: what the clipboard holds becomes lines, a table, a link or files in the note. Part of the editor
// (N.editor), loaded after editor-lines.js.
(function (N) {
  const E = N.editor;
  const _ = E._;
  let plainNext = false;  // Ctrl+Shift+V: the next paste is without its look

  function onPaste(e) {
    if (!E.root() || !E.root().contains(e.target)) return;
    e.preventDefault();
    if (E.isReadOnly()) return;
    const dt = e.clipboardData;
    const files = Array.from(dt.files || []);
    const html = plainNext ? '' : dt.getData('text/html');
    const text = N.convert.stripJunk(dt.getData('text/plain') || '');
    plainNext = false;
    const clean = html ? N.convert.sanitize(html) : '';
    const probe = document.createElement('div');
    probe.innerHTML = clean;
    const htmlHasContent = !!(probe.textContent.trim() || probe.querySelector('table, img, .nt-file'));
    // A bare image (screenshots, images copied from a browser) is stored as an attachment.
    if (files.length && !(htmlHasContent && probe.textContent.trim())) { E.insertFiles(files); return; }
    _.history().commit();
    if (htmlHasContent) {
      insertPastedHtml(clean);
      _.hydrateAudio(E.root());
      _.hydrateExtensions(E.root());
      if (E.root().querySelector('img[src^="data:image/"]')) _.convertDataImages();
    } else if (text) {
      const t = text.trim();
      const table = N.convert.tsvToTable(text);
      if (/^(https?:\/\/|www\.)\S+$/i.test(t)) {
        const href = /^www\./i.test(t) ? 'https://' + t : t;
        _.insertInline(`<a href="${N.esc(href)}">${N.esc(t)}</a>&nbsp;`);
      } else if (table) insertPastedHtml(table);
      else if (text.includes('\n')) insertPastedHtml(N.convert.plainToHtml(text));
      else _.exec('insertText', text);
    }
    E.changed();
    _.history().commit();
  }

  const PASTE_BLOCK = /^(DIV|P|H1|H2|H3|PRE|UL|OL|TABLE|BLOCKQUOTE|HR)$/;
  const isBlockNode = (n) => n.nodeType === 1 && PASTE_BLOCK.test(n.tagName);
  const hasContent = (el) => !!(el.textContent.trim() || el.querySelector('img, table, .nt-file'));

  // Lists and plain lines pasted in a list become items of it: the first joins the text before the caret, the last
  // gets the text after it.
  function pasteItems(nodes, r) {
    const li = _.closestIn(r.startContainer, 'li');
    const isText = (n) => /^(DIV|P)$/.test(n.tagName) && !n.className && !n.querySelector('div, table, ul, ol');
    if (!li || !nodes.every((n) => /^(UL|OL)$/.test(n.tagName) || isText(n))) return false;
    const items = nodes.flatMap((n) => {
      if (/^(UL|OL)$/.test(n.tagName)) return Array.from(n.children);
      const item = document.createElement('li');
      item.append(...n.childNodes);
      return [item];
    });
    if (items[0].tagName !== 'LI') return false;
    const rest = document.createRange();
    rest.setStart(r.startContainer, r.startOffset);
    rest.setEnd(li, li.childNodes.length);
    const tail = document.createElement('li');
    tail.append(rest.extractContents());
    _.prune(li);
    _.prune(tail);
    const [first, ...others] = items;
    if (!hasContent(li)) {
      li.replaceChildren();
      if (first.dataset.checked) li.dataset.checked = first.dataset.checked;
    }
    li.append(...first.childNodes);
    li.after(...others);
    let end = others.length ? others[others.length - 1] : li;
    while (end.tagName !== 'LI') end = end.lastElementChild;
    if (end.lastChild && end.lastChild.nodeName === 'BR' && (end.childNodes.length > 1 || hasContent(tail))) end.lastChild.remove();
    const before = end.lastChild;
    if (hasContent(tail)) end.append(...tail.childNodes);
    if (!end.firstChild) end.innerHTML = '<br>';
    if (before && before.nodeType === 3) _.placeCaret(before, before.length);
    else _.placeCaret(end, before && before.nodeName !== 'BR' ? Array.prototype.indexOf.call(end.childNodes, before) + 1 : 0);
    return true;
  }

  // Insert sanitised HTML at the caret. Multi-line content is spliced in as real blocks: the current
  // line is split at the caret, the first pasted line joins its start and the last joins its end.
  function insertPastedHtml(html) {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    // Wrap stray inline runs between blocks into divs.
    let run = null;
    for (const n of Array.from(tmp.childNodes)) {
      if (isBlockNode(n)) { run = null; continue; }
      if (n.nodeType === 3 && !n.nodeValue.trim() && !run) { n.remove(); continue; }
      if (!run) { run = document.createElement('div'); n.before(run); }
      run.appendChild(n);
    }
    const nodes = Array.from(tmp.childNodes);
    if (!nodes.length) return;
    _.ensureSelection();
    let r = _.rangeInEditor();
    if (!r.collapsed) { _.deleteSelection(); r = _.rangeInEditor(); }
    const singleLine = nodes.length === 1 && nodes[0].tagName === 'DIV' && !nodes[0].querySelector('div, table, ul, ol');
    if (singleLine) { _.insertInline(nodes[0].innerHTML); return; }
    if (pasteItems(nodes, r)) return;
    // Blocks can't go inside a table cell or code block, nor headings and tables in a list: paste below that whole block.
    const container = _.closestIn(r.startContainer, 'td, li, pre');
    if (container) {
      let top = container;
      while (top.parentNode !== E.root()) top = top.parentNode;
      const after = document.createElement('div');
      after.innerHTML = '<br>';
      top.after(after);
      r = document.createRange();
      r.setStart(after, 0);
      r.collapse(true);
      _.sel().removeAllRanges();
      _.sel().addRange(r);
    }
    // The top-level block holding the caret (wrapping bare E.root() text if needed).
    let blk = r.startContainer;
    if (blk === E.root()) {
      blk = E.root().childNodes[r.startOffset] || null;
      if (!blk || !isBlockNode(blk)) { const d = document.createElement('div'); d.innerHTML = '<br>'; E.root().insertBefore(d, blk); blk = d; }
      r = document.createRange(); r.setStart(blk, 0); r.collapse(true);
    }
    // A line in a quote or a toggle is split there, not the quote or toggle around it.
    const inner = _.blockOf(r.startContainer);
    if (inner && /^(DIV|P|H1|H2|H3)$/.test(inner.tagName)) blk = inner;
    else while (blk.parentNode !== E.root()) blk = blk.parentNode;
    if (!isBlockNode(blk)) blk = _.lineBlock(r.startContainer);
    // Split the current line at the caret.
    const tailRange = document.createRange();
    tailRange.setStart(r.startContainer, r.startOffset);
    tailRange.setEnd(blk, blk.childNodes.length);
    const tail = blk.cloneNode(false);
    tail.appendChild(tailRange.extractContents());
    _.prune(blk);
    _.prune(tail);
    const headEmpty = !hasContent(blk);
    const tailEmpty = !hasContent(tail);
    blk.querySelectorAll('br').forEach((br) => { if (!br.nextSibling && hasContent(blk)) br.remove(); });

    const mergeable = (n) => n && /^(DIV|P)$/.test(n.tagName) && !n.querySelector('div, table, ul, ol');
    let removeHead = false;
    if (mergeable(nodes[0])) {
      // First pasted line continues the current one (an empty title line becomes the pasted title).
      const first = nodes.shift();
      if (headEmpty) blk.replaceChildren();
      while (first.firstChild) blk.appendChild(first.firstChild);
    } else if (headEmpty) {
      removeHead = !blk.className;
      if (!removeHead) blk.innerHTML = '<br>';  // a callout stays, empty
    }

    let anchor = blk;
    for (const n of nodes) { anchor.after(n); anchor = n; }

    // Where the caret goes: the end of the last pasted line, before any text that followed the caret.
    let caretHost = nodes.length ? anchor : blk;
    while (caretHost && /^(UL|OL)$/.test(caretHost.tagName) && caretHost.lastElementChild) caretHost = caretHost.lastElementChild;
    if (caretHost.tagName === 'TABLE') {
      const line = tailEmpty ? document.createElement('div') : tail;
      if (tailEmpty) line.innerHTML = '<br>';
      caretHost.after(line);
      if (removeHead) blk.remove();
      _.placeCaret(line, 0);
      return;
    }
    const marker = document.createElement('span');
    caretHost.appendChild(marker);
    if (!tailEmpty) {
      if (mergeable(tail) || caretHost === blk || /^(DIV|P|LI|H1|H2|H3)$/.test(caretHost.tagName)) {
        while (tail.firstChild) caretHost.appendChild(tail.firstChild);
      } else anchor.after(tail);
    }
    if (removeHead) blk.remove();
    const cr = document.createRange();
    cr.setStartBefore(marker);
    cr.collapse(true);
    marker.remove();
    _.sel().removeAllRanges();
    _.sel().addRange(cr);
  }

  Object.assign(_, { onPaste, isBlockNode, pastePlainNext: () => { plainNext = true; } });
})(window.N);
