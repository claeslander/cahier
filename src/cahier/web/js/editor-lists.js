// Lists and checklists in the editor: making and undoing them, ticking items, Tab and Shift+Tab, and the
// "* ", "1. " and "[] " that start one. Part of the editor (N.editor), loaded after editor.js.
(function (N) {
  const E = N.editor;
  const _ = E._;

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

  // The block holding `node`; bare inline content at the E.root() is wrapped in a div first.

  function selectedSiblings(startEl, endEl) {
    if (startEl === endEl || startEl.parentNode !== endEl.parentNode) return [startEl];
    const out = [];
    for (let n = startEl; n; n = n.nextElementSibling) { out.push(n); if (n === endEl) break; }
    return out;
  }

  function caretOffsetIn(el) {
    const r = _.rangeInEditor();
    if (!r || !el.contains(r.startContainer)) return null;
    return _.saveSelectionRelative(el);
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
    const lastLi = list.lastElementChild;
    // Join with the lists of exactly the same kind above and below, like Notes does.
    _.joinLists(list, list.nextElementSibling);
    _.joinLists(list.previousElementSibling, list);
    _.restoreSelectionRelative(caretLi || lastLi, offset ?? 1e9);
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
    const lines = [];
    for (const li of items) {
      const div = document.createElement('div');
      while (li.firstChild) div.appendChild(li.firstChild);
      if (!div.firstChild) div.innerHTML = '<br>';
      anchor.after(div);
      anchor = div;
      lines.push(div);
      if (li === caretItem) caretDiv = div;
      li.remove();
    }
    if (tail.firstChild) anchor.after(tail);
    if (!list.firstElementChild) list.remove();
    // Out of the lists around it too: what comes after goes on in a list of its own.
    for (let outer = lines[0].parentElement; /^(UL|OL)$/.test(outer.tagName); outer = lines[0].parentElement) {
      const rest = outer.cloneNode(false);
      while (anchor.nextSibling) rest.appendChild(anchor.nextSibling);
      outer.after(...lines);
      if (rest.firstChild) anchor.after(rest);
      if (!outer.firstElementChild) outer.remove();
    }
    if (caretDiv) _.restoreSelectionRelative(caretDiv, offset);
    return lines;
  }

  E.toggleList = function (kind) {
    if (E.isReadOnly()) return;
    _.ensureSelection();
    _.history().commit();
    if (_.listLines(kind)) { _.history().commit(); return; }
    const r = _.rangeInEditor();
    const startLi = _.closestIn(r.startContainer, 'li');
    const list = startLi && startLi.parentElement;
    if (list && /^(UL|OL)$/.test(list.tagName)) {
      const endLi = _.closestIn(r.endContainer, 'li');
      const items = endLi && endLi.parentElement === list ? selectedSiblings(startLi, endLi) : [startLi];
      if (kindOf(list) === kind) _.keepSelection(() => unList(items));
      else _.keepSelection(() => changeKind(list, kind));
    } else {
      const a = _.lineBlock(r.startContainer);
      const b = r.collapsed ? a : _.lineBlock(r.endContainer) || a;
      if (!a || a.tagName === 'TD') return;
      makeList(selectedSiblings(a, b).filter((x) => !/^(UL|OL|TABLE)$/.test(x.tagName)), kind);
    }
    E.changed();
    _.history().commit();
  };

  function changeKind(list, kind) {
    const tag = kind === 'numbered' ? 'OL' : 'UL';
    let now = list;
    if (list.tagName !== tag) {
      now = document.createElement(tag);
      now.append(...list.childNodes);
      list.replaceWith(now);
    }
    setKind(now, kind);
    _.joinLists(now, now.nextElementSibling);
    _.joinLists(now.previousElementSibling, now);
  }

  // Enter in an empty list item leaves the list (or outdents a nested one).
  function exitEmptyListItem() {
    const r = _.rangeInEditor();
    const li = r && r.collapsed && _.closestIn(r.startContainer, 'li');
    if (!li || li.textContent.replace(/\u200b/g, '') !== '' || li.querySelector('img, ul, ol')) return false;
    _.history().commit();
    if (isList(li.parentElement.parentElement)) { outdentItems([li]); _.placeCaret(li, 0); } else unList([li]);
    E.changed();
    _.history().commit();
    return true;
  }

  // A box without text is only there to type in. The empty checklist item an edit leaves the caret in goes when
  // the caret does; those a template or an older note came with stay until they are edited.
  let emptyItem = null;
  let pointerDown = false;

  function watchEmptyItem() {
    const r = _.rangeInEditor();
    const li = r && r.collapsed && _.closestIn(r.startContainer, 'ul.checklist > li');
    emptyItem = li && _.isEmpty(li) ? li : null;
    if (emptyItem) emptyItem.removeAttribute('data-checked');  // the tick was of the text that went
  }

  E.dropEmptyItem = function () {
    const li = emptyItem;
    emptyItem = null;
    if (!li || E.isReadOnly() || !E.root().contains(li) || !_.isEmpty(li)) return;
    _.history().commit();
    _.removeLine(li);
    E.changed();
    _.history().commit();
  };

  // Deleting the last of a checklist item's text takes the item along: the caret goes to the end of the item above,
  // or to the one below the first. The only item of a list leaves a plain line to type on.
  function dropEmptied() {
    const r = _.rangeInEditor();
    const li = r && r.collapsed && _.closestIn(r.startContainer, 'ul.checklist > li');
    if (!li || !_.isEmpty(li)) return;
    let list = li.parentElement;
    while (isList(list.parentElement) || list.parentElement.tagName === 'LI') list = list.parentElement;
    const items = _.allLines().filter((line) => list.contains(line));
    const at = items.indexOf(li);
    if (items.length < 2 || at < 0) unList([li]);
    else {
      _.removeLine(li);
      if (at) _.placeCaretAtEnd(items[at - 1]); else _.placeCaretAtStart(items[1]);
      _.showCaret();
    }
    E.changed();
  }

  function caretMoved() {
    const r = _.rangeInEditor();  // null in a menu, a dialog or the search field: the caret comes back
    if (emptyItem && !pointerDown && r && !r.intersectsNode(emptyItem)) E.dropEmptyItem();
  }
  document.addEventListener('selectionchange', caretMoved);
  // Lines don't move under the pointer while it is selecting.
  document.addEventListener('mousedown', () => { pointerDown = true; }, true);
  for (const ev of ['mouseup', 'dragend']) document.addEventListener(ev, () => { pointerDown = false; setTimeout(caretMoved); }, true);

  function toggleChecked(li) {
    const checked = li.getAttribute('data-checked') === 'true';
    if (!checked && _.isEmpty(li)) return;  // nothing to tick off
    _.history().commit();
    if (checked) li.removeAttribute('data-checked');
    else li.setAttribute('data-checked', 'true');
    if (!checked && N.state.settings.sortChecked) li.parentElement.appendChild(li);
    if (checked && N.state.settings.sortChecked) {
      const firstChecked = N.$(':scope > li[data-checked="true"]', li.parentElement);
      if (firstChecked && firstChecked !== li) firstChecked.before(li);
    }
    E.changed();
    _.history().commit();
  }

  E.toggleCheckedAtCaret = function () {
    if (E.isReadOnly()) return;
    const r = _.rangeInEditor();
    const li = r && _.closestIn(r.startContainer, 'ul.checklist > li');
    if (li) toggleChecked(li);
  };

  // Indenting and outdenting list items is done by hand, like building lists: WebKit's indent leaves a
  // nested list without its kind, and its outdent wraps the text in a styled span with a stray break.
  // A nested list sits right after the item above it: <ul><li>a</li><ul><li>b</li></ul></ul>, the shape
  // notes already have.
  const isList = (el) => !!el && (el.tagName === 'UL' || el.tagName === 'OL');

  // The items Tab and Shift+Tab act on: the one with the caret, or the selected ones of its list.
  function itemsToMove(r) {
    const first = _.closestIn(r.startContainer, 'li');
    if (!first) return [];
    const last = _.closestIn(r.endContainer, 'li');
    const items = [first];
    if (last && last !== first && last.parentElement === first.parentElement) {
      for (let n = first.nextElementSibling; n && n !== last; n = n.nextElementSibling) if (n.tagName === 'LI') items.push(n);
      items.push(last);
    }
    return items;
  }

  // The items with the nested lists between them, which move along.
  function upTo(items) {
    const out = [];
    for (let n = items[0]; n; n = n.nextElementSibling) { out.push(n); if (n === items[items.length - 1]) break; }
    return out;
  }

  function indentItems(items) {
    const list = items[0].parentElement;
    let nested = items[0].previousElementSibling;
    if (!isList(nested)) {  // no nested list right above: start one, of the same kind
      nested = list.cloneNode(false);
      items[0].before(nested);
    }
    for (const n of upTo(items)) nested.appendChild(n);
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
      for (const li of items) unList([li]);
      return false;
    }
    const moving = upTo(items);
    const tail = list.cloneNode(false);  // the items after them stay nested, below them
    for (let n = items[items.length - 1].nextSibling; n;) { const next = n.nextSibling; tail.appendChild(n); n = next; }
    let anchor = outer.tagName === 'LI' ? outer : list;
    for (const n of moving) { anchor.after(n); anchor = n; }
    if (tail.firstChild) anchor.after(tail);
    if (!list.firstElementChild) list.remove();
    return true;
  }

  // What goes on a line of its own (a table, a divider) replaces an empty list item, not the end of the list.
  function leaveEmptyItem() {
    const r = _.rangeInEditor();
    const li = r && _.closestIn(r.startContainer, 'li');
    if (!li || li.textContent.trim() || li.querySelector('img, .nt-file, ul, ol')) return;
    _.history().commit();
    unList([li]);
    E.changed();
  }

  function moveItems(move) {
    const r = _.rangeInEditor();
    const items = r ? itemsToMove(r) : [];
    if (!items.length) return false;
    _.history().commit();
    _.keepSelection(() => move(items));
    E.changed();
    _.history().commit();
    return true;
  }

  E.indent = function () {
    if (E.isReadOnly()) return;
    _.ensureSelection();
    if (moveItems((items) => { indentItems(items); return true; })) return;
    _.history().commit();
    const block = _.blockOf(_.rangeInEditor().startContainer) || E.root().firstElementChild;
    if (!block || block.tagName === 'TD') return;
    block.dataset.indent = Math.min(8, (+block.dataset.indent || 0) + 1);
    E.changed();
    _.history().commit();
  };

  E.outdent = function () {
    if (E.isReadOnly()) return;
    _.ensureSelection();
    if (moveItems(outdentItems)) return;
    _.history().commit();
    const block = _.blockOf(_.rangeInEditor().startContainer);
    if (block && block.dataset.indent) {
      const n = +block.dataset.indent - 1;
      if (n > 0) block.dataset.indent = n; else delete block.dataset.indent;
      E.changed();
    }
    _.history().commit();
  };

  function autoFormat() {
    const r = _.rangeInEditor();
    if (!r || !r.collapsed) return false;
    const block = _.blockOf(r.startContainer);
    if (!block || /^(LI|TD|PRE|H1|H2|H3)$/.test(block.tagName)) return false;
    const pre = document.createRange();
    pre.setStart(block, 0);
    pre.setEnd(r.startContainer, r.startOffset);
    const marker = pre.toString();
    const kind = { '*': 'bullet', '•': 'bullet', '-': 'dashed', '–': 'dashed', '1.': 'numbered', '1)': 'numbered', '[]': 'checklist', '[ ]': 'checklist' }[marker];
    if (!kind) return false;
    _.history().commit();
    for (let i = 0; i < marker.length; i++) document.execCommand('delete', false, null);
    E.toggleList(kind);
    return true;
  }

  Object.assign(_, { kindOf, unList, makeList, changeKind, leaveEmptyItem, exitEmptyListItem, watchEmptyItem, dropEmptied, toggleChecked, autoFormat });
})(window.N);
