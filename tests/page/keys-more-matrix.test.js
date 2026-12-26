// Tab, Backspace and Delete, as in keys-matrix.test.js (see matrix.js).

const kept = ({ text, at }) => ({ text, at });
M.key('Tab', kept, { lines: Object.keys(M.LINES).filter((n) => /item|bullet|a list in/.test(n) && !/cell/.test(n)) });
M.key('Shift+Tab', kept, { lines: Object.keys(M.LINES).filter((n) => /item|bullet|a list in/.test(n) && !/cell/.test(n)) });
// In the text one character goes; at the edge of a line no text does.
const LAST = { characters: 1 };
M.key('Backspace', ({ text, at: [at] }, c) => {
  if (!c.at) return { text, at: [at, at] };
  return { text: text.slice(0, at - (LAST[c.text] || 1)) + text.slice(at) };
});
M.key('Delete', ({ text, at: [at] }, c) => {
  if (c.at === c.length) return { text, at: /above a table|between tables/.test(c.name) ? undefined : [at, at] };
  return { text: text.slice(0, at) + text.slice(at + 1), at: [at, at] };
});
