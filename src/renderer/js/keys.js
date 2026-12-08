// Keyboard shortcuts and clipboard paste.
import { state, emit, setTool, setSelection } from './state.js';
import { undo, redo } from './history.js';
import { setSpace, finishTextEdit, editingItem } from './tools.js';
import { toggleRecording, takeScreenshot } from './recorder.js';
import { boardCanvas, renderNow } from './render.js';
import * as actions from './actions.js';
import * as project from './project.js';
import { handlePaste, pastePoint, toggleMute, toast } from './ui.js';
import { comboOf, hotkeyAction, worksWhileTyping } from './hotkeys.js';
import { api } from './state.js';

export async function screenshot() {
  try {
    renderNow();
    const file = await takeScreenshot(boardCanvas());
    toast('Screenshot saved', { action: { label: 'Show in folder', fn: () => api.reveal(file) }, timeout: 5000 });
    return file;
  } catch (err) {
    toast('Could not save the screenshot: ' + (err.message || err), { error: true });
    return null;
  }
}

const TOOL_KEYS = { v: 'select', h: 'hand', p: 'pen', m: 'highlighter', g: 'bucket', s: 'spray', e: 'eraser', t: 'text', k: 'laser' };
const SHAPE_KEYS = { r: 'rect', o: 'ellipse', l: 'line', a: 'arrow' };

const isTyping = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

function onKeyDown(e) {
  if (e.key === 'Alt') { e.preventDefault(); return; }   // Alt is held to resize a brush; keep Windows from treating it as a menu key
  const typing = isTyping(e.target);
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

  if (key === 'Escape') {
    emit('dismiss');
    if (editingItem()) finishTextEdit();
    else if (typing) e.target.blur();
    else if (state.sel.size) setSelection([]);
    else if (state.tool !== 'select') setTool('select');
    return;
  }
  // hotkeys set in Settings come first; plain letter keys stay out of the way while typing
  const action = hotkeyAction(comboOf(e));
  if (action && !(typing && !worksWhileTyping(e))) {
    e.preventDefault();
    if (e.repeat) return;
    if (action === 'record') toggleRecording(boardCanvas());
    else if (action === 'screenshot') screenshot();
    else if (action === 'mute') {
      toggleMute();
      toast(state.settings.micMuted ? 'Microphone muted' : 'Microphone on', { timeout: 1400 });
    }
    return;
  }
  if (typing) return;

  if (mod) {
    const run = (fn) => { e.preventDefault(); fn(); };
    switch (key) {
      case 'z': return run(e.shiftKey ? redo : undo);
      case 'y': return run(redo);
      case 's': return run(() => project.saveProject(e.shiftKey));
      case 'o': return run(() => project.openProject());
      case 'n': return run(project.newProject);
      case 'a': return run(actions.selectAll);
      case 'd': return run(actions.duplicateSelection);
      case 'c': return run(() => actions.copySelection(false));
      case 'x': return run(() => actions.copySelection(true));
      case '0': return run(actions.resetZoom);
      case '1': return run(actions.zoomToFit);
      case '=': case '+': return run(() => actions.zoomStep(1));
      case '-': return run(() => actions.zoomStep(-1));
    }
    return;
  }
  if (e.altKey) return;

  if (key === ' ') { e.preventDefault(); setSpace(true); return; }
  if (key === 'Delete' || key === 'Backspace') { e.preventDefault(); actions.deleteSelection(); return; }
  if (key.startsWith('Arrow') && state.sel.size) {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[key];
    actions.nudge(d[0], d[1]);
    return;
  }
  if (key === '!') return actions.zoomToFit();
  if (key === ']') return actions.reorder(true);
  if (key === '[') return actions.reorder(false);
  if (key === '+' || key === '=') return actions.zoomStep(1);
  if (key === '-') return actions.zoomStep(-1);
  if (TOOL_KEYS[key]) return setTool(TOOL_KEYS[key]);
  if (SHAPE_KEYS[key]) return setTool('shape', SHAPE_KEYS[key]);
}

export function initKeys() {
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', (e) => { if (e.key === ' ') setSpace(false); });
  window.addEventListener('blur', () => setSpace(false));
  document.addEventListener('paste', (e) => {
    if (isTyping(e.target)) return;
    e.preventDefault();
    const p = pastePoint();
    handlePaste({ files: [...e.clipboardData.files], text: e.clipboardData.getData('text/plain') }, p.x, p.y);
  });
}
