import * as THREE from 'three';
import { Effect, EffectAttribute } from 'postprocessing';
import { WIND } from '../wind';

/**
 * The shadows of a few high, broken clouds drifting over the city: soft patches a few hundred metres across where
 * the light is a little lower, moving downwind at some 9 m/s. Drawn in the air pass, before the haze (one pass
 * with it, so no full-screen draw of its own): each pixel's ground is found from the depth, followed up toward the
 * sun to the clouds' height and darkened where a cloud stands there. The sky is left alone; at night there are none.
 * The darkening takes a little more blue than red, so the light under a cloud stays as warm as the street's.
 * Seen from the air only: they fade in as the camera climbs past some 30 m and are whole from 140 m up.
 */
const frag = /* glsl */ `
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
uniform vec3 uSunDir;
uniform vec3 uWind;
uniform float uTime;
uniform float uNight;
uniform float uCloud;
float chH(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float chN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(chH(i), chH(i + vec2(1.0, 0.0)), f.x), mix(chH(i + vec2(0.0, 1.0)), chH(i + vec2(1.0, 1.0)), f.x), f.y); }
void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  outputColor = inputColor;
  // (seen from the air only: from the street a patch fills the whole view, and its coming and going reads as the
  // picture dimming, not as a cloud; it fades in as the camera climbs from 30 to 140 m)
  float k = uCloud * (1.0 - uNight) * smoothstep(30.0, 140.0, uCamWorld[3].y);
  if (depth >= 0.9999999 || k <= 0.0) return;
  vec4 view = uInvProj * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec3 world = (uCamWorld * vec4(view.xyz / view.w, 1.0)).xyz;
  // up toward the sun to the clouds' height (1100 m), then downwind with the clouds
  vec2 at = world.xz + uSunDir.xz * ((1100.0 - world.y) / max(uSunDir.y, 0.2)) - uWind.xz * (uTime * 9.0);
  vec2 q = at / 460.0;
  float n = 0.66 * chN(q) + 0.34 * chN(q * 2.3 + vec2(7.1, 3.7));
  float c = smoothstep(0.44, 0.7, n);
  outputColor.rgb = inputColor.rgb * (1.0 - k * c * vec3(0.92, 1.0, 1.08));
}`;

export class CloudShadowEffect extends Effect {
  constructor(private camera: THREE.PerspectiveCamera, sun: { value: THREE.Vector3 }, time: { value: number }, night: { value: number }) {
    super('CloudShadowEffect', frag, {
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform>([
        ['uInvProj', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamWorld', new THREE.Uniform(new THREE.Matrix4())],
        ['uSunDir', sun as THREE.Uniform], ['uWind', WIND as THREE.Uniform], ['uTime', time as THREE.Uniform], ['uNight', night as THREE.Uniform],
        // (how much light a cloud takes: 0 none)
        ['uCloud', new THREE.Uniform(0.26)],
      ]),
    });
  }
  /** how much light a cloud takes from the street (0: no clouds) */
  get strength() { return this.uniforms.get('uCloud')!.value as number; }
  set strength(v: number) { this.uniforms.get('uCloud')!.value = v; }
  update() {
    this.uniforms.get('uInvProj')!.value.copy(this.camera.projectionMatrixInverse);
    this.uniforms.get('uCamWorld')!.value.copy(this.camera.matrixWorld);
  }
}
