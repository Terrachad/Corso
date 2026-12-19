// Draws only the copies of static instanced props (lamps, poles, signs, shelters, chimneys...) that stand near
// the camera. three.js culls an InstancedMesh as one block, so without this every lamp in the city goes through
// the vertex shader every frame, twice (shadow map and main pass). Like the Forest, the visible set is rebuilt
// only when the focus has moved a few metres, by copying the nearby matrices to the front of the buffer.
import * as THREE from 'three';
import { uploadInstances, copy16 } from './instanceUpload';
import type { View } from './cull';
import { hyp } from '../sim/fmath';
import { lift } from '../city/lift';

interface Item {
  mesh: THREE.InstancedMesh;
  mats: Float32Array;          // every instance's matrix, as built (on level ground)
  lift: Float32Array;          // every instance's lift onto the ground where it stands (src/city/lift.ts), added as drawn
  cols: Float32Array | null;   // every instance's colour (kept current through setColor)
  pos: Float32Array;           // x, z of every instance
  slot: Int32Array;            // original index -> slot in the drawn buffer (-1: not drawn)
  scale: number;               // radius multiplier (small things can go sooner)
  r: number;                   // its reach on the plan (m), for the view's tests
  tops: Float32Array;          // how high each copy reaches (a chimney stands on its roof)
  lifted: boolean;             // its copies were on the ground as built
}

export class InstanceCuller {
  private items: Item[] = [];
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastR = -1;
  /** multiplies every radius (phones keep props closer) */
  scale = 1;
  /** (?v=next) what is in sight: a prop out of sight is drawn only while its shadow is in sight */
  view: View | null = null;
  private lastV = -1;
  drawn = 0;

  /** Takes over the instances the mesh holds now. `scale` < 1 keeps a smaller radius for this mesh. Each copy, laid out
   *  on level ground, is drawn lifted onto the ground where it stands (src/city/lift.ts), unless it is `lifted` already
   *  (its matrices are kept as built: what reads them, the posts the car you drive meets, reads level ground). */
  add(mesh: THREE.InstancedMesh, scale = 1, lifted = false) {
    const n = mesh.count;
    const mats = (mesh.instanceMatrix.array as Float32Array).slice(0, n * 16);
    const up = new Float32Array(n);
    if (!lifted && lift.any) for (let i = 0; i < n; i++) up[i] = lift.at(mats[i * 16 + 12], mats[i * 16 + 13], mats[i * 16 + 14]);
    const cols = mesh.instanceColor ? (mesh.instanceColor.array as Float32Array).slice(0, n * 3) : null;
    const pos = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { pos[i * 2] = mats[i * 16 + 12]; pos[i * 2 + 1] = mats[i * 16 + 14]; }
    mesh.frustumCulled = false; // its bounding sphere would cover the whole city anyway
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox!;
    const r = Math.max(Math.abs(bb.min.x), Math.abs(bb.max.x), Math.abs(bb.min.z), Math.abs(bb.max.z)) * 1.5 + 0.2;
    const tops = new Float32Array(n);
    for (let i = 0; i < n; i++) tops[i] = mats[i * 16 + 13] + up[i] + Math.max(0.5, bb.max.y * Math.hypot(mats[i * 16 + 4], mats[i * 16 + 5], mats[i * 16 + 6]) * 1.15 + 0.3);
    this.items.push({ mesh, mats, lift: up, cols, pos, slot: new Int32Array(n).fill(-1), scale, r, tops, lifted });
    this.lastR = -1; // refresh on the next update
  }

  /** every instance of a mesh it took over, as built (matrices, colours), read-only; null for a mesh it does not hold */
  all(mesh: THREE.InstancedMesh): { mats: Float32Array; cols: Float32Array | null } | null {
    const it = this.items.find((t) => t.mesh === mesh);
    return it ? { mats: it.mats, cols: it.cols } : null;
  }

  /** Moves instance i (its index when added) to the matrix `e` (16 numbers), whether or not it is drawn right now: a prop
   *  the car you drive has knocked over (it is still picked by where it stood). */
  setMatrix(mesh: THREE.InstancedMesh, i: number, e: ArrayLike<number>) {
    const it = this.items.find((t) => t.mesh === mesh);
    if (!it) { (mesh.instanceMatrix.array as Float32Array).set(e as ArrayLike<number>, i * 16); mesh.instanceMatrix.needsUpdate = true; return; }
    for (let k = 0; k < 16; k++) it.mats[i * 16 + k] = e[k];
    // (a copy that has moved stands on the ground where it now is)
    if (!it.lifted && lift.any) it.lift[i] = lift.at(e[12], e[13], e[14]);
    const s = it.slot[i];
    if (s < 0) return;
    const dst = mesh.instanceMatrix.array as Float32Array;
    for (let k = 0; k < 16; k++) dst[s * 16 + k] = e[k];
    dst[s * 16 + 13] += it.lift[i];
    mesh.instanceMatrix.addUpdateRange(s * 16, 16); mesh.instanceMatrix.needsUpdate = true;
  }

  /** Colour of instance i (its index when added), whether or not it is drawn right now. */
  setColor(mesh: THREE.InstancedMesh, i: number, c: THREE.Color) {
    const it = this.items.find((t) => t.mesh === mesh);
    if (!it || !it.cols) { mesh.setColorAt(i, c); return; }
    c.toArray(it.cols, i * 3);
    const s = it.slot[i];
    if (s >= 0) mesh.setColorAt(s, c);
  }

  /**
   * Radius follows the camera: a few hundred metres in the chase view; from high above (city view) these props
   * are smaller than a pixel and none are drawn.
   */
  update(x: number, z: number, cameraDistance: number, force = false) {
    const r = cameraDistance > 900 ? 0 : THREE.MathUtils.clamp(cameraDistance * 2 + 220, 320, 900) * this.scale;
    const view = r > 0 && !force ? this.view : null;
    if (!force && hyp(x - this.lastX, z - this.lastZ) < 20 && Math.abs(r - this.lastR) < 30 && (!view || view.version === this.lastV || !view.due(2, this.lastV))) return;
    this.lastX = x; this.lastZ = z; this.lastR = r; this.lastV = view ? view.version : -1;
    this.drawn = 0;
    for (const it of this.items) {
      const rr = r * it.scale, r2 = rr * rr;
      const dst = it.mesh.instanceMatrix.array as Float32Array;
      const dcol = it.cols && it.mesh.instanceColor ? (it.mesh.instanceColor.array as Float32Array) : null;
      let n = 0;
      for (let i = 0; i < it.pos.length / 2; i++) {
        const dx = it.pos[i * 2] - x, dz = it.pos[i * 2 + 1] - z;
        if (dx * dx + dz * dz > r2) { it.slot[i] = -1; continue; }
        if (view && !view.sees(it.pos[i * 2], it.pos[i * 2 + 1], it.r, it.tops[i]) && !(it.mesh.castShadow && view.shadowSeen(it.pos[i * 2], it.pos[i * 2 + 1], it.r, it.tops[i]))) { it.slot[i] = -1; continue; }
        copy16(dst, n * 16, it.mats, i * 16);
        dst[n * 16 + 13] += it.lift[i];
        if (dcol) { const c = it.cols!; dcol[n * 3] = c[i * 3]; dcol[n * 3 + 1] = c[i * 3 + 1]; dcol[n * 3 + 2] = c[i * 3 + 2]; }
        it.slot[i] = n++;
      }
      it.mesh.count = n;
      this.drawn += n;
      uploadInstances(it.mesh, n, !!dcol);
    }
  }
}
