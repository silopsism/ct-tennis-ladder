// Badge medals, drawn as SVG. The frame says how rare a badge is, the way collectible card games do it: each
// step up is a richer metal and more frame, and the rarest breaks out of the circle altogether.
//   Club        bronze coin with a notched edge                                         (a common card)
//   Challenger  silver, milled edge and rivets, three tennis balls side by side below     (rare)
//   Masters     gold, small compass points behind, gold ribbons hanging from the rim     (epic)
//   Limited     one-offs for special occasions, off the ladder of rarity altogether: a pearl rosette edge
//   Edition     in rainbow holographic foil, a foil sheen over the art, a small star seal below
//   Grand Slam  gilding all round, Hearthstone-legendary style and not symmetrical:      (legendary)
//               scrolls, wings of gold leaves up both sides, a pearl ring, a star (once ever) or crown (held)
//               off to one side on top, an orange gem in a scrolled setting, a tennis ball shooting out with
//               its comet trail, and a foil sheen moving over the art.
// The middle is the badge's artwork: an SVG (b.art: /badge-art/<id>.svg, or b.artSvg: inline content drawn in
// a 100×100 box), or the badge's initials until it has some.
//
// Sizes: `size` is the width of a plain coin in pixels; the grander tiers are drawn bigger around the same coin.
(function (root) {
'use strict';

let seq = 0;
const C = { x: 100, y: 100 };
const TIERS = {
  club: { label: 'Club', metal: ['#f8d2a2', '#c98a55', '#6e4122', '#e3ab78'], edge: '#3d230e', box: [40, 40, 120, 124], ring: 56 },
  challenger: { label: 'Challenger', metal: ['#ffffff', '#cdd6dc', '#76848d', '#eef3f5'], edge: '#323b42', box: [38, 38, 124, 138], ring: 58 },
  masters: { label: 'Masters', metal: ['#fff5c8', '#e4bf63', '#8a6418', '#f7de90'], edge: '#4d360b', box: [24, 26, 152, 154], ring: 58 },
  slam: { label: 'Grand Slam', metal: ['#fffbe2', '#f2d06a', '#946c10', '#ffeaa2'], edge: '#3e2c08', gem: ['#fff0b8', '#ff8a1f', '#8f3300'], box: [0, 0, 200, 200], ring: 60 },
  special: { label: 'Limited Edition', metal: ['#ffffff', '#ebe6f6', '#9c97bc', '#f6f2ff'], edge: '#4a4668', box: [28, 28, 144, 150], ring: 58 },
};
const f = v => (Math.round(v * 10) / 10).toString();
const at = (r, deg, c = C) => [c.x + r * Math.cos(deg * Math.PI / 180), c.y + r * Math.sin(deg * Math.PI / 180)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = name => String(name || '').replace(/^the\s+/i, '').split(/[\s-]+/).filter(w => /^[a-z]/i.test(w)).slice(0, 2).map(w => w[0].toUpperCase()).join('');
const line = pts => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join(' ');

function defs(u, t) {
  const [a, b, c, d] = t.metal;
  return `<linearGradient id="m${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".38" stop-color="${b}"/><stop offset=".7" stop-color="${c}"/><stop offset="1" stop-color="${d}"/></linearGradient>
    <linearGradient id="r${u}" x1="1" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${a}"/><stop offset=".4" stop-color="${b}"/><stop offset=".75" stop-color="${c}"/><stop offset="1" stop-color="${d}"/></linearGradient>
    <linearGradient id="gd${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3bd"/><stop offset=".45" stop-color="#e2b84f"/><stop offset="1" stop-color="#8a6212"/></linearGradient>
    <radialGradient id="b${u}" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#fbffc4"/><stop offset=".55" stop-color="#d9e64a"/><stop offset="1" stop-color="#7f8f0c"/></radialGradient>
    <radialGradient id="v${u}" cx=".5" cy=".45" r=".6"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient>` +
    (t.gem ? `<radialGradient id="g${u}" cx=".38" cy=".32" r=".8"><stop offset="0" stop-color="${t.gem[0]}"/><stop offset=".45" stop-color="${t.gem[1]}"/><stop offset="1" stop-color="${t.gem[2]}"/></radialGradient>` : '');
}

// ---------- pieces ----------

// A cut gem in a metal setting, centred on (x, y).
function gem(u, t, x, y, s) {
  const pts = [[0, -1], [0.72, -0.28], [0.72, 0.4], [0, 1.05], [-0.72, 0.4], [-0.72, -0.28]].map(([a, b]) => `${f(x + a * s)},${f(y + b * s)}`).join(' ');
  return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s * 1.32)}" fill="url(#m${u})" stroke="${t.edge}" stroke-width="1.2"/>
    <polygon points="${pts}" fill="url(#g${u})" stroke="${t.gem[2]}" stroke-width="1"/>
    <polygon points="${f(x)},${f(y - s)} ${f(x + 0.72 * s)},${f(y - 0.28 * s)} ${f(x)},${f(y + 0.1 * s)} ${f(x - 0.72 * s)},${f(y - 0.28 * s)}" fill="#fff" opacity=".35"/>
    <circle cx="${f(x - 0.3 * s)}" cy="${f(y - 0.45 * s)}" r="${f(s * 0.16)}" fill="#fff" opacity=".85"/>`;
}

// A tennis ball, centred on (x, y).
function ball(u, x, y, r, edge = '#2f3a05') {
  return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="url(#b${u})" stroke="${edge}" stroke-width="${f(r * 0.14)}"/>
    <path d="M${f(x - r * 0.72)} ${f(y - r * 0.5)} Q${f(x + r * 0.08)} ${f(y)} ${f(x - r * 0.4)} ${f(y + r * 0.8)} M${f(x + r * 0.76)} ${f(y - r * 0.6)} Q${f(x + r * 0.12)} ${f(y + r * 0.05)} ${f(x + r * 0.7)} ${f(y + r * 0.7)}" fill="none" stroke="#fffbe8" stroke-width="${f(r * 0.16)}" stroke-linecap="round"/>`;
}

// Gilding. Gold wire: a dark edge, the gold, and a thin highlight, so a single path reads as cast metal.
const wire = (d, w) => `<path d="${d}" fill="none" stroke="#3e2c08" stroke-width="${w + 1.8}" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="${d}" fill="none" stroke="#e5bd57" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="${d}" fill="none" stroke="#fff4c4" stroke-width="${f(w * 0.3)}" stroke-linecap="round" opacity=".8"/>`;
// A gold leaf, from (x, y) pointing along `rot` degrees.
const leaf = (u, x, y, rot, len = 12) => `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(rot)})"><path d="M0 0 C${f(len * 0.3)} ${f(-len * 0.34)} ${f(len * 0.72)} ${f(-len * 0.3)} ${f(len)} 0 C${f(len * 0.72)} ${f(len * 0.3)} ${f(len * 0.3)} ${f(len * 0.34)} 0 0Z" fill="url(#gd${u})" stroke="#3e2c08" stroke-width=".9"/><path d="M1 0 L${f(len * 0.8)} 0" stroke="#3e2c08" stroke-opacity=".5" stroke-width=".6"/></g>`;
// A scroll: a stem that sweeps out and curls under, with a second curl hanging below and leaves along it.
// Drawn from (0, 0) heading right; placed with translate, rotate, and a flip for the mirror image.
const SCROLL = 'M0 0 C10 -7 26 -5 31 7 C35 17 28 26 20 23 C14 21 15 13 21 14';
const TAIL = 'M31 7 C37 18 35 31 25 36 C19 39 15 33 20 31';
function scroll(u, x, y, rot, s = 1, flip = 1, tail = true) {
  return `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(rot)}) scale(${f(s * flip)} ${f(s)})">
    ${tail ? wire(TAIL, 2.2) : ''}${wire(SCROLL, 3)}
    ${leaf(u, 5, -3, -28, 11)}${leaf(u, 15, -6, -6, 10)}${leaf(u, 29, 0, 62, 9)}${tail ? leaf(u, 34, 22, 105, 9) : ''}</g>`;
}

// A gold chain hanging from p0 to p1 along a curve pulled towards `pull`: oval links, alternately flat and edge on.
function chain(u, p0, p1, pull) {
  const pt = t => [0, 1].map(i => (1 - t) * (1 - t) * p0[i] + 2 * (1 - t) * t * pull[i] + t * t * p1[i]);
  let len = 0, prev = p0;
  for (let i = 1; i <= 40; i++) { const p = pt(i / 40); len += Math.hypot(p[0] - prev[0], p[1] - prev[1]); prev = p; }
  const n = Math.max(3, Math.round(len / 5.2));
  let s = '';
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, [x, y] = pt(t), [x2, y2] = pt(Math.min(1, t + 0.01)), [x1, y1] = pt(Math.max(0, t - 0.01));
    const rot = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI, flat = i % 2 === 0;
    s += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="3.4" ry="${flat ? 2.1 : 0.9}" transform="rotate(${f(rot)} ${f(x)} ${f(y)})" fill="none" stroke="#3e2c08" stroke-width="2.4"/>
      <ellipse cx="${f(x)}" cy="${f(y)}" rx="3.4" ry="${flat ? 2.1 : 0.9}" transform="rotate(${f(rot)} ${f(x)} ${f(y)})" fill="none" stroke="#e5bd57" stroke-width="1.2"/>`;
  }
  return s;
}

// A gold ribbon hanging from (x, y), `len` long and `w` wide, swaying sideways by `sway`, with a twist at `twist`
// (part of the way down: the back of the ribbon shows below it) and a forked end.
function goldRibbon(u, x, y, len, w, sway, twist, behind) {
  const N = 30, L = [], Rt = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, cx = x + sway * Math.sin(t * Math.PI * 1.3), cy = y + len * t;
    const half = (w / 2) * (0.18 + 0.82 * Math.min(1, Math.abs(t - twist) * 4.5));
    L.push([cx - half, cy]); Rt.push([cx + half, cy]);
  }
  const k = Math.round(twist * N);
  const face = (a, b, end) => {
    let d = line(L.slice(a, b + 1));
    if (end) {
      // the forked end: the two outer corners hang lower than the middle
      const [lx, ly] = L[b], [rx, ry] = Rt[b], mx = (lx + rx) / 2;
      d += ` L${f(lx)} ${f(ly + w * 0.55)} L${f(mx)} ${f(ly - w * 0.15)} L${f(rx)} ${f(ry + w * 0.55)}`;
    }
    return `${d} ${line(Rt.slice(a, b + 1).reverse()).replace(/^M/, 'L')} Z`;
  };
  const mid = (a, b) => line(L.slice(a, b + 1).map(([lx, ly], i) => [(lx + Rt[a + i][0]) / 2, ly]));
  const front = behind ? `url(#r${u})` : `url(#gd${u})`, back = behind ? '#9a7420' : '#b48a2a';
  return `<g opacity="${behind ? 0.9 : 1}"><path d="${face(0, k)}" fill="${front}" stroke="#3e2c08" stroke-width="1" stroke-linejoin="round"/>
    <path d="${face(k, N, true)}" fill="${back}" stroke="#3e2c08" stroke-width="1" stroke-linejoin="round"/>
    <path d="${mid(1, k - 2)}" fill="none" stroke="#fff4c4" stroke-width=".9" opacity=".75"/>
    <path d="${mid(k + 2, N - 1)}" fill="none" stroke="#e5bd57" stroke-width=".8" opacity=".6"/></g>`;
}

// Compass points behind the coin: long to north, east, south and west, short between, curved valleys.
function compass(u, t, big, small) {
  const valley = 55, pts = [];
  for (let k = 0; k < 16; k++) pts.push(at(k % 4 === 0 ? big : k % 2 === 0 ? small : valley, -90 + k * 22.5));
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let k = 1; k <= 16; k++) { const p = pts[k % 16], q = at(valley - 6, -90 + (k - 0.5) * 22.5); d += ` Q${f(q[0])} ${f(q[1])} ${f(p[0])} ${f(p[1])}`; }
  let s = `<path d="${d} Z" fill="url(#m${u})" stroke="${t.edge}" stroke-width="1.5" stroke-linejoin="round"/>`;
  // a raised line down the middle of each long point
  for (let k = 0; k < 4; k++) { const [x1, y1] = at(big - 3, k * 90 - 90), [x2, y2] = at(58, k * 90 - 90); s += `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="#fff" stroke-opacity=".45" stroke-width="1.2"/>`; }
  return s;
}

// The coin: outer metal (round, or notched like a coin's edge), an inner bevel the other way round, the art well.
function coin(u, t, outer, notched) {
  const inner = outer - 6, well = outer - 11;
  let rim;
  if (notched) {
    const pts = [];
    for (let k = 0; k < 120; k++) pts.push(at(k % 2 ? outer - 2.4 : outer, k * 3));
    rim = `<path d="${line(pts)} Z" fill="url(#m${u})" stroke="${t.edge}" stroke-width="1.1" stroke-linejoin="round"/>`;
  } else {
    rim = `<circle cx="${C.x}" cy="${C.y}" r="${outer}" fill="url(#m${u})" stroke="${t.edge}" stroke-width="1.5"/>`;
  }
  let s = `<circle cx="${C.x}" cy="${C.y + 3}" r="${outer + 1}" fill="#000" opacity=".35"/>${rim}
    <circle cx="${C.x}" cy="${C.y}" r="${outer - (notched ? 3.6 : 1.2)}" fill="none" stroke="#fff" stroke-opacity=".35"/>`;
  if (!notched) {
    // a milled edge: fine ticks round the outer ring
    for (let k = 0; k < 72; k++) { const [x1, y1] = at(outer - 0.5, k * 5), [x2, y2] = at(outer - 4, k * 5); s += `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${t.edge}" stroke-opacity=".45" stroke-width=".9"/>`; }
  }
  s += `<circle cx="${C.x}" cy="${C.y}" r="${inner}" fill="url(#r${u})" stroke="${t.edge}" stroke-opacity=".6"/>
    <circle cx="${C.x}" cy="${C.y}" r="${well}" fill="#0d1f15" stroke="${t.edge}" stroke-width="1.5"/>`;
  return s;
}

function art(u, b, r) {
  const box = `x="${C.x - r}" y="${C.y - r}" width="${2 * r}" height="${2 * r}"`;
  const inner = b.artSvg ? `<svg ${box} viewBox="0 0 100 100">${b.artSvg}</svg>`
    : b.art ? `<image href="/badge-art/${esc(b.art)}.svg" ${box}/>`
      : `<rect ${box} fill="#1c4430"/><text x="${C.x}" y="${C.y + 10}" text-anchor="middle" font-family="Libre Caslon Text, Georgia, serif" font-size="30" font-weight="700" fill="#fff8ee">${esc(initials(b.name))}</text>`;
  return `<clipPath id="c${u}"><circle cx="${C.x}" cy="${C.y}" r="${r}"/></clipPath><g clip-path="url(#c${u})">${inner}<circle cx="${C.x}" cy="${C.y}" r="${r}" fill="url(#v${u})"/></g>
    <circle cx="${C.x}" cy="${C.y}" r="${r}" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="2"/>`;
}

// Grand Slam: a ball shooting out of the frame, its comet trail sweeping up from the lower left and over the top.
function comet(u) {
  const band = (mid, from, to, thin, wide) => {
    const outer = [], inner = [];
    for (let i = 0; i <= 48; i++) {
      const t = i / 48, a = from + (to - from) * t, w = thin + (wide - thin) * Math.pow(t, 1.3), m = mid + 10 * Math.pow(t, 3);
      outer.push(at(m + w / 2, a)); inner.push(at(m - w / 2, a));
    }
    return `${line(outer)} ${line(inner.reverse()).replace(/^M/, 'L')} Z`;
  };
  const [bx, by] = at(78, 318);
  return `<path d="${band(80, 205, 306, 0.8, 7)}" fill="url(#t${u})" stroke="#0b1f3a" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="${band(66, 150, 314, 1.5, 18)}" fill="url(#t${u})" stroke="#0b1f3a" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="${band(66.5, 205, 310, 0.5, 4)}" fill="#fbffc4" opacity=".7"/>
    ${ball(u, bx, by, 17, '#0b1f3a')}`;
}

function crest(u, t, kind) {
  const [x, y] = at(70, 250);
  const leaves = `${leaf(u, -10, 6, 200, 15)}${leaf(u, -12, 2, 222, 13)}${leaf(u, 10, 6, -20, 15)}${leaf(u, 12, 2, -42, 13)}`;
  if (kind === 'crown') {
    return `<g transform="translate(${f(x)} ${f(y)}) rotate(-12)">${leaves}
      <path d="M-17 8 L-19 -9 L-9 -1 L0 -15 L9 -1 L19 -9 L17 8 Z" fill="url(#m${u})" stroke="${t.edge}" stroke-width="1.5" stroke-linejoin="round"/>
      <rect x="-17" y="6" width="34" height="6" rx="1.5" fill="url(#r${u})" stroke="${t.edge}" stroke-width="1.2"/>
      <circle cx="0" cy="-15" r="2.6" fill="url(#g${u})"/><circle cx="-19" cy="-9" r="2.2" fill="url(#g${u})"/><circle cx="19" cy="-9" r="2.2" fill="url(#g${u})"/></g>`;
  }
  const star = [];
  for (let k = 0; k < 10; k++) { const [sx, sy] = at(k % 2 ? 7.5 : 18, -90 + k * 36, { x: 0, y: 0 }); star.push(`${f(sx)},${f(sy)}`); }
  return `<g transform="translate(${f(x)} ${f(y)}) rotate(-12)">${leaves}<polygon points="${star.join(' ')}" fill="url(#m${u})" stroke="${t.edge}" stroke-width="1.5" stroke-linejoin="round"/>
    <circle cx="0" cy="0" r="4.2" fill="url(#g${u})"/></g>`;
}

// ---------- the medal ----------

function draw(b, size = 64) {
  const tier = TIERS[b.tier] ? b.tier : 'club', t = TIERS[tier], u = `${++seq}`, R = t.ring;
  let d = defs(u, t), s = '';
  if (tier === 'masters') {
    s += compass(u, t, 68, 61);
  }
  if (tier === 'special') {
    d += `<linearGradient id="hol${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff9ad5"/><stop offset=".25" stop-color="#ffd36e"/><stop offset=".5" stop-color="#9cf2a0"/><stop offset=".75" stop-color="#7ad7ff"/><stop offset="1" stop-color="#c79bff"/></linearGradient>
      <linearGradient id="s${u}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
    // the rosette: a ring of holographic petals behind the coin
    for (let k = 0; k < 20; k++) { const [x, y] = at(R + 3, k * 18); s += `<circle cx="${f(x)}" cy="${f(y)}" r="9.5" fill="url(#hol${u})" stroke="${t.edge}" stroke-width="1"/>`; }
    for (let k = 0; k < 20; k++) { const [x, y] = at(R + 6, k * 18 + 9); s += `<circle cx="${f(x)}" cy="${f(y)}" r="2" fill="#fff" opacity=".8"/>`; }
  }
  if (tier === 'slam') {
    d += `<radialGradient id="h${u}"><stop offset=".45" stop-color="#ffe9a0" stop-opacity=".5"/><stop offset="1" stop-color="#ffe9a0" stop-opacity="0"/></radialGradient>
      <linearGradient id="t${u}" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#b9cc20" stop-opacity=".2"/><stop offset=".5" stop-color="#d9e64a"/><stop offset="1" stop-color="#f6ff9e"/></linearGradient>
      <linearGradient id="s${u}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
    s += `<circle cx="${C.x}" cy="${C.y}" r="96" fill="url(#h${u})"/>`;
    s += compass(u, t, 86, 70);
    // wings of gold leaves up both sides: a long outer row, a shorter inner one
    // and the same on the right, mirrored: the comet and the crest are drawn over parts of it
    for (const m of [a => a, a => 180 - a]) {
      for (let k = 0; k < 9; k++) { const a = 150 + k * 12.5, [x, y] = at(60, m(a)); s += leaf(u, x, y, m(a + 8), 26 + 8 * Math.sin(k * 0.8)); }
      for (let k = 0; k < 8; k++) { const a = 156 + k * 12.5, [x, y] = at(56, m(a)); s += leaf(u, x, y, m(a + 2), 16); }
    }
    // scrolls: down each side, down both lower sides, a pair under the gem, and up towards the crest
    s += scroll(u, C.x + 52, C.y + 38, 64, 0.95) + scroll(u, C.x - 52, C.y + 38, -64, 0.95, -1);
    s += scroll(u, C.x + 60, C.y + 8, 30, 1.05);
    s += scroll(u, C.x + 14, C.y + 66, 18, 0.72) + scroll(u, C.x - 14, C.y + 66, -18, 0.72, -1);
    s += scroll(u, C.x - 30, C.y - 56, -150, 0.7, -1, false) + scroll(u, C.x + 44, C.y - 46, -70, 0.75, 1, false);
  }
  s += coin(u, t, R, tier === 'club');
  if (tier === 'masters') {
    // gold ribbons hanging from the rim on each side, just below the east and west points: a long one in front,
    // a shorter one behind it, each with a twist and a forked end
    for (const side of [1, -1]) {
      const [x1, y1] = at(R - 2, side > 0 ? 22 : 158), [x2, y2] = at(R - 3, side > 0 ? 32 : 148);
      s += goldRibbon(u, x2, y2, 40, 7, -2 * side, 0.42, true);
      s += goldRibbon(u, x1, y1, 52, 10.5, 3 * side, 0.55);
      s += `<circle cx="${f(x1)}" cy="${f(y1)}" r="4.2" fill="url(#m${u})" stroke="${t.edge}" stroke-width="1.2"/><circle cx="${f(x1 - 1)}" cy="${f(y1 - 1)}" r="1.3" fill="#fff" opacity=".7"/>`;
    }
  }
  if (tier === 'special') {
    // a band of holographic foil round the rim, with glints
    s += `<circle cx="${C.x}" cy="${C.y}" r="${R - 3.5}" fill="none" stroke="url(#hol${u})" stroke-width="4.5" opacity=".9"/>`;
    for (const [a, z] of [[-60, 1], [30, 0.7], [150, 0.8], [215, 0.6]]) { const [x, y] = at(R - 3.5, a); s += `<path d="M${f(x)} ${f(y - 5 * z)} L${f(x + 1.3 * z)} ${f(y - 1.3 * z)} L${f(x + 5 * z)} ${f(y)} L${f(x + 1.3 * z)} ${f(y + 1.3 * z)} L${f(x)} ${f(y + 5 * z)} L${f(x - 1.3 * z)} ${f(y + 1.3 * z)} L${f(x - 5 * z)} ${f(y)} L${f(x - 1.3 * z)} ${f(y - 1.3 * z)} Z" fill="#fff"/>`; }
  }
  if (tier === 'challenger') for (const a of [-45, -135, 45, 135]) { const [x, y] = at(R - 3, a); s += `<circle cx="${f(x)}" cy="${f(y)}" r="2.4" fill="url(#r${u})" stroke="${t.edge}"/>`; }
  if (tier === 'slam') {
    // a ring of pearls inside the rim
    for (let k = 0; k < 40; k++) { const [x, y] = at(R - 8.2, k * 9); s += `<circle cx="${f(x)}" cy="${f(y)}" r="1.9" fill="#fff8e6" stroke="#8a6418" stroke-width=".5"/>`; }
  }
  s += art(u, b, R - 12);
  if (tier === 'slam') {
    s += `<g clip-path="url(#c${u})"><g class="medal-sheen"><rect x="${C.x - 90}" y="${C.y - 80}" width="26" height="160" fill="url(#s${u})" transform="rotate(22 ${C.x} ${C.y})"/></g></g>`;
    s += comet(u) + crest(u, t, b.top === 'crown' ? 'crown' : 'star');
  }
  if (tier === 'special') {
    s += `<g clip-path="url(#c${u})"><g class="medal-sheen"><rect x="${C.x - 90}" y="${C.y - 80}" width="26" height="160" fill="url(#s${u})" transform="rotate(22 ${C.x} ${C.y})"/></g></g>`;
    // the seal: a small pearl star with a foil centre
    const pts = [];
    for (let k = 0; k < 16; k++) pts.push(at(k % 2 ? 5 : 11, -90 + k * 22.5, { x: C.x, y: C.y + R + 4 }));
    s += `<polygon points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}" fill="url(#m${u})" stroke="${t.edge}" stroke-width="1.2" stroke-linejoin="round"/><circle cx="${C.x}" cy="${C.y + R + 4}" r="4.5" fill="url(#hol${u})" stroke="${t.edge}" stroke-width=".8"/>`;
  }
  if (tier === 'challenger') {
    // three tennis balls side by side along the bottom of the rim
    const r = 10, step = (2 * r + 0.6) / (R + 3) * 180 / Math.PI;
    for (const k of [-1, 0, 1]) { const [x, y] = at(R + 3, 90 + k * step); s += ball(u, x, y, r); }
  }
  if (t.gem) s += gem(u, t, C.x, C.y + R + (tier === 'slam' ? 4 : 3), tier === 'slam' ? 10 : 8);
  const [bx, by, bw, bh] = t.box, k = size / 120;
  return `<svg class="medal-svg medal-${tier}" width="${Math.round(bw * k)}" height="${Math.round(bh * k)}" viewBox="${bx} ${by} ${bw} ${bh}" aria-hidden="true"><defs>${d}</defs>${s}</svg>`;
}

// ---------- placeholder artwork ----------
// Throwaway pictures (100×100) to judge the frames with, until each badge has its own art.
const PLACEHOLDERS = {
  ball: u => `<defs><linearGradient id="pa${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16315e"/><stop offset=".6" stop-color="#3f7fbf"/><stop offset="1" stop-color="#9fd3e6"/></linearGradient><radialGradient id="pb${u}" cx=".35" cy=".35" r=".7"><stop offset="0" stop-color="#f6ffa8"/><stop offset=".6" stop-color="#d9e64a"/><stop offset="1" stop-color="#7f8f0c"/></radialGradient></defs>
    <rect width="100" height="100" fill="url(#pa${u})"/><path d="M0 74 L100 64 V100 H0Z" fill="#1c6a45"/><path d="M0 74 L100 64" stroke="#fff8ee" stroke-width="1.6"/>
    <path d="M10 40 h20 M4 50 h24 M12 60 h16" stroke="#fff8ee" stroke-opacity=".55" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="57" cy="48" r="20" fill="url(#pb${u})"/><path d="M41 38 Q57 48 45 64 M73 34 Q59 48 71 62" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>`,
  mountain: u => `<defs><linearGradient id="pa${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b1d4a"/><stop offset=".55" stop-color="#c4577a"/><stop offset="1" stop-color="#f7b267"/></linearGradient></defs>
    <rect width="100" height="100" fill="url(#pa${u})"/><circle cx="62" cy="50" r="15" fill="#ffd38a"/>
    <path d="M0 80 L12 62 L20 58 L28 46 L72 44 L80 52 L88 50 L100 62 V100 H0Z" fill="#283450"/><path d="M28 46 L72 44" stroke="#f7b267" stroke-opacity=".6" stroke-width="1.4"/>
    <path d="M0 88 Q30 76 60 86 T100 82 V100 H0Z" fill="#1c4430"/>`,
  flame: u => `<defs><radialGradient id="pa${u}" cx=".5" cy=".7" r=".8"><stop offset="0" stop-color="#7a1a0a"/><stop offset="1" stop-color="#160404"/></radialGradient><linearGradient id="pb${u}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff3d00"/><stop offset="1" stop-color="#ffb020"/></linearGradient></defs>
    <rect width="100" height="100" fill="url(#pa${u})"/><path d="M50 12 C58 30 78 38 73 62 C70 80 59 90 50 90 C39 90 27 81 27 64 C27 50 37 45 40 33 C46 42 46 50 50 52 C55 43 53 28 50 12Z" fill="url(#pb${u})"/>
    <path d="M50 42 C56 53 63 59 61 71 C59 81 55 86 50 86 C44 86 39 80 39 71 C39 63 46 59 50 42Z" fill="#ffe066"/><circle cx="50" cy="76" r="7" fill="#d9e64a" stroke="#7f8f0c"/>`,
  wall: u => {
    let br = '';
    for (let r = 0; r < 7; r++) for (let c = -1; c < 5; c++) br += `<rect x="${c * 26 + (r % 2) * 13}" y="${r * 15}" width="24" height="13" rx="1" fill="${['#8a3b28', '#9b4630', '#7a3222'][(r * 3 + c + 6) % 3]}"/>`;
    return `<rect width="100" height="100" fill="#3a1a12"/>${br}<path d="M14 82 Q40 40 62 46" fill="none" stroke="#fff8ee" stroke-opacity=".7" stroke-width="2" stroke-dasharray="4 4"/><circle cx="68" cy="48" r="10" fill="#d9e64a" stroke="#4d5a06" stroke-width="1.5"/><path d="M60 42 Q67 48 62 56 M76 41 Q69 48 74 55" fill="none" stroke="#fff" stroke-width="1.6"/>`;
  },
  racquets: u => {
    const rq = rot => `<g transform="rotate(${rot} 50 50)"><rect x="47.5" y="52" width="5" height="40" rx="2" fill="#2a1a10"/><ellipse cx="50" cy="32" rx="17" ry="22" fill="#fff8ee" fill-opacity=".08" stroke="#fff8ee" stroke-width="3.5"/>${[-10, -5, 0, 5, 10].map(d => `<line x1="${50 + d}" y1="12" x2="${50 + d}" y2="52" stroke="#fff8ee" stroke-opacity=".45" stroke-width=".9"/>`).join('')}${[-14, -7, 0, 7, 14].map(d => `<line x1="34" y1="${32 + d}" x2="66" y2="${32 + d}" stroke="#fff8ee" stroke-opacity=".45" stroke-width=".9"/>`).join('')}</g>`;
    return `<defs><radialGradient id="pa${u}" cx=".5" cy=".4" r=".8"><stop offset="0" stop-color="#2f8a5c"/><stop offset="1" stop-color="#103a24"/></radialGradient></defs><rect width="100" height="100" fill="url(#pa${u})"/>${rq(-32)}${rq(32)}`;
  },
  night: u => `<defs><linearGradient id="pa${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050d22"/><stop offset="1" stop-color="#1b2f5a"/></linearGradient></defs>
    <rect width="100" height="100" fill="url(#pa${u})"/>${[[12, 14], [30, 8], [70, 12], [84, 26], [22, 30], [58, 22], [90, 8]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.1" fill="#fff"/>`).join('')}
    <path d="M74 14 A10 10 0 1 0 84 30 A8 8 0 1 1 74 14Z" fill="#fff3c4"/>
    <polygon points="8,40 0,100 40,100" fill="#fffbe0" opacity=".16"/><polygon points="92,40 60,100 100,100" fill="#fffbe0" opacity=".16"/>
    <rect x="5" y="34" width="7" height="6" fill="#fffbe0"/><rect x="88" y="34" width="7" height="6" fill="#fffbe0"/><path d="M0 84 H100 V100 H0Z" fill="#1c4430"/><path d="M0 84 H100" stroke="#fff8ee" stroke-width="1.4"/>`,
  crown: u => `<defs><radialGradient id="pa${u}" cx=".5" cy=".45" r=".7"><stop offset="0" stop-color="#6b34a0"/><stop offset="1" stop-color="#1d0b33"/></radialGradient><linearGradient id="pb${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2b0"/><stop offset="1" stop-color="#c3922a"/></linearGradient></defs>
    <rect width="100" height="100" fill="url(#pa${u})"/><path d="M22 68 L18 34 L36 50 L50 26 L64 50 L82 34 L78 68 Z" fill="url(#pb${u})" stroke="#5a3d08" stroke-width="2" stroke-linejoin="round"/><rect x="22" y="66" width="56" height="9" rx="2" fill="url(#pb${u})" stroke="#5a3d08" stroke-width="2"/><circle cx="50" cy="56" r="4" fill="#e23a5c"/><circle cx="36" cy="60" r="3" fill="#3b8ae0"/><circle cx="64" cy="60" r="3" fill="#3b8ae0"/>`,
  sunrise: u => `<defs><linearGradient id="pa${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d2b53"/><stop offset=".6" stop-color="#e86f51"/><stop offset="1" stop-color="#ffc36b"/></linearGradient></defs>
    <rect width="100" height="100" fill="url(#pa${u})"/><circle cx="50" cy="70" r="20" fill="#ffe29a"/>${[-60, -35, -10, 15, 40].map(a => `<line x1="50" y1="70" x2="${50 + 44 * Math.sin(a * Math.PI / 180)}" y2="${70 - 44 * Math.cos(a * Math.PI / 180)}" stroke="#ffe29a" stroke-opacity=".5" stroke-width="2"/>`).join('')}
    <path d="M0 72 H100 V100 H0Z" fill="#1c4430"/><path d="M22 34 q4 -4 8 0 q4 -4 8 0 M58 26 q3 -3 6 0 q3 -3 6 0" fill="none" stroke="#1d2b53" stroke-width="2"/>`,
  trophy: u => `<defs><radialGradient id="pa${u}" cx=".5" cy=".4" r=".75"><stop offset="0" stop-color="#2a7f86"/><stop offset="1" stop-color="#0a2c30"/></radialGradient><linearGradient id="pb${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff2b0"/><stop offset=".5" stop-color="#e4bf63"/><stop offset="1" stop-color="#8a6418"/></linearGradient></defs>
    <rect width="100" height="100" fill="url(#pa${u})"/><path d="M32 22 H68 V38 C68 52 60 60 50 60 C40 60 32 52 32 38Z" fill="url(#pb${u})" stroke="#5a3d08" stroke-width="2"/><path d="M32 28 C20 28 20 46 34 48 M68 28 C80 28 80 46 66 48" fill="none" stroke="#e4bf63" stroke-width="3.5"/><rect x="46" y="60" width="8" height="12" fill="#c3922a"/><rect x="36" y="72" width="28" height="8" rx="2" fill="url(#pb${u})" stroke="#5a3d08" stroke-width="2"/>`,
};
const PLACEHOLDER_NAMES = Object.keys(PLACEHOLDERS);
// The same badge always gets the same placeholder.
function placeholder(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PLACEHOLDERS[PLACEHOLDER_NAMES[h % PLACEHOLDER_NAMES.length]](`p${++seq}`);
}

const api = { draw, TIERS, PLACEHOLDERS, placeholder };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Medal = api;
})(this);
