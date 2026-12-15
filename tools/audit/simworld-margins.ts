// The room a lane line leaves the car's body to the kerb, over the trip sample (review/simworld/trips.json, the
// routes rebuilt with the code as it is): every 0.25 m of each line, the most the body (Route.bodyAt's pose, the crash
// test's corners) can grow each side and still stand on the road, binned; where it is under 0.3 m, whether a place
// with 0.3 m lay within 1 m sideways (the street had the width); the lines that now fail their own check
// (Route.offRoadAt) or bend tighter than a trip takes; and how long the routes take to build.
//   <session env> TAG=before node node_modules/tsx/dist/cli.mjs tools/audit/simworld-margins.ts   (writes review/simworld/margins-<TAG>.json)
import { Route } from '../../src/sim/route';
import { surface } from '../train-world';
import { st, names, loadTrips, cluster, save, pct, fmt, type Item } from './simworld-lib';

const TAG = process.env.TAG ?? 'now';
const { recs } = loadTrips();
const gen = recs.filter((r) => r.kind === 'tight' || r.kind === 'plain');
const t0 = performance.now();
const routes = gen.map((r) => new Route(st, r.nodes, names));
const buildMs = performance.now() - t0;

const BODY: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0]];
const p = { x: 0, y: 0 }, q = { x: 0, y: 0 };
let hx = 0, hy = 0, on = 3;
/** does the body, `by` m larger each side and at each end, stand on the road at (x, y) facing (hx, hy)? */
const fits = (x: number, y: number, by: number) => {
  const HL = 4.3 / 2 - 0.15 + by, HW = 1.85 / 2 - 0.1 + by;
  for (const [a, w] of BODY) if (!surface.isRoadOn(x + hx * HL * a - hy * HW * w, y + hy * HL * a + hx * HW * w, on)) return false;
  return true;
};
const bins: Record<string, number> = { 'off the road': 0, 'under 0.1 m': 0, '0.1-0.2 m': 0, '0.2-0.3 m': 0, '0.3 m or more': 0 };
let positions = 0, roomNearby = 0, tripsOff = 0, tripsUnder01 = 0, tripsUnder03 = 0, offRoadAt = 0, tight = 0;
/** samples whose bend (circle through the samples two apart, as Route.minRadius has it) is under 8 m and under 15 m,
 *  and the bend sharpness summed along the lines (|turn| a metre): a margin shift that left kinks shows here */
let under8 = 0, under15 = 0, turnSum = 0, samples = 0;
const offItems: Item[] = [], under01: Item[] = [], fixable: Item[] = [];
routes.forEach((r) => {
  let off = false, u01 = false, u03 = false;
  if (r.offRoadAt.length) offRoadAt++;
  if (r.minRadius < 3.5) tight++;
  for (let q2 = 2; q2 + 2 < r.size; q2++) {
    const ax = r.x[q2 - 2], ay = r.y[q2 - 2], bx = r.x[q2], by = r.y[q2], cx = r.x[q2 + 2], cy = r.y[q2 + 2];
    const area2 = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    samples++;
    if (area2 < 1e-6) continue;
    const R = (Math.hypot(bx - ax, by - ay) * Math.hypot(cx - bx, cy - by) * Math.hypot(ax - cx, ay - cy)) / (2 * area2);
    if (R < 8) under8++;
    if (R < 15) under15++;
    turnSum += 1 / R;
  }
  for (let s = 0; s <= r.length; s += 0.25) {
    r.at(s, p);
    if (s + 0.5 <= r.length) r.at(s + 0.5, q); else { r.at(s - 0.5, q); q.x = 2 * p.x - q.x; q.y = 2 * p.y - q.y; }
    const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    hx = (q.x - p.x) / l; hy = (q.y - p.y) / l; on = r.on[r.sampleAt(s)];
    positions++;
    if (fits(p.x, p.y, 0.3)) { bins['0.3 m or more']++; continue; }
    u03 = true;
    let k: string;
    if (fits(p.x, p.y, 0.2)) k = '0.2-0.3 m'; else if (fits(p.x, p.y, 0.1)) k = '0.1-0.2 m'; else if (fits(p.x, p.y, 0)) k = 'under 0.1 m'; else k = 'off the road';
    bins[k]++;
    if (k === 'off the road') { off = true; offItems.push({ x: p.x, y: p.y }); }
    if (k === 'under 0.1 m' || k === 'off the road') { u01 = true; if (positions % 4 === 0) under01.push({ x: p.x, y: p.y }); }
    // the street's width: a place with 0.3 m within 1 m to either side
    for (let d = 0.1; d <= 1 + 1e-9; d += 0.1) {
      if (fits(p.x - hy * d, p.y + hx * d, 0.3) || fits(p.x + hy * d, p.y - hx * d, 0.3)) { roomNearby++; if (positions % 4 === 0) fixable.push({ x: p.x, y: p.y }); break; }
    }
  }
  if (off) tripsOff++; if (u01) tripsUnder01++; if (u03) tripsUnder03++;
});
const under = positions - bins['0.3 m or more'];
const out = {
  tag: TAG, when: new Date().toISOString(), trips: routes.length, buildMsPerRoute: fmt(buildMs / routes.length, 2),
  positions, metres: Math.round(positions / 4), bins, binShare: Object.fromEntries(Object.entries(bins).map(([k, v]) => [k, pct(v, positions)])),
  under30cm: { positions: under, withRoomWithin1m: roomNearby, share: pct(roomNearby, under) },
  tripsWith: { bodyOffTheRoadSomewhere: tripsOff, under10cmSomewhere: tripsUnder01, under30cmSomewhere: tripsUnder03 },
  linesFailingTheirOwnCheck: offRoadAt, linesBendingUnder3_5m: tight,
  bends: { samples, under8m: under8, under15m: under15, meanCurvature: (turnSum / samples).toExponential(4) },
  spots: { off: cluster(offItems, 15).slice(0, 12), under10cm: cluster(under01, 15).slice(0, 12), fixable: cluster(fixable, 15).slice(0, 12) },
};
save(`margins-${TAG}.json`, out);
const brief = (l: any[]) => l.slice(0, 8).map((c) => `${c.at.join(',')} ${c.street} (${c.n})`).join(' | ');
console.log(JSON.stringify({ ...out, spots: undefined }, null, 1));
console.log(`  off the road between samples: ${brief(out.spots.off)}`);
console.log(`  under 0.1 m: ${brief(out.spots.under10cm)}`);
console.log(`  under 0.3 m with room within 1 m: ${brief(out.spots.fixable)}`);
