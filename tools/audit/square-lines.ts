// @ts-nocheck — The stop lines the road marks paint at the lights the tram squares add (src/sim/signals.ts,
// lightTramSquares): runs the city worker under node, as tools/world/check-pavement.ts does, takes the stop lines it
// paints (src/city/roadMarks.ts lays them from the simulation's own Signals, its trams told to obey them), and for every
// controller the squares add or join, counts its approaches, the outer ones (no inner link of the junction, as the marks
// judge them) and those of them with a painted line within 8 m of the mouth; and the same over every light in the map.
//   npx tsx tools/audit/square-lines.ts
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { Signals } from '../../src/sim/signals';
import { simSignals, simSurface } from '../../src/city/roadMarks';
import { tramLines as tramLinesOf } from '../../src/sim/appSetup';
const f = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const g = globalThis as any;
let marks = null;
g.self = { postMessage(m: any) { if (m.type === 'error') { console.error(m); process.exit(1); } if (m.type !== 'done' && !m.build) return; const b = m.build ?? m; if (b.roadMarks) marks = b.roadMarks; } };
g.fetch = async () => ({ ok: true, json: async () => f });
await import('../../src/city/build.worker' as string);
await g.self.onmessage({ data: { url: 'milano.json', next: true, world: [] } });
for (let i = 0; i < 600 && !marks; i++) await new Promise((r) => setTimeout(r, 500));
if (!marks) { console.log('no road marks'); process.exit(1); }
const P = marks.paint.position, A = marks.paint.a;
const stops = [];
for (let v = 0; v < P.length / 3; v += 4) if (Math.round(A[v * 4]) === 2) stops.push([(P[v * 3] + P[(v + 2) * 3]) / 2, (P[v * 3 + 2] + P[(v + 2) * 3 + 2]) / 2]);
console.log('stop lines painted', stops.length, 'stats', marks.stats.stopLines);
const plain = new Signals(new Streets(f.graph), f.furniture, simSurface(f));
const { sig } = simSignals(f, tramLinesOf(f.trams));
const n0 = plain.ctrlX.length;
const nodesOf = new Map();
for (const [v, c] of sig.junctionCtrl) { if (!nodesOf.has(c)) nodesOf.set(c, []); nodesOf.get(c).push(v); }
const st = sig.st;
const nb = Array.from({ length: st.count }, () => []);
for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) { const b = st.adj[e]; if (!nb[a].includes(b)) nb[a].push(b); if (!nb[b].includes(a)) nb[b].push(a); }
const innerLink = (mo) => {
  let prev = mo.j, cur = mo.m, run = Math.hypot(st.x[mo.m] - st.x[mo.j], st.y[mo.m] - st.y[mo.j]);
  while (run < 60 && nb[cur].length === 2) { const nxt = nb[cur][0] === prev ? nb[cur][1] : nb[cur][0]; run += Math.hypot(st.x[nxt] - st.x[cur], st.y[nxt] - st.y[cur]); prev = cur; cur = nxt; }
  if (mo.ctrl !== undefined && sig.junctionCtrl.get(cur) === mo.ctrl) return true;
  return run < 8 || (nb[cur].length >= 3 && run < 25);
};
let allOuter = 0, allLined = 0;
for (const [c, vs] of nodesOf) {
  const AO = sig.approaches.filter((a) => sig.junctionCtrl.get(a.j) === c && !innerLink(a));
  allOuter += AO.length; allLined += AO.filter((a) => stops.some(([x, y]) => Math.hypot(a.x - x, a.y - y) < 8)).length;
}
console.log('all lights: outer approaches', allOuter, 'with a line', allLined);
for (const [c, vs] of nodesOf) {
  const joined = vs.filter((v) => !plain.junctionCtrl.has(v));
  if (c < n0 && !joined.length) continue;
  const cx = sig.ctrlX[c], cy = sig.ctrlY[c];
  const near = stops.filter(([x, y]) => vs.some((v) => Math.hypot(st.x[v] - x, st.y[v] - y) < 25)).length;
  const A_ = sig.approaches.filter((a) => sig.junctionCtrl.get(a.j) === c);
  const apps = A_.length, outer = A_.filter((a) => !innerLink(a));
  const lined = outer.filter((a) => stops.some(([x, y]) => Math.hypot(a.x - x, a.y - y) < 8)).length;
  console.log(JSON.stringify({ ctrl: c, new: c >= n0, at: [Math.round(cx), Math.round(cy)], nodes: vs.length, joined: joined.length, approaches: apps, outer: outer.length, outerLined: lined, stopLinesNear: near, unlined: outer.filter((a) => !stops.some(([x, y]) => Math.hypot(a.x - x, a.y - y) < 8)).map((a) => [Math.round(a.x), Math.round(a.y), a.m, a.j]) }));
}
process.exit(0);
