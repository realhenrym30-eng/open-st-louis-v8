// Trees made of leaf cards: about 60 triangles each, soft-shaded as one round crown.
import * as T from 'three';
import { rnd } from './surfaces.js';

function atlas() {   // left 7/8: leaf clump with ragged edges; right strip: bark
  const W = 512, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const leaf = (x, y, r, a, k) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = `hsl(${74 + k * 18},${17 + k * 9}%,${24 + k * 30}%)`; g.beginPath(); g.ellipse(0, 0, r, r * .52, 0, 0, 7); g.fill(); g.restore(); };
  for (let i = 0; i < 1500; i++) { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * 104 * (.8 + .2 * Math.sin(a * 5 + 1)), k = Math.min(1, i / 1500 * .6 + rnd() * .4); leaf(120 + Math.cos(a) * d, 128 + Math.sin(a) * d, 6 + rnd() * 6, rnd() * 6.283, k); }
  for (let y = 0; y < H; y += 2) for (let x = 448; x < W; x += 3) { const v = 62 + rnd() * 44 | 0; g.fillStyle = `rgb(${v + 16},${v + 6},${v - 6})`; g.fillRect(x, y, 3, 2 + rnd() * 9); }
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; return t;
}
// Unit tree: 8 m tall, crown about 5.5 m wide, base at y = 0.
export function treeGeometry() {
  const p = [], n = [], u = [], ctr = new T.Vector3(0, 5, 0);
  for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283, b = (i + 1) / 6 * 6.283, q = (t, r, y) => [Math.cos(t) * r, y, -Math.sin(t) * r]; const A = q(a, .24, 0), B = q(b, .24, 0), C = q(b, .12, 4.4), D = q(a, .12, 4.4); for (const [v, s] of [[A, 0], [B, 0], [C, 1], [A, 0], [C, 1], [D, 1]]) { p.push(...v); n.push(v[0] * 4, 0, v[2] * 4); u.push(.89 + .1 * ((v === B || v === C) ? 1 : 0), s); } }
  const N = 24; for (let i = 0; i < N; i++) {   // cards spread over an egg-shaped crown
    const y = 1 - 2 * (i + .5) / N, r = Math.sqrt(1 - y * y), a = i * 2.39996, d = new T.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), c = new T.Vector3(d.x * 1.75, 5.1 + d.y * 2.0, d.z * 1.75), s = 1.25 + rnd() * .5;
    const x = new T.Vector3().crossVectors(d, new T.Vector3(.3, 1, .2)).normalize(), z = new T.Vector3().crossVectors(d, x).applyAxisAngle(x, (rnd() - .5) * 1.3), k = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([e, f]) => c.clone().addScaledVector(x, e * s).addScaledVector(z, f * s));
    for (const j of [0, 1, 2, 0, 2, 3]) { const v = k[j], m = v.clone().sub(ctr).setY((v.y - ctr.y) * .9 + 1.1).normalize(); p.push(v.x, v.y, v.z); n.push(m.x, m.y, m.z); u.push((j === 1 || j === 2) ? .46 : .01, j > 1 ? .98 : .02); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); return g;
}
export function treeMaterial() {
  const m = new T.MeshStandardMaterial({ map: atlas(), alphaTest: .42, side: T.DoubleSide, roughness: 1 });
  m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal + vec3(0.0, 1e-4, 0.0));'); };   // both card sides lit as the crown
  return m;
}
