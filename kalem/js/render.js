'use strict';
/* ===== Kalem AI — çizim motoru ===== */
const PAPERS = {
  white: { fill: '#ffffff', line: '#dfe3ec', margin: '#f3b2b8', dot: '#c9cfdb' },
  cream: { fill: '#fbf5e6', line: '#e6dcc3', margin: '#efb4a5', dot: '#d6caa9' },
  dark: { fill: '#1f232b', line: '#343a46', margin: '#6b3a45', dot: '#4a5160' },
};
const BGS = [
  { id: 'blank', name: 'Düz' },
  { id: 'lined', name: 'Çizgili' },
  { id: 'grid', name: 'Kareli' },
  { id: 'dots', name: 'Noktalı' },
];

function drawPageBg(ctx, page) {
  const P = PAPERS[page.paper] || PAPERS.white;
  ctx._dark = page.paper === 'dark';
  ctx.fillStyle = P.fill;
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  const bg = page.bg || 'blank';
  ctx.save();
  if (bg === 'lined') {
    ctx.strokeStyle = P.line; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let y = 130; y < PAGE_H - 30; y += 42) { ctx.moveTo(0, y); ctx.lineTo(PAGE_W, y); }
    ctx.stroke();
    ctx.strokeStyle = P.margin; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(96, 0); ctx.lineTo(96, PAGE_H); ctx.stroke();
  } else if (bg === 'grid') {
    ctx.strokeStyle = P.line; ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let y = 40; y < PAGE_H; y += 40) { ctx.moveTo(0, y); ctx.lineTo(PAGE_W, y); }
    for (let x = 40; x < PAGE_W; x += 40) { ctx.moveTo(x, 0); ctx.lineTo(x, PAGE_H); }
    ctx.stroke();
  } else if (bg === 'dots') {
    ctx.fillStyle = P.dot;
    for (let y = 40; y < PAGE_H; y += 40) for (let x = 40; x < PAGE_W; x += 40) { ctx.beginPath(); ctx.arc(x, y, 2.2, 0, 6.2832); ctx.fill(); }
  }
  ctx.restore();
}

/* ---------- çizgi ---------- */
function penWidth(s, pr) { return s.np ? s.w : s.w * (0.3 + pr * 1.4); }

function drawStroke(ctx, s) {
  const p = s.p, n = p.length / 3;
  if (!n) return;
  ctx.strokeStyle = s.c; ctx.fillStyle = s.c;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (s.tool === 'hl') {
    ctx.save();
    ctx.globalAlpha = 0.38;
    if (!ctx._dark) { ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.55; }
    ctx.lineWidth = s.w;
    ctx.lineCap = 'butt';
    if (n === 1) { ctx.fillRect(p[0] - s.w / 4, p[1] - s.w / 2, s.w / 2, s.w); ctx.restore(); return; }
    smoothPath(ctx, p, n);
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (n === 1) {
    ctx.beginPath(); ctx.arc(p[0], p[1], Math.max(0.6, penWidth(s, p[2]) / 2), 0, 6.2832); ctx.fill();
    return;
  }
  if (s.np) { ctx.lineWidth = s.w; smoothPath(ctx, p, n); ctx.stroke(); return; }
  // değişken kalınlık (kalem basıncı)
  let curW = -1;
  const flush = () => { if (curW > 0) ctx.stroke(); };
  for (let i = 1; i < n; i++) {
    const w = Math.round(penWidth(s, p[i * 3 + 2]) * 4) / 4;
    let sx, sy, cx = p[i * 3], cy = p[i * 3 + 1], ex, ey;
    if (i === 1) { sx = p[0]; sy = p[1]; } else { sx = (p[i * 3 - 3] + cx) / 2; sy = (p[i * 3 - 2] + cy) / 2; }
    if (i === n - 1) { ex = cx; ey = cy; } else { ex = (cx + p[i * 3 + 3]) / 2; ey = (cy + p[i * 3 + 4]) / 2; }
    if (w !== curW) { flush(); ctx.beginPath(); ctx.lineWidth = curW = Math.max(0.5, w); ctx.moveTo(sx, sy); }
    if (i === n - 1) ctx.lineTo(ex, ey); else ctx.quadraticCurveTo(cx, cy, ex, ey);
  }
  flush();
}
function smoothPath(ctx, p, n) {
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  if (n === 2) { ctx.lineTo(p[3], p[4]); return; }
  for (let i = 1; i < n - 1; i++) {
    const cx = p[i * 3], cy = p[i * 3 + 1];
    ctx.quadraticCurveTo(cx, cy, (cx + p[i * 3 + 3]) / 2, (cy + p[i * 3 + 4]) / 2);
  }
  ctx.lineTo(p[(n - 1) * 3], p[(n - 1) * 3 + 1]);
}

/* ---------- yazı ---------- */
const _measure = document.createElement('canvas').getContext('2d');
const _layoutCache = new WeakMap();
function textFont(it) { return `${it.b ? '700 ' : ''}${it.s}px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif`; }
function layoutText(it) {
  let L = _layoutCache.get(it);
  if (L) return L;
  _measure.font = textFont(it);
  const maxW = it.w || 600;
  const lines = [];
  for (const para of String(it.v).split('\n')) {
    if (!para) { lines.push(''); continue; }
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      const test = line + w;
      if (_measure.measureText(test).width > maxW && line.trim()) {
        lines.push(line.trimEnd());
        line = w.trimStart();
        // çok uzun kelimeyi böl
        while (_measure.measureText(line).width > maxW && line.length > 1) {
          let k = line.length - 1;
          while (k > 1 && _measure.measureText(line.slice(0, k)).width > maxW) k--;
          lines.push(line.slice(0, k)); line = line.slice(k);
        }
      } else line = test;
    }
    lines.push(line);
  }
  const lh = it.s * 1.32;
  let wMax = 0;
  for (const l of lines) wMax = Math.max(wMax, _measure.measureText(l).width);
  L = { lines, lh, w: Math.min(maxW, Math.max(wMax, it.s)), h: Math.max(1, lines.length) * lh };
  _layoutCache.set(it, L);
  return L;
}
function drawText(ctx, it) {
  const L = layoutText(it);
  ctx.save();
  ctx.font = textFont(it);
  ctx.fillStyle = it.c;
  ctx.textBaseline = 'top';
  L.lines.forEach((l, i) => ctx.fillText(l, it.x, it.y + i * L.lh + it.s * 0.12));
  ctx.restore();
}

/* ---------- resim ---------- */
const _imgCache = new Map();
let onImageLoaded = null;
function getImg(src) {
  let e = _imgCache.get(src);
  if (!e) {
    const img = new Image();
    e = { img, ok: false };
    img.onload = () => { e.ok = true; onImageLoaded && onImageLoaded(); };
    img.src = src;
    _imgCache.set(src, e);
  }
  return e;
}
function drawImageItem(ctx, it) {
  const e = getImg(it.src);
  if (e.ok) ctx.drawImage(e.img, it.x, it.y, it.w, it.h);
  else { ctx.save(); ctx.fillStyle = 'rgba(127,127,140,.15)'; ctx.fillRect(it.x, it.y, it.w, it.h); ctx.restore(); }
}
async function ensureImages(items) {
  const ps = [];
  for (const it of items) if (it.t === 'i') {
    const e = getImg(it.src);
    if (!e.ok) ps.push(new Promise(r => { const done = () => { e.ok = e.img.complete && e.img.naturalWidth > 0; r(); }; if (e.img.complete) done(); else { e.img.addEventListener('load', done, { once: true }); e.img.addEventListener('error', done, { once: true }); } }));
  }
  await Promise.all(ps);
}

function drawItem(ctx, it) {
  if (it.t === 's') drawStroke(ctx, it);
  else if (it.t === 'x') drawText(ctx, it);
  else if (it.t === 'i') drawImageItem(ctx, it);
}
function drawItems(ctx, items, hidden) {
  for (const it of items) if (!hidden || !hidden.has(it.id)) drawItem(ctx, it);
}

/* ---------- geometri ---------- */
const _bboxCache = new WeakMap();
function bboxOf(it) {
  let b = _bboxCache.get(it);
  if (b) return b;
  if (it.t === 's') {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const p = it.p;
    for (let i = 0; i < p.length; i += 3) { const x = p[i], y = p[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const m = it.tool === 'hl' ? it.w / 2 : penWidth(it, 1) / 2;
    b = { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m };
  } else if (it.t === 'x') { const L = layoutText(it); b = { x: it.x, y: it.y, w: L.w, h: L.h }; }
  else b = { x: it.x, y: it.y, w: it.w, h: it.h };
  _bboxCache.set(it, b);
  return b;
}
function unionBox(items) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const it of items) { const b = bboxOf(it); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  return isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
function boxHit(b, x, y, r = 0) { return x >= b.x - r && x <= b.x + b.w + r && y >= b.y - r && y <= b.y + b.h + r; }
function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + t * dx - px, qy = ay + t * dy - py;
  return qx * qx + qy * qy;
}
function strokeHit(s, x, y, r) {
  if (!boxHit(bboxOf(s), x, y, r)) return false;
  const p = s.p, n = p.length / 3;
  const rr = r + (s.tool === 'hl' ? s.w / 2 : penWidth(s, 0.5) / 2);
  const r2 = rr * rr;
  if (n === 1) { const dx = p[0] - x, dy = p[1] - y; return dx * dx + dy * dy <= r2; }
  for (let i = 0; i < n - 1; i++) if (segDist2(x, y, p[i * 3], p[i * 3 + 1], p[i * 3 + 3], p[i * 3 + 4]) <= r2) return true;
  return false;
}
/* silgi: çizgiyi parçalara böl */
function eraseFromStroke(s, x, y, r) {
  if (!strokeHit(s, x, y, r)) return null;
  const src = s.p, n = src.length / 3;
  // sıklaştır
  const step = Math.max(1, r / 3);
  const d = [];
  for (let i = 0; i < n; i++) {
    const ax = src[i * 3], ay = src[i * 3 + 1], ap = src[i * 3 + 2];
    d.push(ax, ay, ap);
    if (i < n - 1) {
      const bx = src[i * 3 + 3], by = src[i * 3 + 4], bp = src[i * 3 + 5];
      const len = Math.hypot(bx - ax, by - ay), k = Math.floor(len / step);
      for (let j = 1; j < k; j++) { const t = j / k; d.push(ax + (bx - ax) * t, ay + (by - ay) * t, ap + (bp - ap) * t); }
    }
  }
  const rr = r + (s.tool === 'hl' ? s.w / 2 : penWidth(s, 0.5) / 2) * 0.6, r2 = rr * rr;
  const parts = []; let cur = [];
  for (let i = 0; i < d.length; i += 3) {
    const dx = d[i] - x, dy = d[i + 1] - y;
    if (dx * dx + dy * dy <= r2) { if (cur.length >= 6) parts.push(cur); cur = []; }
    else cur.push(d[i], d[i + 1], d[i + 2]);
  }
  if (cur.length >= 6) parts.push(cur);
  return parts.map(pp => ({ ...s, id: uid(), p: simplifyPts(pp, 0.35) }));
}
function simplifyPts(p, eps) {
  // yakın noktaları at
  const out = [p[0], p[1], p[2]];
  for (let i = 3; i < p.length; i += 3) {
    const lx = out[out.length - 3], ly = out[out.length - 2];
    if (Math.abs(p[i] - lx) + Math.abs(p[i + 1] - ly) > eps * 2 || i === p.length - 3) out.push(p[i], p[i + 1], p[i + 2]);
  }
  return out;
}
function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const xi = poly[i], yi = poly[i + 1], xj = poly[j], yj = poly[j + 1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}
function itemInPoly(it, poly) {
  if (it.t === 's') {
    const p = it.p, n = p.length / 3;
    const step = Math.max(1, Math.floor(n / 40));
    let tot = 0, ins = 0;
    for (let i = 0; i < n; i += step) { tot++; if (pointInPoly(p[i * 3], p[i * 3 + 1], poly)) ins++; }
    return ins / tot >= 0.5;
  }
  const b = bboxOf(it);
  return pointInPoly(b.x + b.w / 2, b.y + b.h / 2, poly);
}
function transformItem(it, dx, dy, sc = 1, ox = 0, oy = 0) {
  const X = x => ox + (x - ox) * sc + dx, Y = y => oy + (y - oy) * sc + dy;
  if (it.t === 's') {
    const p = it.p.slice();
    for (let i = 0; i < p.length; i += 3) { p[i] = r2(X(p[i])); p[i + 1] = r2(Y(p[i + 1])); }
    return { ...it, id: uid(), p, w: Math.max(0.5, it.w * sc) };
  }
  if (it.t === 'x') return { ...it, id: uid(), x: X(it.x), y: Y(it.y), s: Math.max(6, it.s * sc), w: (it.w || 600) * sc };
  return { ...it, id: uid(), x: X(it.x), y: Y(it.y), w: it.w * sc, h: it.h * sc };
}
const r2 = v => Math.round(v * 100) / 100;

/* ---------- şekiller ---------- */
function densify(pts, step = 3) {
  // pts: [[x,y],...] -> düz dizi x,y,p
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i];
    out.push(r2(ax), r2(ay), 0.5);
    if (i < pts.length - 1) {
      const [bx, by] = pts[i + 1];
      const k = Math.floor(Math.hypot(bx - ax, by - ay) / step);
      for (let j = 1; j < k; j++) out.push(r2(ax + (bx - ax) * j / k), r2(ay + (by - ay) * j / k), 0.5);
    }
  }
  return out;
}
function shapePoints(kind, x0, y0, x1, y1, w = 3) {
  const minx = Math.min(x0, x1), maxx = Math.max(x0, x1), miny = Math.min(y0, y1), maxy = Math.max(y0, y1);
  if (kind === 'line') return densify([[x0, y0], [x1, y1]]);
  if (kind === 'arrow') {
    const a = Math.atan2(y1 - y0, x1 - x0), L = Math.hypot(x1 - x0, y1 - y0);
    const hl = Math.min(L * 0.35, 18 + w * 3);
    const h1 = [x1 - hl * Math.cos(a - 0.45), y1 - hl * Math.sin(a - 0.45)], h2 = [x1 - hl * Math.cos(a + 0.45), y1 - hl * Math.sin(a + 0.45)];
    return densify([[x0, y0], [x1, y1], h1, [x1, y1], h2]);
  }
  if (kind === 'rect') return densify([[minx, miny], [maxx, miny], [maxx, maxy], [minx, maxy], [minx, miny]]);
  if (kind === 'triangle') return densify([[(minx + maxx) / 2, miny], [maxx, maxy], [minx, maxy], [(minx + maxx) / 2, miny]]);
  if (kind === 'ellipse') {
    const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2, rx = (maxx - minx) / 2, ry = (maxy - miny) / 2;
    const n = Math.max(24, Math.min(160, Math.round((rx + ry) / 2.5)));
    const pts = [];
    for (let i = 0; i <= n; i++) { const t = i / n * Math.PI * 2; pts.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]); }
    return densify(pts, 6);
  }
  if (kind === 'star') {
    const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2, rx = (maxx - minx) / 2, ry = (maxy - miny) / 2;
    const pts = [];
    for (let i = 0; i <= 10; i++) { const t = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? 0.45 : 1; pts.push([cx + rx * k * Math.cos(t), cy + ry * k * Math.sin(t)]); }
    return densify(pts);
  }
  return densify([[x0, y0], [x1, y1]]);
}
/* basılı tutunca şekil tanıma */
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  let dmax = 0, idx = 0;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) { const d = segDist2(pts[i][0], pts[i][1], ax, ay, bx, by); if (d > dmax) { dmax = d; idx = i; } }
  if (Math.sqrt(dmax) > eps) { const a = rdp(pts.slice(0, idx + 1), eps), b = rdp(pts.slice(idx), eps); return a.slice(0, -1).concat(b); }
  return [pts[0], pts[pts.length - 1]];
}
function recognizeShape(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 3) pts.push([flat[i], flat[i + 1]]);
  if (pts.length < 4) return null;
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  if (L < 25) return null;
  const [sx, sy] = pts[0], [ex, ey] = pts[pts.length - 1];
  const dEnd = Math.hypot(ex - sx, ey - sy);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const bw = x1 - x0, bh = y1 - y0, diag = Math.hypot(bw, bh);
  // düz çizgi
  if (dEnd / L > 0.9) {
    let maxDev = 0;
    for (const [x, y] of pts) maxDev = Math.max(maxDev, Math.sqrt(segDist2(x, y, sx, sy, ex, ey)));
    if (maxDev < Math.max(6, dEnd * 0.08)) return densify([[sx, sy], [ex, ey]]);
  }
  const closed = dEnd < Math.max(18, diag * 0.22);
  if (closed && bw > 12 && bh > 12) {
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = bw / 2, ry = bh / 2;
    let eErr = 0;
    for (const [x, y] of pts) eErr += Math.abs(Math.hypot((x - cx) / rx, (y - cy) / ry) - 1);
    eErr /= pts.length;
    let rErr = 0;
    for (const [x, y] of pts) rErr += Math.min(Math.abs(x - x0), Math.abs(x - x1), Math.abs(y - y0), Math.abs(y - y1)) / Math.min(bw, bh);
    rErr /= pts.length;
    const poly = rdp(pts, diag * 0.07);
    if (rErr < 0.07 && rErr * 1.6 < eErr) return shapePoints('rect', x0, y0, x1, y1);
    if (eErr < 0.13 && poly.length > 5) return shapePoints('ellipse', x0, y0, x1, y1);
    if (poly.length >= 4 && poly.length <= 7) { poly[poly.length - 1] = poly[0]; return densify(poly); }
    if (eErr < 0.16) return shapePoints('ellipse', x0, y0, x1, y1);
    return null;
  }
  const poly = rdp(pts, diag * 0.06);
  if (poly.length <= 5) return densify(poly);
  return null;
}

/* ---------- dışa aktarma ---------- */
async function renderPageCanvas(page, scale = 1, white = false) {
  await ensureImages(page.items);
  const c = document.createElement('canvas');
  c.width = Math.round(PAGE_W * scale); c.height = Math.round(PAGE_H * scale);
  const ctx = c.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  if (white) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PAGE_W, PAGE_H); }
  drawPageBg(ctx, page);
  drawItems(ctx, page.items);
  return c;
}
function canvasBlob(c, type = 'image/png', q = 0.92) { return new Promise(r => c.toBlob(r, type, q)); }
async function buildPdf(pages, onProgress) {
  const enc = new TextEncoder();
  const chunks = []; let len = 0; const offs = [];
  const push = d => { const b = typeof d === 'string' ? enc.encode(d) : d; chunks.push(b); len += b.length; };
  const pw = 595.28, ph = 841.89, N = pages.length;
  push('%PDF-1.4\n%âãÏÓ\n');
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  offs[1] = len; push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  offs[2] = len; push(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${N} >>\nendobj\n`);
  for (let i = 0; i < N; i++) {
    const c = await renderPageCanvas(pages[i], 1.6, true);
    const blob = await canvasBlob(c, 'image/jpeg', 0.9);
    const jpg = new Uint8Array(await blob.arrayBuffer());
    const pN = 3 + i * 3, cN = pN + 1, iN = pN + 2;
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    offs[pN] = len; push(`${pN} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${iN} 0 R >> >> /Contents ${cN} 0 R >>\nendobj\n`);
    offs[cN] = len; push(`${cN} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);
    offs[iN] = len; push(`${iN} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
    push(jpg); push('\nendstream\nendobj\n');
    onProgress && onProgress(i + 1, N);
  }
  const total = 3 + N * 3;
  const xref = len;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
  push(x + `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}
async function makeThumb(page) {
  const c = await renderPageCanvas(page, 0.24);
  return c.toDataURL('image/jpeg', 0.7);
}
