// For the matrix tests (*-matrix.test.js), loaded before them: every kind of line, every kind of text on it, and
// what has to be true of a note after any edit. A test there is a loop over all of these; it prints the cases
// that go wrong, each with the note before and after.
(function () {
  const M = (window.M = {});
  const E = N.editor;
  const I = E.internals;

  // ------------------------------------------------------------- notes

  M.PICTURE = '<img class="nt-img" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">';
  const table = (row) => `<table class="nt-table"><tbody><tr>${row}</tr><tr><td>c</td><td>d</td></tr></tbody></table>`;
  M.CELL = table('<td>a</td><td>b</td>');
  // @ is the line it is about; the lines around it differ on purpose.
  M.LINES = {
    'a line': '<div>above</div><div>@</div><div>below</div>',
    'the only line': '<div>@</div>',
    'a title': '<div>above</div><h1>@</h1><div>below</div>',
    'a heading': '<div>above</div><h2>@</h2><div>below</div>',
    'a subheading': '<h2>above</h2><h3>@</h3><h2>below</h2>',
    'mono text': '<div>above</div><pre>@</pre><div>below</div>',
    'a quote': '<div>above</div><blockquote>@</blockquote><div>below</div>',
    'a line in a quote': '<blockquote><div>above</div><div>@</div><div>below</div></blockquote>',
    'a heading in a quote': '<blockquote><h2>@</h2></blockquote><div>below</div>',
    'a bullet': '<ul><li>above</li><li>@</li><li>below</li></ul>',
    'the first bullet': '<div>above</div><ul><li>@</li><li>below</li></ul>',
    'the last bullet': '<ul><li>above</li><li>@</li></ul><div>below</div>',
    'the only bullet': '<div>above</div><ul><li>@</li></ul><div>below</div>',
    'a dashed item': '<ul class="dashed"><li>above</li><li>@</li></ul>',
    'a checklist item': '<ul class="checklist"><li class="checked">above</li><li>@</li><li>below</li></ul>',
    'a checked item': '<ul class="checklist"><li>above</li><li class="checked">@</li></ul><div>below</div>',
    'a numbered item': '<ol><li>above</li><li>@</li><li>below</li></ol>',
    'a nested item': '<ul><li>above</li><ul><li>@</li><li>below</li></ul></ul>',
    'an item two deep': '<ol><li>above</li><ol><li>a</li><ol><li>@</li></ol></ol><li>below</li></ol>',
    'an item with items': '<ul><li>@</li><ul><li>below</li></ul></ul>',
    'an item after nested ones': '<ul><li>above</li><ul><li>deep</li></ul><li>@</li></ul>',
    'a list in a quote': '<blockquote><ul><li>above</li><li>@</li></ul></blockquote><div>below</div>',
    'the first cell': `<div>above</div>${table('<td>@</td><td>b</td>')}<div>below</div>`,
    'the second cell': `<div>above</div>${table('<td>a</td><td>@</td>')}<div>below</div>`,
    'the only cell': '<div>above</div><table class="nt-table"><tbody><tr><td>@</td></tr></tbody></table><div>below</div>',
    'a line in a cell': table('<td><div>above</div><div>@</div></td><td>b</td>'),
    'a bullet in a cell': table('<td><ul><li>above</li><li>@</li></ul></td><td>b</td>'),
    'a callout': '<div>above</div><div class="pr-callout">@</div><div>below</div>',
    'the head of a toggle': '<div class="pr-toggle"><div class="pr-toggle-head">@</div><div>below</div></div><div>z</div>',
    'a line in a toggle': '<div class="pr-toggle"><div class="pr-toggle-head">above</div><div>@</div></div><div>below</div>',
    'under a list': '<ul><li>above</li></ul><div>@</div><div>below</div>',
    'above a list': '<div>above</div><div>@</div><ul><li>below</li></ul>',
    'between lists': '<ul><li>above</li></ul><div>@</div><ol><li>below</li></ol>',
    'under a nested list': '<ul><li>above</li><ul><li>deep</li></ul></ul><div>@</div>',
    'under a table': `${M.CELL}<div>@</div><div>below</div>`,
    'above a table': `<div>above</div><div>@</div>${M.CELL}<div>below</div>`,
    'between tables': `${M.CELL}<div>@</div>${M.CELL}<div><br></div>`,
    'under a divider': '<div>above</div><hr><div>@</div><div>below</div>',
    'above a divider': '<div>above</div><div>@</div><hr><div>below</div>',
    'under a quote': '<blockquote>above</blockquote><div>@</div><blockquote>below</blockquote>',
    'under a picture': `<div>${M.PICTURE}</div><div>@</div><div>${M.PICTURE}</div>`,
    'under an empty line': '<div><br></div><div>@</div><div><br></div>',
    'under a heading': '<h2>above</h2><div>@</div><h3>below</h3>',
    'under mono text': '<pre>above</pre><div>@</div><pre>below</pre>',
    'under a callout': '<div class="pr-callout">above</div><div>@</div><div class="pr-callout">below</div>',
  };
  M.TEXTS = {
    empty: '<br>',
    plain: 'one two',
    bold: '<b>one</b> two',
    'all bold': '<b>one two</b>',
    'bold at the end': 'one <b><i>two</i></b>',
    link: 'one <a href="https://example.org">two</a> x',
    characters: 'é€–😀”',
    'one letter': 'x',
  };

  // The note with the line, the caret (or selection) at from..to letters into it.
  M.open = function (html) {
    E.mount(N.app.currentNote(), `<h1>First</h1>${html.replace('@', '<br>')}`);
    E.root().focus();
    return E.root();
  };
  M.line = function (name, text, top = '<h1>First</h1>') {
    const mark = '\u2063';  // finds the line back, whatever it is
    const ed = document.createElement('div');
    ed.innerHTML = `${top}${M.LINES[name].replace('@', `<i id="here">${mark}</i>`)}`;
    const here = ed.querySelector('#here').parentElement;
    here.id = 'here';
    here.innerHTML = text;
    E.mount(N.app.currentNote(), ed.innerHTML);
    const line = E.root().querySelector('#here');
    line.removeAttribute('id');
    I.history().stack[0].html = E.root().innerHTML;
    E.root().focus();
    return line;
  };
  // A place in a line: so many letters in.
  M.point = function (line, at) {
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let last = null;
    for (let t = walker.nextNode(); t; t = walker.nextNode()) { if (at <= t.length) return [t, at]; at -= t.length; last = t; }
    return last ? [last, last.length] : [line, 0];
  };
  M.caret = (line, at) => I.placeCaret(...M.point(line, at));
  M.select = function (from, at, to, end) {
    const r = document.createRange();
    r.setStart(...M.point(from, at));
    r.setEnd(...M.point(to, end));
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  };

  // ------------------------------------------------------ what it is now

  const strip = (text) => text.replace(/[\n\t\u200b]/g, '').replace(/\u00a0/g, ' ');
  M.text = (el = E.root()) => strip(el.textContent);
  M.shape = () => E.root().innerHTML.replace(/ (data-h\w+|style)="[^"]*"/g, '').replace(/ class=""/g, '').replace(/&nbsp;/g, ' ');
  M.where = function () {
    const s = getSelection();
    if (!s.rangeCount || !E.root().contains(s.anchorNode)) return null;
    const { startContainer, startOffset, endContainer, endOffset } = s.getRangeAt(0);
    return [[startContainer, startOffset], [endContainer, endOffset]].map(([node, offset]) => {
      const r = document.createRange();
      r.selectNodeContents(E.root());
      r.setEnd(node, offset);
      return strip(r.toString()).length;
    });
  };
  M.inLine = () => { const s = getSelection(); return s.rangeCount && I.blockOf(s.anchorNode); };

  // ------------------------------------------------------------- edits

  M.press = (key, mods = {}) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods }));
  function erase(command, inputType) {
    if (E.root().dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }))) document.execCommand(command);
  }
  // As the keyboard does it: the app's own handling first, WebKit's when it leaves the key alone.
  M.KEYS = {
    Enter: () => M.press('Enter') && document.execCommand('insertParagraph'),
    'Shift+Enter': () => M.press('Enter', { shiftKey: true }) && document.execCommand('insertLineBreak'),
    Backspace: () => M.press('Backspace') && erase('delete', 'deleteContentBackward'),
    Delete: () => M.press('Delete') && erase('forwardDelete', 'deleteContentForward'),
    Tab: () => M.press('Tab') && document.execCommand('insertText', false, '\t'),
    'Shift+Tab': () => M.press('Tab', { shiftKey: true }),
    Q: () => M.press('Q') && document.execCommand('insertText', false, 'Q'),
    space: () => M.press(' ') && document.execCommand('insertText', false, ' '),
    cut: () => erase('delete', 'deleteByCut'),
  };
  M.paste = function (html, plain = '') {
    const data = new DataTransfer();
    if (html) data.setData('text/html', html);
    if (plain) data.setData('text/plain', plain);
    const e = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    I.blockOf(getSelection().anchorNode).dispatchEvent(e);
  };
  M.STYLES = { title: 'H1', heading: 'H2', subheading: 'H3', body: 'DIV', mono: 'PRE' };
  M.LISTS = ['bullet', 'dashed', 'numbered', 'checklist'];
  M.INLINE = ['bold', 'italic', 'underline', 'strike', 'superscript', 'subscript'];

  // ------------------------------------------------- what is always true

  const HOLDS = { UL: /^(LI|UL|OL)$/, OL: /^(LI|UL|OL)$/, TABLE: /^(TBODY|COLGROUP)$/, TBODY: /^TR$/, TR: /^TD$/ };
  M.broken = function (ed = E.root()) {
    const wrong = [];
    for (const el of ed.querySelectorAll('ul, ol, table, tbody, tr')) {
      if (!el.firstChild) wrong.push(`an empty ${el.tagName}`);
      for (const n of el.childNodes) if (!HOLDS[el.tagName].test(n.nodeName)) wrong.push(`${n.nodeName} in ${el.tagName}`);
    }
    for (const n of ed.childNodes) if (!/^(DIV|H1|H2|H3|PRE|BLOCKQUOTE|UL|OL|TABLE|HR)$/.test(n.nodeName)) wrong.push(`${n.nodeName} without a line`);
    if (ed.querySelector('span[style]')) wrong.push('text with a look of its own');
    if (/<(h\d|div|li|pre|blockquote|ul|ol|td|b|i|a)( [^>]*)?><\/\1>/.test(ed.innerHTML)) wrong.push('an element with nothing in it');
    if (ed.querySelector(':is(h1, h2, h3, pre) :is(div, ul, ol, h1, h2, h3, pre, blockquote, table), li :is(h1, h2, h3, div, pre, table)')) wrong.push('a line in a line');
    return wrong;
  };

  // Does the edit, and says what is wrong after it. what(before) gives more to check: { text, at } as they have to
  // be now. Undo has to give the note back as it was, redo the edit, and saving and opening it the same note.
  M.edit = function (doIt, what = () => ({}), { reload = true } = {}) {
    const start = { shape: M.shape(), text: M.text(), at: M.where() };
    I.history().commit();
    doIt();
    const after = M.shape();
    const text = M.text();
    const at = M.where();
    const wrong = M.broken();
    const { text: wantText, at: wantAt, also } = what(start);
    if (wantText !== undefined && text !== wantText) wrong.push(`the text is "${text}", not "${wantText}"`);
    if (!at || !M.inLine()) wrong.push('the caret is in no line');
    else if (wantAt !== undefined && String(at) !== String(wantAt)) wrong.push(`the caret is at ${at}, not ${wantAt}`);
    if (also) wrong.push(...[also()].flat().filter(Boolean));
    if (reload) {
      const saved = E.serialize().body;
      const again = document.createElement('div');
      again.innerHTML = N.convert.sanitize(saved);
      if (M.text(again).replace(/ /g, '') !== text.replace(/ /g, '')) wrong.push('text is lost when it is copied');
      if (M.broken(again).length && !M.broken().length) wrong.push('broken when it is copied');
      again.innerHTML = saved;
      if (again.innerHTML !== saved) wrong.push('another note when it is opened again');
    }
    I.history().commit();
    const steps = I.history().index;
    for (let i = 0; i < steps; i++) E.undo();
    if (M.shape() !== start.shape) wrong.push(`undo gives ${M.shape()}`);
    for (let i = 0; i < steps; i++) E.redo();
    if (M.shape() !== after) wrong.push(`redo gives ${M.shape()}`);
    return wrong.length ? `${wrong.join('; ')}\n      ${start.shape} @${start.at}\n   => ${after} @${at}` : '';
  };

  // A test over many cases: run(report) calls report(name, what is wrong) for each.
  M.matrix = function (name, run) {
    test(name, async () => {
      const bad = [];
      let count = 0;
      let last = performance.now();
      await run(async (label, wrong) => {
        count++;
        if (wrong) bad.push(`${label}: ${wrong}`);
        if (performance.now() - last > 100) { await wait(0); last = performance.now(); }
      });
      N.send('log', `CASES ${count} ${name}`);
      assert(count > 0, 'no cases');
      if (bad.length) { N.send('log', `BAD ${JSON.stringify(bad)}`); throw new Error(`${bad.length} of ${count} cases: ${bad.slice(0, 4).join(' | ').replace(/\n/g, ' ')}`); }
    });
  };
  // A test of one command on every kind of line, at a caret and over the whole line.
  M.command = function (name, run, check = () => []) {
    M.matrix(`${name} on every kind of line`, async (report) => {
      for (const kind of Object.keys(M.LINES)) {
        for (const text of ['empty', 'plain', 'bold', 'link', 'one letter']) {
          const length = M.length(M.TEXTS[text]);
          for (const [from, to] of length ? [[0, 0], [length, length], [0, length]] : [[0, 0]]) {
            const line = M.line(kind, M.TEXTS[text]);
            M.select(line, from, line, to);
            await report(`${kind}, ${text}, ${from}-${to}`, M.edit(run, ({ text: t, at }) => ({ text: t, at, also: () => check(kind, line) })));
          }
        }
      }
    });
  };
  // A test of one thing done to a selection from each kind of line to each other kind, with things between them.
  const PARTS = {
    line: '<div id="@">one @</div>', heading: '<h2 id="@">one <b>@</b></h2>', mono: '<pre id="@">one @</pre>', quote: '<blockquote id="@">one @</blockquote>',
    'line in a quote': '<blockquote><div>q</div><div id="@">one @</div><div>r</div></blockquote>',
    bullet: '<ul><li>q</li><li id="@">one @</li><li>r</li></ul>', numbered: '<ol><li id="@">one @</li></ol>',
    check: '<ul class="checklist"><li id="@" class="checked">one <i>@</i></li><li>r</li></ul>',
    nested: '<ul><li>q</li><ul><li id="@">one @</li></ul><li>r</li></ul>', callout: '<div class="pr-callout" id="@">one @</div>',
    'last nested': '<ul><li>q</li><ul><li>p</li><li id="@">one @</li></ul></ul>', empty: '<div id="@"><br></div>',
  };
  const BETWEEN = { nothing: '', table: M.CELL, 'a line and a divider': '<div>mid</div><hr>', list: '<ul><li>mid</li><ul><li>deep</li></ul></ul>', picture: `<div>${M.PICTURE}</div>` };

  M.selection = function (name, run, what, between = Object.keys(BETWEEN)) {
    M.matrix(`${name} over a selection from every kind of line to every other`, async (report) => {
      for (const mid of between) {
        for (const a of Object.keys(PARTS)) {
          for (const b of Object.keys(PARTS)) {
            for (const [i, j] of [[1, 2], [0, 5]]) {
              E.mount(N.app.currentNote(), `<h1>First</h1>${PARTS[a].replace(/@/g, 'A')}${BETWEEN[mid]}${PARTS[b].replace(/@/g, 'B')}<div>end</div>`);
              const [from, to] = ['A', 'B'].map((id) => E.root().querySelector(`#${id}`));
              from.removeAttribute('id');
              to.removeAttribute('id');
              E.internals.history().stack[0].html = E.root().innerHTML;
              E.root().focus();
              M.select(from, i, to, j);
              await report(`${a} to ${b}, ${mid} between, ${i}-${j}`, M.edit(run, what));
            }
          }
        }
      }
    });
  };
  // Tests of pasting every kind of clipboard on every kind of line: no text of it or of the note is lost.
  const CLIPS = {
    word: ['pasted'], bold: ['<b>pasted</b>'], link: ['<a href="https://example.org/x">pasted</a>'], 'plain text': [null, 'pasted'],
    'two plain lines': [null, 'pasted\nmore'], 'plain with an empty line': [null, 'pasted\n\nmore'], 'windows lines': [null, 'pasted\r\nmore\r\n'],
    address: [null, 'https://example.org/a?b=1&c=2'], 'a table as text': [null, 'pasted\tb\nc\td'],
    'one paragraph': ['<p>pasted</p>'], paragraphs: ['<p>pasted</p><p>more</p>'], heading: ['<h2>pasted</h2>'], 'heading and text': ['<h2>pasted</h2><p>more</p>'],
    bullets: ['<ul><li>pasted</li><li>more</li></ul>'], 'one bullet': ['<ul><li>pasted</li></ul>'],
    'nested bullets': ['<ul><li>pasted<ul><li>more</li></ul></li><li>last</li></ul>'], numbered: ['<ol><li><p>pasted</p></li><li><p>more</p></li></ol>'],
    table: ['<table><tr><td>pasted</td><td>more</td></tr></table>'], 'text and table': ['<p>pasted</p><table><tr><th>more</th></tr></table>'],
    'table with lists': ['<table><tr><td><ul><li>pasted</li></ul></td></tr></table>'],
    quote: ['<blockquote>pasted</blockquote>'], code: ['<pre>pasted\n  more</pre>'], divider: ['<p>pasted</p><hr><p>more</p>'],
    'styled spans': ['<span style="font-size:30px;font-weight:700">pasted</span><span style="color:red"> more</span>'],
    'Google Docs': ['<b style="font-weight:normal" id="docs-internal-guid-1"><p dir="ltr"><span style="font-weight:700">pasted</span></p><ul><li dir="ltr"><p>more</p></li></ul></b>'],
    'Word': ['<html><body><!--StartFragment--><p class="MsoNormal">pasted<o:p></o:p></p><p class="MsoNormal">more</p><!--EndFragment--></body></html>'],
    'text and blocks': ['pasted<div>more</div>last'], script: ['pasted<script>bad()</' + 'script><img src=x onerror=bad()>'],
    characters: [null, '€ – 😀 ‘é’'], emoji: ['<p>😀👨‍👩‍👧</p><p>é</p>'], 'deep divs': ['<div><div><div>pasted</div></div><div>more</div></div>'],
  };
  const letters = (s) => [...s.replace(/\s/g, '')].sort().join('');

  M.pasting = function (half) {
    for (const [clip, [html, plain = '']] of Object.entries(CLIPS).filter((_, i) => i % 2 === half)) {
      const probe = document.createElement('div');
      probe.innerHTML = html ? N.convert.sanitize(html) : '';
      const adds = html ? probe.textContent : plain;
      M.matrix(`pasting ${clip} on every kind of line`, async (report) => {
        for (const name of Object.keys(M.LINES)) {
          for (const [text, from, to] of [['empty', 0, 0], ['plain', 0, 0], ['plain', 3, 3], ['plain', 7, 7], ['bold', 1, 5]]) {
            const line = M.line(name, M.TEXTS[text]);
            M.select(line, from, line, to);
            await report(`${name}, ${text}, ${from}-${to}`, M.edit(() => M.paste(html, plain), ({ text: t, at }) => ({
              also: () => (letters(M.text()) === letters(t.slice(0, at[0]) + adds + t.slice(at[1])) ? '' : `the text is "${M.text()}"`),
            })));
          }
        }
      });
    }
  };
  // A test of a key on every kind of line, at its start, in it and at its end.
  const PLACES = (n) => (n > 1 ? [0, 1, n] : n ? [0, n] : [0]);

  M.key = function (key, what, { lines = Object.keys(M.LINES), texts = Object.keys(M.TEXTS) } = {}) {
    M.matrix(`${key} on every kind of line`, async (report) => {
      for (const name of lines) {
        for (const text of texts) {
          const length = M.length(M.TEXTS[text]);
          for (const at of PLACES(length)) {
            const line = M.line(name, M.TEXTS[text]);
            M.caret(line, at);
            await report(`${name}, ${text}, at ${at}`, M.edit(M.KEYS[key], (was) => what(was, { name, text, at, length })));
          }
        }
      }
    });
  };
  M.length = (text) => { const el = document.createElement('div'); el.innerHTML = text; return el.textContent.length; };
})();
