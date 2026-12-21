// Habit tracker (Productivity): a table with a day on each row and a habit in each column. A click ticks
// a habit off for that day; Shift+click (or Shift+Space) marks a rest day, which doesn't break a streak.
// The header shows how often each habit was done and its streak, the date how much of that day got done,
// today's row stands out. "+ <day>" under the table adds the next day, or the days up to today; "+" at
// its right adds a habit. Tab in the last cell adds a day too.
//
// It is an ordinary table (class pr-habits) of the core's dates and ✓ marks, so it reads well without this
// plugin. What is drawn on it lives in data-h* attributes and the --hp style, which are never saved.
(function (N) {
  const P = N.productivity;
  const ID = 'io.github.claeslander.cahier.productivity';
  N.convert.allowClass('pr-habits');

  const DONE = /^(\u2713|\u2714\uFE0F?|\u2705|x|v)$/i;  // ✓ ✔ ✅ x v
  const REST = /^(-|\u2013|rest)$/i;  // a dash: a rest day
  const MARK = { done: '\u2713', rest: '\u2013' };
  const DECOR = ['data-hbox', 'data-hday', 'data-hweek', 'data-hstat', 'data-hnext'];
  const HABITS = ['Exercise', 'Read', 'Water', 'Sleep'];
  const editable = () => N.editor.isMounted() && !N.editor.isReadOnly();

  // A cell: 'empty', 'done' (✓, x or v), 'rest' (a dash), or 'text' (anything else, which counts as done:
  // "5 km" says it was).
  function state(td) {
    const t = td.textContent.trim();
    if (!t && !td.querySelector('img')) return 'empty';
    if (DONE.test(t)) return 'done';
    if (REST.test(t)) return 'rest';
    return 'text';
  }
  const isDone = (s) => s === 'done' || s === 'text';
  const dateOf = (tr) => {
    const t = tr.cells[0] && tr.cells[0].querySelector('time.nt-date[datetime]');
    return t ? t.getAttribute('datetime') : null;
  };
  const isBox = (td) => !!td && td.cellIndex > 0 && !!dateOf(td.parentElement) && state(td) !== 'text';
  const habitTable = (node) => {
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    const table = el && el.closest('table.pr-habits');
    return table && N.editor.root() && N.editor.root().contains(table) ? table : null;
  };

  // ------------------------------------------------------------ making

  const dayRow = (d, habits) => `<tr><td>${P.dateHtml(d)}</td>${'<td><br></td>'.repeat(habits)}</tr>`;

  // A week from today, with a few habits to rename.
  P.habitTableHtml = function () {
    const head = '<tr><td>Day</td>' + HABITS.map((h) => `<td>${N.esc(h)}</td>`).join('') + '</tr>';
    let rows = '';
    for (let i = 0; i < 7; i++) rows += dayRow(P.addDays(P.today(), i), HABITS.length);
    return `<table class="nt-table pr-habits"><tbody>${head}${rows}</tbody></table>`;
  };

  P.habitTemplate = () => '<h1>Habits</h1><div class="pr-callout">💡 Click a box when you have done it. ' +
    'Shift+click marks a rest day, which keeps your streak.</div>' + P.habitTableHtml() + '<div><br></div>';

  P.insertHabits = () => {
    N.editor.insertBlock(N.el(P.habitTableHtml()), N.editor.saveRange());
    refresh();
  };

  // The days "+" adds: the day after the last one, or every day up to today when today isn't there yet.
  function nextDays(table) {
    const dates = Array.from(table.rows).map(dateOf).filter(Boolean).sort();
    const today = P.today();
    if (!dates.length) return [today];
    const last = P.fromIso(dates[dates.length - 1]);
    const out = [];
    if (last < today) for (let d = P.addDays(last, 1); d <= today && out.length < 62; d = P.addDays(d, 1)) out.push(d);
    else out.push(P.addDays(last, 1));
    return out;
  }

  function edit(change) {
    const history = N.editor.internals.history();
    history.commit();
    change();
    N.editor.changed();
    history.commit();
    refresh();
  }

  P.addHabitDays = function (table) {
    const days = nextDays(table);
    const habits = table.rows[0].cells.length - 1;
    edit(() => {
      for (const d of days) table.tBodies[0].appendChild(N.el(`<table><tbody>${dayRow(d, habits)}</tbody></table>`).querySelector('tr'));
    });
    const row = table.rows[table.rows.length - 1];
    if (row.cells[1]) N.editor.internals.placeCaret(row.cells[1], 0);
    row.scrollIntoView({ block: 'nearest' });
  };

  // A new column, its name selected so typing renames it.
  P.addHabit = function (table) {
    edit(() => {
      Array.from(table.rows).forEach((tr, i) => tr.appendChild(N.el(i ? '<td><br></td>' : '<td>New habit</td>')));
    });
    const head = table.rows[0].lastElementChild;
    N.editor.root().focus({ preventScroll: true });
    const r = document.createRange();
    r.selectNodeContents(head);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  };

  // Ticks a box, or marks a rest day; doing it again empties it.
  function toggle(td, to) {
    const was = state(td);
    const sel = getSelection();
    const caretHere = sel.rangeCount && td.contains(sel.getRangeAt(0).startContainer);
    edit(() => {
      if (was === to) td.innerHTML = '<br>';
      else td.textContent = MARK[to];
    });
    if (caretHere) N.editor.internals.placeCaret(td, td.childNodes.length);
  }

  // ----------------------------------------------------------- drawing

  const set = (el, name, value) => {
    if (value == null || value === false) el.removeAttribute(name);
    else if (el.getAttribute(name) !== String(value)) el.setAttribute(name, value);
  };

  function decorate(table) {
    const rows = Array.from(table.rows);
    if (!rows.length) return;
    const today = P.iso(P.today());
    const habits = rows[0].cells.length - 1;
    const days = new Map();
    let first = true;
    for (const tr of rows.slice(1)) {
      const d = dateOf(tr);
      set(tr, 'data-hday', d && (d === today ? 'today' : d > today ? 'future' : 'past'));
      set(tr, 'data-hweek', !!d && !first && P.fromIso(d).getDay() === 1 && '');
      if (d) { days.set(d, tr); first = false; }
      let done = 0;
      let counted = 0;
      Array.from(tr.cells).forEach((td, c) => {
        if (!c) return;
        const s = state(td);
        set(td, 'data-hbox', d && s !== 'text' && s);
        if (s !== 'rest') counted++;
        if (isDone(s)) done++;
      });
      const cell = tr.cells[0];
      if (d && cell) cell.style.setProperty('--hp', (counted ? Math.round((100 * done) / counted) : 100) + '%');
      else if (cell) cell.style.removeProperty('--hp');
    }
    for (let c = 1; c <= habits; c++) set(rows[0].cells[c], 'data-hstat', stats(days, c, today));
    const next = nextDays(table);
    set(table, 'data-hnext', next.length > 1 ? `+ ${next.length} days, up to today` : `+ ${P.dateLabel(next[0])}`);
  }

  // "80% · 🔥 3": how often a habit was done up to today (rest days left out), and the days in a row it was,
  // up to today or, while today is still open, yesterday.
  function stats(days, c, today) {
    const at = (iso) => { const tr = days.get(iso); return tr ? (tr.cells[c] ? state(tr.cells[c]) : 'empty') : 'missing'; };
    let done = 0;
    let counted = 0;
    for (const d of days.keys()) {
      if (d > today || at(d) === 'rest') continue;
      counted++;
      if (isDone(at(d))) done++;
    }
    let d = P.today();
    if (!isDone(at(today))) d = P.addDays(d, -1);
    let streak = 0;
    for (let i = 0; i <= days.size; i++, d = P.addDays(d, -1)) {
      const s = at(P.iso(d));
      if (isDone(s)) streak++;
      else if (s !== 'rest') break;
    }
    const parts = counted ? [Math.round((100 * done) / counted) + '%'] : [];
    if (streak >= 2) parts.push(`🔥 ${streak}`);
    return parts.join(' · ') || null;
  }

  function refresh(scope = N.editor.root()) {
    if (scope) for (const t of scope.querySelectorAll('table.pr-habits')) decorate(t);
  }

  // Saving, plain text and search see the table as it is stored: no boxes, streaks or progress.
  function withSource(el, fn) {
    const undo = [];
    for (const x of el.querySelectorAll('table.pr-habits, table.pr-habits tr, table.pr-habits td')) {
      for (const name of DECOR) {
        if (!x.hasAttribute(name)) continue;
        const value = x.getAttribute(name);
        undo.push(() => x.setAttribute(name, value));
        x.removeAttribute(name);
      }
      const p = x.style && x.style.getPropertyValue('--hp');
      if (p) {
        x.style.removeProperty('--hp');
        if (!x.getAttribute('style')) x.removeAttribute('style');
        undo.push(() => x.style.setProperty('--hp', p));
      }
    }
    try {
      return fn();
    } finally {
      for (const f of undo) f();
    }
  }

  // Typing in a table, a row added or deleted: drawn again (attributes changing aren't watched, so drawing
  // doesn't call itself).
  let watched = null;
  const observer = new MutationObserver(() => requestAnimationFrame(() => refresh()));
  function hydrate(ed) {
    if (!ed.classList.contains('editor')) return;
    if (watched !== ed && ed.id === 'editor') {
      observer.disconnect();
      observer.observe(ed, { childList: true, characterData: true, subtree: true });
      watched = ed;
    }
    refresh(ed);
  }
  N.editor.extend({ hydrate, withSource });
  window.addEventListener('focus', () => refresh());  // a new day while the app was open

  // ------------------------------------------------------------- input

  // On mousedown, so the caret doesn't move into a box. A blurred locked note is only revealed: no ticking
  // what you can't see.
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !editable() || document.body.classList.contains('privacy-blur')) return;
    const table = habitTable(e.target);
    if (!table) return;
    if (e.target === table) {  // the "+" drawn beside it
      const box = table.getBoundingClientRect();
      if (e.clientY > box.bottom) { e.preventDefault(); P.addHabitDays(table); }
      else if (e.clientX > box.right) { e.preventDefault(); P.addHabit(table); }
      return;
    }
    const td = e.target.closest('td');
    if (!isBox(td)) return;
    e.preventDefault();
    toggle(td, e.shiftKey ? 'rest' : 'done');
  }, true);

  // Space in a box ticks it (Shift+Space: a rest day); Tab in the last cell adds a day.
  document.addEventListener('keydown', (e) => {
    if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey || !editable()) return;
    const r = N.editor.internals.rangeInEditor();
    if (!r || !r.collapsed) return;
    const table = habitTable(r.startContainer);
    const td = table && N.editor.internals.closestIn(r.startContainer, 'td');
    if (!td) return;
    if (e.key === ' ' && isBox(td)) toggle(td, e.shiftKey ? 'rest' : 'done');
    else if (e.key === 'Tab' && !e.shiftKey && td === table.rows[table.rows.length - 1].lastElementChild) P.addHabitDays(table);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  // ---------------------------------------------------------- commands

  const inHabits = () => {
    const r = editable() && N.editor.internals.rangeInEditor();
    return r ? habitTable(r.startContainer) : null;
  };
  const command = (c) => N.commands.register(Object.assign({ source: ID }, c));
  command({ id: 'productivity.habits', title: 'Insert Habit Tracker', icon: 'habits', when: editable, run: P.insertHabits });
  command({ id: 'productivity.habitDay', title: 'Habit Tracker: Add Day', icon: 'habits', when: () => !!inHabits(), run: () => P.addHabitDays(inHabits()) });
  command({ id: 'productivity.habitAdd', title: 'Habit Tracker: Add Habit', icon: 'habits', when: () => !!inHabits(), run: () => P.addHabit(inHabits()) });
  N.slash.register({ source: ID, id: 'habits', label: 'Habit Tracker', icon: 'habits', keys: 'habits tracker streak routine gewoontes', run: P.insertHabits });
  P.BUILT_IN.push({ name: 'Habit Tracker', detail: 'Days, habits and streaks', body: P.habitTemplate });
})(window.N = window.N || {});
