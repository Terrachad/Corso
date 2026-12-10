import * as THREE from 'three';
import type { TreeFoot } from '../avenueTrees';

/** the world lead's switches (?world=a,b): what is still being judged comes in by name */
const WORLD = new Set((new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('world') ?? '').split(','));

/**
 * The row trees' pits as built (?v=next): each stem stands in a square of earth let into the pavement, sized to its
 * own foot (1.2 to 1.5 m a side), edged by four granite stones that stand 3 cm proud of the paving; one pit in three is covered by a
 * cast-iron grate of concentric bars with a ring round the stem. The pits stay one instanced mesh, the one the rows
 * already draw: its geometry, material and matrices are replaced here, so no draw is added.
 */
const EDGE = 0.1, PROUD = 0.03;

function pitGeometry() {
  // a unit square: the earth inside, the edging's tops, and its inner and outer faces (x, z from -0.5 to 0.5)
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const earth = [1, 0, 0], stone = [0, 1, 0];
  const quad = (a: number[], b: number[], c: number[], d: number[], n: number[], k: number[]) => {
    for (const p of [a, b, c, a, c, d]) { pos.push(...p); nor.push(...n); col.push(...k); }
  };
  const i = 0.5 - EDGE, o = 0.5;
  quad([-i, 0, -i], [-i, 0, i], [i, 0, i], [i, 0, -i], [0, 1, 0], earth);
  for (let s = 0; s < 4; s++) {
    // (each side turned a quarter from the last: a stone's top, its face toward the earth, its face toward the paving)
    const r = (x: number, y: number, z: number) => { const c = Math.cos((s * Math.PI) / 2), n = Math.sin((s * Math.PI) / 2); return [x * c - z * n, y, x * n + z * c]; };
    const rn = (x: number, z: number) => r(x, 0, z);
    quad(r(-o, PROUD, -o), r(-i, PROUD, -i), r(i, PROUD, -i), r(o, PROUD, -o), [0, 1, 0], stone);
    quad(r(-i, PROUD, -i), r(-i, 0, -i), r(i, 0, -i), r(i, PROUD, -i), rn(0, 1), stone);
    quad(r(-o, -0.004, -o), r(-o, PROUD, -o), r(o, PROUD, -o), r(o, -0.004, -o), rn(0, -1), stone);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  // (r: earth, g: stone; the colours themselves are the shader's)
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // (the instance culler takes its radius from the box: room for the largest pit, 1.5 m a side)
  g.boundingBox = new THREE.Box3(new THREE.Vector3(-0.8, -0.01, -0.8), new THREE.Vector3(0.8, 0.05, 0.8));
  return g;
}

function pitMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPit; varying vec4 vPitAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPit = position;\nvPitAt = vec4(instanceMatrix[3].xz, length(instanceMatrix[0].xyz), 0.0);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vPit; varying vec4 vPitAt;
        float pitH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float pitN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(pitH(i), pitH(i + vec2(1, 0)), f.x), mix(pitH(i + vec2(0, 1)), pitH(i + vec2(1, 1)), f.x), f.y); }
        float pitRough = 0.95;`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        {
          // (metres from the pit's centre, and the pit's own number)
          vec2 q = vPit.xz * vPitAt.z, w = vPitAt.xy + q;
          float id = pitH(floor(vPitAt.xy * 3.0) + 0.5), r = length(q), side = vPitAt.z;
          float px = max(fwidth(w.x), fwidth(w.y));
          vec3 c;
          if (vColor.g > 0.5) {
            // granite edging: salt and pepper, each stone its own tone, the corners jointed
            float stone = step(abs(vPit.x), abs(vPit.z)) + 2.0 * step(0.0, vPit.x + vPit.z);
            float speck = pitN(w * 41.0) * pitN(w * 83.0 + 3.0);
            c = vec3(0.47, 0.455, 0.43) * (0.82 + 0.2 * pitH(vec2(stone, id * 17.0))) * (1.0 + (1.0 - smoothstep(0.01, 0.04, px)) * (speck * 1.2 - 0.28));
            c *= 0.78 + 0.22 * smoothstep(0.0, 0.025, vPit.y);
            pitRough = 0.62;
          } else {
            // the earth: dark, crumbed, a litter of dry leaves, damp and darker toward the stem
            float crumb = pitN(w * 9.0) * 0.6 + pitN(w * 31.0) * 0.4;
            c = vec3(0.075, 0.058, 0.044) * (0.7 + 0.6 * crumb) * mix(0.75, 1.0, smoothstep(0.2, 0.6, r));
            float leaf = smoothstep(0.66, 0.72, pitN(w * 13.0 + id * 9.0)) * (1.0 - smoothstep(0.02, 0.08, px));
            c = mix(c, vec3(0.19, 0.135, 0.075) * (0.7 + 0.6 * pitH(floor(w * 26.0))), leaf * 0.7);
            if (id < 0.36) {
              // a cast-iron grate: concentric square bars 6 cm apart, four radial ribs, a ring round the stem
              vec2 a = abs(q);
              float ring = max(a.x, a.y);
              float bars = 1.0 - smoothstep(0.012, 0.012 + px, abs(fract(ring / 0.06) - 0.5) * 0.06);
              float ribs = 1.0 - smoothstep(0.02, 0.02 + px, min(a.x, a.y));
              float hole = smoothstep(side * 0.24, side * 0.24 + px, r);
              float iron = max(bars, ribs) * hole;
              iron = max(iron, (1.0 - smoothstep(0.03, 0.03 + px, abs(r - side * 0.25))));
              // (from far the bars are their mean: iron over a third of the grate)
              iron = mix(iron, 0.4 * hole, smoothstep(0.02, 0.06, px));
              c = mix(c * 0.6, vec3(0.06, 0.058, 0.055) * (0.85 + 0.3 * pitN(w * 3.0)), iron);
              pitRough = mix(0.95, 0.55, iron);
            }
          }
          diffuseColor.rgb = c;
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = pitRough;');
  };
  m.customProgramCacheKey = () => 'tree-pit-v1';
  return m;
}

/** Gives the rows' pit mesh its built form: one pit to each foot, sized to it (`feet` in the rows' own order). */
export function dressPits(pits: THREE.InstancedMesh, feet: readonly TreeFoot[]) {
  // (?world=nopits: the plain square of earth the rows lay)
  if (WORLD.has('nopits')) return;
  pits.geometry.dispose();
  (pits.material as THREE.Material).dispose();
  pits.geometry = pitGeometry();
  pits.material = pitMaterial();
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), one = new THREE.Vector3();
  const n = Math.min(pits.count, feet.length);
  for (let i = 0; i < n; i++) {
    pits.getMatrixAt(i, m);
    m.decompose(p, q, one);
    // (the earth reaches to the flared foot, up to 1.5 m a side: a stem stands from 0.8 m behind the kerb, so a
    // larger pit would lie over the kerb's top; an old plane's flare spills over its edging, as it does)
    const side = THREE.MathUtils.clamp(feet[i].foot * 2 + 0.2, 1.2, 1.5);
    pits.setMatrixAt(i, m.compose(p.set(feet[i].x, 0.153, feet[i].z), q, s.set(side, 1, side)));
  }
  pits.instanceMatrix.needsUpdate = true;
  pits.computeBoundingSphere();
}
