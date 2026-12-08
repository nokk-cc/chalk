// Hotkeys the user can change (Settings, Hotkeys tab). They are stored in settings.hotkeys
// as text such as "F2" or "Ctrl+Shift+M"; an empty string means the action has no hotkey.
import { state, saveSettings } from './state.js';

export const HOTKEYS = [
  { id: 'mute', label: 'Mute / unmute microphone' },
  { id: 'record', label: 'Start / stop recording' },
  { id: 'screenshot', label: 'Take a screenshot' },
];

// Function keys and combinations with Ctrl or Alt type nothing, so they work while text is being typed.
export const worksWhileTyping = (e) => e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key);

// Keys the app already uses for something else, so they cannot be given to a hotkey.
const TAKEN = {
  'Ctrl+Z': 'Undo', 'Ctrl+Shift+Z': 'Redo', 'Ctrl+Y': 'Redo', 'Ctrl+S': 'Save', 'Ctrl+Shift+S': 'Save as',
  'Ctrl+O': 'Open', 'Ctrl+N': 'New board', 'Ctrl+A': 'Select all', 'Ctrl+D': 'Duplicate', 'Ctrl+C': 'Copy',
  'Ctrl+X': 'Cut', 'Ctrl+V': 'Paste', 'Ctrl+0': 'Zoom to 100%', 'Ctrl+1': 'Fit everything', 'Shift+1': 'Fit everything',
  Delete: 'Delete', Backspace: 'Delete', Space: 'Pan', Escape: 'Cancel', Enter: 'Confirm', Tab: 'Next control',
  V: 'Select', H: 'Hand', P: 'Pen', M: 'Highlighter', G: 'Paint bucket', S: 'Spray can', E: 'Eraser', T: 'Text', K: 'Laser',
  R: 'Rectangle', O: 'Ellipse', L: 'Line', A: 'Arrow', '[': 'Send to back', ']': 'Bring to front',
};

const MODIFIERS = new Set(['Control', 'Shift', 'Alt', 'Meta']);

// The key press as text ("Ctrl+Shift+M"), or '' while only modifier keys are down.
export function comboOf(e) {
  if (MODIFIERS.has(e.key)) return '';
  let key;
  if (/^Key[A-Z]$/.test(e.code || '')) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code || '')) key = e.code.slice(5);
  else if (e.key === ' ') key = 'Space';
  else key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta', key].filter(Boolean).join('+');
}

export const hotkeyOf = (id) => state.settings.hotkeys[id] || '';

// Which action, if any, a key press belongs to.
export function hotkeyAction(combo) {
  if (!combo) return null;
  const hit = HOTKEYS.find((h) => hotkeyOf(h.id) === combo);
  return hit ? hit.id : null;
}

// Give an action a new hotkey ('' clears it). Returns the name of the feature that already
// owns the keys when they cannot be used, otherwise ''.
export function setHotkey(id, combo) {
  if (combo && TAKEN[combo]) return TAKEN[combo];
  const keys = state.settings.hotkeys;
  for (const h of HOTKEYS) if (h.id !== id && keys[h.id] === combo) keys[h.id] = '';   // one action per key
  keys[id] = combo;
  saveSettings();
  return '';
}
