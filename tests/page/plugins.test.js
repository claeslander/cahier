// Plugins in the real app: the sandbox holds, and each example plugin works end to end.

const PROBE = 'org.cahier.test.probe';

async function openNote(title) {
  const n = Array.from(N.state.notes.values()).find((x) => x.title === title);
  await N.app.selectNote(n.id, { force: true });
  await until(() => N.editor.noteId() === n.id, 'the note to open');
  return n;
}

function caretAtEnd() {
  const ed = N.editor.root();
  ed.focus();
  const r = document.createRange();
  r.selectNodeContents(ed.lastElementChild);
  r.collapse(false);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
}

test('every example plugin and the probe are on, without errors', async () => {
  const list = await N.call('pluginList');
  for (const id of [PROBE, 'org.cahier.example.wordcount', 'org.cahier.example.typography', 'org.cahier.example.callouts', 'org.cahier.example.hellonative']) {
    const p = list.find((x) => x.id === id);
    assert(p, `${id} is missing`);
    assert(p.enabled && !p.error && !p.nativeError, `${id}: ${p.error || p.nativeError || 'off'}`);
  }
});

test('nothing gets out of the sandbox', async () => {
  const out = await N.plugins.invoke(PROBE, 'command', 'probe', {});
  const open = Object.entries(out).filter(([, v]) => v !== 'blocked');
  eq(open, [], 'these got out');
  assert(Object.keys(out).length >= 14, 'the probe ran too few checks');
});

test('declared commands, slash commands, menu items and input rules appear without running code', () => {
  assert(N.commands.get('org.cahier.example.wordcount:count'), 'command');
  assert(N.slash.all().some((c) => c.id === 'org.cahier.example.callouts:insert'), 'slash command');
  assert(N.menus.build('more', [N.menus.SLOT]).some((i) => i.label === 'Count Words'), 'menu item');
  assert(N.inputRules.all().some((r) => r.match === '->'), 'input rule');
});

test('Word Count reads the open note', async () => {
  await openNote('First note');
  await N.commands.run('org.cahier.example.wordcount:count');
  const toast = await until(() => document.querySelector('.toast'), 'the message');
  eq(toast.textContent, '7 words, 29 characters');  // First note + One two three four five.
});

test('typing rules replace text as it is typed', async () => {
  await openNote('First note');
  caretAtEnd();
  document.execCommand('insertText', false, ' a-');
  document.execCommand('insertText', false, '>');
  document.execCommand('insertText', false, ' b..');
  document.execCommand('insertText', false, '.');
  // Newer WebKit ends innerText with a line break: compare without trailing whitespace.
  assert(N.editor.plainText().trimEnd().endsWith('a→ b…'), JSON.stringify(N.editor.plainText().slice(-10)));
});

test('a callout is inserted between lines and saved as data plus fallback', async () => {
  await openNote('First note');
  caretAtEnd();
  const done = N.plugins.invoke('org.cahier.example.callouts', 'command', 'insert', {});
  const field = await until(() => document.querySelector('.plugin-prompt'), 'the prompt');
  field.value = 'Remember the milk';
  field.dispatchEvent(new Event('input'));
  Array.from(document.querySelectorAll('.sheet .push-btn')).find((b) => b.textContent === 'Insert').click();
  await done;
  const block = await until(() => N.editor.root().querySelector('.nt-block .nt-block-view') && N.editor.root().querySelector('.nt-block'), 'the drawn block');
  eq(block.parentNode, N.editor.root(), 'the block is a line of its own');
  eq(block.getAttribute('contenteditable'), 'false');
  const saved = N.editor.serialize();
  assert(!saved.body.includes('nt-block-view'), 'the view was saved');
  assert(/<div class="nt-block" data-plugin="org.cahier.example.callouts" data-type="callout" data-src="Remember the milk"/.test(saved.body), saved.body);
  assert(saved.plain.includes('Remember the milk'), 'the fallback is not in the text');
});

test('a native plugin answers its web part', async () => {
  await N.plugins.invoke('org.cahier.example.hellonative', 'command', 'hello', {});
  const toast = await until(() => document.querySelector('.toast'), 'the message');
  assert(/^Hello there, from Python \d/.test(toast.textContent), toast.textContent);
});

test('the command palette finds plugin commands', async () => {
  N.app.openPalette();
  const input = await until(() => document.querySelector('.palette input'), 'the palette');
  input.value = 'callout';
  input.dispatchEvent(new Event('input'));
  const items = Array.from(document.querySelectorAll('.palette-item')).map((e) => e.querySelector('.palette-title').textContent);
  eq(items.filter((t) => t === 'Insert Callout').length, 2, 'the example plugin\'s and Productivity\'s');
});
