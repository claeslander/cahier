// The graph of Linked Notes: every note a dot, every link a line, laid out by a small force simulation
// (links pull, dots push apart). Drag a dot or the background, scroll to zoom, click a dot to open its
// note. "This note" shows only the open note and the notes within two links of it.
(function (N) {
  const ID = 'io.github.claeslander.cahier.links';
  const call = (method, ...args) => N.call(`plugin.${ID}.${method}`, ...args);

  let view = null;   // the open graph: { backdrop, canvas, ctx, nodes, links, ... }

  function css(name) {
    return getComputedStyle(document.body).getPropertyValue(name).trim();
  }

  // A colour per folder, spread around the colour wheel, readable on both themes.
  function folderColour(folderId) {
    const i = Math.max(0, N.state.folders.findIndex((f) => f.id === folderId));
    return `hsl(${(i * 137.5 + 210) % 360} 62% 56%)`;
  }

  // The notes and links to show, from the whole graph and the choices in the toolbar.
  function build(data, opts) {
    let nodes = data.nodes.map((n) => ({ id: 'n' + n.id, noteId: n.id, title: n.title || 'New Note', colour: folderColour(n.folderId), tags: n.tags }));
    let links = data.links.map(([a, b]) => ({ a: 'n' + a, b: 'n' + b }));
    if (opts.tags) {
      const tags = new Set(nodes.flatMap((n) => n.tags));
      for (const t of tags) nodes.push({ id: 't' + t, title: '#' + t, tag: true, colour: css('--secondary') || '#888' });
      for (const n of nodes) for (const t of n.tags || []) links.push({ a: n.id, b: 't' + t, tag: true });
    }
    if (opts.local != null) {
      const near = new Set(['n' + opts.local]);
      for (let step = 0; step < 2; step++) {
        for (const l of links) {
          if (near.has(l.a) || near.has(l.b)) { near.add(l.a); near.add(l.b); }
        }
      }
      nodes = nodes.filter((n) => near.has(n.id));
    }
    const ids = new Set(nodes.map((n) => n.id));
    links = links.filter((l) => ids.has(l.a) && ids.has(l.b));
    if (!opts.orphans) {
      const linked = new Set(links.flatMap((l) => [l.a, l.b]));
      nodes = nodes.filter((n) => linked.has(n.id) || (opts.local != null && n.noteId === opts.local));
    }
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const degree = new Map();
    for (const l of links) { degree.set(l.a, (degree.get(l.a) || 0) + 1); degree.set(l.b, (degree.get(l.b) || 0) + 1); }
    // New positions on a spiral, so the simulation starts untangled; dots already placed keep theirs.
    nodes.forEach((n, i) => {
      const old = view && view.byId && view.byId.get(n.id);
      const angle = i * 2.4;
      const radius = 12 * Math.sqrt(i + 1);
      Object.assign(n, { x: old ? old.x : Math.cos(angle) * radius, y: old ? old.y : Math.sin(angle) * radius, vx: 0, vy: 0,
        r: n.tag ? 3.5 : 4 + Math.min(8, Math.sqrt(degree.get(n.id) || 0) * 2) });
    });
    return { nodes, links: links.map((l) => ({ a: byId.get(l.a), b: byId.get(l.b), tag: l.tag })), byId };
  }

  // ------------------------------------------------------------ physics

  function step(v) {
    const { nodes, links } = v;
    const k = 0.06 * v.heat;
    // Dots push each other apart; far apart ones are skipped (they hardly push).
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        let dx = b.x - a.x; let dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 > 90000) continue;
        if (d2 < 0.01) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 0.5; }
        const f = (900 / d2) * k;
        a.vx -= dx * f; a.vy -= dy * f; b.vx += dx * f; b.vy += dy * f;
      }
    }
    // Links pull towards their length.
    for (const l of links) {
      const dx = l.b.x - l.a.x; const dy = l.b.y - l.a.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = ((d - (l.tag ? 45 : 70)) / d) * 0.08 * k * 10;
      l.a.vx += dx * f; l.a.vy += dy * f; l.b.vx -= dx * f; l.b.vy -= dy * f;
    }
    for (const n of nodes) {
      n.vx -= n.x * 0.004 * k * 10; n.vy -= n.y * 0.004 * k * 10;  // a gentle pull to the middle
      if (n === v.dragging) { n.vx = 0; n.vy = 0; continue; }
      n.vx *= 0.82; n.vy *= 0.82;
      n.x += n.vx; n.y += n.vy;
    }
    v.heat = Math.max(0, v.heat * 0.985 - 0.0005);
  }

  // ------------------------------------------------------------ drawing

  function draw(v) {
    const { ctx, canvas } = v;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.clientWidth / 2 + v.panX, canvas.clientHeight / 2 + v.panY);
    ctx.scale(v.zoom, v.zoom);
    const focus = v.hover || null;
    const near = new Set();
    if (focus) { near.add(focus); for (const l of v.links) { if (l.a === focus) near.add(l.b); if (l.b === focus) near.add(l.a); } }
    const text = css('--text') || '#ddd';
    const line = css('--secondary') || '#888';
    const accent = css('--accent') || '#3584e4';
    ctx.lineWidth = 1 / v.zoom;
    for (const l of v.links) {
      const lit = focus && (l.a === focus || l.b === focus);
      ctx.strokeStyle = lit ? accent : line;
      ctx.globalAlpha = lit ? 0.9 : focus ? 0.08 : (l.tag ? 0.18 : 0.32);
      ctx.beginPath(); ctx.moveTo(l.a.x, l.a.y); ctx.lineTo(l.b.x, l.b.y); ctx.stroke();
    }
    for (const n of v.nodes) {
      ctx.globalAlpha = focus && !near.has(n) ? 0.2 : 1;
      ctx.fillStyle = n.noteId != null && n.noteId === v.current ? accent : n.colour;
      ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2); ctx.fill();
      if (n.noteId === v.current) { ctx.strokeStyle = accent; ctx.lineWidth = 2 / v.zoom; ctx.beginPath(); ctx.arc(n.x, n.y, n.r + 3, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1 / v.zoom; }
    }
    // Titles: all of them when zoomed in, else those of the dot under the pointer and its neighbours.
    ctx.font = `${12 / v.zoom}px ${css('--ui-font') || 'sans-serif'}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = text;
    ctx.strokeStyle = css('--sheet-bg') || '#222';
    ctx.lineWidth = 3 / v.zoom;
    ctx.lineJoin = 'round';
    for (const n of v.nodes) {
      const few = v.nodes.length <= 80;  // titles fit without covering each other
      const show = v.zoom > 1.4 || near.has(n) || (few && v.zoom > 0.55) || (n.r > 9 && v.zoom > 0.7) || n.noteId === v.current;
      if (!show || (focus && !near.has(n))) continue;
      ctx.globalAlpha = focus && n !== focus ? 0.75 : 1;
      const label = n.title.length > 40 ? n.title.slice(0, 39) + '…' : n.title;
      ctx.strokeText(label, n.x, n.y + n.r + 13 / v.zoom);  // a halo in the background colour, for overlapping lines
      ctx.fillText(label, n.x, n.y + n.r + 13 / v.zoom);
    }
    ctx.globalAlpha = 1;
  }

  // Zoomed so every dot fits, while the layout settles and until the user moves or zooms it.
  function fit(v) {
    if (!v.nodes.length) return;
    let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
    for (const n of v.nodes) { minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x); minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y); }
    const w = v.canvas.clientWidth - 120; const h = v.canvas.clientHeight - 120;
    v.zoom = Math.min(1.6, Math.max(0.15, Math.min(w / Math.max(1, maxX - minX), h / Math.max(1, maxY - minY))));
    v.panX = -((minX + maxX) / 2) * v.zoom;
    v.panY = -((minY + maxY) / 2) * v.zoom;
  }

  function loop() {
    if (!view) return;
    if (view.heat > 0.002 || view.dragging) step(view);
    if (!view.touched && view.heat > 0.02) fit(view);
    draw(view);
    view.frame = requestAnimationFrame(loop);
  }

  // ------------------------------------------------------------- pointer

  function toGraph(v, e) {
    const r = v.canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left - r.width / 2 - v.panX) / v.zoom, y: (e.clientY - r.top - r.height / 2 - v.panY) / v.zoom };
  }

  function nodeAt(v, e) {
    const p = toGraph(v, e);
    let best = null; let bestD = Infinity;
    for (const n of v.nodes) {
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d < n.r + 5 / v.zoom && d < bestD) { best = n; bestD = d; }
    }
    return best;
  }

  function wire(v) {
    const c = v.canvas;
    let down = null;   // { x, y, node, panX, panY, moved }
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      const node = nodeAt(v, e);
      down = { x: e.clientX, y: e.clientY, node, panX: v.panX, panY: v.panY, moved: false };
      v.touched = true;
      if (node) { v.dragging = node; v.heat = Math.max(v.heat, 0.3); }
    });
    c.addEventListener('pointermove', (e) => {
      if (!down) {
        v.hover = nodeAt(v, e);
        c.style.cursor = v.hover ? 'pointer' : 'grab';
        return;
      }
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 3) down.moved = true;
      if (down.node) { const p = toGraph(v, e); down.node.x = p.x; down.node.y = p.y; } else {
        v.panX = down.panX + e.clientX - down.x;
        v.panY = down.panY + e.clientY - down.y;
        c.style.cursor = 'grabbing';
      }
    });
    c.addEventListener('pointerup', () => {
      const d = down;
      down = null;
      v.dragging = null;
      if (d && d.node && !d.moved) {
        if (d.node.noteId != null) { close(); N.app.openNote(d.node.noteId).catch(N.logError('opening a note from the graph')); }
        else if (d.node.tag) setSearch(d.node.title);
      }
    });
    c.addEventListener('pointerleave', () => { if (!down) v.hover = null; });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      v.touched = true;
      const before = toGraph(v, e);
      v.zoom = Math.min(6, Math.max(0.15, v.zoom * Math.exp(-e.deltaY * 0.0015)));
      const r = c.getBoundingClientRect();
      v.panX = e.clientX - r.left - r.width / 2 - before.x * v.zoom;
      v.panY = e.clientY - r.top - r.height / 2 - before.y * v.zoom;
    }, { passive: false });
  }

  function setSearch(text) {
    const input = view.backdrop.querySelector('[data-graph="search"]');
    input.value = text;
    applySearch();
  }

  function applySearch() {
    const q = view.backdrop.querySelector('[data-graph="search"]').value.trim().toLowerCase();
    const hit = q ? view.nodes.find((n) => n.title.toLowerCase().includes(q)) : null;
    view.hover = hit;
    if (hit) view.touched = true;
    if (hit) { view.panX = -hit.x * view.zoom; view.panY = -hit.y * view.zoom; }
  }

  // ---------------------------------------------------------------- open

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    view.canvas.width = Math.round(view.canvas.clientWidth * dpr);
    view.canvas.height = Math.round(view.canvas.clientHeight * dpr);
  }

  async function rebuild() {
    const opts = {
      local: view.backdrop.querySelector('[data-graph="local"]').checked && view.current != null ? view.current : null,
      tags: view.backdrop.querySelector('[data-graph="tags"]').checked,
      orphans: view.backdrop.querySelector('[data-graph="orphans"]').checked,
    };
    Object.assign(view, build(view.data, opts));
    view.heat = 1;
    view.touched = false;
    const notes = view.nodes.filter((n) => n.noteId != null).length;
    view.backdrop.querySelector('.ln-graph-count').textContent = `${notes} ${notes === 1 ? 'note' : 'notes'}, ${view.links.filter((l) => !l.tag).length} links`;
    view.backdrop.querySelector('.ln-graph-empty').hidden = view.nodes.length > 0;
  }

  function close() {
    if (!view) return;
    cancelAnimationFrame(view.frame);
    view.backdrop.remove();
    document.removeEventListener('keydown', view.onKey, true);
    window.removeEventListener('resize', view.onResize);
    view = null;
  }

  async function open() {
    if (view) return;
    await N.editor.flush();  // the graph reads saved notes: the open one's latest links count too
    N.ui.closeTransient();
    const current = N.app.currentNote();
    const backdrop = N.el(`
      <div class="sheet-backdrop ln-graph-backdrop open">
        <div class="ln-graph" role="dialog" aria-label="Graph">
          <div class="ln-graph-bar">
            <span class="ln-graph-title">${N.icon('graph')}Graph</span>
            <span class="ln-graph-count"></span>
            <span class="tb-spacer"></span>
            <label class="ln-graph-check"><input type="checkbox" data-graph="local"${current ? '' : ' disabled'}> This note</label>
            <label class="ln-graph-check"><input type="checkbox" data-graph="tags"> Tags</label>
            <label class="ln-graph-check"><input type="checkbox" data-graph="orphans" checked> Notes without links</label>
            <input class="ln-graph-search" type="search" data-graph="search" placeholder="Find a note" spellcheck="false" aria-label="Find a note">
            <button class="push-btn" data-graph="close">Close</button>
          </div>
          <canvas class="ln-graph-canvas" aria-label="The notes and the links between them"></canvas>
          <div class="ln-graph-empty" hidden>No notes to show. Link notes with /link or Ctrl+Alt+K.</div>
          <div class="ln-graph-help">Drag to move · scroll to zoom · click a note to open it</div>
        </div>
      </div>`);
    document.getElementById('overlay-root').appendChild(backdrop);
    N.ui.movable(backdrop.querySelector('.ln-graph'));
    const canvas = backdrop.querySelector('canvas');
    view = { backdrop, canvas, ctx: canvas.getContext('2d'), zoom: 1, panX: 0, panY: 0, heat: 1, hover: null, dragging: null,
      current: current ? current.id : null, data: { nodes: [], links: [] }, nodes: [], links: [] };
    view.onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    view.onResize = resize;
    document.addEventListener('keydown', view.onKey, true);
    window.addEventListener('resize', view.onResize);
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
    backdrop.querySelector('[data-graph="close"]').addEventListener('click', close);
    backdrop.querySelectorAll('input[type="checkbox"]').forEach((b) => b.addEventListener('change', rebuild));
    backdrop.querySelector('[data-graph="search"]').addEventListener('input', applySearch);
    wire(view);
    resize();
    view.data = await call('graph');
    if (!view) return;  // closed while loading
    await rebuild();
    loop();
  }

  N.linksGraph = { open, close, isOpen: () => !!view, state: () => view };
})(window.N = window.N || {});
