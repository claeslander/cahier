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

### Phase 3: professional maintenance (in progress)

Done:
- `tools/check`: secret guard, text rules, Ruff, ESLint, unit tests, packaging validation, page tests.
- Page tests in the real app (`tests/page`): security, registries, sanitizer, the plugin sandbox and
  every example plugin, both styles, movable dialogs, Settings.
- An upgrade test from a version 0.1 database (`tests/fixtures/notes-v0.1.sql`).
- Git hooks run the fast checks and the text rules on commit messages.
- CI on GitHub (`.github/workflows/ci.yml`): lint once; tests and page tests on Debian stable, Debian
  testing and the latest Ubuntu LTS; Meson build and `.deb`; nightly. Dependabot keeps the pinned
  actions current. The first run found a real crash (no SVG loader); fixed.

Still to do:
1. `AGENTS.md` (with `CLAUDE.md` pointing to it), shared agent settings in `.claude/settings.json`, the
   secret guard as a hook in the repository, and skills for repeated jobs (PROPOSAL 12.5).
2. `CONTRIBUTING.md`, `SECURITY.md`, a code of conduct, issue and pull request templates,
   `CODEOWNERS`, decision records in `docs/decisions/`.
3. Visual comparison of the main screens in both styles and themes against approved images.
4. Property-based tests with Hypothesis for the Apple Notes decoder, Markdown, the sanitizer and
   manifests.
5. Accessibility checks of the AT-SPI tree in the page tests.
6. CodeQL, the OpenSSF Scorecard workflow, and release automation (`tools/release`, signed tags,
   release notes).
7. Protect `main` on GitHub: pull requests with passing CI only (a repository setting).

## Next phases

1. **Phase 4, deslopify** (PROPOSAL section 13): starts with in-depth research into the mistakes
   typically made in AI-assisted ("vibe-coded") code and into code maintenance practice, written down
   as a checklist before any code changes.
2. **Phase 5**: first-party plugins (Math and iCloud moved out, Productivity, importers).
3. **Phase 6**: the marketplace.
4. **Phase 7**: release work (translations, accessibility, locked notes v2, Debian packaging, Flathub).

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
- The `icloud` flag kept next to `source`/`readOnly` on notes and folders.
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
