// How many random trips (randomTrip, as traffic and training pick them) revisit a node, and how many pass the
// tight-bend filter. npx tsx tools/audit/_rules-loops.ts map.json
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { Rng } from '../../src/sim/rng';
import { randomTrip } from '../../src/sim/trips';
import { Surface } from '../../src/sim/surface';
import { setRouteSurface } from '../../src/sim/route';
const city = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const st = new Streets(city.graph);
setRouteSurface(new Surface(city.asphalt));
const rng = new Rng(99);
const b = city.bounds.map((v: number) => v / 10);
let n = 0, fail = 0, loops = 0, km = 0;
for (let i = 0; i < 800; i++) {
  const r = randomTrip(st, rng, city.names, { min: 600, max: 2400, bounds: b, centerX: (b[0] + b[2]) / 2, centerY: (b[1] + b[3]) / 2, radius: 1800 });
  if (!r) { fail++; continue; }
  n++; km += r.length / 1000;
  if (new Set(r.nodes).size < r.nodes.length) loops++;
}
console.log(JSON.stringify({ trips: n, failed: fail, revisitNode: loops, avgKm: +(km / n).toFixed(2) }));
