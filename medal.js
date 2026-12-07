// Badge medals, drawn as SVG: enamel orders, like a club's own medals. Cast metal with a bevel, a band of enamel with
// the ladder's name engraved round it, and the picture in the middle under see-through enamel over an engine-turned
// (guilloché) pattern. How rare a badge is shows in the outline before anything can be read:
//   Club             bronze coin with a milled edge, flat enamel                                        (common)
//   Challenger       silver, with a navy enamel band                                                    (rare)
//   Masters          gold, with a green band and a laurel wreath outside the rim                        (epic)
//   Grand Slam       gold on an eight-pointed gold star, laurels, ribbon tails in the ladder's green
//                    and ball yellow, a star on top                                                     (legendary)
//   Limited Edition  for a moment rather than a feat: silver, a mother-of-pearl band and a string of pearls round it
// The middle is the badge's artwork: a 100×100 SVG (b.art: /badge-art/<id>.svg, or b.artSvg drawn inline, where
// url(#metal) means this medal's own metal), or the badge's initials until it has some. Pictures leave their
// background a little see-through, so the engine turning shows.
//
// A badge that passes from player to player (b.top 'baton': held until someone does better) has a relay baton
// being handed over across the bottom of the medal, whatever its tier. A badge given out once ever (b.top 'once': the
// first to do something) stands on a wooden trophy stand with a brass ONCE EVER plate, whatever its tier. Every Grand
// Slam has a star on top.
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
// On top of a Grand Slam: a star.
function topper(u) {
  const pts = [];
  for (let k = 0; k < 10; k++) { const [x, y] = pol(k % 2 ? 5.6 : 13, -90 + k * 36, 60, -1); pts.push(`${f(x)},${f(y)}`); }
  return `<polygon points="${pts.join(' ')}" fill="url(#${u}m)"/><circle cx="60" cy="-1" r="3" fill="#d9e64a" stroke="#3d2b06" stroke-width=".6"/>`;
}
// A badge given out once ever: the medal stands on a two-step trophy stand of dark polished wood, a brass plate on
// the lower step reading ONCE EVER (at full size). It sits behind the coin, so a Grand Slam's ribbon tucks in behind
// it and the star's rays and laurels stay in front.
function stand(u, big) {
  const edge = 'stroke="#2a1006" stroke-width=".8" stroke-linejoin="round"';
  return `<defs><linearGradient id="${u}wd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a3a1e"/><stop offset=".5" stop-color="#5a2812"/><stop offset="1" stop-color="#3a180a"/></linearGradient>
    <linearGradient id="${u}wt" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8f4a26"/><stop offset=".5" stop-color="#b8693f"/><stop offset="1" stop-color="#7a3a1e"/></linearGradient>
    <linearGradient id="${u}br" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff4c2"/><stop offset=".4" stop-color="#e6bf5e"/><stop offset=".8" stop-color="#87600f"/><stop offset="1" stop-color="#f8dc8c"/></linearGradient></defs>
    <ellipse cx="60" cy="142.5" rx="54" ry="2.2" fill="#000" fill-opacity=".35"/>
    <path d="M26 104 H94 L98 108 H22Z" fill="url(#${u}wt)" ${edge}/>
    <rect x="22" y="108" width="76" height="14" fill="url(#${u}wd)" ${edge}/>
    <path d="M14 122 H106 L111 126.5 H9Z" fill="url(#${u}wt)" ${edge}/>
    <rect x="9" y="126.5" width="102" height="15" fill="url(#${u}wd)" ${edge}/>
    <path d="M12 133 q30 2 60 -1 t36 1" fill="none" stroke="#2a1006" stroke-width=".5" stroke-opacity=".45"/>
    <rect x="33" y="129" width="54" height="10" rx="1.4" fill="url(#${u}br)" stroke="#87600f" stroke-width=".7"/>
    ${big ? '<text x="60" y="136.2" text-anchor="middle" font-family="Libre Caslon Text, Georgia, serif" font-weight="700" font-size="5.6" letter-spacing="1.1" fill="#3d2b06">ONCE EVER</text>' : ''}`;
}
// A badge that passes on: a relay baton being taken, across the bottom of the medal, in front of the rim (and of
// a Grand Slam's ribbon, a Masters' laurels). Traced from a photo of a real hand-off (secret/handoff-trace.py): the
// open hand of the runner taking it, behind the baton, reaching back. The hand is cast in the medal's own metal
// with the photo's light and shade, the baton in ball-yellow enamel, and the arm ends in a tennis sweatband in the
// ladder's green and yellow. Paths are in the photo's pixels; HANDOFF places them.
const HANDOFF = { x: 60, y: 123, scale: .55, tilt: -12, cx: 117, cy: 104 };
const HANDOFF_ART = {"recv": "M116.3 74.9Q117.1 74.3 118 74.4Q118.8 74.4 119.7 75Q120.5 75.7 122.3 79.8Q124.1 83.8 125.7 85.7Q127.3 87.5 132.2 90.8Q137.2 94 139.8 95.3Q142.5 96.5 145.3 97Q148.2 97.4 152 96.9Q155.8 96.4 160.6 95.6Q165.3 94.9 173.7 92.7Q182 90.5 182.7 90.5Q183.4 90.5 183.7 91.1Q183.9 91.7 185.3 103Q186.8 114.3 186.3 114.7Q185.8 115.1 181.7 115.7Q177.5 116.3 171.2 117.2Q164.8 118 161 118.3Q157.2 118.5 151.8 119.8Q146.5 121 144.3 122Q142.2 123.1 140.7 122.6Q139.2 122.2 138 121.5Q136.8 120.8 134 118.9Q131.2 117 129.8 115.6Q128.5 114.1 126.3 113.2Q124.1 112.2 123 111Q121.8 109.8 120.1 109.1Q118.4 108.3 117 107.2Q115.7 106 115.1 104.9Q114.6 103.8 112.4 102.5Q110.2 101.1 109 100Q107.9 98.8 109.9 95.8Q111.9 92.8 113 90.4Q114 88 114.2 87.2Q114.4 86.3 114.2 83.1Q114.1 79.8 114.8 77.7Q115.6 75.5 116.3 74.9ZM81.2 109Q82.5 108.7 83.3 108.7Q84.2 108.8 86.8 110.6Q89.4 112.3 97.9 118.7Q106.5 125 106.6 125.7Q106.8 126.3 106.5 127.8Q106.1 129.2 105.2 129.9Q104.3 130.5 103.4 130.5Q102.5 130.5 101.7 130Q100.9 129.5 100 127.6Q99.1 125.7 97.8 124.1Q96.5 122.5 92.3 120.6Q88.2 118.7 84.5 117.7Q80.8 116.7 79.9 116.1Q79 115.5 78.4 114.5Q77.8 113.5 78 112.2Q78.2 111 79 110.2Q79.8 109.3 81.2 109Z", "shade1": "M114.5 79.1Q114.9 77.8 115.1 77.8Q115.3 77.8 115.7 78.6Q116 79.3 116.8 79.2Q117.5 79.1 118.1 79.5Q118.7 80 120 83.3Q121.3 86.7 122.5 87.9Q123.6 89.2 124.2 90.2Q124.7 91.2 124.8 91.6Q124.9 92 124.6 92.2Q124.3 92.4 122.2 92Q120.2 91.6 121 92.7Q121.8 93.8 122.8 94.4Q123.8 94.9 124.6 94.6Q125.3 94.3 125.7 93.6Q126.2 92.9 127.4 93Q128.7 93.2 131.6 95.4Q134.5 97.7 136.9 100.3Q139.3 102.8 140.8 103.6Q142.3 104.4 144.3 105.1Q146.3 105.8 146.8 106.1Q147.2 106.5 146.6 108.2Q146 110 143.2 112.4Q140.5 114.9 138.8 115.2Q137 115.5 135.6 115.2Q134.2 114.8 133.3 114.9Q132.5 114.9 131.6 114.8Q130.7 114.6 130.5 114Q130.4 113.5 132.3 112.2Q134.3 111 134.9 110.2Q135.5 109.5 136.4 109.1Q137.2 108.7 137.4 108.3Q137.6 107.8 137.3 107.2Q137.1 106.7 134.6 104.2Q132.1 101.7 131.4 101.5Q130.7 101.4 129.5 102.1Q128.3 102.7 127.1 103.1Q125.8 103.4 125.3 104.5Q124.8 105.5 124.5 107.6Q124.2 109.7 123.8 109.9Q123.3 110.2 119.8 108.3Q116.2 106.3 115.3 105Q114.5 103.8 112.4 102.5Q110.3 101.2 109.2 100.2Q108 99.2 108.1 98.7Q108.2 98.2 110.1 95.4Q112 92.7 113.1 90.2Q114.1 87.7 114.1 84Q114 80.3 114.5 79.1ZM116 83.2Q116.1 82.5 117.1 83.6Q118.1 84.7 118.4 86.4Q118.7 88.2 118.6 88.9Q118.5 89.6 117.9 89.2Q117.3 88.8 116.8 88Q116.3 87.2 116 85.5Q115.8 83.8 116 83.2ZM183.2 107.4Q184.8 107 185.3 107Q185.7 107.1 185.9 107.5Q186 108 186.4 111Q186.8 114 186.5 114.5Q186.2 115 175.6 116.5Q165 118 161.2 118.2Q157.5 118.5 154.6 119.2Q151.7 120 151.2 119.8Q150.7 119.7 151.2 119.2Q151.6 118.7 152.9 118.4Q154.2 118.2 155 117.9Q155.8 117.7 156.8 115.9Q157.9 114.2 158.6 113.7Q159.3 113.2 162 113.2Q164.7 113.1 165.8 113.4Q166.8 113.6 167.8 114.2Q168.7 114.7 169.2 114.6Q169.7 114.5 170 114Q170.3 113.5 170.1 112.8Q170 112.2 169.6 111.9Q169.2 111.6 167.8 111.3Q166.3 111 166.1 110.6Q165.8 110.3 166 110.1Q166.2 109.9 167.8 110.1Q169.3 110.4 170.5 109.7Q171.7 109 173.6 108.5Q175.5 108 178.5 107.9Q181.5 107.8 183.2 107.4ZM80.7 109.8Q83 108.8 83.6 108.8Q84.2 108.8 86.8 110.6Q89.3 112.3 91.1 113.9Q92.9 115.5 90.3 115.5Q87.7 115.6 83.9 115.8Q80.2 116 79.2 115.4Q78.3 114.7 78 113.8Q77.8 112.8 78.1 111.8Q78.4 110.7 80.7 109.8ZM94.4 117.8Q93.7 116.3 95.3 117.1Q97 118 99.3 119.8Q101.6 121.7 102.2 122.3Q102.9 123 102.2 122.9Q101.5 122.8 100.7 122.9Q99.8 122.9 99.1 123.4Q98.3 123.9 96.7 122.8Q95 121.7 95.1 120.4Q95.1 119.2 94.4 117.8ZM100 126.8Q100.1 126.3 102.4 128.1Q104.6 129.8 104.4 130.2Q104.2 130.5 103.5 130.5Q102.7 130.6 101.8 130.1Q101 129.7 100.5 128.4Q99.9 127.2 100 126.8Z", "shade2": "M114.4 85.8Q114.6 84.3 115.5 86.5Q116.5 88.7 119.1 91.7Q121.8 94.8 122.4 95.8Q123 96.8 124.3 96.9Q125.7 96.9 126.2 97.4Q126.7 97.8 126.5 98.2Q126.4 98.7 125.7 99.2Q124.9 99.8 124.5 101.2Q124.1 102.5 122.5 103.5Q120.8 104.5 120 104.7Q119.2 104.9 118.6 105.5Q118 106 117.2 105.9Q116.5 105.7 115.4 104.7Q114.4 103.7 112.2 102.3Q110 101 109 100Q107.9 99 110.1 95.6Q112.3 92.2 113.2 89.8Q114.2 87.3 114.4 85.8ZM81.1 110.1Q83.8 109 86.6 110.7Q89.5 112.4 90.2 113.2Q91 114 90.7 114.3Q90.3 114.6 87.7 114.8Q85 115.1 82.4 115.1Q79.8 115.1 79.1 114.8Q78.5 114.5 78.1 114Q77.8 113.5 77.9 112.8Q77.9 112 78.2 111.6Q78.5 111.2 81.1 110.1ZM181.6 110.2Q184.5 109.5 185.1 109.4Q185.7 109.4 186 109.7Q186.3 110 186.5 112Q186.8 114 186.6 114.5Q186.3 114.9 180 115.9Q173.7 116.8 173 116.7Q172.3 116.5 173.5 115.2Q174.6 113.8 174.7 112.7Q174.7 111.5 174.9 111.2Q175.2 110.9 176.9 110.9Q178.7 111 181.6 110.2ZM162.5 115.2Q163.6 114.8 164.2 114.9Q164.8 115 166.8 116.1Q168.8 117.2 165.4 117.7Q162 118.2 159.9 118.3Q157.8 118.4 157.5 118.3Q157.2 118.2 157.2 117.9Q157.2 117.7 158.1 116.6Q159 115.5 160.2 115.5Q161.3 115.5 162.5 115.2ZM96.5 119.2Q95.7 117.7 96.4 117.9Q97.2 118.1 99.2 119.8Q101.3 121.5 101.6 121.9Q101.9 122.3 101.5 122.4Q101.2 122.5 99.4 122.7Q97.6 123 97.5 121.8Q97.4 120.7 96.5 119.2Z", "light": "M118.3 75.9Q118.4 75.5 119 75.8Q119.6 76.2 119.5 76.6Q119.5 77.1 118.8 76.7Q118.1 76.3 118.3 75.9ZM123.4 85.2Q123.4 84.7 124.9 86Q126.3 87.3 131.9 90.7Q137.5 94.2 139.6 95.2Q141.7 96.3 143.7 96.7Q145.7 97.1 146.8 97.8Q148 98.5 162.1 96.2Q176.2 94 179.8 93.8Q183.3 93.6 183.8 93.9Q184.2 94.3 184.5 96.8Q184.8 99.2 184.7 99.6Q184.5 100 183.9 100.2Q183.3 100.3 179.7 100.7Q176 101.1 171.8 101Q167.7 101 166.8 101.3Q166 101.6 165 103Q164 104.5 163.2 105Q162.5 105.4 159.5 105.8Q156.5 106.2 154.3 106Q152.2 105.8 148.5 102.8Q144.8 99.9 144 99.6Q143.2 99.2 141.6 99Q140 98.9 135.2 95.3Q130.5 91.7 128.9 91Q127.3 90.3 125.4 88Q123.5 85.7 123.4 85.2ZM149.6 109.8Q150.5 109.2 151.7 109.4Q153 109.6 153.9 110.7Q154.7 111.8 154.6 112.9Q154.5 114 154.2 114.3Q153.8 114.6 153.4 114.6Q152.9 114.7 150.6 113.3Q148.3 112 148.6 111.2Q148.8 110.4 149.6 109.8ZM101.6 124.7Q101.6 124.3 102.8 124.7Q104 125.1 104.4 125.7Q104.8 126.3 104.7 126.8Q104.7 127.2 104.3 127.2Q104 127.2 103.4 126.8Q102.8 126.3 102.2 125.7Q101.6 125 101.6 124.7Z", "baton": "M55.8 68.1Q56.7 67.8 57.6 67.9Q58.5 68 59.5 68.4Q60.5 68.8 76.1 79.6Q91.7 90.4 93.1 91.1Q94.5 91.7 96.2 92Q98 92.4 99.4 93.6Q100.9 94.8 107.7 99.3Q114.5 103.8 115.1 104.9Q115.7 106 117.1 107.2Q118.5 108.4 120.2 109.1Q121.8 109.8 123 111Q124.1 112.2 126.3 113.2Q128.5 114.1 129.8 115.6Q131.2 117 133.9 118.9Q136.7 120.7 139.2 121.9Q141.7 123 144.9 125.1Q148.2 127.1 149.6 128.7Q151 130.2 152.5 130.7Q153.9 131.2 154.8 133.9Q155.7 136.7 154.4 139.8Q153.1 143 152.3 144.5Q151.4 146 150.6 146.8Q149.8 147.7 149.1 148Q148.3 148.4 146.9 148.6Q145.5 148.8 144.4 149.1Q143.3 149.4 142.5 149.1Q141.7 148.9 138.8 147.2Q136 145.5 134.7 144.4Q133.3 143.3 131.7 142.5Q130.1 141.7 124.8 137.7Q119.5 133.8 114.9 130.9Q110.3 128 109.1 126.9Q107.8 125.8 103.8 123.1Q99.7 120.3 92.4 114.9Q85 109.4 82.8 107.5Q80.5 105.5 78.9 104.8Q77.3 104 63.1 94.3Q48.9 84.5 48.4 83.8Q47.8 83.2 47.4 82.3Q47.1 81.5 47.3 79.8Q47.5 78.2 50.4 73.9Q53.3 69.7 54.1 69Q54.8 68.4 55.8 68.1Z", "bshade": "M47.9 80.2Q48.2 79.8 48.9 80Q49.5 80.2 58.4 86.1Q67.3 92.1 68.2 91.9Q69 91.7 71 90Q73 88.3 75.8 87.2Q78.6 86 78.6 86.3Q78.7 86.7 77.9 87.6Q77.1 88.5 76.8 89.5Q76.4 90.5 75.3 91.1Q74.2 91.8 73.9 92.2Q73.5 92.7 73.7 93.9Q73.9 95.2 74.7 96.2Q75.6 97.3 86.5 105.8Q97.4 114.2 110.1 122.5Q122.7 130.9 130.9 136.8Q139.2 142.6 139.6 142.7Q140 142.7 140.3 142.5Q140.7 142.3 141.7 140.5Q142.7 138.7 144.2 136.9Q145.7 135.1 147.7 133.9Q149.7 132.7 150.7 132.8Q151.7 132.8 152.5 133.7Q153.4 134.7 153.4 135.9Q153.5 137.2 152.9 138.8Q152.4 140.5 151 142.8Q149.5 145.1 148 146.8Q146.5 148.4 145.1 148.9Q143.7 149.3 142.6 149.1Q141.5 148.9 138.8 147.2Q136 145.5 134.7 144.4Q133.3 143.3 131.8 142.5Q130.2 141.7 124.8 137.7Q119.5 133.8 114.9 130.9Q110.4 128 107.8 125.9Q105.2 123.8 102.4 122.1Q99.7 120.3 96.9 117.8Q94.2 115.2 90 112.6Q85.8 110 84.7 108.5Q83.6 107 81.9 105.7Q80.2 104.3 77.1 102.3Q74 100.2 72.1 99.7Q70.3 99.2 59.9 92.1Q49.5 85 48.5 83.7Q47.5 82.5 47.5 81.6Q47.5 80.7 47.9 80.2Z", "blight": "M58.2 68.5Q58.5 68.2 59.5 68.5Q60.5 68.8 68.4 74.2Q76.3 79.7 78.5 81.2Q80.7 82.8 80.8 83.1Q80.9 83.3 80.6 83.4Q80.3 83.5 79.1 83.2Q77.8 82.9 68.3 76.4Q58.8 69.9 58.4 69.3Q57.9 68.8 58.2 68.5ZM49.1 76Q49.3 75.7 49.6 75.7Q50 75.7 58.8 81.8Q67.7 88 68.3 88.5Q68.9 89 68.9 89.3Q68.8 89.7 68.2 89.5Q67.7 89.3 58.4 83.1Q49.2 76.8 49 76.6Q48.9 76.3 49.1 76ZM84.3 86.8Q84 85.3 84.7 85.6Q85.5 85.9 88.6 88.2Q91.7 90.4 93.3 91.2Q95 92 96.2 93.2Q97.5 94.3 105 99.5Q112.5 104.8 113.8 105.3Q115 105.8 117 107.3Q119 108.7 120.2 109.2Q121.5 109.7 122.8 111Q124.2 112.2 126.3 113.2Q128.5 114.1 129.8 115.6Q131.2 117 133.8 118.8Q136.3 120.6 138.8 121.7Q141.2 122.8 145.4 125.8Q149.7 128.7 150.6 129.9Q151.6 131 150.3 131.3Q149 131.5 146.5 133.4Q144 135.2 143.3 135.3Q142.7 135.4 137.3 131Q132 126.6 123.2 120.7Q114.3 114.8 109.9 111.6Q105.5 108.4 102.4 106.2Q99.3 104.1 98 102.9Q96.7 101.7 96.6 101.4Q96.5 101.2 96.7 101.1Q96.8 101.1 98.7 101.9Q100.5 102.7 102.8 104.6Q105.2 106.5 107.8 107.7Q110.5 109 113.8 111.8Q117.2 114.5 119 115.7Q120.8 116.9 122.3 117.4Q123.8 117.8 128.3 120.6Q132.8 123.4 136.8 125.4Q140.8 127.5 141.8 127.6Q142.7 127.8 142.4 127.2Q142.2 126.7 138.7 123.9Q135.2 121.1 123.6 113.3Q112 105.5 99.2 97.6Q86.4 89.8 85.5 89Q84.6 88.2 84.3 86.8ZM81.3 98.2Q81 97.7 83.6 99Q86.2 100.3 89.7 102.5Q93.2 104.7 116.7 120.6Q140.3 136.5 140.8 137.2Q141.3 137.8 141 138.7Q140.7 139.5 139.8 139.8Q139 140 137.6 139.3Q136.2 138.5 117.4 125.3Q98.7 112.1 93 107.8Q87.3 103.5 84.5 101.1Q81.6 98.7 81.3 98.2Z"};
const HANDOFF_CUFFS = [["M176.9 88.5L180.8 118.2L188.8 117.1L184.9 87.4Z", "M181.1 89.1L184.6 116.5"]];
function baton(u) {
  const { x, y, scale, tilt, cx, cy } = HANDOFF, A = HANDOFF_ART, ink = 'stroke="#3d2b06" stroke-width="1.1" stroke-linejoin="round"';
  return `<g transform="translate(${x} ${y}) rotate(${tilt}) scale(${scale}) translate(${-cx} ${-cy})">
    <path d="${A.recv}" fill="url(#${u}m)" ${ink}/>
    <path d="${A.shade1}" fill="#5a3d0c" fill-opacity=".28" fill-rule="evenodd"/>
    <path d="${A.shade2}" fill="#3d2b06" fill-opacity=".38" fill-rule="evenodd"/>
    <path d="${A.light}" fill="#fff6d0" fill-opacity=".5" fill-rule="evenodd"/>
    <path d="${A.baton}" fill="#d9e64a" ${ink}/>
    <path d="${A.bshade}" fill="#7d8a1c" fill-opacity=".55" fill-rule="evenodd"/>
    <path d="${A.blight}" fill="#fbffd0" fill-opacity=".75" fill-rule="evenodd"/>
    ${HANDOFF_CUFFS.map(([band, stripe]) => `<path d="${band}" fill="#1f5a3a" ${ink}/><path d="${stripe}" stroke="#d9e64a" stroke-width="3"/>`).join('')}</g>`;
}
// Limited Edition: a string of pearls round the outside of the rim (the band is mother of pearl too).
const pearlString = (u, r = 52.6, n = 40, pr = 2.35) => Array.from({ length: n }, (_, i) => { const [x, y] = pol(r, i * 360 / n); return `<circle cx="${f(x)}" cy="${f(y)}" r="${pr}" fill="url(#${u}p)" stroke="#8f86ad" stroke-width=".45"/>`; }).join('');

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

// opts.centre: pad the space above so the coin is in the middle of the picture top to bottom, whatever hangs below it
// (a stand, a baton): a row of medals centred on each other then lines up by the coins (the profile's shelf).
function draw(b, size = 64, opts = {}) {
  const tier = TIERS[b.tier] ? b.tier : 'club', t = TIERS[tier], u = `md${++seq}`;
  const big = size >= 80, club = tier === 'club', unique = b.top === 'once';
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
  const passes = b.top === 'baton';
  const pearl = tier === 'special';
  const s = `${tier === 'slam' ? ribbon() : ''}${unique ? stand(u, big) : ''}
    <g filter="url(#${u}b)">${back}<circle cx="60" cy="60" r="50.5" fill="url(#${u}m)"/></g>
    ${pearl ? `<g filter="url(#${u}b)">${pearlString(u)}</g>` : ''}
    ${milled ? `<path d="${milled}" stroke="${shade}" stroke-opacity=".55" stroke-width="1"/>` : ''}
    ${club ? `<g filter="url(#${u}b)"><circle cx="60" cy="60" r="44" fill="url(#${u}m)"/></g>`
      : `<circle cx="60" cy="60" r="48" fill="${pearl ? `url(#${u}p)` : t.band}"/><circle cx="60" cy="60" r="48" fill="none" stroke="#000" stroke-opacity=".35" stroke-width=".8"/>`}
    ${letters}
    <g filter="url(#${u}b)"><circle cx="60" cy="60" r="38.5" fill="url(#${u}r)"/></g>
    ${size >= 36 && !club ? guilloche(u) : `<circle cx="60" cy="60" r="34" fill="url(#${u}s)"/>`}
    <g clip-path="url(#${u}c)">${art(u, b)}</g>
    <path d="M27 52 A34 34 0 0 1 80 31 Q56 30 40 48 Q33 56 30 66 Z" fill="url(#${u}g)" clip-path="url(#${u}c)"/>
    ${sheen}
    <circle cx="60" cy="60" r="34" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="1"/>
    ${passes ? `<g filter="url(#${u}b)">${baton(u)}</g>` : ''}
    ${tier === 'slam' && !passes ? `<g filter="url(#${u}b)">${topper(u)}</g>` : ''}`;
  // The baton can reach below the frame: the box grows downwards, round the same-sized coin.
  let [vb, k] = BOX[tier];
  if (passes) { const [x, y, w, h] = vb.split(' ').map(Number); vb = `${x} ${y} ${w} ${Math.max(h, 154 - y)}`; }
  // The stand reaches below the frame: the box grows downwards.
  if (unique) { const [x, y, w, h] = vb.split(' ').map(Number); vb = `${x} ${y} ${w} ${Math.max(h, 146 - y)}`; }
  if (opts.centre) { const [x, y, w, h] = vb.split(' ').map(Number), top = Math.min(y, 120 - (y + h)); vb = `${x} ${top} ${w} ${y + h - top}`; }
  return `<svg class="medal-svg medal-${tier}${passes ? ' medal-passes' : ''}${unique ? ' medal-once' : ''}" width="${Math.round(size * k)}" viewBox="${vb}" aria-hidden="true"><defs>${defs(u, t.metal)}</defs>${s}</svg>`;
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
