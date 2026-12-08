// Chalk — renderer entry point.
import * as stateMod from './state.js';
import { state, api, on, setView, requestRender } from './state.js';
import { preloadIcons, hydrateIcons } from './icons.js';
import { loadFonts } from './fonts.js';
import { initRender } from './render.js';
import { initTools } from './tools.js';
import { initMinimap } from './minimap.js';
import { initUI } from './ui.js';
import { initKeys } from './keys.js';
import { syncMedia } from './media.js';
import { syncWidgets } from './widgets.js';
import { resetHistory } from './history.js';

async function boot() {
  await preloadIcons();
  hydrateIcons();
  initRender();
  initTools();
  initMinimap();
  initUI();
  initKeys();

  on('items', syncMedia);
  on('items', syncWidgets);

  setView(-state.vw / 2, -state.vh / 2, 1);   // start with the board's origin in the centre
  resetHistory();
  loadFonts().then(requestRender);

  // automated checks: run a script handed over by the main process
  const info = await api.info();
  if (info.testScript) {
    window.__chalk = {
      state: stateMod,
      actions: await import('./actions.js'),
      media: await import('./media.js'),
      widgets: await import('./widgets.js'),
      tools: await import('./tools.js'),
      games: await import('./games.js'),
      snake: await import('./snake.js'),
      project: await import('./project.js'),
      history: await import('./history.js'),
      speech: await import('./speech.js'),
      recorder: await import('./recorder.js'),
      render: await import('./render.js'),
      audio: await import('./audio.js'),
      items: await import('./items.js'),
      ui: await import('./ui.js'),
    };
    try {
      const code = await api.test.readScript();
      await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    } catch (err) {
      api.test.log('TEST SCRIPT ERROR: ' + (err.stack || err));
      api.test.done(1);
    }
  }
}

window.addEventListener('error', (e) => api.test.log('window error: ' + e.message + ' @ ' + e.filename + ':' + e.lineno));
window.addEventListener('unhandledrejection', (e) => api.test.log('unhandled rejection: ' + (e.reason?.stack || e.reason)));

boot();
