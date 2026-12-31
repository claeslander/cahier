// Places: Local is always there; the iCloud plugin (on in the test data) adds its place, its own view and
// its settings tab. The iCloud place itself isn't opened here: that would load iCloud.com.

test('the iCloud plugin adds its place before Local, and the switch shows', () => {
  eq(N.places.enabled().map((p) => p.id), ['icloud', 'local']);
  const buttons = Array.from(document.querySelectorAll('.sidebar-toolbar .mode-switch .mode-btn')).map((b) => b.textContent);
  eq(buttons.slice(0, 2), ['iCloud', 'Local']);
  assert(!document.body.classList.contains('single-part'), 'the switch is hidden');
  assert(N.places.get('icloud').view, 'iCloud has no view of its own');
});

test('the app starts on Local while iCloud isn\'t set up', () => {
  eq(N.state.mode, 'local');
  eq(document.body.dataset.place, 'local');
  assert(!document.body.classList.contains('place-view'), 'a place view is shown');
});

test('Settings: no "Use Local", and iCloud\'s own tab comes from the plugin', async () => {
  await N.app.openSettings();
  const sheet = await until(() => document.querySelector('.settings-sheet'), 'Settings');
  assert(!sheet.querySelector('[name="localEnabled"], [name="icloudEnabled"]'), 'an old iCloud or Local switch');
  const tab = sheet.querySelector('.pref-tab[data-tab="icloud"]');
  assert(tab, 'no iCloud tab');
  tab.click();
  assert(sheet.querySelector('[data-icloud="signout"]'), 'no Sign Out button');
});

test('the core page has no iCloud of its own: it all comes from the plugin', async () => {
  const html = await (await fetch('cahier://app/index.html')).text();
  for (const id of ['icloud-pane', 'icloud-banner', 'icloud-freeze', 'importer.js']) assert(!html.includes(id), `${id} is still in the page`);
  assert(document.getElementById('icloud-pane'), 'the plugin did not add its pane');
});

test('with only Local, an empty sidebar toolbar row shrinks so the folders start at the top', () => {
  const bar = document.querySelector('#sidebar .sidebar-toolbar');
  const tall = bar.getBoundingClientRect().height;
  document.body.classList.add('single-part');
  try {
    const empty = bar.querySelector('.traffic').classList.contains('empty');
    const h = bar.getBoundingClientRect().height;
    if (empty) assert(h < 20, `still ${h}px high`);
    else eq(h, tall, 'the row with the window buttons keeps its height');
  } finally {
    document.body.classList.remove('single-part');
  }
});

test('with the folders hidden, the list has the places switch and names its folder; a new folder brings them back', async () => {
  const seen = (el) => el.offsetParent !== null;
  const sidebar = document.getElementById('sidebar');
  const button = document.querySelector('.list-toolbar [data-action="toggleSidebar"]');
  const places = document.querySelector('.list-places .mode-switch');
  assert(seen(sidebar) && !seen(places), 'the switch shows twice');
  document.getElementById('sidebar-scroll').querySelector('.sb-row[data-folder]').click();
  await until(() => N.state.scope.type === 'folder', 'the folder to open');
  button.click();
  assert(!seen(sidebar), 'the folders still show');
  assert(N.state.settings.sidebarHidden, 'not remembered');
  eq(Array.from(places.querySelectorAll('.mode-btn')).filter(seen).map((b) => b.textContent), ['iCloud', 'Local']);
  assert(places.querySelector('.active').dataset.place === 'local', 'the place is not marked');
  eq(document.querySelector('.list-header-title').textContent, N.state.folders.find((f) => f.id === N.state.scope.id).name);
  const [pane, bar] = [document.getElementById('list-pane'), document.querySelector('.list-toolbar')];
  assert(bar.scrollWidth <= pane.clientWidth, 'the buttons above the list do not fit');
  await N.app.newFolder();
  assert(seen(sidebar), 'nowhere to type the name of the new folder');
});

test('with only Local, hidden folders leave no places switch above the list', () => {
  const { classList } = document.body;
  if (!N.state.settings.sidebarHidden) N.app.toggleSidebar();
  const row = document.querySelector('.list-places');
  assert(row.offsetHeight > 0, 'no switch with two places');
  classList.add('single-part');
  try {
    eq(row.offsetHeight, 0);
  } finally {
    classList.remove('single-part');
    N.app.toggleSidebar();
  }
});
