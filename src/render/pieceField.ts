import * as THREE from 'three';
import { uploadInstances } from './instanceUpload';

// The city's shared pieces (a lamp, a shutter, a balcony, a bollard: the piece pool's models, near, mid and far),
// laid by the thousand in every tile of the map and drawn as the street's furniture is: one instanced mesh a piece a
// level of detail for the whole city, so ten thousand shutters are a draw near, one mid and one far, wherever they
// stand.
//
// Each piece is drawn out to a distance of its own, as a game sets one a model (a bollard is gone at 150 m, a metro
// entrance stands to 600 m): past it nothing of it is drawn. Within it the copies are split by distance into near,
// mid and far, and those behind the house fronts are left out. All of that is worked out off the page
// (./pieces.worker.ts), which holds every tile's copies; the page asks again once the eye has moved, and uploads the
// copies each answer picks.

export interface PieceModel {
  id: string;
  /** near, mid and far: geometry and material each (a level may repeat the one before) */
  lods: [THREE.BufferGeometry, THREE.Material][];
  /** where each level hands over to the next, and past which nothing is drawn (m) */
  near: number; mid: number; far: number;
  /** whether it casts a shadow: its near level only (a mid or far copy's shadow is under a texel of the map) */
  shadows?: boolean;
}

/** the eye's travel after which it asks again (m): with sight, it must ask before the answer's allowance runs out */
const STEP_SIGHT = 1, STEP_LEVELS = 8;
type Point = { x: number; y: number; z: number };
/** the worker's answer (./pieces.worker.ts) */
interface Answer { id: number; asked: boolean; counts: Int32Array; mats: Float32Array; hidden: number; ms: number }

export class PieceField {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[][] = [];
  private worker: Worker;
  private id = 0; private busy = false; private force = true;
  private asked: { x: number; y: number; z: number; h: number; cut: Point | null; sight: boolean } | null = null;
  private held = new Map<string, number>();
  /** copies held, drawn per level and left out by sight at the last answer; its worker's and the upload's milliseconds */
  stats = { copies: 0, near: 0, mid: 0, far: 0, hidden: 0, ms: 0, answers: 0, uploadMs: 0 };
  /** the copies behind the house fronts left out (?sight=0 draws them; proofs flip it while the app runs) */
  sight = true;
  /** the id of the last answer taken in (proofs wait for one asked after a change) */
  answered = 0;

  constructor(readonly models: PieceModel[], walls?: Float32Array) {
    this.group.name = 'pieces';
    this.group.matrixAutoUpdate = false;
    for (const m of models) {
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
    this.worker = new Worker(new URL('./pieces.worker.ts', import.meta.url), { type: 'module' });
    this.worker.postMessage({ models: models.map((m) => {
      const g = m.lods[0][0];
      if (!g.boundingBox) g.computeBoundingBox();
      return { near: m.near, mid: m.mid, far: m.far, shadows: !!m.shadows, height: Math.max(0, g.boundingBox!.max.y), lods: m.lods.length };
    }) });
    this.worker.onmessage = (e: MessageEvent) => this.take(e.data);
    // (a worker that failed answers nothing: the next ask goes all the same)
    this.worker.onerror = () => { this.busy = false; };
    if (walls?.length) this.addWalls(walls);
  }

  /** the house walls the copies hide behind (a tile's, as the map's tiles come in) */
  addWalls(walls: Float32Array) { this.worker.postMessage({ walls: walls.slice() }); this.force = true; }

  /** a tile's copies of piece `k`: x, z, y, turn, scale each (the array is handed to the worker) */
  addTile(k: number, i: number, j: number, copies: Float32Array) {
    const key = `${k}|${i},${j}`;
    this.stats.copies += copies.length / 5 - (this.held.get(key) ?? 0);
    this.held.set(key, copies.length / 5);
    this.worker.postMessage({ tile: { k, i, j, copies } }, [copies.buffer]);
    this.force = true;
  }

  /** a tile let go: its copies of every piece */
  dropTile(i: number, j: number) {
    for (let k = 0; k < this.models.length; k++) { const key = `${k}|${i},${j}`; this.stats.copies -= this.held.get(key) ?? 0; this.held.delete(key); }
    this.worker.postMessage({ drop: { i, j } });
    this.force = true;
  }

  /**
   * Asks for the copies to draw from the eye, looking along `look` on the ground, with the cutaway kept open to `cut`
   * (null: none), once it has moved on and the last ask is answered. `speed`: the eye's (m/s), for the allowance the
   * answer must hold over while it travels.
   */
  update(eye: Point, look: [number, number], cut: Point | null, speed = 0) {
    if (this.busy) return;
    const h = Math.atan2(look[1], look[0]), A = this.asked, step = this.sight ? STEP_SIGHT : STEP_LEVELS;
    if (A && !this.force && A.sight === this.sight && Math.hypot(eye.x - A.x, eye.z - A.z) < step && Math.abs(eye.y - A.y) < 0.4
      && Math.abs(Math.atan2(Math.sin(h - A.h), Math.cos(h - A.h))) < 0.1
      && !cut === !A.cut && (!cut || !A.cut || Math.hypot(cut.x - A.cut.x, cut.z - A.cut.z) < step)) return;
    this.force = false; this.busy = true;
    this.asked = { x: eye.x, y: eye.y, z: eye.z, h, cut: cut ? { x: cut.x, y: cut.y, z: cut.z } : null, sight: this.sight };
    // (the allowance: the step, and what the eye travels in the few frames before the answer is in)
    const move = STEP_SIGHT + 1.5 + speed * 0.15;
    const l = Math.hypot(look[0], look[1]) || 1;
    this.worker.postMessage({ ask: { id: ++this.id, x: eye.x, y: eye.y, z: eye.z, lx: look[0] / l, lz: look[1] / l, cut: this.asked.cut, sight: this.sight, move } });
  }

  /** the last answer with sight and the last without (proofs show one, then the other, from the same place) */
  private lastBy = new Map<boolean, Answer>();
  private take(a: Answer) {
    this.busy = false;
    this.lastBy.set(a.asked, a);
    this.apply(a);
    this.stats.answers++;
    this.answered = a.id;
  }
  /** (proofs) the last answer for the sight as it is now set, taken in at once: the eye must not have moved since */
  reapply() {
    const a = this.lastBy.get(this.sight);
    if (!a) return false;
    this.apply(a);
    if (this.asked) this.asked.sight = this.sight;
    return true;
  }

  /** an answer: each piece's copies at each level, in order, uploaded */
  private apply(a: Answer) {
    const t0 = performance.now();
    let at = 0;
    this.stats.near = this.stats.mid = this.stats.far = 0;
    this.models.forEach((_, k) => {
      const meshes = this.meshes[k];
      for (let l = 0; l < 3; l++) {
        const n = a.counts[k * 3 + l];
        if (l >= meshes.length) { at += n * 16; continue; }
        let im = meshes[l];
        if (n * 16 > im.instanceMatrix.array.length) im = meshes[l] = this.room(im, n);
        if (n) (im.instanceMatrix.array as Float32Array).set(a.mats.subarray(at, at + n * 16));
        at += n * 16;
        im.count = n;
        uploadInstances(im, n, false);
        if (l === 0) this.stats.near += n; else if (l === 1) this.stats.mid += n; else this.stats.far += n;
      }
    });
    this.stats.hidden = a.hidden;
    this.stats.ms = Math.round(a.ms * 10) / 10;
    this.stats.uploadMs = Math.round((performance.now() - t0) * 10) / 10;
  }

  /** the id the next ask will carry: an answer with it or a later one was asked after now */
  get asking() { return this.id + 1; }

  /** one like `m` in its place, with room for `n` copies */
  private room(m: THREE.InstancedMesh, n: number) {
    const g = new THREE.InstancedMesh(m.geometry, m.material, Math.ceil(n * 1.5));
    g.name = m.name; g.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    g.frustumCulled = false; g.count = 0; g.castShadow = m.castShadow; g.receiveShadow = m.receiveShadow; g.matrixAutoUpdate = false;
    this.group.add(g); this.group.remove(m); m.dispose();
    return g;
  }

  dispose() { this.worker.terminate(); }
}
