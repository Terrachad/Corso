import * as THREE from 'three';
import { Effect, EffectAttribute } from 'postprocessing';

/**
 * Where the city data ends, it sinks into a bank of cloud. Every pixel's view ray is followed into the
 * world: vapour lies on the ground near the edge, and three drifting cloud layers (18, 55 and 110 m up)
 * thicken towards and beyond it, composited back to front so they hang in front of the city with real
 * parallax. The bank's outline is ragged (noise), never the data rectangle, and nothing is blurred.
 */
const frag = /* glsl */ `
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
uniform vec4 uBounds;     // minX, minZ, maxX, maxZ
uniform vec3 uHaze;
uniform float uInner;     // metres inside the edge where the bank starts
uniform float uOuter;     // metres beyond the edge where it is solid
uniform float uTime;
uniform float uLayers;   // 3 = full, 1 = the lowest layer only (lighter devices)

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s + 0.03;
}
float fbm3(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s + 0.06;
}
float edgeAt(vec2 xz) {
  float ex = max(uBounds.x - xz.x, xz.x - uBounds.z);
  float ez = max(uBounds.y - xz.y, xz.y - uBounds.w);
  return max(ex, ez);
}
// cloud density at a point of a layer at height h (0 = ground vapour)
float density(vec2 xz, float h, out float lit) {
  lit = 0.0;
  float e0 = edgeAt(xz);
  if (e0 < -uInner - 150.0) return 0.0;   // well inside the city: no noise needed (most pixels, most of the time)
  float e = e0 + (fbm3(xz * 0.0022 + 3.1) - 0.5) * 300.0;   // ragged coastline
  float bank = smoothstep(-uInner, uOuter, e);
  if (bank <= 0.001) { lit = 0.0; return 0.0; }
  vec2 drift = vec2(uTime * 1.6, uTime * 0.9) * (1.0 + h * 0.01);
  float n = fbm((xz + drift) * 0.0075 + h * 0.37);
  lit = fbm3((xz + drift) * 0.0075 + h * 0.37 + vec2(0.02, 0.03));   // shifted sample: brighter on the sun side
  return bank * smoothstep(0.42, 0.62, n + bank * 0.36);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec4 view = uInvProj * ndc;
  view /= view.w;
  vec3 world = (uCamWorld * vec4(view.xyz, 1.0)).xyz;
  vec3 dir = normalize(world - uCamPos);
  bool sky = depth >= 0.99999;
  float sceneDist = sky ? 1e9 : length(world - uCamPos);
  vec3 col = inputColor.rgb;
  vec3 shade = uHaze * vec3(0.8, 0.8, 0.84), light = mix(uHaze, vec3(1.0, 0.99, 0.97), 0.8);
  float lit;
  // vapour on the ground
  if (!sky) {
    float d = density(world.xz, 0.0, lit);
    col = mix(col, mix(shade, light, 0.5 + 0.5 * lit), d * 0.92);
  } else if (dir.y < 0.0) {
    // beyond the city: the ground plane under the clouds is solid vapour
    vec3 g = uCamPos + dir * (-uCamPos.y / dir.y);
    float d = density(g.xz, 0.0, lit);
    col = mix(col, mix(shade, light, 0.5 + 0.5 * lit), max(d, smoothstep(0.0, uOuter * 2.0, edgeAt(g.xz))));
  }
  // three layers, back to front
  float hs[3]; hs[0] = 18.0; hs[1] = 55.0; hs[2] = 110.0;
  float ts[3];
  for (int i = 0; i < 3; i++) { float t = (hs[i] - uCamPos.y) / dir.y; ts[i] = (float(i) < uLayers && abs(dir.y) > 1e-4 && t > 0.0 && t < sceneDist) ? t : -1.0; }
  for (int k = 0; k < 3; k++) {
    // farthest remaining layer first
    int best = -1; float bt = -1.0;
    for (int i = 0; i < 3; i++) if (ts[i] > bt) { bt = ts[i]; best = i; }
    if (best < 0) break;
    float h = best == 0 ? hs[0] : best == 1 ? hs[1] : hs[2];
    if (best == 0) ts[0] = -1.0; else if (best == 1) ts[1] = -1.0; else ts[2] = -1.0;
    vec3 p = uCamPos + dir * bt;
    float d = density(p.xz, h, lit);
    if (d <= 0.001) continue;
    vec3 c = mix(shade, light, clamp(0.5 + 2.2 * (lit - 0.45) + h * 0.002, 0.0, 1.0));
    col = mix(col, c, d * 0.88);
  }
  outputColor = vec4(col, inputColor.a);
}`;

export class EdgeFadeEffect extends Effect {
  private time = 0;
  constructor(private camera: THREE.PerspectiveCamera, bounds: [number, number, number, number]) {
    super('EdgeFadeEffect', frag, {
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform>([
        ['uInvProj', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamWorld', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamPos', new THREE.Uniform(new THREE.Vector3())],
        ['uBounds', new THREE.Uniform(new THREE.Vector4(...bounds))],
        ['uHaze', new THREE.Uniform(new THREE.Color(0xe6dccd))],
        ['uInner', new THREE.Uniform(320)],
        ['uOuter', new THREE.Uniform(140)],
        ['uTime', new THREE.Uniform(0)],
        ['uLayers', new THREE.Uniform(3)],
      ]),
    });
  }

  setSize() { /* resolution independent */ }

  update(_r?: unknown, _b?: unknown, dt = 0) {
    this.time += dt || 0;
    this.uniforms.get('uInvProj')!.value.copy(this.camera.projectionMatrixInverse);
    this.uniforms.get('uCamWorld')!.value.copy(this.camera.matrixWorld);
    (this.uniforms.get('uCamPos')!.value as THREE.Vector3).setFromMatrixPosition(this.camera.matrixWorld);
    this.uniforms.get('uTime')!.value = this.time;
  }

  setLayers(n: number) { this.uniforms.get('uLayers')!.value = n; }

  set haze(c: THREE.Color) { (this.uniforms.get('uHaze')!.value as THREE.Color).copy(c); }
}
