// Pointer input: navigation, selection, drawing, filling, spraying, shapes, text, eraser and laser.
import { state, $, api, screenToWorld, setSelection, selectedItems, setTool, requestRender, panBy, zoomAt, uid, emit, on } from './state.js';
import { hitTest, hitItem, insideItem, inPath, isLine, screenBox, unionBoxes, intersects, isPlayable, fitText, textLines, fontCss, LINE_H } from './items.js';
import { commit } from './history.js';
import { togglePlay, addMediaFiles } from './media.js';
import { resumeAudio } from './audio.js';
import { isGame, gameZoneAt, gameClick, gameDrag } from './games.js';
import { snakeAt, removeSnake } from './snake.js';
import { comboOf, hotkeyAction, worksWhileTyping } from './hotkeys.js';

export const LASER_LIFE = 1100;   // ms a laser trail stays visible

// Transient state the renderer draws but that is never saved.
export const live = {
  stroke: null,        // stroke being drawn
  shape: null,         // shape being dragged out
  spray: null,         // spray being laid down { path, color, size }
  textBox: null,       // text box being dragged out (screen px)
  sizeRing: null,      // brush size being set with Alt-drag { x, y, r } (screen px)
  marquee: null,       // selection rectangle (screen px)
  eraser: null,        // eraser cursor position (screen px)
  laser: [],           // laser trail points { x, y, t, start, tip } in world units
  laserPos: null,      // laser dot position (screen px)
  hoverId: null,
  spaceDown: false,
};

let stage, editor;
let drag = null;
let edit = null;
let lastPointer = { x: 0, y: 0 };

let pointerIn = false;   // the pointer has been seen over the board and has not left it

export const pointerPos = () => lastPointer;
export const pointerInside = () => pointerIn;

function pos(e) {
  const r = stage.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

// ---------- selection box and resize handles ----------
export function selectionBox() {
  const sel = selectedItems();
  return sel.length ? unionBoxes(sel.map(screenBox)) : null;
}
export function canTransform() {
  const sel = selectedItems();
  return sel.length > 0 && sel.every((it) => !it.locked);
}
function handleAt(sx, sy) {
  if (!canTransform()) return null;
  const b = selectionBox();
  const corners = { nw: [b.x, b.y], ne: [b.x + b.w, b.y], se: [b.x + b.w, b.y + b.h], sw: [b.x, b.y + b.h] };
  for (const key of Object.keys(corners)) {
    if (Math.hypot(sx - corners[key][0], sy - corners[key][1]) <= 10) return key;
  }
  return null;
}

const keepsAspect = (it) => it.type === 'image' || it.type === 'video' || it.type === 'text'
  || (it.type === 'widget' && it.widget === 'camera') || isGame(it);

function startResize(handle, p) {
  const sel = selectedItems();
  drag = {
    kind: 'resize',
    handle,
    box: selectionBox(),
    lock: sel.some(keepsAspect),
    reflow: sel.length === 1 && sel[0].type === 'text' && !!sel[0].box,   // a text box changes width and re-wraps
    origs: sel.map((it) => ({ it, box: screenBox(it), w: it.w, h: it.h, fontSize: it.fontSize, size: it.size })),
    moved: false,
    p,
  };
}

function applyResize(p, shift) {
  const b0 = drag.box;
  const MIN = 6;
  let x1 = b0.x, y1 = b0.y, x2 = b0.x + b0.w, y2 = b0.y + b0.h;
  const h = drag.handle;
  if (h.includes('w')) x1 = Math.min(p.x, x2 - MIN); else x2 = Math.max(p.x, x1 + MIN);
  if (h.includes('n')) y1 = Math.min(p.y, y2 - MIN); else y2 = Math.max(p.y, y1 + MIN);
  if (drag.reflow && !shift) {
    const o = drag.origs[0], it = o.it;
    const scale = it.pinned ? 1 : state.view.z;
    const left = Math.min(x1, x2 - 24);
    it.x = it.pinned ? left : state.view.x + left / scale;
    it.w = (x2 - left) / scale;
    it.fontSize = o.fontSize;
    fitText(it);
    requestRender();
    return;
  }
  if ((drag.reflow || drag.lock !== shift) && b0.w > 0 && b0.h > 0) {
    const k = Math.max((x2 - x1) / b0.w, (y2 - y1) / b0.h);
    const w = b0.w * k, hh = b0.h * k;
    if (h.includes('w')) x1 = x2 - w; else x2 = x1 + w;
    if (h.includes('n')) y1 = y2 - hh; else y2 = y1 + hh;
  }
  const kx = b0.w > 0 ? (x2 - x1) / b0.w : 1;
  const ky = b0.h > 0 ? (y2 - y1) / b0.h : 1;
  const z = state.view.z;
  for (const o of drag.origs) {
    const it = o.it;
    const sx = x1 + (o.box.x - b0.x) * kx, sy = y1 + (o.box.y - b0.y) * ky;
    const scale = it.pinned ? 1 : z;
    if (it.pinned) { it.x = sx; it.y = sy; }
    else { it.x = state.view.x + sx / z; it.y = state.view.y + sy / z; }
    it.w = (o.box.w * kx) / scale;
    it.h = (o.box.h * ky) / scale;
    if (o.size) it.size = o.size * Math.sqrt(kx * ky);
    if (it.type === 'text') {
      it.fontSize = o.fontSize * ky;
      fitText(it);
    }
  }
  requestRender();
}

// ---------- text editing ----------
function layoutEditor() {
  if (!edit) return;
  const it = edit.it;
  const b = screenBox(it);
  const k = (it.fontSize * (it.pinned ? 1 : state.view.z)) / 100;
  editor.style.font = fontCss(it, 100);
  editor.style.lineHeight = String(LINE_H);
  editor.style.color = it.color;
  editor.style.textAlign = it.align || 'left';
  editor.style.textDecoration = it.underline ? 'underline' : 'none';
  editor.style.left = b.x + 'px';
  editor.style.top = b.y + 'px';
  // a text box keeps its width and wraps; other text grows with what is typed
  editor.style.whiteSpace = it.box ? 'pre-wrap' : 'pre';
  editor.style.width = it.box ? it.w / (it.fontSize / 100) + 'px' : Math.ceil(it.w / (it.fontSize / 100)) + 30 + 'px';
  editor.style.height = Math.max(1, textLines(it).length) * 100 * LINE_H + 'px';
  editor.style.transform = `scale(${k})`;
}

// Edit a text item. Without one, a new item starts at p; with `box` (screen px) it is a
// text box of that width, which wraps what is typed.
export function startTextEdit(it, p, box) {
  if (edit) finishTextEdit();
  if (!it) {
    const z = state.view.z;
    const s = state.style;
    const fontSize = s.fontSize / z;
    it = { id: uid(), type: 'text', x: 0, y: 0, w: 0, h: 0, text: '', font: s.font, fontSize, color: s.color, bold: s.bold, align: s.align };
    if (s.italic) it.italic = true;
    if (s.underline) it.underline = true;
    if (box) {
      const w = screenToWorld(box.x, box.y);
      Object.assign(it, { x: w.x, y: w.y, w: box.w / z, box: true });
    } else {
      const w = screenToWorld(p.x, p.y);
      Object.assign(it, { x: w.x, y: w.y - (fontSize * LINE_H) / 2 });
    }
    fitText(it);
    state.items.push(it);
  }
  edit = { it };
  state.editingId = it.id;
  setSelection([]);
  editor.hidden = false;
  editor.value = it.text;
  layoutEditor();
  editor.focus();
  editor.setSelectionRange(editor.value.length, editor.value.length);
  emit('editing');
  requestRender();
}

export function finishTextEdit() {
  if (!edit) return;
  const it = edit.it;
  edit = null;
  state.editingId = null;
  editor.hidden = true;
  it.text = editor.value.replace(/\s+$/, '');
  const keep = it.text.trim().length > 0;
  if (keep) fitText(it);
  else state.items = state.items.filter((x) => x.id !== it.id);
  commit();
  if (state.tool === 'text') setTool('select');
  if (keep && state.tool === 'select') setSelection([it.id]);
  emit('editing');
  requestRender();
}

export const editingItem = () => (edit ? edit.it : null);
export function refreshEditor() {
  if (!edit) return;
  fitText(edit.it);
  layoutEditor();
}

// ---------- tools ----------
function downSelect(e, p) {
  const handle = handleAt(p.x, p.y);
  if (handle) return startResize(handle, p);
  const it = hitTest(p.x, p.y);
  if (it && !e.shiftKey && startGamePress(it, p)) return;
  if (it) {
    if (e.shiftKey) {
      const next = new Set(state.sel);
      if (next.has(it.id)) next.delete(it.id); else next.add(it.id);
      setSelection(next);
      return;
    }
    if (!state.sel.has(it.id)) setSelection([it.id]);
    drag = {
      kind: 'move', p, item: it, moved: false,
      origs: selectedItems().filter((i) => !i.locked).map((i) => ({ it: i, x: i.x, y: i.y })),
    };
  } else {
    if (!e.shiftKey) setSelection([]);
    drag = { kind: 'marquee', p, base: e.shiftKey ? [...state.sel] : [] };
  }
}

// A press on a game's button or drawing area belongs to the game, not to moving the widget.
function startGamePress(it, p) {
  const zone = isGame(it) ? gameZoneAt(it, p.x, p.y) : null;
  if (zone === 'draw') {
    drag = { kind: 'game', item: it };
    gameDrag(it, 'start', p.x, p.y);
    return true;
  }
  if (zone === 'button') {
    drag = { kind: 'gameclick', item: it };
    return true;
  }
  return false;
}

function strokeStyle() {
  const s = state.style, z = state.view.z;
  const hl = state.tool === 'highlighter';
  return { color: hl ? s.hlColor : s.color, size: (hl ? s.hlSize : s.size) / z, hl };
}

function finishStroke() {
  const pts = drag.pts;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    x1 = Math.min(x1, pts[i]); x2 = Math.max(x2, pts[i]);
    y1 = Math.min(y1, pts[i + 1]); y2 = Math.max(y2, pts[i + 1]);
  }
  // keep roughly a tenth of a screen pixel of precision at the zoom it was drawn at
  const q = Math.pow(10, Math.max(0, Math.ceil(Math.log10(state.view.z)) + 1));
  const local = new Array(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    local[i] = Math.round((pts[i] - x1) * q) / q;
    local[i + 1] = Math.round((pts[i + 1] - y1) * q) / q;
  }
  const st = live.stroke;
  const it = { id: uid(), type: 'stroke', x: x1, y: y1, w: x2 - x1, h: y2 - y1, ow: x2 - x1, oh: y2 - y1, pts: local, color: st.color, size: st.size };
  if (st.hl) it.hl = true;
  state.items.push(it);
  live.stroke = null;
  commit();
}

function shapeFrom(x0, y0, x1, y1, shift) {
  const kind = state.shape;
  const line = kind === 'line' || kind === 'arrow';
  let dx = x1 - x0, dy = y1 - y0;
  if (shift) {
    if (line) {
      const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      const len = Math.hypot(dx, dy);
      dx = Math.cos(ang) * len;
      dy = Math.sin(ang) * len;
      if (Math.abs(dx) < 1e-9) dx = 0;
      if (Math.abs(dy) < 1e-9) dy = 0;
    } else {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * side;
      dy = Math.sign(dy || 1) * side;
    }
  }
  const s = state.style;
  const it = {
    type: 'shape', shape: kind,
    x: Math.min(x0, x0 + dx), y: Math.min(y0, y0 + dy), w: Math.abs(dx), h: Math.abs(dy),
    color: s.color, size: s.size / state.view.z,
  };
  if (line) {
    it.a = [dx >= 0 ? 0 : 1, dy >= 0 ? 0 : 1];
    it.b = [1 - it.a[0], 1 - it.a[1]];
  } else if (s.fill) {
    it.fill = true;
  }
  if (s.opacity < 1) it.opacity = s.opacity;
  return it;
}

// ---------- paint bucket ----------
let lastFillHint = 0;

// Fill what is under the pointer with the current colour: the inside of a shape or of a
// freehand loop. On a line, an arrow, text or spray it changes the colour instead.
function fillAt(p) {
  const z = state.view.z;
  const w = screenToWorld(p.x, p.y);
  let target = null;
  find: for (const pinnedPass of [true, false]) {
    for (let i = state.items.length - 1; i >= 0; i--) {
      const it = state.items[i];
      if (!!it.pinned !== pinnedPass) continue;
      if (it.pinned ? insideItem(it, p.x, p.y, 4) : insideItem(it, w.x, w.y, 4 / z)) { target = it; break find; }
    }
  }
  const color = state.style.color;
  if (!target || target.locked || !['stroke', 'shape', 'text', 'spray'].includes(target.type)) {
    if (performance.now() - lastFillHint > 6000) {
      lastFillHint = performance.now();
      emit('toast', { msg: 'Click inside a shape or a closed drawing to fill it', timeout: 2600 });
    }
    return;
  }
  const area = target.type === 'shape' ? !isLine(target)
    : target.type === 'stroke' && (target.pinned ? inPath(target, p.x, p.y) : inPath(target, w.x, w.y));
  if (area && !target.apple) target.fill = color; else target.color = color;   // a ready-coloured apple just changes colour
  commit();
  requestRender();
}

// ---------- spray can ----------
const SPRAY_MAX = 6000;   // dots in one item; a longer spray carries on in a new one

function startSpray() {
  drag = { kind: 'spray', pts: [] };
  live.spray = { path: new Path2D(), color: state.style.color, size: state.style.sprayDot / state.view.z };
  sprayDots(drag);
}

// Runs every frame while the button is down, so holding still keeps building up paint.
function sprayDots(d) {
  if (drag !== d) return;   // that spray has ended
  const s = state.style;
  const reach = s.spraySize / 2 / state.view.z;
  const c = screenToWorld(lastPointer.x, lastPointer.y);
  const r = live.spray.size / 2;
  const count = Math.max(2, Math.round((s.spraySize * s.sprayDensity) / 100));
  const spread = s.spraySoft ? 1.1 : 0.5;   // 0.5 covers the circle evenly; more gathers the paint in the middle
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const dist = reach * Math.pow(Math.random(), spread);
    const x = c.x + Math.cos(a) * dist, y = c.y + Math.sin(a) * dist;
    d.pts.push(x, y);
    live.spray.path.moveTo(x + r, y);
    live.spray.path.arc(x, y, r, 0, Math.PI * 2);
  }
  requestRender();
  if (d.pts.length >= SPRAY_MAX * 2) { finishSpray(d); startSpray(); return; }
  requestAnimationFrame(() => sprayDots(d));
}

function finishSpray(d) {
  const pts = d.pts;
  const spray = live.spray;
  live.spray = null;
  if (!spray || !pts.length) return;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    x1 = Math.min(x1, pts[i]); x2 = Math.max(x2, pts[i]);
    y1 = Math.min(y1, pts[i + 1]); y2 = Math.max(y2, pts[i + 1]);
  }
  const q = Math.pow(10, Math.max(0, Math.ceil(Math.log10(state.view.z)) + 1));
  const local = new Array(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    local[i] = Math.round((pts[i] - x1) * q) / q;
    local[i + 1] = Math.round((pts[i + 1] - y1) * q) / q;
  }
  state.items.push({ id: uid(), type: 'spray', x: x1, y: y1, w: x2 - x1, h: y2 - y1, ow: x2 - x1, oh: y2 - y1, pts: local, color: spray.color, size: spray.size });
  commit();
}

// Tools whose size is set by holding Alt and dragging up or down: [style key, smallest, largest].
const SIZED = { pen: ['size', 1, 40], highlighter: ['hlSize', 1, 60], spray: ['spraySize', 10, 200], shape: ['size', 1, 40] };   // for a shape it is the line thickness

function eraseAt(p) {
  const z = state.view.z;
  const w = screenToWorld(p.x, p.y);
  const R = 9;
  const before = state.items.length;
  state.items = state.items.filter((it) => {
    if (it.locked || (it.type !== 'stroke' && it.type !== 'shape' && it.type !== 'text' && it.type !== 'spray')) return true;
    return !(it.pinned ? hitItem(it, p.x, p.y, R) : hitItem(it, w.x, w.y, R / z));
  });
  if (state.items.length !== before) { drag.erased = true; requestRender(); }
}

// The trail is a row of fixed points at least a few pixels apart (closer ones make the beam lumpy)
// plus a last point, the tip, that follows the pointer until it has moved far enough to be fixed.
const LASER_STEP = 6;   // screen px

function addLaserPoint(p, start = false) {
  const w = screenToWorld(p.x, p.y);
  const t = performance.now();
  const pts = live.laser;
  const last = pts[pts.length - 1];
  if (!start && last && last.tip) {
    const prev = pts[pts.length - 2];
    last.x = w.x;
    last.y = w.y;
    last.t = t;
    if (!prev || Math.hypot(w.x - prev.x, w.y - prev.y) * state.view.z >= LASER_STEP) last.tip = false;
    return;
  }
  pts.push({ x: w.x, y: w.y, t, start, tip: !start });
}

function setCursor(c) { stage.style.cursor = c; }

function idleCursor(p) {
  if (live.spaceDown) return setCursor('grab');
  switch (state.tool) {
    case 'hand': {
      const it = p && hitTest(p.x, p.y);
      const zone = it && isGame(it) ? gameZoneAt(it, p.x, p.y) : null;
      if (zone) return setCursor(zone === 'draw' ? 'crosshair' : 'pointer');
      return setCursor(it && isPlayable(it) ? 'pointer' : 'grab');
    }
    case 'pen': case 'highlighter': case 'bucket': case 'spray': case 'shape': return setCursor('crosshair');
    case 'text': return setCursor('text');
    case 'eraser': case 'laser': return setCursor('none');
    default: {
      if (!p) return setCursor('default');
      const h = handleAt(p.x, p.y);
      if (h) return setCursor(h === 'nw' || h === 'se' ? 'nwse-resize' : 'nesw-resize');
      const it = hitTest(p.x, p.y);
      if (!it) return setCursor('default');
      const zone = isGame(it) ? gameZoneAt(it, p.x, p.y) : null;
      if (zone) return setCursor(zone === 'draw' ? 'crosshair' : 'pointer');
      return setCursor(it.locked ? (isPlayable(it) ? 'pointer' : 'default') : 'move');
    }
  }
}

function onDown(e) {
  resumeAudio();
  emit('dismiss');
  const p = pos(e);
  lastPointer = p;
  if (edit) { finishTextEdit(); return; }
  try { stage.setPointerCapture(e.pointerId); } catch {}

  if (e.button === 0 && state.tool === 'hand' && !live.spaceDown && startGamePress(hitTest(p.x, p.y), p)) return;
  if (e.button === 1 || (e.button === 0 && (live.spaceDown || state.tool === 'hand'))) {
    e.preventDefault();
    drag = { kind: 'pan', p, last: p, moved: false, item: e.button === 0 && !live.spaceDown ? hitTest(p.x, p.y) : null };
    setCursor('grabbing');
    return;
  }
  if (e.button !== 0) return;

  const sized = SIZED[state.tool];
  if (e.altKey && sized) {
    e.preventDefault();
    const [key, min, max] = sized;
    drag = { kind: 'size', p, key, min, max, start: state.style[key], travel: 0, lastY: p.y };
    // hold the pointer where it is while the size changes: it comes back at the same spot on release
    try { const lock = stage.requestPointerLock(); if (lock && lock.catch) lock.catch(() => {}); } catch {}
    live.sizeRing = { x: p.x, y: p.y, r: state.style[key] / 2 };
    requestRender();
    return;
  }

  const w = screenToWorld(p.x, p.y);
  switch (state.tool) {
    case 'select': downSelect(e, p); break;
    case 'bucket': fillAt(p); break;
    case 'spray': startSpray(); break;
    case 'pen':
    case 'highlighter':
      drag = { kind: 'draw', pts: [w.x, w.y] };
      live.stroke = { pts: drag.pts, ...strokeStyle() };
      break;
    case 'eraser':
      drag = { kind: 'erase', erased: false };
      eraseAt(p);
      break;
    case 'shape':
      drag = { kind: 'shape', x0: w.x, y0: w.y };
      break;
    case 'text':
      drag = { kind: 'text', p };
      break;
    case 'laser':
      drag = { kind: 'laser' };
      addLaserPoint(p, true);
      break;
  }
  requestRender();
}

function onMove(e) {
  const p = pos(e);
  lastPointer = p;
  pointerIn = true;
  if (state.tool === 'eraser') { live.eraser = p; requestRender(); }
  if (state.tool === 'laser') { live.laserPos = p; requestRender(); }

  if (!drag) {
    if (state.tool === 'select' || state.tool === 'hand') {
      const it = hitTest(p.x, p.y);
      const id = it ? it.id : null;
      if (id !== live.hoverId) { live.hoverId = id; emit('hover'); }
    }
    idleCursor(p);
    return;
  }

  const z = state.view.z;
  switch (drag.kind) {
    case 'pan':
      panBy(p.x - drag.last.x, p.y - drag.last.y);
      drag.last = p;
      if (Math.hypot(p.x - drag.p.x, p.y - drag.p.y) > 3) drag.moved = true;
      break;
    case 'move': {
      const dx = p.x - drag.p.x, dy = p.y - drag.p.y;
      if (!drag.moved && Math.hypot(dx, dy) < 3) break;
      drag.moved = true;
      for (const o of drag.origs) {
        o.it.x = o.x + (o.it.pinned ? dx : dx / z);
        o.it.y = o.y + (o.it.pinned ? dy : dy / z);
      }
      requestRender();
      break;
    }
    case 'resize':
      drag.moved = true;
      applyResize(p, e.shiftKey);
      break;
    case 'marquee': {
      const m = { x: Math.min(p.x, drag.p.x), y: Math.min(p.y, drag.p.y), w: Math.abs(p.x - drag.p.x), h: Math.abs(p.y - drag.p.y) };
      live.marquee = m;
      const hits = state.items.filter((it) => !it.locked && intersects(screenBox(it), m)).map((it) => it.id);
      setSelection([...drag.base, ...hits]);
      break;
    }
    case 'draw': {
      const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      const pts = drag.pts;
      for (const ev of events.length ? events : [e]) {
        const q = pos(ev);
        const w = screenToWorld(q.x, q.y);
        const n = pts.length;
        if (Math.hypot(w.x - pts[n - 2], w.y - pts[n - 1]) * z >= 0.7) pts.push(w.x, w.y);
      }
      requestRender();
      break;
    }
    case 'erase':
      eraseAt(p);
      break;
    case 'shape': {
      const w = screenToWorld(p.x, p.y);
      live.shape = shapeFrom(drag.x0, drag.y0, w.x, w.y, e.shiftKey);
      requestRender();
      break;
    }
    case 'laser':
      addLaserPoint(p);
      break;
    case 'text': {
      const m = { x: Math.min(p.x, drag.p.x), y: Math.min(p.y, drag.p.y), w: Math.abs(p.x - drag.p.x), h: Math.abs(p.y - drag.p.y) };
      live.textBox = m.w > 6 || m.h > 6 ? m : null;
      requestRender();
      break;
    }
    case 'game':
      gameDrag(drag.item, 'move', p.x, p.y);
      break;
    case 'size': {
      // up is bigger; the whole range takes about a hand's width of travel
      // with the pointer held in place the mouse reports how far it moved; otherwise follow its position
      drag.travel += document.pointerLockElement === stage ? -e.movementY : drag.lastY - p.y;
      drag.lastY = p.y;
      const v = Math.round(Math.max(drag.min, Math.min(drag.max, drag.start + (drag.travel * (drag.max - drag.min)) / 260)));
      if (v !== state.style[drag.key]) { state.style[drag.key] = v; emit('style'); }
      live.sizeRing = { x: drag.p.x, y: drag.p.y, r: v / 2 };
      requestRender();
      break;
    }
  }
}

function onUp(e) {
  if (!drag) return;
  const d = drag;
  drag = null;
  const p = pos(e);
  switch (d.kind) {
    case 'pan':
      if (!d.moved && d.item && isPlayable(d.item)) togglePlay(d.item);
      break;
    case 'move':
      if (d.moved) commit();
      else if (d.item.locked && isPlayable(d.item)) togglePlay(d.item);
      break;
    case 'resize':
      if (d.moved) commit();
      break;
    case 'marquee':
      live.marquee = null;
      break;
    case 'draw':
      drag = d;
      finishStroke();
      drag = null;
      break;
    case 'erase':
      if (d.erased) commit();
      break;
    case 'shape': {
      const s = live.shape;
      live.shape = null;
      const z = state.view.z;
      if (s && (s.w * z > 3 || s.h * z > 3)) {
        state.items.push({ id: uid(), ...s });
        commit();
      }
      break;
    }
    case 'text': {
      // dragging out a box makes a text box of that width; a plain click types from that point
      const box = live.textBox;
      live.textBox = null;
      if (box && box.w >= 24) startTextEdit(null, d.p, box);
      else startTextEdit(hitTest(p.x, p.y, (it) => it.type === 'text' && !it.locked), d.p);
      break;
    }
    case 'spray':
      finishSpray(d);
      break;
    case 'size':
      live.sizeRing = null;
      if (document.pointerLockElement === stage) document.exitPointerLock();
      break;
    case 'game':
      gameDrag(d.item, 'end', p.x, p.y);
      break;
    case 'gameclick':
      gameClick(d.item, p.x, p.y);
      break;
  }
  idleCursor(p);
  requestRender();
}

export function initTools() {
  stage = $('#stage');
  editor = $('#text-editor');

  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointercancel', onUp);
  stage.addEventListener('pointerleave', () => {
    pointerIn = false;
    if (drag) return;
    live.eraser = null;
    live.laserPos = null;
    if (live.hoverId) { live.hoverId = null; emit('hover'); }
    requestRender();
  });
  // stop the middle button's auto-scroll so it can pan the board
  stage.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });

  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = pos(e);
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    zoomAt(p.x, p.y, state.view.z * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0016)));
  }, { passive: false });

  stage.addEventListener('dblclick', (e) => {
    if (state.tool !== 'select' || e.target === editor) return;
    const p = pos(e);
    const it = hitTest(p.x, p.y);
    if (!it) return;
    if (it.type === 'text' && !it.locked) startTextEdit(it);
    else if (isPlayable(it) && !it.locked) togglePlay(it);
  });

  stage.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (e.target === editor) return;
    const p = pos(e);
    const snake = snakeAt(p.x, p.y);
    if (snake) return removeSnake(snake);   // right-click sends a snake away
    const it = hitTest(p.x, p.y);
    if (it) {
      if (state.tool !== 'select') setTool('select');
      if (!state.sel.has(it.id)) setSelection([it.id]);
    } else {
      setSelection([]);
    }
    emit('contextmenu', { x: e.clientX, y: e.clientY, sx: p.x, sy: p.y, item: it });
  });

  // text editor
  editor.addEventListener('pointerdown', (e) => e.stopPropagation());
  editor.addEventListener('input', () => {
    if (!edit) return;
    edit.it.text = editor.value;
    fitText(edit.it);
    layoutEditor();
  });
  editor.addEventListener('keydown', (e) => {
    // typing stays in the editor, except the app's hotkeys that type nothing (F2, F6, F12…)
    if (!(worksWhileTyping(e) && hotkeyAction(comboOf(e)))) e.stopPropagation();
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); finishTextEdit(); }
  });
  // Leaving the editor commits the text, unless focus went to the property bar (font, size…).
  editor.addEventListener('blur', () => setTimeout(() => {
    const active = document.activeElement;
    if (edit && active !== editor && !(active && active.closest && active.closest('#propbar'))) finishTextEdit();
  }, 0));
  on('view', layoutEditor);

  // drag and drop from the file manager
  const hint = $('#drop-hint');
  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; hint.hidden = false; } });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) hint.hidden = true; });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    hint.hidden = true;
    const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean);
    const project = paths.find((f) => /\.(chalk|blackboard)$/i.test(f));
    if (project) return emit('open-project', project);
    const p = pos(e);
    addMediaFiles(paths, p.x, p.y);
  });

  on('tool', () => {
    live.eraser = null;
    live.laserPos = null;
    live.textBox = null;
    live.sizeRing = null;
    if (edit && state.tool !== 'text') finishTextEdit();
    idleCursor(null);
  });
  idleCursor(null);
}

export function setSpace(down) {
  if (live.spaceDown === down) return;
  live.spaceDown = down;
  if (!drag) idleCursor(lastPointer);
}
