// Drivable surface: the street polygons from the map pipeline (asphalt with rounded kerbs),
// scan-converted once into a 0.5 m bitmap. The renderer draws the very same polygons,
// so what the car senses is exactly what you see.

export interface PolySet { coords: number[]; rings: number[] } // decimetres, rings = [start, outerLen, holeCount, ...holeLens]
/** the street surface the app draws, and (`under`) the surface of the tunnels, which is driven but not drawn */
export type Asphalt = PolySet & { under?: PolySet };

const RES = 0.5;
const EG = 4;

export class Surface {
  private bits: Uint32Array;
  private x0: number;
  private y0: number;
  private w: number;
  private h: number;
  /** kerb edges (metres) bucketed in EG-metre cells, so a ray can find the exact kerb, not the 0.5 m step */
  private ex!: Float32Array;
  private gOff!: Uint32Array;
  private gIdx!: Uint32Array;
  private gw = 0;
  private gh = 0;

  /** the tunnels' surface alone (where a car is out of sight underground) */
  private underBits: Uint32Array | null = null;

  constructor(asphalt: Asphalt) {
    // the bounds of both, so the tunnels fit in the same grid
    const C = asphalt.under ? asphalt.coords.concat(asphalt.under.coords) : asphalt.coords;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < C.length; i += 2) {
      const x = C[i] / 10, y = C[i + 1] / 10;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    this.x0 = Math.floor(minX) - 2;
    this.y0 = Math.floor(minY) - 2;
    this.w = Math.ceil((maxX - this.x0 + 2) / RES);
    this.h = Math.ceil((maxY - this.y0 + 2) / RES);
    this.bits = new Uint32Array(Math.ceil((this.w * this.h) / 32));

    this.rasterise(asphalt);
    if (asphalt.under && asphalt.under.rings.length) {
      this.rasterise(asphalt.under);
      // the same polygons alone, for isUnder
      const all = this.bits;
      this.bits = new Uint32Array(all.length);
      this.rasterise(asphalt.under);
      this.underBits = this.bits;
      this.bits = all;
    }
    this.buildEdges(asphalt.under ? { coords: asphalt.coords.concat(asphalt.under.coords), rings: asphalt.rings.concat(shiftRings(asphalt.under.rings, asphalt.coords.length / 2)) } : asphalt);
  }

  /** True on the surface of a tunnel (or its ramp, below street level), where a car is out of sight. */
  isUnder(x: number, y: number): boolean {
    if (!this.underBits) return false;
    const c = Math.floor((x - this.x0) / RES), r = Math.floor((y - this.y0) / RES);
    if (c < 0 || r < 0 || c >= this.w || r >= this.h) return false;
    const i = r * this.w + c;
    return (this.underBits[i >>> 5] & (1 << (i & 31))) !== 0;
  }

  private rasterise(asphalt: PolySet) {
    const C = asphalt.coords;
    // even-odd scanline fill, one polygon (outer + holes) at a time
    const R = asphalt.rings;
    const xs: number[] = [];
    for (let i = 0; i < R.length; ) {
      const start = R[i], outerLen = R[i + 1], hc = R[i + 2];
      const lens = [outerLen, ...R.slice(i + 3, i + 3 + hc)];
      i += 3 + hc;
      const ex1: number[] = [], ey1: number[] = [], ex2: number[] = [], ey2: number[] = [];
      let pyMin = Infinity, pyMax = -Infinity;
      let s = start;
      for (const len of lens) {
        for (let k = 0; k < len; k++) {
          const a = s + k, b = s + ((k + 1) % len);
          const ax = (C[a * 2] / 10 - this.x0) / RES, ay = (C[a * 2 + 1] / 10 - this.y0) / RES;
          const bx = (C[b * 2] / 10 - this.x0) / RES, by = (C[b * 2 + 1] / 10 - this.y0) / RES;
          if (ay === by) continue;
          ex1.push(ax); ey1.push(ay); ex2.push(bx); ey2.push(by);
          if (ay < pyMin) pyMin = ay; if (by < pyMin) pyMin = by;
          if (ay > pyMax) pyMax = ay; if (by > pyMax) pyMax = by;
        }
        s += len;
      }
      const r0 = Math.max(0, Math.floor(pyMin)), r1 = Math.min(this.h - 1, Math.ceil(pyMax));
      for (let row = r0; row <= r1; row++) {
        const yc = row + 0.5;
        xs.length = 0;
        for (let e = 0; e < ex1.length; e++) {
          const ya = ey1[e], yb = ey2[e];
          if ((ya <= yc) === (yb <= yc)) continue;
          xs.push(ex1[e] + ((yc - ya) / (yb - ya)) * (ex2[e] - ex1[e]));
        }
        if (xs.length < 2) continue;
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) this.fill(row, Math.ceil(xs[k] - 0.5), Math.floor(xs[k + 1] - 0.5));
      }
    }
  }

  private buildEdges(asphalt: PolySet) {
    const C = asphalt.coords, R = asphalt.rings;
    const edges: number[] = [];
    for (let i = 0; i < R.length; ) {
      const start = R[i], hc = R[i + 2];
      const lens = [R[i + 1], ...R.slice(i + 3, i + 3 + hc)];
      i += 3 + hc;
      let s = start;
      for (const len of lens) {
        for (let k = 0; k < len; k++) {
          const a = s + k, b = s + ((k + 1) % len);
          edges.push(C[a * 2] / 10, C[a * 2 + 1] / 10, C[b * 2] / 10, C[b * 2 + 1] / 10);
        }
        s += len;
      }
    }
    this.ex = new Float32Array(edges);
    this.gw = Math.ceil((this.w * RES) / EG) + 1;
    this.gh = Math.ceil((this.h * RES) / EG) + 1;
    const n = this.gw * this.gh, count = new Uint32Array(n + 1);
    const each = (e: number, f: (cell: number) => void) => {
      const ax = this.ex[e], ay = this.ex[e + 1], bx = this.ex[e + 2], by = this.ex[e + 3];
      const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - this.x0) / EG)), c1 = Math.min(this.gw - 1, Math.floor((Math.max(ax, bx) - this.x0) / EG));
      const r0 = Math.max(0, Math.floor((Math.min(ay, by) - this.y0) / EG)), r1 = Math.min(this.gh - 1, Math.floor((Math.max(ay, by) - this.y0) / EG));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) f(r * this.gw + c);
    };
    for (let e = 0; e < this.ex.length; e += 4) each(e, (c) => count[c + 1]++);
    for (let c = 0; c < n; c++) count[c + 1] += count[c];
    this.gOff = count;
    this.gIdx = new Uint32Array(count[n]);
    const fillAt = count.slice(0, n);
    for (let e = 0; e < this.ex.length; e += 4) each(e, (c) => { this.gIdx[fillAt[c]++] = e; });
  }

  /** Nearest kerb crossing of the ray within [t0, t1], or -1 (the window is short: at most two cells). */
  private kerb(x: number, y: number, dx: number, dy: number, t0: number, t1: number): number {
    let best = -1;
    const c0 = Math.floor((x + dx * t0 - this.x0) / EG), r0 = Math.floor((y + dy * t0 - this.y0) / EG);
    const c1 = Math.floor((x + dx * t1 - this.x0) / EG), r1 = Math.floor((y + dy * t1 - this.y0) / EG);
    const E = this.ex;
    for (let r = Math.min(r0, r1); r <= Math.max(r0, r1); r++) {
      if (r < 0 || r >= this.gh) continue;
      for (let c = Math.min(c0, c1); c <= Math.max(c0, c1); c++) {
        if (c < 0 || c >= this.gw) continue;
        const cell = r * this.gw + c;
        for (let k = this.gOff[cell]; k < this.gOff[cell + 1]; k++) {
          const e = this.gIdx[k];
          const ax = E[e], ay = E[e + 1], ux = E[e + 2] - ax, uy = E[e + 3] - ay;
          const den = dx * uy - dy * ux;
          if (Math.abs(den) < 1e-9) continue;
          const wx = ax - x, wy = ay - y;
          const t = (wx * uy - wy * ux) / den, u = (wx * dy - wy * dx) / den;
          if (u < 0 || u > 1 || t < t0 || t > t1) continue;
          if (best < 0 || t < best) best = t;
        }
      }
    }
    return best;
  }

  private fill(row: number, c0: number, c1: number) {
    c0 = Math.max(0, c0); c1 = Math.min(this.w - 1, c1);
    for (let c = c0; c <= c1; c++) {
      const i = row * this.w + c;
      this.bits[i >>> 5] |= 1 << (i & 31);
    }
  }

  isRoad(x: number, y: number): boolean {
    const c = Math.floor((x - this.x0) / RES), r = Math.floor((y - this.y0) / RES);
    if (c < 0 || r < 0 || c >= this.w || r >= this.h) return false;
    const i = r * this.w + c;
    return (this.bits[i >>> 5] & (1 << (i & 31))) !== 0;
  }

  /** Distance along the ray until it leaves the road, capped at maxLen. */
  ray(x: number, y: number, dx: number, dy: number, maxLen: number): number {
    for (let d = RES; d <= maxLen; d += RES) {
      if (this.isRoad(x + dx * d, y + dy * d)) continue;
      // the bitmap says the kerb is in the last step: find where the ray really crosses it, so the
      // distance glides as the car moves instead of jumping 0.5 m at a time (the network steered at
      // every jump)
      const t = this.kerb(x, y, dx, dy, Math.max(0, d - RES * 2), Math.min(maxLen, d + RES));
      // + half a step: the bitmap march overshot the kerb by that much on average, and the trained
      // network expects distances measured that way
      return Math.min(maxLen, (t >= 0 ? t : d - RES * 0.5) + RES * 0.5);
    }
    return maxLen;
  }

  get bytes() { return this.bits.byteLength; }
}

/** ring starts moved on by `by` points (two PolySets' coordinates put one after the other) */
function shiftRings(R: number[], by: number) {
  const out = R.slice();
  for (let i = 0; i < out.length; ) { out[i] += by; i += 3 + out[i + 2]; }
  return out;
}
