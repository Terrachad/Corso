import * as THREE from 'three';
import { Effect, EffectAttribute } from 'postprocessing';
import { EDGE_FOG, edgeFogUniforms, setEdgeFogKeep } from './edgeFog';

/**
 * The plain app's end of the map (the redesign's is in sky.ts's air): the warm fog bank of ./edgeFog.ts, in its own
 * full-screen pass after ambient occlusion, before tone mapping. It reads the depth, so it lies over the city with
 * real distance and over the sky past the edge.
 */
const frag = /* glsl */ `
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
${EDGE_FOG}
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
