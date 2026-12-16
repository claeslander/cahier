# News

## 0.3.4 (2026-12-16)

- Tab in the last cell of a table adds a row and goes to its first cell, instead of its last.

## 0.3.3 (2026-12-15)

- Starting hidden in the background (as at login) no longer moves the last opened note to Recently Deleted.
  A note that disappeared this way is still there: open Recently Deleted and recover it within 30 days.

## 0.3.2 (2026-12-15)

- `->` and `<-` become an arrow (→ and ←) as you type; Backspace or Ctrl+Z right after brings back what
  you typed. Monostyled text is left alone.

## 0.3.1 (2026-12-10)

- Cahier's home on GitHub is now github.com/claeslander/cahier: the installer, the package and the
  app's links point there (the old address keeps redirecting).

## 0.3.0 (2026-12-10)

- An arrow beside a heading folds the lines under it, up to the next heading of the same or a higher
  level, as in Notion. A folded heading stays folded the next time the note opens.
- The slash menu opens again: "/" at the start of a line or before a word, such as "/title", changes
  that line.
- No more question about another notes app on the first start: importing is in the ⋯ menu
  (Import from Another App).

## 0.2.1 (2026-12-08)

- Three dashes alone on a line become a divider; Backspace or Ctrl+Z right after brings the dashes back.
- Choosing a spelling suggestion in a locked note works, and no longer blurs the note.

## 0.2.0 (2026-12-06)

- The app is now called Cahier.
- Plugins: web plugins in a sandbox, native plugins with full access, Settings → Plugins, a command
  palette (Ctrl+Shift+P), and documentation for writing your own.
- A new look that follows the desktop: its window buttons, font, accent colour and icon theme.
- Every dialog can be moved; Tab and Shift+Tab in lists work reliably.
- Plugins that come with Cahier, off until turned on: iCloud Notes, Math, Linked Notes (links between
  notes that follow a renamed note, backlinks and a graph), Productivity (beta: toggles, callouts, dates, a Tasks view, templates,
  today's note), and importers for Obsidian, Notion, Evernote and Google Keep.
- On a first start, Cahier asks which notes app you're coming from and brings your notes along.
- Install or update in one line, from the `.deb` on each release, with apt bringing the dependencies.
- Checklist boxes are rounded squares; a click beside a note's text keeps the cursor in the note.

## 0.1.0 (2026-10-10)

- First version, as Notes for Debian.
