// The slash menu: "/" at the start of a line, or after a word for the style being typed, offers commands
// (Settings → Slash commands). Part of the editor (N.editor), loaded after editor.js.
(function (N) {
  const E = N.editor;
  const _ = E._;

  // Typing "/" at the start of a line or after a space opens a command menu (Settings → Slash commands).
  const SLASH_COMMANDS = [
    { id: 'title', label: 'Title', icon: 'textTitle', keys: 'titel h1', run: () => E.setStyle('title') },
    { id: 'heading', label: 'Heading', icon: 'textHeading', keys: 'kop h2', run: () => E.setStyle('heading') },
    { id: 'subheading', label: 'Subheading', icon: 'textSub', keys: 'subkop h3', run: () => E.setStyle('subheading') },
    { id: 'body', label: 'Body', icon: 'textBody', keys: 'text tekst normal paragraph', run: () => E.setStyle('body') },
    { id: 'mono', label: 'Monostyled', icon: 'textMono', keys: 'code monospace', run: () => E.setStyle('mono') },
    { id: 'bold', label: 'Bold', icon: 'textBold', keys: 'vet b', inline: 'bold' },
    { id: 'italic', label: 'Italic', icon: 'textItalic', keys: 'cursief schuin i', inline: 'italic' },
    { id: 'underline', label: 'Underline', icon: 'textUnderline', keys: 'onderstreept u', inline: 'underline' },
    { id: 'strike', label: 'Strikethrough', icon: 'textStrike', keys: 'doorstreept doorhalen s', inline: 'strike' },
    { id: 'superscript', label: 'Superscript', icon: 'textSup', keys: 'sup exponent macht hoger boven', inline: 'superscript', anywhere: true },
    { id: 'subscript', label: 'Subscript', icon: 'textSubscript', keys: 'sub index lager onder', inline: 'subscript', anywhere: true },
    { id: 'checklist', label: 'Checklist', icon: 'checklist', keys: 'todo task taken vinkje', run: () => E.toggleList('checklist') },
    { id: 'bullet', label: 'Bulleted List', icon: 'bulleted', keys: 'lijst list ul', run: () => E.toggleList('bullet') },
    { id: 'dashed', label: 'Dashed List', icon: 'dashed', keys: 'lijst list streepjes', run: () => E.toggleList('dashed') },
    { id: 'numbered', label: 'Numbered List', icon: 'numbered', keys: 'lijst list ol genummerd', run: () => E.toggleList('numbered') },
    { id: 'indent', label: 'Indent', icon: 'indent', keys: 'inspringen tab', run: () => E.indent() },
    { id: 'outdent', label: 'Outdent', icon: 'outdent', keys: 'uitspringen', run: () => E.outdent() },
    { id: 'quote', label: 'Block Quote', icon: 'quote', keys: 'citaat blockquote', run: () => E.toggleQuote() },
    { id: 'table', label: 'Table', icon: 'table', keys: 'tabel grid', run: () => E.insertTable() },
    { id: 'image', label: 'Photo…', icon: 'photo', keys: 'image afbeelding foto picture', run: () => N.app.insertPhotos() },
    { id: 'file', label: 'Attach File…', icon: 'paperclip', keys: 'bestand bijlage attachment', run: () => N.app.attachFile() },
    { id: 'link', label: 'Link to Note', icon: 'link', keys: 'note page wiki koppeling verwijzing', run: () => N.app.linkToNote() },
    { id: 'date', label: 'Date', icon: 'calendar', keys: 'datum today vandaag', run: () => _.exec('insertText', todayText()) },
    { id: 'hour', label: 'Time', icon: 'clock', keys: 'hour uur tijd now nu', run: () => _.exec('insertText', nowText()) },
    { id: 'sketch', label: 'Sketch', icon: 'pen', keys: 'schets drawing tekening', run: () => N.sketch() },
  ];

  // The core's commands go into the shared registry, where plugins add theirs (registry.js).
  SLASH_COMMANDS.forEach((c) => N.slash.register(c));

  // "Saturday, 24 October 2026": day name, day number, month name, year.
  function todayText() {
    const d = new Date();
    const part = (o) => new Intl.DateTimeFormat(undefined, o).format(d);
    return `${part({ weekday: 'long' })}, ${d.getDate()} ${part({ month: 'long' })} ${d.getFullYear()}`;
  }

  // "09:05": hour and minute, 24-hour clock.
  function nowText() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  let slash = null; // { node, offset, query, items, index, el }

  const slashEnabled = () => !!N.state && N.state.settings.slashCommands !== false;

  // After a word, superscript and subscript (when not on already) only show once the typed name
  // starts like theirs: "x/sup" offers Superscript, while "1/2" and "km/u" stay quiet.
  function slashMatches(query, all = N.slash.all(), on = null) {
    const q = query.toLowerCase();
    const starts = (c) => c.label.toLowerCase().startsWith(q) || c.id.startsWith(q) || c.keys.split(' ').some((k) => k.startsWith(q));
    if (on) return all.filter((c) => (on.has(c.id) ? !q || c.label.toLowerCase().includes(q) || starts(c) : q && starts(c)));
    if (!q) return all;
    return all.filter((c) => c.label.toLowerCase().includes(q) || c.id.includes(q) || starts(c))
      .sort((a, b) => (b.label.toLowerCase().startsWith(q) - a.label.toLowerCase().startsWith(q)));
  }

  function maybeOpenSlash(e) {
    if (!slashEnabled() || slash || e.inputType !== 'insertText' || e.data !== '/') return;
    const r = _.rangeInEditor();
    if (!r || !r.collapsed || r.startContainer.nodeType !== 3) return;
    const node = r.startContainer;
    const offset = r.startOffset - 1;
    const before = node.nodeValue.slice(0, offset);
    if (_.closestIn(node, 'pre, a')) return;
    // At the start of a line or after whitespace. Right after a word ("schuin/italic") it only offers to end
    // the bold/italic/... you are typing in, and superscript and subscript ("x/sup2"), so URLs, dates
    // like 1/2 and km/u don't open it.
    let all = N.slash.all();
    let on = null;
    const full = !(before && !/\s$/.test(before));  // at a line start or after a space: every command
    if (!full) {
      all = all.filter((c) => c.inline && (c.anywhere || _.inlineOn(c.inline)));
      on = new Set(all.filter((c) => _.inlineOn(c.inline)).map((c) => c.id));
    }
    slash = { node, offset, query: '', all, full, on, items: slashMatches('', all, on), index: 0, el: null };
    renderSlash();
  }

  function updateSlash() {
    if (!slash) return;
    const r = _.rangeInEditor();
    const { node, offset } = slash;
    if (!r || !r.collapsed || r.startContainer !== node || !node.isConnected || r.startOffset <= offset ||
        node.nodeValue[offset] !== '/') { closeSlash(); return; }
    const query = node.nodeValue.slice(offset + 1, r.startOffset);
    if (/\s{2}|^\s/.test(query) || query.length > 24 || (!slash.full && /\s/.test(query))) {
      closeSlash();
      return;
    }
    slash.query = query;
    slash.items = slashMatches(query.trim(), slash.all, slash.on);
    slash.index = Math.min(slash.index, Math.max(0, slash.items.length - 1));
    renderSlash();
  }

  function renderSlash() {
    if (!slash.el) {
      slash.el = document.createElement('div');
      slash.el.className = 'menu slash-menu';
      slash.el.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const row = e.target.closest('[data-i]');
        if (row) runSlash(+row.dataset.i);
      });
      slash.el.addEventListener('mousemove', (e) => {
        const row = e.target.closest('[data-i]');
        if (row && +row.dataset.i !== slash.index) { slash.index = +row.dataset.i; renderSlash(); }
      });
      document.getElementById('overlay-root').appendChild(slash.el);
    }
    // A typo hides the menu without ending it, so Backspace brings the options back.
    slash.el.hidden = !slash.items.length;
    if (slash.el.hidden) return;
    slash.el.innerHTML = '<div class="menu-header">Basic blocks</div>' + slash.items.map((c, i) =>
      `<div class="menu-item${i === slash.index ? ' active' : ''}" data-i="${i}">` +
      `<span class="menu-icon">${N.icon(c.icon)}</span><span class="menu-label">${N.esc(c.label)}</span></div>`).join('');
    const caret = document.createRange();
    caret.setStart(slash.node, slash.offset);
    caret.collapse(true);
    const rect = caret.getBoundingClientRect();
    const h = slash.el.offsetHeight;
    const below = rect.bottom + 6;
    slash.el.style.left = Math.min(rect.left, window.innerWidth - slash.el.offsetWidth - 8) + 'px';
    slash.el.style.top = (below + h > window.innerHeight - 8 ? Math.max(8, rect.top - h - 6) : below) + 'px';
    const active = slash.el.querySelector('.menu-item.active');
    if (active) active.scrollIntoView({ block: 'nearest' });
  }

  function closeSlash() {
    if (!slash) return;
    if (slash.el) slash.el.remove();
    slash = null;
  }

  function runSlash(i) {
    const cmd = slash && slash.items[i];
    if (!cmd) return;
    const { node, offset } = slash;
    const r = _.rangeInEditor();
    const end = r && r.startContainer === node ? r.startOffset : offset + 1 + slash.query.length;
    // The typed "/query" carries the current style: that tells whether the command turns it on or off.
    const wasOn = cmd.inline && _.inlineOn(cmd.inline);
    closeSlash();
    // Remove the typed "/query", then run the command where it was.
    const del = document.createRange();
    del.setStart(node, offset);
    del.setEnd(node, Math.min(end, node.length));
    _.sel().removeAllRanges();
    _.sel().addRange(del);
    // A heading or a cell holding only the "/query" is emptied by hand: WebKit would keep the heading's bold and
    // size for the text typed next, and take a table of one cell away.
    const holder = _.closestIn(node, 'h1, h2, h3, td');
    if (holder && del.toString() === holder.textContent) {
      holder.innerHTML = '<br>';
      _.placeCaret(holder, 0);
      E.changed();
    } else document.execCommand('delete', false, null);
    _.history().commit();
    if (cmd.inline) setInline(cmd.inline, !wasOn);
    else cmd.run();
    _.showCaret();
  }

  // An emptied line reports a style as off while WebKit still types in it, so "off" is set twice to make it stick.
  function setInline(kind, on) {
    if (_.inlineOn(kind) !== on) E.toggleInline(kind);
    else if (!on) { E.toggleInline(kind); E.toggleInline(kind); }
  }

  // Returns true when the key was consumed by the open menu.
  function slashKey(e) {
    if (!slash) return false;
    updateSlash();  // a key right after a letter comes before the menu has followed that letter
    if (!slash) return false;
    const n = slash.items.length;
    if (e.key === 'Escape' && n) { e.preventDefault(); e.stopPropagation(); closeSlash(); return true; }
    if (!n) { if (e.key === 'Escape') closeSlash(); return false; }
    if (e.key === 'ArrowDown') slash.index = (slash.index + 1) % n;
    else if (e.key === 'ArrowUp') slash.index = (slash.index - 1 + n) % n;
    else if (e.key === 'Enter' || N.isTab(e)) { e.preventDefault(); runSlash(slash.index); return true; }
    else return false;
    e.preventDefault();
    renderSlash();
    return true;
  }

  E.closeSlash = closeSlash;

  Object.assign(_, { slashOpen: () => !!slash, slashKey, maybeOpenSlash, updateSlash, closeSlash });
})(window.N);
