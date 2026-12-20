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

test('templates: starters are made once, and a new note fills in the date', async () => {
  const done = P().newFromTemplate();
  await pickInPalette('meeting');
  await done;
  const n = N.app.currentNote();
  assert(n && N.editor.root().textContent.includes(new Date().getFullYear()), N.editor.root().textContent);
  assert(!N.editor.root().textContent.includes('{{'), 'a variable was left');
  const folder = N.state.folders.find((f) => f.name === 'Templates');
  eq(Array.from(N.state.notes.values()).filter((x) => x.folderId === folder.id && !x.deletedAt).length, 3);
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
