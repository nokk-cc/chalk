// Preview window (top right): everything on the board at a glance, on the same black.
// Click or drag inside it to move the view. By default it only shows while you move around.
import { state, $, on, setView } from './state.js';
import { contentBounds, buildPath } from './items.js';
import { live } from './tools.js';
import { drawItem } from './draw.js';

// The preview is redrawn with every frame of the board, so it shows what the board shows with no delay.
// Only a board so heavy that the preview itself takes long to draw makes it skip frames.
const BUDGET = 3;       // ms a redraw may take before the preview starts to skip frames
let canvas, ctx, wrap;
let last = 0;
let gap = 0;            // ms to wait between redraws (0 = every frame)
let dirty = true;
let map = null;         // { x, y, scale, ox, oy } world -> minimap px

let dragging = false;

function layout() {
  const v = state.view;
  const view = { x: v.x, y: v.y, w: state.vw / v.z, h: state.vh / v.z };
  // keep the map still while dragging so it does not rescale under the pointer
  if (dragging && map) { map.view = view; return; }
  const all = contentBounds() || view;   // an empty board previews as empty
  const pad = Math.max(all.w, all.h) * 0.06;
  const box = { x: all.x - pad, y: all.y - pad, w: all.w + pad * 2, h: all.h + pad * 2 };
  const W = canvas.width, H = canvas.height;
  const scale = Math.min(W / box.w, H / box.h);
  map = { x: box.x, y: box.y, scale, ox: (W - box.w * scale) / 2, oy: (H - box.h * scale) / 2, view };
}

function draw(now) {
  const now0 = performance.now();
  layout();
  const W = canvas.width, H = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.setTransform(map.scale, 0, 0, map.scale, map.ox - map.x * map.scale, map.oy - map.y * map.scale);
  const env = { scale: map.scale, now, mini: true };
  for (const it of state.items) {
    if (it.pinned || it.id === state.editingId) continue;
    drawItem(ctx, it, env);
  }
  // what is being drawn right now, before it becomes an item
  if (live.stroke) {
    const s = live.stroke;
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = Math.max(s.size, 0.7 / map.scale);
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
  const cost = performance.now() - now0;
  gap = cost <= BUDGET ? 0 : Math.min(120, cost * 4);
}

function moveTo(e) {
  if (!map) return;
  const r = canvas.getBoundingClientRect();
  const mx = ((e.clientX - r.left) / r.width) * canvas.width;
  const my = ((e.clientY - r.top) / r.height) * canvas.height;
  const wx = map.x + (mx - map.ox) / map.scale;
  const wy = map.y + (my - map.oy) / map.scale;
  const z = state.view.z;
  setView(wx - state.vw / (2 * z), wy - state.vh / (2 * z), z);
}

const HOLD = 1800;      // ms the preview stays after the view stops moving
let showUntil = 0;
let hover = false;

// 'move' (default): the preview shows while you pan or zoom, while the pointer is on it,
// or when the pointer goes to its corner; otherwise the screen stays clear.
function isShown(now) {
  const mode = state.settings.minimap;
  if (mode === 'off') return false;
  if (mode === 'always') return true;
  return hover || dragging || now < showUntil;
}

export function initMinimap() {
  wrap = $('#minimap');
  canvas = $('#minimap canvas');
  ctx = canvas.getContext('2d', { alpha: false });
  for (const evt of ['view', 'items', 'resize', 'history', 'settings']) on(evt, () => { dirty = true; });
  on('view', () => { showUntil = performance.now() + HOLD; });
  on('frame', (now) => {
    const shown = isShown(now);
    wrap.classList.toggle('show', shown);   // appears with the first frame of a move, not a moment later
    if (!shown || now - last < gap) return;
    last = now;
    dirty = false;
    draw(now);
  });
  // The frame event only fires while the board is drawing, so keep visibility and stray changes in step here.
  setInterval(() => {
    const now = performance.now();
    const shown = isShown(now);
    if (shown && (dirty || !wrap.classList.contains('show'))) { dirty = false; draw(now); }
    wrap.classList.toggle('show', shown);
  }, 60);

  wrap.addEventListener('pointerenter', () => { hover = true; });
  wrap.addEventListener('pointerleave', () => { hover = false; showUntil = performance.now() + 600; });
  window.addEventListener('pointermove', (e) => {
    if (e.buttons === 0 && e.clientX > window.innerWidth - 230 && e.clientY < 140) showUntil = performance.now() + 900;
  });

  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    moveTo(e);
  });
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  canvas.addEventListener('pointermove', (e) => { if (dragging) moveTo(e); });
  canvas.addEventListener('pointerup', () => { dragging = false; });
}
