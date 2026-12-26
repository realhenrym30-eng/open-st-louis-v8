// Realistic building surfaces, all generated here (no photos): colour, relief (normal map) and shine.
// They are ILLUSTRATIVE: real materials at real sizes, but not pictures of the actual walls.
//
// draw(g, h, s, W, H, px) paints colour on g, height on h (white = proud, black = recessed) and
// shine on s (white = rough, black = glossy). px = pixels per metre.
import * as T from 'three';
import { ROOM_GLSL } from './rooms.js';

let seed = 11;
export const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const grey = v => { v = Math.max(0, Math.min(255, v | 0)); return `rgb(${v},${v},${v})`; };
const tone = (r, g, b, k) => `rgb(${Math.min(255, r * k) | 0},${Math.min(255, g * k) | 0},${Math.min(255, b * k) | 0})`;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export const fill = (c, style, x, y, w, h) => { c.fillStyle = style; c.fillRect(x, y, w, h); };

// Bake three canvases into colour + normal + roughness textures. alpha: optional mask canvas kept in the colour map.
export function bake(draw, W, H, px, { relief = 1.2, mask = false, grain = 5 } = {}) {
  const C = canvas(W, H), Hh = canvas(W, H), S = canvas(W, H), M = canvas(W, H);
  const [g, h, s, m] = [C, Hh, S, M].map(c => c.getContext('2d', { willReadFrequently: true }));
  fill(h, grey(128), 0, 0, W, H); fill(s, grey(225), 0, 0, W, H); fill(m, '#fff', 0, 0, W, H);
  draw(g, h, s, W, H, px, m);
  const c = g.getImageData(0, 0, W, H).data, hd = h.getImageData(0, 0, W, H).data, sd = s.getImageData(0, 0, W, H).data, md = m.getImageData(0, 0, W, H).data;
  const col = new Uint8Array(W * H * 4), nor = new Uint8Array(W * H * 4), rou = new Uint8Array(W * H * 4);
  const at = (x, y) => hd[(((y + H) % H) * W + (x + W) % W) * 4];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, o = ((H - 1 - y) * W + x) * 4, n = (rnd() - .5) * grain * 2;
    for (let k = 0; k < 3; k++) { col[o + k] = Math.max(0, Math.min(255, c[i + k] + n)); }
    col[o + 3] = mask ? md[i] : 255;
    const dx = (at(x - 1, y) - at(x + 1, y)) / 255 * relief * 2, dy = (at(x, y + 1) - at(x, y - 1)) / 255 * relief * 2, L = Math.hypot(dx, dy, 1);
    nor[o] = (dx / L * .5 + .5) * 255; nor[o + 1] = (dy / L * .5 + .5) * 255; nor[o + 2] = (1 / L * .5 + .5) * 255; nor[o + 3] = 255;
    rou[o] = rou[o + 1] = rou[o + 2] = sd[i]; rou[o + 3] = 255;
  }
  const tex = (d, srgb) => { const t = new T.DataTexture(d, W, H); t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; if (srgb) t.colorSpace = T.SRGBColorSpace; t.needsUpdate = true; return t; };
  return { map: tex(col, true), normalMap: tex(nor), roughnessMap: tex(rou) };
}

// ---------- masonry, drawn over any rectangle ----------
// Colours are light and near neutral where a building's own colour is multiplied in (tint = true).
export function bricks(g, h, s, x0, y0, w, H, px, [r, gg, b] = [236, 228, 222], vary = .16) {
  const ch = .0762 * px * 1.0, bw = .213 * px;                 // course 3 inches, brick 8.4 inches with its joint
  const rows = Math.max(1, Math.round(H / ch)), ph = H / rows, cols = Math.max(1, Math.round(w / bw)), pw = w / cols, j = Math.max(1, .010 * px);
  fill(g, tone(r, gg, b, .80), x0, y0, w, H); fill(h, grey(105), x0, y0, w, H);
  for (let i = 0; i < rows; i++) for (let k = -1; k <= cols; k++) {
    const x = x0 + (k + (i % 2) * .5) * pw, a = Math.max(x, x0), e = Math.min(x + pw - j, x0 + w); if (e <= a) continue;
    const t = 1 - vary * rnd() - (rnd() < .06 ? .16 : 0);
    fill(g, tone(r, gg * (1 - vary * .3 * rnd()), b * (1 - vary * .3 * rnd()), t), a, y0 + i * ph, e - a, ph - j); fill(h, grey(138 + rnd() * 14), a, y0 + i * ph, e - a, ph - j);
  }
}
export function ashlar(g, h, s, x0, y0, w, H, px, [r, gg, b] = [240, 236, 228], bw = 1.1, bh = .45, rough = 0) {
  const rows = Math.max(1, Math.round(H / (bh * px))), ph = H / rows, cols = Math.max(1, Math.round(w / (bw * px))), pw = w / cols, j = Math.max(1, .012 * px);
  fill(g, tone(r, gg, b, .78), x0, y0, w, H); fill(h, grey(100), x0, y0, w, H);
  for (let i = 0; i < rows; i++) for (let k = -1; k <= cols; k++) {
    const x = x0 + (k + (i % 2) * .5) * pw, a = Math.max(x, x0), e = Math.min(x + pw - j, x0 + w); if (e <= a) continue;
    fill(g, tone(r, gg, b, 1 - .10 * rnd()), a, y0 + i * ph, e - a, ph - j); fill(h, grey(140 + rnd() * 12), a, y0 + i * ph, e - a, ph - j);
    if (rough) for (let n = 0; n < 26; n++) { const v = 120 + rnd() * 110; h.globalAlpha = .5; fill(h, grey(v), a + rnd() * (e - a) * .9, y0 + (i + rnd() * .85) * ph, (e - a) * .16, ph * .18); h.globalAlpha = 1; }
  }
}
export function speckle(g, x, y, w, H, n, lo, hi, a = .25, size = 2) { g.globalAlpha = a; for (let i = 0; i < n; i++) fill(g, grey(lo + rnd() * (hi - lo)), x + rnd() * w, y + rnd() * H, size, size); g.globalAlpha = 1; }

// ---------- plain surfaces for the hand-built landmarks: [metres covered, draw, options, material] ----------
// Weathered boulder: blotches, mineral grain and a few hairline cracks.
function boulderSkin(g, h, W, H, base, tones) {
  fill(g, base, 0, 0, W, H); for (let i = 0; i < 420; i++) { const x = rnd() * W, y = rnd() * H, r = 24 + rnd() * 130, t = tones[Math.floor(rnd() * tones.length)], dark = rnd(); for (const [ox, oy] of [[0, 0], [W, 0], [-W, 0], [0, H], [0, -H]]) { const X = x + ox, Y = y + oy; if (X + r < 0 || X - r > W || Y + r < 0 || Y - r > H) continue; const q = g.createRadialGradient(X, Y, 0, X, Y, r); q.addColorStop(0, `rgba(${t},.34)`); q.addColorStop(1, `rgba(${t},0)`); g.fillStyle = q; g.fillRect(X - r, Y - r, r * 2, r * 2); const v = dark > .5 ? 200 : 70, z = h.createRadialGradient(X, Y, 0, X, Y, r); z.addColorStop(0, `rgba(${v},${v},${v},.3)`); z.addColorStop(1, `rgba(${v},${v},${v},0)`); h.fillStyle = z; h.fillRect(X - r, Y - r, r * 2, r * 2); } }
  speckle(g, 0, 0, W, H, 16000, 40, 230, .2, 4); speckle(h, 0, 0, W, H, 14000, 60, 200, .4, 5);
  for (let c = 0; c < 16; c++) { let x = rnd() * W, y = rnd() * H, a = rnd() * 6.3; for (const [q, col, w] of [[g, 'rgba(48,30,26,.45)', 2.5], [h, 'rgba(20,20,20,.7)', 4]]) { let X = x, Y = y, A = a; q.strokeStyle = col; q.lineWidth = w; q.beginPath(); q.moveTo(X, Y); for (let k = 0; k < 9; k++) { A += Math.sin(c * 7 + k * 3.1) * .5; X += Math.cos(A) * 26; Y += Math.sin(A) * 26; q.lineTo(X, Y); } q.stroke(); } }
}
const PLAIN = {
  darkbrick: [2.56, (g, h, s, W, H, px) => bricks(g, h, s, 0, 0, W, H, px, [112, 78, 68], .26)],
  rose: [3.4, (g, h, s, W, H, px) => ashlar(g, h, s, 0, 0, W, H, px, [206, 150, 134], .62, .28, 1)],
  ballast: [2, (g, h, s, W, H) => { fill(g, '#77726b', 0, 0, W, H); speckle(g, 0, 0, W, H, 9000, 70, 190, .7, 14); speckle(h, 0, 0, W, H, 9000, 60, 230, .7, 14); }],
  redbrick: [2.56, (g, h, s, W, H, px) => bricks(g, h, s, 0, 0, W, H, px, [166, 120, 104], .2)],
  buffbrick: [2.56, (g, h, s, W, H, px) => bricks(g, h, s, 0, 0, W, H, px, [190, 172, 142], .18)],
  whitebrick: [2.56, (g, h, s, W, H, px) => bricks(g, h, s, 0, 0, W, H, px, [234, 230, 220], .07)],
  limestone: [4.4, (g, h, s, W, H, px) => { ashlar(g, h, s, 0, 0, W, H, px, [212, 205, 190], 1.1, .55); speckle(g, 0, 0, W, H, 2500, 150, 230, .15); }],
  rockface: [4.4, (g, h, s, W, H, px) => ashlar(g, h, s, 0, 0, W, H, px, [186, 178, 162], 1.1, .55, 1), { relief: 2.2 }],
  granite: [4.4, (g, h, s, W, H, px) => { ashlar(g, h, s, 0, 0, W, H, px, [176, 172, 168], 1.4, .73); speckle(g, 0, 0, W, H, 9000, 70, 240, .3); }],
  sandstone: [4.4, (g, h, s, W, H, px) => ashlar(g, h, s, 0, 0, W, H, px, [156, 126, 108], 1.1, .55)],
  terracotta: [1.2, (g, h, s, W, H) => {   // stylised leaf-and-roundel relief
    fill(g, '#a2715f', 0, 0, W, H); const n = 3, c = W / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const x = (i + .5) * c, y = (j + .5) * c;
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; for (const [q, u, v] of [[h, grey(210), 0], [g, '#b08170', 0]]) { q.fillStyle = u; q.beginPath(); q.ellipse(x + Math.cos(a) * c * .26, y + Math.sin(a) * c * .26, c * .17, c * .07, a, 0, 7); q.fill(); } }
      for (const [q, u] of [[h, grey(240)], [g, '#ba8d7c']]) { q.fillStyle = u; q.beginPath(); q.arc(x, y, c * .1, 0, 7); q.fill(); } } }, { relief: 2 }],
  concrete: [4, (g, h, s, W, H) => { fill(g, '#c9c5bb', 0, 0, W, H); speckle(g, 0, 0, W, H, 7000, 130, 235, .12, 3); for (let y = 0; y < H; y += H / 4) { fill(h, grey(95), 0, y, W, 2); fill(g, '#b3aea3', 0, y, W, 2); } }],
  white: [3, (g, h, s, W, H) => { fill(g, '#eeece5', 0, 0, W, H); speckle(g, 0, 0, W, H, 3000, 190, 255, .15, 3); }],
  greentile: [2, (g, h, s, W, H) => {   // glazed barrel tile
    fill(g, '#5c7d70', 0, 0, W, H); fill(s, grey(110), 0, 0, W, H); const c = W / 8, r = H / 6;
    for (let i = 0; i < 8; i++) { const k = g.createLinearGradient(i * c, 0, (i + 1) * c, 0), q = h.createLinearGradient(i * c, 0, (i + 1) * c, 0); for (const [t, a, b] of [[0, '#3e5a4f', 40], [.5, '#769888', 230], [1, '#3e5a4f', 40]]) { k.addColorStop(t, a); q.addColorStop(t, grey(b)); } fill(g, k, i * c, 0, c, H); fill(h, q, i * c, 0, c, H); }
    for (let j = 0; j < 6; j++) { g.globalAlpha = .35; fill(g, '#1e3a2f', 0, j * r, W, 4); g.globalAlpha = 1; } }, { relief: 1.6 }],
  redtile: [2, (g, h, s, W, H) => {
    fill(g, '#97695a', 0, 0, W, H); const c = W / 8, r = H / 6;
    for (let i = 0; i < 8; i++) { const k = g.createLinearGradient(i * c, 0, (i + 1) * c, 0), q = h.createLinearGradient(i * c, 0, (i + 1) * c, 0); for (const [t, a, b] of [[0, '#5f4036', 40], [.5, '#aa7d6d', 230], [1, '#5f4036', 40]]) { k.addColorStop(t, a); q.addColorStop(t, grey(b)); } fill(g, k, i * c, 0, c, H); fill(h, q, i * c, 0, c, H); }
    for (let j = 0; j < 6; j++) { g.globalAlpha = .3; fill(g, '#3c1b12', 0, j * r, W, 4); g.globalAlpha = 1; } }, { relief: 1.6 }],
  copper: [3, (g, h, s, W, H) => { fill(g, '#8aa79b', 0, 0, W, H); speckle(g, 0, 0, W, H, 5000, 110, 215, .18, 4); fill(s, grey(150), 0, 0, W, H); for (let i = 0; i < 6; i++) { fill(h, grey(235), i * W / 6, 0, 6, H); fill(g, '#93b8a8', i * W / 6, 0, 6, H); fill(g, '#5f8576', i * W / 6 + 6, 0, 3, H); } }],
  greenmetal: [1.8, (g, h, s, W, H) => { fill(g, '#86b8a2', 0, 0, W, H); speckle(g, 0, 0, W, H, 2500, 130, 215, .1, 5); fill(s, grey(140), 0, 0, W, H); for (let i = 0; i < 4; i++) { const x = i * W / 4; fill(h, grey(245), x, 0, 16, H); fill(g, '#9ccbb5', x, 0, 14, H); fill(g, '#587f6e', x + 14, 0, 10, H); } }],
  bluemetal: [1.8, (g, h, s, W, H) => { fill(g, '#7ea6a8', 0, 0, W, H); speckle(g, 0, 0, W, H, 2500, 130, 215, .1, 5); fill(s, grey(140), 0, 0, W, H); for (let i = 0; i < 4; i++) { const x = i * W / 4; fill(h, grey(245), x, 0, 16, H); fill(g, '#9abfc0', x, 0, 14, H); fill(g, '#4d7376', x + 14, 0, 10, H); } }],
  giraffehide: [1.5, (g, h, s, W, H) => { const n = 7, P = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) P.push([(i + .5 + (rnd() - .5) * .62) * W / n, (j + .5 + (rnd() - .5) * .62) * H / n, .82 + rnd() * .34]); const im = g.createImageData(W, H), d = im.data; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let a = 1e9, b = 1e9, c = 1; for (const [X, Y, k] of P) { let dx = Math.abs(x - X), dy = Math.abs(y - Y); if (dx > W / 2) dx = W - dx; if (dy > H / 2) dy = H - dy; const q = Math.sqrt(dx * dx + dy * dy); if (q < a) { b = a; a = q; c = k; } else if (q < b) b = q; } const o = (y * W + x) * 4, e = Math.min(1, Math.max(0, (b - a - 13) / 7)); d[o] = 233 + (138 * c - 233) * e; d[o + 1] = 214 + (82 * c - 214) * e; d[o + 2] = 180 + (50 * c - 180) * e; d[o + 3] = 255; } g.putImageData(im, 0, 0); }, { relief: .3 }],
  slaterock: [5, (g, h, s, W, H) => boulderSkin(g, h, W, H, '#5b6067', ['66,72,80', '120,124,128', '84,88,94', '104,82,70', '48,52,60']), { relief: 2.2 }],
  battens: [2.4, (g, h, s, W, H) => { fill(g, '#8d8270', 0, 0, W, H); speckle(g, 0, 0, W, H, 3000, 110, 170, .15, 5); for (let i = 0; i < 6; i++) { const x = i * W / 6; fill(h, grey(230), x, 0, 26, H); fill(g, '#978c7a', x, 0, 24, H); fill(g, '#5f5648', x + 24, 0, 8, H); } }],
  brownshake: [3, (g, h, s, W, H) => { const r = H / 14, c = W / 12; for (let j = 0; j < 14; j++) for (let i = -1; i < 12; i++) { const x = (i + (j % 2) / 2) * c, k = .75 + rnd() * .4; fill(g, tone(92, 74, 64, k), x, j * r, c - 2, r - 2); fill(h, grey(110 + rnd() * 70), x, j * r, c - 2, r - 2); } }],
  fieldstone: [2.8, (g, h, s, W, H) => { fill(g, '#4f483f', 0, 0, W, H); fill(h, grey(40), 0, 0, W, H); const T1 = [[168, 150, 126], [142, 130, 116], [186, 166, 134], [122, 112, 104], [160, 132, 100], [150, 140, 130]], rows = 13; let y = 0; for (let j = 0; j < rows; j++) { const z = H / rows; let x = -rnd() * 90, x0 = x; while (x < W + 10) { const w = 60 + rnd() * 190, t = T1[Math.floor(rnd() * 6)], k = .82 + rnd() * .32, b = 5 + rnd() * 5, up = rnd() * 5; for (const ox of [0, W, -W]) { if (x + ox > W || x + ox + w < 0) continue; if (ox && Math.abs(x - x0) > 1 && x + w < W) continue; for (const [q, f] of [[g, tone(...t, k)], [h, grey(130 + rnd() * 90)]]) { q.fillStyle = f; q.beginPath(); q.roundRect(x + ox + 3, y + 2 + up, w - 6, z - 5 - up * .5, b); q.fill(); } } x += w; } y += z; } speckle(g, 0, 0, W, H, 9000, 70, 210, .16, 5); speckle(h, 0, 0, W, H, 6000, 90, 200, .3, 7); }, { relief: 2.2 }],
  mauveblock: [3.2, (g, h, s, W, H, px) => ashlar(g, h, s, 0, 0, W, H, px, [190, 154, 148], .4, .2, 1), { relief: 2.4 }],
  entryblock: [3.2, (g, h, s, W, H, px) => ashlar(g, h, s, 0, 0, W, H, px, [138, 108, 102], .4, .2, 1), { relief: 2.4 }],
  drystone: [2.8, (g, h, s, W, H) => { fill(g, '#2b2c26', 0, 0, W, H); fill(h, grey(40), 0, 0, W, H); const T1 = [[104, 106, 92], [88, 92, 80], [122, 120, 102], [76, 78, 70], [112, 108, 90], [96, 100, 84]], rows = 15; let y = 0; for (let j = 0; j < rows; j++) { const z = H / rows; let x = -rnd() * 90, x0 = x; while (x < W + 10) { const w = 60 + rnd() * 190, t = T1[Math.floor(rnd() * 6)], k = .82 + rnd() * .32, b = 5 + rnd() * 5, up = rnd() * 5; for (const ox of [0, W, -W]) { if (x + ox > W || x + ox + w < 0) continue; if (ox && Math.abs(x - x0) > 1 && x + w < W) continue; for (const [q, f] of [[g, tone(...t, k)], [h, grey(130 + rnd() * 90)]]) { q.fillStyle = f; q.beginPath(); q.roundRect(x + ox + 3, y + 2 + up, w - 6, z - 5 - up * .5, b); q.fill(); } } x += w; } y += z; } speckle(g, 0, 0, W, H, 9000, 70, 210, .16, 5); speckle(h, 0, 0, W, H, 6000, 90, 200, .3, 7); }, { relief: 2.2 }],
  mulch: [3, (g, h, s, W, H) => { fill(g, '#6b4a30', 0, 0, W, H); const C = [[150, 98, 52], [176, 122, 66], [110, 72, 44], [84, 56, 38], [190, 142, 84], [128, 84, 50]]; for (let i = 0; i < 5200; i++) { const x = rnd() * W, y = rnd() * H, w = 8 + rnd() * 26, z = 3 + rnd() * 9, a = rnd() * 3.14, t = C[Math.floor(rnd() * 6)]; for (const [q, f] of [[g, tone(...t, .75 + rnd() * .45)], [h, grey(80 + rnd() * 150)]]) { q.save(); q.translate(x, y); q.rotate(a); q.fillStyle = f; q.beginPath(); q.ellipse(0, 0, w / 2, z / 2, 0, 0, 7); q.fill(); q.restore(); } } }, { relief: 1.6 }],
  rubber: [2.4, (g, h, s, W, H) => { fill(g, '#93604a', 0, 0, W, H); speckle(g, 0, 0, W, H, 30000, 50, 190, .28, 5); speckle(h, 0, 0, W, H, 22000, 80, 190, .5, 5); }],
  asphaltpath: [3, (g, h, s, W, H) => { fill(g, '#8a8f8d', 0, 0, W, H); speckle(g, 0, 0, W, H, 30000, 60, 200, .22, 4); speckle(h, 0, 0, W, H, 20000, 90, 170, .4, 4); }],
  pinkrock: [5, (g, h, s, W, H) => boulderSkin(g, h, W, H, '#b7a394', ['150,122,112', '212,196,178', '168,146,132', '96,84,78']), { relief: 2.8 }],
  bluetiles: [2.4, (g, h, s, W, H) => { fill(g, '#a9c6d6', 0, 0, W, H); fill(s, grey(80), 0, 0, W, H); const n = 12, c = W / n; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const pale = i % 6 === 0 || j % 6 === 0; fill(g, pale ? tone(150, 186, 206, .92 + rnd() * .14) : tone(62, 118, 160, .86 + rnd() * .3), i * c + 2, j * c + 2, c - 4, c - 4); fill(h, grey(190), i * c + 3, j * c + 3, c - 6, c - 6); } }],
  buffstucco: [4, (g, h, s, W, H) => { fill(g, '#d8c3a0', 0, 0, W, H); for (let i = 0; i < 260; i++) { const x = rnd() * W, y = rnd() * H, r = 30 + rnd() * 120, q = g.createRadialGradient(x, y, 0, x, y, r), a = rnd() < .5 ? '176,146,106' : '238,220,188'; q.addColorStop(0, `rgba(${a},.16)`); q.addColorStop(1, `rgba(${a},0)`); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); } speckle(g, 0, 0, W, H, 12000, 150, 245, .16, 3); speckle(h, 0, 0, W, H, 26000, 70, 190, .5, 4); }, { relief: 1.3 }],
  creamstucco: [4, (g, h, s, W, H) => { fill(g, '#e3dcc0', 0, 0, W, H); for (let i = 0; i < 260; i++) { const x = rnd() * W, y = rnd() * H, r = 30 + rnd() * 120, q = g.createRadialGradient(x, y, 0, x, y, r), a = rnd() < .5 ? '206,192,152' : '246,240,222'; q.addColorStop(0, `rgba(${a},.16)`); q.addColorStop(1, `rgba(${a},0)`); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); } speckle(g, 0, 0, W, H, 12000, 150, 245, .16, 3); speckle(h, 0, 0, W, H, 26000, 70, 190, .5, 4); }, { relief: 1.3 }],
  glazedterra: [4, (g, h, s, W, H, px) => ashlar(g, h, s, 0, 0, W, H, px, [232, 230, 220], 1, .5)],
  redgranite: [5, (g, h, s, W, H) => boulderSkin(g, h, W, H, '#84584b', ['100,60,50', '158,118,104', '122,80,68', '78,50,44']), { relief: 2.4 }],
  catrock: [5, (g, h, s, W, H) => boulderSkin(g, h, W, H, '#b3967f', ['150,112,92', '206,184,160', '172,134,112', '118,94,80']), { relief: 2.4 }],
  tanrock: [5, (g, h, s, W, H) => boulderSkin(g, h, W, H, '#a5937a', ['122,106,86', '200,184,156', '142,124,100', '86,76,64']), { relief: 2.4 }],
  greyrock: [5, (g, h, s, W, H) => boulderSkin(g, h, W, H, '#8d857a', ['104,96,88', '176,168,156', '120,112,102', '70,66,62']), { relief: 2.4 }],
  slate: [3, (g, h, s, W, H) => { const r = H / 14, c = W / 12; for (let j = 0; j < 14; j++) for (let i = -1; i < 12; i++) { const x = (i + (j % 2) / 2) * c, k = .78 + rnd() * .3; fill(g, tone(104, 108, 114, k), x, j * r, c - 2, r - 2); fill(h, grey(110 + rnd() * 60), x, j * r, c - 2, r - 2); } }],
  roofing: [6, (g, h, s, W, H) => { fill(g, '#b9b6ae', 0, 0, W, H); speckle(g, 0, 0, W, H, 9000, 120, 235, .25, 2); }],
  seats: [1.7, (g, h, s, W, H) => { fill(g, '#8f8d88', 0, 0, W, H); for (let j = 0; j < 2; j++) { fill(g, '#7d3a42', 0, (j * .5 + .1) * H, W, H * .28); fill(h, grey(230), 0, (j * .5 + .1) * H, W, H * .28); } for (let i = 0; i < 3; i++) fill(g, '#55282d', i * W / 3, 0, 6, H); }],
};
export const mats = {};
// Sky reflections for the shiny ones, and lit windows at dusk.
const SHINY = { glass: 1, darkglass: 1, clearglass: .8, domeglass: 1.2, steel: .6, aluminium: .7, gold: .9, arch: 1, copper: .3, lilac: .7, carwindow: 1 }, now = { tex: null, night: false };
export const night = { value: 0 };
// Glass you can look through, and masonry that weathers: streaks, darker bases, uneven tone.
function seeInside(m, shop) { m.customProgramCacheKey = () => 'inside' + shop; m.onBeforeCompile = s => { s.uniforms.uNight = night; s.vertexShader = 'varying vec2 vRm; varying vec3 vWp, vWn;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRm = uv; vWp = (modelMatrix * vec4(position, 1.0)).xyz; vWn = normalize(mat3(modelMatrix) * normal);');
  s.fragmentShader = 'varying vec2 vRm; varying vec3 vWp, vWn; uniform float uNight;\n' + ROOM_GLSL + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float dC = distance(cameraPosition, vWp), nr = (1.0 - smoothstep(90.0, 220.0, dC)) * step(abs(vWn.y), 0.4); vec3 S = ${shop ? 'vec3(5.2, 3.7, 7.5)' : 'vec3(3.3, 3.5, 4.8)'}; vec2 id = floor(vRm / S.xy); vec3 lk = vec3(0.0);
      float on = step(${shop ? '0.10' : '0.42'}, rh(id + 5.5)) * min(1.0, uNight);
      if (nr > 0.01) { vec3 N = normalize(vec3(vWn.x, 0.0, vWn.z)) * (gl_FrontFacing ? 1.0 : -1.0), Q = cross(N, vec3(0.0, 1.0, 0.0)), r = normalize(vWp - cameraPosition); Q = normalize(Q * sign(dot(dFdx(vWp), Q) * dFdx(vRm.x) + dot(dFdy(vWp), Q) * dFdy(vRm.x) + 1e-9)); lk = roomAt(mod(vRm, S.xy), vec3(dot(r, Q), r.y, -dot(r, N)), S, id, on, ${shop ? '1.0' : '0.0'}); }
      diffuseColor.rgb = mix(diffuseColor.rgb, lk * 1.3 * (1.0 - min(1.0, uNight)), nr * 0.9); totalEmissiveRadiance = mix(emissive * on, lk * uNight * ${shop ? '1.25' : '0.95'}, nr);`); }; }
function weather(m) { m.customProgramCacheKey = () => 'weather'; m.onBeforeCompile = s => { s.vertexShader = 'varying vec2 vRm; varying vec3 vWp;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRm = uv; vWp = (modelMatrix * vec4(position, 1.0)).xyz;'); s.fragmentShader = 'varying vec2 vRm; varying vec3 vWp;\n' + ROOM_GLSL + `float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(rh(i), rh(i + vec2(1, 0)), f.x), mix(rh(i + vec2(0, 1)), rh(i + vec2(1, 1)), f.x), f.y); }\n` + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float w1 = vn(vRm * vec2(0.23, 0.17)) * 0.6 + vn(vRm * vec2(1.4, 0.13) + 9.0) * 0.4, w2 = vn(vRm * vec2(5.0, 0.35) + 31.0); diffuseColor.rgb *= 0.80 + 0.32 * w1 - 0.10 * smoothstep(0.62, 0.95, w2); diffuseColor.rgb *= 1.0 - 0.20 * exp(-max(vRm.y, 0.0) / 0.9);`); }; }
export const signs = [];   // lettering that glows more after dark: { m, k }
const NEON = { neonred: 0xff2a2a, neonpink: 0xff3fa4, neonblue: 0x2f6bff, neonpurple: 0x9a35ff, neonyellow: 0xffc02e, neongreen: 0x35ff86, neonwhite: 0xfff0dc, neonteal: 0x22e0d8, bulb: 0xffcf7a };
function light(m) {
  if (/^pool_/.test(m.name)) { m.opacity = [0, .25, .55][+now.night]; return; }
  if (m.name in NEON) { m.emissiveIntensity = [.8, 3.2, 5][+now.night]; return; }
  const k = SHINY[m.name]; if (k && now.tex) { m.envMap = now.tex; m.envMapIntensity = k * (now.night > 1 ? .5 : 1); }
  if (m.name === 'shopglass') { m.envMap = now.tex; m.envMapIntensity = 1; m.emissive.set(0xffc98a); m.emissiveIntensity = [.04, .45, .5][+now.night]; return; }
  if (m.name === 'lampglass') { m.emissive.set(0xffd9a0); m.emissiveIntensity = [0, 3, 6][+now.night]; return; }
  if (/glass$/.test(m.name)) { m.emissive.set(now.night ? 0xffb463 : 0); m.emissiveIntensity = now.night > 1 ? .55 : .3; }
}
export function setSurfaces(tex, n) { night.value = [0, .75, 1][+n]; now.tex = tex; now.night = n; for (const m of Object.values(mats)) light(m); for (const q of signs) q.m.emissiveIntensity = q.k * [.25, 1.3, 2.6][+n]; }
export function addSign(m, k) { signs.push({ m, k }); m.emissiveIntensity = k * [.25, 1.3, 2.6][+now.night]; }
export function adopt(m) { mats['_' + m.name] = m; light(m); return m; }
export function surface(name) {
  if (mats[name]) return mats[name];
  const std = o => new T.MeshStandardMaterial({ roughness: .8, ...o });
  const flat = {
    steel: { color: 0x59666c, roughness: .55, metalness: .4 }, darkmetal: { color: 0x4a4f52, roughness: .5, metalness: .5 }, aluminium: { color: 0xc4c9c9, roughness: .42, metalness: .55 },
    glass: { color: 0x4d5d69, roughness: .08, metalness: .5 }, darkglass: { color: 0x2c3a45, roughness: .1, metalness: .45 }, domeglass: { color: 0x39434a, roughness: .12, metalness: .25, transparent: true, opacity: .4, side: T.DoubleSide, depthWrite: false }, clearglass: { color: 0xb9cccc, roughness: .06, metalness: .15, transparent: true, opacity: .38, side: T.DoubleSide, depthWrite: false },
    gold: { color: 0xc9a544, roughness: .3, metalness: .8 }, wood: { color: 0x7b5a3c }, orange: { color: 0xc8692c }, yellow: { color: 0xe3a81e, roughness: .45 }, red: { color: 0xa8322c, roughness: .5 }, blue: { color: 0x2f5a86, roughness: .5 },
    carwindow: { color: 0x14181c, roughness: .05, metalness: .4 }, headlamp: { color: 0xe8ecef, roughness: .15 }, taillamp: { color: 0x7a1414, roughness: .3 },
    shopglass: { color: 0x3a3a36, roughness: .06, metalness: .3 }, lampglass: { color: 0xf4ecd8, roughness: .4 }, lampgreen: { color: 0x1f5a4c, roughness: .5, metalness: .2 }, tyre: { color: 0x16171a, roughness: .9 },
    spray: { color: 0xf2f7fa, roughness: .4, transparent: true, opacity: .5, depthWrite: false },
    basalt: { color: 0x4a4b4d, roughness: .7 },
    bronze: { color: 0x4f5f50, roughness: .6, metalness: .35 }, teal: { color: 0x4f8f8c }, pink: { color: 0xd9a7a0 }, water: { color: 0x3f6f80, roughness: .08, metalness: .2 }, sand: { color: 0xd3bf95, roughness: 1 }, rock: { color: 0x9b8b76, roughness: 1 }, rockdark: { color: 0x6e645a, roughness: 1 }, bluetile: { color: 0x3f6d9c, roughness: .5 }, cream: { color: 0xf0e6cc }, crimson: { color: 0x8f2f33 }, thatch: { color: 0xa88f5d, roughness: 1 },
    redrock: { color: 0x94503d, roughness: 1 }, redrock2: { color: 0x7a3f30, roughness: 1 }, redrock3: { color: 0xa8614a, roughness: 1 }, redsoil: { color: 0xa08872, roughness: 1 },
    greyfur: { color: 0x8b8782, roughness: 1 }, brownfur: { color: 0x7a5638, roughness: 1 }, tanfur: { color: 0xc49a5e, roughness: 1 }, whitefur: { color: 0xe9e4d6, roughness: 1 }, blackfur: { color: 0x2b2826, roughness: 1 }, flamingo: { color: 0xe58a86, roughness: 1 },
    grass: { color: 0x6f8660, roughness: 1 }, dirt: { color: 0xa38c72, roughness: 1 }, green: { color: 0x5d7f56 }, stucco: { color: 0xe6dcc4 }, rust: { color: 0x7d4b33, roughness: .7, metalness: .3 }, black: { color: 0x1d2022, roughness: .6 }, lilac: { color: 0xe4e6ea, roughness: .35 },
  }[name];
  let m;
  if (name in NEON) m = std({ color: NEON[name], emissive: NEON[name], roughness: .4 });
  else if (/^awn_/.test(name)) m = std({ color: '#' + name.slice(4), roughness: .95, side: T.DoubleSide });
  else if (/^paint_/.test(name)) m = std({ color: '#' + name.slice(6), roughness: .45, metalness: .1 });
  else if (/^pool_/.test(name)) { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), q = g.createRadialGradient(32, 32, 0, 32, 32, 32), h = '#' + name.slice(5); q.addColorStop(0, h); q.addColorStop(1, h + '00'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; m = new T.MeshBasicMaterial({ map: t, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -40 }); }
  else if (flat) m = std(flat);
  else {
    if (!PLAIN[name]) { console.warn('skipped: no material called', name); return surface('stucco'); }
    const [size, draw, opt] = PLAIN[name], t = bake(draw, 1024, 1024, 1024 / size, { relief: 1.7, ...(opt || {}) });
    for (const x of Object.values(t)) x.repeat.set(1 / size, 1 / size);   // UVs are in metres
    m = std({ ...t, roughness: 1, normalScale: new T.Vector2(1, 1) });
  }
  if (/^(shopglass|darkglass|glass|blue)$/.test(name)) seeInside(m, name === 'shopglass'); else if (PLAIN[name] && !/ballast|roofing|slate|tile|copper|seats|metal|rock|redgranite|hide|mulch|rubber|asphalt|drystone/.test(name)) weather(m);
  m.name = name; mats[name] = m; light(m); return m;
}
