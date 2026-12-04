<div align="center">

<img src="data/icons/io.github.claeslander.Cahier.svg" width="96" alt="">

# Cahier

**A fast, private notes app for Linux, with your iCloud notes right next to your local ones,
and plugins for whatever else you need.**

![Cahier, light appearance](assets/screenshots/light.png)

</div>

## Why

Cahier gives you a calm, three-pane way of writing on your Linux desktop, keeps your own notes on your own
computer, and opens your iCloud notes in the same window when you need them. It used to be called *Notes for
Debian*; see [docs/PROPOSAL.md](docs/PROPOSAL.md) for where it is going.

## Features

**Writing**

- Title, Heading, Subheading, Body and Monostyled text; bold, italic, underline, strikethrough and colours
- Bulleted, dashed and numbered lists, checklists, block quotes and indentation:
  `* `, `- `, `1. ` and `[] ` start a list as you type
- Tables with rows and columns you add, remove and Tab through
- Images, file attachments and sketches; drag and drop or paste them in
- Optional slash commands: type `/` to turn a line into a title, list, checklist, table and more, or `/date` and `/hour` to insert today's date or the current time

**Organising**

- Folders and subfolders, *Recently Deleted* (kept for 30 days) and pinned notes
- `#hashtags` become tags in the sidebar
- Notes grouped by Today, Yesterday, Previous 7 Days and so on, in a list or a gallery
- Search across every note, with matches highlighted in the list and in the note
- Select several notes (<kbd>Ctrl</kbd>+<kbd>A</kbd>, <kbd>Ctrl</kbd>/<kbd>Shift</kbd>+click) or folders and
  delete or move them together
- Undo and redo moving, pinning, deleting and duplicating notes with <kbd>Ctrl</kbd>+<kbd>Z</kbd>

**Keeping notes safe**

- Password-locked notes, encrypted at rest
- Version history for every note, with preview and restore
- Export to PDF, HTML, Markdown or plain text; import `.txt`, `.md` and `.html`

**Looks at home**

- Light and dark appearance that follows your system
- Translucent sidebar, adjustable text size and keyboard shortcuts for everything

<div align="center">

![Cahier, dark appearance](assets/screenshots/dark.png)

</div>

## iCloud and Local

Your notes in Cahier are **Local**: they live on this computer, with folders, tags and the full editor, and
nothing is sent anywhere.

Your **iCloud** notes come with the iCloud Notes plugin: turn it on in Settings → Plugins (or choose Apple Notes
when Cahier asks where you're coming from). It adds a place next to Local with iCloud Notes on the web, shown
inside the app window. You sign in once on Apple's own sign-in page; after that the app opens straight into your
notes. Everything you change there is saved to iCloud by Apple and shows up on your iPhone, iPad and Mac. A switch
at the top left (or <kbd>Ctrl</kbd>+<kbd>←</kbd> / <kbd>Ctrl</kbd>+<kbd>→</kbd>, or <kbd>Ctrl</kbd>+<kbd>Tab</kbd>)
moves between iCloud and Local; Cahier opens where you left it. Sign out in Settings → iCloud.

**Background mode** (Settings): closing the window only hides it, and Cahier starts hidden when you log in, so
iCloud opens instantly. Quit for real with <kbd>Ctrl</kbd>+<kbd>Q</kbd> or ⋯ → *Quit Cahier*.

> [!NOTE]
> With **Advanced Data Protection** turned on, iCloud.com can't open your notes until you allow it: on your
> iPhone go to *Settings → [your name] → iCloud* and turn on **Access iCloud Data on the Web**.

## Install

Cahier runs on Debian 12 and newer, Ubuntu 22.04 and newer, and other distributions with GTK 3 and
WebKitGTK 4.1.

**As a package**

```sh
git clone https://github.com/claeslander/debian-notes.git
cd debian-notes
sudo apt install meson
packaging/build-deb.sh
sudo apt install ./dist/cahier_0.2.0_all.deb
```

Then open **Cahier** from your app grid, or run `cahier`. Its dependencies (`python3-gi`,
`gir1.2-gtk-3.0`, `gir1.2-webkit2-4.1`) come along with apt.

**With Meson**

```sh
meson setup build --prefix=/usr && meson test -C build && sudo meson install -C build
```

**From the source tree, without installing**

```sh
bin/cahier                        # run it
packaging/install-local.sh        # add it to your app grid (--uninstall to remove)
```

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| New note / new folder | <kbd>Ctrl</kbd>+<kbd>N</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>N</kbd> |
| Search | <kbd>Ctrl</kbd>+<kbd>F</kbd> |
| iCloud / Local | <kbd>Ctrl</kbd>+<kbd>←</kbd> / <kbd>Ctrl</kbd>+<kbd>→</kbd>, or <kbd>Ctrl</kbd>+<kbd>Tab</kbd> |
| Title / Heading / Subheading / Body | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> / <kbd>H</kbd> / <kbd>J</kbd> / <kbd>B</kbd> |
| Checklist / mark as checked | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>U</kbd> |
| Table | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>T</kbd> |
| Lock note | <kbd>Ctrl</kbd>+<kbd>L</kbd> |
| Select all notes | <kbd>Ctrl</kbd>+<kbd>A</kbd> (in the note list) |
| Undo / redo (notes) | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> |
| List / gallery view | <kbd>Ctrl</kbd>+<kbd>1</kbd> / <kbd>Ctrl</kbd>+<kbd>2</kbd> |
| Quit | <kbd>Ctrl</kbd>+<kbd>Q</kbd> |

The full list is under ⋯ → *Keyboard Shortcuts*.

## Privacy

- Local notes are stored only on your computer, in `~/.local/share/cahier/` (`notes.db` and an
  `attachments/` folder). Coming from *Notes for Debian*? Copy your notes over once with
  `python3 tools/migrate-from-debian-notes.py`; the old folder is left as it was. There is no account, no telemetry and no server of ours.
- Locked notes are encrypted with your password, photos and attachments included; the password is never stored.
  Opening an attachment in another app gives that app a decrypted copy in `$XDG_RUNTIME_DIR` (kept in memory),
  removed when locked notes close.
- Deleted text is overwritten in the database instead of only being marked free, and locking a note clears its
  earlier plaintext from the database journal.
- Notes that aren't locked are stored as plain text. Full-disk encryption protects them if your computer is
  lost or stolen.
- For iCloud, your password goes straight to Apple's sign-in page. The app keeps only Apple's session cookies,
  in a folder that only your user can read (`~/.local/share/cahier/icloud-web/`).

## Plugins

Settings → Plugins turns plugins on and off, installs one from a file and loads one you are writing
from its folder. Web plugins run in a sandbox with only the permissions they list; plugins with Full
Access are labelled. Every command, the plugins' included, is in the command palette
(<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>).

Coming from another app? Cahier comes with importers for **Obsidian** (and any folder of Markdown
files), **Notion**, **Evernote** and **Google Keep**: turn one on in Settings → Plugins and find it in
the ⋯ menu. Folders, tags, checklists, pictures and dates come along.

Plugins that come with Cahier, to turn on in Settings → Plugins:

- **Linked Notes**, for a personal wiki as in Obsidian: type `[[` to link to a note, see under each note
  the notes that link to it (and those that name it without a link), and the **graph** of all your notes
  and their links (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>G</kbd>). Open any note by its title
  (<kbd>Ctrl</kbd>+<kbd>O</kbd>), jump through a note's headings, and turn `[[links]]` brought along
  from Obsidian into real links.
- **Productivity**, for a workspace as in Notion: toggles, callouts and dividers; type `@` for a date
  (`@tomorrow`, `@fri`, `@10 dec`) or a link to a note; every open to-do of every note in one **Tasks**
  view by when it's due (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd>); templates; and today's note
  (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>D</kbd>).
- **Math** (on from the start): formulas drawn with KaTeX. Type `$x^2$`, or press
  <kbd>Ctrl</kbd>+<kbd>M</kbd>; `\pi` and a space become π.
- **iCloud Notes**: your iCloud notes in a place of their own next to Local.

Whatever a plugin adds is ordinary note content: without the plugin a link is still a link, a date its
text, a formula its TeX.

Anyone can write a plugin: a folder with a `plugin.json` and a JavaScript file, no build step. Start with
the [guide](docs/plugins/README.md), build a real one with the [tutorial](docs/plugins/tutorial.md), read
[how plugins work](docs/plugins/how-it-works.md), and look up every call in the
[API reference](docs/plugins/api.md). Four [example plugins](examples/plugins) show the different kinds.

## Development

```sh
python3 -m unittest discover -s tests     # run the tests (or: meson test -C build)
git config core.hooksPath .githooks       # once per clone: the secret guard checks every commit and push
```

The hooks in `.githooks` refuse a commit or push that contains app data (a notes database, cookies, an iCloud
session) or one of your own secrets. Add a secret (a password, your Apple ID) with
`python3 tools/secret_guard.py add`: only a short keyed fingerprint of it is kept, in
`~/.config/cahier` (or still in `~/.config/debian-notes` if you added secrets before the rename), never the
secret itself.

| Variable | Effect |
| --- | --- |
| `CAHIER_DATA_DIR=/tmp/x` | Use a separate data folder (also allows a second instance) |
| `CAHIER_DEBUG=1` | Web inspector in the context menu, console output on stdout |
| `CAHIER_THEME=light\|dark` | Override the system appearance |
| `CAHIER_SNAPSHOT=out.png` | Render the window to a PNG and quit (with `CAHIER_EVAL` to run JavaScript first) |

The interface is HTML, CSS and JavaScript in a WebKitGTK view; Python handles the window, storage (SQLite) and
encryption. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it fits together.

## License

[MIT](LICENSE) © 2026 Lander Claes

Cahier is an independent project. It is not made by, affiliated with or endorsed by Apple Inc.
Apple, iCloud and Apple Notes are trademarks of Apple Inc.
