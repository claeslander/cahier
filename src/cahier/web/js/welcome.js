// "Coming from another app?": shown on the first start, and later from ⋯ → Import from Another App.
// A choice turns on the matching importer (plugins/import-*) and runs it; Apple Notes turns on the iCloud
// plugin and opens its place, to sign in.
(function (N) {
  const IMPORTER = 'io.github.claeslander.cahier.import-';
  const SOURCES = [
    { id: 'icloud', label: 'Apple Notes', detail: 'Your iCloud notes, right next to your own', icon: 'cloud' },
    { id: 'obsidian', label: 'Obsidian', detail: 'A vault, or any folder of Markdown files', icon: 'folder' },
    { id: 'notion', label: 'Notion', detail: 'An export as Markdown & CSV, unzipped', icon: 'folder' },
    { id: 'evernote', label: 'Evernote', detail: 'Export files (.enex)', icon: 'file' },
    { id: 'keep', label: 'Google Keep', detail: 'The Keep folder of a Google Takeout export', icon: 'folder' },
  ];

  async function choose(id) {
    if (id === 'icloud') {
      if (N.places.get('icloud')) { await N.app.setMode('icloud'); return; }
      N.app.setSetting('lastMode', 'icloud');  // after the reload that adds the plugin to the page
      await N.plugins.setEnabled('io.github.claeslander.cahier.icloud', true);
      return;
    }
    const plugin = IMPORTER + id;
    const info = (await N.call('pluginList')).find((p) => p.id === plugin);
    if (!info || !info.manifest) {
      N.ui.alert('This importer isn\'t installed', `The plugin ${plugin} is missing from this installation.`);
      return;
    }
    if (!info.enabled) {
      await N.call('pluginSetEnabled', plugin, true, false);
      await N.plugins.reload();
    }
    await N.commands.run(`${plugin}:import`);
  }

  N.welcome = {
    async open({ first = false } = {}) {
      let picked = null;
      const html = '<div class="welcome-sources">' + SOURCES.map((s) =>
        `<button class="welcome-source" data-source="${s.id}">${N.icon(s.icon)}<span><b>${N.esc(s.label)}</b>` +
        `<span>${N.esc(s.detail)}</span></span></button>`).join('') + '</div>';
      await N.ui.sheet({
        title: first ? 'Welcome to Cahier' : 'Import from Another App',
        message: first ? 'Coming from another notes app? Bring your notes along: folders, tags, checklists, pictures and dates.'
          : 'Folders, tags, checklists, pictures and dates come along.',
        html, icon: first ? 'notesApp' : false, className: 'welcome-sheet',
        buttons: [{ label: first ? 'Start Fresh' : 'Cancel', value: null, primary: first }],
        onOpen(sheet) {
          sheet.addEventListener('click', (e) => {
            const b = e.target.closest('[data-source]');
            if (!b) return;
            picked = b.dataset.source;
            sheet.closest('.sheet-backdrop').querySelector('.sheet-buttons .push-btn').click();
          });
        },
      });
      if (picked) await choose(picked).catch((err) => N.ui.alert('The import didn\'t finish', String(err.message || err)));
    },
  };
})(window.N = window.N || {});
