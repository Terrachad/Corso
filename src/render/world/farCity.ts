import * as THREE from 'three';
import type { FarCity as FarBuffers } from './farCityBuild';
import { GRID } from './farCityBuild';

/**
 * The far city (?v=next): one draw for everything that stands where the detailed city is not held. The mapped
 * buildings as plain prisms beyond the stream's reach, the unmapped blocks beyond the map's edge, and the ground
 * from there to the edge of sight, painted with the same bent grid of roofs and streets and then with fields
 * (./farCityBuild.ts). It writes depth, so the air takes it as it takes the city, and it replaces the bank of
 * cloud the map used to end in (../edgeFade.ts, still the plain app's).
 */
export class FarCity {
  mesh: THREE.Mesh | null = null;
  /** x, z of the camera and the radius inside which the mapped prisms are not drawn (the real blocks are held there) */
  private hole = new THREE.Vector3(0, 0, 0);
  private tone = new THREE.Vector3(1, 1, 1);
  counts: FarBuffers['counts'] | null = null;

  constructor(scene: THREE.Scene, bounds: [number, number, number, number], onReady?: () => void) {
    const worker = new Worker(new URL('./farCity.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<FarBuffers>) => {
      worker.terminate();
      const f = e.data, geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(f.position, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(f.color, 4, true));
      geo.setAttribute('normal', new THREE.BufferAttribute(f.normal, 4, true));
      geo.setIndex(new THREE.BufferAttribute(f.index, 1));
      this.counts = f.counts;
      const mesh = this.mesh = new THREE.Mesh(geo, this.material(bounds));
      mesh.name = 'far city';
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      // (after the city's own blocks: where they stand, the prisms inside them are never shaded)
      mesh.renderOrder = 0.9;
      scene.add(mesh);
      onReady?.();
    };
    worker.onerror = (e) => console.warn('far city not built', e.message);
    worker.postMessage({ url: new URL('data/milano.json', document.baseURI).href });
  }

  /** where the camera is, and how far from it the detailed city is held */
  setHole(x: number, z: number, r: number) { this.hole.set(x, z, r); }

  private material(bounds: [number, number, number, number]) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uFarHole = { value: this.hole };
      sh.uniforms.uFarTone = { value: this.tone };
      sh.uniforms.uFarBounds = { value: new THREE.Vector4(...bounds) };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFarW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFarW = transformed;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\n${paint}`)
        .replace('#include <color_fragment>', /* glsl */ `
          {
            float kind = vColor.a;
            vec2 toCam = vFarW.xz - uFarHole.xy;
            // (a mapped building's prism: only out where its real block is not held)
            if (kind < 0.25 && dot(toCam, toCam) < uFarHole.z * uFarHole.z) discard;
            vec3 alb = pow(vColor.rgb, vec3(2.2));
            if (kind > 0.25 && kind < 0.75) alb = farGround(vFarW.xz);
            // (the unmapped blocks stand in no one's shadow: their tone is taken down to the mapped city's, seen from above)
            else if (kind > 0.75) alb *= 0.5;
            diffuseColor.rgb = alb * uFarTone;
          }`);
    };
    return m;
  }
}

// The ground past the map's edge, as paint: the bent grid's streets and lots (a tiled roof round a court, a
// shed, a park), thinning into fields further out; each pattern gives way to its mean tone before it is too
// fine for the screen.
const paint = /* glsl */ `
uniform vec3 uFarHole; uniform vec3 uFarTone; uniform vec4 uFarBounds;
varying vec3 vFarW;
float farRand(int n) {
  uint h = uint(n);
  h = (h ^ (h >> 16)) * 0x45d9f3bu; h = (h ^ (h >> 16)) * 0x45d9f3bu;
  return float(h ^ (h >> 16)) / 4294967296.0;
}
float farNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  ivec2 c = ivec2(i);
  float a = farRand(c.x * 7349 + c.y * 3571 + 77), b = farRand((c.x + 1) * 7349 + c.y * 3571 + 77);
  float d = farRand(c.x * 7349 + (c.y + 1) * 3571 + 77), e = farRand((c.x + 1) * 7349 + (c.y + 1) * 3571 + 77);
  return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
}
vec3 farGround(vec2 p) {
  const vec2 CELL = vec2(${GRID.cx.toFixed(1)}, ${GRID.cz.toFixed(1)});
  const float STREET = ${GRID.street.toFixed(1)};
  const vec3 street = vec3(0.05, 0.047, 0.043), paving = vec3(0.16, 0.145, 0.12), park = vec3(0.1, 0.125, 0.04);
  // how far past the map's edge
  float e = max(max(uFarBounds.x - p.x, p.x - uFarBounds.z), max(uFarBounds.y - p.y, p.y - uFarBounds.w));
  // ---- the city: the bent grid (as ./farCityBuild.ts bends it)
  vec2 w = p + 80.0 * vec2(sin(p.y / 410.0 + 1.3) + 0.5 * sin(p.x / 230.0), sin(p.x / 370.0 + 0.7) + 0.5 * sin(p.y / 190.0)) + 260.0 * vec2(sin(p.y / 1700.0 + 0.4), sin(p.x / 1500.0 + 2.1));
  const float c = ${Math.cos(GRID.turn).toFixed(6)}, s = ${Math.sin(GRID.turn).toFixed(6)};
  vec2 g = vec2(c * w.x + s * w.y, -s * w.x + c * w.y);
  float px = length(fwidth(g)) * 0.7 + 0.01;
  vec2 cell = floor(g / CELL), f = g - cell * CELL;
  vec2 d2 = min(f, CELL - f) - STREET * 0.5;
  float d = min(d2.x, d2.y);                       // metres inside the lot (negative: on the street)
  int seed = int(cell.x) * 7349 + int(cell.y) * 3571;
  float what = farRand(seed + 1), tint = farRand(seed + 4);
  vec3 roof = mix(vec3(0.3, 0.1, 0.05), vec3(0.42, 0.18, 0.1), tint) * 0.8;
  vec3 lot;
  // (where the blocks themselves stand, out to the ring's edge, the lots are bare paving under them)
  float flat_ = smoothstep(${(GRID.ring - 260).toFixed(1)}, ${(GRID.ring - 120).toFixed(1)}, e);
  if (what < 0.07) lot = park * (0.8 + 0.5 * tint);
  else if (flat_ < 0.5) lot = paving * 0.7;
  else if (what < 0.1) lot = mix(paving, vec3(0.2, 0.195, 0.18), smoothstep(4.0 - px, 4.0 + px, d));
  else if (what < 0.13) lot = mix(paving, vec3(0.22, 0.215, 0.2), smoothstep(14.0 - px, 14.0 + px, d));
  else lot = mix(mix(paving, roof, smoothstep(1.5 - px, 1.5 + px, d)), paving * 0.55, smoothstep(12.5 - px, 12.5 + px, d));
  vec3 town = mix(street, lot, smoothstep(-px, px, d));
  vec3 townMean = mix(street, vec3(0.22, 0.12, 0.075), 0.6);
  town = mix(town, townMean, smoothstep(14.0, 50.0, px));
  // ---- the plain: fields in strips, each its own crop
  vec2 pf = p + 420.0 * vec2(sin(p.y / 1300.0 + 2.0) + 0.6 * sin(p.x / 2100.0), sin(p.x / 1700.0) + 0.6 * sin(p.y / 900.0 + 4.0));
  vec2 q = vec2(0.94 * pf.x + 0.34 * pf.y, -0.34 * pf.x + 0.94 * pf.y) / vec2(520.0, 230.0);
  q.x += farRand(int(floor(q.y)) * 313 + 3) + 0.35 * sin(q.y * 2.3);
  ivec2 fc = ivec2(floor(q));
  float crop = farRand(fc.x * 911 + fc.y * 577 + 5);
  vec3 field = crop < 0.45 ? vec3(0.13, 0.15, 0.055) : crop < 0.7 ? vec3(0.24, 0.2, 0.1) : crop < 0.88 ? vec3(0.17, 0.125, 0.075) : vec3(0.09, 0.115, 0.045);
  field *= 0.85 + 0.3 * farRand(fc.x * 131 + fc.y * 733 + 9);
  field = mix(field, vec3(0.16, 0.15, 0.075), smoothstep(40.0, 160.0, px));
  // the town thins out unevenly: tongues of it along the roads, villages further on
  float n = farNoise(p / 1900.0) * 0.65 + farNoise(p / 620.0 + 7.0) * 0.35;
  float built = 1.0 - smoothstep(3000.0, 9000.0, e + (n - 0.5) * 7000.0);
  built = max(built, smoothstep(0.74, 0.8, farNoise(p / 1300.0 + 31.0)) * 0.9);
  return mix(field, town, built);
}`;
