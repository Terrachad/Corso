// The posts the car you drive meets as solids: lamp posts, tram poles, signal poles, bollards, bins and tree trunks,
// each a circle on the ground (x, y, radius), in a grid of cells for the query round the car. Only the car you drive
// reads it (src/sim/handling.ts); the networks' world never does. No DOM.

const CELL = 8;
const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);

export class PostGrid {
  private cells = new Map<number, number[]>();
  /** how many posts it holds */
  count = 0;

  /** a post at (x, y) of radius r (m) */
  add(x: number, y: number, r: number) {
    if (!(r > 0) || !Number.isFinite(x + y)) return;
    const k = key(Math.floor(x / CELL), Math.floor(y / CELL));
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = []));
    c.push(x, y, r);
    this.count++;
  }

  /** each post within about r of (x, y) */
  near = (x: number, y: number, r: number, fn: (px: number, py: number, pr: number) => void) => {
    const i0 = Math.floor((x - r - 1) / CELL), i1 = Math.floor((x + r + 1) / CELL), j0 = Math.floor((y - r - 1) / CELL), j1 = Math.floor((y + r + 1) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const c = this.cells.get(key(i, j));
      if (!c) continue;
      for (let q = 0; q < c.length; q += 3) if (Math.abs(c[q] - x) < r + c[q + 2] && Math.abs(c[q + 1] - y) < r + c[q + 2]) fn(c[q], c[q + 1], c[q + 2]);
    }
  };
}
