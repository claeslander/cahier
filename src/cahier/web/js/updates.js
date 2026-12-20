// A new version of Cahier: a quiet line at the bottom of the sidebar, which opens what is new in it.
// Python asks GitHub, at most once a day (updates.py); Settings → General turns it off.
(function (N) {
  const HOUR = 60 * 60 * 1000;
  let info = null;  // { version, changes, current, url }

  function show(found) {
    info = found;
    const line = document.getElementById('update-line');
    line.hidden = !info;
    if (info) line.querySelector('.update-version').textContent = `Cahier ${info.version}`;
  }

  N.onUpdate = show;

  N.updates = {
    async check() { show(await N.call('checkForUpdates')); },

    async open() {
      const { version, changes, current, url } = info;
      const r = await N.ui.sheet({
        title: `Cahier ${version} is available`, message: `You have ${current}.`, icon: false, className: 'update-sheet',
        html: changes.length ? `<div class="update-changes"><b>What's new</b><ul>${changes.map((c) => `<li>${N.esc(c)}</li>`).join('')}</ul></div>` : '',
        buttons: [{ label: 'Skip This Version', value: 'skip' }, { label: 'Later', value: null },
          { label: 'Open Download Page', value: 'download', primary: true }],
      });
      if (r.button === 'download') N.send('openExternal', url);
      if (r.button === 'skip') {
        await N.call('skipUpdate', version);
        await N.updates.check();
      }
    },
  };

  const look = () => N.updates.check().catch(N.logError('looking for a new version'));
  N.events.on('appReady', () => {
    look();
    setInterval(look, HOUR);  // Python asks once a day: this is for an app that stays open, or was offline
  });
})(window.N = window.N || {});
