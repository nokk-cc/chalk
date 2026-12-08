// Drawing of individual items. The caller sets the transform: world units for
// board items, CSS pixels for pinned ones. env.scale is pixels per unit.
import { strokeGeom, sprayGeom, applePaths, textLines, lineEnds, isLine, fontCss, LINE_H } from './items.js';
import { runtime, baseName } from './media.js';
import { drawWidget } from './widgets.js';
import { T } from './theme.js';

const ACCENT = T.accent;

function placeholder(ctx, it, env, label) {
  const px = 1 / env.scale;
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(it.x, it.y, it.w, it.h);
  ctx.lineWidth = 1 * px;
  ctx.setLineDash([6 * px, 5 * px]);
  ctx.strokeStyle = T.edge;
  ctx.strokeRect(it.x, it.y, it.w, it.h);
  if (!env.mini && it.w * env.scale > 60) {
    const fs = Math.min(14 * px, it.h * 0.4);
    ctx.font = `500 ${fs}px Inter, sans-serif`;
    ctx.fillStyle = T.dim;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, it.x + it.w / 2, it.y + it.h / 2, it.w * 0.9);
  }
  ctx.restore();
}

// fill: true means "the same colour as the outline"; the paint bucket stores a colour of its own.
const fillOf = (it) => (it.fill === true ? it.color : it.fill);

function drawStroke(ctx, it, env) {
  const g = strokeGeom(it);
  ctx.save();
  ctx.translate(it.x, it.y);
  if (it.hl) ctx.globalAlpha = 0.42;
  if (it.fill) {
    ctx.fillStyle = fillOf(it);
    ctx.fill(g.path);
  }
  ctx.strokeStyle = it.color;
  ctx.lineWidth = Math.max(it.size, 0.7 / env.scale);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.stroke(g.path);
  ctx.restore();
}

function drawSpray(ctx, it) {
  ctx.save();
  ctx.translate(it.x, it.y);
  ctx.fillStyle = it.color;
  ctx.fill(sprayGeom(it).path);
  ctx.restore();
}

// The outline of a rectangle, ellipse or triangle, pulled in by `inset` on every side.
// Returns false when nothing is left of it.
function shapePath(ctx, it, inset) {
  ctx.beginPath();
  if (it.shape === 'ellipse') {
    const rx = it.w / 2 - inset, ry = it.h / 2 - inset;
    if (rx <= 0 || ry <= 0) return false;
    ctx.ellipse(it.x + it.w / 2, it.y + it.h / 2, rx, ry, 0, 0, Math.PI * 2);
  } else if (it.shape === 'tri') {
    let pts = [[it.x + it.w / 2, it.y], [it.x + it.w, it.y + it.h], [it.x, it.y + it.h]];
    if (inset > 0) {
      // shrink towards the centre of the inscribed circle, which moves every side in by the same distance
      const [A, B, C] = pts;
      const a = Math.hypot(B[0] - C[0], B[1] - C[1]), b = Math.hypot(C[0] - A[0], C[1] - A[1]), c = Math.hypot(A[0] - B[0], A[1] - B[1]);
      const per = a + b + c;
      const r = per > 0 ? (it.w * it.h) / per : 0;
      if (r <= inset) return false;
      const ix = (a * A[0] + b * B[0] + c * C[0]) / per, iy = (a * A[1] + b * B[1] + c * C[1]) / per;
      const k = (r - inset) / r;
      pts = pts.map(([x, y]) => [ix + (x - ix) * k, iy + (y - iy) * k]);
    }
    ctx.moveTo(pts[0][0], pts[0][1]);
    ctx.lineTo(pts[1][0], pts[1][1]);
    ctx.lineTo(pts[2][0], pts[2][1]);
    ctx.closePath();
  } else {
    if (it.w - inset * 2 <= 0 || it.h - inset * 2 <= 0) return false;
    ctx.rect(it.x + inset, it.y + inset, it.w - inset * 2, it.h - inset * 2);
  }
  return true;
}

function drawShape(ctx, it, env) {
  const alpha = it.opacity ?? 1;
  const width = Math.max(it.size, 0.7 / env.scale);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = it.color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (isLine(it)) {
    const [x1, y1, x2, y2] = lineEnds(it);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    if (it.shape === 'arrow') {
      const len = Math.hypot(x2 - x1, y2 - y1);
      const head = Math.min(len * 0.45, ctx.lineWidth * 4 + 6 / env.scale);
      const ang = Math.atan2(y2 - y1, x2 - x1);
      ctx.moveTo(x2 - head * Math.cos(ang - 0.48), y2 - head * Math.sin(ang - 0.48));
      ctx.lineTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(ang + 0.48), y2 - head * Math.sin(ang + 0.48));
    }
    ctx.stroke();
  } else if (it.shape === 'apple' && it.apple) {
    // a ready-coloured apple: the fruit in its colour, a brown stem and a green leaf
    const { fruit, leaf, stem } = applePaths(it);
    ctx.fillStyle = it.color;
    ctx.fill(fruit);
    ctx.fillStyle = 'rgba(255,255,255,.22)';   // a soft shine, upper left
    ctx.beginPath();
    ctx.ellipse(it.x + it.w * 0.27, it.y + it.h * 0.45, it.w * 0.055, it.h * 0.13, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#8b5a2b';
    ctx.lineWidth = it.w * 0.05;
    ctx.stroke(stem);
    ctx.fillStyle = '#2f9e44';
    ctx.fill(leaf);
  } else if (it.shape === 'apple') {
    const { body, stem } = applePaths(it);
    if (it.fill) {
      ctx.fillStyle = fillOf(it);
      ctx.fill(body);
    }
    if (it.fill && alpha < 1) {
      // see-through: draw only the half of the outline that lies outside the fill, so the two never add up
      const outside = new Path2D();
      outside.rect(it.x - width, it.y - it.h * 0.05 - width, it.w + width * 2, it.h * 1.05 + width * 2);
      outside.addPath(body);
      ctx.save();
      ctx.clip(outside, 'evenodd');
      ctx.stroke(body);
      ctx.restore();
    } else {
      ctx.stroke(body);
    }
    ctx.stroke(stem);
  } else {
    if (it.fill) {
      // A see-through shape keeps its fill clear of the outline: where the two overlapped
      // the colour would add up and show as a darker band inside the edge.
      ctx.fillStyle = fillOf(it);
      if (shapePath(ctx, it, alpha < 1 ? Math.max(0, width / 2 - 0.3 / env.scale) : 0)) ctx.fill();
    }
    shapePath(ctx, it, 0);
    ctx.stroke();
  }
  ctx.restore();
}

// Text is laid out at 100px and scaled, so it stays exact at any zoom level.
function drawText(ctx, it) {
  const k = it.fontSize / 100;
  ctx.save();
  ctx.translate(it.x, it.y);
  ctx.scale(k, k);
  ctx.font = fontCss(it);
  ctx.fillStyle = it.color;
  ctx.textBaseline = 'middle';
  const align = it.align || 'left';
  ctx.textAlign = align;
  const w = it.w / k;
  const tx = align === 'center' ? w / 2 : align === 'right' ? w : 0;
  const lines = textLines(it);
  for (let i = 0; i < lines.length; i++) {
    const y = (i + 0.5) * 100 * LINE_H;
    ctx.fillText(lines[i], tx, y);
    if (it.underline && lines[i]) {
      const lw = ctx.measureText(lines[i]).width;
      const x0 = align === 'center' ? tx - lw / 2 : align === 'right' ? tx - lw : tx;
      ctx.fillRect(x0, y + 41, lw, it.bold ? 8 : 6);
    }
  }
  ctx.restore();
}

function drawImageItem(ctx, it, env) {
  const r = runtime(it);
  if (r.error) return placeholder(ctx, it, env, 'Missing file: ' + baseName(it.src));
  if (!r.ready) return placeholder(ctx, it, env, 'Loading…');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(r.el, it.x, it.y, it.w, it.h);
}

function drawVideo(ctx, it, env) {
  const r = runtime(it);
  if (r.error) return placeholder(ctx, it, env, 'Missing file: ' + baseName(it.src));
  if (!r.ready || r.el.readyState < 2) return placeholder(ctx, it, env, 'Loading…');
  ctx.drawImage(r.el, it.x, it.y, it.w, it.h);
}

const fmt = (s) => {
  if (!isFinite(s)) return '0:00';
  s = Math.max(0, Math.floor(s));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};

function drawAudio(ctx, it, env) {
  const r = runtime(it);
  const h = it.h, w = it.w;
  ctx.save();
  ctx.translate(it.x, it.y);
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.lineWidth = Math.max(h * 0.01, 0.7 / env.scale);
  ctx.strokeStyle = T.edge;
  ctx.stroke();
  if (env.mini) { ctx.restore(); return; }

  const el = r.el;
  const playing = el && !el.paused && !el.ended;
  const pad = h * 0.16;
  const rad = h * 0.24;
  const cx = pad + rad, cy = h / 2;

  // play / pause badge
  ctx.beginPath();
  ctx.arc(cx, cy, rad, 0, Math.PI * 2);
  ctx.fillStyle = r.error ? T.track : ACCENT;
  ctx.fill();
  ctx.fillStyle = '#000';
  ctx.beginPath();
  if (playing) {
    const bw = rad * 0.26, bh = rad * 0.84;
    ctx.rect(cx - bw * 1.5, cy - bh / 2, bw, bh);
    ctx.rect(cx + bw * 0.5, cy - bh / 2, bw, bh);
  } else {
    ctx.moveTo(cx - rad * 0.3, cy - rad * 0.45);
    ctx.lineTo(cx + rad * 0.5, cy);
    ctx.lineTo(cx - rad * 0.3, cy + rad * 0.45);
    ctx.closePath();
  }
  ctx.fill();

  const left = cx + rad + pad * 0.8;
  const right = w - pad;
  const fs = h * 0.15;
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${fs}px Inter, sans-serif`;
  const dur = el && isFinite(el.duration) ? el.duration : 0;
  const cur = el ? el.currentTime : 0;
  const timeText = r.error ? 'Missing file' : `${fmt(cur)} / ${fmt(dur)}`;
  ctx.fillStyle = T.dim;
  ctx.textAlign = 'right';
  ctx.fillText(timeText, right, pad + fs * 0.5);
  const timeW = ctx.measureText(timeText).width;
  ctx.fillStyle = T.text;
  ctx.textAlign = 'left';
  let name = it.name || baseName(it.src);
  const maxName = right - left - timeW - fs;
  if (ctx.measureText(name).width > maxName) {
    while (name.length > 4 && ctx.measureText(name + '…').width > maxName) name = name.slice(0, -1);
    name += '…';
  }
  ctx.fillText(name, left, pad + fs * 0.5);

  // waveform with progress
  const wy = h * 0.62, wh = h * 0.44;
  const progress = dur ? cur / dur : 0;
  const n = 72;
  const step = (right - left) / n;
  const bw = step * 0.55;
  for (const pass of [0, 1]) {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const played = (i + 0.5) / n <= progress;
      if (played !== (pass === 1)) continue;
      const v = r.peaks ? r.peaks[Math.floor((i / n) * r.peaks.length)] : 0.12;
      const bh = Math.max(bw, v * wh);
      ctx.roundRect(left + i * step, wy - bh / 2, bw, bh, bw / 2);
    }
    ctx.fillStyle = pass ? ACCENT : T.edge;
    ctx.fill();
  }
  ctx.restore();
}

export function drawItem(ctx, it, env) {
  switch (it.type) {
    case 'stroke': return drawStroke(ctx, it, env);
    case 'spray': return drawSpray(ctx, it);
    case 'shape': return drawShape(ctx, it, env);
    case 'text': return drawText(ctx, it);
    case 'image': return drawImageItem(ctx, it, env);
    case 'video': return drawVideo(ctx, it, env);
    case 'audio': return drawAudio(ctx, it, env);
    case 'widget': return drawWidget(ctx, it, env);
  }
}
