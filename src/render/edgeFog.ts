import * as THREE from 'three';

/**
 * Where the built map ends: the city's own warm air, grown thick. Not a bank with a top and a lit face: one field of
 * haze whose thickness rises smoothly from nothing to whole and falls off with height as air does (most of it under
 * 140 m, a trace of it to a kilometre). So:
 *  - its line follows no square: it comes into the map in broad bays, stands off from every named place near the
 *    map's side, and is whole just past the side, where the plain ground begins;
 *  - along the ground it closes a view within a few hundred metres, and a car driven out fades into it evenly:
 *    nothing in it is lit apart from the rest, so nothing stands in it as a shape;
 *  - from a roof it lies low round the city's rim, and tall things stand out of it;
 *  - from the highest view the city's rim sinks into it by degrees.
 * Its light is the sun's gold, deepening to orange where the view runs toward the sun; the passes that draw it may
 * carry it on into the sky's own colour at that bearing (sky.ts), so it meets the sky without a line.
 *
 * Followed along each pixel's ray in eight stretches that lengthen away from the eye; the height's part of each is
 * exact, the plan's part is read once a stretch. No texture: the plan is sums of sines. A full-screen pass that
 * already reads the depth carries it (sky.ts's air in the redesign, ./edgeFade.ts in the plain app); a ray that
 * begins and ends in the middle of the city costs two reads of the plan.
 */
export const EDGE_FOG = /* glsl */ `
uniform vec4 uFogBox;      // the map's sides: min x, min z, max x, max z (m)
uniform float uFogK;       // extinction at the ground where the haze is whole (1/m); 0: none
uniform vec3 uFogCol;      // its colour (linear)
uniform vec3 uFogSun;      // the way to the sun
uniform vec2 uFogKeep[12]; // the named places it stands off from (x, z)
uniform float uFogKeepN;   // how many of them
// metres past the rounded square that the map's sides touch at their middles (negative: inside)
float fogPast(vec2 xz) {
  vec2 h = 0.5 * (uFogBox.zw - uFogBox.xy), q = abs(xz - 0.5 * (uFogBox.xy + uFogBox.zw)) / h;
  return (pow(q.x * q.x * q.x + q.y * q.y * q.y, 1.0 / 3.0) - 1.0) * min(h.x, h.y);
}
// how much of the haze a place has: 0 in the city, 1 where it is whole. Its line is no square's: it comes into the
// map in bays up to 520 m deep and two to four kilometres across, and thickens over 660 m. Round each named place
// (uFogKeep) it stands off, clear to 380 m and back to itself by 700 m. Past the map's own side it is always
// whole within 170 m: the plain ground out there is never seen half veiled
float fogShare(vec2 xz) {
  float bay = 0.6 * (0.5 + 0.5 * sin(xz.x * 0.0031 + 0.9) * sin(xz.y * 0.0027 + 2.3)) + 0.4 * (0.5 + 0.5 * sin((xz.x + xz.y) * 0.0017 + 4.1) * sin((xz.x - xz.y) * 0.0021 + 1.3));
  float e = smoothstep(-280.0, 380.0, fogPast(xz) + 520.0 * bay);
  if (e > 0.0) for (int i = 0; i < 12; i++) { if (float(i) < uFogKeepN) e *= smoothstep(380.0, 700.0, distance(xz, uFogKeep[i])); }
  float out_ = max(max(uFogBox.x - xz.x, xz.x - uFogBox.z), max(uFogBox.y - xz.y, xz.y - uFogBox.w));
  e = max(e, smoothstep(-30.0, 170.0, out_));
  return e * e;
}
// the haze's two layers along a stretch of ray from height ya to yb, len metres long: the low one's and the veil's optical depth at full share
float fogColumn(float ya, float yb, float len) {
  ya = max(ya, 0.0); yb = max(yb, 0.0);
  float dy = yb - ya;
  float low = abs(dy) > 0.5 ? (exp(-ya / 140.0) - exp(-yb / 140.0)) * 140.0 / dy : exp(-ya / 140.0);
  float veil = abs(dy) > 0.5 ? (exp(-ya / 1100.0) - exp(-yb / 1100.0)) * 1100.0 / dy : exp(-ya / 1100.0);
  return (low + 0.008 * veil) * len;
}
/** the share of the haze between the camera and what is \`dist\` metres along \`dir\` (x); y is 1 (kept for the passes' sake); \`j\`: this pixel's jitter, 0 to 1 */
vec2 edgeFog(vec3 cam, vec3 dir, float dist, float j) {
  if (uFogK <= 0.0) return vec2(0.0, 1.0);
  float t1 = min(dist, 16000.0);
  // (the city is a rounded square: a ray with both ends well inside it never leaves it)
  if (fogPast(cam.xz) < -800.0 && fogPast(cam.xz + dir.xz * t1) < -800.0) return vec2(0.0, 1.0);
  // (above three kilometres there is none: only the part of a ray under that)
  float t0 = 0.0;
  if (cam.y > 3000.0) { if (dir.y >= -1e-4) return vec2(0.0, 1.0); t0 = (cam.y - 3000.0) / -dir.y; }
  if (dir.y > 1e-4) t1 = min(t1, (3000.0 - cam.y) / dir.y);
  if (t1 <= t0) return vec2(0.0, 1.0);
  float od = 0.0, a = t0, span = t1 - t0;
  for (int i = 1; i <= 8; i++) {
    float u = float(i) / 8.0, b = t0 + span * u * u;
    float share = fogShare(cam.xz + dir.xz * mix(a, b, 0.25 + 0.5 * j));
    if (share > 0.0) od += share * fogColumn(cam.y + dir.y * a, cam.y + dir.y * b, b - a);
    a = b;
  }
  return vec2(1.0 - exp(-uFogK * od), 1.0);
}
// its light: the sun's gold, deeper and brighter where the view runs toward the sun; seen from above it is lit
// from above and stands against the ground, a deeper gold than along the horizon
vec3 edgeFogColour(vec3 dir, float lit) {
  float s = max(dot(dir, uFogSun), 0.0), s2 = s * s;
  return uFogCol * lit * mix(vec3(0.94), vec3(1.5, 1.22, 0.9), s2 * s2) * mix(0.66, 1.0, smoothstep(-0.45, 0.02, dir.y));
}
`;

/** extinction at the ground where the haze is whole (1/m): through its whole depth from above it lets a thirtieth of the ground show */
export const EDGE_FOG_K = 1 / 45;
const DAY_GOLD = new THREE.Color(0xe8bf82), NIGHT_AMBER = new THREE.Color(0x5a3519);

/** the uniforms; `bounds` null: none of it (until the map is known) */
export function edgeFogUniforms(bounds: [number, number, number, number] | null): [string, THREE.Uniform][] {
  return [
    ['uFogBox', new THREE.Uniform(new THREE.Vector4(...(bounds ?? [-1e7, -1e7, 1e7, 1e7])))],
    ['uFogK', new THREE.Uniform(bounds ? EDGE_FOG_K : 0)],
    ['uFogCol', new THREE.Uniform(DAY_GOLD.clone())],
    ['uFogSun', new THREE.Uniform(new THREE.Vector3(0, 1, 0))],
    ['uFogKeep', new THREE.Uniform(Array.from({ length: 12 }, () => new THREE.Vector2(1e7, 1e7)))],
    ['uFogKeepN', new THREE.Uniform(0)],
  ];
}

/** gives an effect's uniforms the haze round a map (`bounds`) */
export function setEdgeFogBounds(u: Map<string, THREE.Uniform>, bounds: [number, number, number, number]) {
  (u.get('uFogBox')!.value as THREE.Vector4).set(...bounds);
  u.get('uFogK')!.value = EDGE_FOG_K;
}

/** the named places the haze stands off from: those within reach of it (850 m of the map's side), 12 at most, nearest the side first */
export function setEdgeFogKeep(u: Map<string, THREE.Uniform>, bounds: readonly number[], places: readonly (readonly [number, number])[]) {
  const side = (p: readonly [number, number]) => Math.min(p[0] - bounds[0], bounds[2] - p[0], p[1] - bounds[1], bounds[3] - p[1]);
  const near = places.filter((p) => side(p) < 850).sort((a, b) => side(a) - side(b)).slice(0, 12);
  const slots = u.get('uFogKeep')!.value as THREE.Vector2[];
  near.forEach((p, i) => slots[i].set(p[0], p[1]));
  u.get('uFogKeepN')!.value = near.length;
}

/**
 * Its colour now: the look's golden light by day, brought to the brightness of its own haze (`haze`, linear), and a
 * dark amber at night (the city's light in it), never grey.
 */
export function edgeFogColour(out: THREE.Color, haze: THREE.Color, night: number) {
  const lum = 0.2126 * haze.r + 0.7152 * haze.g + 0.0722 * haze.b, gold = 0.2126 * DAY_GOLD.r + 0.7152 * DAY_GOLD.g + 0.0722 * DAY_GOLD.b;
  return out.copy(DAY_GOLD).multiplyScalar(Math.max(0.2, lum / gold)).lerp(NIGHT_AMBER, night);
}
