// Offline neuro-evolution on the real Milan street graph.
// Same simulation modules as the browser; writes the best network to public/brains/milano.json.
//   npx tsx tools/train.ts [generations] [population] [seed]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { Streets } from '../src/sim/streets';
import { Surface } from '../src/sim/surface';
import { deckMouths } from '../src/city/decks';
import { Rng } from '../src/sim/rng';
import { Brain } from '../src/sim/brain';
import { Agent, Fate } from '../src/sim/agent';
import { randomTrip } from '../src/sim/trips';
import { Obstacles } from '../src/sim/obstacles';
import { Traffic } from '../src/sim/traffic';
import { Signals } from '../src/sim/signals';
import type { Route } from '../src/sim/route';
import type { CityFile } from '../src/city/data';

const GENS = Number(process.argv[2] ?? 120);
const POP = Number(process.argv[3] ?? 160);
const SEED = Number(process.argv[4] ?? 7);
const OUT = 'public/brains/milano.json';
const TRAFFIC = Number(process.env.TRAFFIC ?? 0); // cars around the agent on traffic trips
const TRIPS = Number(process.env.TRIPS ?? 6);
// when fine-tuning a trained network, start the curriculum and mutation schedule further along
const GEN0 = Number(process.env.GEN0 ?? 0);
const DT = 1 / 30;

const city: CityFile = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const streets = new Streets(city.graph);
const surface = new Surface(city.asphalt);
deckMouths(surface, city.graph);
const signals = new Signals(streets, city.furniture, surface);
const rng = new Rng(SEED);

const trip = (r: Rng, min: number, max: number) => {
  for (;;) { const t = randomTrip(streets, r, city.names, { min, max, radius: 1600 }); if (t) return t; }
};
// fixed validation set, never trained on
const vr = new Rng(424242);
const validation: Route[] = Array.from({ length: 24 }, () => trip(vr, 500, 1400));
const validationSeeds = validation.map((_, k) => (TRAFFIC && k % 2 === 0 ? 7000 + k : 0));

function run(brain: Brain, route: Route, trafficSeed = 0) {
  const a = new Agent(brain);
  a.sig = signals;
  // light timings differ per trip but are identical for every candidate on it
  signals.time = (route.length * 7.31) % 1000;
  a.start(route);
  const limit = route.length / 3 + 70; // room to wait at red lights
  if (trafficSeed && TRAFFIC) {
    // identical starting traffic for every candidate on this trip
    const obstacles = new Obstacles();
    const traffic = new Traffic(streets, city.names, new Rng(trafficSeed), TRAFFIC);
    traffic.sig = signals;
    traffic.bubble = 260;
    obstacles.add(a);
    traffic.scatter(a.x, a.y, obstacles);
    while (a.alive && a.time < limit) {
      obstacles.clear();
      obstacles.add(a);
      for (const c of traffic.cars) if (c.active) obstacles.add(c);
      traffic.update(DT, a.x, a.y, obstacles);
      signals.update(DT);
      a.step(DT, surface, obstacles);
    }
  } else {
    while (a.alive && a.time < limit) { signals.update(DT); a.step(DT, surface, null); }
  }
  if (a.alive) a.fate = Fate.Stalled;
  return a;
}

function evaluate(brain: Brain, routes: Route[], seeds: number[] = []) {
  let f = 0, arrived = 0, crashed = 0, time = 0, red = 0;
  for (let k = 0; k < routes.length; k++) {
    const r = routes[k];
    const a = run(brain, r, seeds[k] ?? 0);
    f += a.fitness();
    if (a.fate === Fate.Arrived) { arrived++; time += a.time; }
    if (a.fate === Fate.Crashed) crashed++;
    if (a.fate === Fate.RanSignal) red++;
  }
  return { f: f / routes.length, arrived, crashed, time, red };
}

let pop: Brain[] = [];
if (existsSync(OUT) && process.env.FRESH !== '1') {
  const b = Brain.fromJSON(JSON.parse(readFileSync(OUT, 'utf8')).brain);
  if (b) { pop.push(b); console.log('resuming from saved brain'); }
}
while (pop.length < POP) pop.push(pop.length && pop[0] && rng.next() < 0.5 ? pop[0].clone().mutate(rng, 0.3, 0.3) : Brain.random(rng, 0.7));
// Inputs added since the seed network was trained (12 'stop ahead', 13 'brake need') start at zero weight;
// give the population random weights there so selection has variety to work with.
if (process.env.SEED_NEW_INPUTS === '1') {
  const ni = pop[0].layout[0], nh = pop[0].layout[1];
  for (let p = 1; p < pop.length; p++) for (let j = 0; j < nh; j++) for (const i of [12, 13]) pop[p].w[j * (ni + 1) + i] = rng.gauss() * 1.4;
}

let champion: { brain: Brain; arrived: number; f: number } | null = null;
const t0 = Date.now();
for (let gen = 1; gen <= GENS; gen++) {
  // curriculum: short trips first, longer ones once the population can drive
  const maxLen = Math.min(1400, 300 + (gen + GEN0) * 15);
  const routes = Array.from({ length: TRIPS }, () => trip(rng, Math.min(200, maxLen * 0.5), maxLen));
  // with traffic on, every other trip is driven among other cars
  const seeds = routes.map((_, k) => (TRAFFIC && k % 2 === 0 ? 1 + rng.int(1e9) : 0));
  const scored = pop.map((b) => ({ b, ...evaluate(b, routes, seeds) })).sort((p, q) => q.f - p.f);
  const best = scored[0];
  const elite = scored.slice(0, Math.max(4, POP / 20)).map((s) => s.b);
  const sigma = Math.max(0.04, 0.25 * Math.pow(0.985, gen + GEN0));
  const next: Brain[] = elite.map((b) => b.clone());
  const pick = () => {
    let w = scored[rng.int(POP / 2)];
    for (let k = 0; k < 3; k++) { const c = scored[rng.int(POP / 2)]; if (c.f > w.f) w = c; }
    return w.b;
  };
  while (next.length < POP) {
    const child = rng.next() < 0.4 ? Brain.cross(pick(), pick(), rng) : pick().clone();
    next.push(child.mutate(rng, sigma, 0.2));
  }
  pop = next;

  let line = `gen ${String(gen).padStart(3)}  len≤${maxLen}  best ${best.f.toFixed(0).padStart(5)}  arrived ${best.arrived}/${TRIPS}  crashed ${best.crashed}  red ${best.red}  σ ${sigma.toFixed(3)}  ${((Date.now() - t0) / 1000).toFixed(0)}s`;
  if (gen % 5 === 0 || gen === GENS) {
    // validate the top few on unseen trips; keep the champion
    for (const cand of scored.slice(0, 5)) {
      const v = evaluate(cand.b, validation, validationSeeds);
      if (!champion || v.arrived > champion.arrived || (v.arrived === champion.arrived && v.f > champion.f)) {
        champion = { brain: cand.b.clone(), arrived: v.arrived, f: v.f };
        mkdirSync('public/brains', { recursive: true });
        writeFileSync(OUT, JSON.stringify({
          note: `Evolved offline on the Milan street graph (tools/train.ts). Validation = 24 unseen trips, 500–1400 m${TRAFFIC ? `, half of them with ${TRAFFIC} traffic cars` : ''}.`,
          generation: gen, population: POP, seed: SEED, traffic: TRAFFIC,
          validation: { trips: validation.length, arrived: v.arrived, crashed: v.crashed, ranSignal: v.red, meanTripSeconds: v.arrived ? +(v.time / v.arrived).toFixed(1) : null },
          brain: cand.b.toJSON(),
        }));
      }
    }
    line += `  | validation champion ${champion!.arrived}/${validation.length}`;
  }
  console.log(line);
}
