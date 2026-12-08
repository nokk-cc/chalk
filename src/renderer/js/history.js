// Undo / redo by snapshotting the item list. Media elements live outside the
// snapshots (keyed by item id), so undoing never reloads a clip.
import { state, emit, requestRender, markDirty } from './state.js';

const LIMIT = 120;
let undoStack = [];
let redoStack = [];
let current = '[]';

export function commit() {
  const snap = JSON.stringify(state.items);
  if (snap === current) return false;
  undoStack.push(current);
  if (undoStack.length > LIMIT) undoStack.shift();
  redoStack = [];
  current = snap;
  markDirty(true);
  emit('history');
  emit('items');
  return true;
}

function restore(snap) {
  current = snap;
  state.items = JSON.parse(snap);
  const ids = new Set(state.items.map((it) => it.id));
  state.sel = new Set([...state.sel].filter((id) => ids.has(id)));
  markDirty(true);
  emit('items');
  emit('selection');
  emit('history');
  requestRender();
}

export function undo() {
  if (!undoStack.length) return;
  redoStack.push(current);
  restore(undoStack.pop());
}

export function redo() {
  if (!redoStack.length) return;
  undoStack.push(current);
  restore(redoStack.pop());
}

export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;

// Called after loading or creating a project: the current items become the baseline.
export function resetHistory() {
  undoStack = [];
  redoStack = [];
  current = JSON.stringify(state.items);
  emit('history');
}
