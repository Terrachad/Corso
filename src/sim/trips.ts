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
    const r = new Route(st, nodes, names);
    // no hairpins tighter than a car can follow (acute junction turns, U-turns through short stubs)
    // (and a start where the car stands on the road: Agent.start puts it 4 m along, and from a gateway into a
    // courtyard, cut at the facade, that was in the wall: a crash before it moved)
    // (and none where a car on the line would have part of its body off the road: Route.offRoadAt)
    if (r.length >= o.min && r.length <= o.max && r.minRadius >= (o.minRadius ?? 3.5) && !r.offRoadAt.length && r.fitsAt(Math.min(4, r.length * 0.1))) return r;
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
