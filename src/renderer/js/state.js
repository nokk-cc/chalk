// Shared application state, a tiny event bus, and view (pan/zoom) helpers.

export const api = window.chalk;

export const MIN_ZOOM = 0.01;
export const MAX_ZOOM = 128;

const SETTINGS_KEY = 'chalk.settings';
const defaultSettings = {
  grid: 'move',            // 'move' | 'always' | 'off'
  minimap: 'move',         // 'move' | 'always' | 'off'
  micId: '',
  camId: '',
  micMuted: false,
  noiseSuppression: false,
  echoCancellation: false,
  recRes: '1080',          // '720' | '1080' | '1440' | '2160' | 'window'
  recFps: 30,
  recFormat: 'mp4',        // 'mp4' | 'webm'
  hotkeys: { mute: 'F2', record: 'F6', screenshot: 'F12' },   // changed in Settings, Hotkeys tab ('' = none)
  hotkeysV: 2,             // which set of default hotkeys these settings started from
};

function loadSettings() {
  try {
    const s = { ...defaultSettings, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
    if (!['move', 'always', 'off'].includes(s.minimap)) s.minimap = 'move';
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    s.hotkeys = { ...defaultSettings.hotkeys, ...(s.hotkeys || {}) };
    if (!stored.hotkeysV) {
      // settings from before the defaults changed: move the old default keys to the new ones, keep any the user chose
      if (s.hotkeys.mute === 'Ctrl+Shift+M') s.hotkeys.mute = defaultSettings.hotkeys.mute;
      if (s.hotkeys.record === 'Ctrl+Shift+R') s.hotkeys.record = defaultSettings.hotkeys.record;
    }
    s.hotkeysV = defaultSettings.hotkeysV;
    return s;
  } catch { return { ...defaultSettings, hotkeys: { ...defaultSettings.hotkeys } }; }
}

export const state = {
  items: [],                       // z-ordered, plain serialisable objects
  view: { x: 0, y: 0, z: 1 },      // world position of the viewport's top-left corner, and zoom
  vw: 0, vh: 0, dpr: 1,            // viewport size in CSS px
  sel: new Set(),
  tool: 'select',
  shape: 'rect',
  style: {
    color: '#e7e9ea',
    hlColor: '#e6c14a',
    size: 4,
    hlSize: 18,
    fill: false,
    font: 'Open Sans',
    fontSize: 32,
    bold: false,
    align: 'left',
    laserColor: '#ff4d3a',
    spraySize: 48,                 // width of the spray can's cone, screen px
    sprayDensity: 42,              // how much paint comes out (5-100)
    sprayDot: 2,                   // size of one speck, screen px (1-8)
    spraySoft: true,               // thicker in the middle, thinning out towards the edge; false = even all over
    opacity: 1,                    // of new shapes
    italic: false,
    underline: false,
  },
  drawTool: 'pen',                 // which of DRAW_TOOLS the sidebar's draw button currently holds
  settings: loadSettings(),
  project: { path: null, name: 'Untitled', dirty: false },
  editingId: null,                 // text item currently being edited in the DOM
};

export function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  emit('settings');
}

// ---------- events ----------
const listeners = new Map();
export function on(evt, fn) {
  if (!listeners.has(evt)) listeners.set(evt, []);
  listeners.get(evt).push(fn);
}
export function emit(evt, data) {
  const list = listeners.get(evt);
  if (list) for (const fn of list) fn(data);
}

// ---------- render scheduling ----------
let renderFlag = true;
export function requestRender() { renderFlag = true; }
export function consumeRender() { const f = renderFlag; renderFlag = false; return f; }

// ---------- helpers ----------
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const $ = (sel, root = document) => root.querySelector(sel);

export function screenToWorld(sx, sy) {
  const v = state.view;
  return { x: v.x + sx / v.z, y: v.y + sy / v.z };
}
export function worldToScreen(wx, wy) {
  const v = state.view;
  return { x: (wx - v.x) * v.z, y: (wy - v.y) * v.z };
}

export function setView(x, y, z) {
  const v = state.view;
  v.z = clamp(z, MIN_ZOOM, MAX_ZOOM);
  v.x = x;
  v.y = y;
  emit('view');
  requestRender();
}
export function panBy(dxScreen, dyScreen) {
  const v = state.view;
  setView(v.x - dxScreen / v.z, v.y - dyScreen / v.z, v.z);
}
export function zoomAt(sx, sy, newZoom) {
  const z = clamp(newZoom, MIN_ZOOM, MAX_ZOOM);
  const w = screenToWorld(sx, sy);
  setView(w.x - sx / z, w.y - sy / z, z);
}

export function itemById(id) {
  return state.items.find((it) => it.id === id) || null;
}
export function selectedItems() {
  return state.items.filter((it) => state.sel.has(it.id));
}
export function setSelection(ids) {
  state.sel = new Set(ids);
  emit('selection');
  requestRender();
}
// The drawing tools that share one sidebar button.
export const DRAW_TOOLS = ['pen', 'highlighter', 'bucket', 'spray'];

export function setTool(tool, shape) {
  state.tool = tool;
  if (DRAW_TOOLS.includes(tool)) state.drawTool = tool;
  if (shape) state.shape = shape;
  if (tool !== 'select') state.sel = new Set();
  emit('tool');
  emit('selection');
  requestRender();
}

export function markDirty(value = true) {
  if (state.project.dirty === value) return;
  state.project.dirty = value;
  api.setDirty(value);
  emit('project');
}
