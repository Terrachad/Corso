import type * as THREE from 'three';

/**
 * Sends an instanced mesh's copies to the graphics card: only the `n` in use, not the whole of a buffer sized
 * for every copy in the city. (Flagging the attribute alone re-sends all of it: for the trees, chimneys and lamps
 * that was megabytes each time the view was sorted, and for the cars every frame.) Nothing is sent for none.
 */
export function uploadInstances(mesh: THREE.InstancedMesh, n = mesh.count, colour = true) {
  if (n <= 0) return;
  const m = mesh.instanceMatrix;
  m.clearUpdateRanges(); m.addUpdateRange(0, n * 16); m.needsUpdate = true;
  const c = mesh.instanceColor;
  if (colour && c) { c.clearUpdateRanges(); c.addUpdateRange(0, n * 3); c.needsUpdate = true; }
}

/** the colours alone */
export function uploadColours(mesh: THREE.InstancedMesh, n = mesh.count) {
  const c = mesh.instanceColor;
  if (n <= 0 || !c) return;
  c.clearUpdateRanges(); c.addUpdateRange(0, n * 3); c.needsUpdate = true;
}

/** one copy's matrix from `src` (at float `si`) to `dst` (at float `di`), without a view object to collect */
export function copy16(dst: Float32Array, di: number, src: Float32Array, si: number) {
  for (let k = 0; k < 16; k++) dst[di + k] = src[si + k];
}
