// The Nøkk palette (shared with Web Sampler, Talk Timing and Dead Air): black everywhere,
// grey borders, square flat controls. Each Nøkk app has one colour of its own for everything
// that is "on"; Chalk's is fuchsia. Keep these in step with the variables in css/app.css.
export const T = {
  accent: '#e400f5',                    // Chalk's colour (the palette's fuchsia)
  accentWash: 'rgba(228,0,245,.14)',    // the same, as a see-through fill
  text: '#e7e9ea',
  soft: '#c5cacf',
  dim: '#9197a1',
  edge: '#6e7681',
  track: '#3a4046',
  separator: '#22282a',
  red: '#ff4d3a',
  orange: '#ff783e',
  yellow: '#e6c14a',
  green: '#3ddc6a',
  teal: '#2ec4b6',
  blue: '#4aa3ff',
  purple: '#9566d6',
  fuchsia: '#e400f5',
};

// Colours offered for drawing, text and widgets.
export const INK = [T.text, T.red, T.orange, T.yellow, T.green, T.teal, T.blue, T.purple, T.fuchsia];
export const LASER = [T.red, T.green, T.blue, T.fuchsia, T.text];
