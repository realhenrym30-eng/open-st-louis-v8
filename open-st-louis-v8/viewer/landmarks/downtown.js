// Downtown landmarks. Footprints, positions and main heights: OpenStreetMap and 2017 USGS lidar.
// Published sizes: see evidence/landmarks.json. Ornament is simplified and drawn by hand.
import * as T from 'three';
import { Kit, P } from './kit.js';
import { bake, grey, fill, adopt } from '../surfaces.js';

const FT = .3048;
// ---------- 1. Gateway Arch: weighted catenary, evidence/gateway-arch-shape.json ----------
export function arch() {
  const fc = 625.0925, Qb = 1262.6651, Qt = 125.1406, L = 299.2239, A = fc / (Qb / Qt - 1), C = Math.acosh(Qb / Qt), N = 142, sec = [];
  let run = 0, last = null;
  for (let i = 0; i <= N; i++) {
    const x = -L + 2 * L * i / N, ch = Math.cosh(C * x / L), y = fc - A * (ch - 1), dy = -A * C / L * Math.sinh(C * x / L), side = Math.sqrt(4 * Qt * ch / Math.sqrt(3)), tl = Math.hypot(1, dy), nx = -dy / tl, ny = 1 / tl, R = side / Math.sqrt(3);
    if (last) run += Math.hypot(x - last[0], y - last[1]) * FT; last = [x, y];
    sec.push({ run, side: side * FT, c: [[0, x - nx * R, y - ny * R], [side / 2, x + nx * R / 2, y + ny * R / 2], [-side / 2, x + nx * R / 2, y + ny * R / 2]].map(([u, v, h]) => P(u * FT, v * FT, Math.max(0, h * FT))) });
  }
  const pos = [], nor = [], uv = [];
  for (let i = 0; i < N; i++) for (let f = 0; f < 3; f++) {
    const s = sec[i], t = sec[i + 1], a = s.c[f], b = s.c[(f + 1) % 3], c = t.c[(f + 1) % 3], d = t.c[f], n = new T.Vector3().subVectors(b, a).cross(new T.Vector3().subVectors(d, a)).normalize(), m = a.clone().add(c).multiplyScalar(.5), z = new T.Vector3().add(s.c[0]).add(s.c[1]).add(s.c[2]).divideScalar(3), flip = n.dot(m.sub(z)) < 0; if (flip) n.negate();
    const q = [[a, [-.5 * s.side, s.run]], [b, [.5 * s.side, s.run]], [c, [.5 * t.side, t.run]], [d, [-.5 * t.side, t.run]]];
    for (const k of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) { pos.push(...q[k][0].toArray()); nor.push(...n.toArray()); uv.push(q[k][1][0] / 7.3, q[k][1][1] / 7.3); }
  }
  // Stainless plates with weld seams, each brushed slightly differently.
  const tex = bake((g, h, s, W, H) => { for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) { const v = 214 + ((i * 7 + j * 5) % 5) * 5; fill(g, grey(v), i * W / 4, j * H / 2, W / 4, H / 2); fill(s, grey(66 + ((i * 3 + j * 7) % 5) * 12), i * W / 4, j * H / 2, W / 4, H / 2); } fill(h, grey(95), 0, 0, W, 3); fill(h, grey(95), 0, H / 2, W, 3); for (let i = 0; i < 4; i++) fill(h, grey(105), i * W / 4, 0, 2, H); fill(g, '#aab0b4', 0, 0, W, 2); fill(g, '#aab0b4', 0, H / 2, W, 2); }, 256, 512, 70, { relief: .8, grain: 3 });
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  const mat = new T.MeshStandardMaterial({ ...tex, metalness: .92, roughness: 1 }); mat.name = 'arch'; adopt(mat); const m = new T.Mesh(g, mat); m.castShadow = m.receiveShadow = true;
  const k = new Kit(); k.extra.push(m);
  // Observation deck windows, 16 on each side, and the paving round each leg.
  for (const s of [-1, 1]) for (let i = 0; i < 16; i++) { const v = (i - 7.5) * 1.25, y = 191.3 - (v / 9.4) ** 2 * 1.6; k.box('black', s * 2.05, v, y - .9, y - .72, .5, .68); }
  for (const s of [-1, 1]) k.prism('concrete', k.poly(0, s * 91.2, 17, 3, s > 0 ? 270 : 90), 0, .25);
  return k;
}

// ---------- 2. Old Courthouse ----------
export function courthouse(ctx) {
  const k = new Kit(), W = 'limestone', F = 'white', Y = 13.6;
  const block = (u0, u1, v0, v1) => { k.prism(W, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], 1.2, Y, { cap: 'roofing' }); k.box('granite', (u0 + u1) / 2, (v0 + v1) / 2, 0, 1.4, u1 - u0 + .5, v1 - v0 + .5); k.box(F, (u0 + u1) / 2, (v0 + v1) / 2, Y - .2, Y + .5, u1 - u0 + 1.4, v1 - v0 + 1.4); k.box(F, (u0 + u1) / 2, (v0 + v1) / 2, Y - 1.5, Y - 1.2, u1 - u0 + .4, v1 - v0 + .4); };
  // Cross: long arms north-south with wider end pavilions, shorter arms east and west.
  block(-13.6, 7.4, -22, 20.5); block(-22, 16, 19.7, 33.4); block(-22, 16, -34, -21); block(-35, 35, -11, 9.6);
  k.gable('copper', W, -13, 7, -34.6, 34.6, Y + .5, Y + 4, 'v', .6); k.gable('copper', W, -35.4, 35.4, -10.6, 9.4, Y + .5, Y + 3.6, 'u', .6);
  for (const [u0, u1, v0, v1] of [[-22, -13.4, 20, 33.4], [7.4, 16, 20, 33.4], [-22, -13.4, -34, -21.2], [7.4, 16, -34, -21.2]]) k.hip('copper', u0, u1, v0, v1, Y + .5, Y + 2.1, .45);
  const wins = (a, b, c, d, n, side = 1) => { for (const [y, h] of [[2.3, 2.6], [6.0, 3.0], [10.0, 2.0]]) k.along(a, b, c, d, n, (u, v, dir) => k.window(u, v, y, 1.25, h, dir, { frame: F, t: .25, bars: 2, mull: 2 }), side); };
  wins(35, -34 + 34, 35, -34 + 34, 0); wins(-35, -11, -13.6, -11, 6); wins(7.4, -11, 35, -11, 7); wins(35, 9.6, 7.4, 9.6, 7); wins(-13.6, 9.6, -35, 9.6, 6);
  for (const s of [[-22, -34, -13.6, -34, 2], [7.4, -34, 16, -34, 2], [16, 33.4, 7.4, 33.4, 2], [-13.6, 33.4, -22, 33.4, 2], [16, -34, 16, -21, 3], [16, 19.7, 16, 33.4, 3], [-22, -21, -22, -34, 3], [-22, 33.4, -22, 19.7, 3], [7.4, -21, 7.4, -11, 2], [7.4, 9.6, 7.4, 19.7, 2], [-13.6, -11, -13.6, -21, 2], [-13.6, 19.7, -13.6, 9.6, 2]]) wins(...s);
  // Porticoes: six Doric columns and a pediment facing the Arch and the city, shallower ones on the side streets.
  const portico = (du, dv, half, base, n) => { const s = du || dv, at = (a, b) => du ? [base * s + a * s, b] : [b - 3.1, base * s + a * s - (du ? 0 : .3)];
    for (let i = 0; i < n; i++) { const b = (i / (n - 1) * 2 - 1) * half - (du ? .7 : 0), [u, v] = at(4.2, b); k.column(F, u, v, 2.4, Y - 1.4, .72); const [x, y] = at(.35, b); k.box(F, x, y, 2.4, Y - 1.4, du ? .7 : 1.3, du ? 1.3 : .7); }
    const [cu, cv] = at(2.5, du ? -.7 : 0), wu = du ? 6 : half * 2 + 2.6, wv = du ? half * 2 + 2.6 : 6; k.box('granite', cu, cv, 0, 2.4, wu, wv); for (let i = 0; i < 9; i++) { const [a, b] = at(6 + i * .38, du ? -.7 : 0); k.box('granite', a, b, 0, 2.4 - i * .27, du ? .42 : half * 1.7, du ? half * 1.7 : .42); }
    k.box(F, cu, cv, Y - 1.4, Y + .6, wu, wv); if (du) k.gable('copper', F, cu - 3.2, cu + 3.2, cv - wv / 2, cv + wv / 2, Y + .6, Y + 3.9, 'u', .35); else k.gable('copper', F, cu - wu / 2, cu + wu / 2, cv - 3.2, cv + 3.2, Y + .6, Y + 3.9, 'v', .35); };
  portico(1, 0, 8.2, 35, 6); portico(-1, 0, 8.2, 35, 6); portico(0, 1, 6.2, 33.6, 4); portico(0, -1, 6.2, 34.2, 4);
  // Dome, on the profile measured by lidar (data/derived/landmarks.json).
  const u = -4, v = -.6, D = 'copper';
  k.lathe(W, u, v, [[12.2, Y], [12.2, 17.2], [12.6, 17.2], [12.6, 17.9], [10.4, 17.9], [10.4, 24]], 48); k.lathe(F, u, v, [[11.9, 23.7], [11.9, 24.5], [9.3, 24.5]], 48);
  for (let i = 0; i < 16; i++) { const a = i / 16 * 360, r = a * Math.PI / 180; k.window(u + 10.4 * Math.cos(r), v + 10.4 * Math.sin(r), 18.9, 1.5, 3.7, a, { frame: F, bars: 3, mull: 2 }); }
  for (let i = 0; i < 24; i++) { const r = (i + .5) / 24 * Math.PI * 2; k.lathe(F, u + 10.9 * Math.cos(r), v + 10.9 * Math.sin(r), [[.34, 24.5], [.36, 25.2], [.28, 30.6], [.42, 31]], 10); }
  k.lathe(W, u, v, [[9.1, 24.5], [9.1, 31]], 48); for (let i = 0; i < 24; i++) { const a = i * 15, r = a * Math.PI / 180; k.window(u + 9.1 * Math.cos(r), v + 9.1 * Math.sin(r), 25.4, 1.1, 4, a, { arch: true, frame: F, bars: 3 }); }
  k.lathe(F, u, v, [[9.1, 30.8], [11.7, 31], [11.8, 31.9], [10, 32]], 48); k.railing(F, k.poly(u, v, 11.3, 33), 31.9, 1, 3, .07);
  k.lathe(W, u, v, [[9.4, 32], [9.4, 34.4]], 48); k.lathe(F, u, v, [[9.8, 34.2], [9.8, 34.9], [9.2, 34.9]], 48); for (let i = 0; i < 24; i++) { const a = i * 15 + 7.5, r = a * Math.PI / 180; k.window(u + 9.4 * Math.cos(r), v + 9.4 * Math.sin(r), 32.5, .8, 1.3, a, { frame: F, t: .15 }); }
  const dome = [[9.2, 34.9], [9.0, 36], [8.5, 37.4], [7.9, 38.6], [7.1, 39.8], [6.4, 40.9], [5.6, 41.8], [4.9, 42.5], [4.1, 43.1], [3.5, 43.5]]; k.lathe(D, u, v, dome, 48);
  for (let i = 0; i < 24; i++) { const r = i / 24 * Math.PI * 2; k.tube(D, dome.map(([q, y]) => [u + (q + .06) * Math.cos(r), v + (q + .06) * Math.sin(r), y]), .14, 5); }
  k.lathe(F, u, v, [[4.3, 43], [4.3, 43.8], [2.8, 43.8]], 24); for (let i = 0; i < 12; i++) { const r = i / 12 * Math.PI * 2; k.lathe(F, u + 3 * Math.cos(r), v + 3 * Math.sin(r), [[.2, 43.8], [.16, 46.3]], 8); }
  k.lathe('darkglass', u, v, [[2.3, 43.8], [2.3, 46.3]], 16); k.lathe(F, u, v, [[3.4, 46.2], [3.4, 46.8], [2.6, 46.8]], 24); k.lathe(D, u, v, [[2.7, 46.8], [2.5, 48.4], [2.0, 50.2], [1.4, 52], [.7, 53.6], [.25, 54.6]], 24); k.sphere('gold', u, v, 54.9, .42); k.cyl('darkmetal', u, v, 55, 62, .08, .05, 6);
  k.quad('red', P(u, v, 61.8), P(u + 2.6, v, 61.6), P(u + 2.6, v, 60.1), P(u, v, 60.3)); k.quad('red', P(u, v, 60.3), P(u + 2.6, v, 60.1), P(u + 2.6, v, 61.6), P(u, v, 61.8));
  return k;
}

// ---------- 3. Eads Bridge: spans 502, 520 and 502 ft. u runs west to east from the west abutment. ----------
export function eads() {
  const k = new Kit(), D = 27.5, R = 20.6, w = 7.6, pier = [0, 161.5, 333, 497.5], S = 'steel', M = 'limestone';
  pier.forEach((u, i) => { const end = i === 0 || i === 3, t = end ? 14 : 10;
    k.frustum('granite', u, 0, -.5, 9, [t + 3, 2 * w + 11], [t + 1, 2 * w + 7]); for (const s of [-1, 1]) k.lathe('granite', u, s * (w + 3.6), [[(t + 2.4) / 2, -.5], [(t + .6) / 2, 9], [0, 10.6]], 16, { squash: .9 });
    k.frustum(M, u, 0, 9, D - 2.2, [t, 2 * w + 5], [t - 1, 2 * w + 3.4], { cap: M }); for (const y of [9, 15.5, D - 2.8]) k.box(M, u, 0, y, y + .7, t + .9, 2 * w + 6);
    for (const s of [-1, 1]) { k.window(u, s * (w + 2.2), 16.8, 3.4, 6.4, s * 90, { arch: true, glass: 'black', frame: M, t: .5, depth: .3 }); k.box(M, u, s * (w + 1.2), D - 2.4, D + 3.4, t - 2, 2.2); k.box(M, u, s * (w + 1.2), D + 3.2, D + 3.8, t - 1.2, 3); } });
  for (let n = 0; n < 3; n++) { const a = pier[n] + (n ? 5 : 7), b = pier[n + 1] - (n === 2 ? 7 : 5), L = b - a, rise = 14.6, lo = 8.2, y = t => lo + rise * (1 - (2 * t - 1) ** 2), pan = 44, G = 3.7;
    for (const v of [-6.9, -2.1, 2.1, 6.9]) {
      for (const [d, r] of [[0, .24], [G, .24]]) k.tube(S, Array.from({ length: 25 }, (_, i) => [a + L * i / 24, v, y(i / 24) + d * (d ? .82 : 1)]), r, 8);
      for (let i = 0; i < pan; i++) { const t0 = i / pan, t1 = (i + 1) / pan, tm = (t0 + t1) / 2; k.bar(S, [a + L * t0, v, y(t0)], [a + L * tm, v, y(tm) + G * .82], .09, 4); k.bar(S, [a + L * tm, v, y(tm) + G * .82], [a + L * t1, v, y(t1)], .09, 4); }
      for (let i = 1; i < 30; i++) { const t = i / 30, u = a + L * t, h = y(t) + G * .82; if (h < R - .3) k.bar(S, [u, v, h], [u, v, R], .13, 5); if (h < D - 1.2) k.bar(S, [u, v, Math.max(R, h)], [u, v, D - .9], .12, 5); } }
    for (let i = 0; i <= 22; i++) { const t = i / 22, u = a + L * t; for (const d of [0, G * .82]) k.bar(S, [u, -6.9, y(t) + d], [u, 6.9, y(t) + d], .1, 4); if (i < 22) { const t1 = (i + 1) / 22; k.bar(S, [u, -6.9, y(t)], [a + L * t1, 6.9, y(t1)], .06, 4); k.bar(S, [u, 6.9, y(t)], [a + L * t1, -6.9, y(t1)], .06, 4); } } }
  const len = 497.5 + 14, mid = 497.5 / 2;
  k.box('darkmetal', mid, 0, R - .5, R, len, 13); for (const v of [-3.6, -2.1, 2.1, 3.6]) k.box('rust', mid, v, R, R + .2, len, .12); for (let i = 0; i < 200; i++) k.box('wood', -5 + i * 2.53, 0, R, R + .08, .3, 10);
  k.box(S, mid, 0, D - 1, D - .25, len, 14.4); k.box('concrete', mid, 0, D - .25, D, len, 16.2); k.box('black', mid, 0, D, D + .05, len, 11); for (let i = 0; i < 80; i++) k.box('yellow', i * 6.3, 0, D + .05, D + .07, 3, .15);
  for (const s of [-1, 1]) { k.railing(S, [[-7, s * 7.9], [504, s * 7.9]], D, 1.2, 2.4, .05); for (let i = 0; i < 21; i++) { const u = i * 24.8, v = s * 7.3; k.cyl('darkmetal', u, v, D, D + 4.6, .1, .06, 6); k.sphere('white', u, v, D + 4.8, .28, { seg: 8, rows: 6 }); } }
  // Approach arcade. Its slope is steeper than the real one, because this model's ground is flat.
  const n = 17, run = 290; for (let i = 0; i < n; i++) { const u1 = -7 - run * i / n, u0 = -7 - run * (i + 1) / n, h1 = D * (1 - i / n), h0 = D * (1 - (i + 1) / n), um = (u0 + u1) / 2, h = (h0 + h1) / 2, o = Math.min(h - 2.2, 13);
    for (const s of [-1, 1]) { const q = [P(u0, s * 8, 0), P(u1, s * 8, 0), P(u1, s * 8, h1), P(u0, s * 8, h0)]; k.quad(M, ...(s < 0 ? q : q.reverse())); if (o > 3) k.window(um, s * 8, 0, 11.4, o, s * 90, { arch: o > 6, glass: 'black', frame: 'sandstone', t: .8, depth: .25 }); }
    k.quad('concrete', P(u0, -8, h0), P(u1, -8, h1), P(u1, 8, h1), P(u0, 8, h0)); k.quad('black', P(u0, -5.5, h0 + .05), P(u1, -5.5, h1 + .05), P(u1, 5.5, h1 + .05), P(u0, 5.5, h0 + .05));
    for (const s of [-1, 1]) { const f = (a, b, c, d) => { k.quad(M, a, b, c, d); k.quad(M, d, c, b, a); }; f(P(u0, s * 7.9, h0), P(u1, s * 7.9, h1), P(u1, s * 7.9, h1 + 1.1), P(u0, s * 7.9, h0 + 1.1)); } }
  return k;
}

// ---------- 4. Union Station headhouse (u west to east, v+ faces Market Street) and train shed ----------
export function unionHeadhouse() {
  const k = new Kit(), W = 'limestone', R = 'redtile', B = 'rockface';
  const wing = (u0, u1, v0, v1, eave, ridge, o = {}) => { k.prism(W, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], 4.5, eave, { cap: null }); k.box(B, (u0 + u1) / 2, (v0 + v1) / 2, 0, 4.6, u1 - u0 + .5, v1 - v0 + .5); k.box(W, (u0 + u1) / 2, (v0 + v1) / 2, eave - .5, eave, u1 - u0 + .9, v1 - v0 + .9); if (o.hip) k.hip(R, u0, u1, v0, v1, eave, ridge, o.hip); else k.gable(R, W, u0, u1, v0, v1, eave, ridge, o.axis || 'u', .5); };
  const wins = (a, b, c, d, n, rows) => rows.forEach(([y, w, h, arch]) => k.along(a, b, c, d, n, (u, v, dir) => k.window(u, v, y, w, h, dir, { arch, bars: 2, mull: 2, frame: W, t: .3, depth: .2 }), -1));
  const turret = (u, v, r, top, cone, y0 = 0) => { k.lathe(W, u, v, [[r, y0], [r, top], [r + .35, top], [r + .35, top + .5]], 20); k.lathe(R, u, v, [[r + .6, top + .4], [r * .55, top + cone * .55], [0, top + cone]], 20); for (let y = y0 + 6; y < top - 2.4; y += 4) for (let i = 0; i < 6; i++) { const a = i * 60, q = a * Math.PI / 180; k.window(u + r * Math.cos(q), v + r * Math.sin(q), y, .6, 1.9, a, { frame: W, t: .12 }); } k.cyl('copper', u, v, top + cone, top + cone + 1.6, .12, .03, 6); };
  wing(-62, 9, -14.5, 9.5, 18.6, 26.5); wins(-62, 9.5, 9, 9.5, 15, [[1, 2.9, 3.3, true], [6, 1.5, 3.2, true], [10.6, 1.5, 2.8, false], [14.8, 1.2, 2.3, true]]); wins(9, -14.5, -62, -14.5, 15, [[1, 2.9, 3.3, true], [6, 1.5, 3.2, true], [10.6, 1.5, 2.8, false], [14.8, 1.2, 2.3, true]]);
  for (let i = 0; i < 6; i++) { const u = -56 + i * 11.6; k.box(W, u, 6.6, 18.6, 21.4, 3.2, 3); k.gable(R, W, u - 1.6, u + 1.6, 3, 8.4, 21.4, 23.6, 'v', .2); k.window(u, 8.1, 19, 1.2, 2, 90, { arch: true, frame: W }); }
  // Grand Hall pavilion: big gable front with the great arched window, between round turrets.
  wing(9, 47, -15.5, 13.5, 21.5, 32.5); k.box(W, 28, 14.2, 0, 21.5, 19, 2.6); k.gable(R, W, 18.5, 37.5, 2, 15.6, 21.5, 32, 'v', .4); k.window(28, 15.55, 8.6, 9, 11.5, 90, { arch: true, mull: 5, bars: 4, frame: W, t: 1, depth: .5 }); for (const d of [-1, 0, 1]) k.window(28 + d * 5.4, 15.55, .4, 3.8, 5.4, 90, { arch: true, glass: 'black', frame: B, t: .7, depth: .5 }); k.window(28, 15.6, 24, 2.4, 2.4, 90, { round: true, frame: W });
  turret(17.6, 15.6, 1.9, 27, 7.5); turret(38.4, 15.6, 1.9, 27, 7.5); turret(9.4, 13, 2.3, 23, 8); turret(46.6, 13, 2.3, 23, 8);
  wins(9, 13.5, 18, 13.5, 2, [[1, 2.4, 3.4, true], [6.4, 1.5, 3.6, true], [12, 1.5, 3.4, true], [17, 1.2, 2.6, true]]); wins(38, 13.5, 47, 13.5, 2, [[1, 2.4, 3.4, true], [6.4, 1.5, 3.6, true], [12, 1.5, 3.4, true], [17, 1.2, 2.6, true]]); wins(47, -15.5, 9, -15.5, 8, [[1, 2.6, 3.4, true], [6.4, 1.7, 3.6, true], [12, 1.7, 3.4, true], [17, 1.2, 2.6, true]]);
  wing(47, 60, -14.5, 9.5, 18.6, 24.6); wins(47, 9.5, 60, 9.5, 3, [[1, 2.8, 3.3, true], [6, 1.5, 3.2, true], [10.6, 1.5, 2.8, false], [14.8, 1.2, 2.3, true]]);
  wing(60, 87, -15.5, 11.5, 21, 31, { hip: .42 }); wins(60, 11.5, 87, 11.5, 6, [[1, 2.8, 3.3, true], [6, 1.5, 3.4, true], [11, 1.5, 3, false], [16, 1.3, 2.8, true]]); wins(87, 11.5, 87, -15.5, 6, [[1, 2.8, 3.3, true], [6, 1.5, 3.4, true], [11, 1.5, 3, false], [16, 1.3, 2.8, true]]); wins(87, -15.5, 60, -15.5, 6, [[6, 1.5, 3.4, true], [11, 1.5, 3, false], [16, 1.3, 2.8, true]]); turret(87, 11.5, 2.6, 24, 9.5); turret(87, -15.5, 2.2, 23, 8);
  wing(-87, -62, -15.5, 12, 20, 28, { hip: .42 }); wins(-87, 12, -62, 12, 6, [[1, 2.8, 3.3, true], [6, 1.5, 3.4, true], [11, 1.5, 3, false], [15.6, 1.3, 2.6, true]]); wins(-87, -15.5, -87, 12, 6, [[1, 2.8, 3.3, true], [6, 1.5, 3.4, true], [11, 1.5, 3, false], [15.6, 1.3, 2.6, true]]); turret(-87, 12, 2.6, 23, 9); turret(-62, 12, 1.9, 24, 8);
  // Clock tower, 230 ft.
  const { tu, tv } = TOWER, a = 9.6; k.box(B, tu, tv, 0, 8, a + 1, a + 1); k.prism(W, k.rect(tu, tv, a, a), 8, 53, { cap: null }); for (const y of [22, 34, 46]) k.box(W, tu, tv, y, y + .7, a + .8, a + .8);
  for (let s = 0; s < 4; s++) { const d = s * 90, q = d * Math.PI / 180, c = Math.cos(q), n = Math.sin(q), at = (o, t) => [tu + c * o - n * t, tv + n * o + c * t]; for (const t of [-1.6, 1.6]) { k.window(...at(a / 2, t), 25, 1, 6.6, d, { arch: true, bars: 3, frame: W }); k.window(...at(a / 2, t), 11, .9, 7, d, { arch: true, frame: W }); } for (const t of [-2.5, 0, 2.5]) k.window(...at(a / 2, t), 47.2, 1.7, 5, d, { arch: true, glass: 'black', frame: W, t: .3 });
    k.window(...at(a / 2, 0), 37, 5.6, 5.6, d, { round: true, glass: 'white', frame: W, t: .6, depth: .3 }); const [x, z] = at(a / 2 + .12, 0); for (let i = 0; i < 12; i++) { const h = i * Math.PI / 6, [p, r] = at(a / 2 + .1, Math.sin(h) * 2.3); k.box('black', p, r, 39.8 + Math.cos(h) * 2.3 - .2, 39.8 + Math.cos(h) * 2.3 + .2, .12, .12, { deg: d }); } const hand = (t, y) => k.bar('black', [x, z, 39.8], [...at(a / 2 + .12, t), 39.8 + y], .11, 4); hand(1.1, .75); hand(-.4, 2.1); }
  k.box(W, tu, tv, 53, 54.2, a + 1.8, a + 1.8); for (const [i, j] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) turret(tu + i * a / 2, tv + j * a / 2, 1.35, 55.6, 5.6, 40); k.frustum(R, tu, tv, 54.2, 67.6, [a + .8, a + .8], [.8, .8]); k.cyl('copper', tu, tv, 67.4, 70, .22, .05, 8);
  for (let s = 0; s < 4; s++) { const q = s * Math.PI / 2, u = tu + Math.cos(q) * 3.6, v = tv + Math.sin(q) * 3.6; k.box(W, u, v, 54, 58, 2.4, 2.4); k.frustum(R, u, v, 58, 61, [2.8, 2.8], [.1, .1]); k.window(tu + Math.cos(q) * 4.8, tv + Math.sin(q) * 4.8, 55, 1.1, 2.4, s * 90, { arch: true, glass: 'black', frame: W }); }
  return k;
}
export const TOWER = { tu: 68, tv: 6.5 };
export function unionShed() {
  const k = new Kit(), uc = 17, W = 'aluminium', roof = 'slate', z0 = -151, z1 = 104;
  // Cross-section measured by lidar: about 164 m wide, 25 m high, in lengthwise bays that step up and down.
  const h = u => { const t = Math.abs(u - uc) / 82; return 8.6 + 16.4 * Math.sqrt(Math.max(0, 1 - t ** 1.9)); }, xs = Array.from({ length: 33 }, (_, i) => uc - 80 + i * 5), bay = (z1 - z0) / 17;
  for (let b = 0; b < 17; b++) { const v0 = z0 + b * bay, v1 = v0 + bay, up = b % 2 ? 2.7 : 0, y = u => h(u) + up * Math.max(0, 1 - (Math.abs(u - uc) / 74) ** 6), open = b % 2 === 0;
    for (let i = 0; i < 32; i++) { const a = xs[i], c = xs[i + 1]; k.quad(open && i > 9 && i < 22 && i % 6 !== 0 ? 'clearglass' : roof, P(a, v0, y(a)), P(c, v0, y(c)), P(c, v1, y(c)), P(a, v1, y(a)));
      if (up) for (const [v, s] of [[v0, 1], [v1, -1]]) { const q = [P(a, v, h(a)), P(c, v, h(c)), P(c, v, y(c)), P(a, v, y(a))]; k.quad('darkglass', ...(s > 0 ? q : q.reverse())); } }
    k.tube('darkmetal', xs.filter((_, i) => i % 2 === 0).map(u => [u, v0, h(u) - .5]), .22, 6); for (let i = 0; i < 32; i += 2) { k.bar('darkmetal', [xs[i], v0, h(xs[i]) - .5], [xs[i + 1], v0, h(xs[i + 1]) - 3], .1, 4); k.bar('darkmetal', [xs[i + 1], v0, h(xs[i + 1]) - 3], [xs[i + 2], v0, h(xs[i + 2]) - .5], .1, 4); }
    for (const u of [uc - 80, uc - 43, uc - 15, uc + 15, uc + 43, uc + 80]) k.cyl('darkmetal', u, v0, 0, h(u) - .5, .3, .24, 8); }
  k.box(W, uc, (z0 + z1) / 2, 27.2, 28.6, 5, z1 - z0); k.box('darkglass', uc, (z0 + z1) / 2, 25.6, 27.3, 4, z1 - z0 - 1); for (const s of [-1, 1]) { k.box('limestone', uc + s * 81.5, (z0 + z1) / 2, 0, 7.6, 2.4, z1 - z0); k.along(uc + s * 82.8, z0, uc + s * 82.8, z1, 34, (u, v, d) => k.window(u, v, 1.2, 4, 4.6, d, { arch: true, frame: 'limestone', mull: 2, bars: 2 }), s); }
  for (let i = 0; i < 32; i++) { const a = xs[i], c = xs[i + 1]; if (i > 1 && i < 30) { k.quad('darkglass', P(c, z0 + .1, 5.5), P(a, z0 + .1, 5.5), P(a, z0 + .1, h(a) - .4), P(c, z0 + .1, h(c) - .4)); k.quad('darkglass', P(a, z0 + .1, 5.5), P(c, z0 + .1, 5.5), P(c, z0 + .1, h(c) - .4), P(a, z0 + .1, h(a) - .4)); } k.bar(W, [a, z0, 5], [a, z0, h(a)], .12, 4); }
  // The Midway, between shed and headhouse, and the low buildings on the west side.
  k.box('limestone', 20, 113.5, 0, 11.2, 190, 19, { cap: 'roofing' }); k.box('clearglass', 20, 113.5, 11.2, 13, 150, 9); k.along(115, 104, 115, 123, 3, (u, v, d) => k.window(u, v, 1.5, 3.4, 6.5, d, { arch: true, mull: 2, bars: 3, frame: 'limestone' }));
  k.box('concrete', -86, 55, 0, 7.2, 48, 88, { cap: 'roofing' }); k.box('limestone', 20, 133, 0, 9.6, 150, 19, { cap: 'roofing' });
  return k;
}

// ---------- 5. Busch Stadium ----------
export function busch(ctx) {
  const k = new Kit(), B = 'redbrick', ring = ctx.outer;
  const inside = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
  // Seating bowl along the field edge from the left-field corner, round home plate, to right field.
  const path = new T.CatmullRomCurve3([[-34, 86], [-54, 66], [-66, 40], [-72, 10], [-73, -22], [-68, -46], [-52, -62], [-25, -70], [10, -71], [40, -68], [62, -58], [76, -40], [84, -14], [90, 8]].map(p => new T.Vector3(p[0], 0, p[1])), false, 'centripetal'), n = 90, line = path.getSpacedPoints(n).map(p => [p.x, p.z]);
  const nor = line.map((p, i) => { const a = line[Math.max(0, i - 1)], b = line[Math.min(n, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / L, -(b[0] - a[0]) / L]; }), at = (i, o) => [line[i][0] + nor[i][0] * o, line[i][1] + nor[i][1] * o];
  const strip = (m, o0, y0, o1, y1, i0 = 0, i1 = n) => { for (let i = i0; i < i1; i++) { const q = [P(...at(i, o0), y0), P(...at(i + 1, o0), y0), P(...at(i + 1, o1), y1), P(...at(i, o1), y1)]; k.quad(m, ...q.reverse()); } }, step = (m, o0, y0, o1, y1, rows) => { for (let r = 0; r < rows; r++) { const a = o0 + (o1 - o0) * r / rows, b = o0 + (o1 - o0) * (r + 1) / rows, h0 = y0 + (y1 - y0) * r / rows, h1 = y0 + (y1 - y0) * (r + 1) / rows; strip(m, a, h0, a + .001, h1); strip(m, a, h1, b, h1); } };
  const wall = (m, o, y0, y1) => { for (let i = 0; i < n; i++) { const q = [P(...at(i, o), y0), P(...at(i + 1, o), y0), P(...at(i + 1, o), y1), P(...at(i, o), y1)]; k.quad(m, ...q); k.quad(m, ...[...q].reverse()); } };
  wall('green', 0, 0, 1.3); step('seats', 0, 1.1, 21, 12, 14); wall('concrete', 21, 12, 13.2); strip('concrete', 21, 13.2, 25, 13.2); wall('darkglass', 25, 13.2, 18.6); step('seats', 17.5, 14.6, 25, 18.6, 5); wall('concrete', 17.5, 13.7, 15.4);
  wall('darkglass', 25.2, 18.6, 22); step('seats', 21, 21.6, 40, 37.4, 17); wall('concrete', 21, 20.6, 22.4); wall(B, 40.2, 22, 39); strip('concrete', 21, 20.6, 40.2, 22); wall('darkmetal', 32, 41, 42.4); strip('darkmetal', 31, 42, 41, 43);
  for (let i = 0; i <= n; i += 3) { const c = at(i, 40), d = at(i, 32); k.bar('darkmetal', [...c, 37.4], [...at(i, 36), 42.4], .16, 5); k.bar('darkmetal', [...c, 39], [...d, 41.5], .1, 4); if (i % 6 === 0) for (let r = 0; r < 17; r++) k.box('concrete', ...at(i, 21.6 + r * 1.118), 21.9 + r * .93, 22.7 + r * .93, 1, 1); }
  // Outer brick wall on the mapped outline, with arched bays, stone bands and a cornice.
  const top = p => p[1] > 60 && p[0] > -30 || p[0] > 85 && p[1] > -5 ? 14.5 : 25.5;
  ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < .2) return; const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], h = top(m), q = [P(...a, 0), P(...b, 0), P(...b, h), P(...a, h)]; k.quad(B, ...q); const nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L, band = (y0, y1, o, mt = 'limestone') => { const c = [a[0] + nx * o, a[1] + ny * o], d = [b[0] + nx * o, b[1] + ny * o]; k.quad(mt, P(...c, y0), P(...d, y0), P(...d, y1), P(...c, y1)); k.quad(mt, P(...c, y1), P(...d, y1), P(...b, y1), P(...a, y1)); };
    band(h - .9, h + .3, .45); band(6.6, 7.1, .2); band(0, 1.1, .15, 'granite'); k.quad(B, ...[...q].reverse());
    const c = Math.floor(L / 7.2); if (c > 0) k.along(...a, ...b, c, (u, v, d) => { k.window(u, v, 1.1, 4.4, 5, d, { arch: true, glass: 'black', frame: 'limestone', t: .35 }); if (h > 20) { k.window(u, v, 8.2, 4.2, 8.6, d, { arch: true, mull: 3, bars: 3, frame: 'darkmetal', t: .3 }); k.window(u, v, 18.4, 3.8, 4.2, d, { mull: 3, bars: 2, frame: 'darkmetal', t: .2 }); } else k.window(u, v, 8.2, 3.8, 3.8, d, { mull: 3, frame: 'darkmetal', t: .2 }); }); });
  // Concourse roof between bowl and outer wall; open side is low.
  const field = [...line, [92, 30], [86, 52], [68, 70], [44, 82], [16, 88], [-10, 92]], deck = line.map((_, i) => at(i, 40)); const clipIn = p => inside(p, ring) ? p : [p[0] * .93, p[1] * .93];
  k.prism(null || 'concrete', ring, 24.2, 24.6, { holes: [[...deck.map(clipIn), [100, 24], [96, 56], [74, 78], [46, 92], [16, 98], [-8, 100], [-22, 99]]], bottom: false, cap: 'roofing' });
  // Bleachers and outfield terraces toward the skyline.
  const of = new T.CatmullRomCurve3([[90, 10], [90, 32], [82, 54], [64, 70], [42, 80], [16, 87], [-12, 92], [-34, 88]].map(p => new T.Vector3(p[0], 0, p[1]))).getSpacedPoints(50).map(p => [p.x, p.z]); for (let i = 0; i < 50; i++) { const a = of[i], b = of[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L, eye = i > 24 && i < 31; for (let r = 0; r < 9; r++) { const o0 = r * 1.3, o1 = o0 + 1.3, y0 = 2.6 + r * .75, y1 = y0 + .75, s = (p, o) => [p[0] + nx * o, p[1] + ny * o], m = eye ? 'grass' : 'seats'; k.quad(m, P(...a, 0).setY(y0), P(...b, y0), P(...b, y1), P(...a, y1)); k.quad(m, P(...s(a, o0), y1), P(...s(b, o0), y1), P(...s(b, o1), y1), P(...s(a, o1), y1)); k.quad(m, P(...s(b, o0), y0), P(...s(a, o0), y0), P(...s(a, o0), y1), P(...s(b, o0), y1)); } k.quad('green', P(...b, 0), P(...a, 0), P(...a, 2.6), P(...b, 2.6)); }
  // Scoreboard, light towers.
  k.box('darkmetal', 60, 92, 9, 31, 34, 2.4, { deg: -24 }); k.box('black', 59.4, 90.6, 13, 29, 30, .4, { deg: -24 }); k.box('red', 59.4, 90.6, 29.4, 32.4, 22, .8, { deg: -24 }); for (const s of [-13, 13]) k.box('steel', 60 + s * .91, 92 - s * .41, 0, 9, 1.6, 1.6);
  for (const [u, v, d] of [[-94, 36, 0], [-104, -14, 0], [-70, -90, 50], [30, -106, 90], [104, -58, 140], [112, 4, 180]]) { const q = d * Math.PI / 180; for (const s of [-3, 3]) k.cyl('darkmetal', u - Math.sin(q) * s, v + Math.cos(q) * s, 24, 52, .4, .28, 8); for (let y = 28; y < 50; y += 5) { k.bar('darkmetal', [u - Math.sin(q) * -3, v + Math.cos(q) * -3, y], [u - Math.sin(q) * 3, v + Math.cos(q) * 3, y + 5], .1, 4); } k.box('darkmetal', u, v, 47, 55, 1, 12, { deg: d }); for (let r = 0; r < 5; r++) for (let c = 0; c < 8; c++) k.box('white', u + Math.cos(q) * .7 - Math.sin(q) * (c - 3.5) * 1.4, v + Math.sin(q) * .7 + Math.cos(q) * (c - 3.5) * 1.4, 47.7 + r * 1.45, 48.8 + r * 1.45, .3, 1, { deg: d }); }
  // Field: home plate at the south-west, centre field toward the north-east.
  k.prism('grass', field, 0, .12); const hb = [-50, -47], ax = 1.6 * Math.PI / 180, F = (x, y) => [hb[0] + x * Math.cos(ax) - y * Math.sin(ax), hb[1] + x * Math.sin(ax) + y * Math.cos(ax)], fl = (m, pts, y) => k.prism(m, pts, y - .04, y); fl('dirt', [F(-2, -2), ...Array.from({ length: 13 }, (_, i) => { const a = i / 12 * Math.PI / 2, c = F(18.4 * .71 * 1.0, 18.4 * .71 * 1.0); const r = 29; return F(13 + Math.cos(a) * r - 0, 13 + Math.sin(a) * r); }).filter(Boolean), F(-2, 42)], .17); fl('grass', [F(2.6, 2.6), F(25, 2.6), F(25, 25), F(2.6, 25)], .21); fl('dirt', k.poly(...F(0, 0), 4, 20), .2); fl('dirt', k.poly(...F(13, 13), 2.7, 18), .27); for (const b of [[27.4, 0], [27.4, 27.4], [0, 27.4]]) { fl('dirt', k.poly(...F(...b), 3.4, 14), .23); fl('white', k.rect(...F(...b), .5, .5), .32); } for (const e of [[102, 0], [0, 102]]) { const a = F(0, 0), b = F(...e); k.box('white', (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, .12, .24, e[0] ? 102 : .12, e[0] ? .12 : 102, { deg: 1.6 }); }
  return k;
}

// ---------- 7. Civil Courts: tower, Ionic colonnade, stepped pyramid ----------
export function civilCourts() {
  const k = new Kit(), W = 'limestone', a = 25.6, b = 20.6, base = 76.6;
  k.box('granite', 0, 0, 0, 3, 2 * a + 1.2, 2 * b + 1.2); k.prism(W, k.rect(0, 0, 2 * a, 2 * b), 3, base, { cap: W });
  const side = (fn) => { fn(-a, -b, a, -b, 10); fn(a, -b, a, b, 8); fn(a, b, -a, b, 10); fn(-a, b, -a, -b, 8); };
  side((u0, v0, u1, v1, n) => { k.along(u0, v0, u1, v1, n, (u, v, d) => { const q = d * Math.PI / 180; k.window(u, v, 3.6, 2.6, 7.6, d, { bars: 3, mull: 2, frame: W, t: .4, depth: .25 }); for (let f = 0; f < 14; f++) { const y = 13.6 + f * 4.25; k.window(u, v, y, 1.9, 2.7, d, { bars: 2, mull: 2, frame: 'darkmetal', t: .12 }); k.box('aluminium', u + Math.cos(q) * .08, v + Math.sin(q) * .08, y + 2.85, y + 4.1, .2, 1.9, { deg: d }); } });
    for (let i = 0; i <= n; i++) { const t = i / n; k.box(W, u0 + (u1 - u0) * t, v0 + (v1 - v0) * t, 12.4, 73.4, 1.7, 1.7); } });
  for (const [y, o, h] of [[11.4, .5, 1], [73.2, .7, .9], [base - 1, 1.3, 1.1]]) k.box(W, 0, 0, y, y + h, 2 * (a + o), 2 * (b + o));
  // Colonnade: 32 columns, 42 ft high and 5.5 ft across (published), round a recessed hall.
  const y0 = base, y1 = base + 12.8, r = .84; k.box(W, 0, 0, y0, y1, 2 * a - 9.6, 2 * b - 9.6); const cu = a - 1.8, cv = b - 1.8, per = 8; for (let i = 0; i < per; i++) for (const s of [-1, 1]) { k.column(W, -cu + 2 * cu * i / (per - 1), s * cv, y0, y1, r, { order: 'ionic' }); if (i) k.column(W, s * cu, (-cv + 2 * cv * i / per) * s, y0, y1, r, { order: 'ionic' }); }
  side((u0, v0, u1, v1, n) => { const f = (a - 4.8) / a, g = (b - 4.8) / b; k.along(u0 * f, v0 * g, u1 * f, v1 * g, n - 2, (u, v, d) => { k.window(u, v, y0 + 1, 2, 6.8, d, { bars: 4, mull: 2, frame: W }); k.window(u, v, y0 + 8.8, 1.6, 2.4, d, { frame: W }); }); });
  k.box(W, 0, 0, y1, y1 + 1.5, 2 * a - .8, 2 * b - .8); k.box(W, 0, 0, y1 + 1.5, y1 + 2.1, 2 * a + .8, 2 * b + .8); side((u0, v0, u1, v1, n) => k.along(u0 * .99, v0 * .99, u1 * .99, v1 * .99, n * 5, (u, v) => k.box(W, u, v, y1 + 1.05, y1 + 1.5, .5, .5)));
  // Attic, then the pyramid in cast aluminium, topped by two sphinx-like figures.
  const p0 = y1 + 2.1; k.box(W, 0, 0, p0, p0 + 6.6, 36, 28.6); k.box(W, 0, 0, p0 + 6.4, p0 + 7.2, 37.4, 30); k.along(-18, 14.3, 18, 14.3, 7, (u, v) => { for (const s of [1, -1]) k.window(u, s * v, p0 + 1.2, 2, 3.8, 90 * s, { frame: W, bars: 2, mull: 2 }); }); k.along(18, -14.3, 18, 14.3, 5, (u, v) => { for (const s of [1, -1]) k.window(s * u, v, p0 + 1.2, 2, 3.8, s > 0 ? 0 : 180, { frame: W, bars: 2, mull: 2 }); });
  const st = 14, q0 = p0 + 7.2, q1 = 113.6; for (let i = 0; i < st; i++) { const t = i / st, h = (q1 - q0) / st; k.box('aluminium', 0, 0, q0 + i * h, q0 + (i + 1) * h, 35 * (1 - t) + 9 * t, 27.6 * (1 - t) + 4.4 * t); } k.box('aluminium', 0, 0, q1, q1 + .9, 9.4, 4.2);
  for (const s of [-1, 1]) { const y = q1 + .9, u = s * 2.4; k.box('aluminium', u - s * .2, 0, y, y + .5, 4.4, 1.9); k.sphere('aluminium', u - s * .5, 0, y + 1.3, 1, { scale: [1.8, .85, .8] }); k.sphere('aluminium', u - s * 1.7, 0, y + 1.2, .95, { scale: [.8, .95, .95] }); k.frustum('aluminium', u + s * 1.0, 0, y + .8, y + 2.9, [1.4, 1.3], [.9, .9]); k.sphere('aluminium', u + s * 1.1, 0, y + 3.2, .55); k.box('aluminium', u + s * .95, 0, y + 2.5, y + 3.5, .5, 1.3); for (const v of [-.55, .55]) { k.box('aluminium', u + s * 1.6, v, y + .5, y + .95, 1.6, .42); k.frustum('aluminium', u - s * .2, v * 1.7, y + 1, y + 3.6, [1.5, .2], [2.4, .12]); } }
  return k;
}

// ---------- 8. One Metropolitan Square and 909 Chestnut ----------
function curtain(k, ring, y0, y1, { pier, glass = 'darkglass', gap = 3, floor = 3.9, w = .9, out = .45, spandrel = pier }) {
  k.prism(glass, ring, y0, y1, { cap: 'roofing' }); const A = ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0), R = A < 0 ? [...ring].reverse() : ring;
  R.forEach((a, i) => { const b = R[(i + 1) % R.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < .4) return; const nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L, n = Math.max(1, Math.round(L / gap)), deg = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (let j = 0; j <= n; j++) { const t = j / n; k.box(pier, a[0] + (b[0] - a[0]) * t + nx * out * .3, a[1] + (b[1] - a[1]) * t + ny * out * .3, y0, y1, j % n ? w : w * 1.5, out * 1.3, { deg }); } for (let y = y0; y < y1 - 1; y += floor) k.box(spandrel, m[0] + nx * .1, m[1] + ny * .1, y, y + 1.15, L, .3, { deg }); k.box(pier, m[0] + nx * .2, m[1] + ny * .2, y1 - 1.2, y1 + .5, L + .4, .8, { deg }); });
}
export function metSquare() {
  const k = new Kit(), G = 'granite', C = (u0, u1, v0, v1, c) => [[u0 + c, v0], [u1 - c, v0], [u1, v0 + c], [u1, v1 - c], [u1 - c, v1], [u0 + c, v1], [u0, v1 - c], [u0, v0 + c]];
  curtain(k, C(-39, 0, -36, 36, 4), 0, 27.5, { pier: G, gap: 4.4, floor: 4.4, w: 1.3 }); k.gable('copper', G, -36, -12, -9, 9, 28, 34, 'v', .3); k.box(G, 12.3, 0, 0, 9, 54.6, 73.4); k.along(-15, 36.7, 39, 36.7, 11, (u, v, d) => k.window(u, v, 1, 3.4, 7, 90, { arch: true, mull: 3, bars: 2, frame: G, t: .4 })); k.along(39.6, -36, 39.6, 36, 15, (u, v) => k.window(u, v, 1, 3.4, 7, 0, { arch: true, mull: 3, bars: 2, frame: G, t: .4 }));
  curtain(k, C(-14, 39, -35.6, 35.6, 5), 9, 146, { pier: G, gap: 3.05, floor: 3.95 }); curtain(k, C(-12.6, 37.6, -34, 34, 6.5), 146, 160, { pier: G, gap: 3.05, floor: 3.95 });
  // Crown: steep green roof with gabled dormers and a high cross ridge (heights measured by lidar).
  const top = [-12.6, 37.6, -34, 34], um = 12.5; k.prism('copper', C(...top, 6.5), 160.5, 170.4, { top: C(-3, 28, -24, 24, 3), cap: 'copper' }); k.box(G, um, 0, 160, 174.6, 50, 6.6); k.gable('copper', G, -13.2, 38.2, -4, 4, 174.6, 180.7, 'u', .5); for (const u of [-12.6, 37.6]) { const s = u < 0 ? 180 : 0; k.window(u + (s ? .02 : 0), 0, 162, 4.6, 11, s, { arch: true, mull: 3, bars: 4, frame: G }); }
  for (const s of [-1, 1]) { for (const v of [-22, -12, 12, 22]) { const u = s > 0 ? 35 : -10; k.box(G, u, v, 160, 164.6, 5, 6); k.gable('copper', G, u - 2.5 - (s < 0 ? 0 : 6), u + 2.5 + (s < 0 ? 6 : 0), v - 3, v + 3, 164.6, 168.4, 'u', .3); k.window(u + s * 2.5, v, 160.8, 2.6, 4.4, s > 0 ? 0 : 180, { arch: true, mull: 2, bars: 2, frame: G }); } for (const u of [2, 12.5, 23]) { k.box(G, u, s * 32, 160, 164.6, 6, 4.4); k.gable('copper', G, u - 3, u + 3, s * 27 - 7, s * 27 + 7.2, 164.6, 168.4, 'v', .3); k.window(u, s * 34.2, 160.8, 2.6, 4.4, s * 90, { arch: true, mull: 2, bars: 2, frame: G }); } }
  return k;
}
export function chestnut909() {
  const k = new Kit(), S = 'lilac', G = 'limestone';
  curtain(k, [[-37, -17], [-28, -24], [-14, -29], [14, -29], [28, -24], [37, -17], [38, -4], [-38, -4]], 0, 14, { pier: G, gap: 4.2, floor: 4.6, w: 1.2 }); curtain(k, [[-24, -13], [-20, -22], [20, -22], [24, -13], [30, -4], [-30, -4]], 14, 23, { pier: G, gap: 4, floor: 4.4 });
  const T0 = [[-38, -7], [-30, -10.5], [30, -10.5], [38, -7], [39, 6], [38, 19], [32, 26], [20, 31], [0, 32.6], [-20, 31], [-32, 26], [-38, 19], [-39, 6]], sc = (f, g, h = 0) => T0.map(([u, v]) => [u * f, (v - 11) * g + 11 + h]);
  curtain(k, T0, 0, 156, { pier: G, glass: 'glass', gap: 3, floor: 3.95, w: .8, out: .6 }); curtain(k, sc(.93, .86), 156, 164, { pier: G, glass: 'glass', gap: 3, floor: 3.95, w: .8 }); curtain(k, sc(.82, .72, 1), 164, 172, { pier: G, glass: 'glass', gap: 3, floor: 3.95, w: .8 });
  // Rounded crown on the north, south and centre bays.
  for (const u of [-22, 0, 22]) { const w = u ? 13 : 20; k.box(G, u, 12, 172, 175, w, 24); const seg = 14; for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI, b = (i + 1) / seg * Math.PI, X = t => u + Math.cos(t) * w / 2, Yy = t => 175 + Math.sin(t) * (u ? 4 : 4.6); k.quad('steel', P(X(a), 0, Yy(a)), P(X(a), 24, Yy(a)), P(X(b), 24, Yy(b)), P(X(b), 0, Yy(b))); k.quad('steel', P(X(b), 0, Yy(b)), P(X(b), 24, Yy(b)), P(X(a), 24, Yy(a)), P(X(a), 0, Yy(a))); for (const [v, f] of [[0, 1], [24, 0]]) { const q = [P(u, v, 175), P(X(a), v, Yy(a)), P(X(b), v, Yy(b))]; k.tri('glass', ...(f ? q : q.reverse())); } } }
  return k;
}

// ---------- 9. Wainwright Building ----------
export function wainwright() {
  const k = new Kit(), B = 'redbrick', T_ = 'terracotta', S = 'sandstone', a = 19.3, b = 19.6, H = 39.2, court = [[-5.5, b], [-5.5, 1], [7, 1], [7, b]];
  const U = [[-a, -b], [a, -b], [a, b], [7, b], [7, 1], [-5.5, 1], [-5.5, b], [-a, b]];
  k.box('granite', 0, 0, 0, .7, 2 * a + .4, 2 * b + .4); k.prism(S, U, .6, 9.8, { cap: 'roofing' }); k.prism('darkglass', U.map(([u, v]) => [u * .985, v < 2 && v > 0 ? v - .3 : v * .985]), 9.8, 33.6, { cap: null }); k.prism(T_, U, 33.6, H - 1.1, { cap: 'roofing' });
  const wall = (u0, v0, u1, v1, n) => { const L = Math.hypot(u1 - u0, v1 - v0), deg = Math.atan2(v1 - v0, u1 - u0) * 180 / Math.PI, d = deg - 90, q = d * Math.PI / 180, o = (u, v, e) => [u + Math.cos(q) * e, v + Math.sin(q) * e];
    // base: shop windows below, square openings above
    k.along(u0, v0, u1, v1, n / 2, (u, v) => { k.window(u, v, .9, L / n * 2 - 1.3, 3.9, d, { frame: 'darkmetal', mull: 3, bars: 2, t: .14 }); k.window(u, v, 5.9, L / n * 2 - 1.7, 2.6, d, { frame: S, mull: 3, t: .1 }); }); const m = [(u0 + u1) / 2, (v0 + v1) / 2]; k.box(S, ...o(...m, .1), 5.1, 5.6, L + .3, .4, { deg }); k.box(S, ...o(...m, .15), 9.2, 9.9, L + .5, .7, { deg });
    // shaft: brick piers 8 ft apart running unbroken over recessed terracotta spandrels
    for (let i = 0; i <= n; i++) { const t = i / n, c = i === 0 || i === n, w = c ? 2.1 : .78, s = c ? (i ? -1 : 1) * .95 : 0; k.box(B, ...o(u0 + (u1 - u0) * t + (u1 - u0) / L * s, v0 + (v1 - v0) * t + (v1 - v0) / L * s, -.2), 9.8, 32.6, w, 1.1, { deg }); k.box(T_, ...o(u0 + (u1 - u0) * t + (u1 - u0) / L * s, v0 + (v1 - v0) * t + (v1 - v0) / L * s, -.12), 32, 33.8, w + .15, 1.2, { deg }); }
    for (let f = 0; f < 7; f++) k.box(T_, ...o(...m, -.35), 9.8 + f * 3.4, 11 + f * 3.4, L, .5, { deg }); k.along(u0, v0, u1, v1, n, (u, v) => { for (let f = 0; f < 7; f++) k.box('darkmetal', ...o(u, v, -.32), 12.4 + f * 3.4, 12.5 + f * 3.4, L / n - .7, .12, { deg }); });
    // attic frieze with bull's-eye windows, then the slab cornice
    k.along(u0, v0, u1, v1, n, (u, v) => { k.window(u, v, 34.8, 1, 1, d, { round: true, frame: T_, t: .38, depth: .22 }); }); k.box(T_, ...o(...m, .12), 33.6, 34.1, L + .4, .5, { deg }); k.box(T_, ...o(...m, .3), 37.4, 38, L + .8, .9, { deg }); };
  wall(-a, -b, a, -b, 16); wall(a, -b, a, b, 16); wall(a, b, 7, b, 6); wall(-5.5, b, -a, b, 6); wall(-a, b, -a, -b, 16); k.along(7, b, 7, 1, 6, (u, v) => { for (let f = 0; f < 7; f++) k.window(u, v, 11.4 + f * 3.4, 1.3, 1.9, 180, { frame: B }); }); k.along(-5.5, 1, -5.5, b, 6, (u, v) => { for (let f = 0; f < 7; f++) k.window(u, v, 11.4 + f * 3.4, 1.3, 1.9, 0, { frame: B }); });
  const e = 1.25, C = [[-a - e, -b - e], [a + e, -b - e], [a + e, b + e], [7 - .4, b + e], [6.6, .6], [-5.1, .6], [-5.1, b + e], [-a - e, b + e]]; k.prism(T_, C, H - 1.1, H, { cap: 'roofing', bottom: true }); return k;
}

// ---------- 10. City Museum ----------
export function cityMuseum() {
  const k = new Kit(), a = 30.4, b = 47.3, H = 39.2, W = 'buffbrick';
  k.prism(W, k.rect(0, 0, 2 * a, 2 * b), 0, H, { cap: 'roofing' }); k.box('limestone', 0, 0, 0, 5.4, 2 * a + .5, 2 * b + .5); k.box('limestone', 0, 0, H - 1.6, H + .3, 2 * a + 1, 2 * b + 1, { cap: 'roofing' });
  const face = (u0, v0, u1, v1, n) => { k.along(u0, v0, u1, v1, n, (u, v, d) => { k.window(u, v, .8, 4.2, 4, d, { mull: 4, bars: 3, frame: 'darkmetal', t: .15 }); for (let f = 0; f < 9; f++) k.window(u, v, 6.6 + f * 3.45, 4.3, 2.3, d, { mull: 4, bars: 3, frame: 'darkmetal', t: .1, glass: f % 3 ? 'darkglass' : 'glass' }); }); for (let i = 0; i <= n; i++) k.box(W, u0 + (u1 - u0) * i / n, v0 + (v1 - v0) * i / n, 5.2, H - 1.4, 1.2, 1.2); };
  face(-a, -b, a, -b, 10); face(a, -b, a, b, 15); face(a, b, -a, b, 10); face(-a, b, -a, -b, 15);
  k.box(W, -17, -2, H, 45.4, 15, 24, { cap: 'roofing' }); k.lathe('steel', -17, 1, [[5.4, 45.4], [5.4, 47], [3.2, 50.4], [0, 51]], 24); k.tube('steel', Array.from({ length: 40 }, (_, i) => [-17 + 8.6 * Math.cos(i / 6.5), 1 + 8.6 * Math.sin(i / 6.5), 47.5 - i * .2]), .5, 8); k.railing('darkmetal', [[-a, -b], [a, -b], [a, b], [-a, b], [-a, -b]], H + .3, 1.6, 3);
  const { bus, monster } = CITY_MUSEUM;
  // School bus hanging off the south-west corner (2022 aerial): nose out over the street.
  { const o = new Kit(), Y = 'yellow', y = 1.2; o.box(Y, -1, 0, y, y + 2.3, 9.4, 2.5); o.box(Y, -1, 0, y + 2.3, y + 2.55, 9.2, 2.2); o.box('white', -1, 0, y + 2.55, y + 2.62, 9, 2); o.box(Y, 4.4, 0, y, y + 1.25, 1.7, 2.1); o.box('black', 5.3, 0, y + .15, y + 1, .12, 1.6); o.box('darkglass', 3.75, 0, y + 1.2, y + 2.1, .08, 2.1);
    for (const s of [-1, 1]) { for (let i = 0; i < 8; i++) o.box('darkglass', -5.1 + i * 1.08, s * 1.26, y + 1.15, y + 1.95, .85, .06); for (const q of [.35, .75]) o.box('black', -1, s * 1.27, y + q, y + q + .08, 9.4, .05); for (const w of [-4.2, 3.6]) { const g = new T.CylinderGeometry(.5, .5, .35, 14); g.rotateX(Math.PI / 2); g.translate(w, y, -s * 1.05); o.geo('black', g); } o.sphere('white', 5.3, s * .8, y + .75, .16, { seg: 8, rows: 6 }); o.box('red', 3.6, s * .7, y + 2.4, y + 2.6, .2, .2); o.box('steel', -2.8, s * .8, .3, y, 8, .3); }
    k.place(o, bus.u, bus.v, H, 222, -4); }
  // Ferris wheel.
  { const [u, v] = CITY_MUSEUM.wheel, R = 5.2, y = H + 6.6, n = 12; for (const s of [-.9, .9]) { k.tube('steel', Array.from({ length: 24 }, (_, i) => [u + R * Math.cos(i / 12 * Math.PI), v + s, y + R * Math.sin(i / 12 * Math.PI)]), .09, 6, true); k.tube('red', Array.from({ length: 18 }, (_, i) => [u + R * .55 * Math.cos(i / 9 * Math.PI), v + s, y + R * .55 * Math.sin(i / 9 * Math.PI)]), .06, 5, true); for (let i = 0; i < n; i++) { const t = i / n * 2 * Math.PI; k.bar('steel', [u, v + s, y], [u + R * Math.cos(t), v + s, y + R * Math.sin(t)], .06, 4); } for (const d of [-3.4, 3.4]) k.bar('blue', [u, v + s * 1.5, y], [u + d, v + s * 1.8, H], .16, 6); } for (let i = 0; i < n; i++) { const t = i / n * 2 * Math.PI, cu = u + R * Math.cos(t), cy = y + R * Math.sin(t); k.bar('steel', [cu, v - .9, cy], [cu, v + .9, cy], .06, 4); k.box(['red', 'blue', 'yellow', 'green'][i % 4], cu, v, cy - 1.2, cy - .8, .9, 1.5); k.box(['red', 'blue', 'yellow', 'green'][i % 4], cu - .4, v, cy - .8, cy - .2, .1, 1.5); } }
  // Dome with the praying mantis.
  { const [u, v] = CITY_MUSEUM.dome, r = 6.2; for (let i = 0; i < 16; i++) { const t = i / 16 * 2 * Math.PI; k.tube('rust', Array.from({ length: 9 }, (_, j) => { const q = j / 8 * Math.PI / 2; return [u + r * Math.cos(q) * Math.cos(t), v + r * Math.cos(q) * Math.sin(t), H + .5 + r * 1.05 * Math.sin(q)]; }), .1, 5); } for (const q of [.25, .5, .8, 1.1]) k.tube('rust', Array.from({ length: 20 }, (_, i) => [u + r * Math.cos(q) * Math.cos(i / 10 * Math.PI), v + r * Math.cos(q) * Math.sin(i / 10 * Math.PI), H + .5 + r * 1.05 * Math.sin(q)]), .07, 5, true); const y = H + 7.6, G = 'green'; k.tube(G, [[u - 3.6, v, y + .8], [u - 1.8, v, y + .9], [u, v, y + 1.4], [u + 1.1, v, y + 2.8], [u + 1.7, v, y + 4]], .42, 8); k.sphere(G, u + 2, v, y + 4.4, .5, { scale: [1.2, .8, 1.1] }); for (const s of [-1, 1]) { k.sphere('black', u + 2.2, v + s * .42, y + 4.6, .2, { seg: 8, rows: 6 }); k.bar(G, [u + 2.2, v + s * .2, y + 4.8], [u + 3.2, v + s * 1, y + 6], .04, 4); k.tube(G, [[u + 1.4, v + s * .3, y + 3.2], [u + 2.6, v + s * .8, y + 2.6], [u + 3, v + s * .7, y + 4], [u + 3.7, v + s * .5, y + 3]], .13, 5); for (const [p, q] of [[-.4, 1.8], [-1.6, -2.6]]) k.tube(G, [[u + p, v + s * .3, y + 1.2], [u + (p + q) / 2, v + s * 1.6, y + 2.2], [u + q, v + s * 2.4, y - .9]], .09, 5); } }
  // MonstroCity: two jets, a turret, a cupola and coil tunnels on stilts beside the building.
  { const { u, v } = monster, S = 'rust'; const at = (x, y) => [u + x, v + y]; for (const [x, y, h] of [[-9, -14, 14], [-9, -4, 18], [-9, 8, 16], [4, -16, 12], [4, -5, 17], [4, 7, 20], [4, 17, 11], [-9, 18, 12]]) { for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.bar(S, [...at(x + p, y + q), 0], [...at(x + p * .7, y + q * .7), h], .12, 5); for (let z = 2; z < h; z += 2.4) { k.bar(S, [...at(x - 1, y - 1), z], [...at(x + 1, y - 1), z + 2], .06, 4); k.bar(S, [...at(x + 1, y + 1), z], [...at(x - 1, y + 1), z + 2], .06, 4); } k.box('wood', ...at(x, y), h, h + .25, 3.2, 3.2); k.railing('darkmetal', [at(x - 1.6, y - 1.6), at(x + 1.6, y - 1.6), at(x + 1.6, y + 1.6), at(x - 1.6, y + 1.6), at(x - 1.6, y - 1.6)], h + .25, 1.1, 1.6); }
    const coil = (A, B, n = 26) => { const pts = []; for (let i = 0; i <= n * 8; i++) { const t = i / (n * 8), q = i / 8 * 2 * Math.PI, sag = -2.6 * Math.sin(Math.PI * t); pts.push([A[0] + (B[0] - A[0]) * t + Math.cos(q) * .62 * (Math.abs(B[1] - A[1]) > Math.abs(B[0] - A[0]) ? 1 : .2), A[1] + (B[1] - A[1]) * t + Math.cos(q) * .62 * (Math.abs(B[1] - A[1]) > Math.abs(B[0] - A[0]) ? .2 : 1), A[2] + (B[2] - A[2]) * t + sag + Math.sin(q) * .62]); } const c = new T.CatmullRomCurve3(pts.map(p => P(...p))); k.geo('steel', new T.TubeGeometry(c, n * 9, .045, 4)); };
    coil([...at(-9, -14), 14.8], [...at(-9, -4), 18.6]); coil([...at(-9, -4), 18.8], [...at(4, 7), 20.6]); coil([...at(4, 7), 20.8], [...at(4, -5), 17.6]); coil([...at(4, -5), 17.8], [...at(4, -16), 12.6]); coil([...at(-9, 8), 16.6], [...at(4, 17), 11.8]); coil([...at(-9, 18), 12.6], [...at(-9, 8), 16.8]);
    const jet = (x, y, z, deg) => { const o = new Kit(), q = new Kit(); q.lathe('white', 0, 0, [[.05, -6], [.45, -5.2], [.85, -3.5], [.95, 0], [.9, 2.5], [.6, 5], [.25, 6.4]], 16); const M = new T.Matrix4().makeRotationZ(-Math.PI / 2), g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(q.b.white.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(q.b.white.n, 3)); g.applyMatrix4(M); o.geo('white', g); for (const e of [-1, 1]) { o.prism('white', [[1.4, e * .7], [-1.2, e * .7], [-2.4, e * 5.6], [-1.4, e * 5.6]], -.45, -.25, { bottom: true }); o.prism('white', [[-4.6, e * .3], [-5.7, e * .3], [-6.2, e * 2], [-5.6, e * 2]], .9, 1.05, { bottom: true }); } o.box('white', -5.4, 0, .3, 2.4, 1.1, .16); o.box('red', 0, 0, .05, .2, 8, 1.96); for (let i = 0; i < 4; i++) for (const e of [-1, 1]) o.box('black', 1.2 - i * .9, e * .9, .3, .62, .4, .1); k.place(o, ...at(x, y), z, deg, 7); };
    jet(-3, -10, 19, 65); jet(-2, 13, 23, -50); { const [x, y] = [10 - u, -50.5 - v]; jet(x, y, H - 1.6, -90); } /* the third pokes out of the south wall */ k.lathe('limestone', ...at(-15, 0), [[2.8, 0], [2.8, 9], [3.2, 9.2], [3.2, 10.6]], 20); for (let i = 0; i < 10; i++) { const t = i / 10 * 2 * Math.PI; k.box('limestone', ...at(-15 + 3 * Math.cos(t), 3 * Math.sin(t)), 10.6, 11.6, .9, .9, { deg: i * 36 }); } for (let i = 0; i < 4; i++) k.window(...at(-15 + 2.8 * Math.cos(i * 1.57), 2.8 * Math.sin(i * 1.57)), 4, .7, 2, i * 90, { arch: true, glass: 'black' }); k.lathe('copper', ...at(4, 7), [[2.1, 24], [2, 25.4], [1.3, 26.6], [0, 27.4]], 16); for (let i = 0; i < 6; i++) k.bar('white', [...at(4 + 1.9 * Math.cos(i * 1.047), 7 + 1.9 * Math.sin(i * 1.047)), 20.2], [...at(4 + 1.9 * Math.cos(i * 1.047), 7 + 1.9 * Math.sin(i * 1.047)), 24], .12, 6); k.tube('steel', [[...at(4, 17), 11.4], [...at(8, 20), 8], [...at(4, 24), 5], [...at(-2, 22), 2], [...at(-4, 25), .5]], .55, 8); }
  return k;
}
export const CITY_MUSEUM = { bus: { u: -31.2, v: -46.6 }, wheel: [-2, -19], dome: [-3, -33], monster: { u: -43, v: -19 } };   // positions read from the 2017 lidar and 2022 aerial
