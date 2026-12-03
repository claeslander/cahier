// JS <-> Python bridge. N.call(method, ...args) returns a Promise resolved by Python.
// Python only answers messages that carry the token it gave this (top) frame; it is taken off the
// window here, before any other script runs, so nothing else on the page can read it (bridge.py).
(function (N) {
  const pending = new Map();
  let seq = 0;
  const token = window.__bridgeToken;
  delete window.__bridgeToken;
  const post = (msg) => window.webkit.messageHandlers.bridge.postMessage(JSON.stringify(Object.assign(msg, { token })));

  N.call = function (method, ...args) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject, method });
      post({ id, method, args });
    });
  };

  // Fire-and-forget variant for calls whose result we don't need.
  N.send = function (method, ...args) {
    post({ id: null, method, args });
  };

  N._resolve = function (id, ok, payload) {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    if (ok) p.resolve(payload);
    else {
      const err = new Error(payload);
      err.method = p.method;
      p.reject(err);
    }
  };

  window.addEventListener('error', (e) => N.send('log', 'error:', e.message, e.filename + ':' + e.lineno));
  window.addEventListener('unhandledrejection', (e) =>
    N.send('log', 'unhandled rejection:', String(e.reason && (e.reason.stack || e.reason.message) || e.reason)));
})(window.N = window.N || {});
