// Weather you can pick: clear, cloudy, fog, rain, storm, snow. Falling drops and flakes live in a box that moves with the camera.
import * as T from 'three';

export const WEATHER = {
  clear: { sun: 1, sky: 1, cloud: .55, haze: 1, wet: 0, snow: 0, fall: 0, grey: 0 },
  cloudy: { sun: .38, sky: 1.05, cloud: 1.6, haze: 1.5, wet: 0, snow: 0, fall: 0, grey: .55 },
  fog: { sun: .22, sky: 1.05, cloud: 1.3, haze: 26, wet: .3, snow: 0, fall: 0, grey: .8 },
  rain: { sun: .16, sky: .85, cloud: 2.2, haze: 4.5, wet: 1, snow: 0, fall: 1, grey: .85 },
  storm: { sun: .05, sky: .55, cloud: 2.6, haze: 6, wet: 1, snow: 0, fall: 1.7, grey: .95, bolts: true },
  snow: { sun: .3, sky: 1.1, cloud: 1.8, haze: 5, wet: 0, snow: 1, fall: -1, grey: .8 },
};
export class Weather {
  constructor(scene) {
    this.name = 'clear'; this.w = WEATHER.clear; this.flash = 0; const N = 9000, p = new Float32Array(N * 4 * 3), c = new Float32Array(N * 4 * 2), s = new Float32Array(N * 4), ix = new Uint32Array(N * 6); for (let i = 0; i < N; i++) { const x = Math.random(), y = Math.random(), z = Math.random(), q = Math.random(); for (let k = 0; k < 4; k++) { p.set([x, y, z], (i * 4 + k) * 3); c.set([k === 0 || k === 3 ? -1 : 1, k < 2 ? 0 : 1], (i * 4 + k) * 2); s[i * 4 + k] = q; } ix.set([0, 1, 2, 0, 2, 3].map(k => i * 4 + k), i * 6); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('corner', new T.BufferAttribute(c, 2)); g.setAttribute('seed', new T.BufferAttribute(s, 1)); g.setIndex(new T.BufferAttribute(ix, 1));
    this.u = { time: { value: 0 }, snow: { value: 0 }, amt: { value: 0 }, tint: { value: new T.Color(0xbfcbd8) }, move: { value: new T.Vector3() } };
    this.mat = new T.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: T.DoubleSide, vertexShader: `attribute vec2 corner; attribute float seed; uniform float time, snow, amt; varying float a; varying vec2 q;
      void main() { q = corner; vec3 B = vec3(46.0, 34.0, 46.0); float fall = mix(21.0 + seed * 7.0, 1.7 + seed * 1.1, snow); vec3 p = position * B; p.y -= time * fall; p.x += mix(time * 2.2, sin(time * 0.7 + seed * 40.0) * 1.4 + time * 0.9, snow); p.z += snow * cos(time * 0.6 + seed * 31.0) * 1.2; p = mod(p - cameraPosition, B) - B * 0.5; vec3 w = p + cameraPosition; vec3 v = normalize(p), side = normalize(cross(v, vec3(0.10 * (1.0 - snow), 1.0, 0.0)));
        if (snow > 0.5) { vec3 up = cross(side, v); w += (side * corner.x + up * (corner.y * 2.0 - 1.0)) * (0.018 + 0.022 * seed); } else w += side * corner.x * 0.006 + vec3(0.10, 1.0, 0.0) * corner.y * (0.55 + 0.5 * seed); a = step(seed, amt) * smoothstep(0.6, 2.0, length(p)) * (1.0 - smoothstep(17.0, 23.0, length(p))); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: 'uniform vec3 tint; uniform float snow; varying float a; varying vec2 q; void main() { float k = snow > 0.5 ? 1.0 - smoothstep(0.4, 1.0, length(vec2(q.x, q.y * 2.0 - 1.0))) : 0.30 * (1.0 - abs(q.x)) * sin(q.y * 3.14159); if (a * k < 0.01) discard; gl_FragColor = vec4(tint, a * k); }' });
    this.mesh = new T.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 50; this.mesh.visible = false; scene.add(this.mesh);
  }
  set(name) { this.name = name; this.w = WEATHER[name]; this.mesh.visible = !!this.w.fall; this.u.snow.value = this.w.fall < 0 ? 1 : 0; this.u.amt.value = Math.min(1, Math.abs(this.w.fall) * .62); }
  update(dt, t) { this.u.time.value = t % 900; if (this.w.bolts) { if (Math.random() < dt * .14) this.flash = 1; } this.flash = Math.max(0, this.flash - dt * (Math.random() * 6 + 1.5)); }
}
