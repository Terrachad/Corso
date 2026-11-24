// @ts-nocheck — distribution of the tightest bend per random trip
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { Surface } from '../../src/sim/surface';
import { setRouteSurface } from '../../src/sim/route';
import { randomTrip } from '../../src/sim/trips';
import { Rng } from '../../src/sim/rng';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
if (process.env.NONUDGE) (globalThis as any).__NO_NUDGE = 1;
const st = new Streets(city.graph); setRouteSurface(new Surface(city.asphalt));
const rng = new Rng(7); const b = city.bounds.map((v) => v / 10);
const bins = [2, 3, 3.5, 4, 4.5, 5, 6, 8, 1e9], cnt = bins.map(() => 0);
let n = 0;
for (let i = 0; i < 1500; i++) {
  const r = randomTrip(st, rng, city.names, { min: 250, max: 900, radius: 1500, bounds: b, minRadius: 0 });
  if (!r) continue; n++;
  const k = bins.findIndex((x) => r.minRadius < x); cnt[k]++;
}
console.log('trips', n, bins.map((x, i) => `<${x}: ${cnt[i]}`).join('  '));
