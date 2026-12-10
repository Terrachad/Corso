import * as THREE from 'three';

// The flat blended layers on the roadway (road strips and paint, the gutters at the kerb's foot) are transparent and
// two-sided. three.js draws such a material in two passes, back faces then front faces, and marks it changed before
// each (`needsUpdate`), so every draw also builds the material's program parameters and key again: two draw calls and
// some kilobytes of garbage a tile, every frame. Seen from above, a layer lying on the ground shows one face; drawn
// once with both faces (`forceSinglePass`) it should give the same picture; `__milano.ab` checks it view by view.
// Off by default (?single=1): one comparison found 16 pixels different at A, not yet explained.

/** the layers' draw order: they lie between the ground (-5) and the pavements (-4.2) */
const LOW = -4.5, HIGH = -4.3;

/** the transparent two-sided materials of the flat layers under `root` */
export function flatBlended(root: THREE.Object3D): THREE.Material[] {
  const out = new Set<THREE.Material>();
  root.traverse((o) => {
    const mm = (o as THREE.Mesh).material;
    if (!mm || o.renderOrder < LOW || o.renderOrder > HIGH) return;
    for (const m of Array.isArray(mm) ? mm : [mm]) if (m.transparent && m.side === THREE.DoubleSide) out.add(m);
  });
  return [...out];
}

/** one pass for `materials` (true) or three's two (false) */
export function singlePass(materials: THREE.Material[], on: boolean) {
  for (const m of materials) if (m.forceSinglePass !== on) { m.forceSinglePass = on; m.needsUpdate = true; }
}
