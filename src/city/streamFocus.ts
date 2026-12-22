// Where the city is wanted next. The map's tiles (./mapTiles.ts) are built, and the house cells sent to the graphics
// card (src/render/cityStream.ts), in the order a place will be reached: not by its distance from where the car
// stands, but along the way the car is going. A focus is a place the city is drawn round (the car; the camera where
// it looks elsewhere; later, another player or a stretch of traffic): its way is where it will be in the next
// seconds, along its route where it has one, else straight on at its speed.
//
// A place's distance from a focus is taken as a driver would feel it: half the way along to the nearest point of the
// way, plus the distance off the way to the place. A place 500 m ahead on the route counts as 250 m; one 500 m behind
// counts as 500; one 300 m to the side as 300. With several focuses the nearest counts.

/** a route's samples, as the simulation keeps them (src/sim/route.ts) */
export interface WayRoute { x: ArrayLike<number>; y: ArrayLike<number>; s: ArrayLike<number>; length: number }

export interface Focus {
  /** where it stands (m) */
  x: number; z: number;
  /** its velocity (m/s) */
  vx: number; vz: number;
  /** its route, and how far along it it is (m), where it follows one */
  route?: WayRoute | null; progress?: number;
}

/** how far ahead a way runs: this many seconds at the focus's speed, within these bounds (m) */
const AHEAD_S = 30, AHEAD_MIN = 250, AHEAD_MAX = 1500;
/** a way's points this far apart (m) */
const STEP = 100;

/** the points of a focus's way, (x, z, along) each, from where it stands */
export function wayOf(f: Focus): Float64Array {
  const speed = Math.hypot(f.vx, f.vz);
  const reach = Math.min(AHEAD_MAX, Math.max(AHEAD_MIN, speed * AHEAD_S));
  const pts: number[] = [f.x, f.z, 0];
  const R = f.route;
  if (R && R.length > 0 && f.progress !== undefined) {
    // (along the route: its samples are dense, so the sample at or after each step is taken)
    let k = 0;
    const s0 = f.progress;
    for (let d = STEP; d <= reach && s0 + d <= R.length; d += STEP) {
      while (k < R.s.length - 1 && R.s[k] < s0 + d) k++;
      pts.push(R.x[k], R.y[k], d);
    }
  } else if (speed > 1) {
    const hx = f.vx / speed, hz = f.vz / speed;
    for (let d = STEP; d <= reach; d += STEP) pts.push(f.x + hx * d, f.z + hz * d, d);
  }
  return Float64Array.from(pts);
}

/** how soon a box (x0, z0, x1, z1, m) is wanted by the nearest of `ways` (m, as reckoned above); 0 inside it */
export function soonness(x0: number, z0: number, x1: number, z1: number, ways: readonly Float64Array[]) {
  let best = Infinity;
  for (const w of ways) for (let k = 0; k < w.length; k += 3) {
    const dx = Math.max(x0 - w[k], 0, w[k] - x1), dz = Math.max(z0 - w[k + 1], 0, w[k + 1] - z1);
    const d = 0.5 * w[k + 2] + Math.hypot(dx, dz);
    if (d < best) best = d;
  }
  return best;
}

/** how far a box is from the nearest focus itself (m), the way left aside: what is let go is judged by this */
export function nearness(x0: number, z0: number, x1: number, z1: number, ways: readonly Float64Array[]) {
  let best = Infinity;
  for (const w of ways) {
    const dx = Math.max(x0 - w[0], 0, w[0] - x1), dz = Math.max(z0 - w[1], 0, w[1] - z1);
    best = Math.min(best, Math.hypot(dx, dz));
  }
  return best;
}
