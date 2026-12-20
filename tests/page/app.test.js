// The app's own modules: notes and their undo (noteactions.js), the toolbar menus (menus.js), locking
// (locking.js), the sheets (settings.js), export (export.js).

const noteNamed = (title) => Array.from(N.state.notes.values()).find((x) => x.title === title);

async function fillSheet(values) {
  const sheet = await until(() => document.querySelector('#overlay-root .sheet'), 'a dialog');
  for (const [name, value] of Object.entries(values)) sheet.querySelector(`input[name="${name}"]`).value = value;
  sheet.querySelector('.push-btn.primary').click();
  await until(() => !sheet.isConnected, 'the dialog to close');
}

test('locking a note asks for a new password, and removing the lock gives its text back', async () => {
  const n = noteNamed('First note');
  await N.app.selectNote(n.id, { force: true });
  const locking = N.app.lockNote(n.id);
  await fillSheet({ pw: 'secret words', verify: 'secret words', hint: 'test' });
  await locking;
  assert(N.state.notes.get(n.id).locked, 'not locked');
  const { body } = await N.call('getNote', n.id);
  assert(body.includes('One two three'), 'the unlocked note can\'t be read');
  await N.app.removeLock(n.id);
  assert(!N.state.notes.get(n.id).locked, 'still locked');
  assert(N.editor.root().textContent.includes('One two three'), N.editor.root().textContent);
});

test('Settings, Keyboard Shortcuts and About open', async () => {
  for (const [open, selector] of [[N.app.openSettings, '.settings-sheet'], [N.app.showShortcuts, '.sheet'], [N.app.showAbout, '.sheet']]) {
    open();
    const sheet = await until(() => document.querySelector(`#overlay-root ${selector}`), selector);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await until(() => !sheet.isConnected, `${selector} to close`);
  }
});

test('export and copy are there', () => {
  for (const f of ['exportNote', 'exportAll', 'importNotes', 'copyText']) eq(typeof N.app[f], 'function', f);
});

test('undo puts a moved note back, and redo moves it again', async () => {
  const n = noteNamed('First note');
  const from = n.folderId;
  const to = await N.call('createFolder', 'Undo test', null);
  N.state.folders.push(to);
  await N.app.moveNote(n.id, to.id);
  eq(N.state.notes.get(n.id).folderId, to.id);
  await N.app.undo();
  eq(N.state.notes.get(n.id).folderId, from);
  await N.app.redo();
  eq(N.state.notes.get(n.id).folderId, to.id);
  await N.app.undo();
  await N.call('deleteFolder', to.id);
  N.state.folders = N.state.folders.filter((f) => f.id !== to.id);
});

test('selecting several notes shows how many, and their menu offers to delete them', async () => {
  await N.app.selectAll();
  const count = N.state.selection.size;
  assert(count > 1, 'nothing selected');
  eq(document.getElementById('multi-title').textContent, `${count} Notes Selected`);
  assert(N.app.selectionMenuItems().some((i) => i && i.label === `Delete ${count} Notes`), 'no Delete item');
  await N.app.selectNote(noteNamed('First note').id, { force: true });
  eq(N.state.selection.size, 0);
});

test('the toolbar menus open from their buttons', async () => {
  await N.app.selectNote(noteNamed('First note').id, { force: true });
  for (const action of ['shareMenu', 'moreMenu', 'mediaMenu']) {
    document.querySelector(`[data-action="${action}"]`).click();
    const menu = await until(() => document.querySelector('#overlay-root .menu'), `the ${action}`);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await until(() => !menu.isConnected, `the ${action} to close`);
  }
});

test('Ctrl+Z and Ctrl+Shift+Z still work on a locked note after the window was left', async () => {
  const n = noteNamed('First note');
  await N.app.selectNote(n.id, { force: true });
  const locking = N.app.lockNote(n.id);
  if (!N.state.lock.unlocked) await fillSheet({ pw: 'secret words', verify: 'secret words' });
  await locking;
  const press = async (key, shift) => {
    const handled = new Promise((resolve) => document.addEventListener('keydown', () => setTimeout(resolve), { capture: true, once: true }));
    await N.call('testKey', key, shift, true);
    await handled;
  };
  const has = () => N.editor.root().textContent.includes('More');
  const leaveAndReturn = () => { N.onWindowActive(false); N.onWindowActive(true); };
  N.editor.focus();
  document.execCommand('insertText', false, 'More');
  leaveAndReturn();
  assert(document.body.classList.contains('privacy-blur'), 'readable after leaving the window');
  await press('z', false);
  assert(!has(), 'not undone');
  assert(!document.body.classList.contains('privacy-blur'), 'changed while blurred');
  leaveAndReturn();
  await press('Z', true);
  assert(has(), 'not redone');
  await N.app.removeLock(n.id);
});
