// Bold, italic and so on, and a colour, on each kind of line; and typing after it (see matrix.js).

const E = N.editor;

for (const kind of M.INLINE) {
  M.matrix(`${kind} on every kind of line`, async (report) => {
    for (const name of Object.keys(M.LINES)) {
      for (const text of ['plain', 'bold', 'all bold', 'link', 'characters']) {
        const length = M.length(M.TEXTS[text]);
        const line = M.line(name, M.TEXTS[text]);
        M.select(line, 0, line, length);
        await report(`${name}, ${text}, on`, M.edit(() => E.toggleInline(kind), (was) => ({ text: was.text, at: was.at })));
        const twice = M.line(name, M.TEXTS[text]);
        M.select(twice, 1, twice, 3);
        await report(`${name}, ${text}, on and off`, M.edit(() => { E.toggleInline(kind); E.toggleInline(kind); }, (was) => ({ text: was.text, at: was.at })));
        const caret = M.line(name, M.TEXTS[text]);
        M.caret(caret, length);
        await report(`${name}, ${text}, typing`, M.edit(() => { E.toggleInline(kind); M.KEYS.Q(); }, ({ text: t, at: [at] }) => ({ text: `${t.slice(0, at)}Q${t.slice(at)}` })));
      }
    }
  });
}
M.matrix('a colour on every kind of line', async (report) => {
  for (const name of Object.keys(M.LINES)) {
    const line = M.line(name, 'one two');
    M.select(line, 0, line, 3);
    const wrong = M.edit(() => E.setColor('#ff0000'), (was) => ({ text: was.text, at: was.at }));
    await report(name, wrong.replace(/^text with a look of its own(; |\n.*\n.*$)/, ''));
  }
});
