// Imports a Google Takeout export of Keep (the "Keep" folder: one .json per note) into a new folder.
// Checklists stay checklists, labels become #tags, pictures come along, trashed notes are left out.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const seconds = (usec) => (Number(usec) > 0 ? Number(usec) / 1e6 : null);

function noteHtml(note, pictures) {
  const parts = [];
  if (note.textContent) parts.push(...note.textContent.split('\n').map((l) => `<div>${esc(l) || '<br>'}</div>`));
  if (Array.isArray(note.listContent) && note.listContent.length) {
    parts.push('<ul class="checklist">' + note.listContent.map((item) =>
      `<li${item.isChecked ? ' data-checked="true"' : ''}>${esc(item.text || '') || '<br>'}</li>`).join('') + '</ul>');
  }
  for (const a of note.attachments || []) {
    const file = pictures.get(String(a.filePath || '').toLowerCase());
    if (file && /^image\//.test(a.mimetype || '')) parts.push(`<div><img class="nt-img" src="data:${esc(a.mimetype)};base64,${file.base64}" alt=""></div>`);
  }
  const labels = (note.labels || []).map((l) => '#' + String(l.name || '').trim().replace(/\s+/g, '-')).filter((t) => t.length > 1);
  if (labels.length) parts.push(`<div><br></div><div>${esc(labels.join(' '))}</div>`);
  return parts.join('');
}

cahier.commands.register('import', async () => {
  const picked = await cahier.files.pickFolder({ title: 'Choose the Keep Folder of Your Google Takeout Export' });
  if (!picked) return;
  const pictures = new Map(picked.files.filter((f) => f.base64).map((f) => [f.name.toLowerCase(), f]));
  const notes = [];
  for (const f of picked.files.filter((x) => /\.json$/i.test(x.name) && typeof x.text === 'string')) {
    let note;
    try {
      note = JSON.parse(f.text);
    } catch (err) {  // a .json that isn't a Keep note (Takeout puts others next to them): skip it
      continue;
    }
    if (note && typeof note === 'object' && ('textContent' in note || 'listContent' in note) && !note.isTrashed) notes.push(note);
  }
  if (!notes.length) {
    await cahier.ui.toast('No Keep notes in that folder');
    return;
  }
  const folder = await cahier.folders.create('Google Keep');
  for (const note of notes) {
    await cahier.notes.create({
      title: note.title || (note.textContent || '').split('\n')[0].slice(0, 80) || 'Keep note',
      html: noteHtml(note, pictures),
      folderId: folder,
      createdAt: seconds(note.createdTimestampUsec),
      updatedAt: seconds(note.userEditedTimestampUsec),
    });
  }
  await cahier.ui.toast(`Imported ${notes.length} ${notes.length === 1 ? 'note' : 'notes'} from Google Keep`);
});
