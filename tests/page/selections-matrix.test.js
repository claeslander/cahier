// A selection from each kind of line to each other kind: deleting it, typing over it, cutting, Enter (see matrix.js).

const gone = (typed = '') => ({ text, at: [from, to] }) => ({ text: text.slice(0, from) + typed + text.slice(to), at: [from + typed.length, from + typed.length] });
M.selection('Backspace', M.KEYS.Backspace, gone());
M.selection('typing', M.KEYS.Q, gone('Q'), ['nothing', 'table']);
M.selection('cutting', M.KEYS.cut, gone(), ['nothing']);
M.selection('Enter', M.KEYS.Enter, gone(), ['nothing']);
