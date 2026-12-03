// The note editor: a contenteditable surface with Notes-style blocks, lists, checklists,
// tables and attachments, plus its own undo history and autosave.
(function (N) {
  const E = (N.editor = {});
  const STYLE_TAGS = { title: 'h1', heading: 'h2', subheading: 'h3', body: 'div', mono: 'pre' };
  const BLOCK_RE = /^(H1|H2|H3|DIV|P|PRE|LI|BLOCKQUOTE|TD)$/;

  let root = null;        // the live #editor element
  let note = null;        // meta of the mounted note
  let history = null;
  let readOnly = true;
  let dirty = false;
  let savedRange = null;
  let plainPaste = false;
  let saveTimer = null;

  E.root = () => root;
  E.noteId = () => (note ? note.id : null);
  E.isReadOnly = () => readOnly;
  E.isMounted = () => !!note;

  // ------------------------------------------------------------ selection

  const sel = () => window.getSelection();

  function rangeInEditor() {
    const s = sel();
    if (!root || !s.rangeCount) return null;
    const r = s.getRangeAt(0);
    return root.contains(r.commonAncestorContainer) ? r : null;
  }

  function closestIn(node, selector) {
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    const found = el && el.closest(selector);
    return found && root && root.contains(found) && found !== root ? found : null;
  }

  function blockOf(node) {
    while (node && node !== root) {
      if (node.nodeType === 1 && BLOCK_RE.test(node.tagName)) return node;
      node = node.parentNode;
    }
    return null;
  }

  function placeCaret(node, offset = 0) {
    const r = document.createRange();
    r.setStart(node, Math.min(offset, node.nodeType === 3 ? node.length : node.childNodes.length));
    r.collapse(true);
    const s = sel();
    s.removeAllRanges();
    s.addRange(r);
  }

  function placeCaretAtEnd(el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    const s = sel();
    s.removeAllRanges();
    s.addRange(r);
  }

  function ensureSelection() {
    if (!root) return false;
    if (document.activeElement !== root) root.focus({ preventScroll: true });
    if (!rangeInEditor()) {
      if (savedRange && root.contains(savedRange.startContainer)) {
        const s = sel();
        s.removeAllRanges();
        s.addRange(savedRange);
      } else {
        placeCaretAtEnd(root);
      }
    }
    return true;
  }

  function exec(cmd, value = null) {
    ensureSelection();
    return document.execCommand(cmd, false, value);
  }

  // Selection as child-index paths, exact for restoring a snapshot of the same HTML.
  function nodePath(node) {
    const path = [];
    while (node && node !== root) {
      const parent = node.parentNode;
      if (!parent) return null;
      path.unshift(Array.prototype.indexOf.call(parent.childNodes, node));
      node = parent;
    }
    return node === root ? path : null;
  }

  function fromPath(path) {
    let n = root;
    for (const i of path) {
      n = n.childNodes[i];
      if (!n) return null;
    }
    return n;
  }

  function saveSelection() {
    const r = rangeInEditor();
    if (!r) return null;
    const sp = nodePath(r.startContainer);
    const ep = nodePath(r.endContainer);
    return sp && ep ? { sp, so: r.startOffset, ep, eo: r.endOffset } : null;
  }

  function restoreSelection(s) {
    if (!s) { placeCaretAtEnd(root); return; }
    const sn = fromPath(s.sp);
    const en = fromPath(s.ep);
    if (!sn || !en) { placeCaretAtEnd(root); return; }
    try {
      const r = document.createRange();
      r.setStart(sn, s.so);
      r.setEnd(en, s.eo);
      const ws = sel();
      ws.removeAllRanges();
      ws.addRange(r);
    } catch (_) {
      placeCaretAtEnd(root);
    }
  }

  // --------------------------------------------------------------- history

  class History {
    constructor() {
      this.stack = [this.snapshot()];
      this.index = 0;
      this.pending = false;
      this.timer = null;
    }
    snapshot() { return { html: root.innerHTML, sel: saveSelection() }; }
    touch() {
      this.pending = true;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.commit(), 700);  // reviewed: typing within 0.7 s is one undo step
    }
    commit() {
      clearTimeout(this.timer);
      if (!this.pending) return;
      this.pending = false;
      const snap = this.snapshot();
      if (snap.html === this.stack[this.index].html) return;
      this.stack.length = this.index + 1;
      this.stack.push(snap);
      if (this.stack.length > 400) this.stack.shift();
      this.index = this.stack.length - 1;
    }
    // Refresh the caret stored with the current state so undo returns to where editing started.
    markCaret() {
      if (!this.pending) this.stack[this.index].sel = saveSelection();
    }
    undo() {
      this.commit();
      if (this.index === 0) return;
      this.index--;
      this.apply(this.stack[this.index]);
    }
    redo() {
      this.commit();
      if (this.index >= this.stack.length - 1) return;
      this.index++;
      this.apply(this.stack[this.index]);
    }
    apply(snap) {
      hideImageFrame();
      root.innerHTML = snap.html;
      hydrateAudio(root);
      N.math.hydrate(root);
      restoreSelection(snap.sel);
      markDirty();
    }
  }

  E.undo = () => { if (history && !readOnly) history.undo(); };
  E.redo = () => { if (history && !readOnly) history.redo(); };

  // ----------------------------------------------------------- mount/save

  E.initialHtml = function () {
    const style = (N.state && N.state.settings.newNoteStyle) || 'title';
    const tag = STYLE_TAGS[style] || 'h1';
    return `<${tag}><br></${tag}>`;
  };

  E.mount = function (meta, body, opts = {}) {
    closeSlash();
    clearTimeout(saveTimer);
    note = meta;
    readOnly = !!opts.readOnly;
    const ed = document.createElement('div');
    ed.id = 'editor';
    ed.className = 'editor';
    ed.setAttribute('contenteditable', readOnly ? 'false' : 'true');
    ed.setAttribute('role', 'textbox');
    ed.setAttribute('aria-multiline', 'true');
    ed.setAttribute('aria-label', 'Note');
    if (readOnly) ed.setAttribute('aria-readonly', 'true');
    ed.spellcheck = true;
    ed.innerHTML = body && body.trim() ? body : E.initialHtml();
    stopAudio();
    forgetLockedAudio();
    hydrateAudio(ed);
    N.math.hydrate(ed);
    document.getElementById('editor').replaceWith(ed);
    root = ed;
    if (N.plugins) N.plugins.hydrateBlocks(ed);
    dirty = false;
    savedRange = null;
    history = new History();
    document.execCommand('defaultParagraphSeparator', false, 'div');
    hideTableTools();
    hideImageFrame();
    E.refreshHighlights(true);
    if (opts.focus) {
      root.focus({ preventScroll: true });
      if (opts.caret === 'start') placeCaret(root.firstElementChild || root, 0);
      else placeCaretAtEnd(root);
    }
  };

  E.unmount = function () {
    closeSlash();
    stopAudio();
    forgetLockedAudio();
    clearTimeout(saveTimer);
    note = null;
    readOnly = true;
    const ed = document.createElement('div');
    ed.id = 'editor';
    ed.className = 'editor';
    if (root) root.replaceWith(ed);
    else document.getElementById('editor').replaceWith(ed);
    root = ed;
    history = null;
    hideTableTools();
    hideImageFrame();
  };

  E.focus = function (where = 'end') {
    if (!root || readOnly) return;
    root.focus({ preventScroll: where !== 'end' });
    if (!rangeInEditor()) {
      if (where === 'start') placeCaret(root.firstElementChild || root, 0);
      else placeCaretAtEnd(root);
    }
  };

  function markDirty() {
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => E.flush(), 450);  // reviewed: saves once typing pauses
    refreshHighlightsSoon();
  }

  // Called after any edit (native or our own DOM surgery).
  E.changed = function () {
    if (!root || readOnly) return;
    history.touch();
    markDirty();
  };

  // Formulas are saved as their TeX source (math.js), which is also what search and snippets see.
  E.serialize = function (el = root) {
    return withoutBlockViews(el, () => N.math.withSource(el, () => serializeNow(el)));
  };

  // A plugin block shows its plugin's view (.nt-block-view) in the editor, but only its data and its
  // fallback are saved (plugins.js): the views step out while the note is read.
  function withoutBlockViews(el, fn) {
    const views = Array.from(el.querySelectorAll('.nt-block > .nt-block-view'));
    if (!views.length) return fn();
    const places = views.map((v) => [v, v.parentNode, v.nextSibling]);
    views.forEach((v) => v.remove());
    try {
      return fn();
    } finally {
      places.forEach(([v, parent, next]) => parent.insertBefore(v, next && next.parentNode === parent ? next : null));
    }
  }

  // The note as plain text, formulas as their TeX source.
  E.plainText = () => (root ? withoutBlockViews(root, () => N.math.withSource(root, () => root.innerText)) : '');

  // ----------------------------------------------------- for plugins (plugins.js)

  E.selectedText = () => { const r = rangeInEditor(); return r ? r.toString() : ''; };

  // range: where the caret was when the plugin's command started (a dialog may have taken it away).
  E.insertText = function (text, range = null) {
    if (!root || readOnly) throw new Error('readonly');
    useRange(range);
    exec('insertText', String(text));
  };

  // html must already be sanitized (N.convert.sanitize); a block may come from N.convert.blockFrom.
  E.insertHtml = function (html, range = null) {
    if (!root || readOnly) throw new Error('readonly');
    useRange(range);
    exec('insertHTML', html);
    if (N.plugins) N.plugins.hydrateBlocks(root);
  };

  // A plugin block goes between lines, never inside one (WebKit would flatten it into a span): after the
  // line the caret is on, or in its place when that line is empty. The caret goes to the line after it.
  E.insertBlock = function (block, range = null) {
    if (!root || readOnly) throw new Error('readonly');
    useRange(range);
    const r = rangeInEditor();
    let line = r ? r.startContainer : null;
    while (line && line.parentNode !== root) line = line.parentNode;
    history.commit();
    const after = document.createElement('div');
    after.innerHTML = '<br>';
    if (line && line.nodeType === 1 && !line.textContent.trim() && !line.querySelector('img, table, .nt-block, .nt-file')) {
      line.replaceWith(block);
    } else if (line) {
      line.after(block);
    } else {
      root.appendChild(block);
    }
    block.after(after);
    placeCaret(after, 0);
    E.changed();
    history.commit();
    if (N.plugins) N.plugins.hydrateBlocks(root);
  };

  // Typed text that turns into other text right away (registry: N.inputRules), such as -> into an arrow.
  function applyInputRules() {
    const r = rangeInEditor();
    if (!r || !r.collapsed || r.startContainer.nodeType !== 3 || closestIn(r.startContainer, 'pre, code, a')) return false;
    const node = r.startContainer;
    const before = node.nodeValue.slice(0, r.startOffset);
    const rule = N.inputRules.all().find((x) => before.endsWith(x.match));
    if (!rule) return false;
    const del = document.createRange();
    del.setStart(node, r.startOffset - rule.match.length);
    del.setEnd(node, r.startOffset);
    sel().removeAllRanges();
    sel().addRange(del);
    exec('insertText', rule.replace);
    return true;
  }

  function serializeNow(el) {
    let text = (el.innerText || '').replace(/\u00a0/g, ' ');
    // Placeholders for attachments iCloud didn't copy aren't part of the note's text.
    for (const m of el.querySelectorAll('.nt-missing')) text = text.split(m.textContent).join('');
    const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
    const tags = new Set();
    for (const m of text.matchAll(/(?<![\p{L}\p{N}#&/])#([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu)) tags.add(m[1].toLowerCase());
    const img = el.querySelector('img.nt-img');
    return {
      body: el.innerHTML,
      title: (lines[0] || '').slice(0, 200),
      snippet: lines.slice(1).join(' ').slice(0, 240),
      plain: text.slice(0, 200000),
      tags: Array.from(tags),
      thumbnail: img ? img.getAttribute('src') : null,
    };
  }

  // Edits that have not reached the database yet, by note id: the newest content of each note.
  // A failed save stays here and is retried, also after another note was opened, until it succeeds;
  // a warning is shown meanwhile. Every save sends the newest content, so a late retry never
  // overwrites newer text.
  const unsaved = new Map();
  let retryTimer = null;
  let retryDelay = 0;
  const RETRY_MAX = 15000;
  // Failures that a retry can't fix: the note is gone or can't be edited here.
  const PERMANENT = /^'?(No note|readonly)/;  // a KeyError arrives quoted

  async function saveNow(id) {
    const entry = unsaved.get(id);
    if (!entry) return true;
    try {
      const meta = await N.call('saveNote', id, entry.data);
      if (unsaved.get(id) === entry) unsaved.delete(id);
      N.app.noteSaved(meta);
      return true;
    } catch (err) {
      N.send('log', 'save failed', id, String(err && err.message || err));
      if (PERMANENT.test(String(err && err.message))) {
        if (unsaved.get(id) === entry) unsaved.delete(id);
        return true;
      }
      entry.error = String(err && err.message || err);
      return false;
    }
  }

  async function saveAll() {
    let ok = true;
    for (const id of Array.from(unsaved.keys())) ok = (await saveNow(id)) && ok;
    showSaveState();
    return ok;
  }

  function scheduleRetry() {
    clearTimeout(retryTimer);
    retryTimer = null;
    if (!unsaved.size) { retryDelay = 0; return; }
    retryDelay = Math.min(RETRY_MAX, retryDelay ? retryDelay * 2 : 1000);
    retryTimer = setTimeout(async () => { retryTimer = null; await saveAll(); scheduleRetry(); }, retryDelay);
  }

  function showSaveState() {
    let banner = document.getElementById('save-banner');
    if (!unsaved.size) {
      if (banner) { banner.remove(); N.ui.toast('All changes saved'); }
      return;
    }
    if (!banner) {
      banner = N.el('<div id="save-banner" class="save-banner" role="alert"><span></span>' +
        '<button class="link-btn" data-action="retrySaves">Try Again</button></div>');
      document.body.appendChild(banner);
    }
    const entries = Array.from(unsaved.values());
    const name = entries.length === 1 ? `“${entries[0].data.title || 'New Note'}”` : `${entries.length} notes`;
    const why = entries.some((e) => e.error === 'locked') ? ' Open locked notes again to save it.' : ' Cahier keeps trying.';
    banner.firstChild.textContent = `Changes to ${name} couldn’t be saved yet.${why}`;
  }

  E.flush = async function () {
    clearTimeout(saveTimer);
    if (dirty && note && !readOnly) {
      dirty = false;
      unsaved.set(note.id, { data: E.serialize() });
    }
    if (!unsaved.size) return true;
    const ok = await saveAll();
    if (ok) { clearTimeout(retryTimer); retryTimer = null; retryDelay = 0; }
    else if (!retryTimer) scheduleRetry();
    return ok;
  };

  // The body to open a note with while its last edits are still waiting to be saved.
  E.pendingBody = (id) => (unsaved.has(id) ? unsaved.get(id).data.body : null);

  E.retrySaves = function () { retryDelay = 0; return E.flush(); };

  E.hasUnsaved = () => dirty || unsaved.size > 0;
  E.isDirty = () => dirty || (note != null && unsaved.has(note.id));

  E.isEmpty = function () {
    if (!root) return true;
    return !root.innerText.trim() && !root.querySelector('img, table, .nt-file');
  };

  E.contentText = () => (root ? root.innerText : '');

  // ------------------------------------------------------------ formatting

  E.state = function () {
    const r = rangeInEditor() || savedRange;
    const n = r ? r.startContainer : null;
    const q = (c) => { try { return document.queryCommandState(c); } catch (_) { return false; } };
    const list = n && closestIn(n, 'ul, ol');
    const heading = !!(n && closestIn(n, 'h1, h2, h3'));
    return {
      style: closestIn(n, 'h1') ? 'title' : closestIn(n, 'h2') ? 'heading' : closestIn(n, 'h3') ? 'subheading'
        : closestIn(n, 'pre') ? 'mono' : 'body',
      bold: !heading && q('bold'), italic: q('italic'), underline: q('underline'), strike: q('strikeThrough'),
      superscript: q('superscript'), subscript: q('subscript'),
      list: list ? kindOf(list) : null,
      quote: !!(n && closestIn(n, 'blockquote')),
    };
  };

  E.setStyle = function (style) {
    if (readOnly || !STYLE_TAGS[style]) return;
    ensureSelection();
    history.commit();
    const r = rangeInEditor();
    const list = r && closestIn(r.startContainer, 'ul, ol');
    if (list) exec(list.tagName === 'OL' ? 'insertOrderedList' : 'insertUnorderedList');
    exec('formatBlock', `<${STYLE_TAGS[style]}>`);
    history.commit();
  };

  const INLINE_STATE = { bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strikeThrough',
    superscript: 'superscript', subscript: 'subscript' };

  E.toggleInline = function (kind) {
    if (readOnly) return;
    exec(INLINE_STATE[kind]);
    updateScriptCaret();
  };

  E.setColor = function (color) {
    if (readOnly) return;
    ensureSelection();
    const r = rangeInEditor();
    if (r && r.collapsed) {
      const block = blockOf(r.startContainer);
      if (block) { const all = document.createRange(); all.selectNodeContents(block); sel().removeAllRanges(); sel().addRange(all); }
    }
    document.execCommand('styleWithCSS', false, true);
    exec('foreColor', color || 'inherit');
    document.execCommand('styleWithCSS', false, false);
  };

  function kindOf(list) {
    if (list.tagName === 'OL') return 'numbered';
    if (list.classList.contains('checklist')) return 'checklist';
    if (list.classList.contains('dashed')) return 'dashed';
    return 'bullet';
  }

  function setKind(list, kind) {
    list.classList.remove('checklist', 'dashed', 'bullet');
    if (kind === 'checklist' || kind === 'dashed') list.classList.add(kind);
    if (!list.className) list.removeAttribute('class');
    if (kind !== 'checklist') N.$$(':scope > li[data-checked]', list).forEach((li) => li.removeAttribute('data-checked'));
  }

  // Lists are built by hand: WebKit's insert*List merges neighbouring lists and wraps them in divs.

  // The block holding `node`; bare inline content at the root is wrapped in a div first.
  function lineBlock(node) {
    const b = blockOf(node);
    if (b) return b;
    let n = node;
    while (n && n.parentNode !== root) n = n.parentNode;
    if (!n) return null;
    const isInline = (x) => x && !(x.nodeType === 1 && /^(DIV|P|H1|H2|H3|PRE|UL|OL|BLOCKQUOTE|TABLE)$/.test(x.tagName));
    let start = n;
    while (isInline(start.previousSibling)) start = start.previousSibling;
    const div = document.createElement('div');
    start.before(div);
    let cur = start;
    while (isInline(cur)) { const next = cur.nextSibling; div.appendChild(cur); cur = next; }
    return div;
  }

  function selectedSiblings(startEl, endEl) {
    if (startEl === endEl || startEl.parentNode !== endEl.parentNode) return [startEl];
    const out = [];
    for (let n = startEl; n; n = n.nextElementSibling) { out.push(n); if (n === endEl) break; }
    return out;
  }

  function caretOffsetIn(el) {
    const r = rangeInEditor();
    if (!r || !el.contains(r.startContainer)) return null;
    return saveSelectionRelative(el);
  }

  function makeList(blocks, kind) {
    const caretBlock = blocks.find((b) => caretOffsetIn(b) !== null);
    const offset = caretBlock ? caretOffsetIn(caretBlock) : null;
    const list = document.createElement(kind === 'numbered' ? 'ol' : 'ul');
    setKind(list, kind);
    blocks[0].before(list);
    let caretLi = null;
    for (const b of blocks) {
      const li = document.createElement('li');
      while (b.firstChild) li.appendChild(b.firstChild);
      if (!li.textContent && !li.querySelector('img, br')) li.innerHTML = '<br>';
      list.appendChild(li);
      if (b === caretBlock) caretLi = li;
      b.remove();
    }
    // Join with an adjacent list of exactly the same kind, like Notes does.
    const prev = list.previousElementSibling;
    if (prev && prev.tagName === list.tagName && kindOf(prev) === kind) { while (list.firstChild) prev.appendChild(list.firstChild); list.remove(); }
    restoreSelectionRelative(caretLi || (list.isConnected ? list.lastElementChild : prev.lastElementChild), offset ?? 1e9);
  }

  function unList(items) {
    const list = items[0].parentElement;
    const caretItem = items.find((li) => caretOffsetIn(li) !== null);
    const offset = caretItem ? caretOffsetIn(caretItem) : null;
    const tail = list.cloneNode(false);
    let n = items[items.length - 1].nextSibling;
    while (n) { const next = n.nextSibling; tail.appendChild(n); n = next; }
    let anchor = list;
    let caretDiv = null;
    for (const li of items) {
      const div = document.createElement('div');
      while (li.firstChild) div.appendChild(li.firstChild);
      if (!div.firstChild) div.innerHTML = '<br>';
      anchor.after(div);
      anchor = div;
      if (li === caretItem) caretDiv = div;
      li.remove();
    }
    if (tail.firstChild) anchor.after(tail);
    if (!list.firstElementChild) list.remove();
    if (caretDiv) restoreSelectionRelative(caretDiv, offset);
  }

  E.toggleList = function (kind) {
    if (readOnly) return;
    ensureSelection();
    history.commit();
    const r = rangeInEditor();
    const startLi = closestIn(r.startContainer, 'li');
    const list = startLi && startLi.parentElement;
    if (list && /^(UL|OL)$/.test(list.tagName)) {
      const endLi = closestIn(r.endContainer, 'li');
      const items = endLi && endLi.parentElement === list ? selectedSiblings(startLi, endLi) : [startLi];
      const wantTag = kind === 'numbered' ? 'OL' : 'UL';
      if (kindOf(list) === kind) unList(items);
      else if (list.tagName === wantTag) setKind(list, kind);
      else {
        const replacement = document.createElement(wantTag.toLowerCase());
        while (list.firstChild) replacement.appendChild(list.firstChild);
        const off = caretOffsetIn(startLi);
        list.replaceWith(replacement);
        setKind(replacement, kind);
        restoreSelectionRelative(startLi, off);
      }
    } else {
      const a = lineBlock(r.startContainer);
      const b = r.collapsed ? a : lineBlock(r.endContainer) || a;
      if (!a || a.tagName === 'TD') return;
      makeList(selectedSiblings(a, b).filter((x) => !/^(UL|OL|TABLE)$/.test(x.tagName)), kind);
    }
    E.changed();
    history.commit();
  };

  // Enter in an empty list item leaves the list (or outdents a nested one).
  function exitEmptyListItem() {
    const r = rangeInEditor();
    const li = r && r.collapsed && closestIn(r.startContainer, 'li');
    if (!li || li.textContent.replace(/\u200b/g, '') !== '' || li.querySelector('img, ul, ol')) return false;
    history.commit();
    if (li.parentElement.parentElement.closest('ul, ol') && li.parentElement.parentElement !== root) exec('outdent');
    else unList([li]);
    E.changed();
    history.commit();
    return true;
  }

  function toggleChecked(li) {
    history.commit();
    const checked = li.getAttribute('data-checked') === 'true';
    if (checked) li.removeAttribute('data-checked');
    else li.setAttribute('data-checked', 'true');
    if (!checked && N.state.settings.sortChecked) li.parentElement.appendChild(li);
    if (checked && N.state.settings.sortChecked) {
      const firstChecked = N.$(':scope > li[data-checked="true"]', li.parentElement);
      if (firstChecked && firstChecked !== li) firstChecked.before(li);
    }
    E.changed();
    history.commit();
  }

  E.toggleCheckedAtCaret = function () {
    if (readOnly) return;
    const r = rangeInEditor();
    const li = r && closestIn(r.startContainer, 'ul.checklist > li');
    if (li) toggleChecked(li);
  };

  // Indenting and outdenting list items is done by hand, like building lists: WebKit's indent leaves a
  // nested list without its kind, and its outdent wraps the text in a styled span with a stray break.
  // A nested list sits right after the item above it: <ul><li>a</li><ul><li>b</li></ul></ul>, the shape
  // notes already have.
  const isList = (el) => !!el && (el.tagName === 'UL' || el.tagName === 'OL');

  // The items Tab and Shift+Tab act on: the one with the caret, or the selected ones of its list.
  function itemsToMove(r) {
    const first = closestIn(r.startContainer, 'li');
    if (!first) return [];
    const last = closestIn(r.endContainer, 'li');
    const items = [first];
    if (last && last !== first && last.parentElement === first.parentElement) {
      for (let n = first.nextElementSibling; n && n !== last; n = n.nextElementSibling) if (n.tagName === 'LI') items.push(n);
      items.push(last);
    }
    return items;
  }

  function indentItems(items) {
    const list = items[0].parentElement;
    let nested = items[0].previousElementSibling;
    if (!isList(nested)) {  // no nested list right above: start one, of the same kind
      nested = list.cloneNode(false);
      items[0].before(nested);
    }
    for (const li of items) nested.appendChild(li);
    const below = nested.nextElementSibling;
    if (isList(below) && below.tagName === nested.tagName) {  // one nested list, not two in a row
      while (below.firstChild) nested.appendChild(below.firstChild);
      below.remove();
    }
  }

  // Returns false when the items were at the top level and became plain lines (unList keeps the caret).
  function outdentItems(items) {
    const list = items[0].parentElement;
    const outer = list.parentElement;
    if (!isList(outer) && !(outer && outer.tagName === 'LI')) {
      unList(items);
      return false;
    }
    const tail = list.cloneNode(false);  // the items after them stay nested, below them
    for (let n = items[items.length - 1].nextSibling; n;) { const next = n.nextSibling; tail.appendChild(n); n = next; }
    let anchor = outer.tagName === 'LI' ? outer : list;
    for (const li of items) { anchor.after(li); anchor = li; }
    if (tail.firstChild) anchor.after(tail);
    if (!list.firstElementChild) list.remove();
    return true;
  }

  function moveItems(move) {
    const r = rangeInEditor();
    const items = r ? itemsToMove(r) : [];
    if (!items.length) return false;
    history.commit();
    const caretItem = closestIn(r.startContainer, 'li');
    const offset = saveSelectionRelative(caretItem);
    if (move(items)) restoreSelectionRelative(caretItem, offset);
    E.changed();
    history.commit();
    return true;
  }

  E.indent = function () {
    if (readOnly) return;
    ensureSelection();
    if (moveItems((items) => { indentItems(items); return true; })) return;
    history.commit();
    const block = blockOf(rangeInEditor().startContainer) || root.firstElementChild;
    if (!block || block.tagName === 'TD') return;
    block.dataset.indent = Math.min(8, (+block.dataset.indent || 0) + 1);
    E.changed();
    history.commit();
  };

  E.outdent = function () {
    if (readOnly) return;
    ensureSelection();
    if (moveItems(outdentItems)) return;
    history.commit();
    const block = blockOf(rangeInEditor().startContainer);
    if (block && block.dataset.indent) {
      const n = +block.dataset.indent - 1;
      if (n > 0) block.dataset.indent = n; else delete block.dataset.indent;
      E.changed();
    }
    history.commit();
  };

  E.toggleQuote = function () {
    if (readOnly) return;
    ensureSelection();
    history.commit();
    const r = rangeInEditor();
    const q = closestIn(r.startContainer, 'blockquote');
    if (q) {
      const div = document.createElement('div');
      while (q.firstChild) div.appendChild(q.firstChild);
      if (!div.firstChild) div.innerHTML = '<br>';
      const s = saveSelectionRelative(q);
      q.replaceWith(div);
      restoreSelectionRelative(div, s);
      E.changed();
    } else exec('formatBlock', '<blockquote>');
    history.commit();
  };

  function saveSelectionRelative(el) {
    const r = rangeInEditor();
    if (!r) return null;
    const pre = document.createRange();
    pre.selectNodeContents(el);
    pre.setEnd(r.startContainer, r.startOffset);
    return pre.toString().length;
  }

  function restoreSelectionRelative(el, offset) {
    if (offset === null) { placeCaretAtEnd(el); return; }
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (offset <= n.length) { placeCaret(n, offset); return; }
      offset -= n.length;
    }
    placeCaretAtEnd(el);
  }

  // ---------------------------------------------------------------- tables

  const newCell = () => { const td = document.createElement('td'); td.innerHTML = '<br>'; return td; };

  E.insertTable = function (rows = 2, cols = 2) {
    if (readOnly) return;
    ensureSelection();
    const r = rangeInEditor();
    if (r && closestIn(r.startContainer, 'table')) return;
    history.commit();
    const row = '<tr>' + '<td><br></td>'.repeat(cols) + '</tr>';
    const table = N.el(`<table class="nt-table"><tbody>${row.repeat(rows)}</tbody></table>`);
    const after = N.el('<div><br></div>');
    // Place the table at block level: replace an empty line, otherwise go below the current one.
    let block = lineBlock(r.startContainer);
    while (block && block.parentNode !== root) block = block.parentNode;
    if (!block) root.append(table, after);
    else if (!block.textContent.trim() && !block.querySelector('img, table, .nt-file')) block.replaceWith(table, after);
    else block.after(table, after);
    placeCaret(table.querySelector('td'), 0);
    E.changed();
    history.commit();
  };

  function tableOp(op, td) {
    const tr = td.parentElement;
    const table = td.closest('table');
    const ci = Array.prototype.indexOf.call(tr.children, td);
    history.commit();
    switch (op) {
      case 'rowAbove':
      case 'rowBelow': {
        const nr = document.createElement('tr');
        for (let k = 0; k < tr.children.length; k++) nr.appendChild(newCell());
        if (op === 'rowAbove') tr.before(nr); else tr.after(nr);
        placeCaret(nr.children[ci], 0);
        break;
      }
      case 'colLeft':
      case 'colRight':
        N.$$('tr', table).forEach((row) => {
          const ref = row.children[ci];
          const c = newCell();
          if (!ref) row.appendChild(c);
          else if (op === 'colLeft') ref.before(c);
          else ref.after(c);
        });
        placeCaret(tr.children[op === 'colLeft' ? ci : ci + 1], 0);
        break;
      case 'deleteRow': {
        if (N.$$('tr', table).length <= 1) { removeTable(table); break; }
        const next = tr.nextElementSibling || tr.previousElementSibling;
        tr.remove();
        placeCaret(next.children[Math.min(ci, next.children.length - 1)], 0);
        break;
      }
      case 'deleteCol':
        if (tr.children.length <= 1) { removeTable(table); break; }
        N.$$('tr', table).forEach((row) => row.children[ci] && row.children[ci].remove());
        placeCaret(tr.children[Math.min(ci, tr.children.length - 1)], 0);
        break;
      case 'deleteTable':
        removeTable(table);
        break;
    }
    E.changed();
    history.commit();
    updateTableTools();
  }

  function removeTable(table) {
    const div = document.createElement('div');
    div.innerHTML = '<br>';
    table.replaceWith(div);
    placeCaret(div, 0);
  }

  function moveCell(td, backwards) {
    const cells = N.$$('td', td.closest('table'));
    const i = cells.indexOf(td);
    const target = cells[i + (backwards ? -1 : 1)];
    if (!target && !backwards) {
      tableOp('rowBelow', td);
      return;
    }
    if (target) {
      const r = document.createRange();
      r.selectNodeContents(target);
      sel().removeAllRanges();
      sel().addRange(r);
    }
  }

  function hideTableTools() {
    const tools = document.getElementById('table-tools');
    if (tools) tools.hidden = true;
  }

  function updateTableTools() {
    const tools = document.getElementById('table-tools');
    const r = rangeInEditor();
    const td = r && closestIn(r.startContainer, 'td');
    if (!td || readOnly) { tools.hidden = true; return; }
    if (!tools.firstChild) {
      const btn = (op, icon, title) => `<button data-tt="${op}" title="${title}">${N.icon(icon)}</button>`;
      tools.innerHTML = btn('rowAbove', 'rowAbove', 'Add Row Above') + btn('rowBelow', 'rowBelow', 'Add Row Below') +
        '<span class="tt-sep"></span>' + btn('colLeft', 'colLeft', 'Add Column Before') +
        btn('colRight', 'colRight', 'Add Column After') + '<span class="tt-sep"></span>' +
        btn('deleteRow', 'rowDelete', 'Delete Row') + btn('deleteCol', 'colDelete', 'Delete Column') +
        btn('deleteTable', 'trash', 'Delete Table');
      tools.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const b = e.target.closest('[data-tt]');
        if (b && tools._td && root.contains(tools._td)) tableOp(b.dataset.tt, tools._td);
      });
    }
    tools._td = td;
    const table = td.closest('table');
    const scroller = document.getElementById('editor-scroll');
    const tr = table.getBoundingClientRect();
    const sr = scroller.getBoundingClientRect();
    tools.hidden = false;
    tools.style.left = Math.max(8, tr.left - sr.left) + 'px';
    tools.style.top = (tr.top - sr.top + scroller.scrollTop - tools.offsetHeight - 6) + 'px';
  }

  // -------------------------------------------------------- image resizing

  // Clicking a photo shows a frame with corner handles; dragging one sets the photo's width.
  let imgSel = null;
  const MIN_IMG_WIDTH = 40;

  function hideImageFrame() {
    imgSel = null;
    const frame = document.getElementById('img-frame');
    if (frame) frame.hidden = true;
  }

  function updateImageFrame() {
    const frame = document.getElementById('img-frame');
    if (!imgSel || !root || !root.contains(imgSel) || readOnly) { hideImageFrame(); return; }
    if (!frame.firstChild) {
      frame.innerHTML = ['nw', 'ne', 'sw', 'se'].map((c) => `<span class="img-handle ${c}" data-corner="${c}"></span>`).join('');  // html-safe: fixed names
      frame.addEventListener('mousedown', startImageResize);
    }
    const scroller = document.getElementById('editor-scroll');
    const ir = imgSel.getBoundingClientRect();
    const sr = scroller.getBoundingClientRect();
    frame.hidden = false;
    frame.style.left = (ir.left - sr.left) + 'px';
    frame.style.top = (ir.top - sr.top + scroller.scrollTop) + 'px';
    frame.style.width = ir.width + 'px';
    frame.style.height = ir.height + 'px';
  }

  function selectImage(img) {
    imgSel = img;
    updateImageFrame();
  }

  function startImageResize(e) {
    const handle = e.target.closest('[data-corner]');
    if (!handle || !imgSel || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    history.commit();
    const img = imgSel;
    const startWidth = img.getBoundingClientRect().width;
    const startX = e.clientX;
    const dir = handle.dataset.corner.endsWith('w') ? -1 : 1;
    const container = img.parentElement || root;
    const cs = getComputedStyle(container);
    const maxWidth = Math.max(MIN_IMG_WIDTH, container.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    const before = img.getAttribute('width');
    let width = startWidth;
    const cursorClass = 'resize-' + handle.dataset.corner;
    document.body.classList.add('img-resizing', cursorClass);
    const move = (ev) => {
      width = Math.round(Math.min(maxWidth, Math.max(MIN_IMG_WIDTH, startWidth + dir * (ev.clientX - startX))));
      img.setAttribute('width', width);
      updateImageFrame();
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.body.classList.remove('img-resizing', cursorClass);
      // Full width on a photo at least that wide is its default size: keep no width then.
      if (width >= maxWidth && img.naturalWidth >= maxWidth) img.removeAttribute('width');
      updateImageFrame();
      if (img.getAttribute('width') !== before) E.changed();
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  }

  // Backspace or Delete with a photo selected removes it (and its line, if that held only the photo).
  function deleteSelectedImage() {
    const img = imgSel;
    history.commit();
    hideImageFrame();
    const line = img.parentElement;
    if (line && line !== root && line.tagName === 'DIV' && !line.textContent.trim() && line.querySelectorAll('img, table, .nt-file').length === 1) {
      const next = line.nextElementSibling || line.previousElementSibling;
      line.remove();
      if (!root.firstChild) root.innerHTML = '<div><br></div>';
      placeCaret(next && root.contains(next) ? next : root.firstChild, 0);
    } else {
      const r = document.createRange();
      r.setStartBefore(img);
      r.collapse(true);
      img.remove();
      sel().removeAllRanges();
      sel().addRange(r);
    }
    E.changed();
  }

  // Right-clicking a photo selects it, like a left click.
  function onContextMenu(e) {
    if (!root || readOnly) return;
    const img = e.target.closest && e.target.closest('img.nt-img');
    if (img && root.contains(img)) selectImage(img);
    else hideImageFrame();
  }

  // ----------------------------------------------------------- attachments

  function fileCard(name, size, uri) {
    return `<div><a class="nt-file" contenteditable="false" href="${N.esc(uri)}">` +
      `<span class="nt-file-icon">${N.icon('file')}</span><span class="nt-file-meta">` +
      `<span class="nt-file-name">${N.esc(name)}</span><span class="nt-file-size">${N.formatSize(size)}</span>` +
      '</span></a></div>';
  }

  // ---------------------------------------------------------------- audio

  // Audio files show as a voice message: play button, waveform, duration. The note stores only the
  // file link, its duration and the waveform's bar heights; hydrateAudio() builds the player from those.
  const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i;
  const AUDIO_BARS = 40;
  const isAudio = (f) => f.type.startsWith('audio/') || AUDIO_EXT.test(f.name);
  let audioCtx = null;
  let player = null;    // { audio, card }

  function audioCard(name, uri, info) {
    return `<div><a class="nt-file nt-audio" contenteditable="false" href="${N.esc(uri)}" title="${N.esc(name)}" ` +
      `data-duration="${info.duration.toFixed(2)}" data-peaks="${info.peaks.join(',')}"></a></div>`;
  }

  const readUri = (uri) => new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('GET', uri);
    x.responseType = 'arraybuffer';
    x.onload = () => resolve(x.response);
    x.onerror = () => reject(new Error('read failed'));
    x.send();
  });

  // Duration and per-bar loudness. Falls back to the media element's duration and a flat waveform.
  async function analyseAudio({ file, uri }) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const buf = await audioCtx.decodeAudioData(await (file ? file.arrayBuffer() : readUri(uri)));
      const data = buf.getChannelData(0);
      const step = Math.max(1, Math.floor(data.length / AUDIO_BARS));
      const rms = [];
      for (let b = 0; b < AUDIO_BARS; b++) {
        let sum = 0;
        const end = Math.min(data.length, (b + 1) * step);
        for (let i = b * step; i < end; i += 16) sum += data[i] * data[i];
        rms.push(Math.sqrt(sum / Math.max(1, (end - b * step) / 16)));
      }
      const max = Math.max(...rms) || 1;
      return { duration: buf.duration, peaks: rms.map((v) => Math.round(15 + 85 * v / max)) };
    } catch (_) {
      const duration = await new Promise((resolve) => {
        const a = new Audio();
        a.preload = 'metadata';
        a.onloadedmetadata = () => resolve(isFinite(a.duration) ? a.duration : 0);
        a.onerror = () => resolve(0);
        a.src = uri;
      });
      return { duration, peaks: Array(AUDIO_BARS).fill(30) };
    }
  }

  const clock = (s) => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  function hydrateAudio(scope) {
    for (const card of scope.querySelectorAll('a.nt-audio')) {
      lockedAudioUrl(card.getAttribute('href'));
      const peaks = (card.dataset.peaks || '').split(',').map(Number).filter((n) => n > 0);
      const bars = (peaks.length ? peaks : Array(AUDIO_BARS).fill(30))
        .map((h) => `<span class="nt-audio-bar" style="height:${N.clamp(h, 8, 100)}%"></span>`).join('');
      card.classList.remove('playing');
      card.setAttribute('contenteditable', 'false');
      card.innerHTML = `<span class="nt-audio-play">${N.icon('play')}</span><span class="nt-audio-wave">${bars}</span>` +  // html-safe: bars is markup built here from numbers
        `<span class="nt-audio-time" data-time="${clock(+card.dataset.duration)}"></span>`;
      if (player && (player.card === card || (!player.card.isConnected && player.card.getAttribute('href') === card.getAttribute('href')))) {
        player.card = card;
        showAudio();
      }
    }
  }

  function showAudio() {
    const { audio, card } = player;
    if (!card.isConnected) { stopAudio(); return; }
    const duration = isFinite(audio.duration) ? audio.duration : +card.dataset.duration || 0;
    const done = duration ? audio.currentTime / duration : 0;
    card.classList.toggle('playing', !audio.paused);
    card.querySelector('.nt-audio-play').innerHTML = N.icon(audio.paused ? 'play' : 'pause');
    const bars = card.querySelectorAll('.nt-audio-bar');
    bars.forEach((b, i) => b.classList.toggle('on', (i + 0.5) / bars.length <= done));
    card.querySelector('.nt-audio-time').dataset.time = clock(audio.currentTime > 0 ? audio.currentTime : duration);
  }

  function stopAudio() {
    if (!player) return;
    const { audio, card } = player;
    player = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if (card.isConnected) hydrateAudio(card.parentNode);
  }

  // Audio comes through the app's own schemes (notes-file://, decrypted through notes-locked://), which
  // WebKitGTK's media player can't load: it plays from an in-memory copy instead, made when the note
  // opens so a click can start it right away (playback has to begin while the click still counts).
  let lockedAudio = new Map();  // notes-file:// or notes-locked:// URI -> Promise of a blob: URL

  function lockedAudioUrl(uri) {
    if (!/^notes-(locked|file):/i.test(uri || '')) return null;
    if (!lockedAudio.has(uri)) {
      const p = readUri(uri).then((buf) => { const url = URL.createObjectURL(new Blob([buf])); p.url = url; return url; });
      p.catch(() => lockedAudio.delete(uri));
      lockedAudio.set(uri, p);
    }
    return lockedAudio.get(uri);
  }

  function forgetLockedAudio() {
    for (const p of lockedAudio.values()) p.then((url) => URL.revokeObjectURL(url), () => {});
    lockedAudio = new Map();
  }

  function setAudioSource(audio, uri) {
    const pending = lockedAudioUrl(uri);
    if (!pending) { audio.src = uri; return Promise.resolve(); }
    if (pending.url) { audio.src = pending.url; return Promise.resolve(); }
    return pending.then((url) => { if (player && player.audio === audio) audio.src = url; },
      () => audio.dispatchEvent(new Event('error')));
  }

  // Click the button to play or pause, click the waveform to jump there.
  function onAudioClick(card, e) {
    if (!player || player.card !== card) {
      stopAudio();
      const audio = new Audio();
      player = { audio, card, ready: null };
      player.ready = setAudioSource(audio, card.getAttribute('href'));
      for (const ev of ['play', 'pause', 'timeupdate', 'seeked']) audio.addEventListener(ev, () => { if (player && player.audio === audio) showAudio(); });
      audio.addEventListener('ended', () => { if (player && player.audio === audio) stopAudio(); });
      audio.addEventListener('error', () => {
        if (!player || player.audio !== audio) return;
        stopAudio();
        N.ui.toast("Couldn't play this audio file");
      });
    }
    const { audio, ready } = player;
    const wave = e.target.closest('.nt-audio-wave');
    const r = wave && wave.getBoundingClientRect();
    const go = () => {
      if (!player || player.audio !== audio) return;
      if (wave) {
        const seek = () => { audio.currentTime = N.clamp((e.clientX - r.left) / r.width, 0, 1) * audio.duration; };
        if (audio.readyState >= 1) seek(); else audio.addEventListener('loadedmetadata', seek, { once: true });
        if (audio.paused) audio.play().catch(N.logError('playing audio'));
      } else if (audio.paused) audio.play().catch(N.logError('playing audio'));
      else audio.pause();
    };
    if (audio.src) go(); else ready.then(go);
  }

  E.saveRange = function () {
    const r = rangeInEditor() || savedRange;
    return r ? r.cloneRange() : null;
  };

  function useRange(range) {
    root.focus({ preventScroll: true });
    if (range && root.contains(range.startContainer)) {
      sel().removeAllRanges();
      sel().addRange(range);
    } else if (!rangeInEditor()) placeCaretAtEnd(root);
  }

  // Files from the page itself (paste, drag & drop of in-memory files): stored first, then inserted.
  E.insertFiles = async function (files, range) {
    if (readOnly || !files.length) return;
    range = range || E.saveRange();
    const items = [];
    for (const f of files) {
      try {
        const res = await N.call('saveAttachment', f.name, await N.fileToBase64(f), E.noteId());
        items.push({ name: f.name, type: f.type, uri: res.uri, size: res.size, file: f });
      } catch (err) {
        N.ui.toast(`Couldn't attach ${f.name}`);
      }
    }
    await E.insertAttachments(items, range);
  };

  // Attachments already in the attachments folder: { name, type, uri, size }.
  E.insertAttachments = async function (items, range) {
    if (readOnly || !items.length) return;
    range = range || E.saveRange();
    let html = '';
    for (const it of items) {
      if (it.type.startsWith('image/')) html += `<div><img class="nt-img" src="${N.esc(it.uri)}" alt=""></div>`;
      else if (isAudio(it)) html += audioCard(it.name, it.uri, await analyseAudio(it));
      else html += fileCard(it.name, it.size, it.uri);
    }
    useRange(range);
    history.commit();
    exec('insertHTML', html + '<div><br></div>');
    hydrateAudio(root);
    E.changed();
    history.commit();
  };

  E.insertImageData = async function (dataUrl, name, cls, range) {
    const res = await N.call('saveAttachment', name, dataUrl.split(',', 2)[1], E.noteId());
    useRange(range);
    history.commit();
    exec('insertHTML', `<div><img class="nt-img ${cls || ''}" src="${N.esc(res.uri)}" alt=""></div><div><br></div>`);
    E.changed();
    history.commit();
  };

  async function convertDataImages() {
    for (const img of N.$$('img[src^="data:image/"]', root)) {
      const src = img.getAttribute('src');
      const ext = (src.match(/^data:image\/(\w+)/) || [])[1] || 'png';
      try {
        const res = await N.call('saveAttachment', 'pasted.' + ext, src.split(',', 2)[1], E.noteId());
        img.setAttribute('src', res.uri);
      } catch (err) {  // the photo stays in the note as inline data, which works; the upload is retried on the next paste
        N.logError('storing a pasted photo')(err);
      }
    }
    E.changed();
  }

  // ----------------------------------------------------- typing behaviours

  function autoFormat() {
    const r = rangeInEditor();
    if (!r || !r.collapsed) return false;
    const block = blockOf(r.startContainer);
    if (!block || /^(LI|TD|PRE|H1|H2|H3)$/.test(block.tagName)) return false;
    const pre = document.createRange();
    pre.setStart(block, 0);
    pre.setEnd(r.startContainer, r.startOffset);
    const marker = pre.toString();
    const kind = { '*': 'bullet', '•': 'bullet', '-': 'dashed', '–': 'dashed', '1.': 'numbered', '1)': 'numbered', '[]': 'checklist', '[ ]': 'checklist' }[marker];
    if (!kind) return false;
    history.commit();
    for (let i = 0; i < marker.length; i++) document.execCommand('delete', false, null);
    E.toggleList(kind);
    return true;
  }

  // Turn a URL just before the caret into a link. Returns true if it inserted `trailing` itself.
  function linkifyBeforeCaret(trailing) {
    const r = rangeInEditor();
    if (!r || !r.collapsed) return false;
    const node = r.startContainer;
    if (node.nodeType !== 3 || closestIn(node, 'a, pre')) return false;
    const before = node.nodeValue.slice(0, r.startOffset);
    const m = before.match(/(?:^|\s)((?:https?:\/\/|www\.)[^\s]+)$/i);
    if (!m) return false;
    const raw = m[1];
    const url = raw.replace(/[.,;:!?)\]'"]+$/, '');
    if (url.length < 5) return false;
    const start = r.startOffset - raw.length;
    const lr = document.createRange();
    lr.setStart(node, start);
    lr.setEnd(node, start + url.length);
    const a = document.createElement('a');
    a.href = /^www\./i.test(url) ? 'https://' + url : url;
    lr.surroundContents(a);
    let rest = a.nextSibling;
    if (!rest || rest.nodeType !== 3) { rest = document.createTextNode(''); a.after(rest); }
    let off = raw.length - url.length;
    if (trailing) { rest.insertData(off, trailing); off += trailing.length; }
    placeCaret(rest, off);
    E.changed();
    return !!trailing;
  }

  // -------------------------------------------------------- slash commands

  // Typing "/" at the start of a line or after a space opens a command menu (Settings → Slash commands).
  const SLASH_COMMANDS = [
    { id: 'title', label: 'Title', icon: 'textTitle', keys: 'titel h1', run: () => E.setStyle('title') },
    { id: 'heading', label: 'Heading', icon: 'textHeading', keys: 'kop h2', run: () => E.setStyle('heading') },
    { id: 'subheading', label: 'Subheading', icon: 'textSub', keys: 'subkop h3', run: () => E.setStyle('subheading') },
    { id: 'body', label: 'Body', icon: 'textBody', keys: 'text tekst normal paragraph', run: () => E.setStyle('body') },
    { id: 'mono', label: 'Monostyled', icon: 'textMono', keys: 'code monospace', run: () => E.setStyle('mono') },
    { id: 'bold', label: 'Bold', icon: 'textBold', keys: 'vet b', inline: 'bold' },
    { id: 'italic', label: 'Italic', icon: 'textItalic', keys: 'cursief schuin i', inline: 'italic' },
    { id: 'underline', label: 'Underline', icon: 'textUnderline', keys: 'onderstreept u', inline: 'underline' },
    { id: 'strike', label: 'Strikethrough', icon: 'textStrike', keys: 'doorstreept doorhalen s', inline: 'strike' },
    { id: 'superscript', label: 'Superscript', icon: 'textSup', keys: 'sup exponent macht hoger boven', inline: 'superscript', anywhere: true },
    { id: 'subscript', label: 'Subscript', icon: 'textSubscript', keys: 'sub index lager onder', inline: 'subscript', anywhere: true },
    { id: 'checklist', label: 'Checklist', icon: 'checklist', keys: 'todo task taken vinkje', run: () => E.toggleList('checklist') },
    { id: 'bullet', label: 'Bulleted List', icon: 'bulleted', keys: 'lijst list ul', run: () => E.toggleList('bullet') },
    { id: 'dashed', label: 'Dashed List', icon: 'dashed', keys: 'lijst list streepjes', run: () => E.toggleList('dashed') },
    { id: 'numbered', label: 'Numbered List', icon: 'numbered', keys: 'lijst list ol genummerd', run: () => E.toggleList('numbered') },
    { id: 'indent', label: 'Indent', icon: 'indent', keys: 'inspringen tab', run: () => E.indent() },
    { id: 'outdent', label: 'Outdent', icon: 'outdent', keys: 'uitspringen', run: () => E.outdent() },
    { id: 'quote', label: 'Block Quote', icon: 'quote', keys: 'citaat blockquote', run: () => E.toggleQuote() },
    { id: 'table', label: 'Table', icon: 'table', keys: 'tabel grid', run: () => E.insertTable() },
    { id: 'image', label: 'Photo…', icon: 'photo', keys: 'image afbeelding foto picture', run: () => N.app.insertPhotos() },
    { id: 'file', label: 'Attach File…', icon: 'paperclip', keys: 'bestand bijlage attachment', run: () => N.app.attachFile() },
    { id: 'date', label: 'Date', icon: 'calendar', keys: 'datum today vandaag', run: () => exec('insertText', todayText()) },
    { id: 'hour', label: 'Time', icon: 'clock', keys: 'hour uur tijd now nu', run: () => exec('insertText', nowText()) },
    { id: 'sketch', label: 'Sketch', icon: 'pen', keys: 'schets drawing tekening', run: () => N.sketch() },
    { id: 'formula', label: 'Formula', icon: 'formula', keys: 'math wiskunde latex katex formule vergelijking equation breuk fraction', math: true, run: () => E.insertFormula(false) },
    { id: 'formulaline', label: 'Formula on Its Own Line', icon: 'formula', keys: 'math wiskunde latex katex formule vergelijking equation display blok block', math: true, run: () => E.insertFormula(true) },
  ];

  // The core's commands go into the shared registry, where plugins add theirs (registry.js).
  SLASH_COMMANDS.forEach((c) => N.slash.register(c));

  // "Saturday, 24 October 2026": day name, day number, month name, year.
  function todayText() {
    const d = new Date();
    const part = (o) => new Intl.DateTimeFormat(undefined, o).format(d);
    return `${part({ weekday: 'long' })}, ${d.getDate()} ${part({ month: 'long' })} ${d.getFullYear()}`;
  }

  // "09:05": hour and minute, 24-hour clock.
  function nowText() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  let slash = null; // { node, offset, query, items, index, el }

  const slashEnabled = () => !!(N.state && N.state.settings.slashCommands);

  const inlineOn = (kind) => { try { return document.queryCommandState(INLINE_STATE[kind]); } catch (_) { return false; } };

  // After a word, superscript and subscript (when not on already) only show once the typed name
  // starts like theirs: "x/sup" offers Superscript, while "1/2" and "km/u" stay quiet.
  function slashMatches(query, all = N.slash.all(), on = null) {
    const q = query.toLowerCase();
    const starts = (c) => c.label.toLowerCase().startsWith(q) || c.id.startsWith(q) || c.keys.split(' ').some((k) => k.startsWith(q));
    if (on) return all.filter((c) => (on.has(c.id) ? !q || c.label.toLowerCase().includes(q) || starts(c) : q && starts(c)));
    if (!q) return all;
    return all.filter((c) => c.label.toLowerCase().includes(q) || c.id.includes(q) || starts(c))
      .sort((a, b) => (b.label.toLowerCase().startsWith(q) - a.label.toLowerCase().startsWith(q)));
  }

  function maybeOpenSlash(e) {
    if (!slashEnabled() || slash || e.inputType !== 'insertText' || e.data !== '/') return;
    const r = rangeInEditor();
    if (!r || !r.collapsed || r.startContainer.nodeType !== 3) return;
    const node = r.startContainer;
    const offset = r.startOffset - 1;
    const before = node.nodeValue.slice(0, offset);
    if (closestIn(node, 'pre, a')) return;
    // At the start of a line or after whitespace. Right after a word ("schuin/italic") it only offers to end
    // the bold/italic/... you are typing in, and superscript and subscript ("x/sup2"), so URLs, dates
    // like 1/2 and km/u don't open it.
    let all = N.slash.all().filter((c) => mathEnabled() || !c.math);
    let on = null;
    const full = !(before && !/\s$/.test(before));  // at a line start or after a space: every command
    if (!full) {
      all = all.filter((c) => c.inline && (c.anywhere || inlineOn(c.inline)));
      on = new Set(all.filter((c) => inlineOn(c.inline)).map((c) => c.id));
    }
    slash = { node, offset, query: '', all, full, on, items: slashMatches('', all, on), index: 0, el: null };
    renderSlash();
  }

  function updateSlash() {
    if (!slash) return;
    const r = rangeInEditor();
    const { node, offset } = slash;
    if (!r || !r.collapsed || r.startContainer !== node || !node.isConnected || r.startOffset <= offset ||
        node.nodeValue[offset] !== '/') { closeSlash(); return; }
    const query = node.nodeValue.slice(offset + 1, r.startOffset);
    if (/\s{2}|^\s/.test(query) || query.length > 24 || (!slash.full && /\s/.test(query))) {
      closeSlash();
      return;
    }
    slash.query = query;
    slash.items = slashMatches(query.trim(), slash.all, slash.on);
    slash.index = Math.min(slash.index, Math.max(0, slash.items.length - 1));
    renderSlash();
  }

  function renderSlash() {
    if (!slash.el) {
      slash.el = document.createElement('div');
      slash.el.className = 'menu slash-menu';
      slash.el.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const row = e.target.closest('[data-i]');
        if (row) runSlash(+row.dataset.i);
      });
      slash.el.addEventListener('mousemove', (e) => {
        const row = e.target.closest('[data-i]');
        if (row && +row.dataset.i !== slash.index) { slash.index = +row.dataset.i; renderSlash(); }
      });
      document.getElementById('overlay-root').appendChild(slash.el);
    }
    // A typo hides the menu without ending it, so Backspace brings the options back.
    slash.el.hidden = !slash.items.length;
    if (slash.el.hidden) return;
    slash.el.innerHTML = '<div class="menu-header">Basic blocks</div>' + slash.items.map((c, i) =>
      `<div class="menu-item${i === slash.index ? ' active' : ''}" data-i="${i}">` +
      `<span class="menu-icon">${N.icon(c.icon)}</span><span class="menu-label">${N.esc(c.label)}</span></div>`).join('');
    const caret = document.createRange();
    caret.setStart(slash.node, slash.offset);
    caret.collapse(true);
    const rect = caret.getBoundingClientRect();
    const h = slash.el.offsetHeight;
    const below = rect.bottom + 6;
    slash.el.style.left = Math.min(rect.left, window.innerWidth - slash.el.offsetWidth - 8) + 'px';
    slash.el.style.top = (below + h > window.innerHeight - 8 ? Math.max(8, rect.top - h - 6) : below) + 'px';
    const active = slash.el.querySelector('.menu-item.active');
    if (active) active.scrollIntoView({ block: 'nearest' });
  }

  function closeSlash() {
    if (!slash) return;
    if (slash.el) slash.el.remove();
    slash = null;
  }

  function runSlash(i) {
    const cmd = slash && slash.items[i];
    if (!cmd) return;
    const { node, offset } = slash;
    const r = rangeInEditor();
    const end = r && r.startContainer === node ? r.startOffset : offset + 1 + slash.query.length;
    // The typed "/query" carries the current style: that tells whether the command turns it on or off.
    const wasOn = cmd.inline && inlineOn(cmd.inline);
    closeSlash();
    // Remove the typed "/query", then run the command where it was.
    const del = document.createRange();
    del.setStart(node, offset);
    del.setEnd(node, Math.min(end, node.length));
    sel().removeAllRanges();
    sel().addRange(del);
    document.execCommand('delete', false, null);
    history.commit();
    if (cmd.inline) setInline(cmd.inline, !wasOn);
    else cmd.run();
  }

  // An emptied line reports a style as off while WebKit still types in it, so "off" is set twice to make it stick.
  function setInline(kind, on) {
    if (inlineOn(kind) !== on) E.toggleInline(kind);
    else if (!on) { E.toggleInline(kind); E.toggleInline(kind); }
  }

  // Returns true when the key was consumed by the open menu.
  function slashKey(e) {
    if (!slash) return false;
    const n = slash.items.length;
    if (e.key === 'Escape' && n) { e.preventDefault(); e.stopPropagation(); closeSlash(); return true; }
    if (!n) { if (e.key === 'Escape') closeSlash(); return false; }
    if (e.key === 'ArrowDown') slash.index = (slash.index + 1) % n;
    else if (e.key === 'ArrowUp') slash.index = (slash.index - 1 + n) % n;
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); runSlash(slash.index); return true; }
    else return false;
    e.preventDefault();
    renderSlash();
    return true;
  }

  E.closeSlash = closeSlash;

  // Ctrl+Up / Ctrl+Down: the caret goes to the start of the previous / next paragraph (list item, cell, ...).
  // Arrow keys in a table move between cells: Up/Down to the cell above/below in the same column,
  // Left/Right past the start or end of a cell's text to the previous/next cell. Beyond the
  // table's edge the caret leaves the table. Within a cell of several lines they move as usual.
  function tableArrow(e) {
    const r = rangeInEditor();
    if (!r || !r.collapsed) return false;
    const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown';
    const back = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
    const td = closestIn(r.startContainer, 'td');
    if (!td) return vertical && enterTable(r, back, e);
    const s = sel();
    const before = r.cloneRange();
    const caretX = caretRect(before, td).left;
    s.modify('move', back ? 'backward' : 'forward', vertical ? 'line' : 'character');
    const after = rangeInEditor();
    const moved = after && (after.startContainer !== before.startContainer || after.startOffset !== before.startOffset);
    e.preventDefault();
    if (moved && td.contains(after.startContainer)) return true;
    s.removeAllRanges();
    s.addRange(before);
    const table = td.closest('table');
    let target = null;
    if (vertical) {
      const rows = Array.from(table.rows);
      const row = rows[rows.indexOf(td.parentElement) + (back ? -1 : 1)];
      if (row) target = row.cells[Math.min(td.cellIndex, row.cells.length - 1)];
    } else {
      const cells = N.$$('td', table).filter((c) => c.closest('table') === table);
      target = cells[cells.indexOf(td) + (back ? -1 : 1)];
    }
    if (!target) { leaveTable(table, back, vertical ? caretX : null); return true; }
    if (!vertical) { target.scrollIntoView({ block: 'nearest' }); back ? placeCaretAtEnd(target) : placeCaretAtStart(target); return true; }
    caretToCell(target, caretX, back);
    return true;
  }

  // Up from the line under a table, or Down from the line above it: into the cell in the caret's column.
  function enterTable(r, back, e) {
    const block = blockOf(r.startContainer);
    const top = block && block.parentElement === root ? block : null;
    const table = top && (back ? top.previousElementSibling : top.nextElementSibling);
    if (!table || table.tagName !== 'TABLE' || !table.rows.length) return false;
    const s = sel();
    const before = r.cloneRange();
    const caretX = caretRect(before, top).left;
    s.modify('move', back ? 'backward' : 'forward', 'line');
    const after = rangeInEditor();
    const stayed = after && top.contains(after.startContainer) &&
      (after.startContainer !== before.startContainer || after.startOffset !== before.startOffset);
    e.preventDefault();
    if (stayed) return true;  // a wrapped line: still moving within it
    const row = table.rows[back ? table.rows.length - 1 : 0];
    const cells = Array.from(row.cells);
    const target = cells.find((c) => caretX < c.getBoundingClientRect().right) || cells[cells.length - 1];
    caretToCell(target, caretX, back);
    return true;
  }

  // Up lands on the cell's (or line's) last line, Down on its first, as close as possible to where the caret was.
  function caretToCell(target, caretX, back) {
    const s = sel();
    target.scrollIntoView({ block: 'nearest' });
    const tr = target.getBoundingClientRect();
    // The first or last line of its text: a cell can be taller than its text when its row is.
    const content = document.createRange();
    content.selectNodeContents(target);
    const lines = Array.from(content.getClientRects()).filter((rc) => rc.height > 0);
    const line = lines.reduce((best, rc) => (!best || (back ? rc.top > best.top : rc.top < best.top) ? rc : best), null);
    const y = line ? line.top + Math.min(8, line.height / 2) : (tr.top + tr.bottom) / 2;
    const x = Math.min(tr.right - 2, Math.max(tr.left + 2, caretX));
    const hit = document.caretRangeFromPoint(x, y);
    if (hit && target.contains(hit.startContainer)) {
      s.removeAllRanges();
      s.addRange(hit);
    } else if (back) placeCaretAtEnd(target);
    else placeCaretAtStart(target);
  }

  function caretRect(range, fallback) {
    const rects = range.getClientRects();
    if (rects.length) return rects[0];
    const rect = range.getBoundingClientRect();
    if (rect.height) return rect;
    const node = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    return (node || fallback).getBoundingClientRect();
  }

  function placeCaretAtStart(el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(true);
    sel().removeAllRanges();
    sel().addRange(r);
  }

  // Past the table's first or last cell: the line before or after it. A table that ends the note
  // gets an empty line after it, so there is always somewhere to type below.
  function leaveTable(table, back, caretX) {
    let next = back ? table.previousElementSibling : table.nextElementSibling;
    if (!next && !back) {
      history.commit();
      next = document.createElement('div');
      next.innerHTML = '<br>';
      table.after(next);
      E.changed();
    }
    if (!next) return;
    if (caretX !== null) caretToCell(next, caretX, back);
    else if (back) placeCaretAtEnd(next);
    else placeCaretAtStart(next);
    next.scrollIntoView({ block: 'nearest' });
  }

  // Paragraphs: blocks that hold no other blocks.
  const leafBlocks = (scope) => [...scope.querySelectorAll('*')].filter((el) =>
    BLOCK_RE.test(el.tagName) && !el.querySelector('h1, h2, h3, div, p, pre, li, blockquote, td'));

  // Ctrl+Up/Down in a table follow the column: the next paragraph in the cell, then the cell
  // below (or above), then the line after (or before) the table.
  function moveToParagraphInTable(td, step) {
    const r = rangeInEditor();
    const inCell = (cell) => { const ps = leafBlocks(cell); return ps.length ? ps : [cell]; };
    const paras = inCell(td);
    const i = paras.findIndex((p) => p === td || p.contains(r.startContainer));
    let target = paras[i + step];
    const table = td.closest('table');
    if (!target) {
      const rows = Array.from(table.rows);
      const row = rows[rows.indexOf(td.parentElement) + step];
      if (row) {
        const ps = inCell(row.cells[Math.min(td.cellIndex, row.cells.length - 1)]);
        target = ps[step > 0 ? 0 : ps.length - 1];
      }
    }
    if (!target) {
      const outside = leafBlocks(root).filter((p) => !table.contains(p));
      target = step > 0
        ? outside.find((p) => table.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING)
        : outside.reverse().find((p) => table.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_PRECEDING);
      if (!target) {
        if (step > 0) leaveTable(table, false, null);
        return;
      }
    }
    placeCaretAtStart(target);
    target.scrollIntoView({ block: 'nearest' });
  }

  function moveToParagraph(step) {
    const r = rangeInEditor();
    if (!r) return;
    const td = closestIn(r.startContainer, 'td');
    if (td) { moveToParagraphInTable(td, step); return; }
    const paragraphs = leafBlocks(root);
    if (!paragraphs.length) return;
    const here = blockOf(r.startContainer);
    let i = paragraphs.findIndex((p) => p === here || p.contains(r.startContainer));
    if (i < 0) i = step > 0 ? -1 : paragraphs.length;
    let target = paragraphs[Math.min(paragraphs.length - 1, Math.max(0, i + step))];
    // Into a table: its first column, in the row nearest to where the caret comes from.
    const table = target.closest('td') && target.closest('table');
    if (table) {
      const row = table.rows[step > 0 ? 0 : table.rows.length - 1];
      const ps = leafBlocks(row.cells[0]);
      target = ps.length ? ps[step > 0 ? 0 : ps.length - 1] : row.cells[0];
    }
    placeCaret(target, 0);
    target.scrollIntoView({ block: 'nearest' });
  }

  // ------------------------------------------------------------------ math

  const mathEnabled = () => !(N.state && N.state.settings.math === false);

  // "\pi" before the caret becomes "π" when a space or Enter follows (math.js has the list).
  function symbolBeforeCaret() {
    if (!mathEnabled()) return false;
    const r = rangeInEditor();
    if (!r || !r.collapsed || r.startContainer.nodeType !== 3 || closestIn(r.startContainer, 'pre, a, .nt-math')) return false;
    const node = r.startContainer;
    if (insideDollars(r)) return false;  // TeX of a formula being typed stays as typed
    const m = node.nodeValue.slice(0, r.startOffset).match(/(^|[^\\\p{L}])\\([A-Za-z]+)$/u);
    const symbol = m && Object.prototype.hasOwnProperty.call(N.math.SYMBOLS, m[2]) && N.math.SYMBOLS[m[2]];
    if (!symbol) return false;
    const word = document.createRange();
    word.setStart(node, r.startOffset - m[2].length - 1);
    word.setEnd(node, r.startOffset);
    sel().removeAllRanges();
    sel().addRange(word);
    document.execCommand('insertText', false, symbol);
    return true;
  }

  // Whether the caret is after an opening "$" on its line that isn't closed yet.
  function insideDollars(r) {
    const block = blockOf(r.startContainer);
    const pre = document.createRange();
    pre.setStart(block || root, 0);
    pre.setEnd(r.startContainer, r.startOffset);
    // "\$" is a dollar sign; "$$" opens or closes like one "$".
    return (pre.toString().replace(/\\\$/g, '').replace(/\$\$/g, '$').match(/\$/g) || []).length % 2 === 1;
  }

  // Typing the closing "$" of "$x^2$" turns it into a formula, and "$$x^2$$" alone on a line into
  // one on its own line. Like Markdown: no space just inside the dollars, so "$5 and $10" stays text.
  function dollarFormula() {
    if (!mathEnabled()) return false;
    const r = rangeInEditor();
    if (!r || !r.collapsed || r.startContainer.nodeType !== 3 || closestIn(r.startContainer, 'pre, a, .nt-math')) return false;
    const node = r.startContainer;
    const before = node.nodeValue.slice(0, r.startOffset);
    let m = before.match(/\$\$([^$]*[^\s$][^$]*)\$\$$/);
    let display = false;
    if (m) {
      const block = blockOf(node);
      const pre = document.createRange();
      pre.setStart(block || root, 0);
      pre.setEnd(node, r.startOffset);
      if (pre.toString().replace(/\u00a0/g, ' ').trim() !== m[0] || (block && block.textContent.trim() !== m[0])) m = null;
      else display = true;
    }
    if (!m) {
      m = before.match(/(?:^|[^$\\])\$([^\s$](?:[^$]*[^\s$])?)\$$/);
      if (!m) return false;
    }
    const tex = m[1].replace(/\u00a0/g, ' ').trim();
    const len = display ? tex.length + 4 : m[1].length + 2;
    history.commit();
    const span = document.createRange();
    span.setStart(node, r.startOffset - (display ? m[0].length : len));
    span.setEnd(node, r.startOffset);
    span.deleteContents();
    const el = N.math.create(tex, display);
    span.insertNode(el);
    caretAfter(el, true);
    return true;
  }

  // A text node after the formula holds the caret, so typing goes on behind it. After a formula
  // on its own line the caret goes to the next line (a new one at the end of the note), since
  // WebKit can't type next to it. A new formula gets an empty line of its own below it.
  function caretAfter(el, fresh = false) {
    if (N.math.isDisplay(el)) {
      const line = blockOf(el);
      if (line) {
        let next = line.nextElementSibling;
        const empty = next && BLOCK_RE.test(next.tagName) && !next.textContent.trim() && !next.querySelector('img, .nt-math, .nt-file, table');
        if (!next || !BLOCK_RE.test(next.tagName) || (fresh && !empty)) {
          next = document.createElement(line.tagName === 'LI' ? 'li' : 'div');
          next.innerHTML = '<br>';
          line.after(next);
        }
        placeCaretAtStart(next);
        return;
      }
    }
    let next = el.nextSibling;
    if (!next || next.nodeType !== 3) { next = document.createTextNode(''); el.after(next); }
    placeCaret(next, 0);
  }

  // A new formula at the caret (the selected text becomes its TeX), with its editor open.
  E.insertFormula = function (display) {
    if (readOnly || !N.math.available()) return;
    ensureSelection();
    history.commit();
    let r = rangeInEditor();
    if (!r) return;
    let tex = '';
    if (!r.collapsed) {
      tex = r.toString().trim();
      document.execCommand('delete', false, null);
      r = rangeInEditor();
    }
    const el = N.math.create(tex, display);
    if (display) {
      // On its own line: a new line after the current one, unless the current one is empty.
      const block = blockOf(r.startContainer);
      if (block && block.parentNode === root && block.textContent.trim()) {
        const line = document.createElement('div');
        line.appendChild(el);
        block.after(line);
      } else if (block && !block.textContent.trim() && !block.querySelector('img, .nt-math, .nt-file')) {
        block.innerHTML = '';
        block.appendChild(el);
      } else r.insertNode(el);
    } else {
      r.insertNode(el);
    }
    caretAfter(el, true);
    E.changed();
    openFormula(el, true);
  };

  // The formula editor: its TeX in a text box with a live preview below. Enter or a click outside
  // applies it, Escape goes back to how it was; an emptied formula is removed.
  function openFormula(el, isNew) {
    const oldTex = N.math.texOf(el);
    const oldDisplay = N.math.isDisplay(el);
    const box = N.el(`
      <div class="math-edit">
        <textarea class="math-source" rows="2" spellcheck="false" placeholder="\\frac{a}{b}"></textarea>
        <div class="math-preview"></div>
        <div class="math-row">
          <label class="math-check"><input type="checkbox" data-display> On its own line</label>
          <span class="math-hint" title="Shift+Enter for a new line">Enter to finish</span>
          <button class="push-btn" data-remove>Remove</button>
          <button class="push-btn primary" data-done>Done</button>
        </div>
      </div>`);
    const src = box.querySelector('textarea');
    const preview = box.querySelector('.math-preview');
    const displayBox = box.querySelector('[data-display]');
    src.value = oldTex;
    displayBox.checked = oldDisplay;
    let result = 'apply';
    const show = () => N.math.renderInto(preview, src.value, displayBox.checked);
    show();
    src.addEventListener('input', show);
    displayBox.addEventListener('change', show);
    src.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); N.ui.closePopover(); }
      else if (e.key === 'Escape') { e.preventDefault(); result = 'cancel'; N.ui.closePopover(); }
    });
    box.querySelector('[data-done]').addEventListener('click', () => N.ui.closePopover());
    box.querySelector('[data-remove]').addEventListener('click', () => { result = 'remove'; N.ui.closePopover(); });
    const finish = () => {
      if (!el.isConnected) return;
      let tex = src.value.trim();
      let display = displayBox.checked;
      if (result === 'cancel') { tex = oldTex; display = oldDisplay; }
      root.focus({ preventScroll: true });
      if (result === 'remove' || !tex) {
        const parent = el.parentNode;
        const at = Array.prototype.indexOf.call(parent.childNodes, el);
        el.remove();
        // An emptied line keeps a <br>, or it collapses and can't hold the caret.
        if (parent !== root && !parent.textContent && !parent.querySelector('img, .nt-math, .nt-file, br')) parent.appendChild(document.createElement('br'));
        placeCaret(parent, Math.min(at, parent.childNodes.length));
      } else {
        if (tex === oldTex && display === oldDisplay && !isNew) { caretAfter(el); return; }
        el.setAttribute('data-tex', tex);
        if (display) el.setAttribute('data-display', 'true'); else el.removeAttribute('data-display');
        N.math.render(el);
        caretAfter(el);
      }
      E.changed();
      history.commit();
    };
    N.ui.popover(el, box, { className: 'math-popover', onClose: finish });
    src.focus();
    src.setSelectionRange(src.value.length, src.value.length);
  }

  // ------------------------------------------------- superscript and subscript

  // The superscript or subscript whose start the caret is at, inside or just before it (nothing
  // typed between). WebKit types there outside of it, even with the caret inside.
  function scriptAtStart(r) {
    if (!r || !r.collapsed) return null;
    let next = r.startContainer;
    if (next.nodeType !== 3 || r.startOffset >= next.length) {
      const block = blockOf(r.startContainer) || root;
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      next = null;
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        if (t.length && r.comparePoint(t, 0) >= 0 && !(t === r.startContainer && r.startOffset >= t.length)) { next = t; break; }
      }
    }
    const script = next && closestIn(next, 'sup, sub');
    if (!script) return null;
    const start = document.createRange();
    start.selectNodeContents(script);
    start.collapse(true);
    const gap = document.createRange();
    if (start.comparePoint(r.startContainer, r.startOffset) < 0) { gap.setStart(r.startContainer, r.startOffset); gap.setEnd(start.startContainer, 0); }
    else { gap.setStart(script, 0); gap.setEnd(r.startContainer, r.startOffset); }
    return gap.toString() === '' ? script : null;
  }

  // Put the caret at the start of a superscript/subscript so that typing continues in it.
  function enterScript(script) {
    const walker = document.createTreeWalker(script, NodeFilter.SHOW_TEXT);
    let t = walker.nextNode();
    while (t && !t.length) t = walker.nextNode();
    if (t) placeCaret(t, 0); else placeCaret(script, 0);
    const cmd = script.tagName === 'SUP' ? 'superscript' : 'subscript';
    if (!inlineOn(cmd)) document.execCommand(cmd, false, null);
    updateScriptCaret();
  }

  // WebKit draws the caret as tall as the whole line. In superscript and subscript a caret of the
  // small text's own size is drawn instead, and the real one is hidden.
  let scriptCaret = null;

  function updateScriptCaret() {
    const r = rangeInEditor();
    const kind = r && r.collapsed && document.activeElement === root && !readOnly &&
      (inlineOn('superscript') ? 'sup' : inlineOn('subscript') ? 'sub' : null);
    const rect = kind && scriptCaretRect(r, kind);
    if (!rect) {
      if (scriptCaret) { scriptCaret.remove(); scriptCaret = null; }
      if (root) root.classList.remove('script-caret-on');
      return;
    }
    if (!scriptCaret) {
      scriptCaret = document.createElement('div');
      scriptCaret.id = 'script-caret';
      document.body.appendChild(scriptCaret);
    }
    root.classList.add('script-caret-on');
    Object.assign(scriptCaret.style, { left: rect.left + 'px', top: rect.top + 'px', height: rect.height + 'px' });
    // Restart the blink, so the caret is visible right after it moved.
    scriptCaret.style.animation = 'none';
    void scriptCaret.offsetWidth;
    scriptCaret.style.animation = '';
  }

  // Where the small caret goes: the caret's own spot inside the small text, or, when superscript or
  // subscript is switched on but nothing is typed yet, a raised or lowered spot in the normal line.
  function scriptCaretRect(r, kind) {
    let rect = r.getClientRects()[0] || r.getBoundingClientRect();
    if (!rect.height) {
      const node = r.startContainer.nodeType === 1 ? r.startContainer.childNodes[r.startOffset] || r.startContainer : r.startContainer;
      const el = node.nodeType === 1 ? node : node.parentElement;
      if (!el) return null;
      const b = el.getBoundingClientRect();
      if (!b.height) return null;
      rect = { left: r.startOffset && node === r.startContainer ? b.right : b.left, top: b.top, height: b.height };
    }
    if (closestIn(r.startContainer, kind)) return { left: rect.left, top: rect.top, height: rect.height };
    const h = rect.height * 0.72;
    return { left: rect.left, top: kind === 'sup' ? rect.top - rect.height * 0.08 : rect.top + rect.height * 0.42, height: h };
  }

  // Left arrow inside a superscript/subscript stops at its start, still inside it.
  function scriptArrowLeft(e) {
    const r = rangeInEditor();
    const script = r && r.collapsed && closestIn(r.startContainer, 'sup, sub');
    if (!script || scriptAtStart(r) === script) return false;
    e.preventDefault();
    sel().modify('move', 'left', 'character');
    if (scriptAtStart(rangeInEditor()) === script) enterScript(script);
    return true;
  }

  // Text typed at a superscript's start lands in a new <sup> next to it: join the two.
  function joinScripts() {
    const r = rangeInEditor();
    const script = r && closestIn(r.startContainer, 'sup, sub');
    if (!script) return;
    const next = script.nextSibling;
    if (next && next.nodeType === 1 && next.tagName === script.tagName && !next.attributes.length && !script.attributes.length) {
      while (next.firstChild) script.appendChild(next.firstChild);
      next.remove();
    }
  }

  function onKeyDown(e) {
    if (!root || !(e.target === root || root.contains(e.target))) return;
    if (slashKey(e)) { e.stopPropagation(); return; }
    const mod = N.isMod(e);
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (mod && !e.altKey && key === 'z') { e.preventDefault(); if (e.shiftKey) E.redo(); else E.undo(); return; }
    if (mod && !e.altKey && key === 'y') { e.preventDefault(); E.redo(); return; }
    if (readOnly) return;
    if (imgSel) {
      if ((e.key === 'Backspace' || e.key === 'Delete') && !mod) { e.preventDefault(); deleteSelectedImage(); return; }
      if (mod && !e.altKey && !e.shiftKey && key === 'c') { e.preventDefault(); N.send('copyImage', imgSel.getAttribute('src')); return; }
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) hideImageFrame();
    }
    if (!mod && !e.shiftKey && !e.altKey && /^Arrow(Up|Down|Left|Right)$/.test(e.key) && tableArrow(e)) return;
    if (!mod && !e.shiftKey && !e.altKey && e.key === 'ArrowLeft' && scriptArrowLeft(e)) return;
    if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      moveToParagraph(e.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && (key === 'b' || key === 'i' || key === 'u')) {
      e.preventDefault();
      E.toggleInline({ b: 'bold', i: 'italic', u: 'underline' }[key]);
      return;
    }
    // Ctrl+Alt+= superscript, Ctrl+Alt+- subscript, like Ctrl+Cmd+= and Ctrl+Cmd+- in Apple Notes.
    // Ctrl+= and Ctrl+- already change the text size; AltGr (typing a character) is left alone.
    if (mod && e.altKey && !e.getModifierState('AltGraph') && ['=', '+', '-', '_'].includes(key)) {
      e.preventDefault();
      E.toggleInline(key === '=' || key === '+' ? 'superscript' : 'subscript');
      return;
    }
    if (mod && e.shiftKey && key === 'v') { plainPaste = true; return; }
    if (e.key === 'Tab' && !mod && !e.altKey) {
      e.preventDefault();
      const r = rangeInEditor();
      const td = r && closestIn(r.startContainer, 'td');
      if (td) moveCell(td, e.shiftKey);
      else if (r && closestIn(r.startContainer, 'li')) (e.shiftKey ? E.outdent : E.indent)();
      else if (!e.shiftKey) exec('insertText', '\t');
      return;
    }
    if (mod && !e.altKey && !e.shiftKey && key === 'm' && mathEnabled()) {
      e.preventDefault();
      E.insertFormula(false);
      return;
    }
    if (e.key === ' ' && !mod && !e.altKey) {
      symbolBeforeCaret();
      if (autoFormat() || linkifyBeforeCaret(' ')) e.preventDefault();
      return;
    }
    if (e.key === 'Enter' && !mod && !e.shiftKey) {
      symbolBeforeCaret();
      if (exitEmptyListItem()) { e.preventDefault(); return; }
      linkifyBeforeCaret(null);
      history.commit();
    }
    if (e.key === 'Backspace' && !mod) {
      // Backspace at the very start of a checklist/list item first removes the list formatting.
      const r = rangeInEditor();
      const li = r && r.collapsed && closestIn(r.startContainer, 'li');
      if (li && atStartOf(li, r) && !li.previousElementSibling && !li.parentElement.parentElement.closest('ul, ol')) {
        e.preventDefault();
        history.commit();
        unList([li]);
        E.changed();
        history.commit();
      }
    }
  }

  function atStartOf(el, r) {
    const pre = document.createRange();
    pre.selectNodeContents(el);
    pre.setEnd(r.startContainer, r.startOffset);
    return pre.toString().length === 0;
  }

  function onBeforeInput(e) {
    if (e.inputType === 'historyUndo') { e.preventDefault(); E.undo(); }
    else if (e.inputType === 'historyRedo') { e.preventDefault(); E.redo(); }
    else if (history) history.markCaret();
  }

  function onInput(e) {
    if (!root || e.target !== root) return;
    if (e.inputType === 'insertText') joinScripts();
    if (e.inputType === 'insertText' && !readOnly && applyInputRules()) { E.changed(); return; }
    if (e.inputType === 'insertText' && e.data === '$' && dollarFormula()) { E.changed(); return; }
    if (slash) setTimeout(updateSlash, 0);
    else maybeOpenSlash(e);
    if (e.inputType === 'insertParagraph') {
      const li = closestIn(sel().anchorNode, 'ul.checklist > li');
      if (li) li.removeAttribute('data-checked');
      const block = blockOf(sel().anchorNode);
      if (block && block.dataset && block.dataset.indent && !block.textContent) delete block.dataset.indent;
    }
    if (!root.firstChild || root.innerHTML === '<br>') {
      root.innerHTML = '<div><br></div>';
      placeCaret(root.firstChild, 0);
    }
    if (imgSel) updateImageFrame();
    updateScriptCaret();
    E.changed();
  }

  function onPaste(e) {
    if (!root || !root.contains(e.target)) return;
    e.preventDefault();
    if (readOnly) return;
    const dt = e.clipboardData;
    const files = Array.from(dt.files || []);
    const html = plainPaste ? '' : dt.getData('text/html');
    const text = N.convert.stripJunk(dt.getData('text/plain') || '');
    plainPaste = false;
    const clean = html ? N.convert.sanitize(html) : '';
    const probe = document.createElement('div');
    probe.innerHTML = clean;
    const htmlHasContent = !!(probe.textContent.trim() || probe.querySelector('table, img, .nt-file'));
    // A bare image (screenshots, images copied from a browser) is stored as an attachment.
    if (files.length && !(htmlHasContent && probe.textContent.trim())) { E.insertFiles(files); return; }
    history.commit();
    if (htmlHasContent) {
      insertPastedHtml(clean);
      hydrateAudio(root);
      N.math.hydrate(root);
      if (root.querySelector('img[src^="data:image/"]')) convertDataImages();
    } else if (text) {
      const t = text.trim();
      const table = N.convert.tsvToTable(text);
      if (/^(https?:\/\/|www\.)\S+$/i.test(t)) {
        const href = /^www\./i.test(t) ? 'https://' + t : t;
        exec('insertHTML', `<a href="${N.esc(href)}">${N.esc(t)}</a>&nbsp;`);
      } else if (table) insertPastedHtml(table);
      else if (text.includes('\n')) insertPastedHtml(N.convert.plainToHtml(text));
      else exec('insertText', text);
    }
    E.changed();
    history.commit();
  }

  const PASTE_BLOCK = /^(DIV|P|H1|H2|H3|PRE|UL|OL|TABLE|BLOCKQUOTE)$/;
  const isBlockNode = (n) => n.nodeType === 1 && PASTE_BLOCK.test(n.tagName);
  const hasContent = (el) => !!(el.textContent.trim() || el.querySelector('img, table, .nt-file'));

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
    ensureSelection();
    let r = rangeInEditor();
    if (!r.collapsed) { document.execCommand('delete', false, null); r = rangeInEditor(); }
    const singleLine = nodes.length === 1 && nodes[0].tagName === 'DIV' && !nodes[0].querySelector('div, table, ul, ol');
    if (singleLine) { exec('insertHTML', nodes[0].innerHTML); return; }
    // Blocks can't go inside a list item, table cell or code block: paste below that whole block.
    const container = closestIn(r.startContainer, 'td, li, pre');
    if (container) {
      let top = container;
      while (top.parentNode !== root) top = top.parentNode;
      const after = document.createElement('div');
      after.innerHTML = '<br>';
      top.after(after);
      r = document.createRange();
      r.setStart(after, 0);
      r.collapse(true);
      sel().removeAllRanges();
      sel().addRange(r);
    }
    // The top-level block holding the caret (wrapping bare root text if needed).
    let blk = r.startContainer;
    if (blk === root) {
      blk = root.childNodes[r.startOffset] || null;
      if (!blk || !isBlockNode(blk)) { const d = document.createElement('div'); d.innerHTML = '<br>'; root.insertBefore(d, blk); blk = d; }
      r = document.createRange(); r.setStart(blk, 0); r.collapse(true);
    }
    while (blk.parentNode !== root) blk = blk.parentNode;
    if (!isBlockNode(blk)) blk = lineBlock(r.startContainer);
    // Split the current line at the caret.
    const tailRange = document.createRange();
    tailRange.setStart(r.startContainer, r.startOffset);
    tailRange.setEnd(blk, blk.childNodes.length);
    const tail = blk.cloneNode(false);
    tail.appendChild(tailRange.extractContents());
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
    } else if (headEmpty) removeHead = true;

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
      placeCaret(line, 0);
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
    sel().removeAllRanges();
    sel().addRange(cr);
  }

  function onMouseDown(e) {
    if (!root || readOnly) return;
    const img = e.target.closest && e.target.closest('img.nt-img');
    if (img && root.contains(img) && e.button === 0) selectImage(img);
    else if (!(e.target.closest && e.target.closest('#img-frame'))) hideImageFrame();
    const li = e.target.closest && e.target.closest('ul.checklist > li');
    if (li && root.contains(li)) {
      const r = li.getBoundingClientRect();
      if (e.clientX - r.left < 26 && e.button === 0) {
        e.preventDefault();
        toggleChecked(li);
        return;
      }
    }
    // Clicking the empty space under the text puts the caret at the end.
    if (e.target.id === 'editor-scroll' && e.clientY > root.getBoundingClientRect().bottom) {
      e.preventDefault();
      root.focus();
      placeCaretAtEnd(root);
    }
  }

  function onClick(e) {
    if (!root) return;
    const math = !readOnly && e.target.closest && e.target.closest('.nt-math');
    if (math && root.contains(math)) { e.preventDefault(); openFormula(math, false); return; }
    // A click on the first character of a superscript/subscript puts the caret in it.
    const script = !readOnly && e.target.closest && e.target.closest('sup, sub');
    if (script && root.contains(script) && scriptAtStart(rangeInEditor()) === script) enterScript(script);
    const a = e.target.closest && e.target.closest('a[href]');
    if (a && root.contains(a)) {
      e.preventDefault();
      if (a.classList.contains('nt-audio')) { onAudioClick(a, e); return; }
      if (!sel().isCollapsed && !a.classList.contains('nt-file')) return;
      N.send('openExternal', a.getAttribute('href'));
    }
  }

  function onDblClick(e) {
    const block = e.target.closest && e.target.closest('.nt-block[data-plugin]');
    if (block && root.contains(block) && !readOnly && N.plugins) { N.plugins.editBlock(block); return; }
    const img = e.target.closest && e.target.closest('img.nt-img');
    if (img && root.contains(img)) N.send('openExternal', img.getAttribute('src'));
  }

  function onDragOver(e) {
    if (readOnly || !e.dataTransfer) return;
    const types = Array.from(e.dataTransfer.types);
    if (types.includes('Files') || types.includes('text/uri-list')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  }

  // WebKitGTK gives files dragged from the file manager only as file:// URIs; Python copies them in.
  // Other URIs (links dragged from a browser) keep the default drop.
  async function onDrop(e) {
    if (readOnly || !e.dataTransfer) return;
    const pos = document.caretRangeFromPoint(e.clientX, e.clientY);
    const range = pos && root.contains(pos.startContainer) ? pos : null;
    if (e.dataTransfer.files.length) {
      e.preventDefault();
      E.insertFiles(Array.from(e.dataTransfer.files), range);
      return;
    }
    const uris = (e.dataTransfer.getData('text/uri-list') || '').split(/\r?\n/)
      .map((s) => s.trim()).filter((s) => /^file:\/\//i.test(s));
    if (!uris.length) return;
    e.preventDefault();
    const items = [];
    for (const uri of uris) {
      try {
        items.push(await N.call('copyAttachment', uri, E.noteId()));
      } catch (err) {
        N.ui.toast(`Couldn't attach ${decodeURIComponent(uri.split('/').pop())}`);
      }
    }
    E.insertAttachments(items, range);
  }

  // ------------------------------------------------------------ highlights

  const hasHighlights = !!(window.CSS && CSS.highlights && window.Highlight);
  let shownHits = 0;

  E.refreshHighlights = function (scrollToMatch) {
    if (!hasHighlights || !root) return;
    const tags = [];
    const hits = [];
    const query = ((N.state && N.state.search) || '').trim().toLowerCase();
    const terms = query ? query.split(/\s+/) : [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const text = n.nodeValue;
      for (const m of text.matchAll(/(?<![\p{L}\p{N}#&/])#[\p{L}\p{N}][\p{L}\p{N}_-]*/gu)) {
        const r = new Range();
        r.setStart(n, m.index);
        r.setEnd(n, m.index + m[0].length);
        tags.push(r);
      }
      if (terms.length) {
        const lower = text.toLowerCase();
        for (const t of terms) {
          let i = lower.indexOf(t);
          while (i !== -1) {
            const r = new Range();
            r.setStart(n, i);
            r.setEnd(n, i + t.length);
            hits.push(r);
            i = lower.indexOf(t, i + t.length);
          }
        }
      }
    }
    CSS.highlights.set('nt-tag', new Highlight(...tags));
    CSS.highlights.set('nt-search', new Highlight(...hits));
    // WebKitGTK doesn't repaint ranges that leave a highlight, so cleared search hits stayed
    // on screen: repaint the note once.
    if (shownHits) {
      const ed = root;
      ed.style.opacity = '0.999';
      setTimeout(() => { ed.style.opacity = ''; }, 0);
    }
    shownHits = hits.length;
    if (scrollToMatch && hits.length) {
      const scroller = document.getElementById('editor-scroll');
      const rr = hits[0].getBoundingClientRect();
      const sr = scroller.getBoundingClientRect();
      if (rr.bottom > sr.bottom || rr.top < sr.top) scroller.scrollTop += rr.top - sr.top - sr.height / 3;
    }
  };

  const refreshHighlightsSoon = N.debounce(() => E.refreshHighlights(false), 250);

  // ------------------------------------------------------------------ init

  E.init = function () {
    const scroller = document.getElementById('editor-scroll');
    scroller.addEventListener('keydown', onKeyDown);
    scroller.addEventListener('beforeinput', onBeforeInput);
    scroller.addEventListener('input', onInput);
    scroller.addEventListener('paste', onPaste);
    scroller.addEventListener('mousedown', onMouseDown);
    scroller.addEventListener('click', onClick);
    scroller.addEventListener('dblclick', onDblClick);
    scroller.addEventListener('contextmenu', onContextMenu);
    scroller.addEventListener('dragover', onDragOver);
    scroller.addEventListener('drop', onDrop);
    scroller.addEventListener('scroll', () => {
      const tools = document.getElementById('table-tools');
      if (!tools.hidden) updateTableTools();
      if (imgSel) updateImageFrame();
      updateScriptCaret();
    });
    window.addEventListener('resize', () => { if (imgSel) updateImageFrame(); updateScriptCaret(); });
    // Photos load after the note is shown: keep the frame on its photo.
    scroller.addEventListener('load', () => { if (imgSel) updateImageFrame(); }, true);
    document.addEventListener('selectionchange', () => {
      const r = rangeInEditor();
      if (r) savedRange = r.cloneRange();
      if (slash) updateSlash();
      updateTableTools();
      updateScriptCaret();
    });
    scroller.addEventListener('focusin', () => updateScriptCaret());
    scroller.addEventListener('focusout', () => setTimeout(updateScriptCaret, 0));
  };
})(window.N = window.N || {});
