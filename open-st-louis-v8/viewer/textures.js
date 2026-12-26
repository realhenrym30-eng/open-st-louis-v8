// Procedural textures and materials. All facades are ILLUSTRATIVE: they show the
// kind of wall a building probably has, not a photo of the real one.
//
// Facade textures cover exactly one bay (column of windows) by one floor, so the
// geometry code can line windows up with the building's real floor count.
// The alpha channel is a mask, not transparency:
//   255 = wall (takes the building's colour)
//   0 = window (a little shiny, some lit at dusk)
import * as T from 'three';
import { ROOM_GLSL } from './rooms.js';
import { bake, bricks, ashlar, speckle, fill, grey } from './surfaces.js';

export const dusk = { value: 0 };      // shared uniform, 0 = day, 1 = dusk
export const quality = { value: 0 };   // 1 = colour buildings by how their height is known

// Aerial mosaic for the pilot, shared by the ground and every roof. box = west x, north z, width, depth (scene metres).
const blank = () => { const t = new T.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); t.needsUpdate = true; return t; }, blank3 = () => { const t = new T.DataArrayTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, 1); t.needsUpdate = true; return t; };
// tiles: sharp aerial, one layer per near cell. far: the whole city. cells: per cell, layer + 1 and whether its detailed model is standing.
// box: west edge, south edge (metres), cell width, cell height. n: columns, rows.
export const drape = { tiles: { value: blank3() }, far: { value: blank() }, cells: { value: blank() }, box: { value: new T.Vector4(0, 0, 1, 1) }, n: { value: new T.Vector2(1, 1) }, on: { value: 0 }, want: true };
// One tone for all aerial pixels: a little lighter and calmer, so photo and model read as one material.
export const DRAPE_GLSL = `
  uniform sampler2DArray uTiles; uniform sampler2D uFar, uCells; uniform vec4 uDrapeBox; uniform vec2 uDrapeN; uniform float uDrapeOn;
  vec4 cellInfo(vec2 xz) { ivec2 c = ivec2(floor((vec2(xz.x, -xz.y) - uDrapeBox.xy) / uDrapeBox.zw)); if (c.x < 0 || c.y < 0 || c.x >= int(uDrapeN.x) || c.y >= int(uDrapeN.y)) return vec4(0.0); return texelFetch(uCells, c, 0); }
  vec3 aerialAt(vec2 xz, float blur) {
    vec2 c = (vec2(xz.x, -xz.y) - uDrapeBox.xy) / uDrapeBox.zw, dx = dFdx(c) * exp2(blur), dy = dFdy(c) * exp2(blur); float layer = floor(cellInfo(xz).r * 255.0 + 0.5);
    if (layer < 0.5) return textureGrad(uFar, c / uDrapeN, dx / uDrapeN, dy / uDrapeN).rgb;
    float m = exp2(blur) * 0.0008; vec2 f = clamp(fract(c), m, 1.0 - m); return textureGrad(uTiles, vec3(f.x, 1.0 - f.y, layer - 1.0), vec2(dx.x, -dx.y), vec2(dy.x, -dy.y)).rgb;
  }
  vec3 drapeAt(vec2 xz, vec3 plain) {
    if (uDrapeOn < 0.5) return plain; vec3 c = aerialAt(xz, 0.0);
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(c, lum * vec3(1.04, 1.0, 0.94), smoothstep(-0.02, 0.02, c.b - c.g * 0.98)); c = mix(vec3(lum), c, 0.88); return pow(c, vec3(0.86)) * 1.06;
  }
`;
export function withDrape(s) { Object.assign(s.uniforms, { uTiles: drape.tiles, uFar: drape.far, uCells: drape.cells, uDrapeBox: drape.box, uDrapeN: drape.n, uDrapeOn: drape.on }); }

// Shared by walls and roofs: soft dark wall bases (fake ambient occlusion, "ao" = metres above
// the surface the wall stands on), and the "Data check" view: green = measured height,
// gold = from floor count, red = guessed.
function modelLook(s) {
  s.uniforms.uQuality = quality;
  s.vertexShader = 'attribute float quality;\nattribute float ao;\nvarying float vQuality;\nvarying float vAo;\nvarying vec3 vWorld;\nvarying vec3 vUpN;\n' + s.vertexShader
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvQuality = quality; vAo = ao; vWorld = position; vUpN = normal;');
  s.fragmentShader = 'uniform float uQuality;\nvarying float vQuality;\nvarying float vAo;\nvarying vec3 vWorld;\nvarying vec3 vUpN;\n' + s.fragmentShader
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if (uQuality > 0.5) {
        diffuseColor.rgb = vQuality < 0.5 ? vec3(0.06, 0.36, 0.17) : vQuality < 1.5 ? vec3(0.72, 0.42, 0.03) : vec3(0.62, 0.05, 0.03);
        totalEmissiveRadiance = vec3(0.0);
      }
      diffuseColor.rgb *= 1.0 - 0.34 * exp(-vAo / 2.2) - 0.16 * exp(-vAo / 14.0);`);
}

let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function build(draw, w = 256, h = 256, isFacade = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const m = document.createElement('canvas'); m.width = w; m.height = h;
  const g = c.getContext('2d'), k = m.getContext('2d');
  k.fillStyle = '#fff'; k.fillRect(0, 0, w, h);
  draw(g, k, w, h);
  const a = g.getImageData(0, 0, w, h).data, b = k.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = (y * w + x) * 4, d = ((h - 1 - y) * w + x) * 4;   // flip so v=0 is the floor
    const n = (rand() - 0.5) * 10;                               // fine grain
    out[d] = clamp(a[s] + n); out[d + 1] = clamp(a[s + 1] + n); out[d + 2] = clamp(a[s + 2] + n);
    out[d + 3] = isFacade ? b[s] : 255;
  }
  const t = new T.DataTexture(out, w, h);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;
const rect = (ctx, style, x, y, w, h) => { ctx.fillStyle = style; ctx.fillRect(x, y, w, h); };
const mask = v => `rgb(${v},${v},${v})`;

// Facades: one bay by one floor, at real brick and stone sizes, with recessed windows and relief.
// m (mask): white = wall, takes the building's colour; black = glass; mid grey = trim and frames.
const pane = (g, h, s, m, x, y, w, H, { bars = [1, 2], frame = '#b9b3a6', fw = 6 } = {}) => {
  fill(h, grey(20), x - fw, y - fw, w + 2 * fw, H + 2 * fw); fill(g, frame, x - fw, y - fw, w + 2 * fw, H + 2 * fw); fill(m, grey(128), x - fw, y - fw, w + 2 * fw, H + 2 * fw); fill(s, grey(150), x - fw, y - fw, w + 2 * fw, H + 2 * fw);
  fill(g, '#3d484f', x, y, w, H); fill(m, '#000', x, y, w, H); fill(s, grey(26), x, y, w, H); fill(h, grey(8), x, y, w, H);
  const bar = (a, b, c, d) => { fill(g, frame, a, b, c, d); fill(m, grey(128), a, b, c, d); fill(h, grey(42), a, b, c, d); };
  for (let i = 1; i < bars[0]; i++) bar(x + w * i / bars[0] - fw / 2, y, fw, H);
  for (let i = 1; i < bars[1]; i++) bar(x, y + H * i / bars[1] - fw / 2, w, fw);
  g.globalAlpha = .55; fill(g, '#12181c', x, y, w, H * .07); fill(g, '#12181c', x, y, w * .05, H); g.globalAlpha = 1;   // shade from the reveal
};
const trim = (g, h, m, x, y, w, H, c = '#bdb5a5', up = 215) => { fill(g, c, x, y, w, H); fill(h, grey(up), x, y, w, H); fill(m, grey(150), x, y, w, H); };
const FACADE = {
  brick(g, h, s, W, H, px, m) {
    bricks(g, h, s, 0, 0, W, H, px);
    const w = W * .40, y = H * .20, k = H * .54, x = (W - w) / 2; trim(g, h, m, x - 12, y - 22, w + 24, 18); trim(g, h, m, x - 14, y + k + 7, w + 28, 12, '#b5ad9d', 235); pane(g, h, s, m, x, y, w, k);
  },
  stone(g, h, s, W, H, px, m) {
    ashlar(g, h, s, 0, 0, W, H, px, [242, 238, 230], 1.2, .42);
    const w = W * .46, y = H * .15, k = H * .62, x = (W - w) / 2; trim(g, h, m, x - 14, y - 14, w + 28, k + 28, '#cbc4b6', 175); pane(g, h, s, m, x, y, w, k, { bars: [2, 2], frame: '#6d6a62' }); trim(g, h, m, 0, H - 14, W, 14, '#d3cbb9', 225);
  },
  campus(g, h, s, W, H, px, m) {   // random granite, limestone-mullioned windows in pairs
    ashlar(g, h, s, 0, 0, W, H, px, [238, 230, 226], .62, .28, 1);
    for (const x of [W * .16, W * .54]) { trim(g, h, m, x - 14, H * .17, W * .30 + 28, H * .60, '#cfc8b8', 200); pane(g, h, s, m, x, H * .20, W * .30, H * .54, { bars: [2, 3], frame: '#cfc8b8', fw: 7 }); }
    trim(g, h, m, 0, H - 12, W, 12, '#cfc8b8', 225);
  },
  concrete(g, h, s, W, H, px, m) {
    fill(g, '#e2dfd8', 0, 0, W, H); speckle(g, 0, 0, W, H, 5000, 140, 245, .14, 3);
    pane(g, h, s, m, 0, H * .28, W, H * .44, { bars: [3, 1], frame: '#7b7d7d', fw: 5 }); fill(h, grey(90), 0, H - 3, W, 3); fill(h, grey(90), 0, 0, 3, H * .28); fill(h, grey(90), 0, H * .74, 3, H * .26);
  },
  glass(g, h, s, W, H, px, m) {
    pane(g, h, s, m, 5, H * .03, W - 10, H * .72, { bars: [1, 1], frame: '#9aa2a6', fw: 5 }); fill(g, '#b4b8b8', 0, H * .78, W, H * .22); fill(m, grey(210), 0, H * .78, W, H * .22); fill(s, grey(70), 0, H * .78, W, H * .22); fill(h, grey(60), 0, H * .78, W, H * .22);
    trim(g, h, m, 0, 0, 6, H, '#a7aeb1', 235); trim(g, h, m, 0, H * .765, W, 7, '#a7aeb1', 235);
  },
  siding(g, h, s, W, H, px, m) {
    fill(g, '#f1eee8', 0, 0, W, H); const n = Math.round(H / (.13 * px)), r = H / n; for (let i = 0; i < n; i++) { const q = h.createLinearGradient(0, i * r, 0, (i + 1) * r); q.addColorStop(0, grey(90)); q.addColorStop(1, grey(190)); fill(h, q, 0, i * r, W, r); fill(g, '#cbc6bc', 0, i * r, W, 2); }
    const w = W * .30, y = H * .22, k = H * .48, x = (W - w) / 2; trim(g, h, m, x - 16, y - 16, w + 32, k + 32, '#dedad0', 220); pane(g, h, s, m, x, y, w, k, { frame: '#dedad0' });
  },
  industrial(g, h, s, W, H, px, m) {
    fill(g, '#dcdad5', 0, 0, W, H); const n = 24; for (let i = 0; i < n; i++) { const q = h.createLinearGradient(i * W / n, 0, (i + 1) * W / n, 0); q.addColorStop(0, grey(70)); q.addColorStop(.5, grey(200)); q.addColorStop(1, grey(70)); fill(h, q, i * W / n, 0, W / n, H); g.globalAlpha = .18; fill(g, '#55524c', i * W / n, 0, 4, H); g.globalAlpha = 1; }
    pane(g, h, s, m, W * .2, H * .12, W * .6, H * .2, { bars: [5, 1], frame: '#6e7274', fw: 4 });
  },
  storefront(g, h, s, W, H, px, m) {
    bricks(g, h, s, 0, 0, W, H, px); trim(g, h, m, 0, H * .04, W, H * .05, '#cfc7b6', 240); trim(g, h, m, W * .06, H * .13, W * .88, H * .13, '#4f534f', 170);
    pane(g, h, s, m, W * .08, H * .30, W * .52, H * .56, { bars: [2, 1], frame: '#3b3e3e' }); pane(g, h, s, m, W * .68, H * .30, W * .22, H * .68, { bars: [1, 1], frame: '#3b3e3e' }); trim(g, h, m, W * .06, H * .88, W * .56, H * .12, '#8c867b', 180);
  },
};

// Roofs: no mask; colour comes from the building's roof colour.
function gravel(g, k, w, h) {
  rect(g, '#e4e3e0', 0, 0, w, h);
  for (let i = 0; i < 2500; i++) { const l = 200 + rand() * 55 | 0; rect(g, `rgb(${l},${l},${l})`, rand() * w, rand() * h, 2, 2); }
  rect(g, '#d0cfcb', 0, 0, w, 3); rect(g, '#d0cfcb', 0, 0, 3, h);
}
function shingle(g, k, w, h) {
  rect(g, '#9a9a9a', 0, 0, w, h);
  for (let y = 0, row = 0; y < h; y += 16, row++) for (let x = -(row % 3) * 9; x < w; x += 22) {
    const l = 205 + rand() * 45 | 0; rect(g, `rgb(${l},${l},${l})`, x + 1, y + 2, 20, 14);
  }
}
function metal(g, k, w, h) {
  rect(g, '#e8e8e8', 0, 0, w, h);
  for (let x = 0; x < w; x += 32) { rect(g, '#ffffff', x, 0, 3, h); rect(g, '#c9c9c9', x + 3, 0, 2, h); }
}

// Facade material: wall pixels take the building's colour, glass reflects the sky, no two windows are
// quite alike, and weathering at building scale hides the repeat.
const envMats = [];
export const lamps = [], pools = [];
export function setEnvironment(tex, night) { for (const m of lamps) m.emissiveIntensity = [0, 3, 9][+night]; for(const m of pools) m.opacity = [0, .16, .34][+night]; for (const m of envMats) { m.envMap = tex; m.envMapIntensity = night ? .35 : .45; } }
export function reflective(m) { envMats.push(m); return m; }
function facade(tex, bay, shop = 0) {
  const m = reflective(new T.MeshStandardMaterial({ ...tex, vertexColors: true, roughness: 1, metalness: 0, normalScale: new T.Vector2(1.1, 1.1) }));
  m.onBeforeCompile = s => {
    s.uniforms.uDusk = dusk; s.uniforms.uBay = { value: bay }; s.uniforms.uShop = { value: shop };
    s.fragmentShader = ROOM_GLSL + `uniform float uDusk, uBay, uShop; vec3 roomGlow = vec3(0.0);
      float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      ` + s.fragmentShader
      .replace('#include <map_fragment>', `
        vec4 texel = texture2D(map, vMapUv);
        float tintMask = smoothstep(0.62, 1.0, texel.a);
        float gloss = 1.0 - smoothstep(0.08, 0.35, texel.a);
        vec2 winId = floor(vMapUv + 0.001) + floor(vColor.rg * 255.0 + 0.5) * vec2(13.0, 29.0);
        float r1 = h21(winId * 0.731), r2 = h21(winId * 1.37 + 7.0);
        vec2 inWin = fract(vMapUv);
        // blinds pulled to a different height in each window
        float blind = step(0.35, r1) * smoothstep(0.0, 0.02, inWin.y - (0.30 + 0.62 * r2));
        texel.rgb = mix(texel.rgb, texel.rgb * mix(0.55, 1.25, r2) + blind * vec3(0.20, 0.19, 0.165), gloss);
        // Up close, look through the glass.
        float dCam = distance(cameraPosition, vWorld), nearW = gloss * (1.0 - smoothstep(70.0, 170.0, dCam)) * (1.0 - blind);
        if (nearW > 0.01) {
          vec3 Px = dFdx(vWorld), Py = dFdy(vWorld), Nw = normalize(vec3(vUpN.x, 0.0, vUpN.z)); float ux = dFdx(vMapUv.x), uy = dFdy(vMapUv.x); vec3 Tw = cross(Nw, vec3(0.0, 1.0, 0.0)); Tw = normalize(Tw * sign(dot(Px, Tw) * ux + dot(Py, Tw) * uy + 1e-9)); vec3 ray = normalize(vWorld - cameraPosition);
          float litR = step(0.45, r2) * uDusk; vec3 rm = roomAt(vec2(inWin.x * uBay, inWin.y * 3.4), vec3(dot(ray, Tw), ray.y, -dot(ray, Nw)), vec3(uBay, 3.4, uShop > 0.5 ? 7.0 : 4.6), winId, litR, uShop);
          texel.rgb = mix(texel.rgb, rm * 1.15 * (1.0 - uDusk) + vec3(0.012, 0.016, 0.02), nearW); roomGlow = rm * nearW * uDusk;
        }
        float along = abs(vUpN.x) > abs(vUpN.z) ? vWorld.z : vWorld.x;
        float grime = vn(vec2(along * 0.11, vWorld.y * 0.09)) * 0.6 + vn(vec2(along * 0.9, vWorld.y * 0.05)) * 0.4;
        texel.rgb *= mix(1.0, 0.78 + 0.26 * grime, 1.0 - gloss);
        diffuseColor.rgb *= texel.rgb;`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, tintMask);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.55, gloss);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += roomGlow * (1.0 - uQuality) * 1.15 + (1.0 - nearW) * gloss * step(0.58, r2) * uDusk * (1.0 - uQuality) * mix(vec3(1.0, 0.70, 0.40), vec3(0.95, 0.88, 0.72), r1) * (0.5 + 0.7 * r1);`);
    modelLook(s);
  };
  m.customProgramCacheKey = () => 'facade';
  return m;
}

// Facade styles: texture, bay width in metres, and colour palette (used when OSM has no colour).
export const STYLES = {
  brick:      { draw: FACADE.brick,      bay: 3.0, colors: ['#96604e', '#87584a', '#a47258', '#80584b', '#926656', '#ad8a70', '#77554a', '#b59b82'] },
  stone:      { draw: FACADE.stone,      bay: 3.6, colors: ['#e3d9c4', '#d6ccb8', '#cbc3b3', '#e8dfcf'] },
  campus:     { draw: FACADE.campus,     bay: 4.4, colors: ['#d09a88', '#c68f7e', '#d3a18f', '#c4907f'] },
  concrete:   { draw: FACADE.concrete,   bay: 4.0, colors: ['#cfccc5', '#bfbcb4', '#d9d4c9'] },
  glass:      { draw: FACADE.glass,    bay: 1.6, colors: ['#7a8186', '#8e9294', '#6a7072', '#9d9f9c'] },
  siding:     { draw: FACADE.siding,     bay: 3.6, colors: ['#ebe6da', '#c9d2d4', '#d9c9a5', '#a3b2a6', '#d8d4cc', '#b7a99a'] },
  industrial: { draw: FACADE.industrial, bay: 6.0, colors: ['#a7acae', '#b9b2a3', '#8d989d', '#c4c0b6'] },
  storefront: { draw: FACADE.storefront, bay: 4.2, colors: [] },
};

export function makeMaterials() {
  const mats = {};
  for (const [k, s] of Object.entries(STYLES)) mats['wall_' + k] = facade(bake(s.draw, 1024, 1024, 1024 / s.bay, { mask: true, relief: 1.9, grain: 4 }), s.bay, k === 'storefront' ? 1 : 0);
  const roof = (draw, opts) => {
    const m = new T.MeshStandardMaterial({ map: build(draw, 256, 256, false), vertexColors: true, ...opts });
    m.onBeforeCompile = s => {
      withDrape(s);
      // Aerial on anything facing up; steep faces keep the plain colour, where a photo from above would smear.
      s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, drapeAt(vWorld.xz, diffuseColor.rgb), smoothstep(0.35, 0.7, vUpN.y));`);
      modelLook(s);
      s.fragmentShader = s.fragmentShader.replace('void main() {', DRAPE_GLSL + '\nvoid main() {');
    };
    return m;
  };
  const trimMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }); trimMat.onBeforeCompile = modelLook; mats.trim = trimMat;
  mats.roof_flat = roof(gravel, { roughness: 0.95 });
  mats.roof_shingle = roof(shingle, { roughness: 0.9 });
  mats.roof_metal = roof(metal, { roughness: 0.6, metalness: 0.1 });
  // Street surfaces at real size. scale is set by the UVs in roads.js (metres / 4, sidewalks metres / 3).
  const flat = (tex, o = {}) => new T.MeshStandardMaterial({ ...tex, roughness: 1, polygonOffset: true, polygonOffsetFactor: -(o.z || 1), polygonOffsetUnits: -(o.z || 1) * 4, side: o.two ? T.DoubleSide : T.FrontSide });
  const asphalt = tone => bake((g, h, s, W, H) => { fill(g, tone, 0, 0, W, H); speckle(g, 0, 0, W, H, 26000, 45, 185, .22, 2); speckle(h, 0, 0, W, H, 16000, 70, 200, .5, 2); g.globalAlpha = .10; for (const x of [.22, .72]) { const q = g.createLinearGradient((x - .13) * W, 0, (x + .13) * W, 0); q.addColorStop(0, 'rgba(0,0,0,0)'); q.addColorStop(.5, '#000'); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect((x - .13) * W, 0, .26 * W, H); } g.globalAlpha = .22; g.strokeStyle = '#3c3d40'; g.lineWidth = 1.3; for (let i = 0; i < 2; i++) { let x = rand() * W, y = 0; g.beginPath(); g.moveTo(x, y); while (y < H) { x += (rand() - .5) * 44; y += 22; g.lineTo(x, y); } g.stroke(); } g.globalAlpha = 1; }, 512, 512, 128, { relief: .5, grain: 4 });
  mats.road = flat(asphalt('#717274'), { z: 2 }); mats.lot = flat(asphalt('#7d7c79'), { z: 1 });
  mats.sidewalk = flat(bake((g, h, s, W, H) => { for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const v = 186 + rand() * 14 | 0; fill(g, `rgb(${v},${v - 3},${v - 10})`, i * W / 2, j * H / 2, W / 2, H / 2); } speckle(g, 0, 0, W, H, 16000, 120, 235, .16, 2); fill(h, grey(150), 0, 0, W, H); for (const k of [0, .5]) { fill(h, grey(40), 0, k * H, W, 5); fill(h, grey(40), k * W, 0, 5, H); fill(g, '#8d8a82', 0, k * H, W, 4); fill(g, '#8d8a82', k * W, 0, 4, H); } }, 512, 512, 170, { relief: 1, grain: 4 }), { z: 2 });
  mats.curb = flat(bake((g, h, s, W, H) => { fill(g, '#a8a49b', 0, 0, W, H); speckle(g, 0, 0, W, H, 5000, 90, 225, .2, 2); }, 128, 128, 32, { grain: 5 }), { z: 2, two: true });
  mats.deck = flat(bake((g, h, s, W, H) => { fill(g, '#a19d94', 0, 0, W, H); speckle(g, 0, 0, W, H, 9000, 90, 210, .16, 3); g.globalAlpha = .12; for (let i = 0; i < 26; i++) fill(g, '#3a3833', rand() * W, 0, 3 + rand() * 12, H * (.3 + rand() * .7)); g.globalAlpha = 1; }, 256, 256, 64, { grain: 5 }), { z: 0.01, two: true });
  mats.verge = flat({ map: bake((g, h, s, W, H) => { fill(g, '#6b7a48', 0, 0, W, H); for (let i = 0; i < 2600; i++) { g.strokeStyle = `hsl(${76 + rand() * 20},30%,${26 + rand() * 24}%)`; const x = rand() * W, y = rand() * H, a = rand() * 6.28; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 12, y + Math.sin(a) * 12); g.stroke(); } }, 256, 256, 100).map }, { z: 1, two: true });
  const paint = (c, e) => new T.MeshStandardMaterial({ color: c, roughness: .8, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -14 }); mats.line_white = paint(0xd9d9d3); mats.line_yellow = paint(0xc9a23a);
  mats.pole = new T.MeshStandardMaterial({ color: 0x4d5653, roughness: .6, metalness: .1 }); mats.lamp = new T.MeshStandardMaterial({ color: 0xf1ead6, roughness: .4, emissive: 0xffd49a, emissiveIntensity: 0 });
  lamps.push(mats.lamp); { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), q = g.createRadialGradient(64, 64, 0, 64, 64, 64); q.addColorStop(0, 'rgba(255,226,184,1)'); q.addColorStop(.35, 'rgba(255,204,146,.4)'); q.addColorStop(1, 'rgba(255,170,90,0)'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; mats.pool = new T.MeshBasicMaterial({ map: t, vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -24 }); pools.push(mats.pool); }
  // Soft shade on the ground around each building; uv.y runs from the wall (0) to the outer edge (1).
  mats.contact = new T.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12,
    uniforms: { uQuality: quality }, vertexShader: 'varying float v; void main() { v = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying float v; void main() { float a = 1.0 - v; gl_FragColor = vec4(0.07, 0.08, 0.10, 0.34 * a * a); }' });
  return mats;
}
