# Working on Cahier

Instructions for anyone changing this code, people and coding agents alike. Read
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the code fits together and
[docs/ROADMAP.md](docs/ROADMAP.md) for where the work stands.

## Checks

- Once per clone: `tools/setup-dev` and `git config core.hooksPath .githooks`.
- Before every commit: `tools/check --fast` (the git hook runs it too). Before a pull request:
  `tools/check` (adds packaging validation and the page tests, which need a display or `xvfb-run -a`).
- A change is done when `tools/check` passes and, for anything visible, a screenshot has been looked at
  (see "See a change" below). Never weaken or skip a check to make it pass.

## Layout

| Path | What |
| --- | --- |
| `src/cahier/app.py`, `window.py` | The application and its window |
| `src/cahier/api/` | Methods the page calls (`N.call`), one file per area |
| `src/cahier/store.py` | SQLite storage and numbered migrations |
| `src/cahier/plugins/` | Plugin manifests, discovery, services, native runtime |
| `src/cahier/web/js/` | The page: `app.js` (state, navigation), `editor.js`, `registry.js` (extension points), `plugins.js` (plugin host) |
| `tests/` | Unit tests (`unittest`), `tests/page/` page tests in the real app, `tests/fixtures/` |
| `tools/` | `check`, `check_text.py`, `secret_guard.py`, `setup-dev` |
| `examples/plugins/`, `docs/plugins/` | Example plugins and the plugin documentation |

## Rules that always hold

- **Never lose a note.** Store changes come with a migration in `store.MIGRATIONS` (never edit one
  that has shipped) and a test that old data survives (`tests/test_migrations.py`).
- **Don't change the locked-note format markers** in `crypto.py` (`DNLOCK1`,
  `debian-notes-password-check`): they are part of stored data.
- **Plugins never touch internals.** They use the API in `docs/plugins/api.md`; a new capability is a new
  API call with a permission, documented and tested.
- **Fail loudly.** No `except Exception: pass`, no `.catch(() => {})`, no fallback value that hides a
  bug. Catch only what you can handle, and say why in a comment.
- **Writing:** no em dashes (commas, colons, parentheses or hyphens instead); British-neutral, plain
  English in the interface; comments say why, not what. No AI attribution in commits, pull requests or
  files. `tools/check_text.py` enforces the first and last.
- **Secrets:** never commit app data, sessions or anything personal. The secret guard refuses them;
  never bypass it (`--no-verify` or another `core.hooksPath`).

## Procedures

### See a change

```sh
CAHIER_DATA_DIR=$(mktemp -d) CAHIER_SNAPSHOT=/tmp/out.png CAHIER_EVAL='N.app.openSettings()' bin/cahier
```

Writes a screenshot after running the JavaScript; `CAHIER_THEME=dark` for dark mode;
`N.send('log', ...)` prints to the terminal. Check both styles (Settings → Style) when changing the look.

### Add a page test

Add a `test(name, async () => ...)` to a file in `tests/page/` (`assert`, `eq`, `until` from
`harness.js`; wait with `until`, never a fixed delay). The runner gives each file fresh data with a few
notes and the example plugins (`tests/page/run.py make_data`).

### Change the database

1. Add a function and a new number to `store.MIGRATIONS`.
2. Add a test that opens older data (the 0.1 fixture and a database at the previous version) and checks
   that everything is still there.

### Add a plugin API call

1. The call in `web/js/plugin-runtime.js` (the `cahier` object) and its handling in the broker in
   `web/js/plugins.js`, checking a permission if it reads or changes anything.
2. Anything that needs Python: a method in `api/plugins.py` that checks the permission again.
3. `docs/plugins/api.md`, `docs/plugins/api.d.ts`, and a page test in `tests/page/plugins.test.js`.

### Change the look

Use the CSS variables (`notes.css`, the `:root` blocks); change both styles. Icons follow the look: a new
icon is drawn in `icons.js` and mapped to the desktop theme's symbolic name in its `SYSTEM` table.
