// Random edits on random notes: styles, lists, quotes, Enter, Backspace, Delete and typing, at a caret or over a
// selection of several lines. After each one no text is lost or moved, the caret or selection is on the same
// text, the note has no lines in places they can't be and no leftovers of WebKit's; undoing it all gives the
// first note back. The same notes every time; a failure prints the note before and after. To search further:
// raise RUNS (300 a file is about 10 s), or change SEED.

const RUNS = 300;
let seed = 7919;  // SEED
const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
const pick = (list) => list[rnd(list.length)];
const E = N.editor;
const I = E.internals;

// ---------------------------------------------------------------- notes

const PICTURE = '<img class="nt-img" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">';
let count = 0;
const words = () => { count++; return pick(['<br>', `w${count} <b>bold</b>`, `<b>b${count}</b> x`, `€ ${count} – x`, `word${count}`, `word${count}`]); };
function list(depth) {
  const open = pick(['ul', 'ul class="checklist"', 'ul class="dashed"', 'ol']);
  let html = `<${open}>`;
  for (let i = 1 + rnd(3); i > 0; i--) html += `<li>${words()}</li>` + (depth < 2 && rnd(4) === 0 ? list(depth + 1) : '');
  return `${html}</${open.split(' ')[0]}>`;
}
const PARTS = [() => `<div>${words()}</div>`, () => `<div>${words()}</div>`, () => '<div><br></div>', () => `<h2>${words()}</h2>`, () => `<h3>${words()}</h3>`,
  () => list(0), () => list(0), () => `<blockquote>${words()}</blockquote>`, () => '<pre>code</pre>', () => `<div>${PICTURE}</div>`, () => `<div class="pr-callout">${words()}</div>`,
  () => `<table class="nt-table"><tbody>${`<tr><td>${words()}</td><td>${words()}</td></tr>`.repeat(2)}</tbody></table>`];

// ------------------------------------------------------- caret and text

const strip = (text) => text.replace(/[\n\t\u200b]/g, '').replace(/\u00a0/g, ' ');
const text = () => strip(E.root().textContent);
const shape = () => E.root().innerHTML.replace(/ (data-h\w+|style)="[^"]*"/g, '');
function where() {
  const s = getSelection();
  if (!s.rangeCount || !E.root().contains(s.anchorNode)) return null;
  const { startContainer, startOffset, endContainer, endOffset } = s.getRangeAt(0);
  return [[startContainer, startOffset], [endContainer, endOffset]].map(([node, offset]) => {
    const r = document.createRange();
    r.selectNodeContents(E.root());
    r.setEnd(node, offset);
    return strip(r.toString()).length;
  });
}
const lines = () => N.$$('div, h1, h2, h3, li, pre, blockquote, td', E.root()).filter((l) => !l.querySelector('div, li, ul, ol, h1, h2, h3, pre, blockquote, td'));
function pointIn(line) {
  const texts = [];
  for (const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT); w.nextNode();) texts.push(w.currentNode);
  if (!texts.length) return [line, 0];
  const at = rnd(3);
  if (at === 0) return [texts[0], 0];
  if (at === 1) return [texts[texts.length - 1], texts[texts.length - 1].length];
  const t = pick(texts);
  return [t, rnd(t.length + 1)];
}
function putCaret() {
  const all = lines();
  const i = rnd(all.length);
  const kind = rnd(5);  // mostly a caret, else a selection to a line further on (or in the same line)
  const from = all[i];
  const to = all[Math.min(all.length - 1, i + (kind === 3 ? 0 : 1 + rnd(2)))];
  if (kind < 3 || (from !== to && (from.closest('td') || to.closest('td')))) { I.placeCaret(...pointIn(from)); return; }
  const r = document.createRange();
  r.setStart(...pointIn(from));
  r.setEnd(...pointIn(to));
  getSelection().removeAllRanges();
  getSelection().addRange(r);
}

// ---------------------------------------------------------------- edits

const press = (key) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
function erase(command, inputType) {
  E.root().dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true }));
  document.execCommand(command);
}
const STYLES = { title: 'h1', heading: 'h2', subheading: 'h3', body: 'div', mono: 'pre' };
const KEEP = { quote: () => E.toggleQuote(), indent: () => E.indent(), outdent: () => E.outdent() };
for (const style of Object.keys(STYLES)) KEEP[style] = () => E.setStyle(style);
for (const kind of ['bullet', 'checklist', 'numbered', 'dashed']) KEEP[kind] = () => E.toggleList(kind);
const EDITS = { ...KEEP,
  enter: () => { getSelection().collapseToStart(); if (press('Enter')) document.execCommand('insertParagraph'); },
  type: () => press('Q') && document.execCommand('insertText', false, 'Q'),
  back: () => press('Backspace') && erase('delete', 'deleteContentBackward'),
  delete: () => press('Delete') && erase('forwardDelete', 'deleteContentForward'),
};
const NAMES = [...Object.keys(EDITS), 'enter', 'type', 'back', 'back', 'back', 'delete', 'delete'];

// What is wrong after an edit.
function problems(name, before) {
  const ed = E.root();
  const [was, now] = [before.text, text()];
  const at = where();
  const [from, to] = before.at;
  const wrong = [];
  const expect = (ok, what) => { if (!ok) wrong.push(what); };
  expect(at && I.blockOf(getSelection().anchorNode), 'the caret is in no line');
  if (!at) return wrong;
  if (name in KEEP) {
    expect(now === was, 'the text changed');
    expect(at[0] === from && at[1] === to, 'the caret or selection moved');
    if (STYLES[name] && !I.closestIn(getSelection().anchorNode, 'pre')) expect(I.closestIn(getSelection().anchorNode, STYLES[name]), 'it did not get the style');
  } else if (name === 'enter') expect(now === was, 'the text changed');
  else if (name === 'type') expect(now === was.slice(0, from) + 'Q' + was.slice(to), 'typed in another place');
  else if (from !== to) {
    expect(now === was.slice(0, from) + was.slice(to), 'other text was deleted');
    expect(at[0] === from && at[1] === from, 'the caret is not where the text was');
  } else {
    expect(was.length - now.length <= 1 && now.length <= was.length, 'more than one letter was deleted');
    expect(Math.abs(at[0] - from) <= 1, 'the caret jumped');
  }
  for (const el of N.$$('ul, ol, table, tbody, tr', ed)) {
    const allowed = { UL: /^(LI|UL|OL)$/, OL: /^(LI|UL|OL)$/, TABLE: /^TBODY$/, TBODY: /^TR$/, TR: /^TD$/ }[el.tagName];
    expect(el.firstChild && Array.from(el.childNodes).every((n) => allowed.test(n.nodeName)), `something in a ${el.tagName} that can't be`);
  }
  expect(Array.from(ed.childNodes).every((n) => /^(DIV|H1|H2|H3|PRE|BLOCKQUOTE|UL|OL|TABLE)$/.test(n.nodeName)), 'something without a line');
  expect(!ed.querySelector('span[style]'), 'text with a look of its own');
  expect(!/<(h\d|div|li|pre|blockquote|ul|ol)><\/\1>/.test(ed.innerHTML), 'an element without anything in it');
  expect(!ed.querySelector('li :is(h1, h2, h3, div, pre), :is(h1, h2, h3, pre) :is(div, ul, ol, h1, h2, h3)'), 'a line in a line');
  return wrong;
}

test('random edits keep the text, the caret and the shape of a note, and undo brings it back', async () => {
  const found = [];
  for (let run = 0; run < RUNS && found.length < 5; run++) {
    const html = '<h1>First</h1>' + Array.from({ length: 2 + rnd(3) }, () => pick(PARTS)()).join('');
    E.mount(N.app.currentNote(), html);
    E.root().focus();
    const start = shape();
    const done = [];
    let wrong = [];
    for (let i = 0; i < 4 && !wrong.length; i++) {
      putCaret();
      const name = pick(NAMES);
      const before = { text: text(), at: where(), shape: shape() };
      done.push(name);
      EDITS[name]();
      wrong = problems(name, before);
      if (wrong.length) found.push(`${name} at ${before.at}: ${wrong.join(', ')}\u2028${before.shape}\u2028=> ${shape()}`);
    }
    if (!wrong.length) {
      for (let i = 0; i < 20; i++) E.undo();
      if (shape() !== start) found.push(`undoing ${done}: ${start} => ${shape()}`);
    }
    if (run % 10 === 0) await wait(0);
  }
  eq(found, []);
});
