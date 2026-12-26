// Rooms behind the windows: each pane looks into a box with walls, ceiling lights and furniture, worked out in the shader (no extra geometry).
// The rooms are invented; nothing here shows a real interior.
export const ROOM_GLSL = `
  float rh(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  // p: metres from the room's lower left corner. d: view ray, x along the wall, y up, z into the room. S: width, height, depth. id: which room. shop: 0 home or office, 1 store.
  vec3 roomAt(vec2 p, vec3 d, vec3 S, vec2 id, float lit, float shop) {
    d.z = max(d.z, 0.02); vec3 inv = 1.0 / (abs(d) + 1e-4) * sign(d + 1e-6); float tx = ((d.x > 0.0 ? S.x : 0.0) - p.x) * inv.x, ty = ((d.y > 0.0 ? S.y : 0.0) - p.y) * inv.y, tz = S.z * inv.z, t = min(tx, min(ty, tz)); vec3 h = vec3(p, 0.0) + d * t;
    float a = rh(id), b = rh(id + 3.7), c = rh(id + 9.1); vec3 wall = mix(mix(vec3(0.62, 0.56, 0.46), vec3(0.50, 0.55, 0.58), step(0.5, a)), mix(vec3(0.60, 0.42, 0.32), vec3(0.72, 0.70, 0.64), b), step(0.62, c)), col; float glow = 0.0;
    if (t == ty) { if (d.y > 0.0) { vec2 q = fract(vec2(h.x / 1.7, h.z / 1.9)) - 0.5; float lamp = shop > 0.5 ? step(length(q), 0.13) : step(abs(q.x), 0.30) * step(abs(q.y), 0.12); col = vec3(0.80, 0.78, 0.74); glow = lamp * 3.5; } else col = mix(vec3(0.24, 0.17, 0.11), vec3(0.32, 0.31, 0.30), step(0.5, b)) * (0.8 + 0.2 * step(0.5, fract(h.x * 3.0))); }
    else { bool back = t == tz; float u = back ? h.x : h.z, w = back ? S.x : S.z; col = wall * (back ? 1.0 : 0.8);
      if (shop > 0.5) { float sh = fract(h.y / 0.46), k = floor(h.y / 0.46), j = floor(u / 0.17), r = rh(vec2(j, k) + id * 7.0); if (h.y < S.y * 0.56 && fract(u / 2.6) < 0.80) { vec3 goods = mix(vec3(0.50, 0.44, 0.36), 0.42 + 0.26 * cos(6.2832 * (r + vec3(0.0, 0.33, 0.67))), 0.42 + 0.3 * a); col = sh < 0.09 ? vec3(0.20, 0.15, 0.11) : (sh < 0.30 + r * 0.62 && fract(u / 0.17) < 0.86 ? goods * 0.7 : vec3(0.10, 0.09, 0.08)); } }
      else { float f = step(h.y, 0.75 + 0.5 * rh(id + 1.3)) * step(w * 0.12, u) * step(u, w * (0.45 + 0.4 * a)); col = mix(col, mix(vec3(0.16, 0.12, 0.10), vec3(0.20, 0.27, 0.34), b), f); if (back) { vec2 q = vec2(u - S.x * (0.35 + 0.3 * c), h.y - 1.75); float pic = step(abs(q.x), 0.42) * step(abs(q.y), 0.30); col = mix(col, 0.35 + 0.3 * cos(6.28 * (a + vec3(0.1, 0.4, 0.7))), pic); } } }
    float z = h.z / S.z; vec3 day = col * mix(0.20, 0.04, sqrt(z)), night = col * vec3(1.0, 0.80, 0.56) * mix(0.62, 1.0, z) * (0.75 + 0.5 * a) + vec3(1.0, 0.86, 0.66) * glow; return mix(day, night, lit);
  }
`;
