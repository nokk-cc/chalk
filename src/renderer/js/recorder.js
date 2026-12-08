// Records the board canvas (everything you see except the toolbars) together with
// the audio mix: every playing clip plus the microphone. Chunks stream straight to disk.
import { state, api, emit, clamp } from './state.js';
import { recDest, setMicNeed, resumeAudio } from './audio.js';

export const rec = { active: false, busy: false, startedAt: 0, path: '', mime: '' };

const SIZES = { 720: [1280, 720], 1080: [1920, 1080], 1440: [2560, 1440], 2160: [3840, 2160] };

let recorder = null;
let out = null;
let octx = null;
let stream = null;
let writes = Promise.resolve();

export function pickMime(format) {
  const mp4 = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4'];
  const webm = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const order = format === 'webm' ? [...webm, ...mp4] : [...mp4, ...webm];
  return order.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

// Fit the live canvas into the fixed-size output frame.
function blit(board) {
  const W = out.width, H = out.height;
  const s = Math.min(W / board.width, H / board.height);
  const dw = board.width * s, dh = board.height * s;
  octx.fillStyle = '#000';
  octx.fillRect(0, 0, W, H);
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(board, (W - dw) / 2, (H - dh) / 2, dw, dh);
}

export function recordFrame(board) {
  if (rec.active && out) blit(board);
}

export async function startRecording(board) {
  if (rec.active || rec.busy) return;
  rec.busy = true;
  try {
    resumeAudio();
    await setMicNeed('rec', true);
    const s = state.settings;
    const mime = pickMime(s.recFormat);
    if (!mime) throw new Error('No supported recording format on this system');
    const size = SIZES[s.recRes];
    let source = board;
    if (size) {
      out = document.createElement('canvas');
      out.width = size[0];
      out.height = size[1];
      octx = out.getContext('2d', { alpha: false });
      blit(board);
      source = out;
    } else {
      out = null;
    }
    const fps = Number(s.recFps) || 30;
    stream = source.captureStream(fps);
    for (const t of recDest.stream.getAudioTracks()) stream.addTrack(t);
    const bitrate = clamp(source.width * source.height * 5 * (fps / 30), 4e6, 45e6);
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate, audioBitsPerSecond: 192000 });
    rec.mime = mime;
    rec.path = await api.recStart({ projectFile: state.project.path, ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm' });
    writes = Promise.resolve();
    recorder.ondataavailable = (e) => {
      if (!e.data || !e.data.size) return;
      writes = writes.then(async () => api.recChunk(await e.data.arrayBuffer())).catch((err) => console.warn(err));
    };
    recorder.onerror = (e) => emit('toast', { msg: 'Recording error: ' + (e.error?.message || 'unknown'), error: true });
    recorder.start(1000);
    rec.active = true;
    rec.startedAt = performance.now();
  } catch (err) {
    setMicNeed('rec', false);
    emit('toast', { msg: 'Could not start recording: ' + (err.message || err), error: true });
  } finally {
    rec.busy = false;
    emit('rec');
  }
}

export async function stopRecording() {
  if (!rec.active || rec.busy) return null;
  rec.busy = true;
  let file = null;
  try {
    const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
    recorder.stop();
    await stopped;
    await writes;
    file = await api.recStop();
    for (const t of stream.getVideoTracks()) t.stop();
    emit('toast', { msg: 'Recording saved', action: { label: 'Show in folder', fn: () => api.reveal(file) }, timeout: 9000 });
  } catch (err) {
    emit('toast', { msg: 'Could not finish the recording: ' + (err.message || err), error: true });
  } finally {
    rec.active = false;
    rec.busy = false;
    recorder = null;
    stream = null;
    out = null;
    setMicNeed('rec', false);
    emit('rec');
  }
  return file;
}

// A still of the board exactly as a recording shows it (no interface), saved as a PNG beside
// the project's recordings. Returns the file's path.
export async function takeScreenshot(board) {
  const blob = await new Promise((resolve) => board.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('the board could not be read');
  return api.saveShot({ projectFile: state.project.path, data: await blob.arrayBuffer() });
}

export function toggleRecording(board) {
  return rec.active ? stopRecording() : startRecording(board);
}
