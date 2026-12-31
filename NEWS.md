# News

## 0.3.8 (unreleased)

- Pasting is steadier: lists from Google Docs keep their items, several lines pasted in a quote or a toggle stay in
  it, and pasted text no longer changes the look of the text around it.
- Shift+Enter, and Enter in a table cell, make a line break that stays one when you copy the text. A line break at the
  start of monostyled text is no longer lost when the note is opened again.
- Bold leaves a heading as it is, instead of making it lighter than other headings; also in exported notes.
- What is open on top of a locked note (a formula, a link, a sketch) is blurred with it when you leave the window.
- Enter right after typing a slash command runs that command, not the one that was first in the menu before it.
- Markdown export and import keep nested lists nested, and the lines of a quote or toggle on lines of their own. Text
  that looks like Markdown (---, *word*, 1.) comes back as the text it was, and so do bold and italic that touch.
- Emptying or deleting the title of a locked note no longer makes its next line the title in the list.
- List items pasted in a list become items of that list, instead of a list below it.
- Deleting all the text in a table, or a selection over several cells, empties the cells and keeps the table.
- Deleting a ticked checklist item no longer ticks the item below it. Deleting the last of
  an item's text takes the item along, a new item left without text goes when you leave it, and an empty one can't be
  ticked.
- The folders can be hidden, with the button above the list, Ctrl+Alt+S or the ⋯ menu. The list then names the folder
  it shows, and the switch between iCloud and Local moves above it.
- Ctrl+Alt+E folds all headings of a note, and opens them again.

## 0.3.7 (2026-12-25)

- Productivity has smart tables (/smart): each column has a type, chosen from the icon before its name. Boxes to
  tick, a status shown as a coloured label, dates, numbers and progress bars, with totals under the table; a
  column can also sort the table. "Make Table Smart" in the command palette does it to a table you already have.
- The habit tracker looks calmer and shows more: the day's progress as a percentage and a bar, a Notes column
  for a few words about the day, and under each habit how often you did it and its streak. A column you call
  Notes is for text in any tracker. The Habit Tracker template also has to-dos and notes.
- A table with more columns than fit scrolls sideways by itself; the rest of the note stays in place.
- Editing lines is steadier. A heading or list item stays when you empty it or type a slash command in it, with
  the caret where you were typing, also after a space, in a table cell and at the bottom of the window. Styles,
  quotes and lists work on a selection of several lines, and keep it selected. Joining lines with Backspace or
  Delete gives them one look, and at a table the caret goes into it instead of disappearing.
- Two headings of the same level look the same, also when one has bold text in it.
- Typing €, – or a curly quote below a picture no longer makes the note go blank (a fault in WebKitGTK 2.54).
- Lists work in table cells.

## 0.3.6 (2026-12-21)

- Productivity has a habit tracker (/habits, or the Habit Tracker template): a day on each row, a habit in each
  column. A click ticks a box, Shift+click marks a rest day; each habit shows how often you did it and its
  streak, today stands out, and "+" adds the next day (or the days up to today) or a habit.
- New Note from Template no longer adds notes or a Templates folder of its own. The built-in templates live in
  the app (Meeting and Project are gone); notes you save as a template are listed first.
- Locked notes have a version history too, encrypted like the note. Locking a note encrypts its history
  instead of deleting it; removing the lock makes it readable again. It only opens while your locked notes
  are open, and blurs when you leave the window.
- A table moves to another line by dragging the grip at the start of its toolbar, the same way a photo moves:
  a bar shows where it lands, Escape cancels, Undo puts it back.

## 0.3.5 (2026-12-20)

- Cahier tells you when there is a new version: a line at the bottom of the sidebar opens what is new and the
  download page. It asks GitHub once a day, without sending anything about you or your notes; Settings →
  General turns it off.
- Settings → Plugins shows the importers as one group that folds open, instead of four separate plugins.
- A locked note stays readable while something you opened from it is on top (a formula, /link, /due, a sketch,
  a dialog, choosing a photo), and the caret is back in it afterwards.
- "/body" (or another style) on an empty heading makes a plain line: what you type there is no longer bold
  and large.
- "/link" (or Ctrl+Alt+K) links to another note, with or without the Linked Notes plugin, and "/due" gives a
  to-do a date with Productivity. They replace "[[" and "@", which are only text now; [[links]] from Obsidian
  or Markdown can still be turned into links from the command palette.
- Productivity's items (Today's Note, New Note from Template, Tasks) are in the ⋯ menu again.
- Dragging a photo moves it to another line, with a bar that shows where it lands; Escape cancels. A locked
  note no longer blurs while you drag something in it.
- A photo or file pasted from an ordinary note into a locked one is encrypted as the note is saved. Before,
  it was only encrypted the next time locked notes were opened.
- Slash commands are on from the start (Settings → Editor turns them off). A plugin's commands are only there
  while the plugin is on.
- Undo and Redo (Ctrl+Z, Ctrl+Shift+Z) work in a locked note after you come back from another window,
  instead of saying there is nothing to undo or redo.
- Shorter descriptions of the plugins in Settings.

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
