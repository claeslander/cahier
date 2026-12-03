// A block type: the note keeps the callout's text in the block's data and as its fallback, so the
// text stays readable, searchable and exportable without this plugin.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

cahier.commands.register('insert', async () => {
  const text = await cahier.ui.prompt('New Callout', '', { multiline: true, okLabel: 'Insert' });
  if (text) await cahier.editor.insertBlock('callout', text, text);
});

cahier.blocks.register('callout', {
  async render(src) {
    const icon = await cahier.settings.get('icon');
    const tone = (await cahier.settings.get('tone')) || 'Yellow';
    // The app sanitizes this HTML (classes and scripts go); style.css styles the block by its data-plugin.
    const colour = { Yellow: '#b98500', Blue: '#0a84ff', Green: '#28a745' }[tone] || '#b98500';
    return { html: `<div><b><span style="color: ${colour}">${esc(icon || '')}</span></b> ${esc(src)}</div>` };
  },
  edit(src) {
    return cahier.ui.prompt('Edit Callout', src, { multiline: true, okLabel: 'Save' });
  },
});
