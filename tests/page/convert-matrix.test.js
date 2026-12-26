// Every kind of line with every kind of text through what notes are copied, exported and saved with: none of the
// text is lost, and doing it twice changes nothing more (see matrix.js).

const C = N.convert;
const E = N.editor;
const parse = (html) => { const el = document.createElement('div'); el.innerHTML = html; return el; };
const letters = (s) => s.replace(/\s/g, '');
const ODD = {
  '* and _': 'a *b* _c_ **d** __e__', 'a # at the start': '# no heading', 'a dash at the start': '- no list', 'a number at the start': '1. no list',
  'a plus': '+ no list', 'a quote sign': '&gt; no quote', backslashes: 'a\\b \\* \\\\', backticks: 'a `b` ``c``', tags: '&lt;b&gt;no&lt;/b&gt; &amp;amp; &amp;lt;', pipes: 'a | b || c',
  'three dashes': '---', brackets: '[a](b) [c] ![d](e)', 'an address': 'https://example.org/a_b_c?d=*e*', tilde: '~~a~~ ~b~', 'a break': 'one<br>two', 'two breaks': 'one<br><br>two',
  spaces: 'one&nbsp;&nbsp;two', 'nested look': '<b>a<i>b</i></b><i>c</i>', 'look in a word': 'a<b>b</b>c', 'space in bold': 'a<b> b </b>c', 'right to left': 'שלום עולם', combined: 'e\u0301 👨‍👩‍👧 🇧🇪',
  ...M.TEXTS,
};

async function everyNote(report, fn) {
  for (const name of Object.keys(M.LINES)) {
    for (const [kind, text] of Object.entries(ODD)) await report(`${name}, ${kind}`, fn(`<h1>First</h1>${M.LINES[name].replace('@', text)}`, name, kind));
  }
}

M.matrix('copying keeps every kind of line as it is', (report) => everyNote(report, (html) => {
  const once = C.sanitize(html);
  const twice = C.sanitize(once);
  if (letters(parse(once).textContent) !== letters(parse(html).textContent)) return `text lost\n      ${html}\n   => ${once}`;
  if (M.broken(parse(once)).length) return `${M.broken(parse(once))}\n      ${html}\n   => ${once}`;
  return once === twice ? '' : `twice is not once\n      ${once}\n   => ${twice}`;
}));

// Not the texts that are Markdown themselves: they are exported as they were typed. Nor bold and italic that
// touch: their asterisks run together.
const MARKDOWN = /[*_#`~\\[]|^(1\.|[-+]) |^&gt;|^---$|</;
M.matrix('Markdown and back keeps the text of every kind of line, each on its own line', (report) => everyNote(report, (html, name, kind) => {
  if (kind === 'nested look' || MARKDOWN.test(ODD[kind].replace(/<\/?[bia]\b[^>]*>|<br>/g, ''))) return '';
  const md = C.toMarkdown(parse(html));
  const back = C.markdownToHtml(md);
  const [want, got] = [parse(html), parse(back)].map((el) => letters(el.textContent));
  if (want !== got) return `the text is "${got}", not "${want}"\n      ${html}\n   => ${JSON.stringify(md)} => ${back}`;
  const words = ['First', 'above', 'below', 'deep', ...(kind === 'plain' ? ['one two'] : [])];
  const joined = md.split('\n').find((l) => l[0] !== '|' && words.filter((w) => l.includes(w)).length > 1);
  if (joined) return `lines run together: ${joined}\n      ${html}\n   => ${JSON.stringify(md)}`;
  const same = (t) => t.replace(/ +/g, ' ');
  const again = C.toMarkdown(parse(C.sanitize(back)));
  return same(md) === same(again) ? '' : `twice is not once\n      ${JSON.stringify(md)}\n   => ${JSON.stringify(again)}`;
}));

M.matrix('opening and saving leaves every kind of line as it is', (report) => everyNote(report, (html) => {
  E.mount(N.app.currentNote(), html);
  const ed = E.root();
  const saved = E.serialize();
  const line = [...saved.plain].join('');
  if (letters(line) !== letters(parse(html.replace(/<br>/g, ' ')).textContent)) return `the plain text is "${line}"\n      ${html}`;
  const first = ed.innerHTML;
  E.mount(N.app.currentNote(), saved.body);
  return E.root().innerHTML === first && E.serialize().body === saved.body ? '' : `another note\n      ${first}\n   => ${E.root().innerHTML}`;
}));

M.matrix('text as text or as HTML keeps every character', async (report) => {
  // Text that starts like a list becomes one, and a heading's # goes.
  const lines = Object.values(ODD).map((h) => parse(h.replace(/<br>/g, '\n')).textContent).filter((t) => !/^([-+*#>]|\d+\.) |^---$/.test(t));
  for (const a of lines) {
    for (const b of lines) {
      const got = parse(C.plainToHtml(`${a}\n${b}`)).textContent;
      await report(`${a} / ${b}`, letters(got) === letters(a + b) ? '' : `it is "${got}"`);
    }
  }
});
