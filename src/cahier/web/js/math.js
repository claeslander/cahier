// Math: formulas rendered with KaTeX (bundled in vendor/katex), and \name symbols typed as text.
//
// A formula is <span class="nt-math" data-tex="\frac{a}{b}">…</span>, with data-display="true" for one
// on its own line. A note stores the TeX source as the span's text, so search, snippets and exports
// see it; the editor renders it when the note opens.
(function (N) {
  const M = (N.math = {});

  // \name followed by a space becomes the character, also outside formulas.
  M.SYMBOLS = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η',
    theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π',
    rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ',
    Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
    times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', ast: '∗', circ: '∘',
    leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', equiv: '≡', sim: '∼',
    propto: '∝', ll: '≪', gg: '≫',
    infty: '∞', sqrt: '√', partial: '∂', nabla: '∇', sum: '∑', prod: '∏', int: '∫', oint: '∮',
    in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇', cup: '∪', cap: '∩',
    emptyset: '∅', forall: '∀', exists: '∃', neg: '¬', land: '∧', lor: '∨',
    to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐',
    Leftrightarrow: '⇔', iff: '⇔', implies: '⇒', mapsto: '↦', uparrow: '↑', downarrow: '↓',
    ldots: '…', cdots: '⋯', angle: '∠', perp: '⊥', parallel: '∥', degree: '°', hbar: 'ℏ', ell: 'ℓ',
    aleph: 'ℵ',
  };

  const OPTIONS = { throwOnError: false, output: 'html', strict: 'ignore' };

  M.available = () => typeof window.katex !== 'undefined';

  M.texOf = (el) => el.getAttribute('data-tex') || '';
  M.isDisplay = (el) => el.getAttribute('data-display') === 'true';

  // Render TeX into an element; an empty formula shows a placeholder box.
  M.renderInto = function (target, tex, display) {
    if (!tex.trim()) { target.innerHTML = '<span class="nt-math-placeholder">Formula</span>'; return; }
    if (!M.available()) { target.textContent = tex; return; }
    try {
      window.katex.render(tex, target, Object.assign({ displayMode: display }, OPTIONS));
    } catch (_) {
      target.textContent = tex;
    }
  };

  M.render = function (el) {
    M.renderInto(el, M.texOf(el), M.isDisplay(el));
    el.setAttribute('contenteditable', 'false');
    el.dataset.rendered = '1';
  };

  // Render every formula in scope that isn't yet (after opening a note, pasting, undo).
  M.hydrate = function (scope) {
    for (const el of scope.querySelectorAll('.nt-math')) {
      if (!el.dataset.rendered || !el.firstChild) M.render(el);
    }
  };

  M.create = function (tex, display) {
    const el = document.createElement('span');
    el.className = 'nt-math';
    el.setAttribute('data-tex', tex);
    if (display) el.setAttribute('data-display', 'true');
    M.render(el);
    return el;
  };

  // The stored form of a formula: its TeX as text.
  M.plainHtml = function (tex, display) {
    return `<span class="nt-math" contenteditable="false" data-tex="${N.esc(tex)}"${display ? ' data-display="true"' : ''}>${N.esc(tex)}</span>`;
  };

  // Run fn while each formula in el shows its TeX source instead of the rendering (for saving and
  // plain text), then put the renderings back unchanged.
  M.withSource = function (el, fn) {
    const maths = Array.from(el.querySelectorAll('.nt-math'));
    if (!maths.length) return fn();
    const kept = maths.map((m) => {
      const kids = Array.from(m.childNodes);
      m.textContent = M.texOf(m);
      m.removeAttribute('data-rendered');
      return kids;
    });
    try {
      return fn();
    } finally {
      maths.forEach((m, i) => {
        m.textContent = '';
        m.append(...kept[i]);
        m.dataset.rendered = '1';
      });
    }
  };

  // MathML for exported HTML: browsers show it without KaTeX's styles and fonts.
  M.toMathML = function (tex, display) {
    if (!M.available()) return N.esc(tex);
    try {
      return window.katex.renderToString(tex, { displayMode: display, throwOnError: false, output: 'mathml', strict: 'ignore' });
    } catch (_) {
      return N.esc(tex);
    }
  };
})(window.N = window.N || {});
