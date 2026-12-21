# Architecture

Cahier is a GTK 3 window hosting one WebKitGTK view. Everything you see is HTML, CSS and JavaScript;
everything that touches the disk, the window or the system is Python. They talk over a small JSON
bridge. Plugins add to both sides without touching either's insides. What is planned:
[ROADMAP.md](ROADMAP.md).

## Component graph

```mermaid
graph TD
  subgraph Python ["Python (src/cahier)"]
    APP[app.py<br/>application · start-up · background mode]
    WIN[window.py<br/>window · drag · theme · dialogs · print]
    BRIDGE[bridge.py<br/>JSON bridge · token · scopes]
    SCHEME[scheme.py<br/>cahier:// notes-file:// notes-locked://]
    API[api/<br/>notes · locking · files · export · window · plugins]
    STORE[store/<br/>SQLite · migrations · linked sources · plugin data]
    ATT[attachments.py<br/>stored files and their URIs]
    CRYPTO[crypto.py<br/>locked notes]
    PLUG[plugins/<br/>manifest · host · native runtime]
  end
  subgraph Page ["Page (src/cahier/web)"]
    BRJS[bridge.js<br/>N.call / N.send]
    REG[registry.js<br/>commands · keymap · menus · slash · settings tabs · places · input rules]
    APPJS[app.js<br/>state · navigation · with note actions, menus, locking, settings, export, palette]
    EDITOR[editor.js<br/>contenteditable · history · saving · with lists, tables, attachments, slash menu]
    CONVERT[convert.js<br/>sanitizer · Markdown · export]
    PLJS[plugins.js<br/>plugin host · broker · Plugins tab]
  end
  subgraph Frames ["One sandboxed frame per web plugin"]
    RT[plugin-runtime.js<br/>the cahier API]
    MAIN[the plugin's main.js]
  end
  DISK[(~/.local/share/cahier)]

  APP --> WIN --> BRIDGE --> API
  WIN --> SCHEME
  API --> STORE --> DISK
  API --> CRYPTO
  API --> PLUG --> STORE
  SCHEME --> ATT
  SCHEME --> PLUG
  BRJS <-->|"postMessage + token / evaluate_javascript"| BRIDGE
  APPJS --> REG
  EDITOR --> REG
  PLJS --> REG
  APPJS --> EDITOR & CONVERT & PLJS
  PLJS <-->|"postMessage, checked against permissions"| RT
  MAIN --> RT
```

## How the page is loaded

The window loads `cahier://app/index.html`, served by `scheme.py` from `web/`. File access is off and
`index.html` carries a Content-Security-Policy: scripts only from the app, no inline scripts, photos
and files only through `notes-file://` and `notes-locked://`. A note refers to a stored photo or file as
`notes-file://attachment/<name>`, never by path, so notes keep working when the data folder moves.

## The bridge

The page calls `N.call(method, ...args)`; Python answers through `N._resolve`. WebKit offers the
message handler to every frame, plugin frames included, so Python only accepts messages carrying a
token it injects into the top frame alone (a user script for the top frame; `bridge.js` takes it off
`window` before any other script runs). Methods are registered with a scope: `core` for the app's own
`Api`, `plugin:<id>` for a native plugin's methods (`plugin.<id>.<name>`).

## Extension points

`registry.js` holds every list the app used to hard-code: commands and their shortcuts (the Keyboard
Shortcuts sheet is generated from them), the contents of each menu (with a slot for contributed items),
slash commands, settings tabs, places (the switch at the top left: Local, and any a plugin adds, such as
iCloud, which brings a view of its own) and input rules. The core registers its
own entries there; plugins use the same calls. The sanitizer's schema (`N.convert.allowClass`,
`N.convert.blockFrom`) decides what a note may contain, including plugin blocks.

## Plugins

- **Finding them** (`plugins/host.py`): developer folders, the user's `<data>/plugins`, `plugins/` in a
  source checkout, `$XDG_DATA_DIRS/cahier/plugins`. The first one found wins for an id. `plugin.json`
  is checked strictly (`plugins/manifest.py`).
- **Web plugins** run in `<iframe sandbox="allow-scripts">` loaded from `cahier://plugin/<id>/__frame.html`:
  an opaque origin with its own CSP and no network. `plugins.js` adds what the manifest declares
  without running code, starts the frame on first use, and answers its calls after checking its
  permissions; Python checks network access again.
- **Native plugins** are Python modules with `activate(host)`, loaded in the app. A user-installed one
  runs only after the user trusts that exact version (a hash of its files). They may add trusted code to
  the app's page (`page`, `pageStyles`), which the page's security policy names one by one. The iCloud
  plugin (`plugins/icloud`) is one: it lays iCloud Notes on the web over the window as its place. The
  Math plugin (`plugins/math`) has only page code: KaTeX and the formula editor, which extends the
  editor through `N.editor.extend`. A note keeps a formula as `<span class="nt-math" data-tex>` with its
  TeX as text (`N.convert.formulaHtml`), so it reads as TeX without the plugin. **Linked Notes**
  (`plugins/linked-notes`) and **Productivity** (`plugins/productivity`) have page code and a Python
  part that reads the notes with `notetext.py` (backlinks, the graph, the Tasks view).
- **Links between notes and dates** belong to the core's stored format, so they work without a plugin:
  `<a class="nt-note-link" href="note:12">` opens note 12; `<time class="nt-date" datetime="...">` is a
  date. Plugins make and read them.
- **Blocks** are stored as `<div class="nt-block" data-plugin data-type data-src>fallback</div>`. The
  plugin's view is drawn into a `.nt-block-view` child that is never saved.

## Data model

- `folders(id, name, parent_id, is_default, created_at)`; the default folder "Notes" can't be renamed
  or deleted.
- `notes(id, folder_id, title, snippet, body, plain, thumbnail, created_at, updated_at, pinned, locked,
  locked_payload, deleted_at)`. Locked notes keep only their title in clear text.
- `note_tags(note_id, tag)`, `settings(key, value as JSON)`, `versions(...)` (a locked note's are encrypted: `locked` = 1).
- `imports(source, external_id, note_id, modified)`: notes and folders mirrored from elsewhere. A
  source registered as linked (`Store.register_source`; iCloud today) gives its notes `source` and
  `readOnly`.
- `plugin_data(plugin_id, key, value)`: each plugin's storage.
- `PRAGMA user_version` with the numbered steps in `store/schema.py` (`MIGRATIONS`); never edit a step that shipped.

## Key decisions

| Decision | Why |
| --- | --- |
| GTK 3 + WebKitGTK 4.1, for now | In Debian 13 and Ubuntu. The plugin API hands out no GTK objects, so a GTK 4 port won't break plugins. |
| UI in HTML, served from an app scheme | The look needs custom-drawn chrome; the scheme and CSP keep the page away from the file system. |
| Own list, table and undo code in the editor | WebKit's list commands merge neighbouring lists; manual DOM edits would corrupt its undo stack. |
| Note HTML stored as-is, plus `plain`, `title`, `snippet` | The list renders without loading bodies; search runs in SQL. |
| Plugins sandboxed by default, native only when trusted | A marketplace makes installing strangers' code easy, in the app that holds people's most private writing. |
| Plugins declare, then run lazily | What a plugin adds appears without running it, so many plugins don't slow the start. |
| Locked notes in Python with the stdlib | No crypto dependency so far; moving to a standard AEAD is planned (ROADMAP). |
