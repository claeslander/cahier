// Imports an Obsidian vault (or any folder of Markdown files) into a new folder: subfolders become
// folders, front matter tags become #tags, ![[pictures]] are embedded, each note keeps its file's date.

const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };

// "---\ntags: [a, b]\n---\nbody" -> { tags: ['a', 'b'], body }. Only the tags are used.
function frontMatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { tags: [], body: text };
  const tags = [];
  const inline = m[1].match(/^tags:\s*\[([^\]]*)\]/m) || m[1].match(/^tags:\s*([^\n[]+)$/m);
  if (inline) tags.push(...inline[1].split(/[,\s]+/));
  const block = m[1].match(/^tags:\s*\n((?:\s*-\s*.+\n?)+)/m);
  if (block) tags.push(...block[1].split('\n').map((l) => l.replace(/^\s*-\s*/, '')));
  return { tags: tags.map((t) => t.trim().replace(/^#/, '')).filter(Boolean), body: text.slice(m[0].length) };
}

function pictureUri(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  return `data:${MIME[ext]};base64,${file.base64}`;
}

// Obsidian's own syntax -> plain Markdown: ![[picture.png]] -> an embedded picture, [[Note|shown]] -> "shown".
function convert(body, pictures) {
  return body
    .replace(/!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g, (m, target) => {
      const file = pictures.get(target.split('/').pop().toLowerCase());
      return file ? `![${file.name}](${pictureUri(file)})` : `(missing picture: ${target})`;
    })
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, (m, target) => target.split('#')[0].split('/').pop());
}

async function folderFor(path, root, made) {
  const parts = path.split('/').slice(0, -1);
  let parent = root;
  let key = '';
  for (const part of parts) {
    key += '/' + part;
    if (!made.has(key)) made.set(key, await cahier.folders.create(part, parent));
    parent = made.get(key);
  }
  return parent;
}

cahier.commands.register('import', async () => {
  const picked = await cahier.files.pickFolder({ title: 'Choose an Obsidian Vault or a Folder of Markdown Files' });
  if (!picked) return;
  const notes = picked.files.filter((f) => /\.(md|markdown)$/i.test(f.name) && typeof f.text === 'string');
  if (!notes.length) {
    await cahier.ui.toast('No Markdown files in that folder');
    return;
  }
  const pictures = new Map(picked.files.filter((f) => PICTURE.test(f.name) && f.base64).map((f) => [f.name.toLowerCase(), f]));
  const root = await cahier.folders.create(picked.name);
  const made = new Map();
  for (const file of notes) {
    const { tags, body } = frontMatter(file.text);
    const tagLine = tags.length ? '\n\n' + tags.map((t) => '#' + t.replace(/\s+/g, '-')).join(' ') : '';
    await cahier.notes.create({
      title: file.name.replace(/\.(md|markdown)$/i, ''),
      markdown: convert(body, pictures) + tagLine,
      folderId: await folderFor(file.path, root, made),
      createdAt: file.modified,
      updatedAt: file.modified,
    });
  }
  await cahier.ui.toast(`Imported ${notes.length} ${notes.length === 1 ? 'note' : 'notes'} into “${picked.name}”`);
});
