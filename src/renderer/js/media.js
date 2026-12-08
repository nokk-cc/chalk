// Media runtime: the <img>/<video>/<audio> elements behind image, video and audio items.
import { state, uid, requestRender, emit, setSelection, setTool } from './state.js';
import { connectElement, resumeAudio, ac } from './audio.js';
import { commit } from './history.js';

const EXT = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'],
  video: ['mp4', 'webm', 'mov', 'mkv', 'm4v', 'ogv'],
  audio: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus', 'aif', 'aiff'],
};

export function kindOf(file) {
  const ext = file.split('.').pop().toLowerCase();
  for (const kind of Object.keys(EXT)) if (EXT[kind].includes(ext)) return kind;
  return null;
}
export const fileUrl = (p) => '_file/?p=' + encodeURIComponent(p);
export const baseName = (p) => p.replace(/\\/g, '/').split('/').pop();

const runtimes = new Map();   // item id -> runtime

function createRuntime(it) {
  const r = { src: it.src, kind: it.type, el: null, ready: false, error: false, peaks: null };
  if (it.type === 'image') {
    const img = new Image();
    img.onload = () => { r.ready = true; requestRender(); };
    img.onerror = () => { r.error = true; requestRender(); };
    img.src = fileUrl(it.src);
    r.el = img;
    return r;
  }
  const el = document.createElement(it.type === 'video' ? 'video' : 'audio');
  el.preload = 'auto';
  el.playsInline = true;
  el.loop = !!it.loop;
  el.volume = it.volume ?? 1;
  el.muted = !!it.muted;
  el.addEventListener(it.type === 'video' ? 'loadeddata' : 'loadedmetadata', () => { r.ready = true; requestRender(); });
  el.addEventListener('error', () => { r.error = true; requestRender(); });
  for (const evt of ['play', 'pause', 'seeked', 'ended', 'timeupdate', 'volumechange', 'durationchange']) {
    el.addEventListener(evt, () => { requestRender(); emit('media'); });
  }
  el.src = fileUrl(it.src);
  connectElement(el);
  r.el = el;
  if (it.type === 'audio') loadPeaks(r);
  return r;
}

function dispose(r) {
  if (r.el && r.kind !== 'image') {
    try { r.el.pause(); r.el.removeAttribute('src'); r.el.load(); } catch {}
  }
}

export function runtime(it) {
  let r = runtimes.get(it.id);
  if (!r || r.src !== it.src) {
    if (r) dispose(r);
    r = createRuntime(it);
    runtimes.set(it.id, r);
  }
  return r;
}

// Waveform overview for audio cards.
async function loadPeaks(r) {
  try {
    const res = await fetch(fileUrl(r.src));
    if (Number(res.headers.get('content-length')) > 200e6) return;
    const audio = await ac.decodeAudioData(await res.arrayBuffer());
    const N = 220;
    const ch = audio.getChannelData(0);
    const step = Math.max(1, Math.floor(ch.length / N));
    const stride = Math.max(1, Math.floor(step / 256));
    const peaks = new Float32Array(N);
    let max = 0;
    for (let i = 0; i < N; i++) {
      let m = 0;
      const s = i * step;
      for (let j = 0; j < step; j += stride) m = Math.max(m, Math.abs(ch[s + j] || 0));
      peaks[i] = m;
      max = Math.max(max, m);
    }
    if (max > 0) for (let i = 0; i < N; i++) peaks[i] /= max;
    r.peaks = peaks;
    requestRender();
  } catch { /* the card simply shows no waveform */ }
}

// Point an item at a new copy of the same file without reloading the element.
export function retarget(it, src) {
  const r = runtimes.get(it.id);
  if (r) r.src = src;
  it.src = src;
}

export function mediaEl(it) {
  return it && (it.type === 'video' || it.type === 'audio') ? runtime(it).el : null;
}

export function togglePlay(it) {
  const el = mediaEl(it);
  if (!el) return;
  resumeAudio();
  if (el.paused || el.ended) el.play().catch(() => {});
  else el.pause();
}

export function anyPlaying() {
  for (const r of runtimes.values()) {
    if (r.kind !== 'image' && r.el && !r.el.paused && !r.el.ended) return true;
  }
  return false;
}

// Keep elements in step with the item list (after undo, delete, property changes).
export function syncMedia() {
  const live = new Map(state.items.map((it) => [it.id, it]));
  for (const [id, r] of runtimes) {
    if (r.kind === 'image') continue;
    const it = live.get(id);
    if (!it) { if (!r.el.paused) r.el.pause(); continue; }
    r.el.loop = !!it.loop;
    r.el.muted = !!it.muted;
    if (Math.abs(r.el.volume - (it.volume ?? 1)) > 0.001) r.el.volume = it.volume ?? 1;
  }
}

export function disposeAllMedia() {
  for (const r of runtimes.values()) dispose(r);
  runtimes.clear();
}

function probe(r, kind) {
  return new Promise((resolve) => {
    const el = r.el;
    const done = (w, h) => resolve({ w: w || 480, h: h || 270 });
    if (kind === 'audio') return resolve({ w: 380, h: 104 });
    const timer = setTimeout(() => done(0, 0), 8000);
    const finish = (w, h) => { clearTimeout(timer); done(w, h); };
    if (kind === 'image') {
      if (el.complete && el.naturalWidth) return finish(el.naturalWidth, el.naturalHeight);
      el.addEventListener('load', () => finish(el.naturalWidth, el.naturalHeight), { once: true });
      el.addEventListener('error', () => finish(0, 0), { once: true });
    } else {
      if (el.readyState >= 1) return finish(el.videoWidth, el.videoHeight);
      el.addEventListener('loadedmetadata', () => finish(el.videoWidth, el.videoHeight), { once: true });
      el.addEventListener('error', () => finish(0, 0), { once: true });
    }
  });
}

// Add files to the board in a row centred on a screen point (default: viewport centre).
export async function addMediaFiles(paths, sx = state.vw / 2, sy = state.vh / 2) {
  const added = [];
  let skipped = 0;
  for (const p of paths) {
    const kind = kindOf(p);
    if (!kind) { skipped++; continue; }
    const it = { id: uid(), type: kind, src: p, name: baseName(p), x: 0, y: 0, w: 0, h: 0 };
    if (kind !== 'image') { it.loop = false; it.volume = 1; it.muted = false; }
    const size = await probe(runtime(it), kind);
    const maxW = Math.min(state.vw * 0.45, 720), maxH = Math.min(state.vh * 0.5, 480);
    const k = kind === 'audio' ? 1 : Math.min(1, maxW / size.w, maxH / size.h);
    it.w = size.w * k;
    it.h = size.h * k;
    added.push(it);
  }
  if (skipped) emit('toast', { msg: `${skipped} file${skipped > 1 ? 's were' : ' was'} skipped (not an image, video or audio file).` });
  if (!added.length) return [];

  const z = state.view.z;
  const gap = 24;
  const total = added.reduce((sum, it) => sum + it.w, 0) + gap * (added.length - 1);
  let cursor = sx - total / 2;
  for (const it of added) {
    const left = cursor, top = sy - it.h / 2;
    cursor += it.w + gap;
    it.x = state.view.x + left / z;
    it.y = state.view.y + top / z;
    it.w /= z;
    it.h /= z;
    state.items.push(it);
  }
  setTool('select');
  setSelection(added.map((it) => it.id));
  commit();
  requestRender();
  return added;
}
