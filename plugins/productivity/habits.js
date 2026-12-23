// Habit tracker (Productivity): a table with a day on each row and a habit in each column. A click ticks
// a habit off for that day; Shift+click (or Shift+Space) marks a rest day, which doesn't break a streak.
// After the last habit comes the day's progress, under each habit how often it was done and its streak;
// today's row stands out. A column called Notes is for text. "+ <day>" under the table adds the next day, or
// the days up to today; "+" at its right adds a habit. Tab in the last cell adds a day too.
//
// It is an ordinary table (class pr-habits) of the core's dates and ✓ marks, so it reads well without this
// plugin. What is drawn on it lives in data-h* attributes and the --h* styles, which are never saved.
(function (N) {
  const P = N.productivity;
  const ID = 'io.github.claeslander.cahier.productivity';
  N.convert.allowClass('pr-habits');

  const DONE = /^(\u2713|\u2714\uFE0F?|\u2705|x|v)$/i;  // ✓ ✔ ✅ x v
  const REST = /^(-|\u2013|rest)$/i;  // a dash: a rest day
  const MARK = { done: '\u2713', rest: '\u2013' };
  const DECOR = ['data-hbox', 'data-hday', 'data-hweek', 'data-hstat', 'data-hnext', 'data-hprog', 'data-hhead', 'data-hicons', 'data-hnote', 'data-hsum'];
  const VARS = ['--hp', '--hlen'];
  const NOTES = /^(notes?|notities)$/i;  // the name of a column for text
  const HABITS = ['Sport', 'Read', 'Sleep'];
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
  const isHabit = (table, c) => {
    const head = c > 0 && table.rows[0].cells[c];
    return !!head && !NOTES.test(head.textContent.trim());
  };
  const isBox = (td) => !!td && isHabit(td.closest('table'), td.cellIndex) && !!dateOf(td.parentElement) && state(td) !== 'text';
  const habitTable = (node) => {
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    const table = el && el.closest('table.pr-habits');
    return table && N.editor.root() && N.editor.root().contains(table) ? table : null;
  };

  // ------------------------------------------------------------ making

  const dayRow = (d, columns) => `<tr><td>${P.dateHtml(d)}</td>${'<td><br></td>'.repeat(columns)}</tr>`;

  // A week from today, with a few habits to rename.
  P.habitTableHtml = function () {
    const head = '<tr>' + ['Day', ...HABITS, 'Notes'].map((h) => `<td>${N.esc(h)}</td>`).join('') + '</tr>';
    let rows = '';
    for (let i = 0; i < 7; i++) rows += dayRow(P.addDays(P.today(), i), HABITS.length + 1);
    return `<table class="nt-table pr-habits"><tbody>${head}${rows}</tbody></table>`;
  };

  P.habitTemplate = () => '<h1>Habit Tracker</h1>' + P.habitTableHtml() +
    '<div class="pr-callout">💡 Click a box when you have done it. Shift+click marks a rest day, which keeps your streak.</div>' +
    '<h2>To-Do List</h2><ul class="checklist"><li><br></li></ul><h2>Notes</h2><ul><li><br></li></ul>';

  P.insertHabits = () => {
    N.editor.insertBlock(N.el(P.habitTableHtml()), N.editor.saveRange());
    refresh();
  };

  // The column of the last habit, 0 when there is none.
  function lastHabit(table) {
    let c = table.rows[0].cells.length - 1;
    while (c > 0 && !isHabit(table, c)) c--;
    return c;
  }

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
    const columns = table.rows[0].cells.length - 1;
    edit(() => {
      for (const d of days) table.tBodies[0].appendChild(N.el(`<table><tbody>${dayRow(d, columns)}</tbody></table>`).querySelector('tr'));
    });
    const row = table.rows[table.rows.length - 1];
    if (row.cells[1]) N.editor.internals.placeCaret(row.cells[1], 0);
    row.scrollIntoView({ block: 'nearest' });
  };

  // A new column after the last habit, its name selected so typing renames it.
  P.addHabit = function (table) {
    const at = lastHabit(table) + 1;
    edit(() => {
      for (const tr of table.rows) {
        const td = document.createElement('td');
        if (tr.rowIndex) td.innerHTML = '<br>'; else td.textContent = 'New habit';
        tr.insertBefore(td, tr.cells[at] || null);
      }
    });
    const head = table.rows[0].cells[at];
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

  function setVar(el, name, value) {
    if (value != null) el.style.setProperty(name, value);
    else if (el.style.getPropertyValue(name)) {
      el.style.removeProperty(name);
      if (!el.getAttribute('style')) el.removeAttribute('style');
    }
  }

  function decorate(table) {
    const rows = Array.from(table.rows);
    if (!rows.length) return;
    const today = P.iso(P.today());
    const last = lastHabit(table);
    const days = new Map();
    for (const tr of rows.slice(1)) {
      const d = dateOf(tr);
      set(tr, 'data-hday', d && (d === today ? 'today' : d > today ? 'future' : 'past'));
      set(tr, 'data-hweek', !!d && days.size > 0 && P.fromIso(d).getDay() === 1 && '');
      if (d) days.set(d, tr);
      decorateDay(table, tr, d, last, d > today);
    }
    Array.from(rows[0].cells).forEach((td, c) => {
      const habit = isHabit(table, c);
      set(td, 'data-hhead', !c ? 'day' : !habit ? 'notes' : c === last ? 'last' : 'habit');
      set(td, 'data-hstat', habit && stats(days, c, today));
    });
    // The columns are as wide as the longest word needs, and the "+" sits right under what is drawn below the table.
    const heads = Array.from(rows[0].cells).filter((td, c) => isHabit(table, c));
    const names = heads.map((td) => td.textContent.trim()).join(' ');
    set(table, 'data-hicons', !/[\p{L}\p{N}]/u.test(names) && '');
    setVar(table, '--hlen', Math.max(...names.split(/\s+/).map((w) => w.length)));
    set(table, 'data-hsum', Math.max(0, ...heads.map((td) => (td.dataset.hstat ? td.dataset.hstat.split('\n').length : 0))));
    const next = nextDays(table);
    set(table, 'data-hnext', next.length > 1 ? `+ ${next.length} days, up to today` : `+ ${P.dateLabel(next[0])}`);
  }

  // A row's boxes, and after its last habit how much of the day got done: rest days left out, and nothing yet
  // for a day to come.
  function decorateDay(table, tr, d, last, future) {
    let done = 0;
    let counted = 0;
    for (const td of tr.cells) {
      const habit = isHabit(table, td.cellIndex);
      const s = state(td);
      set(td, 'data-hbox', d && habit && s !== 'text' && s);
      set(td, 'data-hnote', d && td.cellIndex > 0 && !habit && '');
      if (habit && s !== 'rest') counted++;
      if (habit && isDone(s)) done++;
    }
    const percent = counted ? Math.round((100 * done) / counted) : 100;
    const shown = !!d && !(future && !done);
    for (const td of tr.cells) {
      const here = last > 0 && td.cellIndex === last;
      set(td, 'data-hprog', here && (shown ? percent + '%' : ''));
      setVar(td, '--hp', here && shown ? percent + '%' : null);
    }
  }

  // "5" and, on a line below, "🔥 3": the days a habit was done, and the days in a row it was, up to today or,
  // while today is still open, yesterday.
  function stats(days, c, today) {
    const at = (iso) => { const tr = days.get(iso); return tr ? (tr.cells[c] ? state(tr.cells[c]) : 'empty') : 'missing'; };
    const done = Array.from(days.keys()).filter((d) => isDone(at(d))).length;
    let d = P.today();
    if (!isDone(at(today))) d = P.addDays(d, -1);
    let streak = 0;
    for (let i = 0; i <= days.size; i++, d = P.addDays(d, -1)) {
      const s = at(P.iso(d));
      if (isDone(s)) streak++;
      else if (s !== 'rest') break;
    }
    return done ? done + (streak >= 2 ? `\n🔥 ${streak}` : '') : null;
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
      for (const name of VARS) {
        const value = x.style.getPropertyValue(name);
        if (!value) continue;
        undo.push(() => x.style.setProperty(name, value));
        setVar(x, name, null);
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
    // The progress is drawn in the last habit's cell, in the room its padding makes.
    if (td.hasAttribute('data-hprog') && e.clientX > td.getBoundingClientRect().right - parseFloat(getComputedStyle(td).paddingRight)) return;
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
  P.BUILT_IN.push({ name: 'Habit Tracker', detail: 'Habits, progress and notes for each day', body: P.habitTemplate });
})(window.N = window.N || {});
