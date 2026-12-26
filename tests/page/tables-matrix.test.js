// Tables of every shape: rows and columns in and out at each cell, moving through the cells, and a table or a
// divider or a plugin's block put in on every kind of line (see matrix.js).

const E = N.editor;
const T = E.internals.tableOp;
const cells = (rows, cols) => `<table class="nt-table"><tbody>${Array.from({ length: rows }, (_, r) =>
  `<tr>${Array.from({ length: cols }, (_c, c) => `<td>${(r + c) % 3 ? `r${r}c${c}` : '<br>'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const SHAPES = [[1, 1], [1, 3], [3, 1], [2, 2], [4, 3]];
const AROUND = { alone: ['', ''], 'between lines': ['<div>above</div>', '<div>below</div>'], 'between tables': [cells(1, 1), cells(2, 1)], 'in a quote': ['<blockquote>q</blockquote>', '<ul><li>l</li></ul>'] };
const size = (t) => [t.rows.length, ...new Set(Array.from(t.rows, (r) => r.cells.length))];

function openTable(rows, cols, [before, after], r, c) {
  const ed = M.open(`${before}${cells(rows, cols).replace('nt-table', 'nt-table it')}${after}`);
  const table = ed.querySelector('.it');
  table.classList.remove('it');
  E.internals.history().stack[0].html = ed.innerHTML;
  E.internals.placeCaret(table.rows[r].cells[c], 0);
  return table;
}

const OPS = { rowAbove: [1, 0], rowBelow: [1, 0], colLeft: [0, 1], colRight: [0, 1], deleteRow: [-1, 0], deleteCol: [0, -1], deleteTable: null };
for (const [op, change] of Object.entries(OPS)) {
  M.matrix(`${op} at every cell of every table`, async (report) => {
    for (const [rows, cols] of SHAPES) {
      for (const [where, around] of Object.entries(AROUND)) {
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const table = openTable(rows, cols, around, r, c);
            const want = change && [rows + change[0], cols + change[1]];
            await report(`${rows}x${cols}, ${where}, at ${r},${c}`, M.edit(() => T(op, table.rows[r].cells[c]), () => ({
              also: () => (!want || want.includes(0) ? (table.isConnected ? 'the table is still there' : '')
                : String(size(table)) === String(want) ? '' : `it is ${size(table)}, not ${want}`),
            })));
          }
        }
      }
    }
  });
}

M.matrix('Tab and Shift+Tab go through every cell', async (report) => {
  for (const [rows, cols] of SHAPES) {
    for (const [where, around] of Object.entries(AROUND)) {
      const table = openTable(rows, cols, around, 0, 0);
      const all = () => N.$$('td', table);
      const here = () => all().indexOf(E.internals.closestIn(getSelection().anchorNode, 'td'));
      const went = [];
      for (let i = 1; i < rows * cols; i++) { M.press('Tab'); went.push(here()); }
      for (let i = rows * cols - 2; i >= 0; i--) { M.press('Tab', { shiftKey: true }); went.push(here()); }
      const want = [...Array.from({ length: rows * cols - 1 }, (_, i) => i + 1), ...Array.from({ length: rows * cols - 1 }, (_, i) => rows * cols - 2 - i)];
      await report(`${rows}x${cols}, ${where}`, String(went) === String(want) ? '' : `it went ${went}, not ${want}`);
    }
  }
});

const letters = (s) => [...s.replace(/\s/g, '')].sort().join('');
const PUT = {
  'a table': () => E.insertTable(2, 2),
  'a block': () => E.insertBlock(N.el('<div class="pr-callout">Q</div>')),
  'text as HTML': () => E.insertHtml('<b>Q</b> x'),
  text: () => E.insertText('Q x'),
};
for (const [what, put] of Object.entries(PUT)) {
  M.matrix(`putting in ${what} on every kind of line`, async (report) => {
    for (const name of Object.keys(M.LINES)) {
      for (const text of Object.keys(M.TEXTS)) {
        const length = M.length(M.TEXTS[text]);
        for (const at of new Set([0, Math.min(1, length), length])) {
          M.caret(M.line(name, M.TEXTS[text]), at);
          await report(`${name}, ${text}, at ${at}`, M.edit(put, (was) => ({
            also: () => (letters(M.text().replace(/Q( x)?/, '')) === letters(was.text) ? '' : `the text is "${M.text()}"`),
          })));
        }
      }
    }
  });
}

M.matrix('deleting, cutting or typing over the text of cells keeps the table', async (report) => {
  const EDITS = { Backspace: '', Delete: '', cut: '', Q: 'Q' };
  for (const [rows, cols] of SHAPES) {
    for (const [edit, typed] of Object.entries(EDITS)) {
      for (let from = 0; from < rows * cols; from++) {
        for (let to = from; to < rows * cols; to++) {
          const table = openTable(rows, cols, AROUND['between lines'], 0, 0);
          for (const td of N.$$('td', table)) td.innerHTML = 'one <b>two</b>';
          E.internals.history().stack[0].html = E.root().innerHTML;
          const all = N.$$('td', table);
          M.select(all[from], 0, all[to], 7);
          const wrong = M.edit(M.KEYS[edit], ({ text, at }) => ({ text: text.slice(0, at[0]) + typed + text.slice(at[1]), also: () => {
            const now = E.root().querySelector('table');
            return now && String(size(now)) === String([rows, cols]) ? '' : 'the table changed shape';
          } }));
          await report(`${edit}, ${rows}x${cols}, cells ${from}-${to}`, wrong);
        }
      }
    }
  }
});
