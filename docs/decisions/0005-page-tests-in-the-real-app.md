# 0005: Page tests run in the real app

**Situation.** Most of the app is JavaScript that depends on WebKit's behaviour (contenteditable, the
sandbox, the security policy, the bridge). Tests in another engine or with a simulated DOM would test
something else.

**Decision.** Page tests run inside the real app (`tests/page/run.py`): it starts the app on fresh data
with `CAHIER_TEST`, loads a small harness and the test file, and reads the results from the app's output.
CI runs them under a virtual display on Debian stable, Debian testing and Ubuntu.

**Consequences.** They need a display (`xvfb-run -a` on a server) and take a few seconds per file. A
test waits with `until()`, never a fixed delay. Differences between WebKit versions show up in CI, as
they should (one did in the first week).
