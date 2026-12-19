import * as THREE from 'three';

// Keeps the follow camera out of the houses. Behind the car at 19 m and 6 m up, the camera stood among the balconies
// and awnings of a narrow street (it follows the car, which keeps to its side of the street), and where the street
// turned it stood inside the fronts, which the cutaway then dissolved. The walls are the city's own (every wall that
// stands on the ground, as drawn: ax, az, bx, bz, top), in cells of 8 m.
//  - Pulled in: where a wall reaching the camera's height stands on the line from the car to the camera, below the
//    line, the camera comes in along that line to 1.5 m short of it, lower but never under 55% of its height over the
//    car. Lines turned 6 and 12 degrees either side ask for a part of that (three fifths, a fifth), so a wall coming
//    toward the line of sight draws the camera in by degrees, not at once. It came in to a fifth of its distance at
//    least, which put it in the wall when the wall stood nearer than that (a house behind the car on Viale Monte
//    Grappa: the camera looked at a front over the car's roof).
//  - Swung round: pulled in past half its distance, it turns round the car instead, up to 60 degrees, to the side the
//    line runs clearest and keeping to the side it last took, until the line clears past 60% of its distance; first
//    where, pushed clear as below, it stands 2 m from every wall and sees the car (nearer on that line if need be).
//  - Kept clear: from every wall that reaches within a metre of its height, the camera keeps 3.4 m on plan (a balcony
//    or an awning stands 1.2 to 1.5 m out from its wall), pushed straight out from where it was nearest: in a street
//    under 7 m wide it stands in the middle.
//  - Under a house: a street through a house at street level (src/city/passages.ts) has walls of its own, the house's
//    front over each mouth from the passage's top up and the passage's sides from the ground up, as high as the house;
//    and where the camera stands over a passage's floor it keeps 0.4 m under its ceiling. Without them the camera
//    followed a car through Via Melchiorre Gioia's passage inside the house's upper storeys, the car hidden from it.
// The rig springs toward what this asks (src/render/cameraRig.ts), critically damped: its speed never jumps.

const CELL = 8;
const CLEAR = 3.4;
const SWING = [20, -20, 40, -40, 60, -60].map((a) => (a * Math.PI) / 180);
const RAYS = [[0, 1], [6, 0.6], [-6, 0.6], [12, 0.2], [-12, 0.2]].map(([a, w]) => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180), w]);
const SHORT = 1.5;

export class CameraClear {
  private grid = new Map<number, number[]>();
  private seen = new Int32Array(0);
  private stamp = 0;
  private ids: number[] = [];
  /** for the record: the last answer's pull (0: none, 1: all the way in), push (m) and swing round the car (radians) */
  stats = { pull: 0, push: 0, swing: 0 };
  /** the side the camera last swung to round the car (1, -1; 0 none yet), and whether it stands swung now */
  private side = 0;
  private swung = false;

  /** every wall: ax, az, bx, bz, top, foot */
  private walls: Float32Array;
  /** the passages' floors under their ceilings: the ceiling's height and the ring, by cell */
  private rooms: { top: number; x: number[]; z: number[] }[] = [];
  private roomGrid = new Map<number, number[]>();

  /** `walls`: the city's (ax, az, bx, bz, top, from the ground); `passages`: what the passages add (buildingsNext.ts) */
  constructor(walls: Float32Array, passages?: { walls: Float32Array; rooms: Float32Array }) {
    this.walls = new Float32Array(0);
    this.add(walls, passages);
  }

  /** more of the city's walls and passages (a tile of the map built after the start, src/city/mapTiles.ts) */
  add(walls: Float32Array, passages?: { walls: Float32Array; rooms: Float32Array }) {
    const from = this.walls.length / 6;
    const m = walls.length / 5, extra = passages ? passages.walls.length / 6 : 0, n = from + m + extra;
    const all = new Float32Array(n * 6);
    all.set(this.walls);
    for (let i = 0; i < m; i++) { for (let c = 0; c < 5; c++) all[(from + i) * 6 + c] = walls[i * 5 + c]; all[(from + i) * 6 + 5] = 0; }
    if (passages) all.set(passages.walls, (from + m) * 6);
    this.walls = all;
    const R = passages?.rooms ?? [];
    for (let i = 0; i < R.length; ) {
      const top = R[i], k = R[i + 1], x: number[] = [], z: number[] = [];
      for (let q = 0; q < k; q++) { x.push(R[i + 2 + q * 2]); z.push(R[i + 3 + q * 2]); }
      i += 2 + k * 2;
      const id = this.rooms.length;
      this.rooms.push({ top, x, z });
      for (let cx = Math.floor(Math.min(...x) / CELL); cx <= Math.floor(Math.max(...x) / CELL); cx++) for (let cz = Math.floor(Math.min(...z) / CELL); cz <= Math.floor(Math.max(...z) / CELL); cz++) {
        const key = (cx + 4096) * 8192 + cz + 4096;
        let l = this.roomGrid.get(key); if (!l) this.roomGrid.set(key, (l = [])); l.push(id);
      }
    }
    walls = this.walls;
    this.seen = new Int32Array(n);
    for (let i = from; i < n; i++) {
      const ax = walls[i * 6], az = walls[i * 6 + 1], bx = walls[i * 6 + 2], bz = walls[i * 6 + 3];
      const len = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.ceil(len / (CELL / 2)));
      let last = -1;
      for (let s = 0; s <= steps; s++) {
        const k = this.key(ax + ((bx - ax) * s) / steps, az + ((bz - az) * s) / steps);
        if (k === last) continue;
        last = k;
        let l = this.grid.get(k);
        if (!l) this.grid.set(k, (l = []));
        if (l[l.length - 1] !== i) l.push(i);
      }
    }
  }

  private key(x: number, z: number) { return (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096; }

  /** the walls in the cells a box on plan touches, each once */
  private near(x0: number, z0: number, x1: number, z1: number) {
    this.stamp++;
    this.ids.length = 0;
    for (let cx = Math.floor(Math.min(x0, x1) / CELL); cx <= Math.floor(Math.max(x0, x1) / CELL); cx++) {
      for (let cz = Math.floor(Math.min(z0, z1) / CELL); cz <= Math.floor(Math.max(z0, z1) / CELL); cz++) {
        const l = this.grid.get((cx + 4096) * 8192 + cz + 4096);
        if (!l) continue;
        for (const i of l) if (this.seen[i] !== this.stamp) { this.seen[i] = this.stamp; this.ids.push(i); }
      }
    }
    return this.ids;
  }

  /**
   * Where the camera should stand, wished at `cam` and looking at `focus` (the car): written to `out`. Returns
   * false when the wish is clear as it is.
   */
  solve(cam: THREE.Vector3, focus: THREE.Vector3, out: THREE.Vector3): boolean {
    const W = this.walls;
    out.copy(cam);
    this.stats.pull = 0; this.stats.push = 0; this.stats.swing = 0;
    const dx = cam.x - focus.x, dz = cam.z - focus.z, len = Math.hypot(dx, dz), rise = cam.y - focus.y;
    if (len < 0.5 || len > 400) return false;
    // ---- a wall on the line of sight, below it: in to short of it
    // (how far the line from the car, turned by (c, s), runs clear: to 1.5 m short of the first wall standing in it)
    const runOf = (c: number, s: number) => {
      const rx = dx * c - dz * s, rz = dx * s + dz * c;
      let tmin = 1;
      for (const i of this.near(focus.x, focus.z, focus.x + rx, focus.z + rz)) {
        const ax = W[i * 6], az = W[i * 6 + 1], ex = W[i * 6 + 2] - ax, ez = W[i * 6 + 3] - az;
        const den = rx * ez - rz * ex;
        if (Math.abs(den) < 1e-9) continue;
        const fx = ax - focus.x, fz = az - focus.z;
        const t = (fx * ez - fz * ex) / den, u = (fx * rz - fz * rx) / den;
        if (t <= 0 || t >= tmin || u < 0 || u > 1) continue;
        // (a wall that stands below the line, and reaches within a metre of the camera's own height: a lower one is
        // looked over; a front over a passage's mouth, the line under its foot, is looked under)
        const yt = focus.y + rise * t;
        if (yt < W[i * 6 + 4] + 0.5 && yt > W[i * 6 + 5] - 0.3 && W[i * 6 + 4] > cam.y - 1) tmin = t;
      }
      return tmin < 1 ? Math.max(0, tmin * len - SHORT) : len;
    };
    let want = len;
    for (const [c, s, w] of RAYS) {
      const r = runOf(c, s);
      if (r < len) want = Math.min(want, len - w * (len - r));
    }
    let ux = dx / len, uz = dz / len, d = want;
    if (want < len * (this.swung ? 0.6 : 0.5)) {
      // (a swung line clear along its own path and 6 degrees either side: the car is 2 m wide, and a corner just off the
      // line hid it)
      const runAt = (a: number) => Math.min(runOf(Math.cos(a), Math.sin(a)), runOf(Math.cos(a + 0.1), Math.sin(a + 0.1)), runOf(Math.cos(a - 0.1), Math.sin(a - 0.1)));
      // (where a swung camera ends, pushed clear of the walls beside it, it should stand 2 m from every wall and see the
      // car over them: on Viale Monte Grappa a line threading the gap between two houses ended 0.9 m from a front. Tried
      // at its run, then nearer, down to 4 m; a swing that ends so is taken first, one that does not only over pulling
      // in, as before)
      const reach = (a: number, r: number) => {
        const c = Math.cos(a), s = Math.sin(a), vx = (dx * c - dz * s) / len, vz = (dx * s + dz * c) / len;
        for (let q = r; q >= 4; q *= 0.8) {
          const y = focus.y + rise * Math.max(q / len, 0.55);
          this.keepClear(focus.x + vx * q, y, focus.z + vz * q, this.end);
          if (this.end.room >= 2 && this.sees(focus, this.end.x, y, this.end.z)) return q;
        }
        return 0;
      };
      let best = want + 4, turn = 0, run = 0;
      for (const a of SWING) {
        const r0 = runAt(a), q = reach(a, r0), r = q || r0;
        const score = r - Math.abs(a) * 6 + (Math.sign(a) === this.side ? 3 : 0) + (q ? 6 : 0);
        if (score > best) { best = score; turn = a; run = r; }
      }
      if (turn) {
        const c = Math.cos(turn), s = Math.sin(turn);
        ux = (dx * c - dz * s) / len; uz = (dx * s + dz * c) / len; d = run;
        this.side = Math.sign(turn); this.stats.swing = turn;
      }
      this.swung = turn !== 0;
    } else this.swung = false;
    if (d < len || this.swung) {
      d = Math.max(1, d);
      out.set(focus.x + ux * d, focus.y + rise * Math.max(d / len, 0.55), focus.z + uz * d);
      this.stats.pull = 1 - d / len;
    }
    // ---- kept clear of the walls beside it
    this.keepClear(out.x, out.y, out.z, this.end);
    out.x = this.end.x; out.z = this.end.z;
    this.stats.push = this.end.push;
    // ---- and under a passage's ceiling
    const under = this.ceiling(out.x, out.z);
    const low = under < out.y + 0.4;
    if (low) out.y = Math.max(focus.y, under - 0.4);
    return want < len || this.swung || this.end.push > 0 || low;
  }

  /** the ceiling over (x, z) where it is a passage's floor (Infinity elsewhere) */
  private ceiling(x: number, z: number) {
    const l = this.roomGrid.get((Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096);
    if (!l) return Infinity;
    for (const id of l) {
      const r = this.rooms[id];
      let c = false;
      for (let i = 0, j = r.x.length - 1; i < r.x.length; j = i++) if ((r.z[i] > z) !== (r.z[j] > z) && x < ((r.x[j] - r.x[i]) * (z - r.z[i])) / (r.z[j] - r.z[i]) + r.x[i]) c = !c;
      if (c) return r.top;
    }
    return Infinity;
  }

  /** where a camera at (x, y, z) ends pushed clear of the walls beside it, how far it was pushed, and how near the
   *  nearest wall standing at its height is then (m, up to CLEAR) */
  private end = { x: 0, z: 0, push: 0, room: 0 };
  private keepClear(x: number, y: number, z: number, o: { x: number; z: number; push: number; room: number }) {
    const W = this.walls;
    // (the distance on plan from (x, z) to wall i)
    const dist = (i: number, x: number, z: number, q: { x: number; z: number }) => {
      const ax = W[i * 6], az = W[i * 6 + 1], ex = W[i * 6 + 2] - ax, ez = W[i * 6 + 3] - az, l2 = ex * ex + ez * ez;
      const s = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / l2)) : 0;
      q.x = x - ax - ex * s; q.z = z - az - ez * s;
      return Math.hypot(q.x, q.z);
    };
    const q = { x: 0, z: 0 };
    let px = 0, pz = 0;
    for (const i of this.near(x - CLEAR, z - CLEAR, x + CLEAR, z + CLEAR)) {
      if (W[i * 6 + 4] < y - 1 || W[i * 6 + 5] > y + 1) continue;
      const d = dist(i, x, z, q);
      if (d >= CLEAR || d < 1e-4) continue;
      px += (q.x / d) * (CLEAR - d); pz += (q.z / d) * (CLEAR - d);
    }
    const p = Math.hypot(px, pz);
    if (p > CLEAR) { px *= CLEAR / p; pz *= CLEAR / p; }
    o.x = x + px; o.z = z + pz; o.push = Math.min(p, CLEAR);
    o.room = CLEAR;
    for (const i of this.near(o.x - CLEAR, o.z - CLEAR, o.x + CLEAR, o.z + CLEAR)) if (W[i * 6 + 4] >= y - 1 && W[i * 6 + 5] <= y + 1) o.room = Math.min(o.room, dist(i, o.x, o.z, q));
  }

  /** whether the line from the car to a camera at (x, y, z) passes over every wall in its way */
  private sees(f: THREE.Vector3, x: number, y: number, z: number) {
    const W = this.walls, rx = x - f.x, rz = z - f.z;
    for (const i of this.near(f.x, f.z, x, z)) {
      const ax = W[i * 6], az = W[i * 6 + 1], ex = W[i * 6 + 2] - ax, ez = W[i * 6 + 3] - az;
      const den = rx * ez - rz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const fx = ax - f.x, fz = az - f.z;
      const t = (fx * ez - fz * ex) / den, u = (fx * rz - fz * rx) / den;
      if (t <= 0.02 || t >= 1 || u < 0 || u > 1) continue;
      const yt = f.y + (y - f.y) * t;
      if (yt < W[i * 6 + 4] + 0.5 && yt > W[i * 6 + 5] - 0.3) return false;
    }
    return true;
  }
}
