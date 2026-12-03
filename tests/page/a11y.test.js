// Accessibility: what a screen reader needs from the page. Every control has a name, fields have
// labels, dialogs and menus say what they are.

const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

function nameOf(el) {
  const label = el.getAttribute('aria-label') || el.getAttribute('title') || '';
  const labelledby = el.getAttribute('aria-labelledby');
  const byId = labelledby ? labelledby.split(/\s+/).map((id) => (document.getElementById(id) || {}).textContent || '').join(' ') : '';
  const wrapping = el.closest('label') ? el.closest('label').textContent : '';
  const forLabel = el.id ? Array.from(document.querySelectorAll(`label[for="${CSS.escape(el.id)}"]`)).map((l) => l.textContent).join(' ') : '';
  // A field's own text (a drop-down's options) is not its name.
  const own = /^(SELECT|INPUT|TEXTAREA)$/.test(el.tagName) ? '' : el.textContent;
  return (label || byId || own || el.getAttribute('placeholder') || wrapping || forLabel || el.getAttribute('alt') || '').trim();
}

function unnamed(root, selector) {
  return Array.from(root.querySelectorAll(selector)).filter((el) => visible(el) && !nameOf(el))
    .map((el) => el.outerHTML.slice(0, 120));
}

test('every visible button in the window has a name', () => {
  eq(unnamed(document, 'button'), []);
});

test('every visible field has a name', () => {
  eq(unnamed(document, 'input:not([type="hidden"]), select, textarea'), []);
});

test('menus are menus, with named items', async () => {
  document.querySelector('[data-action="moreMenu"]').click();
  const menu = await until(() => document.querySelector('#overlay-root .menu'), 'the menu');
  eq(menu.getAttribute('role'), 'menu');
  const items = Array.from(menu.querySelectorAll('.menu-item'));
  assert(items.length > 3, 'too few items');
  eq(items.filter((i) => i.getAttribute('role') !== 'menuitem' && i.getAttribute('role') !== 'menuitemcheckbox').map((i) => i.textContent), [], 'items without a menu role');
});

test('dialogs are dialogs, with a name, and their controls are named', async () => {
  await N.app.openSettings();
  const sheet = await until(() => document.querySelector('.sheet'), 'Settings');
  eq(sheet.getAttribute('role'), 'dialog');
  assert(nameOf(sheet) || sheet.getAttribute('aria-labelledby'), 'the dialog has no name');
  for (const tab of sheet.querySelectorAll('.pref-tab')) {
    tab.click();
    eq(unnamed(sheet, 'button, input:not([type="hidden"]), select, textarea'), [], `tab ${tab.dataset.tab}`);
  }
});

test('the note list and the folder list say what they are', () => {
  assert(['listbox', 'list', 'grid'].includes(document.getElementById('note-list').getAttribute('role')), 'the note list has no list role');
  assert(['tree', 'navigation', 'list'].includes(document.getElementById('sidebar-scroll').getAttribute('role')), 'the sidebar has no role');
});

test('the editor is a named text box', () => {
  const ed = N.editor.root();
  eq(ed.getAttribute('role'), 'textbox');
  eq(ed.getAttribute('aria-multiline'), 'true');
  assert(nameOf(ed) || ed.getAttribute('aria-label'), 'the editor has no name');
});
