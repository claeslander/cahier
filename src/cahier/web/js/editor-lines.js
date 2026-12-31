// What is done to whole lines: joining two (Backspace at the start, Delete at the end), deleting a selection over
// several, and giving the selected ones a style, a quote or a list. Done by hand, because WebKit gives text that
// moves the look it had (a heading's size inside a list item), leaves stray breaks, puts lists inside headings,
// and loses the caret at a table. Part of the editor (N.editor), loaded after editor-lists.js.
(function (N) {
  const E = N.editor;
  const _ = E._;
  const BLOCKS = 'div, p, h1, h2, h3, pre, ul, ol, li, blockquote, table, td, hr';
  const THINGS = 'img, hr, .nt-file, .nt-block, [contenteditable="false"]';

  const isLine = (el) => _.BLOCK_RE.test(el.tagName) && el.isContentEditable && !el.querySelector(BLOCKS);
  const isEmpty = (el) => !el.textContent.replace(/\u200b/g, '') && !el.querySelector(THINGS);

  // Nothing but the caret between it and the start (or end) of the line.
  function atEdge(line, r, back) {
    const rest = document.createRange();
    rest.selectNodeContents(line);
    if (back) rest.setEnd(r.startContainer, r.startOffset); else rest.setStart(r.endContainer, r.endOffset);
    return !rest.toString() && !rest.cloneContents().querySelector(THINGS);
  }

  // The line, table or other thing (a divider, a file) right before or after a line.
  function neighbour(line, back) {
    const all = N.$$(`${BLOCKS}, ${THINGS}`, E.root()).filter((el) => {
      if (el.parentElement.closest('table, [contenteditable="false"]') || el.matches('img')) return false;
      return el.tagName === 'TABLE' || el.matches(THINGS) || isLine(el);
    });
    return all[all.indexOf(line) + (back ? -1 : 1)] || null;
  }

  // Two lists of one kind that end up next to each other are one list: its numbers go on.
  function joinLists(a, b) {
    if (!a || !b || !/^(UL|OL)$/.test(a.tagName) || a.tagName !== b.tagName || _.kindOf(a) !== _.kindOf(b)) return;
    while (b.firstChild) a.appendChild(b.firstChild);
    b.remove();
  }

  function removeLine(line) {
    let gone = line;
    while (gone.parentElement !== E.root() && /^(UL|OL|LI|BLOCKQUOTE)$/.test(gone.parentElement.tagName) && gone.parentElement.children.length === 1) gone = gone.parentElement;
    const [before, after] = [gone.previousElementSibling, gone.nextElementSibling];
    gone.remove();
    joinLists(before, after);
  }

  // An emptied checklist item that takes the text of another line takes its tick too, or the lack of one: the
  // tick belongs to the text that went.
  function takeTick(keep, from) {
    if (keep.tagName !== 'LI') return;
    if (from.getAttribute('data-checked') === 'true' && _.kindOf(keep.parentElement) === 'checklist') keep.setAttribute('data-checked', 'true');
    else keep.removeAttribute('data-checked');
  }

  // Returns false when there is nothing to join here, and WebKit does what it does.
  function joinLines(back) {
    const r = _.rangeInEditor();
    const line = r && r.collapsed && _.blockOf(r.startContainer);
    if (!line || !isLine(line) || _.closestIn(line, 'td') || !atEdge(line, r, back)) return false;
    const other = neighbour(line, back);
    if (!other || other.matches(THINGS) || other.closest('.nt-fold-hidden')) return false;
    const [keep, gone] = back ? [other, line] : [line, other];
    if (gone.tagName !== 'TABLE' && !isPlain(gone) && gone.classList.length && gone.parentElement !== E.root()) return false;  // the head of a toggle
    _.history().commit();
    if (other.tagName === 'TABLE') {  // into its nearest cell; a table that ends the note keeps a line under it
      const cells = N.$$('td', other);
      if (isEmpty(line) && !(back && !line.nextElementSibling && line.parentElement === E.root())) removeLine(line);
      if (back) _.placeCaretAtEnd(cells[cells.length - 1]); else _.placeCaretAtStart(cells[0]);
    } else if (isEmpty(gone)) {
      removeLine(gone);
      if (back) _.placeCaretAtEnd(keep);
    } else if (isEmpty(keep) && /^(DIV|P|H1|H2|H3|PRE)$/.test(keep.tagName) && !keep.classList.length) {
      removeLine(keep);
      _.placeCaretAtStart(gone);
    } else {
      if (isEmpty(keep)) { takeTick(keep, gone); keep.replaceChildren(); }
      else if (keep.lastChild.nodeName === 'BR') keep.lastChild.remove();
      const last = keep.lastChild;
      const length = last && last.nodeType === 3 ? last.length : 0;
      const count = keep.childNodes.length;
      keep.append(...gone.childNodes);
      removeLine(gone);
      if (length) _.placeCaret(last, length); else if (count) _.placeCaret(keep, count); else _.placeCaretAtStart(keep);
    }
    E.changed();
    _.history().commit();
    _.showCaret();
    return true;
  }

  // Every line of the note, in order, and those the selection touches.
  const allLines = () => N.$$(BLOCKS, E.root()).filter(isLine);
  function selectedLines(r) {
    const lines = allLines();
    const at = (node, offset, end) => {
      const inside = lines.findIndex((l) => l.contains(node));
      if (inside >= 0) return inside;
      const child = node.childNodes[end ? offset - 1 : offset];  // between lines: the one the selection starts or ends with
      if (!child) return -1;
      return end ? lines.findLastIndex((l) => child.contains(l)) : lines.findIndex((l) => child.contains(l));
    };
    const first = at(r.startContainer, r.startOffset, false);
    const last = r.collapsed ? first : at(r.endContainer, r.endOffset, true);
    return first < 0 || last < first ? [] : lines.slice(first, last + 1);
  }

  // Runs a change that keeps every line a line, and selects the same text again.
  function keepSelection(change) {
    const r = _.rangeInEditor();
    const lines = allLines();
    const end = (node, offset) => {
      const i = lines.findIndex((l) => l.contains(node));
      if (i < 0) return null;
      const pre = document.createRange();
      pre.selectNodeContents(lines[i]);
      pre.setEnd(node, offset);
      return { node, offset, i, length: pre.toString().length };
    };
    const ends = r ? [end(r.startContainer, r.startOffset), end(r.endContainer, r.endOffset)] : [null];
    change();
    if (ends.includes(null)) return;
    const now = allLines();
    const back = ({ node, offset, i, length }) => {
      if (node.nodeType === 3 && node.isConnected) return [node, offset];
      const line = now[Math.min(i, now.length - 1)];
      const texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let left = length, t = texts.nextNode(); t; t = texts.nextNode()) { if (left <= t.length) return [t, left]; left -= t.length; }
      return [line, 0];
    };
    const range = document.createRange();
    range.setStart(...back(ends[0]));
    range.setEnd(...back(ends[1]));
    _.sel().removeAllRanges();
    _.sel().addRange(range);
  }

  const isPlain = (line) => /^(DIV|P|H1|H2|H3|PRE)$/.test(line.tagName) && !Array.from(line.classList).some((c) => !/^nt-fold/.test(c));

  function become(line, tag) {
    const el = document.createElement(tag);
    el.append(...line.childNodes);
    if (!el.firstChild) el.innerHTML = '<br>';
    if (line.dataset.indent) el.dataset.indent = line.dataset.indent;
    line.replaceWith(el);
    return el;
  }

  // Text straight in a cell, a quote or a callout gets the block inside it.
  function wrapInside(line, tag) {
    const el = document.createElement(tag);
    el.append(...line.childNodes);
    if (!el.firstChild) el.innerHTML = '<br>';
    line.append(el);
    return el;
  }

  function styleLines(tag) {
    const lines = selectedLines(_.rangeInEditor());
    if (!lines.length || (tag !== 'PRE' && lines.some((l) => l.tagName === 'PRE' && /\n./.test(l.textContent)))) return false;
    keepSelection(() => {
      for (const line of lines) {
        const plain = line.tagName === 'LI' ? _.unList([line])[0] : line;
        if (isPlain(plain)) become(plain, tag); else wrapInside(plain, tag);
      }
    });
    E.changed();
    return true;
  }

  // Quotes off when the selection starts in one; else the selected lines go in one quote.
  function quoteLines() {
    const lines = selectedLines(_.rangeInEditor());
    if (!lines.length) return false;
    const quotes = new Set(lines.map((l) => _.closestIn(l, 'blockquote')));
    keepSelection(() => {
      if (!quotes.has(null) || _.closestIn(lines[0], 'blockquote')) {
        for (const q of quotes) if (q) { if (isLine(q)) become(q, 'div'); else q.replaceWith(...q.childNodes); }
        return;
      }
      if (lines.length === 1) {
        const line = lines[0].tagName === 'LI' ? _.unList([lines[0]])[0] : lines[0];
        if (isPlain(line)) become(line, 'blockquote'); else wrapInside(line, 'blockquote');
        return;
      }
      let quote = null;
      for (let line of lines) {
        if (_.closestIn(line, 'td, blockquote')) { quote = null; continue; }
        if (line.tagName === 'LI') [line] = _.unList([line]);
        if (!quote || quote.nextSibling !== line) { quote = document.createElement('blockquote'); line.before(quote); }
        quote.append(line);
      }
    });
    E.changed();
    return true;
  }

  // Several selected lines: all of them in lists of this kind come out, else all of them become one.
  function listLines(kind) {
    const lines = selectedLines(_.rangeInEditor()).filter((l) => l.tagName === 'LI' || (isPlain(l) && !l.closest('td, li')));
    if (lines.length < 2) {
      // Text straight in a cell, a quote or a callout: the list goes inside it.
      const [line] = selectedLines(_.rangeInEditor());
      if (!line || line.tagName === 'LI') return false;
      keepSelection(() => _.makeList([isPlain(line) ? line : wrapInside(line, 'div')], kind));
      E.changed();
      return true;
    }
    const inKind = (l) => l.tagName === 'LI' && _.kindOf(l.parentElement) === kind;
    keepSelection(() => {
      if (lines.every(inKind)) { for (const li of lines) _.unList([li]); return; }
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.tagName === 'LI') { if (!inKind(line)) _.changeKind(line.parentElement, kind); continue; }
        const run = [line];
        while (lines[i + 1] && lines[i + 1] === run[run.length - 1].nextElementSibling && lines[i + 1].tagName !== 'LI') run.push(lines[++i]);
        _.makeList(run, kind);
      }
    });
    E.changed();
    return true;
  }

  // A selection that starts and ends in cells of one table empties what it covers; the cells stay. WebKit takes a
  // table away when all its text goes.
  function deleteInCells(r) {
    const [from, to] = [r.startContainer, r.endContainer].map((n) => _.closestIn(n, 'td'));
    if (!from || !to || from.closest('table') !== to.closest('table')) return false;
    if (from === to && r.toString() !== from.textContent) return false;
    _.history().commit();
    const ends = [r.startContainer, r.startOffset, r.endContainer, r.endOffset];
    for (const td of N.$$('td', from.closest('table')).filter((c) => r.intersectsNode(c))) {
      const part = document.createRange();
      part.selectNodeContents(td);
      if (td === from) part.setStart(ends[0], ends[1]);
      if (td === to) part.setEnd(ends[2], ends[3]);
      part.deleteContents();
      prune(td);
      if (isEmpty(td)) td.innerHTML = '<br>';
    }
    if (isEmpty(from)) _.placeCaret(from, 0); else _.placeCaret(ends[0], ends[1]);
    E.changed();
    return true;
  }

  // Deletes a selection that ends in another line than it starts in: the rest of the last line joins the first.
  // False when WebKit can do it (within one line), or has to (a table cell).
  function deleteLines() {
    const r = _.rangeInEditor();
    if (!r || r.collapsed) return false;
    if (deleteInCells(r)) return true;
    const lines = selectedLines(r);
    const [first, last] = [lines[0], lines[lines.length - 1]];
    if (lines.length < 2 || first.closest('td') || last.closest('td') || !first.contains(r.startContainer) || !last.contains(r.endContainer)) return false;
    _.history().commit();
    const head = document.createRange();
    head.setStart(r.startContainer, r.startOffset);
    head.setEnd(first, first.childNodes.length);
    const tail = document.createRange();
    tail.setStart(last, 0);
    tail.setEnd(r.endContainer, r.endOffset);
    const between = N.$$(`${BLOCKS}, ${THINGS}`, E.root()).filter((el) => r.intersectsNode(el) && !el.contains(first) && !el.contains(last) &&
      !first.contains(el) && !last.contains(el));
    tail.deleteContents();
    head.deleteContents();
    for (const el of between) if (el.isConnected && (isLine(el) || el.matches(`table, ${THINGS}`))) removeLine(el);
    if (last.lastChild && last.lastChild.nodeName === 'BR' && last.childNodes.length > 1) last.lastChild.remove();
    const count = first.childNodes.length;
    const before = first.lastChild;
    const length = before && before.nodeType === 3 ? before.length : 0;
    if (isEmpty(first)) takeTick(first, last);
    if (!isEmpty(last)) first.append(...last.childNodes);
    removeLine(last);
    if (!first.firstChild || (isEmpty(first) && !first.querySelector('br'))) first.innerHTML = '<br>';
    if (length) _.placeCaret(before, length); else if (count && !isEmpty(first)) _.placeCaret(first, count); else _.placeCaretAtStart(first);
    E.changed();
    _.showCaret();
    return true;
  }

  // Bold, a link and so on that has nothing in it any more.
  function prune(el) {
    for (const n of N.$$('b, strong, i, em, u, s, strike, sup, sub, a, span', el).reverse()) {
      if (!n.textContent && !n.className && !n.querySelector('img, br, input, canvas') && !n.closest('[contenteditable="false"]')) n.remove();
    }
  }

  const deleteSelection = () => {
    if (_.deleteLines()) return;
    const r = _.rangeInEditor();
    if (r && !r.collapsed) { _.beforeDelete(); document.execCommand('delete'); _.afterDelete(); }
  };

  // A line break in a line, as an element: WebKit puts a newline character in the text, which is only a space to
  // whatever the text is copied to. Monostyled text keeps newlines, but HTML drops one at its very start.
  function insertBreak() {
    deleteSelection();
    const r = _.rangeInEditor();
    const block = r && _.blockOf(r.startContainer);
    if (!block) return false;
    if (block.tagName === 'PRE') {
      _.exec('insertLineBreak');
      const first = block.firstChild;
      if (first && first.nodeType === 3 && first.nodeValue[0] === '\n') {
        const at = _.rangeInEditor();
        const offset = at.startContainer === first ? at.startOffset - 1 : 0;
        first.deleteData(0, 1);
        first.before(document.createElement('br'));
        if (first.length) _.placeCaret(first, Math.max(0, offset)); else _.placeCaret(block, 1);
      }
      return true;
    }
    const br = document.createElement('br');
    r.insertNode(br);
    const rest = document.createRange();
    rest.setStartAfter(br);
    rest.setEnd(block, block.childNodes.length);
    const after = rest.cloneContents();
    if (!after.textContent && !after.querySelector('br, img, table, ul, ol')) br.after(document.createElement('br'));
    _.placeCaret(br.parentNode, Array.prototype.indexOf.call(br.parentNode.childNodes, br) + 1);
    E.changed();
    return true;
  }

  // Sanitized HTML without lines of its own, at the caret. By hand, because WebKit's insertHTML wraps the text
  // around it in spans that hold on to how it looked.
  function insertInline(html) {
    _.ensureSelection();
    deleteSelection();
    let r = _.rangeInEditor();
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    if (_.closestIn(r.startContainer, 'pre')) { _.exec('insertText', tmp.textContent); return; }
    const block = _.lineBlock(r.startContainer === E.root() ? r.startContainer.childNodes[r.startOffset] || r.startContainer.lastChild : r.startContainer);
    if (!block || !tmp.firstChild) return;
    if (isEmpty(block) && !_.closestIn(r.startContainer, '[contenteditable="false"]')) {
      block.replaceChildren();
      r = document.createRange();
      r.setStart(block, 0);
    }
    const link = tmp.querySelector('a') && _.closestIn(r.startContainer, 'a');
    if (link) {  // a link goes next to another, not in it
      const tail = document.createRange();
      tail.setStart(r.startContainer, r.startOffset);
      tail.setEndAfter(link);
      const rest = tail.extractContents();
      link.after(rest);
      r = document.createRange();
      r.setStartAfter(link);
    }
    let last = tmp.lastChild;
    const nodes = document.createDocumentFragment();
    nodes.append(...tmp.childNodes);
    r.insertNode(nodes);
    prune(block);
    while (last.lastChild && last.nodeType === 1 && last.isContentEditable && !last.matches('a, .nt-file')) last = last.lastChild;
    if (last.nodeType === 3) _.placeCaret(last, last.length);
    else _.placeCaret(last.parentNode, Array.prototype.indexOf.call(last.parentNode.childNodes, last) + 1);
    E.changed();
  }

  // Headings are bold as they are: taking bold off part of one would only make it look like another kind.
  const isBoldLine = (line) => !!line && line !== E.root() && Number(getComputedStyle(line).fontWeight) >= 600;
  function evenHeadings() {
    keepSelection(() => {
      for (const n of N.$$('span[style*="font-weight"]', E.root()).filter((s) => isBoldLine(_.blockOf(s)))) {
        n.style.removeProperty('font-weight');
        if (!n.getAttribute('style')) n.replaceWith(...n.childNodes);
      }
    });
  }

  // What WebKit still deletes itself (in cells): the look it wraps moved text in goes.
  let styled = null;
  const spans = () => N.$$('span[style]', E.root());
  const beforeDelete = () => { styled = new Set(spans()); };
  function afterDelete() {
    if (!styled) return;
    const r = _.rangeInEditor();
    const caret = r && r.collapsed ? [r.startContainer, r.startOffset] : null;
    for (const span of spans()) if (!styled.has(span)) span.replaceWith(...span.childNodes);
    styled = null;
    if (caret && caret[0].isConnected && caret[0].nodeType === 3) _.placeCaret(...caret);
    // Deleting a divider can leave the empty line before it without anything to stand on.
    const bare = N.$$('div:empty, li:empty, blockquote:empty', E.root()).find((el) => !el.closest('[contenteditable="false"]'));
    if (bare && !bare.className) { bare.innerHTML = '<br>'; _.placeCaret(bare, 0); }
  }

  Object.assign(_, { allLines, isEmpty, removeLine, insertBreak, insertInline, deleteSelection, evenHeadings, isBoldLine, prune, joinLines, joinLists, styleLines, quoteLines, listLines, deleteLines, selectedLines, keepSelection, beforeDelete, afterDelete });
})(window.N);
