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

## Next, in order

The user asked for the redesign right after phase 2, before phase 3.

1. **Redesign (from phase 6, moved forward):** a default look that follows the desktop, the current
   look kept as the "Classic" theme (PROPOSAL 4.2):
   - Window buttons from `org.gnome.desktop.wm.preferences button-layout` (side and which buttons),
     drawn in the desktop's style instead of the macOS traffic lights (Classic keeps those).
   - The system UI font (`org.gnome.desktop.interface font-name`) instead of `-apple-system`/SF Pro.
   - The system accent colour (`org.gnome.desktop.interface accent-color`, GNOME 47+), else a neutral blue.
   - Colours, radii and spacing as a documented set of CSS variables (`--...` in `notes.css`), with the
     current values moved into a Classic theme block; plugins can theme through the same variables.
   - **Icons follow the look** (the user's explicit rule): a new set in the style of the desktop's
     symbolic icons for the default look in `icons.js`, Classic keeps the current set; every new icon
     drawn for both; a new app icon for the name Cahier (`data/icons/io.github.claeslander.Cahier.svg`).
   - Settings → General: Appearance gets "Style: System / Classic".
   - Check light and dark, both styles, with screenshots; update `assets/screenshots`.
2. Then phase 3 (professional maintenance, PROPOSAL section 12), starting with turning the manual
   page checks (probe, plugins, palette) into automatic tests.
3. Then phase 4 (first-party plugins: Math and iCloud moved out, Productivity, importers), phase 5
   (marketplace), phase 6 (rest of the release work).

## Known loose ends

- The old app-grid launcher `~/.local/share/applications/org.debiannotes.Notes.desktop` points at
  `bin/debian-notes`, which only exists on `main`. The new one is `io.github.claeslander.Cahier.desktop`.
- `https:` images stay allowed in the page's CSP for photos pasted from the web; the proposal wants
  remote images off by default (decide when doing the privacy pass).
