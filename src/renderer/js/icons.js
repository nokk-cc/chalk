// Icons come from the bundled Lucide set (ISC licence) and are inlined as SVG.
const NAMES = [
  'mouse-pointer-2', 'hand', 'pen', 'highlighter', 'eraser', 'shapes', 'type', 'sword', 'plus', 'layout-grid',
  'undo-2', 'redo-2', 'video', 'mic', 'mic-off', 'circle', 'square', 'triangle', 'minus', 'move-up-right',
  'zoom-in', 'zoom-out', 'scan', 'map', 'captions', 'audio-lines', 'webcam', 'lock', 'lock-open', 'pin', 'pin-off',
  'trash-2', 'copy', 'play', 'pause', 'volume-2', 'volume-x', 'repeat', 'settings', 'folder-open', 'save',
  'file-plus', 'package', 'chevron-down', 'image-down', 'bold', 'align-left', 'align-center', 'align-right',
  'paint-bucket', 'arrow-up-to-line', 'arrow-down-to-line', 'folder-search', 'replace', 'clipboard-paste', 'check',
  'save-all', 'grid-3x3', 'menu', 'info', 'spray-can', 'italic', 'underline', 'spade', 'shell', 'rainbow', 'apple', 'worm', 'camera',
];

const cache = new Map();

export async function preloadIcons() {
  await Promise.all(NAMES.map(async (name) => {
    try {
      const res = await fetch(`_nm/lucide-static/icons/${name}.svg`);
      const text = await res.text();
      cache.set(name, text.replace(/<!--[\s\S]*?-->/, '').trim());
    } catch { cache.set(name, ''); }
  }));
}

export const icon = (name) => cache.get(name) || '';

export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('i[data-icon]')) el.outerHTML = icon(el.dataset.icon);
}
