// Imports a Notion export ("Markdown & CSV", unzipped). Notion names every page and folder
// "Title <32 hex digits>"; the digits are dropped. Subpages sit in a folder named like their parent page,
// which becomes a folder here. Databases (.csv) become a note with a table.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
const clean = (name) => name.replace(/\s+[0-9a-f]{32}(?=\.\w+$|$)/i, '').trim();
const stem = (name) => clean(name).replace(/\.(md|csv)$/i, '');

function resolve(dir, target) {
  const parts = dir ? dir.split('/') : [];
  for (const p of decodeURIComponent(target).split('/')) {
    if (p === '..') parts.pop();
    else if (p && p !== '.') parts.push(p);
  }
  return parts.join('/');
}

// Pictures by their path in the export become embedded; links to other pages keep their text.
function convert(text, dir, byPath) {
  return text
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (m, alt, target) => {
      if (/^https?:/i.test(target)) return m;
      const file = byPath.get(resolve(dir, target));
      const ext = file ? file.name.split('.').pop().toLowerCase() : '';
      return file && file.base64 && MIME[ext] ? `![${alt}](data:${MIME[ext]};base64,${file.base64})` : `(missing picture: ${alt || target})`;
    })
    .replace(/\[([^\]]+)\]\((?!https?:)[^)]+\.(md|csv)\)/g, '$1');
}

// RFC 4180 CSV: quoted fields may hold commas, quotes ("") and line breaks.
function parseCsv(text) {
  const rows = [[]];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows[rows.length - 1].push(field); field = ''; }
    else if (c === '\n') { rows[rows.length - 1].push(field.replace(/\r$/, '')); rows.push([]); field = ''; }
    else field += c;
  }
  rows[rows.length - 1].push(field);
  return rows.filter((r) => r.some((f) => f.trim()));
}

function tableHtml(rows) {
  return '<table class="nt-table"><tbody>' + rows.map((r, i) =>
    '<tr>' + r.map((f) => `<td>${i === 0 ? `<b>${esc(f)}</b>` : esc(f) || '<br>'}</td>`).join('') + '</tr>').join('') + '</tbody></table>';
}

async function folderFor(dir, root, made) {
  let parent = root;
  let key = '';
  for (const part of dir ? dir.split('/') : []) {
    key += '/' + part;
    if (!made.has(key)) made.set(key, await cahier.folders.create(clean(part) || 'Untitled', parent));
    parent = made.get(key);
  }
  return parent;
}

cahier.commands.register('import', async () => {
  const picked = await cahier.files.pickFolder({ title: 'Choose the Unzipped Notion Export' });
  if (!picked) return;
  const byPath = new Map(picked.files.map((f) => [f.path, f]));
  const pages = picked.files.filter((f) => /\.md$/i.test(f.name) && typeof f.text === 'string');
  const tables = picked.files.filter((f) => /\.csv$/i.test(f.name) && !/_all\.csv$/i.test(f.name) && typeof f.text === 'string');
  if (!pages.length && !tables.length) {
    await cahier.ui.toast('No Notion pages in that folder');
    return;
  }
  const root = await cahier.folders.create(clean(picked.name) || 'Notion');
  const made = new Map();
  for (const f of pages) {
    const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
    await cahier.notes.create({ title: stem(f.name), markdown: convert(f.text, dir, byPath),
      folderId: await folderFor(dir, root, made), createdAt: f.modified, updatedAt: f.modified });
  }
  for (const f of tables) {
    const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
    await cahier.notes.create({ title: stem(f.name), html: tableHtml(parseCsv(f.text)),
      folderId: await folderFor(dir, root, made), createdAt: f.modified, updatedAt: f.modified });
  }
  const n = pages.length + tables.length;
  await cahier.ui.toast(`Imported ${n} ${n === 1 ? 'page' : 'pages'} from Notion`);
});
