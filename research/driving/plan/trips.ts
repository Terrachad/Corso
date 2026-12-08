// Plan measurement: one network drives a set of trips in training's full world (env as the input test sets it) with
// training's graded trip runner (put back after an incident, drives the whole time budget), and every trip's numbers
// are written out, so any score can be computed afterwards and compared with what the app-world drives show.
//   <world env> npx tsx research/driving/plan/trips.ts brain.json label            (SETS=val,fresh  FRESH_N=64)
// val = the 48 validation trips (train-world validationSet); fresh = FRESH_N trips from seed FRESH_SEED (515151),
// half with a bend under 6 m, a traffic seed each. 'clean' = arrived with no incident (the classic score's arrival).
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { Rng } from '../../../src/sim/rng';
import { Brain } from '../../../src/sim/brain';
import { makeRunner, validationSet, trip, DT, debugTrip } from '../../../tools/train-world';
import { Fate } from '../../../src/sim/agent';
import { PARKED_IDS } from '../../../src/sim/parking';

const file = process.argv[2], label = process.argv[3] ?? file.replace(/^.*[\/]/, '').replace(/\.json$/, '');
const raw = JSON.parse(readFileSync(file, 'utf8'));
const base = Brain.fromJSON(raw.brain ?? raw)!;
// RAY_SCALE=s: the kerb rays (inputs 0-6) read s times the true distance (capped at the ray's length): a robustness check
// done in the network's wrapper, so the sim itself is untouched
const RS = Number(process.env.RAY_SCALE ?? 1);
class Scaled extends Brain {
  forward(): Float32Array {
    const a = this.act[0];
    for (let k = 0; k < 7; k++) a[k] = 1 - Math.min(1, (1 - a[k]) * RS);
    return super.forward();
  }
}
// REF=1: the scripted good driver (tools/audit/ref-driver.ts: pure pursuit on the near aim point, pedals to Agent.refSpeed)
class RefPilot extends Brain {
  agent: any = null;
  forward(): Float32Array {
    const out = this.act[this.act.length - 1], inp = this.act[0], a = this.agent;
    if (!a) { out[0] = 0; out[1] = 0; return out; }
    const v = a.car.v, ang = inp[8] * 1.2, ld = 5 + v * 0.6;
    const wheel = Math.atan((2 * 2.6 * Math.sin(ang)) / Math.max(3, ld));
    const lock = Math.min(0.62, Math.atan((9 * 2.6) / (v * v + 1)));
    out[0] = Math.max(-1, Math.min(1, wheel / lock));
    const dv = a.refSpeed() - v;
    out[1] = dv > 0 ? Math.min(1, dv * 0.8) : Math.max(-1, dv * 0.6);
    return out;
  }
}
const REF = process.env.REF === '1';
const make = (): Brain => (REF ? new RefPilot(base.w) : RS !== 1 ? new Scaled(base.w) : base.clone());
const SETS = (process.env.SETS ?? 'val,fresh').split(',');
const FRESH_N = Number(process.env.FRESH_N ?? 64), FRESH_SEED = Number(process.env.FRESH_SEED ?? 515151);
const { drive, surface } = makeRunner();

const sets: Record<string, { routes: any[]; seeds: number[] }> = {};
if (SETS.includes('val')) sets.val = validationSet();
if (SETS.includes('fresh')) {
  const r = new Rng(FRESH_SEED);
  const routes = Array.from({ length: FRESH_N }, (_, k) => trip(r, 500, 1400, k % 2 === 0));
  sets.fresh = { routes, seeds: routes.map(() => 1 + r.int(1e9)) };
}
mkdirSync('research/driving/plan/out', { recursive: true });
for (const [name, s] of Object.entries(sets)) {
  const rows = s.routes.map((route, k) => {
    let sgn = 0, tsg = 0, steerRev = 0, thrRev = 0, thrRevMoving = 0, metres = 0, standing = 0, last = Fate.Driving as Fate;
    const kinds: Record<string, number> = {};
    const pilot = make();
    const d = drive(pilot, route, s.seeds[k], undefined, (a) => {
      if (REF) (pilot as RefPilot).agent = a;
      const out = a.brain.act[a.brain.act.length - 1];
      const st = Math.max(-1, Math.min(1, out[0])), th = Math.max(-1, Math.min(1, out[1]));
      metres += a.v * DT;
      if (a.fate !== last && a.fate === Fate.Crashed) {
        const other = debugTrip.obstacles?.overlapping(a.x, a.y, a.h, a.id) ?? 0;
        const k = !a.onRoad(surface) && !other ? 'kerb' : other >= 16_000_000 ? 'tram' : other >= PARKED_IDS ? 'parked' : other ? 'car' : 'kerb';
        kinds[k] = (kinds[k] ?? 0) + 1;
      }
      if (a.fate !== last && a.fate === Fate.OffRoute) kinds.lost = (kinds.lost ?? 0) + 1;
      last = a.fate;
      if (a.v < 0.3) standing += DT;
      if (a.v > 2 && Math.abs(st) > 0.2) { const g = Math.sign(st); if (sgn && g !== sgn) steerRev++; sgn = g; }
      if (Math.abs(th) > 0.3) { const g = Math.sign(th); if (tsg && g !== tsg) { thrRev++; if (a.v >= 0.3) thrRevMoving++; } tsg = g; }
    });
    return { len: +route.length.toFixed(1), driven: +d.driven.toFixed(1), arrived: d.arrived, clean: d.arrived && d.crashes + d.stalls + d.red === 0,
      time: +d.time.toFixed(1), crashes: d.crashes, stalls: d.stalls, red: d.red, lag: +d.lag.toFixed(1), steer: +d.steer.toFixed(2), pedal: +d.pedal.toFixed(2),
      risk: +d.risk.toFixed(2), tight: route.minRadius < 6, kinds, steerRev, thrRev, thrRevMoving, metres: +metres.toFixed(1), standing: +standing.toFixed(1), score: +d.score.toFixed(1) };
  });
  writeFileSync(`research/driving/plan/out/trips-${name}-${label}.json`, JSON.stringify(rows));
  const sum = (k: string) => rows.reduce((p: number, q: any) => p + Number(q[k]), 0);
  const km = sum('metres') / 1000;
  console.log(`${label} ${name}: clean ${sum('clean')}/${rows.length}, arrived ${sum('arrived')}, crashes ${sum('crashes')}, stalls ${sum('stalls')}, red ${sum('red')}, steer rev/km ${(sum('steerRev') / km).toFixed(0)}, thr rev/km ${(sum('thrRev') / km).toFixed(0)} (moving ${(sum('thrRevMoving') / km).toFixed(0)}), lag m/km ${(sum('lag') / km).toFixed(0)}, standing ${(100 * sum('standing') / sum('time')).toFixed(0)}%, graded ${(sum('score') / rows.length).toFixed(0)}`);
}
