// The toolbar's menus: Format, attachments, the lock, Share and the ⋯ menu. Part of the app (N.app),
// loaded after app.js.
(function (N) {
  const A = N.app;
  const S = N.state;
  const _ = A._;

  function formatPopover(anchor) {
    const content = N.el(`
      <div class="fmt">
        <div class="fmt-title">Format</div>
        <div class="fmt-styles">
          <button data-style="title" class="fs-title">Title</button>
          <button data-style="heading" class="fs-heading">Heading</button>
          <button data-style="subheading" class="fs-subheading">Subheading</button>
          <button data-style="body" class="fs-body">Body</button>
          <button data-style="mono" class="fs-mono">Monostyled</button>
        </div>
        <div class="fmt-group fmt-inline">
          <button data-inline="bold" title="Bold (Ctrl+B)"><b>B</b></button>
          <button data-inline="italic" title="Italic (Ctrl+I)"><i>I</i></button>
          <button data-inline="underline" title="Underline (Ctrl+U)"><u>U</u></button>
          <button data-inline="strike" title="Strikethrough"><s>S</s></button>
          <button data-inline="superscript" title="Superscript (Ctrl+Alt+=)"><span>x<sup>2</sup></span></button>
          <button data-inline="subscript" title="Subscript (Ctrl+Alt+-)"><span>x<sub>2</sub></span></button>
        </div>
        <div class="fmt-row">
          <div class="fmt-group">
            <button data-list="bullet" title="Bulleted List (Ctrl+Shift+7)">${N.icon('bulleted')}</button>
            <button data-list="dashed" title="Dashed List (Ctrl+Shift+8)">${N.icon('dashed')}</button>
            <button data-list="numbered" title="Numbered List (Ctrl+Shift+9)">${N.icon('numbered')}</button>
          </div>
          <div class="fmt-group">
            <button data-cmd="outdent" title="Decrease Indent (Ctrl+[)">${N.icon('outdent')}</button>
            <button data-cmd="indent" title="Increase Indent (Ctrl+])">${N.icon('indent')}</button>
          </div>
          <div class="fmt-group">
            <button data-cmd="quote" title="Block Quote (Ctrl+')">${N.icon('quote')}</button>
          </div>
        </div>
        <div class="fmt-colors">
          <button data-color="" class="fc-none" title="Default colour"></button>
          <button data-color="#af52de" style="--c:#af52de" title="Purple"></button>
          <button data-color="#ff2d55" style="--c:#ff2d55" title="Pink"></button>
          <button data-color="#ff9500" style="--c:#ff9500" title="Orange"></button>
          <button data-color="#00c7be" style="--c:#00c7be" title="Mint"></button>
          <button data-color="#0a84ff" style="--c:#0a84ff" title="Blue"></button>
        </div>
      </div>`);
    const sync = () => {
      const s = N.editor.state();
      N.$$('[data-style]', content).forEach((b) => b.classList.toggle('active', b.dataset.style === s.style));
      N.$$('[data-inline]', content).forEach((b) => b.classList.toggle('active', !!s[b.dataset.inline]));
      N.$$('[data-list]', content).forEach((b) => b.classList.toggle('active', b.dataset.list === s.list));
      N.$('[data-cmd="quote"]', content).classList.toggle('active', s.quote);
    };
    content.addEventListener('mousedown', (e) => e.preventDefault());
    content.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.style) N.editor.setStyle(b.dataset.style);
      else if (b.dataset.inline) N.editor.toggleInline(b.dataset.inline);
      else if (b.dataset.list) N.editor.toggleList(b.dataset.list);
      else if (b.dataset.cmd === 'indent') N.editor.indent();
      else if (b.dataset.cmd === 'outdent') N.editor.outdent();
      else if (b.dataset.cmd === 'quote') N.editor.toggleQuote();
      else if (b.dataset.color !== undefined) N.editor.setColor(b.dataset.color);
      sync();
    });
    N.ui.popover(anchor, content, { className: 'format-popover' });
    sync();
  }

  // The GTK file chooser, run from Python: it copies the chosen files into the attachments folder.
  async function pickFiles(imagesOnly, range) {
    range = range || N.editor.saveRange();
    N.editor.insertAttachments(await N.call('chooseAttachments', imagesOnly, N.editor.noteId()), range);
  }

  A.insertPhotos = () => pickFiles(true);
  A.attachFile = () => pickFiles(false);

  function mediaMenu(anchor) {
    const range = N.editor.saveRange();
    N.ui.menuFor(anchor, N.menus.build('media', [
      { label: 'Photos…', icon: 'photo', action: () => pickFiles(true, range) },
      { label: 'Attach File…', icon: 'paperclip', action: () => pickFiles(false, range) },
      '-',
      { label: 'Sketch', icon: 'pen', action: () => N.sketch() },
    ], { noteId: S.currentNoteId, range }));
  }

  function lockMenu(anchor) {
    const n = _.currentNote();
    if (!n) return;
    const items = [];
    if (!n.locked) items.push({ label: 'Lock Note', shortcut: 'Ctrl+L', action: () => A.lockNote() });
    else items.push({ label: 'Remove Lock', action: () => A.removeLock() });
    if (S.lock.unlocked) items.push({ label: 'Close All Locked Notes', action: () => A.closeLockedNotes() });
    if (S.lock.configured) items.push('-', { label: 'Change Password…', action: () => A.changePassword() });
    N.ui.menuFor(anchor, items);
  }

  function shareMenu(anchor) {
    N.ui.menuFor(anchor, N.menus.build('share', [
      { label: 'Export as PDF…', icon: 'file', action: () => A.exportNote('pdf') },
      { label: 'Export as HTML…', action: () => A.exportNote('html') },
      { label: 'Export as Markdown…', action: () => A.exportNote('markdown') },
      { label: 'Export as Plain Text…', action: () => A.exportNote('text') },
      '-',
      { label: 'Copy Note Text', action: () => A.copyText(N.editor.contentText()) },
      { label: 'Copy as Markdown', action: () => A.copyText(N.convert.toMarkdown(N.editor.root())) },
      '-',
      { label: 'Print…', shortcut: 'Ctrl+P', action: () => N.send('print') },
      ..._.versionMenuItems(),
    ], { noteId: S.currentNoteId }));
  }

  function moreMenu(anchor) {
    const sortBy = S.settings.sortBy || 'updated';
    const setSort = (v) => { A.setSetting('sortBy', v); N.notelist.render(); };
    N.ui.menuFor(anchor, N.menus.build('more', [
      { label: 'New Folder', shortcut: 'Ctrl+Shift+N', action: () => A.newFolder() },
      { label: 'Import Files…', action: () => A.importNotes() },
      { label: 'Import from Another App…', action: () => N.welcome.open() },
      {
        label: 'Export All Notes', submenu: [
          { label: 'As Markdown…', action: () => A.exportAll('md') },
          { label: 'As HTML…', action: () => A.exportAll('html') },
        ],
      },
      '-',
      { label: 'View as List', checked: S.view === 'list', shortcut: 'Ctrl+1', action: () => _.setView('list') },
      { label: 'View as Gallery', checked: S.view === 'gallery', shortcut: 'Ctrl+2', action: () => _.setView('gallery') },
      { label: 'Show Folders', checked: !S.settings.sidebarHidden, shortcut: 'Ctrl+Alt+S', action: () => A.toggleSidebar() },
      {
        label: 'Sort By', submenu: [
          { label: 'Date Edited', checked: sortBy === 'updated', action: () => setSort('updated') },
          { label: 'Date Created', checked: sortBy === 'created', action: () => setSort('created') },
          { label: 'Title', checked: sortBy === 'title', action: () => setSort('title') },
        ],
      },
      { label: 'Group by Date', checked: S.settings.groupByDate !== false, action: () => { A.setSetting('groupByDate', S.settings.groupByDate === false); N.notelist.render(); } },
      N.menus.SLOT,
      { label: 'Command Palette…', shortcut: 'Ctrl+Shift+P', action: () => A.openPalette && A.openPalette() },
      { label: 'Settings…', shortcut: 'Ctrl+,', action: () => A.openSettings() },
      { label: 'Keyboard Shortcuts', action: () => A.showShortcuts() },
      { label: 'About Cahier', action: () => A.showAbout() },
      '-',
      { label: 'Quit Cahier', shortcut: 'Ctrl+Q', action: () => N.send('quitApp') },
    ], { noteId: S.currentNoteId }));
  }

  Object.assign(_.actions, {
    formatMenu: (b) => formatPopover(b),
    mediaMenu: (b) => mediaMenu(b),
    shareMenu: (b) => shareMenu(b),
    lockMenu: (b) => lockMenu(b),
    moreMenu: (b) => moreMenu(b),
  });
})(window.N);
