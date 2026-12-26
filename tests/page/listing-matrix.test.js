// Each kind of list, and moving in and out, on each kind of line, at a caret and over the whole line (see matrix.js).

const E = N.editor;

for (const list of M.LISTS) M.command(list, () => E.toggleList(list));
M.command('indent', () => E.indent());
M.command('outdent', () => E.outdent());
