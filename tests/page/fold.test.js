// Folding under headings: the arrow beside a heading closes the lines under it, up to the next heading of
// the same or a higher level. The fold is saved with the note; the hidden lines are still part of its text.

async function startWith(html) {
  const n = Array.from(N.state.notes.values()).find((x) => x.title === 'First note');
  await N.app.selectNote(n.id, { force: true });
  await until(() => N.editor.noteId() === n.id, 'the note to open');
  N.editor.mount(N.app.currentNote(), '<h1>First note</h1>' + html);
  const ed = N.editor.root();
  ed.focus();
  return ed;
}

const SECTIONS = '<h2>Packing</h2><div>Tent</div><h3>Clothes</h3><div>Jacket</div><h2>Route</h2><div>Day one</div>';
const heading = (ed, text) => Array.from(ed.querySelectorAll('h1, h2, h3')).find((h) => h.textContent === text);
const shown = (ed) => Array.from(ed.children).filter((el) => el.offsetParent !== null).map((el) => el.textContent);

function caretIn(el, atStart = false) {
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(atStart);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
}

test('folding a heading hides the lines under it up to the next heading of its level', async () => {
  const ed = await startWith(SECTIONS);
  N.editor.toggleFold(heading(ed, 'Packing'));
  eq(shown(ed), ['First note', 'Packing', 'Route', 'Day one']);
  N.editor.toggleFold(heading(ed, 'Packing'));
  eq(shown(ed), ['First note', 'Packing', 'Tent', 'Clothes', 'Jacket', 'Route', 'Day one']);
  N.editor.toggleFold(heading(ed, 'Clothes'));
  eq(shown(ed), ['First note', 'Packing', 'Tent', 'Clothes', 'Route', 'Day one'], 'a subheading folds only its own lines');
});

test('a fold is saved with the note, and the hidden lines stay in its text', async () => {
  const ed = await startWith(SECTIONS);
  N.editor.toggleFold(heading(ed, 'Packing'));
  const saved = N.editor.serialize();
  eq(saved.body, '<h1>First note</h1><h2 class="nt-folded">Packing</h2><div>Tent</div><h3>Clothes</h3><div>Jacket</div><h2>Route</h2><div>Day one</div>');
  eq(saved.plain.split('\n').filter(Boolean), ['First note', 'Packing', 'Tent', 'Clothes', 'Jacket', 'Route', 'Day one']);
  N.editor.mount(N.app.currentNote(), saved.body);
  eq(shown(N.editor.root()), ['First note', 'Packing', 'Route', 'Day one'], 'folded again when opened');
});

test('only headings with lines under them have an arrow', async () => {
  const ed = await startWith('<h2>Empty</h2><h2>Full</h2><div>text</div><h3>Last</h3>');
  const arrow = (t) => getComputedStyle(heading(ed, t), '::before').content !== 'none';
  eq(['Empty', 'Full', 'Last'].map(arrow), [false, true, false]);
  ed.lastElementChild.after(Object.assign(document.createElement('div'), { textContent: 'more' }));
  assert(arrow('Last'), 'a new line under it gives the heading an arrow');
});

test('a click on the arrow folds the heading without moving the caret into it', async () => {
  const ed = await startWith(SECTIONS);
  caretIn(heading(ed, 'Route'));
  const h = heading(ed, 'Packing');
  const box = h.getBoundingClientRect();
  const at = { bubbles: true, cancelable: true, button: 0, clientX: box.left - 10, clientY: box.top + box.height / 2 };
  h.dispatchEvent(new MouseEvent('mousedown', at));
  assert(h.classList.contains('nt-folded'), 'not folded');
  const at2 = getSelection().anchorNode;
  eq((at2.nodeType === 1 ? at2 : at2.parentNode).textContent, 'Route', 'the caret moved');
});

test('a caret that lands in a folded line opens the fold', async () => {
  const ed = await startWith(SECTIONS);
  N.editor.toggleFold(heading(ed, 'Packing'));
  caretIn(ed.querySelector('h2 + div'));
  await until(() => !heading(ed, 'Packing').classList.contains('nt-folded'), 'the fold to open');
  eq(shown(ed).length, 7);
});

test('Enter at the end of a folded heading opens it, with the new line right under the heading', async () => {
  const ed = await startWith(SECTIONS);
  N.editor.toggleFold(heading(ed, 'Packing'));
  caretIn(heading(ed, 'Packing'));
  const handled = new Promise((resolve) => document.addEventListener('keydown', () => setTimeout(resolve), { capture: true, once: true }));
  await N.call('testKey', 'Return', false);
  await handled;
  await until(() => !heading(ed, 'Packing').classList.contains('nt-folded'), 'the fold to open');
  eq(heading(ed, 'Packing').nextElementSibling.outerHTML, '<div><br></div>');
  eq(shown(ed).length, 8);
});

test('Ctrl+Alt+E folds all headings but the title, and opens them again', async () => {
  const ed = await startWith(SECTIONS);
  caretIn(ed.querySelector('h3 + div'));
  const press = () => ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', ctrlKey: true, altKey: true, bubbles: true, cancelable: true }));
  press();
  eq(shown(ed), ['First note', 'Packing', 'Route']);
  assert(heading(ed, 'Clothes').classList.contains('nt-folded'), 'a subheading stays open');
  const at = getSelection().anchorNode;
  eq((at.nodeType === 1 ? at : at.parentNode).textContent, 'Packing', 'the caret went to the wrong heading');
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));  // past selectionchange
  eq(shown(ed), ['First note', 'Packing', 'Route'], 'the caret opened a fold');
  press();
  eq(shown(ed).length, 7);
  eq(ed.querySelectorAll('.nt-folded').length, 0);
});
