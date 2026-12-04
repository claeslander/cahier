// The iCloud place, in Cahier's own page (a native plugin's page code: trusted, see plugin.json).
// Python lays iCloud Notes on the web over #icloud-area (place.py); this file reserves that area, keeps
// the live view in place, and swaps it for a picture of itself while a menu or dialog of the page is
// open over it (the live view lies above the page, so a menu would otherwise appear underneath).
(function (N) {
  const ID = 'io.github.claeslander.cahier.icloud';
  const call = (method, ...args) => N.call(`plugin.${ID}.${method}`, ...args);
  const body = document.body;

  let shown = false;          // the live view is laid over the page
  let frozen = false;         // the picture stands in for it
  let freezing = null;        // promise while the live view is being swapped for its picture
  let freezeDone = null;
  let thawTimer = null;
  let configured = null;      // a promise of whether iCloud has been set up
  const active = () => N.state.mode === 'icloud';
  const isCovered = () => !!document.querySelector('#overlay-root .sheet-backdrop, #overlay-root .menu, #overlay-root .popover, #overlay-root .palette-backdrop');
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  // ------------------------------------------------------------- the pane

  const pane = N.el(`
    <div id="icloud-pane">
      <div class="toolbar icloud-toolbar">
        <div class="toolbar sidebar-toolbar icloud-side">
          <div class="traffic" data-traffic></div>
          <div class="tb-spacer"></div>
          <div class="mode-switch" role="group" aria-label="Places"></div>
        </div>
        <div class="tb-spacer"></div>
        <button class="tb-btn icloud-more" title="More" aria-label="More" data-icon="more"></button>
        <div class="wm-buttons" data-wm-right></div>
      </div>
      <div id="icloud-area"><span class="icloud-spinner" data-icon="sync"></span><span>Loading iCloud Notes…</span></div>
    </div>`);
  document.getElementById('app').appendChild(pane);
  const picture = N.el('<img id="icloud-freeze" alt="" hidden>');
  document.body.appendChild(picture);
  pane.querySelector('.icloud-more').addEventListener('click', (e) => openMenu(e.currentTarget));

  // ---------------------------------------------------------- live view

  function showLive() {
    const r = document.getElementById('icloud-area').getBoundingClientRect();
    const box = { left: r.left, top: r.top, right: window.innerWidth - r.right, bottom: window.innerHeight - r.bottom,
      pageWidth: window.innerWidth };
    call('show', box).catch(N.logError('showing iCloud'));
    shown = true;
    if (frozen) setTimeout(unfreeze, 150);  // reviewed: GTK gives no signal when the live view has painted; the picture stays a moment longer
  }

  function hideLive() {
    if (!shown) return;
    call('hide').catch(N.logError('hiding iCloud'));
    shown = false;
  }

  function freeze() {
    if (!active() || !shown) return freezing || Promise.resolve();
    shown = false;
    freezing = new Promise((resolve) => { freezeDone = resolve; });
    call('freeze').catch(() => N.icloud.frozen(null));
    return freezing;
  }

  function unfreeze() {
    if (!frozen) return;
    frozen = false;
    picture.hidden = true;
    picture.removeAttribute('src');
    call('forgetFrozen').catch(N.logError('removing the iCloud picture'));
  }

  // Keeps the live view exactly over its area, and out of the way of the page's menus and dialogs.
  function sync() {
    const covered = isCovered();
    body.classList.toggle('icloud-covered', active() && covered);
    if (!active()) hideLive();
    else if (covered) { if (shown) freeze(); }
    else if (frozen || freezing) {
      // A menu often closes to open a dialog (Settings…): iCloud shouldn't flash in between.
      clearTimeout(thawTimer);
      thawTimer = setTimeout(() => { if (active() && !isCovered()) showLive(); }, 150);  // reviewed: see above
    } else showLive();
  }

  N.icloud = {
    // Python hands over the picture of the live view (or null when there is none, e.g. while loading).
    async frozen(url, rect) {
      if (url) {
        frozen = true;
        // Exactly where (and as large as) the live view is, so nothing shifts when they swap.
        Object.assign(picture.style, { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px' });
        picture.src = url;
        await picture.decode().catch(N.logError('decoding the iCloud picture'));
        picture.hidden = false;
        await nextFrame();
      }
      await call('hide').catch(N.logError('hiding iCloud'));
      const done = freezeDone;
      freezing = freezeDone = null;
      if (done) done();
    },
  };

  // ---------------------------------------------------------- the place

  N.places.register({
    id: 'icloud', label: 'iCloud', title: 'iCloud Notes', order: 10,
    // The app opens here only once iCloud has been set up; until then it opens on Local.
    canStart: () => (configured = configured || call('state').then((s) => s.configured)),
    view: {
      show() { unfreeze(); sync(); },
      hide() { unfreeze(); hideLive(); },
      beforeOverlay: freeze,
    },
  });
  new ResizeObserver(() => { if (active()) sync(); }).observe(document.getElementById('icloud-area'));
  new MutationObserver(() => { if (active()) sync(); }).observe(document.getElementById('overlay-root'), { childList: true });
  N.renderIcons(pane);

  // ------------------------------------------------- menu and settings

  async function openMenu(anchor) {
    await freeze();  // the menu opens above iCloud straight away
    N.ui.menuFor(anchor, [
      { label: 'Settings…', shortcut: 'Ctrl+,', action: () => N.commands.run('app.settings') },
      { label: 'Keyboard Shortcuts', action: () => N.commands.run('app.shortcuts') },
      { label: 'About Cahier', action: () => N.commands.run('app.about') },
      '-',
      { label: 'Quit Cahier', shortcut: 'Ctrl+Q', action: () => N.send('quitApp') },
    ]);
  }

  N.settingsTabs.register({
    id: 'icloud', label: 'iCloud', icon: 'cloud', source: ID,
    render: () => '<div class="pref-row pref-top"><span>Account:</span><div class="pref-control">' +
      '<button class="push-btn" data-icloud="signout">Sign Out of iCloud</button>' +
      '<div class="pref-note">Forgets the session on this computer. Your notes stay in iCloud.</div></div></div>' +
      '<div class="pref-note icloud-about">You sign in on Apple\'s own page; your password never reaches Cahier. ' +
      'Turn iCloud off in Settings → Plugins.</div>',
    onOpen(page) {
      page.addEventListener('click', async (e) => {
        if (!e.target.closest('[data-icloud="signout"]')) return;
        if (!(await N.ui.confirm('Sign out of iCloud?', 'Cahier forgets your iCloud session. Your notes stay in iCloud.', 'Sign Out'))) return;
        configured = Promise.resolve(false);
        await call('signOut');
        N.ui.toast('Signed out of iCloud');
      });
    },
  });
})(window.N = window.N || {});
