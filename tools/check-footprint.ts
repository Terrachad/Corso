// Does a car (its full footprint, at the lane line's heading) fit on the road along every planned lane?
import { readFileSync } from 'node:fs';
import { Streets } from '../src/sim/streets';
import { Surface } from '../src/sim/surface';
import { Rng } from '../src/sim/rng';
import { randomTrip } from '../src/sim/trips';
import { setRouteSurface } from '../src/sim/route';
import { CAR } from '../src/sim/vehicle';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph), sf = new Surface(city.asphalt);
setRouteSurface(sf);
const rng = new Rng(3);
let samples = 0, bad = 0;
const widths: Record<string, number> = {};
const where: string[] = [];
for (let t = 0; t < 200; t++) {
  const r = randomTrip(st, rng, city.names, { min: 400, max: 1500 })!;
  for (let k = 1; k + 1 < r.size; k++) {
    const h = Math.atan2(r.y[k + 1] - r.y[k - 1], r.x[k + 1] - r.x[k - 1]);
    const cx = Math.cos(h), cy = Math.sin(h);
    const hl = CAR.length / 2 - 0.15, hw = CAR.width / 2 - 0.1;
    let ok = true;
    for (const [l, w] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0]]) {
      if (!sf.isRoad(r.x[k] + cx * hl * l - cy * hw * w, r.y[k] + cy * hl * l + cx * hw * w)) { ok = false; break; }
    }
    samples++;
    if (!ok) {
      bad++;
      // which street?
      const node = r.nodes[Math.min(r.nodes.length - 2, r.nodeAhead(r.s[k], 0) > 0 ? r.nodeAhead(r.s[k], 0) - 1 : 0)];
      const next = r.nodes[Math.min(r.nodes.length - 1, r.nodes.indexOf(node) + 1)];
      const road = st.roadBetween(node, next);
      const w = road >= 0 ? st.roadWidth[road].toFixed(1) : '?';
      widths[w] = (widths[w] ?? 0) + 1;
      if (where.length < 8) where.push(`(${r.x[k].toFixed(0)},${r.y[k].toFixed(0)}) width ${w} ${road >= 0 && st.roadTwoWay[road] ? 'two-way' : 'one-way'}`);
    }
  }
}
console.log({ samples, bad, pct: ((bad / samples) * 100).toFixed(2), byWidth: widths });
console.log(where.join('\n'));
