// Widgets: screen-pinned overlays (sound wave, camera picture-in-picture, subtitles, and the games).
import { state, uid, requestRender, emit, setSelection, setTool } from './state.js';
import { setMicNeed, waveData, mic } from './audio.js';
import { setSpeechWanted, subtitleNow, speechStatusText } from './speech.js';
import { commit } from './history.js';
import { fontInfo } from './fonts.js';
import { T } from './theme.js';
import { GAMES, GAME_SIZE, drawGame } from './games.js';

export const WIDGETS = {
  wave: { label: 'Sound wave', icon: 'audio-lines' },
  camera: { label: 'Camera', icon: 'webcam' },
  subs: { label: 'Subtitles', icon: 'captions' },
  ...Object.fromEntries(Object.entries(GAMES).map(([id, g]) => [id, { ...g, game: true }])),
};

export function addWidget(kind) {
  const { vw, vh } = state;
  const it = { id: uid(), type: 'widget', widget: kind, pinned: true };
  if (kind === 'wave') {
    Object.assign(it, { w: 320, h: 96, x: 96, y: vh - 96 - 84, style: 'bars', color: T.text });
  } else if (kind === 'camera') {
    Object.assign(it, { w: 320, h: 180, x: vw - 320 - 24, y: vh - 180 - 24, shape: 'rounded', mirror: true, border: true, deviceId: state.settings.camId || '' });
  } else if (kind === 'subs') {
    const existing = state.items.find((x) => x.type === 'widget' && x.widget === 'subs');
    if (existing) { setTool('select'); setSelection([existing.id]); return existing; }
    const w = Math.min(960, vw * 0.62);
    Object.assign(it, { w, h: 120, x: (vw - w) / 2, y: vh - 120 - 84, font: 'Open Sans', fontSize: 34, color: T.text, bg: true });
  }
  if (GAMES[kind]) {
    // games open in the middle; each new one steps aside a little so they do not stack exactly
    const n = state.items.filter((x) => x.type === 'widget' && GAMES[x.widget]).length;
    Object.assign(it, { w: GAME_SIZE.w, h: GAME_SIZE.h, x: (vw - GAME_SIZE.w) / 2 + n * 28, y: (vh - GAME_SIZE.h) / 2 + n * 28 });
  }
  state.items.push(it);
  setTool('select');
  setSelection([it.id]);
  commit();
  requestRender();
  return it;
}

// ---------- cameras ----------
const cams = new Map();   // item id -> { deviceId, video, stream, status, error }

async function startCam(it) {
  const c = { deviceId: it.deviceId || '', video: document.createElement('video'), stream: null, status: 'starting', error: '' };
  cams.set(it.id, c);
  try {
    const video = { width: { ideal: 1280 }, height: { ideal: 720 } };
    if (c.deviceId) video.deviceId = { exact: c.deviceId };
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video });
    } catch (err) {
      if (!c.deviceId || (err.name !== 'OverconstrainedError' && err.name !== 'NotFoundError')) throw err;
      delete video.deviceId;
      stream = await navigator.mediaDevices.getUserMedia({ video });
    }
    if (cams.get(it.id) !== c) { for (const t of stream.getTracks()) t.stop(); return; }
    c.stream = stream;
    c.video.muted = true;
    c.video.playsInline = true;
    c.video.srcObject = stream;
    await c.video.play();
    c.status = 'on';
  } catch (err) {
    c.status = 'error';
    c.error = err.name === 'NotFoundError' ? 'No camera found'
      : err.name === 'NotReadableError' ? 'Camera is in use by another app'
        : (err.message || String(err));
  }
  requestRender();
  emit('devices');
}

function stopCam(id) {
  const c = cams.get(id);
  cams.delete(id);
  if (c?.stream) for (const t of c.stream.getTracks()) t.stop();
  if (c) c.video.srcObject = null;
}

export function syncWidgets() {
  const widgets = state.items.filter((it) => it.type === 'widget');
  setMicNeed('wave', widgets.some((w) => w.widget === 'wave'));
  setSpeechWanted(widgets.some((w) => w.widget === 'subs'));
  const camItems = new Map(widgets.filter((w) => w.widget === 'camera').map((w) => [w.id, w]));
  for (const id of [...cams.keys()]) if (!camItems.has(id)) stopCam(id);
  for (const [id, it] of camItems) {
    const c = cams.get(id);
    if (!c) startCam(it);
    else if (c.deviceId !== (it.deviceId || '')) { stopCam(id); startCam(it); }
  }
  emit('widgets');
}

export const hasWidgets = () => state.items.some((it) => it.type === 'widget');
export const hasCamera = () => state.items.some((it) => it.type === 'widget' && it.widget === 'camera');

// ---------- drawing (screen space) ----------
function note(ctx, it, text) {
  ctx.save();
  ctx.font = '500 13px Inter, sans-serif';
  ctx.fillStyle = T.dim;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, it.x + it.w / 2, it.y + it.h / 2, it.w - 16);
  ctx.restore();
}

function drawWave(ctx, it, env) {
  if (mic.status === 'error') return note(ctx, it, mic.error || 'Microphone unavailable');
  const { freq, time, binHz } = waveData(env.now);
  const cy = it.y + it.h / 2;
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = it.color || '#ffffff';
  if (it.style === 'line') {
    ctx.lineWidth = Math.max(2, it.h * 0.03);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.shadowColor = it.color || '#ffffff';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    const n = 256;
    const stride = Math.floor(time.length / 2 / n);
    for (let i = 0; i <= n; i++) {
      const v = (time[Math.min(time.length - 1, i * stride)] - 128) / 128;
      const edge = Math.sin((i / n) * Math.PI);          // pin the ends to the centre line
      const y = cy + Math.max(-1, Math.min(1, v * 2.2)) * edge * it.h * 0.48;
      const x = it.x + (i / n) * it.w;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else {
    const bw = Math.max(3, Math.min(10, it.h * 0.06));
    const gap = bw * 0.8;
    const n = Math.max(7, Math.floor((it.w + gap) / (bw + gap)));
    const x0 = it.x + (it.w - (n * (bw + gap) - gap)) / 2;
    const lo = 90 / binHz, hi = 4200 / binHz;
    const mid = (n - 1) / 2;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const d = Math.abs(i - mid) / mid;                  // 0 at the centre, 1 at the edges
      const v = freq[Math.round(lo + (hi - lo) * Math.pow(d, 1.5))] / 255;
      const bh = Math.max(bw, Math.pow(v, 1.6) * (1 - d * 0.3) * it.h);
      ctx.roundRect(x0 + i * (bw + gap), cy - bh / 2, bw, bh, bw / 2);
    }
    ctx.fill();
  }
  ctx.restore();
}

function camPath(ctx, it) {
  ctx.beginPath();
  if (it.shape === 'circle') ctx.ellipse(it.x + it.w / 2, it.y + it.h / 2, it.w / 2, it.h / 2, 0, 0, Math.PI * 2);
  else if (it.shape === 'square') ctx.rect(it.x, it.y, it.w, it.h);
  else ctx.roundRect(it.x, it.y, it.w, it.h, Math.min(it.w, it.h) * 0.1);
}

function drawCamera(ctx, it) {
  const c = cams.get(it.id);
  ctx.save();
  camPath(ctx, it);
  ctx.clip();
  ctx.fillStyle = '#000';
  ctx.fillRect(it.x, it.y, it.w, it.h);
  if (c && c.status === 'on' && c.video.readyState >= 2 && c.video.videoWidth) {
    const vw = c.video.videoWidth, vh = c.video.videoHeight;
    const s = Math.max(it.w / vw, it.h / vh);
    const dw = vw * s, dh = vh * s;
    if (it.mirror) {
      ctx.translate(it.x * 2 + it.w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(c.video, it.x + (it.w - dw) / 2, it.y + (it.h - dh) / 2, dw, dh);
  } else {
    note(ctx, it, !c || c.status === 'starting' ? 'Starting camera…' : c.error);
  }
  ctx.restore();
  if (it.border) {
    ctx.save();
    camPath(ctx, it);
    ctx.lineWidth = 3;
    ctx.strokeStyle = T.text;
    ctx.stroke();
    ctx.restore();
  }
}

function wrap(ctx, text, maxW) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > maxW) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export function subsShowing(now) {
  return subtitleNow(now).alpha > 0 || speechStatusText() !== '';
}

function drawSubs(ctx, it, env) {
  const { text, alpha } = subtitleNow(env.now);
  if (!text) {
    const status = speechStatusText();
    if (status) note(ctx, it, status);
    return;
  }
  const fs = it.fontSize || 34;
  const padX = fs * 0.55, padY = fs * 0.28, lineH = fs * 1.28;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `${fontInfo(it.font)?.bold === false ? 400 : 700} ${fs}px "${it.font || 'Open Sans'}", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = wrap(ctx, text, it.w - padX * 2).slice(-2);
  const cx = it.x + it.w / 2;
  const bottom = it.y + it.h - 6;
  const top = bottom - lines.length * lineH - padY * 2;
  if (it.bg) {
    const width = Math.max(...lines.map((l) => ctx.measureText(l).width)) + padX * 2;
    ctx.fillStyle = 'rgba(0,0,0,.72)';
    ctx.beginPath();
    ctx.roundRect(cx - width / 2, top, width, bottom - top, fs * 0.32);
    ctx.fill();
  } else {
    ctx.lineJoin = 'round';
    ctx.lineWidth = fs * 0.16;
    ctx.strokeStyle = 'rgba(0,0,0,.85)';
    lines.forEach((l, i) => ctx.strokeText(l, cx, top + padY + lineH * (i + 0.5)));
  }
  ctx.fillStyle = it.color || '#ffffff';
  lines.forEach((l, i) => ctx.fillText(l, cx, top + padY + lineH * (i + 0.5)));
  ctx.restore();
}

export function drawWidget(ctx, it, env) {
  if (it.widget === 'wave') drawWave(ctx, it, env);
  else if (it.widget === 'camera') drawCamera(ctx, it);
  else if (it.widget === 'subs') drawSubs(ctx, it, env);
  else if (GAMES[it.widget]) drawGame(ctx, it, env);
}
