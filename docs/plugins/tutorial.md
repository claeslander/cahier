# Tutorial: a progress bar plugin

In about fifteen minutes you build a plugin that adds a progress bar to notes: type `/progress`, enter
`3/10`, and the note shows a bar that is 30% full. Double-click it to change it. Along the way you use a
command, a slash command, a block type, a setting and a stylesheet, and you learn how to debug, test and
share a plugin.

## 1. The folder and plugin.json

Make a folder anywhere, for example `~/plugins/progress`, with a `plugin.json`:

```json
{
  "id": "io.github.yourname.progress",
  "name": "Progress Bars",
  "version": "1.0.0",
  "api": 1,
  "runtime": "web",
  "main": "main.js",
  "styles": ["style.css"],
  "description": "A progress bar in a note: type /progress.",
  "author": "Your Name",
  "license": "MIT",
  "permissions": ["notes:write"],
  "contributes": {
    "commands": [{ "id": "insert", "title": "Insert Progress Bar", "icon": "list" }],
    "slash": [{ "command": "insert", "keywords": ["progress", "bar", "done"] }],
    "blocks": [{ "type": "bar", "title": "Progress Bar" }],
    "settings": [
      { "key": "colour", "title": "Colour", "type": "choice", "choices": ["Blue", "Green", "Orange"], "default": "Blue" }
    ]
  }
}
```

- The **id** is yours for good: use a domain or account you control.
- **permissions**: inserting into the open note needs `notes:write`. Ask for nothing more than you use.
- **contributes** tells the app what to show before your code even runs.

## 2. The code

`main.js`:

```js
// "3/10" or "30%" -> a number between 0 and 1, or null when it isn't one of those.
function fraction(src) {
  const parts = src.trim().match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (parts && Number(parts[2]) > 0) return Math.min(1, Number(parts[1]) / Number(parts[2]));
  const percent = src.trim().match(/^(\d+(?:\.\d+)?)\s*%$/);
  if (percent) return Math.min(1, Number(percent[1]) / 100);
  return null;
}

const COLOURS = { Blue: '#3584e4', Green: '#3a944a', Orange: '#ed5b00' };

// The command: ask for the value, then insert a block. Its data is the value; its fallback (what shows
// without this plugin, and what search and export see) is the value too.
cahier.commands.register('insert', async () => {
  const value = await cahier.ui.prompt('Progress', '3/10', { okLabel: 'Insert', message: 'For example 3/10 or 30%' });
  if (value === null) return;
  if (fraction(value) === null) {
    await cahier.ui.toast('Write it as 3/10 or 30%');
    return;
  }
  await cahier.editor.insertBlock('bar', value, `Progress: ${value}`);
});

// The block type: draw it from its data, and edit it on a double-click.
cahier.blocks.register('bar', {
  async render(src) {
    const f = fraction(src);
    if (f === null) return { text: `Progress: ${src} (not understood)` };
    const colour = COLOURS[await cahier.settings.get('colour')] || COLOURS.Blue;
    const width = Math.round(f * 300);
    // SVG is shown as a picture: it can't run anything, so drawing it this way is always safe.
    return {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="24" font-family="sans-serif" font-size="13">
        <rect x="0" y="6" width="300" height="12" rx="6" fill="#8884"/>
        <rect x="0" y="6" width="${width}" height="12" rx="6" fill="${colour}"/>
        <text x="310" y="17" fill="#888">${Math.round(f * 100)}%</text>
      </svg>`,
    };
  },
  edit(src) {
    return cahier.ui.prompt('Progress', src, { okLabel: 'Save', message: 'For example 3/10 or 30%' });
  },
});
```

`style.css` (the stylesheet styles the block's frame in the note, by its plugin id):

```css
.nt-block[data-plugin="io.github.yourname.progress"] { background: none; padding: 4px 0; }
```

## 3. Try it

1. Settings → Plugins → **Load Plugin from Folder…**, and pick `~/plugins/progress`. It starts on.
2. In a note, type `/progress` and press Enter, or run "Insert Progress Bar" from the command palette
   (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>).
3. Double-click the bar to change it. Change the colour in Settings → Progress Bars.
4. Turn the plugin off: the bar becomes the text "Progress: 3/10". Turn it on again: the bar is back.

After every change to your files: Settings → Plugins → **Reload**.

## 4. When something goes wrong

- **The plugin shows an error in Settings → Plugins.** That is `plugin.json`: the message says which
  field and why.
- **A command does nothing.** Start Cahier from a terminal with `CAHIER_DEBUG=1 cahier`: your plugin's
  `console.log` and errors appear there, and the page's context menu gets *Inspect Element*, where the
  plugin's frame and its console can be inspected.
- **"Permission needed: notes:read".** Add that permission to `plugin.json` and reload; people see the
  new permission before they turn your plugin on.
- **"The plugin did not start".** `main.js` failed before it finished; the terminal (with
  `CAHIER_DEBUG=1`) shows the error.
- **Nothing to see in a note without the plugin.** Every block needs a fallback that reads well on its
  own: it is what other people see when they don't have your plugin.

## 5. Test it

Keep the logic that doesn't need the app (like `fraction`) in plain functions, and test them with any
JavaScript test tool, for example Node's built-in one:

```js
// fraction.test.mjs, run with: node --test
import { test } from 'node:test';
import assert from 'node:assert';
// (copy fraction() here, or put it in a module your main.js and the test both load)
test('3/10 is 0.3', () => assert.equal(fraction('3/10'), 0.3));
```

The app's own page tests (`tests/page` in its repository) show how plugins are tested inside the real
app, if you want to go further.

## 6. Share it

```sh
cahier --pack-plugin ~/plugins/progress
```

This checks the plugin and writes `io.github.yourname.progress-1.0.0.zip`, and prints its SHA-256.
Others install the zip with Settings → Plugins → **Install from File…**; it starts off, so they see what
it may do before turning it on. When the marketplace opens, the same zip is what you submit, with a
link to its public source.

## Next

- Every call, with its permission: [api.md](api.md).
- Why plugins work this way: [how-it-works.md](how-it-works.md).
- Autocompletion in your editor: add `/// <reference path="api.d.ts" />` at the top of `main.js`, with
  [api.d.ts](api.d.ts) next to it.
