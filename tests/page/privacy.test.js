// An open locked note is blurred once you leave it, but not by what you open on top of it from there
// (app.js, updatePrivacy). Every slash command is tried, so a new one is covered by itself.

const blurred = () => document.body.classList.contains('privacy-blur');
const noteNamed = (title) => Array.from(N.state.notes.values()).find((x) => x.title === title);
const nextFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));  // overlays take the focus a frame later

async function lockedNote() {
  N.onWindowActive(true);
  const n = noteNamed('First note');
  if (N.editor.noteId() !== n.id) await N.app.selectNote(n.id, { force: true });
  if (!N.state.notes.get(n.id).locked) {
    const locking = N.app.lockNote(n.id);
    const sheet = await until(() => document.querySelector('#overlay-root .sheet'), 'the password dialog');
    for (const name of ['pw', 'verify']) sheet.querySelector(`input[name="${name}"]`).value = 'secret words';
    sheet.querySelector('.push-btn.primary').click();
    await locking;
  }
  N.editor.mount(N.app.currentNote(), '<h1>First note</h1><div>One two</div><div><br></div>');
  N.editor.root().dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));  // as a click in it
  N.editor.focus();
  assert(!blurred(), 'blurred before anything opened');
}

async function closeOverlay() {
  (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await until(() => !N.ui.overlayOpen(), 'Escape to close it');
  await nextFrames();
}

function inNoteAndReadable(what) {
  assert(!blurred(), `${what}: the note is blurred`);
  assert(N.editor.root().contains(document.activeElement), `${what}: the caret is not in the note`);
}

test('no slash command blurs the locked note it is used in', async () => {
  const system = ['image', 'file'];  // the system's own file dialog: window.py _run_dialog
  const opened = [];
  for (const cmd of N.slash.all()) {
    if (cmd.inline || system.includes(cmd.id)) continue;
    await lockedNote();
    cmd.run();
    // A sandboxed plugin's dialog comes when the plugin answers; left alone it would open during a later test.
    if (cmd.source === 'org.cahier.example.callouts') await until(() => N.ui.overlayOpen(), `/${cmd.id} to open`);
    await nextFrames();
    assert(!blurred(), `/${cmd.id} blurs the note`);
    if (N.ui.overlayOpen()) { opened.push(cmd.id); await closeOverlay(); }
    inNoteAndReadable(`after /${cmd.id}`);
  }
  for (const id of ['link', 'due', 'formula', 'sketch']) assert(opened.includes(id), `/${id} opened nothing: ${opened}`);
});

test('a link to a new note can be made without the note blurring', async () => {
  await lockedNote();
  const done = N.app.linkToNote();
  const input = document.querySelector('.palette-backdrop input');
  await until(() => document.activeElement === input, 'the picker');
  input.value = 'Made from a locked note';
  input.dispatchEvent(new Event('input'));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await done;
  assert(N.editor.root().querySelector('a.nt-note-link'), 'no link');
  inNoteAndReadable('after making the link');
});

test('dialogs and the command palette leave it readable; finishing one after another window brings it back', async () => {
  for (const open of [() => N.ui.confirm('Sure?', ''), () => N.app.openPalette(), () => N.app.openSettings()]) {
    await lockedNote();
    open();
    await until(() => N.ui.overlayOpen(), 'something on top');
    await nextFrames();
    N.editor.root().blur();  // not everything takes the focus by itself (Settings)
    assert(!blurred(), `blurred by ${open}`);
    N.onWindowActive(false);
    assert(blurred(), 'readable in a window that was left');
    N.onWindowActive(true);
    assert(blurred(), 'readable by only coming back');
    await closeOverlay();
    inNoteAndReadable(String(open));
  }
});

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const mouse = (target, type, x, y) => target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true }));

async function dragPhoto(img, to, { cancel = false } = {}) {
  const a = img.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  mouse(img, 'mousedown', a.left + 5, a.top + 5);
  mouse(document, 'mousemove', b.left + 5, b.top + 1);
  assert(document.querySelector('.img-drop-bar'), 'nothing shows where it lands');
  assert(!blurred(), 'blurred while moving a photo');
  if (cancel) document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  mouse(document, 'mouseup', b.left + 5, b.top + 1);
  assert(!document.querySelector('.img-drop-bar'), 'the bar stayed');
}

test('a photo in a locked note moves by dragging, stays encrypted, and undo puts it back', async () => {
  await lockedNote();
  const { uri } = await N.call('saveAttachment', 'photo.png', PNG, N.editor.noteId());
  assert(uri.startsWith('notes-locked:'), uri);
  N.editor.mount(N.app.currentNote(), `<h1>First note</h1><div>One</div><div>Two</div><div><img class="nt-img" src="${uri}" width="60" height="40"></div>`);
  const order = () => Array.from(N.editor.root().children).map((el) => (el.querySelector('img') ? 'photo' : el.textContent));
  const line = (text) => Array.from(N.editor.root().children).find((el) => el.textContent === text);
  const img = () => N.editor.root().querySelector('img');
  await dragPhoto(img(), line('One'), { cancel: true });
  eq(order(), ['First note', 'One', 'Two', 'photo'], 'after Escape');
  await dragPhoto(img(), line('One'));
  eq(order(), ['First note', 'photo', 'One', 'Two']);
  eq(img().getAttribute('src'), uri);
  inNoteAndReadable('after moving a photo');
  N.editor.undo();
  eq(order(), ['First note', 'One', 'Two', 'photo'], 'undone');
  N.editor.redo();
  eq(order(), ['First note', 'photo', 'One', 'Two'], 'redone');
});

test('a photo between words gets a line of its own when it is moved', async () => {
  await lockedNote();
  N.editor.mount(N.app.currentNote(), `<h1>First note</h1><div>One</div><div>a<img class="nt-img" src="data:image/png;base64,${PNG}" width="20" height="20">b</div>`);
  const ed = N.editor.root();
  await dragPhoto(ed.querySelector('img'), ed.children[1]);
  eq(Array.from(ed.children).map((el) => el.textContent), ['First note', '', 'One', 'ab']);
});

test('a photo pasted from an ordinary note is encrypted in the open locked note and its undo steps', async () => {
  await lockedNote();
  const { uri } = await N.call('saveAttachment', 'plain.png', PNG);
  assert(uri.startsWith('notes-file:'), uri);
  N.editor.insertHtml(`<div><img class="nt-img" src="${uri}"></div>`);
  N.editor.changed();
  N.editor.internals.history().commit();
  await N.editor.flush();
  const src = () => N.editor.root().querySelector('img').getAttribute('src');
  assert(src().startsWith('notes-locked:'), src());
  N.editor.undo();
  N.editor.redo();
  assert(src().startsWith('notes-locked:'), `after undo: ${src()}`);
  await N.editor.flush();
});

test('dragging text keeps the note readable; another window blurs it', async () => {
  await lockedNote();
  await N.call('testFocus', true);
  N.editor.root().dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  N.editor.focus();
  const real = N.onWindowActive;
  const told = [];
  N.onWindowActive = (active) => { told.push(active); real(active); };
  try {
    await N.call('testDrag', true);
    await N.call('testFocus', false);
    await nextFrames();
    assert(!blurred(), 'blurred while dragging');
    await N.call('testFocus', true);
    await N.call('testDrag', false);
    await until(() => told.length, 'the report after the drag');
    eq(told, [true]);
    inNoteAndReadable('after dragging');
    await N.call('testFocus', false);
    await until(blurred, 'the note to blur for another window');
  } finally {
    N.onWindowActive = real;
    await N.call('testFocus', true);
  }
});

test('a locked note has a history: readable only while it is open, blurred with it, closed with it', async () => {
  await lockedNote();
  const id = N.editor.noteId();
  await N.editor.flush();
  await N.call('snapshotNote', id, 'edit');  // a version of the encrypted note as it is
  const item = N.app._.versionMenuItems().find((i) => i.label === 'Version History\u2026');
  assert(item, 'no Version History for an open locked note');
  N.editor.root().blur();  // as when it is opened from the note list: the note itself blurs
  assert(blurred(), 'the note is readable without the caret');
  item.action();
  const preview = await until(() => document.querySelector('.versions-sheet.locked-history .versions-preview'), 'its history');
  await until(() => preview.textContent.includes('One two'), 'the old version, decrypted');
  await nextFrames();
  eq(getComputedStyle(preview).filter, 'none', 'the history is blurred while the window is in use');
  N.onWindowActive(false);
  assert(getComputedStyle(preview).filter.includes('blur'), 'the history stays readable when the window is left');
  N.onWindowActive(true);
  eq(getComputedStyle(preview).filter, 'none', 'still blurred after coming back');
  await N.app.closeLockedNotes();
  await until(() => !document.querySelector('.versions-sheet'), 'the history to close with the locked notes');
  assert(!N.app._.versionMenuItems().length, 'Version History offered while the locked notes are closed');
  // Open them again, as typing the password does, for the tests after this one.
  document.getElementById('unlock-input').value = 'secret words';
  document.getElementById('unlock-form').requestSubmit();
  await until(() => N.state.lock.unlocked && N.editor.isMounted() && !N.editor.isReadOnly(), 'the locked notes to open again');
});

test('leaving the note still blurs it', async () => {
  await lockedNote();
  N.editor.root().blur();
  assert(blurred(), 'readable without the caret');
  N.ui.confirm('Sure?', '');
  await nextFrames();
  await closeOverlay();
  assert(blurred(), 'a dialog revealed a note that was not being worked in');
  await N.app.removeLock(noteNamed('First note').id);
});
