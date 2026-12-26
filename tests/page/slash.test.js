// The slash menu: "/" at the start of a line, or before a word, offers commands that change the whole line.

async function startWith(html) {
  const n = Array.from(N.state.notes.values()).find((x) => x.title === 'First note');
  await N.app.selectNote(n.id, { force: true });
  await until(() => N.editor.noteId() === n.id, 'the note to open');
  N.editor.mount(N.app.currentNote(), '<h1>First note</h1>' + html);
  const ed = N.editor.root();
  ed.focus();
  return ed;
}

// Typed text, one character at a time, as WebKit reports typing (an input event per character).
const type = (text) => { for (const ch of text) document.execCommand('insertText', false, ch); };

async function pressEnter() {
  const handled = new Promise((resolve) => document.addEventListener('keydown', () => setTimeout(resolve), { capture: true, once: true }));
  await N.call('testKey', 'Return', false);
  await handled;
}

test('"/title" typed before a word makes its line a title', async () => {
  const ed = await startWith('<div>Groceries for the week</div>');
  const r = document.createRange();
  r.setStart(ed.querySelector('div').firstChild, 0);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
  type('/');
  const menu = await until(() => document.querySelector('.slash-menu:not([hidden])'), 'the slash menu');
  type('title');
  await until(() => menu.querySelector('.menu-item.active .menu-label').textContent === 'Title', 'Title to be first');
  await pressEnter();
  eq(ed.innerHTML, '<h1>First note</h1><h1>Groceries for the week</h1>');
  assert(!document.querySelector('.slash-menu'), 'the menu stayed open');
});

test('"/heading" in the middle of a line, after a space, makes the line a heading', async () => {
  const ed = await startWith('<div>Shopping list</div>');
  const r = document.createRange();
  r.setStart(ed.querySelector('div').firstChild, 'Shopping '.length);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
  type('/heading');
  await until(() => document.querySelector('.slash-menu:not([hidden])'), 'the slash menu');
  await pressEnter();
  eq(ed.innerHTML, '<h1>First note</h1><h2>Shopping list</h2>');
});

test('"/body" on an empty heading makes a plain line: what is typed there is not bold or large', async () => {
  for (const tag of ['h1', 'h2', 'h3']) {
    const ed = await startWith(`<${tag}><br></${tag}>`);
    const r = document.createRange();
    r.setStart(ed.lastChild, 0);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    type('/body');
    // The menu as it is for "/body": not still the one of a moment ago, with Title first.
    await until(() => { const a = document.querySelector('.slash-menu:not([hidden]) .menu-item.active'); return a && /Body/.test(a.textContent); }, 'Body in the slash menu');
    await pressEnter();
    type('plain');
    eq(ed.innerHTML, '<h1>First note</h1><div>plain</div>', tag);
  }
});

test('a plugin\'s slash commands are only there while the plugin is on', async () => {
  const id = 'org.cahier.example.callouts';
  const its = () => N.slash.all().filter((c) => c.source === id).length;
  assert(its(), 'none while it is on');
  await N.plugins.setEnabled(id, false);
  eq(its(), 0, 'left while it is off');
  await N.plugins.setEnabled(id, true);
  assert(its(), 'not back');
});

test('slash commands are on from the start', async () => {
  eq(N.state.settings.slashCommands, undefined, 'set by the test data');
  N.app.openSettings();
  const box = await until(() => document.querySelector('.settings-sheet input[name="slashCommands"]'), 'the setting');
  assert(box.checked, 'off in Settings');
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await until(() => !N.ui.overlayOpen(), 'the settings to close');
});

test('Enter in the same moment as the last letter runs the command that was typed', async () => {
  const kinds = { title: 'H1', heading: 'H2', subheading: 'H3', monostyled: 'PRE', quote: 'BLOCKQUOTE', bulleted: 'UL', numbered: 'OL', checklist: 'UL', dashed: 'UL' };
  const wrong = [];
  for (const [word, tag] of Object.entries(kinds)) {
    const ed = await startWith('<div><br></div>');
    N.editor.internals.placeCaret(ed.lastChild, 0);
    type(`/${word}`);  // no wait: the menu still shows what it did after "/"
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    if (ed.lastChild.tagName !== tag || ed.textContent.includes('/')) wrong.push(`/${word}: ${ed.innerHTML}`);
    N.editor.closeSlash();
  }
  eq(wrong, []);
});
