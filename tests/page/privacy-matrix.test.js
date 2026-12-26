// Nothing of a locked note can be read by someone who shouldn't. Each edit on each kind of line leaves the note
// readable while you work in it, and hides all of it once the window is left; so does everything opened on top.
// Its text is in no list, search or other note, and gone from the page when locked notes close. After the app
// quits, run.py looks for the same word in every file it wrote and in what it printed. (See matrix.js.)

const SECRET = 'GEHEIMWOORD';  // the same in run.py; only ever in a locked note
const E = N.editor;
const blurred = () => document.body.classList.contains('privacy-blur');
const nextFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const TOP = '<h1>First note</h1><div>gap</div>';  // the first line is the note's title, which stays in the list
const click = () => { E.root().dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); E.root().focus(); };

// Where the secret can be read: text, fields and labels that show, without a blur on them or around them.
function exposed() {
  const found = [];
  const hidden = (el) => {
    if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') return true;
    for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).filter.includes('blur')) return true;
    return false;
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) if (walker.currentNode.nodeValue.includes(SECRET) && !/^(SCRIPT|STYLE)$/.test(walker.currentNode.parentElement.tagName)) found.push(walker.currentNode.parentElement);
  for (const el of N.$$('input, textarea', document.body)) if (el.value.includes(SECRET)) found.push(el);
  for (const el of N.$$('[title], [aria-label], [placeholder], [alt]', document.body)) {
    if (!E.root()?.contains(el) && ['title', 'aria-label', 'placeholder', 'alt'].some((a) => (el.getAttribute(a) || '').includes(SECRET))) found.push(el);
  }
  const places = found.filter((el) => !hidden(el)).map((el) => `${el.tagName}.${el.className}`);
  return document.title.includes(SECRET) ? [...places, 'the window title'] : places;
}

// Leaves the window and comes back; says what goes wrong with that.
function leaveAndReturn() {
  const wrong = [];
  if (blurred()) wrong.push('blurred while you work in it');
  N.onWindowActive(false);
  if (!blurred()) wrong.push('readable after leaving the window');
  if (exposed().length) wrong.push(`to be read after leaving the window: ${exposed()}`);
  N.onWindowActive(true);
  if (!blurred() || exposed().length) wrong.push('readable on coming back, before a click');
  click();
  if (blurred()) wrong.push('still blurred after a click');
  return wrong.join('; ');
}

const id = () => Array.from(N.state.notes.values()).find((n) => n.title === 'First note').id;
async function unlock() {
  document.getElementById('unlock-input').value = 'secret words';
  document.getElementById('unlock-form').requestSubmit();
  await until(() => N.state.lock.unlocked && E.isMounted() && !E.isReadOnly(), 'the locked notes to open');
}

test('locking a note takes its text and its earlier versions out of the lists', async () => {
  await N.app.selectNote(id(), { force: true });
  E.mount(N.app.currentNote(), `${TOP}<div>${SECRET}</div>`);
  E.focus();
  E.changed();
  await E.flush();
  await N.call('snapshotNote', id(), 'edit');
  assert(exposed().length, 'the check itself does not see the text of an open note');
  const locking = N.app.lockNote(id());
  const sheet = await until(() => document.querySelector('#overlay-root .sheet'), 'the password dialog');
  for (const name of ['pw', 'verify']) sheet.querySelector(`input[name="${name}"]`).value = 'secret words';
  sheet.querySelector('.push-btn.primary').click();
  await locking;
  assert(N.state.notes.get(id()).locked, 'not locked');
  assert(!JSON.stringify(Array.from(N.state.notes.values())).includes(SECRET), 'its text is in the list of notes');
});

const EDITS = { ...M.KEYS };
for (const style of Object.keys(M.STYLES)) EDITS[style] = () => E.setStyle(style);
for (const list of M.LISTS) EDITS[list] = () => E.toggleList(list);
for (const kind of M.INLINE) EDITS[kind] = () => E.toggleInline(kind);
Object.assign(EDITS, { quote: () => E.toggleQuote(), indent: () => E.indent(), outdent: () => E.outdent(), colour: () => E.setColor('#ff0000'),
  undo: () => { M.KEYS.Q(); E.undo(); }, 'a table': () => E.insertTable(2, 2),
  'pasted text': () => M.paste('', `${SECRET} more`), 'pasted lines': () => M.paste(`<p>${SECRET}</p><ul><li>more</li></ul>`), 'pasted table': () => M.paste(`<table><tr><td>${SECRET}</td></tr></table>`) });
for (const op of ['rowBelow', 'colRight', 'deleteRow', 'deleteCol']) {
  EDITS[op] = () => { const td = E.internals.closestIn(getSelection().anchorNode, 'td'); if (td) E.internals.tableOp(op, td); };
}

M.matrix('every edit on every kind of line of a locked note: readable in it, hidden when the window is left', async (report) => {
  for (const name of Object.keys(M.LINES)) {
    for (const [edit, run] of Object.entries(EDITS)) {
      const line = M.line(name, `${SECRET} <b>two</b>`, TOP);
      click();
      M.caret(line, edit === 'cut' ? 0 : 3);
      if (/^(cut|bold|italic|colour)$/.test(edit)) M.select(line, 1, line, 5);
      run();
      await report(`${edit}, ${name}`, leaveAndReturn());
    }
  }
});

const mounted = () => {
  E.mount(N.app.currentNote(), `${TOP}<div>${SECRET} <a href="https://example.org">${SECRET}</a></div><div>${M.PICTURE}</div>${M.CELL.replace('>a<', `>${SECRET}<`)}<div><br></div>`);
  click();
};

M.matrix('whatever is open on top of a locked note, leaving the window hides its text', async (report) => {
  const commands = N.slash.all().filter((c) => !c.inline && !['image', 'file'].includes(c.id));
  const sandboxed = commands.filter((c) => c.source === 'org.cahier.example.callouts').map((c) => `/${c.id}`);
  const open = Object.fromEntries(commands.map((c) => [`/${c.id}`, () => c.run()]));
  open['the command palette'] = () => N.commands.run('app.palette');
  open['a question'] = () => { N.ui.confirm('Sure?', SECRET); };
  open['the slash menu'] = () => { E.internals.placeCaret(E.root().lastChild, 0); document.execCommand('insertText', false, '/'); };
  open['the table bar'] = () => E.internals.placeCaret(E.root().querySelector('td').firstChild, 2);
  open['a chosen picture'] = () => E.root().querySelector('img').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  open['selected text'] = () => { const r = document.createRange(); r.selectNodeContents(E.root()); getSelection().removeAllRanges(); getSelection().addRange(r); };
  for (const [name, run] of Object.entries(open)) {
    mounted();
    E.internals.placeCaret(E.root().lastChild, 0);
    run();
    if (sandboxed.includes(name)) await until(() => N.ui.overlayOpen(), 'the dialog of the plugin');  // it takes a moment
    await nextFrames();
    for (const field of N.$$('#overlay-root input:not([type="date"]):not([type="checkbox"]), #overlay-root textarea')) field.value = SECRET;  // as typed or taken from the note
    N.onWindowActive(false);
    const left = exposed();
    const veiled = blurred();
    N.onWindowActive(true);
    const back = N.ui.overlayOpen() ? [] : exposed();
    await report(name, [veiled ? '' : 'the note is readable', left.length ? `to be read: ${left}` : '', back.length ? `readable on coming back: ${back}` : ''].filter(Boolean).join('; '));
    E.closeSlash();
    for (let i = 0; i < 3 && N.ui.overlayOpen(); i++) {
      (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await nextFrames();
    }
    N.$$('#overlay-root > *').forEach((el) => el.remove());
    await nextFrames();
  }
});

test('leaving a locked note for the list or the sidebar hides it, and another note shows nothing of it', async () => {
  for (const place of ['note-list', 'sidebar-scroll']) {
    mounted();
    const el = document.getElementById(place);
    el.tabIndex = 0;
    el.focus();
    await nextFrames();
    assert(blurred(), `readable from ${place}`);
    eq(exposed(), [], place);
  }
  mounted();
  E.changed();
  await E.flush();
  const other = Array.from(N.state.notes.values()).find((n) => n.title === 'Table note');
  await N.app.selectNote(other.id, { force: true });
  eq(exposed(), [], 'in another note');
  E.focus();
  for (let i = 0; i < 5; i++) E.undo();
  assert(!E.root().innerHTML.includes(SECRET), 'undo in another note brings its text back');
  await N.app.selectNote(id(), { force: true });
});

test('without its title a locked note keeps the old one: the next line does not become it', async () => {
  for (const html of [`<h1><br></h1><div>${SECRET}</div>`, `<div>${SECRET}</div>`, `<ul><li>${SECRET}</li></ul>`, `<h2>${SECRET}</h2><h1>x</h1>`, `<div><br></div><div>${SECRET}</div>`]) {
    E.mount(N.app.currentNote(), html);
    E.focus();
    E.changed();
    await E.flush();
    eq(N.state.notes.get(E.noteId()).title, 'First note', html.replace(SECRET, '...'));
  }
});

test('a locked note is found by no search, and its text is in no list', async () => {
  mounted();
  E.changed();
  await E.flush();
  assert(!JSON.stringify(await N.call('search', SECRET)).includes(String(SECRET)), 'search shows its text');
  eq((await N.call('search', SECRET)).length || 0, 0, 'search finds it');
  assert(!JSON.stringify(Array.from(N.state.notes.values())).includes(SECRET), 'the list of notes has its text');
  assert(!document.getElementById('note-list').innerHTML.includes(SECRET), 'the note list shows its text');
});

test('a plugin that may read notes gets nothing of an open locked note', async () => {
  mounted();
  const r = document.createRange();
  r.selectNodeContents(E.root());
  getSelection().removeAllRanges();
  getSelection().addRange(r);
  const got = await N.plugins.invoke('org.cahier.test.reader', 'command', 'read', {});
  assert(got.list.length > 0, `it can read nothing at all: ${JSON.stringify(got).slice(0, 200)}`);
  assert(!JSON.stringify(got).includes(SECRET), 'it got the text');
  assert(!got.list.some((n) => n.id === id()), 'it sees the note in the list');
  eq([got['open note'], got.search], [null, []]);
  for (const name of ['text', 'selection', `note ${id()}`]) assert(String(got[name]).startsWith('refused'), `${name}: not refused`);
});

test('closing locked notes leaves nothing of their text in the page', async () => {
  mounted();
  E.changed();
  await E.flush();
  N.ui.toast('closing');
  await N.app.closeLockedNotes();
  await nextFrames();
  const page = Array.from(document.body.children).filter((el) => el.tagName !== 'SCRIPT').map((el) => el.outerHTML).join('');
  assert(!page.includes(SECRET), 'its text is still in the page');
  assert(!JSON.stringify([{ ...localStorage }, { ...sessionStorage }]).includes(SECRET), 'its text is stored by the page');
  let answer;
  try { answer = JSON.stringify(await N.call('getNote', id())); } catch (err) { answer = String(err); }
  assert(!answer.includes(SECRET), 'the app still gives its text');
  await unlock();
  assert(E.root().textContent.includes(SECRET), 'its text did not come back');
  await N.app.closeLockedNotes();
});
