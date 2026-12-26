// The whole city at once: real ground, water, a distant aerial and every building as a plain block.
// Cells near the camera swap in their detailed version (main.js); a small lookup texture tells the shaders which.
import * as T from 'three';
import { terrain, liftAt, setLift } from './terrain.js';
import { withDrape, DRAPE_GLSL, drape, dusk } from './textures.js';

const get = (p, how = 'json') => fetch('../data/' + p).then(r => { if (!r.ok) throw new Error(p); return r[how](); });
const unzip = async p => { const r = await fetch('../data/' + p); if (!r.ok) throw new Error(p); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); };
export const LAYERS = 44;
export const city = { d: null, cells: new Set(), root: new T.Group() };

export async function loadCity() {
  const [d, g, bin, water, raised, stalls] = await Promise.all([get('city.json'), get('city/ground.json'), unzip('city/ground.bin.gz'), get('city/water.json'), get('city/raised.json'), get('city/stalls.json')]);
  const z = new Uint16Array(bin); for (let j = 0; j < g.ny; j++) for (let i = 1, k = j * g.nx + 1; i < g.nx; i++, k++) z[k] = (z[k] + z[k - 1]) & 65535;
  const KX = 111320 * Math.cos(38.627 * Math.PI / 180), KY = 110950, x0 = (g.cols[0] * .0064 + 90.191) * KX, y0 = (g.rows[0] * .005 - 38.627) * KY, w = .0064 * KX, h = .005 * KY, sx = w / g.per, sy = h / g.per;
  terrain.d = { ...g, z, x0, y0, sx, sy, x1: x0 + (g.nx - 1) * sx, y1: y0 + (g.ny - 1) * sy };
  Object.assign(city, { d, g, w, h, x0, y0, nc: g.cols[1] - g.cols[0], nr: g.rows[1] - g.rows[0], cells: new Set(d.cells), aerial: new Set(d.aerial), lots: new Set(d.lots), water: water.water, raised, stalls: stalls?.stalls || {} });
  const map = city.map = new Uint8Array(city.nc * city.nr * 4), t = new T.DataTexture(map, city.nc, city.nr); t.needsUpdate = true; drape.cells.value = t; drape.box.value.set(x0, y0, w, h); drape.n.value.set(city.nc, city.nr);
  const N = city.px = d.aerial_px, arr = new T.DataArrayTexture(new Uint8Array(N * N * 4 * LAYERS), N, N, LAYERS); arr.colorSpace = T.SRGBColorSpace; arr.generateMipmaps = true; arr.minFilter = T.LinearMipmapLinearFilter; arr.magFilter = T.LinearFilter; arr.anisotropy = 8; arr.needsUpdate = true; drape.tiles.value = arr; city.free = [...Array(LAYERS).keys()]; city.layer = new Map();
  new T.TextureLoader().load('../data/city/far.jpg', f => { f.colorSpace = T.SRGBColorSpace; f.anisotropy = 8; drape.far.value = f; drape.on.value = drape.want ? 1 : 0; });
  return city;
}
const slot = key => { const [i, j] = key.split('_').map(Number); return ((i - city.g.rows[0]) * city.nc + j - city.g.cols[0]) * 4; };
export function mark(key, channel, v) { city.map[slot(key) + channel] = v; drape.cells.value.needsUpdate = true; }

// ---------- sharp aerial for near cells, one texture layer each ----------
const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
export async function aerialOn(key) {
  if (city.layer.has(key) || !city.aerial.has(key) || !city.free.length) return; const n = city.free.pop(), N = city.px; city.layer.set(key, n);
  try { const im = await createImageBitmap(await get(`city/aerial/${key}.jpg`, 'blob')); if (city.layer.get(key) !== n) return; pen.canvas.width = pen.canvas.height = N; pen.drawImage(im, 0, 0); im.close(); const t = drape.tiles.value; t.image.data.set(pen.getImageData(0, 0, N, N).data, n * N * N * 4); t.addLayerUpdate(n); t.needsUpdate = true; mark(key, 0, n + 1); } catch { aerialOff(key); }
}
export function aerialOff(key) { const n = city.layer.get(key); if (n === undefined) return; mark(key, 0, 0); city.layer.delete(key); city.free.push(n); }

// ---------- ground ----------
function grid(i0, j0, ni, nj, step, skirt) {
  const d = terrain.d, a = Math.floor(ni / step) + 1, b = Math.floor(nj / step) + 1, p = [], l = [], ix = [], put = (r, c, dy) => { p.push(d.x0 + c * d.sx, dy, -(d.y0 + r * d.sy)); l.push(d.z[r * d.nx + c] * .05 - (skirt ? .14 : .3)); };
  for (let r = 0; r < a; r++) for (let c = 0; c < b; c++) put(i0 + r * step, j0 + c * step, 0);
  for (let r = 0; r < a - 1; r++) for (let c = 0; c < b - 1; c++) { const k = r * b + c; ix.push(k, k + 1, k + b + 1, k, k + b + 1, k + b); }
  if (skirt) { const edge = []; for (let c = 0; c < b; c++) edge.push(c); for (let r = 1; r < a; r++) edge.push(r * b + b - 1); for (let c = b - 2; c >= 0; c--) edge.push((a - 1) * b + c); for (let r = a - 2; r >= 0; r--) edge.push(r * b); const s = p.length / 3; for (const k of edge) { p.push(p[k * 3], -skirt, p[k * 3 + 2]); l.push(l[k]); } for (let k = 0; k < edge.length - 1; k++) ix.push(edge[k], s + k, s + k + 1, edge[k], s + k + 1, edge[k + 1]); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setIndex(new T.BufferAttribute(new Uint32Array(ix), 1)); g.computeVertexNormals(); g.userData = { lift: new Float32Array(l), smooth: !skirt, edge: skirt }; g.computeBoundingSphere(); return g;
}
export function cellGround(key, mat) { const [i, j] = key.split('_').map(Number), P = city.g.per, m = new T.Mesh(grid((i - city.g.rows[0]) * P, (j - city.g.cols[0]) * P, P, P, 1, 8), mat); m.receiveShadow = true; m.name = 'ground'; return m; }
export function farGround(mat) {   // hidden where a detailed cell stands
  const m = mat.clone(), was = mat.onBeforeCompile; m.onBeforeCompile = s => { was(s); s.fragmentShader = s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (cellInfo(vWorld.xz).g > 0.5) discard;'); }; m.customProgramCacheKey = () => 'farground';
  const o = new T.Mesh(grid(0, 0, terrain.d.ny - 1, terrain.d.nx - 1, 6, 0), m); o.name = 'far-ground'; o.receiveShadow = true; return o;
}

// ---------- every building as a block ----------
const WALLS = ['#b08a7c', '#ab8878', '#b09c90', '#b9b4ab', '#c4bbab', '#b3babd', '#cbc4b4'].map(c => new T.Color(c));
export async function farBuildings() {
  const v = new DataView(await unzip('city/far.bin.gz')), out = new Map(), B = 8; let o = 0; const i16 = () => { const q = v.getInt16(o, true); o += 2; return q; };
  while (o < v.byteLength) {
    const i = i16(), j = i16(), n = i16(), r = i - city.g.rows[0], c = j - city.g.cols[0], id = Math.floor(r / B) * 100 + Math.floor(c / B), x0 = city.x0 + c * city.w, y0 = city.y0 + r * city.h; let g = out.get(id); if (!g) out.set(id, g = { p: [], n: [], c: [], u: [], k: [], l: [] });
    for (let b = 0; b < n; b++) {
      const m = i16(), kind = i16(), z0 = i16() / 10, z1 = i16() / 10, ring = []; for (let k = 0; k < m; k++) ring.push([x0 + i16() / 10, y0 + i16() / 10]);
      const lift = liftAt(ring[0][0], ring[0][1]), rnd = Math.abs(Math.sin(ring[0][0] * 12.9 + ring[0][1] * 78.2) * 43758.5) % 1, col = WALLS[kind === 0 && rnd > .8 ? 4 : kind] || WALLS[0], q = .84 + rnd * .3, at = [c, r], push = (a, y, nx, ny, nz, u, w) => { g.p.push(a[0], y, -a[1]); g.n.push(nx * 127, ny * 127, nz * 127); g.c.push(col.r * q * 255, col.g * q * 255, col.b * q * 255); g.u.push(u, w); g.k.push(...at); g.l.push(lift); };
      const lo = z0 > 0 ? z0 - .5 : -4; let run = 0; for (let k = 0; k < m; k++) { const a = ring[k], e = ring[(k + 1) % m], L = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1, nx = (e[1] - a[1]) / L, nz = (e[0] - a[0]) / L; for (const [s, y, t] of [[a, lo, 0], [e, lo, L], [e, z1, L], [a, lo, 0], [e, z1, L], [a, z1, 0]]) push(s, y, nx, 0, nz, run + t, y); run += L; }
      for (const t of T.ShapeUtils.triangulateShape(ring.map(a => new T.Vector2(...a)), [])) for (const k of t) push(ring[k], z1, 0, 1, 0, 0, -99);
    }
  }
  const mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }); mat.onBeforeCompile = s => { withDrape(s); s.uniforms.uDusk = dusk;
    s.vertexShader = 'attribute vec2 cell; attribute vec2 face; varying vec2 vFace; varying vec3 vWorld; uniform sampler2D uCells;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz; vFace = face;').replace('#include <fog_vertex>', '#include <fog_vertex>\nif (texelFetch(uCells, ivec2(cell + 0.5), 0).g > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
    s.fragmentShader = 'varying vec2 vFace; varying vec3 vWorld; uniform float uDusk;\n' + s.fragmentShader.replace('void main() {', DRAPE_GLSL + '\nfloat lit = 0.0;\nvoid main() {').replace('#include <color_fragment>', `#include <color_fragment>
      if (vFace.y < -50.0) diffuseColor.rgb = drapeAt(vWorld.xz, vec3(0.42, 0.40, 0.37));
      else { vec2 q = vFace / vec2(2.9, 3.4), f = fract(q), w = fwidth(q); float fade = 1.0 - smoothstep(0.25, 0.8, max(w.x, w.y)); float win = smoothstep(0.24, 0.24 + w.x, f.x) * (1.0 - smoothstep(0.72, 0.72 + w.x, f.x)) * smoothstep(0.28, 0.28 + w.y, f.y) * (1.0 - smoothstep(0.80, 0.80 + w.y, f.y)); win = mix(0.24, win, fade); lit = win * uDusk * step(0.55, fract(sin(dot(floor(q), vec2(12.9, 78.2))) * 4375.5)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.075, 0.10), win * 0.85); }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.72, 0.40) * lit * 0.55;'); };
  const root = new T.Group(); root.name = 'far-buildings';
  for (const g of out.values()) { const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(g.p, 3)); geo.setAttribute('normal', new T.BufferAttribute(new Int8Array(g.n), 3, true)); geo.setAttribute('color', new T.BufferAttribute(new Uint8Array(g.c.map(v => Math.min(255, v))), 3, true)); geo.setAttribute('face', new T.Float32BufferAttribute(g.u, 2)); geo.setAttribute('cell', new T.BufferAttribute(new Uint8Array(g.k), 2)); geo.userData.lift = new Float32Array(g.l); geo.computeBoundingSphere(); const m = new T.Mesh(geo, mat); setLift(geo, terrain.on); root.add(m); }
  root.add(await farTrees()); return root;
}
// The tallest trees of every cell as plain green crowns.
async function farTrees() {
  const v = new DataView(await unzip('city/far-trees.bin.gz')), at = [], cell = []; for (let o = 0; o < v.byteLength;) { const i = v.getInt16(o, true), j = v.getInt16(o + 2, true), n = v.getInt16(o + 4, true), r = i - city.g.rows[0], c = j - city.g.cols[0]; o += 6; for (let k = 0; k < n; k++, o += 6) { at.push([city.x0 + c * city.w + v.getInt16(o, true) / 10, city.y0 + r * city.h + v.getInt16(o + 2, true) / 10, v.getInt16(o + 4, true) / 10]); cell.push(c, r); } }
  const g = new T.OctahedronGeometry(1, 0); g.scale(.36, .44, .36); g.translate(0, .56, 0); g.setAttribute('cell', new T.InstancedBufferAttribute(new Uint8Array(cell), 2));
  const mat = new T.MeshLambertMaterial({ color: 0x4d6337 }); mat.onBeforeCompile = s => { s.uniforms.uCells = drape.cells; s.vertexShader = 'attribute vec2 cell; uniform sampler2D uCells;\n' + s.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\nif (texelFetch(uCells, ivec2(cell + 0.5), 0).g > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);'); };
  const m = new T.InstancedMesh(g, mat, at.length), o = new T.Object3D(), c = new T.Color(); at.forEach(([x, y, h], i) => { const q = Math.abs(Math.sin(x * 9.1 + y * 3.7) * 4375.5) % 1; o.position.set(x, 0, -y); o.rotation.y = q * 6; o.scale.set(h * (.9 + q * .5), h, h * (.9 + q * .5)); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.setHSL(.2 + q * .06, .1, .75 + q * .25)); });
  m.userData.lift = at.map(([x, y]) => liftAt(x, y)); m.frustumCulled = false; m.name = 'far-trees'; return m;
}
