// Live speech-to-text for the Subtitles widget. Runs fully offline with Vosk (WebAssembly);
// the English model (about 40 MB) is downloaded once on first use.
import { api, emit, requestRender } from './state.js';
import { ac, addTap, removeTap, setMicNeed } from './audio.js';

const MODEL_URL = new URL('_models/vosk-model-small-en-us-0.15.tar.gz', location.href).href;
const HOLD_MS = 4200;      // how long a line stays after you stop talking
const FADE_MS = 500;
const NOISE = new Set(['the', 'huh', 'a', 'uh']);   // what the small model emits for coughs and clicks

export const speech = {
  status: 'off',           // off | downloading | loading | listening | error
  progress: 0,
  error: '',
  finals: [],
  partial: '',
  updated: 0,
};

let model = null;
let recognizer = null;
let starting = null;
let wanted = false;

function setStatus(status) {
  speech.status = status;
  emit('speech');
  requestRender();
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load the speech engine'));
    document.head.append(s);
  });
}

export function feedSamples(chunk, sampleRate = ac.sampleRate) {
  if (!recognizer) return;
  try { recognizer.acceptWaveformFloat(chunk, sampleRate); } catch (err) { console.warn(err); }
}
const feed = (chunk) => feedSamples(chunk);

const sentence = (t) => t.charAt(0).toUpperCase() + t.slice(1);

function onResult(message) {
  const text = (message.result?.text || '').trim();
  speech.partial = '';
  if (text && !NOISE.has(text)) {
    speech.finals.push({ text: sentence(text), at: performance.now() });
    if (speech.finals.length > 8) speech.finals.shift();
    speech.updated = performance.now();
  }
  requestRender();
}

function onPartial(message) {
  const text = (message.result?.partial || '').trim();
  if (text === speech.partial) return;
  speech.partial = NOISE.has(text) ? '' : text;
  if (speech.partial) speech.updated = performance.now();
  requestRender();
}

async function start() {
  if (starting || recognizer) return;
  starting = (async () => {
    try {
      const st = await api.modelStatus();
      if (!st.installed) {
        speech.progress = 0;
        setStatus('downloading');
        emit('toast', { msg: 'Downloading the offline speech model (about 40 MB, one time)…' });
        await api.modelDownload();
      }
      setStatus('loading');
      if (!window.Vosk) await loadScript('_nm/vosk-browser/dist/vosk.js');
      if (!model) {
        model = await Promise.race([
          window.Vosk.createModel(MODEL_URL),
          new Promise((_, reject) => setTimeout(() => reject(new Error('the speech model took too long to load')), 120000)),
        ]);
      }
      if (!wanted) return;
      recognizer = new model.KaldiRecognizer(ac.sampleRate);
      recognizer.on('result', onResult);
      recognizer.on('partialresult', onPartial);
      await addTap(feed);
      await setMicNeed('speech', true);
      setStatus('listening');
    } catch (err) {
      speech.error = err?.message || String(err);
      setStatus('error');
    }
  })();
  await starting;
  starting = null;
  if (!wanted) stop();
}

function stop() {
  if (starting) return;
  removeTap(feed);
  setMicNeed('speech', false);
  if (recognizer) { try { recognizer.remove(); } catch {} recognizer = null; }
  speech.partial = '';
  speech.finals = [];
  if (speech.status !== 'off') setStatus('off');
}

export function setSpeechWanted(value) {
  if (wanted === value) return;
  wanted = value;
  if (value) start(); else stop();
}

api.onModelProgress((p) => { speech.progress = p; requestRender(); });

// Text to show right now, with a fade-out once speech stops.
export function subtitleNow(now) {
  const age = now - speech.updated;
  if (!speech.updated || age > HOLD_MS + FADE_MS) return { text: '', alpha: 0 };
  const recent = speech.finals.filter((f) => now - f.at < 9000).map((f) => f.text);
  if (speech.partial) recent.push(recent.length ? speech.partial : sentence(speech.partial));
  return { text: recent.join(' '), alpha: age > HOLD_MS ? 1 - (age - HOLD_MS) / FADE_MS : 1 };
}

export function speechStatusText() {
  switch (speech.status) {
    case 'downloading': return `Downloading speech model… ${Math.round(speech.progress * 100)}%`;
    case 'loading': return 'Loading speech model…';
    case 'error': return 'Subtitles unavailable: ' + speech.error;
    default: return '';
  }
}
