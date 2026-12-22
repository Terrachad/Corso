import * as THREE from 'three';
import { soonness } from '../city/streamFocus';
import { UPLOADS, geometryBytes } from './perf/uploads';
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
/**
 * The stream's edge without a pop: a house block is not drawn whole out to where its cell ends, but thinned out
 * pixel by pixel over the last stretch before the edge, so the plain prism inside it (./world/farCity.ts) shows
 * through more and more and a cell that arrives or leaves does so where nothing of it is drawn any more.
 * One uniform for every cell: x, z of the view's centre, and the two distances between which the blocks thin out.
 * A material of the streamed blocks takes it in three lines (the look lead's files):
 *
 *   s.uniforms.uStreamFade = STREAM_FADE.uniform;                                   // in onBeforeCompile
 *   fragment, with the declarations:  STREAM_FADE.glsl
 *   fragment, first line of main():   if (streamGone(<world position>.xz)) discard;
 */
export const STREAM_FADE = {
  uniform: { value: new THREE.Vector4(0, 0, 1e9, 2e9) },
  glsl: /* glsl */ `
uniform vec4 uStreamFade;
bool streamGone(vec2 xz) {
  float d = distance(xz, uStreamFade.xy);
  if (d < uStreamFade.z) return false;
  return (d - uStreamFade.z) / (uStreamFade.w - uStreamFade.z) > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
}`,
};

export class CityStream {
  /** how far from the view's centre a street view holds the city (m) */
  reach = 1500;
  /** new cells handed to the graphics card per frame at most */
  perFrame = 1;
  private cells: { mesh: THREE.Mesh; x: number; z: number; r: number; on: boolean; up: boolean; e: Entry | null }[] = [];
  private queue: number[] = [];
  private lastX = Infinity; private lastZ = Infinity; private lastReach = -1; private lastDist = 0;
  stats = { cells: 0, shown: 0, held: 0, freed: 0 };
  /** how far out the blocks are drawn whole or thinned (m from the view's centre): never past a cell that is not in yet */
  private edge = 0; private edgeAt = 0;

  /** `view`: what is in sight; a cell held here is then drawn only if the view sees it */
  constructor(meshes: THREE.Mesh[], private view?: View) { this.add(meshes); }

  /** more cells (a tile of the map built after the start, src/city/mapTiles.ts): asked for at the next update */
  add(meshes: THREE.Mesh[]) {
    for (const mesh of meshes) {
      if (this.order !== null) mesh.renderOrder = this.order;
      const s = mesh.geometry.boundingSphere ?? (mesh.geometry.computeBoundingSphere(), mesh.geometry.boundingSphere!);
      let e: Entry | null = null;
      if (this.view) {
        const b = mesh.geometry.boundingBox ?? (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox!);
        e = this.view.add(mesh, b.min.x, b.min.z, b.max.x, b.max.z, b.max.y);
        e.held = false;
      }
      this.cells.push({ mesh, x: s.center.x, z: s.center.z, r: s.radius, on: false, up: false, e });
      mesh.visible = false;
    }
    this.stats.cells = this.cells.length;
    this.lastX = Infinity;
  }

  /** (src/render/perf/cellUpload.ts) every cell's buffers were sent to the card at the load and stay there: a climb
   *  to the city view then shows cells without sending any */
  keepAll = false;
  /** the cells' meshes, for the load to send their buffers ahead */
  get meshes() { return this.cells.map((c) => c.mesh); }
  /** marks every cell as on the card (its buffers were sent ahead): none is drawn for the upload's sake again */
  allUp() { for (const c of this.cells) if (!c.up) { c.up = true; this.stats.held++; } this.keepAll = true; }

  /** where the house blocks stand in the drawing order */
  setOrder(order: number) { this.order = order; for (const c of this.cells) c.mesh.renderOrder = order; }
  private order: number | null = null;

  /** every cell asked for is drawn */
  get settled() { return this.queue.length === 0; }

  /** the reach for a camera this far from its target: a street view's, widening to the whole city */
  reachFor(cameraDistance: number) {
    return cameraDistance < 300 ? this.reach : this.reach + (cameraDistance - 300) * 9;
  }

  /**
   * `quiet`: nothing new is handed to the graphics card this frame (another piece of work has it). `ways`: where the
   * city is wanted next (src/city/streamFocus.ts): the cells come in in the order the car will reach them, not by
   * their distance from the view's centre alone.
   */
  update(x: number, z: number, cameraDistance: number, quiet = false, ways?: readonly Float64Array[]) {
    const reach = this.reachFor(cameraDistance);
    this.lastDist = cameraDistance;
    if (Math.hypot(x - this.lastX, z - this.lastZ) > 25 || Math.abs(reach - this.lastReach) > 40) {
      this.lastX = x; this.lastZ = z; this.lastReach = reach;
      this.queue.length = 0;
      const want: [number, number][] = [];
      this.cells.forEach((c, i) => {
        const d = Math.hypot(c.x - x, c.z - z) - c.r;
        if (d < reach) { if (!c.on) want.push([ways ? Math.min(d, soonness(c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r, ways)) : d, i]); }
        // (it leaves a little further out than it came in: a car that turns round at the edge swaps nothing)
        else if (c.on && d > reach + 80) { c.on = false; c.mesh.visible = false; if (c.e) c.e.held = false; this.stats.shown--; }
        // (well behind: off the graphics card, unless every cell is kept there: `keepAll`)
        if (c.up && !c.on && !this.keepAll && d > reach * 1.25) { c.mesh.geometry.dispose(); c.up = false; this.stats.held--; this.stats.freed++; }
      });
      want.sort((a, b) => a[0] - b[0]);
      for (const [, i] of want) this.queue.push(i);
    }
    // (a cell already on the card costs no upload, but its first draws still set it up: eight such a frame at most)
    let shown = 0;
    for (let n = 0; n < this.perFrame && this.queue.length; n++) {
      if (quiet && !this.cells[this.queue[0]].up) break;
      if (this.cells[this.queue[0]].up && shown >= 8 && this.perFrame !== Infinity) break;
      // (a cell's buffers go up only where this frame has room for them, src/render/perf/uploads.ts)
      if (!this.cells[this.queue[0]].up && this.perFrame !== Infinity && !UPLOADS.take(geometryBytes(this.cells[this.queue[0]].mesh.geometry))) break;
      const c = this.cells[this.queue.shift()!];
      // (a new one is drawn for two frames whether or not it is in sight, so its buffers are on the card before it is)
      if (c.up) { n--; shown++; } else { c.up = true; this.stats.held++; if (c.e) c.e.fresh = 2; }
      c.on = true; this.stats.shown++;
      if (c.e) { c.e.held = true; this.view?.test(c.e); c.mesh.visible = c.e.seen || c.e.fresh > 0; } else c.mesh.visible = true;
    }
    this.fade(x, z, reach, this.perFrame === Infinity);
  }

  /**
   * Where the blocks thin out: 60 m inside the reach (the list of cells is taken afresh only every 25 m of
   * travel), and never past the nearest cell still waiting for the graphics card. It comes in at once and goes
   * out at 400 m a second, so a climb to the city view unrolls the city instead of flashing it in.
   */
  private fade(x: number, z: number, reach: number, now: boolean) {
    let to = reach - 60;
    if (this.queue.length) { const c = this.cells[this.queue[0]]; to = Math.min(to, Math.hypot(c.x - x, c.z - z) - c.r - 20); }
    const t = performance.now(), dt = Math.min(0.1, (t - this.edgeAt) / 1000);
    this.edgeAt = t;
    this.edge = now || to < this.edge ? to : Math.min(to, this.edge + 400 * dt);
    const e = Math.max(this.edge, 120);
    STREAM_FADE.uniform.value.set(x, z, e - Math.min(220, e * 0.18), e);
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
