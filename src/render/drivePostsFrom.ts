// The city's posts for the car you drive (src/sim/drivePosts.ts), read from what the city draws: the street kit's two
// batches (each copy's part is in its instance colour's red, src/render/models/streetKit.ts), or without the kit the
// signal poles and the lamp posts' own meshes; and the trees' trunks (the map's trees and the avenue rows).
import type * as THREE from 'three';
import { PostGrid } from '../sim/drivePosts';
import { TALL, KERB } from './models/streetKit';

/** a part's stem or body at the height a car meets it (m): the round foot of a post, the trunk of a tree */
const PART_R: Record<string, number> = {
  tram_pole: 0.14, lampione: 0.12, signal: 0.09, edicola: 0.95, bollard: 0.09, panettone: 0.33, bin: 0.24,
  sign_stop: 0.04, sign_precedenza: 0.04, sign_sosta: 0.04, sign_pedoni: 0.04, sign_trenta: 0.04, sign_dritto: 0.04,
};

export function drivePostsFrom(o: {
  tall?: THREE.InstancedMesh | null; kerb?: THREE.InstancedMesh | null;
  poles?: readonly [number, number][]; lampPosts?: THREE.InstancedMesh | null;
  /** the map's trees: x, z, scale, tint per tree */
  trees?: ArrayLike<number>;
  avenue?: readonly { x: number; z: number; scale: number }[];
}) {
  const grid = new PostGrid();
  const kit = (mesh: THREE.InstancedMesh | null | undefined, names: string[]) => {
    if (!mesh || !mesh.instanceColor) return false;
    const M = mesh.instanceMatrix.array as Float32Array, C = mesh.instanceColor.array as Float32Array;
    for (let i = 0; i < mesh.count; i++) {
      const r = PART_R[names[Math.round(C[i * 3])]];
      if (r) grid.add(M[i * 16 + 12], M[i * 16 + 14], r);
    }
    return true;
  };
  const tallDone = kit(o.tall, TALL);
  kit(o.kerb, KERB);
  if (!tallDone) {
    for (const [x, z] of o.poles ?? []) grid.add(x, z, 0.09);
    const L = o.lampPosts;
    if (L) { const M = L.instanceMatrix.array as Float32Array; for (let i = 0; i < L.count; i++) grid.add(M[i * 16 + 12], M[i * 16 + 14], 0.12); }
  }
  // (a card tree's trunk stands about 0.22 m round its middle at scale 1, an avenue plane's 0.3)
  const T = o.trees;
  if (T) for (let i = 0; i + 3 < T.length; i += 4) grid.add(T[i], T[i + 1], 0.22 * T[i + 2]);
  for (const t of o.avenue ?? []) grid.add(t.x, t.z, 0.3 * t.scale);
  return grid;
}
