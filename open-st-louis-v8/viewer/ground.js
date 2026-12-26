// What you stand on: grass, paving and water with real detail close up, blending into the aerial from above.
import * as T from 'three';
import { liftAt, terrain } from './terrain.js';
import { bake, fill, rnd, speckle } from './surfaces.js';
import { DRAPE_GLSL, withDrape } from './textures.js';

const grass = () => bake((g, h, s, W, H) => {
  fill(g, '#71824a', 0, 0, W, H); for (let i = 0; i < 9000; i++) { const x = rnd() * W, y = rnd() * H, a = rnd() * 6.283, L = 7 + rnd() * 16, k = rnd(); g.strokeStyle = `hsl(${74 + k * 22},${26 + k * 16}%,${26 + rnd() * 26}%)`; g.lineWidth = 1.1 + rnd() * 1.3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); g.stroke(); }
}, 512, 512, 200, { grain: 6, relief: .2 }).map;
const pave = () => bake((g, h, s, W, H) => { fill(g, '#808080', 0, 0, W, H); speckle(g, 0, 0, W, H, 26000, 70, 190, .28, 2); speckle(g, 0, 0, W, H, 900, 50, 90, .35, 4); }, 512, 512, 200, { grain: 7 }).map;
// Tileable wavelets: many small sine waves in whole numbers per tile, stored as slopes.
const ripple = () => {
  const N = 256, d = new Uint8Array(N * N * 4), w = []; for (let i = 0; i < 46; i++) { const f = 2 + rnd() * rnd() * 26, a = (rnd() - .5) * 2.6 + Math.PI / 2, kx = Math.round(Math.cos(a) * f), ky = Math.round(Math.sin(a) * f) || 1, k = Math.hypot(kx, ky); w.push([kx, ky, rnd() * 6.283, .75 / Math.pow(k, .55)]); }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let sx = 0, sy = 0; for (const [kx, ky, p, q] of w) { const t = Math.cos((kx * x + ky * y) / N * 6.28318 + p), L = Math.hypot(kx, ky), c = (t > 0 ? Math.pow(t, 1.5) : t) * q; sx += c * kx / L; sy += c * ky / L; } const i = (y * N + x) * 4; d[i] = 127.5 + Math.max(-1, Math.min(1, sx * .42)) * 127; d[i + 1] = 127.5 + Math.max(-1, Math.min(1, sy * .42)) * 127; d[i + 2] = 128; d[i + 3] = 255; }
  const t = new T.DataTexture(d, N, N); t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
};

const near = { value: 0 };   // 1 = standing on the ground, 0 = high above
export const clock = { value: 0 };
export function setNear(v) { near.value = v; }

export function groundMaterial() {
  const m = new T.MeshStandardMaterial({ color: 0xe6e2d9, roughness: 1 }), tex = { g: { value: grass() }, p: { value: pave() } };
  m.onBeforeCompile = s => {
    withDrape(s); Object.assign(s.uniforms, { tGrass: tex.g, tPave: tex.p, uNear: near });
    s.vertexShader = 'varying vec3 vWorld;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = 'varying vec3 vWorld;\nuniform sampler2D tGrass, tPave;\nuniform float uNear;\n' + s.fragmentShader.replace('void main() {', DRAPE_GLSL + `
      vec3 groundAt(vec2 xz, vec3 plain) {
        if (uDrapeOn < 0.5) return plain;
        float d = distance(cameraPosition, vWorld), close = 1.0 - smoothstep(60.0, 520.0, d);
        // Close up the photo only sets the tone: it is read blurred, so its big pixels never show.
        vec3 a = mix(aerialAt(xz, 0.0), aerialAt(xz, 3.2), close);
        float lum = dot(a, vec3(0.2126, 0.7152, 0.0722));
        float green = smoothstep(0.004, 0.030, a.g - max(a.r * 0.93, a.b * 1.02)) ;
        // Shadows baked into the photo are blue and nearly black: make them neutral and lift them, since the model casts its own.
        a = mix(a, lum * vec3(1.05, 1.0, 0.93), smoothstep(-0.004, 0.016, a.b - a.g * 0.97)); a = mix(a, vec3(0.115, 0.115, 0.100), 0.8 * (1.0 - smoothstep(0.015, 0.10, lum))); lum = dot(a, vec3(0.2126, 0.7152, 0.0722));
        // Deep shade inside a green neighbourhood is lawn under trees, not paving.
        vec3 wide = aerialAt(xz, 6.0); green = max(green, smoothstep(0.004, 0.022, wide.g - max(wide.r * 0.95, wide.b * 1.03)) * (1.0 - smoothstep(0.10, 0.17, lum)));
        a = mix(vec3(lum), a, 1.12); a = pow(max(a, vec3(0.0)), vec3(0.80)) * 1.02;
        mat2 r = mat2(0.80, 0.60, -0.60, 0.80);
        vec3 g1 = texture2D(tGrass, xz / 2.6).rgb, g2 = texture2D(tGrass, r * xz / 11.0).rgb, p1 = texture2D(tPave, xz / 2.6).rgb, p2 = texture2D(tPave, r * xz / 13.0).rgb;
        float macro = 0.74 + 0.9 * dot(texture2D(tGrass, r * xz / 71.0).rgb, vec3(0.333)) * 1.6;
        vec3 lawn = mix(g1, g2, 0.35) * macro * clamp(0.62 + lum * 3.2, 0.62, 1.25) * vec3(1.0, 1.0, 0.92);
        vec3 hard = a * (p1 * p2) / 0.0460 * 1.02;
        vec3 fine = mix(hard, lawn, green);
        // From above: the sharp photo, with lawns nudged from grey to green.
        vec3 far = mix(a, mix(a, vec3(0.17, 0.22, 0.09) * (0.55 + lum * 4.5), 0.42), green);
        return mix(far, fine, close);
      }
      void main() {`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = groundAt(vWorld.xz, diffuseColor.rgb);');
  };
  return m;
}

// Water: small waves at five sizes drifting downstream, wind patches, silt, sky reflected more at low angles, and sun glitter.
export const skyLook = { low: { value: new T.Color() }, high: { value: new T.Color() }, sun: { value: new T.Vector3(0, 1, 0) }, glow: { value: new T.Color() } };
export function waterMaterial() {
  const m = new T.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), tex = { value: ripple() };
  m.onBeforeCompile = s => { Object.assign(s.uniforms, { uClock: clock, tWave: tex, skyLow: skyLook.low, skyHigh: skyLook.high, uSun: skyLook.sun, uGlow: skyLook.glow });
    s.vertexShader = 'attribute vec2 uv0; varying vec3 vW; varying float vRiver;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz; vRiver = uv0.x;');
    s.fragmentShader = `varying vec3 vW; varying float vRiver; uniform float uClock; uniform sampler2D tWave; uniform vec3 skyLow, skyHigh, uSun, uGlow;
      vec2 wv(vec2 p) { return texture2D(tWave, p).xy * 2.0 - 1.0; }
      float n1(vec2 p) { return texture2D(tWave, p).x; }
      ` + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 P = vW.xz; float river = vRiver, t = uClock, dist = length(cameraPosition - vW);
      vec2 flow = vec2(0.16, 1.0) * river * 1.5;                       // the Mississippi runs south here
      vec2 Q = P - flow * t, bend = wv(P / 610.0) * 26.0;
      float wind = smoothstep(0.30, 0.72, n1((P + bend) / vec2(430.0, 900.0) + t * 0.0016) * 0.65 + n1((P + bend) / 170.0 - t * 0.003) * 0.35);
      float silt = n1((Q + bend) / vec2(95.0, 520.0)) * 0.6 + n1((Q + bend * 0.5) / vec2(33.0, 210.0)) * 0.4;
      diffuseColor.rgb *= mix(1.0, 0.80 + silt * 0.42, 0.35 + river * 0.65);
      float amp = mix(0.36, 1.0, river) * (0.45 + 0.75 * wind);
      vec2 sl = wv(Q / 2.3 + vec2(t * 0.05, t * 0.21)) * 0.050 * (1.0 - smoothstep(30.0, 160.0, dist))
              + wv(mat2(0.8, 0.6, -0.6, 0.8) * Q / 7.1 - vec2(t * 0.06, t * 0.08)) * 0.062 * (1.0 - smoothstep(110.0, 620.0, dist))
              + wv(mat2(0.95, -0.3, 0.3, 0.95) * Q / 24.0 + vec2(t * 0.02, t * 0.05)) * 0.058 * (1.0 - smoothstep(500.0, 2600.0, dist))
              + wv(mat2(0.6, 0.8, -0.8, 0.6) * Q / 83.0 + t * 0.012) * 0.040 * (1.0 - smoothstep(2200.0, 9000.0, dist))
              + wv(Q / 310.0 + t * 0.004) * 0.022;
      vec3 wn = normalize(vec3(-sl.x * amp * 1.7, 1.0, -sl.y * amp * 1.7));`)
      .replace('#include <opaque_fragment>', `
      vec3 V = normalize(cameraPosition - vW); float nv = max(dot(wn, V), 0.0), F = 0.02 + 0.98 * pow(1.0 - nv, 5.0); F = mix(F, 0.5, smoothstep(0.35, 1.0, F) * 0.35);
      vec3 Rf = reflect(-V, wn); float up = max(Rf.y, 0.0); vec3 skyR = mix(skyLow, skyHigh, pow(smoothstep(0.0, 0.75, up), 0.40)) * 0.95;
      // A little of the wave slope shows as light and dark even straight down.
      outgoingLight *= 1.0 + dot(wn.xz, normalize(uSun.xz)) * 2.6;
      outgoingLight = mix(outgoingLight, skyR, clamp(F * 0.95 + 0.13, 0.0, 1.0));
      vec3 H = normalize(V + uSun); float rough = 0.012 + 0.05 * smoothstep(100.0, 3000.0, dist), ndh = max(dot(wn, H), 0.0);
      outgoingLight += uGlow * pow(ndh, 1.0 / rough * 6.0) * (0.35 + 0.9 * wind) * 1.3;
      #include <opaque_fragment>`); };
  return m;
}

// Water and parking lots from data/derived/ground/<area>.json, cut small enough to follow the ground.
export function groundShapes(data, mats) {
  const out = [], river = terrain.d?.river || [0, 0], make = (list, y, mat, col, uv, wet) => {
    const p = [], u = [], c = [], w = [], l = [], q = new T.Color(); let L = 0, riv = 0;
    const put = (a, b, d) => { for (const k of [a, b, d]) { p.push(k[0], y, -k[1]); u.push(k[0] / uv, k[1] / uv); c.push(q.r, q.g, q.b); w.push(riv, 0); l.push(wet ? (L ?? river[0] * k[1] + river[1]) - .02 : liftAt(k[0], k[1])); } };
    const split = (a, b, d, n) => { const e = [[a, b], [b, d], [d, a]].map(([s, t]) => Math.hypot(t[0] - s[0], t[1] - s[1])), k = e.indexOf(Math.max(...e)); if (wet || e[k] < 5 || n > 16) return put(a, b, d); const [r, s, t] = [[a, b, d], [b, d, a], [d, a, b]][k], m = [(r[0] + s[0]) / 2, (r[1] + s[1]) / 2]; split(r, m, t, n + 1); split(m, s, t, n + 1); };
    list.forEach((f, i) => { const r = f.outer, hs = f.holes || [], all = [...r, ...hs.flat()], V = a => a.map(k => new T.Vector2(...k)); q.set(col(f)); L = f.level; riv = /River/.test(f.name) ? 1 : 0;
      for (const t of T.ShapeUtils.triangulateShape(V(r), hs.map(V))) { let [a, b, d] = t.map(i => all[i]); if ((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]) < 0) [b, d] = [d, b]; split(a, b, d, 0); } });
    if (!p.length) return; const g = new T.BufferGeometry(); for (const [k, a, z] of [['position', p, 3], ['uv', u, 2], ['uv0', w, 2], ['color', c, 3]]) g.setAttribute(k, new T.Float32BufferAttribute(a, z)); g.setAttribute('normal', new T.Float32BufferAttribute(new Float32Array(p.length).map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.userData.lift = new Float32Array(l); g.computeBoundingSphere(); const m = new T.Mesh(g, mat); m.receiveShadow = true; out.push(m); return m;
  };
  make(data.parking || [], .05, mats.lot, () => '#ffffff', 4); const w = make(data.water || [], .05, mats.water, f => /River/.test(f.name) ? '#766a4e' : /pool/i.test(f.name || '') ? '#4a93a8' : '#42564a', 9, true); if (w) w.name = 'water'; return out;
}
