# Chalk

A simple instructional board by Nøkk: lay out images, video and audio on an infinite black canvas, draw and point, then record the result with your voice, camera and live subtitles.

## Run

```
npm install
npm start
```

`npm run fetch-model` pre-installs the offline speech model (about 40 MB) used by the Subtitles widget. Without it, the app downloads the model the first time you add that widget.

## Using it

Only the left sidebar is always on screen. Tool options open beside it when you pick a tool there and close when you start working; the grid, the preview window (top right) and the zoom readout show only while you pan or zoom.

| Action | How |
| --- | --- |
| Pan | Hold the middle mouse button and drag, or hold Space and drag, or use the Hand tool (H) |
| Zoom | Mouse wheel (1% to 12800%). Ctrl+0 resets, Shift+1 fits everything |
| Add media | Drag files onto the board, paste, or use the + button |
| Lock a clip in place | Right-click it and choose **Lock position**. A locked video or audio clip plays and pauses on click but cannot be dragged |
| Keep something on screen | Right-click and choose **Pin to screen** |
| Tools | V select, H hand, P pen, M highlighter, G paint bucket, S spray can, E eraser, R / O / L / A shapes, T text, K laser. Pen, highlighter, bucket and spray share one sidebar button; its options list all four |
| Brush size | Hold Alt and drag up or down with the pen, highlighter, spray can or a shape (its line thickness). The pointer stays where it is while the size changes |
| Fill | Paint bucket: click inside a shape or a closed freehand drawing. On a line, text or spray it changes the colour |
| Shapes | Rectangle, ellipse, triangle, line, arrow. **Fill** and **Opacity** are in the shape options |
| Text | Click to type from a point, or drag out a box to get text that wraps to that width. Font size: type it, or drag up and down on the field |
| Colour and size | Click the tool in the sidebar; click it again to close the options. The spray can also has density, speck size and a soft or even edge |
| Options for something selected | Selecting never opens a panel. Click the select button in the sidebar, or right-click the item and choose **Options** |
| Widgets | Sound wave, Camera, Subtitles (sidebar, grid icon). They stay fixed on screen while the board moves |
| Games | Same menu: **Cards** (guess the suit, then the card), **Shell game** (Easy / Medium / Hard, and **No look**, where the shuffle is not shown), **Rainbow** (draw an arc, guess its colour). Click their buttons to play; drag anywhere else on one to move it |
| Apples | Same menu: red, yellow and green apples, ready coloured with a brown stem and green leaf. They are ordinary board items: move, resize, copy or recolour them |
| Snake | Same menu. It follows the pointer and eats what it touches (not widgets or locked items), growing as it goes; each bite is one undo step. Right-click the snake to remove it |
| Record | Record button in the sidebar, or F6 to start and stop. F2 mutes and unmutes the microphone. All three hotkeys (with F12) can be changed in Settings, Hotkeys. The interface is never part of the recording |
| Screenshot | F12 saves a PNG of the board, without the interface, to the project's `Screenshots` folder (`PicturesChalk` before the project is saved) |
| Save | Ctrl+S. **Collect all and save** (menu button near the bottom of the sidebar) copies every referenced file into the project folder |
| Preview window and grid | Sidebar settings: show while moving, always, or never |

## Projects

A project is a folder:

```
My Lesson/
  My Lesson.chalk            layout, drawings, text, widget settings
  Video/  Audio/  Images/    filled by Collect All
  Recordings/                recordings made after the project is saved
  Screenshots/               screenshots taken with F12
```

Media inside the project folder is stored as a relative path, so the folder can be moved or shared.

## Look

Chalk uses the Nøkk palette shared with Web Sampler, Talk Timing and Dead Air: black panels, thin grey borders, square flat controls. Chalk's own colour for anything that is "on" is fuchsia `#e400f5`; selection boxes are light grey so they never match a drawing colour. The colours live in two places that must stay in step: `src/renderer/css/app.css` (interface) and `src/renderer/js/theme.js` (anything drawn on the canvas). Nøkk is named only in the About box.

## Code layout

- `src/main/` — Electron main process: window, file access, project and recording I/O
- `src/renderer/js/` — the app: `render.js` (canvas loop), `tools.js` (pointer input), `draw.js` (items), `media.js`, `audio.js` (mix and microphone), `widgets.js`, `games.js` (cards, shell game, rainbow), `snake.js`, `speech.js` (offline subtitles), `recorder.js`, `project.js`, `ui.js` (sidebar, options panel, menus), `minimap.js` (preview window)
- Fonts are bundled from Fontsource (open-source licences); icons are Lucide (ISC)
