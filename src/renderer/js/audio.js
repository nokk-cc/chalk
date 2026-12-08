// Audio engine: one AudioContext mixes every clip on the board with the microphone.
//
//   clips ──► master ──► speakers
//                └─────► recDest (recording mix)
//   mic ────► analyser (sound-wave widget)
//      ├────► recDest (never to the speakers, so no feedback)
//      └────► tap worklet (speech recognition)
import { state, emit } from './state.js';

export const ac = new AudioContext({ latencyHint: 'interactive' });
export const master = ac.createGain();
master.connect(ac.destination);
export const recDest = ac.createMediaStreamDestination();
master.connect(recDest);

export const analyser = ac.createAnalyser();
analyser.fftSize = 2048;
analyser.smoothingTimeConstant = 0.78;

const micToRec = ac.createGain();
micToRec.connect(recDest);

export const mic = { status: 'off', error: '', label: '' };   // off | starting | on | error

let stream = null;
let source = null;
let tapNode = null;
let tapReady = null;
const needs = new Set();
const tapListeners = new Set();
let chain = Promise.resolve();

export function resumeAudio() {
  if (ac.state === 'suspended') ac.resume().catch(() => {});
}

export function connectElement(el) {
  try {
    const node = ac.createMediaElementSource(el);
    node.connect(master);
    return node;
  } catch (err) {
    console.warn('Could not route media element', err);
    return null;
  }
}

// The microphone only runs while something needs it (a widget, or a recording).
export function setMicNeed(reason, wanted) {
  if (wanted) needs.add(reason); else needs.delete(reason);
  chain = chain.then(async () => {
    if (needs.size > 0 && !stream) await start();
    else if (needs.size === 0 && stream) stop();
  }).catch((err) => console.warn(err));
  return chain;
}

export function restartMic() {
  chain = chain.then(async () => {
    if (stream || mic.status === 'error') { stop(); if (needs.size > 0) await start(); }
  }).catch((err) => console.warn(err));
  return chain;
}

export function applyMute() {
  if (stream) for (const t of stream.getAudioTracks()) t.enabled = !state.settings.micMuted;
  emit('mic');
}

async function start() {
  mic.status = 'starting';
  mic.error = '';
  emit('mic');
  try {
    resumeAudio();
    const s = state.settings;
    const audio = { echoCancellation: !!s.echoCancellation, noiseSuppression: !!s.noiseSuppression, autoGainControl: false };
    if (s.micId) audio.deviceId = { exact: s.micId };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio });
    } catch (err) {
      if (!s.micId || (err.name !== 'OverconstrainedError' && err.name !== 'NotFoundError')) throw err;
      delete audio.deviceId;           // the saved input is gone: fall back to the system default
      stream = await navigator.mediaDevices.getUserMedia({ audio });
    }
    source = ac.createMediaStreamSource(stream);
    source.connect(analyser);
    source.connect(micToRec);
    if (tapListeners.size) await attachTap();
    mic.label = stream.getAudioTracks()[0]?.label || '';
    mic.status = 'on';
    applyMute();
  } catch (err) {
    stream = null;
    source = null;
    mic.status = 'error';
    mic.error = err.name === 'NotFoundError' ? 'No microphone found' : (err.message || String(err));
  }
  emit('mic');
  emit('devices');
}

function stop() {
  try { source?.disconnect(); } catch {}
  if (stream) for (const t of stream.getTracks()) t.stop();
  stream = null;
  source = null;
  mic.status = 'off';
  emit('mic');
}

async function attachTap() {
  if (!tapReady) tapReady = ac.audioWorklet.addModule('js/tap-worklet.js');
  await tapReady;
  if (!tapNode) {
    tapNode = new AudioWorkletNode(ac, 'tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    const sink = ac.createGain();
    sink.gain.value = 0;
    tapNode.connect(sink);
    sink.connect(ac.destination);
    tapNode.port.onmessage = (e) => { for (const fn of tapListeners) fn(e.data); };
  }
  if (source) source.connect(tapNode);
}

// Receive raw mono Float32Array chunks from the microphone.
export async function addTap(fn) {
  tapListeners.add(fn);
  if (source) await attachTap();
}
export function removeTap(fn) {
  tapListeners.delete(fn);
  if (!tapListeners.size && tapNode && source) { try { source.disconnect(tapNode); } catch {} }
}

const freq = new Uint8Array(analyser.frequencyBinCount);
const time = new Uint8Array(analyser.fftSize);
let stamp = -1;
export function waveData(now) {
  if (stamp !== now) {
    analyser.getByteFrequencyData(freq);
    analyser.getByteTimeDomainData(time);
    stamp = now;
  }
  return { freq, time, binHz: ac.sampleRate / analyser.fftSize };
}

export async function listDevices() {
  let all = [];
  try { all = await navigator.mediaDevices.enumerateDevices(); } catch {}
  const real = (d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications';
  return {
    mics: all.filter((d) => d.kind === 'audioinput' && real(d)),
    cams: all.filter((d) => d.kind === 'videoinput' && real(d)),
  };
}
navigator.mediaDevices?.addEventListener('devicechange', () => emit('devices'));
