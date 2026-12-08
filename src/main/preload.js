const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('chalk', {
  info: invoke('app:info'),
  setDirty: (v) => ipcRenderer.send('app:dirty', v),
  setTitle: (t) => ipcRenderer.send('app:title', t),
  closeNow: () => ipcRenderer.send('app:close-now'),
  openSite: () => ipcRenderer.send('app:open-site'),
  onAskClose: (fn) => ipcRenderer.on('app:ask-close', () => fn()),

  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  pickMedia: invoke('media:pick'),
  pickOne: invoke('media:pick-one'),
  exists: invoke('file:exists'),
  reveal: invoke('file:reveal'),
  savePasted: invoke('asset:save-pasted'),
  saveBinary: invoke('file:save-binary'),

  openProject: invoke('project:open'),
  chooseProjectPath: invoke('project:choose-path'),
  writeProject: invoke('project:write'),
  collect: invoke('project:collect'),

  recStart: invoke('rec:start'),
  recChunk: invoke('rec:chunk'),
  recStop: invoke('rec:stop'),
  saveShot: invoke('shot:save'),

  modelStatus: invoke('model:status'),
  modelDownload: invoke('model:download'),
  onModelProgress: (fn) => ipcRenderer.on('model:progress', (_e, p) => fn(p)),

  test: {
    capture: invoke('test:capture'),
    input: invoke('test:input'),
    readScript: invoke('test:read-script'),
    log: (m) => ipcRenderer.send('test:log', String(m)),
    close: () => ipcRenderer.send('test:close'),
    done: (code) => ipcRenderer.send('test:done', code),
  },
});
