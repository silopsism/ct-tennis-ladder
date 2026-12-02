// Badge medals, drawn as SVG: enamel orders, like a club's own medals. Cast metal with a bevel, a band of enamel with
// the ladder's name engraved round it, and the picture in the middle under see-through enamel over an engine-turned
// (guilloché) pattern. How rare a badge is shows in the outline before anything can be read:
//   Club             bronze coin with a milled edge, flat enamel                                        (common)
//   Challenger       silver, with a navy enamel band                                                    (rare)
//   Masters          gold, with a green band and a laurel wreath outside the rim                        (epic)
//   Grand Slam       gold on an eight-pointed gold star, laurels, ribbon tails in the ladder's green
//                    and ball yellow; a crown on top (held now) or a star (once ever)                  (legendary)
//   Limited Edition  one-offs for special occasions: silver in a mother-of-pearl rosette
// The middle is the badge's artwork: a 100×100 SVG (b.art: /badge-art/<id>.svg, or b.artSvg drawn inline, where
// url(#metal) means this medal's own metal), or the badge's initials until it has some. Pictures leave their
// background a little see-through, so the engine turning shows.
//
// Sizes: `size` is the width of a plain coin in pixels; the grander tiers are drawn bigger round the same coin.
// From 80px up the band carries its lettering; below that it's plain, and the picture and outline do the work.
(function (root) {
'use strict';

let seq = 0;
const TIERS = {
  club: { label: 'Club', metal: 'bronze' },
  challenger: { label: 'Challenger', metal: 'silver', band: '#1c2c4a' },
  masters: { label: 'Masters', metal: 'gold', band: '#1f5a3a' },
  slam: { label: 'Grand Slam', metal: 'gold', band: '#5a1e2a' },
  special: { label: 'Limited Edition', metal: 'silver', band: '#f3eefb', ink: '#6d6590' },
};
// light, mid, dark, bright, and the shadow it casts
const METAL = {
  bronze: ['#ffd9a8', '#c98a52', '#6b3d19', '#e8b07a', '#3a200b'],
  silver: ['#ffffff', '#c9d2d8', '#6d7b85', '#eef3f6', '#283037'],
  gold: ['#fff4c2', '#e6bf5e', '#87600f', '#f8dc8c', '#3d2b06'],
};
// Each tier's frame: how far it reaches past the coin (viewBox) and how wide it draws, as a multiple of `size`.
const BOX = {
  club: ['2 2 116 116', 1], challenger: ['2 2 116 116', 1], special: ['2 2 116 116', 1],
  masters: ['-8 -6 136 138', 1.17], slam: ['-14 -20 148 166', 1.28],
};
const RING = 'CAPE TOWN CHALLENGERS';

const f = v => (Math.round(v * 100) / 100).toString();
const pol = (r, deg, cx = 60, cy = 60) => [cx + r * Math.cos(deg * Math.PI / 180), cy + r * Math.sin(deg * Math.PI / 180)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = name => String(name || '').replace(/^the\s+/i, '').split(/[\s-]+/).filter(w => /^[a-z]/i.test(w)).slice(0, 2).map(w => w[0].toUpperCase()).join('');

// The metal, the bevel that makes a flat shape read as cast metal, the enamel's gloss and the mother of pearl.
function defs(u, metal) {
  const [a, b, c, d, e] = METAL[metal];
  return `<linearGradient id="${u}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".35" stop-color="${b}"/><stop offset=".68" stop-color="${c}"/><stop offset="1" stop-color="${d}"/></linearGradient>
  <linearGradient id="${u}r" x1="1" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${a}"/><stop offset=".4" stop-color="${b}"/><stop offset=".75" stop-color="${c}"/><stop offset="1" stop-color="${d}"/></linearGradient>
  <radialGradient id="${u}s" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="${a}"/><stop offset=".45" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></radialGradient>
  <filter id="${u}b" x="-20%" y="-20%" width="140%" height="140%">
    <feGaussianBlur in="SourceAlpha" stdDeviation=".9" result="bl"/>
    <feSpecularLighting in="bl" surfaceScale="2.6" specularConstant=".95" specularExponent="22" lighting-color="#fff" result="sp"><feDistantLight azimuth="225" elevation="38"/></feSpecularLighting>
    <feComposite in="sp" in2="SourceAlpha" operator="in" result="spc"/>
    <feComposite in="SourceGraphic" in2="spc" operator="arithmetic" k1="0" k2="1" k3=".75" k4="0"/>
    <feDropShadow dx=".5" dy="1" stdDeviation=".7" flood-color="${e}" flood-opacity=".75"/>
  </filter>
  <linearGradient id="${u}g" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".42"/><stop offset=".45" stop-color="#fff" stop-opacity=".06"/><stop offset=".46" stop-color="#fff" stop-opacity="0"/></linearGradient>
  <radialGradient id="${u}p" cx=".3" cy=".25" r="1"><stop offset="0" stop-color="#fffaf0"/><stop offset=".3" stop-color="#f3e6ff"/><stop offset=".55" stop-color="#dff4ef"/><stop offset=".8" stop-color="#fbe7d2"/><stop offset="1" stop-color="#cfc6e6"/></radialGradient>
  <linearGradient id="${u}sh" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".4"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
  <clipPath id="${u}c"><circle cx="60" cy="60" r="33.5"/></clipPath>
  <path id="${u}t" d="M ${f(60 - 44.2)} 60 A 44.2 44.2 0 0 1 ${f(60 + 44.2)} 60"/>
  <path id="${u}u" d="M ${f(60 - 47.6)} 60 A 47.6 47.6 0 0 0 ${f(60 + 47.6)} 60"/>`;
}

// ---------- the ornaments ----------

// Engine turning: a rosette of fine wavy rings cut into the metal, under the see-through enamel.
let rosette = '';
function guilloche(u) {
  if (!rosette) {
    for (let k = 5; k <= 34; k += 2.4) {
      let d = '';
      for (let i = 0; i <= 120; i++) {
        const t = i / 120 * 2 * Math.PI, r = k + 1.1 * Math.sin(14 * t + k * 0.35);
        d += `${i ? 'L' : 'M'}${f(60 + r * Math.cos(t))} ${f(60 + r * Math.sin(t))}`;
      }
      rosette += `${d}Z`;
    }
  }
  return `<g clip-path="url(#${u}c)"><circle cx="60" cy="60" r="34" fill="url(#${u}s)"/><path d="${rosette}" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width=".45"/></g>`;
}
// A laurel wreath round the outside of the rim: two sprigs meeting at the bottom.
function laurel(u, r, n) {
  let s = '';
  for (const side of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const a = 90 + side * (20 + i * 17.5), [x, y] = pol(r, a), rot = a + (side < 0 ? 90 : -90) + side * 28;
      s += `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(rot)})"><path d="M0 0 C3 -3.4 8 -3.4 11 0 C8 3.4 3 3.4 0 0Z" fill="url(#${u}m)"/><path d="M1 0H9" stroke="#000" stroke-opacity=".3" stroke-width=".5"/></g>`;
    }
  }
  return s;
}
// The star of an order: eight long faceted rays, eight shorter ones between, each lit on one face.
function orderStar(u) {
  let s = '';
  for (const [n, long, base, half, off] of [[8, 66, 30, 13, -90], [8, 50, 26, 11, -67.5]]) {
    for (let i = 0; i < n; i++) {
      const a = i * 45 + off, [tx, ty] = pol(long, a), [lx, ly] = pol(base, a - half), [rx, ry] = pol(base, a + half);
      s += `<path d="M60 60L${f(lx)} ${f(ly)}L${f(tx)} ${f(ty)}Z" fill="url(#${u}${long > 60 ? 'm' : 'r'})"/><path d="M60 60L${f(tx)} ${f(ty)}L${f(rx)} ${f(ry)}Z" fill="url(#${u}${long > 60 ? 'r' : 'm'})"/>`;
    }
  }
  return s;
}
// Ribbon tails hanging below, in the ladder's green with a ball-yellow stripe.
function ribbon() {
  const tail = sx => `<g transform="translate(60 100) scale(${sx} 1)"><path d="M2 -4 L18 6 L26 40 L16 33 L9 44 L-1 4 Z" fill="#1f5a3a" stroke="#0b1d13" stroke-width=".8"/><path d="M8 1 L20 9 L25 32" fill="none" stroke="#d9e64a" stroke-width="3.2"/><path d="M2 -4 L18 6 L26 40" fill="none" stroke="#000" stroke-opacity=".25" stroke-width="1.5"/></g>`;
  return tail(-1) + tail(1);
}
// On top of a Grand Slam: a crown (held right now) or a star (done once ever).
function topper(u, kind) {
  if (kind === 'crown') {
    return `<g transform="translate(60 -5)"><path d="M-13 9 L-15 -5 L-7 2 L0 -9 L7 2 L15 -5 L13 9 Z" fill="url(#${u}m)"/><rect x="-14" y="8" width="28" height="5" rx="1.2" fill="url(#${u}r)"/>
      <circle cx="0" cy="-9" r="2.4" fill="#d9e64a" stroke="#3d2b06" stroke-width=".6"/><circle cx="-15" cy="-5" r="1.7" fill="#fff8e0"/><circle cx="15" cy="-5" r="1.7" fill="#fff8e0"/>
      <circle cx="-6" cy="10.5" r="1.3" fill="#c2522c"/><circle cx="6" cy="10.5" r="1.3" fill="#2a63a8"/><circle cx="0" cy="10.5" r="1.3" fill="#2e7d45"/></g>`;
  }
  const pts = [];
  for (let k = 0; k < 10; k++) { const [x, y] = pol(k % 2 ? 5.6 : 13, -90 + k * 36, 60, -1); pts.push(`${f(x)},${f(y)}`); }
  return `<polygon points="${pts.join(' ')}" fill="url(#${u}m)"/><circle cx="60" cy="-1" r="3" fill="#d9e64a" stroke="#3d2b06" stroke-width=".6"/>`;
}
// Limited Edition: a scalloped rosette of mother of pearl behind the coin.
function pearlRosette(u) {
  let d = '';
  const n = 22;
  for (let i = 0; i <= n; i++) { const [x, y] = pol(54, i * 360 / n); d += `${i ? 'A 7.4 7.4 0 0 1 ' : 'M'}${f(x)} ${f(y)} `; }
  return `<path d="${d}Z" fill="url(#${u}p)" stroke="#9a8fb8" stroke-width="1"/>`;
}

// The picture in the middle: a 100×100 drawing fitted to the enamel field.
function art(u, b) {
  const box = 'x="26" y="26" width="68" height="68"';
  if (b.artSvg) {
    // A picture can bring its own gradients and filters: give their ids this medal's prefix, so many pictures on
    // one page don't share them. One that doesn't define "metal" borrows the medal's.
    const s = String(b.artSvg), own = new Set([...s.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
    const fixed = s.replace(/\bid="([^"]+)"/g, (_, id) => `id="${u}a-${id}"`)
      .replace(/url\(#([^)]+)\)/g, (all, id) => own.has(id) ? `url(#${u}a-${id})` : id === 'metal' ? `url(#${u}m)` : all);
    return `<svg ${box} viewBox="0 0 100 100">${fixed}</svg>`;
  }
  if (b.art) return `<image href="/badge-art/${esc(b.art)}.svg" ${box}/>`;
  return `<text x="60" y="68" text-anchor="middle" font-family="Libre Caslon Text, Georgia, serif" font-size="22" font-weight="700" fill="#fff8ee" stroke="#000" stroke-opacity=".3" stroke-width=".6">${esc(initials(b.name))}</text>`;
}

// ---------- the medal ----------

function draw(b, size = 64) {
  const tier = TIERS[b.tier] ? b.tier : 'club', t = TIERS[tier], u = `md${++seq}`;
  const big = size >= 80, club = tier === 'club';
  const [, , , , shade] = METAL[t.metal];
  // Behind the coin: the outline that says how rare it is. All the metal is lit by the one bevel.
  let back = '';
  if (tier === 'masters') back = laurel(u, 56.5, 7);
  if (tier === 'slam') back = orderStar(u) + laurel(u, 56.5, 6);
  const milled = club ? Array.from({ length: 60 }, (_, i) => { const [x1, y1] = pol(47.5, i * 6), [x2, y2] = pol(50, i * 6); return `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`; }).join('') : '';
  const ink = t.ink || '#f8e7b0';
  const letters = big && !club
    ? `<g font-family="Libre Caslon Text, Georgia, serif" font-weight="700" fill="${ink}"><text font-size="5.7" letter-spacing="1.15"><textPath href="#${u}t" startOffset="50%" text-anchor="middle">${esc(b.ring || RING)}</textPath></text>
       <text font-size="5.6" letter-spacing="1.5"><textPath href="#${u}u" startOffset="50%" text-anchor="middle">${esc(t.label.toUpperCase())}</textPath></text></g>
       <circle cx="${f(60 - 45.6)}" cy="60" r="1.3" fill="${ink}"/><circle cx="${f(60 + 45.6)}" cy="60" r="1.3" fill="${ink}"/>`
    : '';
  const sheen = tier === 'slam' || tier === 'special'
    ? `<g clip-path="url(#${u}c)"><g class="medal-sheen"><rect x="10" y="10" width="16" height="100" fill="url(#${u}sh)" transform="rotate(22 60 60)"/></g></g>` : '';
  const s = `${tier === 'slam' ? ribbon() : ''}${tier === 'special' ? `<g filter="url(#${u}b)">${pearlRosette(u)}</g>` : ''}
    <g filter="url(#${u}b)">${back}<circle cx="60" cy="60" r="50.5" fill="url(#${u}m)"/></g>
    ${milled ? `<path d="${milled}" stroke="${shade}" stroke-opacity=".55" stroke-width="1"/>` : ''}
    ${club ? `<g filter="url(#${u}b)"><circle cx="60" cy="60" r="44" fill="url(#${u}m)"/></g>`
      : `<circle cx="60" cy="60" r="48" fill="${t.band}"/><circle cx="60" cy="60" r="48" fill="none" stroke="#000" stroke-opacity=".35" stroke-width=".8"/>`}
    ${letters}
    <g filter="url(#${u}b)"><circle cx="60" cy="60" r="38.5" fill="url(#${u}r)"/></g>
    ${size >= 36 && !club ? guilloche(u) : `<circle cx="60" cy="60" r="34" fill="url(#${u}s)"/>`}
    <g clip-path="url(#${u}c)">${art(u, b)}</g>
    <path d="M27 52 A34 34 0 0 1 80 31 Q56 30 40 48 Q33 56 30 66 Z" fill="url(#${u}g)" clip-path="url(#${u}c)"/>
    ${sheen}
    <circle cx="60" cy="60" r="34" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="1"/>
    ${tier === 'slam' ? `<g filter="url(#${u}b)">${topper(u, b.top === 'crown' ? 'crown' : 'star')}</g>` : ''}`;
  const [vb, k] = BOX[tier];
  return `<svg class="medal-svg medal-${tier}" width="${Math.round(size * k)}" viewBox="${vb}" aria-hidden="true"><defs>${defs(u, t.metal)}</defs>${s}</svg>`;
}

// ---------- placeholder artwork ----------
// Throwaway pictures (100×100) to judge the frames with, until each badge has its own art: drawn the way the real
// art is, flat enamel colours inside lines of the medal's own metal (url(#metal)), the background a little
// see-through so the engine turning shows.
const E = { grass: '#2e7d45', clay: '#c2522c', hard: '#2a63a8', night: '#1c2c4a', ivy: '#1f5a3a', plum: '#5b2a5e', rock: '#4f6a5a', chalk: '#f6efe0', ball: '#d9e64a', sun: '#f2b84a' };
const W = (w = 1.8) => `stroke="url(#metal)" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
const bg = c => `<rect width="100" height="100" fill="${c}" fill-opacity=".8"/>`;
const ballAt = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${E.ball}" ${W(r * 0.14)}/><path d="M${f(x - r * 0.68)} ${f(y - r * 0.62)} q${f(r * 0.6)} ${f(r * 0.62)} 0 ${f(r * 1.24)} M${f(x + r * 0.68)} ${f(y - r * 0.62)} q${f(-r * 0.6)} ${f(r * 0.62)} 0 ${f(r * 1.24)}" fill="none" stroke="#fffbe6" stroke-width="${f(r * 0.16)}" stroke-linecap="round"/>`;
const PLACEHOLDERS = {
  mountain: () => `${bg(E.clay)}<circle cx="74" cy="30" r="8" fill="${E.ball}" ${W(1.4)}/>
    <path d="M0 64 L11 47 L18 43 L22 40 L66 39 L73 43 L81 53 L100 62 V70 H0 Z" fill="${E.rock}" ${W()}/>
    <path d="M22 40 Q29 34 37 37 Q44 33 51 37 Q58 34 66 39 L63 42 Q50 39.5 25 42.5 Z" fill="${E.chalk}" ${W(1.2)}/>
    <path d="M0 66 H100 V100 H0 Z" fill="${E.hard}" ${W()}/><path d="M12 76 h18 M42 82 h22 M72 75 h16 M24 90 h30" fill="none" ${W(1.4)}/>`,
  racquets: () => {
    const head = rot => `<g transform="rotate(${rot} 50 50)"><ellipse cx="50" cy="30" rx="16" ry="21" fill="${E.hard}" fill-opacity=".35" ${W(3.2)}/>
      ${[-11, -5.5, 0, 5.5, 11].map(x => `<path d="M${50 + x} ${f(10 + Math.abs(x) * 0.5)}V${f(50 - Math.abs(x) * 0.5)}" stroke="url(#metal)" stroke-width=".8"/>`).join('')}
      ${[-14, -7, 0, 7, 14].map(y => `<path d="M${f(35 + Math.abs(y) * 0.45)} ${30 + y}H${f(65 - Math.abs(y) * 0.45)}" stroke="url(#metal)" stroke-width=".8"/>`).join('')}
      <rect x="46.5" y="52" width="7" height="34" rx="2.4" fill="${E.chalk}" ${W(1.5)}/></g>`;
    return `${bg(E.night)}${head(-28)}${head(28)}${ballAt(50, 58, 10)}`;
  },
  trophy: () => `${bg(E.night)}<path d="M30 20 H70 V32 C70 48 61 57 50 57 C39 57 30 48 30 32 Z" fill="#f2d77e" ${W(2)}/>
    <path d="M30 25 H20 C20 38 26 44 33 44 M70 25 H80 C80 38 74 44 67 44" fill="none" ${W(3)}/>
    <path d="M45 57 H55 L54 67 H46 Z" fill="#f2d77e" ${W(1.5)}/><rect x="38" y="67" width="24" height="7" rx="1.5" fill="#f2d77e" ${W(1.5)}/>
    <rect x="32" y="74" width="36" height="11" rx="2" fill="${E.ivy}" ${W(1.6)}/>
    <path d="M50 27 l2.2 4.5 5 .7 -3.6 3.5.9 5 -4.5 -2.4 -4.5 2.4.9 -5 -3.6 -3.5 5 -.7z" fill="${E.ball}" ${W(.8)}/>`,
  ace: () => `${bg(E.grass)}<path d="M-2 80 L102 69" fill="none" ${W(2.2)}/>
    <path d="M6 64 Q32 44 56 38" fill="none" stroke="${E.chalk}" stroke-width="7" stroke-linecap="round" opacity=".5"/>
    <path d="M14 66 Q36 51 56 44" fill="none" stroke="${E.chalk}" stroke-width="4" stroke-linecap="round" opacity=".85"/>${ballAt(66, 38, 15)}`,
  dawn: () => `${bg(E.plum)}<path d="M20 60 A30 30 0 0 1 80 60 Z" fill="${E.sun}" ${W(1.6)}/>
    ${[-60, -35, -10, 15, 40].map(a => { const r = Math.PI / 180 * (a - 90); return `<path d="M${f(50 + 35 * Math.cos(r))} ${f(60 + 35 * Math.sin(r))}L${f(50 + 45 * Math.cos(r))} ${f(60 + 45 * Math.sin(r))}" ${W(2)}/>`; }).join('')}
    <path d="M-2 60 H102 V102 H-2 Z" fill="${E.grass}" ${W(1.6)}/><path d="M28 60 L8 100 M72 60 L92 100 M36 60 L28 100 M64 60 L72 100 M32 76 H68 M50 76 V100" fill="none" stroke="${E.chalk}" stroke-width="1.8"/>`,
  net: () => `${bg(E.hard)}<path d="M-2 74 H102 V100 H-2 Z" fill="${E.grass}" ${W(1.6)}/><rect x="6" y="46" width="88" height="24" fill="none" ${W(2.4)}/>
    ${[18, 30, 42, 54, 66, 78].map(x => `<path d="M${x} 46V70" stroke="url(#metal)" stroke-width="1"/>`).join('')}<path d="M6 54H94M6 62H94" stroke="url(#metal)" stroke-width="1"/>
    <rect x="4" y="42" width="92" height="5" rx="1" fill="${E.chalk}" ${W(1.2)}/>${ballAt(64, 26, 10)}`,
};
const PLACEHOLDER_NAMES = Object.keys(PLACEHOLDERS);
// The same badge always gets the same placeholder.
function placeholder(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PLACEHOLDERS[PLACEHOLDER_NAMES[h % PLACEHOLDER_NAMES.length]]();
}

const api = { draw, TIERS, PLACEHOLDERS, placeholder };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Medal = api;
})(this);
