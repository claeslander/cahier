// Imports Evernote export files (.enex). Each file becomes a folder named after it. A note's content is
// ENML (HTML with a few Evernote elements): checkboxes become ☐ and ☑, pictures (en-media, found by the
// MD5 hash of their data) are embedded, other attachments are named.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// "20230115T101500Z" -> seconds since 1970, or null.
function enexDate(s) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec((s || '').trim());
  return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000 : null;
}

// MD5 (RFC 1321) of bytes, as hex: Evernote names a resource by the MD5 of its data.
function md5(bytes) {
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
  const R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const len = bytes.length;
  const words = new Uint32Array((((len + 8) >>> 6) + 1) * 16);
  for (let i = 0; i < len; i++) words[i >> 2] |= bytes[i] << ((i % 4) * 8);
  words[len >> 2] |= 0x80 << ((len % 4) * 8);
  words[words.length - 2] = (len * 8) >>> 0;
  words[words.length - 1] = Math.floor((len * 8) / 2 ** 32);
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let off = 0; off < words.length; off += 16) {
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let i = 0; i < 64; i++) {
      let f;
      let g;
      if (i < 16) { f = (b & c) | (~b & d); g = i; } else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; } else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; } else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const s = R[(i >> 4) * 4 + (i % 4)];
      const x = (a + f + K[i] + words[off + g]) >>> 0;
      a = d; d = c; c = b;
      b = (b + ((x << s) | (x >>> (32 - s)))) >>> 0;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  return [a0, b0, c0, d0].map((w) => Array.from({ length: 4 }, (_, i) => ((w >>> (i * 8)) & 255).toString(16).padStart(2, '0')).join('')).join('');
}

function bytesOf(base64) {
  const bin = atob(base64.replace(/\s+/g, ''));
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
}

function noteHtml(noteEl) {
  const resources = new Map();
  for (const r of noteEl.querySelectorAll('resource')) {
    const data = (r.querySelector('data') || {}).textContent || '';
    const mime = (r.querySelector('mime') || {}).textContent || '';
    const name = (r.querySelector('resource-attributes file-name') || {}).textContent || 'attachment';
    if (data) resources.set(md5(bytesOf(data)), { data: data.replace(/\s+/g, ''), mime, name });
  }
  const content = (noteEl.querySelector('content') || {}).textContent || '';
  // ENML is XHTML, but may hold HTML entities XML doesn't know: parse it as HTML, after writing its
  // self-closing Evernote elements out in full (HTML ignores the "/" on unknown elements).
  const markup = content.replace(/<\?xml[^>]*\?>|<!DOCTYPE[^>]*>/g, '').replace(/<(en-todo|en-media)([^>]*?)\s*\/>/g, '<$1$2></$1>');
  const doc = new DOMParser().parseFromString(markup, 'text/html');
  const root = doc.querySelector('en-note') || doc.body;
  for (const todo of root.querySelectorAll('en-todo')) todo.replaceWith(doc.createTextNode(todo.getAttribute('checked') === 'true' ? '☑ ' : '☐ '));
  for (const media of root.querySelectorAll('en-media')) {
    const res = resources.get((media.getAttribute('hash') || '').toLowerCase());
    let el;
    if (res && /^image\/(png|jpeg|gif|webp)$/.test(res.mime)) {
      el = doc.createElement('img');
      el.className = 'nt-img';
      el.setAttribute('src', `data:${res.mime};base64,${res.data}`);
    } else {
      el = doc.createElement('div');
      el.textContent = `(attachment: ${res ? res.name : 'not in the export'})`;
    }
    media.replaceWith(el);
  }
  const tags = Array.from(noteEl.querySelectorAll('tag')).map((t) => '#' + t.textContent.trim().replace(/\s+/g, '-')).filter((t) => t.length > 1);
  return root.innerHTML + (tags.length ? `<div><br></div><div>${esc(tags.join(' '))}</div>` : '');
}

cahier.commands.register('import', async () => {
  const files = await cahier.files.pick({ title: 'Choose Evernote Export Files (.enex)' });
  if (!files || !files.length) return;
  let count = 0;
  for (const file of files.filter((f) => /\.enex$/i.test(f.name) && typeof f.text === 'string')) {
    const xml = new DOMParser().parseFromString(file.text, 'application/xml');
    if (xml.querySelector('parsererror')) {
      await cahier.ui.toast(`${file.name} isn't a readable Evernote export`);
      continue;
    }
    const notes = Array.from(xml.querySelectorAll('note'));
    if (!notes.length) continue;
    const folder = await cahier.folders.create(file.name.replace(/\.enex$/i, ''));
    for (const n of notes) {
      await cahier.notes.create({
        title: ((n.querySelector('title') || {}).textContent || 'Evernote note').trim(),
        html: noteHtml(n),
        folderId: folder,
        createdAt: enexDate((n.querySelector('created') || {}).textContent),
        updatedAt: enexDate((n.querySelector('updated') || {}).textContent),
      });
      count++;
    }
  }
  await cahier.ui.toast(count ? `Imported ${count} ${count === 1 ? 'note' : 'notes'} from Evernote` : 'No Evernote notes in those files');
});
