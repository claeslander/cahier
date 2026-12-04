# Roadmap

What is planned for Cahier, and what has to happen before its first release. What has been done is in
[NEWS.md](../NEWS.md) and the git history; how to work on the code is in [DEVELOPING.md](DEVELOPING.md).

## Where it stands

- A small core (notes, folders, tags, the editor, locked notes, search, version history) with
  extension points (`registry.js`) that the core uses itself.
- Plugins: sandboxed web plugins and trusted native ones, with permissions, settings and a command
  palette. Shipped with Cahier, all off until turned on: iCloud Notes, Math, Linked Notes, Productivity
  (beta) and importers for Obsidian, Notion, Evernote and Google Keep.
- A look that follows the desktop (the System style), with the original look as the Classic style.
- `tools/check`, page tests in the real app, CI on Debian stable, Debian testing and Ubuntu, and a
  release workflow that publishes the `.deb` and Cahier's APT repository.

## Before the first release

**Release work**

- Translations: gettext in Python, `N._()` in the page with catalogs built from `.po` files, plurals,
  translatable slash-command keywords, right-to-left layout; translations on Weblate.
- Accessibility: ARIA roles throughout (folder tree, note list, editor, menus, dialogs), visible focus,
  contrast in both themes, tested with Orca.
- Locked notes v2: AES-256-GCM from `python3-cryptography`; v1 notes keep opening and are re-encrypted on
  unlock. The locked-note markers in `crypto.py` (`DNLOCK1`, `debian-notes-password-check`) are stored
  data and stay.
- Privacy: remote images off by default (the page's security policy allows `https:` images today, for
  photos pasted from the web).
- Debian packaging: a `debian/` source package (the core and the first-party plugins as separate binary
  packages), DEP-5 copyright, watch file, autopkgtest, lintian clean; KaTeX from `libjs-katex` and
  dictionaries from `hunspell-*` instead of bundled copies. Then the way into the archive: an ITP bug, a
  sponsor, unstable, testing; Ubuntu follows automatically.
- AppStream: complete metainfo, screenshots at stable addresses, and an add-on component per
  first-party plugin, so software centres list them.
- A GSettings policy for distributions and administrators: plugins allowed or not, user-installed and
  full-access plugins allowed or not, the marketplace on or off and its address.
- Flathub, alongside the Debian route.
- User help inside the app (shortcuts and features), next to the README.

**Removed before the first release.** The app had one user before its rename, who has been moved over.
None of this ships:

- `tools/migrate-from-debian-notes.py`; in `paths.py` `migrate_legacy_data` and `LEGACY_SLUG`; their tests
  (`LegacyDataTest`).
- The `file://` link handling for notes of before 0.2: `attachments.rewrite_legacy_uris`,
  `LEGACY_FILE_URI`, the `file://` branch of `attachments.file_path`, the calls in `api/notes.py`
  (`getNote`) and `api/locking.py` (`removeLock`), and their tests.
- Store migration 2 (`_migrate_attachment_links`): nothing has been released, so the migrations fold into
  one fresh baseline (`MIGRATIONS` starts again at 1, with `plugin_data` in the schema), once the existing
  installation is at the newest version. The 0.1 upgrade test goes with it.
- `NOTES_*` environment variables (only `CAHIER_*` stays).
- The secret guard's fallback to `~/.config/debian-notes/secret-guard.json` (move that file to
  `~/.config/cahier/` first).
- `_keep_icloud_on` in `window.py`, which switches the iCloud plugin on once for the installation that
  used iCloud before it became a plugin, and the old `icloudEnabled`/`localEnabled` settings it reads.
- Release notes and AppStream text that mention the old name.
- The **Classic** style: its entry in the Style menu and the code and tokens only it uses (traffic
  lights, the Classic token blocks in `notes.css`, the see-through sidebar and its setting, drawn icons
  the icon theme covers).

## The marketplace

- **Index:** a public git repository; plugins are submitted by pull request. CI checks the manifest, the
  licence, and that the release archive matches its hash; maintainers review.
- **Hosting:** archives stay on the authors' release pages; the index pins each version to a SHA-256, so
  code can't change after review without a new review. Static files only, no server.
- **Signed index:** an offline Ed25519 key, whose public half ships with the app.
- **Listing rules:** an open-source licence and public source, no obfuscated code, no telemetry without
  opt-in. Badges: Verified (reviewed), Full Access (native).
- **In the app:** Settings → Plugins gets Browse and Updates. Updates are checked when the tab opens, or
  daily if turned on. A revoked version is turned off, with the reason. Nothing is contacted until the
  marketplace is opened, and the whole index is downloaded, so no search leaves the computer.

## Plugins

- Linked Notes and Productivity: reminders for dated to-dos, a board view of a folder, databases (notes
  with properties in a table), embeds (`![[note]]`), link text kept current when a note is renamed.
  Productivity leaves beta once these settle.
- The page interfaces that first-party plugins use (`docs/plugins/api.md`, "Page code") offered to web
  plugins as well, each with a permission.
- The plugin API is version 1: once others build on it, it has to keep working.

## Code

- `app.js` (about 1,650 lines) and `editor.js` (about 2,200) into modules by job: the settings sheet,
  locking, export and import, the core commands; lists, tables, attachments and slash commands behind the
  editor's existing interface.
- `window.py __init__` (over 100 lines) into steps.
- Mutation testing (`mutmut`) on `store.py`, `crypto.py`, `attachments.py` and the plugin manifest, to
  find tests that can't fail.
- Pixel comparison of screenshots, once the look is final, with approved images per distribution (fonts
  and rendering differ between them).
- A GTK 4 port: WebKitGTK for GTK 3 lasts only as long as its GTK 3 API does. The plugin API hands out no
  GTK objects, so plugins won't notice.

## Known issues

- The old app-grid launcher `org.debiannotes.Notes.desktop` of a development installation points at
  `bin/debian-notes`, which exists only on `main`.
- iCloud can break whenever Apple changes iCloud.com; the plugin keeps that away from the core.

## For the maintainer

Repository settings that can't be done from the code:

- Protect `main`: changes only through pull requests, with the CI checks and a `CODEOWNERS` review
  required.
- Turn on private vulnerability reporting (Settings → Code security), which `SECURITY.md` points to.
- A signing key for release tags (`git config user.signingkey`), used by `tools/release`.
- The APT repository, once: `tools/apt-signing-key` (stores the repository's signing key as the secret
  `APT_SIGNING_KEY`, with a backup for you to keep safe), and GitHub Pages set to deploy from GitHub
  Actions. Every release after that publishes the repository (`.github/workflows/release.yml`).
