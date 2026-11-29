// ShortThumbPicker — YouTube Studio side.
// Adds a "Pick any frame" button under the Thumbnail section. The picker loads
// the video in a hidden-chrome YouTube embed at its best quality, lets you
// scrub / frame-step, then optionally crop, adjust and add text (editor.js),
// and drops the full-res result into Studio's own thumbnail upload field.
// You still press Save.
(() => {
  const EMBED_ORIGIN = 'https://www.youtube.com';
  const MAX_BYTES = 45 * 1024 * 1024; // desktop limit is 50MB; stay under it
  const BTN_ATTR = 'data-ytfp-btn';
  const ED = window.__ytfpEditor;

  // ---------- helpers ----------
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'style') n.style.cssText = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k === 'text') n.textContent = v;
      else n.setAttribute(k, v);
    }
    kids.flat().forEach((c) => c != null && n.append(c));
    return n;
  };
  const fmtTime = (t) => {
    const m = Math.floor(t / 60);
    const s = t - m * 60;
    return `${m}:${s.toFixed(2).padStart(5, '0')}`;
  };

  function findVideoId(editor) {
    const m = location.pathname.match(/\/video\/([\w-]{11})(?:\/|$)/);
    if (m) return m[1];
    // Upload dialog: the video link sits in the same dialog.
    const scope = editor.closest('ytcp-uploads-dialog, tp-yt-paper-dialog, ytcp-dialog') || document;
    for (const a of scope.querySelectorAll('a[href]')) {
      const mm = a.href.match(/(?:youtu\.be\/|\/shorts\/|[?&]v=)([\w-]{11})/);
      if (mm) return mm[1];
    }
    return null;
  }

  function findFileInput(editor) {
    return (
      editor.querySelector('ytcp-thumbnail-uploader input[type=file]') ||
      editor.querySelector('input[type=file][accept*="image"]') ||
      document.querySelector('ytcp-thumbnail-uploader input[type=file]')
    );
  }

  function toast(msg, isError) {
    const t = el('div', {
      style: `position:fixed;left:50%;bottom:32px;transform:translateX(-50%);z-index:2147483647;
        background:${isError ? '#b3261e' : '#1f1f1f'};color:#fff;padding:12px 18px;border-radius:8px;
        font:500 14px Roboto,Arial,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.4);max-width:80vw`,
      text: msg,
    });
    document.body.append(t);
    setTimeout(() => t.remove(), isError ? 7000 : 4500);
  }

  // ---------- button injection ----------
  function addButtons() {
    document.querySelectorAll('ytcp-video-thumbnail-editor').forEach((editor) => {
      const next = editor.nextElementSibling;
      if (next && next.hasAttribute(BTN_ATTR)) return;
      const btn = el(
        'button',
        {
          [BTN_ATTR]: '',
          type: 'button',
          title: 'Scrub through the video and use any frame as the thumbnail',
          style: `display:inline-flex;align-items:center;gap:8px;margin:12px 0 4px;padding:0 16px;height:36px;
            border-radius:18px;border:1px solid var(--ytcp-call-to-action, #3ea6ff);background:transparent;
            color:var(--ytcp-call-to-action, #3ea6ff);font:500 14px Roboto,Arial,sans-serif;cursor:pointer`,
          onclick: (e) => {
            e.preventDefault();
            const id = findVideoId(editor);
            if (!id) return toast('Could not work out which video this is.', true);
            openPicker(id, editor);
          },
        },
        el('span', { style: 'font-size:16px;line-height:1', text: '🎞' }),
        'Pick any frame'
      );
      editor.insertAdjacentElement('afterend', btn);
    });
  }

  let scanQueued = false;
  new MutationObserver(() => {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(() => { scanQueued = false; addButtons(); });
  }).observe(document.documentElement, { childList: true, subtree: true });
  addButtons();

  // ---------- picker ----------
  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .ov { position:fixed; inset:0; z-index:2147483646; background:rgba(0,0,0,.72);
      display:flex; align-items:center; justify-content:center; font:14px Roboto, Arial, sans-serif; color:#f1f1f1; }
    .panel { background:#212121; border-radius:12px; width:min(980px, 94vw); max-height:94vh;
      transition:width .15s ease; display:flex;
      flex-direction:column; box-shadow:0 12px 48px rgba(0,0,0,.6); outline:none; overflow:hidden; }
    .hd { display:flex; align-items:center; justify-content:space-between; padding:14px 20px; border-bottom:1px solid #3a3a3a; }
    .hd h2 { margin:0; font-size:18px; font-weight:500; }
    .panel.wide { width:min(1240px, 97vw); }
    .panel.editing > .pk { display:none !important; }
    .dot { display:inline-block; width:7px; height:7px; border-radius:50%; background:#3ea6ff; margin-left:6px; vertical-align:middle; }
    .x { background:none; border:0; color:#aaa; font-size:22px; cursor:pointer; line-height:1; padding:4px 8px; }
    .x:hover { color:#fff; }
    .body { display:flex; gap:24px; padding:20px; min-height:0; }
    .stage { position:relative; background:#000; border-radius:8px; overflow:hidden; flex:0 0 auto; }
    .stage iframe { position:absolute; inset:0; width:100%; height:100%; border:0; pointer-events:none; }
    .veil { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; text-align:center;
      padding:16px; background:rgba(0,0,0,.75); font-size:13px; color:#ddd; }
    .veil.hide { display:none; }
    .busy { position:absolute; top:8px; right:8px; width:18px; height:18px; border-radius:50%;
      border:2px solid rgba(255,255,255,.25); border-top-color:#fff; animation:spin .7s linear infinite; display:none; }
    .busy.on { display:block; }
    @keyframes spin { to { transform:rotate(360deg); } }
    .side { flex:1 1 auto; display:flex; flex-direction:column; gap:18px; min-width:220px; }
    .readout { font-variant-numeric:tabular-nums; }
    .readout .big { font-size:28px; font-weight:500; }
    .muted { color:#aaa; font-size:12px; }
    .adj label { display:flex; justify-content:space-between; font-size:13px; margin-bottom:4px; }
    .adj input[type=range] { width:100%; accent-color:#3ea6ff; }
    .row { display:flex; gap:8px; flex-wrap:wrap; }
    .btn { background:#3a3a3a; color:#f1f1f1; border:0; border-radius:18px; height:36px; padding:0 14px;
      font:500 14px Roboto, Arial, sans-serif; cursor:pointer; }
    .btn:hover { background:#4a4a4a; }
    .btn:disabled { opacity:.45; cursor:default; }
    .btn.primary { background:#3ea6ff; color:#0f0f0f; }
    .btn.primary:hover { background:#65b8ff; }
    .btn.ghost { background:none; color:#aaa; }
    .tl { padding:4px 20px 8px; }
    .track { position:relative; height:72px; border-radius:6px; background:#111; overflow:visible;
      cursor:pointer; touch-action:none; user-select:none; }
    .strip { position:absolute; inset:0; display:flex; border-radius:6px; overflow:hidden; opacity:.55; }
    .strip div { flex:1 1 0; background:#181818 center/cover no-repeat; border-right:1px solid #000; }
    .handle { position:absolute; top:-6px; bottom:-6px; border:3px solid #fff; border-radius:8px;
      background:#000 center/cover no-repeat; box-shadow:0 2px 12px rgba(0,0,0,.7); pointer-events:none; }
    .step { display:flex; align-items:center; justify-content:center; gap:8px; margin-top:14px; }
    .ft { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:14px 20px;
      border-top:1px solid #3a3a3a; }
    kbd { background:#3a3a3a; border-radius:4px; padding:1px 5px; font:12px Roboto, Arial, sans-serif; }
  `;

  function openPicker(videoId, editor) {
    if (document.querySelector('[data-ytfp-host]')) return;

    const host = el('div', { 'data-ytfp-host': '' });
    const root = host.attachShadow({ mode: 'open' });
    root.append(el('style', { text: CSS }));

    // State
    let info = null; // {duration,fps,width,height,quality}
    let frame = 0;
    let maxFrame = 0;
    let edit = null; // editor state: crop, adjustments, text layers (created once the video loads)
    let edView = null; // mounted editor view, while the Edit step is open
    let cachedShot = null; // { frame, bitmap } — the last full-res capture
    let stripUrls = [];
    let stripTimes = [];
    let pendingT = null;
    let inflight = false;
    let closed = false;
    let rpcId = 0;
    const waiters = new Map();

    // ---- DOM
    const iframe = el('iframe', {
      allow: 'autoplay; encrypted-media',
      src:
        `${EMBED_ORIGIN}/embed/${videoId}?ytfp=1&autoplay=1&mute=1&controls=0&disablekb=1&fs=0` +
        `&iv_load_policy=3&rel=0&playsinline=1&cc_load_policy=0&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`,
    });
    const veil = el('div', { class: 'veil', text: 'Loading the video at full quality…' });
    const busy = el('div', { class: 'busy' });
    const stage = el('div', { class: 'stage' }, iframe, veil, busy);

    const timeBig = el('div', { class: 'big', text: '0:00.00' });
    const frameTxt = el('div', { class: 'muted', text: 'Frame –' });
    const srcTxt = el('div', { class: 'muted', text: '' });

    const bRange = el('input', { type: 'range', min: '50', max: '150', value: '100' });
    const cRange = el('input', { type: 'range', min: '50', max: '150', value: '100' });
    const bVal = el('span', { text: '100%' });
    const cVal = el('span', { text: '100%' });
    const resetBtn = el('button', { class: 'btn', type: 'button', text: 'Reset' });

    const side = el(
      'div',
      { class: 'side' },
      el('div', { class: 'readout' }, timeBig, frameTxt, srcTxt),
      el('div', { class: 'adj' }, el('label', {}, 'Brightness', bVal), bRange),
      el('div', { class: 'adj' }, el('label', {}, 'Contrast', cVal), cRange),
      el('div', { class: 'row' }, resetBtn),
      el('div', { class: 'muted' },
        el('kbd', { text: '←' }), ' ', el('kbd', { text: '→' }), ' one frame · ',
        el('kbd', { text: 'Shift' }), ' + arrows one second · ',
        el('kbd', { text: 'Enter' }), ' set')
    );

    const strip = el('div', { class: 'strip' });
    const handle = el('div', { class: 'handle' });
    const track = el('div', { class: 'track' }, strip, handle);

    const mkStep = (label, title, fn) => el('button', { class: 'btn', type: 'button', title, text: label, onclick: fn });
    const stepRow = el('div', { class: 'step' },
      mkStep('−1s', 'Back one second', () => go(frame - Math.round(info.fps))),
      mkStep('◀ Frame', 'Back one frame', () => go(frame - 1)),
      mkStep('Frame ▶', 'Forward one frame', () => go(frame + 1)),
      mkStep('+1s', 'Forward one second', () => go(frame + Math.round(info.fps)))
    );
    stepRow.querySelectorAll('button').forEach((b) => (b.disabled = true));

    const useBtn = el('button', { class: 'btn primary', type: 'button', text: 'Set as thumbnail', disabled: '' });
    const editBtn = el('button', { class: 'btn', type: 'button', text: 'Edit…', title: 'Crop, zoom, adjust and add text', disabled: '' });
    const cancelBtn = el('button', { class: 'btn ghost', type: 'button', text: 'Cancel' });
    const statusTxt = el('div', { class: 'muted', text: '' });

    const panel = el('div', { class: 'panel', tabindex: '-1', role: 'dialog', 'aria-label': 'Pick any frame' },
      el('div', { class: 'hd pk' }, el('h2', { text: 'Pick any frame' }), el('button', { class: 'x', type: 'button', text: '×', title: 'Close', onclick: close })),
      el('div', { class: 'body pk' }, stage, side),
      el('div', { class: 'tl pk' }, track, stepRow),
      el('div', { class: 'ft pk' }, statusTxt, el('div', { class: 'row' }, cancelBtn, editBtn, useBtn))
    );
    const ov = el('div', { class: 'ov' }, panel);
    root.append(ov);
    document.body.append(host);

    // Default stage shape until we know the real aspect ratio (Shorts are most common).
    sizeStage(9 / 16);
    panel.focus();

    // ---- layout
    function sizeStage(aspect) {
      const maxH = Math.min(window.innerHeight * 0.56, 620);
      const maxW = Math.min(window.innerWidth * 0.94 - 320, 640);
      let h = maxH;
      let w = h * aspect;
      if (w > maxW) { w = maxW; h = w / aspect; }
      stage.style.width = `${Math.round(w)}px`;
      stage.style.height = `${Math.round(h)}px`;
    }

    function applyFilter() {
      if (!edit) return;
      iframe.style.filter = ED.filterCss(edit.adj);
      handle.style.filter = iframe.style.filter;
      bRange.value = edit.adj.brightness;
      cRange.value = edit.adj.contrast;
      bVal.textContent = `${edit.adj.brightness}%`;
      cVal.textContent = `${edit.adj.contrast}%`;
      // little dot on Edit… when crop/text/adjustments will be applied
      editBtn.replaceChildren('Edit…', ED.hasEdits(edit) ? el('span', { class: 'dot', title: 'Edits will be applied' }) : '');
    }

    function handleWidth() {
      const h = track.clientHeight + 12;
      const aspect = info ? info.width / info.height : 9 / 16;
      return Math.max(28, Math.round(h * aspect));
    }

    function frameToTime(f) {
      // aim at the middle of the frame so the decoder lands on exactly that frame
      return clamp((f + 0.5) / info.fps, 0, Math.max(0, info.duration - 0.001));
    }

    function render() {
      if (!info) return;
      const t = frameToTime(frame);
      timeBig.textContent = fmtTime(t);
      frameTxt.textContent = `Frame ${frame + 1} of ${maxFrame + 1}`;
      const W = track.clientWidth;
      const hw = handleWidth();
      const x = maxFrame ? (frame / maxFrame) * (W - hw) : 0;
      handle.style.width = `${hw}px`;
      handle.style.left = `${x}px`;
      // nearest filmstrip image inside the handle, like the mobile picker
      if (stripUrls.length) {
        let best = 0;
        for (let i = 1; i < stripTimes.length; i++) if (Math.abs(stripTimes[i] - t) < Math.abs(stripTimes[best] - t)) best = i;
        if (stripUrls[best]) handle.style.backgroundImage = `url("${stripUrls[best]}")`;
      }
    }

    // ---- messaging with the embed
    function send(cmd, extra = {}) {
      const id = ++rpcId;
      return new Promise((resolve, reject) => {
        waiters.set(id, { resolve, reject });
        iframe.contentWindow.postMessage({ ytfp: true, cmd, id, ...extra }, EMBED_ORIGIN);
        setTimeout(() => {
          if (waiters.has(id)) { waiters.delete(id); reject(new Error('The video stopped responding.')); }
        }, cmd === 'strip' ? 120000 : 30000);
      });
    }

    function onMessage(e) {
      if (e.origin !== EMBED_ORIGIN || e.source !== iframe.contentWindow) return;
      const d = e.data;
      if (!d || !d.ytfp) return;
      if (d.type === 'ready') return onReady(d);
      if (d.type === 'status') { veil.textContent = d.message; return; }
      if (d.type === 'stripFrame') {
        const url = URL.createObjectURL(d.blob);
        stripUrls[d.index] = url;
        const cell = strip.children[d.index];
        if (cell) cell.style.backgroundImage = `url("${url}")`;
        veil.textContent = `Building filmstrip… ${d.index + 1}/${stripTimes.length}`;
        render();
        return;
      }
      if (d.type === 'error' && !d.id) {
        veil.classList.remove('hide');
        veil.textContent = `Couldn't load the video: ${d.message}`;
        return;
      }
      const w = waiters.get(d.id);
      if (!w) return;
      waiters.delete(d.id);
      if (d.type === 'error') w.reject(new Error(d.message));
      else w.resolve(d);
    }
    window.addEventListener('message', onMessage);

    const loadTimer = setTimeout(() => {
      if (!info && !closed) veil.textContent = 'Still loading… If this never finishes, reload Studio and try again.';
    }, 30000);

    async function onReady(d) {
      clearTimeout(loadTimer);
      info = d;
      edit = ED.createState(info.width, info.height);
      applyFilter();
      maxFrame = Math.max(0, Math.floor(info.duration * info.fps) - 1);
      sizeStage(info.width / info.height);
      srcTxt.textContent = `Source ${info.width}×${info.height} · ${Math.round(info.fps * 100) / 100} fps`;

      // Filmstrip: cells as wide as one frame at track height.
      const cellW = Math.max(24, track.clientHeight * (info.width / info.height));
      const n = clamp(Math.ceil(track.clientWidth / cellW), 6, 24);
      strip.replaceChildren(...Array.from({ length: n }, () => el('div')));
      stripTimes = Array.from({ length: n }, (_, i) => clamp(((i + 0.5) / n) * info.duration, 0, info.duration - 0.05));
      stripUrls = new Array(n);
      render();

      try {
        veil.textContent = 'Building filmstrip…';
        await send('strip', { times: stripTimes, maxW: 240 });
        await send('seek', { t: frameToTime(frame) });
      } catch (err) {
        statusTxt.textContent = err.message;
      }
      if (closed) return;
      veil.classList.add('hide');
      useBtn.removeAttribute('disabled');
      editBtn.removeAttribute('disabled');
      stepRow.querySelectorAll('button').forEach((b) => (b.disabled = false));
      render();
    }

    // ---- seeking (latest request wins; one seek in flight at a time)
    function go(f) {
      if (!info) return;
      frame = clamp(Math.round(f), 0, maxFrame);
      render();
      pendingT = frameToTime(frame);
      pump();
    }

    async function pump() {
      if (inflight || pendingT == null || closed) return;
      const t = pendingT;
      pendingT = null;
      inflight = true;
      busy.classList.add('on');
      try { await send('seek', { t }); } catch (err) { statusTxt.textContent = err.message; }
      inflight = false;
      if (pendingT == null) busy.classList.remove('on');
      pump();
    }

    // ---- slider dragging
    function frameFromX(clientX) {
      const r = track.getBoundingClientRect();
      const hw = handleWidth();
      const x = clamp(clientX - r.left - hw / 2, 0, r.width - hw);
      return Math.round((x / Math.max(1, r.width - hw)) * maxFrame);
    }
    track.addEventListener('pointerdown', (e) => {
      if (!info) return;
      track.setPointerCapture(e.pointerId);
      go(frameFromX(e.clientX));
    });
    track.addEventListener('pointermove', (e) => {
      if (!info || !track.hasPointerCapture(e.pointerId)) return;
      go(frameFromX(e.clientX));
    });

    // ---- adjustments (shared with the editor)
    bRange.addEventListener('input', () => { if (edit) { edit.adj.brightness = +bRange.value; applyFilter(); } });
    cRange.addEventListener('input', () => { if (edit) { edit.adj.contrast = +cRange.value; applyFilter(); } });
    resetBtn.addEventListener('click', () => {
      if (!edit) return;
      edit.adj.brightness = edit.adj.contrast = 100;
      applyFilter();
    });

    // ---- keyboard
    host.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (edView) return edView.handleKey(e);
      if (e.key === 'Escape') return close();
      if (!info) return;
      if (e.target && e.target.type === 'range') return; // let sliders use arrows
      const big = e.shiftKey ? Math.round(info.fps) : 1;
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(frame - big); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); go(frame + big); }
      else if (e.key === 'Home') { e.preventDefault(); go(0); }
      else if (e.key === 'End') { e.preventDefault(); go(maxFrame); }
      else if (e.key === 'Enter' && !useBtn.disabled) { e.preventDefault(); useFrame(); }
    });
    host.addEventListener('keyup', (e) => e.stopPropagation());
    ov.addEventListener('mousedown', (e) => { if (e.target === ov && !edView) close(); });
    cancelBtn.addEventListener('click', close);
    useBtn.addEventListener('click', useFrame);
    editBtn.addEventListener('click', openEdit);
    const onResize = () => { if (info) { sizeStage(info.width / info.height); render(); } };
    window.addEventListener('resize', onResize);

    // ---- full-resolution capture of the current frame (cached per frame)
    async function grabFrame() {
      while (inflight || pendingT != null) await new Promise((r) => setTimeout(r, 50));
      if (cachedShot && cachedShot.frame === frame) return cachedShot.bitmap;
      await send('seek', { t: frameToTime(frame) });
      const shot = await send('capture', { mime: 'image/png' });
      const bitmap = await createImageBitmap(shot.blob);
      if (cachedShot) cachedShot.bitmap.close();
      cachedShot = { frame, bitmap };
      return bitmap;
    }

    // ---- Edit step
    async function openEdit() {
      if (!info || editBtn.disabled) return;
      editBtn.setAttribute('disabled', '');
      useBtn.setAttribute('disabled', '');
      statusTxt.textContent = 'Grabbing the full-resolution frame…';
      try {
        const bitmap = await grabFrame();
        if (closed) return;
        statusTxt.textContent = '';
        panel.classList.add('wide', 'editing');
        edView = ED.mount(panel, {
          bitmap,
          state: edit,
          onBack: closeEdit,
          onClose: close,
          onApply: () => setThumbnail(bitmap),
        });
      } catch (err) {
        statusTxt.textContent = err.message;
      } finally {
        editBtn.removeAttribute('disabled');
        useBtn.removeAttribute('disabled');
      }
    }

    function closeEdit() {
      if (!edView) return;
      edView.destroy();
      edView = null;
      panel.classList.remove('wide', 'editing');
      applyFilter();
      render();
      panel.focus();
    }

    // ---- set as thumbnail (crop, adjustments and text are always applied)
    async function useFrame() {
      if (!info || useBtn.disabled) return;
      useBtn.setAttribute('disabled', '');
      statusTxt.textContent = 'Grabbing the full-resolution frame…';
      try {
        await setThumbnail(await grabFrame());
      } catch (err) {
        statusTxt.textContent = err.message;
        useBtn.removeAttribute('disabled');
      }
    }

    async function setThumbnail(bitmap) {
      const t = frameToTime(frame);
      const out = await ED.exportBlob(bitmap, edit, MAX_BYTES);
      const input = findFileInput(editor);
      if (!input) throw new Error("Couldn't find Studio's thumbnail upload field on this page.");
      const name = `${videoId}_${fmtTime(t).replace(':', 'm').replace('.', 's')}.jpg`;
      const file = new File([out.blob], name, { type: 'image/jpeg', lastModified: Date.now() });
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));

      close();
      editor.scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast(`Thumbnail set from ${fmtTime(t)} (${out.width}×${out.height}). Click Save to keep it.`);
    }

    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(loadTimer);
      window.removeEventListener('message', onMessage);
      window.removeEventListener('resize', onResize);
      waiters.forEach((w) => w.reject(new Error('closed')));
      waiters.clear();
      stripUrls.forEach((u) => u && URL.revokeObjectURL(u));
      if (edView) { edView.destroy(); edView = null; }
      if (cachedShot) { cachedShot.bitmap.close(); cachedShot = null; }
      host.remove();
    }
  }
})();
