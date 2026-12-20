// Linked Notes (plugins/linked-notes, on in the test data): the core's /link, the notes that link to a note,
// the graph, and [[Title]] text turned into links. The links themselves are the core's (note:<id>).

const noteNamed = (title) => Array.from(N.state.notes.values()).find((x) => x.title === title);

async function openWith(title, html) {
  const n = noteNamed(title);
  await N.app.selectNote(n.id, { force: true });
  await until(() => N.editor.noteId() === n.id, 'the note to open');
  N.editor.mount(N.app.currentNote(), `<h1>${title}</h1>` + html);
  const ed = N.editor.root();
  ed.focus();
  const r = document.createRange();
  r.selectNodeContents(ed.lastChild);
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

test('/link links to a note picked by title, and the link opens it; [[ is only text', async () => {
  const ed = await openWith('First note', '<div>See <br></div>');
  type('[[ ');
  assert(!document.querySelector('.palette-backdrop'), '[[ opened the picker');
  type('/link');
  const item = await until(() => Array.from(document.querySelectorAll('.slash-menu .menu-item.active'))
    .find((x) => x.textContent === 'Link to Note'), 'Link to Note to be first');
  item.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  await pickInPalette('table');
  const a = await until(() => ed.querySelector('a.nt-note-link'), 'a link');
  eq([a.getAttribute('href'), a.textContent], [`note:${noteNamed('Table note').id}`, 'Table note']);
  eq(ed.lastElementChild.textContent.replace(/\u00a0/g, ' ').trim(), 'See [[ Table note');
  a.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await until(() => N.editor.noteId() === noteNamed('Table note').id, 'the linked note to open');
});

test('the linked note lists the notes that link to it, and one that names it without a link', async () => {
  const table = noteNamed('Table note');
  await openWith('First note', `<div>See ${N.convert.noteLinkHtml(table.id, 'Table note')}</div>`);
  N.editor.changed();
  await N.editor.flush();
  const other = await N.app.createNote({ title: 'Third note', body: '<h1>Third note</h1><div>The Table note has a table.</div>' });
  assert(other.id, 'no note made');
  await N.app.openNote(table.id);
  const panel = document.getElementById('ln-backlinks');
  await until(() => !panel.hidden && panel.textContent.includes('First note'), 'the links to this note');
  assert(panel.querySelector('.ln-unlinked').textContent.includes('Third note'), 'the mention without a link is missing');
  panel.querySelector('.ln-item').click();
  await until(() => N.editor.noteId() === noteNamed('First note').id, 'the linking note to open');
});

test('the graph shows the notes and their links, and closes with Escape', async () => {
  await N.commands.run('links.graph');
  const v = await until(() => N.linksGraph.state() && N.linksGraph.state().nodes.length && N.linksGraph.state(), 'the graph');
  const ids = v.nodes.map((n) => n.noteId);
  assert(ids.includes(noteNamed('First note').id) && ids.includes(noteNamed('Table note').id), 'notes missing');
  assert(v.links.some((l) => l.a.noteId === noteNamed('First note').id && l.b.noteId === noteNamed('Table note').id), 'the link is missing');
  assert(document.querySelector('.ln-graph-count').textContent.includes('link'), 'no count');
  key('Escape');
  assert(!N.linksGraph.isOpen(), 'still open');
});

test('[[Title]] text becomes links; a title no note has can become a new note', async () => {
  const ed = await openWith('First note', '<div>[[Table note]] and [[Brand new|a new one]]</div>');
  const done = N.commands.run('links.convert');
  const ok = await until(() => document.querySelector('.sheet .push-btn.primary'), 'the question about new notes');
  ok.click();
  await done;
  const links = Array.from(ed.querySelectorAll('a.nt-note-link'));
  eq(links.map((a) => a.textContent), ['Table note', 'a new one']);
  assert(noteNamed('Brand new'), 'the new note was not made');
  eq(links[1].getAttribute('href'), `note:${noteNamed('Brand new').id}`);
});

test('note links survive pasting and export to Markdown as [[Title]]', () => {
  const clean = N.convert.sanitize('<a href="note:7">Seven</a><a href="javascript:alert(1)">bad</a>');
  assert(clean.includes('href="note:7"'), clean);
  assert(!clean.includes('javascript'), clean);
  assert(N.convert.toMarkdown(N.el('<div><div><a class="nt-note-link" href="note:7">Seven</a></div></div>')).includes('[[Seven]]'), 'not [[Seven]]');
});

test('Ctrl+O, the outline and the others are commands', () => {
  eq(N.commands.get('links.open').keys, ['Ctrl+O']);
  for (const id of ['links.graph', 'links.outline', 'links.random', 'links.convert']) assert(N.commands.get(id), id);
});

test('renaming a note updates the links that show its title, not links with a label of their own', async () => {
  const target = await N.app.createNote({ title: 'Old name' });
  const from = await N.app.createNote({ title: 'Linker',
    body: `<h1>Linker</h1><div>${N.convert.noteLinkHtml(target.id, 'Old name')} and <a class="nt-note-link" href="note:${target.id}">my label</a></div>` });
  await N.app.openNote(target.id);
  N.editor.root().querySelector('h1').textContent = 'New name';
  N.editor.changed();
  await N.editor.flush();
  await N.app.openNote(noteNamed('Table note').id);  // leaving the note applies the renaming right away
  await until(async () => (await N.call('getNote', from.id)).body.includes('>New name<'), 'the link text to follow');
  const { body } = await N.call('getNote', from.id);
  assert(body.includes('>my label<'), 'a label of its own changed');
  assert(!body.includes('>Old name<'), body);
});
