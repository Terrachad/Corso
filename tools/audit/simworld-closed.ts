// The streets a map closes to cars (flag 128) that another map left open: whether trips or traffic still take them.
//  - the trip draws (randomTrip, as training draws them) and traffic's frozen route pool (makePool) that pass one;
//  - the nodes on them a traffic car may be sent to (Streets.nearest with through nodes: continueTrip, replanFrom),
//    which are not trip ends (Streets.openNode);
//  - traffic run round each closed street (its middle as the focus, as round the network's car): the routes its cars
//    take, at every second, that pass one, and the seconds a car spends on one.
//   BASE_FILE=<map before> CITY_FILE=<map after> node node_modules/tsx/dist/cli.mjs tools/audit/simworld-closed.ts
//   (DRAWS=2000 trip draws, CARS=40, SECS=300 of traffic per street; writes review/simworld/closed-<TAG>.json)
import { readFileSync } from 'node:fs';
import { city, BOUNDS, trip, DT } from '../train-world';
import { Traffic, makePool } from '../../src/sim/traffic';
import { Obstacles } from '../../src/sim/obstacles';
import { Rng } from '../../src/sim/rng';
import type { Route } from '../../src/sim/route';
import { st, save, roadName } from './simworld-lib';

const TAG = process.env.TAG ?? 'now', DRAWS = Number(process.env.DRAWS ?? 2000), CARS = Number(process.env.CARS ?? 40), SECS = Number(process.env.SECS ?? 300);
const base = JSON.parse(readFileSync(process.env.BASE_FILE ?? 'public/data/milano.json', 'utf8')).graph.roads as number[];
// (the road list: class, width, flags, name, count, nodes; access 2 is flag 128)
const flagsOf = (R: number[]) => { const out: number[] = []; for (let i = 0; i < R.length; i += 5 + R[i + 4]) out.push(R[i + 2]); return out; };
const was = flagsOf(base), now = flagsOf(city.graph.roads);
if (was.length !== now.length) throw new Error(`the two maps have ${was.length} and ${now.length} roads`);
const closed = new Set<number>();
now.forEach((f, r) => { if (f & 128 && !(was[r] & 128)) closed.add(r); });
const nodesOf = new Map<number, number[]>();
for (let i = 0, r = 0; i < city.graph.roads.length; i += 5 + city.graph.roads[i + 4], r++) if (closed.has(r)) nodesOf.set(r, city.graph.roads.slice(i + 5, i + 5 + city.graph.roads[i + 4]));
const through = (route: Route) => { for (let k = 0; k + 1 < route.nodes.length; k++) if (closed.has(st.roadBetween(route.nodes[k], route.nodes[k + 1]))) return st.roadBetween(route.nodes[k], route.nodes[k + 1]); return -1; };

// trip draws and the pool
const rng = new Rng(4242);
let drawsThrough = 0;
const drawHits: string[] = [];
for (let k = 0; k < DRAWS; k++) { const t = trip(rng, 250, 1400); const r = through(t); if (r >= 0) { drawsThrough++; drawHits.push(roadName(r)); } }
const pool = makePool(st, city.names, 99, 2400, BOUNDS);
const poolThrough = pool.all.filter((r) => through(r) >= 0).length;

// goals: nodes on a closed street that a car may be sent to, and that are not trip ends
const goals: string[] = [];
for (const [r, ids] of nodesOf) for (const v of ids) if (st.nearest(st.x[v], st.y[v], 0.05, true) === v && !st.openNode[v]) goals.push(`${roadName(r)} node ${v}`);

// traffic round each closed street
const runs: { street: string; at: string; routes: number; routesThrough: number; carSecondsOn: number }[] = [];
for (const [r, ids] of nodesOf) {
  const m = ids[ids.length >> 1], fx = st.x[m], fy = st.y[m];
  const obstacles = new Obstacles();
  const traffic = new Traffic(st, city.names, new Rng(1000 + r), CARS, pool);
  traffic.bounds = BOUNDS;
  traffic.scatter(fx, fy, obstacles);
  const seen = new Set<Route>(), hit = new Set<Route>();
  let on = 0;
  for (let t = 0, tick = 0; t < SECS; t += DT, tick++) {
    obstacles.clear();
    for (const c of traffic.cars) if (c.active) obstacles.add(c);
    traffic.update(DT, fx, fy, obstacles);
    if (tick % 30) continue;
    for (const c of traffic.cars) {
      if (!c.active) continue;
      seen.add(c.route);
      if (!hit.has(c.route) && through(c.route) >= 0) hit.add(c.route);
      const k = c.route.nodeAhead(c.progress, 0);
      if (k > 0 && closed.has(st.roadBetween(c.route.nodes[k - 1], c.route.nodes[k]))) on++;
    }
  }
  runs.push({ street: roadName(r), at: `${Math.round(fx)},${Math.round(fy)}`, routes: seen.size, routesThrough: hit.size, carSecondsOn: on });
}

const out = {
  tag: TAG, closed: [...closed].map((r) => `${roadName(r)} (road ${r})`),
  tripDraws: { draws: DRAWS, through: drawsThrough, hits: drawHits },
  pool: { routes: pool.all.length, through: poolThrough },
  goalsOnClosed: goals,
  traffic: runs,
};
console.log(JSON.stringify(out, null, 1));
save(`closed-${TAG}.json`, out);
