// Games: small demonstration widgets (cards, shell game, rainbow) for making a point on the board.
// They are drawn on the board canvas like every other widget, so they are part of a recording,
// and they answer clicks: a click on one of their buttons plays, a drag elsewhere moves the widget.
//
// A game's progress lives here, keyed by the widget's id; it is not saved with the project.
import { requestRender } from './state.js';
import { T } from './theme.js';

export const GAMES = {
  cards: { label: 'Cards', icon: 'spade' },
  shells: { label: 'Shell game', icon: 'shell' },
  rainbow: { label: 'Rainbow', icon: 'rainbow' },
};
export const GAME_SIZE = { w: 420, h: 300 };   // design size; a game scales with its widget's width
export const isGame = (it) => !!it && it.type === 'widget' && !!GAMES[it.widget];

const W = GAME_SIZE.w, H = GAME_SIZE.h;
const UI = 'Inter, system-ui, sans-serif';
const SYMBOLS = '"Segoe UI Symbol", "Apple Symbols", "Noto Sans Symbols 2", "DejaVu Sans", sans-serif';
const rnd = (n) => Math.floor(Math.random() * n);

const runtime = new Map();   // widget id -> game state

function fresh(kind) {
  if (kind === 'cards') {
    return { kind, zones: [], deck: newDeck(), card: null, stage: 'idle', msg: 'Deal a card, then guess its suit.', suitTry: 0, suitHit: 0, cardTry: 0, cardHit: 0 };
  }
  if (kind === 'shells') {
    return { kind, zones: [], stage: 'show', ball: rnd(3), slots: [0, 1, 2], moves: [], level: 'medium', noLook: false, t0: 0, pick: -1, at: 0, plays: 0, wins: 0 };
  }
  return { kind, zones: [], stage: 'draw', secret: rnd(RAINBOW.length), pts: [], guess: -1, plays: 0, wins: 0 };
}

function game(it) {
  let g = runtime.get(it.id);
  if (!g || g.kind !== it.widget) { g = fresh(it.widget); runtime.set(it.id, g); }
  return g;
}

export const gameState = game;   // for the automated checks

export function resetGame(it) {
  runtime.delete(it.id);
  requestRender();
}

// ---------- drawing helpers (all in design units) ----------
function panel(ctx, title, note) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.lineWidth = 1;
  ctx.strokeStyle = T.edge;
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
  ctx.font = `600 11px ${UI}`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = T.dim;
  ctx.textAlign = 'left';
  ctx.fillText(title.toUpperCase(), 14, 20);
  ctx.textAlign = 'right';
  ctx.fillText(note, W - 14, 20);
}

// `on` marks a switch that is set: its label takes Chalk's accent colour.
function button(ctx, g, x, y, w, h, label, act, on = false) {
  ctx.fillStyle = '#000';
  ctx.fillRect(x, y, w, h);
  ctx.lineWidth = 1;
  ctx.strokeStyle = T.edge;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.font = `500 13px ${UI}`;
  ctx.fillStyle = on ? T.accent : T.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 0.5);
  g.zones.push({ x, y, w, h, act });
}

// Wrapped text; returns the y just below it.
function say(ctx, text, x, y, maxW, { color = T.text, size = 15, align = 'left' } = {}) {
  ctx.font = `500 ${size}px ${UI}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > maxW) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  const lh = size * 1.35;
  lines.forEach((l, i) => ctx.fillText(l, x, y + i * lh));
  return y + lines.length * lh;
}

// ---------- cards ----------
// Each suit has its own colour so the four are easy to tell apart: heart red, club green,
// spade dark grey, diamond blue. (The green and blue are darker than the palette's, to read on a card.)
const SUITS = [
  { name: 'hearts', one: 'heart', sym: '♥︎', color: '#ff4d3a' },
  { name: 'clubs', one: 'club', sym: '♣︎', color: '#1fa64a' },
  { name: 'spades', one: 'spade', sym: '♠︎', color: '#3a4046' },
  { name: 'diamonds', one: 'diamond', sym: '♦︎', color: '#2f7fe0' },
];
const RANKS = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'];
const RANK_NAMES = { A: 'ace', K: 'king', Q: 'queen', J: 'jack' };
const CARD_FACE = '#e7e9ea';
const cardName = (c) => `${RANK_NAMES[c.rank] || c.rank} of ${SUITS[c.suit].name}`;

function newDeck() {
  const deck = [];
  for (let suit = 0; suit < 4; suit++) for (const rank of RANKS) deck.push({ suit, rank });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function deal(g) {
  let fresh52 = false;
  if (!g.deck.length) { g.deck = newDeck(); fresh52 = true; }
  g.card = g.deck.pop();
  g.stage = 'suit';
  g.msg = fresh52 ? 'New deck. Which suit is this card?' : 'Which suit is it?';
}

function guessSuit(g, suit) {
  g.suitTry++;
  if (suit === g.card.suit) {
    g.suitHit++;
    g.stage = 'rank';
    g.msg = `Right, a ${SUITS[suit].one}. Now which card?`;
  } else {
    g.stage = 'done';
    g.msg = `No. It was the ${cardName(g.card)}.`;
  }
}

function guessRank(g, rank) {
  g.cardTry++;
  g.stage = 'done';
  if (rank === g.card.rank) { g.cardHit++; g.msg = `Yes! The ${cardName(g.card)}.`; }
  else g.msg = `Right suit, wrong card. It was the ${cardName(g.card)}.`;
}

// show: 'back' (face down), 'suit' (suit known, rank hidden) or 'all'
function drawCard(ctx, x, y, w, h, card, show) {
  ctx.beginPath();
  ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 8);
  if (show === 'back') {
    ctx.fillStyle = '#131313';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = T.edge;
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(x + 10.5, y + 10.5, w - 21, h - 21, 4);
    ctx.strokeStyle = T.track;
    ctx.stroke();
    ctx.font = `600 54px ${UI}`;
    ctx.fillStyle = T.track;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', x + w / 2, y + h / 2 + 3);
    return;
  }
  const suit = SUITS[card.suit];
  ctx.fillStyle = CARD_FACE;
  ctx.fill();
  ctx.fillStyle = suit.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `76px ${SYMBOLS}`;
  ctx.fillText(suit.sym, x + w / 2, y + h / 2 + 8);
  ctx.font = `700 24px ${UI}`;
  ctx.fillText(show === 'all' ? card.rank : '?', x + 22, y + 24);
  ctx.font = `20px ${SYMBOLS}`;
  ctx.fillText(suit.sym, x + 22, y + 48);
}

function drawCards(ctx, g) {
  panel(ctx, 'Cards', `${g.deck.length} left in the deck`);
  drawCard(ctx, 24, 44, 124, 174, g.card, g.stage === 'done' ? 'all' : g.stage === 'rank' ? 'suit' : 'back');
  const x0 = 170, colW = 234;
  say(ctx, g.msg, x0, 58, colW);
  if (g.stage === 'idle') button(ctx, g, x0, 112, 110, 34, 'Deal', () => deal(g));
  else if (g.stage === 'done') button(ctx, g, x0, 112, 110, 34, 'Deal again', () => deal(g));
  else if (g.stage === 'suit') {
    SUITS.forEach((s, i) => {
      const x = x0 + i * 58, y = 110;
      ctx.beginPath();
      ctx.roundRect(x, y, 50, 56, 5);
      ctx.fillStyle = CARD_FACE;
      ctx.fill();
      ctx.fillStyle = s.color;
      ctx.font = `36px ${SYMBOLS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.sym, x + 25, y + 30);
      g.zones.push({ x, y, w: 50, h: 56, act: () => guessSuit(g, i) });
    });
  } else {
    RANKS.forEach((r, i) => button(ctx, g, x0 + (i % 7) * 34, 110 + Math.floor(i / 7) * 34, 30, 30, r, () => guessRank(g, r)));
  }
  ctx.font = `500 12px ${UI}`;
  ctx.fillStyle = T.dim;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`Suit ${g.suitHit} of ${g.suitTry}  ·  Card ${g.cardHit} of ${g.cardTry}`, x0, 262);
  button(ctx, g, 24, 246, 124, 32, 'Shuffle the deck', () => {
    g.deck = newDeck();
    g.card = null;
    g.stage = 'idle';
    g.msg = 'A fresh deck of 52, shuffled. Deal a card.';
  });
}

// ---------- shell game ----------
const SLOT_X = [105, 210, 315];
const TABLE_Y = 212;
const LOWER_MS = 320;   // the shell coming down over the marble
const BLIND_MS = 900;   // a no-look shuffle: how long the shells sit there, not moving
// How hard a shuffle is to follow: how many moves, the time for one (ms), and how often
// a move turns all three shells at once or is a feint that goes nowhere.
const LEVELS = {
  easy: { label: 'Easy', moves: 5, ms: 440, cycle: 0.1, feint: 0 },
  medium: { label: 'Medium', moves: 8, ms: 300, cycle: 0.22, feint: 0.12 },
  hard: { label: 'Hard', moves: 13, ms: 190, cycle: 0.28, feint: 0.2 },
};
const PAIRS = [[0, 1], [1, 2], [0, 2]];
const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// Plan the shuffle. The moves are: two shells change places (neighbours, or the outer two
// across the middle one), all three move round one place, and a feint where two start to
// change places and go back. Each has its own pace, and either shell may pass in front.
function startMix(g) {
  const L = LEVELS[g.level];
  g.moves = [];
  let lastPair = -1;
  for (let i = 0; i < L.moves && !g.noLook; i++) {
    const ms = L.ms * (0.8 + Math.random() * 0.5);
    const side = Math.random() < 0.5 ? 1 : -1;
    const roll = Math.random();
    if (roll < L.cycle) {
      g.moves.push({ type: 'cycle', dir: Math.random() < 0.5 ? 1 : -1, side, ms: ms * 1.25 });
      lastPair = -1;
      continue;
    }
    let p = rnd(3);
    if (p === lastPair) p = (p + 1 + rnd(2)) % 3;   // never undo the move just made
    if (roll < L.cycle + L.feint) {
      g.moves.push({ type: 'feint', pair: PAIRS[p], side, ms: ms * 0.9 });
      continue;
    }
    g.moves.push({ type: 'swap', pair: PAIRS[p], side, ms });
    lastPair = p;
  }
  g.t0 = performance.now() + LOWER_MS;
  g.stage = 'mix';
}

// slots[s] is the shell standing at place s.
function applyMove(slots, m) {
  if (m.type === 'swap') {
    const [a, b] = m.pair;
    [slots[a], slots[b]] = [slots[b], slots[a]];
  } else if (m.type === 'cycle') {
    const old = slots.slice();
    old.forEach((shell, s) => { slots[(s + m.dir + 3) % 3] = shell; });
  }
}

// Where the shells are a fraction u of the way through a move.
function poseMove(shells, slots, m, u) {
  const e = ease(u), hump = Math.sin(Math.PI * u);
  if (m.type === 'cycle') {
    slots.forEach((shell, s) => {
      const to = (s + m.dir + 3) % 3;
      const round = Math.abs(to - s) === 2;   // the one that goes right round the other two
      Object.assign(shells[shell], {
        x: SLOT_X[s] + (SLOT_X[to] - SLOT_X[s]) * e,
        dy: round ? m.side * hump * 24 : -m.side * hump * 5,
        front: round ? m.side : 0,
        moving: true,
      });
    });
    return;
  }
  const [a, b] = m.pair;
  const feint = m.type === 'feint';
  const far = feint ? hump * 0.42 : e;        // a feint turns back before the two would cross
  const arc = hump * (feint ? 9 : 16) * m.side;
  Object.assign(shells[slots[a]], { x: SLOT_X[a] + (SLOT_X[b] - SLOT_X[a]) * far, dy: -arc, front: -m.side, moving: true });
  Object.assign(shells[slots[b]], { x: SLOT_X[b] + (SLOT_X[a] - SLOT_X[b]) * far, dy: arc, front: m.side, moving: true });
}

function pickShell(g, slot) {
  g.pick = slot;
  g.plays++;
  if (g.slots[slot] === g.ball) g.wins++;
  g.at = performance.now();
  g.stage = 'done';
}

function drawShell(ctx, cx, baseY) {
  ctx.beginPath();
  ctx.ellipse(cx, baseY, 46, 42, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = '#545d63';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = T.dim;
  ctx.stroke();
  ctx.lineWidth = 1;
  for (const rx of [30, 14]) {
    ctx.beginPath();
    ctx.ellipse(cx, baseY, rx, 42, 0, Math.PI, 0);
    ctx.stroke();
  }
}

function drawShells(ctx, g, now) {
  panel(ctx, 'Shell game', `${LEVELS[g.level].label}${g.noLook ? ', no look' : ''}  ·  ${g.wins} of ${g.plays} found`);
  // where each shell is right now: x, vertical offset, how far it is lifted, and whether it passes in front
  const shells = [0, 1, 2].map(() => ({ x: 0, dy: 0, lift: 0, front: 0, moving: false }));
  const slots = g.slots.slice();
  if (g.stage === 'mix') {
    let el = now - g.t0;
    if (el < 0) {
      shells[g.ball].lift = clamp01(-el / LOWER_MS);
    } else if (g.noLook) {
      if (el >= BLIND_MS) {
        // shuffled out of sight: the shells look alike, so nothing on screen needs to move
        for (let i = 2; i > 0; i--) {
          const j = rnd(i + 1);
          [slots[i], slots[j]] = [slots[j], slots[i]];
        }
        g.slots = slots.slice();
        g.stage = 'pick';
      }
    } else {
      let i = 0;
      while (i < g.moves.length && el >= g.moves[i].ms) {
        el -= g.moves[i].ms;
        applyMove(slots, g.moves[i]);
        i++;
      }
      if (i >= g.moves.length) {
        g.slots = slots.slice();
        g.stage = 'pick';
      } else {
        poseMove(shells, slots, g.moves[i], el / g.moves[i].ms);
      }
    }
  }
  slots.forEach((shell, s) => { if (!shells[shell].moving) shells[shell].x = SLOT_X[s]; });
  if (g.stage === 'show') shells[g.ball].lift = 1;
  if (g.stage === 'done') {
    const picked = g.slots[g.pick];
    shells[picked].lift = clamp01((now - g.at) / 180);
    if (picked !== g.ball) shells[g.ball].lift = clamp01((now - g.at - 450) / 180);
  }

  const msg = {
    show: g.noLook ? 'The marble goes under, then the shuffle happens out of sight.' : 'Watch the marble.',
    mix: g.noLook ? 'Shuffling where you cannot see…' : 'Keep your eye on it…',
    pick: 'Which shell is it under?',
  }[g.stage] || (g.slots[g.pick] === g.ball ? 'Found it.' : 'Not there.');
  say(ctx, msg, W / 2, 56, W - 40, { align: 'center' });

  ctx.lineWidth = 1;
  ctx.strokeStyle = T.separator;
  ctx.beginPath();
  ctx.moveTo(30, TABLE_Y + 0.5);
  ctx.lineTo(W - 30, TABLE_Y + 0.5);
  ctx.stroke();

  // the marble, seen only while its shell is off the table
  const home = shells[g.ball];
  if (home.lift > 0.02) {
    const mx = home.x, my = TABLE_Y - 13;
    const shade = ctx.createRadialGradient(mx - 4, my - 5, 1, mx, my, 13);
    shade.addColorStop(0, '#ffffff');
    shade.addColorStop(0.25, T.teal);
    shade.addColorStop(1, '#0c5a54');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(mx, my, 13, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const s of [...shells].sort((a, b) => a.front - b.front)) drawShell(ctx, s.x, TABLE_Y + s.dy - s.lift * 50);

  if (g.stage === 'pick') {
    SLOT_X.forEach((cx, slot) => g.zones.push({ x: cx - 50, y: TABLE_Y - 96, w: 100, h: 100, act: () => pickShell(g, slot) }));
    return;
  }
  if (g.stage === 'mix') return;
  // between rounds: how hard the next shuffle is, and whether it is shown at all
  let x = 16;
  for (const [id, L] of Object.entries(LEVELS)) {
    const w = id === 'medium' ? 66 : 52;
    button(ctx, g, x, 248, w, 30, L.label, () => { g.level = id; }, g.level === id);
    x += w + 4;
  }
  button(ctx, g, W - 16 - 78, 248, 78, 30, 'No look', () => { g.noLook = !g.noLook; }, g.noLook);
  if (g.stage === 'show') button(ctx, g, 206, 246, 106, 34, 'Shuffle', () => startMix(g));
  else {
    button(ctx, g, 206, 246, 106, 34, 'Again', () => {
      g.ball = rnd(3);
      g.slots = [0, 1, 2];
      g.pick = -1;
      g.stage = 'show';
    });
  }
}

// ---------- rainbow ----------
// You draw an arc, then guess which of the seven colours it is going to be.
const RAINBOW = [
  { name: 'red', color: '#ff4d3a' },
  { name: 'orange', color: '#ff783e' },
  { name: 'yellow', color: '#e6c14a' },
  { name: 'green', color: '#3ddc6a' },
  { name: 'blue', color: '#4aa3ff' },
  { name: 'indigo', color: '#5a4fe0' },
  { name: 'violet', color: '#9566d6' },
];
const SKY = { x: 16, y: 36, w: W - 32, h: 196 };   // where the arc is drawn

function arcLength(pts) {
  let len = 0;
  for (let i = 2; i < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  return len;
}

function drawRainbow(ctx, g) {
  panel(ctx, 'Rainbow', `${g.wins} of ${g.plays} right`);
  ctx.lineWidth = 1;
  ctx.strokeStyle = T.separator;
  ctx.strokeRect(SKY.x + 0.5, SKY.y + 0.5, SKY.w - 1, SKY.h - 1);

  if (g.stage === 'draw' && !g.pts.length) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(SKY.x, SKY.y, SKY.w, SKY.h);
    ctx.clip();
    ctx.setLineDash([6, 7]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = T.track;
    ctx.beginPath();
    ctx.ellipse(W / 2, SKY.y + SKY.h + 6, 150, 150, 0, Math.PI, 0);
    ctx.stroke();
    ctx.restore();
    say(ctx, 'Draw a rainbow here', W / 2, SKY.y + SKY.h - 40, SKY.w - 20, { color: T.dim, size: 13, align: 'center' });
  }
  if (g.pts.length >= 4) {
    const p = g.pts;
    ctx.save();
    ctx.beginPath();
    ctx.rect(SKY.x, SKY.y, SKY.w, SKY.h);
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length - 2; i += 2) ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
    ctx.lineTo(p[p.length - 2], p[p.length - 1]);
    ctx.lineWidth = 16;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = g.stage === 'done' ? RAINBOW[g.secret].color : T.track;
    ctx.stroke();
    ctx.restore();
  }

  const mid = 262;
  if (g.stage === 'draw') {
    say(ctx, 'Drag inside the box to draw it.', W / 2, mid, W - 40, { color: T.dim, size: 13, align: 'center' });
  } else if (g.stage === 'ask') {
    say(ctx, 'Which colour is it?', W / 2, SKY.y + 20, SKY.w - 20, { align: 'center' });
    RAINBOW.forEach((c, i) => {
      const x = 46 + i * 48, y = 246;
      ctx.fillStyle = c.color;
      ctx.fillRect(x, y, 40, 30);
      g.zones.push({ x, y, w: 40, h: 30, act: () => {
        g.guess = i;
        g.plays++;
        if (i === g.secret) g.wins++;
        g.stage = 'done';
      } });
    });
  } else {
    const name = RAINBOW[g.secret].name;
    say(ctx, g.guess === g.secret ? `Right, it is ${name}.` : `No, it was ${name}. You said ${RAINBOW[g.guess].name}.`, 16, mid, W - 150);
    button(ctx, g, W - 16 - 100, 246, 100, 32, 'Again', () => {
      g.secret = rnd(RAINBOW.length);
      g.pts = [];
      g.guess = -1;
      g.stage = 'draw';
    });
  }
}

// ---------- the widget ----------
export function drawGame(ctx, it, env) {
  const g = game(it);
  const s = it.w / W;
  g.zones = [];
  ctx.save();
  ctx.translate(it.x, it.y);
  ctx.scale(s, s);
  if (g.kind === 'cards') drawCards(ctx, g);
  else if (g.kind === 'shells') drawShells(ctx, g, env.now);
  else drawRainbow(ctx, g);
  ctx.restore();
}

const local = (it, sx, sy) => ({ x: ((sx - it.x) * W) / it.w, y: ((sy - it.y) * W) / it.w });
const inside = (r, p) => p.x >= r.x && p.y >= r.y && p.x <= r.x + r.w && p.y <= r.y + r.h;

// What a point on a game is: 'button' (a click plays), 'draw' (a drag draws) or null (the widget itself).
export function gameZoneAt(it, sx, sy) {
  const g = game(it);
  const p = local(it, sx, sy);
  if (g.kind === 'rainbow' && g.stage === 'draw' && inside(SKY, p)) return 'draw';
  return g.zones.some((z) => inside(z, p)) ? 'button' : null;
}

export function gameClick(it, sx, sy) {
  const g = game(it);
  const p = local(it, sx, sy);
  const zone = g.zones.find((z) => inside(z, p));
  if (!zone) return false;
  zone.act();
  requestRender();
  return true;
}

// Drawing the rainbow's arc: phase is 'start', 'move' or 'end'.
export function gameDrag(it, phase, sx, sy) {
  const g = game(it);
  if (g.kind !== 'rainbow' || g.stage !== 'draw') return;
  const p = local(it, sx, sy);
  const x = Math.max(SKY.x + 8, Math.min(SKY.x + SKY.w - 8, p.x));
  const y = Math.max(SKY.y + 8, Math.min(SKY.y + SKY.h - 8, p.y));
  if (phase === 'start') g.pts = [x, y];
  else {
    const n = g.pts.length;
    if (n && Math.hypot(x - g.pts[n - 2], y - g.pts[n - 1]) >= 2) g.pts.push(x, y);
  }
  if (phase === 'end') {
    if (arcLength(g.pts) >= 60) g.stage = 'ask';
    else g.pts = [];
  }
  requestRender();
}
