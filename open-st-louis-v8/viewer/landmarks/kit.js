// Small modelling toolkit for the hand-built landmarks. Everything is in metres in the building's own frame:
// u along its main wall, v at right angles (counter-clockwise), y up. Shapes merge into one mesh per material.
import * as T from 'three';
import { surface } from '../surfaces.js';

const P = (u, v, y) => new T.Vector3(u, y, -v);
export class Kit {
  constructor() { this.b = {}; this.extra = []; this.anchor = null; }
  // On hilly sites every piece stands on the ground at its own anchor: at(u, v, fn). Without one, each corner follows the ground.
  at(u, v, fn) { const was = this.anchor; this.anchor = [u, v]; const n = this.extra.length; fn(u, v); this.anchor = was; for (const e of this.extra.slice(n)) e.userData.at ??= [u, v]; }
  mark(B, x, z) { this.anchor ? B.a.push(this.anchor[0], this.anchor[1]) : B.a.push(x, -z); }
  bucket(m) { return this.b[m] ||= { p: [], n: [], t: [], a: [] }; }
  // a,b,c: Vector3. n: optional vertex normals; uv: optional [u,v] in metres, else projected flat onto the face.
  tri(m, a, b, c, n, uv) {
    const f = new T.Vector3().subVectors(b, a).cross(new T.Vector3().subVectors(c, a)); if (f.lengthSq() < 1e-12) return; f.normalize();
    const B = this.bucket(m), up = Math.abs(f.y) > .75, h = Math.hypot(f.x, f.z) || 1, tx = -f.z / h, tz = f.x / h;
    [a, b, c].forEach((q, i) => { B.p.push(q.x, q.y, q.z); this.mark(B, q.x, q.z); const w = n ? n[i] : f; B.n.push(w.x, w.y, w.z);
      if (uv) B.t.push(uv[i][0], uv[i][1]); else if (up) B.t.push(q.x, q.z); else B.t.push(q.x * tx + q.z * tz, h > .98 ? q.y : q.y / h); });
  }
  quad(m, a, b, c, d, n, uv) { this.tri(m, a, b, c, n && [n[0], n[1], n[2]], uv && [uv[0], uv[1], uv[2]]); this.tri(m, a, c, d, n && [n[0], n[2], n[3]], uv && [uv[0], uv[2], uv[3]]); }
  // Four plan corners, counter-clockwise, extruded. top: optional second set of corners for tapering shapes.
  prism(m, pts, y0, y1, { cap = m, top = pts, bottom = false, holes = [] } = {}) {
    const A = pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
    if (A < 0) { pts = [...pts].reverse(); top = [...top].reverse(); }
    pts.forEach((p, i) => { const j = (i + 1) % pts.length, q = pts[j]; this.quad(m, P(...p, y0), P(...q, y0), P(...top[j], y1), P(...top[i], y1)); });
    for (const H of holes) { const a = H.reduce((s, p, i) => { const q = H[(i + 1) % H.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0), R = a > 0 ? [...H].reverse() : H; R.forEach((p, i) => { const q = R[(i + 1) % R.length]; this.quad(m, P(...p, y0), P(...q, y0), P(...q, y1), P(...p, y1)); }); }
    const face = (ring, y, flip) => { const all = [...ring, ...holes.flat()]; for (const [i, j, k] of T.ShapeUtils.triangulateShape(ring.map(p => new T.Vector2(...p)), holes.map(h => h.map(p => new T.Vector2(...p))))) { const t = [all[i], all[j], all[k]], s = (t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[1][1] - t[0][1]) * (t[2][0] - t[0][0]); if ((s < 0) !== flip) t.reverse(); this.tri(cap || m, ...t.map(p => P(...p, y))); } };
    if (cap) face(top, y1, false); if (bottom) face(pts, y0, true);
  }
  rect(u, v, wu, wv, deg = 0) { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [u + a * wu / 2 * c - b * wv / 2 * s, v + a * wu / 2 * s + b * wv / 2 * c]); }
  box(m, u, v, y0, y1, wu, wv, o = {}) { this.prism(m, this.rect(u, v, wu, wv, o.deg), y0, y1, { bottom: true, ...o }); }
  frustum(m, u, v, y0, y1, a, b, o = {}) { this.prism(m, this.rect(u, v, a[0], a[1], o.deg), y0, y1, { top: this.rect(u, v, b[0], b[1], o.deg), ...o }); }
  poly(u, v, r, n, deg = 0) { return Array.from({ length: n }, (_, i) => { const a = (i / n * 360 + deg) * Math.PI / 180; return [u + r * Math.cos(a), v + r * Math.sin(a)]; }); }
  // Turned shape: profile [[radius, height], ...] from bottom to top. Sharp corners stay sharp.
  lathe(m, u, v, prof, seg = 32, { from = 0, to = 360, smooth = true, flute = 0, squash = 1 } = {}) {
    const n = Math.max(3, Math.round(seg * (to - from) / 360)), an = k => (from + (to - from) * k / n) * Math.PI / 180;
    const pos = (k, r, y) => { const rr = flute ? r * (1 - (k % 2) * flute) : r; return P(u + rr * Math.cos(an(k)), v + rr * squash * Math.sin(an(k)), y); };
    let run = 0;
    for (let i = 1; i < prof.length; i++) { const [r0, y0] = prof[i - 1], [r1, y1] = prof[i], L = Math.hypot(r1 - r0, y1 - y0); if (L < 1e-6) continue; const R = Math.max(r0, r1);
      const sl = (j) => { const a = prof[j - 1], b = prof[j]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; };
      const me = sl(i), mix = j => { if (j < 1 || j >= prof.length) return me; const o = sl(j); return o[0] * me[0] + o[1] * me[1] > .8 ? [(o[0] + me[0]) / 2, (o[1] + me[1]) / 2] : me; }, lo = mix(i - 1), hi = mix(i + 1);
      const nor = (k, w) => new T.Vector3(Math.cos(an(k)) * w[0], w[1], -Math.sin(an(k)) * w[0] / squash).normalize();
      for (let k = 0; k < n; k++) { const a = pos(k, r0, y0), b = pos(k + 1, r0, y0), c = pos(k + 1, r1, y1), d = pos(k, r1, y1), x0 = an(k) * R, x1 = an(k + 1) * R;
        this.quad(m, a, b, c, d, smooth && !flute ? [nor(k, lo), nor(k + 1, lo), nor(k + 1, hi), nor(k, hi)] : null, [[x0, run], [x1, run], [x1, run + L], [x0, run + L]]); }
      run += L; }
  }
  cyl(m, u, v, y0, y1, r0, r1 = r0, seg = 16, o = {}) { this.lathe(m, u, v, [...(o.open ? [] : [[0, y0]]), [r0, y0], [r1, y1], ...(o.open ? [] : [[0, y1]])], seg, o); }
  // Pitched roofs over a rectangle. axis 'u': ridge runs along u. Gable ends take the wall material.
  gable(roof, wall, u0, u1, v0, v1, y0, y1, axis = 'u', over = .4) {
    const f = axis === 'u' ? (a, b, y) => P(a, b, y) : (a, b, y) => P(b, a, y), [a0, a1, b0, b1] = axis === 'u' ? [u0, u1, v0, v1] : [v0, v1, u0, u1], m = (b0 + b1) / 2, k = (y1 - y0) / (m - b0), d = over * k;
    const face = (...q) => { const n = new T.Vector3().subVectors(q[1], q[0]).cross(new T.Vector3().subVectors(q[2], q[0])); return n; };
    const add = (mat, q, hint) => { if (face(...q).dot(hint) < 0) q.reverse(); q.length === 4 ? this.quad(mat, ...q) : this.tri(mat, ...q); };
    add(roof, [f(a0 - over, b0 - over, y0 - d), f(a1 + over, b0 - over, y0 - d), f(a1 + over, m, y1), f(a0 - over, m, y1)], new T.Vector3(0, 1, 0));
    add(roof, [f(a0 - over, b1 + over, y0 - d), f(a1 + over, b1 + over, y0 - d), f(a1 + over, m, y1), f(a0 - over, m, y1)], new T.Vector3(0, 1, 0));
    const out = axis === 'u' ? [new T.Vector3(-1, 0, 0), new T.Vector3(1, 0, 0)] : [new T.Vector3(0, 0, 1), new T.Vector3(0, 0, -1)];
    add(wall, [f(a0, b0, y0), f(a0, b1, y0), f(a0, m, y1)], out[0]); add(wall, [f(a1, b0, y0), f(a1, b1, y0), f(a1, m, y1)], out[1]);
  }
  hip(m, u0, u1, v0, v1, y0, y1, k = .5, over = .4) {   // k: how far the ridge pulls in, as a share of the short side
    u0 -= over; u1 += over; v0 -= over; v1 += over; const w = u1 - u0, d = v1 - v0, r = Math.min(w, d) * k, um = (u0 + u1) / 2, vm = (v0 + v1) / 2, t = w >= d ? [[u0 + r, vm], [u1 - r, vm], [u1 - r, vm], [u0 + r, vm]] : [[um, v0 + r], [um, v0 + r], [um, v1 - r], [um, v1 - r]];
    this.prism(m, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], y0, y1, { top: t, cap: null });
  }
  // A window on a wall. dir: which way the wall faces, degrees. y: sill height.
  window(u, v, y, w, h, dir, { arch = false, round = false, glass = 'darkglass', frame = 'limestone', t = .22, mull = 1, bars = 1, depth = .12 } = {}) {
    const a = dir * Math.PI / 180, nu = Math.cos(a), nv = Math.sin(a), tu = -nv, tv = nu, at = (s, yy, o) => P(u + tu * s + nu * o, v + tv * s + nv * o, yy);
    const curve = r => round ? Array.from({ length: 20 }, (_, i) => [r * Math.cos(i / 10 * Math.PI), y + h / 2 + r * Math.sin(i / 10 * Math.PI)])
      : arch ? [[-r, y - (r - w / 2)], [r, y - (r - w / 2)], ...Array.from({ length: 9 }, (_, i) => [r * Math.cos(i / 8 * Math.PI), y + h - w / 2 + r * Math.sin(i / 8 * Math.PI)])]
        : [[-r, y - (r - w / 2)], [r, y - (r - w / 2)], [r, y + h + (r - w / 2)], [-r, y + h + (r - w / 2)]];
    const I = curve(w / 2), O = curve(w / 2 + t), c = [0, y + h / 2], fl = q => { const f = new T.Vector3().subVectors(q[1], q[0]).cross(new T.Vector3().subVectors(q[2], q[0])); return f.x * nu - f.z * nv < 0 ? q.reverse() : q; };
    I.forEach((p, i) => { const q = I[(i + 1) % I.length], r = O[i], s = O[(i + 1) % I.length];
      this.tri(glass, ...fl([at(...c, .03), at(...p, .03), at(...q, .03)]));
      if (t) { this.quad(frame, ...fl([at(...p, depth), at(...q, depth), at(...s, depth), at(...r, depth)])); const e = [at(...r, 0), at(...s, 0), at(...s, depth), at(...r, depth)]; this.quad(frame, ...e); this.quad(frame, ...[...e].reverse()); } });
    const bar = (s, y0, y1, ww) => this.quad(frame, ...fl([at(s - ww, y0, .06), at(s + ww, y0, .06), at(s + ww, y1, .06), at(s - ww, y1, .06)]));
    for (let i = 1; i < mull; i++) bar(-w / 2 + w * i / mull, y, y + h - (arch ? w * .12 : 0), .05);
    for (let i = 1; i < bars; i++) { const yy = y + h * i / bars; this.quad(frame, ...fl([at(-w / 2, yy - .05, .06), at(w / 2, yy - .05, .06), at(w / 2, yy + .05, .06), at(-w / 2, yy + .05, .06)])); }
  }
  // Stone sill and lintel around a window that already stands on a wall.
  dress(u, v, y, w, h, dir, m = 'limestone', { sill = true, lintel = true, key = false } = {}) { const a = dir * Math.PI / 180, q = o => [u + Math.cos(a) * o, v + Math.sin(a) * o]; if (sill) this.box(m, ...q(.09), y - .2, y - .04, w + .36, .3, { deg: dir + 90 }); if (lintel) this.box(m, ...q(.05), y + h + .02, y + h + .26, w + .4, .16, { deg: dir + 90 }); if (key) this.box(m, ...q(.09), y + h - .02, y + h + .38, .26, .22, { deg: dir + 90 }); }
  // Repeat along a wall from (u0,v0) to (u1,v1), n times, evenly. fn(u, v, facing, i)
  along(u0, v0, u1, v1, n, fn, side = 1) { const dir = Math.atan2(v1 - v0, u1 - u0) * 180 / Math.PI - 90 * side; for (let i = 0; i < n; i++) { const t = (i + .5) / n; fn(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t, dir, i); } }
  tube(m, pts, r = .06, seg = 6, closed = false) {
    const c = new T.CatmullRomCurve3(pts.map(p => P(...p)), closed, 'centripetal'); this.geo(m, new T.TubeGeometry(c, Math.max(2, pts.length * 5), r, seg, closed));
  }
  bar(m, a, b, r = .08, seg = 5) { const A = P(...a), B = P(...b), L = A.distanceTo(B); if (L < 1e-3) return; const g = new T.CylinderGeometry(r, r, L, seg, 1, true); g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3().subVectors(B, A).normalize())); g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); this.geo(m, g); }
  geo(m, g) { g = g.index ? g.toNonIndexed() : g; const B = this.bucket(m), p = g.attributes.position.array, n = g.attributes.normal.array, t = g.attributes.uv?.array; for (let i = 0; i < p.length; i++) { B.p.push(p[i]); B.n.push(n[i]); } for (let i = 0; i < p.length; i += 3) this.mark(B, p[i], p[i + 2]); for (let i = 0; i < p.length / 3 * 2; i++) B.t.push(t ? t[i] * 3 : 0); }
  // Drop another kit in, turned by deg and leaned by tilt (degrees, nose up).
  place(o, u, v, y, deg = 0, tilt = 0) { const M = new T.Matrix4().makeRotationFromEuler(new T.Euler(0, deg * Math.PI / 180, tilt * Math.PI / 180, 'YXZ')).setPosition(P(u, v, y)); for (const [m, B] of Object.entries(o.b)) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(B.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(B.n, 3)); g.applyMatrix4(M); const D = this.bucket(m); const gp = g.attributes.position.array; for (const v of gp) D.p.push(v); for (let i = 0; i < gp.length; i += 3) this.mark(D, gp[i], gp[i + 2]); for (const v of g.attributes.normal.array) D.n.push(v); for (const v of B.t) D.t.push(v); } }
  sphere(m, u, v, y, r, o = {}) { const g = new T.SphereGeometry(r, o.seg || 16, o.rows || 10); if (o.scale) g.scale(...o.scale); g.translate(u, y, -v); this.geo(m, g); }
  column(m, u, v, y0, y1, r, { order = 'doric', seg = 20 } = {}) {
    const cap = order === 'corinthian' ? r * 2.4 : r * 1.1; this.box(m, u, v, y0, y0 + r * .5, r * 2.7, r * 2.7);
    this.lathe(m, u, v, [[r * 1.3, y0 + r * .5], [r * 1.3, y0 + r * .8], [r * 1.05, y0 + r]], 16); this.lathe(m, u, v, [[r, y0 + r], [r * .98, y0 + (y1 - y0) * .35], [r * .84, y1 - cap]], seg * 2, { flute: .07 });
    if (order === 'ionic') { this.lathe(m, u, v, [[r * .84, y1 - cap], [r * 1.05, y1 - r * .6]], 16); for (const s of [-1, 1]) for (const [du, dv, a] of [[s * r * .95, 0, 0]]) { const g = new T.CylinderGeometry(r * .42, r * .42, r * 2.1, 12); g.rotateX(Math.PI / 2); g.translate(u + du, y1 - r * .65, -v); this.geo(m, g); } }
    else this.lathe(m, u, v, [[r * .84, y1 - cap], [r * .9, y1 - cap * .8], [r * 1.25, y1 - r * .4]], 16);
    this.box(m, u, v, y1 - r * .4, y1, r * 2.6, r * 2.6);
  }
  railing(m, pts, y, h = 1.1, gap = 2, r = .04) { for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / gap)); for (const k of [.5, 1]) this.bar(m, [...a, y + h * k], [...b, y + h * k], r, 4); for (let j = 0; j <= n; j++) { const q = [a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]; this.bar(m, [...q, y], [...q, y + h], r, 4); } } }
  build() {
    const g = new T.Group();
    for (const [name, B] of Object.entries(this.b)) { const q = new T.BufferGeometry(); q.setAttribute('position', new T.Float32BufferAttribute(B.p, 3)); q.setAttribute('normal', new T.Float32BufferAttribute(B.n, 3)); q.setAttribute('uv', new T.Float32BufferAttribute(B.t, 2)); q.userData.anchor = B.a; q.computeBoundingSphere(); const m = new T.Mesh(q, surface(name)); m.castShadow = name !== 'clearglass'; m.receiveShadow = true; g.add(m); }
    for (const e of this.extra) g.add(e); return g;
  }
}
export { P };
