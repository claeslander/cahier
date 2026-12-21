// Photos, files and audio in the editor: resizing photos, file and voice cards, inserting attachments and
// dropping files. Part of the editor (N.editor), loaded after editor.js.
(function (N) {
  const E = N.editor;
  const _ = E._;

  // Clicking a photo shows a frame with corner handles; dragging one sets the photo's width.
  let imgSel = null;
  const MIN_IMG_WIDTH = 40;

  function hideImageFrame() {
    imgSel = null;
    const frame = document.getElementById('img-frame');
    if (frame) frame.hidden = true;
  }

  function updateImageFrame() {
    const frame = document.getElementById('img-frame');
    if (!imgSel || !E.root() || !E.root().contains(imgSel) || E.isReadOnly()) { hideImageFrame(); return; }
    if (!frame.firstChild) {
      frame.innerHTML = ['nw', 'ne', 'sw', 'se'].map((c) => `<span class="img-handle ${c}" data-corner="${c}"></span>`).join('');  // html-safe: fixed names
      frame.addEventListener('mousedown', startImageResize);
    }
    const scroller = document.getElementById('editor-scroll');
    const ir = imgSel.getBoundingClientRect();
    const sr = scroller.getBoundingClientRect();
    frame.hidden = false;
    frame.style.left = (ir.left - sr.left) + 'px';
    frame.style.top = (ir.top - sr.top + scroller.scrollTop) + 'px';
    frame.style.width = ir.width + 'px';
    frame.style.height = ir.height + 'px';
  }

  function selectImage(img) {
    imgSel = img;
    updateImageFrame();
  }

  function startImageResize(e) {
    const handle = e.target.closest('[data-corner]');
    if (!handle || !imgSel || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    _.history().commit();
    const img = imgSel;
    const startWidth = img.getBoundingClientRect().width;
    const startX = e.clientX;
    const dir = handle.dataset.corner.endsWith('w') ? -1 : 1;
    const container = img.parentElement || E.root();
    const cs = getComputedStyle(container);
    const maxWidth = Math.max(MIN_IMG_WIDTH, container.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    const before = img.getAttribute('width');
    let width = startWidth;
    const cursorClass = 'resize-' + handle.dataset.corner;
    document.body.classList.add('img-resizing', cursorClass);
    const move = (ev) => {
      width = Math.round(Math.min(maxWidth, Math.max(MIN_IMG_WIDTH, startWidth + dir * (ev.clientX - startX))));
      img.setAttribute('width', width);
      updateImageFrame();
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.body.classList.remove('img-resizing', cursorClass);
      // Full width on a photo at least that wide is its default size: keep no width then.
      if (width >= maxWidth && img.naturalWidth >= maxWidth) img.removeAttribute('width');
      updateImageFrame();
      if (img.getAttribute('width') !== before) E.changed();
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  }

  // Dragging a photo moves it to another line; a bar shows where it lands, Escape cancels. Done by hand: the
  // system's drag and drop takes the focus from the window and puts a copy in the middle of a word.
  function startImageMove(e, img) {
    e.preventDefault();  // no system drag; so the caret is put next to the photo here
    E.root().focus({ preventScroll: true });
    _.placeCaret(img.parentNode, Array.prototype.indexOf.call(img.parentNode.childNodes, img) + 1);
    startBlockMove(e, img, {
      start: () => { document.getElementById('img-frame').hidden = true; },
      drop: (before) => moveImage(img, before),
      end: updateImageFrame,
    });
  }

  // Moving something (a photo, a table) between the lines of the note by dragging: a bar shows above which
  // line it lands (null: at the end), Escape cancels. drop(before) moves it; start and end are optional.
  function startBlockMove(e, el, { start, drop, end: done }) {
    const root = E.root();
    const scroller = document.getElementById('editor-scroll');
    let bar = null;
    let before;

    const move = (ev) => {
      if (!bar) {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 6) return;  // still a click
        bar = scroller.appendChild(N.el('<div class="img-drop-bar"></div>'));
        document.body.classList.add('img-moving');
        if (start) start();
      }
      const view = scroller.getBoundingClientRect();
      if (ev.clientY < view.top + 40) scroller.scrollTop -= 14;
      else if (ev.clientY > view.bottom - 40) scroller.scrollTop += 14;
      const lines = Array.from(root.children).map((line) => ({ line, box: line.getBoundingClientRect() })).filter((l) => l.box.height);
      const next = lines.find((l) => ev.clientY < l.box.top + l.box.height / 2);
      before = next ? next.line : null;
      const at = root.getBoundingClientRect();
      bar.style.left = (at.left - view.left) + 'px';
      bar.style.width = at.width + 'px';
      bar.style.top = ((next ? next.box.top : lines[lines.length - 1].box.bottom) - view.top + scroller.scrollTop) + 'px';
    };
    const end = (dropped) => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.removeEventListener('keydown', onKey, true);
      if (!bar) return;
      bar.remove();
      document.body.classList.remove('img-moving');
      if (dropped && root === E.root() && root.contains(el)) drop(before);
      if (done) done();
    };
    const up = () => end(true);
    const onKey = (ev) => {
      if (ev.key !== 'Escape' || !bar) return;
      ev.preventDefault();
      ev.stopPropagation();
      end(false);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    document.addEventListener('keydown', onKey, true);
  }

  // Put a photo on a line of its own above the line before (null: at the end of the note).
  function moveImage(img, before) {
    const root = E.root();
    const from = img.parentElement;
    const alone = from.parentNode === root && from.tagName === 'DIV' && !from.textContent.trim() &&
      from.querySelectorAll('img, table, .nt-file').length === 1;
    if (alone && (before === from || before === from.nextElementSibling)) return;  // where it was
    _.history().commit();
    let line = from;
    if (!alone) {
      line = document.createElement('div');
      line.appendChild(img);
      if (from !== root && !from.textContent && !from.children.length) from.innerHTML = '<br>';
    }
    root.insertBefore(line, before);
    _.placeCaret(line, line.childNodes.length);
    E.changed();
    _.history().commit();
  }

  // Backspace or Delete with a photo selected removes it (and its line, if that held only the photo).
  function deleteSelectedImage() {
    const img = imgSel;
    _.history().commit();
    hideImageFrame();
    const line = img.parentElement;
    if (line && line !== E.root() && line.tagName === 'DIV' && !line.textContent.trim() && line.querySelectorAll('img, table, .nt-file').length === 1) {
      const next = line.nextElementSibling || line.previousElementSibling;
      line.remove();
      if (!E.root().firstChild) E.root().innerHTML = '<div><br></div>';
      _.placeCaret(next && E.root().contains(next) ? next : E.root().firstChild, 0);
    } else {
      const r = document.createRange();
      r.setStartBefore(img);
      r.collapse(true);
      img.remove();
      _.sel().removeAllRanges();
      _.sel().addRange(r);
    }
    E.changed();
  }

  // Right-clicking a photo selects it, like a left click.
  function onContextMenu(e) {
    if (!E.root() || E.isReadOnly()) return;
    const img = e.target.closest && e.target.closest('img.nt-img');
    if (img && E.root().contains(img)) selectImage(img);
    else hideImageFrame();
  }

  // ----------------------------------------------------------- attachments

  function fileCard(name, size, uri) {
    return `<div><a class="nt-file" contenteditable="false" href="${N.esc(uri)}">` +
      `<span class="nt-file-icon">${N.icon('file')}</span><span class="nt-file-meta">` +
      `<span class="nt-file-name">${N.esc(name)}</span><span class="nt-file-size">${N.formatSize(size)}</span>` +
      '</span></a></div>';
  }

  // ---------------------------------------------------------------- audio

  // Audio files show as a voice message: play button, waveform, duration. The note stores only the
  // file link, its duration and the waveform's bar heights; hydrateAudio() builds the player from those.
  const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i;
  const AUDIO_BARS = 40;
  const isAudio = (f) => f.type.startsWith('audio/') || AUDIO_EXT.test(f.name);
  let audioCtx = null;
  let player = null;    // { audio, card }

  function audioCard(name, uri, info) {
    return `<div><a class="nt-file nt-audio" contenteditable="false" href="${N.esc(uri)}" title="${N.esc(name)}" ` +
      `data-duration="${info.duration.toFixed(2)}" data-peaks="${info.peaks.join(',')}"></a></div>`;
  }

  const readUri = (uri) => new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('GET', uri);
    x.responseType = 'arraybuffer';
    x.onload = () => resolve(x.response);
    x.onerror = () => reject(new Error('read failed'));
    x.send();
  });

  // Duration and per-bar loudness. Falls back to the media element's duration and a flat waveform.
  async function analyseAudio({ file, uri }) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const buf = await audioCtx.decodeAudioData(await (file ? file.arrayBuffer() : readUri(uri)));
      const data = buf.getChannelData(0);
      const step = Math.max(1, Math.floor(data.length / AUDIO_BARS));
      const rms = [];
      for (let b = 0; b < AUDIO_BARS; b++) {
        let sum = 0;
        const end = Math.min(data.length, (b + 1) * step);
        for (let i = b * step; i < end; i += 16) sum += data[i] * data[i];
        rms.push(Math.sqrt(sum / Math.max(1, (end - b * step) / 16)));
      }
      const max = Math.max(...rms) || 1;
      return { duration: buf.duration, peaks: rms.map((v) => Math.round(15 + 85 * v / max)) };
    } catch {
      const duration = await new Promise((resolve) => {
        const a = new Audio();
        a.preload = 'metadata';
        a.onloadedmetadata = () => resolve(isFinite(a.duration) ? a.duration : 0);
        a.onerror = () => resolve(0);
        a.src = uri;
      });
      return { duration, peaks: Array(AUDIO_BARS).fill(30) };
    }
  }

  const clock = (s) => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  function hydrateAudio(scope) {
    for (const card of scope.querySelectorAll('a.nt-audio')) {
      lockedAudioUrl(card.getAttribute('href'));
      const peaks = (card.dataset.peaks || '').split(',').map(Number).filter((n) => n > 0);
      const bars = (peaks.length ? peaks : Array(AUDIO_BARS).fill(30))
        .map((h) => `<span class="nt-audio-bar" style="height:${N.clamp(h, 8, 100)}%"></span>`).join('');
      card.classList.remove('playing');
      card.setAttribute('contenteditable', 'false');
      card.innerHTML = `<span class="nt-audio-play">${N.icon('play')}</span><span class="nt-audio-wave">${bars}</span>` +  // html-safe: bars is markup built here from numbers
        `<span class="nt-audio-time" data-time="${clock(+card.dataset.duration)}"></span>`;
      if (player && (player.card === card || (!player.card.isConnected && player.card.getAttribute('href') === card.getAttribute('href')))) {
        player.card = card;
        showAudio();
      }
    }
  }

  function showAudio() {
    const { audio, card } = player;
    if (!card.isConnected) { stopAudio(); return; }
    const duration = isFinite(audio.duration) ? audio.duration : +card.dataset.duration || 0;
    const done = duration ? audio.currentTime / duration : 0;
    card.classList.toggle('playing', !audio.paused);
    card.querySelector('.nt-audio-play').innerHTML = N.icon(audio.paused ? 'play' : 'pause');
    const bars = card.querySelectorAll('.nt-audio-bar');
    bars.forEach((b, i) => b.classList.toggle('on', (i + 0.5) / bars.length <= done));
    card.querySelector('.nt-audio-time').dataset.time = clock(audio.currentTime > 0 ? audio.currentTime : duration);
  }

  function stopAudio() {
    if (!player) return;
    const { audio, card } = player;
    player = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if (card.isConnected) hydrateAudio(card.parentNode);
  }

  // Audio comes through the app's own schemes (notes-file://, decrypted through notes-locked://), which
  // WebKitGTK's media player can't load: it plays from an in-memory copy instead, made when the note
  // opens so a click can start it right away (playback has to begin while the click still counts).
  let lockedAudio = new Map();  // notes-file:// or notes-locked:// URI -> Promise of a blob: URL

  function lockedAudioUrl(uri) {
    if (!/^notes-(locked|file):/i.test(uri || '')) return null;
    if (!lockedAudio.has(uri)) {
      const p = readUri(uri).then((buf) => { const url = URL.createObjectURL(new Blob([buf])); p.url = url; return url; });
      p.catch(() => lockedAudio.delete(uri));
      lockedAudio.set(uri, p);
    }
    return lockedAudio.get(uri);
  }

  function forgetLockedAudio() {
    for (const p of lockedAudio.values()) p.then((url) => URL.revokeObjectURL(url), () => {});
    lockedAudio = new Map();
  }

  function setAudioSource(audio, uri) {
    const pending = lockedAudioUrl(uri);
    if (!pending) { audio.src = uri; return Promise.resolve(); }
    if (pending.url) { audio.src = pending.url; return Promise.resolve(); }
    return pending.then((url) => { if (player && player.audio === audio) audio.src = url; },
      () => audio.dispatchEvent(new Event('error')));
  }

  // Click the button to play or pause, click the waveform to jump there.
  function onAudioClick(card, e) {
    if (!player || player.card !== card) {
      stopAudio();
      const audio = new Audio();
      player = { audio, card, ready: null };
      player.ready = setAudioSource(audio, card.getAttribute('href'));
      for (const ev of ['play', 'pause', 'timeupdate', 'seeked']) audio.addEventListener(ev, () => { if (player && player.audio === audio) showAudio(); });
      audio.addEventListener('ended', () => { if (player && player.audio === audio) stopAudio(); });
      audio.addEventListener('error', () => {
        if (!player || player.audio !== audio) return;
        stopAudio();
        N.ui.toast("Couldn't play this audio file");
      });
    }
    const { audio, ready } = player;
    const wave = e.target.closest('.nt-audio-wave');
    const r = wave && wave.getBoundingClientRect();
    const go = () => {
      if (!player || player.audio !== audio) return;
      if (wave) {
        const seek = () => { audio.currentTime = N.clamp((e.clientX - r.left) / r.width, 0, 1) * audio.duration; };
        if (audio.readyState >= 1) seek(); else audio.addEventListener('loadedmetadata', seek, { once: true });
        if (audio.paused) audio.play().catch(N.logError('playing audio'));
      } else if (audio.paused) audio.play().catch(N.logError('playing audio'));
      else audio.pause();
    };
    if (audio.src) go(); else ready.then(go);
  }

  // Files from the page itself (paste, drag & drop of in-memory files): stored first, then inserted.
  E.insertFiles = async function (files, range) {
    if (E.isReadOnly() || !files.length) return;
    range = range || E.saveRange();
    const items = [];
    for (const f of files) {
      try {
        const res = await N.call('saveAttachment', f.name, await N.fileToBase64(f), E.noteId());
        items.push({ name: f.name, type: f.type, uri: res.uri, size: res.size, file: f });
      } catch (err) {
        N.ui.toast(`Couldn't attach ${f.name}`);
      }
    }
    await E.insertAttachments(items, range);
  };

  // Attachments already in the attachments folder: { name, type, uri, size }.
  E.insertAttachments = async function (items, range) {
    if (E.isReadOnly() || !items.length) return;
    range = range || E.saveRange();
    let html = '';
    for (const it of items) {
      if (it.type.startsWith('image/')) html += `<div><img class="nt-img" src="${N.esc(it.uri)}" alt=""></div>`;
      else if (isAudio(it)) html += audioCard(it.name, it.uri, await analyseAudio(it));
      else html += fileCard(it.name, it.size, it.uri);
    }
    _.useRange(range);
    _.history().commit();
    _.exec('insertHTML', html + '<div><br></div>');
    hydrateAudio(E.root());
    E.changed();
    _.history().commit();
  };

  E.insertImageData = async function (dataUrl, name, cls, range) {
    const res = await N.call('saveAttachment', name, dataUrl.split(',', 2)[1], E.noteId());
    _.useRange(range);
    _.history().commit();
    _.exec('insertHTML', `<div><img class="nt-img ${cls || ''}" src="${N.esc(res.uri)}" alt=""></div><div><br></div>`);
    E.changed();
    _.history().commit();
  };

  async function convertDataImages() {
    for (const img of N.$$('img[src^="data:image/"]', E.root())) {
      const src = img.getAttribute('src');
      const ext = (src.match(/^data:image\/(\w+)/) || [])[1] || 'png';
      try {
        const res = await N.call('saveAttachment', 'pasted.' + ext, src.split(',', 2)[1], E.noteId());
        img.setAttribute('src', res.uri);
      } catch (err) {  // the photo stays in the note as inline data, which works; the upload is retried on the next paste
        N.logError('storing a pasted photo')(err);
      }
    }
    E.changed();
  }

  function onDragOver(e) {
    if (E.isReadOnly() || !e.dataTransfer) return;
    const types = Array.from(e.dataTransfer.types);
    if (types.includes('Files') || types.includes('text/uri-list')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  }

  // WebKitGTK gives files dragged from the file manager only as file:// URIs; Python copies them in.
  // Other URIs (links dragged from a browser) keep the default drop.
  async function onDrop(e) {
    if (E.isReadOnly() || !e.dataTransfer) return;
    const pos = document.caretRangeFromPoint(e.clientX, e.clientY);
    const range = pos && E.root().contains(pos.startContainer) ? pos : null;
    if (e.dataTransfer.files.length) {
      e.preventDefault();
      E.insertFiles(Array.from(e.dataTransfer.files), range);
      return;
    }
    const uris = (e.dataTransfer.getData('text/uri-list') || '').split(/\r?\n/)
      .map((s) => s.trim()).filter((s) => /^file:\/\//i.test(s));
    if (!uris.length) return;
    e.preventDefault();
    const items = [];
    for (const uri of uris) {
      try {
        items.push(await N.call('copyAttachment', uri, E.noteId()));
      } catch (err) {
        N.ui.toast(`Couldn't attach ${decodeURIComponent(uri.split('/').pop())}`);
      }
    }
    E.insertAttachments(items, range);
  }

  Object.assign(_, {
    selectedImage: () => imgSel, hideImageFrame, updateImageFrame, selectImage, startImageMove, startBlockMove, deleteSelectedImage,
    onContextMenu, hydrateAudio, stopAudio, forgetLockedAudio, onAudioClick, convertDataImages, onDragOver,
    onDrop,
  });
})(window.N);
