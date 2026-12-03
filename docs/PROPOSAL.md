# Proposal: a notes app for Debian and Ubuntu, with plugins

Status: proposal, nothing implemented yet. Branch: `packaging-and-plugins`.

## 1. Goal

Make Notes something Debian and Ubuntu can ship: free software, built from source, at home on any
desktop, safe by default. Keep the core small and fast, and let everything else come as plugins, made
by the maintainers or by anyone, through a plugin marketplace in the app. People coming from Apple
Notes, Obsidian, Notion, Evernote or Google Keep should find what they need in a couple of clicks.

## 2. Principles

1. **A small core.** The core holds what every notes user needs on day one. Everything else is a
   plugin, including some features the app has today.
2. **Notes never depend on a plugin.** Whatever a plugin adds to a note keeps a readable fallback, so
   the note still opens, searches and exports when the plugin is gone.
3. **Plugins use a stable, versioned API**, never the app's internals (its DOM, its SQL, its Python
   modules). The core can change underneath without breaking them.
4. **Safe by default.** Community plugins run in a sandbox, with permissions you see before
   installing. Code with full access is labelled and comes only from trusted sources.
5. **Distribution first.** Free software built from source, Debian's packages instead of bundled
   copies, works offline, contacts no server unless you ask, and can be configured or locked down by a
   distribution or an administrator.
6. **At home on every desktop.** The default look follows the system; today's look becomes a theme.

## 3. Where the app stands

What matters for this change, from reading the whole tree:

| Area | Today | Why it matters |
|---|---|---|
| Stack | Python 3, GTK 3, WebKitGTK 4.1; the UI is HTML/CSS/JS | A good base: plugins in JS and CSS are easy to write. GTK 3 is in maintenance mode. |
| Bridge | Every public method of `Api` is callable from the page (`EXPOSED`); the page is a `file://` page with universal file access | Any script that gets into the page (a bad import, a plugin) can read every file and call every method. Must change before third-party code runs. |
| Extension points | All hard-coded: `SLASH_COMMANDS`, `ACTIONS`, the `onGlobalKey` if-chain, the settings `tabs` array, each menu, the sanitizer's `KEEP_CLASSES`, the iCloud/Local switch | Each becomes a registry that the core and plugins both use. |
| Attachments | Stored in note HTML as absolute `file:///home/<user>/.local/share/debian-notes/attachments/...` URIs | Break when the data folder is renamed, on another computer, in Flatpak, with sync. |
| iCloud | Woven through `store.py` (`imports`, `icloud` flags, the read-only check), `app.py` (~150 mentions), `app.js` (~100), CSS and `index.html`: ~2,650 lines plus ~500 lines of tests | The largest and most fragile feature (a private Apple API, a Safari user agent). |
| Bundled code | KaTeX (604 KB, minified), Dutch and English hunspell dictionaries (3.3 MB) | Debian rejects minified JS without its source, and copies of libraries it already packages. |
| Repository | Apple's screenshots in `assets/reference/`; `secret_guard.py` inside the app package, so the .deb ships a developer tool | Copyright; packaging hygiene. |
| Language | All text in English, hard-coded in JS and Python; Dutch search words mixed into the slash commands | Distributions expect translations. |
| Packaging | `build-deb.sh` writes a binary .deb by hand; no source package, no `debian/` | Debian builds from a source package. |
| Locked notes | An own construction from stdlib parts (PBKDF2, HMAC-SHA256 keystream, encrypt-then-MAC); a 50 MB attachment takes ~2 s each way, on the UI thread | Security reviews flag self-built ciphers; a standard AEAD is also faster. |
| Scale | The whole note list is sent at start and rendered at once; search is `LIKE` | Fine for hundreds of notes. Obsidian and Notion users arrive with thousands. |
| Tests | 72 tests, all passing | A good base for refactoring. |

## 4. What changes, top down

### 4.1 Name and identity

- **A new name.** "Notes for Debian" / `debian-notes` reads as an official Debian project (Debian's
  trademark guidelines ask projects not to suggest that), package names starting with `debian-` look
  like Debian's own tooling, and the name makes no sense on Ubuntu. Renamed: product name, package and
  command, Python module, icon, App ID (reverse DNS the project controls, such as
  `io.github.claeslander.<Name>`), data folder, runtime file names.
- **A one-time migration** moves `~/.local/share/debian-notes` to the new folder and rewrites
  attachment links (4.4).
- **Must not change:** the locked-note format markers in `crypto.py` (`DNLOCK1`,
  `debian-notes-password-check`). They are part of the stored data; changing them locks people out of
  their locked notes.
- **A neutral pitch:** "a fast, private notes app", not "in the style of Apple Notes". Remove
  `assets/reference/` (Apple's screenshots) from the tree. They stay in git history unless history is
  rewritten (decision 8).

### 4.2 Look and desktop integration

- The default look follows the desktop: window buttons on the side and in the set the system uses
  (`button-layout`), the system UI font instead of `-apple-system`/SF Pro/Inter, the system accent
  color (GNOME 47 and later, through the XDG portal), high contrast and reduced motion.
- The current macOS-like look stays, as a theme you can pick ("Classic").
- Icons change with the look: the toolbar and menu icons (`icons.js`, drawn in the style of Apple's
  symbols today) get a set in the style of the desktop's own symbolic icons for the default look, the
  Classic theme keeps the current set, and the app icon is redrawn for the new name. Every new icon is
  made for both sets.
- Themes are CSS variables. The stylesheet already has 223 `var()` references; the work is naming and
  documenting a stable set of tokens.
- Stay on GTK 3 / WebKitGTK 4.1 for now (in Debian 13 and Ubuntu). Port to GTK 4 / WebKitGTK 6.0
  later. The plugin API hands out no GTK objects, so that port doesn't break plugins.

### 4.3 Architecture: a small core with registries

Python:

- Split `app.py` (1,536 lines): `window.py` (window, drag regions, theme, dialogs, print), `bridge.py`
  (dispatch with permission checks), `api/` (notes, folders, attachments, locking, export),
  `plugins/` (manifest, loader, registry, permissions, runtimes, marketplace client).
- The bridge registers methods with a scope (`core`, `plugin:<id>`) instead of exposing every public
  method.
- The store's iCloud specifics become general: a note or folder has a `source` (where it came from)
  and `readOnly`; `_writable()` checks `readOnly`, not `is_icloud`. A `plugin_data` table gives each
  plugin its own key-value storage. Schema changes run as numbered migrations (`PRAGMA user_version`).

Web:

- Registries replace the hard-coded lists: `commands`, `keymap` (the Keyboard Shortcuts sheet is
  generated from it, and shortcuts become changeable), `slash`, `menus` (More, Share, Attachments, the
  note and folder context menus), `settings` (core tabs, a Plugins tab, one tab per plugin), `places`
  (the iCloud/Local switch becomes a switcher that shows when there are two or more places), `blocks`,
  `inputRules`, and the sanitizer's schema.
- Core features register themselves through the same registries. If the core can be built on the API,
  plugins can be too.
- New in the core: a command palette (Ctrl+Shift+P), the way Obsidian users find commands and the place
  every plugin command shows up.

### 4.4 Data model

- **Attachments by name, not by path:** `attachment:<file>` in the note HTML, served by Python through
  a registered URI scheme (as `notes-locked://` already is). A migration rewrites notes and versions.
- **Plugin blocks:** one generic element, for example
  `<div class="nt-block" data-plugin="org.example.mermaid" data-type="diagram" data-src="graph TD; A-->B">fallback</div>`.
  Without the plugin the fallback shows (the source as text, or a picture); Markdown and HTML export
  use the plugin's exporter when it is there, and the fallback otherwise.
- **Note links** (`[[Title]]`, already planned): in the core, stored by note id so they survive
  renames, exported to Markdown as `[[Title]]`.
- **Scale:** an FTS5 search index and a note list that renders only the visible rows, for libraries of
  10,000 notes and more.

### 4.5 Security

Needed before any third-party code runs:

- Serve the UI from an app URI scheme instead of `file://`; turn off
  `allow_file_access_from_file_urls` and `allow_universal_access_from_file_urls`; add a strict
  Content-Security-Policy (no remote scripts or images, no inline scripts).
- Plugins run isolated (5.1). Locked notes are never visible to plugins.
- Locked notes v2: AES-256-GCM from `python3-cryptography` (in Debian main, already installed here),
  with the key from the same PBKDF2 or from scrypt (stdlib). v1 notes keep opening and are re-encrypted
  on unlock. The same library verifies the marketplace's signatures (5.6), so it is one new dependency
  for both.
- `secret_guard.py` moves to `tools/`: a developer tool, not something to install on users' computers.

### 4.6 Translations and accessibility

- gettext in Python; in JS, strings go through `N._()`, with catalogs compiled from `.po` to JSON at
  build time, plurals included ("1 note", "2 notes"). Slash command search words become translatable
  instead of mixed Dutch and English. CSS logical properties for right-to-left languages. Translations
  on Weblate (free for libre projects), so Debian and Ubuntu get them.
- ARIA roles (a tree for folders, a listbox for notes, a textbox for the editor, menus, dialogs),
  visible focus, enough contrast in both themes, tested with the Orca screen reader.

### 4.7 Build, packaging, distribution

- **Meson** builds and installs everything (Python, web files, .desktop, AppStream, icons,
  translations, GSettings schema) and validates the desktop and AppStream files in its tests. It
  replaces `build-deb.sh`.
- **Unbundle:** KaTeX moves with the Math plugin and uses Debian's packaged KaTeX (`libjs-katex`); the
  dictionaries come from the `hunspell-*` packages (`Recommends: hunspell-en-us | hunspell-dictionary`).
- **`debian/`:** one source package with several binary packages (the core, `-plugin-icloud`,
  `-plugin-math`, ...), a DEP-5 copyright file, a watch file, autopkgtest (the unit tests plus a
  headless start under xvfb, which the existing `NOTES_SNAPSHOT` mode makes easy), Salsa CI, lintian
  clean.
- **AppStream:** complete metainfo (developer, links, screenshots at stable URLs, content rating,
  release notes, supported input). Each first-party plugin ships an AppStream add-on component, so
  GNOME Software lists it on the app's page with an Install button.
- **Releases:** signed tags, release tarballs, NEWS.
- **Policy for distributions and administrators** (GSettings, lockable with dconf): plugins on or off,
  user-installed plugins allowed, full-access user plugins allowed, marketplace on or off, marketplace
  URL. A distribution sets its defaults with a schema override; a school or company can lock them. A
  build option `-Dmarketplace=false` for distributions that want no in-app marketplace at all.
- **The route in:** an ITP bug in Debian; review on mentors.debian.net or in the Debian Python Team; a
  Debian Developer sponsors the upload to unstable; then testing. Ubuntu syncs it into universe
  automatically. Being installed by default (Ubuntu main through a Main Inclusion Request with a
  security review, or Debian's desktop tasks) is a later, separate step that the desktop teams decide.
  The security work above prepares for it.
- **Flathub in parallel:** reaches Debian and Ubuntu users now, with fast updates, while the archive
  route takes its time.

## 5. The plugin system

### 5.1 Two kinds of plugin, one format

| | Web plugin | Native plugin |
|---|---|---|
| Written in | JavaScript, CSS, HTML | Python |
| Runs | In a sandbox: its own `<iframe sandbox="allow-scripts">`, without access to the app's page, files, bridge or network except through its permissions | Inside the app, with everything your user account can do |
| For | Nearly everything: commands, slash commands, blocks, input rules, importers, exporters, panels, smart views, settings, themes | What needs the system: new places to keep notes, sync with a service (iCloud), system integration |
| Comes from | The marketplace, a folder, a distribution package | Distribution packages and maintainer-verified marketplace entries; a local folder for developers |

A theme is a web plugin with only CSS. A web plugin talks to the app by message passing, and the app
checks every call against the plugin's permissions. Panels, dialogs and interactive blocks render in
sandboxed frames; static blocks return HTML or SVG, which the core sanitizes.

Why a sandbox, when Obsidian gives plugins full access: a marketplace makes it easy to install code
from strangers into the app that holds people's most private writing. Isolation also lets the core load
a plugin only when it is first used.

### 5.2 Manifest

```json
{
  "id": "org.example.kanban",
  "name": "Kanban Boards",
  "version": "1.2.0",
  "api": 1,
  "runtime": "web",
  "main": "main.js",
  "styles": ["style.css"],
  "author": "Jane Doe",
  "license": "MIT",
  "homepage": "https://codeberg.org/jane/kanban",
  "description": "Turn a checklist into a board.",
  "permissions": ["notes:read", "notes:write"],
  "contributes": {
    "commands": [{ "id": "toBoard", "title": "Convert Checklist to Board", "key": "Ctrl+Alt+K" }],
    "slash": [{ "command": "toBoard", "keywords": ["board", "kanban"] }],
    "blocks": [{ "type": "board", "title": "Board" }],
    "settings": [{ "key": "columns", "type": "string", "default": "To Do, Doing, Done" }]
  }
}
```

`contributes` is declarative: the app shows the menu entries, slash commands and settings without
running the plugin, and its code loads on first use. Startup stays fast however many plugins are
installed.

### 5.3 What a plugin can add (API 1)

| Extension point | Example |
|---|---|
| Commands and shortcuts | "Insert Today's Date", Ctrl+Alt+K |
| Slash commands | `/board`, `/callout` |
| Menu items and toolbar buttons | Share → "Send to Nextcloud" |
| Input rules (pattern → replacement) | `\pi ` becomes π, `->` becomes → |
| Block types (render, edit, to Markdown and HTML, fallback) | Diagrams, formulas, boards, callouts |
| Importers and exporters | Obsidian vault, Notion export, Evernote .enex |
| Panels beside the editor | Backlinks, outline, calendar |
| Smart views in the sidebar | "Due Today", "Untagged" |
| Settings (declarative, drawn by the app) | A plugin's own preferences |
| Events | Note opened, saved, created, deleted; app started |
| Notes API (with permission) | List, search, read, create, update; never locked notes |
| Storage | Its own key-value store and folder |
| Network (with permission, declared hosts only) | Fetch from `api.example.com` |
| Notifications and timers | Reminders, also in background mode |
| Themes | CSS variables |
| Native only: places, background services, own bridge methods | iCloud, a Markdown folder, Nextcloud Notes |

### 5.4 Permissions

`notes:read`, `notes:write`, `notes:create`, `network:<host>`, `clipboard`, `notifications`,
`files:pick` (only the files you pick in the system file chooser), and `full-access` for native
plugins. Menus, commands, blocks and themes need none. Permissions are shown before installing and on
the plugin's page; an update that wants more asks you again.

### 5.5 Where plugins live

- `/usr/share/<app>/plugins/<id>/`: from distribution packages
- `~/.local/share/<app>/plugins/<id>/`: from the marketplace or copied there by hand (a user copy
  replaces a system one with the same id)
- Any folder, in developer mode: "Load Plugin from Folder…", reloaded whenever a file changes

Settings → Plugins: the installed plugins (on and off, settings, permissions, remove), Browse (the
marketplace), Updates, and developer mode.

### 5.6 The marketplace

- **Index:** a public git repository; plugins are submitted by pull request. CI checks the manifest,
  the license, and that the release archive matches its hash. Maintainers review.
- **Hosting:** archives stay on the authors' release pages; the index pins each version to a SHA-256,
  so code can't change after review without a new review. No server to run: static files only.
- **A signed index:** signed with an offline Ed25519 key, whose public half ships with the app. HTTPS
  alone doesn't protect against a hacked repository or account.
- **Listing rules:** an open-source license and public source, no obfuscated code, no telemetry without
  opt-in.
- **Badges:** Verified (reviewed by the maintainers), Full Access (native).
- **Updates:** checked when you open the Plugins tab, or daily if you turn that on.
- **Revocation:** the index can mark a version as revoked; the app turns it off and says why.
- **Privacy:** the app contacts nothing until you open the marketplace, and downloads the whole index,
  so no search or browsing leaves the computer.

### 5.7 Making your own

- A plugin is a folder with `plugin.json` and `main.js`. No build step, no toolchain; TypeScript is
  optional.
- `docs/plugins/`: a guide, the API reference, permissions, publishing. `api.d.ts` gives
  autocompletion in any editor.
- A template repository, and example plugins in the tree (word count, Mermaid diagrams, an importer).
  The first-party plugins are examples too.
- `<app> --pack-plugin <folder>` builds the archive and prints the hash to submit.
- API versions: `api: 1`; the core supports the current and the previous version through a deprecation
  period. API 1 is marked preview until the first-party plugins have proved it.

## 6. What stays, what moves

| Feature | Today | Proposed |
|---|---|---|
| Folders, notes, list and gallery, search, tags, pins, Recently Deleted, version history | core | core |
| Editor: styles, lists, checklists, tables, photos, files, audio, links, sketches | core | core |
| Locked notes | core | core (its crypto has to be trusted) |
| Import and export of text, Markdown and HTML; PDF and print | core | core |
| Slash commands | core | the mechanism in core; plugins add commands |
| Note links, command palette | planned | core (new) |
| Math (KaTeX) | core, 604 KB bundled | Math plugin, with Debian's KaTeX |
| iCloud (iCloud on the web, import, sync) | core, ~2,650 lines | iCloud plugin (native, its own package) |
| Spelling dictionaries | bundled, 3.3 MB | the system's hunspell packages |
| macOS-like look | the only look | the Classic theme |

The core loses about a quarter of its code.

## 7. First-party plugins

- **iCloud** (native): the iCloud place, import and sync, as today. In its own package: when Apple
  changes something only the plugin needs an update, and an objection to it can't hold back the core.
- **Math** (web): formulas, `\symbols`, Ctrl+M, `/formula`.
- **Productivity** (web): templates, a daily note, due dates on checklist items with "Today" and
  "Upcoming" views across all notes, reminders, backlinks and outline panels, word count.
- **Importers** (web, one per source, pure file conversion): Obsidian vault (Markdown, attachments,
  `[[links]]`, tags, front matter), Notion export (Markdown and CSV; nested pages become folders),
  Evernote (.enex), Google Keep (Takeout), Joplin (.jex), Standard Notes, Simplenote.
- **Markdown Folder** (native, later): opens a folder of `.md` files in place, so an Obsidian vault and
  its sync (Syncthing, Nextcloud, git) keep working, with both apps side by side.

## 8. Switching from another app

The first start asks where you're coming from, then installs the right plugins and starts their
import:

| Coming from | Needs | Provided by |
|---|---|---|
| Apple Notes / iCloud | A familiar look, iCloud notes in the app | Classic theme, iCloud plugin |
| Obsidian | Plain Markdown files, `[[links]]` and backlinks, a command palette, community plugins | Markdown Folder or the Obsidian importer; links and palette in the core; Productivity; the marketplace |
| Notion | Slash commands, blocks, nested pages | Slash commands in the core, block plugins, subfolders and links, the Notion importer |
| Evernote, Google Keep, Joplin, Standard Notes, Simplenote | Their notes, tags and attachments | The importers |

Out of scope for the core: Notion's databases and real-time collaboration. Databases could become a
plugin later.

## 9. Plan

Each phase is a series of commits on this branch; at the end of each one the tests pass and the app
works.

1. **Foundations** (little visible change): the new name and the data migration; Apple's screenshots out
   of the tree; `secret_guard.py` to `tools/`; attachment links by name; schema migrations; `app.py`
   split; registries in the page, with the core re-registered through them; the iCloud flags
   generalized; the UI off `file://`, with a CSP; Meson.
2. **Plugin host:** manifest, loader, on and off, the Plugins tab; the web runtime (sandbox, messaging,
   permissions) and the native runtime; the command palette; developer mode, docs, `api.d.ts`,
   examples.
3. **Professional maintenance:** one check command, tests on every level, CI pipelines, release
   automation, and a codebase that AI agents work on consistently (section 12).
4. **Code health:** research first, then a cleanup of everything that is careless, tangled or typical of
   AI-written code, with rules and checks so it doesn't come back (section 13).
5. **First-party plugins:** Math and iCloud moved out; Productivity and the importers; the "Coming
   from" screen.
6. **Marketplace:** the index repository, signing, CI; install, update, remove, revoke; the GSettings
   policy.
7. **Release:** translations; accessibility; locked notes v2; `debian/`, AppStream add-ons,
   autopkgtest, a release tarball; the ITP; Flathub. (The native look came earlier, after phase 2.)
   Before the first release, everything that only existed to move the one user of "Notes for Debian"
   over is removed (the list is in ROADMAP.md, "Remove before the first release").
8. **Later:** GTK 4 / WebKitGTK 6.0, Markdown Folder, a GNOME search provider, FTS5 and the virtual
   note list.

## 10. Decisions

1. **The name**, and the App ID domain (`io.github.claeslander.<Name>` or a domain of your own).
2. **Default look:** follow the system with the current look as a theme (recommended), or keep the
   current look as the default.
3. **Plugin model:** sandboxed web plugins plus trusted native ones (recommended), or full access for
   every plugin, as in Obsidian (simpler, riskier).
4. **Marketplace listing:** open source only (recommended, fits Debian), or any license.
5. **Where the index lives:** GitHub, where the project is now (recommended), Codeberg, or Debian's
   Salsa.
6. **Flathub** in parallel (recommended).
7. **Sketches:** stay in the core (recommended), or become a plugin.
8. **Git history:** leave Apple's screenshots in the history (recommended: rewriting it breaks every
   clone), or rewrite it.
9. **AI disclosure:** say in CONTRIBUTING.md and in pull request descriptions that AI tools are used,
   never in commit messages (recommended: matches Debian's 2026 resolution and the project's no-attribution
   rule), or not at all.
10. **Commit messages:** keep today's descriptive sentences, or switch to Conventional Commits so the
    changelog, NEWS and AppStream release notes are generated (recommended once others contribute).

## 11. Risks

- **Size:** this is months of work. The phases keep the app usable throughout, and phase 1 is worth
  doing whatever happens after it.
- **Debian needs a sponsor:** a Debian Developer has to review and upload, and the package needs a
  maintainer who answers bug reports. It takes persistence.
- **API commitment:** once others build on API 1, it has to keep working. Starting small and marking it
  preview limits that.
- **iCloud** can break whenever Apple changes its web service; the plugin keeps that away from the
  core.
- **Marketplace moderation** is ongoing work: reviews, updates, takedowns.
- **WebKitGTK for GTK 3** lives only as long as WebKitGTK keeps its GTK 3 API; the GTK 4 port is the
  way out.

## 12. Phase 3: professional maintenance

The goal: anyone (a new contributor, a Debian maintainer, an AI agent) can change the code and know
within minutes whether they broke something, and every agent works the same way on it. Rules that must
hold are enforced by tools, not only written down: instruction files are advisory, hooks and CI are
not.

### 12.1 One check command

`tools/check` runs everything, in the order of what fails fastest: the secret guard, formatting and
lint, unit tests, page tests, UI tests, packaging validation. The same command runs in the git hooks,
in CI and for agents, with a quick mode (`--fast`, under a minute) for every change and a full mode
before a pull request. Its output is short and machine-readable on failure (file, line, what to do).

- **Python:** Ruff for lint and formatting, configured in `pyproject.toml`; type hints checked with
  Pyright (or Astral's `ty` once it is mature), starting with the plugin API and the store.
- **JavaScript:** ESLint (packaged in Debian) with a flat config; `// @ts-check` and JSDoc types,
  checked against the same `api.d.ts` that plugin authors use.
- **Text:** a check for the project's writing rules in code, docs and UI strings (no em dashes, the
  UI's tone), and for untranslated UI strings once translations exist.

### 12.2 Tests on every level

| Level | What | How |
|---|---|---|
| Unit, Python | Store, crypto, migrations, importers, manifest validation, permissions | unittest, run with pytest; coverage.py with a floor that only goes up |
| Unit, page | `convert.js`, sanitizer, Markdown, registries | In the real engine: a test page that the app runs headless (`cahier --run-page-tests`); `node:test` for pure logic |
| Data safety | Every schema migration, on fixture databases from every released version; nothing is ever lost | Synthetic fixtures in `tests/fixtures/`, never real notes |
| Plugin contract | Every API call, permission and sandbox boundary, from a test plugin; the example plugins load and work | A headless app run with `tests/plugins/` |
| End to end | Scripted scenarios: create, type, format, lock, unlock, export, import, install a plugin | The existing snapshot mode grown into a scenario runner under Xvfb (or headless Mutter, as PyGObject recommends) |
| Visual | Main screens in light and dark, compared with approved images within a tolerance | Golden PNGs in `tests/golden/`; a changed image fails until it is approved in review |
| Robustness | The Apple Notes decoder, Markdown and HTML import, the sanitizer, manifests | Property-based tests with Hypothesis (in Debian) |
| Accessibility | Every control has a role and a name; keyboard reaches everything | The AT-SPI tree checked in the end-to-end run |

### 12.3 CI pipelines

On GitHub (where the project is), with Salsa CI added for the Debian packaging once it is in Debian.

- **Every pull request:** `tools/check` in containers of Debian stable, Debian testing and the current
  Ubuntu LTS, with each distribution's own packages, so CI tests what users get. UI tests under
  `xvfb-run` with one automatic retry (Xvfb is known to fail to start now and then). Building the
  package and running lintian. CodeQL for Python and JavaScript.
- **Nightly:** the full visual and end-to-end suite, and the package with piuparts, autopkgtest and
  reprotest (what Salsa CI runs for Debian).
- **Releases**, from a signed tag: tarball, signature, SLSA provenance, GitHub release, draft AppStream
  release notes and a Flathub update.
- **Repository security:** `main` only changes through pull requests with green CI; actions pinned by
  commit hash; tokens with the least rights; Dependabot for the actions; the OpenSSF Scorecard workflow
  and the OpenSSF Best Practices badge as an outside measure.

### 12.4 Process

- `CONTRIBUTING.md`, `SECURITY.md` (private reporting), a code of conduct, issue and pull request
  templates, and `CODEOWNERS`, so changes to the plugin API, crypto and migrations need the
  maintainer's review.
- Semantic versions for the app and the plugin API, with a written deprecation policy.
- Decision records in `docs/decisions/` (one short file per decision: context, choice, why), starting
  with the ones in this proposal. They tell people and agents why the code is the way it is, so
  settled questions don't get reopened.
- A release checklist that `tools/release` runs rather than a person remembering it.

### 12.5 Consistent AI work

- **`AGENTS.md`** at the root: the open standard (now under the Linux Foundation) that most coding
  agents read. What the project is, the check command, a map of the code, the invariants (never change
  the locked-note markers; never lose a note; plugins never touch internals; no em dashes; no AI
  attribution in commits) and how to verify a change visually. `CLAUDE.md` only points to it, so every
  tool gets the same instructions. Short `AGENTS.md` files in `src/cahier/web/`, `plugins/` and
  `debian/` hold the rules for that part, close to the code.
- **Shared agent setup in the repository** (`.claude/settings.json`, not only local files): the check
  command allowed without prompts; after each edit, the formatter on the changed file; the secret guard
  as a hook in the repository, so every contributor's agent gets it, not only this computer.
- **Skills for repeated jobs**, each pointing to a procedure in `docs/` so they work for people and for
  any agent: run and screenshot the app, add a migration, add a plugin API call, write a plugin, make a
  release, review a change.
- **Code shaped for agents and people alike:** modules of a few hundred lines with one job, typed
  interfaces, comments that say why, deterministic tests, a fast suite and errors that say what to do.
- **Review:** every change, whoever or whatever wrote it, goes through a pull request, CI and a human
  review; an automated review is an extra, not a replacement. Debian's 2026 resolution on LLM use
  allows AI-assisted work, keeps the contributor accountable for reviewing and testing it, and
  encourages disclosure; `CONTRIBUTING.md` says the same (decision 9).
- **Issues agents can pick up:** templates that ask for steps to reproduce and expected behaviour, and
  labels for scope, so a well-written issue is enough for an agent to start on.

### 12.6 Sources

- [AGENTS.md as an open standard](https://infoq.com/news/2025/08/agents-md/)
- [Debian GR 2026/002, LLM usage in Debian](https://www.debian.org/vote/2026/vote_002) and
  [coverage of the outcome](https://helpnetsecurity.com/2026/08/31/debian-linux-llm-policy)
- [PyGObject: testing and CI](https://pygobject.gnome.org/guide/testing.html)
- [WebKit bug on Xvfb failing to start](https://bugs.webkit.org/show_bug.cgi?id=229758)
- [Salsa CI](https://wiki.debian.org/SalsaCI)
- [OpenSSF Scorecard](https://github.com/ossf/scorecard)
- [Ruff and type checking setup](https://docs.docker.com/guides/python/lint-format-typing/)

## 13. Phase 4: code health

The code was written fast, much of it with AI help, and it shows in places: fallbacks that hide errors
instead of reporting them, code that does one thing in several ways, functions that grew to hundreds of
lines. This phase finds and removes that, and makes sure it doesn't come back. It comes after phase 3
on purpose: with tests, linters and CI in place, a cleanup can't quietly break things.

### 13.1 It starts with research

Before touching code: an in-depth study of the mistakes typically made when code is "vibe-coded"
(written by prompting an AI and accepting what works) and of proper maintenance techniques, from
research papers, engineering write-ups and the experience of maintainers who review AI-written
contributions. The result is a written checklist in `docs/decisions/` with, for each kind of mistake:
how to recognise it, why it hurts, how to fix it, and how to catch it automatically (a lint rule, a
test, a hook or a review question).

### 13.2 Known starting points

Things already seen in this codebase, to be checked against the research, not a full list:

- **Fallbacks instead of errors:** `except Exception` that prints and carries on, `.catch(() => {})`,
  `x or default` that turns a bug into a silently wrong value, `getattr(self, "_flag", False)` for state
  that should simply be initialised.
- **Compatibility left in after it served its purpose:** `NOTES_*` environment variables, the `icloud`
  flag kept next to `source`/`readOnly`, `renderTrafficLights` kept as an alias.
- **Size and tangle:** `app.js` (over 1,800 lines) and `editor.js` (over 2,300) hold many unrelated
  jobs; timing by `setTimeout` where an event or a promise would say what is awaited.
- **The same thing done twice:** several hand-written HTML escapers and file-name sanitisers; menus and
  dialogs built with long template strings in different styles.
- **Code from this branch too:** the plugin system and the redesign were written quickly in one
  session and get the same scrutiny as older code.

### 13.3 How

- One area at a time, each a separate pull request with its tests passing before and after; behaviour
  stays the same unless a change is the point.
- Every finding that a tool can catch becomes a rule in `tools/check` (phase 3), every one it can't
  becomes a line in the review checklist and in `AGENTS.md`.
- The result is measured: lines and functions per module, duplicated code, broad exception handlers
  and silent catches, before and after.
