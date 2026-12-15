// Every lane a car may follow, as the map checker sweeps it (tools/world/check-map.ts: each allowed turn a -> v -> b
// at every node, with one more node of the most straight-on street before and after, from the middle of a -> v to the
// middle of v -> b), walked every quarter metre with the crash test (Route.bodyAt): the lanes whose body leaves the
// road, by label, so two runs (say LANE_FIT=0 and the default) compare lane by lane. Lanes no trip drives (a bend under
// 3.5 m, a turn into a dead end) are listed apart, as the checker counts them.
//   TAG=now node node_modules/tsx/dist/cli.mjs tools/audit/simworld-lanesweep.ts   (writes review/simworld/lanesweep-<TAG>.json)
import { Route } from '../../src/sim/route';
import { st, names, save, placeName } from './simworld-lib';

const TAG = process.env.TAG ?? 'now';
const N = st.count;
const ins: number[][] = Array.from({ length: N }, () => []);
for (let a = 0; a < N; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) ins[st.adj[e]].push(a);
const outs = (v: number) => { const o: number[] = []; for (let e = st.off[v]; e < st.off[v + 1]; e++) o.push(st.adj[e]); return o; };
const cos = (a: number, b: number, c: number) => { const ux = st.x[b] - st.x[a], uy = st.y[b] - st.y[a], vx = st.x[c] - st.x[b], vy = st.y[c] - st.y[b]; return (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1); };
const before = (a: number, v: number) => { let best = -1, bc = -2; const r = st.roadBetween(a, v); for (const p of ins[a]) { if (p === v || !st.turnAllowed(st.roadBetween(p, a), a, r)) continue; const c = cos(p, a, v); if (c > bc) { bc = c; best = p; } } return best; };
const after = (v: number, b: number) => { let best = -1, bc = -2; const r = st.roadBetween(v, b); for (const n of outs(b)) { if (n === v || !st.turnAllowed(r, b, st.roadBetween(b, n))) continue; const c = cos(v, b, n); if (c > bc) { bc = c; best = n; } } return best; };
const onward = (v: number, b: number) => { const r = st.roadBetween(v, b); for (const n of outs(b)) if (n !== v && st.turnAllowed(r, b, st.roadBetween(b, n))) return true; return false; };
const B = [Math.min(...Array.from(st.x)), Math.min(...Array.from(st.y)), Math.max(...Array.from(st.x)), Math.max(...Array.from(st.y))];
const off: { label: string; x: number; y: number; steps: number; untaken: boolean; minR: number; where: string }[] = [];
const p = { x: 0, y: 0 };
let lanes = 0;
const t0 = performance.now();
for (let v = 0; v < N; v++) for (const a of ins[v]) for (const b of outs(v)) {
  if (b === a || !st.turnAllowed(st.roadBetween(a, v), v, st.roadBetween(v, b))) continue;
  const pre = before(a, v), post = after(v, b);
  const nodes = [...(pre >= 0 ? [pre] : []), a, v, b, ...(post >= 0 ? [post] : [])];
  const r = new Route(st, nodes, names);
  lanes++;
  const ka = pre >= 0 ? 1 : 0, sa = r.s[r.nodeSample[ka]], sv = r.s[r.nodeSample[ka + 1]], sb = r.s[r.nodeSample[ka + 2]];
  let first = -1, steps = 0;
  for (let s = (sa + sv) / 2; s <= (sv + sb) / 2 + 1e-6; s += 0.25) if (!r.bodyAt(s)) { steps++; if (first < 0) first = s; }
  if (!steps) continue;
  r.at(first, p);
  // (the map's edge: trips stay 25 m inside it, as the checker counts apart)
  if (p.x < B[0] + 25 || p.x > B[2] - 25 || p.y < B[1] + 25 || p.y > B[3] - 25) continue;
  off.push({ label: `${a}>${v}>${b}`, x: Math.round(p.x), y: Math.round(p.y), steps, untaken: r.minRadius < 3.5 || !onward(v, b), minR: Math.round(r.minRadius * 100) / 100, where: placeName(p.x, p.y) });
}
const taken = off.filter((o) => !o.untaken), untaken = off.filter((o) => o.untaken);
save(`lanesweep-${TAG}.json`, { tag: TAG, when: new Date().toISOString(), lanes, off: taken.length, offUntaken: untaken.length, list: off });
console.log(`${lanes} lanes in ${((performance.now() - t0) / 1000).toFixed(0)} s: body off the road on ${taken.length} (and ${untaken.length} no trip drives)`);
for (const o of taken) console.log(`  ${o.label} ${o.x},${o.y} ${o.where}: ${o.steps} steps, min radius ${o.minR}`);
