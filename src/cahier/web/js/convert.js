// Conversions between note HTML and the outside world: paste sanitising, Markdown, plain text, export.
(function (N) {
  const C = (N.convert = {});

  // A formula as notes store it: <span class="nt-math" data-tex="..."> with its TeX as text, so it reads
  // as TeX wherever the Math plugin doesn't draw it. Part of the stored format: don't change it.
  C.formulaHtml = (tex, display) =>
    `<span class="nt-math" contenteditable="false" data-tex="${N.esc(tex)}"${display ? ' data-display="true"' : ''}>${N.esc(tex)}</span>`;
  C.formulaToExport = null;  // (tex, display) -> HTML; the Math plugin sets it

  // A link to another note: <a class="nt-note-link" href="note:12">Its title</a>. Clicking it opens the
  // note; Markdown exports it as [[Its title]]. Part of the stored format.
  C.noteLinkHtml = (id, title) => `<a class="nt-note-link" href="note:${Number(id)}">${N.esc(title || 'New Note')}</a>`;
  C.noteIdOf = (a) => { const m = /^note:(\d+)$/.exec(a.getAttribute('href') || ''); return m ? Number(m[1]) : null; };

  // A date: <time class="nt-date" datetime="2026-12-10">10 Dec</time>, which plugins read as a due date.
  // Part of the stored format.
  C.dateHtml = (iso, label) => `<time class="nt-date" contenteditable="false" datetime="${N.esc(iso)}">${N.esc(label)}</time>`;

  // -------------------------------------------------------------- sanitize

  const RENAME = {
    STRONG: 'b', B: 'b', EM: 'i', I: 'i', U: 'u', INS: 'u', S: 's', STRIKE: 's', DEL: 's',
    H1: 'h1', H2: 'h2', H3: 'h3', H4: 'h3', H5: 'h3', H6: 'h3',
    P: 'div', DIV: 'div', SECTION: 'div', ARTICLE: 'div', HEADER: 'div', FOOTER: 'div', MAIN: 'div',
    UL: 'ul', OL: 'ol', LI: 'li', PRE: 'pre', BLOCKQUOTE: 'blockquote', BR: 'br', A: 'a', IMG: 'img',
    TABLE: 'table', TBODY: 'tbody', THEAD: 'tbody', TFOOT: 'tbody', TR: 'tr', TD: 'td', TH: 'td',
    CODE: 'code', SUB: 'sub', SUP: 'sup', TIME: 'time', HR: 'hr',
  };
  // Dropped with their content. <object>/<embed> are *unwrapped* instead: Apple Notes wraps tables in <object>.
  const DROP = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'TITLE', 'HEAD', 'NOSCRIPT', 'IFRAME', 'SVG',
    'CANVAS', 'VIDEO', 'AUDIO', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'TEMPLATE', 'COLGROUP', 'COL']);
  const KEEP_CLASSES = new Set(['nt-missing', 'nt-folded', 'nt-note-link', 'nt-date', 'checklist', 'dashed', 'bullet', 'nt-table', 'nt-img', 'nt-sketch', 'nt-file', 'nt-audio',
    'nt-file-icon', 'nt-file-meta', 'nt-file-name', 'nt-file-size']);
  // U+FFFC marks an attachment (table, image, drawing) in Apple's text; it renders as an "OBJ" box.
  const JUNK_CHARS = /[\uFFFC\uFFFD\u200B\u2028\u2029]/g;
  const MONO_FONT = /mono|menlo|courier|consolas|sf mono|ui-monospace/i;

  C.stripJunk = (text) => text.replace(JUNK_CHARS, '');

  // The sanitizer's schema can grow: a plugin's styles may need a class kept on pasted or saved HTML.
  C.allowClass = (cls) => {
    if (!/^[a-z][a-z0-9-]{1,40}$/.test(cls) || /^(nt-|checklist$|dashed$|bullet$)/.test(cls)) throw new Error(`Class ${cls} can't be added`);
    KEEP_CLASSES.add(cls);
  };

  // A plugin's block in a note (plugins.js): its data travels in data- attributes and its children are the
  // fallback that shows, searches and exports when the plugin isn't there.
  //   <div class="nt-block" data-plugin="org.example.x" data-type="diagram" data-v="1" data-src="...">fallback</div>
  const BLOCK_ATTRS = { 'data-plugin': /^[a-z0-9][a-z0-9._-]{2,99}$/i, 'data-type': /^[a-z0-9][a-z0-9_-]{0,39}$/i, 'data-v': /^\d{1,6}$/ };
  const BLOCK_SRC_MAX = 1 << 20;
  C.blockFrom = function (node) {
    const el = document.createElement('div');
    el.className = 'nt-block';
    for (const [k, re] of Object.entries(BLOCK_ATTRS)) {
      const v = node.getAttribute(k);
      if (v == null) continue;
      if (!re.test(v)) return null;
      el.setAttribute(k, v);
    }
    if (!el.hasAttribute('data-plugin') || !el.hasAttribute('data-type')) return null;
    const src = node.getAttribute('data-src');
    if (src != null && src.length <= BLOCK_SRC_MAX) el.setAttribute('data-src', src);
    el.setAttribute('contenteditable', 'false');
    const fallback = node.querySelector(':scope > .nt-block-fallback') || node;
    const fb = document.createElement('div');
    fb.className = 'nt-block-fallback';
    walk(fallback === node ? cloneWithout(node, '.nt-block-view') : fallback, fb);
    el.appendChild(fb);
    return el;
  };
  function cloneWithout(node, selector) {
    const c = node.cloneNode(true);
    c.querySelectorAll(selector).forEach((x) => x.remove());
    return c;
  }

  C.sanitize = function (html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    appleWebNotes(doc);
    const out = document.createElement('div');
    walk(doc.body, out);
    fixHeadings(out);
    fixWrappers(out);
    fixLists(out);
    fixTables(out);
    liftBlocks(out);
    return out.innerHTML;
  };

  // Lines sit next to each other: a <b> or a <div> around whole lines (Google Docs, web pages) goes, and the text
  // between the lines becomes lines of its own.
  const LINES = 'div, h1, h2, h3, pre, ul, ol, blockquote, table, hr';
  function fixWrappers(root) {
    for (const el of root.querySelectorAll('div, b, strong, i, em, u, s, a, span, sup, sub')) {
      if (el.className || !el.querySelector(LINES) || el.querySelector('.nt-block') || el.closest('.nt-block, li')) continue;
      let run = null;
      for (const n of Array.from(el.childNodes)) {
        if (n.nodeType === 1 && (n.matches(LINES) || n.querySelector(LINES))) { run = null; continue; }
        if (!run && n.nodeType === 3 && !n.nodeValue.trim()) { n.remove(); continue; }
        if (!run) { run = document.createElement('div'); n.before(run); }
        run.appendChild(n);
      }
      el.replaceWith(...el.childNodes);
    }
  }

  // Tables and lists must sit at the top level, not inside a <div> line; empty <div>s are dropped.
  function liftBlocks(root) {
    for (const el of Array.from(root.querySelectorAll('table, ul, ol'))) {
      const parent = el.parentElement;
      if (!parent || parent === root || parent.tagName !== 'DIV' || el.closest('td, li') !== null && el.closest('td, li') !== el) continue;
      const before = document.createElement('div');
      const after = document.createElement('div');
      while (parent.firstChild !== el) before.appendChild(parent.firstChild);
      parent.removeChild(el);
      while (parent.firstChild) after.appendChild(parent.firstChild);
      const keep = (d) => d.textContent.trim() || d.querySelector('img, .nt-file');
      parent.replaceWith(...[keep(before) && before, el, keep(after) && after].filter(Boolean));
    }
    root.querySelectorAll('div').forEach((d) => { if (!d.firstChild) d.remove(); });
  }

  // ------------------------------------------------- iCloud.com Notes clipboard

  // iCloud's web Notes tags every run with data-tt='{"paragraphStyle":{"style":N,...},"attachmentInfo":{...}}'.
  // Paragraph styles follow Notes' own numbering; attachments (tables, images, drawings) arrive only as
  // a U+FFFC placeholder, so we show a visible marker instead of silently dropping them.
  const APPLE_STYLES = { 0: 'h1', 1: 'h2', 2: 'h3', 4: 'pre', 100: 'bullet', 101: 'dashed', 102: 'numbered', 103: 'checklist' };
  const ATTACHMENT_NAMES = { 'com.apple.notes.table': 'Table', 'com.apple.drawing': 'Drawing', 'com.apple.drawing.2': 'Drawing',
    'com.apple.notes.gallery': 'Scan', 'public.url': 'Link', 'com.apple.m4a-audio': 'Audio recording' };

  function parseTT(el) {
    try { return JSON.parse(el.getAttribute('data-tt')); } catch (_) { return null; }
  }

  function appleWebNotes(doc) {
    if (!doc.querySelector('[data-tt]')) return;
    // Attachment placeholders -> visible markers.
    doc.querySelectorAll('span[data-tt]').forEach((span) => {
      const info = parseTT(span);
      const att = info && info.attachmentInfo;
      if (!att) return;
      const uti = att.typeUTI || '';
      const name = ATTACHMENT_NAMES[uti] || (/image|jpeg|png|heic/.test(uti) ? 'Image' : /pdf/.test(uti) ? 'PDF' : 'Attachment');
      const marker = doc.createElement('span');
      marker.className = 'nt-missing';
      marker.setAttribute('data-kind', name);
      marker.textContent = `${name} not included: iCloud doesn't copy attachments`;
      span.replaceWith(marker);
    });
    // Paragraph styles -> headings, code and lists (consecutive list paragraphs are grouped).
    let list = null;
    let listKind = null;
    for (const p of Array.from(doc.body.children)) {
      const first = p.querySelector('span[data-tt]');
      const info = first && parseTT(first);
      const ps = (info && info.paragraphStyle) || {};
      const kind = APPLE_STYLES[ps.style];
      const raw = first ? first.getAttribute('data-tt') : '';
      if (kind === 'bullet' || kind === 'dashed' || kind === 'numbered' || kind === 'checklist') {
        if (!list || listKind !== kind) {
          list = doc.createElement(kind === 'numbered' ? 'ol' : 'ul');
          if (kind === 'dashed' || kind === 'checklist') list.className = kind;
          p.before(list);
          listKind = kind;
        }
        const li = doc.createElement('li');
        if (kind === 'checklist' && /"done"\s*:\s*(true|1)/.test(raw)) li.setAttribute('data-checked', 'true');
        while (p.firstChild) li.appendChild(p.firstChild);
        list.appendChild(li);
        p.remove();
        continue;
      }
      list = null;
      if (kind === 'h1' || kind === 'h2' || kind === 'h3' || kind === 'pre') {
        const el = doc.createElement(kind);
        while (p.firstChild) el.appendChild(p.firstChild);
        p.replaceWith(el);
      }
    }
    // Runs end with a literal newline inside pre-wrap spans; those aren't line breaks for us.
    doc.querySelectorAll('span[data-tt]').forEach((span) => {
      const t = span.lastChild;
      if (t && t.nodeType === 3) t.nodeValue = t.nodeValue.replace(/\n$/, '');
      // Headings are bold already.
      if (span.closest('h1, h2, h3')) span.style.fontWeight = '';
    });
  }

  function fontSizePx(style) {
    const m = (style && style.fontSize || '').match(/^([\d.]+)(px|pt)$/);
    if (!m) return 0;
    return m[2] === 'pt' ? parseFloat(m[1]) * 4 / 3 : parseFloat(m[1]);
  }

  function walk(src, dst) {
    for (const node of Array.from(src.childNodes)) {
      if (node.nodeType === 3) {
        dst.appendChild(document.createTextNode(node.nodeValue.replace(JUNK_CHARS, '').replace(/[\r\n]+/g, ' ').replace(/[ \t]{2,}/g, ' ')));
        continue;
      }
      if (node.nodeType !== 1 || DROP.has(node.tagName)) continue;
      // A formula keeps only its TeX; the Math plugin renders it again.
      if (node.classList && node.classList.contains('nt-math') && node.hasAttribute('data-tex')) {
        const tmp = document.createElement('div');
        tmp.innerHTML = C.formulaHtml(node.getAttribute('data-tex'), node.getAttribute('data-display') === 'true');
        dst.appendChild(tmp.firstChild);
        continue;
      }
      if (node.classList && node.classList.contains('nt-block')) {
        const block = C.blockFrom(node);
        if (block) dst.appendChild(block);
        else walk(node, dst);  // not a valid block: keep its text
        continue;
      }
      if (node.classList && node.classList.contains('nt-missing')) {
        const m = document.createElement('span');
        m.className = 'nt-missing';
        m.setAttribute('contenteditable', 'false');
        m.textContent = node.textContent;
        dst.appendChild(m);
        continue;
      }
      const tag = RENAME[node.tagName];
      if (!tag) { walkStyled(node, dst); continue; }
      let el;
      if (tag === 'code') {
        if (node.parentNode && node.parentNode.tagName === 'PRE') { walk(node, dst); continue; }
        el = document.createElement('span');
        el.style.fontFamily = 'var(--mono-font)';
      } else {
        el = document.createElement(tag);
        if (tag === 'a') {
          const href = node.getAttribute('href') || '';
          if (/^(https?:|mailto:|tel:|file:|notes-file:|notes-locked:)/i.test(href) || /^note:\d+$/.test(href)) el.setAttribute('href', href);
        } else if (tag === 'time') {
          const when = node.getAttribute('datetime') || '';
          if (!/^\d{4}-\d{2}-\d{2}$/.test(when)) { walk(node, dst); continue; }
          dst.appendChild(N.el(C.dateHtml(when, node.textContent)));
          continue;
        } else if (tag === 'img') {
          // Safari/Notes put placeholders like webkit-fake-url:// on the clipboard; they never load.
          const src = node.getAttribute('src') || '';
          if (!/^(https?:|file:|notes-file:|notes-locked:|data:image\/)/i.test(src)) continue;
          el.setAttribute('src', src);
          el.className = node.classList.contains('nt-sketch') ? 'nt-img nt-sketch' : 'nt-img';
          // A photo resized in Notes keeps its width when copied within the app.
          const w = node.getAttribute('width') || '';
          if (node.classList.contains('nt-img') && /^\d{1,5}$/.test(w)) el.setAttribute('width', w);
          dst.appendChild(el);
          continue;
        }
        const cls = Array.from(node.classList).filter((c) => KEEP_CLASSES.has(c));
        if (cls.length) el.className = cls.join(' ');
        if (tag === 'ul' && /dash/i.test(node.className)) el.className = 'dashed';
        if (tag === 'ul' && /check|todo/i.test(node.className)) el.className = 'checklist';
        if (tag === 'li') markChecklistItem(node, el);
        if (node.getAttribute('contenteditable') === 'false' && cls.includes('nt-file')) el.setAttribute('contenteditable', 'false');
        // Audio cards keep what the editor rebuilds their player from.
        if (cls.includes('nt-audio')) {
          for (const k of ['title', 'data-duration', 'data-peaks']) if (node.hasAttribute(k)) el.setAttribute(k, node.getAttribute(k));
        }
        if (tag === 'table') el.className = ['nt-table', ...cls.filter((c) => c !== 'nt-table')].join(' ');  // and a plugin's kind of table
        if (/^(div|h1|h2|h3)$/.test(tag) && MONO_FONT.test(node.style.fontFamily || '')) el = document.createElement('pre');
      }
      if (el.tagName === 'PRE') {
        el.textContent = textWithBreaks(node).replace(JUNK_CHARS, '');
        if (!el.textContent) el.innerHTML = '<br>';
        else if (el.textContent[0] === '\n') { el.firstChild.deleteData(0, 1); el.prepend(document.createElement('br')); }  // HTML drops a newline there
        dst.appendChild(el);
        continue;
      }
      walk(node, el);
      dst.appendChild(el);
    }
  }

  // Spans, fonts and other inline wrappers: keep only what their inline style means.
  function walkStyled(node, dst) {
    const st = node.style || {};
    let outer = null;
    let inner = null;
    const wrap = (el) => { if (inner) inner.appendChild(el); else outer = el; inner = el; };
    const size = fontSizePx(st);
    if (size >= 15) { const s = document.createElement('span'); s.dataset.size = Math.round(size); wrap(s); }
    if (/^(bold|bolder|[6-9]00)$/.test(st.fontWeight || '')) wrap(document.createElement('b'));
    if (st.fontStyle === 'italic') wrap(document.createElement('i'));
    if (/underline/.test(st.textDecoration || st.textDecorationLine || '')) wrap(document.createElement('u'));
    if (/line-through/.test(st.textDecoration || st.textDecorationLine || '')) wrap(document.createElement('s'));
    if (MONO_FONT.test(st.fontFamily || '') || node.tagName === 'TT') {
      const m = document.createElement('span');
      m.style.fontFamily = 'var(--mono-font)';
      wrap(m);
    }
    if (!outer) { walk(node, dst); return; }
    walk(node, inner);
    dst.appendChild(outer);
  }

  function textWithBreaks(node) {
    let out = '';
    node.childNodes.forEach((c) => {
      if (c.nodeType === 3) out += c.nodeValue;
      else if (c.nodeName === 'BR') out += '\n';
      else if (c.nodeType === 1) out += textWithBreaks(c) + (/^(DIV|P|LI)$/.test(c.nodeName) ? '\n' : '');
    });
    return out.replace(/\n$/, '');
  }

  // Checklist items arrive as <li><input type="checkbox" checked>…, or with checked/done classes and attributes.
  function markChecklistItem(src, li) {
    if (src.getAttribute('data-checked') === 'true') { li.setAttribute('data-checked', 'true'); li.dataset.cl = '1'; return; }
    const box = src.querySelector('input[type="checkbox"]');
    const cls = src.className || '';
    const aria = src.getAttribute('aria-checked') || src.getAttribute('data-checked');
    if (box || /check|todo|task/i.test(cls) || aria !== null) {
      li.dataset.cl = '1';
      if ((box && (box.checked || box.hasAttribute('checked'))) || /\b(checked|done|complete)/i.test(cls) || aria === 'true') {
        li.setAttribute('data-checked', 'true');
      }
    }
  }

  // Apple writes titles as <div><b><span style="font-size: 24px">…</span></b></div>; turn those into real headings.
  function fixHeadings(root) {
    for (const block of Array.from(root.querySelectorAll('div'))) {
      const sized = Array.from(block.querySelectorAll('[data-size]'));
      if (!sized.length || block.querySelector('div, table, ul, ol, img')) continue;
      const text = block.textContent.trim();
      const sizedText = sized.map((s) => s.textContent).join('').trim();
      if (!text || text !== sizedText) continue;
      const size = Math.max(...sized.map((s) => +s.dataset.size));
      const tag = size >= 22 ? 'h1' : size >= 17 ? 'h2' : null;
      if (!tag) continue;
      const h = document.createElement(tag);
      h.innerHTML = block.innerHTML;
      // Headings are bold already; drop the redundant <b>.
      h.querySelectorAll('b').forEach((b) => b.replaceWith(...b.childNodes));
      block.replaceWith(h);
    }
    root.querySelectorAll('[data-size]').forEach((s) => s.replaceWith(...s.childNodes));
  }

  function fixLists(root) {
    root.querySelectorAll('ul, ol').forEach((list) => {
      const items = Array.from(list.children).filter((c) => c.tagName === 'LI');
      if (items.length && items.some((li) => li.dataset.cl)) {
        const ul = list.tagName === 'UL' ? list : document.createElement('ul');
        if (ul !== list) { while (list.firstChild) ul.appendChild(list.firstChild); list.replaceWith(ul); }
        ul.className = 'checklist';
      }
    });
    // An item is one line: the lines other editors put in it (Google Docs: <li><p>) become its text, with a break
    // between them. A list in an item goes after it, as in the editor.
    for (const li of root.querySelectorAll('li')) {
      for (const el of Array.from(li.querySelectorAll('div, h1, h2, h3, pre')).reverse()) {
        if (el.closest('li') !== li || el.closest('table, .nt-block') || el.className) continue;
        const text = (n) => n && (n.nodeType !== 3 || n.nodeValue.trim()) && !/^(BR|UL|OL)$/.test(n.nodeName);
        if (text(el.previousSibling)) el.before(document.createElement('br'));
        if (text(el.nextSibling)) el.after(document.createElement('br'));
        el.replaceWith(...el.childNodes);
      }
      for (const list of Array.from(li.children).filter((c) => /^(UL|OL)$/.test(c.tagName)).reverse()) li.after(list);
      while (li.lastChild && li.lastChild.nodeType === 3 && !li.lastChild.nodeValue.trim()) li.lastChild.remove();
      if (!li.firstChild) li.innerHTML = '<br>';
    }
    root.querySelectorAll('ul, ol').forEach((list) => list.childNodes.forEach((n) => { if (n.nodeType === 3 && !n.nodeValue.trim()) n.remove(); }));
    root.querySelectorAll('li[data-cl]').forEach((li) => li.removeAttribute('data-cl'));
  }

  // Make every pasted table a clean grid: one tbody, equal column counts, no empty cells, unwrapped single divs.
  function fixTables(root) {
    root.querySelectorAll('table').forEach((table) => {
      const rows = Array.from(table.querySelectorAll('tr')).filter((tr) => tr.closest('table') === table);
      if (!rows.length) { table.remove(); return; }
      const tbody = document.createElement('tbody');
      const cols = Math.max(...rows.map((tr) => Array.from(tr.children).filter((c) => c.tagName === 'TD').length), 1);
      for (const tr of rows) {
        const row = document.createElement('tr');
        const cells = Array.from(tr.children).filter((c) => c.tagName === 'TD');
        for (let i = 0; i < cols; i++) {
          const td = cells[i] || document.createElement('td');
          // Trim trailing empty lines Apple leaves in cells.
          while (td.lastChild && ((td.lastChild.nodeType === 3 && !td.lastChild.nodeValue.trim()) ||
            (td.lastChild.nodeName === 'DIV' && !td.lastChild.textContent.trim() && !td.lastChild.querySelector('img')))) {
            td.lastChild.remove();
          }
          // A cell holding exactly one <div> is just text.
          if (td.children.length === 1 && td.firstElementChild.tagName === 'DIV' && td.childNodes.length === 1) {
            td.replaceChildren(...td.firstElementChild.childNodes);
          }
          if (!td.textContent.trim() && !td.querySelector('img')) td.innerHTML = '<br>';
          row.appendChild(td);
        }
        tbody.appendChild(row);
      }
      table.replaceChildren(tbody);
      table.className = ['nt-table', ...Array.from(table.classList).filter((c) => c !== 'nt-table' && KEEP_CLASSES.has(c))].join(' ');
    });
  }

  // Plain text from Notes and similar apps: keep lines, turn "1. " / "- " / "• " runs into real lists.
  C.plainToHtml = function (text) {
    const lines = text.replace(/\r\n?/g, '\n').replace(JUNK_CHARS, '').split('\n').map((l) => l.replace(/\s+$/, ''));
    const out = [];
    let list = null;
    const close = () => { if (list) { out.push(`</${list.split(' ')[0]}>`); list = null; } };
    for (const line of lines) {
      const num = line.match(/^\s*\d+[.)]\s+(.*)$/);
      const dash = line.match(/^\s*[-\u2013\u2014]\s+(.*)$/);
      const bullet = line.match(/^\s*[•*◦▪]\s+(.*)$/);
      const item = num || dash || bullet;
      const want = num ? 'ol' : dash ? 'ul class="dashed"' : bullet ? 'ul' : null;
      if (item) {
        if (list !== want) { close(); out.push(`<${want}>`); list = want; }
        out.push(`<li>${linkifyEscaped(N.esc(item[1].trim())) || '<br>'}</li>`);
        continue;
      }
      // A blank line between list items doesn't end the list in Notes' text.
      if (!line.trim() && list) continue;
      close();
      out.push(`<div>${line.trim() ? linkifyEscaped(N.esc(line)) : '<br>'}</div>`);
    }
    close();
    return out.join('');
  };

  // Tab-separated text (what spreadsheets and Notes put on the clipboard for tables) becomes a table.
  C.tsvToTable = function (text) {
    const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
    if (lines.length < 2 && !(lines[0] || '').includes('\t')) return null;
    const rows = lines.map((l) => l.split('\t'));
    const cols = rows[0].length;
    if (cols < 2 || rows.some((r) => r.length !== cols)) return null;
    return '<table class="nt-table"><tbody>' + rows.map((r) =>
      '<tr>' + r.map((c) => `<td>${c.trim() ? N.esc(c.trim()) : '<br>'}</td>`).join('') + '</tr>').join('') +
      '</tbody></table>';
  };

  // ----------------------------------------------------- plain text -> html

  C.textToHtml = function (text) {
    return text.replace(/\r\n?/g, '\n').split('\n')
      .map((line) => `<div>${line ? linkifyEscaped(N.esc(line)) : '<br>'}</div>`).join('');
  };

  function linkifyEscaped(s) {
    return s.replace(/\b(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, '<a href="$1">$1</a>');
  }

  // --------------------------------------------------------- markdown -> html

  function inlineMd(s) {
    // Formulas, addresses and characters after a backslash first, kept out of the way of the other rules (a_1 is no
    // italic).
    const maths = [];
    s = s.replace(/^(\s*)\\\|/, '$1|');  // a line that starts with a pipe, and is no table
    s = s.replace(/`[^`]+`|\$\$([^$]+)\$\$|\$([^\s$](?:[^$]*[^\s$])?)\$(?!\d)|\\([\\`*_~[\]$<>#+\-.)])|(?<![\w([])(https?:\/\/[^\s<]*[^\s<.,;:!?)\]'"*_~\\|])/g, (m, block, inl, escaped, url) => {
      if (m[0] === '`') return m;
      if (url) maths.push(`<a href="${N.esc(url)}">${N.esc(url)}</a>`);
      else maths.push(escaped ? N.esc(escaped) : C.formulaHtml((block || inl).trim(), !!block));
      return `\u0000${maths.length - 1}\u0000`;
    });
    s = N.esc(s);
    s = s.replace(/`([^`]+)`/g, '<span style="font-family: var(--mono-font)">$1</span>');
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img class="nt-img" src="$2" alt="$1">');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
    s = s.replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (m, a, b) => `<b>${a || b}</b>`);
    s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>');
    s = s.replace(/(^|\W)_([^_\s][^_]*)_(?=\W|$)/g, '$1<i>$2</i>');
    s = s.replace(/~~([^~]+)~~/g, '<s>$1</s>');
    s = s.replace(/&lt;u&gt;(.*?)&lt;\/u&gt;/g, '<u>$1</u>');
    for (let i = 0; i < 2; i++) s = s.replace(/&lt;(sup|sub|b|i)&gt;(.*?)&lt;\/\1&gt;/g, '<$1>$2</$1>');  // one in another too
    if (!/<a /.test(s)) s = linkifyEscaped(s);
    // eslint-disable-next-line no-control-regex -- NUL characters mark where a formula goes (above)
    return s.replace(/\u0000(\d+)\u0000/g, (m, i) => maths[+i]);
  }

  // A table row's cells: split at the pipes that aren't escaped, with \| and \\ read back as | and \.
  function splitCells(row) {
    const cells = [''];
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '\\' && (row[i + 1] === '|' || row[i + 1] === '\\')) cells[cells.length - 1] += row[++i];
      else if (ch === '|') cells.push('');
      else cells[cells.length - 1] += ch;
    }
    return cells.map((c) => c.trim());
  }

  // Takes the first list off the items: up to one of another kind, or one further out; items further in become a
  // list next to them, as the editor nests them.
  function listHtml(items) {
    const { kind, indent } = items[0];
    const tag = kind === 'numbered' ? 'ol' : 'ul';
    let html = `<${tag}${kind === 'numbered' ? '' : ` class="${kind}"`}>`;
    while (items.length && items[0].indent > indent - 2) {
      if (items[0].indent >= indent + 2) { html += listHtml(items); continue; }
      if (items[0].kind !== kind) break;
      const it = items.shift();
      html += `<li${it.checked ? ' data-checked="true"' : ''}>${it.text.split('\n').map(inlineMd).join('<br>') || '<br>'}</li>`;
    }
    return `${html}</${tag}>`;
  }

  C.markdownToHtml = function (md) {
    const lines = md.replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      let m;
      if (/^```/.test(line)) {
        const buf = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
        i++;
        out.push(`<pre>${N.esc(buf.join('\n'))}</pre>`);
        continue;
      }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        out.push('<hr>');
        i++;
        continue;
      }
      if ((m = line.match(/^(#{1,6})\s+(.*)$/))) {
        const tag = m[1].length === 1 ? 'h1' : m[1].length === 2 ? 'h2' : 'h3';
        out.push(`<${tag}>${inlineMd(m[2])}</${tag}>`);
        i++;
        continue;
      }
      if (/^\s*>/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
        const blocks = buf.some((l) => /^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|```|>|\|)/.test(l));  // headings, lists... in the quote
        out.push(`<blockquote>${blocks ? C.markdownToHtml(buf.join('\n')) : buf.map(inlineMd).join('<br>')}</blockquote>`);
        continue;
      }
      if (/^\s*\|.*\|\s*$/.test(line)) {
        const rows = [];
        let headed = false;
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
          const cells = splitCells(lines[i].trim().slice(1, -1));
          if (rows.length !== 1 || headed || !cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
          else headed = true;  // only the line under the first row; a row of dashes further on is text
          i++;
        }
        out.push('<table class="nt-table"><tbody>' + rows.map((r) =>
          '<tr>' + r.map((c) => `<td>${inlineMd(c) || '<br>'}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
        continue;
      }
      if (/^(\s*)([-*+]|\d+[.)])\s+(.*)$/.test(line)) {
        const items = [];
        while (i < lines.length) {
          m = lines[i].match(/^(\s*)([-*+]|\d+[.)])(?:\s+(.*))?$/);
          if (!m && /^\s{2,}\S/.test(lines[i])) { items[items.length - 1].text += `\n${lines[i++].trim()}`; continue; }  // a break in an item
          if (!m) break;
          let text = m[3] || '';
          let checked = null;
          const cb = text.match(/^\[( |x|X)\](?:\s+(.*))?$/);
          if (cb) { checked = cb[1] !== ' '; text = cb[2] || ''; }
          const kind = cb ? 'checklist' : /\d/.test(m[2]) ? 'numbered' : m[2] === '-' ? 'dashed' : 'bullet';
          items.push({ text, checked, kind, indent: m[1].replace(/\t/g, '    ').length });
          i++;
        }
        while (items.length) out.push(listHtml(items));
        continue;
      }
      out.push(line.trim() ? `<div>${inlineMd(line)}</div>` : '<div><br></div>');
      i++;
    }
    return out.join('');
  };

  // --------------------------------------------------------- html -> markdown

  C.toMarkdown = function (root) {
    const blocks = [];
    for (const node of Array.from(root.childNodes)) blocks.push(blockMd(node, 0));
    return blocks.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  };

  // Text that would read back as something else gets backslashes; other text stays as it was typed.
  function escapeMd(text, node) {
    if (!/[\\`*_~[\]$<]/.test(text)) return text;
    const probe = document.createElement('div');
    probe.innerHTML = inlineMd(text);
    const inEmphasis = node.parentElement && node.parentElement.closest('b, strong, i, em, s, strike, del, a');
    if (probe.textContent === text && !probe.querySelector('.nt-math, img') && !(inEmphasis && /[*_~[\]]/.test(text))) return text;
    return text.replace(/[\\`*_~[\]$<]/g, '\\$&');
  }

  // A line of text that starts like a heading, a list, a quote, a table or a divider.
  const escapeLine = (line) => line.replace(/^(\s*)(?=(?:[-*+]|#{1,6})(?:\s|$)|>|\||(?:-{3,}|\*{3,}|_{3,})\s*$)/, '$1\\')
    .replace(/^(\s*\d+)(?=[.)](?:\s|$))/, '$1\\');

  // Asterisks that touch others can't be told apart: then the look is written as a tag.
  const EMPHASIS = 'b, strong, i, em';
  function touches(node) {
    const inner = node.querySelector(EMPHASIS);
    if (inner && inner.textContent !== node.textContent) return true;
    return [node.previousSibling, node.nextSibling].some((n) => n && n.nodeType === 1 && (n.matches(EMPHASIS) || n.querySelector(EMPHASIS)));
  }
  const emphasis = (node, text, mark, tag) => (text.trim() && touches(node) ? `<${tag}>${text}</${tag}>` : wrap(text, mark));

  function inline(node) {
    if (node.nodeType === 3) return escapeMd(node.nodeValue.replace(/\u00a0/g, ' '), node);
    if (node.nodeType !== 1) return '';
    const inner = () => Array.from(node.childNodes).map(inline).join('');
    if (node.classList.contains('nt-math')) {
      const tex = node.getAttribute('data-tex') || '';
      return node.getAttribute('data-display') === 'true' ? `$$${tex}$$` : `$${tex}$`;
    }
    switch (node.tagName) {
      case 'B': case 'STRONG': return emphasis(node, inner(), '**', 'b');
      case 'I': case 'EM': return emphasis(node, inner(), '*', 'i');
      case 'S': case 'STRIKE': case 'DEL': return wrap(inner(), '~~');
      case 'U': return `<u>${inner()}</u>`;
      case 'SUP': return `<sup>${inner()}</sup>`;
      case 'SUB': return `<sub>${inner()}</sub>`;
      case 'A': if (C.noteIdOf(node) != null) return `[[${node.textContent}]]`;
        if (/^https?:/.test(node.textContent) && node.textContent === node.getAttribute('href')) return node.textContent;
        return node.classList.contains('nt-file')
        ? `[${node.querySelector('.nt-file-name')?.textContent || node.getAttribute('title') || 'Attachment'}](${node.getAttribute('href')})`
        : `[${inner()}](${node.getAttribute('href')})`;
      case 'IMG': return `![](${node.getAttribute('src')})`;
      case 'BR': return '\n';
      case 'DIV': case 'LI': case 'H1': case 'H2': case 'H3': case 'PRE': case 'BLOCKQUOTE': return `${inner()}\n`;  // lines in a table cell
      default: return inner();
    }
  }

  const wrap = (s, m) => (s.trim() ? s.replace(/^(\s*)(.*?)(\s*)$/s, `$1${m}$2${m}$3`) : s);

  function listMd(list, depth) {
    const kind = list.tagName === 'OL' ? 'numbered' : list.classList.contains('checklist') ? 'checklist' : 'bullet';
    let n = 0;
    return Array.from(list.children).map((li) => {
      if (li.tagName !== 'LI') return listMd(li, depth + 1);  // the editor nests a list next to the items
      const nested = Array.from(li.children).filter((c) => c.tagName === 'UL' || c.tagName === 'OL');
      const text = Array.from(li.childNodes).filter((c) => !nested.includes(c)).map(inline).join('').trim();
      const marker = kind === 'numbered' ? `${++n}.` : kind === 'checklist'
        ? (li.getAttribute('data-checked') === 'true' ? '- [x]' : '- [ ]') : '-';
      return '  '.repeat(depth) + marker + ' ' + text.replace(/\n+/g, `\n${'  '.repeat(depth + 1)}`) +
        nested.map((l) => '\n' + listMd(l, depth + 1)).join('');
    }).join('\n');
  }

  // A table cell on one line, its backslashes and pipes escaped so they read back as text (splitCells).
  const cellMd = (s) => s.trim().replace(/\n+/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').trim();

  function blockMd(node, depth) {
    if (node.nodeType === 3) return node.nodeValue.trim() ? escapeLine(escapeMd(node.nodeValue, node)) : '';
    if (node.nodeType !== 1) return '';
    const text = () => Array.from(node.childNodes).map(inline).join('');
    // Lines in a quote or a toggle: each on its own.
    const lines = () => {
      const out = [];
      const texts = new Set();
      let run = null;
      for (const n of node.childNodes) {
        if (n.nodeType === 1 && n.matches(LINES)) { out.push(blockMd(n, depth).trim()); run = null; continue; }
        if (run === null) { run = out.length; out.push(''); }
        out[run] += inline(n);
        texts.add(run);
      }
      return out.map((t, i) => (texts.has(i) ? t.split('\n').map(escapeLine).join('\n') : t)).join('\n');
    };
    // A plugin block exports its fallback, as a paragraph of its own (never the plugin's view).
    if (node.classList.contains('nt-block')) {
      const fb = node.querySelector(':scope > .nt-block-fallback');
      const t = fb ? Array.from(fb.childNodes).map(inline).join('').trim() : '';
      return t ? t + '\n' : '';
    }
    switch (node.tagName) {
      case 'H1': case 'H2': case 'H3': {
        const t = text().replace(/\s*\n\s*/g, ' ').trim();  // a heading is one line in Markdown
        return t ? `${'#'.repeat(Number(node.tagName[1]))} ${t}\n` : '';
      }
      case 'PRE': return '```\n' + textWithBreaks(node) + '\n```\n';
      case 'HR': return '\n---\n';
      case 'BLOCKQUOTE': return lines().split('\n').map((l) => '> ' + l).join('\n') + '\n';
      case 'UL': case 'OL': return listMd(node, depth) + '\n';
      case 'TABLE': {
        const rows = Array.from(node.querySelectorAll('tr')).map((tr) =>
          Array.from(tr.children).map((td) => cellMd(inline(td))));
        if (!rows.length) return '';
        const cols = Math.max(...rows.map((r) => r.length));
        const line = (r) => '| ' + Array.from({ length: cols }, (_, k) => r[k] || '').join(' | ') + ' |';
        return [line(rows[0]), '| ' + Array(cols).fill('---').join(' | ') + ' |', ...rows.slice(1).map(line)].join('\n') + '\n';
      }
      default: {
        const t = lines();
        return t === '\n' ? '' : t;
      }
    }
  }
})(window.N = window.N || {});
