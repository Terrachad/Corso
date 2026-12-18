import * as THREE from 'three';
import { FOREST_CROWNS, PART_FOOT, TREE_FOOT, GROUND_CLEAR, crownClash, type Crown, type Footprints } from '../../city/placement';
import { TALL, KERB, KIT_Y } from '../models/streetKit';
import { ARM } from '../nightLights';

/**
 * The page's own check of what it placed (`__milano.audit()`): every instance as drawn, read back from its instanced
 * mesh, tested by the placement rules (src/city/placement.ts) as the map checker tests the city file
 * (tools/world/check-map.ts). Counts per kind and the first spots of each finding.
 *  - a foot in a house that stands on the ground, or on the drivable surface;
 *  - a tree's crown, a lamp's neck, a span wire reaching into a wall at its height;
 *  - a parked car in a house.
 */
export interface AuditInput {
  houses: Footprints;
  /** the surface the cars drive on */
  road: { isRoad(x: number, y: number): boolean };
  forest?: { instanceSets: readonly { kind: number; mats: Float32Array }[] } | null;
  avenue?: { instanceSets: readonly { habit: number; variant: number; mats: Float32Array }[] } | null;
  /** the row trees' crowns per habit, as they were fitted */
  avenueCrowns?: Crown[][];
  /** the street kit's two batches (part by the red of the instance colour: TALL, KERB) */
  kit?: (THREE.InstancedMesh | null | undefined)[];
  /** plain instanced placements not drawn from the kit (a hidden mesh is skipped: the kit draws its part) */
  meshes?: { part: string; mesh: THREE.InstancedMesh | null | undefined; foot: number; box?: [number, number] }[];
  /** the finer kit's copies as built (LodBatch.all): what has wheels is tested at its two ends too */
  fine?: { part: string; mats: Float32Array }[];
  wires?: THREE.LineSegments | null;
  parked?: readonly { x: number; z: number; h: number; y?: number }[];
  /** the houses alone, for the parked cars (a car parked on a deck stands over the houses under it, at its height) */
  parkedHouses?: Footprints;
  /** every instance of a mesh as built, where a distance culler draws only the near ones (InstanceCuller.all) */
  all?: (mesh: THREE.InstancedMesh) => { mats: Float32Array; cols: Float32Array | null } | null;
}

export function auditPlacements(a: AuditInput) {
  const placed: Record<string, number> = {}, found: Record<string, number> = {};
  const spots: { what: string; part: string; x: number; z: number }[] = [];
  const hit = (what: string, part: string, x: number, z: number) => {
    const k = `${what} ${part}`;
    found[k] = (found[k] ?? 0) + 1;
    if (spots.filter((s) => s.what === what).length < 12) spots.push({ what, part, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 });
  };
  const onRoad = (x: number, z: number, r: number) => {
    if (a.road.isRoad(x, z)) return true;
    for (let k = 0; k < 8; k++) { const t = (k / 8) * Math.PI * 2; if (a.road.isRoad(x + Math.cos(t) * r, z + Math.sin(t) * r)) return true; }
    return false;
  };
  const H = a.houses;
  // (a foot higher than half a metre stands on a deck: tested from above the deck's railing, src/city/decks.ts withDecks;
  // the deck's own surface is its ground, not a roadway it stands on)
  const foot = (part: string, x: number, z: number, r: number, turn = 0, y = 0) => {
    placed[part] = (placed[part] ?? 0) + 1;
    const up = y > 0.5 ? y + 1.7 : 0;
    if (!H.clear(x, z, r, up, up + (up ? 2.8 : 4.5))) hit('in a house', part, x, z);
    if (!up && onRoad(x, z, r)) hit('on the roadway', part, x, z);
    if (part === 'lampione' && H.firstWall(x, z, x + Math.cos(turn) * ARM, z + Math.sin(turn) * ARM, y + 8.2, y + 9.5) >= 0) hit('arm in a wall', part, x, z);
  };
  // (a matrix's turn about the up axis, its widths and its stretch)
  const pose = (m: ArrayLike<number>, i: number) => {
    const sx = Math.hypot(m[i], m[i + 1], m[i + 2]), sy = Math.hypot(m[i + 4], m[i + 5], m[i + 6]);
    return { x: m[i + 12], z: m[i + 14], scale: sx, stretch: sy / (sx || 1), turn: Math.atan2(-m[i + 2], m[i]) };
  };
  // the street kit: tall parts and kerbside parts
  // (every copy, drawn or not: a culler keeps only the near ones in the mesh)
  const every = (mesh: THREE.InstancedMesh) => {
    const got = a.all?.(mesh);
    return got ? { m: got.mats, col: got.cols, n: got.mats.length / 16 } : { m: mesh.instanceMatrix.array, col: mesh.instanceColor?.array ?? null, n: mesh.count };
  };
  for (const mesh of a.kit ?? []) {
    if (!mesh) continue;
    const names = mesh.name === 'kit-tall' ? TALL : KERB, { m, col, n } = every(mesh);
    for (let i = 0; i < n; i++) {
      const part = names[Math.round(col ? col[i * 3] : 0)] ?? '?';
      const p = pose(m, i * 16);
      // (a hung lamp hangs on its span: the span is tested below)
      if (part === 'hung_lamp') { placed[part] = (placed[part] ?? 0) + 1; continue; }
      foot(part, p.x, p.z, PART_FOOT[part] ?? 0.2, Math.atan2(m[i * 16 + 2], m[i * 16]), m[i * 16 + 13] - KIT_Y);
    }
  }
  // plain meshes: posts, poles, bollards, bins, shelters
  const v = new THREE.Vector3(), mm = new THREE.Matrix4();
  for (const { part, mesh, foot: r, box } of a.meshes ?? []) {
    if (!mesh || !mesh.visible) continue;
    const { m, n } = every(mesh);
    for (let i = 0; i < n; i++) {
      if (!box) { const p = pose(m, i * 16); foot(part, p.x, p.z, r, Math.atan2(m[i * 16 + 2], m[i * 16]), m[i * 16 + 13]); continue; }
      // (a shelter: its corners, in its own frame)
      placed[part] = (placed[part] ?? 0) + 1;
      mm.fromArray(m, i * 16);
      let inside = false, road = false;
      for (const [px, pz] of [[0, 0], [-box[0] / 2, -box[1] / 2], [box[0] / 2, -box[1] / 2], [-box[0] / 2, box[1] / 2], [box[0] / 2, box[1] / 2]]) {
        v.set(px, 0, pz).applyMatrix4(mm);
        if (H.at(v.x, v.z) >= 0) inside = true;
        if (a.road.isRoad(v.x, v.z)) road = true;
      }
      if (inside) hit('in a house', part, m[i * 16 + 12], m[i * 16 + 14]);
      if (road) hit('on the roadway', part, m[i * 16 + 12], m[i * 16 + 14]);
    }
  }
  // the single trees: foot and crown, by kind
  for (const { kind, mats } of a.forest?.instanceSets ?? []) {
    const crowns = FOREST_CROWNS[kind];
    for (let i = 0; i < mats.length; i += 16) {
      const p = pose(mats, i);
      placed.tree = (placed.tree ?? 0) + 1;
      if (!H.clear(p.x, p.z, TREE_FOOT * p.scale)) hit('in a house', 'tree', p.x, p.z);
      if (onRoad(p.x, p.z, TREE_FOOT * p.scale)) hit('on the roadway', 'tree', p.x, p.z);
      if (crowns && crownClash(H, crowns, p.x, p.z, p.scale, p.turn, p.stretch) > 0.05) hit('crown in a wall', 'tree', p.x, p.z);
    }
  }
  // the row trees
  for (const { habit, mats } of a.avenue?.instanceSets ?? []) {
    const crowns = a.avenueCrowns?.[habit];
    for (let i = 0; i < mats.length; i += 16) {
      const p = pose(mats, i);
      placed.rowTree = (placed.rowTree ?? 0) + 1;
      if (!H.clear(p.x, p.z, 0.68 * p.scale)) hit('in a house', 'rowTree', p.x, p.z);
      if (onRoad(p.x, p.z, 0.68 * p.scale)) hit('on the roadway', 'rowTree', p.x, p.z);
      if (crowns && crownClash(H, crowns, p.x, p.z, p.scale, p.turn, p.stretch) > 0.05) hit('crown in a wall', 'rowTree', p.x, p.z);
    }
  }
  // the tram overhead's wires, piece by piece, over the heights each passes
  if (a.wires) {
    const P = a.wires.geometry.getAttribute('position').array;
    for (let i = 0; i < P.length; i += 6) {
      placed.wire = (placed.wire ?? 0) + 1;
      if (H.firstWall(P[i], P[i + 2], P[i + 3], P[i + 5], Math.min(P[i + 1], P[i + 4]), Math.max(P[i + 1], P[i + 4]) + 0.01) >= 0) hit('through a wall', 'wire', (P[i] + P[i + 3]) / 2, (P[i + 2] + P[i + 5]) / 2);
    }
  }
  // the parked cars: their corners (a little in)
  const PH = a.parkedHouses ?? H;
  for (const s of a.parked ?? []) {
    placed.parkedCar = (placed.parkedCar ?? 0) + 1;
    const ux = Math.cos(s.h), uz = Math.sin(s.h), y = s.y ?? 0;
    for (const [l, w] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      if (PH.at(s.x + ux * 1.53 * l - uz * 0.59 * w, s.z + uz * 1.53 * l + ux * 0.59 * w, y, y + GROUND_CLEAR) >= 0) { hit('in a house', 'parkedCar', s.x, s.z); break; }
    }
  }
  // the finer kit: a foot each, and the two ends of what is long (half its length along its own +x)
  for (const { part, mats } of a.fine ?? []) {
    const half = /^(scooter|moto)/.test(part) ? 0.85 : /^bicycle/.test(part) ? 0.8 : part === 'bikemi' ? 0.6 : part === 'shelter' ? 1.6 : 0;
    const r = half ? 0.12 : part === 'bollard' || part === 'dock' ? 0.08 : 0.2;
    for (let i = 0; i < mats.length; i += 16) {
      const p = pose(mats, i);
      foot(part, p.x, p.z, r);
      if (half) for (const s of [1, -1]) {
        const x = p.x + Math.cos(p.turn) * half * s, z = p.z - Math.sin(p.turn) * half * s;
        if (!H.clear(x, z, 0.05, 0, 4.5)) hit('an end in a house', part, x, z);
        if (a.road.isRoad(x, z)) hit('an end on the roadway', part, x, z);
      }
    }
  }
  const total = Object.values(found).reduce((t, n) => t + n, 0);
  return { total, placed, found, spots };
}
