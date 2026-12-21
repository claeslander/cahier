// Locked notes: the password (create, ask, change), locking and unlocking a note, closing locked notes
// again and locking them after 5 minutes without activity. Part of the app (N.app), loaded after app.js.
(function (N) {
  const A = N.app;
  const S = N.state;
  const _ = A._;

  A.showLockedView = function () {
    _.showView('locked');
    document.getElementById('unlock-hint').hidden = true;
    const input = document.getElementById('unlock-input');
    input.value = '';
    requestAnimationFrame(() => input.focus());  // once it is shown
  };

  async function createPassword() {
    const r = await N.ui.sheet({
      icon: 'lockLarge',
      title: 'Create a password for locked notes',
      message: "Locked notes are encrypted with this password. If you forget it, you can't view your locked notes.",
      fields: [
        { name: 'pw', type: 'password', placeholder: 'Password' },
        { name: 'verify', type: 'password', placeholder: 'Verify' },
        { name: 'hint', placeholder: 'Hint (recommended)' },
      ],
      buttons: [{ label: 'Cancel', value: null }, { label: 'Set Password', value: 'ok', primary: true }],
      validate: (_b, v) => (!v.pw ? 'Enter a password.' : v.pw !== v.verify ? "The passwords don't match." : null),
    });
    if (r.button !== 'ok') return false;
    await N.call('setLockPassword', r.values.pw, r.values.hint);
    S.lock = { configured: true, unlocked: true, hint: r.values.hint };
    return true;
  }

  async function askPassword() {
    const r = await N.ui.sheet({
      icon: 'lockLarge',
      title: 'Enter the notes password',
      message: S.lock.hint ? `Hint: ${S.lock.hint}` : '',
      fields: [{ name: 'pw', type: 'password', placeholder: 'Password' }],
      buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }],
      validate: async (_b, v) => ((await N.call('unlock', v.pw)) ? null : 'Wrong password. Try again.'),
    });
    if (r.button !== 'ok') return false;
    S.lock.unlocked = true;
    return true;
  }

  A.ensureUnlocked = async function () {
    if (!S.lock.configured) return createPassword();
    if (S.lock.unlocked) return true;
    return askPassword();
  };

  A.lockNote = async function (id = S.currentNoteId) {
    const n = S.notes.get(id);
    if (!n || n.locked || n.deletedAt) return;
    if (n.readOnly) { _.readOnlyToast(); return; }
    if (!(await A.ensureUnlocked())) return;
    if (N.editor.noteId() !== id) await A.selectNote(id);
    if (!(await N.editor.flush())) return;  // not over edits that are still waiting to be saved
    const meta = await N.call('lockNote', id, N.editor.serialize());
    S.notes.set(id, meta);
    await _.openNote(id);  // its photos and files now point at their encrypted copies
    A.refresh();
    N.notelist.updateSelection();
    N.ui.toast('Note locked');
  };

  A.removeLock = async function (id = S.currentNoteId) {
    const n = S.notes.get(id);
    if (!n || !n.locked) return;
    if (!(await A.ensureUnlocked())) return;
    if (!(await N.editor.flush())) return;
    const res = await N.call('removeLock', id);
    S.notes.set(id, res.meta);
    if (N.editor.noteId() !== id) await A.selectNote(id, { force: true });
    else await _.openNote(id);
    const meta = await N.call('saveNote', id, N.editor.serialize());
    A.noteSaved(meta);
    _.updateToolbar();
    N.ui.toast('Lock removed');
  };

  A.closeLockedNotes = async function () {
    await N.editor.flush();
    // The history of a locked note, if open, goes with it: its earlier versions are as private.
    for (const sheet of document.querySelectorAll('.versions-sheet.locked-history')) {
      sheet.querySelector('.versions-preview').replaceChildren();
      const close = Array.from(sheet.querySelectorAll('.push-btn')).find((b) => !b.classList.contains('primary'));
      if (close) close.click();
    }
    await N.call('closeLockedNotes');
    S.lock.unlocked = false;
    const n = _.currentNote();
    if (n && n.locked) await _.openNote(n.id);
    _.updateToolbar();
  };

  // Unlocked notes lock again after 5 minutes without typing or clicking in the app.
  // A timestamp rather than one long timeout: WebKit throttles timers in a hidden window, so the
  // check also runs when the window comes back.
  let lastActivity = Date.now();
  const AUTO_LOCK_MS = 5 * 60000;

  A.noteActivity = function () { lastActivity = Date.now(); };

  A.checkAutoLock = function () {
    if (!S.lock.unlocked || Date.now() - lastActivity < AUTO_LOCK_MS) return;
    A.closeLockedNotes();
  };

  A.changePassword = async function () {
    const r = await N.ui.sheet({
      icon: 'lockLarge',
      title: 'Change Password',
      fields: [
        { name: 'old', type: 'password', placeholder: 'Old password' },
        { name: 'pw', type: 'password', placeholder: 'New password' },
        { name: 'verify', type: 'password', placeholder: 'Verify' },
        { name: 'hint', placeholder: 'Hint (recommended)' },
      ],
      buttons: [{ label: 'Cancel', value: null }, { label: 'Change Password', value: 'ok', primary: true }],
      validate: async (_b, v) => {
        if (!v.pw) return 'Enter a new password.';
        if (v.pw !== v.verify) return "The passwords don't match.";
        return (await N.call('changeLockPassword', v.old, v.pw, v.hint)) ? null : 'The old password is incorrect.';
      },
    });
    if (r.button === 'ok') {
      S.lock.hint = r.values.hint;
      S.lock.unlocked = true;
      N.ui.toast('Password changed');
    }
  };
})(window.N = window.N || {});
