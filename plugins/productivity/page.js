// Productivity, in Cahier's own page (a native plugin's page code: trusted, see plugin.json): the
// building blocks of a workspace. Toggles, callouts and dividers; "@" for a date or a link to a note;
// templates; today's note. The Tasks view is in tasks.js.
//
// Everything is ordinary note content, so a note reads well without this plugin: a toggle is a line
// with the lines it folds below it, a callout a line, a date its text (the core's <time class="nt-date">).
(function (N) {
  const ID = 'io.github.claeslander.cahier.productivity';
  const P = (N.productivity = {});
  const editable = () => N.editor.isMounted() && !N.editor.isReadOnly();
  for (const cls of ['pr-toggle', 'pr-toggle-head', 'pr-closed', 'pr-callout', 'pr-divider']) N.convert.allowClass(cls);

  // --------------------------------------------------------------- dates

  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const addDays = (d, n) => { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; };
  const fromIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

  // "Thu 10 Dec", with the year when it isn't this year's.
  P.dateLabel = (d) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short',
    year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }).format(d);
  P.iso = iso;
  P.fromIso = fromIso;
  P.today = today;
  P.addDays = addDays;

  // The dates a few typed words can mean: "tom", "fri", "next week", "in 3 days", "10 dec", "2026-12-10".
  P.parseDates = function (q) {
    const t = today();
    const out = [];
    const add = (name, d) => { if (d && !isNaN(d) && !out.some((x) => iso(x.date) === iso(d))) out.push({ name, date: d }); };
    const s = q.trim().toLowerCase();
    const named = [['today', t], ['tomorrow', addDays(t, 1)], ['yesterday', addDays(t, -1)], ['next week', addDays(t, 7)]];
    for (const [name, d] of named) if (!s || name.startsWith(s)) add(name[0].toUpperCase() + name.slice(1), d);
    WEEKDAYS.forEach((w, i) => {
      if (s.length >= 2 && (w.startsWith(s) || ('next ' + w).startsWith(s))) add(w[0].toUpperCase() + w.slice(1), addDays(t, ((i - t.getDay() + 7) % 7) || 7));
    });
    let m = /^in (\d{1,3}) (day|days|week|weeks)$/.exec(s);
    if (m) add(`In ${m[1]} ${m[2]}`, addDays(t, Number(m[1]) * (m[2].startsWith('week') ? 7 : 1)));
    m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (m) add('', new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    m = /^(\d{1,2})\s*([a-z]{3,})\.?(?:\s+(\d{4}))?$/.exec(s) || /^([a-z]{3,})\.?\s*(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(s);
    if (m) {
      const [day, mon] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
      const month = MONTHS.indexOf(mon.slice(0, 3));
      if (month >= 0) {
        let d = new Date(m[3] ? Number(m[3]) : t.getFullYear(), month, Number(day));
        if (!m[3] && d < t) d = new Date(t.getFullYear() + 1, month, Number(day));  // "3 jan" in December: next year's
        if (d.getDate() === Number(day)) add('', d);
      }
    }
    return out;
  };

  P.dateHtml = (d) => N.convert.dateHtml(iso(d), P.dateLabel(d));

  // Dates in to-dos that are past or today stand out; the marks aren't saved.
  function markDates(scope) {
    const now = iso(today());
    for (const t of scope.querySelectorAll('time.nt-date')) {
      const when = t.getAttribute('datetime');
      const li = t.closest('ul.checklist > li');
      const open = li && li.getAttribute('data-checked') !== 'true';
      t.classList.toggle('overdue', !!open && when < now);
      t.classList.toggle('due-today', !!open && when === now);
    }
    for (const d of scope.querySelectorAll('.pr-divider')) d.setAttribute('contenteditable', 'false');
  }

  function withoutMarks(el, fn) {
    const marked = Array.from(el.querySelectorAll('time.overdue, time.due-today')).map((t) => [t, t.className]);
    for (const [t] of marked) t.className = 'nt-date';
    try { return fn(); } finally { for (const [t, cls] of marked) t.className = cls; }
  }

  // ------------------------------------------------------------- "@"

  // The "@" menu: dates for what was typed, and notes with a title like it.
  async function mention(range) {
    const notes = () => Array.from(N.state.notes.values()).filter((n) => !n.deletedAt && !n.source && !n.locked);
    const value = await N.ui.pick({
      label: 'Mention', placeholder: 'A date (tomorrow, fri, 10 dec) or a note', icon: 'calendar', empty: 'No date or note like that',
      items(q) {
        const dates = P.parseDates(q).map((x) => ({ title: x.name ? `${x.name} · ${P.dateLabel(x.date)}` : P.dateLabel(x.date), icon: 'calendar', value: { date: x.date } }));
        const found = q ? notes().map((n) => [n, N.ui.matchScore(n.title || '', q)]).filter(([, s]) => s > 0)
          .sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n]) => ({ title: n.title || 'New Note', icon: 'note', detail: 'Note', value: { note: n } })) : [];
        return dates.concat(found);
      },
    });
    if (!value) { N.editor.insertText('@', range); return; }  // closed: the "@" was meant as text
    const html = value.date ? P.dateHtml(value.date) : N.convert.noteLinkHtml(value.note.id, value.note.title);
    N.editor.insertHtml(html + ' ', range);
    markDates(N.editor.root());
    N.editor.changed();
  }

  // "@" at the start of a word opens the menu; in an e-mail address ("a@b") it stays text.
  function onInput(e) {
    if (e.data !== '@' || !editable()) return false;
    const r = getSelection().rangeCount ? getSelection().getRangeAt(0) : null;
    if (!r || !r.collapsed || r.startContainer.nodeType !== 3) return false;
    const node = r.startContainer;
    const before = node.nodeValue.slice(0, r.startOffset - 1);
    if (before && !/[\s\u00a0(]$/.test(before)) return false;
    if (node.parentElement.closest('pre, a, .nt-math')) return false;
    const at = document.createRange();
    at.setStart(node, r.startOffset - 1);
    at.setEnd(node, r.startOffset);
    at.deleteContents();
    mention(N.editor.saveRange()).catch(N.logError('mentioning a date or note'));
    return true;
  }

  // -------------------------------------------------------------- blocks

  function insert(html, caretIn) {
    const block = N.el(html);
    N.editor.insertBlock(block, N.editor.saveRange());
    const target = caretIn === true ? block : caretIn ? block.querySelector(caretIn) : null;
    if (target) {
      const r = document.createRange();
      r.selectNodeContents(target);
      r.collapse(false);
      getSelection().removeAllRanges();
      getSelection().addRange(r);
    }
    markDates(N.editor.root());
  }

  P.insertToggle = () => insert('<div class="pr-toggle"><div class="pr-toggle-head">Toggle</div><div><br></div></div>', '.pr-toggle-head');
  P.insertCallout = () => insert('<div class="pr-callout">💡 </div>', true);
  P.insertDivider = () => insert('<div class="pr-divider" contenteditable="false"><br></div>', null);

  // A click on a toggle's arrow folds or unfolds the lines under it.
  function onClick(e) {
    const head = e.target.closest && e.target.closest('.pr-toggle-head');
    if (!head) return false;
    const box = head.getBoundingClientRect();
    if (e.clientX - box.left > 24) return false;  // in the text: placing the caret, as usual
    e.preventDefault();
    head.parentElement.classList.toggle('pr-closed');
    N.editor.changed();
    return true;
  }

  N.editor.extend({ input: onInput, click: onClick, hydrate: markDates, withSource: withoutMarks });

  // ----------------------------------------------------------- templates

  const TEMPLATES = 'Templates';
  const DAILY = 'Daily Notes';
  const STARTERS = [
    ['Meeting', '<h1>Meeting: </h1><div>{{date}}</div><h2>Attendees</h2><ul class="bullet"><li><br></li></ul><h2>Notes</h2><div><br></div><h2>Action items</h2><ul class="checklist"><li><br></li></ul>'],
    ['Daily Note', '<h1>{{weekday}} {{date}}</h1><h2>Today</h2><ul class="checklist"><li><br></li></ul><h2>Notes</h2><div><br></div>'],
    ['Project', '<h1>Project: </h1><div class="pr-callout">💡 What this project is for, in one line.</div><h2>Goals</h2><ul class="bullet"><li><br></li></ul><h2>To-dos</h2><ul class="checklist"><li><br></li></ul><div class="pr-toggle pr-closed"><div class="pr-toggle-head">Background</div><div><br></div></div>'],
  ];

  const folderNamed = (name) => N.state.folders.find((f) => f.name === name && !f.parentId);
  const notesIn = (folder) => Array.from(N.state.notes.values()).filter((n) => n.folderId === folder.id && !n.deletedAt);

  async function folderFor(name) {
    const found = folderNamed(name);
    if (found) return found;
    await N.call('createFolder', name, null);
    await N.app.reloadData();
    return folderNamed(name);
  }

  // {{date}}, {{time}}, {{weekday}} in a template become today's.
  function fill(html) {
    const now = new Date();
    const vars = {
      date: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(now),
      time: new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(now),
      weekday: new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(now),
    };
    return html.replace(/\{\{\s*(date|time|weekday)\s*\}\}/g, (m, k) => N.esc(vars[k]));
  }

  async function templates() {
    const folder = await folderFor(TEMPLATES);
    let list = notesIn(folder);
    if (!list.length) {
      for (const [, body] of STARTERS) await N.app.createNote({ folderId: folder.id, body });
      list = notesIn(folder);
    }
    return list;
  }

  P.newFromTemplate = async function () {
    const list = await templates();
    const picked = await N.ui.pick({
      label: 'New Note from Template', placeholder: 'Choose a template', icon: 'template', empty: 'No template with that name',
      items: (q) => list.filter((n) => N.ui.matchScore(n.title || '', q) > 0).map((n) => ({ title: n.title || 'New Note', icon: 'template', value: n.id })),
    });
    if (picked == null) return;
    const { body } = await N.call('getNote', picked);
    const current = N.app.currentNote();
    const folderId = current && current.folderId !== folderNamed(TEMPLATES).id ? current.folderId : undefined;
    await N.app.newNote({ body: fill(body), folderId });
    N.editor.changed();
  };

  P.saveAsTemplate = async function (id) {
    await N.editor.flush();
    const note = id != null ? N.state.notes.get(id) : N.app.currentNote();
    const folder = await folderFor(TEMPLATES);
    const { body } = await N.call('getNote', note.id);
    await N.app.createNote({ folderId: folder.id, body });
    N.ui.toast(`“${note.title || 'New Note'}” is now a template.`);
  };

  // Today's note in Daily Notes: opened if there is one, else made from the Daily Note template.
  P.openToday = async function () {
    const folder = await folderFor(DAILY);
    const title = fill('{{weekday}} {{date}}');
    const existing = notesIn(folder).find((n) => n.title === title);
    if (existing) { await N.app.openNote(existing.id); return; }
    const tpl = notesIn(await folderFor(TEMPLATES)).find((n) => /^daily/i.test(n.title || ''));
    const body = tpl ? (await N.call('getNote', tpl.id)).body : STARTERS[1][1];
    const meta = await N.app.createNote({ folderId: folder.id, body: fill(body) });
    await N.app.openNote(meta.id);
  };

  // ------------------------------------------------------------ commands

  const command = (c) => N.commands.register(Object.assign({ source: ID }, c));
  command({ id: 'productivity.today', title: 'Open Today\'s Note', icon: 'today', key: 'Ctrl+Alt+D', run: P.openToday });
  command({ id: 'productivity.template', title: 'New Note from Template…', icon: 'template', key: 'Ctrl+Alt+N', run: P.newFromTemplate });
  command({ id: 'productivity.saveTemplate', title: 'Save as Template', icon: 'template', when: () => N.editor.isMounted() && !!N.app.currentNote(), run: () => P.saveAsTemplate() });
  command({ id: 'productivity.mention', title: 'Insert Date or Note…', icon: 'calendar', when: editable, run: () => mention(N.editor.saveRange()) });
  command({ id: 'productivity.toggle', title: 'Insert Toggle', icon: 'toggle', when: editable, run: P.insertToggle });
  command({ id: 'productivity.callout', title: 'Insert Callout', icon: 'callout', when: editable, run: P.insertCallout });
  command({ id: 'productivity.divider', title: 'Insert Divider', icon: 'divider', when: editable, run: P.insertDivider });
  const slash = (s) => N.slash.register(Object.assign({ source: ID }, s));
  slash({ id: 'toggle', label: 'Toggle', icon: 'toggle', keys: 'toggle fold collapse uitklap details', run: P.insertToggle });
  slash({ id: 'callout', label: 'Callout', icon: 'callout', keys: 'callout note tip info highlight', run: P.insertCallout });
  slash({ id: 'divider', label: 'Divider', icon: 'divider', keys: 'divider line rule separator hr scheiding', run: P.insertDivider });
  slash({ id: 'date', label: 'Date', icon: 'calendar', keys: 'date due today tomorrow deadline datum', run: () => mention(N.editor.saveRange()) });
  N.menus.contribute('more', () => [
    { label: 'Today\'s Note', icon: 'today', shortcut: 'Ctrl+Alt+D', action: P.openToday },
    { label: 'New Note from Template…', icon: 'template', action: P.newFromTemplate },
    { label: 'Tasks', icon: 'checklist', action: () => P.openTasks() },
  ], ID);
  N.menus.contribute('note', (ctx) => (ctx.note && !ctx.note.locked
    ? [{ label: 'Save as Template', icon: 'template', action: () => P.saveAsTemplate(ctx.noteId) }] : []), ID);
})(window.N = window.N || {});
