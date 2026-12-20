// The line about a new version (updates.js). Page tests never ask GitHub: the version is one found earlier.

const line = () => document.getElementById('update-line');
const button = (label) => Array.from(document.querySelectorAll('.update-sheet .push-btn')).find((b) => b.textContent === label);

test('a new version shows in the sidebar; Later keeps the line, Skip This Version removes it', async () => {
  assert(line().hidden, 'shown without a new version');
  await N.call('setSetting', 'updates.latest', { version: '99.0.0', changes: ['Notes <b>fly</b>'] });
  await N.updates.check();
  assert(!line().hidden && line().textContent.includes('Cahier 99.0.0'), line().textContent);
  line().click();
  const sheet = await until(() => document.querySelector('.update-sheet'), 'the dialog');
  eq(sheet.querySelector('li').innerHTML, 'Notes &lt;b&gt;fly&lt;/b&gt;');
  assert(sheet.textContent.includes(`You have ${N.state.version}.`), sheet.textContent);
  button('Later').click();
  assert(!line().hidden, 'Later removed the line');
  line().click();
  (await until(() => button('Skip This Version'), 'the dialog again')).click();
  await until(() => line().hidden, 'the line to go');
});

test('turned off in Settings, it tells nothing', async () => {
  await N.call('setSetting', 'updates.latest', { version: '99.0.1', changes: [] });
  await N.updates.check();
  assert(!line().hidden, 'a version after the skipped one is not shown');
  N.app.openSettings();
  const box = await until(() => document.querySelector('.settings-sheet input[name="updateCheck"]'), 'the setting');
  assert(box.checked, 'off at first');
  box.click();
  await until(() => line().hidden, 'the line to go');
});
