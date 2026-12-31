// Folding under headings: an arrow beside a heading (on hover, and always while folded) closes the lines
// under it, up to the next heading of the same or a higher level. Part of the editor (N.editor), loaded
// after editor.js.
//
// Whether a heading is folded is part of the note (class nt-folded), so it stays folded the next time.
// Which lines that hides is worked out from the headings each time and never saved: nt-fold-hidden on the
// hidden lines steps out while the note is saved or read. Which headings have lines to fold is CSS's
// (FOLDABLE, and the same selector in notes.css).
(function (N) {
  const E = N.editor;
  const _ = E._;
  const LEVEL = { H1: 1, H2: 2, H3: 3 };
  const FOLDABLE = 'h1:has(+ :not(h1)), h2:has(+ :not(h1, h2)), h3:has(+ :not(h1, h2, h3))';

  let shown = null;  // the editor element folds are drawn in
  const observer = new MutationObserver(() => { if (shown) refresh(shown); });

  // Changes a class only when it has to, and leaves no empty class attribute behind in the note.
  function mark(el, cls, on) {
    if (el.classList.contains(cls) === on) return;
    el.classList.toggle(cls, on);
    if (!el.classList.length) el.removeAttribute('class');
  }

  const level = (el) => (el && el.nodeType === 1 ? LEVEL[el.tagName] || 0 : 0);

  // Marks the hidden lines and the foldable headings among the lines of `ed`.
  function refresh(ed) {
    let hideTo = 0;  // level of the folded heading hiding lines now, 0 when none is
    for (const el of ed.children) {
      const lv = level(el);
      if (hideTo && lv && lv <= hideTo) hideTo = 0;
      if (!lv) mark(el, 'nt-folded', false);
      mark(el, 'nt-fold-hidden', !!hideTo);
      if (lv && !hideTo && el.classList.contains('nt-folded')) hideTo = lv;
    }
  }

  // The line of the note (a child of the editor) that holds `node`.
  function lineOf(node) {
    const ed = E.root();
    while (node && node.parentNode !== ed) node = node.parentNode;
    return node && node.nodeType === 1 ? node : null;
  }

  // The folded headings that hide `line`: the nearest one above it at each higher level.
  function foldersOf(line) {
    const out = [];
    let below = 4;
    for (let el = line.previousElementSibling; el && below > 1; el = el.previousElementSibling) {
      const lv = level(el);
      if (!lv || lv >= below) continue;
      below = lv;
      if (el.classList.contains('nt-folded')) out.push(el);
    }
    return out;
  }

  function setFolded(headings, folded) {
    const history = _.history();
    if (history) history.commit();
    for (const heading of headings) mark(heading, 'nt-folded', folded);
    refresh(E.root());
    // The caret never stays in a line that is out of sight: it goes to the end of the heading that shows.
    const r = _.rangeInEditor();
    const line = r && lineOf(r.startContainer);
    if (line && line.classList.contains('nt-fold-hidden')) _.placeCaretAtEnd(foldersOf(line).pop());
    E.changed();  // saved with the note; nothing happens in a note that can't be edited
    if (history) history.commit();
  }

  // Folds or unfolds a heading; true when it did.
  E.toggleFold = function (heading) {
    if (!heading || !level(heading) || heading.parentNode !== E.root()) return false;
    setFolded([heading], !heading.classList.contains('nt-folded'));
    return true;
  };

  // Folds every heading, or opens them all when none is left to fold. The note's title stays open: folding it
  // would hide the other headings too.
  E.toggleAllFolds = function () {
    const ed = E.root();
    if (!ed) return;
    const open = Array.from(ed.children).filter((el) => el !== ed.firstElementChild && el.matches(FOLDABLE) && !el.classList.contains('nt-folded'));
    if (open.length) setFolded(open, true);
    else setFolded(Array.from(ed.children).filter((el) => el.classList.contains('nt-folded')), false);
  };

  // The heading whose arrow is under the pointer: the arrow sits in the margin left of the heading.
  function arrowAt(e) {
    const ed = E.root();
    const h = e.target.closest && e.target.closest('h1, h2, h3');
    if (!h || h.parentNode !== ed || e.button !== 0) return null;
    if (!h.matches(FOLDABLE) && !h.classList.contains('nt-folded')) return null;
    return e.clientX < h.getBoundingClientRect().left ? h : null;
  }

  // A caret that lands in a hidden line (arrow keys, Enter at the end of a folded heading, undo) opens what
  // hides it: the lines under a heading belong to it, so a new one can't stay out of sight.
  function revealCaret() {
    const r = _.rangeInEditor();
    if (!r || !r.collapsed) return;
    const line = lineOf(r.startContainer);
    if (!line || !line.classList.contains('nt-fold-hidden')) return;
    for (const heading of foldersOf(line)) mark(heading, 'nt-folded', false);
    refresh(E.root());
    E.changed();
  }

  // Saving, plain text and search see every line: innerText leaves out lines that aren't displayed.
  function withSource(el, fn) {
    const hidden = Array.from(el.getElementsByClassName('nt-fold-hidden'));
    for (const x of hidden) mark(x, 'nt-fold-hidden', false);
    try {
      return fn();
    } finally {
      for (const x of hidden) x.classList.add('nt-fold-hidden');
    }
  }

  function hydrate(ed) {
    if (!ed.classList.contains('editor')) return;
    if (shown !== ed) {
      observer.disconnect();
      observer.observe(ed, { childList: true });
      shown = ed;
    }
    refresh(ed);
  }

  E.extend({ hydrate, withSource });

  const scroller = document.getElementById('editor-scroll');
  // Before the editor's own handlers: a click on the arrow neither moves the caret nor follows a link.
  scroller.addEventListener('mousedown', (e) => {
    const h = arrowAt(e);
    if (!h) return;
    e.preventDefault();
    e.stopPropagation();
    E.toggleFold(h);
  }, true);
  scroller.addEventListener('click', (e) => {
    if (!arrowAt(e)) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);
  document.addEventListener('selectionchange', revealCaret);
})(window.N = window.N || {});
