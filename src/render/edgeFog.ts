import * as THREE from 'three';

/**
 * Where the built map ends: nothing ends. The ground goes on past the map's sides as greater Milan's own streets,
 * roofs and fields (./world/farCity.ts), and the air over it is the city's air, in two layers:
 *  - a ground mist that lies round the map's rim and out over the plain, 12 m deep. Along the ground it closes a
 *    view within a few hundred metres, so a car driven out fades into it evenly; from a roof it lies low and tall
 *    things stand out of it; from high above one looks down through its 12 m and it is a thin veil over streets
 *    that carry on, never a sheet. Its line follows no square: it comes into the map in broad bays, stands off from
 *    every named place near the map's side, and out on the plain it lies in banks with clear ground between;
 *  - the haze of distance, 900 m deep, thickening away from the city's centre: the far ground dissolves into it by
 *    degrees on every side, toward the horizon from an oblique view and toward the frame's rim from a steep one,
 *    and the centre under the camera stays clear.
 * Their light is the sun's gold, deepening to orange where the view runs toward the sun; the passes that draw it may
 * carry it on into the sky's own colour at that bearing (sky.ts), so it meets the sky without a line.
 *
 * Followed along each pixel's ray in eight stretches that lengthen away from the eye; the height's part of each is
 * exact, the plan's part is read once a stretch. No texture: the plan is sums of sines. A full-screen pass that
 * already reads the depth carries it (sky.ts's air in the redesign, ./edgeFade.ts in the plain app); a ray that
 * begins and ends in the middle of the city, under the haze's reach, costs two reads of the plan.
 */
export const EDGE_FOG = /* glsl */ `
uniform vec4 uFogBox;      // the map's sides: min x, min z, max x, max z (m)
uniform float uFogK;       // the mist's extinction at the ground where it is whole (1/m); 0: none
uniform vec3 uFogCol;      // its colour (linear)
uniform vec3 uFogSun;      // the way to the sun
uniform vec2 uFogKeep[12]; // the named places it stands off from (x, z)
uniform float uFogKeepN;   // how many of them
uniform float uFogHaze;    // the haze of distance: its extinction at the ground where it is whole (1/m)
uniform vec2 uFogBank;     // the mist's depth (m), and 1 where nothing is drawn past the map: no clear ground between banks, whole to the edge of sight
const float HAZE_DEEP = 900.0;
// metres past the rounded square that the map's sides touch at their middles (negative: inside)
float fogPast(vec2 xz) {
  vec2 h = 0.5 * (uFogBox.zw - uFogBox.xy), q = abs(xz - 0.5 * (uFogBox.xy + uFogBox.zw)) / h;
  return (pow(q.x * q.x * q.x + q.y * q.y * q.y, 1.0 / 3.0) - 1.0) * min(h.x, h.y);
}
// how much of the mist a place has: 0 in the city, 1 where it is whole. Its line is no square's: it comes into the
// map in bays up to 520 m deep and two to four kilometres across, and thickens over 660 m. Round each named place
// (uFogKeep) it stands off, clear to 380 m and back to itself by 700 m. From a kilometre past the map it breaks
// into banks, a third of the plain under them, and is gone by nine kilometres.
float fogShare(vec2 xz, float past) {
  float bay = 0.6 * (0.5 + 0.5 * sin(xz.x * 0.0031 + 0.9) * sin(xz.y * 0.0027 + 2.3)) + 0.4 * (0.5 + 0.5 * sin((xz.x + xz.y) * 0.0017 + 4.1) * sin((xz.x - xz.y) * 0.0021 + 1.3));
  float e = smoothstep(-280.0, 380.0, past + 520.0 * bay);
  if (e <= 0.0) return 0.0;
  for (int i = 0; i < 12; i++) { if (float(i) < uFogKeepN) e *= smoothstep(380.0, 700.0, distance(xz, uFogKeep[i])); }
  // (its body is uneven everywhere, a fifth thinner here and thicker there; the banks further out)
  float wisp = sin(xz.x * 0.0113 + 1.7 * sin(xz.y * 0.0041)) * sin(xz.y * 0.0097 + 1.3 * sin(xz.x * 0.0052 + 2.0));
  float bank = smoothstep(-0.25, 0.55, sin(xz.x * 0.00113 + 2.1 + 1.4 * sin(xz.y * 0.00071)) * sin(xz.y * 0.00127 + 0.6 + 1.2 * sin(xz.x * 0.00083 + 1.0)));
  float outer = smoothstep(900.0, 2600.0, past);
  e *= (1.0 + 0.22 * wisp) * mix(mix(1.0, bank, outer) * (1.0 - smoothstep(4500.0, 9000.0, past)), 1.0, uFogBank.y);
  return e * e;
}
// a layer \`deep\` metres deep along a stretch of ray from height ya to yb: its mean density there (1 at the ground)
float fogColumn(float ya, float yb, float deep) {
  ya = max(ya, 0.0); yb = max(yb, 0.0);
  float dy = yb - ya;
  return abs(dy) > 0.5 ? (exp(-ya / deep) - exp(-yb / deep)) * deep / dy : exp(-ya / deep);
}
/** how much of the mist and the haze lies between the camera and what is \`dist\` metres along \`dir\` (x), and the haze's share of it (y); \`j\`: this pixel's jitter, 0 to 1 */
vec2 edgeFog(vec3 cam, vec3 dir, float dist, float j) {
  if (uFogK <= 0.0) return vec2(0.0, 1.0);
  float t1 = min(dist, 26000.0);
  // (the city is a rounded square: a ray with both ends well inside it never leaves it)
  if (fogPast(cam.xz) < -800.0 && fogPast(cam.xz + dir.xz * t1) < -800.0) return vec2(0.0, 1.0);
  // (above four kilometres there is none: only the part of a ray under that)
  float t0 = 0.0;
  if (cam.y > 4000.0) { if (dir.y >= -1e-4) return vec2(0.0, 1.0); t0 = (cam.y - 4000.0) / -dir.y; }
  if (dir.y > 1e-4) t1 = min(t1, (4000.0 - cam.y) / dir.y);
  if (t1 <= t0) return vec2(0.0, 1.0);
  float mist = 0.0, haze = 0.0, a = t0, span = t1 - t0;
  for (int i = 1; i <= 8; i++) {
    float u = float(i) / 8.0, b = t0 + span * u * u;
    vec2 at = cam.xz + dir.xz * mix(a, b, 0.25 + 0.5 * j);
    float past = fogPast(at), ya = cam.y + dir.y * a, yb = cam.y + dir.y * b;
    if (past > -800.0) {
      // (the mist lies under nine times its depth: a stretch that passes above it reads no plan)
      if (min(ya, yb) < 9.0 * uFogBank.x) { float share = fogShare(at, past); if (share > 0.0) mist += share * fogColumn(ya, yb, uFogBank.x) * (b - a); }
      haze += smoothstep(-800.0, 9000.0, past) * fogColumn(ya, yb, HAZE_DEEP) * (b - a);
    }
    a = b;
  }
  float od = uFogK * mist + uFogHaze * haze;
  return vec2(1.0 - exp(-od), uFogHaze * haze / max(od, 1e-6));
}
// its light: the sun's gold, deeper and brighter where the view runs toward the sun; seen from above it stands
// against the ground and not against the sky's glow, a deeper gold the steeper the view: looked straight down
// through, it tints the ground and does not whiten it
vec3 edgeFogColour(vec3 dir, float lit) {
  float s = max(dot(dir, uFogSun), 0.0), s2 = s * s;
  return uFogCol * lit * mix(vec3(0.94), vec3(1.5, 1.22, 0.9), s2 * s2) * mix(0.22, 1.0, smoothstep(-0.8, 0.02, dir.y));
}
`;

/** the mist's extinction at the ground where it is whole (1/m): a car's view closes in some 300 m, and through its whole depth from above seven eighths of the ground shows */
export const EDGE_FOG_K = 1 / 85;
/** the haze of distance: its extinction at the ground where it is whole (1/m): ground ten kilometres off, seen from two, keeps two thirds of itself */
export const EDGE_HAZE_K = 0.000115;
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
    ['uFogHaze', new THREE.Uniform(EDGE_HAZE_K)],
    ['uFogBank', new THREE.Uniform(new THREE.Vector2(12, 0))],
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

/** where nothing is drawn past the map (the lite tier): the bank as it was before the ground went on, 140 m deep and closed from above, whole to the edge of sight, and no haze of distance over it */
export function setEdgeFogClosed(u: Map<string, THREE.Uniform>) {
  u.get('uFogK')!.value = 1 / 45;
  u.get('uFogHaze')!.value = 0;
  (u.get('uFogBank')!.value as THREE.Vector2).set(140, 1);
}


/**
 * Its colour now: the look's golden light by day, brought to the brightness of its own haze (`haze`, linear), and a
 * dark amber at night (the city's light in it), never grey.
 */
export function edgeFogColour(out: THREE.Color, haze: THREE.Color, night: number) {
  const lum = 0.2126 * haze.r + 0.7152 * haze.g + 0.0722 * haze.b, gold = 0.2126 * DAY_GOLD.r + 0.7152 * DAY_GOLD.g + 0.0722 * DAY_GOLD.b;
  return out.copy(DAY_GOLD).multiplyScalar(Math.max(0.2, lum / gold)).lerp(NIGHT_AMBER, night);
}
