// Questions the app asks (save before closing, and so on), shown in the app's own colours
// rather than a system message box.
import { $ } from './state.js';

let pending = null;   // { resolve, cancel }

function finish(id) {
  const p = pending;
  if (!p) return;
  pending = null;
  $('#ask').hidden = true;
  p.resolve(id);
}

// buttons: [{ id, label, primary?, cancel? }]. Resolves with the id of the button chosen;
// Escape chooses the button marked cancel.
export function ask({ title, detail = '', buttons }) {
  if (pending) finish(pending.cancel);
  return new Promise((resolve) => {
    pending = { resolve, cancel: buttons.find((b) => b.cancel)?.id ?? null };
    $('#ask-title').textContent = title;
    $('#ask-detail').textContent = detail;
    const row = $('#ask-buttons');
    row.replaceChildren();
    let first = null;
    for (const b of buttons) {
      const el = document.createElement('button');
      el.className = 'flat' + (b.primary ? ' primary' : '');
      el.textContent = b.label;
      el.addEventListener('click', () => finish(b.id));
      row.append(el);
      if (b.primary || !first) first = el;
    }
    $('#ask').hidden = false;
    first.focus();
  });
}

export const asking = () => !!pending;

// While a question is open the keyboard belongs to it: no board shortcuts underneath.
window.addEventListener('keydown', (e) => {
  if (!pending) return;
  e.stopPropagation();
  const buttons = [...$('#ask-buttons').children];
  const at = buttons.indexOf(document.activeElement);
  const move = (step) => buttons[(at + step + buttons.length) % buttons.length].focus();
  if (e.key === 'Escape') { e.preventDefault(); finish(pending.cancel); }
  else if (e.key === 'Tab') { e.preventDefault(); move(e.shiftKey ? -1 : 1); }
  else if (e.key === 'ArrowRight') move(1);
  else if (e.key === 'ArrowLeft') move(-1);
  else if (e.key !== 'Enter' && e.key !== ' ') e.preventDefault();
}, true);
