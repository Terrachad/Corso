import { readFileSync } from 'node:fs';
import { Streets } from '../src/sim/streets';
import { Surface } from '../src/sim/surface';
import { Rng } from '../src/sim/rng';
import { randomTrip } from '../src/sim/trips';
import { setRouteSurface } from '../src/sim/route';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
let t = performance.now();
const st = new Streets(city.graph);
const sf = new Surface(city.asphalt);
setRouteSurface(sf);
console.log('graph', st.count, 'nodes', st.adj.length, 'edges', (performance.now() - t).toFixed(0), 'ms');
const rng = new Rng(3);
let ok = 0, fail = 0, off = 0, total = 0, len = 0, rt = 0;
for (let i = 0; i < 200; i++) {
  t = performance.now();
  const r = randomTrip(st, rng, city.names, { min: 400, max: 1500 });
  rt += performance.now() - t;
  if (!r) { fail++; continue; }
  ok++; len += r.length;
  for (let k = 0; k < r.size; k++) { total++; if (!sf.isRoad(r.x[k], r.y[k])) off++; }
}
console.log({ ok, fail, meanLen: (len / ok).toFixed(0), offRoadSamples: off, total, pct: ((off / total) * 100).toFixed(2), msPerTrip: (rt / 200).toFixed(1), surfaceBytes: sf.bytes });
