// The snake: an eraser with a mind of its own. It chases the pointer and eats whatever its
// head touches on the board (anything that is not locked, and not a widget), growing as it eats.
// Right-click a snake to send it away. Every bite is one undo step.
//
// Snakes live on the screen, not on the board, and are not saved with the project. They are
// drawn on the board canvas, so they show up in a recording.
import { state, requestRender } from './state.js';
import { hitItem } from './items.js';
import { commit } from './history.js';

const SPEED = 250;          // px per second
const TURN = 7;             // how fast it can turn, radians per second
const HEAD = 11;            // head radius, px
const START_LEN = 130;      // body length, px
const GROW = 34;            // added per bite
const MAX_LEN = 900;
const BODY = '#3ddc6a', STRIPE = '#1fa64a';

const snakes = [];
let last = 0;

export const hasSnakes = () => snakes.length > 0;

export function addSnake() {
  const x = state.vw / 2 + snakes.length * 40, y = state.vh / 2 + snakes.length * 40;
  const path = [];
  for (let d = 0; d <= START_LEN; d += 4) path.push({ x: x - d, y });   // newest point first
  snakes.push({ x, y, ang: 0, speed: 0, len: START_LEN, path, bites: [] });
  requestRender();
}

// The snake whose body is under a screen point, if any.
export function snakeAt(sx, sy) {
  for (let i = snakes.length - 1; i >= 0; i--) {
    if (body(snakes[i], performance.now()).some((c) => Math.hypot(c.x - sx, c.y - sy) <= c.r + 8)) return snakes[i];
  }
  return null;
}

export function removeSnake(s) {
  const i = snakes.indexOf(s);
  if (i >= 0) snakes.splice(i, 1);
  requestRender();
}

function bite(s, now) {
  const z = state.view.z;
  const wx = state.view.x + s.x / z, wy = state.view.y + s.y / z;
  for (let i = state.items.length - 1; i >= 0; i--) {
    const it = state.items[i];
    if (it.type === 'widget' || it.locked || it.id === state.editingId) continue;
    if (!(it.pinned ? hitItem(it, s.x, s.y, HEAD) : hitItem(it, wx, wy, HEAD / z))) continue;
    state.items.splice(i, 1);
    if (state.sel.has(it.id)) state.sel.delete(it.id);
    s.len = Math.min(MAX_LEN, s.len + GROW);
    s.bites.push(now);
    commit();
    return;
  }
}

// Move every snake towards the pointer (screen px; null leaves them where they are) and let them eat.
export function stepSnakes(now, pointer) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  for (const s of snakes) {
    const tx = pointer ? pointer.x : s.x, ty = pointer ? pointer.y : s.y;
    const dist = Math.hypot(tx - s.x, ty - s.y);
    if (dist > 1) {
      let diff = Math.atan2(ty - s.y, tx - s.x) - s.ang;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      s.ang += Math.max(-TURN * dt, Math.min(TURN * dt, diff));
    }
    // it slows as it closes in, so it settles under the pointer instead of circling it
    const want = dist > 8 ? SPEED * Math.min(1, (dist - 4) / 70) : 0;
    s.speed += (want - s.speed) * Math.min(1, dt * 10);
    const sway = Math.sin(now / 95) * 0.38 * (s.speed / SPEED);
    s.x = Math.max(0, Math.min(state.vw, s.x + Math.cos(s.ang + sway) * s.speed * dt));
    s.y = Math.max(0, Math.min(state.vh, s.y + Math.sin(s.ang + sway) * s.speed * dt));
    if (Math.hypot(s.x - s.path[0].x, s.y - s.path[0].y) >= 2) s.path.unshift({ x: s.x, y: s.y });
    // forget the path beyond the tail
    let run = 0;
    for (let i = 1; i < s.path.length; i++) {
      run += Math.hypot(s.path[i].x - s.path[i - 1].x, s.path[i].y - s.path[i - 1].y);
      if (run > s.len + 12) { s.path.length = i + 1; break; }
    }
    s.bites = s.bites.filter((t) => now - t < 2500);
    bite(s, now);
  }
}

// The body as circles, head first: thick at the head, thin at the tail, with a bulge
// travelling down it after each bite.
function body(s, now) {
  const out = [];
  let run = 0, next = 0;
  for (let i = 0; i < s.path.length && run <= s.len; i++) {
    if (i > 0) run += Math.hypot(s.path[i].x - s.path[i - 1].x, s.path[i].y - s.path[i - 1].y);
    if (run < next) continue;
    next = run + 5;
    const u = Math.min(1, run / s.len);
    let r = HEAD * (1 - 0.72 * Math.pow(u, 1.4));
    for (const t of s.bites) {
      const at = (now - t) * 0.45;   // how far down the body this bite has travelled
      r *= 1 + 0.55 * Math.exp(-(((run - at) / 16) ** 2));
    }
    out.push({ x: s.path[i].x, y: s.path[i].y, r });
  }
  return out;
}

export function drawSnakes(ctx, now) {
  for (const s of snakes) {
    const circles = body(s, now);
    for (let i = circles.length - 1; i >= 0; i--) {
      const c = circles[i];
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      ctx.fillStyle = i % 4 === 3 ? STRIPE : BODY;
      ctx.fill();
    }
    // head: eyes, and a tongue that flicks now and then
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.ang);
    if ((now % 1700) < 260) {
      ctx.strokeStyle = '#ff4d3a';
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(HEAD - 2, 0);
      ctx.lineTo(HEAD + 7, 0);
      ctx.lineTo(HEAD + 11, -3);
      ctx.moveTo(HEAD + 7, 0);
      ctx.lineTo(HEAD + 11, 3);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, HEAD, 0, Math.PI * 2);
    ctx.fillStyle = BODY;
    ctx.fill();
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(3.5, side * 5, 3.3, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(4.6, side * 5, 1.6, 0, Math.PI * 2);
      ctx.fillStyle = '#000000';
      ctx.fill();
    }
    ctx.restore();
  }
}
