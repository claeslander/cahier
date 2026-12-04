# Roadmap

The plan is [PROPOSAL.md](PROPOSAL.md). This page tracks where the work stands and what comes next, in
enough detail to pick it up without other context. It is updated at every milestone.

## Working on the code

- Set up once: `tools/setup-dev` (pinned Ruff, Hypothesis and ESLint, in `.venv` and `tools/dev`), and
  `git config core.hooksPath .githooks`.
- Check everything: `tools/check` (`--fast` for the steps that take seconds; `--list` for the steps).
  The git hooks run the secret guard and `tools/check --fast` on every commit.
- Page tests run inside the real app: `python3 tests/page/run.py` (needs a display; `xvfb-run -a` on a
  server).
- See a change: `CAHIER_DATA_DIR=<scratch folder> CAHIER_SNAPSHOT=out.png CAHIER_EVAL='<js>' bin/cahier`
  writes a screenshot after running the JavaScript; `N.send('log', ...)` prints to the terminal.
- Rules: no em dashes; no AI attribution in commits, pull requests or files (both are checked by
  `tools/check_text.py`); never bypass the secret guard; `main` changes only through reviewed work.

## Done

### Phase 1: foundations

- Renamed to **Cahier** (`io.github.claeslander.Cahier`), data in `~/.local/share/cahier`.
- `app.py` split into `window.py`, `icloud_view.py`, `api/` (one mixin per area), `bridge.py`,
  `scheme.py`, `attachments.py`, `paths.py`, `spelling.py`, `look.py`.
- Attachments linked by name (`notes-file://attachment/<name>`); numbered store migrations
  (`PRAGMA user_version`); linked sources (`source`/`readOnly`) instead of iCloud-only flags.
- The page loads from `cahier://app/` with a Content-Security-Policy and no file access; the bridge
  accepts only messages with a token injected into the top frame.
- Registries for commands and shortcuts, menus, slash commands, settings tabs, places and input rules
  (`registry.js`), used by the core itself.
- Meson build, `.deb` through it, validated desktop and AppStream files, desktop action New Note.

### Phase 2: plugins

- Manifests, discovery, on/off, trust for user-installed native plugins, storage, permission-checked
  network and file access (`plugins/`); web plugins in sandboxed frames with a permission-checking
  broker (`plugins.js`, `plugin-runtime.js`); native plugins in Python.
- Settings → Plugins, a settings tab per plugin, the command palette (Ctrl+Shift+P), plugin blocks that
  save only data and a readable fallback, `cahier --pack-plugin`.
- Documentation in [docs/plugins](plugins/README.md); examples in `examples/plugins`.

### Redesign

- Two styles: **System** (default) follows the desktop's window buttons, font, accent colour, high
  contrast and icon theme; **Classic** is the original look.
- New app icon; every dialog can be moved by dragging; long dialogs scroll; dividers drawn on a solid
  base; screen-by-screen fixes in both themes.

### Phase 3: professional maintenance

- `tools/check`: secret guard, text rules, Ruff, ESLint, unit tests, property tests (Hypothesis),
  packaging validation, page tests. The git hooks run the fast steps and check commit messages.
- Page tests in the real app (`tests/page`): security, registries, sanitizer, the plugin sandbox and every
  example plugin, both styles, movable dialogs, lists, accessibility (names and roles for screen readers).
- An upgrade test from a version 0.1 database; property tests that found and fixed three ways damaged
  Apple note data escaped as the wrong kind of error.
- CI on GitHub: lint and property tests once; tests and page tests on Debian stable, Debian testing and the
  latest Ubuntu LTS; Meson build and `.deb`; nightly. CodeQL and the OpenSSF Scorecard (they run on `main`
  and on pull requests). Dependabot keeps the pinned actions current.
- `tools/release` (version everywhere, release notes from `NEWS.md`, signed tag, tarball and checksum);
  `NEWS.md`; a test that the version numbers agree.
- `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`, a code of conduct, issue and pull request templates,
  `CODEOWNERS`, decision records in `docs/decisions/`.

Postponed, on purpose:
- **Pixel comparison of screenshots.** Fonts and WebKit rendering differ between the distributions CI
  tests on, so approved images would be needed per distribution, and the look still changes (the Classic
  style goes in phase 7). The page tests check the visual facts that matter (style, icons, window
  buttons, solid dividers, dialog sizes). Add it once the look is final, with approved images generated
  in CI per distribution.

For the maintainer (repository settings, can't be done from the code):
- Protect `main`: changes only through pull requests, with the CI checks required, and `CODEOWNERS`
  review required.
- Turn on private vulnerability reporting (Settings → Code security), which `SECURITY.md` points to.
- A signing key for release tags (`git config user.signingkey`), used by `tools/release`.

### Phase 4: code health (in progress)

Done:
- Research into the mistakes typical of AI-assisted code and into maintenance practice, written down as
  a checklist with sources: [code-health.md](code-health.md).
- `tools/code_health.py` counts them; its baseline (`tools/dev/code-health-baseline.json`) can only go
  down, and `tools/check` refuses an increase. A deliberate exception carries a `reviewed:`,
  `boundary:` or `html-safe:` comment saying why.
- Findings from 70 to 33 (5 after iCloud moved into its plugin): silently dropped errors now logged or handled; guessed delays replaced by
  waiting for the next paint or given a reason; HTML built from values reviewed; duplicated dialog code
  shared; the command palette moved out of `app.js` into `palette.js`. Property tests found and fixed
  three ways damaged Apple note data escaped as the wrong kind of error.

Next, in order:
1. The rest of `app.js` (about 1,750 lines) into modules by job: settings sheet, locking, export and
   import, the core commands, the iCloud place (which then moves to the iCloud plugin in phase 5).
2. `editor.js` (about 2,350 lines): lists, tables, formulas, audio and attachments, slash commands as
   separate modules behind the editor's existing `N.editor` interface.
3. The three long Python functions (`window.py __init__`, `applenotes.table_to_html`,
   `icloud._apply_changes`).
4. Mutation testing (`mutmut`) on `store.py`, `crypto.py`, `attachments.py` and the plugin manifest, to
   find tests that can't fail.
5. The remaining findings are in the iCloud code (`icloud.py`, `icloud_view.py`); they are fixed as it
   moves into its plugin.

### Phase 5: first-party plugins (in progress)

Done:
- Importers as ordinary sandboxed plugins in `plugins/` (installed to `/usr/share/cahier/plugins`, off
  until turned on): Obsidian and Markdown folders, Notion (Markdown & CSV export), Evernote (`.enex`),
  Google Keep (Takeout). Each keeps folders, tags, checklists, pictures and dates; each has a page test
  on a synthetic export in `tests/fixtures/import`.
- Plugin API: `files.pickFolder`, `folders.list` and `folders.create`, original dates in `notes.create`.
  Content from plugins is always sanitized, Markdown included (closing a gap where a plugin could have
  slipped a `javascript:` link into a note); imported pictures are stored as attachment files.

Next:
1. A "Coming from" screen on first start that turns on the matching importer and runs it.
2. Done: **iCloud is a plugin** (`plugins/icloud`, native): its place with iCloud Notes on the web, the
   session that keeps you signed in, and Sign Out in its settings tab. The core knows places with a view of
   their own and read-only sources in general, not iCloud. Native plugins can add trusted page code
   (`page`, `pageStyles`), named one by one in the page's security policy. Local is always on ("Use
   Local" is gone). The old iCloud import and sync, unreachable since the iCloud place replaced them, are
   kept on the `icloud-import` branch and are not part of the plugin.
3. Done: **Math is a plugin** (`plugins/math`, native with only page code, on by default): KaTeX, typing
   `$x^2$` and `\pi`, Ctrl+M, the formula editor and MathML in exported HTML. Formulas keep their stored
   form, so no migration; without the plugin they read as TeX. Still to do: KaTeX from Debian's
   `libjs-katex` in the Debian package instead of the bundled copy.
4. Done: **Productivity** (`plugins/productivity`, in the spirit of Notion): toggles, callouts, dividers,
   `@` dates and note links, the Tasks view (open to-dos by due date, tickable), templates, today's note.
5. Done: **Linked Notes** (`plugins/linked-notes`, in the spirit of Obsidian): `[[` links, the notes
   linking here (and unlinked mentions) under each note, the graph, Ctrl+O, outline, random note,
   `[[links]]` from imports turned into links. Links between notes and dates are part of the core's
   stored format (`note:<id>`, `<time class="nt-date">`); `notetext.py` reads them in Python.
6. Next for these: reminders (a notification when a dated to-do is due), a board view of a folder
   (columns by a tag or status), databases (notes with properties in a table), block references and
   embeds (`![[note]]`), links kept current when a note is renamed, the page API above as an API for web
   plugins too (with permissions).

## Next phases

1. **Phase 6**: the marketplace.
2. **Phase 7**: release work (translations, accessibility, locked notes v2, Debian packaging, Flathub).

## Remove before the first release

The app had one user before its rename, who has been moved over. None of this ships; it is removed in
phase 7, once that installation no longer needs to switch back to `main`:

- `tools/migrate-from-debian-notes.py`; in `paths.py` `migrate_legacy_data` and `LEGACY_SLUG`; their
  tests (`LegacyDataTest`).
- The README line about copying notes from Notes for Debian.
- The `file://` link handling for notes of before 0.2: `attachments.rewrite_legacy_uris`,
  `LEGACY_FILE_URI`, the `file://` branch of `attachments.file_path`, the calls in `api/notes.py`
  (`getNote`) and `api/locking.py` (`removeLock`), and their tests.
- Store migration 2 (`_migrate_attachment_links`): nothing has been released, so the migrations fold
  into one fresh baseline (`MIGRATIONS` starts again at 1, with `plugin_data` in the schema), once the
  existing installation is at the newest version. The 0.1 upgrade test goes with it.
- `NOTES_*` environment variables (only `CAHIER_*` stays).
- The secret guard's fallback to `~/.config/debian-notes/secret-guard.json` (move that file to
  `~/.config/cahier/` first).
- `_keep_icloud_on` in `window.py`, which switches the iCloud plugin on once for the installation that
  used iCloud before it became a plugin, and the old `icloudEnabled`/`localEnabled` settings it reads.
- Release notes and AppStream text that mention the old name.
- The **Classic** style: its entry in the Style menu and the code and tokens only it uses (traffic
  lights, the Classic token blocks in `notes.css`, the see-through sidebar and its setting, drawn icons
  the icon theme covers).

The locked-note markers in `crypto.py` (`DNLOCK1`, `debian-notes-password-check`) are part of the
stored data format and stay.

## Known loose ends

- The old app-grid launcher `org.debiannotes.Notes.desktop` of a development installation points at
  `bin/debian-notes`, which exists only on `main`.
- `https:` images are allowed in the page's CSP for photos pasted from the web; remote images should be
  off by default (privacy pass in phase 7).
- The page tests' timing depends on the machine; a test that waits uses `until()` with a timeout, never
  a fixed delay.
