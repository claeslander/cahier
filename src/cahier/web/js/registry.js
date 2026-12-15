// The extension points of the app. The core registers its own commands, shortcuts, menu items, slash
// commands, settings tabs and places here, and plugins add theirs through the same calls (plugins.js),
// so whatever the core can do with them, a plugin can too.
//
//   N.commands   id -> { title, icon, run(ctx), when(ctx), key, source }
//   N.keymap     keyboard shortcuts, taken from the commands' `key`
//   N.menus      named menus ('more', 'share', 'media', 'note', 'selection', 'folder') with a slot for
//                contributed items
//   N.slash      the slash command menu
//   N.settingsTabs   extra tabs in Settings
//   N.places     the places at the top left (iCloud, Local, ...)
//   N.events     noteOpened {id}, noteSaved {id, title, previousTitle}, appReady: for trusted page code (web plugins get them
//                through cahier.on)
(function (N) {
  // ------------------------------------------------------------- commands

  const commands = new Map();

  N.commands = {
    // { id, title, icon?, run(ctx), when?(ctx), key?: 'Ctrl+Shift+L' | [..], source?: 'core' | plugin id,
    //   palette?: false to keep it out of the command palette, describe?: true for a shortcut that is
    //   only listed (the editor handles it itself) }
    register(cmd) {
      if (!cmd || !cmd.id) throw new Error('A command needs an id');
      if (commands.has(cmd.id)) throw new Error(`Command ${cmd.id} already exists`);
      const c = Object.assign({ source: 'core', palette: true }, cmd);
      c.keys = [].concat(c.key || []).map(normalizeCombo);
      commands.set(c.id, c);
      return () => commands.delete(c.id);
    },
    unregisterSource(source) {
      for (const [id, c] of commands) if (c.source === source) commands.delete(id);
    },
    get: (id) => commands.get(id),
    all: () => Array.from(commands.values()),
    async run(id, ctx = {}) {
      const c = commands.get(id);
      if (!c || !c.run) return false;
      if (c.when && !c.when(ctx)) return false;
      await c.run(ctx);
      return true;
    },
  };

  // ---------------------------------------------------------- shortcuts

  // 'ctrl+shift+l' -> 'Ctrl+Shift+L'. Modifiers in a fixed order; the key in upper case.
  function normalizeCombo(combo) {
    const parts = String(combo).split('+');
    let key = parts.pop();
    if (key === '' && parts.length && parts[parts.length - 1] === '') { parts.pop(); key = '+'; }  // 'Ctrl++'
    const mods = new Set(parts.map((p) => p.trim().toLowerCase()));
    const out = [];
    if (mods.has('ctrl') || mods.has('mod')) out.push('Ctrl');
    if (mods.has('alt')) out.push('Alt');
    if (mods.has('shift')) out.push('Shift');
    out.push(key.length === 1 ? key.toUpperCase() : key);
    return out.join('+');
  }

  // Keys that differ between layouts are read from their position (e.code): digits, brackets, quote.
  const CODE_KEYS = { BracketRight: ']', BracketLeft: '[', Quote: "'" };

  function combosOf(e) {
    const mods = [];
    if (N.isMod(e)) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    const keys = new Set();
    const digit = /^Digit(\d)$/.exec(e.code || '');
    if (digit) keys.add(digit[1]);
    if (CODE_KEYS[e.code]) keys.add(CODE_KEYS[e.code]);
    if (e.key) keys.add(e.key.length === 1 ? e.key.toUpperCase() : e.key);
    return Array.from(keys).map((k) => mods.concat(k).join('+'));
  }

  N.keymap = {
    normalize: normalizeCombo,
    // The command a key press runs, if any (only ones whose `when` holds).
    match(e, ctx) {
      if (!N.isMod(e) && !e.altKey) return null;  // shortcuts all use Ctrl or Alt: typing stays typing
      const combos = combosOf(e);
      for (const c of commands.values()) {
        if (c.describe || !c.run || !c.keys.length) continue;
        if (!c.keys.some((k) => combos.includes(k))) continue;
        if (c.when && !c.when(ctx)) continue;
        return c;
      }
      return null;
    },
    // Rows for the Keyboard Shortcuts sheet: [title, keys] in registration order. shortcutTitle: null
    // leaves a command out (its key is listed together with another one's).
    rows: () => N.commands.all()
      .filter((c) => (c.keys.length || c.keyLabel) && c.shortcutTitle !== null && (c.shortcutTitle || c.title))
      .map((c) => [c.shortcutTitle || c.title, c.keyLabel || c.keys.join(' or ')]),
  };

  // --------------------------------------------------------------- menus

  const contributions = new Map();  // menu id -> [{ items(ctx) | items[], source }]

  N.menus = {
    SLOT: '@contributions',  // where contributed items go in a menu; at the end if it has none
    contribute(menuId, items, source = 'core') {
      const list = contributions.get(menuId) || [];
      const entry = { items, source };
      list.push(entry);
      contributions.set(menuId, list);
      return () => list.splice(list.indexOf(entry), 1);
    },
    unregisterSource(source) {
      for (const list of contributions.values()) {
        for (let i = list.length - 1; i >= 0; i--) if (list[i].source === source) list.splice(i, 1);
      }
    },
    // The menu's own items with the contributed ones put in its slot, separated from the rest.
    build(menuId, base, ctx = {}) {
      const extra = [];
      for (const c of contributions.get(menuId) || []) {
        try {
          const items = typeof c.items === 'function' ? c.items(ctx) : c.items;
          if (items && items.length) extra.push(...items);
        } catch (err) {
          N.send('log', `menu ${menuId}: items of ${c.source} failed`, String(err));
        }
      }
      const at = base.indexOf(N.menus.SLOT);
      const items = base.filter((i) => i !== N.menus.SLOT);
      if (!extra.length) return tidy(items);
      if (at < 0) return tidy([...items, '-', ...extra]);
      return tidy([...items.slice(0, at), '-', ...extra, '-', ...items.slice(at)]);
    },
  };

  // No separator first, last or twice in a row.
  function tidy(items) {
    const out = [];
    for (const i of items) {
      if (i === '-' && (!out.length || out[out.length - 1] === '-')) continue;
      out.push(i);
    }
    while (out[out.length - 1] === '-') out.pop();
    return out;
  }

  // -------------------------------------------------------- slash commands

  const slash = [];

  N.slash = {
    // { id, label, icon, keys: 'search words', run() | inline, anywhere?, math?, source? }
    register(cmd) {
      if (slash.some((c) => c.id === cmd.id)) throw new Error(`Slash command ${cmd.id} already exists`);
      const entry = Object.assign({ source: 'core' }, cmd);
      slash.push(entry);
      return () => { const i = slash.indexOf(entry); if (i >= 0) slash.splice(i, 1); };
    },
    unregisterSource(source) {
      for (let i = slash.length - 1; i >= 0; i--) if (slash[i].source === source) slash.splice(i, 1);
    },
    all: () => slash.slice(),
  };

  // ------------------------------------------------------- settings tabs

  const tabs = [];

  N.settingsTabs = {
    // { id, label, icon, render() -> html, onChange?(input, sheet), onOpen?(page, sheet), source? }
    register(tab) {
      if (tabs.some((t) => t.id === tab.id)) throw new Error(`Settings tab ${tab.id} already exists`);
      const entry = Object.assign({ source: 'core' }, tab);
      tabs.push(entry);
      return () => { const i = tabs.indexOf(entry); if (i >= 0) tabs.splice(i, 1); };
    },
    unregisterSource(source) {
      for (let i = tabs.length - 1; i >= 0; i--) if (tabs[i].source === source) tabs.splice(i, 1);
    },
    all: () => tabs.slice(),
  };

  // --------------------------------------------------------- input rules

  const rules = [];

  N.inputRules = {
    // { match: '->', replace: '→', source } : typed text that becomes other text right away.
    register(rule) {
      const entry = Object.assign({ source: 'core' }, rule);
      rules.push(entry);
      // The longest match wins; for the same text, a plugin's rule goes before Cahier's own.
      rules.sort((a, b) => b.match.length - a.match.length || (a.source === 'core') - (b.source === 'core'));
      return () => { const i = rules.indexOf(entry); if (i >= 0) rules.splice(i, 1); };
    },
    unregisterSource(source) {
      for (let i = rules.length - 1; i >= 0; i--) if (rules[i].source === source) rules.splice(i, 1);
    },
    all: () => rules,
  };

  // --------------------------------------------------------------- events

  const listeners = new Map();  // event -> Set of functions

  N.events = {
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event).delete(fn);
    },
    emit(event, data) {
      for (const fn of listeners.get(event) || []) {
        try {
          fn(data);
        } catch (err) {  // one listener failing must not stop the others or the app; it is logged
          N.send('log', `${event} listener failed`, String(err && err.stack || err));
        }
      }
    },
  };

  // --------------------------------------------------------------- places

  const places = [];

  N.places = {
    // { id, label, title, order, enabled(), canStart?() -> Promise<bool>, view?: { show(), hide(), beforeOverlay() } }
    // in the switch at the top left, which shows when two or more are enabled. Switching is N.app.setMode(id).
    // A place with a view takes the place of the notes (body.place-view); its plugin draws the view.
    register(place) {
      if (places.some((p) => p.id === place.id)) throw new Error(`Place ${place.id} already exists`);
      places.push(Object.assign({ source: 'core', order: 50, enabled: () => true }, place));
      places.sort((a, b) => a.order - b.order);
      N.places.render();
    },
    all: () => places.slice(),
    get: (id) => places.find((p) => p.id === id) || null,
    enabled: () => places.filter((p) => p.enabled()),
    // Before a dialog or menu opens: the shown place's own view (if any) steps aside (iCloud's lies above the page).
    async beforeOverlay() {
      const p = places.find((x) => x.id === (N.state && N.state.mode));
      if (p && p.view && p.view.beforeOverlay) await p.view.beforeOverlay();
    },
    render() {
      const html = places.map((p) =>
        `<button class="mode-btn" data-action="place" data-place="${N.esc(p.id)}" title="${N.esc(p.title || p.label)}">${N.esc(p.label)}</button>`).join('');
      N.$$('.mode-switch').forEach((sw) => { sw.innerHTML = html; });
      document.body.classList.toggle('single-part', places.filter((p) => p.enabled()).length < 2);
    },
    markActive(id) {
      N.$$('.mode-switch .mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.place === id));
    },
  };
})(window.N = window.N || {});
