// Each key on each kind of line, with each kind of text, at its start, in it and at its end (see matrix.js).

const typed = (letter) => ({ text, at: [at] }) => ({ text: text.slice(0, at) + letter + text.slice(at), at: [at + letter.length, at + letter.length] });
const kept = ({ text, at }) => ({ text, at });
M.key('Q', typed('Q'));
M.key('space', typed(' '));
M.key('Enter', kept);
M.key('Shift+Enter', kept);
