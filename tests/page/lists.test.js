// Lists: Tab indents list items and Shift+Tab brings them back, exactly as they were, with real key presses.

async function openNote(title) {
  const n = Array.from(N.state.notes.values()).find((x) => x.title === title);
  await N.app.selectNote(n.id, { force: true });
  await until(() => N.editor.noteId() === n.id, 'the note to open');
}

async function startWith(html) {
  await openNote('First note');
  N.editor.mount(N.app.currentNote(), '<h1>First note</h1>' + html);  // a fresh undo history too
  const ed = N.editor.root();
  ed.focus();
  return ed;
}

function caretIn(el, atStart = false) {
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(atStart);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
}

// A real key press through GTK (window.py _test_key), not an event made up in the page: GTK and WebKit
// turn Shift+Tab into key "Unidentified", which a made-up event would never show.
// WebKit hands the key to the page asynchronously: wait until the page has handled it.
async function press(shift = false) {
  const handled = new Promise((resolve) => document.addEventListener('keydown', () => setTimeout(resolve), { capture: true, once: true }));
  await N.call('testKey', shift ? 'ISO_Left_Tab' : 'Tab', shift);
  await handled;
}

const item = (ed, text) => Array.from(ed.querySelectorAll('li')).find((li) => li.textContent === text);

for (const [kind, open, close] of [['bulleted', '<ul class="bullet">', '</ul>'], ['dashed', '<ul class="dashed">', '</ul>'],
  ['numbered', '<ol>', '</ol>'], ['checklist', '<ul class="checklist">', '</ul>']]) {
  test(`${kind}: Tab nests an item in the same kind of list, Shift+Tab undoes it`, async () => {
    const before = `${open}<li>one</li><li>two</li><li>three</li>${close}`;
    const ed = await startWith(before);
    caretIn(item(ed, 'two'));
    await press();
    eq(ed.innerHTML, `<h1>First note</h1>${open}<li>one</li>${open}<li>two</li>${close}<li>three</li>${close}`, 'after Tab');
    await press(true);
    eq(ed.innerHTML, `<h1>First note</h1>${before}`, 'after Shift+Tab');
  });
}

test('two levels in and out again, the caret staying where it was', async () => {
  const before = '<ul class="bullet"><li>one</li><li>two</li><li>three</li></ul>';
  const ed = await startWith(before);
  caretIn(item(ed, 'three'));
  await press();
  await press();
  const three = item(ed, 'three');
  eq(three.parentElement.parentElement.parentElement, ed.querySelector(':scope > ul'), 'two levels deep');
  await press(true);
  await press(true);
  eq(ed.innerHTML, `<h1>First note</h1>${before}`);
  eq(getSelection().anchorNode.textContent, 'three', 'the caret moved away');
});

test('Shift+Tab on a top-level item makes it a plain line', async () => {
  const ed = await startWith('<ul class="bullet"><li>one</li><li>two</li></ul>');
  caretIn(item(ed, 'two'));
  await press(true);
  eq(ed.innerHTML, '<h1>First note</h1><ul class="bullet"><li>one</li></ul><div>two</div>');
});

test('the items below stay nested when one moves out', async () => {
  const ed = await startWith('<ul class="bullet"><li>a</li><ul class="bullet"><li>b</li><li>c</li></ul></ul>');
  caretIn(item(ed, 'b'));
  await press(true);
  eq(ed.innerHTML, '<h1>First note</h1><ul class="bullet"><li>a</li><li>b</li><ul class="bullet"><li>c</li></ul></ul>');
});

test('undo brings back the list as it was before Tab', async () => {
  const before = '<ul class="bullet"><li>one</li><li>two</li></ul>';
  const ed = await startWith(before);
  caretIn(item(ed, 'two'));
  await press();
  N.editor.undo();
  eq(ed.innerHTML, `<h1>First note</h1>${before}`);
});

test('a click in the margin left of the text keeps the note focused, with the caret on that line', async () => {
  const ed = await startWith('<div>alpha</div><div>beta</div>');
  ed.blur();  // so the click has to bring the focus back
  const line = Array.from(ed.children).find((d) => d.textContent === 'beta');
  const r = line.getBoundingClientRect();
  const scroller = document.getElementById('editor-scroll');
  const x = scroller.getBoundingClientRect().left + 3;  // in the margin, before the text
  assert(x < r.left, 'the margin is not left of the text');
  scroller.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: x, clientY: r.top + r.height / 2, button: 0 }));
  eq(document.activeElement, ed, 'focus');
  eq(getSelection().getRangeAt(0).startContainer.parentElement === line || getSelection().getRangeAt(0).startContainer === line, true, 'caret on the line');
});
