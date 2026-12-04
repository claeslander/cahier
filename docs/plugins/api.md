# Plugin API reference (API 1)

Status: **preview**. API 1 may still change until the first-party plugins have proved it; after that
it stays compatible, and a new major version is announced with a deprecation period.

## plugin.json

| Field | Required | Meaning |
| --- | --- | --- |
| `id` | yes | Reverse-DNS, lower case: `org.example.name` |
| `name` | yes | Shown to people, at most 60 characters |
| `version` | yes | `1.2.0` (semantic versioning) |
| `api` | yes | `1` |
| `runtime` | no | `"web"` (default, sandboxed) or `"native"` (Python, full access) |
| `main` | web: no, native: unless it has `page` | The `.js` file (web) or the `.py` file (native) |
| `script` | no | Native only: a `.js` web part, sandboxed like a web plugin |
| `page`, `pageStyles` | no | Native only: `.js` and `.css` files that run in the app's own page, trusted (the iCloud plugin's place, the Math plugin's formulas). The page's security policy names exactly these files; other files of the plugin, such as fonts its styles name, are served too. Turning such a plugin on or off reloads the page. Page code can extend the editor with `N.editor.extend({...})` (see `editor.js`) |
| `enabledByDefault` | no | `true`: on until turned off. Only for plugins shipped with Cahier; an installed plugin always starts off |
| `styles` | no | `.css` files for your blocks |
| `description`, `author`, `license`, `homepage` | no | Shown in Settings; `homepage` must be `https://` |
| `permissions` | no | See the guide |
| `activation` | no | `"lazy"` (default: start on first use) or `"startup"` (for event listeners) |
| `contributes` | no | What the plugin adds, below |

### contributes

```json
{
  "commands":   [{ "id": "toBoard", "title": "Convert to Board", "icon": "list", "key": "Ctrl+Alt+K" }],
  "slash":      [{ "command": "toBoard", "keywords": ["board", "kanban"] }],
  "menus":      { "more": [{ "command": "toBoard" }] },
  "blocks":     [{ "type": "board", "title": "Board" }],
  "settings":   [{ "key": "columns", "title": "Columns", "type": "string", "default": "To Do, Done",
                   "description": "Shown under the field" }],
  "inputRules": [{ "match": "->", "replace": "→" }]
}
```

- **menus**: `more` (⋯), `share` (Share and Export), `media` (Attachments), `note` (a note's context
  menu), `selection` (several selected notes), `folder` (a folder's context menu).
- **settings** types: `string`, `text` (several lines), `boolean`, `number`, `choice` (with `choices`).
  Each plugin with settings gets its own tab in Settings.
- **inputRules** need no code: typing `match` replaces it with `replace` right away.
- **icon** names: `list`, `checklist`, `table`, `photo`, `pen`, `quote`, `calendar`, `clock`, `lock`,
  `search`, `share`, `puzzle`, `command` and the other names in the app's `icons.js`.

## The `cahier` object (web plugins and native plugins' web part)

Every call returns a Promise. A call the plugin has no permission for is rejected with an error that
names the permission.

### Registering

| Call | |
| --- | --- |
| `cahier.commands.register(id, fn(ctx))` | Runs when the user picks a command your plugin declares. `ctx.noteId`: the open note. |
| `cahier.blocks.register(type, { render(src), edit(src) })` | `render` returns `{ html }` (sanitized: no scripts, styles or classes), `{ svg }` (shown as a picture) or `{ text }`. `edit` returns the new source, or `null`; it runs on a double-click. |
| `cahier.on(event, fn(data))` | `noteOpened` `{id}`, `noteSaved` `{id}`, `appReady`, and your native part's own events. Use `"activation": "startup"` to hear events from the start. |

### User interface

| Call | Returns |
| --- | --- |
| `cahier.ui.toast(text)` | |
| `cahier.ui.prompt(title, value?, { multiline?, okLabel?, message? })` | The text, or `null` when cancelled |
| `cahier.ui.confirm(title, message?, okLabel?)` | `true` or `false` |

### The open note

| Call | Permission |
| --- | --- |
| `cahier.editor.noteId()` | none (`null` for a locked note) |
| `cahier.editor.getText()`, `cahier.editor.getSelection()` | `notes:read` |
| `cahier.editor.insertText(text)` | `notes:write` |
| `cahier.editor.insertHtml(html)` | `notes:write` (the HTML is sanitized) |
| `cahier.editor.insertBlock(type, src, fallback?)` | `notes:write`; `type` must be one of your declared blocks |

Text goes where the caret was when your command started.

### All notes

| Call | Permission | Returns |
| --- | --- | --- |
| `cahier.notes.list()` | `notes:read` | `[{ id, title, folderId, tags, pinned, createdAt, updatedAt, deleted, readOnly, source, snippet }]` |
| `cahier.notes.get(id)` | `notes:read` | The same plus `html` and `text` |
| `cahier.notes.search(query)` | `notes:read` | Notes, like `list` |
| `cahier.notes.create({ title?, html? \| markdown? \| text?, folderId?, createdAt?, updatedAt? })` | `notes:create` | The new note's id; dates in seconds since 1970 keep a note's original dates |
| `cahier.notes.update(id, { html? \| markdown? \| text? })` | `notes:write` | Replaces the note's content |

| `cahier.folders.list()` | `notes:read` | `[{ id, name, parentId }]` |
| `cahier.folders.create(name, parentId?)` | `notes:create` | The new folder's id |

Content a plugin creates always goes through the app's sanitizer, Markdown included; pictures that
arrive as `data:` images are stored as attachment files. Locked notes are never listed or returned. Read-only notes (such as iCloud notes) can't be updated.

### Storage, settings, network and more

| Call | Permission |
| --- | --- |
| `cahier.storage.get(key)`, `.set(key, value)`, `.delete(key)` | none; JSON values up to 1 MB, 1000 keys |
| `cahier.settings.get(key)` | none; a setting your plugin declares, or its default |
| `cahier.net.fetch(url, { method?, headers?, body? })` | `network:<host>`; HTTPS only; returns `{ status, headers, text }` or `{ ..., base64 }`, at most 5 MB |
| `cahier.notify(title, body?)` | `notifications` |
| `cahier.files.pick({ title? })` | `files:pick`; `[{ name, size, text }]` or `base64` for binary files, 20 MB in all |
| `cahier.files.pickFolder({ title? })` | `files:pick`; `{ name, files: [{ path, name, size, modified, text \| base64 }] }` for every file below the folder the user picks (hidden folders left out; text for notes, base64 for pictures and PDFs), 5000 files and 50 MB at most; `null` when cancelled |
| `cahier.clipboard.writeText(text)` | `clipboard` |
| `cahier.native.call(method, ...args)` | native plugins only: a method your Python part registered |

## Native plugins

`main` is a Python file with `activate(host)` and optionally `deactivate()`. `host` is the supported
way into the app:

| `host.` | |
| --- | --- |
| `id`, `folder`, `data_dir`, `api_version` | About the plugin |
| `window`, `store` | The app's window and notes store, with full access. Their insides can change between versions: first-party plugins move with them, others should prefer the calls below |
| `register_method(name, fn)` | Callable from your web part with `cahier.native.call(name, ...)` |
| `storage_get(key=None)`, `storage_set(key, value)` | The same storage as `cahier.storage` in your web part |
| `register_source(source, folders=None, read_only=True)` | Notes you mirror from elsewhere get this source |
| `emit(event, data)` | An event for your web part (`cahier.on(event, ...)`) |
| `log(*parts)` | Prints to the app's log |

A native plugin installed by the user only runs after they trust it, and again after any of its files
change. Plugins from distribution packages and developer folders are trusted as they are.

### Page code

A native plugin's `page` scripts run in the app's own page, with full trust, and use the page's own
interfaces. They can change between versions like `host.window`; the first-party plugins in `plugins/`
show them in use (Math, Linked Notes, Productivity, iCloud).

| | |
| --- | --- |
| `N.commands`, `N.menus`, `N.slash`, `N.settingsTabs`, `N.places`, `N.inputRules` | The registries (`registry.js`); pass `source: <your id>` |
| `N.events.on(event, fn)` | `noteOpened` `{id}`, `noteSaved` `{id}`, `appReady` |
| `N.editor.extend({ hydrate, withSource, beforeBreak, input, click })` | Extends the editor (see `editor.js`); `N.editor.internals` gives its own tools |
| `N.editor.serializeHtml(html, change?)` | A note's stored form from HTML, for a note that isn't open |
| `N.app.openNote(id)`, `N.app.createNote({ title, body, folderId })`, `N.app.newNote({ body, folderId })` | Open a note anywhere; make one without or with opening it |
| `N.ui.pick({ label, placeholder, items(query) })`, `N.ui.pickNote({ create })` | A searchable list, like the command palette |
| `N.convert.noteLinkHtml(id, title)`, `N.convert.dateHtml(iso, label)`, `N.convert.formulaHtml(tex)` | The stored forms of links between notes, dates and formulas |
| `N.convert.allowClass(cls)` | Keeps your class on pasted content |

In Python, `cahier.notetext.lines(body)` reads a stored note's lines, with the notes each links to, its
dates and whether it is a checklist item, ticked or not.
