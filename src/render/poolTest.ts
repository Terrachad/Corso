import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TILE_M } from '../city/mapTiles';
import { PieceField, type PieceModel } from './pieceField';

// ?pool=1: the load the city is about to carry, laid ahead of time to size the budget a tile (design/PERF.md). The
// piece pool's published models (near, mid and far, served from pool-test/<id>/ beside the app: they are not part of
// the repository) are laid at the counts a tile is planned to hold: the facade's pieces along every wall at the rate
// a Milanese front carries them, the street's at so many a tile. Where they stand is not where they will stand; how
// many there are, and how far each is drawn, is.

/** a piece, the copies a metre of wall (or a tile), and its distances: near, mid, drawn out to (m) */
interface Planned { id: string; perWallM?: number; perTile?: number; near: number; mid: number; far: number; place: 'front' | 'top' | 'foot' | 'street' | 'ground' }

export const PLANNED: Planned[] = [
  { id: 'shutter-tapparella-01', perWallM: 0.6, near: 40, mid: 120, far: 250, place: 'front' },
  { id: 'sill-stone-01', perWallM: 0.6, near: 40, mid: 120, far: 250, place: 'front' },
  { id: 'hood-window-cornice-01', perWallM: 0.2, near: 40, mid: 120, far: 250, place: 'front' },
  { id: 'balcony-iron-balconette-01', perWallM: 0.15, near: 40, mid: 150, far: 300, place: 'front' },
  { id: 'balcony-stone-consoles-01', perWallM: 0.05, near: 40, mid: 150, far: 300, place: 'front' },
  { id: 'cornice-bracketed-01', perWallM: 0.08, near: 60, mid: 200, far: 500, place: 'top' },
  { id: 'gutter-halfround-01', perWallM: 0.08, near: 60, mid: 200, far: 400, place: 'top' },
  { id: 'pipe-downpipe-01', perWallM: 0.06, near: 40, mid: 120, far: 200, place: 'foot' },
  { id: 'door-portone-01', perWallM: 0.03, near: 40, mid: 120, far: 250, place: 'foot' },
  { id: 'lamp-post-side-01', perTile: 250, near: 60, mid: 200, far: 600, place: 'street' },
  { id: 'bollard-granite-01', perTile: 300, near: 30, mid: 80, far: 150, place: 'street' },
  { id: 'bollard-stainless-01', perTile: 150, near: 30, mid: 80, far: 150, place: 'street' },
  { id: 'cover-round-01', perTile: 200, near: 25, mid: 60, far: 120, place: 'ground' },
  { id: 'grate-road-01', perTile: 200, near: 25, mid: 60, far: 120, place: 'ground' },
  { id: 'shrub-box-01', perTile: 100, near: 40, mid: 120, far: 250, place: 'street' },
  { id: 'pot-laurel-01', perTile: 60, near: 40, mid: 120, far: 250, place: 'street' },
  { id: 'tram-pole-stepped-01', perTile: 80, near: 60, mid: 200, far: 500, place: 'street' },
  { id: 'tram-hanger-01', perTile: 80, near: 40, mid: 150, far: 300, place: 'street' },
  { id: 'stop-shelter-01', perTile: 4, near: 60, mid: 200, far: 600, place: 'street' },
  { id: 'metro-entrance-01', perTile: 1, near: 80, mid: 250, far: 800, place: 'street' },
];

/** one level of a piece: its meshes joined into one geometry (a group a material where they differ) */
async function level(url: string): Promise<[THREE.BufferGeometry, THREE.Material | THREE.Material[]] | null> {
  let gltf;
  try { gltf = await new GLTFLoader().loadAsync(url); } catch { return null; }
  const geos: THREE.BufferGeometry[] = [], mats: THREE.Material[] = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    // (Z up in the pool, Y up here: glTF is already Y up; only the attributes every part has are kept)
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    geos.push(g.index ? g : g); mats.push(Array.isArray(m.material) ? m.material[0] : m.material);
  });
  if (!geos.length) return null;
  const same = mats.every((x) => x === mats[0]);
  const joined = mergeGeometries(geos.map((g) => (g.index ? g : g)), !same);
  if (!joined) return null;
  return [joined, same ? mats[0] : mats];
}

export interface PoolTest { field: PieceField; copies: number; perTile: number; models: number; bytes: number; tris: { near: number; mid: number; far: number }[] }

/** the pool's pieces laid over the map's tiles; `walls`: the wall segments (ax, az, bx, bz) */
export async function poolTest(base: string, tiles: [number, number][], walls: Float32Array, onRoad: (x: number, z: number) => boolean): Promise<PoolTest> {
  const models: PieceModel[] = [], plans: Planned[] = [], tris: PoolTest['tris'] = [];
  let bytes = 0;
  for (const p of PLANNED) {
    const lods: [THREE.BufferGeometry, THREE.Material][] = [];
    for (const lod of ['near', 'mid', 'far']) {
      const got = await level(`${base}${p.id}/${lod}.glb`);
      if (got) lods.push(got as [THREE.BufferGeometry, THREE.Material]);
      else if (lods.length) lods.push(lods[lods.length - 1]);
    }
    if (!lods.length) continue;
    for (const [g] of lods) { bytes += g.index ? g.index.array.byteLength : 0; for (const n in g.attributes) bytes += (g.attributes[n].array as Float32Array).byteLength; }
    tris.push({ near: (lods[0][0].index?.count ?? lods[0][0].getAttribute('position').count) / 3, mid: (lods[1][0].index?.count ?? 0) / 3, far: (lods[2][0].index?.count ?? 0) / 3 });
    // (a shadow only from what stands a metre or more: a sill, a shutter, a bollard or a cover throws none worth a draw)
    const box = new THREE.Box3().setFromBufferAttribute(lods[0][0].getAttribute('position') as THREE.BufferAttribute);
    const tall = box.max.y - box.min.y >= 1 || box.max.x - box.min.x >= 2;
    models.push({ id: p.id, lods, near: p.near, mid: p.mid, far: p.far, shadows: p.place !== 'ground' && tall });
    plans.push(p);
  }
  const field = new PieceField(models);
  // (the walls a tile holds, by the tile of their middle)
  const byTile = new Map<string, number[]>();
  for (let k = 0; k < walls.length; k += 4) {
    const key = `${Math.floor((walls[k] + walls[k + 2]) / 2 / TILE_M)},${Math.floor((walls[k + 1] + walls[k + 3]) / 2 / TILE_M)}`;
    let l = byTile.get(key); if (!l) byTile.set(key, (l = [])); l.push(k);
  }
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let copies = 0;
  for (const [i, j] of tiles) {
    const W = byTile.get(`${i},${j}`) ?? [];
    const len = W.map((k) => Math.hypot(walls[k + 2] - walls[k], walls[k + 3] - walls[k + 1]));
    const total = len.reduce((a, b) => a + b, 0);
    // (a wall picked by its length)
    const cum = new Float64Array(len.length); len.reduce((a, b, n) => (cum[n] = a + b), 0);
    const pick = () => { const r = rnd() * total; let lo = 0, hi = cum.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid; } return lo; };
    plans.forEach((p, k) => {
      const n = Math.round(p.perWallM ? p.perWallM * total : p.perTile ?? 0);
      if (!n || (p.perWallM && !W.length)) return;
      const out = new Float32Array(n * 5);
      for (let c = 0; c < n; c++) {
        let x: number, z: number, turn: number, y = 0;
        if (W.length) {
          const w = W[pick()], t = rnd();
          const ax = walls[w], az = walls[w + 1], bx = walls[w + 2], bz = walls[w + 3];
          const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
          x = ax + dx * t; z = az + dz * t; turn = Math.atan2(-dz, dx);
          const off = p.place === 'street' || p.place === 'ground' ? 2.5 + rnd() * 2 : 0.05;
          x += (dz / l) * off; z -= (dx / l) * off;
          y = p.place === 'front' ? 3 + 3.2 * Math.floor(rnd() * 5) : p.place === 'top' ? 17 : 0;
        } else { x = (i + rnd()) * TILE_M; z = (j + rnd()) * TILE_M; turn = rnd() * 6.28; }
        if (p.place === 'ground' && !onRoad(x, z)) { /* where it is matters little here: kept */ }
        out.set([x, z, y, turn, 1], c * 5);
      }
      field.addTile(k, i, j, out);
      copies += n;
    });
  }
  return { field, copies, perTile: Math.round(copies / Math.max(1, tiles.length)), models: models.length, bytes, tris };
}
