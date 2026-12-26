// Each style, and quotes, on each kind of line, at a caret and over the whole line (see matrix.js).

const E = N.editor;

const here = (selector) => E.internals.closestIn(getSelection().anchorNode, selector);
for (const [style, tag] of Object.entries(M.STYLES)) {
  M.command(style, () => E.setStyle(style), () => {
    if (style === 'body') return here('h1, h2, h3, pre, li') ? 'still another style' : '';
    return here(tag) ? '' : `no ${style} here`;
  });
}
M.command('quote', () => E.toggleQuote());
