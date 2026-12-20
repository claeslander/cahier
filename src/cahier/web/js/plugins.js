// The plugin host in the page. Plugins never run here: each web plugin runs in its own sandboxed frame
// (plugin-runtime.js) and asks for everything by message. This file
//   - adds what plugin.json declares (commands, slash commands, menu items, settings, input rules,
//     styles) without running any plugin code;
//   - starts a plugin's frame when it is first needed;
//   - answers the plugin's calls, after checking its permissions (the broker below);
//   - draws plugin blocks in notes, and sends plugins the events they asked for;
//   - draws Settings → Plugins.
(function (N) {
  const P = (N.plugins = {});
  const S = () => N.state;
  const READY_MS = 10000;
  const INVOKE_MS = 30000;
  const EVENTS = new Set(['noteOpened', 'noteSaved', 'appReady']);

  let list = [];               // what pluginList returned
  const active = new Map();    // id -> { info, frame, ready, readyResolve, events: Set }
  const pending = new Map();   // invoke id -> { resolve, reject, timer }
  let seq = 0;

  const manifestOf = (id) => (active.get(id) || {}).info?.manifest;
  const has = (id, perm) => (manifestOf(id)?.permissions || []).includes(perm);
  const runsCode = (info) => {
    const m = info.manifest;
    return m && (m.runtime === 'web' ? !!m.main : !!m.script);
  };

  P.info = (id) => { const e = active.get(id); return e ? e.info.manifest : null; };

  // ---------------------------------------------------------------- start

  P.init = async function () {
    N.settingsTabs.register({ id: 'plugins', label: 'Plugins', icon: 'puzzle', render: renderTab, onOpen: openTab, onChange: () => {} });
    window.addEventListener('message', onMessage);
    await load();
  };

  async function load() {
    try {
      list = await N.call('pluginList');
    } catch (err) {
      N.send('log', 'plugins: list failed', String(err));
      list = [];
    }
    for (const info of list) if (info.enabled && info.manifest && !info.needsTrust) apply(info);
  }

  P.reload = async function () {
    for (const id of Array.from(active.keys())) unapply(id);
    list = await N.call('pluginReload');
    for (const info of list) if (info.enabled && info.manifest && !info.needsTrust) apply(info);
    if (N.editor.root()) P.hydrateBlocks(N.editor.root(), true);
  };

  // What plugin.json declares, added to the registries. No plugin code runs for this.
  function apply(info) {
    const m = info.manifest;
    const id = info.id;
    const entry = { info, frame: null, ready: null, readyResolve: null, events: new Set(), links: [] };
    active.set(id, entry);
    const c = m.contributes;
    const cmdIds = new Map();
    for (const cmd of c.commands) {
      const full = `${id}:${cmd.id}`;
      cmdIds.set(cmd.id, cmd);
      try {
        N.commands.register({
          id: full, title: cmd.title, icon: cmd.icon || 'puzzle', key: cmd.key || undefined, source: id,
          shortcutTitle: cmd.key ? `${cmd.title} (${m.name})` : undefined,
          run: () => P.invoke(id, 'command', cmd.id, { noteId: S().currentNoteId }).catch((err) => failed(m, err)),
        });
      } catch (err) {
        N.send('log', `plugin ${id}: command ${cmd.id}`, String(err));
      }
    }
    for (const sl of c.slash) {
      const cmd = cmdIds.get(sl.command);
      N.slash.register({ id: `${id}:${sl.command}`, label: cmd.title, icon: cmd.icon || 'puzzle', keys: sl.keywords || cmd.title.toLowerCase(),
        source: id, run: () => N.commands.run(`${id}:${sl.command}`) });
    }
    for (const [menu, items] of Object.entries(c.menus)) {
      N.menus.contribute(menu, () => items.map((it) => {
        const cmd = cmdIds.get(it.command);
        return { label: cmd.title, icon: cmd.icon || 'puzzle', action: () => N.commands.run(`${id}:${it.command}`) };
      }), id);
    }
    for (const rule of c.inputRules) N.inputRules.register({ match: rule.match, replace: rule.replace, source: id });
    if (c.settings.length) {
      N.settingsTabs.register({ id: `plugin:${id}`, label: m.name, icon: 'puzzle', source: id,
        render: () => settingsHtml(m), onOpen: (page) => fillSettings(id, m, page), onChange: (input) => saveSetting(id, m, input) });
    }
    for (const css of m.styles || []) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = `cahier://plugin/${encodeURIComponent(id)}/${css.split('/').map(encodeURIComponent).join('/')}`;
      document.head.appendChild(link);
      entry.links.push(link);
    }
    if (m.activation === 'startup' && runsCode(info)) frameFor(id);
  }

  function unapply(id) {
    const entry = active.get(id);
    if (!entry) return;
    for (const reg of [N.commands, N.slash, N.menus, N.settingsTabs, N.inputRules]) reg.unregisterSource(id);
    entry.links.forEach((l) => l.remove());
    if (entry.frame) entry.frame.remove();
    active.delete(id);
  }

  function failed(m, err) {
    N.send('log', `plugin ${m.id} failed`, String(err && err.stack || err));
    N.ui.toast(`${m.name}: ${String(err && err.message || err).slice(0, 160)}`);
  }

  // ---------------------------------------------------------------- frames

  function frameHost() {
    let host = document.getElementById('plugin-frames');
    if (!host) {
      host = document.createElement('div');
      host.id = 'plugin-frames';
      host.hidden = true;
      document.body.appendChild(host);
    }
    return host;
  }

  function frameFor(id) {
    const entry = active.get(id);
    if (!entry) throw new Error(`The plugin ${id} is off`);
    if (!runsCode(entry.info)) throw new Error(`The plugin ${id} has no code`);
    if (!entry.frame) {
      const f = document.createElement('iframe');
      // allow-scripts only: an opaque origin, so the frame can't touch this page, its storage or its bridge.
      f.setAttribute('sandbox', 'allow-scripts');
      f.setAttribute('aria-hidden', 'true');
      f.src = `cahier://plugin/${encodeURIComponent(id)}/__frame.html`;
      entry.ready = new Promise((resolve, reject) => {
        entry.readyResolve = resolve;
        setTimeout(() => reject(new Error('The plugin did not start')), READY_MS);
      });
      entry.ready.catch(() => {});  // reviewed: only stops an unhandled-rejection report; invoke() awaits it and fails
      entry.frame = f;
      frameHost().appendChild(f);
    }
    return entry;
  }

  // Ask a plugin to do something: 'command', 'renderBlock', 'editBlock' or 'event'.
  P.invoke = async function (id, what, name, data) {
    const entry = frameFor(id);
    if (what === 'command') entry.range = N.editor.saveRange();  // inserts go where the caret was
    await entry.ready;
    return new Promise((resolve, reject) => {
      const msgId = ++seq;
      const timer = setTimeout(() => { pending.delete(msgId); reject(new Error('The plugin took too long')); }, INVOKE_MS);
      pending.set(msgId, { resolve, reject, timer });
      entry.frame.contentWindow.postMessage({ cahier: 1, type: 'invoke', id: msgId, what, name, data }, '*');
    });
  };

  // Which plugin a message comes from is decided by its frame, never by what the message says.
  function pluginOf(source) {
    for (const [id, entry] of active) if (entry.frame && entry.frame.contentWindow === source) return id;
    return null;
  }

  async function onMessage(e) {
    const id = pluginOf(e.source);
    if (!id || !e.data || e.data.cahier !== 1) return;
    const msg = e.data;
    const entry = active.get(id);
    if (msg.type === 'ready') { entry.readyResolve(); return; }
    if (msg.type === 'result') {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg.value);
      else p.reject(new Error(msg.value));
      return;
    }
    if (msg.type !== 'call') return;
    let ok = true;
    let value;
    try {
      value = await broker(id, String(msg.method), Array.isArray(msg.args) ? msg.args : []);
    } catch (err) {
      ok = false;
      value = String(err && err.message || err);
    }
    if (entry.frame) entry.frame.contentWindow.postMessage({ cahier: 1, type: 'result', id: msg.id, ok, value: value === undefined ? null : value }, '*');
  }

  // ---------------------------------------------------------------- broker

  function need(id, perm) {
    if (!has(id, perm)) throw new Error(`Permission needed: ${perm}`);
  }

  function openNoteFor(id, { read = false } = {}) {
    const n = N.app.currentNote();
    if (!n || !N.editor.isMounted()) throw new Error('No note is open');
    if (n.locked && read) throw new Error('Locked notes are never shown to plugins');
    return n;
  }

  function noteInfo(n) {
    return { id: n.id, title: n.title, folderId: n.folderId, tags: n.tags, pinned: n.pinned, createdAt: n.createdAt,
      updatedAt: n.updatedAt, deleted: !!n.deletedAt, readOnly: !!n.readOnly, source: n.source || null, snippet: n.snippet };
  }

  function writableNote(noteId) {
    const n = S().notes.get(noteId);
    if (!n) throw new Error('No such note');
    if (n.locked) throw new Error('Locked notes are never shown to plugins');
    if (n.readOnly || n.deletedAt) throw new Error('This note can\'t be changed');
    return n;
  }

  // Note content from a plugin: { html } (sanitized), { markdown } or { text }; with a title line first.
  function noteData(note, title) {
    let html;
    if (typeof note.html === 'string') html = note.html;
    else if (typeof note.markdown === 'string') html = N.convert.markdownToHtml(note.markdown);
    else html = N.convert.textToHtml(String(note.text || ''));
    html = N.convert.sanitize(html);  // also Markdown's output: its links and images come from the plugin
    const scratch = document.createElement('div');
    scratch.className = 'editor import-scratch';
    document.body.appendChild(scratch);
    try {
      scratch.innerHTML = html;
      const first = scratch.firstElementChild;
      if (title && (!first || first.tagName !== 'H1')) scratch.insertAdjacentHTML('afterbegin', `<h1>${N.esc(title)}</h1>`);
      return N.editor.serialize(scratch);
    } finally {
      scratch.remove();
    }
  }

  function textOf(html) {
    const d = new DOMParser().parseFromString(html, 'text/html');
    return d.body.innerText || d.body.textContent || '';
  }

  async function broker(id, method, args) {
    const m = manifestOf(id);
    switch (method) {
      case 'events.subscribe':
        if (!EVENTS.has(args[0])) throw new Error(`Unknown event ${args[0]}`);
        active.get(id).events.add(args[0]);
        return true;

      case 'ui.toast':
        N.ui.toast(String(args[0]).slice(0, 200));
        return true;
      case 'ui.confirm':
        return N.ui.confirm(String(args[0]).slice(0, 120), String(args[1] || '').slice(0, 500), String(args[2] || 'OK').slice(0, 30));
      case 'ui.prompt':
        return prompt(m, String(args[0]).slice(0, 120), String(args[1] ?? ''), args[2] || {});

      case 'editor.noteId': {
        const n = N.app.currentNote();
        return n && !n.locked ? n.id : null;
      }
      case 'editor.getText':
        need(id, 'notes:read');
        openNoteFor(id, { read: true });
        return N.editor.plainText();
      case 'editor.getSelection':
        need(id, 'notes:read');
        openNoteFor(id, { read: true });
        return N.editor.selectedText();
      case 'editor.insertText':
        need(id, 'notes:write');
        openNoteFor(id);
        N.editor.insertText(String(args[0]).slice(0, 100000), active.get(id).range);
        return true;
      case 'editor.insertHtml':
        need(id, 'notes:write');
        openNoteFor(id);
        N.editor.insertHtml(N.convert.sanitize(String(args[0]).slice(0, 1000000)), active.get(id).range);
        return true;
      case 'editor.insertBlock': {
        need(id, 'notes:write');
        openNoteFor(id);
        const [type, src, fallback] = args;
        if (!m.contributes.blocks.some((b) => b.type === type)) throw new Error(`The plugin declares no block ${type}`);
        const el = document.createElement('div');
        el.className = 'nt-block';
        el.setAttribute('data-plugin', id);
        el.setAttribute('data-type', String(type));
        el.setAttribute('data-src', String(src ?? ''));
        el.textContent = String(fallback || src || '');
        const block = N.convert.blockFrom(el);
        if (!block) throw new Error('That block is too large or not valid');
        N.editor.insertBlock(block, active.get(id).range);
        return true;
      }

      case 'notes.list':
        need(id, 'notes:read');
        return Array.from(S().notes.values()).filter((n) => !n.locked).map(noteInfo);
      case 'notes.get': {
        need(id, 'notes:read');
        const n = S().notes.get(args[0]);
        if (!n) throw new Error('No such note');
        if (n.locked) throw new Error('Locked notes are never shown to plugins');
        const html = N.editor.noteId() === n.id ? N.editor.serialize().body : (N.editor.pendingBody(n.id) ?? (await N.call('getNote', n.id)).body);
        return Object.assign(noteInfo(n), { html, text: textOf(html) });
      }
      case 'notes.search': {
        need(id, 'notes:read');
        const ids = await N.call('search', String(args[0] || ''));
        return ids.map((x) => S().notes.get(x)).filter((n) => n && !n.locked).map(noteInfo);
      }
      case 'notes.create': {
        need(id, 'notes:create');
        const note = args[0] || {};
        const folderId = S().folders.some((f) => f.id === note.folderId && !f.readOnly) ? note.folderId : S().defaultFolderId;
        const date = (v) => (Number.isFinite(v) && v > 0 ? v : null);  // seconds since 1970
        const meta = await N.call('importNote', folderId, noteData(note, note.title ? String(note.title).slice(0, 200) : ''),
          date(note.createdAt), date(note.updatedAt));
        S().notes.set(meta.id, meta);
        N.app.refresh();
        return meta.id;
      }
      case 'folders.list':
        need(id, 'notes:read');
        return S().folders.filter((f) => !f.readOnly).map((f) => ({ id: f.id, name: f.name, parentId: f.parentId }));
      case 'folders.create': {
        need(id, 'notes:create');
        const parentId = args[1] == null ? null : args[1];
        if (parentId !== null && !S().folders.some((f) => f.id === parentId && !f.readOnly)) throw new Error('No such folder');
        const folder = await N.call('createFolder', String(args[0] || 'Imported').slice(0, 200), parentId);
        S().folders.push(folder);
        N.sidebar.render();
        return folder.id;
      }
      case 'notes.update': {
        need(id, 'notes:write');
        const n = writableNote(args[0]);
        const isOpen = N.editor.noteId() === n.id;
        if (isOpen) await N.editor.flush();
        const meta = await N.call('saveNote', n.id, noteData(args[1] || {}, ''));
        S().notes.set(meta.id, meta);
        N.app.refresh();
        if (isOpen) await N.app.selectNote(n.id, { force: true });
        return true;
      }

      case 'storage.get':
        return N.call('pluginStorageGet', id, `data:${String(args[0])}`);
      case 'storage.set':
        return N.call('pluginStorageSet', id, `data:${String(args[0])}`, args[1] ?? null);
      case 'storage.delete':
        return N.call('pluginStorageDelete', id, `data:${String(args[0])}`);
      case 'settings.get': {
        const def = m.contributes.settings.find((s) => s.key === args[0]);
        if (!def) throw new Error(`The plugin declares no setting ${args[0]}`);
        const v = await N.call('pluginStorageGet', id, `setting:${def.key}`);
        return v === null || v === undefined ? def.default ?? null : v;
      }

      case 'net.fetch':
        return N.call('pluginFetch', id, String(args[0]), args[1] || {});  // Python checks the host
      case 'notify':
        need(id, 'notifications');
        return N.call('pluginNotify', id, String(args[0]), String(args[1] || ''));
      case 'files.pick':
        need(id, 'files:pick');
        return N.call('pluginPickFiles', id, args[0] || {});
      case 'files.pickFolder':
        need(id, 'files:pick');
        return N.call('pluginPickFolder', id, args[0] || {});
      case 'clipboard.writeText':
        need(id, 'clipboard');
        N.app.copyText(String(args[0]).slice(0, 1000000));
        return true;
      case 'native.call':
        if (m.runtime !== 'native') throw new Error('Only native plugins have Python methods');
        return N.call(`plugin.${id}.${String(args[0])}`, ...args.slice(1));
      default:
        throw new Error(`Unknown call ${method}`);
    }
  }

  async function prompt(m, title, value, options) {
    let typed = value;
    const multiline = !!options.multiline;
    const html = multiline
      ? `<textarea class="plugin-prompt" spellcheck="false" rows="8">${N.esc(value)}</textarea>`
      : `<input class="plugin-prompt" type="text" value="${N.esc(value)}" spellcheck="false" autocomplete="off">`;
    const r = await N.ui.sheet({
      title, message: options.message ? String(options.message).slice(0, 300) : `${m.name}`,
      html, icon: false, wide: multiline,
      buttons: [{ label: 'Cancel', value: null }, { label: String(options.okLabel || 'OK').slice(0, 30), value: 'ok', primary: !multiline }],
      onOpen: (sheet) => {
        const el = sheet.querySelector('.plugin-prompt');
        el.addEventListener('input', () => { typed = el.value; });
        requestAnimationFrame(() => el.focus());  // once the dialog is laid out
      },
    });
    return r.button === 'ok' ? typed : null;
  }

  // ---------------------------------------------------------------- events

  P.emit = function (event, data) {
    if (event !== 'noteSaved') N.events.emit(event, data);  // noteSaved: app.js tells page code more
    for (const [id, entry] of active) {
      if (entry.events.has(event)) P.invoke(id, 'event', event, data).catch((err) => N.send('log', `plugin ${id}: ${event}`, String(err)));
    }
  };

  // A native plugin's Python side sends its web part an event (NativeHost.emit).
  P.nativeEvent = function (id, event, data) {
    const entry = active.get(id);
    if (entry && entry.events.has(event)) P.invoke(id, 'event', event, data).catch(N.logError(`plugin ${id}: ${event}`));
  };

  // ---------------------------------------------------------------- blocks

  // Draw every plugin block in a note through its plugin. Without the plugin, its fallback shows.
  P.hydrateBlocks = function (root, force = false) {
    for (const block of root.querySelectorAll('.nt-block[data-plugin]')) {
      if (!force && block.querySelector(':scope > .nt-block-view')) continue;
      renderBlock(block);
    }
  };

  async function renderBlock(block) {
    block.setAttribute('contenteditable', 'false');  // edited through its plugin, not by typing in it
    const id = block.getAttribute('data-plugin');
    const type = block.getAttribute('data-type');
    const m = manifestOf(id);
    const old = block.querySelector(':scope > .nt-block-view');
    if (!m || !m.contributes.blocks.some((b) => b.type === type)) {
      if (old) old.remove();
      block.title = `Made with the plugin ${id}, which is off or not installed`;
      return;
    }
    try {
      const out = await P.invoke(id, 'renderBlock', type, { src: block.getAttribute('data-src') || '', type });
      const view = document.createElement('div');
      view.className = 'nt-block-view';
      view.setAttribute('contenteditable', 'false');
      if (out && typeof out.svg === 'string') {
        const img = document.createElement('img');
        img.alt = '';
        img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(out.svg)));
        view.appendChild(img);
      } else if (out && typeof out.html === 'string') {
        view.innerHTML = N.convert.sanitize(out.html);
      } else {
        view.textContent = out && out.text != null ? String(out.text) : '';
      }
      if (old) old.replaceWith(view); else block.prepend(view);
      block.removeAttribute('title');
    } catch (err) {
      N.send('log', `plugin ${id}: block ${type}`, String(err));
    }
  }

  P.editBlock = async function (block) {
    const id = block.getAttribute('data-plugin');
    const m = manifestOf(id);
    if (!m) { N.ui.toast(`Turn on the plugin ${id} to edit this`); return; }
    try {
      const next = await P.invoke(id, 'editBlock', block.getAttribute('data-type'), { src: block.getAttribute('data-src') || '' });
      if (typeof next !== 'string') return;
      block.setAttribute('data-src', next.slice(0, 1 << 20));
      const fb = block.querySelector(':scope > .nt-block-fallback');
      if (fb) fb.textContent = next;
      await renderBlock(block);
      N.editor.changed();
    } catch (err) {
      failed(m, err);
    }
  };

  // ------------------------------------------------------ plugin settings

  function settingsHtml(m) {
    return `<div class="plugin-settings">${m.contributes.settings.map((s) => {
      const name = `plugin-setting:${s.key}`;
      let control;
      if (s.type === 'boolean') control = `<label class="pref-check"><input type="checkbox" name="${name}"><span>${N.esc(s.title)}</span></label>`;
      else if (s.type === 'choice') control = `<select name="${name}">${s.choices.map((c) => `<option value="${N.esc(c)}">${N.esc(c)}</option>`).join('')}</select>`;
      else if (s.type === 'text') control = `<textarea name="${name}" rows="4" spellcheck="false"></textarea>`;
      else control = `<input name="${name}" type="${s.type === 'number' ? 'number' : 'text'}" spellcheck="false" autocomplete="off">`;
      const label = s.type === 'boolean' ? '' : N.esc(s.title) + ':';
      const note = s.description ? `<div class="pref-note">${N.esc(s.description)}</div>` : '';
      return `<div class="pref-row pref-top"><span>${label}</span><div class="pref-control">${control}${note}</div></div>`;
    }).join('')}</div>`;
  }

  async function fillSettings(id, m, page) {
    for (const s of m.contributes.settings) {
      const el = page.querySelector(`[name="plugin-setting:${CSS.escape(s.key)}"]`);
      if (!el) continue;
      let v = await N.call('pluginStorageGet', id, `setting:${s.key}`);
      if (v === null || v === undefined) v = s.default;
      if (s.type === 'boolean') el.checked = !!v;
      else el.value = v ?? '';
    }
    // Text fields save while typing, not only when they lose focus.
    page.addEventListener('input', (e) => { if (e.target.matches('input[type="text"], input[type="number"], textarea')) saveSetting(id, m, e.target); });
  }

  function saveSetting(id, m, input) {
    const key = (input.name || '').replace(/^plugin-setting:/, '');
    const s = m.contributes.settings.find((x) => x.key === key);
    if (!s) return;
    const v = s.type === 'boolean' ? input.checked : s.type === 'number' ? Number(input.value) : input.value;
    N.call('pluginStorageSet', id, `setting:${key}`, v).catch((err) => N.ui.toast(String(err.message)));
  }

  // ------------------------------------------------------- Settings → Plugins

  function renderTab() {
    return '<div class="plugins-pane"><div class="plugins-list"></div>' +
      '<div class="plugins-actions">' +
      '<button class="push-btn" data-plugins="install">Install from File…</button>' +
      '<button class="push-btn" data-plugins="folder">Load Plugin from Folder…</button>' +
      '<button class="push-btn" data-plugins="reload">Reload</button>' +
      '<button class="push-btn" data-plugins="open">Open Plugins Folder</button>' +
      '</div><div class="pref-note">Plugins add features made by others or by you. Web plugins run in a sandbox and only get the permissions listed; plugins with Full Access can do anything your account can.</div></div>';
  }

  const ORIGIN = { builtin: 'Built-in', system: 'From your distribution', user: 'Installed', developer: 'Developer' };

  function rowHtml(info) {
    const m = info.manifest;
    const name = m ? m.name : info.id;
    const full = m && m.runtime === 'native';
    const perms = info.permissions.filter((p) => p.id !== 'full-access').map((p) => `<li>${N.esc(p.label)}</li>`).join('');
    const err = info.error || info.nativeError;
    return `<div class="plugin-row${info.enabled ? ' on' : ''}" data-plugin-id="${N.esc(info.id)}">
      <div class="plugin-icon">${N.icon('puzzle')}</div>
      <div class="plugin-main">
        <div class="plugin-name">${N.esc(name)} ${m ? `<span class="plugin-version">${N.esc(m.version)}</span>` : ''}
          <span class="plugin-badge">${N.esc(ORIGIN[info.origin] || info.origin)}</span>${full ? '<span class="plugin-badge warn">Full Access</span>' : ''}${m && m.beta ? '<span class="plugin-badge beta" title="Still being finished: it may change, and may have rough edges">Beta</span>' : ''}</div>
        ${m && m.description ? `<div class="plugin-desc">${N.esc(m.description)}</div>` : ''}
        ${m && m.author ? `<div class="plugin-meta">${N.esc(m.author)}${m.license ? ' · ' + N.esc(m.license) : ''}</div>` : ''}
        ${perms ? `<ul class="plugin-perms">${perms}</ul>` : ''}
        ${err ? `<div class="plugin-error">${N.esc(err)}</div>` : ''}
        <div class="plugin-buttons">
          ${info.removable ? '<button class="link-btn" data-plugins="remove">Remove</button>' : ''}
          ${info.origin === 'developer' ? '<button class="link-btn" data-plugins="unload">Unload Folder</button>' : ''}
        </div>
      </div>
      <label class="switch" title="${info.enabled ? 'Turn off' : 'Turn on'}"><input type="checkbox" data-plugins="toggle" aria-label="${N.esc(name)}"${info.enabled ? ' checked' : ''}${m ? '' : ' disabled'}><span></span></label>
    </div>`;
  }

  // The importers shipped with Cahier share one folded group: each is used once, if ever.
  P.IMPORTER = 'io.github.claeslander.cahier.import-';
  const isImporter = (info) => info.origin === 'builtin' && info.id.startsWith(P.IMPORTER);

  function importersHtml(importers, open) {
    if (!importers.length) return '';
    const on = importers.filter((info) => info.enabled).length;
    return `<details class="plugin-group"${open ? ' open' : ''}>
      <summary>${N.icon('disclosure')}<span class="plugin-main"><span class="plugin-name">Importers</span>
        <span class="plugin-desc">Bring in notes from another app</span></span>
        <span class="plugin-version">${on ? `${on} of ${importers.length} on` : importers.length}</span></summary>
      <div class="plugin-group-rows">${importers.map(rowHtml).join('')}</div>
    </details>`;
  }

  function drawList(page) {
    const box = page.querySelector('.plugins-list');
    const importers = list.filter(isImporter);
    const group = box.querySelector('.plugin-group');
    // Stays as it was when the list is drawn again; a problem is never hidden in a folded group.
    const open = group ? group.open : importers.some((info) => info.error || info.nativeError);
    box.innerHTML = list.length ? list.filter((info) => !isImporter(info)).map(rowHtml).join('') + importersHtml(importers, open)
      : '<div class="plugins-empty">No plugins yet. Install one from a file, or load the folder of a plugin you are writing.</div>';
  }

  function openTab(page) {
    drawList(page);
    page.addEventListener('change', async (e) => {
      if (e.target.dataset.plugins !== 'toggle') return;
      e.stopPropagation();
      const row = e.target.closest('[data-plugin-id]');
      await setEnabled(row.dataset.pluginId, e.target.checked, page);
    });
    page.addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-plugins]');
      if (!b) return;
      const row = b.closest('[data-plugin-id]');
      const pid = row && row.dataset.pluginId;
      const info = pid && list.find((x) => x.id === pid);
      try {
        if (b.dataset.plugins === 'install') {
          const added = await N.call('pluginInstallFile');
          if (added) { await P.reload(); N.ui.toast(`Installed ${added.manifest.name}. Turn it on to use it.`); }
        } else if (b.dataset.plugins === 'folder') {
          const added = await N.call('pluginAddFolder');
          if (added) await P.reload();
        } else if (b.dataset.plugins === 'reload') {
          await P.reload();
          N.ui.toast('Plugins reloaded');
        } else if (b.dataset.plugins === 'open') {
          N.send('pluginOpenFolder');
        } else if (b.dataset.plugins === 'remove') {
          if (!(await N.ui.confirm(`Remove ${info.manifest ? info.manifest.name : pid}?`, 'Its settings and stored data are removed too.', 'Remove', true))) return;
          unapply(pid);
          list = await N.call('pluginRemove', pid);
          await P.reload();
        } else if (b.dataset.plugins === 'unload') {
          unapply(pid);
          list = await N.call('pluginRemoveFolder', info.folder);
          await P.reload();
        }
      } catch (err) {
        N.ui.alert('That didn\'t work', String(err.message || err));
      }
      drawList(page);
    });
  }

  // A native plugin's page code (plugin.json "page") is added when the page loads: turning such a plugin on
  // or off reloads the page. Everything is saved first, so nothing is lost; the window shows a still
  // picture of itself meanwhile (window.py), and Settings opens again where it was, so it doesn't flicker.
  const changesPage = (info) => !!(info && info.manifest && info.manifest.runtime === 'native' &&
    ((info.manifest.page || []).length || (info.manifest.pageStyles || []).length));

  // A selector for el within root, made of child positions: finds the same element in a sheet drawn the same way.
  function pathIn(root, el) {
    const parts = [];
    for (let e = el; e && e !== root; e = e.parentElement) parts.unshift(`:nth-child(${Array.prototype.indexOf.call(e.parentElement.children, e) + 1})`);
    return parts.length ? ':scope > ' + parts.join(' > ') : '';
  }

  async function reloadPage() {
    await N.editor.flush();
    const sheet = document.querySelector('.settings-sheet');
    if (sheet) {
      const tab = sheet.querySelector('.pref-tab.on');
      const scrolled = Array.from(sheet.querySelectorAll('*')).filter((el) => el.scrollTop > 0).map((el) => [pathIn(sheet, el), el.scrollTop]);
      sessionStorage.setItem('cahier.reopenSettings', JSON.stringify({ tab: tab ? tab.dataset.tab : 'plugins', scrolled }));
    }
    await N.call('reloadBehindPicture');
  }

  P.setEnabled = async function (id, on) {
    await N.call('pluginSetEnabled', id, on, false);
    const info = (await N.call('pluginList')).find((x) => x.id === id);
    if (changesPage(info)) { await reloadPage(); return; }
    await P.reload();
  };

  async function setEnabled(id, on, page) {
    const info = list.find((x) => x.id === id);
    let trust = false;
    if (on && info && info.needsTrust) {
      trust = await N.ui.confirm(`Give ${info.manifest.name} full access?`,
        'This plugin runs with everything your user account can do: it can read all your files and notes, and connect anywhere. Only turn it on if you trust where it comes from.',
        'Turn On', true);
      if (!trust) { drawList(page); return; }
    }
    try {
      await N.call('pluginSetEnabled', id, on, trust);
      if (changesPage(info)) { await reloadPage(); return; }
      await P.reload();
    } catch (err) {
      N.ui.alert('That didn\'t work', String(err.message || err));
    }
    drawList(page);
  }
})(window.N = window.N || {});
