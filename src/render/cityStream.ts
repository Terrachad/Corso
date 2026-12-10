import * as THREE from 'three';
import type { View, Entry } from './cull';

/**
 * The city held in cells around the car (?v=next). The worker hands over the house blocks in 400 m cells; this
 * decides which of them are on the graphics card and drawn:
 *
 *  - in a street view, the cells within `reach` of the view's centre. A cell's buffers are uploaded the first
 *    time it is drawn, so cells come in a few per frame, nearest first. Until a cell is in, its houses stand as
 *    the far city's plain prisms (./world/farCity.ts), which the real blocks then cover: there is no curtain;
 *  - cells left more than a quarter of `reach` behind are freed from the graphics card (the arrays stay in
 *    memory, so coming back costs an upload, not a rebuild);
 *  - as the camera rises toward the city view the reach grows with it, and the whole city comes in from the
 *    centre outward.
 *
 * Nothing here is known to the simulation.
 */
export class CityStream {
  /** how far from the view's centre a street view holds the city (m) */
  reach = 1500;
  /** new cells handed to the graphics card per frame at most */
  perFrame = 1;
  private cells: { mesh: THREE.Mesh; x: number; z: number; r: number; on: boolean; up: boolean; e: Entry | null }[] = [];
  private queue: number[] = [];
  private lastX = Infinity; private lastZ = Infinity; private lastReach = -1; private lastDist = 0;
  stats = { cells: 0, shown: 0, held: 0, freed: 0 };

  /** `view`: what is in sight; a cell held here is then drawn only if the view sees it */
  constructor(meshes: THREE.Mesh[], private view?: View) {
    for (const mesh of meshes) {
      const s = mesh.geometry.boundingSphere ?? (mesh.geometry.computeBoundingSphere(), mesh.geometry.boundingSphere!);
      let e: Entry | null = null;
      if (view) {
        const b = mesh.geometry.boundingBox ?? (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox!);
        e = view.add(mesh, b.min.x, b.min.z, b.max.x, b.max.z, b.max.y);
        e.held = false;
      }
      this.cells.push({ mesh, x: s.center.x, z: s.center.z, r: s.radius, on: false, up: false, e });
      mesh.visible = false;
    }
    this.stats.cells = this.cells.length;
  }

  /** where the house blocks stand in the drawing order */
  setOrder(order: number) { for (const c of this.cells) c.mesh.renderOrder = order; }

  /** every cell asked for is drawn */
  get settled() { return this.queue.length === 0; }

  /** the reach for a camera this far from its target: a street view's, widening to the whole city */
  reachFor(cameraDistance: number) {
    return cameraDistance < 300 ? this.reach : this.reach + (cameraDistance - 300) * 9;
  }

  /** `quiet`: nothing new is handed to the graphics card this frame (another piece of work has it) */
  update(x: number, z: number, cameraDistance: number, quiet = false) {
    const reach = this.reachFor(cameraDistance);
    this.lastDist = cameraDistance;
    if (Math.hypot(x - this.lastX, z - this.lastZ) > 25 || Math.abs(reach - this.lastReach) > 40) {
      this.lastX = x; this.lastZ = z; this.lastReach = reach;
      this.queue.length = 0;
      const want: [number, number][] = [];
      this.cells.forEach((c, i) => {
        const d = Math.hypot(c.x - x, c.z - z) - c.r;
        if (d < reach) { if (!c.on) want.push([d, i]); }
        // (it leaves a little further out than it came in: a car that turns round at the edge swaps nothing)
        else if (c.on && d > reach + 80) { c.on = false; c.mesh.visible = false; if (c.e) c.e.held = false; this.stats.shown--; }
        // (well behind: off the graphics card)
        if (c.up && !c.on && d > reach * 1.25) { c.mesh.geometry.dispose(); c.up = false; this.stats.held--; this.stats.freed++; }
      });
      want.sort((a, b) => a[0] - b[0]);
      for (const [, i] of want) this.queue.push(i);
    }
    for (let n = 0; n < this.perFrame && this.queue.length; n++) {
      if (quiet && !this.cells[this.queue[0]].up) break;
      const c = this.cells[this.queue.shift()!];
      // (a cell already on the card costs nothing to show: it does not count against the frame)
      // (a new one is drawn for two frames whether or not it is in sight, so its buffers are on the card before it is)
      if (c.up) n--; else { c.up = true; this.stats.held++; if (c.e) c.e.fresh = 2; }
      c.on = true; this.stats.shown++;
      if (c.e) { c.e.held = true; this.view?.test(c.e); c.mesh.visible = c.e.seen || c.e.fresh > 0; } else c.mesh.visible = true;
    }
  }

  /** review and first frame: everything asked for, now */
  flush() {
    const p = this.perFrame;
    this.perFrame = Infinity;
    const x = this.lastX === Infinity ? 0 : this.lastX, z = this.lastZ === Infinity ? 0 : this.lastZ;
    this.lastReach = -1;
    this.update(x, z, this.lastDist);
    this.perFrame = p;
  }
}
