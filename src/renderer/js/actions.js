// Commands that act on the selection or the view.
import { state, setSelection, selectedItems, requestRender, setView, uid, screenToWorld, clamp, MIN_ZOOM, MAX_ZOOM, setTool } from './state.js';
import { commit } from './history.js';
import { contentBounds, screenBox, unionBoxes, fitText } from './items.js';

export const CLIP_MARK = 'chalk/items:';

export function deleteSelection(includeLocked = false) {
  const ids = new Set(selectedItems().filter((it) => includeLocked || !it.locked).map((it) => it.id));
  if (!ids.size) return;
  state.items = state.items.filter((it) => !ids.has(it.id));
  setSelection([...state.sel].filter((id) => !ids.has(id)));
  commit();
}

export function duplicateSelection() {
  const sel = selectedItems();
  if (!sel.length) return;
  const copies = sel.filter((it) => !(it.type === 'widget' && it.widget === 'subs')).map((it) => {
    const c = structuredClone(it);
    const d = it.pinned ? 24 : 24 / state.view.z;
    c.id = uid();
    c.x += d;
    c.y += d;
    c.locked = false;
    return c;
  });
  if (!copies.length) return;
  state.items.push(...copies);
  setSelection(copies.map((c) => c.id));
  commit();
}

export function selectAll() {
  if (state.tool !== 'select') setTool('select');
  setSelection(state.items.filter((it) => !it.locked).map((it) => it.id));
}

export function reorder(toFront) {
  const picked = state.items.filter((it) => state.sel.has(it.id));
  if (!picked.length) return;
  const rest = state.items.filter((it) => !state.sel.has(it.id));
  state.items = toFront ? [...rest, ...picked] : [...picked, ...rest];
  commit();
  requestRender();
}

export function setLocked(value) {
  for (const it of selectedItems()) { if (value) it.locked = true; else delete it.locked; }
  commit();
  requestRender();
}

function scaleItem(it, k) {
  it.w *= k;
  it.h *= k;
  if (it.fontSize) it.fontSize *= k;
  if (it.size) it.size *= k;
}

// Pin to screen: the item stops following the board and stays put like a widget.
export function setPinned(value) {
  const z = state.view.z;
  for (const it of selectedItems()) {
    if (it.type === 'widget' || !!it.pinned === value) continue;
    if (value) {
      const b = screenBox(it);
      scaleItem(it, z);
      it.x = b.x;
      it.y = b.y;
      it.pinned = true;
    } else {
      const p = screenToWorld(it.x, it.y);
      scaleItem(it, 1 / z);
      it.x = p.x;
      it.y = p.y;
      delete it.pinned;
    }
  }
  commit();
  requestRender();
}

export function nudge(dx, dy) {
  const sel = selectedItems().filter((it) => !it.locked);
  if (!sel.length) return;
  const z = state.view.z;
  for (const it of sel) {
    it.x += it.pinned ? dx : dx / z;
    it.y += it.pinned ? dy : dy / z;
  }
  commit();
  requestRender();
}

let copied = '';
export const lastCopied = () => copied;

export async function copySelection(cut = false) {
  const sel = selectedItems();
  if (!sel.length) return;
  copied = JSON.stringify(sel);
  try { await navigator.clipboard.writeText(CLIP_MARK + copied); } catch (err) { console.warn(err); }
  if (cut) deleteSelection();
}

export function pasteItems(json, sx = state.vw / 2, sy = state.vh / 2) {
  let list;
  try { list = JSON.parse(json); } catch { return; }
  if (!Array.isArray(list) || !list.length) return;
  const board = list.filter((it) => !it.pinned);
  const box = unionBoxes(board);
  const target = screenToWorld(sx, sy);
  const copies = [];
  for (const src of list) {
    if (src.type === 'widget' && src.widget === 'subs' && state.items.some((x) => x.widget === 'subs')) continue;
    const c = { ...src, id: uid() };
    delete c.locked;
    if (c.pinned) { c.x += 24; c.y += 24; }
    else { c.x += target.x - (box.x + box.w / 2); c.y += target.y - (box.y + box.h / 2); }
    copies.push(c);
  }
  state.items.push(...copies);
  if (state.tool !== 'select') setTool('select');
  setSelection(copies.map((c) => c.id));
  commit();
}

export function addText(text, sx = state.vw / 2, sy = state.vh / 2) {
  const z = state.view.z;
  const p = screenToWorld(sx, sy);
  const s = state.style;
  const it = { id: uid(), type: 'text', x: p.x, y: p.y, w: 0, h: 0, text, font: s.font, fontSize: s.fontSize / z, color: s.color, bold: s.bold, align: s.align };
  if (s.italic) it.italic = true;
  if (s.underline) it.underline = true;
  fitText(it);
  it.x -= it.w / 2;
  it.y -= it.h / 2;
  state.items.push(it);
  if (state.tool !== 'select') setTool('select');
  setSelection([it.id]);
  commit();
  return it;
}

// Ready-coloured apples for demonstrations (widgets menu, Games). They are ordinary board
// items: move, resize, copy, erase, or recolour them like a shape.
export const APPLES = {
  red: { label: 'Red apple', color: '#e5342b' },
  yellow: { label: 'Yellow apple', color: '#f2c531' },
  green: { label: 'Green apple', color: '#8fd14f' },
};

export function addApple(kind) {
  const z = state.view.z;
  const size = 130 / z;
  // each new apple lands a little to the right of the last, so a row of them builds up
  const n = state.items.filter((it) => it.apple).length;
  const p = screenToWorld(state.vw / 2 + ((n % 8) - 3.5) * 150, state.vh / 2 + Math.floor(n / 8) % 3 * 160);
  const it = { id: uid(), type: 'shape', shape: 'apple', apple: kind, x: p.x - size / 2, y: p.y - size / 2, w: size, h: size, color: APPLES[kind].color, size: 0 };
  state.items.push(it);
  if (state.tool !== 'select') setTool('select');
  setSelection([it.id]);
  commit();
  return it;
}

// ---------- view ----------
let anim = 0;
export function animateView(x, y, z, ms = 180) {
  cancelAnimationFrame(anim);
  const v = state.view;
  const from = { cx: v.x + state.vw / (2 * v.z), cy: v.y + state.vh / (2 * v.z), lz: Math.log(v.z) };
  const to = { cx: x + state.vw / (2 * z), cy: y + state.vh / (2 * z), lz: Math.log(z) };
  const t0 = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - t0) / ms);
    const e = 1 - Math.pow(1 - t, 3);
    const zz = Math.exp(from.lz + (to.lz - from.lz) * e);
    const cx = from.cx + (to.cx - from.cx) * e, cy = from.cy + (to.cy - from.cy) * e;
    setView(cx - state.vw / (2 * zz), cy - state.vh / (2 * zz), zz);
    if (t < 1) anim = requestAnimationFrame(step);
  };
  anim = requestAnimationFrame(step);
}

export function zoomStep(dir) {
  const v = state.view;
  const z = clamp(v.z * (dir > 0 ? 1.4 : 1 / 1.4), MIN_ZOOM, MAX_ZOOM);
  const cx = v.x + state.vw / (2 * v.z), cy = v.y + state.vh / (2 * v.z);
  animateView(cx - state.vw / (2 * z), cy - state.vh / (2 * z), z);
}

export function resetZoom() {
  const v = state.view;
  const cx = v.x + state.vw / (2 * v.z), cy = v.y + state.vh / (2 * v.z);
  animateView(cx - state.vw / 2, cy - state.vh / 2, 1);
}

export function zoomToFit() {
  const b = contentBounds();
  if (!b) return animateView(-state.vw / 2, -state.vh / 2, 1);
  const padX = 110, padY = 90;
  const z = clamp(Math.min((state.vw - padX * 2) / Math.max(b.w, 1e-6), (state.vh - padY * 2) / Math.max(b.h, 1e-6)), MIN_ZOOM, 4);
  animateView(b.x + b.w / 2 - state.vw / (2 * z), b.y + b.h / 2 - state.vh / (2 * z), z, 260);
}
