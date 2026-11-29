// Draws the faint tennis icons in the empty margins either side of the page (wide screens only) and writes
// them into styles.css between the deco:begin and deco:end markers.
//   node tools/side-art.js            regenerate after changing an icon, the mix or the spacing
//   node tools/side-art.js --sheet    also write side-art-sheet.html, every icon large with its name
// Each icon is drawn in chalk outline on a 48×48 grid centred on 0,0 (shown at about 25–40px). They're
// scattered over a repeating tile with a seeded random tilt, size and nudge, so the pattern looks
// hand-thrown but never changes between builds. The left and right margins use different seeds.
const fs = require('fs');
const path = require('path');

const ICONS = {
  ball: `<circle r='14'/><path d='M-10-10c6 4 6 16 0 20M10-10c-6 4-6 16 0 20'/>`,
  racket: `<ellipse cy='-9' rx='11' ry='14'/><path d='M-4-21V3M4-21V3M-10-13H10M-10-5H10' stroke-width='1'/><path d='M-8 2L-2.5 11M8 2L2.5 11'/><rect x='-2.5' y='11' width='5' height='13' rx='2'/>`,
  tin: `<rect x='-10' y='-19' width='20' height='38' rx='4'/><path d='M-10-13H10'/><circle cy='-3' r='5.5' stroke-width='1.3'/><circle cy='9.5' r='5.5' stroke-width='1.3'/>`,
  shoe: `<path d='M-22 7L-21-4Q-17-6-12-5L-4-11Q2-10 8-6L16-2Q23 0 23 5V7Z'/><path d='M-23 7H24L23 11H-22Z'/><path d='M-2-6l3-4M2-4l3-4M6-2l3-4' stroke-width='1.3'/><path d='M15-1.5C14 2 16 6 22 7' stroke-width='1.3'/><path d='M-21 1H-8' stroke-width='1.3'/>`,
  net: `<path d='M-20-16V19M-24 19H-16'/><path d='M-20-12H22V10H-20M-20-9H22' /><path d='M-13-9V10M-6-9V10M1-9V10M8-9V10M15-9V10M-20-3H22M-20 3H22' stroke-width='1'/>`,
  trophy: `<path d='M-11-16H11V-8Q11 3 0 4Q-11 3-11-8Z'/><path d='M-11-12H-16Q-16-3-10-2M11-12H16Q16-3 10-2M0 4V11'/><path d='M-7 11H7V15H-7ZM-10 15H10V19H-10Z'/>`,
  scoreboard: `<rect x='-19' y='-13' width='38' height='26' rx='3'/><path d='M-19 0H19M-6-13V13M6-13V13' stroke-width='1.2'/><path d='M-15-6H-10M15-6H10M-15 7H-10M15 7H10M-2-7H2M-2 6H2'/>`,
  wristband: `<ellipse cy='-6' rx='12' ry='6'/><path d='M-12-6V6A12 6 0 0 0 12 6V-6'/><path d='M-12 0A12 6 0 0 0 12 0' stroke-width='1.2'/>`,
  bottle: `<rect x='-4' y='-22' width='8' height='5' rx='1'/><path d='M-4-17L-8-11V18Q-8 22-4 22H4Q8 22 8 18V-11L4-17'/><path d='M-8-2H8M-8 8H8' stroke-width='1.2'/>`,
  cap: `<path d='M-14 4Q-14-12 1-12Q14-12 14 4Z'/><path d='M-14 4H14Q24 4 25 8H-12Q-14 8-14 4Z'/><path d='M1-12Q-3-4-2 4' stroke-width='1.2'/><circle cx='1' cy='-13' r='1.5'/>`,
  hopper: `<path d='M-14-6H14L11 18H-11Z'/><path d='M-13 2H13M-12 10H12M-5-6L-4 18M5-6L4 18' stroke-width='1'/><path d='M-14-6L-17-18M14-6L17-18'/><circle cx='-7' cy='-10' r='4'/><circle cx='0' cy='-12' r='4'/><circle cx='7' cy='-10' r='4'/>`,
  chair: `<path d='M-10 21L-6-6M10 21L6-6M-9-6H9M-6-6V-19H6V-6'/><path d='M-9 4H9M-8 13H8' stroke-width='1.3'/>`,
  court: `<rect x='-21' y='-13' width='42' height='26'/><path d='M-21-9H21M-21 9H21M-10-9V9M10-9V9M-10 0H10' stroke-width='1.2'/><path d='M0-16V16' stroke-dasharray='2 2'/>`,
  ladder: `<path d='M-8-21V21M8-21V21'/><path d='M-8-14H8M-8-5H8M-8 4H8M-8 13H8'/>`,
  medal: `<path d='M-9-21L-3-7M9-21L3-7M-4-21L0-12L4-21'/><circle cy='5' r='11'/><path d='M0-1l1.8 3.6 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4-2.9-2.8 4-.6z' stroke-width='1.2'/>`,
  stopwatch: `<circle cy='3' r='14'/><path d='M-3-15H3M0-15V-11M10-9L13-12'/><path d='M0 3V-5M0 3L6 6'/>`,
  mountain: `<path d='M-24 12Q-21 6-17-1L-14-6H11L14-3Q19 4 24 12'/><path d='M-24 12H24' stroke-width='1.2'/><path d='M-10-10Q-5-13 0-10Q5-13 10-9' stroke-width='1.2'/>`,
  bounce: `<circle cx='10' cy='-8' r='9'/><path d='M3.5-14c3.5 2.5 3.5 9 0 12M16.5-14c-3.5 2.5-3.5 9 0 12' stroke-width='1.2'/><path d='M-22-16Q-12 14-4 16Q2 10 4 2' stroke-dasharray='3 3' stroke-width='1.3'/><path d='M-9 18H1' stroke-width='1.3'/>`,
};
// Balls turn up more often than anything else, as on a court.
const MIX = [...Object.keys(ICONS), 'ball', 'ball', 'racket'];

function rng(seed) { // mulberry32: the same seed gives the same pattern every build
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// A 256×360 tile of 24 icons: every other row shifted half a cell, each icon nudged, tilted and sized at
// random. An icon that crosses the tile's edge is drawn again on the opposite side, so the repeat is seamless.
const COLS = 4, ROWS = 6, CELL_W = 64, CELL_H = 60, W = COLS * CELL_W, H = ROWS * CELL_H;
function tile(seed) {
  const r = rng(seed);
  const order = MIX.map(k => [r(), k]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const cells = [];
  for (let i = 0; i < COLS * ROWS; i++) {
    const row = Math.floor(i / COLS);
    const cx = (i % COLS + .5 + (row % 2) * .5) * CELL_W + (r() - .5) * 22;
    const cy = (row + .5) * CELL_H + (r() - .5) * 20;
    const a = Math.round((r() - .5) * 110), s = (.5 + r() * .38).toFixed(2);
    const icon = ICONS[order[i % order.length]];
    for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) {
      const x = cx + dx, y = cy + dy;
      if (x < -28 || x > W + 28 || y < -28 || y > H + 28) continue;
      cells.push(`<g transform='translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${a}) scale(${s})'>${icon}</g>`);
    }
  }
  return `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}' fill='none' stroke='rgb(241,227,194)' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'>${cells.join('')}</svg>`;
}
const uri = s => `url("data:image/svg+xml,${encodeURIComponent(s.replace(/\s+/g, ' ')).replace(/'/g, '%27')}")`;

const css = `/* deco:begin (generated by tools/side-art.js: change the icons there, then re-run it) */
/* Faint tennis icons scattered in chalk across the empty margins either side of the page, on wide screens
   only. Fixed, so they stay put while the page scrolls, and above the header and menu bar, whose margins
   are empty too; they never reach the 980px column and take no clicks. */
@media (min-width: 1200px) {
  body::before, body::after { content: ""; position: fixed; z-index: 6; top: 0; bottom: 0; width: calc((100vw - 980px) / 2); pointer-events: none;
    background-repeat: repeat; background-size: ${COLS * CELL_W}px ${ROWS * CELL_H}px; opacity: .085; }
  body::before { left: 0; background-image: ${uri(tile(7))}; background-position: right top; }
  body::after { right: 0; background-image: ${uri(tile(31))}; background-position: left 40px; }
}
/* deco:end */`;

const FILE = path.join(__dirname, '..', 'styles.css');
const raw = fs.readFileSync(FILE, 'utf8'); const crlf = raw.includes('\r\n');
let s = raw.replace(/\r\n/g, '\n');
s = s.includes('/* deco:begin') ? s.replace(/\/\* deco:begin[\s\S]*?\/\* deco:end \*\//, css) : s.replace(/\n*$/, '\n\n' + css + '\n');
fs.writeFileSync(FILE, crlf ? s.replace(/\n/g, '\r\n') : s);
console.log(`Side art updated: ${Object.keys(ICONS).length} icons, ${COLS * ROWS} per tile.`);

if (process.argv.includes('--sheet')) {
  const cards = Object.entries(ICONS).map(([k, v]) => `<figure><svg viewBox='-26 -26 52 52' fill='none' stroke='#f1e3c2' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'>${v}</svg><figcaption>${k}</figcaption></figure>`).join('');
  const out = process.argv[process.argv.indexOf('--sheet') + 1] || 'side-art-sheet.html';
  fs.writeFileSync(out, `<!doctype html><meta charset="utf-8"><title>Side art icons</title><style>body{margin:0;padding:24px;background:#10251a;color:#f1e3c2;font:14px system-ui}div{display:grid;grid-template-columns:repeat(6,120px);gap:16px}figure{margin:0;text-align:center}svg{width:96px;height:96px}</style><div>${cards}</div>`);
  console.log('Icon sheet:', out);
}
