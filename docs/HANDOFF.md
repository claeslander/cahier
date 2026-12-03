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
  data in `~/.local/share/cahier`. The first start copies `~/.local/share/debian-notes` (never moves it;
  `paths.migrate_legacy_data`). Env vars `CAHIER_*`, with `NOTES_*` still accepted. The locked-note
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

### Phase 2: plugin host (started)

Done, in Python:
- `plugins/manifest.py`: strict `plugin.json` validation (ids, versions, API version 1, runtime web or
  native, permissions, `contributes`: commands, slash, menus, blocks, settings, inputRules).
- `plugins/host.py`: discovery (developer folders, `<data>/plugins`, `<checkout>/plugins`,
  `$XDG_DATA_DIRS/cahier/plugins`), on/off state (`plugins.enabled`), trust for user-installed native
  plugins by file hash (`plugins.trusted`), storage, permission-checked `fetch` (https, declared hosts,
  redirects checked), notifications, file picking, serving `cahier://plugin/<id>/...` including the
  sandboxed frame page (`frame_html`, strict CSP, no network), safe zip install (`extract_safely`),
  reproducible `pack`, the native runtime (`activate(host)` with `NativeHost`).
- `api/plugins.py`: bridge methods `pluginList`, `pluginSetEnabled`, `pluginReload`, `pluginAddFolder`,
  `pluginRemoveFolder`, `pluginInstallFile`, `pluginRemove`, `pluginOpenFolder`, `pluginStorage*`,
  `pluginFetch`, `pluginNotify`, `pluginPickFiles`.
- Wired into `window.py` (host created, `cahier://plugin/` served, native plugins activated).

## Next, in order

1. **`web/js/plugin-runtime.js`** (runs inside each plugin's frame; served as `__runtime.js`): defines
   the global `cahier` with promise-based calls over `parent.postMessage` (`{type:'call', id, method,
   args}` / `{type:'result', id, ok, value}`), and handlers the host invokes (`{type:'invoke', ...}`):
   `cahier.commands.register(id, fn)`, `cahier.blocks.register(type, {render(src) -> {html}|{svg}|{text},
   edit?(src)})`, `cahier.on(event, fn)`, `cahier.ui.toast/prompt/confirm`,
   `cahier.editor.insertText/insertHtml/insertBlock/getSelection/getText`,
   `cahier.notes.list/get/search/create/update`, `cahier.storage.get/set/delete`, `cahier.settings.get`,
   `cahier.net.fetch`, `cahier.notify`, `cahier.files.pick`, `cahier.clipboard.writeText`,
   `cahier.native.call`. Posts `{type:'ready'}` once `main.js` has run.
2. **`web/js/plugins.js`** (the host in the page; load after `registry.js` and `editor.js`, before
   `app.js`; call `N.plugins.init()` from `boot()` after `registerCoreCommands()`):
   - `pluginList`, then for each enabled plugin apply `contributes` without running code: commands
     (`N.commands.register({id: pid + ':' + c.id, source: pid, run: () => invoke(pid, 'command', c.id)})`),
     slash, menus (`N.menus.contribute`), settings (a tab per plugin, values in its storage under
     `settings`), input rules (an editor hook: when the text before the caret ends with `match`, replace
     it, keeping undo), styles (`<link>` to `cahier://plugin/<id>/<css>`).
   - Frames: a hidden `<iframe sandbox="allow-scripts" src="cahier://plugin/<id>/__frame.html">` per
     active web plugin, created on first use (or at start for `activation: startup`); map
     `event.source` to the plugin id; never trust an id the frame claims.
   - Broker: every call checked against the manifest's permissions before calling Python
     (`notes:read` for reading notes and the open note, `notes:write` for changing them and typing into
     the open note, `notes:create`, `clipboard`, `notifications`, `files:pick`, `network:<host>`);
     locked notes are never given to plugins; read-only notes can't be changed.
   - Blocks: when a note mounts, render each `.nt-block[data-plugin]` through its plugin into a
     `.nt-block-view` child (svg goes in as `<img src="data:image/svg+xml;base64,...">`, html through
     `N.convert.sanitize`); `editor.js` serialize must strip `.nt-block-view` so only the data and the
     fallback are saved; double-click calls the plugin's `edit`.
   - Events to plugins: `noteOpened`, `noteSaved`, `appReady`; `N.plugins.nativeEvent(id, event, data)`
     is what `NativeHost.emit` calls.
3. **Settings → Plugins tab** via `N.settingsTabs`: each plugin with on/off, origin (Built-in,
   Installed, Developer), Full Access badge for native, permissions, errors; Install from File…, Load
   Plugin from Folder…, Reload Plugins, Open Plugins Folder, Remove. Turning on a native plugin that
   needs trust asks first (`pluginSetEnabled(id, true, true)` after the user agrees).
4. **Command palette** (Ctrl+Shift+P; the More menu already has the item calling `A.openPalette`): a
   filterable list of `N.commands.all().filter(c => c.run && c.palette !== false)`.
5. **New icons** for plugins and the palette in `web/js/icons.js`, in the current style (see the rule
   in PROPOSAL 4.2: icons follow the look).
6. **CLI**: `cahier --pack-plugin <folder>` (calls `plugins.pack`, prints path and SHA-256) in `app.main`.
7. **Examples** in `examples/plugins/`: `word-count` (command, toast, `notes:read`), `typography`
   (input rules only, no code), `callouts` (block, slash, edit through `cahier.ui.prompt`, a setting),
   `hello-native` (native, `register_method`, called from its web part).
8. **Docs**: `docs/plugins/README.md` (guide), `docs/plugins/api.md` (reference), `docs/plugins/api.d.ts`.
9. **Tests**: Python (`tests/test_plugins.py`: manifest errors, discovery order, enable/trust, storage
   limits, `host_allowed`, fetch refusals, zip slip and symlinks in archives, pack is reproducible,
   native activate/deactivate); headless page checks through `CAHIER_EVAL` (a plugin frame can't reach
   `parent.N`, can't call the bridge, can't fetch; commands, slash, menus, blocks work).
10. **`docs/ARCHITECTURE.md`**: rewrite for the new modules, schemes, bridge token, registries and plugins.

Then phase 3 (professional maintenance, PROPOSAL section 12), phase 4 (first-party plugins: Math and
iCloud moved out, Productivity, importers), phase 5 (marketplace), phase 6 (release).

## Known loose ends

- The old app-grid launcher `~/.local/share/applications/org.debiannotes.Notes.desktop` points at
  `bin/debian-notes`, which only exists on `main`. The new one is `io.github.claeslander.Cahier.desktop`.
- `editor.js` `onDrop` still logs a `DROPDEBUG` line (from before this branch); remove it.
- `https:` images stay allowed in the page's CSP for photos pasted from the web; the proposal wants
  remote images off by default (decide when doing the privacy pass).
