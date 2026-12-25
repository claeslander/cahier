// The smart table (plugins/productivity/smart.js, on in the test data): column types, totals, sorting, and
// that nothing drawn on it is saved.

const P = () => N.productivity;
const table = () => N.editor.root().querySelector('table.pr-smart');
const names = () => Array.from(table().rows).slice(1).map((tr) => tr.cells[0].textContent.trim());

async function openWith(html) {
  const n = Array.from(N.state.notes.values()).find((x) => x.title === 'First note');
  await N.app.selectNote(n.id, { force: true });
  await until(() => N.editor.noteId() === n.id, 'the note to open');
  N.editor.mount(N.app.currentNote(), `<h1>First note</h1>${html}<div><br></div>`);
  N.editor.root().focus();
}

const row = (cells) => '<tr>' + cells.map((c) => `<td>${c || '<br>'}</td>`).join('') + '</tr>';
const smart = (heads, rows) => '<table class="nt-table pr-smart"><tbody><tr>' +
  heads.map(([name, type]) => `<td${type ? ` class="pr-col-${type}"` : ''}>${name}</td>`).join('') + '</tr>' + rows.map(row).join('') + '</tbody></table>';

const press = (el, x, y) => el.dispatchEvent(new MouseEvent('mousedown', { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true }));
const pressCell = (td) => { const b = td.getBoundingClientRect(); return press(td, b.left + 18, b.top + b.height / 2); };

async function choose(label) {
  const item = await until(() => Array.from(document.querySelectorAll('.menu .menu-item')).find((m) => m.querySelector('.menu-label').textContent === label), `${label} in the menu`);
  item.click();
  await until(() => !document.querySelector('.menu'), 'the menu to close');
  await wait(0);  // a menu item runs just after its menu closed
}

test('/smart inserts a table whose empty cells take text, a status and a date', async () => {
  await openWith('<div>Above</div>');
  N.editor.internals.placeCaret(N.editor.root().lastElementChild, 0);
  P().insertSmartTable();
  eq(Array.from(table().rows[0].cells).map((td) => td.dataset.htype).join(), 'text,status,date');
  document.execCommand('insertText', false, 'Essay');
  eq(names()[0], 'Essay', 'the caret is not in the first cell');
  pressCell(table().rows[1].cells[1]);
  await choose('Busy');
  eq(table().rows[1].cells[1].textContent, 'Busy');
  eq(table().rows[1].cells[1].dataset.hhue, 'busy');
  pressCell(table().rows[1].cells[2]);
  const input = await until(() => document.querySelector('.palette-backdrop input'), 'the date picker');
  input.value = '2027-02-03';
  input.dispatchEvent(new Event('input'));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await until(() => table().rows[1].cells[2].querySelector('time'), 'the date');
  eq(table().rows[1].cells[2].querySelector('time').getAttribute('datetime'), '2027-02-03');
});

test('each type has its total, which leaves empty rows out', async () => {
  await openWith(smart([['Name'], ['Paid', 'check'], ['Status', 'status'], ['Price', 'number'], ['Read', 'progress']], [
    ['A', '\u2713', 'Done', '€ 12,50', '40%'], ['B', '', 'Waiting', '€ 7,50', '150'], ['', '', '', '', '']]));
  eq(Array.from(table().rows[0].cells).map((td) => td.dataset.hstat || ''), ['', '1 of 2', '1 of 2 done', '€ 20,00', 'avg 95%']);
  const [, , status, , read] = table().rows[2].cells;
  assert(/^own\d$/.test(status.dataset.hhue), 'an own status has no colour');
  eq(read.style.getPropertyValue('--hp'), '100%', 'the bar stops at 100%');
});

test('numbers are read the way people write them', () => {
  const value = (t) => { const n = P().parseNumber(t); return n && n.value; };
  eq(['12', '-3', '1.234,50', '1,234.50', '1.234', '1,234,567', '0.125', '2,5 km', '€ 10', '75%', 'none', ''].map(value),
    [12, -3, 1234.5, 1234.5, 1234, 1234567, 0.125, 2.5, 10, 75, null, null]);
});

test('a column\'s menu changes its type without touching the text, and sorts with empty cells last', async () => {
  await openWith(smart([['Name'], ['Pages']], [['b', '100'], ['a', '9'], ['', ''], ['c', '20']]));
  const head = table().rows[0].cells[1];
  const b = head.getBoundingClientRect();
  press(head, b.left + 16, b.top + 12);
  await choose('Number');
  eq(table().rows[0].cells[1].className, 'pr-col-number');
  eq(table().rows[0].cells[1].dataset.hstat, '129');
  eq(table().rows[1].cells[1].textContent, '100');
  P().sortSmart(table(), 1);
  eq(names(), ['a', 'c', 'b', '']);
  P().sortSmart(table(), 1, true);
  eq(names(), ['b', 'c', 'a', '']);
  N.editor.undo();
  eq(names(), ['a', 'c', 'b', ''], 'sorting is not one step of undo');
  const h = table().rows[0].cells[1];
  const c = h.getBoundingClientRect();
  press(h, c.right - 8, c.top + 12);
  assert(!document.querySelector('.menu'), 'a click on the name opened the menu');
});

test('boxes tick with a click or Space; "+" and Tab add a row, "+" at the right a column', async () => {
  await openWith(smart([['Name'], ['Paid', 'check']], [['A', '']]));
  pressCell(table().rows[1].cells[1]);
  eq(table().rows[1].cells[1].textContent, '\u2713');
  const key = (k) => N.editor.root().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  N.editor.internals.placeCaret(table().rows[1].cells[1], 0);
  key(' ');
  eq(table().rows[1].cells[1].dataset.hbox, 'empty');
  key('Tab');
  eq(table().rows.length, 3);
  let b = table().tBodies[0].getBoundingClientRect();
  const y = b.bottom + (table().dataset.hsum === '1' ? 38 : 18);
  eq(document.elementFromPoint(b.left + 20, y), table().tBodies[0], 'the button below is not the table');
  press(table().tBodies[0], b.left + 20, y);
  eq(table().rows.length, 4);
  b = table().tBodies[0].getBoundingClientRect();
  press(table().tBodies[0], b.right + 12, b.top + 10);
  eq(table().rows[0].cells.length, 3);
  eq(getSelection().toString(), 'New column');
});

test('an ordinary table becomes smart with its types guessed, and ordinary again with nothing left', async () => {
  const plain = '<table class="nt-table"><tbody>' + row(['Book', 'Read', 'State', 'Pages', 'Part']) + row(['A', 'x', 'Done', '120', '50%']) +
    row(['B', '', 'to do', '80', '10 %']) + '</tbody></table>';
  await openWith(plain);
  const body = () => N.editor.serialize().body;
  const before = body();
  P().makeSmart(N.editor.root().querySelector('table'));
  eq(Array.from(table().rows[0].cells).map((td) => td.dataset.htype).join(), 'text,check,status,number,progress');
  assert(!/data-h|--hp|style=/.test(body()), 'something drawn was saved: ' + body());
  const pasted = N.convert.sanitize(N.editor.root().innerHTML);
  assert(/pr-smart/.test(pasted) && /pr-col-status/.test(pasted) && !/data-h/.test(pasted), 'pasted: ' + pasted);
  P().makeOrdinary(table());
  eq(body(), before);
  assert(!/data-h/.test(N.editor.root().innerHTML), 'something drawn was left');
});

test('a smart table with many columns scrolls by itself, with its totals and "+" along', async () => {
  const heads = Array.from({ length: 24 }, (_, i) => ['Amount ' + i, 'number']);
  await openWith(smart(heads, [heads.map(() => '10')]));
  const scroller = document.getElementById('editor-scroll');
  eq(scroller.scrollWidth, scroller.clientWidth, 'the note scrolls sideways');
  assert(table().scrollWidth > table().clientWidth + 200, 'the table does not scroll');
  eq(table().scrollHeight, table().clientHeight, 'something under the table is cut off');
  table().scrollLeft = 1e6;
  const body = table().tBodies[0];
  const b = body.getBoundingClientRect();
  eq(document.elementFromPoint(b.right + 12, b.top + 10), body, 'the button at the right is out of reach');
  press(body, b.right + 12, b.top + 10);
  eq(table().rows[0].cells.length, 25);
  const cell = table().rows[0].cells[24].getBoundingClientRect();
  assert(cell.right <= table().getBoundingClientRect().right + 1, 'the new column is out of sight');
  const at = table().scrollLeft;
  assert(at > 200, 'the table jumped back');
  N.editor.undo();
  assert(table().scrollLeft > 200, 'undo scrolled the table back');
});
