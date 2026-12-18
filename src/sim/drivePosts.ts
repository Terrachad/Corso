// The posts the car you drive meets: lamp posts, tram poles, signal poles, kiosks and tree trunks it stops on, and the
// bins, bollards and signs it knocks over (those have a mass); each a circle on the ground (x, y, radius) standing from
// a height for so many metres, in a grid of cells for the query round the car. Only the car you drive reads it
// (src/sim/handling.ts); the networks' world never does. No DOM.

const CELL = 8, STRIDE = 8;
const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);

/** what a post is, for the record and the checks */
export const POST_KINDS = ['tree', 'avenue tree', 'tram pole', 'lamp post', 'signal', 'kiosk', 'bollard', 'panettone', 'bin', 'sign'] as const;
export type PostKind = (typeof POST_KINDS)[number];

export class PostGrid {
  private cells = new Map<number, number[]>();
  /** how many posts it holds, and of each kind */
  count = 0;
  readonly kinds: Record<string, number> = {};

  /** knocked over (by id) */
  private down = new Set<number>();

  /** a post at (x, y) of radius r (m), standing from height z for h metres; `mass` (kg) for one a car knocks over.
   *  Its id (returned) is its number in the order added. */
  add(x: number, y: number, r: number, z: number, h: number, kind: PostKind, mass = 0) {
    if (!(r > 0) || !Number.isFinite(x + y + z + h)) return -1;
    const k = key(Math.floor(x / CELL), Math.floor(y / CELL));
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = []));
    const id = this.count++;
    c.push(x, y, r, z, h, POST_KINDS.indexOf(kind), mass, id);
    this.kinds[kind] = (this.kinds[kind] ?? 0) + 1;
    return id;
  }

  /** a post knocked over: never met again */
  knock(id: number) { this.down.add(id); }
  isDown(id: number) { return this.down.has(id); }

  /** each post within about r of (x, y) */
  near = (x: number, y: number, r: number, fn: (px: number, py: number, pr: number, pz: number, ph: number, kind: number, mass: number, id: number) => void) => {
    const i0 = Math.floor((x - r - 1) / CELL), i1 = Math.floor((x + r + 1) / CELL), j0 = Math.floor((y - r - 1) / CELL), j1 = Math.floor((y + r + 1) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const c = this.cells.get(key(i, j));
      if (!c) continue;
      for (let q = 0; q < c.length; q += STRIDE) {
        if (Math.abs(c[q] - x) >= r + c[q + 2] || Math.abs(c[q + 1] - y) >= r + c[q + 2] || (c[q + 6] > 0 && this.down.has(c[q + 7]))) continue;
        fn(c[q], c[q + 1], c[q + 2], c[q + 3], c[q + 4], c[q + 5], c[q + 6], c[q + 7]);
      }
    }
  };

  /** every post, flat (x, y, r, z, h, kind, mass, id per post), for the checks */
  all() { const out: number[] = []; for (const c of this.cells.values()) out.push(...c); return out; }

  /** a grid from `all()`'s numbers */
  static from(flat: ArrayLike<number>) {
    const g = new PostGrid();
    for (let q = 0; q + STRIDE <= flat.length; q += STRIDE) g.add(flat[q], flat[q + 1], flat[q + 2], flat[q + 3], flat[q + 4], POST_KINDS[flat[q + 5]], flat[q + 6]);
    return g;
  }
}
