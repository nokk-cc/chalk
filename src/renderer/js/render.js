// Render loop. Two canvases: #board is the picture (and what gets recorded);
// #overlay holds editing chrome such as selection boxes, which never appears in recordings.
import { state, $, on, emit, requestRender, consumeRender, selectedItems } from './state.js';
import { screenBox, reanchorPinned, buildPath } from './items.js';
import { drawItem } from './draw.js';
import { anyPlaying } from './media.js';
import { hasWidgets, subsShowing } from './widgets.js';
import { live, LASER_LIFE, selectionBox, canTransform, pointerPos, pointerInside } from './tools.js';
import { rec, recordFrame } from './recorder.js';
import { T } from './theme.js';
import { hasSnakes, stepSnakes, drawSnakes } from './snake.js';

const PICK = T.dim;      // selection boxes and handles: a grey you are unlikely to draw with
const GRID_HOLD = 650;   // ms the grid stays after the view stops moving

let board, overlay, ctx, octx;
let gridAlpha = 0;
let gridUntil = 0;
let lastOverlayKey = '';

export const boardCanvas = () => board;

function resize() {
  const stage = $('#stage');
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  const oldW = state.vw, oldH = state.vh;
  state.vw = w;
  state.vh = h;
  state.dpr = dpr;
  for (const c of [board, overlay]) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  if (oldW && (oldW !== w || oldH !== h)) reanchorPinned(oldW, oldH, w, h);
  emit('resize');
  requestRender();
}

// Infinite grid: lines subdivide by four as you zoom, with the finer level fading in.
function drawGrid(alpha) {
  const { x: vx, y: vy, z } = state.view;
  const dpr = state.dpr;
  const W = board.width, H = board.height;
  const lg = Math.log(z) / Math.log(4);
  const level = Math.floor(lg);
  const f = lg - level;
  const major = 100 / Math.pow(4, level);
  const minor = major / 4;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.lineWidth = 1;
  const pass = (step, a, skipEvery) => {
    if (a <= 0.004) return;
    ctx.strokeStyle = `rgba(255,255,255,${a})`;
    ctx.beginPath();
    const i0 = Math.ceil(vx / step), i1 = Math.floor((vx + state.vw / z) / step);
    for (let i = i0; i <= i1; i++) {
      if (skipEvery && i % skipEvery === 0) continue;
      const px = Math.round((i * step - vx) * z * dpr) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, H);
    }
    const j0 = Math.ceil(vy / step), j1 = Math.floor((vy + state.vh / z) / step);
    for (let j = j0; j <= j1; j++) {
      if (skipEvery && j % skipEvery === 0) continue;
      const py = Math.round((j * step - vy) * z * dpr) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(W, py);
    }
    ctx.stroke();
  };
  pass(minor, alpha * 0.17 * f, 4);
  pass(major, alpha * 0.17, 0);
}

// ---------- laser ----------
// The beam is drawn as light: each stroke is one smooth shape that narrows to nothing as it ages,
// painted three times with a blur (wide halo, glow, white-hot core). One shape per layer means no
// joints to show, and the blur makes the thin old end dim out on its own.
const BEAM = [   // [half width px, blur px, colour (null = the laser colour), opacity]
  [6, 10, null, 0.5],
  [3.6, 3, null, 1],
  [1.8, 0.8, '#ffffff', 1],
];
const DOT_SCALE = 1.9;   // the dot at the pointer is the beam's head, a little larger

// A stroke's points as a smooth centre line in screen px, sampled every few pixels.
// Each sample carries w: 1 where the beam is new, 0 where it has faded out.
function laserLine(run, now) {
  const { x: vx, y: vy, z } = state.view;
  const P = run.map((p) => ({ x: (p.x - vx) * z, y: (p.y - vy) * z, life: Math.max(0, 1 - (now - p.t) / LASER_LIFE) }));
  // take out the hand's small jitter (the two ends stay where they are)
  for (let pass = 0; pass < 2; pass++) {
    let prev = P[0];
    for (let i = 1; i < P.length - 1; i++) {
      const cur = { x: P[i].x, y: P[i].y };
      P[i].x = (prev.x + 2 * cur.x + P[i + 1].x) / 4;
      P[i].y = (prev.y + 2 * cur.y + P[i + 1].y) / 4;
      prev = cur;
    }
  }
  const out = [];
  const put = (x, y, life) => out.push({ x, y, w: 1 - (1 - life) * (1 - life) });
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, life: (a.life + b.life) / 2 });
  const curve = (a, c, b) => {   // quadratic from a to b, bending towards c
    const steps = Math.max(1, Math.ceil((Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(b.x - c.x, b.y - c.y)) / 3));
    for (let i = 1; i <= steps; i++) {
      const u = i / steps, v = 1 - u;
      put(v * v * a.x + 2 * v * u * c.x + u * u * b.x, v * v * a.y + 2 * v * u * c.y + u * u * b.y,
        v * v * a.life + 2 * v * u * c.life + u * u * b.life);
    }
  };
  put(P[0].x, P[0].y, P[0].life);
  let from = P[0];
  for (let i = 1; i < P.length - 1; i++) {
    const m = mid(P[i], P[i + 1]);
    curve(from, P[i], m);
    from = m;
  }
  const end = P[P.length - 1];
  curve(from, mid(from, end), end);
  return out;
}

// The outline of the beam around a centre line: `half` wide where new, with round ends.
function laserShape(s, half) {
  const n = s.length;
  const left = [], right = [];
  let nx = 0, ny = 1, first = null;
  for (let i = 0; i < n; i++) {
    const a = s[Math.max(0, i - 1)], b = s[Math.min(n - 1, i + 1)];
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    if (len > 1e-6) { nx = -dy / len; ny = dx / len; }
    if (i === 0) first = Math.atan2(ny, nx);
    const h = half * s[i].w;
    left.push(s[i].x + nx * h, s[i].y + ny * h);
    right.push(s[i].x - nx * h, s[i].y - ny * h);
  }
  const last = Math.atan2(ny, nx);
  const path = new Path2D();
  path.moveTo(left[0], left[1]);
  for (let i = 1; i < n; i++) path.lineTo(left[i * 2], left[i * 2 + 1]);
  path.arc(s[n - 1].x, s[n - 1].y, half * s[n - 1].w, last, last - Math.PI, true);            // round head
  for (let i = n - 2; i >= 0; i--) path.lineTo(right[i * 2], right[i * 2 + 1]);
  path.arc(s[0].x, s[0].y, half * s[0].w, first - Math.PI, first - 2 * Math.PI, true);       // round tail
  path.closePath();
  return path;
}

function drawLaser(now) {
  const pts = live.laser;
  // Drop points that have faded out, but keep one behind the first live point so the tail
  // shrinks smoothly to nothing instead of jumping from point to point.
  while (pts.length && now - pts[0].t > LASER_LIFE) {
    const next = pts[1];
    if (next && !next.start && now - next.t <= LASER_LIFE) break;
    pts.shift();
    if (next) next.start = true;
  }
  const lines = [];
  let run = null;
  for (const p of pts) {
    if (p.start || !run) { run = []; lines.push(run); }
    run.push(p);
  }
  const beams = lines.filter((r) => r.length > 1).map((r) => laserLine(r, now));
  const dot = state.tool === 'laser' ? live.laserPos : null;
  const color = state.style.laserColor;
  ctx.save();
  for (const [half, blur, tint, alpha] of BEAM) {
    ctx.filter = `blur(${blur * state.dpr}px)`;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = tint || color;
    for (const s of beams) ctx.fill(laserShape(s, half));
    if (dot) {
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, half * DOT_SCALE, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawBoard(now) {
  if (hasSnakes()) stepSnakes(now, pointerInside() ? pointerPos() : null);   // they eat before the board is drawn
  const { x: vx, y: vy, z } = state.view;
  const dpr = state.dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, board.width, board.height);

  // grid fades in while the view is moving
  const mode = state.settings.grid;
  const target = mode === 'always' ? 1 : mode === 'off' ? 0 : (now < gridUntil ? 1 : 0);
  gridAlpha += (target - gridAlpha) * (target > gridAlpha ? 0.35 : 0.1);
  if (Math.abs(target - gridAlpha) < 0.01) gridAlpha = target;
  if (gridAlpha > 0) drawGrid(gridAlpha);

  // board items (world space)
  ctx.setTransform(dpr * z, 0, 0, dpr * z, -vx * z * dpr, -vy * z * dpr);
  const env = { scale: z, now, mini: false };
  const vr = { x: vx, y: vy, w: state.vw / z, h: state.vh / z };
  for (const it of state.items) {
    if (it.pinned || it.id === state.editingId) continue;
    const pad = it.size || 0;
    if (it.x - pad > vr.x + vr.w || it.x + it.w + pad < vr.x || it.y - pad > vr.y + vr.h || it.y + it.h + pad < vr.y) continue;
    drawItem(ctx, it, env);
  }
  if (live.stroke) {
    const s = live.stroke;
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.size;
    ctx.lineCap = ctx.lineJoin = 'round';
    if (s.hl) ctx.globalAlpha = 0.42;
    ctx.stroke(buildPath(s.pts));
    ctx.restore();
  }
  if (live.shape) drawItem(ctx, live.shape, env);
  if (live.spray) {
    ctx.fillStyle = live.spray.color;
    ctx.fill(live.spray.path);
  }

  // screen space: laser, then pinned items and widgets
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const hud = { scale: 1, now, mini: false };
  for (const it of state.items) {
    if (it.pinned && it.id !== state.editingId) drawItem(ctx, it, hud);
  }
  if (hasSnakes()) drawSnakes(ctx, now);
  if (live.laser.length || live.laserPos) drawLaser(now);
}

function drawOverlay(now) {
  const sel = selectedItems();
  const emptySubs = state.tool === 'select'
    ? state.items.filter((it) => it.widget === 'subs' && !subsShowing(now))
    : [];
  const key = JSON.stringify([
    sel.map((it) => [it.id, it.x, it.y, it.w, it.h, it.locked]), state.view, live.marquee, live.eraser, live.textBox, live.sizeRing,
    state.tool, emptySubs.map((it) => [it.x, it.y, it.w, it.h]), state.vw, state.vh,
  ]);
  if (key === lastOverlayKey) return;
  lastOverlayKey = key;

  const dpr = state.dpr;
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  octx.clearRect(0, 0, state.vw, state.vh);

  for (const it of emptySubs) {
    octx.setLineDash([5, 5]);
    octx.lineWidth = 1;
    octx.strokeStyle = T.edge;
    octx.strokeRect(it.x + 0.5, it.y + 0.5, it.w, it.h);
    octx.setLineDash([]);
    octx.font = '500 12px Inter, sans-serif';
    octx.fillStyle = T.dim;
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.fillText('Subtitles appear here when you speak', it.x + it.w / 2, it.y + it.h / 2);
  }

  if (sel.length) {
    octx.lineWidth = 1.5;
    octx.strokeStyle = PICK;
    for (const it of sel) {
      const b = screenBox(it);
      if (it.locked) octx.setLineDash([6, 4]);
      octx.strokeRect(b.x, b.y, b.w, b.h);
      octx.setLineDash([]);
    }
    if (canTransform()) {
      const b = selectionBox();
      octx.fillStyle = '#000';
      for (const [hx, hy] of [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]]) {
        octx.beginPath();
        octx.rect(hx - 5, hy - 5, 10, 10);
        octx.fill();
        octx.stroke();
      }
    }
  }
  for (const m of [live.marquee, live.textBox]) {
    if (!m) continue;
    octx.fillStyle = 'rgba(145,151,161,.14)';
    octx.strokeStyle = PICK;
    octx.lineWidth = 1;
    if (m === live.textBox) octx.setLineDash([5, 4]); else octx.fillRect(m.x, m.y, m.w, m.h);
    octx.strokeRect(m.x + 0.5, m.y + 0.5, m.w, m.h);
    octx.setLineDash([]);
  }
  if (live.sizeRing) {
    // the brush size being set, drawn where the drag started
    const ring = live.sizeRing;
    octx.beginPath();
    octx.arc(ring.x, ring.y, Math.max(0.5, ring.r), 0, Math.PI * 2);
    octx.lineWidth = 1.5;
    octx.strokeStyle = T.text;
    octx.stroke();
    octx.font = '500 12px Inter, sans-serif';
    octx.fillStyle = T.dim;
    octx.textAlign = 'center';
    octx.textBaseline = 'bottom';
    octx.fillText(String(Math.round(ring.r * 2)), ring.x, ring.y - ring.r - 8);
  }
  if (live.eraser && state.tool === 'eraser') {
    octx.beginPath();
    octx.arc(live.eraser.x, live.eraser.y, 9, 0, Math.PI * 2);
    octx.lineWidth = 1.5;
    octx.strokeStyle = T.text;
    octx.stroke();
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const gridBusy = state.settings.grid === 'move' && (now < gridUntil || gridAlpha > 0);
  const animating = gridBusy || anyPlaying() || hasWidgets() || hasSnakes() || live.laser.length > 0 || rec.active;
  if (!consumeRender() && !animating) return;
  drawBoard(now);
  drawOverlay(now);
  recordFrame(board);
  emit('frame', now);
}

export function renderNow() {
  const now = performance.now();
  drawBoard(now);
  lastOverlayKey = '';
  drawOverlay(now);
}

export function initRender() {
  board = $('#board');
  overlay = $('#overlay');
  ctx = board.getContext('2d', { alpha: false });
  octx = overlay.getContext('2d');
  new ResizeObserver(resize).observe($('#stage'));
  resize();
  on('view', () => { gridUntil = performance.now() + GRID_HOLD; });
  on('settings', requestRender);
  on('items', requestRender);
  requestAnimationFrame(frame);
}
