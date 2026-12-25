// The note editor: a contenteditable surface with Notes-style blocks, its own undo history and autosave,
// formatting and the keys, typing, pasting and clicks in a note. Lists, tables, attachments and the slash
// menu are modules of their own (editor-*.js), loaded after this file; they share its tools through E._.
(function (N) {
  const E = (N.editor = {});
  const _ = (E._ = {});  // the editor's own tools for its modules (editor-*.js): not for plugins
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

  function placeCaretAtStart(el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(true);
    sel().removeAllRanges();
    sel().addRange(r);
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

  // Selection as child-index paths, exact for restoring a snapshot of the same HTML. Counted the way that HTML
  // is read back: texts next to each other are one text, empty ones are gone.
  function readBack(nodes) {
    let count = 0;
    let text = 0;  // length of the text run the nodes end in
    for (const n of nodes) {
      if (n.nodeType !== 3) { count++; text = 0; } else if (n.length) { if (!text) count++; text += n.length; }
    }
    return { count, text };
  }

  function nodePath(node, offset) {
    const path = [];
    const before = (n) => readBack(Array.from(n.parentNode.childNodes).slice(0, Array.prototype.indexOf.call(n.parentNode.childNodes, n)));
    let at = node.nodeType === 3 ? offset : readBack(Array.from(node.childNodes).slice(0, offset)).count;
    for (let n = node; n && n !== root; n = n.parentNode) {
      if (!n.parentNode) return null;
      const { count, text } = before(n);
      if (n.nodeType === 3 && text) { path.unshift(count - 1); at += text; } else path.unshift(count);
    }
    return root.contains(node) ? { path, at } : null;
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
    const start = nodePath(r.startContainer, r.startOffset);
    const end = nodePath(r.endContainer, r.endOffset);
    return start && end ? { sp: start.path, so: start.at, ep: end.path, eo: end.at } : null;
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
    } catch {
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
      if (!this.pending) { this.markCaret(); return; }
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
      if (!this.pending) this.stack[this.index].sel = saveSelection() || this.stack[this.index].sel;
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
      _.hideImageFrame();
      const scrolled = N.$$('table', root).map((table) => table.scrollLeft);  // wide tables stay where they were
      root.innerHTML = snap.html;
      _.hydrateAudio(root);
      hydrateExtensions(root);
      N.$$('table', root).forEach((table, i) => { if (scrolled[i]) table.scrollLeft = scrolled[i]; });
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
    _.closeSlash();
    clearTimeout(saveTimer);
    note = meta;
    readOnly = !!opts.readOnly;
    const ed = document.createElement('div');
    ed.id = 'editor';
    ed.className = 'editor';
    ed.setAttribute('contenteditable', readOnly ? 'false' : 'true');
    // Not a textbox: WebKitGTK (seen in 2.54.3) then tells screen readers of each edit with offsets in the text of the
    // whole note, and crashes when a character like € or – comes after a picture. The lines are read out as usual.
    ed.setAttribute('role', 'group');
    ed.setAttribute('aria-label', 'Note');
    if (readOnly) ed.setAttribute('aria-readonly', 'true');
    ed.spellcheck = true;
    ed.innerHTML = body && body.trim() ? body : E.initialHtml();
    _.stopAudio();
    _.forgetLockedAudio();
    _.hydrateAudio(ed);
    hydrateExtensions(ed);
    document.getElementById('editor').replaceWith(ed);
    root = ed;
    if (N.plugins) N.plugins.hydrateBlocks(ed);
    dirty = false;
    savedRange = null;
    history = new History();
    document.execCommand('defaultParagraphSeparator', false, 'div');
    _.hideTableTools();
    _.hideImageFrame();
    E.refreshHighlights(true);
    if (opts.focus) {
      root.focus({ preventScroll: true });
      if (opts.caret === 'start') placeCaret(root.firstElementChild || root, 0);
      else placeCaretAtEnd(root);
    }
  };

  E.unmount = function () {
    _.closeSlash();
    _.stopAudio();
    _.forgetLockedAudio();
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
    _.hideTableTools();
    _.hideImageFrame();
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

  // Elements drawn by an extension (formulas) are saved as their source, which search and snippets see too.
  E.serialize = function (el = root) {
    return withoutBlockViews(el, () => withSources(el, () => serializeNow(el)));
  };

  // A note's stored form (title, snippet, plain text...) from its HTML, for a note that isn't open: laid
  // out off-screen for a moment, since the lines of its text only come apart in a laid-out element.
  E.serializeHtml = function (html, change) {
    const el = document.createElement('div');
    el.className = 'editor';
    el.style.cssText = 'position: fixed; left: -100000px; top: 0; width: 600px; pointer-events: none;';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = html;
    if (change) change(el);
    document.body.appendChild(el);
    try {
      return E.serialize(el);
    } finally {
      el.remove();
    }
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
  E.plainText = () => (root ? withoutBlockViews(root, () => withSources(root, () => root.innerText)) : '');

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
    _.leaveEmptyItem();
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

  // "---" alone on a line becomes a divider. The dashes as typed are an undo step of their own, so
  // Ctrl+Z right after brings them back for a line that should just show them; typing on from there
  // ("----") leaves them alone. Backspace does the same as Ctrl+Z, but only as the very next thing done:
  // any other key, a click or another change and it deletes the divider as usual. The input rules below
  // (an arrow for "->") work the same way.
  let justReplaced = null;  // { history, index }: the undo state the divider or input rule made

  function dividerRule() {
    const r = rangeInEditor();
    if (!r || !r.collapsed) return false;
    const block = blockOf(r.startContainer);
    if (!block || block.tagName !== 'DIV' || block.parentNode !== root || block.textContent !== '---') return false;
    if (block.querySelector('img, .nt-block, .nt-file')) return false;
    history.touch();
    history.commit();
    const line = document.createElement('div');
    line.innerHTML = '<br>';
    block.replaceWith(document.createElement('hr'), line);
    placeCaret(line, 0);
    E.changed();
    history.commit();
    justReplaced = { history, index: history.index };
    return true;
  }

  // Backspace right after typed text became something else: the text comes back, as with Ctrl+Z.
  function undoReplacement(e) {
    const last = justReplaced;
    justReplaced = null;
    if (!last || last.history !== history || history.index !== last.index) return false;
    if (root.innerHTML !== history.stack[history.index].html) return false;  // changed since, another way
    e.preventDefault();
    E.undo();
    return true;
  }

  N.inputRules.register({ match: '->', replace: '→' });
  N.inputRules.register({ match: '<-', replace: '←' });

  // Typed text that turns into other text right away (registry: N.inputRules), such as -> into an arrow.
  function applyInputRules() {
    const r = rangeInEditor();
    if (!r || !r.collapsed || r.startContainer.nodeType !== 3 || closestIn(r.startContainer, 'pre, code, a')) return false;
    const node = r.startContainer;
    const before = node.nodeValue.slice(0, r.startOffset);
    const rule = N.inputRules.all().find((x) => before.endsWith(x.match));
    if (!rule) return false;
    history.touch();
    history.commit();
    const start = r.startOffset - rule.match.length;
    node.replaceData(start, rule.match.length, rule.replace);
    placeCaret(node, start + rule.replace.length);
    E.changed();
    history.commit();
    justReplaced = { history, index: history.index };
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

  // Attachments pasted into a locked note were encrypted as it was saved ({ plain URI: encrypted URI }): the
  // note and its undo steps show the encrypted copies from now on, as the plain files may be gone.
  function showSealed(sealed) {
    for (const [plain, locked] of Object.entries(sealed)) {
      for (const name of ['src', 'href']) {
        for (const el of root.querySelectorAll(`[${name}="${CSS.escape(plain)}"]`)) el.setAttribute(name, locked);
      }
      for (const step of history.stack) step.html = step.html.replaceAll(`"${plain}"`, `"${locked}"`);
    }
  }

  async function saveNow(id) {
    const entry = unsaved.get(id);
    if (!entry) return true;
    try {
      const { sealed, ...meta } = await N.call('saveNote', id, entry.data);
      if (unsaved.get(id) === entry) unsaved.delete(id);
      if (sealed && note && note.id === id) showSealed(sealed);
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
    // Not innerText: that is empty while nothing is laid out (a window that starts hidden), and a note
    // that looks empty when it is left goes to Recently Deleted.
    return !root.textContent.trim() && !root.querySelector('img, table, .nt-file');
  };

  E.contentText = () => (root ? root.innerText : '');

  // ------------------------------------------------------------ formatting

  E.state = function () {
    const r = rangeInEditor() || savedRange;
    const n = r ? r.startContainer : null;
    const q = (c) => { try { return document.queryCommandState(c); } catch { return false; } };
    const list = n && closestIn(n, 'ul, ol');
    const heading = !!(n && closestIn(n, 'h1, h2, h3'));
    return {
      style: closestIn(n, 'h1') ? 'title' : closestIn(n, 'h2') ? 'heading' : closestIn(n, 'h3') ? 'subheading'
        : closestIn(n, 'pre') ? 'mono' : 'body',
      bold: !heading && q('bold'), italic: q('italic'), underline: q('underline'), strike: q('strikeThrough'),
      superscript: q('superscript'), subscript: q('subscript'),
      list: list ? _.kindOf(list) : null,
      quote: !!(n && closestIn(n, 'blockquote')),
    };
  };

  // An empty heading becomes a new line of the style: WebKit would type on in the heading's bold and size,
  // as formatting of the text itself, and leave a stray line behind.
  function restyleEmptyHeading(style) {
    const r = rangeInEditor();
    const heading = r && r.collapsed && closestIn(r.startContainer, 'h1, h2, h3');
    if (!heading || heading.textContent.trim() || heading.querySelector('img, .nt-file')) return false;
    const line = document.createElement(STYLE_TAGS[style]);
    line.innerHTML = '<br>';
    heading.replaceWith(line);
    placeCaret(line, 0);
    E.changed();
    return true;
  }

  // The line that holds the whole selection, as the nodes it is made of: a block, or text straight in a table
  // cell, a quote or the note, up to a line break. Null when the selection is more than that.
  function lineNodes(r) {
    const block = blockOf(r.startContainer);
    if (block && !/^(TD|BLOCKQUOTE|LI)$/.test(block.tagName)) return block.contains(r.endContainer) ? { block, nodes: [...block.childNodes] } : null;
    const host = block || root;
    const childAt = (node, offset) => {
      if (node === host) return host.childNodes[offset] || host.lastChild;
      while (node && node.parentNode !== host) node = node.parentNode;
      return node;
    };
    const inline = (n) => n && !(n.nodeType === 1 && /^(DIV|P|H1|H2|H3|PRE|UL|OL|BLOCKQUOTE|TABLE|HR)$/.test(n.tagName));
    const isBreak = (n) => n.nodeName === 'BR';
    let first = childAt(r.startContainer, r.startOffset);
    if (!inline(first)) return null;
    while (inline(first.previousSibling) && !isBreak(first.previousSibling)) first = first.previousSibling;
    const nodes = [];
    for (let n = first; inline(n); n = n.nextSibling) { nodes.push(n); if (isBreak(n)) break; }
    return nodes.includes(childAt(r.endContainer, r.endOffset)) ? { block: null, nodes } : null;
  }

  // Makes the selection's line a block of another kind, with the caret where it was. By hand, because WebKit's
  // formatBlock leaves an empty line behind in a table cell and puts the caret before a space at the end.
  function restyleLine(tag) {
    const r = rangeInEditor();
    const line = r && lineNodes(r);
    if (!line) return false;
    const { block, nodes } = line;
    if (block && (block.attributes.length || block.querySelector('div, p, h1, h2, h3, pre, ul, ol, blockquote, table') ||
        (block.tagName === 'PRE' && /\n./.test(block.textContent)))) return false;
    const el = document.createElement(tag);
    // An end of the selection between nodes, not in a text, is kept as the node before it.
    const point = (node, offset) => (node.nodeType === 3 || (node !== block && nodes.some((n) => n.contains(node)))
      ? [node, offset] : [null, node.childNodes[offset - 1]]);
    const ends = [point(r.startContainer, r.startOffset), point(r.endContainer, r.endOffset)];
    if (block) block.replaceWith(el); else nodes[0].before(el);
    el.append(...nodes);
    const last = el.lastChild;
    if (last && last.nodeName === 'BR' && nodes.length > 1) last.remove();
    if (!el.firstChild) el.innerHTML = '<br>';
    const range = document.createRange();
    ends.forEach(([node, at], i) => {
      const set = (n, o) => (i ? range.setEnd(n, o) : range.setStart(n, o));
      if (node) set(node, at);
      else set(el, at && at.parentNode === el ? Array.prototype.indexOf.call(el.childNodes, at) + 1 : 0);
    });
    sel().removeAllRanges();
    sel().addRange(range);
    E.changed();
    return true;
  }

  // Scrolls the caret's line into view: one that became a heading can stick out at the bottom.
  function showCaret() {
    const r = rangeInEditor();
    const block = r && blockOf(r.startContainer);
    if (block && block.offsetHeight < document.getElementById('editor-scroll').clientHeight / 2) block.scrollIntoView({ block: 'nearest' });
  }

  E.setStyle = function (style) {
    if (readOnly || !STYLE_TAGS[style]) return;
    ensureSelection();
    history.commit();
    const r = rangeInEditor();
    const tag = STYLE_TAGS[style];
    const inText = r && r.collapsed && !closestIn(r.startContainer, 'li') && closestIn(r.startContainer, 'td, blockquote');  // one of its lines, not all of it
    if (!restyleEmptyHeading(style) && !(inText && restyleLine(tag)) && !_.styleLines(tag)) exec('formatBlock', `<${tag}>`);
    history.commit();
    showCaret();
  };

  const INLINE_STATE = { bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strikeThrough',
    superscript: 'superscript', subscript: 'subscript' };

  const inlineOn = (kind) => { try { return document.queryCommandState(INLINE_STATE[kind]); } catch { return false; } };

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
  E.toggleQuote = function () {
    if (readOnly) return;
    ensureSelection();
    history.commit();
    if (!_.quoteLines()) exec('formatBlock', '<blockquote>');
    history.commit();
    showCaret();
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

  // ----------------------------------------------------- typing behaviours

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
    if (_.slashKey(e)) { e.stopPropagation(); return; }
    const mod = N.isMod(e);
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (justReplaced && !['Shift', 'Control', 'Alt', 'Meta', 'AltGraph'].includes(e.key)) {
      if (e.key === 'Backspace' && !mod && !e.shiftKey && !e.altKey) { if (undoReplacement(e)) return; }
      else justReplaced = null;
    }
    if (mod && !e.altKey && key === 'z') { e.preventDefault(); if (e.shiftKey) E.redo(); else E.undo(); return; }
    if (mod && !e.altKey && key === 'y') { e.preventDefault(); E.redo(); return; }
    if (readOnly) return;
    if (_.selectedImage()) {
      if ((e.key === 'Backspace' || e.key === 'Delete') && !mod) { e.preventDefault(); _.deleteSelectedImage(); return; }
      if (mod && !e.altKey && !e.shiftKey && key === 'c') { e.preventDefault(); N.send('copyImage', _.selectedImage().getAttribute('src')); return; }
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) _.hideImageFrame();
    }
    if (!mod && !e.shiftKey && !e.altKey && /^Arrow(Up|Down|Left|Right)$/.test(e.key) && _.tableArrow(e)) return;
    if (!mod && !e.shiftKey && !e.altKey && e.key === 'ArrowLeft' && scriptArrowLeft(e)) return;
    if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      _.moveToParagraph(e.key === 'ArrowDown' ? 1 : -1);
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
    // Typing over a selection of several lines: they go first, then the key does what it does.
    if ((e.key.length === 1 || e.key === 'Enter') && (!(mod || e.altKey) || e.getModifierState('AltGraph'))) _.deleteLines();
    if (N.isTab(e) && !mod && !e.altKey) {
      e.preventDefault();
      const r = rangeInEditor();
      const td = r && closestIn(r.startContainer, 'td');
      if (td) _.moveCell(td, e.shiftKey);
      else if (r && closestIn(r.startContainer, 'li')) (e.shiftKey ? E.outdent : E.indent)();
      else if (!e.shiftKey) exec('insertText', '\t');
      return;
    }
    if (e.key === ' ' && !mod && !e.altKey) {
      beforeBreak();
      if (_.autoFormat() || linkifyBeforeCaret(' ')) e.preventDefault();
      return;
    }
    if (e.key === 'Enter' && !mod && !e.shiftKey) {
      beforeBreak();
      if (_.exitEmptyListItem()) { e.preventDefault(); return; }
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
        _.unList([li]);
        E.changed();
        history.commit();
      } else if (!e.shiftKey && (_.deleteLines() || _.joinLines(true))) e.preventDefault();
    }
    if (e.key === 'Delete' && !mod && !e.shiftKey && (_.deleteLines() || _.joinLines(false))) e.preventDefault();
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
    else if (history) {
      history.markCaret();
      if (e.inputType === 'deleteByCut' && _.deleteLines()) e.preventDefault();
      else if (/^delete/.test(e.inputType)) _.beforeDelete();
    }
  }

  function onInput(e) {
    if (!root || e.target !== root) return;
    if (/^delete/.test(e.inputType)) _.afterDelete();
    if (e.inputType === 'insertText') joinScripts();
    if (e.inputType === 'insertText' && !readOnly && (dividerRule() || applyInputRules())) { E.changed(); return; }
    if (e.inputType === 'insertText' && extensions.some((x) => x.input && x.input(e))) { E.changed(); return; }
    if (_.slashOpen()) setTimeout(_.updateSlash, 0);
    else _.maybeOpenSlash(e);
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
    if (_.selectedImage()) _.updateImageFrame();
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
      _.hydrateAudio(root);
      hydrateExtensions(root);
      if (root.querySelector('img[src^="data:image/"]')) _.convertDataImages();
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

  const PASTE_BLOCK = /^(DIV|P|H1|H2|H3|PRE|UL|OL|TABLE|BLOCKQUOTE|HR)$/;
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
    if (img && root.contains(img) && e.button === 0) {
      _.selectImage(img);
      if (!e.shiftKey) _.startImageMove(e, img);
    }
    else if (!(e.target.closest && e.target.closest('#img-frame'))) _.hideImageFrame();
    const li = e.target.closest && e.target.closest('ul.checklist > li');
    if (li && root.contains(li)) {
      const r = li.getBoundingClientRect();
      if (e.clientX - r.left < 26 && e.button === 0) {
        e.preventDefault();
        _.toggleChecked(li);
        return;
      }
    }
    if (e.target.id !== 'editor-scroll' || e.button !== 0) return;
    // The margins belong to the note: a click there puts the caret on the nearest line (the end, under the
    // text), so the note keeps the focus. A locked note would blur again when focus leaves it.
    e.preventDefault();
    root.focus({ preventScroll: true });
    const box = root.getBoundingClientRect();
    if (e.clientY > box.bottom) { placeCaretAtEnd(root); return; }
    const x = Math.min(Math.max(e.clientX, box.left + 1), box.right - 1);
    const y = Math.min(Math.max(e.clientY, box.top + 1), box.bottom - 1);
    const at = document.caretRangeFromPoint(x, y);
    if (at && root.contains(at.startContainer)) {
      sel().removeAllRanges();
      sel().addRange(at);
    } else placeCaretAtEnd(root);
  }

  function onClick(e) {
    if (!root) return;
    if (!readOnly && extensions.some((x) => x.click && x.click(e))) return;
    // A click on the first character of a superscript/subscript puts the caret in it.
    const script = !readOnly && e.target.closest && e.target.closest('sup, sub');
    if (script && root.contains(script) && scriptAtStart(rangeInEditor()) === script) enterScript(script);
    const a = e.target.closest && e.target.closest('a[href]');
    if (a && root.contains(a)) {
      e.preventDefault();
      if (a.classList.contains('nt-audio')) { _.onAudioClick(a, e); return; }
      if (!sel().isCollapsed && !a.classList.contains('nt-file')) return;
      const linked = N.convert.noteIdOf(a);
      if (linked != null) { N.app.openNote(linked).catch(N.logError('opening a linked note')); return; }
      N.send('openExternal', a.getAttribute('href'));
    }
  }

  function onDblClick(e) {
    const block = e.target.closest && e.target.closest('.nt-block[data-plugin]');
    if (block && root.contains(block) && !readOnly && N.plugins) { N.plugins.editBlock(block); return; }
    const img = e.target.closest && e.target.closest('img.nt-img');
    if (img && root.contains(img)) N.send('openExternal', img.getAttribute('src'));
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
      const cell = _.closestIn(hits[0].startContainer, 'td');
      if (cell) cell.scrollIntoView({ block: 'nearest' });  // a column scrolled out of a wide table
    }
  };

  const refreshHighlightsSoon = N.debounce(() => E.refreshHighlights(false), 250);

  // ------------------------------------------------------------ extensions
  // Trusted page code (a native plugin's page.js, such as Math) extends the editor with E.extend({...}):
  //   hydrate(root)        draw its elements after a note opens, an undo or a paste
  //   withSource(el, fn)   call fn with its elements showing their source (saving, plain text, search)
  //   beforeBreak()        a space or Enter is about to be typed (typing rules such as \pi)
  //   input(e) -> true     it handled typed text
  //   click(e) -> true     it handled a click (and called preventDefault)
  // Keys go through commands with shortcuts (registry.js). E.internals gives such code the editor's own
  // tools; web plugins never get it: they use the plugin API.

  const extensions = [];

  E.extend = (extension) => {
    extensions.push(extension);
    if (root) hydrateExtensions(root);
  };

  function hydrateExtensions(el) {
    for (const x of extensions) if (x.hydrate) x.hydrate(el);
  }

  function withSources(el, fn) {
    return extensions.reduceRight((next, x) => (x.withSource ? () => x.withSource(el, next) : next), fn)();
  }

  function beforeBreak() {
    for (const x of extensions) if (x.beforeBreak) x.beforeBreak();
  }

  Object.assign(_, {
    history: () => history, BLOCK_RE, rangeInEditor, closestIn, blockOf, placeCaret, placeCaretAtEnd,
    placeCaretAtStart, ensureSelection, exec, sel, lineBlock, saveSelectionRelative, restoreSelectionRelative,
    inlineOn, useRange, showCaret,
  });

  E.internals = {
    root: () => root, isReadOnly: () => readOnly, history: () => history, BLOCK_RE,
    rangeInEditor, closestIn, blockOf, placeCaret, placeCaretAtStart, sel, ensureSelection,
    useRange,
  };

  // ------------------------------------------------------------------ init

  E.init = function () {
    const scroller = document.getElementById('editor-scroll');
    scroller.addEventListener('keydown', onKeyDown);
    scroller.addEventListener('beforeinput', onBeforeInput);
    scroller.addEventListener('input', onInput);
    scroller.addEventListener('paste', onPaste);
    scroller.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mousedown', () => { justReplaced = null; }, true);  // a click anywhere is another action
    scroller.addEventListener('click', onClick);
    scroller.addEventListener('dblclick', onDblClick);
    scroller.addEventListener('contextmenu', _.onContextMenu);
    scroller.addEventListener('dragover', _.onDragOver);
    scroller.addEventListener('drop', _.onDrop);
    scroller.addEventListener('scroll', () => {
      const tools = document.getElementById('table-tools');
      if (!tools.hidden) _.updateTableTools();
      if (_.selectedImage()) _.updateImageFrame();
      updateScriptCaret();
    });
    window.addEventListener('resize', () => { if (_.selectedImage()) _.updateImageFrame(); updateScriptCaret(); });
    // Photos load after the note is shown: keep the frame on its photo.
    scroller.addEventListener('load', () => { if (_.selectedImage()) _.updateImageFrame(); }, true);
    document.addEventListener('selectionchange', () => {
      const r = rangeInEditor();
      if (r) savedRange = r.cloneRange();
      _.updateSlash();
      _.updateTableTools();
      updateScriptCaret();
    });
    scroller.addEventListener('focusin', () => updateScriptCaret());
    scroller.addEventListener('focusout', () => { justReplaced = null; setTimeout(updateScriptCaret, 0); });
  };
})(window.N = window.N || {});
