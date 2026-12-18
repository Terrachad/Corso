// The city's posts for the car you drive (src/sim/drivePosts.ts), read from what the city draws: the street kit's two
// batches (each copy's part is in its instance colour's red, src/render/models/streetKit.ts), or without the kit the
// signal poles and the lamp posts' own meshes; and the trees' trunks (the map's trees and the avenue rows). The scene's
// x, z are the ground's x, y and its y the height. What a car knocks over rather than stops on (bins, bollards, signs)
// has a mass, and each kit copy is kept by its post's id, so a knocked one can be flung (src/render/knockedProps.ts).
import type * as THREE from 'three';
import { PostGrid, type PostKind } from '../sim/drivePosts';
import { TALL, KERB } from './models/streetKit';

/** a part's stem or body at the height a car meets it (m), how tall it stands (m), what it is, and its mass for one a car
 *  knocks over (kg; 0: it stops the car, a concrete panettone too) */
const PART: Record<string, [number, number, PostKind, number]> = {
  tram_pole: [0.14, 8, 'tram pole', 0], lampione: [0.12, 6, 'lamp post', 0], signal: [0.09, 3, 'signal', 0], edicola: [0.95, 2.6, 'kiosk', 0],
  panettone: [0.33, 0.5, 'panettone', 0],
  bollard: [0.09, 0.9, 'bollard', 40], bin: [0.24, 1.1, 'bin', 15],
  sign_stop: [0.04, 2.5, 'sign', 12], sign_precedenza: [0.04, 2.5, 'sign', 12], sign_sosta: [0.04, 2.5, 'sign', 12], sign_pedoni: [0.04, 2.5, 'sign', 12], sign_trenta: [0.04, 2.5, 'sign', 12], sign_dritto: [0.04, 2.5, 'sign', 12],
};

/** a knockable post's copy: its mesh, its index there as built, and its stem's radius */
/** how high what stands under a bridge's deck reaches, for the car you drive (m): well under any deck's soffit */
const UNDER_DECK = 2.5;

export interface PostSource { mesh: THREE.InstancedMesh; index: number; r: number; h: number }

export function drivePostsFrom(o: {
  tall?: THREE.InstancedMesh | null; kerb?: THREE.InstancedMesh | null;
  poles?: readonly [number, number][]; lampPosts?: THREE.InstancedMesh | null;
  /** the map's trees: x, z, scale, tint per tree */
  trees?: ArrayLike<number>;
  avenue?: readonly { x: number; z: number; scale: number }[];
  /** every copy of a mesh as built, where a culler has taken its buffer over (it draws only those near) */
  built?: (mesh: THREE.InstancedMesh) => { mats: Float32Array; cols: Float32Array | null } | null;
  /** is (x, y) under a bridge's deck? What stands there reaches no higher than UNDER_DECK, so a car up on the deck
   *  passes over it (a tree's crown goes on through the deck, its trunk does not) */
  under?: (x: number, y: number) => boolean;
}) {
  const grid = new PostGrid(), sources = new Map<number, PostSource>();
  const add = (x: number, y: number, r: number, z: number, h: number, kind: PostKind, mass = 0) =>
    grid.add(x, y, r, z, o.under?.(x, y) ? Math.min(h, UNDER_DECK) : h, kind, mass);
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
      if (!p) continue;
      const id = add(M[i * 16 + 12], M[i * 16 + 14], p[0], M[i * 16 + 13], p[1], p[2], p[3]);
      if (p[3] > 0 && id >= 0) sources.set(id, { mesh, index: i, r: p[0], h: p[1] });
    }
    return true;
  };
  const tallDone = kit(o.tall, TALL);
  kit(o.kerb, KERB);
  if (!tallDone) {
    for (const [x, z] of o.poles ?? []) add(x, z, 0.09, 0, 3, 'signal');
    const L = o.lampPosts;
    if (L) { const { M, n } = copies(L); for (let i = 0; i < n; i++) add(M[i * 16 + 12], M[i * 16 + 14], 0.12, M[i * 16 + 13], 6, 'lamp post'); }
  }
  // (a card tree's trunk stands about 0.22 m round its middle at scale 1, an avenue plane's 0.3; both on the ground)
  const T = o.trees;
  if (T) for (let i = 0; i + 3 < T.length; i += 4) add(T[i], T[i + 1], 0.22 * T[i + 2], 0, 3 * T[i + 2], 'tree');
  for (const t of o.avenue ?? []) add(t.x, t.z, 0.3 * t.scale, 0, 3 * t.scale, 'avenue tree');
  return { grid, sources };
}
