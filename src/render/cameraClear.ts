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
//    line runs clearest and keeping to the side it last took, until the line clears past 60% of its distance.
//  - Kept clear: from every wall that reaches within a metre of its height, the camera keeps 3.4 m on plan (a balcony
//    or an awning stands 1.2 to 1.5 m out from its wall), pushed straight out from where it was nearest: in a street
//    under 7 m wide it stands in the middle.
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

  constructor(private walls: Float32Array) {
    const n = walls.length / 5;
    this.seen = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const ax = walls[i * 5], az = walls[i * 5 + 1], bx = walls[i * 5 + 2], bz = walls[i * 5 + 3];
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
        const ax = W[i * 5], az = W[i * 5 + 1], ex = W[i * 5 + 2] - ax, ez = W[i * 5 + 3] - az;
        const den = rx * ez - rz * ex;
        if (Math.abs(den) < 1e-9) continue;
        const fx = ax - focus.x, fz = az - focus.z;
        const t = (fx * ez - fz * ex) / den, u = (fx * rz - fz * rx) / den;
        if (t <= 0 || t >= tmin || u < 0 || u > 1) continue;
        // (a wall that stands below the line, and reaches within a metre of the camera's own height: a lower one is
        // looked over)
        if (focus.y + rise * t < W[i * 5 + 4] + 0.5 && W[i * 5 + 4] > cam.y - 1) tmin = t;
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
      let best = want + 4, turn = 0, run = 0;
      for (const a of SWING) {
        const r = runAt(a);
        const score = r - Math.abs(a) * 6 + (Math.sign(a) === this.side ? 3 : 0);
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
    let px = 0, pz = 0;
    for (const i of this.near(out.x - CLEAR, out.z - CLEAR, out.x + CLEAR, out.z + CLEAR)) {
      if (W[i * 5 + 4] < out.y - 1) continue;
      const ax = W[i * 5], az = W[i * 5 + 1], ex = W[i * 5 + 2] - ax, ez = W[i * 5 + 3] - az, l2 = ex * ex + ez * ez;
      const s = l2 > 0 ? Math.min(1, Math.max(0, ((out.x - ax) * ex + (out.z - az) * ez) / l2)) : 0;
      const qx = out.x - ax - ex * s, qz = out.z - az - ez * s, d = Math.hypot(qx, qz);
      if (d >= CLEAR || d < 1e-4) continue;
      px += (qx / d) * (CLEAR - d); pz += (qz / d) * (CLEAR - d);
    }
    const p = Math.hypot(px, pz);
    if (p > CLEAR) { px *= CLEAR / p; pz *= CLEAR / p; }
    out.x += px; out.z += pz;
    this.stats.push = Math.min(p, CLEAR);
    return want < len || this.swung || p > 0;
  }
}
