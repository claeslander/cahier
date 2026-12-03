// Runs inside a web plugin's own sandboxed frame, before the plugin's main.js. It defines `cahier`,
// the plugin API (docs/plugins/api.md). Every call is a message to the app's page, which checks the
// plugin's permissions; the frame itself can reach nothing: no app, no files, no network.
(function () {
  'use strict';
  const pending = new Map();
  const handlers = { command: new Map(), block: new Map(), event: new Map() };
  let seq = 0;

  function call(method, ...args) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      parent.postMessage({ cahier: 1, type: 'call', id, method, args }, '*');
    });
  }

  function reply(id, ok, value) {
    parent.postMessage({ cahier: 1, type: 'result', id, ok, value: ok ? value : String(value && value.message || value) }, '*');
  }

  async function invoke(msg) {
    try {
      let value;
      if (msg.what === 'command') {
        const fn = handlers.command.get(msg.name);
        if (!fn) throw new Error(`No handler for command ${msg.name}`);
        value = await fn(msg.data || {});
      } else if (msg.what === 'renderBlock' || msg.what === 'editBlock') {
        const b = handlers.block.get(msg.name);
        if (!b) throw new Error(`No handler for block ${msg.name}`);
        const fn = msg.what === 'renderBlock' ? b.render : b.edit;
        value = fn ? await fn(msg.data.src, msg.data) : null;
      } else if (msg.what === 'event') {
        for (const fn of handlers.event.get(msg.name) || []) {
          try { await fn(msg.data); } catch (err) { console.error(err); }
        }
      }
      reply(msg.id, true, value === undefined ? null : value);
    } catch (err) {
      reply(msg.id, false, err);
    }
  }

  window.addEventListener('message', (e) => {
    if (e.source !== parent || !e.data || e.data.cahier !== 1) return;
    const msg = e.data;
    if (msg.type === 'result') {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.value);
      else p.reject(new Error(msg.value));
    } else if (msg.type === 'invoke') {
      invoke(msg);
    }
  });

  const cahier = {
    apiVersion: 1,
    plugin: document.body.dataset.plugin,
    commands: {
      // The function that runs when the user picks the command (declared in plugin.json).
      register(id, fn) { handlers.command.set(id, fn); },
    },
    blocks: {
      // render(src) -> { html } | { svg } | { text }; edit(src) -> new src, or null to keep it.
      register(type, impl) { handlers.block.set(type, impl); },
    },
    on(event, fn) {
      if (!handlers.event.has(event)) handlers.event.set(event, []);
      handlers.event.get(event).push(fn);
      call('events.subscribe', event);
    },
    ui: {
      toast: (text) => call('ui.toast', text),
      prompt: (title, value = '', options = {}) => call('ui.prompt', title, value, options),
      confirm: (title, message = '', okLabel = 'OK') => call('ui.confirm', title, message, okLabel),
    },
    editor: {
      noteId: () => call('editor.noteId'),
      getText: () => call('editor.getText'),
      getSelection: () => call('editor.getSelection'),
      insertText: (text) => call('editor.insertText', text),
      insertHtml: (html) => call('editor.insertHtml', html),
      insertBlock: (type, src, fallback = '') => call('editor.insertBlock', type, src, fallback),
    },
    notes: {
      list: () => call('notes.list'),
      get: (id) => call('notes.get', id),
      search: (query) => call('notes.search', query),
      create: (note) => call('notes.create', note),
      update: (id, note) => call('notes.update', id, note),
    },
    storage: {
      get: (key) => call('storage.get', key),
      set: (key, value) => call('storage.set', key, value),
      delete: (key) => call('storage.delete', key),
    },
    settings: {
      get: (key) => call('settings.get', key),
    },
    net: {
      fetch: (url, options = {}) => call('net.fetch', url, options),
    },
    notify: (title, body = '') => call('notify', title, body),
    files: {
      pick: (options = {}) => call('files.pick', options),
      pickFolder: (options = {}) => call('files.pickFolder', options),
    },
    folders: {
      list: () => call('folders.list'),
      create: (name, parentId = null) => call('folders.create', name, parentId),
    },
    clipboard: {
      writeText: (text) => call('clipboard.writeText', text),
    },
    native: {
      call: (method, ...args) => call('native.call', method, ...args),
    },
  };
  Object.freeze(cahier.commands); Object.freeze(cahier.blocks);
  window.cahier = Object.freeze(cahier);

  // Tell the app the plugin is ready once its main.js has run (it is the next script).
  window.addEventListener('load', () => parent.postMessage({ cahier: 1, type: 'ready' }, '*'));
})();
