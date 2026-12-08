// Projects: new / open / save, Collect All, relinking and image export.
//
// A project is a folder:  <Name>/<Name>.chalk  (+ Video/, Audio/, Images/, Recordings/).
// Media inside the project folder is stored as a relative path, so the folder can be moved.
import { state, api, emit, requestRender, markDirty, setSelection, setView } from './state.js';
import { ask } from './dialog.js';
import { isMedia, reanchorPinned } from './items.js';
import { disposeAllMedia, baseName, retarget } from './media.js';
import { resetHistory, commit } from './history.js';

const norm = (p) => p.replace(/\\/g, '/');
const isAbs = (p) => /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\') || p.startsWith('/');
const dirname = (p) => { const n = norm(p); return n.slice(0, n.lastIndexOf('/')); };
const join = (dir, rel) => norm(dir).replace(/\/$/, '') + '/' + rel;
function relativeInside(dir, file) {
  const d = norm(dir).replace(/\/$/, '') + '/';
  const f = norm(file);
  return f.toLowerCase().startsWith(d.toLowerCase()) ? f.slice(d.length) : null;
}
const projectName = (file) => baseName(file).replace(/\.(chalk|blackboard)$/i, '');
const toast = (msg, extra) => emit('toast', { msg, ...extra });

function serialize(file) {
  const dir = dirname(file);
  return {
    app: 'chalk',
    version: 1,
    name: projectName(file),
    savedAt: new Date().toISOString(),
    view: { ...state.view },
    viewport: { w: state.vw, h: state.vh },
    style: { ...state.style },
    items: state.items.map((it) => {
      if (!isMedia(it)) return it;
      const rel = relativeInside(dir, it.src);
      return rel ? { ...it, src: rel } : it;
    }),
  };
}

function finishLoad() {
  setSelection([]);
  resetHistory();
  state.project.dirty = false;
  api.setDirty(false);
  emit('items');
  emit('project');
  requestRender();
}

// Unsaved work: offer to save it. True when it is fine to go on (saved, or the user chose not to save).
async function settleChanges(title) {
  if (!state.project.dirty) return true;
  const choice = await ask({
    title,
    detail: 'Your changes to “' + state.project.name + '” will be lost if you don’t save them.',
    buttons: [
      { id: 'save', label: 'Save', primary: true },
      { id: 'discard', label: 'Don’t save' },
      { id: 'cancel', label: 'Cancel', cancel: true },
    ],
  });
  if (choice === 'save') return saveProject(false, true);
  return choice === 'discard';
}

export async function newProject() {
  if (!(await settleChanges('Save changes before starting a new board?'))) return;
  disposeAllMedia();
  state.items = [];
  state.project.path = null;
  state.project.name = 'Untitled';
  setView(-state.vw / 2, -state.vh / 2, 1);
  finishLoad();
}

export async function openProject(file) {
  if (!(await settleChanges('Save changes before opening another board?'))) return false;
  try {
    const res = await api.openProject(file || null);
    if (!res) return false;
    const data = res.data;
    if (!data || (data.app !== 'chalk' && data.app !== 'nokk-blackboard') || !Array.isArray(data.items)) {
      throw new Error('This is not a Chalk project.');
    }
    disposeAllMedia();
    const dir = dirname(res.path);
    state.items = data.items.map((it) => (isMedia(it) && !isAbs(it.src) ? { ...it, src: join(dir, it.src) } : it));
    if (data.style) Object.assign(state.style, data.style);
    if (data.viewport) reanchorPinned(data.viewport.w, data.viewport.h, state.vw, state.vh);
    state.project.path = res.path;
    state.project.name = projectName(res.path);
    const v = data.view || { x: 0, y: 0, z: 1 };
    setView(v.x, v.y, v.z);
    finishLoad();
    emit('style');

    const media = state.items.filter(isMedia);
    if (media.length) {
      const found = await api.exists(media.map((m) => m.src));
      const missing = found.filter((ok) => !ok).length;
      if (missing) toast(`${missing} media file${missing > 1 ? 's are' : ' is'} missing. Right-click a placeholder and choose Replace file.`, { timeout: 9000 });
    }
    return true;
  } catch (err) {
    toast('Could not open the project: ' + (err.message || err), { error: true });
    return false;
  }
}

export async function saveProject(saveAs = false, quiet = false) {
  let file = state.project.path;
  if (!file || saveAs) {
    file = await api.chooseProjectPath(state.project.name);
    if (!file) return false;
  }
  try {
    await api.writeProject({ file, text: JSON.stringify(serialize(file)) });
    state.project.path = file;
    state.project.name = projectName(file);
    state.project.dirty = false;
    api.setDirty(false);
    emit('project');
    if (!quiet) toast('Saved ' + state.project.name);
    return true;
  } catch (err) {
    toast('Could not save: ' + (err.message || err), { error: true });
    return false;
  }
}

// Copy every referenced file into the project's Video/, Audio/ and Images/ folders, then save.
export async function collectAll() {
  if (!state.project.path && !(await saveProject(true, true))) return false;
  const media = state.items.filter(isMedia);
  try {
    const res = await api.collect({ projectFile: state.project.path, files: [...new Set(media.map((m) => m.src))] });
    for (const it of media) {
      const to = res.mapping[it.src];
      if (to && norm(to) !== norm(it.src)) retarget(it, to);
    }
    commit();
    await saveProject(false, true);
    const parts = [`Collected ${res.copied} file${res.copied === 1 ? '' : 's'} into the project folder`];
    if (res.already) parts.push(`${res.already} already there`);
    if (res.missing.length) parts.push(`${res.missing.length} missing`);
    toast(parts.join(' · '), {
      action: { label: 'Show folder', fn: () => api.reveal(state.project.path) },
      timeout: 9000,
      error: res.missing.length > 0 && res.copied === 0 && res.already === 0,
    });
    return res;
  } catch (err) {
    toast('Collect All failed: ' + (err.message || err), { error: true });
    return false;
  }
}

export async function relinkItem(it) {
  const file = await api.pickOne(it.type);
  if (!file) return;
  it.src = file;
  it.name = baseName(file);
  commit();
  requestRender();
}

export async function exportPng(board) {
  const blob = await new Promise((resolve) => board.toBlob(resolve, 'image/png'));
  const file = await api.saveBinary({
    data: await blob.arrayBuffer(),
    defaultName: state.project.name + '.png',
    filters: [{ name: 'PNG image', extensions: ['png'] }],
  });
  if (file) toast('Image exported', { action: { label: 'Show in folder', fn: () => api.reveal(file) } });
}

api.onAskClose(async () => {
  if (await settleChanges('Save changes before closing?')) api.closeNow();
});
