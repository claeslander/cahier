// Every kind of line a note can have, against what is done to a line: emptying it and the slash commands that
// change it. The line stays what it is, the caret stays in it and in sight, and typing goes on there.

const P = () => N.productivity;
const _ = () => N.editor.internals;
const cells = (n, x = '') => `<td>a</td><td${x}>b</td>`.repeat(n);
const table = (cls, at, columns = '') => `<table class="nt-table ${cls}"><tbody><tr>${at ? '<td>Name</td>' + columns : '<td class="here">HERE</td>' + cells(1)}</tr>` +
  (at ? `<tr><td>a</td>${at}</tr><tr><td>c</td>${at.replace(/ class="here"|HERE/g, '')}</tr>` : `<tr>${cells(1)}<td>c</td></tr>`) + '</tbody></table>';

// name: the note's lines; HERE is where the caret goes.
const LINES = {
  line: '<div>above</div><div class="here">HERE</div><div>below</div>',
  'last line': '<div>above</div><div class="here">HERE</div>',
  title: '<div>above</div><h1 class="here">HERE</h1><div>below</div>',
  heading: '<div>above</div><h2 class="here">HERE</h2><div>below</div>',
  subheading: '<div>above</div><h3 class="here">HERE</h3><div>below</div>',
  mono: '<div>above</div><pre class="here">HERE</pre><div>below</div>',
  quote: '<div>above</div><blockquote class="here">HERE</blockquote><div>below</div>',
  bullet: '<ul class="bullet"><li>one</li><li class="here">HERE</li><li>three</li></ul><div>below</div>',
  'only bullet': '<div>above</div><ul class="bullet"><li class="here">HERE</li></ul><div>below</div>',
  dashed: '<ul class="dashed"><li>one</li><li class="here">HERE</li></ul><div>below</div>',
  checklist: '<ul class="checklist"><li>one</li><li class="here">HERE</li></ul><div>below</div>',
  numbered: '<ol><li>one</li><li class="here">HERE</li></ol><div>below</div>',
  'nested bullet': '<ul class="bullet"><li>one</li><ul class="bullet"><li class="here">HERE</li></ul></ul><div>below</div>',
  'under a table': '<table class="nt-table"><tbody><tr><td>a</td></tr></tbody></table><div class="here">HERE</div><h2>Head</h2>',
  'first cell': table('', ''),
  cell: table('', '<td class="here">HERE</td>', '<td>B</td>'),
  'only cell': '<div>above</div><table class="nt-table"><tbody><tr><td class="here">HERE</td></tr></tbody></table><div>below</div>',
  'smart head': table('pr-smart', ''),
  ...Object.fromEntries(['', 'check', 'status', 'date', 'number', 'progress'].map((t) =>
    [`smart ${t || 'text'}`, table('pr-smart', '<td class="here">HERE</td>', `<td${t ? ` class="pr-col-${t}"` : ''}>B</td>`)])),
  toggle: '<div class="pr-toggle"><div class="pr-toggle-head here">HERE</div><div>in it</div></div><div>below</div>',
  'in a toggle': '<div class="pr-toggle"><div class="pr-toggle-head">Head</div><div class="here">HERE</div></div><div>below</div>',
  'under bullets': '<ul><li>one</li><li>two</li></ul><div class="here">HERE</div><div>below</div>',
  'between lists': '<ul><li>one</li></ul><div class="here">HERE</div><ol><li>two</li></ol>',
  'under a nested list': '<ul><li>one</li><ul><li>two</li></ul></ul><div class="here">HERE</div>',
  'under a quote': '<blockquote>quote</blockquote><div class="here">HERE</div>',
  'under a callout': '<div class="pr-callout">callout</div><div class="here">HERE</div><div>below</div>',
  'under a toggle': '<div class="pr-toggle"><div class="pr-toggle-head">Head</div><div>in it</div></div><div class="here">HERE</div>',
  'under a divider': '<hr><div class="here">HERE</div><div>below</div>',
  'under a photo': '<div><img class="nt-img" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div><div class="here">HERE</div>',
  'under a link': '<div><a href="https://example.org">link</a></div><div class="here">HERE</div>',
  'under a wide table': `<table class="nt-table"><tbody><tr>${cells(20)}</tr></tbody></table><div class="here">HERE</div><h2>Head</h2>`,
  callout: '<div>above</div><div class="pr-callout here">HERE</div><div>below</div>',
};
const isCell = (name) => /cell|smart/.test(name);

function openWith(name, text) {
  N.editor.mount(N.app.currentNote(), '<h1>First note</h1>' + LINES[name].replace('HERE', text || '<br>'));
  const ed = N.editor.root();
  ed.focus();
  const el = ed.querySelector('.here');
  el.classList.remove('here');
  if (!el.className) el.removeAttribute('class');
  _().history().stack[0].html = ed.innerHTML;  // without the mark, for undo
  if (text) _().placeCaret(el.firstChild, text.length); else _().placeCaret(el, 0);
  return { ed, el };
}

const type = (text) => { for (const ch of text) document.execCommand('insertText', false, ch); };
const enter = () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));

// The note as it is saved, without what plugins draw on it.
const shape = (ed) => ed.innerHTML.replace(/ (data-h\w+|style)="[^"]*"/g, '').replace(/&nbsp;/g, ' ');

// What is wrong with the note, if anything: something typed outside a line, an element in a place it can't be.
function broken(ed) {
  const wrong = [];
  for (const el of ed.querySelectorAll('ul, ol, table, tbody, tr')) {
    const allowed = { UL: /^(LI|UL|OL)$/, OL: /^(LI|UL|OL)$/, TABLE: /^TBODY$/, TBODY: /^TR$/, TR: /^TD$/ }[el.tagName];
    for (const n of el.childNodes) if (!allowed.test(n.nodeName)) wrong.push(`${n.nodeName} in ${el.tagName}`);
    if (!el.firstChild) wrong.push(`empty ${el.tagName}`);
  }
  for (const n of ed.childNodes) if (n.nodeType === 3 || /^(SPAN|B|BR|FONT|TD|LI)$/.test(n.nodeName)) wrong.push(`${n.nodeName} without a line`);
  const s = getSelection();
  const block = s.rangeCount && ed.contains(s.anchorNode) && _().blockOf(s.anchorNode);
  if (!block) wrong.push('the caret is in no line');
  else {
    const b = block.getBoundingClientRect();
    const view = document.getElementById('editor-scroll').getBoundingClientRect();
    if (!b.height || b.bottom > view.bottom + 1 || b.top < view.top - 1) wrong.push('the caret is out of sight');
  }
  return wrong;
}

test('nothing you type in is positioned or has a layer: WebKit loses it when emptied, or the caret in it', () => {
  const found = new Set();
  const look = (name) => {
    for (const el of N.editor.root().querySelectorAll('*')) {
      const c = getComputedStyle(el);
      if (c.position !== 'static' || c.float !== 'none') found.add(`${name}: ${el.tagName} is ${c.position}, float ${c.float}`);
      // The grid of a table with things drawn beside it, and a cell with something drawn in it: never empty.
      if (el.matches('.pr-habits > tbody, .pr-smart > tbody, [data-hbox], [data-hprog], [data-hpill], [data-hbar]')) continue;
      const layer = { contain: 'none', transform: 'none', perspective: 'none', filter: 'none', opacity: '1', willChange: 'auto', mixBlendMode: 'normal', isolation: 'auto' };
      for (const [k, v] of Object.entries(layer)) if (c[k] !== v) found.add(`${name}: ${el.tagName} has ${k} ${c[k]}`);
    }
  };
  for (const name of Object.keys(LINES)) for (const text of ['', 'text']) { openWith(name, text); P().tables.refresh(); look(name); }
  N.editor.mount(N.app.currentNote(), '<h1>x</h1>' + P().habitTableHtml());
  look('habits');
  eq([...found], []);
});

test('spaces stay spaces in every kind of line', () => {
  const lost = [];
  for (const name of Object.keys(LINES)) {
    const { el } = openWith(name, 'one');
    type(' two ');
    type('x');
    if (el.textContent.replace(/\u00a0/g, ' ') !== 'one two x' || /\u00a0/.test(el.textContent)) lost.push(`${name}: ${JSON.stringify(el.textContent)}`);
  }
  eq(lost, []);
});

test('emptying a line by selecting its text leaves the line, and typing goes on in it', () => {
  const wrong = [];
  for (const name of Object.keys(LINES)) {
    if (name === 'only cell') continue;  // WebKit's way: a table whose whole text is deleted goes
    const { ed, el } = openWith(name, 'some words');
    const r = document.createRange();
    r.selectNodeContents(el);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    document.execCommand('delete');
    type('new');
    const now = shape(ed);
    if (!el.isConnected || el.innerHTML !== 'new' || broken(ed).length) wrong.push(`${name}: ${broken(ed)} ${now}`);
  }
  eq(wrong, []);
});

// One of each sort: title and subheading go the way heading goes, dashed the way bullet does.
const COMMANDS = { heading: 'h2', body: 'div', mono: 'pre', quote: 'blockquote', bullet: 'li', checklist: 'li', numbered: 'li', bold: null, date: null, indent: null };
for (const [command, tag] of Object.entries(COMMANDS)) {
  test(`/${command} in every kind of line keeps the note whole and the caret in its line`, async () => {
    const wrong = [];
    const label = N.slash.all().find((c) => c.id === command).label;
    for (const name of Object.keys(LINES)) {
      for (const text of ['heading', 'quote', 'bullet'].includes(command) ? ['', 'word '] : ['']) {
        const { ed } = openWith(name, text);
        type('/');
        document.execCommand('insertText', false, label.toLowerCase());
        if (name === 'mono') continue;  // a "/" in code is a slash
        document.dispatchEvent(new Event('selectionchange'));  // the menu follows the typing; WebKit says so a moment later
        const active = () => { const l = document.querySelector('.slash-menu:not([hidden]) .menu-item.active .menu-label'); return l && l.textContent; };
        if (active() !== label) { wrong.push(`${name}: ${active()} in the menu`); N.editor.closeSlash(); continue; }
        enter();
        document.execCommand('insertText', false, 'typed');
        const at = `${name}${text && ' with text'}`;
        const problems = broken(ed);
        if (!shape(ed).includes('typed') || /\/[a-z]/.test(ed.textContent)) problems.push('the typed text is not there');
        const block = _().blockOf(getSelection().anchorNode);
        if (text && tag && !(block && block.textContent.replace(/\u00a0/g, ' ').startsWith('word typed'))) problems.push('typed in another place');
        if (tag && tag !== 'li' && !_().closestIn(getSelection().anchorNode, tag) && !(command === 'quote' && name === 'quote')) problems.push(`not a ${tag}`);
        if (isCell(name) && !_().closestIn(getSelection().anchorNode, 'td')) problems.push('the caret left the cell');
        if (/<\/(h\d|pre|blockquote)><br>/.test(ed.innerHTML)) problems.push('an empty line stayed behind');
        if (problems.length) wrong.push(`${at}: ${problems.join(', ')} ${shape(ed).slice(19)}`);
        N.editor.undo();
      }
      await wait(0);
    }
    eq(wrong, []);
  });
}

test('a line at the bottom of the window that becomes a title stays in sight', async () => {
  N.editor.mount(N.app.currentNote(), '<h1>First note</h1>' + '<div>line</div>'.repeat(60) + '<div><br></div>' + '<div>after</div>'.repeat(20));
  const ed = N.editor.root();
  ed.focus();
  const el = ed.children[61];
  _().placeCaret(el, 0);
  el.scrollIntoView({ block: 'end' });
  type('/title');
  enter();
  eq(broken(ed), []);
});

test('undoing the first change of a note puts the caret back in its line', () => {
  const { ed } = openWith('line', '');
  N.editor.setStyle('heading');
  N.editor.undo();
  eq(shape(ed), '<h1>First note</h1><div>above</div><div><br></div><div>below</div>');
  eq(broken(ed), []);
  eq(_().blockOf(getSelection().anchorNode), ed.children[2]);
});

test('undo puts the caret back in a line whose text is in pieces', () => {
  const { ed, el } = openWith('cell', 'one');
  el.append('two', 'three');  // as WebKit leaves it after Enter in a cell
  _().placeCaret(el.childNodes[1], 2);
  N.editor.changed();
  _().history().commit();
  type('x');
  N.editor.undo();
  const s = getSelection();
  eq([ed.querySelectorAll('td')[3].contains(s.anchorNode), s.anchorOffset], [true, 5]);
});

test('headings of a level look the same, bold or not, however they were made', () => {
  N.editor.mount(N.app.currentNote(), '<h1>First note</h1><h2>one</h2><h2><b>two</b></h2><div><b>three</b></div><ul><li>four <strong>x</strong></li></ul><div>five</div>');
  const ed = N.editor.root();
  ed.focus();
  const r = document.createRange();
  r.setStart(ed.children[3].firstChild.firstChild, 0);
  r.setEnd(ed.lastChild.firstChild, 4);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
  N.editor.setStyle('heading');
  eq(shape(ed), '<h1>First note</h1><h2>one</h2><h2><b>two</b></h2><h2><b>three</b></h2><h2>four <strong>x</strong></h2><h2>five</h2>');
  const looks = new Set(N.$$('h2, h2 *', ed).map((el) => { const c = getComputedStyle(el); return `${c.fontWeight} ${c.fontSize} ${c.color}`; }));
  eq(looks.size, 1, [...looks].join(' / '));
});

test('joining lines leaves nothing of the look they had, and a table stays out of it', () => {
  const press = (key) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  const join = (html, line, key = 'Backspace') => {
    N.editor.mount(N.app.currentNote(), '<h1>x</h1>' + html);
    const el = N.editor.root().querySelector(line);
    N.editor.root().focus();
    if (key === 'Backspace') _().placeCaret(el, 0); else _().placeCaret(el, el.childNodes.length);
    press(key);
    document.execCommand('insertText', false, '|');
    return shape(N.editor.root()).slice(10);
  };
  eq(join('<ul><li>one</li></ul><h2>Head</h2>', 'h2'), '<ul><li>one|Head</li></ul>');
  eq(join('<h2>Head</h2><div>text</div>', 'div'), '<h2>Head|text</h2>');
  eq(join('<ol><li>one</li></ol><div><br></div><ol><li>two</li></ol>', 'div'), '<ol><li>one|</li><li>two</li></ol>');
  eq(join('<div>text</div><ul><li>one</li><li>two</li></ul>', 'div', 'Delete'), '<div>text|one</div><ul><li>two</li></ul>');
  const table = '<table class="nt-table"><tbody><tr><td>a</td><td>b</td></tr></tbody></table>';
  eq(join(table + '<div>text</div>', 'div'), table.replace('b<', 'b|<') + '<div>text</div>');
  eq(join('<div>text</div>' + table, 'div', 'Delete'), '<div>text</div>' + table.replace('a<', '|a<'));
});

// WebKit stops the whole page here when the editor is a textbox (see mount in editor.js).
test('typing after a picture works with every character', async () => {
  const picture = '<img class="nt-img" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">';
  for (const line of ['<div class="here">€</div>', `<div class="here">${picture} €</div>`, `<ul><li class="here">${picture}€</li></ul>`,
    `<table class="nt-table"><tbody><tr><td class="here">${picture}€</td></tr></tbody></table>`]) {
    N.editor.mount(N.app.currentNote(), `<h1>x</h1><div>${picture}</div>${line}`);
    const ed = N.editor.root();
    ed.focus();
    const at = ed.querySelector('.here');
    _().placeCaret(at, at.childNodes.length);
    await N.call('testKey', 'a', false);
    document.execCommand('insertText', false, '–”');
    await N.call('testKey', 'BackSpace', false);
    await until(() => at.textContent.trim() === '€a–', 'the typed text');
  }
});
