// The page's foundations: the bridge, the security policy, the registries and the sanitizer.

test('the bridge token is not visible to page scripts', () => {
  eq(typeof window.__bridgeToken, 'undefined');
});

test('the security policy blocks inline scripts', () => {
  const s = document.createElement('script');
  s.textContent = 'window.__inlineRan = 1';
  document.body.appendChild(s);
  assert(window.__inlineRan !== 1, 'an inline script ran');
});

test('the bridge answers the page', async () => {
  const data = await N.call('bootstrap');
  assert(data.version, 'no version');
  assert(data.notes.length >= 2, 'the fixture notes are missing');
});

test('shortcuts run commands, and never plain typing', () => {
  const key = (o) => Object.assign({ ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, code: '', key: '' }, o);
  eq((N.keymap.match(key({ ctrlKey: true, shiftKey: true, code: 'Digit7', key: '&' }), {}) || {}).id, 'list.bullet');
  eq((N.keymap.match(key({ ctrlKey: true, code: 'KeyN', key: 'n' }), {}) || {}).id, 'note.new');
  eq(N.keymap.match(key({ ctrlKey: true, key: 'a' }), { inEditor: true }), null, 'Ctrl+A in the editor is the editor\'s');
  eq(N.keymap.match(key({ key: 'n' }), {}), null, 'a plain letter');
});

test('menus put contributed items in their slot and drop them again', () => {
  N.menus.contribute('test-menu', [{ label: 'Extra' }], 'test-source');
  eq(N.menus.build('test-menu', ['a', N.menus.SLOT, 'b']).map((i) => i.label || i), ['a', '-', 'Extra', '-', 'b']);
  N.menus.unregisterSource('test-source');
  eq(N.menus.build('test-menu', ['a', N.menus.SLOT, 'b']), ['a', 'b']);
});

test('the sanitizer keeps valid plugin blocks and strips scripts and handlers', () => {
  const out = N.convert.sanitize('<div class="nt-block" data-plugin="org.x.y" data-type="d" data-src="A-->B" onclick="x()"><b>fb</b><script>bad()</script></div>');
  assert(out.includes('data-plugin="org.x.y"'), out);
  assert(!/onclick|<script/.test(out), out);
  eq(N.convert.sanitize('<div class="nt-block" data-plugin="../x" data-type="d">text</div>'), 'text');
});

test('a block exports its fallback to Markdown, on its own line', () => {
  const root = document.createElement('div');
  root.innerHTML = '<div>Before</div><div class="nt-block" data-plugin="org.x.y" data-type="d"><div class="nt-block-view">VIEW</div><div class="nt-block-fallback">Fallback</div></div>';
  const md = N.convert.toMarkdown(root);
  assert(md.includes('Before\nFallback'), JSON.stringify(md));
  assert(!md.includes('VIEW'), 'the view was exported');
});

test('Markdown tables keep pipes and backslashes in their cells, both ways', () => {
  const div = document.createElement('div');
  div.innerHTML = '<table class="nt-table"><tbody><tr><td>a|b</td><td>c\\</td></tr><tr><td>x\\|y</td><td>z</td></tr></tbody></table>';
  const md = N.convert.toMarkdown(div);
  eq(md, '| a\\|b | c\\\\ |\n| --- | --- |\n| x\\\\\\|y | z |\n');
  const back = document.createElement('div');
  back.innerHTML = N.convert.markdownToHtml(md);
  eq(Array.from(back.querySelectorAll('td')).map((td) => td.textContent), ['a|b', 'c\\', 'x\\|y', 'z']);
});
