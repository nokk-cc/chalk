// Chalk (by Nøkk) — main process
const { app, BrowserWindow, ipcMain, dialog, protocol, shell, session, nativeTheme, Menu, net } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');

const APP_ROOT = path.join(__dirname, '..', '..');
const RENDERER_DIR = path.join(APP_ROOT, 'src', 'renderer');
const NODE_MODULES = path.join(APP_ROOT, 'node_modules');
const PROJECT_EXT = 'chalk';
const MODEL_FILE = 'vosk-model-small-en-us-0.15.tar.gz';
const MODEL_URL = 'https://ccoreilly.github.io/vosk-browser/models/' + MODEL_FILE;

const MEDIA_EXT = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'],
  video: ['mp4', 'webm', 'mov', 'mkv', 'm4v', 'ogv'],
  audio: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus', 'aif', 'aiff'],
};
const COLLECT_DIR = { image: 'Images', video: 'Video', audio: 'Audio' };

const MIME = {
  html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  bmp: 'image/bmp', avif: 'image/avif', ico: 'image/x-icon',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', ogv: 'video/ogg',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac', aac: 'audio/aac',
  opus: 'audio/ogg', aif: 'audio/aiff', aiff: 'audio/aiff',
  wasm: 'application/wasm', gz: 'application/gzip',
};

// Everything (app files and the user's media) is served from one origin, chalk://app,
// so canvas capture and Web Audio routing are never blocked by cross-origin rules.
protocol.registerSchemesAsPrivileged([{
  scheme: 'chalk',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true, codeCache: true },
}]);

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
nativeTheme.themeSource = 'dark';

// Automated checks keep their settings apart from the real ones.
if (process.env.CHALK_TEST) app.setPath('userData', path.join(app.getPath('temp'), 'chalk-test-data'));

let win = null;
let dirty = false;
let closing = false;

function modelsDir() {
  return path.join(app.getPath('userData'), 'models');
}
function bundledModel() {
  return path.join(APP_ROOT, 'resources', 'models', MODEL_FILE);
}
function modelPath() {
  if (fs.existsSync(bundledModel())) return bundledModel();
  return path.join(modelsDir(), MODEL_FILE);
}

// ---------- protocol ----------
function toWebStream(stream) {
  let done = false;
  return new ReadableStream({
    start(controller) {
      stream.on('data', (chunk) => {
        if (done) return;
        try {
          controller.enqueue(chunk);
          if (controller.desiredSize !== null && controller.desiredSize <= 0) stream.pause();
        } catch { done = true; stream.destroy(); }
      });
      stream.on('end', () => { if (!done) { done = true; try { controller.close(); } catch {} } });
      stream.on('error', (err) => { if (!done) { done = true; try { controller.error(err); } catch {} } });
    },
    pull() { stream.resume(); },
    cancel() { done = true; stream.destroy(); },
  });
}

async function serveFile(filePath, request) {
  let stat;
  try { stat = await fsp.stat(filePath); } catch { return new Response('Not found', { status: 404 }); }
  if (!stat.isFile()) return new Response('Not found', { status: 404 });
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache',
  };
  const range = request.headers.get('range');
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (m && (m[1] || m[2])) {
    let start = m[1] ? parseInt(m[1], 10) : Math.max(0, stat.size - parseInt(m[2], 10));
    let end = m[1] && m[2] ? parseInt(m[2], 10) : stat.size - 1;
    end = Math.min(end, stat.size - 1);
    if (start > end || start >= stat.size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
    headers['Content-Length'] = String(end - start + 1);
    return new Response(toWebStream(fs.createReadStream(filePath, { start, end })), { status: 206, headers });
  }
  headers['Content-Length'] = String(stat.size);
  if (request.method === 'HEAD' || stat.size === 0) return new Response(null, { status: 200, headers });
  return new Response(toWebStream(fs.createReadStream(filePath)), { status: 200, headers });
}

function within(root, target) {
  const rel = path.relative(root, target);
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function handleProtocol(request) {
  const url = new URL(request.url);
  if (url.host !== 'app') return new Response('Not found', { status: 404 });
  const p = decodeURIComponent(url.pathname);
  if (p.startsWith('/_file/')) {
    const file = url.searchParams.get('p');
    if (!file || !path.isAbsolute(file)) return new Response('Bad request', { status: 400 });
    return serveFile(path.normalize(file), request);
  }
  if (p.startsWith('/_nm/')) {
    const target = path.join(NODE_MODULES, p.slice(5));
    if (!within(NODE_MODULES, target)) return new Response('Forbidden', { status: 403 });
    return serveFile(target, request);
  }
  if (p.startsWith('/_models/')) {
    return serveFile(modelPath(), request);
  }
  const target = path.join(RENDERER_DIR, p === '/' ? 'index.html' : p);
  if (!within(RENDERER_DIR, target)) return new Response('Forbidden', { status: 403 });
  return serveFile(target, request);
}

// ---------- window ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1600,
    height: 940,
    minWidth: 900,
    minHeight: 680,
    backgroundColor: '#000000',
    title: `Chalk v${app.getVersion()}`,   // the title bar names the app and its version, nothing else
    icon: path.join(APP_ROOT, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),   // the .ico holds every size Windows asks for
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  // automated checks open the window without taking focus
  win.on('page-title-updated', (e) => e.preventDefault());   // keep that title when the page loads
  win.once('ready-to-show', () => {
    // Chalk opens filling the screen (maximised); automated checks keep the plain window unless they ask for it
    if (!process.env.CHALK_TEST || process.env.CHALK_TEST_MAXIMIZED) win.maximize();
    if (process.env.CHALK_TEST && !process.env.CHALK_TEST_FOCUS) win.showInactive(); else win.show();
  });
  win.loadURL('chalk://app/index.html');

  if (process.env.CHALK_TEST) {
    win.webContents.on('console-message', (e) => console.log(`[console:${e.level}]`, e.message, e.sourceId ? `(${e.sourceId}:${e.lineNumber})` : ''));
  }
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('chalk://app/')) e.preventDefault(); });

  win.on('close', (e) => {
    if (closing || !dirty) return;
    e.preventDefault();
    // Unsaved work: the app asks in its own window (no system message box) and closes itself afterwards.
    if (win.webContents.isCrashed()) { closing = true; win.close(); return; }
    if (win.isMinimized()) win.restore();
    win.show();
    win.webContents.send('app:ask-close');
  });
  win.on('closed', () => { win = null; });
}

function mediaKind(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  for (const kind of Object.keys(MEDIA_EXT)) if (MEDIA_EXT[kind].includes(ext)) return kind;
  return null;
}

// Projects live in their own folder: <Name>/<Name>.chalk, next to Video/, Audio/, Images/.
async function resolveProjectPath(chosen) {
  let file = chosen;
  if (path.extname(file).toLowerCase() !== '.' + PROJECT_EXT) file += '.' + PROJECT_EXT;
  const name = path.basename(file, '.' + PROJECT_EXT);
  const dir = path.dirname(file);
  if (path.basename(dir).toLowerCase() === name.toLowerCase()) return file;
  const projectDir = path.join(dir, name);
  await fsp.mkdir(projectDir, { recursive: true });
  return path.join(projectDir, name + '.' + PROJECT_EXT);
}

async function sameFile(a, b) {
  try {
    const [sa, sb] = await Promise.all([fsp.stat(a), fsp.stat(b)]);
    return sa.size === sb.size && Math.abs(sa.mtimeMs - sb.mtimeMs) < 2000;
  } catch { return false; }
}

async function uniqueTarget(dir, base, src) {
  const ext = path.extname(base);
  const stem = path.basename(base, ext);
  for (let i = 0; i < 1000; i++) {
    const candidate = path.join(dir, i === 0 ? base : `${stem}-${i}${ext}`);
    if (!fs.existsSync(candidate)) return { target: candidate, copy: true };
    if (await sameFile(src, candidate)) return { target: candidate, copy: false };
  }
  throw new Error('Could not find a free file name for ' + base);
}

let recStream = null;
let recPath = null;
let modelDownload = null;

function registerIpc() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    testScript: process.env.CHALK_TEST || null,
  }));
  ipcMain.on('app:open-site', () => { shell.openExternal('https://nokk.cc'); });
  ipcMain.on('app:dirty', (_e, value) => { dirty = !!value; });
  ipcMain.on('app:title', (_e, title) => { if (win) win.setTitle(title); });
  ipcMain.on('app:close-now', () => { closing = true; if (win) win.close(); });

  ipcMain.handle('media:pick', async () => {
    const all = [...MEDIA_EXT.image, ...MEDIA_EXT.video, ...MEDIA_EXT.audio];
    const res = await dialog.showOpenDialog(win, {
      title: 'Add media',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Media', extensions: all },
        { name: 'Images', extensions: MEDIA_EXT.image },
        { name: 'Video', extensions: MEDIA_EXT.video },
        { name: 'Audio', extensions: MEDIA_EXT.audio },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    return res.canceled ? [] : res.filePaths;
  });

  ipcMain.handle('media:pick-one', async (_e, kind) => {
    const res = await dialog.showOpenDialog(win, {
      title: 'Choose replacement file',
      properties: ['openFile'],
      filters: [{ name: 'Media', extensions: MEDIA_EXT[kind] || ['*'] }, { name: 'All files', extensions: ['*'] }],
    });
    return res.canceled ? null : res.filePaths[0];
  });

  ipcMain.handle('file:exists', async (_e, files) => files.map((f) => {
    try { return fs.statSync(f).isFile(); } catch { return false; }
  }));

  ipcMain.handle('file:reveal', (_e, file) => { shell.showItemInFolder(path.normalize(file)); });

  // Pasted images have no path on disk, so they are written to app data first.
  ipcMain.handle('asset:save-pasted', async (_e, { data, ext }) => {
    const dir = path.join(app.getPath('userData'), 'pasted');
    await fsp.mkdir(dir, { recursive: true });
    const safeExt = /^[a-z0-9]{1,5}$/.test(ext) ? ext : 'png';
    const file = path.join(dir, `pasted-${Date.now()}-${Math.floor(Math.random() * 1e6)}.${safeExt}`);
    await fsp.writeFile(file, Buffer.from(data));
    return file;
  });

  ipcMain.handle('file:save-binary', async (_e, { data, defaultName, filters }) => {
    const res = await dialog.showSaveDialog(win, { defaultPath: defaultName, filters });
    if (res.canceled || !res.filePath) return null;
    await fsp.writeFile(res.filePath, Buffer.from(data));
    return res.filePath;
  });

  // ----- projects -----
  ipcMain.handle('project:open', async (_e, file) => {
    if (!file) {
      const res = await dialog.showOpenDialog(win, {
        title: 'Open board',
        properties: ['openFile'],
        filters: [{ name: 'Chalk board', extensions: [PROJECT_EXT, 'blackboard'] }],
      });
      if (res.canceled) return null;
      file = res.filePaths[0];
    }
    const text = await fsp.readFile(file, 'utf8');
    return { path: file, data: JSON.parse(text) };
  });

  ipcMain.handle('project:choose-path', async (_e, suggestedName) => {
    const res = await dialog.showSaveDialog(win, {
      title: 'Save board',
      defaultPath: path.join(app.getPath('documents'), (suggestedName || 'Untitled') + '.' + PROJECT_EXT),
      filters: [{ name: 'Chalk board', extensions: [PROJECT_EXT] }],
    });
    if (res.canceled || !res.filePath) return null;
    return resolveProjectPath(res.filePath);
  });

  ipcMain.handle('project:write', async (_e, { file, text }) => {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    await fsp.writeFile(tmp, text, 'utf8');
    await fsp.rename(tmp, file);
    return file;
  });

  // Collect All: copy every referenced media file into Video/, Audio/ and Images/ beside the project file.
  ipcMain.handle('project:collect', async (_e, { projectFile, files }) => {
    const projectDir = path.dirname(projectFile);
    const result = { mapping: {}, copied: 0, already: 0, missing: [] };
    const seen = new Map();
    for (const src of files) {
      const abs = path.normalize(src);
      const kind = mediaKind(abs);
      if (!kind) continue;
      if (seen.has(abs)) { result.mapping[src] = seen.get(abs); continue; }
      const destDir = path.join(projectDir, COLLECT_DIR[kind]);
      if (within(destDir, abs)) { result.mapping[src] = abs; result.already++; seen.set(abs, abs); continue; }
      if (!fs.existsSync(abs)) { result.missing.push(src); continue; }
      await fsp.mkdir(destDir, { recursive: true });
      const { target, copy } = await uniqueTarget(destDir, path.basename(abs), abs);
      if (copy) {
        await fsp.copyFile(abs, target);
        const st = await fsp.stat(abs);
        await fsp.utimes(target, st.atime, st.mtime);
        result.copied++;
      } else {
        result.already++;
      }
      result.mapping[src] = target;
      seen.set(abs, target);
    }
    return result;
  });

  // ----- recording: chunks are streamed to disk as they arrive -----
  ipcMain.handle('rec:start', async (_e, { projectFile, ext }) => {
    const dir = projectFile
      ? path.join(path.dirname(projectFile), 'Recordings')
      : path.join(app.getPath('videos'), 'Chalk');
    await fsp.mkdir(dir, { recursive: true });
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`;
    recPath = path.join(dir, `Chalk ${stamp}.${ext}`);
    recStream = fs.createWriteStream(recPath);
    return recPath;
  });
  // ----- screenshot: a PNG of the board, in the project's Screenshots folder (or Pictures\Chalk before it is saved) -----
  ipcMain.handle('shot:save', async (_e, { projectFile, data }) => {
    const dir = projectFile
      ? path.join(path.dirname(projectFile), 'Screenshots')
      : path.join(app.getPath('pictures'), 'Chalk');
    await fsp.mkdir(dir, { recursive: true });
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`;
    let file = path.join(dir, `Chalk ${stamp}.png`);
    for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `Chalk ${stamp} (${n}).png`);   // several in one second
    await fsp.writeFile(file, Buffer.from(data));
    return file;
  });
  ipcMain.handle('rec:chunk', (_e, data) => new Promise((resolve, reject) => {
    if (!recStream) return resolve(false);
    recStream.write(Buffer.from(data), (err) => (err ? reject(err) : resolve(true)));
  }));
  ipcMain.handle('rec:stop', () => new Promise((resolve) => {
    if (!recStream) return resolve(null);
    const file = recPath;
    recStream.end(() => resolve(file));
    recStream = null;
  }));

  // ----- offline speech model -----
  ipcMain.handle('model:status', () => ({ installed: fs.existsSync(modelPath()) }));
  ipcMain.handle('model:download', async () => {
    if (fs.existsSync(modelPath())) return true;
    if (modelDownload) return modelDownload;
    modelDownload = (async () => {
      const dir = modelsDir();
      await fsp.mkdir(dir, { recursive: true });
      const target = path.join(dir, MODEL_FILE);
      const tmp = target + '.part';
      const res = await net.fetch(MODEL_URL);
      if (!res.ok) throw new Error('Download failed: HTTP ' + res.status);
      const total = Number(res.headers.get('content-length')) || 0;
      const out = fs.createWriteStream(tmp);
      const reader = res.body.getReader();
      let got = 0;
      let last = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        got += value.length;
        await new Promise((resolve, reject) => out.write(value, (err) => (err ? reject(err) : resolve())));
        const now = Date.now();
        if (win && now - last > 150) { last = now; win.webContents.send('model:progress', total ? got / total : 0); }
      }
      await new Promise((resolve) => out.end(resolve));
      await fsp.rename(tmp, target);
      return true;
    })();
    try { return await modelDownload; } finally { modelDownload = null; }
  });

  // ----- test hooks (only used by automated checks) -----
  ipcMain.handle('test:capture', async (_e, file) => {
    const img = await win.webContents.capturePage();
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, img.toPNG());
    return file;
  });
  ipcMain.handle('test:read-script', async () => {
    const f = process.env.CHALK_TEST;
    return f ? fsp.readFile(f, 'utf8') : null;
  });
  ipcMain.on('test:log', (_e, msg) => { console.log('[test]', msg); });
  // real (trusted) mouse input for the automated checks, e.g. to test holding the pointer in place
  ipcMain.handle('test:input', (_e, ev) => { if (process.env.CHALK_TEST && win) win.webContents.sendInputEvent(ev); });
  ipcMain.on('test:close', () => { if (win) win.close(); });
  ipcMain.on('test:done', (_e, code) => { closing = true; app.exit(code || 0); });
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('chalk', handleProtocol);
  const allowed = new Set(['media', 'mediaKeySystem', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'speaker-selection', 'pointerLock']);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
  registerIpc();
  createWindow();
});

app.on('window-all-closed', () => app.quit());
