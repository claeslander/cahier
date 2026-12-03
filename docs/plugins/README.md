# Writing a plugin for Cahier

A plugin is a folder with a `plugin.json` and, usually, one JavaScript file. No build step, no
toolchain, no account.

| Page | For |
| --- | --- |
| This page | A first plugin in five minutes, permissions, sharing |
| [tutorial.md](tutorial.md) | Building a real plugin step by step: a block type with settings, debugging, testing, sharing |
| [how-it-works.md](how-it-works.md) | What happens inside: finding, checking, the sandbox, blocks in notes, native plugins |
| [api.md](api.md) | Every field of `plugin.json` and every call, with the permission it needs |
| [api.d.ts](api.d.ts) | Types, for autocompletion in your editor |

## Your first plugin in five minutes

1. Make a folder anywhere, say `~/my-plugins/hello`, with two files.

   `plugin.json`:

   ```json
   {
     "id": "org.example.hello",
     "name": "Hello",
     "version": "1.0.0",
     "api": 1,
     "runtime": "web",
     "main": "main.js",
     "description": "Says hello.",
     "contributes": {
       "commands": [{ "id": "hello", "title": "Say Hello", "key": "Ctrl+Alt+H" }],
       "slash": [{ "command": "hello", "keywords": ["hello", "hi"] }]
     }
   }
   ```

   `main.js`:

   ```js
   cahier.commands.register('hello', async () => {
     await cahier.ui.toast('Hello from my first plugin');
   });
   ```

2. In Cahier: Settings → Plugins → **Load Plugin from Folder…**, and pick the folder. A plugin you
   load from a folder starts on.
3. Press <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>H</kbd>, type `/hello` in a note, or find "Say Hello" in
   the command palette (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>).
4. Changed something? Settings → Plugins → **Reload**.

The four plugins in [`examples/plugins`](../../examples/plugins) show the rest: reading the note
(`word-count`), typing shortcuts without any code (`typography`), a block type with settings
(`callouts`) and a native plugin with a Python part (`hello-native`).

## How a plugin runs

Most plugins are **web plugins**. Their code runs in a sandbox: a frame of its own, without access to
the app, your files, the network or other plugins. Everything goes through `cahier`, and the app checks
each call against the permissions in `plugin.json`. What `plugin.json` declares (commands, slash
commands, menu items, settings, input rules) shows up without your code running; your code starts the
first time it is needed, so plugins don't slow the app down.

**Native plugins** are Python and run inside the app, with full access. They are for what a sandbox
can't do: a new place to keep notes, syncing with a service, talking to the system. People see a
**Full Access** label and must trust a native plugin they install themselves. Prefer a web plugin
whenever you can.

## Notes stay readable without your plugin

A block your plugin adds to a note is stored as its data plus a fallback:

```html
<div class="nt-block" data-plugin="org.example.diagrams" data-type="diagram" data-src="A -> B">A -> B</div>
```

With your plugin on, the app draws your plugin's view of the block. Without it (turned off, removed,
or on another computer), the fallback shows, and search and export use it. Choose a fallback that
makes sense to read: usually the source text.

## Permissions

| Permission | Lets the plugin |
| --- | --- |
| `notes:read` | Read notes and the open note (never locked notes) |
| `notes:write` | Change notes, and type into the open note |
| `notes:create` | Create notes |
| `network:api.example.com` | Fetch from that host, over HTTPS only (`network:*.example.com` for its subdomains) |
| `clipboard` | Copy text to the clipboard |
| `notifications` | Show notifications |
| `files:pick` | Read files the user picks in the system's file chooser |

Ask only for what you need: people see the list before they turn your plugin on.

## Sharing your plugin

`cahier --pack-plugin ~/my-plugins/hello` checks the plugin and writes
`org.example.hello-1.0.0.zip`, with its SHA-256. People install it with Settings → Plugins →
**Install from File…**; it starts off, so they see its permissions first. The marketplace (coming)
will take the same archive.

## Rules of the road

- The `id` is yours for good: reverse-DNS of a domain or account you control
  (`io.github.yourname.plugin`). Never reuse someone else's.
- Bump `version` with every release; `api` is the plugin API version you wrote it for (now `1`).
- No obfuscated code, no telemetry without asking, no remote code: everything your plugin runs is in
  its folder.
