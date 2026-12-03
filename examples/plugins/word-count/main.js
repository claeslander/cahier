// A command that reads the open note (permission notes:read) and shows a message.
cahier.commands.register('count', async () => {
  const text = await cahier.editor.getText();
  const words = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  const chars = text.replace(/\s/g, '').length;
  await cahier.ui.toast(`${words} ${words === 1 ? 'word' : 'words'}, ${chars} characters`);
});
