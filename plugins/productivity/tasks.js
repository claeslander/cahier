// The Tasks view of Productivity: the open to-dos of every note in one list, by when they're due (a date
// in the to-do, added with /due). Ticking one here ticks it in its note; a click on its text opens the note
// at it. plugin.py finds them (tasks()).
(function (N) {
  const ID = 'io.github.claeslander.cahier.productivity';
  const P = N.productivity;
  let view = null;

  const items = (root) => Array.from(root.querySelectorAll('li')).filter((li) => li.parentElement.matches('ul.checklist'));

  function groupOf(due) {
    if (!due) return 'none';
    const today = P.iso(P.today());
    if (due < today) return 'overdue';
    if (due === today) return 'today';
    if (due === P.iso(P.addDays(P.today(), 1))) return 'tomorrow';
    if (due <= P.iso(P.addDays(P.today(), 7))) return 'week';
    return 'later';
  }
  const GROUPS = [['overdue', 'Overdue'], ['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'Next 7 Days'], ['later', 'Later'], ['none', 'No Date']];

  // Ticks the to-do in its note: in the editor when that note is open, else in the stored note.
  P.tickTask = async function (task) {
    const current = N.app.currentNote();
    if (current && current.id === task.noteId && N.editor.isMounted()) {
      const li = items(N.editor.root())[task.index];
      if (!li) throw new Error(`to-do ${task.index} of note ${task.noteId} is gone`);
      li.setAttribute('data-checked', 'true');
      N.editor.changed();
      await N.editor.flush();
      return;
    }
    const { body } = await N.call('getNote', task.noteId);
    const data = N.editor.serializeHtml(body, (el) => {
      const li = items(el)[task.index];
      if (!li) throw new Error(`to-do ${task.index} of note ${task.noteId} is gone`);
      li.setAttribute('data-checked', 'true');
    });
    N.app.noteSaved(await N.call('saveNote', task.noteId, data));
  };

  async function openTask(task) {
    close();
    if (!(await N.app.openNote(task.noteId))) return;
    const li = items(N.editor.root())[task.index];
    if (!li) return;
    li.scrollIntoView({ block: 'center' });
    const r = document.createRange();
    r.selectNodeContents(li);
    r.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  }

  function render() {
    const showUndated = view.backdrop.querySelector('[data-tasks="undated"]').checked;
    const list = view.tasks.filter((t) => showUndated || t.due);
    const html = GROUPS.map(([key, label]) => {
      const rows = list.filter((t) => groupOf(t.due) === key).sort((a, b) => (a.due || '').localeCompare(b.due || ''));
      if (!rows.length) return '';
      return `<div class="pr-group pr-group-${key}"><h4>${N.esc(label)} <span>${rows.length}</span></h4>` + rows.map((t) => {
        const n = N.state.notes.get(t.noteId);
        const ro = !n || n.readOnly;
        const i = view.tasks.indexOf(t);
        return `<div class="pr-task" data-i="${i}"><input type="checkbox" aria-label="Done"${ro ? ' disabled' : ''}>` + // html-safe: i is a number
          `<button class="pr-task-text">${N.esc(t.text)}<span class="pr-task-note">${N.icon('note')}${N.esc(t.title || 'New Note')}</span></button>` +
          `${t.due ? `<span class="pr-task-due ${key}">${N.esc(P.dateLabel(P.fromIso(t.due)))}</span>` : ''}</div>`;
      }).join('') + '</div>';
    }).join('');
    const open = list.length;
    view.backdrop.querySelector('.pr-tasks-count').textContent = `${open} open`;
    view.listEl.innerHTML = html || `<div class="pr-tasks-empty">${view.tasks.length ? 'No to-dos with a date. Type /due in a to-do, or choose Insert Due Date in the command palette.' : 'No open to-dos. Make a checklist in any note and its items show here.'}</div>`; // html-safe: html is built from escaped values above
  }

  async function load() {
    await N.editor.flush();  // the open note's latest to-dos count too
    view.tasks = await N.call(`plugin.${ID}.tasks`);
    if (view) render();
  }

  function close() {
    if (!view) return;
    view.backdrop.remove();
    document.removeEventListener('keydown', view.onKey, true);
    view = null;
  }

  P.openTasks = async function () {
    if (view) return;
    N.ui.closeTransient();
    const backdrop = N.el(`
      <div class="sheet-backdrop pr-tasks-backdrop open">
        <div class="pr-tasks" role="dialog" aria-label="Tasks">
          <div class="pr-tasks-bar">
            <span class="pr-tasks-title">${N.icon('checklist')}Tasks</span>
            <span class="pr-tasks-count"></span>
            <span class="tb-spacer"></span>
            <label class="pr-tasks-check"><input type="checkbox" data-tasks="undated" checked> To-dos without a date</label>
            <button class="push-btn" data-tasks="close">Close</button>
          </div>
          <div class="pr-tasks-list"><div class="pr-tasks-empty">Looking through your notes…</div></div>
        </div>
      </div>`);
    document.getElementById('overlay-root').appendChild(backdrop);
    N.ui.movable(backdrop.querySelector('.pr-tasks'));
    view = { backdrop, listEl: backdrop.querySelector('.pr-tasks-list'), tasks: [] };
    view.onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    document.addEventListener('keydown', view.onKey, true);
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
    backdrop.querySelector('[data-tasks="close"]').addEventListener('click', close);
    backdrop.querySelector('[data-tasks="undated"]').addEventListener('change', render);
    view.listEl.addEventListener('change', async (e) => {
      const row = e.target.closest('.pr-task');
      if (!row || !e.target.checked) return;
      row.classList.add('done');
      const task = view.tasks[+row.dataset.i];
      try {
        await P.tickTask(task);
      } catch (err) {  // the note changed meanwhile: show the list as it is now
        N.send('log', 'ticking a to-do failed', String(err && err.stack || err));
        N.ui.toast('That to-do has changed. The list is up to date again.');
      }
      if (view) await load();
    });
    view.listEl.addEventListener('click', (e) => {
      const text = e.target.closest('.pr-task-text');
      if (text) openTask(view.tasks[+text.closest('.pr-task').dataset.i]).catch(N.logError('opening a to-do'));
    });
    await load();
  };

  P.tasksView = () => view;

  N.commands.register({ id: 'productivity.tasks', title: 'Show Tasks', icon: 'checklist', key: 'Ctrl+Alt+A', run: P.openTasks, source: ID });
})(window.N = window.N || {});
