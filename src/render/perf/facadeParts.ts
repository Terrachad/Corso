import * as THREE from 'three';
import { LOOK } from '../look/lookKit';

// The house fronts' program in two parts, built side by side.
//
// One shader draws every house triangle (src/render/look/wallsGlsl.ts): a wall with openings, a bare wall (party walls,
// plain brick, stone or render, towers, halls, churches) or a roof, each triangle taking exactly one of the three
// paths by its own attributes. Direct3D, under the browsers of Windows, builds a program in a time that grows much
// faster than its length: the whole shader took 14.7-16.7 s to build on a desktop, longer than everything else the
// page asks for together, and the first frame waited on it. Built without the bare walls' path it took 3.0-3.7 s,
// without the openings' and the roofs' about 5-6 s.
//
// So each house block's triangles are sorted into two runs, the walls with openings and the roofs first, the bare
// walls after, and each run is drawn with a material of its own: the same shader text, the same uniforms, built
// without the path its triangles never take (FACADE_NO_BARE, FACADE_NO_OPENINGS and FACADE_NO_ROOFS). A triangle
// meets the very code it met before, so the picture is the same; `__milano.ab` checks it. ?facadesplit=0: as it was.

export const FACADE_SPLIT = LOOK.walls && LOOK.blind && new URLSearchParams(location.search).get('facadesplit') !== '0';

const held = new WeakMap<THREE.Material, THREE.Material[]>();

/** a second material drawn by the same shader, its own defines added: a standard material's copy() starts its defines again, so they are put back */
function part(m: THREE.Material, name: string, defines: Record<string, string>): THREE.Material {
  const c = m.clone();
  c.defines = { ...m.defines, ...defines };
  c.onBeforeCompile = m.onBeforeCompile;
  const key = m.customProgramCacheKey.bind(m);
  c.customProgramCacheKey = () => `${key()}|${name}`;
  return c;
}

/** the house fronts' two materials, [walls with openings and roofs, bare walls], or null where the split is off */
export function facadeParts(m: THREE.Material): THREE.Material[] | null {
  if (!FACADE_SPLIT) return null;
  let p = held.get(m);
  if (!p) held.set(m, (p = [part(m, 'openings, roofs', { FACADE_NO_BARE: '' }), part(m, 'bare', { FACADE_NO_OPENINGS: '', FACADE_NO_ROOFS: '' })]));
  return p;
}

/**
 * 1 where a triangle takes the bare walls' path, 0 where it takes the openings' or the roofs': as the shader decides,
 * from the first corner's attributes (every house triangle has the same on its three corners)
 */
function bare(facadeW: number, fac2W: number) {
  const kind = Math.floor(facadeW + 0.5);
  const wall = kind < 3.5 || kind > 29.5;
  return wall && !(kind < 2.5 && fac2W > -0.5) ? 1 : 0;
}

/** sorts a house block's triangles into the two runs, in their own order within each, and marks them as its groups */
export function splitParts(g: THREE.BufferGeometry) {
  const whole = g.index!;
  const I = g.index!.array as Uint32Array | Uint16Array, F = g.getAttribute('facade').array as ArrayLike<number>;
  const F2 = g.getAttribute('fac2')?.array as ArrayLike<number> | undefined;
  const out = new (I.constructor as new (n: number) => Uint32Array | Uint16Array)(I.length);
  let a = 0;
  for (let t = 0; t < I.length; t += 3) if (!bare(F[I[t] * 4 + 3], F2 ? F2[I[t] * 4 + 3] : 1)) { out[a] = I[t]; out[a + 1] = I[t + 1]; out[a + 2] = I[t + 2]; a += 3; }
  let b = a;
  for (let t = 0; t < I.length; t += 3) if (bare(F[I[t] * 4 + 3], F2 ? F2[I[t] * 4 + 3] : 1)) { out[b] = I[t]; out[b + 1] = I[t + 1]; out[b + 2] = I[t + 2]; b += 3; }
  g.setIndex(new THREE.BufferAttribute(out, 1));
  g.clearGroups();
  if (a > 0) g.addGroup(0, a, 0);
  if (b > a) g.addGroup(a, b - a, 1);
  keepFirstOrder(g, whole);
}

/** (proofs, ?facadeproof=1) each block's triangles kept in their first order too, to draw it whole again */
const PROOF = new URLSearchParams(location.search).get('facadeproof') === '1';
const firstOrder = new WeakMap<THREE.BufferGeometry, { whole: THREE.BufferAttribute; parts: THREE.BufferAttribute; groups: { start: number; count: number; materialIndex?: number }[] }>();
export function keepFirstOrder(g: THREE.BufferGeometry, whole: THREE.BufferAttribute) {
  if (PROOF) firstOrder.set(g, { whole, parts: g.index!, groups: g.groups.map((r) => ({ ...r })) });
}

/**
 * (proofs) the blocks drawn in parts (true), or whole with the one material and their first order (false), or
 * (`sorted`) whole with the one material over the parts' order: what the order alone changes
 */
export function showParts(meshes: THREE.Mesh[], whole: THREE.Material, on: boolean, sorted = false) {
  for (const m of meshes) {
    const k = firstOrder.get(m.geometry);
    if (!k) continue;
    m.geometry.setIndex(on || sorted ? k.parts : k.whole);
    m.geometry.clearGroups();
    if (on) for (const r of k.groups) m.geometry.addGroup(r.start, r.count, r.materialIndex);
    m.material = on ? facadeParts(whole)! : whole;
  }
  return on;
}
