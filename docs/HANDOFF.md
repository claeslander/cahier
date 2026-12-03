# Where the work stands, and how to continue

Branch: `packaging-and-plugins`. The plan is [PROPOSAL.md](PROPOSAL.md); this file says what of it is done
and what comes next, precisely enough to continue in a new session. Update it at every stop.

## Before you start

- Read `docs/PROPOSAL.md` (the plan), then this file.
- Rules that always hold: no em dashes anywhere; no AI attribution in commits, PRs or files; commit only
  when asked; push only this branch, never `main`, and ask first; never bypass the secret guard
  (`tools/secret_guard.py`, run by `.githooks` and a Claude hook in `~/.local/bin/claude-secret-guard`).
- Check: `python3 -m unittest discover -s tests` (all must pass), and the app headless:
  `CAHIER_DATA_DIR=<scratch> CAHIER_SNAPSHOT=out.png CAHIER_EVAL='<js>' bin/cahier`, then look at the PNG;
  `N.send('log', ...)` in the JavaScript prints to stderr.
- Meson isn't installed system-wide here: `python3 -m venv --system-site-packages <scratch>/m && <scratch>/m/bin/pip install meson ninja`,
  then `meson setup build && meson test -C build`.
- After changing the app, restart the user's running copy (it runs as `bin/cahier --background`): find
  its PID with `ps -eo pid,comm,args | awk '$2=="python3" && /bin\/cahier/{print $1}'`, kill it, start
  it again with `setsid -f bin/cahier --background`.

## Done

### Phase 1: foundations (complete)

- Renamed to **Cahier**: command `cahier`, module `src/cahier`, App ID `io.github.claeslander.Cahier`,
  data in `~/.local/share/cahier` (the user's notes were copied there once from
  `~/.local/share/debian-notes`, which is left as it was for `main`). Env vars `CAHIER_*`, with `NOTES_*` still accepted. The locked-note
  markers in `crypto.py` deliberately keep their old names.
- `app.py` split: `window.py`, `icloud_view.py` (mixin), `api/` (one mixin per area), `bridge.py`,
  `scheme.py`, `attachments.py`, `paths.py`, `spelling.py`.
- Attachments are linked by name: `notes-file://attachment/<name>` (store migration 2 rewrote old
  `file://` links; locked notes are fixed when opened).
- `store.py`: numbered migrations (`PRAGMA user_version`, `MIGRATIONS`), linked sources
  (`source`/`readOnly` on notes and folders instead of iCloud-only flags), plugin storage (migration 3).
- Security: the page loads from `cahier://app/` with a Content-Security-Policy and no file access; the
  bridge only accepts messages carrying a token injected into the top frame only.
- Page registries in `web/js/registry.js`: `N.commands` + `N.keymap` (all shortcuts; the Shortcuts sheet
  is generated), `N.menus` (slots in more, share, media, note, selection, folder), `N.slash`,
  `N.settingsTabs`, `N.places` (the iCloud/Local switch). The sanitizer keeps plugin blocks
  (`<div class="nt-block" data-plugin data-type data-src>fallback</div>`, `N.convert.blockFrom`).
- Meson build (`meson.build`, `meson.options`), `packaging/build-deb.sh` on top of it, validated
  desktop and AppStream files, desktop action New Note (`cahier --new-note`).
- `secret_guard.py` moved to `tools/` (the Claude hook looks in both places); Apple's screenshots removed.

### Phase 2: plugin host (complete)

- Python: `plugins/manifest.py` (strict `plugin.json`), `plugins/host.py` (discovery, on/off, trust for
  user-installed native plugins by file hash, storage, permission-checked fetch, notifications, file
  picking, serving `cahier://plugin/<id>/...`, safe zip install, reproducible `pack`, native runtime
  with `NativeHost`), `api/plugins.py` (bridge methods), store migration 3 (`plugin_data`).
- Page: `web/js/plugin-runtime.js` (the `cahier` API inside each sandboxed frame), `web/js/plugins.js`
  (applies `contributes` without running code, lazy frames, the permission broker, blocks, events,
  Settings → Plugins, a settings tab per plugin), the command palette in `app.js` (Ctrl+Shift+P),
  editor hooks (`insertText`, `insertHtml`, `insertBlock` between lines, input rules, block views that
  are never saved), Markdown export of blocks.
- `cahier --pack-plugin <folder>`; examples in `examples/plugins/` (word-count, typography, callouts,
  hello-native); docs in `docs/plugins/` (guide, reference, `api.d.ts`); `docs/ARCHITECTURE.md`
  rewritten.
- Tests: `tests/test_plugins.py` (manifests, discovery, trust, storage, fetch limits, serving, archives,
  packing). In the real engine, `tests/plugins/probe` tried every way out of its sandbox (parent page,
  top navigation, network, files, storage, cookies, eval, the bridge, calls without permission): all
  blocked. That run is still a manual `CAHIER_EVAL` script; making it an automatic test is phase 3.
- The copy from `~/.local/share/debian-notes` is no longer automatic: it is the one-off
  `tools/migrate-from-debian-notes.py` (the app had one user before the rename).

### Redesign (first part done)

- Two styles, chosen in Settings → General → Style: **System** (default) and **Classic** (the original
  macOS-like look, unchanged). `<html data-style>` switches the CSS tokens; every rule is shared.
- System follows the desktop, read by `look.py` and updated live: window buttons from GTK's decoration
  layout (side and which buttons; drawn as round desktop-style buttons, `ui.js renderWindowButtons`),
  the UI and monospace fonts, the accent colour (GNOME 47+), high contrast and reduced motion. Colours
  follow libadwaita's light and dark palettes.
- Icons follow the look: in System, icons come from the desktop's own icon theme (Adwaita, Yaru,
  Breeze...) through `cahier://app/__icon/<name>-symbolic` (`icons.js` SYSTEM map, first available name
  wins, drawn icon as fallback); Classic keeps the drawn set. New app icon: an exercise book
  (`data/icons/io.github.claeslander.Cahier.svg`, and `notesApp` in `icons.js`).
- README screenshots retaken in the System style.

### Redesign pass (complete)

- Every dialog is movable by dragging its non-control parts (`ui.js movable`: sheets, Settings, the
  importer, the sketch window, the command palette); long dialogs scroll so their buttons stay visible.
- System-style fixes: the text styles fit the format popover, a selected style reads white on the
  accent, drawn icons (those the icon theme lacks) are drawn with Adwaita's line weight, menu
  highlights keep their icons visible, dialogs' large icons show at full size, the see-through crack
  between panes is gone (dividers on a solid base; sidebar transparency is Classic-only).

## Next, in order

1. **Phase 3, professional maintenance** (PROPOSAL section 12), starting with turning the manual page
   checks (sandbox probe, plugins, palette, both styles, movable dialogs) into automatic tests.
2. **Phase 4, deslopify** (PROPOSAL section 13). The user asked that it **starts with in-depth research**
   (think it through thoroughly) into the mistakes typically made when vibe-coding and into proper code
   maintenance techniques, written down as a checklist before any code changes.
3. Then phase 5 (first-party plugins: Math and iCloud moved out, Productivity, importers), phase 6
   (marketplace), phase 7 (release work).

## Remove before the first release

The app had one user before its rename, who has been moved over. None of this may ship; it is removed
in the release phase (7), once that user no longer needs to switch back to `main`:

- `tools/migrate-from-debian-notes.py`, and in `paths.py` `migrate_legacy_data` and `LEGACY_SLUG`, with
  their tests in `tests/test_migrations.py` (`LegacyDataTest`).
- The README line "Coming from Notes for Debian? Copy your notes over once with ...".
- The `file://` link handling for notes of before 0.2: `attachments.rewrite_legacy_uris`,
  `LEGACY_FILE_URI`, the `file://` branch of `attachments.file_path`, the calls in `api/notes.py`
  (`getNote`) and `api/locking.py` (`removeLock`), and its tests.
- Store migration 2 (`_migrate_attachment_links`): no version has been released, so the migrations
  can be folded into one fresh baseline (`MIGRATIONS` starts again at 1, with `plugin_data` in the
  schema). The user's own database must be at the newest version first.
- `NOTES_*` environment variables (only `CAHIER_*` stays), in `paths.env` and the docs.
- The secret guard's fallback to `~/.config/debian-notes/secret-guard.json` (move the user's file to
  `~/.config/cahier/` first, so the guard keeps its fingerprints).
- The `icloud` flag kept next to `source`/`readOnly` on notes and folders (once the page uses only those).
- Release notes and AppStream text that mention the old name.
- Remove the "Classic" style from the Style menu in Settings → General (and the code and tokens only
  it uses: the traffic lights, the Classic token blocks in `notes.css`, the see-through sidebar and its
  setting, the drawn-icon set where the theme covers it). The user asked for this on 2026-12-03.

Not part of this list: the locked-note markers in `crypto.py` (`DNLOCK1`, `debian-notes-password-check`)
belong to the stored data format, not to the migration, and stay as they are.

## Known loose ends

- The old app-grid launcher `~/.local/share/applications/org.debiannotes.Notes.desktop` points at
  `bin/debian-notes`, which only exists on `main`. The new one is `io.github.claeslander.Cahier.desktop`.
- `https:` images stay allowed in the page's CSP for photos pasted from the web; the proposal wants
  remote images off by default (decide when doing the privacy pass).
