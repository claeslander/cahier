// Lists, and the other lines typing makes: Tab indents list items and Shift+Tab brings them back, exactly as
// they were; "---" becomes a divider, "->" and "<-" an arrow. With real key presses.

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

const TICKED = '<ul class="checklist"><li data-checked="true">done</li><li>open</li><li>last</li></ul>';

function select(from, to, toOffset) {
  const r = document.createRange();
  r.setStart(from, 0);
  r.setEnd(to, toOffset);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
}

async function pressKey(key) {
  const handled = new Promise((resolve) => document.addEventListener('keydown', () => setTimeout(resolve), { capture: true, once: true }));
  await N.call('testKey', key, false);
  await handled;
}

for (const key of ['BackSpace', 'Delete']) {
  test(`${key} on a whole ticked item (as a triple click selects it) leaves the item below unticked`, async () => {
    const ed = await startWith(TICKED);
    select(item(ed, 'done').firstChild, item(ed, 'open'), 0);
    await pressKey(key);
    eq(ed.querySelector('ul').outerHTML, '<ul class="checklist"><li>open</li><li>last</li></ul>');
  });
}

test('an emptied ticked item joined with the one below takes the tick of that one', async () => {
  const lines = '<ul class="checklist"><li data-checked="true"><br></li><li>open</li></ul>';
  let ed = await startWith(lines);
  caretIn(ed.querySelector('li'), true);
  await pressKey('Delete');
  eq(ed.querySelector('ul').outerHTML, '<ul class="checklist"><li>open</li></ul>', 'Delete in the empty one');
  ed = await startWith(lines);
  caretIn(item(ed, 'open'), true);
  await pressKey('BackSpace');
  eq(ed.querySelector('ul').outerHTML, '<ul class="checklist"><li>open</li></ul>', 'Backspace in the one below');
  ed = await startWith('<ul class="checklist"><li><br></li><li data-checked="true">done</li></ul>');
  caretIn(ed.querySelector('li'), true);
  await pressKey('Delete');
  eq(ed.querySelector('ul').outerHTML, '<ul class="checklist"><li data-checked="true">done</li></ul>', 'a tick stays with its text');
});

const boxes = (ed) => Array.from(ed.querySelectorAll('ul.checklist > li')).map((li) => li.textContent);

test('a checklist item left without text goes when the caret leaves it, and undo brings it back', async () => {
  const ed = await startWith(TICKED + '<div>after</div>');
  caretIn(item(ed, 'last'));
  await pressKey('Return');
  eq(boxes(ed), ['done', 'open', 'last', ''], 'no new item to type in');
  caretIn(ed.querySelector('ul + div'));
  await until(() => boxes(ed).length === 3, 'the empty item to go');
  eq(getSelection().anchorNode.textContent, 'after', 'the caret moved');
  N.editor.undo();
  eq(boxes(ed), ['done', 'open', 'last', '']);
});

test('deleting the last character of a checklist item takes the item along, without an empty line', async () => {
  const caret = () => {  // the item it is in, and how much of its text is before it
    const r = getSelection().getRangeAt(0);
    const li = (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement).closest('li');
    const before = document.createRange();
    before.setStart(li, 0);
    before.setEnd(r.startContainer, r.startOffset);
    return [li.textContent, before.toString().length];
  };
  for (const key of ['BackSpace', 'Delete']) {
    for (const [lines, left, at] of [[['one', 'x', 'two'], ['one', 'two'], ['one', 3]], [['x', 'two'], ['two'], ['two', 0]], [['one', 'x'], ['one'], ['one', 3]]]) {
      const html = (texts) => `<ul class="checklist">${texts.map((t) => `<li${t === 'x' ? ' data-checked="true"' : ''}>${t}</li>`).join('')}</ul>`;
      const ed = await startWith(html(lines) + '<div>after</div>');
      caretIn(item(ed, 'x'), key === 'Delete');
      await pressKey(key);
      await until(() => !item(ed, 'x'), 'the character to go');
      eq(ed.innerHTML, `<h1>First note</h1>${html(left)}<div>after</div>`, `${key} in ${lines}`);
      eq(caret(), at, `the caret after ${key} in ${lines}`);
      N.editor.undo();
      eq(ed.querySelector('ul').outerHTML, html(lines), 'undo');
    }
  }
});

test('the only item of a checklist leaves a plain line; a nested one goes to the item above it', async () => {
  let ed = await startWith('<ul class="checklist"><li>x</li></ul>');
  caretIn(item(ed, 'x'));
  await pressKey('BackSpace');
  await until(() => !item(ed, 'x'), 'the character to go');
  eq(ed.innerHTML, '<h1>First note</h1><div><br></div>');
  ed = await startWith('<ul class="checklist"><li>one</li><ul class="checklist"><li>x</li></ul><li>two</li></ul>');
  caretIn(item(ed, 'x'));
  await pressKey('BackSpace');
  await until(() => !item(ed, 'x'), 'the nested character to go');
  eq(ed.innerHTML, '<h1>First note</h1><ul class="checklist"><li>one</li><li>two</li></ul>');
  eq(getSelection().anchorNode.textContent, 'one');
});

test('so does deleting a selection over whole items, but typing over one keeps the box', async () => {
  let ed = await startWith(TICKED);
  select(item(ed, 'done').firstChild, item(ed, 'open').firstChild, 4);
  await pressKey('Delete');
  eq(ed.innerHTML, '<h1>First note</h1><ul class="checklist"><li>last</li></ul>');
  ed = await startWith(TICKED);
  select(item(ed, 'done').firstChild, item(ed, 'open').firstChild, 4);
  await pressKey('a');
  await until(() => ed.textContent.includes('a'), 'the letter');
  eq(boxes(ed), ['a', 'last']);
});

test('a new item left empty goes with the note', async () => {
  const ed = await startWith(TICKED);
  caretIn(item(ed, 'last'));
  await pressKey('Return');
  N.editor.dropEmptyItem();  // what leaving the note does first
  eq(boxes(ed), ['done', 'open', 'last']);
});

test('an empty item can not be ticked, and one that was not edited stays', async () => {
  const ed = await startWith('<ul class="checklist"><li><br></li></ul><div>after</div>');
  caretIn(ed.querySelector('li'), true);
  N.editor.toggleCheckedAtCaret();
  caretIn(ed.querySelector('ul + div'));
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));  // past selectionchange
  eq(ed.querySelector('ul').outerHTML, '<ul class="checklist"><li><br></li></ul>');
});

test('Enter at the start of an item makes room above it, which stays while you go there', async () => {
  const ed = await startWith('<ul class="checklist"><li>one</li><li>two</li></ul>');
  caretIn(item(ed, 'two'), true);
  await pressKey('Return');
  eq(boxes(ed), ['one', '', 'two']);
  caretIn(ed.querySelectorAll('li')[1], true);
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));  // past selectionchange
  eq(boxes(ed), ['one', '', 'two']);
});

test('a ticked item that keeps some of its text keeps its tick', async () => {
  const ed = await startWith(TICKED);
  caretIn(item(ed, 'done'));
  await pressKey('Delete');
  eq(ed.querySelector('ul').outerHTML, '<ul class="checklist"><li data-checked="true">doneopen</li><li>last</li></ul>');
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

// A typed character through GTK: wait until the page has seen its input.
async function type(keyval) {
  const typed = new Promise((resolve) => document.addEventListener('input', () => setTimeout(resolve), { capture: true, once: true }));
  await N.call('testKey', keyval, false);
  await typed;
}

test('"---" alone on a line becomes a divider; undo brings the dashes back to type on', async () => {
  const ed = await startWith('<div><br></div>');
  caretIn(ed.lastElementChild);
  for (let i = 0; i < 3; i++) await type('minus');
  eq(ed.innerHTML, '<h1>First note</h1><hr><div><br></div>');
  eq(getSelection().anchorNode, ed.lastElementChild, 'the caret is on the line after the divider');
  N.editor.undo();
  eq(ed.innerHTML, '<h1>First note</h1><div>---</div>');
  await type('minus');
  eq(ed.innerHTML, '<h1>First note</h1><div>----</div>');
  N.editor.redo();  // nothing to redo after typing on
  eq(ed.lastElementChild.textContent, '----');
});

// A real Backspace through GTK: wait until the page has handled it.
async function backspace() {
  const handled = new Promise((resolve) => document.addEventListener('keydown', () => setTimeout(resolve), { capture: true, once: true }));
  await N.call('testKey', 'BackSpace', false);
  await handled;
}

test('Backspace right after "---" became a divider brings the dashes back', async () => {
  const ed = await startWith('<div><br></div>');
  caretIn(ed.lastElementChild);
  for (let i = 0; i < 3; i++) await type('minus');
  eq(ed.querySelectorAll('hr').length, 1);
  await backspace();
  eq(ed.innerHTML, '<h1>First note</h1><div>---</div>');
  const r = getSelection().getRangeAt(0);
  eq([r.collapsed, r.startOffset, r.startContainer.nodeValue], [true, 3, '---'], 'the caret is after the dashes');
});

test('after another key, Backspace deletes the divider as usual', async () => {
  const ed = await startWith('<div><br></div>');
  caretIn(ed.lastElementChild);
  for (let i = 0; i < 3; i++) await type('minus');
  await type('a');
  await backspace();  // the "a"
  eq(ed.innerHTML, '<h1>First note</h1><hr><div><br></div>');
  await backspace();  // the divider, without the dashes coming back
  assert(!ed.querySelector('hr') && !ed.textContent.includes('-'), ed.innerHTML);
});

test('after a click, Backspace deletes the divider as usual', async () => {
  const ed = await startWith('<div><br></div>');
  caretIn(ed.lastElementChild);
  for (let i = 0; i < 3; i++) await type('minus');
  ed.lastElementChild.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await backspace();
  assert(!ed.querySelector('hr') && !ed.textContent.includes('-'), ed.innerHTML);
});

for (const [typed, keys, arrow] of [['->', ['minus', 'greater'], '→'], ['<-', ['less', 'minus'], '←']]) {
  test(`"${typed}" becomes an arrow; undo or Backspace right after brings the text back to type on`, async () => {
    const ed = await startWith('<div>one two</div>');
    for (const back of [() => N.editor.undo(), backspace]) {
      ed.lastElementChild.textContent = 'one two';
      const text = ed.lastElementChild.firstChild;
      getSelection().collapse(text, 4);  // in the middle of the line
      for (const key of keys) await type(key);
      eq(ed.lastElementChild.textContent, `one ${arrow}two`);
      eq(getSelection().anchorOffset, 5, 'the caret is after the arrow');
      await back();
      eq(ed.lastElementChild.textContent, `one ${typed}two`);
      const r = getSelection().getRangeAt(0);
      eq([r.collapsed, r.startOffset], [true, 6], 'the caret is after the typed text');
      await type('a');
      eq(ed.lastElementChild.textContent, `one ${typed}atwo`);
    }
  });
}

test('after another key, Backspace deletes an arrow as usual', async () => {
  const ed = await startWith('<div><br></div>');
  caretIn(ed.lastElementChild);
  for (const key of ['minus', 'greater', 'a']) await type(key);
  eq(ed.lastElementChild.textContent, '→a');
  await backspace();
  await backspace();
  eq(ed.lastElementChild.textContent, '');
});

test('"->" in monostyled text stays as typed', async () => {
  const ed = await startWith('<pre>a</pre>');
  caretIn(ed.lastElementChild);
  for (const key of ['minus', 'greater']) await type(key);
  eq(ed.lastElementChild.textContent, 'a->');
});

test('a note that is not laid out, as when the app starts hidden, does not count as empty', async () => {
  const ed = await startWith('<div>text</div>');
  ed.style.visibility = 'hidden';  // innerText is empty now, as in a window that was never shown
  eq(ed.innerText.trim(), '');
  eq(N.editor.isEmpty(), false);
  ed.innerHTML = '<h1><br></h1>';
  eq(N.editor.isEmpty(), true, 'a note without text');
});

test('dashes after text or in a title stay dashes', async () => {
  const ed = await startWith('<div>a</div>');
  caretIn(ed.lastElementChild);
  for (let i = 0; i < 3; i++) await type('minus');
  eq(ed.lastElementChild.textContent, 'a---');
  caretIn(ed.firstElementChild);
  for (let i = 0; i < 3; i++) await type('minus');
  eq(ed.querySelectorAll('hr').length, 0);
});

test('a divider survives the sanitizer and exports to Markdown', () => {
  eq(N.convert.sanitize('<div>a</div><hr class="x" onclick="y"><div>b</div>'), '<div>a</div><hr><div>b</div>');
  const div = document.createElement('div');
  div.innerHTML = '<div>a</div><hr><div>b</div>';
  eq(N.convert.toMarkdown(div), 'a\n\n---\n\nb\n');
  eq(N.convert.markdownToHtml('a\n---\nb'), '<div>a</div><hr><div>b</div>');
});

test('Tab in the last cell of a table adds a row and goes to its first cell', async () => {
  const ed = await startWith('<table class="nt-table"><tbody><tr><td>a</td><td>b</td><td>c</td></tr></tbody></table><div><br></div>');
  caretIn(ed.querySelectorAll('td')[2]);
  await press();
  const rows = ed.querySelectorAll('tr');
  eq(rows.length, 2);
  eq(Array.from(rows[1].cells, (c) => c.contains(getSelection().anchorNode)), [true, false, false], 'the cell with the caret');
});

test('a table moves by dragging the grip in its toolbar; Escape cancels and undo puts it back', async () => {
  N.editor.mount(N.app.currentNote(), '<h1>First note</h1><div>One</div><div>Two</div><table class="nt-table"><tbody><tr><td>a</td><td>b</td></tr></tbody></table><div><br></div>');
  const ed = N.editor.root();
  ed.focus();
  const order = () => Array.from(ed.children).map((el) => (el.tagName === 'TABLE' ? 'table' : el.textContent || '-'));
  const line = (text) => Array.from(ed.children).find((el) => el.textContent === text);
  const mouse = (target, type, x, y) => target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true }));
  async function drag(to, cancel = false) {
    caretIn(ed.querySelector('td'));
    const tools = document.getElementById('table-tools');
    await until(() => !tools.hidden && ed.contains(tools._td), 'the table\'s toolbar');
    const grip = tools.querySelector('[data-tt="move"]');
    const a = grip.getBoundingClientRect();
    const b = to.getBoundingClientRect();
    mouse(grip, 'mousedown', a.left + 5, a.top + 5);
    mouse(document, 'mousemove', b.left + 5, b.top + 1);
    assert(document.querySelector('.img-drop-bar'), 'nothing shows where it lands');
    if (cancel) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    mouse(document, 'mouseup', b.left + 5, b.top + 1);
    assert(!document.querySelector('.img-drop-bar'), 'the bar stayed');
  }
  await drag(line('One'), true);
  eq(order(), ['First note', 'One', 'Two', 'table', '-'], 'after Escape');
  await drag(line('One'));
  eq(order(), ['First note', 'table', 'One', 'Two', '-']);
  assert(ed.querySelector('td').contains(getSelection().anchorNode), 'the caret left the table');
  N.editor.undo();
  eq(order(), ['First note', 'One', 'Two', 'table', '-'], 'undone');
  await drag(ed.lastElementChild);
  eq(order(), ['First note', 'One', 'Two', 'table', '-'], 'dropped where it was');
});

test('a table wider than the note scrolls by itself, the note does not; a small one is as before', async () => {
  const cells = (n) => Array.from({ length: n }, (_, i) => `<td>Column${i}</td>`).join('');
  N.editor.mount(N.app.currentNote(), `<h1>First note</h1><table class="nt-table"><tbody><tr>${cells(30)}</tr></tbody></table>` +
    `<table class="nt-table"><tbody><tr>${cells(2)}</tr></tbody></table><div><br></div>`);
  const ed = N.editor.root();
  ed.focus();
  const scroller = document.getElementById('editor-scroll');
  const [wide, small] = ed.querySelectorAll('table');
  eq(scroller.scrollWidth, scroller.clientWidth, 'the note scrolls sideways');
  assert(wide.scrollWidth > wide.clientWidth + 200, 'the wide table does not scroll');
  assert(wide.getBoundingClientRect().right <= ed.getBoundingClientRect().right + 1, 'the wide table sticks out');
  eq([small.scrollWidth, small.scrollHeight], [small.clientWidth, small.clientHeight], 'the small table scrolls');
  assert(Math.abs(small.tBodies[0].offsetWidth - ed.clientWidth * 0.45) < 3, 'the small table has another width');
  caretIn(wide.querySelectorAll('td')[28]);
  await press();
  assert(wide.scrollLeft > 200, 'Tab went to a cell out of sight');
  assert(!/scroll|style=/.test(ed.innerHTML.match(/<table[^>]*>/)[0]), 'something was written on the table');
});

test('the text under a wide table stays where it is while you type', async () => {
  const row = `<tr>${'<td>Column</td>'.repeat(30)}</tr>`;
  N.editor.mount(N.app.currentNote(), `<h1>First note</h1><table class="nt-table"><tbody>${row}${row}</tbody></table><div><br></div><h2>Heading</h2><div>text</div>`);
  const ed = N.editor.root();
  ed.focus();
  await wait(50);
  caretIn(ed.lastElementChild);
  const tops = new Set();
  const measure = () => tops.add(ed.querySelector('h2').getBoundingClientRect().top);
  measure();
  for (let i = 0; i < 8; i++) {
    document.execCommand('insertText', false, 'a');
    measure();
    await wait(25);
    measure();
  }
  eq(tops.size, 1, 'the heading jumped: ' + [...tops]);
});

test('list items and lines pasted in a list become items of it, at the caret', async () => {
  const paste = (html, at, clip) => {
    const ed = M.open(html);
    const li = ed.querySelectorAll('li')[1];
    M.caret(li, at);
    M.paste(clip);
    document.execCommand('insertText', false, '|');
    return ed.innerHTML.replace('<h1>First</h1>', '');
  };
  const list = '<ul><li>one</li><li>two</li><li>three</li></ul>';
  const items = '<ol><li>A</li><li>B</li></ol>';
  eq(paste(list, 3, items), '<ul><li>one</li><li>twoA</li><li>B|</li><li>three</li></ul>');
  eq(paste(list, 0, items), '<ul><li>one</li><li>A</li><li>B|two</li><li>three</li></ul>');
  eq(paste(list, 1, '<p>A</p><p>B</p>'), '<ul><li>one</li><li>tA</li><li>B|wo</li><li>three</li></ul>');
  eq(paste(list.replace('two', '<br>'), 0, items), '<ul><li>one</li><li>A</li><li>B|</li><li>three</li></ul>');
  eq(paste(list, 3, '<h2>Head</h2><p>B</p>'), `${list}<h2>Head</h2><div>B|</div>`, 'a heading goes below the list');
});
