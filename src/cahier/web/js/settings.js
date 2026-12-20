// The app's sheets: Settings (its own tabs and those plugins register), Keyboard Shortcuts and About.
// Part of the app (N.app), loaded after app.js.
(function (N) {
  const A = N.app;
  const S = N.state;
  const _ = A._;

  A.openSettings = async () => {
    if (document.querySelector('#overlay-root .sheet-backdrop')) return;
    await N.places.beforeOverlay();  // a place's own view steps aside for the dialog
    drawSettings();
  };

  let settingsTab = 'general';  // the tab Settings opens on: the last one used

  function drawSettings() {
    const sel = (name, options, value) => `<select name="${name}">` +
      options.map(([v, l]) => `<option value="${v}"${String(v) === String(value) ? ' selected' : ''}>${l}</option>`).join('') + '</select>';
    const check = (name, label, value) =>
      `<label class="pref-check"><input type="checkbox" name="${name}"${value ? ' checked' : ''}><span>${label}</span></label>`;
    const note = (text) => `<div class="pref-note">${text}</div>`;
    const row = (label, control, top = false) =>
      `<div class="pref-row${top ? ' pref-top' : ''}"><span>${label}</span><div class="pref-control">${control}</div></div>`;
    const tabs = [
      ['general', 'General', 'gear', `
        ${row('Style:', `${sel('style', [['system', 'System'], ['classic', 'Classic']], _.styleName())}
          ${note('System follows your desktop: its window buttons, font, accent colour and icons. Classic is the original look.')}`, true)}
        ${row('Appearance:', sel('appearance', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], S.settings.appearance || 'system'))}
        ${_.styleName() === 'system' ? '' : row('Sidebar:', `${check('noTransparency', 'Disable transparency', _.noTransparency())}
          <div class="pref-inline" data-glass-row ${_.noTransparency() ? 'hidden' : ''}>Transparency ${sel('sidebarGlass', [[0.04, 'Subtle'], [0.1, 'Light'], [0.2, 'Medium']], _.sidebarGlass() || 0.04)}</div>`, true)}
        ${row('Background:', `${check('background', 'Keep Cahier running in the background', !!S.settings.background)}
          ${note('Opens instantly: closing only hides the window.')}`, true)}
        ${row('Updates:', `${check('updateCheck', 'Tell me when there is a new version', S.settings.updateCheck !== false)}
          ${note('Asks GitHub once a day which version is the newest. Nothing about you or your notes is sent.')}`, true)}`],
      ['notes', 'Notes', 'allNotes', `
        ${row('Sort notes by:', sel('sortBy', [['updated', 'Date Edited'], ['created', 'Date Created'], ['title', 'Title']], S.settings.sortBy || 'updated'))}
        ${row('List:', `${check('groupByDate', 'Group notes by date', S.settings.groupByDate !== false)}
          ${check('showCounts', 'Show note counts', S.settings.showCounts !== false)}`, true)}
        ${row('Locked notes:', S.lock.configured ? '<button class="push-btn" data-pref="changePassword">Change Password…</button>' : '<span class="pref-muted">No password set yet</span>')}`],
      ['editor', 'Editor', 'pen', `
        ${row('New notes start with:', sel('newNoteStyle', [['title', 'Title'], ['heading', 'Heading'], ['subheading', 'Subheading'], ['body', 'Body']], S.settings.newNoteStyle || 'title'))}
        ${row('Default text size:', sel('textSize', [12, 13, 14, 15, 16, 17, 18, 20, 22].map((s) => [s, s + ' pt']), S.settings.textSize || 15))}
        ${row('Checklists:', check('sortChecked', 'Move checked items to the bottom', !!S.settings.sortChecked), true)}
        ${row('Typing:', `${check('slashCommands', 'Slash commands', S.settings.slashCommands !== false)}
          ${note('Type / to format a line.')}`, true)}`],
      ...N.settingsTabs.all().map((t) => [t.id, t.label, t.icon || 'gear', t.render()]),
    ];
    const extraTab = (el) => {
      const page = el.closest('.pref-page');
      return page && N.settingsTabs.all().find((t) => t.id === page.dataset.page);
    };
    const current = tabs.some(([id]) => id === settingsTab) ? settingsTab : 'general';
    const html = `
      <div class="prefs">
        <div class="pref-tabs" role="tablist">${tabs.map(([id, label, icon]) =>
          `<button class="pref-tab${id === current ? ' on' : ''}" data-tab="${id}" role="tab">${N.icon(icon)}<span>${label}</span></button>`).join('')}</div>
        <div class="pref-pages">${tabs.map(([id, , , body]) =>
          `<div class="pref-page" data-page="${id}"${id === current ? '' : ' hidden'}>${body}</div>`).join('')}</div>
      </div>`;
    N.ui.sheet({
      title: 'Settings', icon: false, html, wide: true, className: 'settings-sheet',
      buttons: [{ label: 'Done', value: 'ok', primary: true }],
      onOpen(sheet) {
        for (const t of N.settingsTabs.all()) {
          const page = sheet.querySelector(`.pref-page[data-page="${CSS.escape(t.id)}"]`);
          if (page && t.onOpen) t.onOpen(page, sheet);
        }
        // A screen reader names a field by its row's label ("Sort notes by:"), the app's and the plugins'.
        for (const row of sheet.querySelectorAll('.pref-row')) {
          const label = (row.querySelector(':scope > span') || {}).textContent || '';
          for (const field of row.querySelectorAll('select, input:not([type="checkbox"]), textarea')) {
            if (!field.hasAttribute('aria-label') && label.trim()) field.setAttribute('aria-label', label.trim().replace(/:$/, ''));
          }
        }
        sheet.addEventListener('change', (e) => {
          const t = e.target;
          const extra = extraTab(t);
          if (extra) { if (extra.onChange) extra.onChange(t, sheet); return; }
          if (t.name === 'background') {
            S.settings.background = t.checked;
            N.call('setBackground', t.checked);
            return;
          }
          const v = t.type === 'checkbox' ? t.checked : (t.name === 'textSize' || t.name === 'sidebarGlass') ? +t.value : t.value;
          A.setSetting(t.name, v);
          if (t.name === 'updateCheck') N.updates.check().catch(N.logError('looking for a new version'));
          if (t.name === 'appearance') _.applyTheme();
          if (t.name === 'style') _.applyStyle(true).then(() => { _.applyLayout(); N.renderIcons(sheet, true); });
          if (t.name === 'textSize') _.applyTextSize();
          if (['sortBy', 'groupByDate'].includes(t.name)) N.notelist.render();
          if (t.name === 'showCounts') N.sidebar.render();
          if (t.name === 'sidebarGlass') _.applyLayout();
          if (t.name === 'noTransparency') {
            _.applyLayout();
            sheet.querySelector('[data-glass-row]').hidden = t.checked;
          }
        });
        // Every tab gets the height of the tallest one, so the window doesn't jump when switching.
        const pages = N.$$('.pref-page', sheet);
        const tallest = Math.max(...pages.map((pg) => { const was = pg.hidden; pg.hidden = false; const h = pg.offsetHeight; pg.hidden = was; return h; }));
        sheet.querySelector('.pref-pages').style.minHeight = tallest + 'px';
        sheet.addEventListener('click', (e) => {
          const tab = e.target.closest('.pref-tab');
          if (tab) {
            settingsTab = tab.dataset.tab;
            N.$$('.pref-tab', sheet).forEach((b) => b.classList.toggle('on', b === tab));
            pages.forEach((pg) => { pg.hidden = pg.dataset.page !== settingsTab; });
            return;
          }
          if (e.target.closest('[data-pref="changePassword"]')) {
            sheet.closest('.sheet-backdrop').remove();
            A.changePassword();
          }
        });
      },
    });
  }

  A.showShortcuts = function () {
    const rows = N.keymap.rows();
    N.ui.sheet({
      title: 'Keyboard Shortcuts', icon: false, wide: true,
      html: '<table class="shortcuts">' + rows.map(([a, k]) => `<tr><td>${N.esc(a)}</td><td><kbd>${N.esc(k)}</kbd></td></tr>`).join('') + '</table>',
      buttons: [{ label: 'Done', value: 'ok', primary: true }],
    });
  };

  A.showAbout = function () {
    N.ui.sheet({
      title: 'Cahier',
      message: `Version ${S.version}\nA fast, private notes app. Notes in Local are stored on this computer only.`,
      buttons: [{ label: 'OK', value: 'ok', primary: true }],
    });
  };

  // After a plugin with page code was turned on or off (plugins.js reloadPage): Settings again, on the same
  // tab and scrolled the same way, then the window lets go of the still picture it showed meanwhile.
  A.reopenSettings = function () {
    const saved = sessionStorage.getItem('cahier.reopenSettings');
    if (!saved) return;
    sessionStorage.removeItem('cahier.reopenSettings');
    const { tab, scrolled } = JSON.parse(saved);
    settingsTab = tab;
    drawSettings();
    const sheet = document.querySelector('.settings-sheet');
    for (const [path, top] of scrolled) {
      const el = path ? sheet.querySelector(path) : sheet;
      if (el) el.scrollTop = top;
    }
    requestAnimationFrame(() => requestAnimationFrame(() => N.send('releasePicture')));  // once it has been painted
  };

})(window.N = window.N || {});
