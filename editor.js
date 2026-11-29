// ShortThumbPicker — frame editor.
// Crop/zoom, brightness/contrast/saturation and text layers (stroke, rounded
// box, shadow). Everything is stored in normalised units so the on-screen
// preview and the full-resolution export render identically.
(() => {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const uid = () => Math.random().toString(36).slice(2, 9);

  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'style') n.style.cssText = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k === 'text') n.textContent = v;
      else if (k === 'value') n.value = v;
      else if (k === 'checked') n.checked = !!v;
      else n.setAttribute(k, v === true ? '' : v);
    }
    kids.flat().forEach((c) => c != null && n.append(c));
    return n;
  };

  const ASPECTS = [
    ['match', 'Match video', null],
    ['9:16', '9:16 Short', 9 / 16],
    ['16:9', '16:9 Video', 16 / 9],
    ['1:1', '1:1 Square', 1],
    ['4:5', '4:5 Portrait', 4 / 5],
  ];

  const FONTS = ['Arial Black', 'Impact', 'Inter', 'Montserrat', 'Helvetica Neue', 'Arial', 'Georgia', 'Courier New', 'system-ui'];

  function hexToRgba(hex, alpha) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }

  // ---------- state ----------
  function createState(srcW, srcH) {
    return {
      srcW,
      srcH,
      aspect: 'match',
      zoom: 1,
      cx: 0.5,
      cy: 0.5,
      adj: { brightness: 100, contrast: 100, saturation: 100 },
      layers: [],
    };
  }

  function newLayer(state) {
    return {
      id: uid(),
      text: 'YOUR TEXT',
      font: 'Arial Black',
      weight: 900,
      size: 11, // % of the output's short edge
      color: '#ffffff',
      align: 'center',
      x: 0.5,
      y: 0.2,
      rot: 0,
      stroke: { on: true, color: '#000000', width: 12 }, // width: % of font size
      box: { on: false, color: '#ffde00', opacity: 100, pad: 35, radius: 30 }, // pad: % of font size, radius: % of max
      shadow: { on: true },
      ...(state.lastStyle ? JSON.parse(state.lastStyle) : {}),
    };
  }

  function hasEdits(state) {
    const a = state.adj;
    return state.layers.length > 0 || state.aspect !== 'match' || state.zoom > 1.001 ||
      a.brightness !== 100 || a.contrast !== 100 || a.saturation !== 100;
  }

  const filterCss = (adj) => `brightness(${adj.brightness}%) contrast(${adj.contrast}%) saturate(${adj.saturation}%)`;

  function aspectValue(state) {
    const found = ASPECTS.find((a) => a[0] === state.aspect);
    return (found && found[2]) || state.srcW / state.srcH;
  }

  // Crop rectangle in source pixels. Also clamps the stored centre.
  function cropRect(state) {
    const { srcW, srcH } = state;
    const A = aspectValue(state);
    const w0 = Math.min(srcW, srcH * A);
    const h0 = w0 / A;
    const w = w0 / state.zoom;
    const h = h0 / state.zoom;
    const x = clamp(state.cx * srcW - w / 2, 0, srcW - w);
    const y = clamp(state.cy * srcH - h / 2, 0, srcH - h);
    state.cx = (x + w / 2) / srcW;
    state.cy = (y + h / 2) / srcH;
    return { x, y, w, h };
  }

  // Export size: keep native detail, at least 1920 and at most 3840 on the long edge.
  function outputSize(state) {
    const c = cropRect(state);
    const A = aspectValue(state);
    const long = Math.round(clamp(Math.max(c.w, c.h), 1920, 3840));
    return A >= 1 ? { w: long, h: Math.round(long / A) } : { w: Math.round(long * A), h: long };
  }

  // ---------- drawing ----------
  function layoutLayer(ctx, L, W, H) {
    const unit = Math.min(W, H) / 100;
    const fontPx = Math.max(1, L.size * unit);
    ctx.font = `${L.weight} ${fontPx}px "${L.font}", system-ui, sans-serif`;
    const lines = String(L.text || ' ').split('\n');
    const widths = lines.map((s) => ctx.measureText(s || ' ').width);
    const lineH = fontPx * 1.12;
    const textW = Math.max(...widths);
    const textH = lines.length * lineH;
    const strokeW = L.stroke.on ? (L.stroke.width / 100) * fontPx : 0;
    const pad = L.box.on ? (L.box.pad / 100) * fontPx : 0;
    const boxW = textW + strokeW * 2 + pad * 2;
    const boxH = textH + strokeW * 2 + pad * 1.4;
    return { fontPx, lines, widths, lineH, textW, textH, strokeW, boxW, boxH };
  }

  function drawLayer(ctx, L, W, H) {
    const m = layoutLayer(ctx, L, W, H);
    const cx = L.x * W;
    const cy = L.y * H;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((L.rot * Math.PI) / 180);

    const shadow = () => {
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = m.fontPx * 0.28;
      ctx.shadowOffsetY = m.fontPx * 0.07;
    };
    const noShadow = () => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; };

    if (L.box.on) {
      const r = (L.box.radius / 100) * Math.min(m.boxW, m.boxH) / 2;
      if (L.shadow.on) shadow();
      ctx.fillStyle = hexToRgba(L.box.color, L.box.opacity / 100);
      ctx.beginPath();
      ctx.roundRect(-m.boxW / 2, -m.boxH / 2, m.boxW, m.boxH, r);
      ctx.fill();
      noShadow();
    }

    ctx.textBaseline = 'middle';
    ctx.textAlign = L.align;
    const ax = L.align === 'left' ? -m.textW / 2 : L.align === 'right' ? m.textW / 2 : 0;
    const top = -m.textH / 2;

    if (L.stroke.on && m.strokeW > 0) {
      if (L.shadow.on && !L.box.on) shadow();
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth = m.strokeW * 2;
      ctx.strokeStyle = L.stroke.color;
      m.lines.forEach((s, i) => ctx.strokeText(s, ax, top + m.lineH * (i + 0.5)));
      noShadow();
    } else if (L.shadow.on && !L.box.on) {
      shadow();
    }
    ctx.fillStyle = L.color;
    m.lines.forEach((s, i) => ctx.fillText(s, ax, top + m.lineH * (i + 0.5)));
    ctx.restore();

    return { id: L.id, x: cx, y: cy, w: m.boxW, h: m.boxH, rot: L.rot };
  }

  // Draws the full composition into a W×H area. Returns layer bounds.
  function render(ctx, bitmap, state, W, H) {
    const c = cropRect(state);
    ctx.save();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.filter = filterCss(state.adj);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, c.x, c.y, c.w, c.h, 0, 0, W, H);
    ctx.restore();
    return state.layers.map((L) => drawLayer(ctx, L, W, H));
  }

  async function exportBlob(bitmap, state, maxBytes) {
    const { w, h } = outputSize(state);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    render(c.getContext('2d'), bitmap, state, w, h);
    let q = 0.95;
    let blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
    while (blob.size > maxBytes && q > 0.55) {
      q -= 0.1;
      blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
    }
    return { blob, width: w, height: h };
  }

  // ---------- editor UI ----------
  const CSS = `
    .ed { display:flex; flex-direction:column; min-height:0; }
    .ed-body { display:flex; gap:20px; padding:16px 20px; min-height:0; }
    .ed-stage { flex:1 1 auto; display:flex; align-items:center; justify-content:center; min-width:0;
      background:repeating-conic-gradient(#2a2a2a 0 25%, #242424 0 50%) 0 0/20px 20px; border-radius:8px; }
    .ed-stage canvas { display:block; border-radius:4px; cursor:grab; touch-action:none; box-shadow:0 2px 16px rgba(0,0,0,.5); }
    .ed-stage canvas.dragging { cursor:grabbing; }
    .ed-side { flex:0 0 300px; overflow-y:auto; max-height:calc(94vh - 170px); padding-right:4px; display:flex; flex-direction:column; gap:14px; }
    .sec { background:#2a2a2a; border-radius:8px; padding:12px; display:flex; flex-direction:column; gap:10px; }
    .sec h3 { margin:0; font-size:12px; font-weight:500; letter-spacing:.06em; text-transform:uppercase; color:#aaa; }
    .f { display:flex; flex-direction:column; gap:4px; font-size:13px; }
    .f > label, .lab { display:flex; justify-content:space-between; align-items:center; gap:8px; }
    .f input[type=range] { width:100%; accent-color:#3ea6ff; }
    .inline { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
    select, textarea, input[type=text] { background:#181818; color:#f1f1f1; border:1px solid #444; border-radius:6px;
      font:13px Roboto, Arial, sans-serif; padding:6px 8px; }
    select { height:32px; }
    textarea { resize:vertical; min-height:52px; width:100%; }
    input[type=color] { width:32px; height:28px; padding:0; border:1px solid #444; border-radius:6px; background:none; cursor:pointer; }
    .chk { display:flex; align-items:center; gap:6px; font-size:13px; cursor:pointer; }
    .chk input { accent-color:#3ea6ff; }
    .seg { display:inline-flex; border:1px solid #444; border-radius:6px; overflow:hidden; }
    .seg button { background:#181818; color:#ccc; border:0; height:28px; padding:0 10px; cursor:pointer; font:13px Roboto, Arial, sans-serif; }
    .seg button.on { background:#3ea6ff; color:#0f0f0f; }
    .layers { display:flex; flex-direction:column; gap:4px; }
    .layer { display:flex; align-items:center; gap:6px; background:#1d1d1d; border:1px solid transparent; border-radius:6px;
      padding:4px 6px 4px 10px; cursor:pointer; font-size:13px; }
    .layer.sel { border-color:#3ea6ff; }
    .layer span { flex:1; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
    .ib { background:none; border:0; color:#aaa; cursor:pointer; font-size:14px; padding:2px 6px; border-radius:4px; }
    .ib:hover { background:#333; color:#fff; }
    .sub { border-top:1px solid #383838; padding-top:10px; display:flex; flex-direction:column; gap:8px; }
    .hint { color:#888; font-size:12px; }
  `;

  function mount(panel, opts) {
    const { bitmap, state, onBack, onApply, onClose } = opts;
    let selId = state.layers.length ? state.layers[state.layers.length - 1].id : null;
    let bounds = [];
    let guides = { v: false, h: false };
    let cssW = 0;
    let cssH = 0;

    // ---- history
    const snap = () => JSON.stringify({ aspect: state.aspect, zoom: state.zoom, cx: state.cx, cy: state.cy, adj: state.adj, layers: state.layers });
    const hist = [snap()];
    let hi = 0;
    function commit() {
      const s = snap();
      if (s === hist[hi]) return;
      hist.splice(hi + 1);
      hist.push(s);
      if (hist.length > 150) hist.shift();
      hi = hist.length - 1;
      syncUndo();
    }
    function restore(s) {
      const v = JSON.parse(s);
      Object.assign(state, v);
      if (!state.layers.find((l) => l.id === selId)) selId = null;
      buildSide();
      layoutStage();
      syncUndo();
    }
    const undo = () => { if (hi > 0) restore(hist[--hi]); };
    const redo = () => { if (hi < hist.length - 1) restore(hist[++hi]); };

    // ---- DOM
    const style = el('style', { text: CSS });
    const canvas = el('canvas');
    const stage = el('div', { class: 'ed-stage' }, canvas);
    const side = el('div', { class: 'ed-side' });
    const undoBtn = el('button', { class: 'btn', type: 'button', text: '↶ Undo', title: 'Undo (⌘/Ctrl+Z)', onclick: undo });
    const redoBtn = el('button', { class: 'btn', type: 'button', text: '↷ Redo', title: 'Redo (⌘/Ctrl+Shift+Z)', onclick: redo });
    const sizeTxt = el('div', { class: 'hint' });
    const applyBtn = el('button', { class: 'btn primary', type: 'button', text: 'Set as thumbnail' });
    const root = el('div', { class: 'ed' },
      style,
      el('div', { class: 'hd' },
        el('div', { class: 'inline' },
          el('button', { class: 'btn ghost', type: 'button', text: '← Frames', title: 'Back to choosing a frame', onclick: () => { commit(); onBack(); } }),
          el('h2', { text: 'Edit thumbnail' })),
        el('button', { class: 'x', type: 'button', text: '×', title: 'Close', onclick: onClose })),
      el('div', { class: 'ed-body' }, stage, side),
      el('div', { class: 'ft' },
        el('div', { class: 'inline' }, undoBtn, redoBtn, sizeTxt),
        el('div', { class: 'row' },
          el('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: onClose }),
          applyBtn)));
    panel.append(root);

    applyBtn.addEventListener('click', async () => {
      applyBtn.disabled = true;
      const prev = sizeTxt.textContent;
      sizeTxt.textContent = 'Rendering full resolution…';
      try { await onApply(); } catch (err) { sizeTxt.textContent = err.message; return; } finally { applyBtn.disabled = false; }
      sizeTxt.textContent = prev;
    });

    function syncUndo() {
      undoBtn.disabled = hi <= 0;
      redoBtn.disabled = hi >= hist.length - 1;
    }

    // ---- stage sizing + drawing
    function layoutStage() {
      const A = aspectValue(state);
      const maxW = Math.max(240, stage.clientWidth - 24);
      const maxH = Math.max(240, Math.min(window.innerHeight * 0.62, 680));
      let h = maxH;
      let w = h * A;
      if (w > maxW) { w = maxW; h = w / A; }
      cssW = Math.round(w);
      cssH = Math.round(h);
      const dpr = window.devicePixelRatio || 1;
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      stage.style.minHeight = `${cssH + 24}px`;
      draw();
    }

    let rafQueued = false;
    function draw() {
      if (rafQueued) return;
      rafQueued = true;
      requestAnimationFrame(() => {
        rafQueued = false;
        const ctx = canvas.getContext('2d');
        const dpr = canvas.width / cssW;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        bounds = render(ctx, bitmap, state, cssW, cssH);
        // selection + snap guides
        ctx.save();
        if (guides.v || guides.h) {
          ctx.strokeStyle = '#ff3ea5';
          ctx.lineWidth = 1;
          ctx.beginPath();
          if (guides.v) { ctx.moveTo(cssW / 2, 0); ctx.lineTo(cssW / 2, cssH); }
          if (guides.h) { ctx.moveTo(0, cssH / 2); ctx.lineTo(cssW, cssH / 2); }
          ctx.stroke();
        }
        const b = bounds.find((x) => x.id === selId);
        if (b) {
          ctx.translate(b.x, b.y);
          ctx.rotate((b.rot * Math.PI) / 180);
          ctx.setLineDash([6, 4]);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = '#3ea6ff';
          ctx.strokeRect(-b.w / 2 - 4, -b.h / 2 - 4, b.w + 8, b.h + 8);
        }
        ctx.restore();
        const out = outputSize(state);
        sizeTxt.textContent = `Exports at ${out.w}×${out.h}`;
      });
    }

    // ---- pointer: move text or pan image
    function hit(px, py) {
      for (let i = bounds.length - 1; i >= 0; i--) {
        const b = bounds[i];
        const a = (-b.rot * Math.PI) / 180;
        const dx = px - b.x;
        const dy = py - b.y;
        const lx = dx * Math.cos(a) - dy * Math.sin(a);
        const ly = dx * Math.sin(a) + dy * Math.cos(a);
        if (Math.abs(lx) <= b.w / 2 + 6 && Math.abs(ly) <= b.h / 2 + 6) return b.id;
      }
      return null;
    }

    let drag = null;
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    canvas.addEventListener('pointerdown', (e) => {
      const p = pos(e);
      const id = hit(p.x, p.y);
      canvas.setPointerCapture(e.pointerId);
      canvas.classList.add('dragging');
      if (id) {
        if (id !== selId) { selId = id; buildSide(); }
        const L = state.layers.find((l) => l.id === id);
        drag = { kind: 'layer', L, ox: L.x * cssW - p.x, oy: L.y * cssH - p.y };
      } else {
        if (selId) { selId = null; buildSide(); }
        drag = { kind: 'pan', last: p };
      }
      draw();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) {
        canvas.style.cursor = hit(pos(e).x, pos(e).y) ? 'move' : '';
        return;
      }
      const p = pos(e);
      if (drag.kind === 'layer') {
        let x = p.x + drag.ox;
        let y = p.y + drag.oy;
        guides = { v: Math.abs(x - cssW / 2) < 7, h: Math.abs(y - cssH / 2) < 7 };
        if (guides.v) x = cssW / 2;
        if (guides.h) y = cssH / 2;
        drag.L.x = clamp(x / cssW, 0, 1);
        drag.L.y = clamp(y / cssH, 0, 1);
      } else {
        const c = cropRect(state);
        state.cx -= ((p.x - drag.last.x) * (c.w / cssW)) / state.srcW;
        state.cy -= ((p.y - drag.last.y) * (c.h / cssH)) / state.srcH;
        cropRect(state);
        drag.last = p;
      }
      draw();
    });
    const endDrag = () => {
      if (!drag) return;
      drag = null;
      guides = { v: false, h: false };
      canvas.classList.remove('dragging');
      commit();
      draw();
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('dblclick', (e) => {
      const p = pos(e);
      if (hit(p.x, p.y)) { const ta = side.querySelector('textarea'); if (ta) { ta.focus(); ta.select(); } }
    });

    let wheelCommit = null;
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = pos(e);
      const before = cropRect(state);
      const sx = before.x + (p.x / cssW) * before.w;
      const sy = before.y + (p.y / cssH) * before.h;
      state.zoom = clamp(state.zoom * Math.exp(-e.deltaY * 0.0015), 1, 5);
      const A = aspectValue(state);
      const w0 = Math.min(state.srcW, state.srcH * A);
      const w = w0 / state.zoom;
      const h = w / A;
      state.cx = (sx - (p.x / cssW) * w + w / 2) / state.srcW;
      state.cy = (sy - (p.y / cssH) * h + h / 2) / state.srcH;
      cropRect(state);
      syncZoom();
      draw();
      clearTimeout(wheelCommit);
      wheelCommit = setTimeout(commit, 350);
    }, { passive: false });

    // ---- sidebar
    let zoomInput = null;
    let zoomVal = null;
    function syncZoom() {
      if (zoomInput) zoomInput.value = Math.round(state.zoom * 100);
      if (zoomVal) zoomVal.textContent = `${Math.round(state.zoom * 100)}%`;
    }

    function range(label, min, max, get, set, unit = '%', step = 1) {
      const val = el('span', { text: `${get()}${unit}` });
      const inp = el('input', { type: 'range', min, max, step, value: get() });
      inp.addEventListener('input', () => { set(+inp.value); val.textContent = `${inp.value}${unit}`; draw(); });
      inp.addEventListener('change', commit);
      return { node: el('div', { class: 'f' }, el('label', {}, label, val), inp), inp, val };
    }
    function color(get, set) {
      const c = el('input', { type: 'color', value: get() });
      c.addEventListener('input', () => { set(c.value); draw(); });
      c.addEventListener('change', commit);
      return c;
    }
    function check(label, get, set) {
      const c = el('input', { type: 'checkbox', checked: get() });
      c.addEventListener('change', () => { set(c.checked); commit(); buildSide(); });
      return el('label', { class: 'chk' }, c, label);
    }

    function cropSection() {
      const sel = el('select', {}, ASPECTS.map(([k, label]) => el('option', { value: k, text: label })));
      sel.value = state.aspect;
      sel.addEventListener('change', () => { state.aspect = sel.value; state.zoom = 1; commit(); layoutStage(); });
      const z = range('Zoom', 100, 500, () => Math.round(state.zoom * 100), (v) => { state.zoom = v / 100; cropRect(state); });
      zoomInput = z.inp;
      zoomVal = z.val;
      const reset = el('button', { class: 'btn', type: 'button', text: 'Reset crop',
        onclick: () => { state.zoom = 1; state.cx = 0.5; state.cy = 0.5; syncZoom(); commit(); draw(); } });
      return el('div', { class: 'sec' }, el('h3', { text: 'Crop & zoom' }),
        el('div', { class: 'f' }, el('label', {}, 'Shape'), sel), z.node, reset,
        el('div', { class: 'hint', text: 'Drag the picture to reposition. Scroll on it to zoom.' }));
    }

    function adjustSection() {
      const a = state.adj;
      const reset = el('button', { class: 'btn', type: 'button', text: 'Reset',
        onclick: () => { a.brightness = a.contrast = a.saturation = 100; commit(); buildSide(); draw(); } });
      return el('div', { class: 'sec' }, el('h3', { text: 'Adjust' }),
        range('Brightness', 50, 150, () => a.brightness, (v) => (a.brightness = v)).node,
        range('Contrast', 50, 150, () => a.contrast, (v) => (a.contrast = v)).node,
        range('Saturation', 0, 200, () => a.saturation, (v) => (a.saturation = v)).node,
        reset);
    }

    function textSection() {
      const add = el('button', { class: 'btn', type: 'button', text: '+ Add text', onclick: () => {
        const L = newLayer(state);
        // stagger new layers so they don't stack exactly
        L.y = clamp(0.2 + 0.12 * (state.layers.length % 5), 0.1, 0.9);
        state.layers.push(L);
        selId = L.id;
        commit();
        buildSide();
        draw();
        const ta = side.querySelector('textarea');
        if (ta) { ta.focus(); ta.select(); }
      } });
      const list = el('div', { class: 'layers' }, state.layers.slice().reverse().map((L) =>
        el('div', { class: `layer${L.id === selId ? ' sel' : ''}`, onclick: () => { selId = L.id; buildSide(); draw(); } },
          el('span', { text: (L.text || ' ').split('\n')[0] || '(empty)' }),
          el('button', { class: 'ib', type: 'button', title: 'Duplicate', text: '⧉', onclick: (e) => { e.stopPropagation(); duplicate(L.id); } }),
          el('button', { class: 'ib', type: 'button', title: 'Delete', text: '✕', onclick: (e) => { e.stopPropagation(); remove(L.id); } }))));
      const sec = el('div', { class: 'sec' }, el('h3', { text: 'Text' }), add);
      if (state.layers.length) sec.append(list);
      const L = state.layers.find((l) => l.id === selId);
      if (L) sec.append(layerProps(L));
      else if (state.layers.length) sec.append(el('div', { class: 'hint', text: 'Click text on the picture or in the list to edit it.' }));
      return sec;
    }

    function rememberStyle(L) {
      const { text, id, x, y, ...style } = L;
      state.lastStyle = JSON.stringify(style);
    }

    function layerProps(L) {
      const ta = el('textarea', { rows: '2', value: L.text });
      ta.addEventListener('input', () => {
        L.text = ta.value;
        const row = side.querySelector('.layer.sel span');
        if (row) row.textContent = ta.value.split('\n')[0] || '(empty)';
        draw();
      });
      ta.addEventListener('change', commit);

      const isPreset = FONTS.includes(L.font);
      const fontSel = el('select', {}, FONTS.map((f) => el('option', { value: f, text: f })), el('option', { value: '__custom', text: 'Other installed font…' }));
      fontSel.value = isPreset ? L.font : '__custom';
      const custom = el('input', { type: 'text', placeholder: 'Font name, e.g. Futura', value: isPreset ? '' : L.font,
        style: `display:${isPreset ? 'none' : 'block'}` });
      fontSel.addEventListener('change', () => {
        if (fontSel.value === '__custom') { custom.style.display = 'block'; custom.focus(); return; }
        custom.style.display = 'none';
        L.font = fontSel.value; commit(); draw();
      });
      custom.addEventListener('input', () => { if (custom.value.trim()) { L.font = custom.value.trim(); draw(); } });
      custom.addEventListener('change', commit);

      const weight = el('select', {}, [[400, 'Regular'], [700, 'Bold'], [900, 'Black']].map(([v, t]) => el('option', { value: v, text: t })));
      weight.value = String(L.weight);
      weight.addEventListener('change', () => { L.weight = +weight.value; commit(); draw(); });

      const seg = el('div', { class: 'seg' }, ['left', 'center', 'right'].map((a) =>
        el('button', { type: 'button', class: L.align === a ? 'on' : '', title: `Align ${a}`, text: { left: '⇤', center: '↔', right: '⇥' }[a],
          onclick: () => { L.align = a; commit(); buildSide(); draw(); } })));

      const strokeSub = L.stroke.on ? el('div', { class: 'inline' },
        color(() => L.stroke.color, (v) => (L.stroke.color = v)),
        el('div', { style: 'flex:1' }, range('Width', 1, 40, () => L.stroke.width, (v) => (L.stroke.width = v)).node)) : null;

      const boxSub = L.box.on ? el('div', { class: 'sub', style: 'border:0;padding:0' },
        el('div', { class: 'inline' },
          color(() => L.box.color, (v) => (L.box.color = v)),
          el('div', { style: 'flex:1' }, range('Opacity', 0, 100, () => L.box.opacity, (v) => (L.box.opacity = v)).node)),
        range('Padding', 0, 120, () => L.box.pad, (v) => (L.box.pad = v)).node,
        range('Corner roundness', 0, 100, () => L.box.radius, (v) => (L.box.radius = v)).node) : null;

      const centre = el('button', { class: 'btn', type: 'button', text: 'Centre', title: 'Centre horizontally',
        onclick: () => { L.x = 0.5; commit(); draw(); } });
      const styleSave = () => rememberStyle(L);

      const box = el('div', { class: 'sub' },
        ta,
        el('div', { class: 'inline' }, fontSel, weight),
        custom,
        el('div', { class: 'inline' }, el('span', { class: 'lab', text: 'Fill' }), color(() => L.color, (v) => (L.color = v)), seg, centre),
        range('Size', 2, 40, () => L.size, (v) => (L.size = v), '').node,
        range('Rotation', -30, 30, () => L.rot, (v) => (L.rot = v), '°').node,
        check('Stroke (outline)', () => L.stroke.on, (v) => (L.stroke.on = v)), strokeSub,
        check('Box behind text', () => L.box.on, (v) => (L.box.on = v)), boxSub,
        check('Drop shadow', () => L.shadow.on, (v) => (L.shadow.on = v)));
      box.addEventListener('change', styleSave);
      return box;
    }

    function duplicate(id) {
      const L = state.layers.find((l) => l.id === id);
      if (!L) return;
      const copy = JSON.parse(JSON.stringify(L));
      copy.id = uid();
      copy.x = clamp(L.x + 0.03, 0, 1);
      copy.y = clamp(L.y + 0.03, 0, 1);
      state.layers.push(copy);
      selId = copy.id;
      commit(); buildSide(); draw();
    }
    function remove(id) {
      state.layers = state.layers.filter((l) => l.id !== id);
      if (selId === id) selId = null;
      commit(); buildSide(); draw();
    }

    function buildSide() {
      const scroll = side.scrollTop;
      side.replaceChildren(cropSection(), textSection(), adjustSection());
      side.scrollTop = scroll;
    }

    // ---- keyboard (called by the picker's key handler)
    function handleKey(e) {
      const tag = (e.composedPath()[0] || {}).tagName || '';
      const typing = /INPUT|TEXTAREA|SELECT/.test(tag);
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); return redo(); }
      if (typing) return;
      const L = state.layers.find((l) => l.id === selId);
      if (e.key === 'Escape') { if (selId) { selId = null; buildSide(); draw(); } return; }
      if (!L) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(L.id); return; }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(L.id); return; }
      const step = e.shiftKey ? 0.02 : 0.002;
      const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (moves[e.key]) {
        e.preventDefault();
        L.x = clamp(L.x + moves[e.key][0], 0, 1);
        L.y = clamp(L.y + moves[e.key][1], 0, 1);
        draw();
        clearTimeout(wheelCommit);
        wheelCommit = setTimeout(commit, 350);
      }
    }

    const onResize = () => layoutStage();
    window.addEventListener('resize', onResize);

    buildSide();
    syncUndo();
    requestAnimationFrame(layoutStage);

    return {
      handleKey,
      destroy() {
        window.removeEventListener('resize', onResize);
        root.remove();
      },
    };
  }

  window.__ytfpEditor = { createState, hasEdits, filterCss, outputSize, render, exportBlob, mount };
})();
