// Checks the rule-aware routing on a map file: random routes never take a banned turn, how many still find a way,
// how often they use limited, closed or one-lane roads, and how long a search takes.
// npx tsx tools/audit/_rules-routing.ts [map.json] [routes]
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { Rng } from '../../src/sim/rng';

const city = JSON.parse(readFileSync(process.argv[2] ?? 'public/data/milano.json', 'utf8'));
const N = Number(process.argv[3] ?? 3000);
const st = new Streets(city.graph);
const rng = new Rng(4242);
const [x0, y0, x1, y1] = city.bounds.map((v: number) => v / 10);
let found = 0, tried = 0, banned = 0, limited = 0, closed = 0, oneLane = 0, metres = 0, slow = 0, uturn = 0;
const t0 = performance.now();
while (tried < N) {
  const a = st.nearest(x0 + rng.range(200, x1 - x0 - 200), y0 + rng.range(200, y1 - y0 - 200), 80);
  const b = st.nearest(x0 + rng.range(200, x1 - x0 - 200), y0 + rng.range(200, y1 - y0 - 200), 120, true);
  if (a < 0 || b < 0 || a === b || !st.openNode[a] || !st.openNode[b]) continue;
  tried++;
  const p = st.route(a, b);
  if (!p) continue;
  found++;
  for (let i = 0; i + 1 < p.length; i++) {
    const r = st.roadBetween(p[i], p[i + 1]), L = Math.hypot(st.x[p[i + 1]] - st.x[p[i]], st.y[p[i + 1]] - st.y[p[i]]);
    metres += L;
    if (st.roadAccess[r] === 1) limited += L;
    if (st.roadAccess[r] === 2) closed += L;
    if (st.roadOneLane[r]) oneLane += L;
    if (st.roadLimit[r] < 13) slow += L;
    if (i + 2 < p.length) {
      if (!st.turnAllowed(r, p[i + 1], st.roadBetween(p[i + 1], p[i + 2]))) banned++;
      if (p[i + 2] === p[i]) uturn++;
    }
  }
}
const ms = performance.now() - t0;
console.log(JSON.stringify({
  map: process.argv[2] ?? 'public/data/milano.json', tried, found, banTurnsTaken: banned, uTurns: uturn,
  km: +(metres / 1000).toFixed(1), limitedShare: +(limited / metres).toFixed(4), closedShare: +(closed / metres).toFixed(4),
  oneLaneShare: +(oneLane / metres).toFixed(4), at30Share: +(slow / metres).toFixed(3), msPerRoute: +(ms / tried).toFixed(2),
}));
