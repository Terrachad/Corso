import * as THREE from 'three';
import { TILE_M } from '../city/mapTiles';
import { uploadInstances } from './instanceUpload';

// The city's shared pieces (a lamp, a shutter, a balcony, a bollard: the piece pool's models, near, mid and far),
// laid by the thousand in every tile of the map and drawn as the street's furniture is: one instanced mesh a piece a
// level of detail for the whole city, so ten thousand shutters are a draw near, one mid and one far, wherever they
// stand.
//
// Each piece is drawn out to a distance of its own, as a game sets one a model (a bollard is gone at 150 m, a metro
// entrance stands to 600 m): past it nothing of it is drawn, and its tiles are not even looked at. Within it the
// copies are split by distance into near, mid and far. The copies are held a tile at a time, their matrices worked
// out once when the tile comes; a frame copies only those of the tiles within the piece's distance, and only once the
// eye has moved some metres since the last time. A tile let go drops its copies.

export interface PieceModel {
  id: string;
  /** near, mid and far: geometry and material each (a level may repeat the one before) */
  lods: [THREE.BufferGeometry, THREE.Material][];
  /** where each level hands over to the next, and past which nothing is drawn (m) */
  near: number; mid: number; far: number;
  /** whether it casts a shadow: its near level only (a mid or far copy's shadow is under a texel of the map) */
  shadows?: boolean;
}

/** a tile's copies of one piece, sorted into cells of CELL m: cell c's copies are from start[c] to start[c + 1] */
interface TileCopies { i: number; j: number; mats: Float32Array; pos: Float32Array; start: Int32Array }

/** the side of the cells a tile's copies are sorted into (m): a cell wholly within one level is copied in one go */
const CELL = 50;
const SIDE = Math.round(TILE_M / CELL);

export class PieceField {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[][] = [];
  private tiles: Map<string, TileCopies>[] = [];
  private lastX = Infinity; private lastZ = Infinity;
  /** copies held, and drawn per level at the last update */
  stats = { copies: 0, near: 0, mid: 0, far: 0, ms: 0 };

  constructor(readonly models: PieceModel[]) {
    this.group.name = 'pieces';
    this.group.matrixAutoUpdate = false;
    for (const m of models) {
      this.tiles.push(new Map());
      this.meshes.push(m.lods.map(([g, mat], lod) => {
        const im = new THREE.InstancedMesh(g, mat, 16);
        im.name = `${m.id} ${['near', 'mid', 'far'][lod]}`;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.frustumCulled = false; im.count = 0;
        im.castShadow = !!m.shadows && lod === 0; im.receiveShadow = true;
        im.matrixAutoUpdate = false;
        this.group.add(im);
        return im;
      }));
    }
  }

  /** a tile's copies of piece `k`: x, z, y, turn, scale each */
  addTile(k: number, i: number, j: number, copies: Float32Array) {
    const n = copies.length / 5, mats = new Float32Array(n * 16), pos = new Float32Array(n * 2);
    // (sorted by cell)
    const cellOf = (c: number) => {
      const a = Math.min(SIDE - 1, Math.max(0, Math.floor((copies[c * 5] - i * TILE_M) / CELL)));
      const b = Math.min(SIDE - 1, Math.max(0, Math.floor((copies[c * 5 + 1] - j * TILE_M) / CELL)));
      return a + b * SIDE;
    };
    const start = new Int32Array(SIDE * SIDE + 1), cells = new Int32Array(n);
    for (let c = 0; c < n; c++) { cells[c] = cellOf(c); start[cells[c] + 1]++; }
    for (let c = 0; c < SIDE * SIDE; c++) start[c + 1] += start[c];
    const at = start.slice(0, SIDE * SIDE);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    for (let c = 0; c < n; c++) {
      const x = copies[c * 5], z = copies[c * 5 + 1], y = copies[c * 5 + 2], turn = copies[c * 5 + 3], sc = copies[c * 5 + 4];
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, turn); p.set(x, y, z); s.set(sc, sc, sc);
      const w = at[cells[c]]++;
      m4.compose(p, q, s).toArray(mats, w * 16);
      pos[w * 2] = x; pos[w * 2 + 1] = z;
    }
    const key = `${i},${j}`, had = this.tiles[k].get(key);
    if (had) this.stats.copies -= had.pos.length / 2;
    this.tiles[k].set(key, { i, j, mats, pos, start });
    this.stats.copies += n;
    this.lastX = Infinity;
  }

  /** a tile let go: its copies of every piece */
  dropTile(i: number, j: number) {
    const key = `${i},${j}`;
    for (const t of this.tiles) { const had = t.get(key); if (had) { this.stats.copies -= had.pos.length / 2; t.delete(key); } }
    this.lastX = Infinity;
  }

  private lastH = Infinity;
  /**
   * The copies within each piece's distance of the eye (x, z), split by level, those well behind it (`look`, the
   * view's heading on the ground) left out: redone once the eye has moved `step` m or turned a tenth of a radian.
   */
  update(x: number, z: number, look?: [number, number], step = 8) {
    const h = look ? Math.atan2(look[1], look[0]) : 0;
    const turned = look ? Math.abs(Math.atan2(Math.sin(h - this.lastH), Math.cos(h - this.lastH))) > 0.1 : false;
    if (Math.hypot(x - this.lastX, z - this.lastZ) < step && !turned) return;
    const t0 = performance.now();
    this.lastX = x; this.lastZ = z; this.lastH = h;
    const lx = look ? Math.cos(h) : 0, lz = look ? Math.sin(h) : 0;
    this.stats.near = this.stats.mid = this.stats.far = 0;
    this.models.forEach((m, k) => {
      const meshes = this.meshes[k], counts = [0, 0, 0];
      const n2 = m.near * m.near, m2 = m.mid * m.mid, f2 = m.far * m.far;
      // (the tiles within reach)
      const near: TileCopies[] = [];
      for (const t of this.tiles[k].values()) {
        const dx = Math.max(t.i * TILE_M - x, 0, x - (t.i + 1) * TILE_M), dz = Math.max(t.j * TILE_M - z, 0, z - (t.j + 1) * TILE_M);
        if (dx * dx + dz * dz > f2) continue;
        // (a tile wholly behind the eye: its centre's direction against the heading, with the tile's half-diagonal)
        if (look) { const cx = (t.i + 0.5) * TILE_M - x, cz = (t.j + 0.5) * TILE_M - z, cd = Math.hypot(cx, cz); if (cd > TILE_M * 0.75 && (cx * lx + cz * lz) / cd < -0.2 - (TILE_M * 0.75) / cd) continue; }
        near.push(t);
      }
      // (each level's mesh grown as its copies need, what it holds kept: sized to what is drawn, not to what is near)
      const arrs = meshes.map((im) => im.instanceMatrix.array as Float32Array);
      const need = (l: number, add: number) => {
        if ((counts[l] + add) * 16 <= arrs[l].length) return;
        meshes[l] = this.room(meshes[l], counts[l] + add, counts[l]);
        arrs[l] = meshes[l].instanceMatrix.array as Float32Array;
      };
      const bands = [m.near, m.mid, m.far];
      for (const t of near) {
        const P = t.pos, M = t.mats, S = t.start;
        for (let cell = 0; cell < SIDE * SIDE; cell++) {
          const c0 = S[cell], c1 = S[cell + 1];
          if (c0 === c1) continue;
          // (the cell's nearest and furthest points from the eye)
          const bx0 = t.i * TILE_M + (cell % SIDE) * CELL, bz0 = t.j * TILE_M + Math.floor(cell / SIDE) * CELL;
          const nx = Math.max(bx0 - x, 0, x - bx0 - CELL), nz = Math.max(bz0 - z, 0, z - bz0 - CELL);
          const lo = Math.hypot(nx, nz);
          if (lo > m.far) continue;
          const fx = Math.max(Math.abs(bx0 - x), Math.abs(bx0 + CELL - x)), fz = Math.max(Math.abs(bz0 - z), Math.abs(bz0 + CELL - z));
          const hi = Math.hypot(fx, fz);
          // (a cell wholly behind the eye, past 40 m: left out)
          if (look && lo > 40) { const cx = bx0 + CELL / 2 - x, cz = bz0 + CELL / 2 - z, cd = Math.hypot(cx, cz); if ((cx * lx + cz * lz) / cd < -0.35 - CELL * 0.71 / cd) continue; }
          // (wholly within one level: copied in one go)
          let whole = -1;
          for (let l = 0; l < 3; l++) if (hi < bands[l] && (l === 0 || lo >= bands[l - 1])) { whole = l; break; }
          if (whole >= 0) {
            const l = Math.min(meshes.length - 1, whole);
            need(l, c1 - c0);
            arrs[l].set(M.subarray(c0 * 16, c1 * 16), counts[l] * 16);
            counts[l] += c1 - c0;
            continue;
          }
          for (let c = c0; c < c1; c++) {
            const dx = P[c * 2] - x, dz = P[c * 2 + 1] - z, d2 = dx * dx + dz * dz;
            if (d2 > f2) continue;
            // (well behind the eye: left out; within 40 m kept, for the shadows and the mirrors)
            if (look && d2 > 1600 && dx * lx + dz * lz < -0.35 * Math.sqrt(d2)) continue;
            const l = Math.min(meshes.length - 1, d2 < n2 ? 0 : d2 < m2 ? 1 : 2);
            need(l, 1);
            // (sixteen numbers copied by hand: a view made a copy was the update's main cost)
            const A = arrs[l], o = counts[l] * 16, from = c * 16;
            for (let e = 0; e < 16; e++) A[o + e] = M[from + e];
            counts[l]++;
          }
        }
      }
      meshes.forEach((im, l) => { im.count = counts[l]; uploadInstances(im, counts[l], false); });
      this.stats.near += counts[0]; this.stats.mid += counts[1]; this.stats.far += counts[2];
    });
    this.stats.ms = Math.round((performance.now() - t0) * 10) / 10;
  }

  /** one like `m` in its place, with room for `n` copies, its first `keep` copies kept */
  private room(m: THREE.InstancedMesh, n: number, keep = 0) {
    const g = new THREE.InstancedMesh(m.geometry, m.material, Math.ceil(n * 1.5));
    if (keep) (g.instanceMatrix.array as Float32Array).set((m.instanceMatrix.array as Float32Array).subarray(0, keep * 16));
    g.name = m.name; g.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    g.frustumCulled = false; g.count = 0; g.castShadow = m.castShadow; g.receiveShadow = m.receiveShadow; g.matrixAutoUpdate = false;
    this.group.add(g); this.group.remove(m); m.dispose();
    return g;
  }
}
