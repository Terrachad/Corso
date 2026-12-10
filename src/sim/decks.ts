// Raised roads as a level of their own. A car on a deck and a car on the street below it never meet, as a car in a
// tunnel and one on the street above it never meet (Streets.levelAt, Obstacles). The map says which roads are raised
// and how high (tools/build-map.mjs, "raised roads": road flag 2048, graph.lift per node, Streets.roadDeck and z): the
// Cavalcavia Eugenio Bussa, its deck and its ramps (2026-12-10). The other bridges stay the street (a cutting, a canal,
// a bridge that carries the tram). Where a deck is lower than LOW_DECK, near where it comes down to the street, a car
// on it is on both levels; the route's own samples say the same (Route.on), from the same heights.
import type { Streets } from './streets';
import { hyp } from './fmath';

/** the levels: 0 the street, 1 a tunnel, 2 a tunnel's mouth (both), 3 a deck, 4 a deck where it is low (both) */
export const LEVEL = { street: 0, tunnel: 1, mouth: 2, deck: 3, ramp: 4 } as const;
export const LEVEL_MASK = [1, 2, 3, 4, 5];
/** whether bodies on levels a and b can meet */
export const levelsMeet = (a: number, b: number) => (LEVEL_MASK[a] & LEVEL_MASK[b]) !== 0;
/** below this height (m) a deck is on both levels: a car on it meets the street's cars */
export const LOW_DECK = 2.5;
/** below this height (m) a deck is the street's ground as well, where it comes down to meet it (Surface.setDeckHeights) */
export const DECK_MOUTH = 0.6;
const CELL = 20;

export class Decks {
  /** per road: 1 a deck */
  readonly deck: Uint8Array;
  /** deck segments and the street's segments under or beside them, by cell */
  private decks = new Map<number, number[]>();
  private below = new Map<number, number[]>();
  readonly count: number;

  /** `raised`: per road, 1 where the map raises it (Streets.roadDeck) */
  constructor(private st: Streets, raised: ArrayLike<number>) {
    this.deck = Uint8Array.from(raised);
    const S = st.segA.length;
    let n = 0;
    for (let i = 0; i < S; i++) if (this.deck[st.segRoad[i]]) n++;
    this.count = n;
    // cells of the deck segments, and the other segments in those cells (a point on the street there is under the deck)
    const add = (m: Map<number, number[]>, i: number) => {
      const a = st.segA[i], b = st.segB[i], w = st.roadWidth[st.segRoad[i]] / 2 + 2;
      const x0 = Math.floor((Math.min(st.x[a], st.x[b]) - w) / CELL), x1 = Math.floor((Math.max(st.x[a], st.x[b]) + w) / CELL);
      const y0 = Math.floor((Math.min(st.y[a], st.y[b]) - w) / CELL), y1 = Math.floor((Math.max(st.y[a], st.y[b]) + w) / CELL);
      for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) { const k = key(gx, gy); let l = m.get(k); if (!l) m.set(k, (l = [])); l.push(i); }
    };
    for (let i = 0; i < S; i++) if (this.deck[st.segRoad[i]]) add(this.decks, i);
    for (let i = 0; i < S; i++) {
      if (this.deck[st.segRoad[i]] || st.roadTunnel[st.segRoad[i]]) continue;
      const a = st.segA[i];
      if (this.decks.has(key(Math.floor(st.x[a] / CELL), Math.floor(st.y[a] / CELL))) || this.decks.has(key(Math.floor(st.x[st.segB[i]] / CELL), Math.floor(st.y[st.segB[i]] / CELL)))) add(this.below, i);
    }
  }

  /** The level of a car on the road from node a to node b at (x, y): 3 on a deck, 4 where it is low, -1 not a deck. */
  onRoad(rd: number, a: number, b: number, x: number, y: number) {
    if (rd < 0 || !this.deck[rd]) return -1;
    const st = this.st, ux = st.x[b] - st.x[a], uy = st.y[b] - st.y[a];
    const t = Math.max(0, Math.min(1, ((x - st.x[a]) * ux + (y - st.y[a]) * uy) / (ux * ux + uy * uy || 1)));
    return st.z[a] + (st.z[b] - st.z[a]) * t < LOW_DECK ? 4 : 3;
  }

  /** The level of something off the road graph (a tram, a parked car without its own level) at (x, y): on a deck's
   *  carriageway and on no street's, the deck (3, or 4 where it is low); otherwise the street (0). */
  pointLevel(x: number, y: number) {
    if (!this.count) return 0;
    const k = key(Math.floor(x / CELL), Math.floor(y / CELL));
    const d = this.decks.get(k);
    const on = d ? this.within(d, x, y) : -1;
    if (on < 0) return 0;
    const u = this.below.get(k);
    if (u && this.within(u, x, y) >= 0) return 0;
    return on < LOW_DECK ? 4 : 3;
  }

  /** the height on the carriageway of one of these segments that (x, y) lies on (half its road's width, and a metre), or -1 */
  private within(list: number[], x: number, y: number) {
    const st = this.st;
    for (const i of list) {
      const a = st.segA[i], b = st.segB[i], ux = st.x[b] - st.x[a], uy = st.y[b] - st.y[a], ll = ux * ux + uy * uy || 1;
      const t = Math.max(0, Math.min(1, ((x - st.x[a]) * ux + (y - st.y[a]) * uy) / ll));
      if (hyp(st.x[a] + ux * t - x, st.y[a] + uy * t - y) < st.roadWidth[st.segRoad[i]] / 2 + 1) return st.z[a] + (st.z[b] - st.z[a]) * t;
    }
    return -1;
  }
}

const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
