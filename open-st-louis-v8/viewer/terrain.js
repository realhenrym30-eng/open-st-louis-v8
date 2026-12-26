// Real ground elevation (data/city/ground.bin.gz, made by scripts/city_ground.py), which can be switched off.
// Everything is built on flat ground first. Each mesh carries a "lift" per point: how far that point rises when elevation is on.
import * as T from 'three';

export const terrain = { on: true, d: null };
// Height at a point, on the same triangles as the ground mesh.
export function liftAt(x, y) {
  const d = terrain.d; if (!d) return 0; const u = Math.min(d.nx - 1.001, Math.max(0, (x - d.x0) / d.sx)), v = Math.min(d.ny - 1.001, Math.max(0, (y - d.y0) / d.sy)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * d.nx + i, z = d.z;
  return (a >= b ? z[k] + a * (z[k + 1] - z[k]) + b * (z[k + d.nx + 1] - z[k + 1]) : z[k] + b * (z[k + d.nx] - z[k]) + a * (z[k + d.nx + 1] - z[k + d.nx])) * .05;
}
export const hereAt = (x, y) => terrain.on ? liftAt(x, y) : 0;
// Where a building stands: the middle of the ground heights around it, and the lowest of them for its footing.
export function standing(ring) { if (!terrain.d) return [0, 0]; const h = []; ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8)); for (let k = 0; k < n; k++) h.push(liftAt(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)); }); h.sort((p, q) => p - q); return [h[h.length >> 1], h[0]]; }
export const onGround = p => liftAt(p[0], -p[2]);
// Raised roads: lidar.py measured them from the wider land level, saved along the road, not from the ground right below.
export function onDeckOf(pts) {   // the same, with the land level saved along the road itself
  let k = 0; const land = (x, y) => { let D = 1e9, v = 0; const n = pts.length; for (let i = Math.max(1, k - 3); i < Math.min(n, k + 5); i++) D = Math.min(D, near(i, x, y)[0]); const all = D > 900; D = 1e9; for (let i = all ? 1 : Math.max(1, k - 3); i < (all ? n : Math.min(n, k + 5)); i++) { const [d, t] = near(i, x, y); if (d < D) { D = d; v = pts[i - 1][3] + (pts[i][3] - pts[i - 1][3]) * t; k = i; } } return v - terrain.d.datum_m; };
  const near = (i, x, y) => { const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))); return [(x - a[0] - dx * t) ** 2 + (y - a[1] - dy * t) ** 2, t]; };
  return p => { if (!terrain.d) return 0; const g = liftAt(p[0], -p[2]), h = p[1], t = Math.min(1, Math.max(0, (h - .3) / 1.7)); return g + (Math.max(land(p[0], -p[2]), g - h + .1) - g) * t * t * (3 - 2 * t); };
}

export function setLift(geo, on) {
  const l = geo.userData.lift, was = geo.userData.up || 0, want = on ? 1 : 0; if (!l || was === want) return; const a = geo.attributes.position.array, s = want - was; for (let i = 0; i < l.length; i++) a[i * 3 + 1] += l[i] * s;
  geo.attributes.position.needsUpdate = true; geo.userData.up = want; if (geo.userData.smooth) geo.computeVertexNormals(); else if (geo.userData.edge) slopeNormals(geo, on); geo.computeBoundingSphere(); geo.boundingBox = null;
}
// Normals straight from the elevation grid, so neighbouring cells shade as one surface with no line between them.
function slopeNormals(geo, on) { const p = geo.attributes.position.array, n = geo.attributes.normal.array, d = terrain.d; for (let i = 0; i < p.length; i += 3) { const x = p[i], y = -p[i + 2], gx = on ? (liftAt(x + d.sx, y) - liftAt(x - d.sx, y)) / (2 * d.sx) : 0, gy = on ? (liftAt(x, y + d.sy) - liftAt(x, y - d.sy)) / (2 * d.sy) : 0, L = Math.hypot(gx, gy, 1); n[i] = -gx / L; n[i + 1] = 1 / L; n[i + 2] = gy / L; } geo.attributes.normal.needsUpdate = true; }
// Footing under a hand-built model on a slope.
export function footing(rings, base, mat) {
  const p = [], n = []; for (const r of rings) r.forEach((a, i) => { const b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < .05) return; const lo = q => Math.min(-.1, liftAt(q[0], q[1]) - base - .4), v = [[a[0], .05, -a[1]], [b[0], .05, -b[1]], [b[0], lo(b), -b[1]], [a[0], lo(a), -a[1]]]; for (const k of [0, 1, 2, 0, 2, 3]) { p.push(...v[k]); n.push((b[1] - a[1]) / L, 0, (b[0] - a[0]) / L); } });
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(n, 3)); const m = new T.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
}
