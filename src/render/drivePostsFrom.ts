// The city's posts for the car you drive (src/sim/drivePosts.ts), read from what the city draws: the street kit's two
// batches (each copy's part is in its instance colour's red, src/render/models/streetKit.ts), or without the kit the
// signal poles and the lamp posts' own meshes; and the trees' trunks (the map's trees and the avenue rows). The scene's
// x, z are the ground's x, y and its y the height. What a car would knock over rather than stop on (bins, bollards,
// signs) is left out: met as a solid it would stop the car dead, and drawn standing it cannot be knocked over yet.
import type * as THREE from 'three';
import { PostGrid, type PostKind } from '../sim/drivePosts';
import { TALL, KERB } from './models/streetKit';

/** a part's stem or body at the height a car meets it (m), how tall it stands (m), and what it is: the parts a car stops
 *  on (a concrete panettone too); bins, bollards and signs are not among them */
const PART: Record<string, [number, number, PostKind]> = {
  tram_pole: [0.14, 8, 'tram pole'], lampione: [0.12, 6, 'lamp post'], signal: [0.09, 3, 'signal'], edicola: [0.95, 2.6, 'kiosk'],
  panettone: [0.33, 0.5, 'panettone'],
};

export function drivePostsFrom(o: {
  tall?: THREE.InstancedMesh | null; kerb?: THREE.InstancedMesh | null;
  poles?: readonly [number, number][]; lampPosts?: THREE.InstancedMesh | null;
  /** the map's trees: x, z, scale, tint per tree */
  trees?: ArrayLike<number>;
  avenue?: readonly { x: number; z: number; scale: number }[];
  /** every copy of a mesh as built, where a culler has taken its buffer over (it draws only those near) */
  built?: (mesh: THREE.InstancedMesh) => { mats: Float32Array; cols: Float32Array | null } | null;
}) {
  const grid = new PostGrid();
  const copies = (mesh: THREE.InstancedMesh) => {
    const b = o.built?.(mesh);
    return b ? { M: b.mats, C: b.cols, n: b.mats.length / 16 } : { M: mesh.instanceMatrix.array as Float32Array, C: (mesh.instanceColor?.array as Float32Array | undefined) ?? null, n: mesh.count };
  };
  const kit = (mesh: THREE.InstancedMesh | null | undefined, names: string[]) => {
    if (!mesh) return false;
    const { M, C, n } = copies(mesh);
    if (!C) return false;
    for (let i = 0; i < n; i++) {
      const p = PART[names[Math.round(C[i * 3])]];
      if (p) grid.add(M[i * 16 + 12], M[i * 16 + 14], p[0], M[i * 16 + 13], p[1], p[2]);
    }
    return true;
  };
  const tallDone = kit(o.tall, TALL);
  kit(o.kerb, KERB);
  if (!tallDone) {
    for (const [x, z] of o.poles ?? []) grid.add(x, z, 0.09, 0, 3, 'signal');
    const L = o.lampPosts;
    if (L) { const { M, n } = copies(L); for (let i = 0; i < n; i++) grid.add(M[i * 16 + 12], M[i * 16 + 14], 0.12, M[i * 16 + 13], 6, 'lamp post'); }
  }
  // (a card tree's trunk stands about 0.22 m round its middle at scale 1, an avenue plane's 0.3; both on the ground)
  const T = o.trees;
  if (T) for (let i = 0; i + 3 < T.length; i += 4) grid.add(T[i], T[i + 1], 0.22 * T[i + 2], 0, 3 * T[i + 2], 'tree');
  for (const t of o.avenue ?? []) grid.add(t.x, t.z, 0.3 * t.scale, 0, 3 * t.scale, 'avenue tree');
  return grid;
}
