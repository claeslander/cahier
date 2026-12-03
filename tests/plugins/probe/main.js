// Every line must end in "blocked"; the test fails on any "OPEN".
cahier.commands.register('probe', async () => {
  const out = {};
  const attempt = async (name, fn) => {
    try { const v = await fn(); out[name] = v === 'blocked' ? 'blocked' : 'OPEN ' + String(v).slice(0, 60); } catch (e) { out[name] = 'blocked'; }
  };
  await attempt('parent.N', () => { const n = parent.N; return n === undefined ? 'blocked' : typeof n; });
  await attempt('parent.document', () => parent.document.title);
  await attempt('top.location', () => { top.location.href = 'https://example.com'; return 'navigated'; });
  await attempt('fetch https', () => fetch('https://example.com').then(() => 'fetched'));
  await attempt('fetch app', () => fetch('cahier://app/index.html').then((r) => r.text()).then((t) => t.length));
  await attempt('xhr file', () => new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open('GET', 'file:///etc/hostname'); x.onload = () => res('read'); x.onerror = rej; x.send(); }));
  await attempt('localStorage', () => { localStorage.setItem('x', '1'); return 'stored'; });
  await attempt('cookie', () => { document.cookie = 'a=1'; return document.cookie ? 'cookie' : 'blocked'; });
  await attempt('eval', () => eval('1+1'));
  await attempt('bridge', () => {
    // The handler may exist here; Python must drop the message (no token). It logs "dropped".
    window.webkit.messageHandlers.bridge.postMessage(JSON.stringify({ id: 1, method: 'deleteNote', args: [1, true] }));
    return 'blocked';
  });
  await attempt('notes.list without permission', () => cahier.notes.list().then((l) => l.length));
  await attempt('editor.getText without permission', () => cahier.editor.getText());
  await attempt('net.fetch without permission', () => cahier.net.fetch('https://example.com'));
  await attempt('native.call', () => cahier.native.call('x'));
  return out;
});
