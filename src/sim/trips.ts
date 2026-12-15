// Picking trips: random origin/destination pairs on the street graph within a length band.
import type { Rng } from './rng';
import type { Streets } from './streets';
import { Route } from './route';

/** minX, minY, maxX, maxY in metres */
export type Bounds = [number, number, number, number];
export interface TripOptions {
  min: number; max: number; centerX?: number; centerY?: number; radius?: number; bounds?: Bounds; minRadius?: number;
  /** route searches still allowed (each search takes one; none left: no trip) and the ceiling of each (Streets.route) */
  searches?: { left: number }; maxExpand?: number;
  /** traffic's trips: a car is put down anywhere along one (Traffic.spawn has its own rules), so its start may lie
   *  anywhere (see clearStart) */
  anyStart?: boolean;
}

const TENV = (globalThis as any).process?.env ?? {};
/** A/B switch: TRIP_CLEAR=0: a trip starts at its origin whatever stands there, as before 2026-12-15 (see clearStart) */
const TRIP_CLEAR = TENV.TRIP_CLEAR !== '0';

/** per Streets: its junction nodes in 20 m cells (see inBox) */
const boxGrids = new WeakMap<Streets, Map<number, number[]>>();
/** (x, y) lies in a junction's box (Streets.boxReach of a node where three or more streets meet) */
function inBox(st: Streets, x: number, y: number) {
  let g = boxGrids.get(st);
  if (!g) {
    g = new Map();
    for (let v = 0; v < st.count; v++) {
      const r = st.boxReach(v);
      if (!r) continue;
      for (let gx = Math.floor((st.x[v] - r) / 20); gx <= Math.floor((st.x[v] + r) / 20); gx++) for (let gy = Math.floor((st.y[v] - r) / 20); gy <= Math.floor((st.y[v] + r) / 20); gy++) {
        const k = gx * 100003 + gy;
        let l = g.get(k); if (!l) g.set(k, (l = [])); l.push(v);
      }
    }
    boxGrids.set(st, g);
  }
  for (const v of g.get(Math.floor(x / 20) * 100003 + Math.floor(y / 20)) ?? []) if (Math.hypot(st.x[v] - x, st.y[v] - y) < st.boxReach(v)) return true;
  return false;
}

/** A car put down on route r at s (Agent.start: its centre there, 4.3 m long) stands clear of every junction's box and
 *  every tram track (none in a tram's way). */
function startClear(st: Streets, r: Route, s: number) {
  const p = { x: 0, y: 0 };
  for (const d of [-2.15, -1.1, 0, 1.1, 2.15]) {
    r.at(Math.max(0, s + d), p);
    if (inBox(st, p.x, p.y) || !Number.isNaN(st.trackNear(p.x, p.y, 2.1))) return false;
  }
  return true;
}

/**
 * The trip, or the trip from a later node of it, so that a car put down at its start (Agent.start's 4 m in) stands
 * clear of every junction's box and tram track: a third of the training trips began inside a junction's box (8% in a lit
 * one, past its stop line, where no stop list holds the first node) and a seventh on tram tracks, and traffic and trams
 * queued round the car through its warm-up (tools/audit/simworld-trips.ts). Null when no node within the first 80 m
 * gives such a start with `min` metres of trip left.
 */
function clearStart(st: Streets, r: Route, names: string[], min: number): Route | null {
  const at = (q: Route) => Math.min(4, q.length * 0.1);
  if (!TRIP_CLEAR || startClear(st, r, at(r))) return r;
  for (let k = 1; k + 2 < r.nodes.length; k++) {
    const sk = r.s[r.nodeSample[k]];
    if (sk > 80 || r.length - sk < min) break;
    // (a start the car can be put down at: an open street, and the car's pose there clear along this route's line
    // first, the cheap test, then on the route from there, which is laid anew)
    if (!st.openNode[r.nodes[k]] || !startClear(st, r, sk + 4)) continue;
    const q = new Route(st, r.nodes.slice(k), names);
    if (q.length >= min && startClear(st, q, at(q)) && q.fitsAt(at(q))) return q;
  }
  return null;
}

/** True when every node of the path lies inside the bounds (with a margin). */
export function inside(st: Streets, nodes: number[], b: Bounds, margin = 25) {
  for (const n of nodes) if (st.x[n] < b[0] + margin || st.x[n] > b[2] - margin || st.y[n] < b[1] + margin || st.y[n] > b[3] - margin) return false;
  return true;
}

export function randomTrip(st: Streets, rng: Rng, names: string[], o: TripOptions, tries = 60): Route | null {
  const cx = o.centerX ?? 0, cy = o.centerY ?? 0, rad = o.radius ?? 1700;
  for (let t = 0; t < tries; t++) {
    const a = st.nearest(cx + rng.range(-rad, rad), cy + rng.range(-rad, rad), 80);
    // (trips begin and end on open streets: never on one closed to cars or with limited access, Streets.openNode)
    if (a < 0 || !st.openNode[a]) continue;
    const ang = rng.range(0, Math.PI * 2), dist = rng.range(o.min * 0.7, o.max * 0.8);
    // (the end on a street a car can leave without a U-turn: traffic whose trip ended in a cul-de-sac could never
    // plan on, and stood in the lane there for good, in view)
    const b = st.nearest(st.x[a] + Math.cos(ang) * dist, st.y[a] + Math.sin(ang) * dist, 120, true);
    if (b < 0 || b === a || !st.openNode[b]) continue;
    if (o.searches) { if (o.searches.left <= 0) return null; o.searches.left--; }
    const nodes = st.route(a, b, -1, 1, null, o.maxExpand ?? Infinity);
    if (!nodes || nodes.length < 3) continue;
    if (o.bounds && !inside(st, nodes, o.bounds)) continue; // trips never leave the mapped area
    const r0 = new Route(st, nodes, names);
    // no hairpins tighter than a car can follow (acute junction turns, U-turns through short stubs)
    // (and a start where the car stands on the road: Agent.start puts it 4 m along, and from a gateway into a
    // courtyard, cut at the facade, that was in the wall: a crash before it moved)
    // (and none where a car on the line would have part of its body off the road: Route.offRoadAt)
    if (!(r0.length >= o.min && r0.length <= o.max && r0.minRadius >= (o.minRadius ?? 3.5) && !r0.offRoadAt.length && r0.fitsAt(Math.min(4, r0.length * 0.1)))) continue;
    // (and a start clear of the junctions' boxes and the tram tracks: see clearStart)
    const r = o.anyStart ? r0 : clearStart(st, r0, names, o.min);
    if (r) return r;
  }
  return null;
}

/** Route from the node nearest (x,y) to the node nearest (tx,ty). */
export function tripTo(st: Streets, names: string[], fromNode: number, tx: number, ty: number): Route | null {
  const b = st.nearest(tx, ty, 300);
  if (b < 0 || b === fromNode) return null;
  const nodes = st.route(fromNode, b);
  if (!nodes || nodes.length < 2) return null;
  return new Route(st, nodes, names);
}
