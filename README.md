<div align="center">

<img src="data/icons/io.github.claeslander.Cahier.svg" width="96" alt="">

# Cahier

**A fast, private notes app for Linux, with plugins for whatever else you need.**

![Cahier, light appearance](assets/screenshots/light.png)

</div>

Cahier gives you a calm, three-pane place to write on your Linux desktop. Your notes stay on your own
computer: no account, no telemetry, no server. Plugins add what you need, from your iCloud notes to a
personal wiki, and bring your notes along from Obsidian, Notion, Evernote and Google Keep.

## Features

**Writing**

- Title, Heading, Subheading, Body and Monostyled text; bold, italic, underline, strikethrough and colours
- Bulleted, dashed and numbered lists, checklists, block quotes and indentation:
  `* `, `- `, `1. ` and `[] ` start a list as you type
- Tables with rows and columns you add, remove and Tab through
- Images, file attachments and sketches; drag and drop or paste them in
- Optional slash commands: type `/` to turn a line into a title, list, checklist, table and more

**Organising**

- Folders and subfolders, pinned notes, and *Recently Deleted* (kept for 30 days)
- `#hashtags` become tags in the sidebar
- Notes grouped by Today, Yesterday, Previous 7 Days and so on, in a list or a gallery
- Search across every note, with matches highlighted in the list and in the note
- Select several notes or folders and delete or move them together
- Undo and redo moving, pinning, deleting and duplicating notes with <kbd>Ctrl</kbd>+<kbd>Z</kbd>

**Keeping notes safe**

- Password-locked notes, encrypted at rest
- Version history for every note, with preview and restore
- Export to PDF, HTML, Markdown or plain text; import `.txt`, `.md` and `.html`

**Looks at home**

- Follows your desktop: its window buttons, font, accent colour, icons, and light or dark appearance
- Adjustable text size, and keyboard shortcuts for everything

<div align="center">

![Cahier, dark appearance](assets/screenshots/dark.png)

</div>

## Plugins

Plugins come with Cahier and are off until you turn them on in Settings → Plugins:

- **Linked Notes**: notes that link to each other, as in a personal wiki. Type `[[` to link to a note,
  see under each note the notes that link to it, and the **graph** of all your notes and their links
  (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>G</kbd>). Open any note by its title (<kbd>Ctrl</kbd>+<kbd>O</kbd>)
  and jump through a note's headings.
- **Productivity** (beta: still being finished, so it may change): toggles, callouts and dividers; type
  `@` for a date (`@tomorrow`, `@fri`, `@10 dec`) or a link to a note; every open to-do of every note in
  one **Tasks** view by when it's due (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd>); templates; and today's
  note (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>D</kbd>).
- **Math**: formulas. Type `$x^2$`, or press <kbd>Ctrl</kbd>+<kbd>M</kbd>; `\pi` and a space become π.
- **iCloud Notes**: your iCloud notes in a place of their own next to your local ones (see below).
- **Importers** for **Obsidian** (and any folder of Markdown files), **Notion**, **Evernote** and
  **Google Keep**: folders, tags, checklists, pictures and dates come along. Cahier offers them on its
  first start; later they are in the ⋯ menu.

What a plugin adds is ordinary note content: without the plugin a link is still a link, a date its
text, a formula its TeX. Every command, the plugins' included, is in the command palette
(<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>).

Plugins from others can be installed from a file. Web plugins run in a sandbox with only the
permissions they list; plugins with Full Access are marked. Anyone can write one: see
[writing a plugin](docs/plugins/README.md).

### iCloud Notes

The iCloud Notes plugin shows iCloud Notes on the web inside the Cahier window, in a place next to Local.
You sign in once on Apple's own sign-in page; after that Cahier opens straight into your notes, and
everything you change is saved to iCloud by Apple and shows up on your iPhone, iPad and Mac. The switch
at the top left (or <kbd>Ctrl</kbd>+<kbd>Tab</kbd>) moves between iCloud and Local. Sign out in
Settings → iCloud.

**Background mode** (Settings): closing the window only hides it, and Cahier starts hidden when you log
in, so iCloud opens instantly. Quit for real with <kbd>Ctrl</kbd>+<kbd>Q</kbd>.

> [!NOTE]
> With **Advanced Data Protection** turned on, iCloud.com can't open your notes until you allow it: on your
> iPhone go to *Settings → [your name] → iCloud* and turn on **Access iCloud Data on the Web**.

## Install

Cahier runs on Debian 12 and newer, Ubuntu 22.04 and newer, and other distributions with GTK 3 and
WebKitGTK 4.1.

**With apt** (Debian, Ubuntu, Linux Mint, Pop!_OS and others):

```sh
wget -qO- https://claeslander.github.io/debian-notes/install.sh | sh
```

This adds Cahier's signed repository and installs the app; updates then come with your system's own.
The same by hand:

```sh
sudo wget -qO /usr/share/keyrings/cahier-archive-keyring.gpg https://claeslander.github.io/debian-notes/cahier-archive-keyring.gpg
printf 'Types: deb\nURIs: https://claeslander.github.io/debian-notes\nSuites: stable\nComponents: main\nSigned-By: /usr/share/keyrings/cahier-archive-keyring.gpg\n' | sudo tee /etc/apt/sources.list.d/cahier.sources
sudo apt update && sudo apt install cahier
```

**One package file:** download the `.deb` from the
[latest release](https://github.com/claeslander/debian-notes/releases/latest) and open it, or run
`sudo apt install ./cahier_*_all.deb`. It doesn't update itself.

Then open **Cahier** from your app grid, or run `cahier`.

**From source:** `meson setup build --prefix=/usr && meson test -C build && sudo meson install -C build`.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| New note / new folder | <kbd>Ctrl</kbd>+<kbd>N</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>N</kbd> |
| Search | <kbd>Ctrl</kbd>+<kbd>F</kbd> |
| Command palette | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd> |
| Title / Heading / Subheading / Body | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> / <kbd>H</kbd> / <kbd>J</kbd> / <kbd>B</kbd> |
| Checklist / mark as checked | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>U</kbd> |
| Table | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>T</kbd> |
| Lock note | <kbd>Ctrl</kbd>+<kbd>L</kbd> |
| Select all notes | <kbd>Ctrl</kbd>+<kbd>A</kbd> (in the note list) |
| Undo / redo (notes) | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> |
| List / gallery view | <kbd>Ctrl</kbd>+<kbd>1</kbd> / <kbd>Ctrl</kbd>+<kbd>2</kbd> |
| Switch place (with iCloud Notes) | <kbd>Ctrl</kbd>+<kbd>Tab</kbd>, or <kbd>Ctrl</kbd>+<kbd>←</kbd> / <kbd>Ctrl</kbd>+<kbd>→</kbd> |
| Quit | <kbd>Ctrl</kbd>+<kbd>Q</kbd> |

The full list, the plugins' shortcuts included, is under ⋯ → *Keyboard Shortcuts*.

## Privacy

- Your notes are stored only on your computer, in `~/.local/share/cahier/` (`notes.db` and an
  `attachments/` folder). There is no account, no telemetry and no server of ours.
- Locked notes are encrypted with your password, photos and attachments included; the password is never
  stored. Opening an attachment of a locked note in another app gives that app a decrypted copy in
  `$XDG_RUNTIME_DIR` (kept in memory), removed when locked notes close.
- Deleted text is overwritten in the database instead of only being marked free, and locking a note
  clears its earlier plain text from the database journal.
- Notes that aren't locked are stored as plain text. Full-disk encryption protects them if your computer
  is lost or stolen.
- With iCloud Notes, your password goes straight to Apple's sign-in page. Cahier keeps only Apple's
  session cookies, in a folder only your user can read (`~/.local/share/cahier/icloud-web/`).

## Contributing

Bug reports, ideas, translations, plugins and code are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © 2026 Lander Claes

Cahier is an independent project. It is not made by, affiliated with or endorsed by Apple Inc.
Apple, iCloud and Apple Notes are trademarks of Apple Inc.
