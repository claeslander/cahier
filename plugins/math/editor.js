// The Math plugin in the editor: typing $x^2$ or \pi, Ctrl+M and the slash commands, and the formula
// editor that a click on a formula opens. Uses the editor's own tools (N.editor.internals), which only
// trusted page code gets.
(function (N) {
  const M = N.math;
  const X = N.editor.internals;
  const { rangeInEditor, closestIn, blockOf, placeCaret, placeCaretAtStart, sel, ensureSelection, BLOCK_RE } = X;

  // "\pi" before the caret becomes "π" when a space or Enter follows (M.SYMBOLS).
  function symbolBeforeCaret() {
    const r = rangeInEditor();
    if (!r || !r.collapsed || r.startContainer.nodeType !== 3 || closestIn(r.startContainer, 'pre, a, .nt-math')) return false;
    const node = r.startContainer;
    if (insideDollars(r)) return false;  // TeX of a formula being typed stays as typed
    const m = node.nodeValue.slice(0, r.startOffset).match(/(^|[^\\\p{L}])\\([A-Za-z]+)$/u);
    const symbol = m && Object.prototype.hasOwnProperty.call(N.math.SYMBOLS, m[2]) && N.math.SYMBOLS[m[2]];
    if (!symbol) return false;
    const word = document.createRange();
    word.setStart(node, r.startOffset - m[2].length - 1);
    word.setEnd(node, r.startOffset);
    sel().removeAllRanges();
    sel().addRange(word);
    document.execCommand('insertText', false, symbol);
    return true;
  }

  // Whether the caret is after an opening "$" on its line that isn't closed yet.
  function insideDollars(r) {
    const block = blockOf(r.startContainer);
    const pre = document.createRange();
    pre.setStart(block || X.root(), 0);
    pre.setEnd(r.startContainer, r.startOffset);
    // "\$" is a dollar sign; "$$" opens or closes like one "$".
    return (pre.toString().replace(/\\\$/g, '').replace(/\$\$/g, '$').match(/\$/g) || []).length % 2 === 1;
  }

  // Typing the closing "$" of "$x^2$" turns it into a formula, and "$$x^2$$" alone on a line into
  // one on its own line. Like Markdown: no space just inside the dollars, so "$5 and $10" stays text.
  function dollarFormula() {
    const r = rangeInEditor();
    if (!r || !r.collapsed || r.startContainer.nodeType !== 3 || closestIn(r.startContainer, 'pre, a, .nt-math')) return false;
    const node = r.startContainer;
    const before = node.nodeValue.slice(0, r.startOffset);
    let m = before.match(/\$\$([^$]*[^\s$][^$]*)\$\$$/);
    let display = false;
    if (m) {
      const block = blockOf(node);
      const pre = document.createRange();
      pre.setStart(block || X.root(), 0);
      pre.setEnd(node, r.startOffset);
      if (pre.toString().replace(/\u00a0/g, ' ').trim() !== m[0] || (block && block.textContent.trim() !== m[0])) m = null;
      else display = true;
    }
    if (!m) {
      m = before.match(/(?:^|[^$\\])\$([^\s$](?:[^$]*[^\s$])?)\$$/);
      if (!m) return false;
    }
    const tex = m[1].replace(/\u00a0/g, ' ').trim();
    const len = display ? tex.length + 4 : m[1].length + 2;
    X.history().commit();
    const span = document.createRange();
    span.setStart(node, r.startOffset - (display ? m[0].length : len));
    span.setEnd(node, r.startOffset);
    span.deleteContents();
    const el = N.math.create(tex, display);
    span.insertNode(el);
    caretAfter(el, true);
    return true;
  }

  // A text node after the formula holds the caret, so typing goes on behind it. After a formula
  // on its own line the caret goes to the next line (a new one at the end of the note), since
  // WebKit can't type next to it. A new formula gets an empty line of its own below it.
  function caretAfter(el, fresh = false) {
    if (N.math.isDisplay(el)) {
      const line = blockOf(el);
      if (line) {
        let next = line.nextElementSibling;
        const empty = next && BLOCK_RE.test(next.tagName) && !next.textContent.trim() && !next.querySelector('img, .nt-math, .nt-file, table');
        if (!next || !BLOCK_RE.test(next.tagName) || (fresh && !empty)) {
          next = document.createElement(line.tagName === 'LI' ? 'li' : 'div');
          next.innerHTML = '<br>';
          line.after(next);
        }
        placeCaretAtStart(next);
        return;
      }
    }
    let next = el.nextSibling;
    if (!next || next.nodeType !== 3) { next = document.createTextNode(''); el.after(next); }
    placeCaret(next, 0);
  }

  // A new formula at the caret (the selected text becomes its TeX), with its editor open.
  M.insertFormula = function (display) {
    if (X.isReadOnly()) return;
    ensureSelection();
    X.history().commit();
    let r = rangeInEditor();
    if (!r) return;
    let tex = '';
    if (!r.collapsed) {
      tex = r.toString().trim();
      document.execCommand('delete', false, null);
      r = rangeInEditor();
    }
    const el = N.math.create(tex, display);
    if (display) {
      // On its own line: a new line after the current one, unless the current one is empty.
      const block = blockOf(r.startContainer);
      if (block && block.parentNode === X.root() && block.textContent.trim()) {
        const line = document.createElement('div');
        line.appendChild(el);
        block.after(line);
      } else if (block && !block.textContent.trim() && !block.querySelector('img, .nt-math, .nt-file')) {
        block.innerHTML = '';
        block.appendChild(el);
      } else r.insertNode(el);
    } else {
      r.insertNode(el);
    }
    caretAfter(el, true);
    N.editor.changed();
    openFormula(el, true);
  };

  // The formula editor: its TeX in a text box with a live preview below. Enter or a click outside
  // applies it, Escape goes back to how it was; an emptied formula is removed.
  function openFormula(el, isNew) {
    const oldTex = N.math.texOf(el);
    const oldDisplay = N.math.isDisplay(el);
    const box = N.el(`
      <div class="math-edit">
        <textarea class="math-source" rows="2" spellcheck="false" placeholder="\\frac{a}{b}"></textarea>
        <div class="math-preview"></div>
        <div class="math-row">
          <label class="math-check"><input type="checkbox" data-display> On its own line</label>
          <span class="math-hint" title="Shift+Enter for a new line">Enter to finish</span>
          <button class="push-btn" data-remove>Remove</button>
          <button class="push-btn primary" data-done>Done</button>
        </div>
      </div>`);
    const src = box.querySelector('textarea');
    const preview = box.querySelector('.math-preview');
    const displayBox = box.querySelector('[data-display]');
    src.value = oldTex;
    displayBox.checked = oldDisplay;
    let result = 'apply';
    const show = () => N.math.renderInto(preview, src.value, displayBox.checked);
    show();
    src.addEventListener('input', show);
    displayBox.addEventListener('change', show);
    src.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); N.ui.closePopover(); }
      else if (e.key === 'Escape') { e.preventDefault(); result = 'cancel'; N.ui.closePopover(); }
    });
    box.querySelector('[data-done]').addEventListener('click', () => N.ui.closePopover());
    box.querySelector('[data-remove]').addEventListener('click', () => { result = 'remove'; N.ui.closePopover(); });
    const finish = () => {
      if (!el.isConnected) return;
      let tex = src.value.trim();
      let display = displayBox.checked;
      if (result === 'cancel') { tex = oldTex; display = oldDisplay; }
      X.root().focus({ preventScroll: true });
      if (result === 'remove' || !tex) {
        const parent = el.parentNode;
        const at = Array.prototype.indexOf.call(parent.childNodes, el);
        el.remove();
        // An emptied line keeps a <br>, or it collapses and can't hold the caret.
        if (parent !== X.root() && !parent.textContent && !parent.querySelector('img, .nt-math, .nt-file, br')) parent.appendChild(document.createElement('br'));
        placeCaret(parent, Math.min(at, parent.childNodes.length));
      } else {
        if (tex === oldTex && display === oldDisplay && !isNew) { caretAfter(el); return; }
        el.setAttribute('data-tex', tex);
        if (display) el.setAttribute('data-display', 'true'); else el.removeAttribute('data-display');
        N.math.render(el);
        caretAfter(el);
      }
      N.editor.changed();
      X.history().commit();
    };
    N.ui.popover(el, box, { className: 'math-popover', onClose: finish });
    src.focus();
    src.setSelectionRange(src.value.length, src.value.length);
  }

  N.editor.extend({
    hydrate: (scope) => M.hydrate(scope),
    withSource: (el, fn) => M.withSource(el, fn),
    beforeBreak: () => { symbolBeforeCaret(); },
    input: (e) => e.data === '$' && dollarFormula(),
    click(e) {
      const el = e.target.closest && e.target.closest('.nt-math');
      if (!el || !X.root().contains(el)) return false;
      e.preventDefault();
      openFormula(el, false);
      return true;
    },
  });

  const SOURCE = 'io.github.claeslander.cahier.math';
  const editable = (c) => c.inEditor && !X.isReadOnly();
  N.commands.register({ id: 'math.formula', title: 'Insert Formula', icon: 'formula', key: 'Ctrl+M', when: editable,
    run: () => M.insertFormula(false), source: SOURCE, shortcutTitle: 'Formula' });
  N.commands.register({ id: 'math.formulaLine', title: 'Insert Formula on Its Own Line', icon: 'formula',
    when: editable, run: () => M.insertFormula(true), source: SOURCE });
  N.slash.register({ id: 'formula', label: 'Formula', icon: 'formula', source: SOURCE,
    keys: 'math wiskunde latex katex formule vergelijking equation breuk fraction', run: () => M.insertFormula(false) });
  N.slash.register({ id: 'formulaline', label: 'Formula on Its Own Line', icon: 'formula', source: SOURCE,
    keys: 'math wiskunde latex katex formule vergelijking equation display blok block', run: () => M.insertFormula(true) });
  N.convert.formulaToExport = (tex, display) => M.toMathML(tex, display);
})(window.N = window.N || {});
