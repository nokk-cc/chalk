// Item geometry: bounds, hit testing, cached stroke paths, text measuring.
//
// Every item has a positive box { x, y, w, h }. Board items use world units;
// pinned items (widgets, and anything "pinned to screen") use viewport CSS pixels.
import { state, worldToScreen } from './state.js';

export const LINE_H = 1.25;

export const isMedia = (it) => it.type === 'image' || it.type === 'video' || it.type === 'audio';
export const isPlayable = (it) => it.type === 'video' || it.type === 'audio';
export const isLine = (it) => it.type === 'shape' && (it.shape === 'line' || it.shape === 'arrow');

export function screenBox(it) {
  if (it.pinned) return { x: it.x, y: it.y, w: it.w, h: it.h };
  const p = worldToScreen(it.x, it.y);
  const z = state.view.z;
  return { x: p.x, y: p.y, w: it.w * z, h: it.h * z };
}

export function unionBoxes(boxes) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const b of boxes) {
    x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y);
    x2 = Math.max(x2, b.x + b.w); y2 = Math.max(y2, b.y + b.h);
  }
  return x1 === Infinity ? null : { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

// Bounds of everything on the board (pinned items are not part of the board).
export function contentBounds() {
  return unionBoxes(state.items.filter((it) => !it.pinned));
}

export function intersects(a, b) {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}

// ---------- strokes ----------
const strokeCache = new WeakMap();

export function buildPath(pts) {
  const p = new Path2D();
  const n = pts.length;
  if (n < 2) return p;
  p.moveTo(pts[0], pts[1]);
  if (n === 2) { p.lineTo(pts[0], pts[1]); return p; }
  if (n === 4) { p.lineTo(pts[2], pts[3]); return p; }
  for (let i = 2; i < n - 2; i += 2) {
    p.quadraticCurveTo(pts[i], pts[i + 1], (pts[i] + pts[i + 2]) / 2, (pts[i + 1] + pts[i + 3]) / 2);
  }
  p.lineTo(pts[n - 2], pts[n - 1]);
  return p;
}

// Stroke points are stored relative to the item box at its original size (ow × oh);
// the scaled points and Path2D are cached and rebuilt only when the box size changes.
export function strokeGeom(it) {
  let g = strokeCache.get(it);
  if (g && g.w === it.w && g.h === it.h && g.src === it.pts) return g;
  const sx = it.ow > 0 ? it.w / it.ow : 1;
  const sy = it.oh > 0 ? it.h / it.oh : 1;
  const n = it.pts.length;
  const pts = new Float32Array(n);
  for (let i = 0; i < n; i += 2) { pts[i] = it.pts[i] * sx; pts[i + 1] = it.pts[i + 1] * sy; }
  g = { w: it.w, h: it.h, src: it.pts, pts, path: buildPath(pts) };
  strokeCache.set(it, g);
  return g;
}

// Spray items are a cloud of dots, stored like stroke points; it.size is the dot's diameter.
const sprayCache = new WeakMap();

export function sprayGeom(it) {
  let g = sprayCache.get(it);
  if (g && g.w === it.w && g.h === it.h && g.src === it.pts && g.size === it.size) return g;
  const sx = it.ow > 0 ? it.w / it.ow : 1;
  const sy = it.oh > 0 ? it.h / it.oh : 1;
  const n = it.pts.length;
  const pts = new Float32Array(n);
  const path = new Path2D();
  const r = it.size / 2;
  for (let i = 0; i < n; i += 2) {
    const x = it.pts[i] * sx, y = it.pts[i + 1] * sy;
    pts[i] = x;
    pts[i + 1] = y;
    path.moveTo(x + r, y);
    path.arc(x, y, r, 0, Math.PI * 2);
  }
  g = { w: it.w, h: it.h, src: it.pts, size: it.size, pts, path };
  sprayCache.set(it, g);
  return g;
}

function distToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

// The apple, fitted to the item's box: the fruit, its leaf and its stem (a line). `body` is
// the fruit and the leaf together, for the plain outline version.
const appleCache = new WeakMap();

export function applePaths(it) {
  let g = appleCache.get(it);
  if (g && g.x === it.x && g.y === it.y && g.w === it.w && g.h === it.h) return g;
  const X = (u) => it.x + u * it.w, Y = (v) => it.y + v * it.h;
  const fruit = new Path2D();
  fruit.moveTo(X(0.5), Y(0.28));
  fruit.bezierCurveTo(X(0.38), Y(0.16), X(0.06), Y(0.18), X(0.05), Y(0.5));
  fruit.bezierCurveTo(X(0.05), Y(0.78), X(0.26), Y(1.0), X(0.4), Y(0.98));
  fruit.bezierCurveTo(X(0.45), Y(0.97), X(0.47), Y(0.95), X(0.5), Y(0.95));
  fruit.bezierCurveTo(X(0.53), Y(0.95), X(0.55), Y(0.97), X(0.6), Y(0.98));
  fruit.bezierCurveTo(X(0.74), Y(1.0), X(0.95), Y(0.78), X(0.95), Y(0.5));
  fruit.bezierCurveTo(X(0.94), Y(0.18), X(0.62), Y(0.16), X(0.5), Y(0.28));
  fruit.closePath();
  const leaf = new Path2D();
  leaf.moveTo(X(0.52), Y(0.125));
  leaf.quadraticCurveTo(X(0.62), Y(-0.01), X(0.8), Y(0.03));
  leaf.quadraticCurveTo(X(0.72), Y(0.17), X(0.52), Y(0.125));
  leaf.closePath();
  const body = new Path2D(fruit);
  body.addPath(leaf);
  const stem = new Path2D();
  stem.moveTo(X(0.5), Y(0.28));
  stem.quadraticCurveTo(X(0.5), Y(0.14), X(0.56), Y(0.03));
  g = { x: it.x, y: it.y, w: it.w, h: it.h, body, fruit, leaf, stem };
  appleCache.set(it, g);
  return g;
}

export function lineEnds(it) {
  const a = it.a || [0, 0], b = it.b || [1, 1];
  return [it.x + a[0] * it.w, it.y + a[1] * it.h, it.x + b[0] * it.w, it.y + b[1] * it.h];
}

// px, py are in the item's own space (world for board items, screen for pinned ones).
export function hitItem(it, px, py, tol) {
  const pad = tol + (it.size || 0) / 2;
  if (px < it.x - pad || py < it.y - pad || px > it.x + it.w + pad || py > it.y + it.h + pad) return false;
  if (it.type === 'spray') {
    const { pts } = sprayGeom(it);
    const lx = px - it.x, ly = py - it.y, reach = pad * pad;
    for (let i = 0; i < pts.length; i += 2) {
      if ((pts[i] - lx) ** 2 + (pts[i + 1] - ly) ** 2 <= reach) return true;
    }
    return false;
  }
  if (it.type === 'stroke') {
    const { pts } = strokeGeom(it);
    const lx = px - it.x, ly = py - it.y;
    if (it.fill && inPath(it, px, py)) return true;
    if (pts.length === 2) return Math.hypot(lx - pts[0], ly - pts[1]) <= pad;
    for (let i = 0; i < pts.length - 2; i += 2) {
      if (distToSeg(lx, ly, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]) <= pad) return true;
    }
    return false;
  }
  if (it.type === 'shape') {
    if (isLine(it)) {
      const [x1, y1, x2, y2] = lineEnds(it);
      return distToSeg(px, py, x1, y1, x2, y2) <= pad;
    }
    if (it.shape === 'apple') {
      const { body, stem } = applePaths(it);
      mctx.lineWidth = pad * 2;
      return ((it.fill || it.apple) && mctx.isPointInPath(body, px, py)) || mctx.isPointInStroke(body, px, py) || mctx.isPointInStroke(stem, px, py);
    }
    if (it.shape === 'ellipse') {
      const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
      const rx = it.w / 2 + pad, ry = it.h / 2 + pad;
      const outer = ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 <= 1;
      if (!outer || it.fill) return outer;
      const ix = it.w / 2 - pad, iy = it.h / 2 - pad;
      if (ix <= 0 || iy <= 0) return true;
      return ((px - cx) / ix) ** 2 + ((py - cy) / iy) ** 2 >= 1;
    }
    if (it.shape === 'tri') {
      const ax = it.x + it.w / 2, ay = it.y, bx = it.x + it.w, by = it.y + it.h, cx = it.x, cy = it.y + it.h;
      if (it.fill) {
        const s = (x1, y1, x2, y2) => (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2);
        const d1 = s(ax, ay, bx, by), d2 = s(bx, by, cx, cy), d3 = s(cx, cy, ax, ay);
        return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
      }
      return distToSeg(px, py, ax, ay, bx, by) <= pad || distToSeg(px, py, bx, by, cx, cy) <= pad
        || distToSeg(px, py, cx, cy, ax, ay) <= pad;
    }
    if (it.fill) return true;
    const insideInner = px > it.x + pad && px < it.x + it.w - pad && py > it.y + pad && py < it.y + it.h - pad;
    return !insideInner;
  }
  return true;
}

// Whether a point lies in the area a freehand stroke goes around (its ends are joined by a straight line).
export function inPath(it, px, py) {
  return mctx.isPointInPath(strokeGeom(it).path, px - it.x, py - it.y);
}

// Whether a point is on an item or anywhere inside it, filled or not (what the paint bucket aims at).
export function insideItem(it, px, py, tol) {
  if (hitItem(it, px, py, tol)) return true;
  if (it.type === 'stroke') return inPath(it, px, py);
  if (it.type === 'shape' && !isLine(it)) return hitItem({ ...it, fill: true }, px, py, tol);
  return false;
}

// Topmost item under a screen point. Pinned items always sit above the board.
export function hitTest(sx, sy, filter) {
  const z = state.view.z;
  const wx = state.view.x + sx / z, wy = state.view.y + sy / z;
  for (const pinnedPass of [true, false]) {
    for (let i = state.items.length - 1; i >= 0; i--) {
      const it = state.items[i];
      if (!!it.pinned !== pinnedPass) continue;
      if (filter && !filter(it)) continue;
      if (it.id === state.editingId) continue;
      const hit = it.pinned ? hitItem(it, sx, sy, 5) : hitItem(it, wx, wy, 5 / z);
      if (hit) return it;
    }
  }
  return null;
}

// ---------- text ----------
const mctx = document.createElement('canvas').getContext('2d');

export function fontCss(it, px = 100) {
  return `${it.italic ? 'italic ' : ''}${it.bold ? 700 : 400} ${px}px "${it.font}", sans-serif`;
}

// The lines a text item is drawn as. A text box (it.box) keeps its width and wraps words to fit;
// other text only breaks where Enter was pressed.
const lineCache = new WeakMap();

export function textLines(it) {
  const text = it.text || '';
  if (!it.box) return text.split('\n');
  const key = `${text}\u0000${it.font}|${it.bold ? 1 : 0}|${it.italic ? 1 : 0}|${it.fontSize}|${it.w}`;
  const cached = lineCache.get(it);
  if (cached && cached.key === key) return cached.lines;
  mctx.font = fontCss(it);
  const max = it.w / (it.fontSize / 100) + 0.5;
  const wide = (s) => mctx.measureText(s).width > max;
  const lines = [];
  for (const para of text.split('\n')) {
    let line = '';
    const flush = () => { lines.push(line.replace(/\s+$/, '')); line = ''; };
    for (const tok of para.split(/(\s+)/)) {
      if (!tok) continue;
      if (/^\s/.test(tok)) { line += tok; continue; }          // spaces never start a new line
      if (line.trim() && wide(line + tok)) flush();
      let word = tok;
      while (word.length > 1 && wide(line + word)) {           // a word wider than the box is cut to fit
        let n = word.length - 1;
        while (n > 1 && wide(line + word.slice(0, n))) n--;
        line += word.slice(0, n);
        flush();
        word = word.slice(n);
      }
      line += word;
    }
    lines.push(line);
  }
  lineCache.set(it, { key, lines });
  return lines;
}

export function measureText(it) {
  if (it.box) return { w: it.w, h: Math.max(1, textLines(it).length) * it.fontSize * LINE_H };
  mctx.font = fontCss(it);
  const lines = (it.text || '').split('\n');
  let w = 0;
  for (const line of lines) w = Math.max(w, mctx.measureText(line).width);
  const k = it.fontSize / 100;
  return { w: Math.max(w * k, it.fontSize * 0.4), h: lines.length * it.fontSize * LINE_H };
}

export function fitText(it) {
  const m = measureText(it);
  it.w = m.w;
  it.h = m.h;
}

// ---------- pinned items follow the nearest edges when the window resizes ----------
export function reanchorPinned(oldW, oldH, newW, newH) {
  if (!oldW || !oldH) return;
  for (const it of state.items) {
    if (!it.pinned) continue;
    const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
    if (Math.abs(cx - oldW / 2) < oldW * 0.08) it.x += (newW - oldW) / 2;
    else if (cx > oldW / 2) it.x += newW - oldW;
    if (Math.abs(cy - oldH / 2) < oldH * 0.08) it.y += (newH - oldH) / 2;
    else if (cy > oldH / 2) it.y += newH - oldH;
    it.x = Math.max(8 - it.w * 0.75, Math.min(newW - it.w * 0.25 - 8, it.x));
    it.y = Math.max(8 - it.h * 0.75, Math.min(newH - it.h * 0.25 - 8, it.y));
  }
}
