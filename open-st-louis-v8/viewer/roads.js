// Streets: asphalt, painted lines, curbs, raised sidewalks, crosswalks, lamps, and roads on bridges and banks.
// Centre lines, lanes and widths come from OpenStreetMap; heights of raised roads from lidar (data/derived/roads).
// Lines, crosswalks, curbs, piers and lamps are placed by rule, not surveyed.
import * as T from 'three';
import { onDeckOf, onGround, liftAt, terrain } from './terrain.js';

const WIDTH = { motorway: 12, trunk: 12, primary: 13, secondary: 11, tertiary: 10, residential: 8, unclassified: 7, living_street: 6, service: 4.5, motorway_link: 6.5, trunk_link: 6.5, primary_link: 6, secondary_link: 6, tertiary_link: 6,
  pedestrian: 6, footway: 1.9, path: 1.8, cycleway: 2.4, steps: 2.2, track: 3.2, busway: 4, rail: 5 };
const FOOT = new Set(['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'track']), WALKS = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street']), MAIN = new Set(['primary', 'secondary', 'tertiary', 'trunk']), FAST = new Set(['motorway', 'trunk', 'motorway_link', 'trunk_link']);
const UP = [0, 1, 0], white = new T.Color(1, 1, 1), hyp = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]), P = (p, y) => [p[0], y + (p[2] || 0), -p[1]];
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (a[2] || 0) + ((b[2] || 0) - (a[2] || 0)) * t, a[3] === undefined ? undefined : a[3] + (b[3] - a[3]) * t];
const len = p => { let s = 0; for (let i = 1; i < p.length; i++) s += hyp(p[i - 1], p[i]); return s; };

function normals(p) {
  return p.map((b, i) => { const a = p[Math.max(0, i - 1)], c = p[Math.min(p.length - 1, i + 1)], u = (q, r) => { const l = hyp(q, r) || 1; return [-(r[1] - q[1]) / l, (r[0] - q[0]) / l]; }; let n1 = i ? u(a, b) : u(b, c), n2 = i < p.length - 1 ? u(b, c) : n1; let x = n1[0] + n2[0], y = n1[1] + n2[1]; const l = Math.hypot(x, y) || 1; x /= l; y /= l; const k = Math.min(2, 1 / Math.max(.3, x * n1[0] + y * n1[1])); return [x * k, y * k]; });
}
// Part of a line between two distances along it.
function cut(p, s0, s1) { const o = []; let s = 0; for (let i = 1; i < p.length; i++) { const l = hyp(p[i - 1], p[i]); if (l < 1e-6) continue; const a = Math.max(s0, s), b = Math.min(s1, s + l); if (b > a + 1e-6) { if (!o.length) o.push(lerp(p[i - 1], p[i], (a - s) / l)); o.push(lerp(p[i - 1], p[i], (b - s) / l)); } s += l; } return o; }

// Short pieces, so streets can follow the ground.
function fine(p, step = 6) { const o = [p[0]]; for (let i = 1; i < p.length; i++) { const n = Math.ceil(hyp(p[i - 1], p[i]) / step); for (let k = 1; k <= n; k++) o.push(k === n ? p[i] : lerp(p[i - 1], p[i], k / n)); } return o; }
class Paver {
  constructor(M) { this.M = M; }
  // Flat strip between two sideways offsets (left is positive). y0/y1: heights of its two edges.
  strip(mat, p, o0, o1, y0, y1 = y0, scale = 4, col = white, hint = UP, ground1 = false) {
    if (p.length < 2) return; p = fine(p); const N = normals(p); let s = 0;
    for (let i = 1; i < p.length; i++) { const l = hyp(p[i - 1], p[i]); if (l < .02) continue; const at = (k, o, y, g) => { const q = [p[k][0] + N[k][0] * o, p[k][1] + N[k][1] * o, g ? 0 : p[k][2] || 0]; return P(q, y); };
      const a = at(i - 1, o0, y0), b = at(i, o0, y0), c = at(i, o1, y1, ground1), d = at(i - 1, o1, y1, ground1), v0 = s / scale, v1 = (s + l) / scale, u0 = o0 / scale, u1 = (Math.abs(o1 - o0) < .02 ? o0 + Math.abs(y1 - y0) : o1) / scale; this.M.quad(mat, a, b, c, d, [u0, v0], [u0, v1], [u1, v1], [u1, v0], col, -1, 0, hint === UP ? UP : [N[i][0] * hint, .2, -N[i][1] * hint]); s += l; }
  }
  dashes(p, o, y, on = 3, gap = 9, w = .12, mat = 'line_white') { const L = len(p); for (let s = 1; s + on < L; s += on + gap) this.strip(mat, cut(p, s, s + on), o - w / 2, o + w / 2, y); }
  box(mat, c, dir, a, b, y0, y1) { const [x, y] = c, ux = Math.cos(dir), uy = Math.sin(dir), q = [[-a, -b], [a, -b], [a, b], [-a, b]].map(([s, t]) => [x + ux * s - uy * t, y + uy * s + ux * t]), z = [0, 0]; q.forEach((e, i) => { const f = q[(i + 1) % 4]; this.M.quad(mat, P(e, y0), P(f, y0), P(f, y1), P(e, y1), [0, y0 / 4], [hyp(e, f) / 4, y0 / 4], [hyp(e, f) / 4, y1 / 4], [0, y1 / 4], white, -1, 0, [(e[0] + f[0]) / 2 - x, 0, -((e[1] + f[1]) / 2 - y)]); }); this.M.quad(mat, P(q[0], y1), P(q[1], y1), P(q[2], y1), P(q[3], y1), z, z, z, z, white, -1, 0, UP); }
}
const lanesOf = (t, w) => { const n = parseInt(t.lanes); return n > 0 ? n : w >= 12.5 ? 4 : w > 5.5 ? 2 : 1; };

const seedOf = (x, y) => Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
export function buildRoads(M, roads, up, downtown) {
  const V = new Paver(M), streets = [], lanes = [], parked = [], raised = new Set(up?.ids || []), Y = .06;
  const key = p => Math.round(p[0] * 5) + '_' + Math.round(p[1] * 5), node = new Map(), info = [];
  for (const r of roads) {
    const t = r.tags, k = t.highway; if (!(k in WIDTH) || raised.has(r.id) || t.name === 'Eads Bridge') continue;
    const n = parseInt(t.lanes), w = parseFloat(t.width) || (n > 0 && WIDTH[k] > 5 ? Math.max(n * 3.35, 5.5) : WIDTH[k]);
    if (t.name && !FOOT.has(k)) streets.push({ name: t.name, pts: r.pts });
    if (FOOT.has(k)) { const wd = k === 'pedestrian' ? 4 : w; V.strip('sidewalk', r.pts, -wd / 2, wd / 2, .045, .045, 3); continue; }
    const f = { t, k, w, pts: r.pts, one: t.oneway === 'yes' || t.oneway === '1' || k === 'motorway' }; info.push(f);
    if (k !== 'service') r.pts.forEach((p, i) => { const q = key(p), o = node.get(q) || { deg: 0, w: 0, main: false, p }; o.deg += i && i < r.pts.length - 1 ? 2 : 1; o.w = Math.max(o.w, w); o.main ||= MAIN.has(k); node.set(q, o); });
  }
  for (const f of info) {
    const { t, k, w, one } = f, h = w / 2; if (k !== 'service') { f.park = (WALKS.has(k) && !one && w >= 7.5 && w < 14) || /primary|secondary|tertiary/.test(k) && downtown; const back = t.oneway === '-1'; lanes.push({ k, w, one: one || back, lanes: lanesOf(t, w), pts: back ? [...f.pts].reverse() : f.pts, park: f.park }); } { const m = Math.max(1, Math.round(w / 4)); for (let i = 0; i < m; i++) V.strip('road', f.pts, -h + w * i / m, -h + w * (i + 1) / m, Y); } if (k === 'service') continue;
    let run = [f.pts[0]]; const pieces = []; f.pts.slice(1).forEach((p, i) => { run.push(p); if (node.get(key(p)).deg > 2 || i === f.pts.length - 2) { pieces.push(run); run = [p]; } });
    const sw = String(t.sidewalk || ''), walk = WALKS.has(k) && !/^(no|none|separate)$/.test(sw), n = lanesOf(t, w);
    for (const p of pieces) {
      const L = len(p), A = node.get(key(p[0])), B = node.get(key(p[p.length - 1])), ra = A.deg > 2 ? A.w / 2 + .6 : 0, rb = B.deg > 2 ? B.w / 2 + .6 : 0; if (L < ra + rb + 3) continue;
      const q = cut(p, ra, L - rb), Lq = len(q), zebra = (o, m) => o.deg > 2 && walk && (m || downtown) && Lq > 16, za = zebra(A, A.main && B), zb = zebra(B, B.main), paint = cut(q, za ? 5 : 1, Lq - (zb ? 5 : 1)), yl = Y + .012;
      if (!one && (MAIN.has(k) || downtown && w > 8)) for (const o of [-.16, .06]) V.strip('line_yellow', paint, o, o + .1, yl);
      if (n > 1) for (let i = 1; i < n; i++) { const o = -h + w * i / n; if (!one && Math.abs(o) < 1) continue; if (MAIN.has(k) || FAST.has(k) || downtown) V.dashes(paint, o, yl); }
      if (FAST.has(k)) for (const o of [-h + .35, h - .35]) V.strip('line_white', p, o - .06, o + .06, yl);
      for (const [on, s0] of [[za, .5], [zb, Lq - 3.1]]) if (on) { const c = cut(q, s0, s0 + 2.6); for (let o = -h + .5; o < h - .4; o += 1.05) V.strip('line_white', c, o, o + .5, yl); const st = s0 < 1 ? cut(q, 4.1, 4.5) : cut(q, Lq - 4.5, Lq - 4.1); V.strip('line_white', st, s0 < 1 ? 0 : -h + .3, s0 < 1 ? h - .3 : 0, yl); }
      if (f.park) for (const s of [-1, 1]) for (let d = 9; d < Lq - 10; d += 6.6) { const c = cut(q, d, d + .5); if (c.length < 2) continue; const r = seedOf(c[0][0], c[0][1] + s); if (r > (k === 'residential' ? .34 : downtown ? .5 : .22)) continue; const N = normals(c)[0], o = (h - 1.12) * s; parked.push([c[0][0] + N[0] * o, c[0][1] + N[1] * o, Math.atan2(c[1][1] - c[0][1], c[1][0] - c[0][0]) + (s > 0 ? Math.PI : 0), Math.floor(r * 9973) % 12, Math.floor(r * 7919) % 5 < 2 ? 1 : 0]); }
      if (!walk) continue; const lawn = !downtown && w < 12 ? 1.5 : 0, top = .19;
      for (const s of [-1, 1]) { const e = h * s, c1 = (h + .16) * s, a = (h + .16 + lawn) * s, b = (h + .16 + lawn + (downtown ? 3 : 1.7)) * s; V.strip('curb', q, e, e + .001 * s, Y, top, 4, white, -s); V.strip('curb', q, e, c1, top); if (lawn) V.strip('curb', q, c1, c1 + .001 * s, top, 0, 4, white, s); V.strip('sidewalk', q, a, b, top, top, 3); V.strip('curb', q, b, b + .001 * s, top, 0, 4, white, s); if (lawn) V.strip('curb', q, a, a + .001 * s, 0, top, 4, white, -s);
        const gap = downtown ? 30 : 46; for (let d = gap * (s > 0 ? .5 : 1); d < Lq - 4; d += gap) { const c = cut(q, d, d + .5); if (c.length < 2) continue; const N = normals(c)[0], m = [c[0][0] + N[0] * (h + .75) * s, c[0][1] + N[1] * (h + .75) * s], dir = Math.atan2(-N[1] * s, -N[0] * s), H = downtown ? 5.2 : 8; V.box('pole', m, dir, .07, .07, 0, H); { const r = downtown ? 7 : 10, ox = m[0] + Math.cos(dir) * (downtown ? .3 : 1.9), oy = m[1] + Math.sin(dir) * (downtown ? .3 : 1.9), q = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([a, b]) => P([ox + a, oy + b], .22)); M.quad('pool', ...q, [0, 0], [1, 0], [1, 1], [0, 1], white, -1, 0, UP); } if (downtown) { V.box('lamp', m, dir, .2, .2, H, H + .55); V.box('pole', m, dir, .28, .28, H + .55, H + .65); V.box('pole', m, dir, .16, .16, 0, .7); } else { V.box('pole', [m[0] + Math.cos(dir) * .9, m[1] + Math.sin(dir) * .9], dir, .95, .05, H - .1, H); V.box('lamp', [m[0] + Math.cos(dir) * 1.9, m[1] + Math.sin(dir) * 1.9], dir, .34, .13, H - .14, H); } } }
    }
  }
  for (const o of node.values()) if (o.deg > 2 && o.w > 5) { const r = o.w / 2 + 1.1, z = [0, 0]; for (let i = 0; i < 14; i++) { const a = i / 14 * 6.2832, b = (i + 1) / 14 * 6.2832, q = t => [o.p[0] + r * Math.cos(t), o.p[1] + r * Math.sin(t)], u = p => [p[0] / 4, p[1] / 4]; M.tri('road', P(o.p, Y + .004), P(q(a), Y + .004), P(q(b), Y + .004), u(o.p), u(q(a)), u(q(b)), white, -1, 0, UP); } }

  // ---------- raised roads ----------
  for (const r of up?.roads || []) {
    if (r.pts[0][3] === undefined) r.pts.forEach(q => { q[3] = liftAt(q[0], q[1]) + (terrain.d?.datum_m || 0); }); M.liftOf = onDeckOf(r.pts);
    const p = r.pts, k = r.kind, foot = FOOT.has(k), rail = k === 'rail', w = r.width, h = w / 2, t = r.tags || {}, mx = Math.max(...p.map(q => q[2])); if (t.name) streets.push({ name: t.name, pts: p }); if (!foot && !rail) lanes.push({ k, w, one: t.oneway === 'yes' || k === 'motorway' || /_link/.test(k) && t.oneway !== 'no', lanes: lanesOf(t, w), pts: p.map(q => q.slice()) });
    V.strip(foot ? 'sidewalk' : rail ? 'deck' : 'road', p, -h, h, Y); const one = t.oneway === 'yes' || k === 'motorway', n = lanesOf(t, w), yl = Y + .012;
    if (!foot && !rail) { if (!one && w > 6) for (const o of [-.16, .06]) V.strip('line_yellow', p, o, o + .1, yl); for (let i = 1; i < n; i++) { const o = -h + w * i / n; if (one || Math.abs(o) > 1) V.dashes(p, o, yl); } for (const o of [-h + .35, h - .35]) V.strip('line_white', p, o - .06, o + .06, yl); }
    if (rail) for (const o of [-.8, .64]) { V.strip('pole', p, o, o + .08, Y + .2); V.strip('pole', p, o, o + .001, Y, Y + .2, 4, white, -1); V.strip('pole', p, o + .08, o + .081, Y, Y + .2, 4, white, 1); }
    if (r.bridge || rail) { const d = foot ? .5 : 1.5, H = foot ? 1.1 : .95;
      for (const s of [-1, 1]) { const e = h * s, o = (h + .35) * s; V.strip('deck', p, o, o + .001 * s, -d, H, 4, white, s); V.strip('deck', p, e, e + .001 * s, Y, H, 4, white, -s); V.strip('deck', p, e, o, H); }
      const N = normals(p); let s = 0; for (let i = 1; i < p.length; i++) { const l = hyp(p[i - 1], p[i]), q = (j, o) => P([p[j][0] + N[j][0] * o, p[j][1] + N[j][1] * o, p[j][2]], -d); M.quad('deck', q(i - 1, -h - .35), q(i, -h - .35), q(i, h + .35), q(i - 1, h + .35), [0, s / 4], [0, (s + l) / 4], [w / 4, (s + l) / 4], [w / 4, s / 4], white, -1, 0, [0, -1, 0]); s += l; }
      const L = len(p), gap = r.long ? 90 : foot ? 18 : 26; for (let g = gap / 2; g < L; g += gap) { const c = cut(p, g, g + .4); if (c.length < 2 || c[0][2] < 3) continue; const dir = Math.atan2(c[1][1] - c[0][1], c[1][0] - c[0][0]), top = c[0][2] - d, nx = -Math.sin(dir), ny = Math.cos(dir); V.box('deck', c[0], dir, .7, h * .92, Math.max(0, top - 1.2), top); for (const o of w > 9 ? [-.62, 0, .62] : foot || w < 7 ? [0] : [-.5, .5]) V.box('deck', [c[0][0] + nx * h * o, c[0][1] + ny * h * o], dir, foot ? .3 : .6, foot ? .3 : .6, 0, top - 1); } }
    else if (mx > .3) for (const s of [-1, 1]) { const N = normals(p); for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], q = (z, m, o, y) => [z[0] + m[0] * o * s, y, -(z[1] + m[1] * o * s)], g = z => h + .6 + (z[2] || 0) * 1.1, u = v => [v[0] / 2.6, v[2] / 2.6], A = q(a, N[i - 1], h, a[2] + Y), B = q(b, N[i], h, b[2] + Y), C = q(b, N[i], g(b), 0), D = q(a, N[i - 1], g(a), 0); M.quad('verge', A, B, C, D, u(A), u(B), u(C), u(D), white, -1, 0, UP); } }
  }
  M.liftOf = onGround;
  return { streets, lanes, parked };
}
