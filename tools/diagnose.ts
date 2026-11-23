// Runs the shipped network on unseen trips and reports how and where it fails.
import { readFileSync } from 'node:fs';
import { Streets } from '../src/sim/streets';
import { Surface } from '../src/sim/surface';
import { Rng } from '../src/sim/rng';
import { Brain } from '../src/sim/brain';
import { Agent, Fate } from '../src/sim/agent';
import { randomTrip } from '../src/sim/trips';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph), sf = new Surface(city.asphalt);
const brain = Brain.fromJSON(JSON.parse(readFileSync(process.argv[2] ?? 'public/brains/milano.json', 'utf8')).brain)!;
const rng = new Rng(Number(process.argv[3] ?? 99));
const N = Number(process.argv[4] ?? 60);
const fates: Record<string, number> = {};
const notes: string[] = [];
let km = 0, secs = 0;
for (let i = 0; i < N; i++) {
  const r = randomTrip(st, rng, city.names, { min: 500, max: 1400, radius: 1600 })!;
  const a = new Agent(brain);
  a.start(r);
  let maxLat = 0;
  while (a.alive && a.time < r.length / 3 + 40) { a.step(1 / 30, sf, null); maxLat = Math.max(maxLat, Math.abs(a.lateral)); }
  const f = a.alive ? 'timeout' : ['driving', 'arrived', 'crashed', 'stalled', 'offroute'][a.fate];
  fates[f] = (fates[f] || 0) + 1;
  km += a.progress / 1000; secs += a.time;
  if (a.fate !== Fate.Arrived) {
    // what was the lane doing near the failure? heading change over the next 20 m
    const i0 = a.idx, i1 = Math.min(r.size - 1, a.idx + 10);
    const h0 = Math.atan2(r.y[i0 + 1] - r.y[i0], r.x[i0 + 1] - r.x[i0]);
    const h1 = Math.atan2(r.y[i1] - r.y[i1 - 1], r.x[i1] - r.x[i1 - 1]);
    let turn = h1 - h0; while (turn > Math.PI) turn -= 2 * Math.PI; while (turn < -Math.PI) turn += 2 * Math.PI;
    notes.push(`${f.padEnd(8)} at ${a.progress.toFixed(0).padStart(4)}/${r.length.toFixed(0)} m  v=${(a.v * 3.6).toFixed(0).padStart(2)} km/h  lat=${a.lateral.toFixed(1).padStart(5)}  turnAhead=${(turn * 57.3).toFixed(0).padStart(4)}°  rays=${Array.from(a.rays, (d) => d.toFixed(0)).join(',')}  @(${a.x.toFixed(0)},${a.y.toFixed(0)})`);
  }
}
console.log(fates, `mean speed ${(km * 1000 / secs * 3.6).toFixed(1)} km/h`);
console.log(notes.join('\n'));
