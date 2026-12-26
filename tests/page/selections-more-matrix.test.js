// A selection from each kind of line to each other kind: styles, lists, quotes, in and out (see matrix.js).

const E = N.editor;
const kept = ({ text, at }) => ({ text, at });
for (const style of ['heading', 'body', 'mono']) M.selection(style, () => E.setStyle(style), kept, ['nothing', 'list']);
for (const list of M.LISTS) M.selection(list, () => E.toggleList(list), kept, ['nothing', 'list']);
M.selection('quote', () => E.toggleQuote(), kept, ['nothing', 'list']);
M.selection('indent', () => E.indent(), kept, ['nothing']);
M.selection('outdent', () => E.outdent(), kept, ['nothing']);
