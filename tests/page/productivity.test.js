// Productivity (plugins/productivity, on in the test data): /due dates, toggles and
// callouts, the Tasks view, templates and today's note.

const noteNamed = (title) => Array.from(N.state.notes.values()).find((x) => x.title === title);
const P = () => N.productivity;

async function openWith(title, html) {
  const n = noteNamed(title);
  await N.app.selectNote(n.id, { force: true });
  await until(() => N.editor.noteId() === n.id, 'the note to open');
  N.editor.mount(N.app.currentNote(), `<h1>${title}</h1>` + html);
  const ed = N.editor.root();
  ed.focus();
  const r = document.createRange();
  r.selectNodeContents(ed.lastChild.lastChild || ed.lastChild);
  r.collapse(false);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
  return ed;
}

const type = (text) => { for (const ch of text) document.execCommand('insertText', false, ch); };
const key = (k) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

async function pickInPalette(text) {
  const input = await until(() => document.querySelector('.palette-backdrop input'), 'the picker');
  input.value = text;
  input.dispatchEvent(new Event('input'));
  key('Enter');
  await until(() => !document.querySelector('.palette-backdrop'), 'the picker to close');
}

test('dates are understood the way people type them', () => {
  const t = P().today();
  const iso = (q) => P().parseDates(q).map((x) => P().iso(x.date));
  eq(iso('tom')[0], P().iso(P().addDays(t, 1)));
  eq(iso('in 3 days')[0], P().iso(P().addDays(t, 3)));
  eq(iso('2027-02-03'), ['2027-02-03']);
  assert(iso('10 dec')[0].endsWith('-12-10'), iso('10 dec'));
  assert(iso('dec 10')[0].endsWith('-12-10'), iso('dec 10'));
  eq(iso('fri').length, 1);
  eq(iso('nonsense'), []);
});

test('/due in a to-do gives it a date; @ is only text', async () => {
  const ed = await openWith('First note', '<ul class="checklist"><li>Pay rent </li></ul>');
  type('/due');
  const item = await until(() => Array.from(document.querySelectorAll('.slash-menu .menu-item.active'))
    .find((x) => x.textContent === 'Due Date'), 'Due Date to be first');
  item.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  await pickInPalette('tomorrow');
  const time = await until(() => ed.querySelector('time.nt-date'), 'a date');
  eq(time.getAttribute('datetime'), P().iso(P().addDays(P().today(), 1)));
  type(' @ me@example.org');
  assert(!document.querySelector('.palette-backdrop'), '@ opened a menu');
  assert(ed.textContent.includes('me@example.org'), ed.textContent);
});

test('an overdue date is marked, and the mark is never saved', async () => {
  const ed = await openWith('First note', `<ul class="checklist"><li>Late ${N.convert.dateHtml('2020-01-01', 'Wed 1 Jan 2020')}</li></ul>`);
  N.editor.extend({});  // draws the marks again, as on opening a note
  assert(ed.querySelector('time.overdue'), 'not marked');
  assert(!N.editor.serialize().body.includes('overdue'), 'the mark was saved');
});

test('the Tasks view lists open to-dos by date, and ticking one ticks it in its note', async () => {
  const soon = P().iso(P().addDays(P().today(), 1));
  const meta = await N.app.createNote({ title: 'Chores',
    body: `<h1>Chores</h1><ul class="checklist"><li data-checked="true">Old</li><li>Bins ${N.convert.dateHtml(soon, 'soon')}</li><li>Someday</li></ul>` });
  await N.app.openNote(noteNamed('Table note').id);
  await P().openTasks();
  const view = P().tasksView();
  await until(() => view.tasks.length >= 2, 'the to-dos');
  const bins = view.tasks.find((t) => t.text.startsWith('Bins'));
  eq([bins.noteId, bins.due, bins.index], [meta.id, soon, 1]);
  assert(!view.tasks.some((t) => t.text === 'Old'), 'a ticked to-do is listed');
  assert(document.querySelector('.pr-group-tomorrow'), 'no Tomorrow group');
  const box = document.querySelector(`.pr-task[data-i="${view.tasks.indexOf(bins)}"] input`);
  box.checked = true;
  box.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => !P().tasksView().tasks.some((t) => t.text.startsWith('Bins')), 'the to-do to go');
  const { body } = await N.call('getNote', meta.id);
  assert(/<li data-checked="true">Bins/.test(body), body);
  key('Escape');
  assert(!P().tasksView(), 'still open');
});

test('toggles fold the lines under them; callouts and dividers go between lines', async () => {
  const ed = await openWith('First note', '<div><br></div>');
  P().insertToggle();
  const toggle = ed.querySelector('.pr-toggle');
  assert(toggle, 'no toggle');
  const head = toggle.querySelector('.pr-toggle-head');
  const box = head.getBoundingClientRect();
  head.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: box.left + 8, clientY: box.top + 5 }));
  assert(toggle.classList.contains('pr-closed'), 'not folded');
  eq(getComputedStyle(toggle.lastElementChild).display, 'none');
  P().insertCallout();
  P().insertDivider();
  assert(ed.querySelector('.pr-callout') && ed.querySelector('.pr-divider'), 'no callout or divider');
  const kept = N.convert.sanitize(ed.innerHTML);
  for (const cls of ['pr-toggle', 'pr-closed', 'pr-callout', 'pr-divider']) assert(kept.includes(cls), `${cls} lost when pasted`);
});

test('a template makes only the new note: no Templates folder, no template notes', async () => {
  const before = N.state.notes.size;
  const done = P().newFromTemplate();
  await pickInPalette('habit');
  await done;
  eq(N.state.notes.size, before + 1);
  assert(!N.state.folders.some((f) => f.name === 'Templates'), 'a Templates folder was made');
  const ed = N.editor.root();
  const rows = ed.querySelectorAll('table.pr-habits tr');
  eq(rows.length, 8);
  eq(Array.from(rows[0].children).map((td) => td.textContent).join(' '), 'Day Sport Read Sleep Notes');
  eq(rows[1].cells[4].dataset.hbox, undefined, 'the notes column has no boxes');
  eq(rows[1].querySelector('time').getAttribute('datetime'), P().iso(P().today()));
  eq(rows[1].dataset.hday, 'today');
  eq(rows[1].cells[1].dataset.hbox, 'empty');
});

test('a note saved as a template comes first, with its variables filled in, and makes the next note', async () => {
  const n = await N.app.createNote({ body: '<h1>Standup {{date}}</h1><div>Yesterday, today</div>' });
  await P().saveAsTemplate(n.id);
  await until(() => P().templates().length === 2, 'the saved template');
  const [mine, builtIn] = P().templates();
  assert(/^Standup \d/.test(mine.name) && mine.detail === 'Yours', JSON.stringify(mine));
  eq(builtIn.name, 'Habit Tracker');
  const done = P().newFromTemplate();
  await pickInPalette('standup');
  await done;
  assert(N.editor.root().textContent.includes('Yesterday, today'), N.editor.root().textContent);
  assert(!N.editor.root().textContent.includes('{{'), 'a variable was left');
});

test('today\'s note is made once, in Daily Notes', async () => {
  await P().openToday();
  const first = N.app.currentNote();
  await P().openToday();

  eq(N.app.currentNote().id, first.id);
  eq(N.state.folders.find((f) => f.id === first.folderId).name, 'Daily Notes');
  eq(first.title, new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()).replace(',', ''));
});

test('its items are in the \u22ef menu: all of its page code ran', () => {
  const labels = N.menus.build('more', []).filter((i) => i.label).map((i) => i.label);
  for (const label of ['Today\'s Note', 'New Note from Template\u2026', 'Tasks']) assert(labels.includes(label), `${label} is missing: ${labels}`);
});

// --------------------------------------------------------------- habits

const mouse = (target, x, y, shift = false) => target.dispatchEvent(new MouseEvent('mousedown', { clientX: x, clientY: y, button: 0, shiftKey: shift, bubbles: true, cancelable: true }));
const clickCell = (td, shift) => { const b = td.getBoundingClientRect(); mouse(td, b.left + 20, b.top + b.height / 2, shift); };
const ago = (n) => P().dateHtml(P().addDays(P().today(), -n));

async function habits(rows) {
  const ed = await openWith('First note', '<table class="nt-table pr-habits"><tbody><tr><td>Day</td><td>Run</td><td>Read</td></tr>' +
    rows.map(([n, a, b]) => `<tr><td>${ago(n)}</td><td>${a || '<br>'}</td><td>${b || '<br>'}</td></tr>`).join('') + '</tbody></table><div><br></div>');
  return ed.querySelector('table.pr-habits');
}

test('habits: a click ticks a box, Shift+click marks a rest day, undo takes it back, and nothing drawn is saved', async () => {
  const table = await habits([[1], [0]]);
  const box = table.rows[2].cells[1];
  clickCell(box);
  eq(box.textContent, '\u2713');
  eq(box.dataset.hbox, 'done');
  clickCell(box);
  eq(box.dataset.hbox, 'empty');
  clickCell(box, true);
  eq(box.textContent, '\u2013');
  eq(box.dataset.hbox, 'rest');
  N.editor.undo();
  eq(N.editor.root().querySelector('table.pr-habits').rows[2].cells[1].dataset.hbox, 'empty', 'undone');
  clickCell(N.editor.root().querySelector('table.pr-habits').rows[2].cells[1]);
  const text = N.editor.serialize().body;
  assert(text.includes('\u2713') && text.includes('pr-habits'), text);
  assert(!/data-h|--hp/.test(text), 'a drawn mark was saved: ' + text);
  assert(N.convert.sanitize(N.editor.root().innerHTML).includes('pr-habits'), 'a pasted tracker is an ordinary table');
});

test('habits: under each habit is how often and the streak; rest days keep it, today still open does too', async () => {
  const table = await habits([[4], [3, '\u2713'], [2, '\u2013', 'x'], [1, '\u2713', '5 pages'], [0, '', '']]);
  // Run: 3 ago and 1 ago done, 2 ago a rest day, today open.
  eq(table.rows[0].cells[1].dataset.hstat, '2\n\ud83d\udd25 2');
  eq(table.rows[0].cells[2].dataset.hstat, '2\n\ud83d\udd25 2');
  eq(table.rows[4].cells[2].dataset.hbox, undefined, '"5 pages" is text, not a box');
  eq(table.rows[5].dataset.hday, 'today');
});

test('habits: "+" below adds the next day, or the days up to today; "+" at the right adds a habit', async () => {
  let table = await habits([[4]]);
  eq(table.tBodies[0].dataset.hnext, '+ 4 days, up to today');
  const b = table.tBodies[0].getBoundingClientRect();
  eq(document.elementFromPoint(b.left + 20, b.bottom + 18), table.tBodies[0], 'the button below is not the table');
  mouse(table.tBodies[0], b.left + 20, b.bottom + 18);
  eq(table.rows.length, 6);
  eq(table.rows[5].querySelector('time').getAttribute('datetime'), P().iso(P().today()));
  eq(table.tBodies[0].dataset.hnext, '+ ' + P().dateLabel(P().addDays(P().today(), 1)));
  N.editor.undo();
  eq(N.editor.root().querySelector('table.pr-habits').rows.length, 2, 'undone');
  table = N.editor.root().querySelector('table.pr-habits');
  const c = table.tBodies[0].getBoundingClientRect();
  eq(document.elementFromPoint(c.right + 12, c.top + 10), table.tBodies[0], 'the button at the right is not the table');
  mouse(table.tBodies[0], c.right + 12, c.top + 10);
  eq(table.rows[0].cells.length, 4);
  eq(getSelection().toString(), 'New habit');
  eq(table.rows[1].cells[3].dataset.hbox, 'empty');
});

test('habits: Space ticks the box the caret is in, Tab in the last cell adds a day, /habits inserts one', async () => {
  const table = await habits([[0]]);
  const key = (k, shift = false) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true }));
  N.editor.internals.placeCaret(table.rows[1].cells[1], 0);
  key(' ');
  eq(table.rows[1].cells[1].textContent, '\u2713');
  N.editor.internals.placeCaret(table.rows[1].cells[2], 0);
  key('Tab');
  eq(table.rows.length, 3);
  eq(table.rows[2].querySelector('time').getAttribute('datetime'), P().iso(P().addDays(P().today(), 1)));
  N.editor.internals.placeCaret(N.editor.root().lastElementChild, 0);
  P().insertHabits();
  eq(N.editor.root().querySelectorAll('table.pr-habits').length, 2);
});

test('habits: progress after the last habit leaves rest days and notes out, and a click on it ticks nothing', async () => {
  const ed = await openWith('First note', '<table class="nt-table pr-habits"><tbody><tr><td>Day</td><td>Run</td><td>Read</td><td>Notes</td></tr>' +
    `<tr><td>${ago(1)}</td><td>\u2713</td><td>\u2013</td><td>Great day</td></tr><tr><td>${ago(0)}</td><td>\u2713</td><td><br></td><td><br></td></tr>` +
    `<tr><td>${ago(-1)}</td><td><br></td><td><br></td><td><br></td></tr></tbody></table><div><br></div>`);
  const table = ed.querySelector('table.pr-habits');
  eq(Array.from(table.rows).slice(1).map((tr) => tr.cells[2].dataset.hprog).join(), '100%,50%,');
  eq(table.rows[0].cells[3].dataset.hstat, undefined, 'notes are not counted');
  const cell = table.rows[2].cells[2];
  const b = cell.getBoundingClientRect();
  mouse(cell, b.right - 20, b.top + b.height / 2);
  eq(cell.dataset.hbox, 'empty');
  clickCell(table.rows[2].cells[3]);
  eq(table.rows[2].cells[3].textContent, '', 'a click in the notes ticked something');
  P().addHabit(table);
  eq(Array.from(table.rows[0].cells).map((td) => td.textContent).join(), 'Day,Run,Read,New habit,Notes');
  eq(table.rows[2].cells[2].dataset.hprog, undefined, 'the progress moved along');
  eq(table.rows[2].cells[3].dataset.hprog, '33%');
  assert(!/data-h|--hp|style=/.test(N.editor.serialize().body), 'something drawn was saved');
});
