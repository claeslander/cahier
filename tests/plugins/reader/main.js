// Everything the permission to read notes gives: nothing in it may come from a locked note (privacy-matrix.test.js).
cahier.commands.register('read', async () => {
  const out = {};
  const attempt = async (name, fn) => { try { out[name] = await fn(); } catch (e) { out[name] = `refused: ${e.message || e}`; } };
  await attempt('list', () => cahier.notes.list());
  await attempt('search', () => cahier.notes.search('GEHEIMWOORD'));
  await attempt('open note', () => cahier.editor.noteId());
  await attempt('text', () => cahier.editor.getText());
  await attempt('selection', () => cahier.editor.getSelection());
  for (let id = 1; id <= 12; id++) await attempt(`note ${id}`, () => cahier.notes.get(id));
  return out;
});
