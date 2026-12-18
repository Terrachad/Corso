// The plan: the city's houses filled, its streets left open, drawn from the map file the moment it has been read.
// One canvas, north up, in metres, shown on the loader only: in ink behind the word, drawn outward from where the
// car starts as the city is built, and opened round that point by the dive. (There is no map in the interface: the
// owner's rule, design/BRAND.md.)
import type { BuildingLayer } from '../city/placement';

/** the reveal and the late drawing never hold a frame longer than this (ms) */
const SLICE_MS = 4;

export class Plan {
  readonly canvas = document.createElement('canvas');
  /** canvas pixels per metre */
  readonly ppm: number;
  /** the metres at the canvas's top left (x east, y south) */
  readonly x0: number;
  readonly y0: number;
  /** the houses' records by distance from the focus, nearest first, and each one's distance (m) */
  private order: Uint32Array;
  private dist: Float32Array;
  private recAt: Uint32Array;
  private next = 0;
  private ctx: CanvasRenderingContext2D;
  /** the furthest house from the focus (m) */
  readonly reach: number;

  constructor(private houses: BuildingLayer, bounds: readonly number[], readonly focus: readonly [number, number], ppm: number) {
    const [bx0, by0, bx1, by1] = bounds;
    this.ppm = ppm;
    this.x0 = bx0; this.y0 = by0;
    this.canvas.width = Math.ceil((bx1 - bx0) * ppm);
    this.canvas.height = Math.ceil((by1 - by0) * ppm);
    this.canvas.setAttribute('aria-hidden', 'true');
    this.ctx = this.canvas.getContext('2d')!;
    const R = houses.rings, C = houses.coords;
    const n = houses.height.length;
    const recAt = new Uint32Array(n), dist = new Float32Array(n);
    let reach = 0;
    for (let i = 0, b = 0; i < R.length && b < n; b++) {
      recAt[b] = i;
      const start = R[i], len = R[i + 1], holes = R[i + 2];
      let cx = 0, cy = 0;
      for (let k = 0; k < len; k++) { cx += C[(start + k) * 2]; cy += C[(start + k) * 2 + 1]; }
      const d = Math.hypot(cx / len / 10 - focus[0], cy / len / 10 - focus[1]);
      dist[b] = d;
      if (d > reach) reach = d;
      i += 3 + holes;
    }
    this.recAt = recAt;
    this.order = new Uint32Array(n).map((_, i) => i).sort((a, b) => dist[a] - dist[b]);
    this.dist = dist;
    this.reach = reach;
    this.ctx.fillStyle = '#1a1510';
  }

  get done() { return this.next >= this.order.length; }

  /** Draws the houses nearer than `r` m to the focus, for `ms` at most; true once every house is drawn. */
  drawTo(r: number, ms = SLICE_MS) {
    const t0 = performance.now(), { ctx, ppm, x0, y0 } = this, R = this.houses.rings, C = this.houses.coords;
    while (this.next < this.order.length) {
      const b = this.order[this.next];
      if (this.dist[b] > r) break;
      let i = this.recAt[b];
      const outer = R[i + 1], holes = R[i + 2];
      let v = R[i];
      ctx.beginPath();
      for (let h = -1; h < holes; h++) {
        const len = h < 0 ? outer : R[i + 3 + h];
        for (let k = 0; k < len; k++, v++) {
          const px = (C[v * 2] / 10 - x0) * ppm, py = (C[v * 2 + 1] / 10 - y0) * ppm;
          if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        }
        ctx.closePath();
      }
      ctx.fill('evenodd');
      this.next++;
      if ((this.next & 63) === 0 && performance.now() - t0 > ms) break;
    }
    return this.done;
  }

  /** canvas pixels of a point in metres */
  px(x: number, y: number): [number, number] { return [(x - this.x0) * this.ppm, (y - this.y0) * this.ppm]; }
}
