// The importers (plugins/import-*): each imports a small synthetic export (tests/fixtures/import).

async function runImport(plugin, fixture) {
  await N.call('testSetPick', `import/${fixture}`);
  const before = new Set(N.state.notes.keys());
  await N.plugins.invoke(`io.github.claeslander.cahier.import-${plugin}`, 'command', 'import', {});
  const added = Array.from(N.state.notes.values()).filter((n) => !before.has(n.id));
  const bodies = {};
  for (const n of added) bodies[n.title] = (await N.call('getNote', n.id)).body;
  return { added, bodies, byTitle: (t) => added.find((n) => n.title === t) };
}

const folderName = (id) => (N.state.folders.find((f) => f.id === id) || {}).name;

test('Obsidian: folders, tags, links as text, pictures stored, hidden folders left out', async () => {
  const r = await runImport('obsidian', 'obsidian/My Vault');
  eq(r.added.map((n) => n.title).sort(), ['Ideas', 'Plans']);
  eq(folderName(r.byTitle('Ideas').folderId), 'My Vault');
  eq(folderName(r.byTitle('Plans').folderId), 'Work');
  eq(r.byTitle('Ideas').tags.sort(), ['project', 'writing']);
  assert(r.bodies.Ideas.includes('the plans') && !r.bodies.Ideas.includes('[['), r.bodies.Ideas);
  assert(/<img[^>]+src="notes-file:\/\/attachment\/[0-9a-f]{12}-imported\.png"/.test(r.bodies.Ideas), `the picture is not a stored file: ${r.bodies.Ideas.slice(0, 400)}`);
  assert(r.bodies.Plans.includes('data-checked="true"'), 'the ticked item');
});

test('Google Keep: checklists, labels, pictures and dates; trashed notes left out', async () => {
  const r = await runImport('keep', 'keep/Keep');
  eq(r.added.map((n) => n.title).sort(), ['Holiday ideas', 'Shopping']);
  const shop = r.byTitle('Shopping');
  eq(folderName(shop.folderId), 'Google Keep');
  eq(shop.tags, ['errands']);
  eq(shop.createdAt, 1700000000);
  eq(shop.updatedAt, 1700000500);
  assert(/<li data-checked="true">Milk<\/li><li>Bread<\/li>/.test(r.bodies.Shopping), r.bodies.Shopping);
  assert(r.bodies['Holiday ideas'].includes('notes-file://attachment/'), 'the picture');
});

test('Notion: names without ids, nested folders, pictures, a database as a table', async () => {
  const r = await runImport('notion', 'notion/Export-01234567');
  eq(r.added.map((n) => n.title).sort(), ['Home', 'Sub page', 'Tasks']);
  eq(folderName(r.byTitle('Home').folderId), 'Export-01234567');
  eq(folderName(r.byTitle('Sub page').folderId), 'Home');
  assert(r.bodies.Home.includes('notes-file://attachment/'), 'the picture');
  assert(!/[0-9a-f]{32}/.test(r.bodies.Home), 'a Notion id is left in the text');
  assert(r.bodies.Tasks.includes('<table class="nt-table">') && r.bodies.Tasks.includes('Write, edit'), r.bodies.Tasks);
});

test('Evernote: content, checkboxes, tags, a picture found by its hash, dates', async () => {
  const r = await runImport('evernote', 'evernote');
  eq(r.added.map((n) => n.title), ['Trip notes']);
  const trip = r.byTitle('Trip notes');
  eq(folderName(trip.folderId), 'Travel');
  eq(trip.tags, ['travel']);
  eq(trip.createdAt, Date.UTC(2023, 0, 15, 10, 15, 0) / 1000);
  assert(r.bodies['Trip notes'].includes('☑ Pack') && r.bodies['Trip notes'].includes('☐ Book train'), r.bodies['Trip notes']);
  assert(r.bodies['Trip notes'].includes('notes-file://attachment/'), 'the picture');
});

test('"Import from Another App" turns the importer on and runs it', async () => {
  const keep = 'io.github.claeslander.cahier.import-keep';
  await N.call('pluginSetEnabled', keep, false, false);
  await N.plugins.reload();
  assert(!N.commands.get(`${keep}:import`), 'the importer is still on');
  await N.call('testSetPick', 'import/keep/Keep');
  const before = N.state.notes.size;
  const done = N.welcome.open();
  const button = await until(() => document.querySelector('.welcome-source[data-source="keep"]'), 'the choices');
  button.click();
  await done;
  assert((await N.call('pluginList')).find((p) => p.id === keep).enabled, 'the importer was not turned on');
  eq(N.state.notes.size - before, 2, 'notes imported');
});

test('Settings → Plugins shows the importers in one folded group, which stays open when one is switched', async () => {
  N.app.openSettings();
  (await until(() => document.querySelector('.pref-tab[data-tab="plugins"]'), 'the Plugins tab')).click();
  const group = await until(() => document.querySelector('.plugins-list .plugin-group'), 'the group');
  assert(!group.open, 'the group starts open');
  const importers = '[data-plugin-id*=".cahier.import-"]';
  eq(group.querySelectorAll(importers).length, 4);
  eq(document.querySelectorAll(`.plugins-list > ${importers}`).length, 0, 'importers outside the group');
  group.querySelector('summary').click();
  assert(group.open, 'a click opens the group');
  const input = group.querySelector('[data-plugin-id$=".import-keep"] input');
  const was = input.checked;
  input.click();
  const redrawn = await until(() => {
    const g = document.querySelector('.plugins-list .plugin-group');
    return g && g !== group && g;
  }, 'the list drawn again');
  assert(redrawn.open, 'the group folded');
  eq(redrawn.querySelector('[data-plugin-id$=".import-keep"] input').checked, !was);
});
