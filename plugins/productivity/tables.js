// What the habit tracker (habits.js) and the smart table (smart.js) share: a table in a note with things
// drawn on it. "+" under it adds a row, "+" at its right a column, a click on a cell can do something.
//
// Such a table is an ordinary one with a class, so it reads well without this plugin. What is drawn on it
// lives in data-h* attributes and --h* styles, which are never saved.
(function (N) {
  const P = N.productivity;
  const T = (P.tables = {});
  const kinds = [];  // { cls, decorate(table), addRow(table), addColumn(table), press(td, event), space(td, event) }

  const DONE = /^(\u2713|\u2714\uFE0F?|\u2705|x|v)$/i;  // ✓ ✔ ✅ x v
  const REST = /^(-|\u2013|rest)$/i;  // a dash: left out
  const MARK = { done: '\u2713', rest: '\u2013' };
  const DRAWN = /^data-h[a-z]+$/;
  const VARS = ['--hp', '--hlen'];
  T.editable = () => N.editor.isMounted() && !N.editor.isReadOnly();

  // A cell with a box: 'empty', 'done' (✓, x or v), 'rest' (a dash), or 'text' (anything else).
  T.state = function (td) {
    const t = td.textContent.trim();
    if (!t && !td.querySelector('img')) return 'empty';
    if (DONE.test(t)) return 'done';
    if (REST.test(t)) return 'rest';
    return 'text';
  };

  // The table of a kind that a node of the open note is in.
  T.around = function (node, cls) {
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    const table = el && el.closest(`table.${cls}`);
    return table && N.editor.root() && N.editor.root().contains(table) ? table : null;
  };
  T.atCaret = function (cls) {
    const r = T.editable() && N.editor.internals.rangeInEditor();
    return r ? T.around(r.startContainer, cls) : null;
  };
  T.cellAtCaret = () => {
    const r = T.editable() && N.editor.internals.rangeInEditor();
    return r ? N.editor.internals.closestIn(r.startContainer, 'td') : null;
  };

  // ---------------------------------------------------------- changing

  // One step of undo.
  T.edit = function (change) {
    const history = N.editor.internals.history();
    history.commit();
    change();
    N.editor.changed();
    history.commit();
    refresh();
  };

  T.selectCell = function (td) {
    N.editor.root().focus({ preventScroll: true });
    const r = document.createRange();
    r.selectNodeContents(td);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  };

  // A new column, its name selected so typing renames it.
  T.insertColumn = function (table, at, name, head = table.rows[0]) {
    T.edit(() => {
      for (const tr of table.rows) {
        const td = document.createElement('td');
        if (tr === head) td.textContent = name; else td.innerHTML = '<br>';
        tr.insertBefore(td, tr.cells[at] || null);
      }
    });
    T.selectCell(head.cells[at]);
    head.cells[at].scrollIntoView({ block: 'nearest' });
  };

  // Marks a cell done or left out; doing it again empties it.
  T.toggle = function (td, to) {
    const was = T.state(td);
    const caretHere = T.cellAtCaret() === td;
    T.edit(() => {
      if (was === to) td.innerHTML = '<br>';
      else td.textContent = MARK[to];
    });
    if (caretHere) N.editor.internals.placeCaret(td, td.childNodes.length);
  };

  // ----------------------------------------------------------- drawing

  T.set = function (el, name, value) {
    if (value == null || value === false) el.removeAttribute(name);
    else if (el.getAttribute(name) !== String(value)) el.setAttribute(name, value);
  };

  T.setVar = function (el, name, value) {
    if (value != null) el.style.setProperty(name, value);
    else if (el.style.getPropertyValue(name)) {
      el.style.removeProperty(name);
      if (!el.getAttribute('style')) el.removeAttribute('style');
    }
  };

  function undraw(el) {
    for (const name of el.getAttributeNames()) if (DRAWN.test(name)) el.removeAttribute(name);
    for (const name of VARS) T.setVar(el, name, null);
  }

  // Draws every table of the open note again; one that is no longer of a kind loses what was drawn on it.
  function refresh(scope = N.editor.root()) {
    if (!scope) return;
    for (const table of scope.querySelectorAll('table.nt-table')) {
      const kind = kinds.find((k) => table.classList.contains(k.cls));
      if (kind && table.rows.length) kind.decorate(table);
      else if (!kind) for (const el of [table, ...table.querySelectorAll('tbody, tr, td')]) undraw(el);
    }
  }
  T.refresh = refresh;

  // Saving, plain text and search see the table as it is stored.
  function withSource(el, fn) {
    const undo = [];
    for (const { cls } of kinds) {
      for (const x of el.querySelectorAll(`table.${cls}, table.${cls} tbody, table.${cls} tr, table.${cls} td`)) {
        const attrs = x.getAttributeNames().filter((name) => DRAWN.test(name)).map((name) => [name, x.getAttribute(name)]);
        const vars = VARS.map((name) => [name, x.style.getPropertyValue(name)]).filter(([, value]) => value);
        undraw(x);
        undo.push(() => {
          for (const [name, value] of attrs) x.setAttribute(name, value);
          for (const [name, value] of vars) x.style.setProperty(name, value);
        });
      }
    }
    try {
      return fn();
    } finally {
      for (const f of undo) f();
    }
  }

  // Typing in a table, a row added or deleted: drawn again (attributes changing aren't watched, so drawing
  // doesn't call itself).
  let watched = null;
  const observer = new MutationObserver(() => requestAnimationFrame(() => refresh()));
  function hydrate(ed) {
    if (!ed.classList.contains('editor')) return;
    if (watched !== ed && ed.id === 'editor') {
      observer.disconnect();
      observer.observe(ed, { childList: true, characterData: true, subtree: true });
      watched = ed;
    }
    refresh(ed);
  }
  N.editor.extend({ hydrate, withSource });
  window.addEventListener('focus', () => refresh());  // a new day while the app was open

  // ------------------------------------------------------------- input

  const kindAround = (node) => {
    for (const kind of kinds) {
      const table = T.around(node, kind.cls);
      if (table) return { kind, table };
    }
    return null;
  };

  // On mousedown, so the caret doesn't move into a box. A blurred locked note is only revealed: no ticking
  // what you can't see.
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !T.editable() || document.body.classList.contains('privacy-blur')) return;
    const at = kindAround(e.target);
    if (!at) return;
    if (e.target === at.table.tBodies[0]) {  // the "+" drawn beside it
      const box = e.target.getBoundingClientRect();
      if (e.clientY > box.bottom) { e.preventDefault(); at.kind.addRow(at.table); }
      else if (e.clientX > box.right) { e.preventDefault(); at.kind.addColumn(at.table); }
      return;
    }
    const td = e.target.closest('td');
    if (td && at.kind.press(td, e)) e.preventDefault();
  }, true);

  // Space in a cell does what a click does; Tab in the last cell adds a row.
  document.addEventListener('keydown', (e) => {
    if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey || (e.key !== ' ' && e.key !== 'Tab')) return;
    const td = T.cellAtCaret();
    const at = td && kindAround(td);
    if (!at) return;
    if (e.key === ' ') {
      if (!N.editor.internals.rangeInEditor().collapsed || !at.kind.space(td, e)) return;
    } else if (e.shiftKey || td !== at.table.rows[at.table.rows.length - 1].lastElementChild) return;
    else at.kind.addRow(at.table);
    e.preventDefault();
    e.stopPropagation();
  }, true);

  T.register = function (kind) {
    N.convert.allowClass(kind.cls);
    kinds.push(kind);
  };
})(window.N = window.N || {});
