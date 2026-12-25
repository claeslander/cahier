// Smart table (Productivity): a table whose columns have a type. A checkbox column has boxes, a status is
// picked from a menu and shown as a label, a date is picked, a number is added up, progress has a bar; under
// the table are the totals. The icon before a column's name opens its menu: its type, and sorting.
//
// The type is a class on the column's name (pr-col-status); the cells hold plain text, so changing a type
// never changes what is in them.
(function (N) {
  const P = N.productivity;
  const T = P.tables;
  const { set, setVar, state, edit } = T;
  const ID = 'io.github.claeslander.cahier.productivity';
  const CLS = 'pr-smart';

  const TYPES = [
    { id: 'text', label: 'Text', icon: 'textBody' },
    { id: 'check', label: 'Checkbox', icon: 'checklist' },
    { id: 'status', label: 'Status', icon: 'status' },
    { id: 'date', label: 'Date', icon: 'calendar' },
    { id: 'number', label: 'Number', icon: 'number' },
    { id: 'progress', label: 'Progress', icon: 'progress' },
  ];
  const colClass = (type) => `pr-col-${type}`;
  for (const t of TYPES) if (t.id !== 'text') N.convert.allowClass(colClass(t.id));

  // The statuses in the menu, and what else is read as one of them. Any other text is a status of its own.
  const STATUSES = [
    { id: 'todo', label: 'To do', re: /^(to ?-?do|te doen|open|not started)$/i },
    { id: 'busy', label: 'Busy', re: /^(busy|bezig|doing|in progress)$/i },
    { id: 'done', label: 'Done', re: /^(done|klaar|gedaan|finished|\u2713)$/i },
  ];
  const statusOf = (text) => STATUSES.find((s) => s.re.test(text));

  const textOf = (td) => (td ? td.textContent.trim() : '');
  const typeOf = (head) => {
    const type = head && TYPES.find((t) => head.classList.contains(colClass(t.id)));
    return type ? type.id : 'text';
  };
  // The row with the names: the first one, unless a row was added above it.
  const headRow = (table) => Array.from(table.rows).find((tr) => Array.from(tr.cells).some((td) => typeOf(td) !== 'text')) || table.rows[0];
  const bodyRows = (table) => { const head = headRow(table); return Array.from(table.rows).filter((tr) => tr !== head); };
  const headOf = (td) => headRow(td.closest('table')).cells[td.cellIndex];
  const isHead = (td) => td.parentElement === headRow(td.closest('table'));

  // ----------------------------------------------------------- numbers

  // "€ 1.234,50" or "5 km": its value, its decimals, what is around it, and whether it has a decimal comma. A lone mark
  // before exactly three digits groups thousands, except after a zero ("0.125").
  P.parseNumber = function (text) {
    const m = /^([^\d-]*)(-?)\s*(\d[\d.,\s]*)(.*)$/.exec(text.trim());
    if (!m) return null;
    const digits = m[3].trim().replace(/\s/g, '');
    const last = Math.max(digits.lastIndexOf('.'), digits.lastIndexOf(','));
    const marks = digits.replace(/\d/g, '');
    const thousands = new Set(marks).size === 1 && /^[1-9]\d{0,2}([.,]\d{3})+$/.test(digits);
    const decimals = last >= 0 && !thousands;
    const whole = (decimals ? digits.slice(0, last) : digits).replace(/[.,]/g, '');
    const places = decimals ? digits.length - last - 1 : 0;
    const value = Number(whole + (decimals ? '.' + digits.slice(last + 1) : ''));
    return { value: m[2] ? -value : value, places, before: m[1].trim(), after: m[4].trim(), comma: decimals ? digits[last] === ',' : thousands && digits[last] === '.' };
  };

  // The sum, with what is around the numbers when that is the same for all of them.
  function sum(numbers) {
    const total = numbers.reduce((n, x) => n + x.value, 0);
    const same = (key) => (numbers.every((x) => x[key] === numbers[0][key]) ? numbers[0][key] : '');
    const places = Math.min(6, Math.max(...numbers.map((x) => x.places)));
    const shown = new Intl.NumberFormat(numbers.some((x) => x.comma) ? 'nl-BE' : 'en-GB', { minimumFractionDigits: places, maximumFractionDigits: places }).format(total);
    return [same('before'), shown, same('after')].filter(Boolean).join(' ').replace(' %', '%');
  }

  // ----------------------------------------------------------- drawing

  // What is under a column, from its filled rows.
  function total(type, cells) {
    const filled = cells.filter((td) => textOf(td));
    const numbers = type === 'number' || type === 'progress' ? filled.map((td) => P.parseNumber(textOf(td))).filter(Boolean) : [];
    if (type === 'check') return cells.length ? `${filled.filter((td) => state(td) !== 'rest').length} of ${cells.length}` : null;
    if (type === 'status' && filled.length) return `${filled.filter((td) => (statusOf(textOf(td)) || {}).id === 'done').length} of ${filled.length} done`;
    if (type === 'number' && numbers.length) return sum(numbers);
    if (type === 'progress' && numbers.length) return `avg ${Math.round(numbers.reduce((n, x) => n + x.value, 0) / numbers.length)}%`;
    return null;
  }

  // A status that isn't one of the three keeps one of a few colours, by its text.
  const hueOf = (text) => (statusOf(text) || { id: 'own' + (Array.from(text.toLowerCase()).reduce((n, ch) => n + ch.codePointAt(0), 0) % 4) }).id;

  function decorateCell(td, type) {
    const text = textOf(td);
    const percent = type === 'progress' && P.parseNumber(text);
    set(td, 'data-htype', null);
    set(td, 'data-hstat', null);
    set(td, 'data-hcell', type);
    set(td, 'data-hbox', type === 'check' && state(td) !== 'text' && state(td));
    set(td, 'data-hpill', type === 'status' && text);
    set(td, 'data-hhue', type === 'status' && text && hueOf(text));
    set(td, 'data-hbar', !!percent && '');
    setVar(td, '--hp', percent ? N.clamp(percent.value, 0, 100) + '%' : null);
  }

  function decorate(table) {
    const head = headRow(table);
    const rows = bodyRows(table);
    const filled = rows.filter((tr) => textOf(tr));
    let totals = 0;
    for (const td of head.cells) {
      const type = typeOf(td);
      decorateCell(td, null);
      const under = total(type, filled.map((tr) => tr.cells[td.cellIndex]).filter(Boolean));
      set(td, 'data-htype', type);
      set(td, 'data-hstat', under);
      if (under) totals = 1;
    }
    for (const tr of rows) for (const td of tr.cells) decorateCell(td, typeOf(head.cells[td.cellIndex]));
    set(table, 'data-hsum', totals);
    set(table.tBodies[0], 'data-hnext', '+ New row');
  }

  // ---------------------------------------------------------- changing

  P.smartTableHtml = () => `<table class="nt-table ${CLS}"><tbody><tr><td>Name</td><td class="${colClass('status')}">Status</td>` +
    `<td class="${colClass('date')}">Date</td></tr>${('<tr>' + '<td><br></td>'.repeat(3) + '</tr>').repeat(3)}</tbody></table>`;

  P.insertSmartTable = function () {
    const table = N.el(P.smartTableHtml());
    N.editor.insertBlock(table, N.editor.saveRange());
    T.refresh();
    N.editor.internals.placeCaret(table.rows[1].cells[0], 0);
  };

  function addRow(table) {
    const columns = headRow(table).cells.length;
    edit(() => table.tBodies[0].appendChild(N.el(`<table><tbody><tr>${'<td><br></td>'.repeat(columns)}</tr></tbody></table>`).querySelector('tr')));
    const row = table.rows[table.rows.length - 1];
    N.editor.internals.placeCaret(row.cells[0], 0);
    row.scrollIntoView({ block: 'nearest' });
  }

  function setType(head, type) {
    for (const t of TYPES) head.classList.remove(colClass(t.id));
    if (type !== 'text') head.classList.add(colClass(type));
    if (!head.className) head.removeAttribute('class');
  }

  // The type every filled cell of a column fits, for an ordinary table that becomes a smart one.
  function guessType(cells) {
    const filled = cells.filter((td) => textOf(td));
    const all = (test) => filled.length > 0 && filled.every(test);
    if (all((td) => state(td) === 'done')) return 'check';
    if (all((td) => td.querySelector('time.nt-date'))) return 'date';
    if (all((td) => statusOf(textOf(td)))) return 'status';
    if (all((td) => /^\d{1,3}\s?%$/.test(textOf(td)))) return 'progress';
    if (all((td) => { const n = P.parseNumber(textOf(td)); return n && n.before.length <= 3 && n.after.length <= 3; })) return 'number';
    return 'text';
  }

  P.makeSmart = (table) => edit(() => {
    table.classList.add(CLS);
    const rows = Array.from(table.rows).slice(1);
    for (const td of table.rows[0].cells) setType(td, guessType(rows.map((tr) => tr.cells[td.cellIndex]).filter(Boolean)));
  });

  P.makeOrdinary = (table) => edit(() => {
    for (const td of headRow(table).cells) setType(td, 'text');
    table.classList.remove(CLS);
  });

  // What a cell is sorted by; null for an empty one, which goes last either way.
  function sortKey(td, type) {
    const text = textOf(td);
    if (type === 'check') return state(td) === 'empty' ? 0 : 1;
    if (!text) return null;
    if (type === 'date') { const t = td.querySelector('time.nt-date'); return t ? t.getAttribute('datetime') : text; }
    if (type === 'number' || type === 'progress') { const n = P.parseNumber(text); return n ? n.value : null; }
    if (type === 'status') { const at = STATUSES.indexOf(statusOf(text)); return `${at < 0 ? STATUSES.length : at} ${text}`; }
    return text;
  }

  P.sortSmart = function (table, column, down = false) {
    const type = typeOf(headRow(table).cells[column]);
    const rows = bodyRows(table).map((tr) => ({ tr, key: textOf(tr) ? sortKey(tr.cells[column], type) : null }));
    const compare = (a, b) => (typeof a === 'number' ? a - b : a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    rows.sort((a, b) => (a.key === null || b.key === null ? (a.key === null) - (b.key === null) : compare(a.key, b.key) * (down ? -1 : 1)));
    edit(() => { for (const { tr } of rows) tr.parentElement.appendChild(tr); });
  };

  // ------------------------------------------------------------- menus

  const under = (td, items) => { const b = td.getBoundingClientRect(); N.ui.menu(items, b.left, b.bottom + 4); };

  function columnMenu(head) {
    const table = head.closest('table');
    const current = typeOf(head);
    under(head, [
      { header: 'Column Type' },
      ...TYPES.map((t) => ({ label: t.label, icon: t.icon, checked: t.id === current, action: () => edit(() => setType(head, t.id)) })),
      '-',
      { label: 'Sort Ascending', checked: false, action: () => P.sortSmart(table, head.cellIndex) },
      { label: 'Sort Descending', checked: false, action: () => P.sortSmart(table, head.cellIndex, true) },
      '-',
      { label: 'Make Table Ordinary', checked: false, action: () => P.makeOrdinary(table) },
    ]);
  }

  function fill(td, change) {
    edit(change);
    N.editor.internals.placeCaret(td, td.childNodes.length);
  }

  function statusMenu(td) {
    const now = textOf(td);
    const own = bodyRows(td.closest('table')).map((tr) => textOf(tr.cells[td.cellIndex])).filter((s) => s && !statusOf(s));
    const choices = [...STATUSES.map((s) => s.label), ...new Set(own)];
    const known = statusOf(now);
    under(td, [
      ...choices.map((label) => ({ label, checked: label === (known ? known.label : now), action: () => fill(td, () => { td.textContent = label; }) })),
      '-',
      { label: 'Type Another…', checked: false, action: () => T.selectCell(td) },
      { label: 'No Status', checked: false, disabled: !now, action: () => fill(td, () => { td.innerHTML = '<br>'; }) },
    ]);
  }

  async function chooseDate(td) {
    const date = await P.pickDate('Date', textOf(td) ? [{ title: 'No Date', icon: 'xCircle', value: 'none' }] : []);
    if (!N.editor.root() || !N.editor.root().contains(td)) return;  // another note was opened meanwhile
    if (date) fill(td, () => { td.innerHTML = date === 'none' ? '<br>' : P.dateHtml(date); });
    else N.editor.internals.placeCaret(td, td.childNodes.length);
  }

  // ------------------------------------------------------------- input

  // What a click on a cell does, if anything: ticking its box, or choosing its status or date.
  function act(td) {
    const type = typeOf(headOf(td));
    if (type === 'check' && state(td) !== 'text') T.toggle(td, 'done');
    else if (type === 'status') statusMenu(td);
    else if (type === 'date') chooseDate(td);
    else return false;
    return true;
  }

  function press(td, e) {
    if (!isHead(td)) return act(td);
    const style = getComputedStyle(td, '::before');  // the type's icon
    if (e.clientX > td.getBoundingClientRect().left + parseFloat(getComputedStyle(td).paddingLeft) + parseFloat(style.width)) return false;
    columnMenu(td);
    return true;
  }

  // Space chooses in an empty cell; in one with text it is a space.
  const space = (td) => !isHead(td) && (!textOf(td) || typeOf(headOf(td)) === 'check') && act(td);

  const addColumn = (table) => T.insertColumn(table, headRow(table).cells.length, 'New column', headRow(table));
  T.register({ cls: CLS, decorate, addRow, addColumn, press, space });

  // ---------------------------------------------------------- commands

  const ordinary = () => { const table = T.atCaret('nt-table'); return table && !/\bpr-/.test(table.className) ? table : null; };
  const inSmart = () => !!T.atCaret(CLS);
  const command = (c) => N.commands.register(Object.assign({ source: ID, icon: 'smartTable' }, c));
  command({ id: 'productivity.smartTable', title: 'Insert Smart Table', when: T.editable, run: P.insertSmartTable });
  command({ id: 'productivity.makeSmart', title: 'Make Table Smart', when: () => !!ordinary(), run: () => P.makeSmart(ordinary()) });
  command({ id: 'productivity.smartColumn', title: 'Smart Table: Column Type and Sorting', when: inSmart, run: () => columnMenu(headOf(T.cellAtCaret())) });
  command({ id: 'productivity.smartRow', title: 'Smart Table: Add Row', when: inSmart, run: () => addRow(T.atCaret(CLS)) });
  N.slash.register({ source: ID, id: 'smart-table', label: 'Smart Table', icon: 'smartTable', keys: 'smart table database status number progress tabel', run: P.insertSmartTable });
})(window.N = window.N || {});
