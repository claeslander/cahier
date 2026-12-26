// Tables in the editor: inserting and changing them, their toolbar, the arrow keys in and out of them,
// and Ctrl+Up/Down by paragraph. Part of the editor (N.editor), loaded after editor.js.
(function (N) {
  const E = N.editor;
  const _ = E._;

  const newCell = () => { const td = document.createElement('td'); td.innerHTML = '<br>'; return td; };

  E.insertTable = function (rows = 2, cols = 2) {
    if (E.isReadOnly()) return;
    _.ensureSelection();
    _.leaveEmptyItem();
    const r = _.rangeInEditor();
    if (r && _.closestIn(r.startContainer, 'table')) return;
    _.history().commit();
    const row = '<tr>' + '<td><br></td>'.repeat(cols) + '</tr>';
    const table = N.el(`<table class="nt-table"><tbody>${row.repeat(rows)}</tbody></table>`);
    const after = N.el('<div><br></div>');
    // Place the table at block level: replace an empty line, otherwise go below the current one.
    let block = _.lineBlock(r.startContainer);
    while (block && block.parentNode !== E.root()) block = block.parentNode;
    if (!block) E.root().append(table, after);
    else if (!block.textContent.trim() && !block.querySelector('img, table, .nt-file')) block.replaceWith(table, after);
    else block.after(table, after);
    _.placeCaret(table.querySelector('td'), 0);
    E.changed();
    _.history().commit();
  };

  function tableOp(op, td) {
    const tr = td.parentElement;
    const table = td.closest('table');
    const ci = Array.prototype.indexOf.call(tr.children, td);
    _.history().commit();
    switch (op) {
      case 'rowAbove':
      case 'rowBelow': {
        const nr = document.createElement('tr');
        for (let k = 0; k < tr.children.length; k++) nr.appendChild(newCell());
        if (op === 'rowAbove') tr.before(nr); else tr.after(nr);
        _.placeCaret(nr.children[ci], 0);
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
        _.placeCaret(tr.children[op === 'colLeft' ? ci : ci + 1], 0);
        break;
      case 'deleteRow': {
        if (N.$$('tr', table).length <= 1) { removeTable(table); break; }
        const next = tr.nextElementSibling || tr.previousElementSibling;
        tr.remove();
        _.placeCaret(next.children[Math.min(ci, next.children.length - 1)], 0);
        break;
      }
      case 'deleteCol':
        if (tr.children.length <= 1) { removeTable(table); break; }
        N.$$('tr', table).forEach((row) => row.children[ci] && row.children[ci].remove());
        _.placeCaret(tr.children[Math.min(ci, tr.children.length - 1)], 0);
        break;
      case 'deleteTable':
        removeTable(table);
        break;
    }
    E.changed();
    _.history().commit();
    const now = _.rangeInEditor() && _.closestIn(_.rangeInEditor().startContainer, 'td');
    if (now) now.scrollIntoView({ block: 'nearest' });
    updateTableTools();
  }

  // Dragging the grip in the table's toolbar moves the table to another line, like a photo (see startBlockMove).
  function startTableMove(e, td) {
    const table = td.closest('table');
    const tools = document.getElementById('table-tools');
    const caret = _.rangeInEditor();
    const keep = caret && caret.cloneRange();
    _.startBlockMove(e, table, {
      start: () => { tools.hidden = true; },
      drop: (before) => moveTable(table, before),
      end: () => {
        if (!E.root().contains(td)) return;
        if (keep && td.contains(keep.startContainer)) { _.sel().removeAllRanges(); _.sel().addRange(keep); } else _.placeCaret(td, 0);
        updateTableTools();
      },
    });
  }

  // Put the table above the line before (null: at the end of the note), with a line to type on after it
  // when it ends the note, and the empty line it leaves behind removed.
  function moveTable(table, before) {
    const root = E.root();
    if (before === table || before === table.nextElementSibling) return;  // where it was
    _.history().commit();
    const prev = table.previousElementSibling;
    const next = table.nextElementSibling;
    root.insertBefore(table, before);
    const empty = (el) => el && el.tagName === 'DIV' && !el.textContent.trim() && !el.querySelector('img, table, .nt-file, .nt-sketch');
    // Two empty lines meet where the table was: one of them goes.
    if (empty(prev) && empty(next) && prev.nextElementSibling === next) next.remove();
    if (!table.nextElementSibling) table.after(N.el('<div><br></div>'));
    E.changed();
    _.history().commit();
  }

  function removeTable(table) {
    const div = document.createElement('div');
    div.innerHTML = '<br>';
    table.replaceWith(div);
    _.placeCaret(div, 0);
  }

  function moveCell(td, backwards) {
    const cells = N.$$('td', td.closest('table'));
    const i = cells.indexOf(td);
    const target = cells[i + (backwards ? -1 : 1)];
    if (!target && !backwards) {
      tableOp('rowBelow', td.parentElement.firstElementChild);  // the caret goes to the new row's first cell
      return;
    }
    if (target) {
      const r = document.createRange();
      r.selectNodeContents(target);
      _.sel().removeAllRanges();
      _.sel().addRange(r);
      target.scrollIntoView({ block: 'nearest' });
    }
  }

  function hideTableTools() {
    const tools = document.getElementById('table-tools');
    if (tools) tools.hidden = true;
  }

  function updateTableTools() {
    const tools = document.getElementById('table-tools');
    const r = _.rangeInEditor();
    const td = r && _.closestIn(r.startContainer, 'td');
    if (!td || E.isReadOnly()) { tools.hidden = true; return; }
    if (!tools.firstChild) {
      const btn = (op, icon, title) => `<button data-tt="${op}" title="${title}">${N.icon(icon)}</button>`;
      tools.innerHTML = '<button data-tt="move" class="tt-move" title="Move Table: drag it to another line">' + N.icon('grip') + '</button>' +
        '<span class="tt-sep"></span>' + btn('rowAbove', 'rowAbove', 'Add Row Above') + btn('rowBelow', 'rowBelow', 'Add Row Below') +
        '<span class="tt-sep"></span>' + btn('colLeft', 'colLeft', 'Add Column Before') +
        btn('colRight', 'colRight', 'Add Column After') + '<span class="tt-sep"></span>' +
        btn('deleteRow', 'rowDelete', 'Delete Row') + btn('deleteCol', 'colDelete', 'Delete Column') +
        btn('deleteTable', 'trash', 'Delete Table');
      tools.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const b = e.target.closest('[data-tt]');
        if (!b || !tools._td || !E.root().contains(tools._td)) return;
        if (b.dataset.tt === 'move') startTableMove(e, tools._td);
        else tableOp(b.dataset.tt, tools._td);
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

  // Ctrl+Up / Ctrl+Down: the caret goes to the start of the previous / next paragraph (list item, cell, ...).
  // Arrow keys in a table move between cells: Up/Down to the cell above/below in the same column,
  // Left/Right past the start or end of a cell's text to the previous/next cell. Beyond the
  // table's edge the caret leaves the table. Within a cell of several lines they move as usual.
  function tableArrow(e) {
    const r = _.rangeInEditor();
    if (!r || !r.collapsed) return false;
    const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown';
    const back = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
    const td = _.closestIn(r.startContainer, 'td');
    if (!td) return vertical && enterTable(r, back, e);
    const s = _.sel();
    const before = r.cloneRange();
    const caretX = caretRect(before, td).left;
    s.modify('move', back ? 'backward' : 'forward', vertical ? 'line' : 'character');
    const after = _.rangeInEditor();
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
    if (!vertical) { target.scrollIntoView({ block: 'nearest' }); back ? _.placeCaretAtEnd(target) : _.placeCaretAtStart(target); return true; }
    caretToCell(target, caretX, back);
    return true;
  }

  // Up from the line under a table, or Down from the line above it: into the cell in the caret's column.
  function enterTable(r, back, e) {
    const block = _.blockOf(r.startContainer);
    const top = block && block.parentElement === E.root() ? block : null;
    const table = top && (back ? top.previousElementSibling : top.nextElementSibling);
    if (!table || table.tagName !== 'TABLE' || !table.rows.length) return false;
    const s = _.sel();
    const before = r.cloneRange();
    const caretX = caretRect(before, top).left;
    s.modify('move', back ? 'backward' : 'forward', 'line');
    const after = _.rangeInEditor();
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
    const s = _.sel();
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
    } else if (back) _.placeCaretAtEnd(target);
    else _.placeCaretAtStart(target);
  }

  function caretRect(range, fallback) {
    const rects = range.getClientRects();
    if (rects.length) return rects[0];
    const rect = range.getBoundingClientRect();
    if (rect.height) return rect;
    const node = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    return (node || fallback).getBoundingClientRect();
  }

  // Past the table's first or last cell: the line before or after it. A table that ends the note
  // gets an empty line after it, so there is always somewhere to type below.
  function leaveTable(table, back, caretX) {
    let next = back ? table.previousElementSibling : table.nextElementSibling;
    if (!next && !back) {
      _.history().commit();
      next = document.createElement('div');
      next.innerHTML = '<br>';
      table.after(next);
      E.changed();
    }
    if (!next) return;
    if (caretX !== null) caretToCell(next, caretX, back);
    else if (back) _.placeCaretAtEnd(next);
    else _.placeCaretAtStart(next);
    next.scrollIntoView({ block: 'nearest' });
  }

  // Paragraphs: blocks that hold no other blocks.
  const leafBlocks = (scope) => [...scope.querySelectorAll('*')].filter((el) =>
    _.BLOCK_RE.test(el.tagName) && !el.querySelector('h1, h2, h3, div, p, pre, li, blockquote, td'));

  // Ctrl+Up/Down in a table follow the column: the next paragraph in the cell, then the cell
  // below (or above), then the line after (or before) the table.
  function moveToParagraphInTable(td, step) {
    const r = _.rangeInEditor();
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
      const outside = leafBlocks(E.root()).filter((p) => !table.contains(p));
      target = step > 0
        ? outside.find((p) => table.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING)
        : outside.reverse().find((p) => table.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_PRECEDING);
      if (!target) {
        if (step > 0) leaveTable(table, false, null);
        return;
      }
    }
    _.placeCaretAtStart(target);
    target.scrollIntoView({ block: 'nearest' });
  }

  function moveToParagraph(step) {
    const r = _.rangeInEditor();
    if (!r) return;
    const td = _.closestIn(r.startContainer, 'td');
    if (td) { moveToParagraphInTable(td, step); return; }
    const paragraphs = leafBlocks(E.root());
    if (!paragraphs.length) return;
    const here = _.blockOf(r.startContainer);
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
    _.placeCaret(target, 0);
    target.scrollIntoView({ block: 'nearest' });
  }

  Object.assign(_, { tableOp, tableArrow, moveCell, updateTableTools, hideTableTools, moveToParagraph });
})(window.N);
