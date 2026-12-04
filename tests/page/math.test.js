// Math is a plugin (plugins/math, on in the test data): KaTeX and the formula editor come with it, and
// notes keep a formula as its TeX, which is what Cahier without the plugin shows.

async function startWith(html) {
  const n = Array.from(N.state.notes.values()).find((x) => x.title === 'First note');
  await N.app.selectNote(n.id, { force: true });
  await until(() => N.editor.noteId() === n.id, 'the note to open');
  N.editor.mount(N.app.currentNote(), '<h1>First note</h1>' + html);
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

test('the core page has no KaTeX: the Math plugin adds it', async () => {
  const html = await (await fetch('cahier://app/index.html')).text();
  const base = 'cahier://plugin/io.github.claeslander.cahier.math/';
  const refs = Array.from(html.matchAll(/(?:src|href)="([^"]*)"/g), (m) => m[1]).filter((u) => /katex|math\.js/.test(u));
  assert(refs.length, 'the plugin\'s files are not in the page');
  for (const ref of refs) assert(ref.startsWith(base), `${ref} is in the core page`);
  assert(window.katex && N.math, 'the plugin did not load');
});

test('typing $x^2$ makes a formula, saved as its TeX', async () => {
  const ed = await startWith('<div>Area: <br></div>');
  type('$x^2$');
  const el = await until(() => ed.querySelector('.nt-math'), 'a formula');
  eq(el.getAttribute('data-tex'), 'x^2');
  assert(el.querySelector('.katex'), 'not drawn by KaTeX');
  const saved = N.el(`<div>${N.editor.serialize().body}</div>`).querySelector('.nt-math');
  eq([saved.getAttribute('data-tex'), saved.innerHTML], ['x^2', 'x^2'], 'saved as');
  assert(el.querySelector('.katex'), 'saving took the drawing away');
});

test('\\pi and a space become π', async () => {
  const ed = await startWith('<div>circle <br></div>');
  type('\\pi');
  N.editor.root().dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
  assert(ed.textContent.includes('circle π'), ed.textContent);
});

test('a click on a formula opens its editor; Ctrl+M and the slash commands come from the plugin', async () => {
  const ed = await startWith('<div>' + N.convert.formulaHtml('a+b', false) + '</div>');
  const el = await until(() => ed.querySelector('.nt-math .katex') && ed.querySelector('.nt-math'), 'the formula drawn');
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  const box = await until(() => document.querySelector('.math-edit textarea'), 'the formula editor');
  eq(box.value, 'a+b');
  N.ui.closePopover();
  eq(N.commands.get('math.formula').keys, ['Ctrl+M']);
  assert(N.slash.all().some((c) => c.id === 'formula' && c.source === 'io.github.claeslander.cahier.math'), 'no Formula slash command');
});

test('exported HTML has MathML for formulas', () => {
  const html = N.convert.formulaToExport('x^2', false);
  assert(html.includes('<math'), html);
});
