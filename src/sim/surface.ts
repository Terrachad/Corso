// Drivable surface: the street polygons from the map pipeline (asphalt with rounded kerbs),
// scan-converted once into a 0.5 m bitmap. The renderer draws the very same polygons,
// so what the car senses is exactly what you see.

export interface PolySet { coords: number[]; rings: number[] } // decimetres, rings = [start, outerLen, holeCount, ...holeLens]
/** the street surface the app draws, (`under`) the surface of the tunnels, which is driven but not drawn, and (`deck`)
 *  the surface of the raised roads, bridges and ramps (tools/build-map.mjs, "raised roads"), driven on a level of its own */
export type Asphalt = PolySet & { under?: PolySet; deck?: PolySet; deckBays?: ArrayLike<number> };

/**
 * Which ground a query reads (a mask): the street's (with the tunnels', as before decks), a deck's, or both (where a
 * ramp comes down to the street). A car on a deck and one on the street under it each read their own: neither is
 * scored off the road, nor senses a kerb, where the other's surface ends. Route.on gives it per sample.
 */
export const ON_STREET = 1, ON_DECK = 2, ON_BOTH = 3;

const RES = 0.5;
const EG = 4;
/** SEAMS=0: the street's and the tunnels' surfaces rasterised as drawn, their seams left open (see closeSeams) */
const SEAMS = (globalThis as any).process?.env?.SEAMS !== '0';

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
  /** the decks' surface, and its kerb edges (null: no decks) */
  private deckBits: Uint32Array | null = null;
  private deckEdges: { ex: Float32Array; gOff: Uint32Array; gIdx: Uint32Array } | null = null;
  /** the decks' surface where it is low (a ramp near its foot): the street's ground too (setDeckHeights) */
  private lowBits: Uint32Array | null = null;

  constructor(asphalt: Asphalt) {
    // the bounds of both, so the tunnels fit in the same grid
    const C = asphalt.coords.concat(asphalt.under?.coords ?? [], asphalt.deck?.coords ?? []);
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
      // (the street's own cells, for the seams below)
      const street = SEAMS ? this.bits.slice() : null;
      this.rasterise(asphalt.under);
      // the same polygons alone, for isUnder
      const all = this.bits;
      this.bits = new Uint32Array(all.length);
      this.rasterise(asphalt.under);
      this.underBits = this.bits;
      this.bits = all;
      if (street) this.closeSeams(street, this.underBits);
    }
    this.buildEdges(asphalt.under ? { coords: asphalt.coords.concat(asphalt.under.coords), rings: asphalt.rings.concat(shiftRings(asphalt.under.rings, asphalt.coords.length / 2)) } : asphalt);
    if (asphalt.deck && asphalt.deck.rings.length) {
      const street = this.bits, edges = { ex: this.ex, gOff: this.gOff, gIdx: this.gIdx };
      this.bits = new Uint32Array(street.length);
      this.rasterise(asphalt.deck);
      this.deckBits = this.bits;
      this.buildEdges(asphalt.deck);
      this.deckEdges = { ex: this.ex, gOff: this.gOff, gIdx: this.gIdx };
      this.bits = street; this.ex = edges.ex; this.gOff = edges.gOff; this.gIdx = edges.gIdx;
    }
  }

  /**
   * Where a deck is lower than `low` (a ramp where it meets the street, src/city/decks.ts DECK_MOUTH) it is the
   * street's ground as well: a car on the street reads it as road (the mouth of a ramp is open, not a kerb).
   */
  setDeckHeights(height: (x: number, y: number) => number, low: number) {
    if (!this.deckBits) return;
    const D = this.deckBits, L = new Uint32Array(D.length);
    for (let w = 0; w < D.length; w++) {
      if (!D[w]) continue;
      for (let b = 0; b < 32; b++) {
        if (!(D[w] & (1 << b))) continue;
        const i = w * 32 + b, c = i % this.w, r = (i - c) / this.w;
        const h = height(this.x0 + (c + 0.5) * RES, this.y0 + (r + 0.5) * RES);
        if (h >= 0 && h < low) L[w] |= 1 << b;
      }
    }
    this.lowBits = L;
  }

  private low(x: number, y: number) {
    if (!this.lowBits) return false;
    const c = Math.floor((x - this.x0) / RES), r = Math.floor((y - this.y0) / RES);
    if (c < 0 || r < 0 || c >= this.w || r >= this.h) return false;
    const i = r * this.w + c;
    return (this.lowBits[i >>> 5] & (1 << (i & 31))) !== 0;
  }

  /** True on a deck's surface (a raised road, a bridge, a ramp). */
  isDeck(x: number, y: number): boolean {
    if (!this.deckBits) return false;
    const c = Math.floor((x - this.x0) / RES), r = Math.floor((y - this.y0) / RES);
    if (c < 0 || r < 0 || c >= this.w || r >= this.h) return false;
    const i = r * this.w + c;
    return (this.deckBits[i >>> 5] & (1 << (i & 31))) !== 0;
  }

  /** True on the surface of a tunnel (or its ramp, below street level), where a car is out of sight. */
  isUnder(x: number, y: number): boolean {
    if (!this.underBits) return false;
    const c = Math.floor((x - this.x0) / RES), r = Math.floor((y - this.y0) / RES);
    if (c < 0 || r < 0 || c >= this.w || r >= this.h) return false;
    const i = r * this.w + c;
    return (this.underBits[i >>> 5] & (1 << (i & 31))) !== 0;
  }

  /**
   * The seams between the street's asphalt and the tunnels' and passages' surface. The two are separate polygons,
   * meant to meet along one edge (a passage is cut at the house's margin, the street's asphalt from it), but each is
   * packed on its own and they come apart by up to a few tenths of a metre; a cell whose centre falls in that sliver
   * read as off the road, and a car passing it was scored a crash (the mouth of the Porta Nuova tunnel under Passeggiata
   * Luigi Veronelli, the passage of Corso Giuseppe Garibaldi). A cell on neither, with a street cell on one side and a
   * tunnel or passage cell on the other (across it, straight or diagonally), is road, and the tunnel's or passage's.
   * SEAMS=0: as before.
   */
  private closeSeams(street: Uint32Array, under: Uint32Array) {
    const w = this.w, h = this.h, bit = (B: Uint32Array, i: number) => (B[i >>> 5] & (1 << (i & 31))) !== 0;
    const fill: number[] = [];
    const at = (B: Uint32Array, c: number, r: number) => r >= 0 && c >= 0 && r < h && c < w && bit(B, r * w + c);
    // (the street on one side of the cell and the tunnel or passage on the other: a crack along their edge, not a
    // corner where the two meet at an angle, which can lie in a house's corner)
    const between = (c: number, r: number) => {
      for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        if ((at(street, c - dc, r - dr) && at(under, c + dc, r + dr)) || (at(under, c - dc, r - dr) && at(street, c + dc, r + dr))) return true;
      }
      return false;
    };
    for (let k = 0; k < under.length; k++) {
      if (!under[k]) continue;
      for (let b = 0; b < 32; b++) {
        if (!(under[k] & (1 << b))) continue;
        const i = k * 32 + b, c = i % w, r = (i - c) / w;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr, cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= h || cc >= w) continue;
          const j = rr * w + cc;
          if (!bit(this.bits, j) && between(cc, rr)) fill.push(j);
        }
      }
    }
    // (road, and the tunnel's or passage's own: the polygon that was meant to reach the street's edge)
    for (const j of fill) { this.bits[j >>> 5] |= 1 << (j & 31); under[j >>> 5] |= 1 << (j & 31); }
    this.seamCells = fill.length;
  }
  /** how many seam cells closeSeams filled (audits) */
  seamCells = 0;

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

  /** Nearest kerb crossing of the ray within [t0, t1], or -1 (the window is short: at most two cells). `on`: whose kerbs. */
  private kerb(x: number, y: number, dx: number, dy: number, t0: number, t1: number, on = ON_BOTH): number {
    let best = -1;
    if (on & ON_STREET) best = this.kerbIn(this.ex, this.gOff, this.gIdx, x, y, dx, dy, t0, t1);
    if (this.deckEdges && (on & ON_DECK || this.lowBits)) {
      const d = this.kerbIn(this.deckEdges.ex, this.deckEdges.gOff, this.deckEdges.gIdx, x, y, dx, dy, t0, t1);
      // (for the street's ground, a deck's edge only where the deck is low there)
      if (d >= 0 && (best < 0 || d < best) && (on & ON_DECK || this.low(x + dx * (d - 0.05), y + dy * (d - 0.05)))) best = d;
    }
    return best;
  }

  private kerbIn(E: Float32Array, gOff: Uint32Array, gIdx: Uint32Array, x: number, y: number, dx: number, dy: number, t0: number, t1: number): number {
    let best = -1;
    const c0 = Math.floor((x + dx * t0 - this.x0) / EG), r0 = Math.floor((y + dy * t0 - this.y0) / EG);
    const c1 = Math.floor((x + dx * t1 - this.x0) / EG), r1 = Math.floor((y + dy * t1 - this.y0) / EG);
    for (let r = Math.min(r0, r1); r <= Math.max(r0, r1); r++) {
      if (r < 0 || r >= this.gh) continue;
      for (let c = Math.min(c0, c1); c <= Math.max(c0, c1); c++) {
        if (c < 0 || c >= this.gw) continue;
        const cell = r * this.gw + c;
        for (let k = gOff[cell]; k < gOff[cell + 1]; k++) {
          const e = gIdx[k];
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

  /** On any road: the street's, a tunnel's or a deck's. */
  isRoad(x: number, y: number): boolean {
    const c = Math.floor((x - this.x0) / RES), r = Math.floor((y - this.y0) / RES);
    if (c < 0 || r < 0 || c >= this.w || r >= this.h) return false;
    const i = r * this.w + c;
    return (this.bits[i >>> 5] & (1 << (i & 31))) !== 0 || (!!this.deckBits && (this.deckBits[i >>> 5] & (1 << (i & 31))) !== 0);
  }

  /** On the road of a level (ON_STREET: the street's and the tunnels'; ON_DECK: a deck's; ON_BOTH: either). */
  isRoadOn(x: number, y: number, on: number): boolean {
    const c = Math.floor((x - this.x0) / RES), r = Math.floor((y - this.y0) / RES);
    if (c < 0 || r < 0 || c >= this.w || r >= this.h) return false;
    const i = r * this.w + c;
    const bit = 1 << (i & 31), k = i >>> 5;
    if (on & ON_STREET && ((this.bits[k] & bit) !== 0 || (!!this.lowBits && (this.lowBits[k] & bit) !== 0))) return true;
    return (on & ON_DECK) !== 0 && !!this.deckBits && (this.deckBits[k] & bit) !== 0;
  }

  /** Distance along the ray until it leaves the road (of the level `on`: all of them by default), capped at maxLen. */
  ray(x: number, y: number, dx: number, dy: number, maxLen: number, on = ON_BOTH): number {
    for (let d = RES; d <= maxLen; d += RES) {
      if (this.isRoadOn(x + dx * d, y + dy * d, on)) continue;
      // the bitmap says the kerb is in the last step: find where the ray really crosses it, so the
      // distance glides as the car moves instead of jumping 0.5 m at a time (the network steered at
      // every jump)
      const t = this.kerb(x, y, dx, dy, Math.max(0, d - RES * 2), Math.min(maxLen, d + RES), on);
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
