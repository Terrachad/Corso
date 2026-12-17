import * as THREE from 'three';

/**
 * Where the built map ends: a thick, warm fog bank that rises toward the edge. It is clear well inside the city,
 * thickens over the last few hundred metres and is whole at the edge and beyond, so the end of the map, and the far
 * city's stand-ins past it, are never seen from any view: from high over the city the bank lies over the edge like
 * a golden cloud, from a street it closes the far end of the street, and a car driven out into it sees the plain
 * ground round it fade within a few tens of metres. One more step in a full-screen pass that already reads the depth
 * (sky.ts's air in the redesign, ./edgeFade.ts in the plain app): each pixel's ray is followed only over the stretch
 * that can hold fog (past the clear inner box, under the bank's top), twelve reads front to back, no draw of its own.
 * Its outline is ragged and its body billowed by noise, so from above it reads as a bank, not as the map's rectangle.
 */
export const EDGE_FOG = /* glsl */ `
uniform vec4 uFogBox;     // the map's edges: min x, min z, max x, max z (m)
uniform vec4 uFogShape;   // the bank's depth inside the edge (m), its extinction where whole (1/m), its top at the edge and where it starts (m)
uniform vec3 uFogCol;     // its colour (linear), and toward the sun it is lit a little more
uniform vec3 uFogSun;     // the way to the sun
float fogHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float fogNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fogHash(i), fogHash(i + vec2(1.0, 0.0)), f.x), mix(fogHash(i + vec2(0.0, 1.0)), fogHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fogNoise2(vec2 p) { return 0.65 * fogNoise(p) + 0.35 * fogNoise(p * 2.07 + vec2(17.1, 9.2)); }
// (how far past the map's edge, its outline ragged by up to 130 m either way: a bank, never the data's rectangle)
float fogEdge(vec2 xz) {
  float e = max(max(uFogBox.x - xz.x, xz.x - uFogBox.z), max(uFogBox.y - xz.y, xz.y - uFogBox.w));
  return e + (fogNoise2(xz * 0.0028 + 3.1) - 0.5) * 260.0;
}
// the bank's extinction at p (1/m) and how brightly it is lit there (its billows: 0.85 to 1.15)
float fogDensity(vec3 p, out float lit) {
  lit = 1.0;
  float e = fogEdge(p.xz), r = smoothstep(-uFogShape.x, 0.0, e);
  if (r <= 0.0) return 0.0;
  // (thickest at the edge itself; past it, over the plain, it thins to a third, so a car driven out sees the ground
  // round it fade within some sixty metres, while the wall at the edge still closes the view from the city)
  float past = mix(1.0, 0.35, smoothstep(0.0, 120.0, e));
  float billow = fogNoise2(p.xz * 0.0065 + p.y * 0.004 + 7.7);
  float top = mix(uFogShape.w, uFogShape.z, r) * (0.7 + 0.6 * fogNoise(p.xz * 0.0035 + 1.3));
  lit = 0.85 + 0.3 * billow + 0.08 * smoothstep(0.0, top, p.y);
  return uFogShape.y * r * r * r * r * past * (0.55 + 0.9 * billow) * (1.0 - smoothstep(top * 0.5, top, p.y));
}
/** the share of the bank between the camera and what is \`dist\` metres along \`dir\` (x) and how brightly it is lit (y);
 *  \`j\`: this pixel's jitter, 0 to 1 */
vec2 edgeFog(vec3 cam, vec3 dir, float dist, float j) {
  float t0 = 0.0, t1 = min(dist, 12000.0), topMax = uFogShape.z * 1.3;
  // (above the bank's highest top only the part of the ray that comes down into it)
  if (cam.y > topMax) { if (dir.y >= -1e-4) return vec2(0.0, 1.0); t0 = (cam.y - topMax) / -dir.y; }
  if (dir.y > 1e-4) t1 = min(t1, (topMax - cam.y) / dir.y);
  // (from inside the clear box, only from where the ray leaves it: both ends inside, there is no fog between)
  float m = uFogShape.x + 130.0;
  vec4 inner = uFogBox + vec4(m, m, -m, -m);
  if (cam.x > inner.x && cam.x < inner.z && cam.z > inner.y && cam.z < inner.w) {
    float dx = abs(dir.x) > 1e-6 ? dir.x : 1e-6, dz = abs(dir.z) > 1e-6 ? dir.z : 1e-6;
    float tx = max((inner.x - cam.x) / dx, (inner.z - cam.x) / dx), tz = max((inner.y - cam.z) / dz, (inner.w - cam.z) / dz);
    t0 = max(t0, min(tx, tz));
  }
  if (t1 <= t0) return vec2(0.0, 1.0);
  // (front to back: what is left of the view, and the light the bank gives it on the way)
  float T = 1.0, light = 0.0, dt = (t1 - t0) / 12.0, lit;
  for (int i = 0; i < 12; i++) {
    float d = fogDensity(cam + dir * (t0 + dt * (float(i) + j)), lit), a = 1.0 - exp(-d * dt);
    light += T * a * lit; T *= 1.0 - a;
    if (T < 0.002) break;
  }
  float f = 1.0 - T;
  return vec2(f, f > 1e-4 ? light / f : 1.0);
}
vec3 edgeFogColour(vec3 dir, float lit) { float s = max(dot(dir, uFogSun), 0.0); return uFogCol * lit * (0.92 + 0.3 * pow(s, 5.0)); }
`;

/** the bank: how deep inside the edge it starts (m), its extinction where whole (1/m), its top at the edge and at its start (m) */
export const EDGE_FOG_SHAPE = new THREE.Vector4(400, 1 / 20, 420, 30);
const DAY_GOLD = new THREE.Color(0xe8bf82), NIGHT_AMBER = new THREE.Color(0x5a3519);

export function edgeFogUniforms(bounds: [number, number, number, number]): [string, THREE.Uniform][] {
  return [
    ['uFogBox', new THREE.Uniform(new THREE.Vector4(bounds[0], bounds[1], bounds[2], bounds[3]))],
    ['uFogShape', new THREE.Uniform(EDGE_FOG_SHAPE.clone())],
    ['uFogCol', new THREE.Uniform(DAY_GOLD.clone())],
    ['uFogSun', new THREE.Uniform(new THREE.Vector3(0, 1, 0))],
  ];
}

/**
 * The bank's colour now: the look's golden light by day, brought to the brightness of its own haze (`haze`, linear),
 * and a dark amber at night (the city's light in it), never grey.
 */
export function edgeFogColour(out: THREE.Color, haze: THREE.Color, night: number) {
  const lum = 0.2126 * haze.r + 0.7152 * haze.g + 0.0722 * haze.b, gold = 0.2126 * DAY_GOLD.r + 0.7152 * DAY_GOLD.g + 0.0722 * DAY_GOLD.b;
  return out.copy(DAY_GOLD).multiplyScalar(Math.max(0.2, lum / gold)).lerp(NIGHT_AMBER, night);
}
