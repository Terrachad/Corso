// Bridge decks as a level of their own. A car on a deck and a car on the street below it never meet, as a car in a
// tunnel and one on the street above it never meet (Streets.levelAt, Obstacles). The map flags bridges (road flag
// bit 4); a bridge is a deck only where it passes over another road: the Cavalcavia Eugenio Bussa over Via Giuseppe
// Ferrari, and one more in the map (2026-12-10). The other bridges (over railways and the canals) have nothing at
// grade under them, so they stay the street. Near a deck's ends, where it lands at a junction, a car is on both levels.
// (The world's builder is to export a layer per road; until then the flag stands in for it.)
import type { Streets } from './streets';
import { hyp } from './fmath';

/** the levels: 0 the street, 1 a tunnel, 2 a tunnel's mouth (both), 3 a deck, 4 a deck's end (the street and the deck) */
export const LEVEL_MASK = [1, 2, 3, 4, 5];
/** whether bodies on levels a and b can meet */
export const levelsMeet = (a: number, b: number) => (LEVEL_MASK[a] & LEVEL_MASK[b]) !== 0;
/** how far from where a deck lands (m) a car on it counts as on the street too: a car's length and a little, so cars
 *  meet at the junction where it lands (the Cavalcavia passes over Via Giuseppe Ferrari 23 m from where the map lands it) */
const END = 10;
const CELL = 20;

export class Decks {
  /** per road: 1 a deck */
  readonly deck: Uint8Array;
  /** per node: 1 where a deck lands (it joins roads that are not decks) */
  private end: Uint8Array;
  /** deck segments and the street's segments under or beside them, by cell */
  private decks = new Map<number, number[]>();
  private below = new Map<number, number[]>();
  readonly count: number;

  /** `bridge`: per road, 1 where the map flags a bridge */
  constructor(private st: Streets, bridge: ArrayLike<number>) {
    const nr = st.roadWidth.length;
    this.deck = new Uint8Array(nr);
    const S = st.segA.length;
    // a bridge that crosses another road's segment (sharing no node with it) is a deck
    const cross = (i: number, j: number) => {
      const a = st.segA[i], b = st.segB[i], c = st.segA[j], d = st.segB[j];
      if (a === c || a === d || b === c || b === d) return false;
      const px = st.x[a], py = st.y[a], qx = st.x[b] - px, qy = st.y[b] - py, rx = st.x[c] - px, ry = st.y[c] - py, sx = st.x[d] - st.x[c], sy = st.y[d] - st.y[c];
      const den = qx * sy - qy * sx;
      if (Math.abs(den) < 1e-9) return false;
      const t = (rx * sy - ry * sx) / den, u = (rx * qy - ry * qx) / den;
      return t > 0 && t < 1 && u > 0 && u < 1;
    };
    const bridgeSegs: number[] = [];
    for (let i = 0; i < S; i++) if (bridge[st.segRoad[i]]) bridgeSegs.push(i);
    if (bridgeSegs.length) for (let j = 0; j < S; j++) {
      if (bridge[st.segRoad[j]]) continue;
      for (const i of bridgeSegs) if (!this.deck[st.segRoad[i]] && cross(i, j)) this.deck[st.segRoad[i]] = 1;
    }
    this.end = new Uint8Array(st.count);
    let n = 0;
    const onDeck = new Uint8Array(st.count), off = new Uint8Array(st.count);
    for (let i = 0; i < S; i++) {
      const a = st.segA[i], b = st.segB[i];
      if (this.deck[st.segRoad[i]]) { onDeck[a] = onDeck[b] = 1; n++; } else off[a] = off[b] = 1;
    }
    for (let v = 0; v < st.count; v++) this.end[v] = onDeck[v] & off[v];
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

  /** The level of a car on the road from node a to node b at (x, y): 3 on a deck, 4 near its ends, -1 not a deck. */
  onRoad(rd: number, a: number, b: number, x: number, y: number) {
    if (rd < 0 || !this.deck[rd]) return -1;
    return this.nearEnd(a, x, y) || this.nearEnd(b, x, y) || this.landing(x, y) ? 4 : 3;
  }

  /** The level of something off the road graph (a parked car, a tram) at (x, y): on a deck's carriageway and on no
   *  street's, the deck (3); otherwise the street (0). */
  pointLevel(x: number, y: number) {
    if (!this.count) return 0;
    const k = key(Math.floor(x / CELL), Math.floor(y / CELL));
    const d = this.decks.get(k);
    if (!d || !this.within(d, x, y)) return 0;
    const u = this.below.get(k);
    return u && this.within(u, x, y) ? 0 : this.landing(x, y) ? 4 : 3;
  }

  private nearEnd(v: number, x: number, y: number) { return this.end[v] === 1 && hyp(this.st.x[v] - x, this.st.y[v] - y) < END; }

  /** within END of any node where a deck lands */
  private landing(x: number, y: number) {
    const d = this.decks.get(key(Math.floor(x / CELL), Math.floor(y / CELL)));
    if (d) for (const i of d) if (this.nearEnd(this.st.segA[i], x, y) || this.nearEnd(this.st.segB[i], x, y)) return true;
    return false;
  }

  /** (x, y) lies on the carriageway of one of these segments (half its road's width, and a metre) */
  private within(list: number[], x: number, y: number) {
    const st = this.st;
    for (const i of list) {
      const a = st.segA[i], b = st.segB[i], ux = st.x[b] - st.x[a], uy = st.y[b] - st.y[a], ll = ux * ux + uy * uy || 1;
      const t = Math.max(0, Math.min(1, ((x - st.x[a]) * ux + (y - st.y[a]) * uy) / ll));
      if (hyp(st.x[a] + ux * t - x, st.y[a] + uy * t - y) < st.roadWidth[st.segRoad[i]] / 2 + 1) return true;
    }
    return false;
  }
}

const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
