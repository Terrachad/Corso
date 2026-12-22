import * as THREE from 'three';

// The ground is paint laid in order without depth (src/render/city.ts): first the base slab, two triangles kilometres
// wide under everything, then the map's own surfaces tile by tile, each covering the slab where it lies. So the
// street's costly material ran over the whole of the ground twice, once for the slab and once more for what covers
// it, and the slab's run was thrown away wherever a tile lay over it: most of the screen.
//
// Here the slab is laid last instead, and only where nothing covers it. The tiles write their depth (with no test, so
// their order among themselves stays the order they are drawn in), the slab follows with its depth pushed back a
// little (polygonOffset: depth only, its colour is untouched) and fails the test wherever a tile has drawn, before its
// material runs. The plane that gives the ground its depth (cityNext.ts, `groundDepth`) is drawn next, as it always
// was, with no test either: the depth it leaves is the depth it left when nothing before it wrote any. Nothing else is
// drawn before that plane that writes depth (the sky does not), so every pixel ends as it did: a tile's colour where
// a tile lay, the slab's where none did, the plane's depth everywhere. `__milano.ab` checks it view by view.
// ?slab=0: as it was.

/** the slab's place in the order: after the tiles (-5), before the plane that writes the ground's depth (-4.9) */
const AFTER_TILES = -4.95;

interface Held { slab: THREE.Mesh; base: THREE.Material; twin: THREE.Material; order: number; tiles: THREE.Material[]; plane: THREE.Material; on: boolean }
const held = new WeakMap<THREE.Object3D, Held>();

/** a second material drawn by the same program: a physical material's copy() starts its defines again, so they are put back */
function twin(m: THREE.Material): THREE.Material {
  const c = m.clone();
  c.defines = { ...m.defines };
  c.onBeforeCompile = m.onBeforeCompile;
  c.customProgramCacheKey = m.customProgramCacheKey;
  return c;
}

function find(root: THREE.Object3D): Held | null {
  const got = held.get(root);
  if (got) return got;
  let slab: THREE.Mesh | null = null, plane: THREE.Material | null = null;
  const tiles = new Set<THREE.Material>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    if (m.userData.groundSlab) slab = m;
    else if (m.userData.groundTile) tiles.add(m.material);
    else if (m.userData.groundDepth) plane = m.material;
  });
  if (!slab || !plane || !tiles.size) return null;
  const s = slab as THREE.Mesh;
  const base = s.material as THREE.Material;
  // (the slab gets a material of its own: the layers drawn whole from above, src/render/perf/flatBatches.ts, are drawn
  // with the slab's material and must write their depth as the tiles do)
  const t = twin(base);
  t.polygonOffset = true; t.polygonOffsetFactor = 2; t.polygonOffsetUnits = 8;
  const h: Held = { slab: s, base, twin: t, order: s.renderOrder, tiles: [...tiles], plane, on: false };
  held.set(root, h);
  return h;
}

/** the slab laid last (true) or first, as it was (false); false where the ground has no depth plane */
export function slabLast(root: THREE.Object3D, on: boolean): boolean {
  const h = find(root);
  if (!h) return false;
  h.slab.material = on ? h.twin : h.base;
  h.slab.renderOrder = on ? AFTER_TILES : h.order;
  for (const m of h.tiles) tileDepth(m, on);
  h.plane.depthFunc = on ? THREE.AlwaysDepth : THREE.LessEqualDepth;
  h.on = on;
  return on;
}
const tileDepth = (m: THREE.Material, on: boolean) => { m.depthWrite = on; m.depthFunc = on ? THREE.AlwaysDepth : THREE.LessEqualDepth; };

/** ground tiles added since (a tile of the map built after the start, src/city/mapTiles.ts): they write their depth as
 *  the first did, or the slab, laid after them, covers them */
export function slabLastTake(root: THREE.Object3D) {
  const h = find(root);
  if (!h) return;
  const known = new Set(h.tiles);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material) || !m.userData.groundTile || known.has(m.material)) return;
    known.add(m.material); h.tiles.push(m.material);
    tileDepth(m.material, h.on);
  });
}
