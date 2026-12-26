// Turns OpenStreetMap elements for one cell into merged meshes:
// buildings (walls, roofs, building parts), roads, sidewalks and trees.
// Local coordinates are metres from the origin, x east, y north; scene z = -y.
import * as T from 'three';
import { STYLES } from './textures.js';
import { buildRoads } from './roads.js';
import { liftAt, onGround, standing } from './terrain.js';

export const LAT0 = 38.627, LON0 = -90.191;
export const KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KY = 110950;
export const toX = lon => (lon - LON0) * KX;
export const toY = lat => (lat - LAT0) * KY;

// ---------- small helpers ----------
const num = v => {
  if (v == null) return NaN;
  const m = String(v).replace(',', '.').match(/^\s*(-?\d+(?:\.\d+)?)\s*(m|ft|')?/);
  if (!m) return NaN;
  return parseFloat(m[1]) * (m[2] === 'ft' || m[2] === "'" ? 0.3048 : 1);
};
const hashOf = n => (Math.imul(n | 0, 2654435761) >>> 0);
const pick = (arr, h) => arr[h % arr.length];
const area = r => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
function centroid(r) {
  let x = 0, y = 0, a = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], c = p[0] * q[1] - q[0] * p[1]; a += c; x += (p[0] + q[0]) * c; y += (p[1] + q[1]) * c; }
  if (Math.abs(a) < 1e-6) return r[0];
  return [x / (3 * a), y / (3 * a)];
}
export function inside(p, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
// Drop duplicate and nearly collinear points so rectangles come out as 4 corners.
function simplify(r) {
  let pts = r.slice();
  if (pts.length > 1 && dist(pts[0], pts[pts.length - 1]) < 0.05) pts.pop();
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length && pts.length > 3; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const ab = dist(a, b), bc = dist(b, c);
      const cross = Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]));
      if (ab < 0.25 || cross / (ab * bc + 1e-9) < 0.12) { pts.splice(i, 1); changed = true; i--; }
    }
  }
  return pts;
}
// Short side of the smallest rectangle around the shape, used for roof sizes.
function shortWidth(r) {
  let best = Infinity, bw = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], L = dist(a, b); if (L < 0.5) continue;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    let mnu = Infinity, mxu = -Infinity, mnv = Infinity, mxv = -Infinity;
    for (const p of r) { const u = p[0] * ux + p[1] * uy, v = -p[0] * uy + p[1] * ux; mnu = Math.min(mnu, u); mxu = Math.max(mxu, u); mnv = Math.min(mnv, v); mxv = Math.max(mxv, v); }
    const A = (mxu - mnu) * (mxv - mnv); if (A < best) { best = A; bw = Math.min(mxu - mnu, mxv - mnv); }
  }
  return bw || 5;
}
const colorOf = (s, fallback) => {
  if (s) {
    s = String(s).trim().toLowerCase().replace(/\s+/g, '');
    if (/^#?[0-9a-f]{6}$/.test(s) || /^#[0-9a-f]{3}$/.test(s)) return new T.Color(s[0] === '#' ? s : '#' + s);
    if (s in T.Color.NAMES) return new T.Color(s);
  }
  return new T.Color(fallback);
};

// ---------- mesh accumulator ----------
class Mesher {
  constructor() { this.b = {}; this.base = null; }   // base: height the current wall stands on, for soft shading
  bucket(k) { return this.b[k] ||= { p: [], n: [], uv: [], c: [], id: [], q: [], ao: [], l: [] }; }
  // a,b,c are scene points [x,y,z]; hint is the direction the face should face.
  tri(k, a, b, c, ua, ub, uc, col, id, q, hint, na, nb, nc) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const L = Math.hypot(nx, ny, nz); if (L < 1e-7) return;
    nx /= L; ny /= L; nz /= L;
    if (hint && nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) {
      [b, c] = [c, b]; [ub, uc] = [uc, ub]; [nb, nc] = [nc, nb]; nx = -nx; ny = -ny; nz = -nz;
    }
    const B = this.bucket(k);
    for (const [p, u, n] of [[a, ua, na], [b, ub, nb], [c, uc, nc]]) {
      B.p.push(p[0], p[1], p[2]); B.uv.push(u[0], u[1]);
      if (n) B.n.push(n[0], n[1], n[2]); else B.n.push(nx, ny, nz);
      B.c.push(col.r, col.g, col.b); B.id.push(id); B.q.push(q);
      B.l.push(this.liftOf ? this.liftOf(p) : 0);
      B.ao.push(this.base === null ? 99 : p[1] - this.base);
    }
  }
  quad(k, a, b, c, d, ua, ub, uc, ud, col, id, q, hint) {
    this.tri(k, a, b, c, ua, ub, uc, col, id, q, hint);
    this.tri(k, a, c, d, ua, uc, ud, col, id, q, hint);
  }
  geometries() {
    const out = {};
    for (const [k, B] of Object.entries(this.b)) {
      if (!B.p.length) continue;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(B.p, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(B.n, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(B.uv, 2));
      g.setAttribute('color', new T.Float32BufferAttribute(B.c, 3));
      g.setAttribute('bid', new T.Float32BufferAttribute(B.id, 1));
      g.setAttribute('quality', new T.Float32BufferAttribute(B.q, 1));
      g.setAttribute('ao', new T.Float32BufferAttribute(B.ao, 1));
      g.userData.lift = new Float32Array(B.l);
      g.computeBoundingSphere();
      out[k] = g;
    }
    return out;
  }
}
const P = (p, h) => [p[0], h, -p[1]];
const UP = [0, 1, 0], DOWN = [0, -1, 0];

// ---------- reading OSM ----------
const ll = g => Array.isArray(g) ? g : [g.lat, g.lon];
const ringOf = geom => geom.map(ll).map(([la, lo]) => [toX(lo), toY(la)]);

// Join multipolygon member ways into closed rings.
function assemble(ways) {
  const rings = [], left = ways.map(w => w.slice());
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;   // degrees, about 0.1 m
  while (left.length) {
    let ring = left.shift();
    let guard = 0;
    while (!same(ring[0], ring[ring.length - 1]) && guard++ < 500) {
      const end = ring[ring.length - 1];
      const i = left.findIndex(w => same(w[0], end) || same(w[w.length - 1], end));
      if (i < 0) break;
      const w = left.splice(i, 1)[0];
      ring = ring.concat(same(w[0], end) ? w.slice(1) : w.slice(0, -1).reverse());
    }
    if (same(ring[0], ring[ring.length - 1]) && ring.length >= 4) rings.push(ring);
  }
  return rings;
}

export function parse(elements, cellBox, cellOf, key) {
  const feats = [], roads = [], trees = [], woods = [];
  const [S, W, N, E] = cellBox;
  const mine = (lat, lon) => cellOf(lat, lon).join('_') === key;
  for (const e of elements) {
    const t = e.tags || {};
    if (e.type === 'node') {
      if (t.natural === 'tree' && mine(e.lat, e.lon)) trees.push([toX(e.lon), toY(e.lat), 1]);
      continue;
    }
    if (e.type === 'way' && e.geometry && e.geometry.length >= 2) {
      const g = e.geometry.map(ll);
      const closed = g.length >= 4 && g[0][0] === g[g.length - 1][0] && g[0][1] === g[g.length - 1][1];
      if ((t.building && t.building !== 'no') || (t['building:part'] && t['building:part'] !== 'no')) {
        if (closed && mine(g[0][0], g[0][1])) feats.push({ id: e.id, key: 'w' + e.id, osm: 'way', tags: t, outer: ringOf(g), holes: [], part: !!t['building:part'] && !t.building });
      } else if (t.highway && t.area !== 'yes' && t.tunnel !== 'yes' && t.tunnel !== 'building_passage') {
        for (const piece of clip(g, S, W, N, E)) roads.push({ id: e.id, tags: t, pts: piece.map(([la, lo]) => [toX(lo), toY(la)]) });
      } else if ((t.natural === 'wood' || t.landuse === 'forest') && closed) {
        woods.push(ringOf(g));
      }
      continue;
    }
    if (e.type === 'relation' && e.members) {
      const isB = t.building && t.building !== 'no', isP = t['building:part'] && t['building:part'] !== 'no';
      if (!isB && !isP) continue;
      const geom = role => e.members.filter(m => m.type === 'way' && m.role === role && m.geometry).map(m => m.geometry.map(ll));
      const outers = assemble(geom('outer')), inners = assemble(geom('inner'));
      if (!outers.length || !mine(outers[0][0][0], outers[0][0][1])) continue;
      const O = outers.map(r => r.map(([la, lo]) => [toX(lo), toY(la)])), I = inners.map(r => r.map(([la, lo]) => [toX(lo), toY(la)]));
      O.forEach((o, n) => feats.push({ id: e.id * 10 + n, key: `r${e.id}.${n}`, osmId: e.id, osm: 'relation', tags: t, outer: o, holes: I.filter(h => inside(h[0], o)), part: isP && !isB }));
    }
  }
  return { feats, roads, trees, woods };
}

// Keep only the parts of a line inside the cell, so neighbouring cells don't draw it twice.
function clip(g, S, W, N, E) {
  const out = []; let cur = null;
  for (let i = 1; i < g.length; i++) {
    let [y0, x0] = g[i - 1], [y1, x1] = g[i], t0 = 0, t1 = 1, ok = true;
    const dx = x1 - x0, dy = y1 - y0;
    for (const [p, q] of [[-dx, x0 - W], [dx, E - x0], [-dy, y0 - S], [dy, N - y0]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; }
      else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
    }
    if (!ok) { cur = null; continue; }
    const a = [y0 + t0 * dy, x0 + t0 * dx], b = [y0 + t1 * dy, x0 + t1 * dx];
    if (!cur || t0 > 0) { cur = [a]; out.push(cur); }
    cur.push(b);
    if (t1 < 1) cur = null;
  }
  return out.filter(p => p.length >= 2);
}

// ---------- building rules ----------
const HOUSE = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'cabin', 'farm', 'residential']);
const SMALL = new Set(['garage', 'garages', 'shed', 'carport', 'hut', 'kiosk', 'shelter', 'service']);
const INDUSTRIAL = new Set(['industrial', 'warehouse', 'manufacture', 'hangar', 'storage_tank', 'silo', 'factory', 'barn']);
const CIVIC = new Set(['church', 'cathedral', 'chapel', 'civic', 'government', 'public', 'museum', 'courthouse', 'synagogue', 'mosque', 'temple', 'train_station']);
const LEVELS = { apartments: 4, dormitory: 4, hotel: 8, office: 5, commercial: 2, retail: 1, hospital: 5, school: 2, university: 3, college: 3, parking: 4, stadium: 4, church: 2, cathedral: 3 };
const FLOOR = { house: 3.0, detached: 3.0, semidetached_house: 3.0, terrace: 3.0, residential: 3.1, apartments: 3.1, office: 3.8, commercial: 4.0, retail: 4.5, industrial: 5, warehouse: 5.5, church: 5, cathedral: 6, parking: 3.0 };
const MATERIAL = { brick: 'brick', stone: 'stone', sandstone: 'stone', limestone: 'stone', granite: 'stone', marble: 'stone', plaster: 'stone', stucco: 'stone',
  concrete: 'concrete', cement_block: 'concrete', glass: 'glass', mirror: 'glass', wood: 'siding', timber_framing: 'siding', vinyl: 'siding', metal: 'industrial', steel: 'industrial', aluminium: 'industrial', metal_plates: 'industrial' };
const ROOF_ALIASES = { saltbox: 'gabled', gambrel: 'gabled', round: 'gabled', 'half-hipped': 'hipped', side_hipped: 'hipped', cone: 'pyramidal', crosspitched: 'hipped', double_saltbox: 'gabled', quadruple_saltbox: 'hipped', 'sawtooth': 'flat', 'butterfly': 'flat' };

// Washington University, Danforth Campus (approximate box, local metres)
const onCampus = p => p[0] > toX(-90.3160) && p[0] < toX(-90.3005) && p[1] > toY(38.6440) && p[1] < toY(38.6502);
const PAPER = new T.Color('#ece7dd');
function describe(f, ring, dDown, lidar) {
  const t = lidar ? { ...f.tags, height: String(lidar.h), min_height: '0', 'roof:shape': 'flat' } : f.tags, type = (t['building:part'] && !['yes', 'no'].includes(t['building:part']) ? t['building:part'] : t.building && t.building !== 'yes' ? t.building : 'yes');
  const h = hashOf(f.osmId || f.id), A = Math.abs(area(ring)), sw = shortWidth(ring);
  const floorH = FLOOR[type] || (INDUSTRIAL.has(type) ? 5 : 3.4);
  const H = num(t.height), L = num(t['building:levels']), minH0 = num(t.min_height), minL = num(t['building:min_level']);
  const minH = !isNaN(minH0) ? minH0 : !isNaN(minL) ? minL * floorH : 0;

  let shape = String(t['roof:shape'] || '').toLowerCase(), shapeSrc = 'OpenStreetMap roof:shape';
  shape = ROOF_ALIASES[shape] || shape;
  if (!shape) {
    if (HOUSE.has(type) && type !== 'residential' && A < 400) { shape = h % 3 ? 'gabled' : 'hipped'; shapeSrc = 'guessed from building type'; }
    else if (CIVIC.has(type) && type !== 'civic' && type !== 'government' && type !== 'public') { shape = 'gabled'; shapeSrc = 'guessed from building type'; }
    else { shape = 'flat'; shapeSrc = 'assumed flat (no roof data)'; }
  }
  if (!['flat', 'gabled', 'hipped', 'pyramidal', 'dome', 'onion', 'skillion', 'mansard'].includes(shape)) { shape = 'flat'; shapeSrc = 'drawn flat (shape not supported yet)'; }

  let roofH = num(t['roof:height']);
  if (isNaN(roofH)) roofH = !isNaN(num(t['roof:levels'])) ? num(t['roof:levels']) * floorH * 0.8 : 0;
  if (shape !== 'flat' && !roofH) roofH = { gabled: 0.32, hipped: 0.3, pyramidal: 0.45, dome: 0.5, onion: 1.1, skillion: 0.12, mansard: 0.3 }[shape] * sw;
  if (shape === 'flat') roofH = 0;

  let wallTop, quality, heightSrc, levels = L;
  if (!isNaN(H)) { wallTop = H - roofH; quality = 0; heightSrc = 'OpenStreetMap height tag'; }
  else if (!isNaN(L)) { wallTop = minH + L * floorH; quality = 1; heightSrc = `estimated from ${L} floor${L === 1 ? '' : 's'} in OpenStreetMap`; }
  else {
    levels = LEVELS[type] || (SMALL.has(type) ? 1 : HOUSE.has(type) ? (A < 90 ? 1 : 2) : A < 60 ? 1 : A < 2500 ? 2 : 3);
    if (type === 'yes' && dDown < 1300 && A > 700) levels = 5;
    wallTop = minH + levels * floorH; quality = 2; heightSrc = 'guessed (no height in OpenStreetMap)';
  }
  if (wallTop < minH + 1) wallTop = minH + Math.max(1, wallTop - minH);
  if (lidar) {   // measured: replaces every OSM height and roof tag
    heightSrc = lidar.src; shapeSrc = lidar.src;
    if (levels && (wallTop / levels < 2.6 || wallTop / levels > 6.5)) levels = NaN;
  }
  if (!levels || isNaN(levels)) levels = Math.max(1, Math.round((wallTop - minH) / floorH));
  if (type === 'roof') { quality = Math.max(quality, isNaN(H) ? 2 : 0); }

  const bulk = lidar?.eave ?? wallTop;   // a dome or steeple shouldn't make a low building look like a tower
  let style, styleSrc = 'guessed from building type and location';
  const mat = String(t['building:material'] || t['building:facade:material'] || '').toLowerCase();
  if (MATERIAL[mat]) { style = MATERIAL[mat]; styleSrc = 'OpenStreetMap building:material'; }
  else if (INDUSTRIAL.has(type)) style = h % 3 ? 'industrial' : 'brick';
  else if (CIVIC.has(type)) style = 'stone';
  else if (onCampus(ring[0]) && /dormitory|university|college|yes|chapel|residential|civic/.test(type) && A > 250) { style = 'campus'; styleSrc = 'guessed: most of Washington University\'s Danforth Campus is pink granite with limestone trim'; }
  else if (/courthouse|cathedral|basilica|library|church/i.test(t.name || '')) { style = 'stone'; styleSrc = 'guessed from the name'; }
  else if (bulk > 70) style = pick(['glass', 'glass', 'concrete', 'stone'], h);
  else if (bulk > 28) style = pick(['stone', 'concrete', 'brick', 'glass', 'brick'], h);
  else if (HOUSE.has(type) || SMALL.has(type)) style = dDown < 14000 ? 'brick' : (h % 3 ? 'siding' : 'brick');
  else style = dDown < 14000 ? (h % 5 ? 'brick' : 'concrete') : pick(['brick', 'siding', 'concrete'], h);

  const storefront = minH === 0 && levels >= 2 && style !== 'industrial' && style !== 'glass' &&
    (t.shop || type === 'commercial' || type === 'retail' || (type === 'yes' && dDown < 2500 && wallTop < 45));

  const wallCol = colorOf(t['building:colour'] || t.colour, pick(STYLES[style].colors, h >>> 3));
  if (!t['building:colour'] && !t.colour) wallCol.multiplyScalar(0.92 + ((h >>> 7) % 16) / 100);
  wallCol.lerp(PAPER, t['building:colour'] || t.colour ? 0.12 : 0.22);   // a little calmer than the raw material colour
  const rmat = String(t['roof:material'] || '').toLowerCase();
  let roofMat = shape === 'flat' ? 'roof_flat' : (shape === 'dome' || shape === 'onion') ? 'roof_metal' : 'roof_shingle';
  if (/metal|copper|zinc|tin|steel/.test(rmat)) roofMat = 'roof_metal';
  else if (/tile|slate|asphalt|shingle|wood/.test(rmat)) roofMat = 'roof_shingle';
  else if (/gravel|concrete|tar|membrane|asphalt/.test(rmat) && shape === 'flat') roofMat = 'roof_flat';
  const roofFallback = roofMat === 'roof_flat' ? pick(['#a8a6a1', '#93918c', '#b7b5af', '#7f7d78'], h >>> 4)
    : roofMat === 'roof_metal' ? (rmat === 'copper' ? '#6f9a88' : '#9ca7a4') : pick(['#5b5651', '#4b4e52', '#6a5a4f', '#40444a'], h >>> 4);
  const roofCol = colorOf(t['roof:colour'], roofFallback).lerp(PAPER, 0.5);

  return { type, minH, wallTop, roofH, shape, shapeSrc, levels, floorH: (wallTop - minH) / levels, quality, heightSrc, style, styleSrc, storefront, wallCol, roofCol, roofMat, h };
}

// ---------- building geometry ----------
function walls(M, ring, d, id, topAt) {
  const S = STYLES[d.style], v0 = d.v0 ?? d.minH;   // v0: where floor counting starts
  M.base = d.minH;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], len = dist(a, b);
    if (len < 0.05) continue;
    const hint = [(b[1] - a[1]) / len, 0, (b[0] - a[0]) / len];
    const ta = topAt(a), tb = topAt(b);
    let base = d.minH;
    if (d.storefront && ta > base + d.floorH + 0.5 && tb > base + d.floorH + 0.5) {
      const sb = Math.max(1, Math.round(len / STYLES.storefront.bay)), top = base + d.floorH;
      M.quad('wall_storefront', P(a, base), P(b, base), P(b, top), P(a, top), [0, 0], [sb, 0], [sb, 1], [0, 1], d.wallCol, id, d.quality, hint);
      base = top;
    }
    const bays = Math.max(1, Math.round(len / S.bay)), v = h => (h - v0) / d.floorH;
    M.quad('wall_' + d.style, P(a, base), P(b, base), P(b, tb), P(a, ta), [0, v(base)], [bays, v(base)], [bays, v(tb)], [0, v(ta)], d.wallCol, id, d.quality, hint);
  }
  M.base = null;
}

function flatTop(M, ring, holes, hAt, mat, col, id, q, hint = UP, scale = 6) {
  const tris = T.ShapeUtils.triangulateShape(ring.map(p => new T.Vector2(p[0], p[1])), holes.map(h => h.map(p => new T.Vector2(p[0], p[1]))));
  const all = ring.concat(...holes);
  for (const [i, j, k] of tris) {
    const a = all[i], b = all[j], c = all[k];
    M.tri(mat, P(a, hAt(a)), P(b, hAt(b)), P(c, hAt(c)), [a[0] / scale, a[1] / scale], [b[0] / scale, b[1] / scale], [c[0] / scale, c[1] / scale], col, id, q, hint);
  }
}

// One sloped roof face over an eave line, with shingle rows running along the eave.
function slope(M, pts, eaveA, eaveB, wallTop, d, id) {
  const L = dist(eaveA, eaveB) || 1, ex = (eaveB[0] - eaveA[0]) / L, ey = (eaveB[1] - eaveA[1]) / L;
  const uv = p => { const rx = p[0] - eaveA[0], ry = p[1] - eaveA[1], u = rx * ex + ry * ey, perp = Math.abs(-rx * ey + ry * ex); return [u / 4, Math.hypot(perp, p[2] - wallTop) / 4]; };
  const S = pts.map(p => P(p, p[2]));
  const U = pts.map(uv);
  if (pts.length === 3) M.tri(d.roofMat, S[0], S[1], S[2], U[0], U[1], U[2], d.roofCol, id, d.quality, UP);
  else M.quad(d.roofMat, S[0], S[1], S[2], S[3], U[0], U[1], U[2], U[3], d.roofCol, id, d.quality, UP);
}

function pitched(M, q4, d, id, across) {
  let [a, b, c, e] = q4;
  const long = dist(a, b) + dist(c, e) >= dist(b, c) + dist(e, a);
  if (long === !!across) [a, b, c, e] = [b, c, e, a];
  const top = d.wallTop, H = top + d.roofH;
  let r1 = mid(e, a), r2 = mid(b, c);
  if (d.shape === 'hipped') {
    const w = (dist(b, c) + dist(e, a)) / 2, len = dist(r1, r2);
    if (len <= w + 0.2) { const m = mid(r1, r2); r1 = m; r2 = m; }
    else { const ux = (r2[0] - r1[0]) / len, uy = (r2[1] - r1[1]) / len; r1 = [r1[0] + ux * w / 2, r1[1] + uy * w / 2]; r2 = [r2[0] - ux * w / 2, r2[1] - uy * w / 2]; }
  }
  const A = [...a, top], B = [...b, top], C = [...c, top], E = [...e, top], R1 = [...r1, H], R2 = [...r2, H];
  slope(M, [A, B, R2, R1], a, b, top, d, id);
  slope(M, [C, E, R1, R2], c, e, top, d, id);
  if (d.shape === 'hipped') {
    slope(M, [B, C, R2], b, c, top, d, id);
    slope(M, [E, A, R1], e, a, top, d, id);
  } else {
    // Gable ends are wall, so they use the facade texture.
    const S = STYLES[d.style], v = h => (h - d.minH) / d.floorH;
    for (const [p, q, r] of [[b, c, r2], [e, a, r1]]) {
      const len = dist(p, q), bays = Math.max(1, Math.round(len / S.bay));
      const hint = [(q[1] - p[1]) / len, 0, (q[0] - p[0]) / len];
      M.tri('wall_' + d.style, P(p, top), P(q, top), P(r, H), [0, v(top)], [bays, v(top)], [bays / 2, v(H)], d.wallCol, id, d.quality, hint);
    }
  }
}

const PROFILES = {
  dome: Array.from({ length: 9 }, (_, k) => [Math.cos(k / 8 * Math.PI / 2), Math.sin(k / 8 * Math.PI / 2)]),
  onion: [[1, 0], [1.12, 0.12], [1.18, 0.28], [1.05, 0.46], [0.75, 0.63], [0.42, 0.78], [0.18, 0.9], [0.05, 0.97], [0, 1]],
  pyramidal: [[1, 0], [0, 1]],
  hipped: [[1, 0], [0.22, 1]],
  gabled: [[1, 0], [0.22, 1]],
  mansard: [[1, 0], [0.78, 0.85], [0.62, 1]],
};
function profileRoof(M, ring, d, id) {
  const c = centroid(ring), prof = PROFILES[d.shape], n = ring.length, top = d.wallTop;
  const per = ring.reduce((s, p, i) => s + dist(p, ring[(i + 1) % n]), 0);
  const rings = prof.map(([s, h]) => ring.map(p => [c[0] + (p[0] - c[0]) * s, c[1] + (p[1] - c[1]) * s, top + d.roofH * h]));
  const smooth = d.shape === 'dome';
  const nrm = (k, i) => {
    if (!smooth) return undefined;
    const th = k / (prof.length - 1) * Math.PI / 2, p = ring[i], rx = p[0] - c[0], ry = p[1] - c[1], r = Math.hypot(rx, ry) || 1;
    let nx = Math.cos(th) * rx / r / r, ny = Math.cos(th) * ry / r / r, nz = Math.sin(th) / Math.max(d.roofH, 0.1);
    const L = Math.hypot(nx, ny, nz); return [nx / L, nz / L, -ny / L];
  };
  let vAcc = 0;
  for (let k = 0; k < prof.length - 1; k++) {
    const seg = Math.hypot((prof[k + 1][0] - prof[k][0]) * shortWidth(ring) / 2, (prof[k + 1][1] - prof[k][1]) * d.roofH);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, p0 = rings[k][i], p1 = rings[k][j], p2 = rings[k + 1][j], p3 = rings[k + 1][i];
      const u0 = i / n * per / 3, u1 = (i + 1) / n * per / 3, v0 = vAcc / 3, v1 = (vAcc + seg) / 3;
      const hint = [ (p0[0] + p1[0]) / 2 - c[0], 1, -((p0[1] + p1[1]) / 2 - c[1]) ];
      M.tri(d.roofMat, P(p0, p0[2]), P(p1, p1[2]), P(p2, p2[2]), [u0, v0], [u1, v0], [u1, v1], d.roofCol, id, d.quality, hint, nrm(k, i), nrm(k, j), nrm(k + 1, j));
      M.tri(d.roofMat, P(p0, p0[2]), P(p2, p2[2]), P(p3, p3[2]), [u0, v0], [u1, v1], [u0, v1], d.roofCol, id, d.quality, hint, nrm(k, i), nrm(k + 1, j), nrm(k + 1, i));
    }
    vAcc += seg;
  }
  const last = prof[prof.length - 1];
  if (last[0] > 0.01) { const r = rings[rings.length - 1]; flatTop(M, r.map(p => [p[0], p[1]]), [], () => r[0][2], d.roofMat, d.roofCol, id, d.quality); }
}

// ---------- lidar roofs (data/derived/lidar, made by scripts/lidar.py) ----------
// Flat roofs at one or more heights: each level is a slab standing on the one below.
// A low wall and coping around a flat roof (illustrative: lidar can't resolve something this thin).
function parapet(M, ring, top, d, id) {
  const n = ring.length; if (n < 3 || Math.abs(area(ring)) < 60) return;
  const off = w => ring.map((b, i) => { const a = ring[(i + n - 1) % n], c = ring[(i + 1) % n], l1 = dist(a, b) || 1, l2 = dist(b, c) || 1, n1 = [(b[1] - a[1]) / l1, -(b[0] - a[0]) / l1], n2 = [(c[1] - b[1]) / l2, -(c[0] - b[0]) / l2];
    let x = n1[0] + n2[0], y = n1[1] + n2[1]; const L = Math.hypot(x, y) || 1; x /= L; y /= L; const k = w * Math.min(1.5, 1 / Math.max(0.4, x * n1[0] + y * n1[1])); return [b[0] + x * k, b[1] + y * k]; });
  const o = off(0.14), i = off(-0.3), h = top + 0.7, low = top - 0.35, col = d.wallCol.clone().lerp(PAPER, 0.45), u = [0, 0];
  for (let k = 0; k < n; k++) { const j = (k + 1) % n, L = dist(ring[k], ring[j]) || 1, out = [(ring[j][1] - ring[k][1]) / L, 0, (ring[j][0] - ring[k][0]) / L];
    M.quad('trim', P(o[k], low), P(o[j], low), P(o[j], h), P(o[k], h), u, u, u, u, col, id, d.quality, out);
    M.quad('trim', P(i[k], top), P(i[j], top), P(i[j], h), P(i[k], h), u, u, u, u, col, id, d.quality, out.map(v => -v));
    M.quad('trim', P(o[k], h), P(o[j], h), P(i[j], h), P(i[k], h), u, u, u, u, col, id, d.quality, UP);
    M.quad('trim', P(o[k], low), P(o[j], low), P(ring[j], low), P(ring[k], low), u, u, u, u, col, id, d.quality, DOWN); }
}
function levelRoof(M, ring, holes, d, id, rec) {
  let base = 0;
  rec.layers.forEach((L, n) => {
    const shapes = L.rings || [[ring, ...holes]];
    for (const [o, ...hs] of shapes) {
      const out = area(o) < 0 ? o.slice().reverse() : o, inn = hs.map(h => area(h) > 0 ? h.slice().reverse() : h);
      const e = { ...d, minH: base, v0: 0, storefront: d.storefront && n === 0 };
      walls(M, out, e, id, () => L.top);
      for (const h of inn) walls(M, h, { ...e, storefront: false }, id, () => L.top);
      flatTop(M, out, inn, () => L.top, d.roofMat, d.roofCol, id, d.quality);
      if (L.top - base > 2.5) parapet(M, out, L.top, d, id);
    }
    base = L.top;
  });
}

// Keep the part of a ring inside a box (Sutherland-Hodgman), in roof-grid units.
function clipRing(ring, x0, y0, x1, y1) {
  let out = ring;
  for (const [ax, lim, sgn] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const src = out; out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i], b = src[(i + 1) % src.length], da = (a[ax] - lim) * sgn, db = (b[ax] - lim) * sgn;
      if (da >= 0) out.push(a);
      if (da >= 0 !== db >= 0) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    if (out.length < 3) return [];
  }
  return out;
}

// Anything that isn't flat: the measured surface itself, trimmed to the footprint.
function surfaceRoof(M, ring, holes, d, id, r) {
  const c = Math.cos(r.a), s = Math.sin(r.a), { nx, ny } = r;
  const toG = p => [(p[0] * c + p[1] * s - r.u0) / r.s, (-p[0] * s + p[1] * c - r.v0) / r.s];
  const toL = g => { const u = g[0] * r.s + r.u0, v = g[1] * r.s + r.v0; return [u * c - v * s, u * s + v * c]; };
  if (r.round) {   // clear the grid's rough version from under the fitted one
    const L = r.round, reach = L.profile[L.profile.length - 1][0] + 2.5; r.dm = r.dm.slice();
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const p = toL([i, j]); if (Math.hypot(p[0] - L.cx, p[1] - L.cy) < reach) r.dm[j * nx + i] = Math.min(r.dm[j * nx + i], Math.round(L.roof * 10)); }
    turned(M, d, id, L);
  }
  // Big roofs are mostly flat decks: pull samples onto the deck they belong to, so noise and overhanging trees don't look melted.
  if (Math.abs(area(ring)) > 260 && !r.snapped) { const n = r.dm.length, med = r.dm.slice(); for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const w = []; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) w.push(r.dm[(j + b) * nx + i + a]); med[j * nx + i] = w.sort((p, q) => p - q)[4]; }
    const hist = new Map(); for (const v of med) { const k = Math.round(v / 5); hist.set(k, (hist.get(k) || 0) + 1); } const near = k => (hist.get(k - 1) || 0) + (hist.get(k) || 0) + (hist.get(k + 1) || 0), peaks = [...hist.keys()].filter(k => near(k) > n * .09 && near(k) >= near(k - 1) && near(k) >= near(k + 1)).sort((p, q) => near(q) - near(p)), kept = []; for (const k of peaks) if (kept.every(q => Math.abs(q - k) > 3)) kept.push(k);
    const total = kept.reduce((s, k) => s + near(k), 0); if (total > n * .45) { r.dm = med.map(v => { let best = v, D = 1e9; for (const k of kept) { const d = Math.abs(v - k * 5); if (d < D) { D = d; best = k * 5; } } return D <= 15 ? best : v; }); } else r.dm = med; r.snapped = true; }
  // Small roofs: a tree leaning over the house reads as a spike, so nothing stands far above the middle of the roof.
  if (Math.abs(area(ring)) <= 260 && !r.snapped) { const s = r.dm.slice().sort((p, q) => p - q), top = s[s.length >> 1] + 26; r.dm = r.dm.map(v => Math.min(v, top)); r.snapped = true; }
  const H = (i, j) => r.dm[Math.min(ny - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))] / 10;
  // Neighbouring samples that differ by more than JUMP are two sides of a wall, not a slope. Each square is cut
  // in four quarters, one per sample; quarters slope into each other, or part at a jump with a wall between.
  const JUMP = 1.4 + 1.3 * r.s, OFF = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const cache = new Map();
  const quarters = (i, j) => {   // null when the square has no jump, else per corner [own, edge to next, centre, edge to previous]
    const k = j * nx + i; if (cache.has(k)) return cache.get(k);
    const h = OFF.map(([x, y]) => H(i + x, j + y)), cut = h.map((v, n) => Math.abs(v - h[(n + 1) % 4]) > JUMP);
    let q = null;
    if (cut.some(Boolean)) {
      const mean = n => { const seen = new Set([n]); for (let g = 0; g < 4; g++) for (const m of [...seen]) { if (!cut[m]) seen.add((m + 1) % 4); if (!cut[(m + 3) % 4]) seen.add((m + 3) % 4); } return [...seen].reduce((t, m) => t + h[m], 0) / seen.size; };
      q = h.map((v, n) => [v, cut[n] ? v : (v + h[(n + 1) % 4]) / 2, mean(n), cut[(n + 3) % 4] ? v : (v + h[(n + 3) % 4]) / 2]);
      q.cut = cut;
    }
    cache.set(k, q); return q;
  };
  const hG = g => { const i = Math.min(nx - 2, Math.max(0, Math.floor(g[0]))), j = Math.min(ny - 2, Math.max(0, Math.floor(g[1]))), x = g[0] - i, y = g[1] - j, q = quarters(i, j);
    if (q) return hQ(q, x < 0.5 ? (y < 0.5 ? 0 : 3) : (y < 0.5 ? 1 : 2), x, y);
    return x >= y ? H(i, j) + x * (H(i + 1, j) - H(i, j)) + y * (H(i + 1, j + 1) - H(i + 1, j)) : H(i, j) + y * (H(i, j + 1) - H(i, j)) + x * (H(i + 1, j + 1) - H(i, j + 1)); };
  // Height inside quarter n: a = share of the way to the next corner's side, b = to the previous corner's side.
  const hQ = (q, n, x, y) => { const dx = 2 * Math.abs(x - OFF[n][0]), dy = 2 * Math.abs(y - OFF[n][1]), a = n % 2 ? dy : dx, b = n % 2 ? dx : dy, [o, e, c, p] = q[n];
    return o * (1 - a) * (1 - b) + e * a * (1 - b) + c * a * b + p * (1 - a) * b; };
  const nrm = g => { const i = Math.round(g[0]), j = Math.round(g[1]), gu = (H(i + 1, j) - H(i - 1, j)) / (2 * r.s), gv = (H(i, j + 1) - H(i, j - 1)) / (2 * r.s);
    const L = Math.hypot(gu, gv, 1); return [-(gu * c - gv * s) / L, 1 / L, (gu * s + gv * c) / L]; };

  // Walls: cut at every half square so the top follows the surface, then join pieces that run on level.
  const S = STYLES[d.style];
  M.base = 0;
  for (const R of [ring, ...holes]) {
    let run = 0;
    R.forEach((a, n) => {
      const b = R[(n + 1) % R.length], len = dist(a, b), ga = toG(a), gb = toG(b), cuts = [0, 1]; if (len < 0.05) return;
      for (const ax of [0, 1]) { const lo = Math.min(ga[ax], gb[ax]), hi = Math.max(ga[ax], gb[ax]); if (hi - lo > 1e-3) for (let v = Math.ceil(lo * 2); v <= hi * 2; v++) cuts.push((v / 2 - ga[ax]) / (gb[ax] - ga[ax])); }
      cuts.sort((p, q) => p - q);
      const hAt = t => hG([ga[0] + (gb[0] - ga[0]) * t, ga[1] + (gb[1] - ga[1]) * t]), segs = [];
      for (let k = 1; k < cuts.length; k++) { const t0 = Math.max(0, cuts[k - 1]), t1 = Math.min(1, cuts[k]), e = (t1 - t0) * 0.02; if (t1 - t0 < 1e-5) continue;
        const h0 = hAt(t0 + e), h1 = hAt(t1 - e), l = segs[segs.length - 1];
        if (l && Math.abs(l[3] - h0) < 0.12 && Math.abs(l[2] - h1) < 0.12) { l[1] = t1; l[3] = h1; } else segs.push([t0, t1, h0, h1]); }
      const at = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], bays = Math.max(1, Math.round(len / S.bay)), hint = [(b[1] - a[1]) / len, 0, (b[0] - a[0]) / len];
      for (const [t0, t1, h0, h1] of segs) M.quad('wall_' + d.style, P(at(t0), 0), P(at(t1), 0), P(at(t1), h1), P(at(t0), h0), [t0 * bays, 0], [t1 * bays, 0], [t1 * bays, h1 / d.floorH], [t0 * bays, h0 / d.floorH], d.wallCol, id, d.quality, hint);
      run += len;
    });
  }
  M.base = null;

  // One outline with holes stitched in, so trimming handles courtyards and stadium fields too.
  let key = ring.map(toG);
  for (const h of holes) {
    const g = h.map(toG); let best = Infinity, bi = 0, bj = 0;
    key.forEach((p, i) => g.forEach((q, j) => { const L = dist(p, q); if (L < best) { best = L; bi = i; bj = j; } }));
    key = [...key.slice(0, bi + 1), ...g.slice(bj), ...g.slice(0, bj + 1), ...key.slice(bi)];
  }
  const edge = new Set(), solid = [ring, ...holes].map(R => R.map(toG));
  for (const R of solid) R.forEach((a, i) => { const b = R[(i + 1) % R.length], n = Math.ceil(dist(a, b) * 5) + 1;
    for (let k = 0; k <= n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n; for (const e of [-0.1, 0.1]) for (const f of [-0.1, 0.1]) edge.add(Math.floor(y + f) * nx + Math.floor(x + e)); } });
  const face = (a, b, e, hf = hG) => {
    const p = [a, b, e].map(g => P(toL(g), hf(g))), uv = [a, b, e].map(g => [g[0] * r.s / 6, g[1] * r.s / 6]);
    const ux = p[1].map((v, i) => v - p[0][i]), vx = p[2].map((v, i) => v - p[0][i]);
    let f = [ux[1] * vx[2] - ux[2] * vx[1], ux[2] * vx[0] - ux[0] * vx[2], ux[0] * vx[1] - ux[1] * vx[0]]; const L = Math.hypot(...f); if (L < 1e-6) return;
    f = f.map(v => v / L * Math.sign(f[1] || 1));
    const n = [a, b, e].map(nrm).map(v => v[0] * f[0] + v[1] * f[1] + v[2] * f[2] > 0.8 ? v : f);   // smooth curves, crisp breaks
    M.tri(d.roofMat, p[0], p[1], p[2], uv[0], uv[1], uv[2], d.roofCol, id, d.quality, UP, n[0], n[1], n[2]);
  };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = [i, j], b = [i + 1, j], e = [i + 1, j + 1], f = [i, j + 1];
    const q = quarters(i, j);
    if (q) {
      const whole = !edge.has(j * nx + i); if (whole && (!inside([i + 0.5, j + 0.5], solid[0]) || solid.slice(1).some(h => inside([i + 0.5, j + 0.5], h)))) continue;
      const isIn = p => whole || inside(p, solid[0]) && !solid.slice(1).some(h => inside(p, h));
      OFF.forEach(([ox, oy], n) => {
        const x0 = i + ox / 2, y0 = j + oy / 2, hf = g => hQ(q, n, g[0] - i, g[1] - j);
        const box = [[x0, y0], [x0 + 0.5, y0], [x0 + 0.5, y0 + 0.5], [x0, y0 + 0.5]], poly = whole ? box : clipRing(key, x0, y0, x0 + 0.5, y0 + 0.5).filter((p, k, L) => dist(p, L[(k + 1) % L.length]) > 1e-6);
        if (poly.length >= 3) for (const [x, y, z] of T.ShapeUtils.triangulateShape(poly.map(p => new T.Vector2(p[0], p[1])), [])) face(poly[x], poly[y], poly[z], hf);
        if (q.cut[n]) {   // the wall between this corner and the next
          const m = (n + 1) % 4, e = [i + (ox + OFF[m][0]) / 2, j + (oy + OFF[m][1]) / 2], c = [i + 0.5, j + 0.5]; if (!isIn([(e[0] + c[0]) / 2, (e[1] + c[1]) / 2])) return;
          const up = q[n][0] > q[m][0], A = up ? n : m, B = up ? m : n, eh = q[A][0], el = q[B][0], ch = Math.max(q[A][2], q[B][2]), cl = Math.min(q[A][2], q[B][2]);
          const lo = toL([i + OFF[B][0], j + OFF[B][1]]), hi = toL([i + OFF[A][0], j + OFF[A][1]]), pe = toL(e), pc = toL(c), along = OFF[n][0] === OFF[m][0] ? 0 : 1, u = g => g[along] * r.s / S.bay;
          M.base = Math.min(el, cl);
          M.quad('wall_' + d.style, P(pe, el), P(pc, cl), P(pc, ch), P(pe, eh), [u(e), el / d.floorH], [u(c), cl / d.floorH], [u(c), ch / d.floorH], [u(e), eh / d.floorH], d.wallCol, id, d.quality, [lo[0] - hi[0], 0, -(lo[1] - hi[1])]);
          M.base = null;
        }
      });
      continue;
    }
    if (!edge.has(j * nx + i)) { if (inside([i + 0.5, j + 0.5], solid[0]) && !solid.slice(1).some(h => inside([i + 0.5, j + 0.5], h))) { face(a, b, e); face(a, e, f); } continue; }
    const cut = clipRing(key, i, j, i + 1, j + 1); if (!cut.length) continue;
    for (const lower of [true, false]) {        // split along the square's diagonal
      const half = []; cut.forEach((p, k) => { const q = cut[(k + 1) % cut.length], dp = ((p[0] - i) - (p[1] - j)) * (lower ? 1 : -1), dq = ((q[0] - i) - (q[1] - j)) * (lower ? 1 : -1);
        if (dp >= 0) half.push(p); if (dp >= 0 !== dq >= 0) { const t = dp / (dp - dq); half.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } });
      const pts = half.filter((p, k) => dist(p, half[(k + 1) % half.length]) > 1e-6); if (pts.length < 3) continue;
      for (const [x, y, z] of T.ShapeUtils.triangulateShape(pts.map(p => new T.Vector2(p[0], p[1])), [])) face(pts[x], pts[y], pts[z]);
    }
  }
}

// A round piece (dome on its drum) turned from a measured profile; see scripts/landmarks.py.
function turned(M, d, id, L) {
  const n = 40, pt = (k, r) => [L.cx + r * Math.cos(k / n * 2 * Math.PI), L.cy + r * Math.sin(k / n * 2 * Math.PI)], S = STYLES[d.style];
  for (let i = 1; i < L.profile.length; i++) {
    const [r0, h0] = L.profile[i - 1], [r1, h1] = L.profile[i], run = r1 - r0, rise = h0 - h1, wall = rise > 2.5 * run, len = Math.hypot(run, rise) || 1;
    M.base = wall ? h1 : null;
    for (let k = 0; k < n; k++) {
      const a = pt(k, r1), b = pt(k + 1, r1), c = pt(k + 1, r0), e = pt(k, r0), nn = j => [Math.cos(j / n * 2 * Math.PI) * rise / len, run / len, -Math.sin(j / n * 2 * Math.PI) * rise / len], hint = nn(k + 0.5);
      const u0 = Math.round(2 * Math.PI * r1 / S.bay) * k / n, u1 = Math.round(2 * Math.PI * r1 / S.bay) * (k + 1) / n, mat = wall ? 'wall_' + d.style : 'roof_metal', col = wall ? d.wallCol : d.roofCol;
      M.tri(mat, P(a, h1), P(b, h1), P(c, h0), [u0, h1 / d.floorH], [u1, h1 / d.floorH], [u1, h0 / d.floorH], col, id, d.quality, hint, nn(k), nn(k + 1), nn(k + 1));
      M.tri(mat, P(a, h1), P(c, h0), P(e, h0), [u0, h1 / d.floorH], [u1, h0 / d.floorH], [u0, h0 / d.floorH], col, id, d.quality, hint, nn(k), nn(k + 1), nn(k));
    }
  }
  M.base = null;
}

// Soft shade on the ground around a building.
function contact(M, ring, id) {
  const n = ring.length, w = 3.5, white = new T.Color(1, 1, 1);
  const off = ring.map((b, i) => {
    const a = ring[(i + n - 1) % n], c = ring[(i + 1) % n], l1 = dist(a, b) || 1, l2 = dist(b, c) || 1;
    const n1 = [(b[1] - a[1]) / l1, -(b[0] - a[0]) / l1], n2 = [(c[1] - b[1]) / l2, -(c[0] - b[0]) / l2];
    let x = n1[0] + n2[0], y = n1[1] + n2[1]; const L = Math.hypot(x, y) || 1; x /= L; y /= L;
    const k = w * Math.min(1.6, 1 / Math.max(0.3, x * n1[0] + y * n1[1])); return [b[0] + x * k, b[1] + y * k];
  });
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; const was = M.liftOf; M.liftOf = onGround; M.quad('contact', P(ring[i], 0.12), P(ring[j], 0.12), P(off[j], 0.12), P(off[i], 0.12), [0, 0], [0, 0], [0, 1], [0, 1], white, id, 0, UP); M.liftOf = was; }
}

function building(M, f, ring, holes, d, id, rec) {
  if (d.minH < 0.5) contact(M, ring, id);
  if (rec && f.tags.building !== 'roof') return rec.t === 'levels' ? levelRoof(M, ring, holes, d, id, rec) : surfaceRoof(M, ring, holes, d, id, rec);
  const shape = d.shape;
  let topAt = () => d.wallTop;
  if (shape === 'skillion') {
    const dir = num(f.tags['roof:direction']);
    let ux, uy;
    if (!isNaN(dir)) { const r = dir * Math.PI / 180; ux = Math.sin(r); uy = Math.cos(r); }
    else { let bi = 0, bl = 0; for (let i = 0; i < ring.length; i++) { const L = dist(ring[i], ring[(i + 1) % ring.length]); if (L > bl) { bl = L; bi = i; } }
      const a = ring[bi], b = ring[(bi + 1) % ring.length]; ux = (b[1] - a[1]) / bl; uy = -(b[0] - a[0]) / bl; }
    const pr = ring.map(p => p[0] * ux + p[1] * uy), lo = Math.min(...pr), hi = Math.max(...pr);
    topAt = p => d.wallTop + d.roofH * (1 - ((p[0] * ux + p[1] * uy) - lo) / (hi - lo || 1));
  }
  if (f.tags.building === 'roof') {
    // Canopies (petrol stations, carports): a slab on thin air.
    const top = d.wallTop + d.roofH, bottom = top - 0.4;
    flatTop(M, ring, holes, () => top, 'roof_flat', d.roofCol, id, d.quality);
    flatTop(M, ring, holes, () => bottom, 'roof_flat', d.roofCol, id, d.quality, DOWN);
    walls(M, ring, { ...d, minH: bottom, floorH: 0.4, storefront: false, style: 'concrete' }, id, () => top);
    return;
  }
  walls(M, ring, d, id, topAt);
  for (const h of holes) walls(M, h, { ...d, storefront: false }, id, topAt);
  if (d.minH > 0.5) flatTop(M, ring, holes, () => d.minH, 'roof_flat', d.roofCol, id, d.quality, DOWN);
  if (shape === 'flat' || holes.length) flatTop(M, ring, holes, () => d.wallTop, d.roofMat, d.roofCol, id, d.quality);
  else if (shape === 'skillion') flatTop(M, ring, [], topAt, d.roofMat, d.roofCol, id, d.quality, UP, 4);
  else if ((shape === 'gabled' || shape === 'hipped') && ring.length === 4) pitched(M, ring, d, id, f.tags['roof:orientation'] === 'across');
  else profileRoof(M, ring, d, id);
}

// ---------- trees ----------
function scatterWoods(woods, box, out) {
  const [S, W, N, E] = box, x0 = toX(W), x1 = toX(E), y0 = toY(S), y1 = toY(N), step = 9;
  for (const r of woods) {
    let mnx = Infinity, mny = Infinity, mxx = -Infinity, mxy = -Infinity;
    for (const p of r) { mnx = Math.min(mnx, p[0]); mny = Math.min(mny, p[1]); mxx = Math.max(mxx, p[0]); mxy = Math.max(mxy, p[1]); }
    for (let gx = Math.floor(Math.max(x0, mnx) / step); gx * step < Math.min(x1, mxx); gx++)
      for (let gy = Math.floor(Math.max(y0, mny) / step); gy * step < Math.min(y1, mxy); gy++) {
        const h = hashOf(gx * 73856093 ^ gy * 19349663), x = (gx + (h % 1000) / 1000) * step, y = (gy + ((h >>> 10) % 1000) / 1000) * step;
        if (x < x0 || x >= x1 || y < y0 || y >= y1 || !inside([x, y], r)) continue;
        out.push([x, y, 1.3 + (h >>> 20) % 8 / 10]);
        if (out.length > 6000) return;
      }
  }
}

// ---------- one cell ----------
// lidar: optional { dataset, buildings: { key: record } } from data/derived/lidar/<cell>.json
// landmarks: hand-built models (landmarks/index.js) whose mapped buildings are left out here
export function buildCell(parsed, box, lidar = null, landmarks = []) {
  const { roads, woods } = parsed, keys = new Set(landmarks.flatMap(l => l.keys || [])), gone = parsed.feats.filter(f => keys.has(f.key));
  const outlines = landmarks.flatMap(l => l.outlines || []), near = (p, l) => l.clear && Math.hypot(p[0] - l.at[0], p[1] - l.at[1]) < l.clear, covered = p => landmarks.some(l => (l.gone || []).some(([x, y, r]) => Math.hypot(p[0] - x, p[1] - y) < r)) || gone.some(g => inside(p, g.outer)) || outlines.some(r => inside(p, r));
  const feats = parsed.feats.filter(f => { const c = centroid(f.outer); return !gone.includes(f) && !covered(c) && !landmarks.some(l => near(c, l) && (f.part || l.clear < 50)); });
  const trees = parsed.trees.filter(t => !covered(t) && !landmarks.some(l => l.clear < 50 && near(t, l)));
  const M = new Mesher(), meta = [];
  const dDown = p => Math.hypot(p[0], p[1]);
  const parts = feats.filter(f => f.part);
  // An outline that has building:part pieces inside it is drawn by its parts instead.
  // Parts borrow the outline's name, type and materials when they don't have their own.
  const INHERIT = ['name', 'building', 'building:material', 'building:colour', 'roof:colour', 'roof:material', 'addr:housenumber', 'addr:street'];
  const flown = lidar?.flown ? `, flown ${lidar.flown[0] === lidar.flown[1] ? lidar.flown[0] : lidar.flown.join(' to ')}` : '';
  const recs = new Map();
  for (const f of feats) { const o = lidar?.overrides?.[f.key], r = lidar?.buildings[f.key]; if (o) recs.set(f, { ...o, t: 'levels' }); else if (r) recs.set(f, { ...r, src: `measured by USGS 3DEP lidar (${lidar.dataset}${flown})${r.mast_left_out_m ? `; a mast up to ${r.mast_left_out_m} m is left out` : ''}` }); }
  const replaced = new Set();
  for (const f of feats) if (!f.part) for (const p of parts) {
    if (inside(centroid(p.outer), f.outer)) {
      if (recs.has(f) && recs.get(f).t !== 'absent') { replaced.add(p); continue; }   // lidar already has the whole shape
      replaced.add(f);
      for (const k of INHERIT) if (f.tags[k] && !p.tags[k]) p.tags = { ...p.tags, [k]: f.tags[k] };
      p.osmOutline = p.osmOutline || f;
    }
  }
  for (const f of feats) {
    const t = f.tags;
    if (/gateway arch/i.test(t.name || '')) continue;                 // drawn separately from its published shape
    if (replaced.has(f)) continue;
    let ring = simplify(f.outer); if (ring.length < 3) continue;
    if (area(ring) < 0) ring.reverse();
    const holes = f.holes.map(simplify).filter(h => h.length >= 3).map(h => area(h) > 0 ? h.reverse() : h);
    let rec = recs.get(f); const unseen = rec?.t === 'absent' ? rec.why : ''; if (unseen) rec = null;
    const d = describe(f, ring, dDown(ring[0]), rec);
    if (unseen) d.heightSrc += `. Not measured by lidar: ${unseen}`;
    if (rec && lidar.round?.[f.key]) { rec.round = lidar.round[f.key]; d.wallTop = rec.round.profile[0][1]; d.shapeSrc += `; ${rec.round.what} turned from ${rec.round.points} lidar points`; }
    if (rec?.quality) d.quality = rec.quality;
    if (rec) d.shape = rec.t === 'surface' ? 'lidar surface' : rec.layers.length > 1 ? `flat, ${rec.layers.length} levels` : 'flat';
    const id = meta.length;
    meta.push({ found: t.found ? [(LAT0 + ring[0][1] / KY).toFixed(5), (LON0 + ring[0][0] / KX).toFixed(5)] : null, osm: f.osm, osmId: f.osmId || f.id, name: t.name, type: d.type, height: d.wallTop + d.roofH, heightSrc: d.heightSrc,
      shape: d.shape, shapeSrc: d.shapeSrc, style: d.style, styleSrc: d.styleSrc, quality: d.quality,
      address: [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ') });
    const [stand, low] = standing(ring); M.liftOf = d.minH > 0.5 && !rec ? () => stand : p => p[1] <= 0.02 ? low - 0.4 : stand;
    try { building(M, f, ring, holes, d, id, rec); } catch (err) { console.warn('skipped building', f.id, err); }
  }
  M.liftOf = onGround;
  const { streets, lanes, parked } = buildRoads(M, roads, lidar?.roads, dDown([(toX(box[1]) + toX(box[3])) / 2, (toY(box[0]) + toY(box[2])) / 2]) < 2600);
  const treePts = trees.slice(), solid = feats.filter(f => f.tags.building !== 'roof' && !replaced.has(f) && !(parseFloat(f.tags.min_height) > 2)).map(f => f.outer);
  // Trees seen by lidar, unless one is mapped at the same spot.
  const taken = new Set(treePts.flatMap(([x, y]) => [0, 1].flatMap(i => [0, 1].map(j => Math.floor(x / 6 + i / 2) + '_' + Math.floor(y / 6 + j / 2)))));
  for (const [x, y, h] of lidar?.trees || []) if (!taken.has(Math.floor(x / 6) + '_' + Math.floor(y / 6)) && !covered([x, y]) && !landmarks.some(l => l.clear < 50 && near([x, y], l))) treePts.push([x, y, Math.min(2.6, h / 7.6)]);
  scatterWoods(woods, box, treePts);
  return { geometries: M.geometries(), meta, trees: treePts, streets, lanes, parked, walls: solid };
}
