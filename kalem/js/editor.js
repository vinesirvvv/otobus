'use strict';
/* ===== Kalem AI — düzenleyici ===== */
const PEN_COLORS = ['#1e1e24', '#2563eb', '#e11d48', '#16a34a', '#f97316', '#9333ea', '#0891b2', '#ffffff'];
const HL_COLORS = ['#ffe14d', '#7cf29a', '#ff8fd0', '#7cc7ff', '#ffb86b', '#c4a5ff'];
const SHAPES = [['line', 'Çizgi'], ['arrow', 'Ok'], ['rect', 'Dikdörtgen'], ['ellipse', 'Daire'], ['triangle', 'Üçgen'], ['star', 'Yıldız'], ['table', 'Tablo']];
const MIN_S = 0.2, MAX_S = 6, PAGE_GAP = 44;
const CLOSED_SHAPES = ['rect', 'ellipse', 'triangle', 'star'];

const Ed = {
  nb: null, pi: 0,
  view: { s: 1, x: 0, y: 0 },
  tool: 'pen',
  opts: { pen: { c: '#1e1e24', w: 4, st: 'fountain', presets: [2, 4, 8], pi: 1 }, hl: { c: '#ffe14d', w: 24, presets: [14, 24, 40], pi: 1 }, eraser: { w: 30, mode: 'part', presets: [16, 30, 60], pi: 1 }, shape: { kind: 'rect', w: 3, fill: false, presets: [2, 3, 6], pi: 1 }, text: { s: 26, f: 'sans' } },
  hist: { u: [], r: [] },
  sel: null,
  penSeen: false,
  penBtn: false,
  clip: null,
  laser: [],
  onChange: null,
  page() { return this.nb.pages[this.pi]; },
};

(function () {
  let stage, base, live, cb, cl, dpr = 1, cw = 1, ch = 1, rect = { left: 0, top: 0 };
  let act = null, hover = null, rafB = 0, rafL = 0, stageBg = '#e7e9f0';
  const ptrs = new Map();
  let snap = null, snapView = null;

  Ed.init = function () {
    stage = $('#stage'); base = $('#cvBase'); live = $('#cvLive');
    cb = base.getContext('2d');
    cl = (Settings.v.lowLatency !== false && live.getContext('2d', { desynchronized: true })) || live.getContext('2d');
    new ResizeObserver(resize).observe(stage);
    live.addEventListener('pointerdown', onDown);
    live.addEventListener('pointermove', onMove);
    live.addEventListener('pointerup', onUp);
    live.addEventListener('pointercancel', onUp);
    live.addEventListener('pointerleave', () => { if (hover) { hover = null; renderLive(); } });
    live.addEventListener('contextmenu', e => e.preventDefault());
    stage.addEventListener('wheel', onWheel, { passive: false });
    onImageLoaded = () => { requestRender(); };
    const saved = Settings.v.tools;
    if (saved) deepMerge(Ed.opts, saved);
    if ((Settings.v.toolsVer || 0) < 3) { Ed.opts.pen.w = Math.max(Ed.opts.pen.w, 4); Settings.v.toolsVer = 3; Settings.v.tools = Ed.opts; Settings.save(); }
    for (const k of ['pen', 'hl', 'eraser', 'shape']) { const o = Ed.opts[k]; if (!Array.isArray(o.presets) || o.presets.length !== 3) o.presets = k === 'pen' ? [2, 4, 8] : [o.w / 2, o.w, o.w * 2]; o.pi = clamp(o.pi | 0, 0, 2); o.presets[o.pi] = o.w; }
    $$('#tools .tool').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
    $('#btnUndo').onclick = () => undo();
    $('#btnRedo').onclick = () => redo();
    $('#pgPrev').onclick = () => goPage(Ed.pi - 1);
    $('#pgNext').onclick = () => goPage(Ed.pi + 1);
    $('#pgAdd').onclick = () => addPage();
    $('#zoomPill').onclick = () => { const fw = fitWidthView(); if (Math.abs(Ed.view.s - fw.s) < 0.01) fitPage(); else fitWidth(); };
    $$('#selBar button').forEach(b => b.addEventListener('click', () => selAction(b.dataset.sel)));
    document.addEventListener('keydown', onKey);
    setTool('pen', true);
    refreshTheme();
  };
  Ed.refreshTheme = refreshTheme;
  window.__penBtn = on => {
    Ed.penBtn = !!on;
    if (hover) { hover.btn = Ed.penBtn; requestLive(); }
    if (on && act && act.kind === 'draw' && act.ptype === 'pen' && !act.byButton) switchToButtonTool();
  };
  Ed._act = () => act;
  function refreshTheme() { stageBg = getComputedStyle(document.body).getPropertyValue('--stage').trim() || '#e7e9f0'; requestRender(); }

  function resize() {
    const r = stage.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    const ncw = Math.max(1, r.width), nch = Math.max(1, r.height);
    const first = cw <= 1;
    // görünümü merkezde tut
    if (!first && Ed.nb) { Ed.view.x += (ncw - cw) / 2; }
    cw = ncw; ch = nch;
    for (const c of [base, live]) { c.width = Math.round(cw * dpr); c.height = Math.round(ch * dpr); }
    if (Ed.nb) { if (first) fitWidth(); clampView(); }
    renderBase(); renderLive();
  }

  /* ---------- görünüm ---------- */
  function topInset() { const b = $('#edBar'); return b ? Math.min(ch * 0.4, b.offsetHeight) : 0; }
  Ed.topInset = topInset;
  const offY = i => i * (PAGE_H + PAGE_GAP);
  const docH = () => Ed.nb ? Ed.nb.pages.length * (PAGE_H + PAGE_GAP) - PAGE_GAP : PAGE_H;
  Ed.offY = offY;
  function pageAtDocY(dy) { return clamp(Math.floor((dy + PAGE_GAP / 2) / (PAGE_H + PAGE_GAP)), 0, Ed.nb.pages.length - 1); }
  function pageAtClient(cy) { return pageAtDocY((cy - rect.top - Ed.view.y) / Ed.view.s); }
  function fitWidthView() {
    const s = clamp((cw - 32) / PAGE_W, MIN_S, 1.4);
    return { s, x: (cw - PAGE_W * s) / 2, y: topInset() + 10 - offY(Ed.pi) * s };
  }
  function fitWidth() { Ed.view = fitWidthView(); clampView(); requestRender(); renderLive(); updateZoom(); }
  function fitPage() {
    const top = topInset() + 10;
    const s = clamp(Math.min((cw - 32) / PAGE_W, (ch - top - 80) / PAGE_H), MIN_S, MAX_S);
    Ed.view = { s, x: (cw - PAGE_W * s) / 2, y: Math.max(top, top + (ch - top - 70 - PAGE_H * s) / 2) - offY(Ed.pi) * s };
    clampView(); requestRender(); renderLive(); updateZoom();
  }
  Ed.fitWidth = fitWidth; Ed.fitPage = fitPage;
  function clampView() {
    const v = Ed.view, m = 40, pw = PAGE_W * v.s, ph = PAGE_H * v.s;
    v.x = pw + 2 * m <= cw ? clamp(v.x, m, cw - pw - m) : clamp(v.x, cw - pw - m, m);
    const mb = 80, top = topInset() + 8, dh = docH() * v.s;
    v.y = dh + top + mb <= ch ? clamp(v.y, top, ch - dh - mb) : clamp(v.y, ch - dh - mb, top);
  }
  /* kaydırınca ekranın ortasındaki sayfa "geçerli sayfa" olur */
  function syncCurrentPage() {
    if (!Ed.nb || act) return;
    const i = pageAtDocY((ch / 2 - Ed.view.y) / Ed.view.s);
    if (i !== Ed.pi) { Ed.sel = null; $('#selBar').classList.add('hidden'); Ed.pi = i; Ed.nb.lastPage = i; updatePageInfo(); renderLive(); }
  }
  function updateZoom() { $('#zoomPill').textContent = Math.round(Ed.view.s * 100) + '%'; }
  const toPage = (cx, cy) => [(cx - rect.left - Ed.view.x) / Ed.view.s, (cy - rect.top - Ed.view.y) / Ed.view.s - offY(Ed.pi)];
  const toScreen = (x, y) => [x * Ed.view.s + Ed.view.x, (y + offY(Ed.pi)) * Ed.view.s + Ed.view.y];
  const docToScreen = (x, y) => [x * Ed.view.s + Ed.view.x, y * Ed.view.s + Ed.view.y];

  /* ---------- çizim ---------- */
  function requestRender() { if (!rafB) rafB = requestAnimationFrame(() => { rafB = 0; renderBase(); }); }
  function requestLive() { if (!rafL) rafL = requestAnimationFrame(() => { rafL = 0; renderLive(); }); }
  Ed.requestRender = requestRender;

  function renderBase() {
    cb.setTransform(1, 0, 0, 1, 0, 0);
    cb.fillStyle = stageBg;
    cb.fillRect(0, 0, base.width, base.height);
    if (!Ed.nb || !Ed.page()) return;
    const v = Ed.view, pages = Ed.nb.pages;
    const hidden = act && (act.kind === 'move' || act.kind === 'scale' || act.kind === 'rotate') && Ed.sel ? Ed.sel.ids : null;
    for (let i = 0; i < pages.length; i++) {
      const top = v.y + offY(i) * v.s, hgt = PAGE_H * v.s;
      if (top > ch + 4 || top + hgt < -4) continue;
      cb.setTransform(dpr, 0, 0, dpr, 0, 0);
      cb.save();
      cb.shadowColor = 'rgba(20,22,40,.16)'; cb.shadowBlur = 16; cb.shadowOffsetY = 3;
      cb.fillStyle = '#fff';
      cb.fillRect(v.x, top, PAGE_W * v.s, hgt);
      cb.restore();
      cb.setTransform(dpr * v.s, 0, 0, dpr * v.s, dpr * v.x, dpr * top);
      cb.save();
      cb.beginPath(); cb.rect(0, 0, PAGE_W, PAGE_H); cb.clip();
      drawPageBg(cb, pages[i]);
      drawItems(cb, pages[i].items, i === Ed.pi ? hidden : null);
      cb.restore();
    }
  }
  function beginGesture() {
    if (rafB) { cancelAnimationFrame(rafB); rafB = 0; renderBase(); }
    snap = document.createElement('canvas'); snap.width = base.width; snap.height = base.height;
    snap.getContext('2d').drawImage(base, 0, 0);
    snapView = { ...Ed.view };
  }
  function gestureFrame() {
    if (rafB) return;
    rafB = requestAnimationFrame(() => {
      rafB = 0;
      if (!snap) { renderBase(); return; }
      const v = Ed.view, r = v.s / snapView.s;
      // kaydırmada (ölçek aynı) tam çizim: alttaki sayfalar boş görünmesin
      // yakınlaştırmada görüntü çok değişince yeniden çizip anlık görüntüyü tazele
      if (Math.abs(r - 1) < 0.002 || r < 0.8 || r > 1.4) {
        renderBase();
        if (Math.abs(r - 1) >= 0.002) { snap.getContext('2d').drawImage(base, 0, 0); snapView = { ...v }; }
        renderLive(); return;
      }
      cb.setTransform(1, 0, 0, 1, 0, 0);
      cb.fillStyle = stageBg; cb.fillRect(0, 0, base.width, base.height);
      cb.drawImage(snap, (v.x - snapView.x * r) * dpr, (v.y - snapView.y * r) * dpr, snap.width * r, snap.height * r);
      renderLive();
    });
  }
  function endGesture() { snap = null; syncCurrentPage(); requestRender(); renderLive(); updateZoom(); }

  function renderLive() {
    cl.setTransform(1, 0, 0, 1, 0, 0);
    cl.clearRect(0, 0, live.width, live.height);
    if (!Ed.nb || !Ed.page()) return;
    const v = Ed.view;
    cl.setTransform(dpr * v.s, 0, 0, dpr * v.s, dpr * v.x, dpr * (v.y + offY(Ed.pi) * v.s));
    cl._dark = Ed.page().paper === 'dark';
    if (act && act.kind === 'draw') drawStroke(cl, act.pred ? { ...act.stroke, p: act.stroke.p.concat(act.pred) } : act.stroke, true);
    if (act && act.kind === 'shape' && act.prevMany) for (const ps of act.prevMany) drawStroke(cl, ps, true);
    else if (act && act.kind === 'shape' && act.prev) drawStroke(cl, act.prev, true);
    if (act && act.kind === 'lasso' && act.poly.length > 2) {
      cl.save();
      cl.lineWidth = 1.6 / v.s; cl.setLineDash([6 / v.s, 5 / v.s]); cl.strokeStyle = '#5b5bf6'; cl.fillStyle = 'rgba(91,91,246,.07)';
      cl.beginPath(); cl.moveTo(act.poly[0], act.poly[1]);
      for (let i = 2; i < act.poly.length; i += 2) cl.lineTo(act.poly[i], act.poly[i + 1]);
      cl.closePath(); cl.fill(); cl.stroke(); cl.restore();
    }
    // seçim
    if (Ed.sel) {
      let b = Ed.sel.box;
      const pg = Ed.page();
      if (act && (act.kind === 'move' || act.kind === 'scale' || act.kind === 'rotate')) {
        cl.save();
        if (act.kind === 'move') cl.translate(act.dx, act.dy);
        else if (act.kind === 'rotate') { cl.translate(act.cx, act.cy); cl.rotate(act.ang); cl.translate(-act.cx, -act.cy); }
        else { cl.translate(b.x, b.y); cl.scale(act.f, act.f); cl.translate(-b.x, -b.y); }
        for (const it of pg.items) if (Ed.sel.ids.has(it.id)) drawItem(cl, it);
        cl.restore();
        b = act.kind === 'move' ? { x: b.x + act.dx, y: b.y + act.dy, w: b.w, h: b.h } : act.kind === 'rotate' ? b : { x: b.x, y: b.y, w: b.w * act.f, h: b.h * act.f };
      }
      const pad = 8 / v.s;
      cl.save();
      cl.lineWidth = 1.5 / v.s; cl.setLineDash([7 / v.s, 5 / v.s]); cl.strokeStyle = '#5b5bf6';
      cl.strokeRect(b.x - pad, b.y - pad, b.w + 2 * pad, b.h + 2 * pad);
      cl.setLineDash([]);
      cl.fillStyle = '#fff'; cl.lineWidth = 2.5 / v.s;
      cl.beginPath(); cl.arc(b.x + b.w + pad, b.y + b.h + pad, 9 / v.s, 0, 6.2832); cl.fill(); cl.stroke();
      if (!act || act.kind !== 'rotate') {
        const hx = b.x + b.w / 2, hy = b.y - pad - 30 / v.s;
        cl.lineWidth = 1.5 / v.s; cl.beginPath(); cl.moveTo(hx, b.y - pad); cl.lineTo(hx, hy + 11 / v.s); cl.stroke();
        cl.lineWidth = 2.5 / v.s; cl.beginPath(); cl.arc(hx, hy, 11 / v.s, 0, 6.2832); cl.fill(); cl.stroke();
        cl.lineWidth = 1.8 / v.s; cl.beginPath(); cl.arc(hx, hy, 5 / v.s, -2.6, 1.6); cl.stroke();
      }
      cl.restore();
      placeSelBar(b);
    } else $('#selBar').classList.add('hidden');
    // imleç önizlemesi (kalem havada / silgi)
    const hv = !act && hover ? hover : null;
    const eraseCur = act && act.kind === 'erase' ? act.cur : (hv && (Ed.tool === 'eraser' || (hv.btn && buttonTool() === 'eraser')) ? [hv.x, hv.y] : null);
    if (eraseCur) {
      cl.save(); cl.setTransform(dpr, 0, 0, dpr, 0, 0);
      const [sx, sy] = toScreen(eraseCur[0], eraseCur[1]);
      cl.strokeStyle = 'rgba(30,30,40,.6)'; cl.lineWidth = 1.5; cl.fillStyle = 'rgba(255,255,255,.4)';
      cl.beginPath(); cl.arc(sx, sy, Ed.opts.eraser.w / 2, 0, 6.2832); cl.fill(); cl.stroke(); cl.restore();
    } else if (hv && hv.pen && (Ed.tool === 'pen' || Ed.tool === 'hl')) {
      const o = Ed.tool === 'hl' ? Ed.opts.hl : Ed.opts.pen;
      const r = Math.max(1.5, (Ed.tool === 'hl' ? o.w / 2 : o.w / 2 * (PEN_STYLES[o.st] || PEN_STYLES.fountain).f(0.5)) * v.s);
      cl.save(); cl.setTransform(dpr, 0, 0, dpr, 0, 0);
      const [sx, sy] = toScreen(hv.x, hv.y);
      cl.globalAlpha = Ed.tool === 'hl' ? 0.5 : 0.75; cl.fillStyle = o.c;
      cl.beginPath(); cl.arc(sx, sy, r, 0, 6.2832); cl.fill();
      cl.globalAlpha = 0.6; cl.strokeStyle = '#fff'; cl.lineWidth = 1; cl.stroke(); cl.restore();
    }
    // lazer
    if (Ed.laser.length) {
      const now = performance.now();
      cl.save(); cl.setTransform(dpr, 0, 0, dpr, 0, 0);
      cl.lineCap = 'round'; cl.lineJoin = 'round';
      cl.shadowColor = '#ff2d55'; cl.shadowBlur = 14;
      for (const pass of [0, 1]) {
        cl.strokeStyle = pass ? '#ffffff' : '#ff2d55'; cl.lineWidth = pass ? 2.2 : 7; cl.shadowBlur = pass ? 0 : 14;
        for (let i = 1; i < Ed.laser.length; i++) {
          const a = Ed.laser[i - 1], b = Ed.laser[i];
          if (a.g !== b.g) continue;
          const life = b.end ? 1 - (now - b.end) / 700 : 1;
          if (life <= 0) continue;
          const [ax, ay] = docToScreen(a.x, a.y), [bx, by] = docToScreen(b.x, b.y);
          cl.globalAlpha = Math.min(1, life);
          cl.beginPath(); cl.moveTo(ax, ay); cl.lineTo(bx, by); cl.stroke();
        }
      }
      cl.restore();
    }
  }
  function placeSelBar(b) {
    const bar = $('#selBar');
    bar.classList.remove('hidden');
    const v = Ed.view, pad = 8, oy = v.y + offY(Ed.pi) * v.s;
    const bw = bar.offsetWidth || 330, bh = bar.offsetHeight || 42;
    let x = b.x * v.s + v.x + (b.w * v.s) / 2 - bw / 2;
    let y = b.y * v.s + oy - pad - bh - 50;
    if (y < topInset() + 6) y = (b.y + b.h) * v.s + oy + pad + 16;
    if (y > ch - bh - 70) y = Math.max(8, ch - bh - 70);
    x = clamp(x, 8, Math.max(8, cw - bw - 8));
    bar.style.left = x + 'px'; bar.style.top = y + 'px';
  }

  /* ---------- geçmiş ---------- */
  function pageIdx(id) { return Ed.nb.pages.findIndex(p => p.id === id); }
  function pushUndo(items) { const x = Ed.hist; x.u.push({ pid: Ed.page().id, items: items || Ed.page().items }); if (x.u.length > 150) x.u.shift(); x.r.length = 0; }
  function focusPageIdx(i) {
    if (i === Ed.pi) return;
    Ed.pi = i; Ed.nb.lastPage = i; updatePageInfo();
    const v = Ed.view, top = v.y + offY(i) * v.s;
    if (top > ch - 120 || top + PAGE_H * v.s < topInset() + 60) { v.y = topInset() + 10 - offY(i) * v.s; clampView(); }
  }
  function commit(items) { pushUndo(); Ed.page().items = items; changed(); }
  Ed.commit = commit;
  function changed() { requestRender(); renderLive(); updateUndo(); Ed.onChange && Ed.onChange(); }
  function histStep(from, to) {
    while (from.length) {
      const e = from.pop(), i = pageIdx(e.pid);
      if (i < 0) continue;
      const pg = Ed.nb.pages[i];
      to.push({ pid: e.pid, items: pg.items });
      pg.items = e.items;
      clearSel(true); focusPageIdx(i); changed();
      return true;
    }
    updateUndo();
    return false;
  }
  function undo() { return histStep(Ed.hist.u, Ed.hist.r); }
  function redo() { return histStep(Ed.hist.r, Ed.hist.u); }
  Ed.undo = undo; Ed.redo = redo;
  function updateUndo() { if (!Ed.nb) return; const x = Ed.hist; $('#btnUndo').disabled = !x.u.length; $('#btnRedo').disabled = !x.r.length; }

  /* ---------- açma, sayfalar ---------- */
  Ed.open = function (nb) {
    Ed.nb = nb; Ed.pi = clamp(nb.lastPage || 0, 0, nb.pages.length - 1);
    Ed.hist = { u: [], r: [] }; Ed.sel = null; act = null; ptrs.clear();
    $('#edTitle').textContent = nb.title;
    if (cw > 1) fitWidth();
    updatePageInfo(); updateUndo(); updatePenPill();
    requestRender(); renderLive();
  };
  Ed.close = function () { Ed.nb = null; Ed.sel = null; act = null; };
  Ed.reload = function (nb) { // senkrondan gelen yeni sürüm
    const keep = { ...Ed.view }, pi = Ed.pi;
    Ed.nb = nb; Ed.pi = clamp(pi, 0, nb.pages.length - 1); Ed.hist = { u: [], r: [] }; Ed.sel = null;
    Ed.view = keep; $('#edTitle').textContent = nb.title; updatePageInfo(); updateUndo(); requestRender(); renderLive();
  };
  function goPage(i, force) {
    if (!Ed.nb || i < 0 || i >= Ed.nb.pages.length || (i === Ed.pi && !force)) return;
    Ed.sel = null; $('#selBar').classList.add('hidden');
    Ed.pi = i; Ed.nb.lastPage = i;
    const v = Ed.view;
    if (!v.s || v.s < MIN_S) fitWidth();
    else { v.y = topInset() + 10 - offY(i) * v.s; clampView(); requestRender(); renderLive(); }
    updatePageInfo(); updateUndo();
  }
  Ed.goPage = goPage;
  function newPage(from) { return { id: uid(), bg: from ? from.bg : 'lined', paper: from ? from.paper : 'white', items: [] }; }
  function addPage(at) {
    const pages = Ed.nb.pages, i = at == null ? Ed.pi + 1 : at;
    pages.splice(i, 0, newPage(Ed.page()));
    goPage(i, true); Ed.onChange && Ed.onChange(); toast('Sayfa eklendi');
  }
  Ed.addPage = addPage;
  function updatePageInfo() { $('#pgInfo').textContent = `${Ed.pi + 1} / ${Ed.nb.pages.length}`; $('#pgPrev').disabled = Ed.pi === 0; $('#pgNext').disabled = Ed.pi >= Ed.nb.pages.length - 1; }
  Ed.updatePageInfo = updatePageInfo;

  /* ---------- araçlar ---------- */
  function setTool(t, refresh) {
    closeSizePop();
    if (!refresh && t === Ed.tool && SIZE_RANGE[t] && $('#toolOpts .size-val')) { openSizePop(t, $('#toolOpts .size-val')); return; }
    if (t !== 'lasso') clearSel(true);
    if (t !== Ed.tool && Ed.tool !== 'eraser') Ed.prevTool = Ed.tool;
    Ed.tool = t;
    $$('#tools .tool').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
    const col = t === 'hl' ? Ed.opts.hl.c : (t === 'pen' || t === 'shape' || t === 'text') ? Ed.opts.pen.c : null;
    $$('#tools .tool').forEach(b => b.style.removeProperty('--tc'));
    const ab = $(`#tools .tool[data-tool="${t}"]`);
    if (ab && col) ab.style.setProperty('--tc', col === '#ffffff' ? '#ccc' : col);
    live.style.cursor = t === 'hand' ? 'grab' : t === 'text' ? 'text' : t === 'eraser' ? 'none' : 'crosshair';
    buildOpts();
    renderLive();
  }
  Ed.setTool = setTool;
  function saveToolOpts() { Settings.v.tools = Ed.opts; Settings.save(); }
  function swatches(list, cur, onPick) {
    const wrap = h('div', { class: 'row', style: { gap: '7px', flexWrap: 'nowrap' } });
    for (const c of list) wrap.append(h('button', { class: 'sw' + (c.toLowerCase() === cur.toLowerCase() ? ' active' : ''), style: { background: c }, title: c, onclick: () => onPick(c) }));
    const custom = h('label', { class: 'sw sw-custom' + (list.map(x => x.toLowerCase()).includes(cur.toLowerCase()) ? '' : ' active'), title: 'Özel renk' },
      h('input', { type: 'color', value: cur, oninput: e => onPick(e.target.value, true), onchange: e => onPick(e.target.value) }));
    wrap.append(custom);
    return wrap;
  }
  const SIZE_RANGE = { pen: [0.5, 30, 0.5], hl: [6, 80, 1], eraser: [6, 120, 1], shape: [0.5, 24, 0.5] };
  function sizeCtl(kind, color) {
    const o = Ed.opts[kind], [min, max] = SIZE_RANGE[kind];
    const wrap = h('div', { class: 'sizes' });
    o.presets.forEach((v, i) => {
      const d = clamp(4 + (v - min) / (max - min) * 22, 4, 24);
      const b = h('button', { class: 'size-btn' + (i === o.pi ? ' active' : ''), title: 'Kalınlık ' + fmtW(v) },
        h('i', { style: { width: d + 'px', height: d + 'px', background: color || 'var(--text)' } }));
      b.onclick = () => { if (o.pi === i) { openSizePop(kind, b); return; } o.pi = i; o.w = o.presets[i]; saveToolOpts(); buildOpts(); };
      wrap.append(b);
    });
    const val = h('button', { class: 'size-val', title: 'Kalınlığı ayarla' }, fmtW(o.w));
    val.onclick = () => openSizePop(kind, val);
    wrap.append(val);
    return wrap;
  }
  const fmtW = v => (Math.round(v * 10) / 10).toLocaleString('tr-TR');
  let sizePop = null;
  function closeSizePop() { if (sizePop) { sizePop.remove(); sizePop = null; document.removeEventListener('pointerdown', popOutside, true); } }
  function popOutside(e) { if (sizePop && !sizePop.contains(e.target) && !e.target.closest('.sizes')) closeSizePop(); }
  Ed.closeSizePop = closeSizePop;
  function openSizePop(kind, anchor) {
    closeSizePop();
    const o = Ed.opts[kind], [min, max, step] = SIZE_RANGE[kind];
    const color = kind === 'hl' ? o.c : kind === 'eraser' ? '#888' : Ed.opts.pen.c;
    const cv = h('canvas', { class: 'size-prev' });
    const label = h('b', null, fmtW(o.w));
    const range = h('input', { type: 'range', min, max, step, value: o.w });
    const set = v => {
      v = clamp(Math.round(v / step) * step, min, max);
      o.w = v; o.presets[o.pi] = v; range.value = v; label.textContent = fmtW(v);
      saveToolOpts(); draw(); refreshDots();
    };
    const refreshDots = () => { const btns = $$('#toolOpts .size-btn i'); o.presets.forEach((pv, i) => { const d = clamp(4 + (pv - min) / (max - min) * 22, 4, 24); if (btns[i]) { btns[i].style.width = btns[i].style.height = d + 'px'; } }); const sv = $('#toolOpts .size-val'); if (sv) sv.textContent = fmtW(o.w); };
    range.oninput = () => set(+range.value);
    const quick = (kind === 'pen' ? [1, 2, 3, 4, 6, 8, 12, 18, 25] : kind === 'hl' ? [10, 16, 24, 32, 48, 64] : kind === 'eraser' ? [10, 20, 30, 50, 80, 110] : [1, 2, 3, 5, 8, 12]);
    const draw = () => {
      const W = 300, H = 84, dpr = Math.min(3, window.devicePixelRatio || 1);
      cv.width = W * dpr; cv.height = H * dpr;
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      if (kind === 'eraser') {
        g.strokeStyle = 'rgba(60,60,70,.6)'; g.lineWidth = 1.5; g.fillStyle = 'rgba(127,127,140,.12)';
        g.beginPath(); g.arc(W / 2, H / 2, Math.min(H / 2 - 2, o.w / 2), 0, 6.2832); g.fill(); g.stroke(); return;
      }
      const sc = Math.min(1.6, Math.max(0.6, Ed.view.s));
      const p = [];
      for (let i = 0; i <= 60; i++) { const t = i / 60; p.push(r2((20 + t * (W - 40)) / sc), r2((H / 2 + Math.sin(t * Math.PI * 2) * (H / 2 - 8 - o.w * sc / 2) * 0.8) / sc), Math.round((0.25 + 0.75 * Math.sin(t * Math.PI)) * 100) / 100); }
      const st = kind === 'hl' ? { t: 's', tool: 'hl', c: o.c, w: o.w, p } : { t: 's', tool: 'pen', st: kind === 'pen' ? (o.st || 'fountain') : 'ball', c: color, w: o.w, np: kind === 'shape', p };
      g.save(); g.scale(sc, sc); drawStroke(g, st, true); g.restore();
    };
    sizePop = h('div', { class: 'size-pop' },
      h('div', { class: 'row', style: { justifyContent: 'space-between', flexWrap: 'nowrap' } }, h('span', null, 'Kalınlık: ', label), h('button', { class: 'icon-btn', html: icon('close'), onclick: closeSizePop })),
      cv,
      h('div', { class: 'row', style: { flexWrap: 'nowrap', gap: '8px' } },
        h('button', { class: 'pm', onclick: () => set(o.w - step) }, '−'), range, h('button', { class: 'pm', onclick: () => set(o.w + step) }, '+')),
      h('div', { class: 'chips' }, quick.map(v => h('button', { onclick: () => set(v) }, fmtW(v)))),
      h('p', { class: 'note', style: { margin: '6px 0 0' } }, 'Üstteki noktalar 3 hazır kalınlığın. Birini seçip buradan ayarlarsan o nokta hatırlar.'));
    $('#editor').append(sizePop);
    const r = anchor.getBoundingClientRect(), er = $('#editor').getBoundingClientRect();
    sizePop.style.left = clamp(r.left - er.left - 40, 8, er.width - 340) + 'px';
    sizePop.style.top = (r.bottom - er.top + 8) + 'px';
    draw();
    setTimeout(() => document.addEventListener('pointerdown', popOutside, true), 0);
  }
  function seg(items, cur, onPick) {
    return h('div', { class: 'seg' }, items.map(([id, label, ic]) => h('button', { class: id === cur ? 'active' : '', title: label, onclick: () => onPick(id), html: ic ? icon(ic) : esc(label) })));
  }
  function buildOpts() {
    const box = $('#toolOpts'); box.innerHTML = '';
    const o = Ed.opts, t = Ed.tool;
    const setPenColor = (c, live) => { o.pen.c = c; if (!live) { saveToolOpts(); setTool(t, true); } else { const ab = $(`#tools .tool[data-tool="${t}"]`); ab && ab.style.setProperty('--tc', c); } };
    if (t === 'pen') {
      box.append(seg(Object.entries(PEN_STYLES).map(([k, v]) => [k, v.name, v.icon]), o.pen.st || 'fountain', k => { o.pen.st = k; saveToolOpts(); buildOpts(); }),
        sizeCtl('pen', o.pen.c === '#ffffff' ? '#999' : o.pen.c), swatches(PEN_COLORS, o.pen.c, setPenColor));
    } else if (t === 'hl') {
      box.append(sizeCtl('hl', o.hl.c), swatches(HL_COLORS, o.hl.c, (c, live) => { o.hl.c = c; if (!live) { saveToolOpts(); setTool('hl', true); } }));
    } else if (t === 'eraser') {
      box.append(seg([['part', 'Parça sil'], ['stroke', 'Tüm çizgi']], o.eraser.mode, m => { o.eraser.mode = m; saveToolOpts(); buildOpts(); }),
        sizeCtl('eraser'),
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!o.eraser.hlOnly, onchange: e => { o.eraser.hlOnly = e.target.checked; saveToolOpts(); } }), 'Sadece fosforlu'),
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!o.eraser.autoBack, onchange: e => { o.eraser.autoBack = e.target.checked; saveToolOpts(); } }), 'Silince kaleme dön'));
    } else if (t === 'shape') {
      box.append(seg(SHAPES.map(([k, n]) => [k, n, k]), o.shape.kind, k => { o.shape.kind = k; saveToolOpts(); buildOpts(); }),
        seg([['0', 'Dolgusuz'], ['1', 'Dolgulu']], o.shape.fill ? '1' : '0', v => { o.shape.fill = v === '1'; saveToolOpts(); buildOpts(); }),
        sizeCtl('shape', o.pen.c), swatches(PEN_COLORS.slice(0, 6), o.pen.c, setPenColor));
    } else if (t === 'text') {
      box.append(swatches(PEN_COLORS, o.pen.c, setPenColor), h('span', { class: 'hint' }, 'Yazı eklemek için sayfaya dokun'));
    } else if (t === 'lasso') {
      box.append(h('button', { class: 'btn small', onclick: () => selectAll() }, h('span', { html: icon('lasso') }), 'Tümünü seç'));
      if (Ed.clip) box.append(h('button', { class: 'btn small primary', onclick: () => paste() }, h('span', { html: icon('paste') }), 'Yapıştır'));
      box.append(h('span', { class: 'hint' }, 'Etrafını çiz • taşı • köşeden büyüt • üstten döndür'));
    } else if (t === 'laser') {
      box.append(h('span', { class: 'hint' }, 'Göstermek için çiz — iz kendiliğinden kaybolur'));
    } else if (t === 'hand') {
      box.append(h('span', { class: 'hint' }, 'Sürükleyerek kaydır • iki parmakla yakınlaştır'));
    }
  }
  function eraserEnd(e) { return e.pointerType === 'pen' && ((e.buttons & 32) || e.button === 5); }
  function penButton(e, sync) {
    if (e.pointerType !== 'pen') return false;
    if ((e.buttons & 2) || (e.buttons & 4) || e.button === 2) return true;
    if (Ed.penBtn) return true;
    if (sync) try { if (window.AndroidBridge && AndroidBridge.penButton) return !!AndroidBridge.penButton(); } catch (_) { }
    return false;
  }
  function buttonTool() { const a = Settings.v.penButton || 'eraser'; return a === 'none' ? null : a; }
  function noteButtonUse(t) {
    if (Settings.v.penBtnSeen) return;
    Settings.v.penBtnSeen = true; Settings.save();
    toast(t === 'eraser' ? 'Kalem tuşu algılandı 👍 Tuşa basılı tutarak sil' : 'Kalem tuşu algılandı 👍');
  }
  function switchToButtonTool() {
    const t = buttonTool();
    if (t !== 'eraser' || !act || act.kind !== 'draw') return;
    const a = act, s = a.stroke;
    clearTimeout(a.holdT);
    if (s.p.length >= 3) { Ed.page().items = [...Ed.page().items, s]; pushUndo(Ed.page().items.slice(0, -1)); requestRender(); updateUndo(); Ed.onChange && Ed.onChange(); }
    const [x, y] = [s.p[s.p.length - 3], s.p[s.p.length - 2]];
    act = { kind: 'erase', id: a.id, ptype: 'pen', before: Ed.page().items, changed: false, r: Ed.opts.eraser.w / 2 / Ed.view.s, cur: [x, y], last: [x, y], byButton: true };
    noteButtonUse('eraser');
    renderLive();
  }
  function isPenOnly() { const m = Settings.v.penMode; return m === 'on' || (m === 'auto' && Ed.penSeen); }
  function updatePenPill() {
    const pill = $('#penPill');
    pill.classList.toggle('hidden', !(Ed.penSeen || Settings.v.penMode === 'on'));
    pill.classList.toggle('off', !isPenOnly());
    pill.lastChild.textContent = isPenOnly() ? 'Kalem modu' : 'Parmakla çizim';
  }
  $('#penPill').addEventListener('click', () => {
    Settings.v.penMode = isPenOnly() ? 'off' : 'on'; Settings.save(); updatePenPill();
    toast(isPenOnly() ? 'Kalem modu: parmakla kaydır, kalemle yaz' : 'Parmakla da çizebilirsin');
  });
  Ed.updatePenPill = updatePenPill;

  /* ---------- işaretçi olayları ---------- */
  function onDown(e) {
    if (!Ed.nb) return;
    e.preventDefault();
    try { live.setPointerCapture(e.pointerId); } catch (_) { }
    rect = stage.getBoundingClientRect();
    const P = { id: e.pointerId, type: e.pointerType, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() };
    ptrs.set(e.pointerId, P);
    if (e.pointerType === 'pen' && !Ed.penSeen) {
      Ed.penSeen = true; updatePenPill();
      if (Settings.v.penMode === 'auto') toast('Kalem algılandı ✍️ Parmakla kaydırıp yakınlaştırabilirsin');
    }
    if (e.pointerType === 'pen' && act && (act.kind === 'pan' || act.kind === 'pinch')) {
      // avuç içi dokunuşunu iptal et, kalem önceliklidir
      if (act.v0) Ed.view = { ...act.v0 };
      act = null; endGesture();
    }
    if (e.pointerType === 'touch') {
      if (act && act.ptype === 'pen') return;
      const touches = [...ptrs.values()].filter(p => p.type === 'touch');
      if (touches.length === 2) {
        if (act && act.ptype === 'touch' && act.kind !== 'pan' && act.kind !== 'pinch') cancelAct();
        else if (act && act.kind === 'pan') act = null;
        startPinch(touches); return;
      }
      if (touches.length === 3) {
        const v0 = act && act.v0;
        if (act && act.kind === 'pinch') endGesture();
        if (v0) Ed.view = { ...v0 };
        act = { kind: 'tri', ptype: 'touch', t0: performance.now(), moved: false };
        requestRender(); return;
      }
      if (touches.length > 3) return;
      if (isPenOnly() && Settings.v.fingerAction === 'erase' && Ed.tool !== 'hand' && !act) { startTool('eraser', e, P); return; }
      if (isPenOnly() || Ed.tool === 'hand') { startPan(P); return; }
    }
    if (e.pointerType === 'mouse') {
      if (e.button === 2 && (Ed.penBtn || (window.AndroidBridge && AndroidBridge.penButton && AndroidBridge.penButton()))) {
        if (act) return;
        const t = buttonTool();
        if (t) { startTool(t, e, P); if (act) { act.byButton = true; act.ptype = 'pen'; } noteButtonUse(t); }
        return;
      }
      if (e.button === 1 || (e.button === 0 && Ed.tool === 'hand')) { startPan(P); return; }
      if (e.button !== 0) return;
    }
    if (act) return;
    let tool = Ed.tool, byButton = false;
    if (eraserEnd(e)) { tool = 'eraser'; byButton = true; }
    else if (penButton(e, true) && buttonTool()) { tool = buttonTool(); byButton = true; noteButtonUse(tool); }
    if (tool === 'hand') { startPan(P); return; }
    // seçim varken başka araçla: seçimin içine dokunmak taşır
    if (Ed.sel && tool !== 'lasso') {
      const [x, y] = toPage(e.clientX, e.clientY);
      const a = pageAtClient(e.clientY) === Ed.pi || Math.abs(y - PAGE_H / 2) < PAGE_H ? selHandleAct(x, y, P) : null;
      if (a) { act = a; requestRender(); return; }
      clearSel(true);
    }
    startTool(tool, e, P);
    if (act) act.byButton = byButton;
  }
  function startPan(P) {
    act = { kind: 'pan', ptype: P.type, id: P.id, lx: P.x, ly: P.y, v0: { ...Ed.view }, t0: performance.now(), moved: false };
    live.style.cursor = Ed.tool === 'hand' ? 'grabbing' : live.style.cursor;
    beginGesture();
  }
  function startPinch(ts) {
    const [a, b] = ts;
    act = {
      kind: 'pinch', ptype: 'touch', ids: [a.id, b.id], d0: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)),
      c0: { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top }, v0: { ...Ed.view }, t0: performance.now(), moved: false,
    };
    beginGesture();
  }
  function cancelAct() {
    if (!act) return;
    if (act.kind === 'erase' && act.changed) { Ed.page().items = act.before; requestRender(); }
    if (act.holdT) clearTimeout(act.holdT);
    act = null; renderLive();
  }
  function selHandleAct(x, y, P) {
    const b = Ed.sel.box, pad = 8 / Ed.view.s, s = Ed.view.s;
    if (Math.hypot(x - (b.x + b.w / 2), y - (b.y - pad - 30 / s)) < 22 / s) {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      return { kind: 'rotate', id: P.id, ptype: P.type, cx, cy, a0: Math.atan2(y - cy, x - cx), ang: 0 };
    }
    if (Math.hypot(x - (b.x + b.w + pad), y - (b.y + b.h + pad)) < 26 / s) return { kind: 'scale', id: P.id, ptype: P.type, f: 1 };
    if (boxHit(b, x, y, pad + 6 / s)) return { kind: 'move', id: P.id, ptype: P.type, x0: x, y0: y, dx: 0, dy: 0 };
    return null;
  }
  function startTool(tool, e, P) {
    const tp = pageAtClient(e.clientY);
    if (tp !== Ed.pi) { clearSel(true); Ed.pi = tp; Ed.nb.lastPage = tp; updatePageInfo(); }
    const [x, y] = toPage(e.clientX, e.clientY);
    const pg = Ed.page();
    if (tool === 'pen' || tool === 'hl') {
      const o = tool === 'hl' ? Ed.opts.hl : Ed.opts.pen;
      act = { kind: 'draw', id: P.id, ptype: P.type, tool, stroke: { t: 's', id: uid(), tool, c: o.c, w: o.w, p: [] }, lastPr: null, anchor: [P.x, P.y], pred: null };
      if (tool === 'pen') act.stroke.st = o.st || 'fountain';
      pushPt(e);
      if (Settings.v.holdShape) armHold();
      renderLive();
    } else if (tool === 'eraser') {
      act = { kind: 'erase', id: P.id, ptype: P.type, before: pg.items, changed: false, r: Ed.opts.eraser.w / 2 / Ed.view.s, cur: [x, y], last: [x, y] };
      eraseAt(x, y); renderLive();
    } else if (tool === 'lasso') {
      if (Ed.sel) {
        const a = selHandleAct(x, y, P);
        if (a) { act = a; requestRender(); return; }
        clearSel(true);
      }
      act = { kind: 'lasso', id: P.id, ptype: P.type, poly: [x, y] };
    } else if (tool === 'shape') {
      act = { kind: 'shape', id: P.id, ptype: P.type, x0: x, y0: y, x1: x, y1: y, prev: null };
    } else if (tool === 'text') {
      act = { kind: 'tap', id: P.id, ptype: P.type, x, y };
    } else if (tool === 'laser') {
      act = { kind: 'laser', id: P.id, ptype: P.type, g: uid() };
      Ed.laser.push({ x, y: y + offY(Ed.pi), g: act.g, t: performance.now() });
      laserLoop();
    }
  }
  const STAB = [1, 0.55, 0.36, 0.22];
  function pushPt(ce) {
    const [rx, ry] = toPage(ce.clientX, ce.clientY);
    const now = ce.timeStamp || performance.now();
    let pr;
    if (act.ptype === 'pen') {
      pr = ce.pressure || 0;
      if (pr <= 0) pr = act.lastPr == null ? 0.35 : act.lastPr;
      const ps = Settings.v.pressure || 'mid';
      if (ps === 'off') pr = 0.55;
      else if (ps !== 'mid') pr = Math.pow(clamp(pr, 0, 1), ps === 'low' ? 1.45 : 0.65);
      pr = act.lastPr == null ? pr : act.lastPr * 0.4 + pr * 0.6;
    } else {
      // parmak/fare: hızdan basınç benzetimi
      if (act.lastT == null) pr = 0.6;
      else {
        const dt = Math.max(1, now - act.lastT), v = Math.hypot(ce.clientX - act.lastCX, ce.clientY - act.lastCY) / dt;
        pr = act.lastPr * 0.8 + clamp(0.95 - v * 0.3, 0.3, 0.95) * 0.2;
      }
    }
    act.lastPr = pr; act.lastT = now; act.lastCX = ce.clientX; act.lastCY = ce.clientY;
    let x = rx, y = ry;
    const k = act.ptype === 'pen' ? 1 : STAB[clamp(Settings.v.stab | 0, 0, 3)];
    if (k < 1 && act.fx != null) { x = act.fx + (rx - act.fx) * k; y = act.fy + (ry - act.fy) * k; }
    act.fx = x; act.fy = y; act.rawX = rx; act.rawY = ry;
    const p = act.stroke.p, n = p.length;
    if (n) {
      const dx = x - p[n - 3], dy = y - p[n - 2], md = 0.9 / Ed.view.s;
      if (dx * dx + dy * dy < md * md) { if (pr > p[n - 1]) p[n - 1] = Math.round(pr * 100) / 100; return; }
    }
    p.push(r2(x), r2(y), Math.round(clamp(pr, 0.02, 1) * 100) / 100);
  }
  function predict(e) {
    const pe = e.getPredictedEvents ? e.getPredictedEvents() : [];
    if (!pe.length || act.snapped) { act.pred = null; return; }
    const out = [], pr = act.lastPr || 0.5;
    for (const q of pe.slice(0, 3)) { const [x, y] = toPage(q.clientX, q.clientY); out.push(r2(x), r2(y), pr); }
    act.pred = out;
  }
  function armHold() {
    clearTimeout(act.holdT);
    const a = act;
    act.holdT = setTimeout(() => {
      if (act !== a || a.snapped) return;
      let res = recognizeShape(a.stroke.p);
      if (res && a.tool === 'hl') { const q = a.stroke.p; res = densify([[q[0], q[1]], [q[q.length - 3], q[q.length - 2]]]); }
      if (res) { a.stroke.p = res; a.stroke.np = true; a.snapped = true; a.pred = null; renderLive(); try { navigator.vibrate && navigator.vibrate(12); } catch (_) { } }
    }, 750);
  }
  function eraseAt(x, y) {
    const pg = Ed.page(), r = act.r;
    // hızlı harekette aradaki noktaları da sil
    const [lx, ly] = act.last, d = Math.hypot(x - lx, y - ly), steps = Math.max(1, Math.ceil(d / (r * 0.6)));
    let items = pg.items, changed = false;
    for (let k = 1; k <= steps; k++) {
      const ex = lx + (x - lx) * k / steps, ey = ly + (y - ly) * k / steps;
      const out = [];
      const hlOnly = Ed.opts.eraser.hlOnly;
      for (const it of items) {
        if (it.t !== 's' || (hlOnly && it.tool !== 'hl')) { out.push(it); continue; }
        if (Ed.opts.eraser.mode === 'stroke') { if (strokeHit(it, ex, ey, r)) { changed = true; continue; } out.push(it); }
        else { const parts = eraseFromStroke(it, ex, ey, r); if (parts === null) out.push(it); else { changed = true; out.push(...parts); } }
      }
      items = out;
    }
    act.last = [x, y];
    if (changed) { pg.items = items; act.changed = true; requestRender(); }
  }
  function onMove(e) {
    const P = ptrs.get(e.pointerId);
    if (!P) {
      if ((e.pointerType === 'mouse' || e.pointerType === 'pen') && Ed.nb) {
        rect = stage.getBoundingClientRect();
        const h = toPage(e.clientX, e.clientY);
        hover = { x: h[0], y: h[1], pen: e.pointerType === 'pen', btn: e.pointerType === 'pen' && (penButton(e) || eraserEnd(e)) };
        requestLive();
      }
      return;
    }
    hover = null;
    P.x = e.clientX; P.y = e.clientY;
    if (!act) return;
    const k = act.kind;
    if (k === 'pan') {
      if (e.pointerId !== act.id) return;
      Ed.view.x += P.x - act.lx; Ed.view.y += P.y - act.ly; act.lx = P.x; act.ly = P.y;
      if (Math.hypot(P.x - P.sx, P.y - P.sy) > 8) act.moved = true;
      clampView(); gestureFrame(); return;
    }
    if (k === 'pinch') {
      const a = ptrs.get(act.ids[0]), b = ptrs.get(act.ids[1]);
      if (!a || !b) return;
      const d = Math.hypot(a.x - b.x, a.y - b.y), c = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
      const s = clamp(act.v0.s * d / act.d0, MIN_S, MAX_S);
      const px = (act.c0.x - act.v0.x) / act.v0.s, py = (act.c0.y - act.v0.y) / act.v0.s;
      Ed.view.s = s; Ed.view.x = c.x - px * s; Ed.view.y = c.y - py * s;
      if (Math.abs(d - act.d0) > 14 || Math.hypot(c.x - act.c0.x, c.y - act.c0.y) > 14) act.moved = true;
      clampView(); gestureFrame(); updateZoom(); return;
    }
    if (e.pointerId !== act.id) return;
    const [x, y] = toPage(e.clientX, e.clientY);
    if (k === 'draw') {
      if (act.snapped) return;
      if (act.ptype === 'pen' && !act.byButton && (penButton(e) || eraserEnd(e)) && buttonTool() === 'eraser') { switchToButtonTool(); return; }
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      if (evs.length) for (const ce of evs) pushPt(ce); else pushPt(e);
      if (Settings.v.holdShape && Math.hypot(P.x - act.anchor[0], P.y - act.anchor[1]) > 5) { act.anchor = [P.x, P.y]; armHold(); }
      requestLive();
    } else if (k === 'erase') {
      act.cur = [x, y]; eraseAt(x, y); requestLive();
    } else if (k === 'lasso') {
      const p = act.poly, n = p.length;
      if (Math.hypot(x - p[n - 2], y - p[n - 1]) > 2 / Ed.view.s) p.push(x, y);
      requestLive();
    } else if (k === 'move') {
      act.dx = x - act.x0; act.dy = y - act.y0; requestLive();
    } else if (k === 'rotate') {
      let a = Math.atan2(y - act.cy, x - act.cx) - act.a0;
      const step = Math.PI / 12, near = Math.round(a / step) * step;
      if (Math.abs(a - near) < 0.06) a = near;
      act.ang = a; requestLive();
    } else if (k === 'scale') {
      const b = Ed.sel.box, dd = b.w * b.w + b.h * b.h || 1;
      act.f = clamp(((x - b.x) * b.w + (y - b.y) * b.h) / dd, 0.1, 10); requestLive();
    } else if (k === 'shape') {
      act.x1 = x; act.y1 = y;
      if (Ed.opts.shape.kind === 'table') act.prevMany = tableLines(act.x0, act.y0, x, y).map(p => ({ t: 's', id: 'prev', tool: 'pen', c: Ed.opts.pen.c, w: Ed.opts.shape.w, np: true, p }));
      act.prev = { t: 's', id: 'prev', tool: 'pen', c: Ed.opts.pen.c, w: Ed.opts.shape.w, np: true, p: shapePoints(Ed.opts.shape.kind, act.x0, act.y0, x, y, Ed.opts.shape.w) };
      if (Ed.opts.shape.fill && CLOSED_SHAPES.includes(Ed.opts.shape.kind)) act.prev.fc = Ed.opts.pen.c + '38';
      requestLive();
    } else if (k === 'laser') {
      Ed.laser.push({ x, y: y + offY(Ed.pi), g: act.g, t: performance.now() });
    } else if (k === 'tap') {
      if (Math.hypot(P.x - P.sx, P.y - P.sy) > 10) act.moved = true;
    }
  }
  function onUp(e) {
    const P = ptrs.get(e.pointerId);
    ptrs.delete(e.pointerId);
    if (!act) return;
    const k = act.kind;
    if (k === 'tri') {
      if ([...ptrs.values()].some(p => p.type === 'touch')) return;
      const quick = performance.now() - act.t0 < 450;
      act = null; renderLive();
      if (quick) { redo(); toast('Yinelendi'); }
      return;
    }
    if (k === 'pinch') {
      if (!act.ids.includes(e.pointerId)) return;
      const quick = !act.moved && performance.now() - act.t0 < 300 && e.type !== 'pointercancel';
      act = null; endGesture();
      if (quick && Settings.v.twoFingerUndo) { if (undo()) toast('Geri alındı'); }
      return;
    }
    if (e.pointerId !== act.id) return;
    const a = act; act = null;
    if (k === 'pan') { live.style.cursor = Ed.tool === 'hand' ? 'grab' : live.style.cursor; endGesture(); return; }
    if (k === 'draw') {
      clearTimeout(a.holdT);
      const s = a.stroke;
      if (!a.snapped && a.rawX != null && s.p.length >= 3) {
        const n = s.p.length, lx = s.p[n - 3], ly = s.p[n - 2], pr = s.p[n - 1];
        const d = Math.hypot(a.rawX - lx, a.rawY - ly);
        if (d > 0.5) { const k = Math.min(6, Math.ceil(d / 2)); for (let j = 1; j <= k; j++) s.p.push(r2(lx + (a.rawX - lx) * j / k), r2(ly + (a.rawY - ly) * j / k), pr); }
      }
      a.pred = null;
      if (s.p.length >= 3) commit([...Ed.page().items, s]); else renderLive();
    } else if (k === 'erase') {
      if (a.changed) { pushUndo(a.before); changed(); } else renderLive();
      if (Ed.opts.eraser.autoBack && !a.byButton && Ed.tool === 'eraser' && Ed.prevTool && Ed.prevTool !== 'eraser') setTool(Ed.prevTool, true);
    } else if (k === 'lasso') {
      finishLasso(a.poly);
    } else if (k === 'move') {
      if (Math.abs(a.dx) + Math.abs(a.dy) > 0.5) applySelTransform(it => transformItem(it, a.dx, a.dy));
      else { requestRender(); renderLive(); }
    } else if (k === 'rotate') {
      if (Math.abs(a.ang) > 0.005) applySelTransform(it => rotateItem(it, a.ang, a.cx, a.cy));
      else { requestRender(); renderLive(); }
    } else if (k === 'scale') {
      const b = Ed.sel.box;
      if (Math.abs(a.f - 1) > 0.01) applySelTransform(it => transformItem(it, 0, 0, a.f, b.x, b.y));
      else { requestRender(); renderLive(); }
    } else if (k === 'shape') {
      if (Ed.opts.shape.kind === 'table' && Math.abs(a.x1 - a.x0) > 20 && Math.abs(a.y1 - a.y0) > 20) {
        const ls = tableLines(a.x0, a.y0, a.x1, a.y1).map(p => ({ t: 's', id: uid(), tool: 'pen', c: Ed.opts.pen.c, w: Ed.opts.shape.w, np: true, p }));
        commit([...Ed.page().items, ...ls]);
      } else if (Ed.opts.shape.kind !== 'table' && Math.hypot(a.x1 - a.x0, a.y1 - a.y0) > 4) {
        const s = { t: 's', id: uid(), tool: 'pen', c: Ed.opts.pen.c, w: Ed.opts.shape.w, np: true, p: shapePoints(Ed.opts.shape.kind, a.x0, a.y0, a.x1, a.y1, Ed.opts.shape.w) };
        if (Ed.opts.shape.fill && CLOSED_SHAPES.includes(Ed.opts.shape.kind)) s.fc = Ed.opts.pen.c + '38';
        commit([...Ed.page().items, s]);
      } else renderLive();
    } else if (k === 'tap') {
      renderLive();
      if (!a.moved) tapText(a.x, a.y);
    } else if (k === 'laser') {
      const now = performance.now();
      for (const l of Ed.laser) if (l.g === a.g) l.end = now;
    }
  }
  function onWheel(e) {
    if (!Ed.nb) return;
    e.preventDefault();
    rect = stage.getBoundingClientRect();
    const v = Ed.view;
    if (e.ctrlKey) {
      const cx = e.clientX - rect.left, cy = e.clientY - rect.top;
      const s = clamp(v.s * Math.exp(-e.deltaY * 0.01), MIN_S, MAX_S);
      const px = (cx - v.x) / v.s, py = (cy - v.y) / v.s;
      v.s = s; v.x = cx - px * s; v.y = cy - py * s; updateZoom();
    } else { v.x -= e.deltaX; v.y -= e.deltaY; }
    clampView(); syncCurrentPage(); requestRender(); renderLive();
  }
  function onKey(e) {
    if (!Ed.nb || !$('#editor').classList.contains('active')) return;
    if (/input|textarea/i.test(document.activeElement && document.activeElement.tagName)) return;
    if (Modals.length) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && Ed.sel) { e.preventDefault(); selAction('del'); }
    else if (e.key === 'Escape') clearSel();
  }
  function laserLoop() {
    const now = performance.now();
    Ed.laser = Ed.laser.filter(l => !l.end || now - l.end < 700);
    renderLive();
    if (Ed.laser.length || (act && act.kind === 'laser')) requestAnimationFrame(laserLoop);
  }

  /* ---------- seçim ---------- */
  function finishLasso(poly) {
    if (poly.length < 6) { renderLive(); return; }
    const items = Ed.page().items.filter(it => itemInPoly(it, poly));
    if (!items.length) { renderLive(); return; }
    setSel(items);
  }
  function setSel(items) {
    Ed.sel = { ids: new Set(items.map(i => i.id)), box: unionBox(items) };
    renderLive();
  }
  Ed.setSel = setSel;
  function clearSel(silent) { if (!Ed.sel) return; Ed.sel = null; $('#selBar').classList.add('hidden'); if (!silent) renderLive(); else renderLive(); }
  Ed.clearSel = clearSel;
  function selItems() { return Ed.page().items.filter(it => Ed.sel.ids.has(it.id)); }
  Ed.selItems = () => Ed.sel ? selItems() : [];
  function applySelTransform(fn) {
    const ids = Ed.sel.ids, newSel = [];
    const items = Ed.page().items.map(it => { if (!ids.has(it.id)) return it; const n = fn(it); newSel.push(n); return n; });
    commit(items);
    setSel(newSel);
  }
  function selAction(a) {
    if (!Ed.sel) return;
    if (a === 'del') { const ids = Ed.sel.ids; clearSel(true); commit(Ed.page().items.filter(it => !ids.has(it.id))); }
    else if (a === 'dup') {
      const copies = selItems().map(it => transformItem(it, 24, 24));
      commit([...Ed.page().items, ...copies]); setSel(copies);
    } else if (a === 'front') {
      const ids = Ed.sel.ids, items = Ed.page().items;
      commit([...items.filter(i => !ids.has(i.id)), ...items.filter(i => ids.has(i.id))]); renderLive();
    } else if (a === 'color') {
      const all = [...PEN_COLORS, ...HL_COLORS];
      const close = openModal({
        title: 'Rengi değiştir',
        body: h('div', { class: 'colors' }, all.map(c => h('button', {
          class: 'sw', style: { background: c }, onclick: () => {
            close();
            applySelTransform(it => it.t === 'i' ? { ...it, id: uid() } : { ...it, id: uid(), c, ...(it.fc ? { fc: c + '38' } : {}) });
          },
        }))),
      });
    } else if (a === 'ai') { App.openAI(true); }
    else if (a === 'copy') { Ed.clip = JSON.parse(JSON.stringify(selItems())); toast('Kopyalandı'); buildOpts(); }
    else if (a === 'cut') { Ed.clip = JSON.parse(JSON.stringify(selItems())); const ids = Ed.sel.ids; clearSel(true); commit(Ed.page().items.filter(it => !ids.has(it.id))); toast('Kesildi — Kement aracından yapıştırabilirsin'); buildOpts(); }
    else if (a === 'ocr') { selToText(); }
    else if (a === 'img') { selToImage(); }
  }
  async function selToImage() {
    const items = selItems(), b = unionBox(items), pg = Ed.page(), m = 16;
    const sc = clamp(1600 / Math.max(b.w, b.h), 1, 4);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((b.w + m * 2) * sc)); c.height = Math.max(1, Math.round((b.h + m * 2) * sc));
    await ensureImages(items);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.setTransform(sc, 0, 0, sc, (m - b.x) * sc, (m - b.y) * sc);
    g._dark = pg.paper === 'dark';
    drawItems(g, items);
    const blob = await canvasBlob(c, 'image/png');
    const name = 'secim-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.png';
    menuDlg('Seçimi resim olarak', [
      { label: 'Paylaş', icon: 'share', onClick: () => shareFile(blob, name) },
      { label: 'Kaydet', icon: 'download', onClick: () => saveFile(blob, name) },
      { label: 'Sayfaya resim olarak ekle', icon: 'image', onClick: async () => Ed.insertImageSrc(c.toDataURL('image/png'), Math.min(600, b.w)) },
    ]);
  }
  function selectAll(onlyStrokes) {
    const items = Ed.page().items.filter(it => !onlyStrokes || (it.t === 's' && it.tool !== 'hl' && !(it.np && !it.st)));
    if (!items.length) { toast('Sayfada seçilecek bir şey yok'); return false; }
    if (Ed.tool !== 'lasso') setTool('lasso', true);
    setSel(items);
    return true;
  }
  Ed.selectAll = selectAll;
  Ed.pageToText = function () { if (selectAll(true)) selToText(); };
  function paste() {
    if (!Ed.clip || !Ed.clip.length) return;
    const ub = unionBox(Ed.clip), [cx, cy] = viewCenter();
    const dx = cx - (ub.x + ub.w / 2), dy = cy - (ub.y + ub.h / 2);
    const items = Ed.clip.map(it => transformItem(it, dx, dy));
    commit([...Ed.page().items, ...items]);
    setTool('lasso'); setSel(items);
  }
  Ed.paste = paste;
  async function selToText() {
    if (!AI.hasKey()) { toast('Önce yapay zekâyı aç'); App.openAI(false); return; }
    const strokes = selItems().filter(it => it.t === 's');
    if (!strokes.length) { toast('Seçimde el yazısı yok'); return; }
    const box = unionBox(strokes), pg = Ed.page();
    toast('Yazıya çevriliyor…');
    try {
      const img = await Ed.snapshot(true);
      let text = await AI.ask({ prompt: 'Bu görüntüdeki el yazısını aynen düz metne çevir. Satır yapısını koru. SADECE metni yaz; açıklama, tırnak veya markdown ekleme. Matematik varsa düz metinle yaz.', image: img });
      text = plainText(text).replace(/^["'`]+|["'`]+$/g, '').trim();
      if (!text) throw new Error('Yazı okunamadı');
      if (Ed.page() !== pg) return;
      const lines = text.split('\n').length;
      const size = clamp(Math.round(box.h / lines / 1.35), 14, 72);
      const ids = new Set(strokes.map(s => s.id));
      const it = { t: 'x', id: uid(), x: r2(box.x), y: r2(box.y), w: r2(clamp(Math.max(box.w + 40, 220), 160, PAGE_W - box.x - 20)), s: size, c: strokes[0].c === '#ffffff' ? '#1e1e24' : strokes[0].c, f: 'sans', v: text };
      clearSel(true);
      commit([...pg.items.filter(x => !ids.has(x.id)), it]);
      setSel([it]);
      toast('Yazıya çevrildi ✓ (Geri al ile eski haline dönebilirsin)');
    } catch (e) { toast(errText(e), 6000); }
  }

  /* ---------- yazı ---------- */
  function tapText(x, y) {
    const items = Ed.page().items;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.t === 'x' && boxHit(bboxOf(it), x, y, 8)) { editText(it); return; }
    }
    if (x < 0 || y < 0 || x > PAGE_W || y > PAGE_H) return;
    editText(null, x, y);
  }
  const NOTE_BGS = [['', 'Yok'], ['#fff3a3', 'Sarı'], ['#ffd6e7', 'Pembe'], ['#cfe8ff', 'Mavi'], ['#d5f5dc', 'Yeşil'], ['#ffe2c4', 'Turuncu'], ['#ececf1', 'Gri']];
  function editText(item, x, y, o2) {
    o2 = o2 || {};
    const st = { s: item ? item.s : Ed.opts.text.s, c: item ? item.c : (o2.bg ? '#1e1e24' : Ed.opts.pen.c), b: item ? !!item.b : false, f: item ? (item.f || 'sans') : (Ed.opts.text.f || 'sans'), bg: item ? (item.bg || '') : (o2.bg || '') };
    const bgs = h('div', { class: 'colors' });
    const drawBgs = () => { bgs.innerHTML = ''; for (const [c, n] of NOTE_BGS) bgs.append(h('button', { class: 'sw' + (c === st.bg ? ' active' : ''), title: n, style: { background: c || 'linear-gradient(135deg,#fff 45%,#e11d48 47%,#e11d48 53%,#fff 55%)' }, onclick: () => { st.bg = c; drawBgs(); } })); };
    drawBgs();
    const micBtn = canDictate() ? h('button', { class: 'btn small', onclick: async () => { const t = await dictate(); if (t) { ta.value = (ta.value ? ta.value.replace(/\s*$/, ' ') : '') + t; ta.focus(); } } }, h('span', { html: icon('mic') }), 'Sesle yaz') : null;
    const fontWrap = h('div');
    const drawFonts = () => { fontWrap.innerHTML = ''; fontWrap.append(seg(Object.entries(FONTS).map(([k, v]) => [k, v.name]), st.f, k => { st.f = k; drawFonts(); ta.style.fontFamily = FONTS[k].css; })); };
    const ta = h('textarea', { rows: 6, placeholder: 'Yazını buraya yaz…' });
    ta.value = item ? item.v : '';
    drawFonts(); ta.style.fontFamily = (FONTS[st.f] || FONTS.sans).css; ta.style.fontSize = '17px';
    const prev = h('div', { class: 'note' });
    const sz = h('input', { type: 'range', min: 12, max: 96, step: 1, value: st.s, style: { flex: 1, accentColor: 'var(--accent)' } });
    const szl = h('span', { class: 'hint' }, st.s + ' px');
    sz.oninput = () => { st.s = +sz.value; szl.textContent = st.s + ' px'; };
    const bold = h('input', { type: 'checkbox' }); bold.checked = st.b; bold.onchange = () => { st.b = bold.checked; };
    const cols = h('div', { class: 'colors' });
    const drawCols = () => { cols.innerHTML = ''; for (const c of PEN_COLORS) cols.append(h('button', { class: 'sw' + (c === st.c ? ' active' : ''), style: { background: c }, onclick: () => { st.c = c; drawCols(); } })); };
    drawCols();
    const actions = [];
    if (item) actions.push({ label: 'Sil', cls: 'danger', onClick: () => { commit(Ed.page().items.filter(i => i !== item)); } });
    actions.push({ label: 'Vazgeç' });
    actions.push({
      label: 'Tamam', primary: true, onClick: () => {
        const v = ta.value.replace(/\s+$/, '');
        Ed.opts.text.s = st.s; Ed.opts.text.f = st.f; saveToolOpts();
        if (item) {
          const items = Ed.page().items;
          if (!v) commit(items.filter(i => i !== item));
          else commit(items.map(i => i === item ? { ...item, id: uid(), v, s: st.s, c: st.c, b: st.b, f: st.f, bg: st.bg || undefined } : i));
        } else if (v) {
          const w = o2.w || clamp(PAGE_W - x - 30, 160, 700);
          const it = { t: 'x', id: uid(), x: r2(x), y: r2(o2.w ? y : y - st.s * 0.6), w, s: st.s, c: st.c, b: st.b, f: st.f, v };
          if (st.bg) it.bg = st.bg;
          commit([...Ed.page().items, it]);
          if (it.bg) { setTool('lasso'); setSel([it]); }
        }
      },
    });
    openModal({
      title: item ? 'Yazıyı düzenle' : (o2.bg ? 'Yapışkan not' : 'Yazı ekle'),
      body: h('div', null,
        h('label', { class: 'field' }, ta), fontWrap,
        h('div', { class: 'row', style: { flexWrap: 'nowrap' } }, h('span', { class: 'hint' }, 'Boyut'), sz, szl),
        h('div', { class: 'row', style: { margin: '10px 0' } }, cols, h('label', { class: 'chk' }, bold, 'Kalın')),
        h('div', { class: 'row', style: { margin: '4px 0 10px' } }, h('span', { class: 'hint' }, 'Not kâğıdı zemini'), bgs), micBtn, prev),
      actions,
    });
    setTimeout(() => ta.focus(), 80);
  }

  /* ---------- ekleme (resim, AI yanıtı) ---------- */
  function viewCenter() { return [(cw / 2 - Ed.view.x) / Ed.view.s, clamp((ch / 2 - Ed.view.y) / Ed.view.s - offY(Ed.pi), 40, PAGE_H - 40)]; }
  Ed.insertText = function (text) {
    const [cx, cy] = viewCenter();
    const items = Ed.page().items, ub = items.length ? unionBox(items) : null;
    let x = clamp(cx - 300, 40, PAGE_W - 300), y = clamp(cy - 120, 30, PAGE_H - 200);
    if (!ub) { x = 120; y = 140; }
    else if (ub.y + ub.h + 40 < PAGE_H - 160) { x = clamp(ub.x, 40, PAGE_W - 400); y = ub.y + ub.h + 30; }
    const w = Math.min(680, PAGE_W - x - 40);
    const it = { t: 'x', id: uid(), x, y, w, s: 24, c: Ed.opts.pen.c === '#ffffff' ? '#1e1e24' : Ed.opts.pen.c, v: text };
    commit([...Ed.page().items, it]);
    setTool('lasso'); setSel([it]);
    scrollIntoView(bboxOf(it));
  };
  function scrollIntoView(b) {
    const v = Ed.view, oy = v.y + offY(Ed.pi) * v.s, top = b.y * v.s + oy, bot = (b.y + b.h) * v.s + oy;
    if (top < 60 || bot > ch - 80) { v.y += (ch / 2) - (top + bot) / 2; clampView(); requestRender(); renderLive(); }
  }
  Ed.addSticky = function () {
    clearSel(true);
    const [cx, cy] = viewCenter();
    editText(null, clamp(cx - 150, 30, PAGE_W - 340), clamp(cy - 80, 30, PAGE_H - 200), { bg: '#fff3a3', w: 300 });
  };
  Ed.dictateText = async function () {
    const t = await dictate();
    if (t) Ed.insertText(t);
  };
  Ed.insertImageSrc = async function (src, maxW = 520) {
    const img = await loadImg(src);
    const [cx, cy] = viewCenter();
    let w = Math.min(maxW, img.naturalWidth || maxW), hh = w * (img.naturalHeight || w) / (img.naturalWidth || w);
    if (hh > 800) { w = w * 800 / hh; hh = 800; }
    const it = { t: 'i', id: uid(), x: r2(clamp(cx - w / 2, 10, PAGE_W - w - 10)), y: r2(clamp(cy - hh / 2, 10, PAGE_H - hh - 10)), w: r2(w), h: r2(hh), src };
    commit([...Ed.page().items, it]);
    setTool('lasso'); setSel([it]);
  };
  Ed.insertImageFile = async function (file) {
    const url = await readAsDataURL(file);
    const img = await loadImg(url);
    const max = 1600, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d');
    const png = file.type === 'image/png' || file.type === 'image/gif' || file.type === 'image/webp';
    if (!png) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
    g.drawImage(img, 0, 0, c.width, c.height);
    const src = png ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.85);
    await Ed.insertImageSrc(src.length > url.length && k === 1 ? url : src);
  };
  /* yapay zekâ için sayfa görüntüsü */
  Ed.snapshot = async function (useSel) {
    const pg = Ed.page();
    if (!pg.items.length) return null;
    let c;
    if (useSel && Ed.sel) {
      const b = Ed.sel.box, m = 24;
      const x0 = clamp(b.x - m, 0, PAGE_W), y0 = clamp(b.y - m, 0, PAGE_H), x1 = clamp(b.x + b.w + m, 0, PAGE_W), y1 = clamp(b.y + b.h + m, 0, PAGE_H);
      const sc = clamp(1000 / Math.max(x1 - x0, y1 - y0), 0.5, 3);
      const full = document.createElement('canvas');
      full.width = Math.max(1, Math.round((x1 - x0) * sc)); full.height = Math.max(1, Math.round((y1 - y0) * sc));
      await ensureImages(pg.items);
      const g = full.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, full.width, full.height);
      g.setTransform(sc, 0, 0, sc, -x0 * sc, -y0 * sc);
      drawPageBg(g, pg);
      drawItems(g, selItems());
      c = full;
    } else c = await renderPageCanvas(pg, 0.85, true);
    const dataUrl = c.toDataURL('image/jpeg', 0.8);
    return { mime: 'image/jpeg', b64: dataUrl.slice(dataUrl.indexOf(',') + 1), dataUrl };
  };
  Ed.clearPage = async function () {
    if (!Ed.page().items.length) return;
    if (!await confirmDlg('Bu sayfadaki her şey silinsin mi? (Geri al ile geri getirebilirsin)', 'Temizle', true)) return;
    clearSel(true); commit([]);
  };
})();
