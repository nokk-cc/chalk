// Interface wiring. Only the sidebar is always on screen: the options panel opens beside it,
// and everything else (menus, settings, media controls, preview, zoom readout) shows on demand.
import { state, $, api, on, setTool, selectedItems, itemById, requestRender, saveSettings, DRAW_TOOLS } from './state.js';
import { isMedia, isPlayable, isLine, screenBox, fitText } from './items.js';
import { commit, undo, redo, canUndo, canRedo } from './history.js';
import { icon } from './icons.js';
import { FONTS, fontInfo } from './fonts.js';
import { INK, LASER } from './theme.js';
import { HOTKEYS, hotkeyOf, setHotkey, comboOf } from './hotkeys.js';
import { addMediaFiles, togglePlay, mediaEl, kindOf } from './media.js';
import { addWidget, WIDGETS } from './widgets.js';
import { addSnake } from './snake.js';
import { listDevices, restartMic, applyMute, mic } from './audio.js';
import { rec, toggleRecording, pickMime } from './recorder.js';
import { live, editingItem, refreshEditor, pointerPos } from './tools.js';
import { boardCanvas, renderNow } from './render.js';
import * as actions from './actions.js';
import * as project from './project.js';

const SHAPES = [
  { id: 'rect', label: 'Rectangle · R', icon: 'square' },
  { id: 'ellipse', label: 'Ellipse · O', icon: 'circle' },
  { id: 'tri', label: 'Triangle', icon: 'triangle' },
  { id: 'line', label: 'Line · L', icon: 'minus' },
  { id: 'arrow', label: 'Arrow · A', icon: 'move-up-right' },
];
// The drawing tools that share one sidebar button; its panel lists them.
const DRAW = [
  { id: 'pen', label: 'Pen · P', icon: 'pen' },
  { id: 'highlighter', label: 'Highlighter · M', icon: 'highlighter' },
  { id: 'bucket', label: 'Paint bucket · G', icon: 'paint-bucket' },
  { id: 'spray', label: 'Spray can · S', icon: 'spray-can' },
];
const TOOLS_WITH_OPTIONS = new Set([...DRAW_TOOLS, 'shape', 'text', 'laser']);
const INKED = new Set(['stroke', 'shape', 'text', 'spray']);   // items that have a colour

let devices = { mics: [], cams: [] };
let toolPanelOpen = false;   // the options panel was asked for from the sidebar
let pointerDown = false;     // a press on the board is in progress
let openPopup = '';          // 'menu:<owner>' | 'settings' | ''

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(Boolean));
  return el;
}

// The filled part of a slider's track follows its value.
function fillRange(input) {
  const min = Number(input.min) || 0, max = Number(input.max) || 100;
  input.style.setProperty('--p', ((Number(input.value) - min) / (max - min || 1)) * 100 + '%');
}

// ---------- toasts ----------
export function toast(msg, { error = false, action = null, timeout = 4200 } = {}) {
  const el = h('div', { class: 'toast' + (error ? ' error' : ''), role: 'status' }, h('span', {}, msg));
  if (action) el.append(h('button', { onclick: () => { action.fn(); el.remove(); } }, action.label));
  $('#toasts').append(el);
  setTimeout(() => el.remove(), error ? Math.max(timeout, 7000) : timeout);
}

// ---------- popups ----------
function placeAt(el, x, y) {
  el.hidden = false;
  el.style.left = '0px';
  el.style.top = '0px';
  const r = el.getBoundingClientRect();
  el.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
  el.style.top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
}

const besideSidebar = () => $('#sidebar').getBoundingClientRect().right + 10;

function hidePopups() {
  $('#menu').hidden = true;
  $('#settings').hidden = true;
  capturing = null;
  openPopup = '';
}

function showMenu(entries, x, y, owner = '') {
  const menu = $('#menu');
  menu.replaceChildren();
  for (const e of entries) {
    if (!e) continue;
    if (e.sep) { menu.append(h('div', { class: 'sep' })); continue; }
    if (e.heading) { menu.append(h('div', { class: 'heading' }, e.heading)); continue; }
    const ticked = e.checked !== undefined;
    const glyph = ticked ? (e.checked ? icon('check') : '') : (e.icon ? icon(e.icon) : '');
    menu.append(h('button', {
      class: e.danger ? 'danger' : '',
      disabled: !!e.disabled,
      onclick: () => { hidePopups(); e.action(); },
    }, h('span', { class: 'ico' + (ticked ? ' on' : ''), html: glyph }), h('span', {}, e.label), e.kbd ? h('span', { class: 'kbd' }, e.kbd) : null));
  }
  $('#settings').hidden = true;
  placeAt(menu, x, y);
  openPopup = 'menu:' + owner;
}

// A sidebar button that opens a menu beside the sidebar; pressing it again closes the menu.
function sidebarMenu(button, entries) {
  button.addEventListener('click', () => {
    if (openPopup === 'menu:' + button.id) return hidePopups();
    showMenu(entries(), besideSidebar(), button.getBoundingClientRect().top, button.id);
  });
}

// ---------- option controls ----------
const scaleOf = (it) => (it.pinned ? 1 : state.view.z);

function colorGroup(current, palette, onPick) {
  const group = h('div', { class: 'group' });
  for (const c of palette) {
    group.append(h('button', {
      class: 'swatch' + (c.toLowerCase() === String(current).toLowerCase() ? ' active' : ''),
      style: `background:${c}`,
      'aria-label': 'Colour ' + c,
      onclick: () => onPick(c, true),
    }));
  }
  const input = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(current) ? current : '#e7e9ea', 'aria-label': 'Any colour' });
  input.addEventListener('input', () => onPick(input.value, false));
  input.addEventListener('change', () => onPick(input.value, true));
  const custom = !palette.some((c) => c.toLowerCase() === String(current).toLowerCase());
  group.append(h('label', { class: 'swatch custom' + (custom ? ' active' : ''), title: 'Any colour' }, input));
  return group;
}

function slider(label, value, min, max, onInput, onChange) {
  const input = h('input', { type: 'range', min, max, step: 1, value: Math.max(min, Math.min(max, value)), 'aria-label': label });
  fillRange(input);
  input.addEventListener('input', () => { fillRange(input); onInput(Number(input.value)); });
  input.addEventListener('change', () => onChange && onChange());
  return h('div', { class: 'slider' }, h('span', { class: 'label' }, label), input);
}

function toggle(iconName, label, active, onClick, disabled = false) {
  return h('button', { class: 'icon-btn small' + (active ? ' active' : ''), html: icon(iconName), 'aria-label': label, title: label, disabled, onclick: onClick });
}

function chip(label, active, onClick) {
  return h('button', { class: 'flat' + (active ? ' active' : ''), onclick: onClick }, label);
}

function select(label, options, value, onChange) {
  const el = h('select', { 'aria-label': label });
  for (const o of options) el.append(h('option', { value: o.value, style: o.style || '' }, o.label));
  el.value = value;
  el.addEventListener('change', () => onChange(el.value));
  return el;
}

// A number to type, or to drag up and down on for a quick change (no spinner arrows).
// onChange(value, final): final is false while the value is still moving.
function numberInput(label, value, min, max, onChange) {
  const el = h('input', { type: 'text', inputmode: 'numeric', class: 'num', value, 'aria-label': label, title: label + ': type a number, or drag up and down' });
  const fit = (v) => Math.max(min, Math.min(max, Math.round(v)));
  const backToText = () => { if (editingItem()) $('#text-editor').focus(); };
  let shown = fit(value);
  let loose = false;     // changed with the arrow keys, not yet settled
  let scrub = null;
  el.addEventListener('change', () => {
    const v = fit(Number(el.value.replace(',', '.')) || shown);
    el.value = v;
    if (v !== shown || loose) { shown = v; loose = false; onChange(v, true); }
  });
  el.addEventListener('blur', () => { if (loose) { loose = false; onChange(shown, true); } });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { el.blur(); backToText(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      shown = fit(shown + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1));
      el.value = shown;
      loose = true;
      onChange(shown, false);
    }
  });
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    scrub = { y: e.clientY, from: shown, moved: false };
    try { el.setPointerCapture(e.pointerId); } catch {}
  });
  el.addEventListener('pointermove', (e) => {
    if (!scrub) return;
    const dy = scrub.y - e.clientY;
    if (!scrub.moved && Math.abs(dy) < 4) return;
    if (!scrub.moved) { scrub.moved = true; el.blur(); }
    const v = fit(scrub.from + dy * Math.max(0.25, scrub.from / 80));   // bigger numbers move faster
    if (v !== shown) { shown = v; el.value = v; onChange(v, false); }
  });
  const release = () => {
    const moved = scrub && scrub.moved;
    scrub = null;
    if (moved) { onChange(shown, true); backToText(); }
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  return el;
}

const heading = (text) => h('span', { class: 'label' }, text);
const row = (...kids) => h('div', { class: 'group tight' }, ...kids);

const fontSelect = (value, onChange) => select('Font',
  FONTS.map((f) => ({ value: f.name, label: f.name, style: `font-family:"${f.name}"` })), value, onChange);

function micSelect() {
  const opts = [{ value: '', label: 'System default microphone' },
    ...devices.mics.map((d, i) => ({ value: d.deviceId, label: d.label || `Microphone ${i + 1}` }))];
  const known = opts.some((o) => o.value === state.settings.micId);
  return select('Microphone input', opts, known ? state.settings.micId : '', (v) => {
    state.settings.micId = v;
    saveSettings();
    restartMic();
  });
}

function camOptions() {
  return [{ value: '', label: 'Default camera' },
    ...devices.cams.map((d, i) => ({ value: d.deviceId, label: d.label || `Camera ${i + 1}` }))];
}

// Apply a change to items; `final` records an undo step and refreshes the panel.
function change(items, fn, final = true) {
  for (const it of items) fn(it);
  if (editingItem()) refreshEditor();
  requestRender();
  if (final) { if (!editingItem()) commit(); buildProps(); }
}

function drawControls(items, tool) {
  const s = state.style;
  const first = items[0];
  const out = [];
  if (!first && DRAW_TOOLS.includes(tool)) {
    const kinds = row(...DRAW.map((d) => toggle(d.icon, d.label, tool === d.id, () => setTool(d.id))));
    kinds.classList.add('plain');   // bare, larger icons: no boxes around them
    out.push(kinds);
  }
  if (!first && tool === 'shape') {
    out.push(row(...SHAPES.map((sh) => toggle(sh.icon, sh.label, state.shape === sh.id, () => setTool('shape', sh.id)))));
  }
  const hl = tool === 'highlighter' || (items.length > 0 && items.every((it) => it.hl));
  out.push(colorGroup(first ? first.color : (hl ? s.hlColor : s.color), INK, (c, final) => {
    if (hl) s.hlColor = c; else s.color = c;
    change(items, (it) => { it.color = c; }, final);
  }));
  if (tool === 'bucket') return out;
  if (first && items.every((it) => it.apple)) {
    // ready-coloured apples: their colour (above) and how see-through they are
    out.push(slider('Opacity', Math.round((first.opacity ?? 1) * 100), 5, 100, (v) => {
      change(items, (it) => { if (v >= 100) delete it.opacity; else it.opacity = v / 100; }, false);
    }, () => change(items, () => {}, true)));
    return out;
  }
  if (tool === 'spray') {
    out.push(slider('Size', s.spraySize, 10, 200, (v) => { s.spraySize = v; }));
    out.push(slider('Density', s.sprayDensity, 5, 100, (v) => { s.sprayDensity = v; }));
    out.push(slider('Specks', s.sprayDot, 1, 8, (v) => { s.sprayDot = v; }));
    out.push(row(
      chip('Soft edge', s.spraySoft, () => { s.spraySoft = true; buildProps(); }),
      chip('Even', !s.spraySoft, () => { s.spraySoft = false; buildProps(); }),
    ));
    return out;
  }
  const size = first ? Math.round(first.size * scaleOf(first)) : (hl ? s.hlSize : s.size);
  out.push(slider('Size', size, 1, hl ? 60 : 40, (v) => {
    if (hl) s.hlSize = v; else s.size = v;
    change(items, (it) => { it.size = v / scaleOf(it); }, false);
  }, () => change(items, () => {}, true)));

  // fill: shapes with an inside, and freehand loops the paint bucket has filled
  const shapes = items.filter((it) => it.type === 'shape');
  const fillable = [...shapes.filter((it) => !isLine(it)), ...items.filter((it) => it.type === 'stroke' && it.fill)];
  if (fillable.length || (!first && tool === 'shape' && state.shape !== 'line' && state.shape !== 'arrow')) {
    const filled = first ? fillable.some((it) => it.fill) : s.fill;
    out.push(row(chip('Fill', filled, () => {
      if (!first) s.fill = !filled;
      change(fillable, (it) => { if (filled) delete it.fill; else if (it.type === 'shape') it.fill = true; });
    })));
  }
  // how see-through a shape is
  if ((!first && tool === 'shape') || (first && shapes.length === items.length)) {
    const cur = Math.round((first ? first.opacity ?? 1 : s.opacity) * 100);
    out.push(slider('Opacity', cur, 5, 100, (v) => {
      s.opacity = v / 100;
      change(shapes, (it) => { if (v >= 100) delete it.opacity; else it.opacity = v / 100; }, false);
    }, () => change(shapes, () => {}, true)));
  }
  return out;
}

function textControls(items) {
  const s = state.style;
  const first = items[0];
  const cur = first || { font: s.font, fontSize: s.fontSize, color: s.color, bold: s.bold, italic: s.italic, underline: s.underline, align: s.align };
  const px = first ? Math.round(first.fontSize * scaleOf(first)) : s.fontSize;
  const flag = (key, label, disabled = false) => toggle(key, label, !!cur[key], () => {
    s[key] = !cur[key];
    change(items, (it) => { if (cur[key]) delete it[key]; else it[key] = true; fitText(it); });
  }, disabled);
  const out = [];
  out.push(fontSelect(cur.font, (v) => {
    s.font = v;
    change(items, (it) => { it.font = v; if (!fontInfo(v)?.bold) delete it.bold; fitText(it); });
  }));
  out.push(row(
    numberInput('Font size', px, 6, 800, (v, final) => {
      s.fontSize = v;
      change(items, (it) => { it.fontSize = v / scaleOf(it); fitText(it); }, final);
    }),
    flag('bold', 'Bold', !fontInfo(cur.font)?.bold),
    flag('italic', 'Italic'),
    flag('underline', 'Underline'),
  ));
  out.push(row(...['left', 'center', 'right'].map((a) => toggle('align-' + a, 'Align ' + a, (cur.align || 'left') === a, () => {
    s.align = a;
    change(items, (it) => { it.align = a; });
  }))));
  out.push(colorGroup(cur.color, INK, (c, final) => {
    s.color = c;
    change(items, (it) => { it.color = c; }, final);
  }));
  return out;
}

function widgetControls(it) {
  if (WIDGETS[it.widget].game) return [];   // a game's controls are on the game itself: no panel
  const out = [heading(WIDGETS[it.widget].label)];
  if (it.widget === 'wave') {
    out.push(select('Style', [{ value: 'bars', label: 'Bars' }, { value: 'line', label: 'Line' }], it.style || 'bars',
      (v) => change([it], (x) => { x.style = v; })));
    out.push(micSelect());
    out.push(colorGroup(it.color, INK, (c, final) => change([it], (x) => { x.color = c; }, final)));
  } else if (it.widget === 'camera') {
    const opts = camOptions();
    out.push(select('Camera', opts, opts.some((o) => o.value === it.deviceId) ? it.deviceId : '', (v) => {
      state.settings.camId = v;
      saveSettings();
      change([it], (x) => { x.deviceId = v; });
    }));
    out.push(select('Shape', [{ value: 'rounded', label: 'Rounded' }, { value: 'circle', label: 'Circle' }, { value: 'square', label: 'Square' }],
      it.shape || 'rounded', (v) => change([it], (x) => {
        x.shape = v;
        if (v === 'circle') { const d = Math.min(x.w, x.h); x.x += (x.w - d) / 2; x.y += (x.h - d) / 2; x.w = x.h = d; }
      })));
    out.push(row(
      chip('Mirror', !!it.mirror, () => change([it], (x) => { x.mirror = !x.mirror; })),
      chip('Border', !!it.border, () => change([it], (x) => { x.border = !x.border; })),
    ));
  } else if (it.widget === 'subs') {
    out.push(fontSelect(it.font || 'Open Sans', (v) => change([it], (x) => { x.font = v; })));
    out.push(row(
      numberInput('Font size', it.fontSize || 34, 12, 160, (v, final) => change([it], (x) => {
        x.fontSize = v;
        const need = v * 1.28 * 2 + v * 0.56 + 12;      // always room for two lines
        const bottom = x.y + x.h;
        x.h = Math.max(need, 48);
        x.y = bottom - x.h;
      }, final)),
      chip('Background', !!it.bg, () => change([it], (x) => { x.bg = !x.bg; })),
    ));
    out.push(micSelect());
    out.push(colorGroup(it.color, INK, (c, final) => change([it], (x) => { x.color = c; }, final)));
  }
  return out;
}

// The options panel sits beside the sidebar, level with the tool it belongs to.
// It shows for a tool picked from the sidebar, for a selection, and while typing text;
// it gets out of the way as soon as you press on the board.
function buildProps() {
  const bar = $('#propbar');
  const sel = selectedItems();
  const editing = editingItem();
  let parts = [];
  let anchor = 'select';
  let visible = false;
  if (editing) {
    parts = textControls([editing]);
    anchor = 'text';
    visible = true;
  } else if (sel.length) {
    const drawn = sel.filter((it) => it.type === 'stroke' || it.type === 'shape');
    const texts = sel.filter((it) => it.type === 'text');
    if (sel.length === 1 && sel[0].type === 'widget') parts = widgetControls(sel[0]);
    else if (texts.length === sel.length) parts = textControls(texts);
    else if (drawn.length === sel.length) parts = drawControls(drawn, null);
    else if (sel.every((it) => INKED.has(it.type))) {
      parts = [colorGroup(sel[0].color, INK, (c, final) => change(sel, (it) => { it.color = c; }, final))];
    }
    visible = toolPanelOpen && !pointerDown;   // only when asked for: the select button, or Options in the right-click menu
  } else {
    const tool = state.tool;
    anchor = DRAW_TOOLS.includes(tool) ? 'draw' : tool;
    visible = toolPanelOpen;
    if (DRAW_TOOLS.includes(tool) || tool === 'shape') parts = drawControls([], tool);
    else if (tool === 'text') parts = textControls([]);
    else if (tool === 'laser') {
      parts = [heading('Laser'), colorGroup(state.style.laserColor, LASER, (c, final) => {
        state.style.laserColor = c;
        if (final) buildProps();
      })];
    }
  }
  bar.replaceChildren(...parts);
  if (!parts.length || !visible) { bar.hidden = true; return; }
  const btn = document.querySelector(`#sidebar [data-tool="${anchor}"]`);
  placeAt(bar, besideSidebar(), btn ? btn.getBoundingClientRect().top - 1 : 12);
}

// ---------- menus ----------
function boardMenu(d) {
  const sel = selectedItems();
  const it = d.item;
  if (!it) {
    return [
      { label: 'Paste', icon: 'clipboard-paste', kbd: 'Ctrl+V', action: () => pasteFromClipboard(d.sx, d.sy) },
      { label: 'Add media…', icon: 'plus', action: pickMedia },
      { sep: true },
      { heading: 'Widgets' },
      ...widgetEntries(),
      { sep: true },
      { label: 'Fit everything', icon: 'scan', kbd: 'Shift+1', action: actions.zoomToFit },
      { label: 'Zoom to 100%', icon: 'zoom-in', kbd: 'Ctrl+0', action: actions.resetZoom },
      { label: 'Select all', kbd: 'Ctrl+A', action: actions.selectAll },
    ];
  }
  const playable = sel.filter(isPlayable);
  const el = mediaEl(it);
  const allLocked = sel.every((x) => x.locked);
  const pinnable = sel.filter((x) => x.type !== 'widget');
  const allPinned = pinnable.length > 0 && pinnable.every((x) => x.pinned);
  const setAll = (fn) => { for (const x of playable) fn(x); commit(); requestRender(); };
  return [
    { label: 'Options', icon: 'settings', action: () => { toolPanelOpen = true; buildProps(); } },
    { sep: true },
    el && { label: el.paused || el.ended ? 'Play' : 'Pause', icon: el.paused || el.ended ? 'play' : 'pause', action: () => togglePlay(it) },
    el && { label: 'Loop', checked: !!it.loop, action: () => setAll((x) => { x.loop = !it.loop; }) },
    el && { label: 'Mute', checked: !!it.muted, action: () => setAll((x) => { x.muted = !it.muted; }) },
    el && { sep: true },
    { label: allLocked ? 'Unlock position' : 'Lock position', icon: allLocked ? 'lock-open' : 'lock', action: () => actions.setLocked(!allLocked) },
    pinnable.length > 0 && { label: allPinned ? 'Unpin from screen' : 'Pin to screen', icon: allPinned ? 'pin-off' : 'pin', action: () => actions.setPinned(!allPinned) },
    { sep: true },
    { label: 'Bring to front', icon: 'arrow-up-to-line', kbd: ']', action: () => actions.reorder(true) },
    { label: 'Send to back', icon: 'arrow-down-to-line', kbd: '[', action: () => actions.reorder(false) },
    { label: 'Duplicate', icon: 'copy', kbd: 'Ctrl+D', action: actions.duplicateSelection },
    isMedia(it) && { sep: true },
    isMedia(it) && { label: 'Show file in folder', icon: 'folder-search', action: () => api.reveal(it.src) },
    isMedia(it) && { label: 'Replace file…', icon: 'replace', action: () => project.relinkItem(it) },
    { sep: true },
    { label: 'Delete', icon: 'trash-2', kbd: 'Del', danger: true, action: () => actions.deleteSelection(true) },
  ];
}

const widgetEntries = () => {
  const entry = ([id, w]) => ({ label: w.label, icon: w.icon, action: () => addWidget(id) });
  const all = Object.entries(WIDGETS);
  return [
    ...all.filter(([, w]) => !w.game).map(entry),
    { heading: 'Games' },
    ...all.filter(([, w]) => w.game).map(entry),
    { label: 'Snake (eats the board)', icon: 'worm', action: addSnake },
    ...Object.entries(actions.APPLES).map(([id, a]) => ({ label: a.label, icon: 'apple', action: () => actions.addApple(id) })),
  ];
};

function mainMenu() {
  return [
    { label: 'New board', icon: 'file-plus', kbd: 'Ctrl+N', action: project.newProject },
    { label: 'Open…', icon: 'folder-open', kbd: 'Ctrl+O', action: () => project.openProject() },
    { sep: true },
    { label: 'Save', icon: 'save', kbd: 'Ctrl+S', action: () => project.saveProject() },
    { label: 'Save as…', icon: 'save-all', kbd: 'Ctrl+Shift+S', action: () => project.saveProject(true) },
    { label: 'Collect all and save', icon: 'package', action: project.collectAll },
    { sep: true },
    { label: 'Take a screenshot', icon: 'camera', kbd: hotkeyOf('screenshot'), action: () => import('./keys.js').then((k) => k.screenshot()) },
    { label: 'Export view as image…', icon: 'image-down', action: () => { renderNow(); project.exportPng(boardCanvas()); } },
    { label: 'Show project folder', icon: 'folder-search', disabled: !state.project.path, action: () => api.reveal(state.project.path) },
    { sep: true },
    { label: 'Fit everything', icon: 'scan', kbd: 'Shift+1', action: actions.zoomToFit },
    { label: 'Zoom to 100%', icon: 'zoom-in', kbd: 'Ctrl+0', action: actions.resetZoom },
    { sep: true },
    { label: 'About Chalk', icon: 'info', action: showAbout },
  ];
}

async function showAbout() {
  const info = await api.info();
  $('#about-title').textContent = `Chalk ${info.version} by Nøkk`;
  $('#about').hidden = false;
  $('#about-close').focus();
}

// ---------- adding and pasting ----------
async function pickMedia() {
  const paths = await api.pickMedia();
  if (paths.length) addMediaFiles(paths);
}

export async function handlePaste({ files = [], text = '' }, sx, sy) {
  if (files.length) {
    const paths = [];
    for (const f of files) {
      let p = api.pathForFile(f);
      if (!p) {
        let ext = (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg');
        if (!kindOf('x.' + ext)) ext = 'png';
        p = await api.savePasted({ data: await f.arrayBuffer(), ext });
      }
      paths.push(p);
    }
    return addMediaFiles(paths, sx, sy);
  }
  if (text.startsWith(actions.CLIP_MARK)) return actions.pasteItems(text.slice(actions.CLIP_MARK.length), sx, sy);
  if (text.trim()) return actions.addText(text.trim(), sx, sy);
  // nothing usable on the system clipboard: fall back to the last thing copied in this window
  const local = actions.lastCopied();
  if (local) return actions.pasteItems(local, sx, sy);
  toast('Nothing to paste');
}

async function pasteFromClipboard(sx, sy) {
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (type) {
        const blob = await item.getType(type);
        return handlePaste({ files: [new File([blob], 'pasted.' + type.split('/')[1], { type })] }, sx, sy);
      }
    }
    return handlePaste({ text: await navigator.clipboard.readText() }, sx, sy);
  } catch {
    return handlePaste({}, sx, sy);
  }
}

// ---------- media control bar (shows while a clip is hovered or selected) ----------
const fmt = (s) => {
  if (!isFinite(s)) return '0:00';
  s = Math.max(0, Math.floor(s));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};

function initMediaBar() {
  const bar = $('#mediabar');
  const seek = $('#mb-seek'), vol = $('#mb-vol');
  let targetId = null, overBar = false, seeking = false, hideTimer = 0, shown = '';

  const target = () => {
    const hov = live.hoverId && itemById(live.hoverId);
    if (hov && isPlayable(hov)) return hov;
    if (overBar && targetId) return itemById(targetId);
    const sel = selectedItems();
    return sel.length === 1 && isPlayable(sel[0]) ? sel[0] : null;
  };
  const current = () => (targetId ? itemById(targetId) : null);

  function update() {
    if (state.tool !== 'select' && state.tool !== 'hand') { bar.hidden = true; targetId = null; return; }
    const it = target();
    if (!it) {
      if (!bar.hidden && !hideTimer) {
        hideTimer = setTimeout(() => { hideTimer = 0; if (!target()) { bar.hidden = true; targetId = null; } }, 650);
      }
      if (bar.hidden) return;
    } else {
      clearTimeout(hideTimer);
      hideTimer = 0;
      targetId = it.id;
    }
    const cur = current();
    const el = cur && mediaEl(cur);
    if (!el) { bar.hidden = true; targetId = null; return; }
    const b = screenBox(cur);
    if (b.x > state.vw || b.y > state.vh || b.x + b.w < 0 || b.y + b.h < 0) { bar.hidden = true; return; }
    bar.hidden = false;
    const width = Math.max(320, Math.min(b.w, 560));
    // sit just under the clip, or inside its bottom edge when there is no room below
    const limit = state.vh - 48;
    let top = b.y + b.h + 8;
    if (top > limit) top = Math.min(b.y + b.h - 46, limit);
    bar.style.width = width + 'px';
    bar.style.left = Math.max(60, Math.min(b.x + b.w / 2 - width / 2, state.vw - width - 8)) + 'px';
    bar.style.top = Math.max(8, top) + 'px';

    const playing = !el.paused && !el.ended;
    const key = `${playing}|${el.muted}|${el.loop}`;
    if (key !== shown) {
      shown = key;
      $('#mb-play').innerHTML = icon(playing ? 'pause' : 'play');
      $('#mb-mute').innerHTML = icon(el.muted ? 'volume-x' : 'volume-2');
      $('#mb-loop').classList.toggle('active', el.loop);
    }
    const dur = isFinite(el.duration) ? el.duration : 0;
    if (!seeking) seek.value = dur ? (el.currentTime / dur) * 1000 : 0;
    if (document.activeElement !== vol) vol.value = Math.round(el.volume * 100);
    fillRange(seek);
    fillRange(vol);
    $('#mb-time').textContent = fmt(el.currentTime);
    $('#mb-dur').textContent = fmt(dur);
  }

  bar.addEventListener('pointerenter', () => { overBar = true; });
  bar.addEventListener('pointerleave', () => { overBar = false; update(); });
  $('#mb-play').addEventListener('click', () => { const it = current(); if (it) togglePlay(it); });
  seek.addEventListener('pointerdown', () => { seeking = true; });
  seek.addEventListener('pointerup', () => { seeking = false; });
  seek.addEventListener('input', () => {
    const el = mediaEl(current());
    if (el && isFinite(el.duration)) el.currentTime = (seek.value / 1000) * el.duration;
    fillRange(seek);
  });
  $('#mb-mute').addEventListener('click', () => { const it = current(); if (it) { it.muted = !it.muted; commit(); } });
  vol.addEventListener('input', () => {
    const it = current();
    if (!it) return;
    it.volume = vol.value / 100;
    const el = mediaEl(it);
    el.volume = it.volume;
    if (it.muted && it.volume > 0) { it.muted = false; el.muted = false; }
    fillRange(vol);
  });
  vol.addEventListener('change', () => commit());
  $('#mb-loop').addEventListener('click', () => { const it = current(); if (it) { it.loop = !it.loop; commit(); } });
  for (const evt of ['hover', 'selection', 'view', 'media', 'frame', 'items', 'tool']) on(evt, update);
}

// ---------- settings ----------
// One area per tab, so the panel stays short.
const SETTINGS_TABS = [['audio', 'Audio'], ['camera', 'Camera'], ['recording', 'Recording'], ['board', 'Board'], ['hotkeys', 'Hotkeys']];
let settingsTab = 'audio';
let capturing = null;   // id of the hotkey waiting for a key press

function placeSettings() {
  const box = $('#settings');
  box.hidden = false;
  placeAt(box, besideSidebar(), $('#settings-btn').getBoundingClientRect().bottom - box.getBoundingClientRect().height);
}

function hotkeyRows() {
  const rows = HOTKEYS.map((hk) => {
    const waiting = capturing === hk.id;
    const btn = h('button', {
      class: 'flat hotkey' + (waiting ? ' active' : ''),
      'data-hotkey': hk.id,
      onclick: () => { capturing = waiting ? null : hk.id; buildSettings(); },
    }, waiting ? 'Press keys…' : hotkeyOf(hk.id) || 'None');
    return h('div', { class: 'row' }, h('span', {}, hk.label), btn);
  });
  return [
    ...rows,
    h('p', { class: 'hint' }, 'Click a hotkey, then press the new keys. Backspace clears it, Esc keeps the old one. Hotkeys work while Chalk is the active window.'),
    h('div', { class: 'keys' },
      h('span', {}, 'Tools'), h('span', {}, 'V select · H hand · P pen · M highlighter · G bucket · S spray · E eraser · T text · K laser'),
      h('span', {}, 'Size'), h('span', {}, 'Hold Alt and drag up or down with the pen, highlighter, spray or a shape (line thickness)'),
      h('span', {}, 'Shapes'), h('span', {}, 'R rectangle · O ellipse · L line · A arrow'),
      h('span', {}, 'Move'), h('span', {}, 'Middle mouse or Space to pan · wheel to zoom · Ctrl+0 100% · Shift+1 fit')),
  ];
}

function buildSettings() {
  const s = state.settings;
  const set = (key) => (v) => { s[key] = v; saveSettings(); };
  const check = (key, after) => {
    const el = h('input', { type: 'checkbox' });
    el.checked = !!s[key];
    el.addEventListener('change', () => { s[key] = el.checked; saveSettings(); if (after) after(); });
    return el;
  };
  const line = (label, control) => h('label', { class: 'row' }, h('span', {}, label), control);
  const when = [{ value: 'move', label: 'Show while moving' }, { value: 'always', label: 'Always show' }, { value: 'off', label: 'Hide' }];
  let body = [];
  if (settingsTab === 'audio') {
    body = [
      line('Microphone', micSelect()),
      line('Noise suppression', check('noiseSuppression', restartMic)),
      line('Echo cancellation', check('echoCancellation', restartMic)),
    ];
  } else if (settingsTab === 'camera') {
    const camOpts = camOptions();
    body = [line('Camera', select('Camera', camOpts, camOpts.some((o) => o.value === s.camId) ? s.camId : '', (v) => {
      s.camId = v;
      saveSettings();
      const cams = state.items.filter((it) => it.widget === 'camera');
      for (const it of cams) it.deviceId = v;
      if (cams.length) commit();
    }))];
  } else if (settingsTab === 'recording') {
    const mp4 = pickMime('mp4').startsWith('video/mp4');
    body = [
      line('Resolution', select('Resolution', [
        { value: '720', label: '720p' }, { value: '1080', label: '1080p' }, { value: '1440', label: '1440p' },
        { value: '2160', label: '4K' }, { value: 'window', label: 'Match window' },
      ], s.recRes, set('recRes'))),
      line('Frame rate', select('Frame rate', [{ value: '30', label: '30 fps' }, { value: '60', label: '60 fps' }], String(s.recFps), (v) => set('recFps')(Number(v)))),
      line('Format', select('Format', [
        mp4 && { value: 'mp4', label: 'MP4 (H.264)' }, { value: 'webm', label: 'WebM (VP9)' },
      ].filter(Boolean), mp4 ? s.recFormat : 'webm', set('recFormat'))),
    ];
  } else if (settingsTab === 'board') {
    body = [
      line('Grid', select('Grid', when, s.grid, set('grid'))),
      line('Preview window', select('Preview window', when, s.minimap, set('minimap'))),
    ];
  } else {
    body = hotkeyRows();
  }
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, SETTINGS_TABS.map(([id, label]) => h('button', {
    class: 'tab' + (id === settingsTab ? ' active' : ''),
    role: 'tab',
    'aria-selected': id === settingsTab ? 'true' : 'false',
    onclick: () => { settingsTab = id; capturing = null; buildSettings(); },
  }, label)));
  $('#settings').replaceChildren(tabs, h('div', { class: 'tab-body' }, body));
  if (!$('#settings').hidden) placeSettings();
  if (capturing) $(`#settings [data-hotkey="${capturing}"]`).focus();
}

// While a hotkey is waiting for its keys, the next key press is the new hotkey.
window.addEventListener('keydown', (e) => {
  if (!capturing) return;
  e.preventDefault();
  e.stopPropagation();
  const combo = comboOf(e);
  if (!combo) return;                                   // only modifiers so far
  const id = capturing;
  if (combo !== 'Escape') {
    const owner = setHotkey(id, combo === 'Backspace' || combo === 'Delete' ? '' : combo);
    if (owner) { toast(`${combo} is already used for ${owner}`); return; }
  }
  capturing = null;
  buildSettings();
}, true);

export function toggleMute() {
  state.settings.micMuted = !state.settings.micMuted;
  saveSettings();
  applyMute();
}

async function refreshDevices() {
  devices = await listDevices();
  const active = document.activeElement;
  if (!(active && active.closest && active.closest('#propbar, #settings'))) {
    buildProps();
    if (!$('#settings').hidden) buildSettings();
  }
}

const keyTip = (id) => (hotkeyOf(id) ? ' · ' + hotkeyOf(id) : '');

// ---------- init ----------
export function initUI() {
  // tools: picking one from the sidebar opens its options beside it; picking it again closes them
  const toolButtons = [...document.querySelectorAll('#sidebar [data-tool]')];
  const shapeBtn = $('#shape-btn'), drawBtn = $('#draw-btn');
  // the draw button stands for whichever of pen / highlighter / bucket / spray was used last
  const toolOf = (b) => (b.dataset.tool === 'draw' ? state.drawTool : b.dataset.tool);
  const syncTools = () => {
    for (const b of toolButtons) b.classList.toggle('active', toolOf(b) === state.tool);
    shapeBtn.innerHTML = icon(state.tool === 'shape' ? (SHAPES.find((s) => s.id === state.shape) || SHAPES[0]).icon : 'shapes');
    const d = DRAW.find((x) => x.id === state.drawTool);
    drawBtn.innerHTML = icon(d.icon);
    drawBtn.dataset.tip = d.label + ' (pen, highlighter, bucket, spray)';
  };
  for (const b of toolButtons) {
    b.addEventListener('click', () => {
      hidePopups();
      const tool = toolOf(b);
      // the select tool has options only for what is selected
      const has = TOOLS_WITH_OPTIONS.has(tool) || (tool === 'select' && state.sel.size > 0);
      toolPanelOpen = has && !(state.tool === tool && !$('#propbar').hidden);
      if (state.tool === tool) buildProps(); else setTool(tool);
    });
  }
  on('tool', syncTools);
  syncTools();

  // the options panel: a press on the board puts it away, releasing brings a selection's options back
  window.addEventListener('pointerdown', (e) => {
    if (!e.target.closest || !e.target.closest('#stage') || e.target.closest('#text-editor')) return;
    pointerDown = true;
    toolPanelOpen = false;
    if (!editingItem()) $('#propbar').hidden = true;
  }, true);
  const release = () => { if (pointerDown) { pointerDown = false; buildProps(); } };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  // buttons in the panel must not steal focus from the text editor
  $('#propbar').addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  for (const evt of ['selection', 'tool', 'history', 'editing', 'style']) on(evt, buildProps);
  buildProps();

  // sidebar: menu, media, widgets, history
  sidebarMenu($('#menu-btn'), mainMenu);
  sidebarMenu($('#widgets-btn'), widgetEntries);
  $('#add-media').addEventListener('click', pickMedia);
  $('#undo').addEventListener('click', undo);
  $('#redo').addEventListener('click', redo);
  const syncHistory = () => { $('#undo').disabled = !canUndo(); $('#redo').disabled = !canRedo(); };
  on('history', syncHistory);
  syncHistory();

  on('contextmenu', (d) => showMenu(boardMenu(d), d.x, d.y, 'board'));
  on('open-project', (file) => project.openProject(file));

  // zoom readout: appears while zooming, then fades
  const readout = $('#zoom-readout');
  let lastZoom = state.view.z, readoutTimer = 0;
  on('view', () => {
    if (state.view.z === lastZoom) return;
    lastZoom = state.view.z;
    const pct = lastZoom * 100;
    readout.textContent = (pct >= 10 ? Math.round(pct) : pct.toFixed(1)) + '%';
    readout.classList.add('show');
    clearTimeout(readoutTimer);
    readoutTimer = setTimeout(() => readout.classList.remove('show'), 1300);
  });

  // record and microphone
  const recBtn = $('#rec-toggle'), recTime = $('#rec-time');
  recBtn.addEventListener('click', () => toggleRecording(boardCanvas()));
  const syncRec = () => {
    recBtn.classList.toggle('recording', rec.active);
    recBtn.dataset.tip = (rec.active ? 'Stop recording' : 'Record') + keyTip('record');
    recTime.hidden = !rec.active;
    if (rec.active) recTime.textContent = fmt((performance.now() - rec.startedAt) / 1000);
  };
  on('rec', syncRec);
  on('settings', syncRec);
  syncRec();
  setInterval(() => { if (rec.active) syncRec(); }, 500);

  const micBtn = $('#mic-toggle');
  micBtn.addEventListener('click', toggleMute);
  const syncMic = () => {
    const muted = state.settings.micMuted;
    const broken = mic.status === 'error';
    micBtn.innerHTML = icon(muted || broken ? 'mic-off' : 'mic');
    micBtn.classList.toggle('off', muted || broken);
    micBtn.classList.toggle('live', !muted && mic.status === 'on');
    micBtn.dataset.tip = broken ? mic.error : (muted ? 'Microphone muted' : mic.status === 'on' ? 'Microphone on: ' + (mic.label || 'default') : 'Microphone') + keyTip('mute');
  };
  on('mic', syncMic);
  on('settings', syncMic);
  syncMic();

  // settings open beside the sidebar
  const settingsBtn = $('#settings-btn');
  settingsBtn.addEventListener('click', () => {
    if (openPopup === 'settings') return hidePopups();
    hidePopups();
    buildSettings();
    placeSettings();
    openPopup = 'settings';
  });

  // about
  const closeAbout = () => { $('#about').hidden = true; };
  $('#about-close').addEventListener('click', closeAbout);
  $('#about-site').addEventListener('click', () => api.openSite());
  $('#about').addEventListener('pointerdown', (e) => { if (e.target.id === 'about') closeAbout(); });

  initMediaBar();

  // dismissal: a press anywhere outside a popup (and outside the button that owns it) closes it
  window.addEventListener('pointerdown', (e) => {
    if (!e.target.closest) return;
    if (!e.target.closest('#menu, #settings, #menu-btn, #widgets-btn, #settings-btn')) hidePopups();
  });
  on('dismiss', () => { hidePopups(); closeAbout(); });
  window.addEventListener('blur', hidePopups);

  on('toast', (t) => toast(t.msg, t));
  on('devices', refreshDevices);
  refreshDevices();
}

export { pasteFromClipboard, pickMedia };
export const pastePoint = () => {
  const p = pointerPos();
  return p.x || p.y ? p : { x: state.vw / 2, y: state.vh / 2 };
};
