// The app drive test: a network drives the World exactly as the app runs it (Autopilot from a landmark, a new trip
// after every arrival, 130 cars, trams, parked cars) for a while, and we measure what a viewer sees: distance
// covered, how long it stands, long waits, incidents, how well it keeps its lane. Training's validation trips start
// from fresh traffic every time; in the app the jams build up, and a network that hesitates there looks broken
// even when it arrives on validation trips. A new network replaces the app's only if it also drives better here.
//
//   npx tsx tools/app-drive.ts brain.json [brain2.json ...]        (MIN=15 SEEDS=21,...,32)
import { readFileSync } from 'node:fs';
import { World, STEP } from '../src/sim/world';
import { Brain } from '../src/sim/brain';
import { setupLikeApp } from '../src/sim/appSetup';
import { CAR } from '../src/sim/vehicle';
import { WEIGHTS } from './score-weights';

export interface Drive {
  km: number; minutes: number; standing: number; waits90: number;
  /** crashes (traffic, trams, parked cars, the kerb), lost (off its route) and red lights; stalls are counted apart */
  incidents: number; red: number; stalls: number; lane: number;
  /** steering work a km (|change| x speed share): weaving */ steer: number;
  /** metres a km fallen behind the good driver in its place (Agent.vRef): hanging back */ lag: number;
  /** throttle/brake change a km while moving: stop-go */ pedal: number;
}

let city: any = null;
const load = () => (city ??= JSON.parse(readFileSync('public/data/milano.json', 'utf8')));

/** one seed of the drive test */
export function driveOne(weights: ArrayLike<number> | Brain, seed: number, minutes: number): Drive {
  const c = load();
  const lm = c.landmarks.map(([label, x, y]: [string, number, number]) => ({ label, x: x / 10, y: y / 10 }));
  const brain = weights instanceof Brain ? weights : new Brain(Float32Array.from(weights));
  const w = new World(c.graph, c.asphalt, c.furniture, c.names, brain, lm, seed, c.bounds.map((v: number) => v / 10));
  setupLikeApp(w, c.trams);
  // each seed starts somewhere else (a landmark and a first stop over 500 m away, picked by the seed), so the test
  // covers the city and not the streets round Castello. START=castello: every seed from Castello to the Duomo
  let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
  for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
  if (process.env.START === 'castello') { a = lm.find((l: any) => l.label.includes('Castello')); b = lm.find((l: any) => l.label.includes('Duomo')); }
  w.begin(a, b);
  let incidents = 0, red = 0, stalls = 0, km = 0, standing = 0, cur = 0, waits90 = 0, lat = 0, work = 0, prev = 0, lag = 0, pedal = 0, prevP = 0;
  w.on((e) => { if (e.type === 'crashed') { if (e.reason === 'stalled') stalls++; else { incidents++; if (e.reason === 'signal') red++; } } });
  for (let k = 0; k < Math.round((minutes * 60) / STEP); k++) {
    const lag0 = w.hero.lag;
    w.step(STEP);
    const h = w.hero;
    lag += h.lag >= lag0 ? h.lag - lag0 : h.lag; // (a new trip resets the agent's count)
    km += (h.v * STEP) / 1000;
    lat += Math.abs(h.lateral) * h.v * STEP;
    const out = h.brain.act[h.brain.act.length - 1], s = Math.max(-1, Math.min(1, out[0]));
    work += Math.abs(s - prev) * (h.v / CAR.vmax); prev = s;
    const p = Math.max(-1, Math.min(1, out[1]));
    if (h.v > 0.3) pedal += Math.abs(p - prevP);
    prevP = p;
    if (h.v < 0.3) { standing += STEP; cur += STEP; } else { if (cur > 90) waits90++; cur = 0; }
  }
  if (cur > 90) waits90++;
  return { km, minutes, standing, waits90, incidents, red, stalls, lane: km > 0 ? lat / (km * 1000) : 0, steer: km > 0 ? work / km : 0, lag: km > 0 ? lag / km : 0, pedal: km > 0 ? pedal / km : 0 };
}

export function sum(ds: Drive[]): Drive {
  const t = ds.reduce((p, q) => ({ km: p.km + q.km, minutes: p.minutes + q.minutes, standing: p.standing + q.standing, waits90: p.waits90 + q.waits90, incidents: p.incidents + q.incidents, red: p.red + q.red, stalls: p.stalls + q.stalls, lane: p.lane + q.lane * q.km, steer: p.steer + q.steer * q.km, lag: p.lag + q.lag * q.km, pedal: p.pedal + q.pedal * q.km }), { km: 0, minutes: 0, standing: 0, waits90: 0, incidents: 0, red: 0, stalls: 0, lane: 0, steer: 0, lag: 0, pedal: 0 });
  t.lane = t.km > 0 ? t.lane / t.km : 0;
  t.steer = t.km > 0 ? t.steer / t.km : 0;
  t.lag = t.km > 0 ? t.lag / t.km : 0;
  t.pedal = t.km > 0 ? t.pedal / t.km : 0;
  return t;
}

/**
 * One number for the drive (km per 90 minutes), judged like training's trips (tools/score-weights.ts): kilometres
 * covered, less what each crash, red light and stall costs, the metres fallen behind a good driver (hanging back,
 * timid, slow), steering work (weaving), and 0.5 km for every wait over 90 s.
 */
export function driveScore(d: Drive) {
  const per = 90 / Math.max(1, d.minutes);
  const costM = (d.incidents - d.red) * WEIGHTS.crash + d.red * WEIGHTS.red + d.stalls * WEIGHTS.stall + d.lag * d.km * WEIGHTS.lag + d.steer * d.km * WEIGHTS.smooth + d.pedal * d.km * WEIGHTS.pedal;
  return (d.km - costM / 1000 - 0.5 * d.waits90) * per;
}

export const describe = (d: Drive) => {
  const per = 90 / Math.max(1, d.minutes);
  return `${(d.km * per).toFixed(1)} km in 90 min (${((d.km / d.minutes) * 60).toFixed(1)} km/h), standing ${((100 * d.standing) / (d.minutes * 60)).toFixed(0)}%, waits over 90 s ${d.waits90}, incidents ${d.incidents} (red ${d.red}), stalls ${d.stalls}, off the lane ${d.lane.toFixed(2)} m, steering ${d.steer.toFixed(0)} a km, ${d.lag.toFixed(0)} m a km behind a good driver, pedal ${d.pedal.toFixed(0)} a km -> drive score ${driveScore(d).toFixed(1)}`;
};

// command line
if (process.argv[1] && /app-drive\.ts$/.test(process.argv[1])) {
  const MIN = Number(process.env.MIN ?? 15), SEEDS = (process.env.SEEDS ?? '21,22,23,24,25,26,27,28,29,30,31,32').split(',').map(Number);
  for (const file of process.argv.slice(2)) {
    const b = Brain.fromJSON(JSON.parse(readFileSync(file, 'utf8')).brain)!;
    console.log(`${file}: ${describe(sum(SEEDS.map((s) => driveOne(b, s, MIN))))}`);
  }
}
