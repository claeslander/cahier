// The two styles and the dialogs.

async function setStyle(style) {
  N.app.setSetting('style', style);
  await N.onDesktopLook(N.state.look);  // reapplies the style, as a desktop change would
  await until(() => document.documentElement.dataset.style === style, `the ${style} style`);
}

test('the System style is the default and follows the desktop', async () => {
  eq(document.documentElement.dataset.style, 'system');
  const look = N.state.look;
  assert(look && look.buttons, 'no desktop look');
  const right = Array.from(document.querySelectorAll('.editor-toolbar [data-wm-right] [data-tl]')).map((b) => b.dataset.tl);
  eq(right, look.buttons.right, 'the window buttons on the right');
  assert(document.querySelector('.toolbar .icon.sym'), 'no icons from the desktop\'s theme');
  assert(!document.querySelector('.traffic .tl'), 'traffic lights in the System style');
  assert(!document.body.classList.contains('glass'), 'a see-through sidebar in the System style');
});

test('the Classic style has the traffic lights and the drawn icons', async () => {
  await setStyle('classic');
  try {
    assert(document.querySelector('.sidebar-toolbar .traffic .tl-close'), 'no traffic lights');
    assert(!document.querySelector('.toolbar .icon.sym'), 'theme icons in the Classic style');
    assert(document.querySelector('.toolbar svg.icon'), 'no drawn icons');
  } finally {
    await setStyle('system');
  }
});

test('the lines between the panes are solid in both styles', async () => {
  for (const style of ['system', 'classic']) {
    await setStyle(style);
    for (const d of document.querySelectorAll('.divider')) {
      const base = getComputedStyle(d).backgroundColor;
      assert(/^rgb\(/.test(base), `${style}: a see-through divider base (${base})`);
    }
  }
  await setStyle('system');
});

test('a dialog moves when dragged by its title, not by its fields', async () => {
  N.ui.sheet({ title: 'Test', fields: [{ name: 'x', label: 'X' }] });
  const sheet = await until(() => document.querySelector('.sheet'), 'the dialog');
  const title = sheet.querySelector('.sheet-title');
  const r = title.getBoundingClientRect();
  const fire = (el, type, x, y) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }));
  fire(title, 'mousedown', r.left + 4, r.top + 4);
  fire(document, 'mousemove', r.left + 104, r.top + 54);
  fire(document, 'mouseup', r.left + 104, r.top + 54);
  eq(sheet.style.translate, '100px 50px');
  const input = sheet.querySelector('input');
  const ir = input.getBoundingClientRect();
  fire(input, 'mousedown', ir.left + 2, ir.top + 2);
  fire(document, 'mousemove', ir.left + 300, ir.top + 300);
  fire(document, 'mouseup', ir.left + 300, ir.top + 300);
  eq(sheet.style.translate, '100px 50px', 'dragging from a field moved it');
});

test('a long dialog keeps its buttons inside the window', async () => {
  await N.commands.run('app.shortcuts');
  const sheet = await until(() => document.querySelector('.sheet'), 'the dialog');
  const button = Array.from(sheet.querySelectorAll('.push-btn')).pop();
  assert(button.getBoundingClientRect().bottom <= window.innerHeight, 'the Done button is outside the window');
});

test('Settings has a Plugins tab and a tab for a plugin\'s settings', async () => {
  await N.app.openSettings();
  const tabs = await until(() => Array.from(document.querySelectorAll('.pref-tab')).map((t) => t.dataset.tab), 'Settings');
  assert(tabs.includes('plugins'), tabs.join());
  assert(tabs.includes('plugin:org.cahier.example.callouts'), tabs.join());
});
