import * as THREE from 'three';
import { Effect, EffectAttribute } from 'postprocessing';
import { edgeFogUniforms, setEdgeFogKeep } from './edgeFog';

/**
 * The first version's end of the map (?v=classic; Corso's own is in sky.ts's air and ./edgeFog.ts): a bank of warm
 * haze, whole past the map's side, in its own full-screen pass after ambient occlusion, before tone mapping. It
 * reads the depth, so it lies over the city with real distance and over the sky past the edge. Nothing is drawn
 * past the map in that version, so its bank stays as thick as it was: 140 m deep and closed from above.
 */
const BANK = /* glsl */ `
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
/** the bank's extinction at the ground where it is whole (1/m) */
const BANK_K = 1 / 45;
const frag = /* glsl */ `
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
${BANK}
void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec4 view = uInvProj * ndc;
  view /= view.w;
  vec3 world = (uCamWorld * vec4(view.xyz, 1.0)).xyz;
  vec3 dir = normalize(world - uCamPos);
  float dist = depth >= 0.99999 ? 1e9 : length(world - uCamPos);
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec2 f = edgeFog(uCamPos, dir, dist, j);
  outputColor = vec4(mix(inputColor.rgb, edgeFogColour(dir, f.y), f.x), inputColor.a);
}`;

export class EdgeFadeEffect extends Effect {
  constructor(private camera: THREE.PerspectiveCamera, bounds: [number, number, number, number], keep: readonly (readonly [number, number])[] = []) {
    super('EdgeFadeEffect', frag, {
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform>([
        ['uInvProj', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamWorld', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamPos', new THREE.Uniform(new THREE.Vector3())],
        ...edgeFogUniforms(bounds),
      ]),
    });
    this.uniforms.get('uFogK')!.value = BANK_K;
    setEdgeFogKeep(this.uniforms, bounds, keep);
  }

  setSize() { /* resolution independent */ }

  update() {
    this.uniforms.get('uInvProj')!.value.copy(this.camera.projectionMatrixInverse);
    this.uniforms.get('uCamWorld')!.value.copy(this.camera.matrixWorld);
    (this.uniforms.get('uCamPos')!.value as THREE.Vector3).setFromMatrixPosition(this.camera.matrixWorld);
  }

  /** the bank's colour now (linear) and the way to the sun */
  light(c: THREE.Color, sun: THREE.Vector3) { (this.uniforms.get('uFogCol')!.value as THREE.Color).copy(c); (this.uniforms.get('uFogSun')!.value as THREE.Vector3).copy(sun); }
}
