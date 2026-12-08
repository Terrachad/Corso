// Plan measurement M4 (routes only, no driving): what share of the map the training trips cover, next to the app's
// landmark-to-landmark plans and the whole drivable graph. By street class, tram streets, tunnels, the four viali whose
// drivable surface runs under the house fronts, and an 8 x 8 grid over the map.
//   npx tsx research/driving/plan/coverage.ts            (N=1500 training trips, seed 777)
import { Rng } from '../../../src/sim/rng';
import { Route } from '../../../src/sim/route';
import { city, streets, trip, BOUNDS } from '../../../tools/train-world';

const N = Number(process.env.N ?? 1500);
const CLS = ['trunk', 'primary', 'secondary', 'tertiary', 'residential', 'living', 'service'];
const VIALI = /Monte Nero|Premuda|Gian Galeazzo|Piave/i;
const names: string[] = city.names;
const st = streets as any;
const edgeOf = (a: number, b: number) => { for (let e = st.off[a]; e < st.off[a + 1]; e++) if (st.adj[e] === b) return e; return -1; };
const len = (a: number, b: number) => Math.hypot(st.x[b] - st.x[a], st.y[b] - st.y[a]);
const G = 8, [x0, y0, x1, y1] = BOUNDS;
const cell = (x: number, y: number) => Math.min(G - 1, Math.max(0, Math.floor(((x - x0) / (x1 - x0)) * G))) + G * Math.min(G - 1, Math.max(0, Math.floor(((y - y0) / (y1 - y0)) * G)));

type Tally = { m: number; cls: number[]; tram: number; tunnel: number; viali: number; cells: number[]; edges: Set<number>; tight: number; n: number };
const tally = (): Tally => ({ m: 0, cls: new Array(7).fill(0), tram: 0, tunnel: 0, viali: 0, cells: new Array(G * G).fill(0), edges: new Set(), tight: 0, n: 0 });
const addRoute = (t: Tally, nodes: number[], minRadius: number) => {
  t.n++; if (minRadius < 6) t.tight++;
  for (let i = 0; i + 1 < nodes.length; i++) {
    const a = nodes[i], b = nodes[i + 1], e = edgeOf(a, b), r = st.roadBetween(a, b), l = len(a, b);
    if (r < 0) continue;
    t.m += l; t.cls[st.roadClass[r]] += l;
    if (e >= 0 && st.tramEdge[e]) t.tram += l;
    if (st.roadTunnel[r]) t.tunnel += l;
    if (VIALI.test(names[st.roadName[r]] ?? '')) t.viali += l;
    t.cells[cell((st.x[a] + st.x[b]) / 2, (st.y[a] + st.y[b]) / 2)] += l;
    if (e >= 0) t.edges.add(e);
  }
};

// the whole drivable graph (every directed edge once)
const all = tally();
for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) {
  const b = st.adj[e], r = st.edgeRoad[e], l = len(a, b);
  all.m += l; all.cls[st.roadClass[r]] += l; if (st.tramEdge[e]) all.tram += l; if (st.roadTunnel[r]) all.tunnel += l;
  if (VIALI.test(names[st.roadName[r]] ?? '')) all.viali += l;
  all.cells[cell((st.x[a] + st.x[b]) / 2, (st.y[a] + st.y[b]) / 2)] += l; all.edges.add(e);
}
// training trips as train-par draws them (500-1400 m, half with a bend under 6 m)
const tr = tally(), rng = new Rng(777);
for (let k = 0; k < N; k++) { const r = trip(rng, 500, 1400, k % 2 === 0); addRoute(tr, r.nodes, r.minRadius); }
// the app's plans: every landmark to every other one (plain A*, without World.plan's detours round too-tight bends)
const app = tally();
const lm = city.landmarks.map(([l, x, y]: [string, number, number]) => ({ l, x: x / 10, y: y / 10 }));
for (const p of lm) for (const q of lm) {
  if (p === q) continue;
  const a = st.nearest(p.x, p.y), b = st.nearest(q.x, q.y, 300, true);
  const nodes = a >= 0 && b >= 0 ? st.route(a, b) : null;
  if (nodes && nodes.length > 2) addRoute(app, nodes, new Route(streets, nodes, names).minRadius);
}
const pct = (x: number, y: number) => (y > 0 ? (100 * x) / y : 0).toFixed(1);
const srcOf = new Int32Array(st.adj.length);
for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) srcOf[e] = a;
const lengthCovered = (t: Tally) => { let m = 0; for (const e of t.edges) m += len(srcOf[e], st.adj[e]); return m; };
for (const [name, t] of [['graph', all], ['training trips', tr], ['landmark plans', app]] as [string, Tally][]) {
  console.log(`== ${name}: ${t.n || ''} routes, ${(t.m / 1000).toFixed(0)} km of route${t !== all ? `, distinct directed edges ${t.edges.size} of ${all.edges.size} (${pct(lengthCovered(t), all.m)}% of the graph's length), tight-bend routes ${pct(t.tight, t.n)}%` : ''}`);
  console.log(`   by class (% of metres): ${CLS.map((c, i) => `${c} ${pct(t.cls[i], t.m)}`).join(', ')}`);
  console.log(`   tram streets (one-way with tracks) ${pct(t.tram, t.m)}%, tunnels ${pct(t.tunnel, t.m)}%, the four viali ${pct(t.viali, t.m)}%`);
}
// grid: share of the graph's length in each cell vs the training trips' share (cells the training under-samples)
const rows: string[] = [];
for (let j = G - 1; j >= 0; j--) {
  const r: string[] = [];
  for (let i = 0; i < G; i++) { const c = i + G * j; const g = all.cells[c] / all.m, t = tr.cells[c] / tr.m; r.push(g < 0.002 ? '   .' : (t / g).toFixed(1).padStart(4)); }
  rows.push(r.join(' '));
}
console.log('training metres share / graph length share, per cell of an 8 x 8 grid (rows from high y to low y; . = almost no streets):\n' + rows.join('\n'));
