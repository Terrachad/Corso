// Each route node against the sample it is mapped to (Route.nodeSample, from Route.mapNodes), over the trip sample
// (review/simworld/trips.json): how far the sample lies from the node, how many nodes and trips are mapped more than
// 12 m off, and what moves with them (a junction, a light's stop line, a change of speed limit).
//   <session env> TAG=before node node_modules/tsx/dist/cli.mjs tools/audit/simworld-nodes.ts   (writes review/simworld/nodes-<TAG>.json)
import { StopKind } from '../../src/sim/signals';
import { st, signals, loadTrips, cluster, save, pct, fmt, type Item } from './simworld-lib';

const TAG = process.env.TAG ?? 'now';
const sig = signals();
const { recs, routes } = loadTrips();
const d: number[] = [];
let late = 0, early = 0, nodes = 0, off12 = 0, off6 = 0, trips = 0, junctions = 0, lit = 0, limit = 0, stopsFar = 0, stops = 0;
const items: Item[] = [];
const p = { x: 0, y: 0 };
routes.forEach((r, i) => {
  if (recs[i].kind !== 'tight' && recs[i].kind !== 'plain') return;
  let any = false;
  for (let k = 1; k < r.nodes.length; k++) {
    const n = r.nodes[k], q = r.nodeSample[k], e = Math.hypot(r.x[q] - st.x[n], r.y[q] - st.y[n]);
    nodes++; d.push(e);
    // along the line from the last node's sample, against the piece's length: further on is a node mapped late (onto a
    // later pass of the route near it), much shorter one mapped early
    const along = r.s[q] - r.s[r.nodeSample[k - 1]], len = Math.hypot(st.x[n] - st.x[r.nodes[k - 1]], st.y[n] - st.y[r.nodes[k - 1]]);
    if (k < r.nodes.length - 1 && along > len * 1.3 + 25) late++;
    if (k < r.nodes.length - 1 && along < len - 30) early++;
    if (e > 6) off6++;
    if (e <= 12) continue;
    off12++; any = true;
    if (sig.degree[n] >= 3) junctions++;
    if (sig.junctionCtrl.has(n)) lit++;
    const ra = st.roadBetween(r.nodes[k - 1], n), rb = k + 1 < r.nodes.length ? st.roadBetween(n, r.nodes[k + 1]) : ra;
    if (ra >= 0 && rb >= 0 && st.roadLimit[ra] !== st.roadLimit[rb]) limit++;
    items.push({ x: st.x[n], y: st.y[n], note: `${fmt(e)} m` });
  }
  if (any) trips++;
  // the stop lines: the route's line against the mouth the marks are painted at, along the approach
  for (const s of sig.stopsFor(r)) {
    if (s.kind !== StopKind.Signal) continue;
    stops++;
    const k = r.nodes.indexOf(s.node), mo = sig.mouthOf(r.nodes[k - 1], s.node);
    r.at(s.s, p);
    if (Math.abs((mo.x - p.x) * mo.dx + (mo.y - p.y) * mo.dy) > 12) stopsFar++;
  }
});
d.sort((a, b) => a - b);
const q = (f: number) => fmt(d[Math.min(d.length - 1, Math.floor(d.length * f))], 2);
const out = { tag: TAG, when: new Date().toISOString(), nodes, median: q(0.5), p99: q(0.99), p999: q(0.999), max: fmt(d[d.length - 1]), over6m: off6, over12m: off12, mappedLate: late, mappedEarly30m: early, tripsWithOne: trips, tripsShare: pct(trips, 3000), atJunctions: junctions, atLights: lit, atLimitChanges: limit, lightStops: stops, lightStopsOver12mFromTheirMouth: stopsFar, spots: cluster(items, 20).slice(0, 12) };
save(`nodes-${TAG}.json`, out);
console.log(JSON.stringify({ ...out, spots: out.spots.map((c) => `${c.at.join(',')} ${c.street} (${c.n}: ${c.notes[0]})`) }, null, 1));
