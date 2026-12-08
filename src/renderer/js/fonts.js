// Open-source fonts bundled with the app (via Fontsource, all OFL / Apache licensed).
export const FONTS = [
  { name: 'Open Sans', pkg: 'open-sans', bold: true },
  { name: 'Inter', pkg: 'inter', bold: true },
  { name: 'Roboto', pkg: 'roboto', bold: true },
  { name: 'Montserrat', pkg: 'montserrat', bold: true },
  { name: 'Poppins', pkg: 'poppins', bold: true },
  { name: 'Space Grotesk', pkg: 'space-grotesk', bold: true },
  { name: 'Oswald', pkg: 'oswald', bold: true },
  { name: 'Bebas Neue', pkg: 'bebas-neue', bold: false },
  { name: 'Lora', pkg: 'lora', bold: true },
  { name: 'Playfair Display', pkg: 'playfair-display', bold: true },
  { name: 'Merriweather', pkg: 'merriweather', bold: true },
  { name: 'JetBrains Mono', pkg: 'jetbrains-mono', bold: true },
  { name: 'Caveat', pkg: 'caveat', bold: true },
  { name: 'Permanent Marker', pkg: 'permanent-marker', bold: false },
];

export const fontInfo = (name) => FONTS.find((f) => f.name === name);

function addStylesheet(href) {
  return new Promise((resolve) => {
    if (document.querySelector(`link[href="${href}"]`)) return resolve();
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = link.onerror = () => resolve();
    document.head.append(link);
  });
}

// Canvas text needs the font files in memory before it can draw with them.
export async function loadFonts() {
  await Promise.all(FONTS.flatMap((f) => [
    addStylesheet(`_nm/@fontsource/${f.pkg}/400.css`),
    f.bold ? addStylesheet(`_nm/@fontsource/${f.pkg}/700.css`) : null,
  ]));
  await Promise.all(FONTS.flatMap((f) => [
    document.fonts.load(`400 20px "${f.name}"`).catch(() => {}),
    f.bold ? document.fonts.load(`700 20px "${f.name}"`).catch(() => {}) : null,
  ]));
}
