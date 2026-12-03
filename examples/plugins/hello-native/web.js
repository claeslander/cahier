// The web part of a native plugin: sandboxed like any web plugin, and able to call its own Python side.
cahier.commands.register('hello', async () => {
  const text = await cahier.native.call('greet', 'there');
  await cahier.ui.toast(text);
});
