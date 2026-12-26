// Traffic, parked cars and a car you can drive. Lanes and one-way streets come from OpenStreetMap; the cars, their number,
// the traffic lights' timing and who turns where are all made up.
import * as T from 'three';
import { carKit } from './landmarks/loop.js';
import { liftAt, terrain, onDeckOf } from './terrain.js';

const PAINT = ['#e9e9e6', '#e9e9e6', '#c4c7ca', '#8d9296', '#23262a', '#17181b', '#23262a', '#7c1b24', '#1f3f73', '#4a5157', '#b9b2a2', '#345246'], SPEED = { motorway: 27, trunk: 22, motorway_link: 16, trunk_link: 16, primary: 14.5, secondary: 13, tertiary: 11.5 }, FAST = /motorway|trunk/;
const TINT = { paint: [1, 1, 1], carwindow: [.02, .025, .03], tyre: [.018, .018, .02], aluminium: [.5, .52, .54], white: [.75, .75, .72], headlamp: [.8, .82, .85], taillamp: [.32, .02, .02] };
// One mesh per body shape: paint takes the car's colour, lamps are kept apart so they can glow.
function geometries(kind) {
  const k = carKit(kind), body = { p: [], n: [], c: [] }, lamp = { p: [], n: [], c: [] };
  for (const [m, B] of Object.entries(k.b)) { const isLamp = /lamp$/.test(m), D = isLamp ? lamp : body, own = kind > 1 && /^paint_/.test(m) && new T.Color('#' + m.slice(6)), t = own ? [own.r, own.g, own.b] : m === 'headlamp' ? [1, .93, .8] : m === 'taillamp' ? [1, .03, .02] : TINT[/^paint_/.test(m) ? 'paint' : m] || [.3, .3, .3]; for (const v of B.p) D.p.push(v); for (const v of B.n) D.n.push(v); for (let i = 0; i < B.p.length / 3; i++) D.c.push(...t); }
  return [body, lamp].map(D => { const g = new T.BufferGeometry(); for (const [a, v] of [['position', D.p], ['normal', D.n], ['color', D.c]]) g.setAttribute(a, new T.Float32BufferAttribute(v, 3)); return g; });
}
const key = p => Math.round(p[0] * 2) + '_' + Math.round(p[1] * 2), hyp = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]), rnd = Math.random;
const body = new T.MeshStandardMaterial({ vertexColors: true, roughness: .32, metalness: .25 }), lamps = new T.MeshBasicMaterial({ vertexColors: true }), glow = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d'), q = g.createRadialGradient(32, 40, 0, 32, 40, 32); g.setTransform(1, 0, 0, 1.6, 0, 0); q.addColorStop(0, 'rgba(255,236,200,.75)'); q.addColorStop(.45, 'rgba(255,226,180,.3)'); q.addColorStop(1, 'rgba(255,220,170,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 80); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return new T.MeshBasicMaterial({ map: t, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -30 }); })();
const spill = new T.PlaneGeometry(5, 13).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2).translate(8.4, .1, 0);
let shapes; const shape = k => (shapes ||= [0, 1, 2, 3].map(geometries))[k];

export function trafficLight(mode, env) { lamps.color.setScalar([.7, 3, 7][mode]); glow.opacity = [0, .35, .6][mode]; body.envMap = env; body.envMapIntensity = [1, .8, .5][mode]; }
// Cars standing at the curb, one batch per cell.
export function parkedCars(list) {
  const out = []; for (const kind of [0, 1]) { const L = list.filter(q => q[4] === kind); if (!L.length) continue; const m = new T.InstancedMesh(shape(kind)[0], body, L.length), o = new T.Object3D(), c = new T.Color(); L.forEach(([x, y, a, col], i) => { o.position.set(x, .07, -y); o.rotation.set(0, a, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.set(PAINT[col % PAINT.length])); }); m.userData = { lift: L.map(([x, y]) => liftAt(x, y)), parked: L }; m.castShadow = m.receiveShadow = true; m.name = 'parked'; m.computeBoundingSphere(); out.push(m); } return out;
}

// White lines between the stalls of a car park.
const lineMat = new T.MeshStandardMaterial({ color: 0xe8e8e2, roughness: .9, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -20 });
export function stallLines(list) { const n = list.length, m = new T.InstancedMesh(new T.PlaneGeometry(4.9, .11).rotateX(-Math.PI / 2), lineMat, n * 2), o = new T.Object3D(), up = []; list.forEach(([x, y, h], i) => { const a = h * Math.PI / 180; for (const s of [0, 1]) { const d = (s ? 1 : -1) * 1.375; o.position.set(x - Math.sin(a) * d, .06, -(y + Math.cos(a) * d)); o.rotation.set(0, a, 0); o.updateMatrix(); m.setMatrixAt(i * 2 + s, o.matrix); up.push(liftAt(x, y)); } }); m.userData.lift = up; m.receiveShadow = true; m.name = 'stall-lines'; m.computeBoundingSphere(); return m; }
export class Traffic {
  constructor(scene, most) {
    this.cells = new Map(); this.edges = []; this.nodes = new Map(); this.cars = []; this.most = most; this.on = true; this.group = new T.Group(); scene.add(this.group); this.dirty = false; this.player = null;
    this.mesh = [0, 1, 2, 3].map(k => [shape(k)[0], shape(k)[1], spill].map((g, i) => { const m = new T.InstancedMesh(g, [body, lamps, glow][i], most + 1); m.frustumCulled = false; m.castShadow = !i; m.receiveShadow = !i; m.count = 0; if (!i) m.setColorAt(0, new T.Color()); this.group.add(m); return m; }));
  }
  add(id, lanes) { this.cells.set(id, lanes || []); this.dirty = true; } drop(id) { if (this.cells.delete(id)) this.dirty = true; }
  // Join the streets of all loaded cells into one network, cut at every junction.
  rebuild() {
    this.dirty = false; const count = new Map(), all = [...this.cells.values()].flat(); for (const r of all) r.pts.forEach((p, i) => { const k = key(p); count.set(k, (count.get(k) || 0) + (i && i < r.pts.length - 1 ? 2 : 1)); });
    this.nodes = new Map(); this.edges = []; const old = new Map(this.cars.map(c => [c, c.pos])); const node = k => this.nodes.get(k) || this.nodes.set(k, { out: [], main: 0 }).get(k);
    for (const r of all) { let run = [r.pts[0]]; const up = r.pts[0].length > 2 && terrain.d ? onDeckOf(r.pts) : null; r.pts.slice(1).forEach((p, i) => { run.push(p); if (count.get(key(p)) > 2 || i === r.pts.length - 2) { const pts = run, cum = [0]; for (let j = 1; j < pts.length; j++) cum.push(cum[j - 1] + hyp(pts[j - 1], pts[j])); const len = cum[cum.length - 1]; run = [p]; if (len < 1) return;
      const e = { r, pts, cum, len, a: key(pts[0]), b: key(pts[pts.length - 1]), cars: [[], []], v: (SPEED[r.k] || 9) * (.9 + rnd() * .2), up, main: MAINS.has(r.k) }; this.edges.push(e); const A = node(e.a), B = node(e.b); A.out.push([e, 0]); if (!r.one) B.out.push([e, 1]); if (e.main) { A.main++; B.main++; } B.in = (B.in || 0) + 1; A.in = (A.in || 0) + 1; } }); }
    this.long = this.edges.filter(e => e.len > 14 || e.main); this.weight = []; let w = 0; for (const e of this.long) { w += e.len * (FAST.test(e.r.k) ? 4 : e.main ? 3 : .5); this.weight.push(w); } this.sum = w;
    const near = new Map(this.edges.map(e => [e.a + '|' + e.b + '|' + e.pts.length, e])); this.cars = this.cars.filter(c => { const e = near.get(c.e.a + '|' + c.e.b + '|' + c.e.pts.length); if (!e) return false; c.e = e; e.cars[c.d].push(c); return true; }); void old;
  }
  at(e, d, s, lane, o) {   // place on an edge: position, height and heading
    const q = d ? e.len - s : s; let i = 1; while (i < e.cum.length - 1 && e.cum[i] < q) i++; const a = e.pts[i - 1], b = e.pts[i], L = e.cum[i] - e.cum[i - 1] || 1, t = Math.min(1, Math.max(0, (q - e.cum[i - 1]) / L)), ux = (b[0] - a[0]) / L * (d ? -1 : 1), uy = (b[1] - a[1]) / L * (d ? -1 : 1); o.x = a[0] + (b[0] - a[0]) * t + uy * lane; o.y = a[1] + (b[1] - a[1]) * t - ux * lane; o.a = Math.atan2(uy, ux);
    const h = (a[2] || 0) + ((b[2] || 0) - (a[2] || 0)) * t; o.z = terrain.on && terrain.d ? (e.up ? h + e.up([o.x, h, -o.y]) : liftAt(o.x, o.y)) : h; o.z += .08; return o;
  }
  lane(e, d, n) { const { w, one, lanes } = e.r; if (one) { const k = Math.max(1, lanes); return -w / 2 + w * ((n % k) + .5) / k; } const k = Math.max(1, Math.floor(lanes / 2)), half = Math.min(w / 2, k * 3.6); return half * ((n % k) + .5) / k + (e.r.park && k === 1 ? -.35 : 0); }
  spawn(fx, fy, reach) { if (!this.sum) return; let r = rnd() * this.sum, i = this.weight.findIndex(v => v > r), e = this.long[i]; if (!e) return; const m = e.pts[e.pts.length >> 1], D = Math.hypot(m[0] - fx, m[1] - fy); if (D > reach) return; const d = e.r.one ? 0 : rnd() < .5 ? 1 : 0, s = 6 + rnd() * Math.max(0, e.len - 12); if (e.cars[d].some(c => Math.abs(c.s - s) < 12)) return; const c = { e, d, s, n: rnd() * 4 | 0, v: e.v * .7, kind: FAST.test(e.r.k) ? (rnd() < .45 ? 1 : 0) : (q => q < .035 && e.main ? 2 : q < .065 ? 3 : q < .5 ? 1 : 0)(rnd()), col: rnd() * PAINT.length | 0, want: .85 + rnd() * .3, pos: { x: 0, y: 0, z: 0, a: 0 } }; this.at(e, d, s, this.lane(e, d, c.n), c.pos); c.turn = c.pos.a; e.cars[d].push(c); this.cars.push(c); }
  next(c) { const e = c.e, end = c.d ? e.a : e.b, N = this.nodes.get(end); if (!N) return null; const opts = N.out.filter(([o]) => o !== e || N.out.length === 1); if (!opts.length) return null; const p = e.pts, h = c.d ? Math.atan2(p[0][1] - p[1][1], p[0][0] - p[1][0]) : Math.atan2(p[p.length - 1][1] - p[p.length - 2][1], p[p.length - 1][0] - p[p.length - 2][0]); let best = null, W = -1; for (const [o, d] of opts) { const q = o.pts, a = d ? Math.atan2(q[q.length - 2][1] - q[q.length - 1][1], q[q.length - 2][0] - q[q.length - 1][0]) : Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0]), turn = Math.abs(Math.atan2(Math.sin(a - h), Math.cos(a - h))); if (turn > 2.6) continue; const w = (o.main ? 3 : .7) * (turn < .5 ? 3 : 1) * rnd(); if (w > W) { W = w; best = [o, d, turn]; } } return best; }
  red(e, d, time) { const N = this.nodes.get(d ? e.a : e.b); if (!N || N.main < 3 || (N.in || 0) < 3 || FAST.test(e.r.k)) return false; const p = d ? [e.pts[0], e.pts[1]] : [e.pts[e.pts.length - 1], e.pts[e.pts.length - 2]], axis = Math.abs(p[0][0] - p[1][0]) > Math.abs(p[0][1] - p[1][1]) ? 0 : 1, T0 = 34, off = (parseInt(d ? e.a : e.b) || 0) % T0, u = ((time + off) % T0 + T0) % T0; return axis ? u > 14 : u < 17 || u > 31; }
  update(dt, time, fx, fy) {
    if (this.dirty) this.rebuild(); this.group.visible = this.on; if (!this.on) return; const reach = 1500, hit = this.player; for (let i = 0; i < 6 && this.cars.length < this.most; i++) this.spawn(fx, fy, reach);
    for (const e of this.edges) for (const L of e.cars) if (L.length > 1) L.sort((a, b) => b.s - a.s);
    this.cars = this.cars.filter(c => { const e = c.e, L = e.cars[c.d]; c.pick ||= this.next(c); let room = 80; const me = L.indexOf(c); for (let i = me - 1; i >= 0; i--) if (L[i].n % 2 === c.n % 2 || e.r.lanes < 3) { room = Math.min(room, L[i].s - c.s - 6.4 - (L[i].kind > 1 ? 3.6 : 0) - (c.kind > 1 ? 3.6 : 0)); break; }
      const left = e.len - c.s; if (left < 34) { if (this.red(e, c.d, time) && left > 5) room = Math.min(room, left - 8.5); if (!c.pick) room = Math.min(room, left - 2); else { const q = c.pick[0].cars[c.pick[1]]; const last = q[q.length - 1]; if (last) room = Math.min(room, left + last.s - 6.4); } }
      if (hit) { const dx = hit.x - c.pos.x, dy = hit.y - c.pos.y, f = dx * Math.cos(c.pos.a) + dy * Math.sin(c.pos.a), s = -dx * Math.sin(c.pos.a) + dy * Math.cos(c.pos.a); if (f > 0 && f < 40 && Math.abs(s) < 2.1 && Math.abs(hit.z - c.pos.z) < 3) room = Math.min(room, f - 6.5); }
      let top = e.v * c.want; if (c.pick && left < 24) top = Math.min(top, c.pick[2] > .5 ? 5.5 + left * .22 : top); const a = room < 0 ? -9 : Math.min(2.6 * (1 - (c.v / top) ** 4), room < c.v * 2.6 ? -(c.v * c.v) / Math.max(1, 2 * room) : 9); c.v = Math.max(0, Math.min(top * 1.1, c.v + a * dt)); if (room < .5 && c.v < .6) c.v = 0; c.s += c.v * dt;
      if (c.s >= e.len) { L.splice(L.indexOf(c), 1); if (!c.pick) return false; const [o, d] = c.pick; c.s -= e.len; c.e = o; c.d = d; c.pick = null; c.s = Math.min(c.s, o.len * .9); o.cars[d].push(c); }
      const was = c.pos, p = this.at(c.e, c.d, c.s, this.lane(c.e, c.d, c.n), { x: 0, y: 0, z: 0, a: 0 }), k = Math.min(1, dt * (2.2 + c.v * .45)); if (Math.hypot(p.x - was.x, p.y - was.y) > 14) { c.pos = p; c.turn = p.a; } else { was.x += (p.x - was.x) * k; was.y += (p.y - was.y) * k; was.z += (p.z - was.z) * Math.min(1, k * 1.4); const g = Math.atan2(Math.sin(p.a - was.a), Math.cos(p.a - was.a)); was.a += g * k; }
      if (Math.hypot(was.x - fx, was.y - fy) > reach + 260) { const q = c.e.cars[c.d]; q.splice(q.indexOf(c), 1); return false; } return true; });
    this.draw();
  }
  draw() { const n = [0, 0, 0, 0], o = new T.Object3D(), c = new T.Color(), put = (kind, p, col, pitch = 0) => { const M = this.mesh[kind], i = n[kind]++; o.position.set(p.x, p.z, -p.y); o.rotation.set(0, p.a, pitch, 'YXZ'); o.updateMatrix(); for (const m of M) m.setMatrixAt(i, o.matrix); M[0].setColorAt(i, c.set(kind > 1 ? '#ffffff' : PAINT[col])); }; for (const q of this.cars) put(q.kind, q.pos, q.col); if (this.player) put(this.player.kind, this.player, this.player.col, this.player.pitch); this.mesh.forEach((M, k) => M.forEach((m, i) => { m.count = n[k]; m.instanceMatrix.needsUpdate = true; if (!i && m.instanceColor) m.instanceColor.needsUpdate = true; })); }
  // Raised road under a point, for driving over bridges.
  deck(x, y, z) { let best = null, D = 9; for (const e of this.edges) { if (!e.up) continue; for (let i = 1; i < e.pts.length; i++) { const a = e.pts[i - 1], b = e.pts[i]; if (Math.abs(a[0] - x) > 40 || Math.abs(a[1] - y) > 40) continue; const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t); if (d > e.r.w / 2 + .8) continue; const h = a[2] + (b[2] - a[2]) * t, q = terrain.on ? h + e.up([x, h, -y]) : h; if (Math.abs(q - z) < D && Math.abs(q - z) < 2.6) { D = Math.abs(q - z); best = q; } } } return best; }
  nearest(x, y, max) { let best = null, D = max; for (const c of this.cars) { const d = Math.hypot(c.pos.x - x, c.pos.y - y); if (d < D) { D = d; best = c; } } return best && { car: best, d: D }; }
  take(c) { const L = c.e.cars[c.d]; L.splice(L.indexOf(c), 1); this.cars.splice(this.cars.indexOf(c), 1); return { x: c.pos.x, y: c.pos.y, z: c.pos.z, a: c.pos.a, kind: c.kind, col: c.col }; }
}
const MAINS = new Set(['primary', 'secondary', 'tertiary', 'trunk', 'motorway', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link']);

// ---------- your car ----------
export class Driver {
  constructor({ camera, walker, traffic, floor, onLabel, onExit }) { Object.assign(this, { cam: camera, walker, traffic, floor, onLabel, onExit }); this.on = false; this.view = 0; this.labelAt = 0; addEventListener('keydown', e => { if (!this.on) return; if (e.code === 'KeyC') this.view = (this.view + 1) % 3; }); }
  start(p) { this.c = { x: p.x, y: p.y, z: p.z ?? this.floor(p.x, p.y), a: p.a || 0, kind: p.kind ?? 0, col: p.col ?? 7, pitch: 0 }; this.v = 0; this.steer = 0; this.on = true; this.ca = this.c.a; this.traffic.player = this.c; this.orbit = 0; this.tilt = 0; }
  stop() { this.on = false; const c = this.c; return c; }
  update(dt, now) {
    const c = this.c, K = this.walker.keys, S = this.walker.stick, gas = S ? -S.dy : (K.KeyW || K.ArrowUp ? 1 : 0) - (K.KeyS || K.ArrowDown ? 1 : 0), turn = S ? -S.dx : (K.KeyA || K.ArrowLeft ? 1 : 0) - (K.KeyD || K.ArrowRight ? 1 : 0), hand = K.Space;
    const top = K.ShiftLeft || K.ShiftRight ? 52 : 34, acc = gas > 0 ? (this.v < 0 ? 13 : 7.4 * (1 - Math.max(0, this.v) / top)) : gas < 0 ? (this.v > .4 ? -13 : this.v > -8 ? -4 : 0) : 0; this.v += (acc * Math.abs(gas) - this.v * .11 - Math.sign(this.v) * (hand ? 11 : gas ? 0 : .9)) * dt; if (!gas && Math.abs(this.v) < .25) this.v = 0;
    this.steer += (turn * (.62 / (1 + Math.abs(this.v) * .075)) - this.steer) * Math.min(1, dt * 7); c.a += this.v / 2.75 * Math.tan(this.steer) * dt;
    const n = Math.max(1, Math.ceil(Math.abs(this.v) * dt / .4)); for (let i = 0; i < n; i++) { c.x += Math.cos(c.a) * this.v * dt / n; c.y += Math.sin(c.a) * this.v * dt / n; if (this.deckY === null || this.deckY === undefined) for (const f of [1.45, -1.45]) { const px = c.x + Math.cos(c.a) * f, py = c.y + Math.sin(c.a) * f, [qx, qy] = this.walker.push(px, py, 1.05), dx = qx - px, dy = qy - py; if (dx || dy) { c.x += dx; c.y += dy; this.v *= 1 - Math.min(.9, Math.abs(dx * Math.cos(c.a) + dy * Math.sin(c.a)) * 2.4); } } }
    for (const q of this.traffic.cars) { const dx = c.x - q.pos.x, dy = c.y - q.pos.y, d = Math.hypot(dx, dy); if (d < 3.1 && Math.abs(q.pos.z - c.z) < 2) { c.x += dx / d * (3.1 - d) * .6; c.y += dy / d * (3.1 - d) * .6; this.v *= .7; q.v = 0; } }
    this.deckY = this.traffic.deck(c.x, c.y, c.z); const H = (x, y) => this.traffic.deck(x, y, c.z) ?? this.floor(x, y) + .1, g = H(c.x, c.y), f = H(c.x + Math.cos(c.a) * 1.4, c.y + Math.sin(c.a) * 1.4), b = H(c.x - Math.cos(c.a) * 1.4, c.y - Math.sin(c.a) * 1.4); c.z += (g - c.z) * Math.min(1, dt * 12); c.pitch += (Math.atan2(f - b, 2.8) - c.pitch) * Math.min(1, dt * 8);
    // Camera: behind, close behind, or at the wheel. Mouse or right thumb looks around.
    this.orbit += (this.walker.yawDrag || 0); this.tilt = Math.max(-.3, Math.min(.9, this.tilt + (this.walker.pitchDrag || 0))); this.walker.yawDrag = this.walker.pitchDrag = 0; if (Math.abs(this.v) > 2) { this.orbit *= Math.exp(-dt * .9); this.tilt *= Math.exp(-dt * .7); }
    const d = Math.atan2(Math.sin(c.a - this.ca), Math.cos(c.a - this.ca)); this.ca += d * Math.min(1, dt * 4.2); const a = (this.view === 2 ? c.a : this.ca) + this.orbit, cm = this.cam;
    if (this.view === 2) { cm.position.set(c.x + Math.cos(c.a) * .15 - Math.sin(c.a) * .36, c.z + 1.24, -(c.y + Math.sin(c.a) * .15 + Math.cos(c.a) * .36)); cm.rotation.set(c.pitch - this.tilt * .7, a - Math.PI / 2, 0, 'YXZ'); }
    else { const R = (this.view ? 5.6 : 8.4) + Math.abs(this.v) * .05, up = (this.view ? 2 : 2.9) + this.tilt * 7, x = c.x - Math.cos(a) * R, y = c.y - Math.sin(a) * R; cm.position.set(x, Math.max(c.z + up, this.floor(x, y) + .7), -y); cm.lookAt(c.x + Math.cos(a) * 3, c.z + 1.25, -(c.y + Math.sin(a) * 3)); }
    const fov = 60 + Math.min(16, Math.abs(this.v) * .42); if (Math.abs(cm.fov - fov) > .05) { cm.fov += (fov - cm.fov) * Math.min(1, dt * 4); cm.updateProjectionMatrix(); }
    if (now - this.labelAt > 200) { this.labelAt = now; this.walker.sync(); const s = this.walker.street(c.x, c.y, 45), deg = ((90 - c.a * 180 / Math.PI) % 360 + 360) % 360; this.onLabel(s?.name || '', ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8], Math.round(Math.abs(this.v) * 2.237)); }
  }
}
