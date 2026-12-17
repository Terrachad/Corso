import * as THREE from 'three';

/**
 * Where the built map ends: a thick, warm fog bank. Seen from above it is a sea of golden cloud round the city, not a
 * frame: its outline is a rounded, warped closed curve (a superellipse set well inside the map's sides, the corners
 * fogged early, pushed in and out by noise kilometres across into bays and headlands), it thins toward the city over
 * some 700 m, with low tongues of it lying in the streets further in, and its top rises and falls between about 150
 * and 500 m, lit on the side toward the sun. Past the map's edge it thins in patches over the far city's stand-ins.
 * From a street it closes the far end of the street; a car driven out into it sees the ground round it fade.
 *
 * The bank's plan (how far past its outline a place lies, its top, its tongues, its billows) is drawn once into a small
 * texture over the map and round it (bakeEdgeFog); a full-screen pass that already reads the depth (sky.ts's air in
 * the redesign, ./edgeFade.ts in the plain app) follows each pixel's ray under the bank's top, twelve reads of that
 * texture front to back, no draw of its own.
 */
export const EDGE_FOG = /* glsl */ `
uniform vec4 uFogBox;      // the map's edges: min x, min z, max x, max z (m)
uniform sampler2D uFogField; // the bank's plan: past its outline (r), its top (g), its tongues (b), its billows (a)
uniform vec4 uFogFieldBox; // where that plan lies: min x, min z, and one over its width and depth
uniform float uFogK;       // extinction where the bank is whole (1/m)
uniform vec3 uFogCol;      // its colour (linear)
uniform vec3 uFogSun;      // the way to the sun
vec4 fogPlan(vec2 xz) { return texture2D(uFogField, (xz - uFogFieldBox.xy) * uFogFieldBox.zw); }
float fogRect(vec2 xz) { return max(max(uFogBox.x - xz.x, xz.x - uFogBox.z), max(uFogBox.y - xz.y, xz.y - uFogBox.w)); }
// the bank's extinction at p (1/m)
float fogDensity(vec3 p) {
  vec4 f = fogPlan(p.xz);
  if (f.r < 0.004 && f.b < 0.004) return 0.0;
  float top = mix(40.0, f.g * 600.0, f.r);
  float body = f.r * (1.0 - smoothstep(top * 0.5, top, p.y));
  // (past the map's edge, over the far city, it thins in patches)
  float past = mix(1.0, 0.25 + 0.95 * f.a, smoothstep(0.0, 150.0, fogRect(p.xz)));
  // (tongues: low fog in the streets, under the house tops)
  float tongue = f.b * (1.0 - smoothstep(5.0, 24.0, p.y));
  return uFogK * (body * (0.5 + f.a) * past + 0.35 * tongue);
}
/** the share of the bank between the camera and what is \`dist\` metres along \`dir\` (x) and how brightly it is lit
 *  where it is first seen (y); \`j\`: this pixel's jitter, 0 to 1 */
vec2 edgeFog(vec3 cam, vec3 dir, float dist, float j) {
  if (uFogK <= 0.0) return vec2(0.0, 1.0);
  float t0 = 0.0, t1 = min(dist, 12000.0), topMax = 620.0;
  // (above the bank's highest top only the part of the ray that comes down into it)
  if (cam.y > topMax) { if (dir.y >= -1e-4) return vec2(0.0, 1.0); t0 = (cam.y - topMax) / -dir.y; }
  if (dir.y > 1e-4) t1 = min(t1, (topMax - cam.y) / dir.y);
  if (t1 <= t0) return vec2(0.0, 1.0);
  float T = 1.0, dt = (t1 - t0) / 12.0;
  vec3 seen = vec3(0.0); bool hit = false;
  for (int i = 0; i < 12; i++) {
    vec3 p = cam + dir * (t0 + dt * (float(i) + j));
    float a = 1.0 - exp(-fogDensity(p) * dt);
    if (!hit && a > 0.02) { seen = p; hit = true; }
    T *= 1.0 - a;
    if (T < 0.002) break;
  }
  if (!hit) return vec2(0.0, 1.0);
  // (lit where first seen: the top's slope toward the sun from the plan, brighter high up, the billows' own light)
  vec4 f = fogPlan(seen.xz);
  float gx = fogPlan(seen.xz + vec2(30.0, 0.0)).g - fogPlan(seen.xz - vec2(30.0, 0.0)).g;
  float gz = fogPlan(seen.xz + vec2(0.0, 30.0)).g - fogPlan(seen.xz - vec2(0.0, 30.0)).g;
  vec3 n = normalize(vec3(-gx * 10.0, 1.0, -gz * 10.0));
  float top = max(mix(40.0, f.g * 600.0, f.r), 1.0);
  float lit = 0.72 + 0.24 * max(dot(n, uFogSun), 0.0) + 0.16 * smoothstep(0.0, top, seen.y) + 0.12 * (f.a - 0.5);
  return vec2(1.0 - T, lit);
}
vec3 edgeFogColour(vec3 dir, float lit) { float s = max(dot(dir, uFogSun), 0.0); return uFogCol * lit * (0.92 + 0.3 * pow(s, 5.0)); }
`;

/** extinction where the bank is whole (1/m) */
export const EDGE_FOG_K = 1 / 20;
/** the bank's shape: its outline this far inside the map's sides at their middles (m), its thinning toward the city
 *  (m), the reach of its tongues further in (m), the warp's reach either way (m), its shore's raggedness (m), and how square the outline is (a superellipse's power: 2 a circle, 2.5 well rounded) */
export const EDGE_FOG_PLAN = { inset: 80, thin: 650, tongues: 420, warp: 460, shore: 240, round: 2.5 } as const;
const DAY_GOLD = new THREE.Color(0xe8bf82), NIGHT_AMBER = new THREE.Color(0x5a3519);

// ---- the plan, drawn on the CPU (the same in the page and in the tools that measure it)
const hash = (x: number, y: number) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const smooth = (t: number) => t * t * (3 - 2 * t);
function noise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = smooth(x - ix), fy = smooth(y - iy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const noise2 = (x: number, y: number) => 0.62 * noise(x, y) + 0.38 * noise(x * 2.03 + 17.1, y * 2.03 + 9.2);
const smoothstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** metres past the bank's outline at (x, z): a rounded superellipse inside the map's sides, warped */
export function fogOutline(b: readonly number[], x: number, z: number) {
  const P = EDGE_FOG_PLAN, cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2, hx = (b[2] - b[0]) / 2 - P.inset, hz = (b[3] - b[1]) / 2 - P.inset;
  // (three scales of warp: bays and headlands a kilometre and more across, smaller ones on them, and a ragged shore)
  const wx = (noise2(x / 1250 + 3.1, z / 1250 + 7.3) - 0.5) * 2 * P.warp * 0.5 + (noise(x / 620 + 5.3, z / 620 + 1.1) - 0.5) * 2 * P.warp * 0.35 + (noise(x / 280 + 9.9, z / 280 + 4.2) - 0.5) * 2 * P.warp * 0.2;
  const wz = (noise2(x / 1250 + 11.7, z / 1250 + 2.9) - 0.5) * 2 * P.warp * 0.5 + (noise(x / 620 + 2.9, z / 620 + 8.8) - 0.5) * 2 * P.warp * 0.35 + (noise(x / 280 + 1.4, z / 280 + 6.6) - 0.5) * 2 * P.warp * 0.2;
  const qx = Math.abs(x + wx - cx) / hx, qz = Math.abs(z + wz - cz) / hz;
  const s = Math.pow(Math.pow(qx, P.round) + Math.pow(qz, P.round), 1 / P.round);
  // (and a ragged shore on it, a couple of hundred metres across: never a straight run)
  return (s - 1) * Math.min(hx, hz) + (noise2(x / 230 + 6.1, z / 230 + 3.3) - 0.5) * P.shore;
}

/** the bank's plan at (x, z): whole-ness (0 clear, 1 whole), top (m), tongue (0 to 1), billow (0 to 1) */
export function fogPlanAt(b: readonly number[], x: number, z: number) {
  const P = EDGE_FOG_PLAN, e = fogOutline(b, x, z);
  const r0 = smoothstep(-P.thin, 60, e), er = Math.max(b[0] - x, x - b[2], b[1] - z, z - b[3]);
  // (and the map's real edge always under it: a soft union with a ramp on the data's own sides, so no bay reaches it)
  const r = 1 - (1 - r0) * (1 - Math.pow(smoothstep(-320, 0, er), 1.5));
  const whole = r * r * Math.sqrt(r);
  const top = 150 + 350 * noise2(x / 900 + 4.4, z / 900 + 0.7);
  const tongue = smoothstep(-P.thin - P.tongues, -P.thin * 0.55, e) * (1 - smoothstep(-P.thin * 0.3, 0, e)) * smoothstep(0.56, 0.8, noise2(x / 380 + 13, z / 380 + 2));
  const billow = noise2(x / 190 + 7.7, z / 190 + 1.9);
  return { whole, top, tongue, billow, e };
}

/** the plan as a texture over the map and 1.6 km round it (about 27 m a texel), and where it lies */
export function bakeEdgeFog(b: readonly number[], n = 256) {
  const m = 1600, x0 = b[0] - m, z0 = b[1] - m, w = b[2] - b[0] + 2 * m, d = b[3] - b[1] + 2 * m;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const p = fogPlanAt(b, x0 + ((i + 0.5) / n) * w, z0 + ((j + 0.5) / n) * d), k = (j * n + i) * 4;
    data[k] = Math.round(p.whole * 255); data[k + 1] = Math.round(Math.min(1, p.top / 600) * 255);
    data[k + 2] = Math.round(p.tongue * 255); data[k + 3] = Math.round(p.billow * 255);
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return { tex, box: new THREE.Vector4(x0, z0, 1 / w, 1 / d) };
}

/** the uniforms; `bounds` null: no bank (until the map is known) */
export function edgeFogUniforms(bounds: [number, number, number, number] | null): [string, THREE.Uniform][] {
  const baked = bounds ? bakeEdgeFog(bounds) : null;
  return [
    ['uFogBox', new THREE.Uniform(new THREE.Vector4(...(bounds ?? [-1e7, -1e7, 1e7, 1e7])))],
    ['uFogField', new THREE.Uniform(baked?.tex ?? null)],
    ['uFogFieldBox', new THREE.Uniform(baked?.box ?? new THREE.Vector4(0, 0, 1, 1))],
    ['uFogK', new THREE.Uniform(bounds ? EDGE_FOG_K : 0)],
    ['uFogCol', new THREE.Uniform(DAY_GOLD.clone())],
    ['uFogSun', new THREE.Uniform(new THREE.Vector3(0, 1, 0))],
  ];
}

/** gives an effect's uniforms the bank of a map (`bounds`) */
export function setEdgeFogBounds(u: Map<string, THREE.Uniform>, bounds: [number, number, number, number]) {
  const baked = bakeEdgeFog(bounds);
  (u.get('uFogBox')!.value as THREE.Vector4).set(...bounds);
  (u.get('uFogField')!.value as THREE.Texture | null)?.dispose();
  u.get('uFogField')!.value = baked.tex;
  (u.get('uFogFieldBox')!.value as THREE.Vector4).copy(baked.box);
  u.get('uFogK')!.value = EDGE_FOG_K;
}

/**
 * The bank's colour now: the look's golden light by day, brought to the brightness of its own haze (`haze`, linear),
 * and a dark amber at night (the city's light in it), never grey.
 */
export function edgeFogColour(out: THREE.Color, haze: THREE.Color, night: number) {
  const lum = 0.2126 * haze.r + 0.7152 * haze.g + 0.0722 * haze.b, gold = 0.2126 * DAY_GOLD.r + 0.7152 * DAY_GOLD.g + 0.0722 * DAY_GOLD.b;
  return out.copy(DAY_GOLD).multiplyScalar(Math.max(0.2, lum / gold)).lerp(NIGHT_AMBER, night);
}
