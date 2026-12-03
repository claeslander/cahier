# How plugins work

This page explains what happens to a plugin from the moment Cahier finds it until it draws something in
a note. You don't need it to write a simple plugin ([README.md](README.md) and the
[tutorial](tutorial.md) are enough), but it explains why the API looks the way it does.

## The life of a plugin

```mermaid
sequenceDiagram
  participant Py as Cahier (Python)
  participant Page as Cahier's page
  participant Frame as The plugin's frame
  Py->>Py: find plugin folders, check each plugin.json
  Page->>Py: which plugins are on?
  Py-->>Page: their manifests
  Page->>Page: add the declared commands, slash commands, menu items, settings, input rules, styles
  Note over Page: no plugin code has run yet
  Page->>Frame: first use: create a sandboxed frame, load the runtime and main.js
  Frame-->>Page: ready
  Page->>Frame: run command "count"
  Frame->>Page: cahier.editor.getText()
  Page->>Page: does the plugin have notes:read?
  Page-->>Frame: the text
  Frame->>Page: cahier.ui.toast("7 words")
```

1. **Finding.** At start, Cahier looks in four places, in this order, and the first plugin found for an
   id wins: folders loaded in developer mode, the user's own plugin folder (`~/.local/share/cahier/plugins`),
   `plugins/` in a source checkout, and `cahier/plugins` in the system's data folders
   (`/usr/share/cahier/plugins` for distribution packages).
2. **Checking.** Every `plugin.json` is checked strictly: its id, version, API version, file paths,
   permissions and everything under `contributes`. A plugin that fails shows its error in
   Settings → Plugins and doesn't load.
3. **Turning on.** A plugin from a package or the marketplace starts off; a folder loaded in developer
   mode starts on. The choice is remembered per plugin.
4. **Declaring.** For each plugin that is on, the app adds what its `contributes` declares: commands
   (with their shortcuts), slash commands, menu items, settings tabs, input rules and stylesheets. This
   needs no plugin code, so a hundred plugins don't slow the start.
5. **Starting.** The plugin's code starts the first time it is needed: a command is run, a block of
   its type is shown, or an event it listens to happens. With `"activation": "startup"` it starts with
   the app instead (only needed for plugins that listen to events from the beginning).
6. **Running.** From then on, the app and the plugin talk by messages: the app asks the plugin to run
   a command, draw a block or handle an event; the plugin asks the app for everything else.

## The sandbox

A web plugin runs in a frame of its own: `<iframe sandbox="allow-scripts">`, loaded from
`cahier://plugin/<id>/__frame.html`. That frame:

- has an opaque origin: it can't read or change the app's page, its storage or other plugins' frames;
- has its own security policy: it can load only its own files and the app's runtime, can't connect to
  the network at all, can't run `eval` and can't load scripts from anywhere else;
- can't navigate the window or open new ones;
- reaches the app only through `cahier`, which sends messages to the app's page.

The app's page knows which plugin sent a message by the frame it came from, never by what the message
says. Every call is checked against the plugin's permissions before anything happens; calls that need
Python (storage, network, notifications, files) are checked again there. Network requests go through
Python, over HTTPS, only to the hosts the plugin declared, and redirects to other hosts are refused.
Locked notes are never given to plugins; notes that are read-only (such as iCloud notes) can't be
changed by them.

The app's test suite contains a plugin that tries every way out of the sandbox (`tests/plugins/probe`);
it runs on every change.

## Blocks in notes

A plugin's block is stored in the note like this:

```html
<div class="nt-block" data-plugin="org.example.progress" data-type="bar" data-src="3/10" contenteditable="false">
  <div class="nt-block-fallback">3/10</div>
</div>
```

- `data-src` is the plugin's data for the block (up to 1 MB of text).
- The fallback is what shows when the plugin isn't there, and what search and exports use.
- When the plugin is on, the app asks it to draw the block and puts the result in a `.nt-block-view`
  element inside it. That view is never saved: only the data and the fallback are.
- A drawing comes back as HTML (sanitized: no scripts, no styles in the HTML, no classes), as SVG (shown
  as a picture, so it can't run anything) or as plain text.
- A double-click on the block asks the plugin to edit it; the plugin returns the new data.

## Native plugins

A native plugin is Python, loaded inside the app with `activate(host)`. It can do anything the user's
account can, so:

- it carries a **Full Access** label in Settings;
- one the user installed must be trusted explicitly before it runs, and again whenever any of its files
  change (the app keeps a hash of its files);
- plugins from distribution packages and developer folders are trusted as they are.

`host` (see [api.md](api.md)) is the supported way into the app: registering methods its web part can
call, storage, events to its web part, and mirroring notes from elsewhere. Anything else is the app's
internals, which may change between versions.

## Versions and compatibility

`"api": 1` in `plugin.json` names the plugin API version the plugin was written for. The app refuses a
plugin written for an API it doesn't support, with a clear message, rather than letting it half work.
API 1 is a preview until the first-party plugins have proved it; after that it stays compatible, and a
new major version is announced with a period in which both work.
