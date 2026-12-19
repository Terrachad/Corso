// The businesses' ground-floor fronts (src/city/shopfronts.ts): one model per kind of business, made in Blender, in
// models/shopfronts/<kind>.glb with the kinds' manifest models/shopfronts/fronts.json (kept out of git with the
// other models). Each front is fitted to its bay as the models are built to be fitted:
//  - across: the opening is scaled to the facade's own shop opening, or less where its jambs would reach past the
//    bay into the next one (the whole front stays inside its bay);
//  - up: `lower` (plinth, display, door) keeps its height, `transom` stretches to the opening's top, the `head`
//    (sign board, shutter box, the pharmacy's cross) and the `awning` sit on that top at their own size. An opening
//    lower than the door zone squeezes `lower` and drops the transom; one too low for a walking height under the
//    awning's valance (2.45 m, clear of a terrace's parasol) has no awning.
// Every part is one InstancedMesh per material, drawn near the camera only (src/render/instanceCuller.ts).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FRONT_KINDS, FRONT_SIGNS, PLACE_STRIDE, PL } from '../city/shopfronts';

interface Manifest {
  kind: string; opening: [number, number]; lower_h: number; jamb: number; words: string[]; interiors: string[];
  word_interior: Record<string, number>; awning: string[]; parts: string[]; brackets_z?: number;
}
interface KindModel { m: Manifest; parts: Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material }[]> }
export interface FrontModels { kinds: (KindModel | null)[] }

/** the awning's lowest point under the opening's top (m, its valance's foot): from the models' own sizes */
const AWNING_DROP = 0.8;
/** the least height left under an awning's valance (m): over the walking room, and over a terrace's parasol, which the
 *  pavement's scene stands 2.16 m out from the wall (src/render/streetScene.ts): its cloth comes to 2.37 m where the
 *  awning ends, 1.45 m out */
const HEADROOM = 2.45;

export async function loadShopfronts(base: string): Promise<FrontModels | null> {
  try {
    const res = await fetch(base + 'fronts.json');
    if (!res.ok) return null;
    const all = (await res.json()) as { kinds: Record<string, Manifest> };
    const loader = new GLTFLoader();
    const kinds = await Promise.all(FRONT_KINDS.map(async (kind): Promise<KindModel | null> => {
      const m = all.kinds[kind];
      if (!m) return null;
      // (the sign faces are matched by word, so a model built with its words in another order still reads right)
      if (m.words.join() !== FRONT_SIGNS[kind].join()) console.warn(`shopfronts: ${kind}'s sign words differ from the code's`);
      try {
        const gltf = await loader.loadAsync(`${base}${kind}.glb`);
        gltf.scene.updateMatrixWorld(true);
        const parts = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material }[]>();
        for (const name of m.parts) {
          const node = gltf.scene.getObjectByName(name);
          if (!node) continue;
          const list: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = [];
          node.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            const g = mesh.geometry.clone();
            // (the part's own node stands at its origin; its children's offsets are kept)
            const local = new THREE.Matrix4().copy(node.matrixWorld).invert().multiply(mesh.matrixWorld);
            g.applyMatrix4(local);
            const mat = mesh.material as THREE.MeshStandardMaterial;
            if (mat.transparent && mat.map) { mat.alphaTest = 0.4; mat.transparent = false; }     // cut letters
            else if (mat.transparent) mat.depthWrite = false;                                    // glass, lace
            list.push({ geometry: g, material: mat });
          });
          if (list.length) parts.set(name, list);
        }
        return { m, parts };
      } catch (e) {
        console.warn(`shopfronts: ${kind} not loaded`, e);
        return null;
      }
    }));
    return kinds.some(Boolean) ? { kinds } : null;
  } catch {
    return null;
  }
}

export interface FrontStats { placed: number; drawn: number; noModel: number; noAwning: number; squeezed: number; narrowed: number }

/** Builds the instanced parts of every front placed (PL records from the worker). Returns the meshes to add and cull. */
export function buildShopfronts(models: FrontModels, place: Float32Array): { meshes: THREE.InstancedMesh[]; stats: FrontStats } {
  const stats: FrontStats = { placed: place.length / PLACE_STRIDE, drawn: 0, noModel: 0, noAwning: 0, squeezed: 0, narrowed: 0 };
  // per kind and part: the matrices (and colours, for the awnings) of its copies
  const sets = new Map<string, { kind: number; part: string; mats: number[]; cols: number[] }>();
  const add = (kind: number, part: string, m: THREE.Matrix4, col?: THREE.Color) => {
    const key = `${kind}:${part}`;
    let s = sets.get(key); if (!s) sets.set(key, (s = { kind, part, mats: [], cols: [] }));
    s.mats.push(...m.elements);
    if (col) s.cols.push(col.r, col.g, col.b);
  };
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), sc = new THREE.Vector3(), m4 = new THREE.Matrix4(), c = new THREE.Color();
  for (let i = 0; i < place.length; i += PLACE_STRIDE) {
    const kind = place[i + PL.KIND] | 0, M = models.kinds[kind];
    if (!M) { stats.noModel++; continue; }
    const { m } = M;
    const [OW, OH] = m.opening, LH = m.lower_h, TH = OH - LH;
    const x = place[i + PL.X], y = place[i + PL.Y], z = place[i + PL.Z], nx = place[i + PL.NX], nz = place[i + PL.NZ];
    const W = place[i + PL.W], H = place[i + PL.H], room = place[i + PL.ROOM];
    // across: the opening's own width, unless the jambs would then reach into the next bay
    let s = W / OW;
    const fit = (W / 2 + room - 0.02) / (OW / 2 + m.jamb);
    if (fit < s) { s = fit; stats.narrowed++; }
    q.setFromAxisAngle(up, Math.atan2(nx, nz));
    const at = (h: number, sy: number) => { p.set(x, y + h, z); sc.set(s, sy, 1); return m4.compose(p, q, sc); };
    // up: the door zone at its height; the transom stretched to the opening's top (none under a squeezed door zone)
    const squeeze = H < LH + 0.12;
    const sl = squeeze ? H / LH : 1, st = squeeze ? 0 : (H - LH) / TH;
    if (squeeze) stats.squeezed++;
    const word = m.words[place[i + PL.SIGN] | 0] ?? m.words[0];
    const v = m.word_interior[word] ?? 0;
    add(kind, 'lower', at(0, sl));
    add(kind, `interior_lower_${v}`, at(0, sl));
    if (st > 0) { add(kind, 'transom', at(LH, st)); add(kind, `interior_transom_${v}`, at(LH, st)); }
    add(kind, 'head', at(H, 1));
    add(kind, `sign_${m.words.indexOf(word)}`, at(H, 1));
    if (m.awning.length) {
      if (H - AWNING_DROP >= HEADROOM) { const seed = place[i + PL.SEED] | 0; c.set(m.awning[seed % m.awning.length]); add(kind, 'awning', at(H, 1), c); }
      else stats.noAwning++;
    }
    stats.drawn++;
  }
  const meshes: THREE.InstancedMesh[] = [];
  for (const s of sets.values()) {
    const parts = models.kinds[s.kind]!.parts.get(s.part);
    if (!parts) continue;
    const n = s.mats.length / 16;
    for (const { geometry, material } of parts) {
      const im = new THREE.InstancedMesh(geometry, material, n);
      im.name = `front-${FRONT_KINDS[s.kind]}-${s.part}`;
      (im.instanceMatrix.array as Float32Array).set(s.mats);
      im.instanceMatrix.needsUpdate = true;
      if (s.cols.length) {
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(s.cols), 3);
      }
      const glass = (material as THREE.MeshStandardMaterial).transparent;
      im.castShadow = !glass && !s.part.startsWith('interior') && !s.part.startsWith('sign');
      im.receiveShadow = !s.part.startsWith('interior');
      im.matrixAutoUpdate = false;
      meshes.push(im);
    }
  }
  return { meshes, stats };
}
