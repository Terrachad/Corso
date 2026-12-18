// The ground under the car you drive: the roadway at the road's height, the pavement a kerb higher (src/city/pavement.ts
// KERB_H), and the kerb itself where the asphalt's outline runs, as the pavement is drawn. A tyre rolling at a kerb
// meets its edge before its centre does: its footprint rises on the stone's arris, and the edge pushes it back.
// No DOM: the world's car (src/sim/handling.ts) and the node tools read it.
import type { PolySet } from './surface';
import type { Ground } from './carPhysics';

/** the pavement over the roadway (m): the drawn kerb's height */
export const KERB_H = 0.15;
const CELL = 8;
/** a deck's top is the ground of a tyre over it from this much below the road the car stands on to this much above it
 *  (m): a ramp's climb over a tyre's reach is a tenth of that, a deck over the street (4 m and more) is far out of it */
const DECK_DOWN = 1.2, DECK_UP = 0.6;

/** the raised roads (src/city/decks.ts): whether (x, y) is on a deck's top (its carriageway or the slab beside it), and
 *  the height of that top there (m) */
export interface DeckGround { on(x: number, y: number): boolean; height(x: number, y: number): number }

export class DriveGround implements Ground {
  /** edges ax, ay, bx, by and the unit normal pointing out of the asphalt onto the pavement, six numbers each */
  private E: Float32Array;
  private off: Uint32Array; private idx: Uint32Array;
  private x0 = 0; private y0 = 0; private gw = 0; private gh = 0;
  /** the road's own height under the car (a deck, a ramp): set by the world each frame */
  base = 0;
  /** the map's edges (min x, min y, max x, max y; null: none): past them lies plain ground at the road's height, with the
   *  pavement's last kerb eased down to it over a few metres */
  beyond: [number, number, number, number] | null = null;
  /** no kerbs (in a tunnel, on a deck): the ground is the road's height everywhere */
  flat = false;
  /** the decks (null: none, the road's height is `base`): a tyre over a deck's top within reach of `level` reads the
   *  deck's height, so the car you drive climbs a ramp, crosses the deck and comes down wherever it goes, its route or
   *  not; a deck far over the street (the car under it) or far under the car is not its ground */
  decks: DeckGround | null = null;
  /** the height of the road the car stands on (m): set by the world before each step */
  level = 0;
  /** the deck's top at (x, y) where it is the car's ground (its height, m), or -1 */
  deckAt(x: number, y: number) {
    const D = this.decks;
    if (!D || !D.on(x, y)) return -1;
    const h = Math.max(0, D.height(x, y));
    return h >= this.level - DECK_DOWN && h <= this.level + DECK_UP ? h : -1;
  }
  /** the height of the road at (x, y) for the car standing at `level`: a deck's top, or the street's (its base) */
  roadAt(x: number, y: number) { const d = this.deckAt(x, y); return d >= 0 ? Math.max(d, this.base) : this.base; }

  /** `isRoad`: the road raster, to keep only edges with roadway on one side and none on the other (overlapping
   *  polygons draw no kerb between them) */
  constructor(asphalt: PolySet, isRoad: (x: number, y: number) => boolean) {
    const C = asphalt.coords, R = asphalt.rings, out: number[] = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < R.length; ) {
      const start = R[i], hc = R[i + 2];
      const lens = [R[i + 1], ...R.slice(i + 3, i + 3 + hc)];
      i += 3 + hc;
      let s = start;
      lens.forEach((len, ring) => {
        // the ring's turn: the asphalt lies left of an outer ring's edges if it winds anticlockwise, right of a hole's
        let area = 0;
        for (let k = 0; k < len; k++) { const a = s + k, b = s + ((k + 1) % len); area += C[a * 2] * C[b * 2 + 1] - C[b * 2] * C[a * 2 + 1]; }
        const left = (area > 0) === (ring === 0);
        for (let k = 0; k < len; k++) {
          const a = s + k, b = s + ((k + 1) % len);
          const ax = C[a * 2] / 10, ay = C[a * 2 + 1] / 10, bx = C[b * 2] / 10, by = C[b * 2 + 1] / 10;
          const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy);
          if (l < 0.05) continue;
          // the normal onto the pavement: right of the edge where the asphalt is on its left
          const nx = left ? dy / l : -dy / l, ny = left ? -dx / l : dx / l;
          // (a real kerb: roadway half a metre in, none half a metre out)
          const mx = (ax + bx) / 2, my = (ay + by) / 2;
          if (!isRoad(mx - nx * 0.5, my - ny * 0.5) || isRoad(mx + nx * 0.5, my + ny * 0.5)) continue;
          out.push(ax, ay, bx, by, nx, ny);
          minX = Math.min(minX, ax, bx); maxX = Math.max(maxX, ax, bx); minY = Math.min(minY, ay, by); maxY = Math.max(maxY, ay, by);
        }
        s += len;
      });
    }
    this.E = new Float32Array(out);
    this.x0 = minX - CELL; this.y0 = minY - CELL;
    this.gw = Math.ceil((maxX - this.x0) / CELL) + 2; this.gh = Math.ceil((maxY - this.y0) / CELL) + 2;
    const n = this.gw * this.gh, count = new Uint32Array(n + 1);
    const each = (e: number, f: (c: number) => void) => {
      const E = this.E, ax = E[e], ay = E[e + 1], bx = E[e + 2], by = E[e + 3];
      const c0 = Math.floor((Math.min(ax, bx) - this.x0) / CELL), c1 = Math.floor((Math.max(ax, bx) - this.x0) / CELL);
      const r0 = Math.floor((Math.min(ay, by) - this.y0) / CELL), r1 = Math.floor((Math.max(ay, by) - this.y0) / CELL);
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) f(r * this.gw + c);
    };
    for (let e = 0; e < this.E.length; e += 6) each(e, (c) => count[c + 1]++);
    for (let c = 0; c < n; c++) count[c + 1] += count[c];
    this.off = count;
    this.idx = new Uint32Array(count[n]);
    const at = count.slice(0, n);
    for (let e = 0; e < this.E.length; e += 6) each(e, (c) => { this.idx[at[c]++] = e; });
    this.road = isRoad;
  }
  private road: (x: number, y: number) => boolean;

  /** the nearest kerb within `reach` of (x, y): its signed distance (+ on the pavement) and normal, or false */
  nearest(x: number, y: number, reach: number, out: { d: number; nx: number; ny: number }) {
    const E = this.E;
    let best = reach * reach, found = false;
    const c0 = Math.floor((x - reach - this.x0) / CELL), c1 = Math.floor((x + reach - this.x0) / CELL);
    const r0 = Math.floor((y - reach - this.y0) / CELL), r1 = Math.floor((y + reach - this.y0) / CELL);
    for (let r = Math.max(0, r0); r <= Math.min(this.gh - 1, r1); r++) for (let c = Math.max(0, c0); c <= Math.min(this.gw - 1, c1); c++) {
      const cell = r * this.gw + c;
      for (let k = this.off[cell]; k < this.off[cell + 1]; k++) {
        const e = this.idx[k], ax = E[e], ay = E[e + 1], dx = E[e + 2] - ax, dy = E[e + 3] - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
        const qx = ax + dx * t, qy = ay + dy * t, d2 = (x - qx) ** 2 + (y - qy) ** 2;
        if (d2 < best) {
          best = d2; found = true;
          out.nx = E[e + 4]; out.ny = E[e + 5];
          out.d = (x - qx) * out.nx + (y - qy) * out.ny >= 0 ? Math.sqrt(d2) : -Math.sqrt(d2);
        }
      }
    }
    return found;
  }
  private k = { d: 0, nx: 0, ny: 0 };

  /** the ground for a tyre at (x, y) heading (fx, fy) (see Ground in carPhysics.ts) */
  wheel(x: number, y: number, fx: number, fy: number, r: number, w: number, out: { h: number; nx: number; ny: number }) {
    out.nx = 0; out.ny = 0;
    if (this.flat) { out.h = this.base; return; }
    // (on a deck's top: its height, and no kerb of the street's; where it comes down to the street, the higher of the two)
    const deck = this.deckAt(x, y);
    if (deck >= 0) {
      if (deck > KERB_H * 2) { out.h = deck; return; }
      this.street(x, y, fx, fy, r, w, out);
      if (deck > out.h) { out.h = deck; out.nx = 0; out.ny = 0; }
      return;
    }
    this.street(x, y, fx, fy, r, w, out);
  }

  /** the street's ground for a tyre: the roadway, the pavement a kerb higher, the kerb's arris between */
  private street(x: number, y: number, fx: number, fy: number, r: number, w: number, out: { h: number; nx: number; ny: number }) {
    out.nx = 0; out.ny = 0;
    const B = this.beyond;
    if (B) {
      const e = Math.max(B[0] - x, x - B[2], B[1] - y, y - B[3]);
      if (e > 0) { out.h = this.base + (this.road(x, y) ? 0 : KERB_H * Math.max(0, 1 - e / 6)); return; }
    }
    const k = this.k;
    if (!this.nearest(x, y, r + w, k)) {
      // no kerb in reach: on the roadway, or deep in a pavement (or a square: the same stone)
      out.h = this.base + (this.road(x, y) ? 0 : KERB_H);
      return;
    }
    // where the footprint (along the tyre: -r..r, across it: -w/2..w/2) reaches the pavement first
    const a = fx * k.nx + fy * k.ny, b = -fy * k.nx + fx * k.ny;
    const reachIn = k.d + (Math.abs(b) * w) / 2;
    if (reachIn >= 0) { out.h = this.base + KERB_H; return; }
    if (Math.abs(a) < 1e-3) { out.h = this.base; return; }
    const s = -reachIn / Math.abs(a);
    if (s >= r) { out.h = this.base; return; }
    // the tyre resting on the stone's arris s metres along it: its centre stands this much higher than on the road
    const lift = KERB_H - (r - Math.sqrt(r * r - s * s));
    if (lift <= 0) { out.h = this.base; return; }
    out.h = this.base + lift;
    // the arris pushes back across the kerb, by the slope of the contact (per newton of load; the tyre's sidewall
    // gives some of that back: CarSpec.kerbPush)
    const push = s / Math.sqrt(Math.max(1e-4, r * r - s * s));
    out.nx = -k.nx * Math.min(push, 3); out.ny = -k.ny * Math.min(push, 3);
  }
}
