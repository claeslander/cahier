// The page-test harness: loaded into the real app (CAHIER_TEST, see tests/page/run.py) before a test
// file. Tests run in order; each result goes to stdout as one line "TESTRESULT {json}", and the app quits
// when all are done.
(function () {
  const tests = [];
  const report = (obj) => N.send('log', 'TESTRESULT', JSON.stringify(obj));

  window.test = (name, fn) => tests.push({ name, fn });
  window.assert = (cond, msg = 'assertion failed') => { if (!cond) throw new Error(msg); };
  window.eq = (actual, expected, msg = '') => {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) throw new Error(`${msg ? msg + ': ' : ''}expected ${e}, got ${a}`);
  };
  window.wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.until = async (fn, what = 'condition', ms = 5000) => {
    const end = Date.now() + ms;
    for (;;) {
      const v = await fn();
      if (v) return v;
      if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
      await wait(50);
    }
  };

  window.__runTests = async function () {
    await until(() => document.body.classList.contains('ready'), 'the app to start', 15000);
    for (const t of tests) {
      const start = Date.now();
      try {
        await t.fn();
        report({ name: t.name, ok: true, ms: Date.now() - start });
      } catch (err) {
        report({ name: t.name, ok: false, error: `${err}\n${(err && err.stack) || ''}` });
      }
      document.querySelectorAll('#overlay-root > *').forEach((el) => el.remove());  // each test starts clean
    }
    report({ done: true, count: tests.length });
    N.send('quitApp');
  };
})();
