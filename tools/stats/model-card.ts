// The Model card's numbers: how well the live network drives, measured on trips and seeds it never trained on.
//   npx tsx tools/stats/model-card.ts [brain.json]      -> public/stats/model.json
// 1. Test trips: the 48 held-out validation trips of tools/train-par.ts (half with a bend under 6 m), driven
//    by the trained network and by an untrained one, with traffic on every other trip.
// 2. City study: the network cruising the whole city with traffic for 12 x 30 simulated minutes
//    (tools/audit/incidents.ts), every incident classified.
// 3. What it pays attention to: on thousands of real driving moments, how much each output moves when one
//    input is replaced by its average (input sensitivity).
// 4. Driving style: speed, time standing, lane keeping, sharp swerves per km.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Streets } from '../../src/sim/streets';
import { Surface } from '../../src/sim/surface';
import { Rng } from '../../src/sim/rng';
import { Brain, INPUT_LABELS, LAYOUT, weightCount } from '../../src/sim/brain';
import { Agent, Fate } from '../../src/sim/agent';
import { randomTrip } from '../../src/sim/trips';
import { Obstacles } from '../../src/sim/obstacles';
import { Traffic } from '../../src/sim/traffic';
import { Signals } from '../../src/sim/signals';
import { Route, setRouteSurface } from '../../src/sim/route';
import { World, STEP } from '../../src/sim/world';
import type { CityFile } from '../../src/city/data';

const BRAIN = process.argv[2] ?? 'public/brains/milano.json';
const DT = 1 / 30, TRAFFIC = 14;
const city: CityFile = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const brainFile = JSON.parse(readFileSync(BRAIN, 'utf8'));
const trained = Brain.fromJSON(brainFile.brain)!;
const streets = new Streets(city.graph);
const BOUNDS = city.bounds.map((v) => v / 10) as [number, number, number, number];
const surface = new Surface(city.asphalt);
setRouteSurface(surface);
const signals = new Signals(streets, city.furniture, surface);

// ---------------------------------------------------------------- 1. test trips (mirrors train-par's run())
function trip(r: Rng, min: number, max: number, tight: boolean): Route {
  for (let k = 0; ; k++) {
    const t = randomTrip(streets, r, city.names, { min, max, radius: 1600, bounds: BOUNDS });
    if (t && (!tight || t.minRadius < 6 || k > 200)) return t;
  }
}
const vr = new Rng(424242);
const validation = Array.from({ length: 48 }, (_, k) => ({ route: trip(vr, 500, 1400, k % 2 === 0), tight: k % 2 === 0, seed: k % 2 === 0 ? 7000 + k : 0 }));

function drive(brain: Brain, route: Route, trafficSeed: number) {
  const a = new Agent(brain);
  a.sig = signals;
  signals.time = (route.length * 7.31) % 1000;
  a.start(route);
  const limit = route.length / 3 + 70;
  if (trafficSeed) {
    const obstacles = new Obstacles();
    const traffic = new Traffic(streets, city.names, new Rng(trafficSeed), TRAFFIC);
    traffic.sig = signals; traffic.bounds = BOUNDS; traffic.bubble = 260;
    obstacles.add(a);
    traffic.scatter(a.x, a.y, obstacles);
    while (a.alive && a.time < limit) {
      obstacles.clear(); obstacles.add(a);
      for (const c of traffic.cars) if (c.active) obstacles.add(c);
      traffic.update(DT, a.x, a.y, obstacles);
      signals.update(DT);
      a.step(DT, surface, obstacles);
      if (a.hitBy) { traffic.retire(a.hitBy); a.hitBy = 0; }
    }
  } else {
    while (a.alive && a.time < limit) { signals.update(DT); a.step(DT, surface, null); }
  }
  if (a.alive) a.fate = Fate.Stalled;
  return { fate: a.fate, time: a.time, metres: a.progress, length: route.length };
}

function testTrips(brain: Brain) {
  const out = { trips: validation.length, arrived: 0, crashed: 0, ranRed: 0, stalled: 0, offRoute: 0, tightArrived: 0, tightTrips: 0, otherArrived: 0, otherTrips: 0, meanTripSeconds: 0, meanKmh: 0 };
  let t = 0, m = 0;
  for (const v of validation) {
    const r = drive(brain, v.route, v.seed);
    const ok = r.fate === Fate.Arrived;
    if (ok) { out.arrived++; t += r.time; m += r.length; }
    if (r.fate === Fate.Crashed) out.crashed++;
    if (r.fate === Fate.RanSignal) out.ranRed++;
    if (r.fate === Fate.Stalled) out.stalled++;
    if (r.fate === Fate.OffRoute) out.offRoute++;
    if (v.tight) { out.tightTrips++; if (ok) out.tightArrived++; } else { out.otherTrips++; if (ok) out.otherArrived++; }
  }
  out.meanTripSeconds = out.arrived ? +(t / out.arrived).toFixed(1) : 0;
  out.meanKmh = t ? +((m / t) * 3.6).toFixed(1) : 0;
  return out;
}

console.log('test trips: trained network...');
const tripsTrained = testTrips(trained);
console.log('  ', JSON.stringify(tripsTrained));
console.log('test trips: untrained network...');
const tripsUntrained = testTrips(Brain.random(new Rng(7)));
console.log('  ', JSON.stringify(tripsUntrained));

// ---------------------------------------------------------------- 2. city study
console.log('city study (12 x 30 min)...');
const SEEDS = '1,2,3,4,5,6,7,8,9,10,11,12';
const txt = execFileSync(process.execPath, ['--import', 'tsx', 'tools/audit/incidents.ts', '30', SEEDS, BRAIN], { encoding: 'utf8' });
const kmMatch = txt.match(/hero km ([\d.]+), incidents (\d+)/)!;
const incidents = JSON.parse(readFileSync('tools/audit/incidents.json', 'utf8')) as { cause: string; at: [number, number] }[];
const byCause: Record<string, number> = {};
for (const e of incidents) byCause[e.cause] = (byCause[e.cause] ?? 0) + 1;
const spots: Record<string, number> = {};
for (const e of incidents) { const k = `${Math.round(e.at[0] / 25)},${Math.round(e.at[1] / 25)}`; spots[k] = (spots[k] ?? 0) + 1; }
const city12 = {
  seeds: 12, minutesEach: 30, km: +kmMatch[1], incidents: +kmMatch[2], perKm: +(+kmMatch[2] / +kmMatch[1]).toFixed(3),
  byCause: Object.entries(byCause).sort((a, b) => b[1] - a[1]).map(([cause, n]) => ({ cause, n })),
  repeatSpots: Object.values(spots).filter((n) => n > 1).length,
};
console.log('  ', JSON.stringify(city12));

// ---------------------------------------------------------------- 3 + 4. sensitivity and driving style (one long cruise)
console.log('cruise for sensitivity and style (seed 21, 40 min)...');
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, trained, lm, 21, BOUNDS);
w.begin(lm.find((l) => l.label.includes('Castello'))!, lm.find((l) => l.label.includes('Duomo'))!);
const samples: Float32Array[] = [];
let moving = 0, still = 0, metres = 0, lat2 = 0, latN = 0, swerves = 0, inSwerve = false, ema = 0, straightM = 0;
for (let i = 0; i < (40 * 60) / STEP; i++) {
  const h0 = w.hero.h;
  w.step(STEP);
  const h = w.hero;
  if (h.fate !== Fate.Driving) continue;
  const inp = h.brain.act[0];
  if (i % 15 === 0) samples.push(Float32Array.from(inp));
  if (h.v < 0.3) still += STEP; else moving += STEP;
  metres += h.v * STEP;
  lat2 += h.lateral * h.lateral; latN++;
  let dh = h.h - h0; if (dh > Math.PI) dh -= 2 * Math.PI; if (dh < -Math.PI) dh += 2 * Math.PI;
  ema += (dh / STEP - ema) * (STEP / 0.5);
  if (inp[16] < 0.02 && Math.abs(inp[9]) < 0.08 && h.v > 6) {
    straightM += h.v * STEP;
    const big = Math.abs(dh / STEP - ema) > 0.21;
    if (big && !inSwerve) swerves++;
    inSwerve = big;
  } else inSwerve = false;
}
const nIn = LAYOUT[0];
const mean = new Float32Array(nIn);
for (const s of samples) for (let k = 0; k < nIn; k++) mean[k] += s[k] / samples.length;
const probe = trained.clone();
const run = (x: Float32Array) => { probe.act[0].set(x); const o = probe.forward(); return [Math.max(-1, Math.min(1, o[0])), Math.max(-1, Math.min(1, o[1]))]; };
const sens = INPUT_LABELS.map(() => [0, 0]);
for (const s of samples) {
  const [s0, t0] = run(s);
  for (let k = 0; k < nIn; k++) {
    const x = Float32Array.from(s); x[k] = mean[k];
    const [s1, t1] = run(x);
    sens[k][0] += Math.abs(s1 - s0) / samples.length; sens[k][1] += Math.abs(t1 - t0) / samples.length;
  }
}
const sumS = sens.reduce((p, q) => p + q[0], 0), sumT = sens.reduce((p, q) => p + q[1], 0);
const importance = INPUT_LABELS.map((label, k) => ({ input: label, steer: +(sens[k][0] / sumS).toFixed(4), throttle: +(sens[k][1] / sumT).toFixed(4) }));
const style = {
  minutes: 40, km: +(metres / 1000).toFixed(2), movingKmh: +((metres / Math.max(moving, 1)) * 3.6).toFixed(1),
  shareStanding: +(still / (still + moving)).toFixed(3), laneOffsetRms: +Math.sqrt(lat2 / latN).toFixed(2),
  swervesPerKm: +(swerves / Math.max(straightM / 1000, 0.01)).toFixed(1), samples: samples.length,
};
console.log('  ', JSON.stringify(style));

const card = {
  written: new Date().toISOString(),
  network: { layout: LAYOUT, weights: weightCount(LAYOUT), inputs: INPUT_LABELS, trainedGeneration: brainFile.generation ?? null, population: brainFile.population ?? null },
  testTrips: { trained: tripsTrained, untrained: tripsUntrained, note: '48 held-out trips of 0.5-1.4 km never used in training; half include a bend tighter than 6 m; traffic on every other trip.' },
  city: city12,
  importance,
  style,
};
mkdirSync('public/stats', { recursive: true });
writeFileSync('public/stats/model.json', JSON.stringify(card, null, 1));
console.log('wrote public/stats/model.json');
