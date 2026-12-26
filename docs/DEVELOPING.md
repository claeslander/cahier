# Working on Cahier

The rules and procedures for changing Cahier's code. [ARCHITECTURE.md](ARCHITECTURE.md) explains how
the code fits together, [ROADMAP.md](ROADMAP.md) what is planned, and [CONTRIBUTING.md](../CONTRIBUTING.md)
how a change gets in.

## Running from the source tree

```sh
bin/cahier                        # run it without installing
packaging/install-local.sh        # add it to your app grid (--uninstall to remove)
```

| Variable | Effect |
| --- | --- |
| `CAHIER_DATA_DIR=/tmp/x` | Use a separate data folder (also allows a second instance) |
| `CAHIER_DEBUG=1` | Web inspector in the context menu, console output on stdout |
| `CAHIER_THEME=light\|dark` | Override the system appearance |
| `CAHIER_SNAPSHOT=out.png` | Render the window to a PNG and quit (with `CAHIER_EVAL` to run JavaScript first) |

## Checks

- Once per clone: `tools/setup-dev` (pinned Ruff, Hypothesis and ESLint) and
  `git config core.hooksPath .githooks` (the hooks run the secret guard and the fast checks).
- The secret guard refuses a commit or push holding app data (a notes database, cookies, a session) or
  one of your own secrets. Add a secret with `python3 tools/secret_guard.py add`: only a keyed
  fingerprint of it is kept, in `~/.config/cahier`.
- Before every commit: `tools/check --fast` (the git hook runs it too). Before a pull request:
  `tools/check` (adds packaging validation and the page tests, which need a display). With
  `xvfb` installed the page tests run on an invisible screen; `tools/hidden <command>` does the same for
  anything else that opens a window, such as a screenshot.
- Before every push, also look for leftovers of what changed: search the code, interface texts, docs, tests
  and `NEWS.md` for the old name, shortcut or way of doing it, and for code that nothing uses any more.
- A change is done when `tools/check` passes and, for anything visible, a screenshot has been looked at
  (see "See a change" below). Never weaken or skip a check to make it pass.

## Layout

| Path | What |
| --- | --- |
| `src/cahier/app.py`, `window.py` | The application and its window |
| `src/cahier/api/` | Methods the page calls (`N.call`), one file per area |
| `src/cahier/store/` | SQLite storage: `Store` in `__init__.py`, an area per module (folders, notes, imports, versions, settings), the schema and numbered migrations in `schema.py` |
| `src/cahier/notetext.py` | Reads a stored note's lines, links, checklist items and dates |
| `src/cahier/updates.py` | Asks GitHub once a day for a newer version (`web/js/updates.js` shows it) |
| `src/cahier/plugins/` | Plugin manifests, discovery, services, native runtime |
| `src/cahier/web/js/` | The page: `app.js` (state, navigation), with `noteactions.js`, `menus.js`, `settings.js`, `locking.js`, `export.js` and `palette.js`; `editor.js` (the note), with `editor-lists.js`, `editor-lines.js`, `editor-paste.js`, `editor-tables.js`, `editor-attachments.js`, `editor-slash.js` and `editor-fold.js`; `registry.js` (extension points); `plugins.js` (plugin host) |
| `tests/` | Unit tests (`unittest`), `tests/page/` page tests in the real app, `tests/fixtures/` |
| `tools/` | `check`, `check_text.py`, `secret_guard.py`, `setup-dev` |
| `plugins/` | The plugins shipped with Cahier (iCloud Notes, Math, Linked Notes, Productivity, importers) |
| `examples/plugins/`, `docs/plugins/` | Example plugins and the plugin documentation |
| `packaging/` | The `.deb`, the APT repository and its installer |

## Rules that always hold

- **Never lose a note.** Store changes come with a migration in `MIGRATIONS` (`store/schema.py`; never
  edit one that has shipped) and a test that old data survives (`tests/test_migrations.py`).
- **Don't change the locked-note format markers** in `crypto.py` (`DNLOCK1`,
  `debian-notes-password-check`): they are part of stored data.
- **Plugins never touch internals.** They use the API in `docs/plugins/api.md`; a new capability is a new
  API call with a permission, documented and tested.
- **Nothing covers a note by itself.** Whatever opens on top of a note (menu, picker, dialog, popover) goes in
  `#overlay-root`, and a system dialog runs through `_run_dialog` in `window.py`. Then an open locked note
  stays readable and gets its caret back. `tests/page/privacy.test.js` runs every slash command in a locked
  note to check it.
- **Fail loudly.** No `except Exception: pass`, no `.catch(() => {})`, no fallback value that hides a
  bug. Catch only what you can handle, and say why in a comment.
- **Writing:** no em dashes (commas, colons, parentheses or hyphens instead); British-neutral, plain
  English in the interface; comments say why, not what. Commits, pull requests and files credit people
  only, never a tool. `tools/check_text.py` enforces the first and last.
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

Edits are checked by the matrix tests (`tests/page/*-matrix.test.js`): each key, command and clipboard on every
kind of line with every kind of text. A new kind of line or text goes in `tests/page/matrix.js`, and all of them
try it. `privacy-matrix.test.js` does the edits in a locked note: a change to notes, search, plugins or anything
opened on top of a note gets a check there that the text of a locked note can't be read. Its secret word is also
looked for in every file the app wrote (`leaks` in `tests/page/run.py`).

Add a `test(name, async () => ...)` to a file in `tests/page/` (`assert`, `eq`, `until` from
`harness.js`; wait with `until`, never a fixed delay). The runner gives each file fresh data with a few
notes and the example plugins (`tests/page/run.py make_data`).

### Change the database

1. Add a function and a new number to `store/schema.py` (`MIGRATIONS`).
2. Add a test that opens older data (the 0.1 fixture and a database at the previous version) and checks
   that everything is still there.

### Add a plugin API call

1. The call in `web/js/plugin-runtime.js` (the `cahier` object) and its handling in the broker in
   `web/js/plugins.js`, checking a permission if it reads or changes anything.
2. Anything that needs Python: a method in `api/plugins.py` that checks the permission again.
3. `docs/plugins/api.md`, `docs/plugins/api.d.ts`, and a page test in `tests/page/plugins.test.js`.

### Make a release

1. Add a `## <version> (unreleased)` section to `NEWS.md`.
2. On a branch from `main`: `tools/release <version>`, which checks everything, sets the version
   everywhere, commits and makes a signed tag. Merge the commit into `main` like any change (pull
   request, CI), then push the tag.
3. The tag starts `.github/workflows/release.yml`: the `.deb` and `packaging/install.sh` on a GitHub
   release. The one-line install in the README always takes the newest release.

### Change the look

Use the CSS variables (`notes.css`, the `:root` blocks); change both styles. Icons follow the look: a new
icon is drawn in `icons.js` and mapped to the desktop theme's symbolic name in its `SYSTEM` table.

## Code health

Code that was written quickly tends to collect the same problems: errors swallowed by fallbacks, the
same logic in several places, files and functions that grow too long, HTML built from values without
escaping, and comments or tests that describe what the code does instead of what it should do.
`tools/code_health.py` counts these:

- broad and empty exception handlers, `.catch(() => {})`, `getattr(self, name, default)` for state;
- timers with a guessed delay;
- HTML built from unescaped values;
- files over 700 lines and functions over 80;
- blocks of six identical lines in more than one place;
- comments that tell history ("used to", "for now", "workaround").

Its counts may only go down: `tools/check` fails when one rises above the baseline in
`tools/dev/code-health-baseline.json`, and `tools/code_health.py --update` lowers the baseline after a
cleanup. A deliberate exception says why on its line: `boundary:` (a handler at the edge of the app, such as
around a plugin's code), `reviewed:` (looked at and kept) or `html-safe:` (the value is escaped or trusted).

When cleaning up: first make sure tests cover what the code does now, then change it in small steps that
keep its behaviour, separate from changes in behaviour, each with its tests passing before and after.

