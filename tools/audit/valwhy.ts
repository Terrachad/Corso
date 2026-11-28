// Why validation trips fail: each of the 48 validation trips with a network (as training scores it), and for every
// one that does not arrive, how it ended and what was there (what it hit; what it stood behind, and whether that
// was moving or itself stuck).
//   TRAFFIC=45 TRAMS_TRAIN=6 TIGHT=0.5 RISK=8 STALL=80 CRASH=150 npx tsx tools/audit/valwhy.ts [brain.json]
import { readFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
import { Fate } from '../../src/sim/agent';
import { PARKED_IDS } from '../../src/sim/parking';
import { makeRunner, validationSet } from '../train-world';

const brain = Brain.fromJSON(JSON.parse(readFileSync(process.argv[2] ?? 'public/brains/milano.json', 'utf8')).brain)!;
const { run, surface } = makeRunner();
const { routes, seeds } = validationSet();
const kind = (id: number) => (id < 1_000_000 ? 'network' : id >= 16_000_000 ? 'tram' : id >= PARKED_IDS ? 'parked car' : 'traffic car');
const tally: Record<string, number> = {};
let arrived = 0;
routes.forEach((r, k) => {
  run(brain, r, seeds[k], ({ a, obstacles, traffic, trams, timedOut }) => {
    if (a.fate === Fate.Arrived) { arrived++; return; }
    let what = '';
    const fx = Math.cos(a.h), fy = Math.sin(a.h);
    if (a.fate === Fate.Crashed) {
      const other = obstacles.overlapping(a.car.x, a.car.y, a.car.h, a.id);
      what = other ? `crash into ${kind(other)}` : !a.onRoad(surface) ? 'crash: off the road (kerb)' : 'crash';
    } else if (a.fate === Fate.Stalled) {
      what = timedOut ? 'out of time' : a.still > 90 ? 'stood 90 s' : 'stopped for no reason (idle 6 s)';
      // the nearest body ahead within 25 m
      let best = 25, b0: any = null;
      obstacles.near(a.x, a.y, 25, (b) => {
        if (b.id === a.id) return;
        const along = (b.x - a.x) * fx + (b.y - a.y) * fy, side = Math.abs(-(b.x - a.x) * fy + (b.y - a.y) * fx);
        if (along > 0 && side < 4 && along < best) { best = along; b0 = b; }
      });
      if (b0) {
        const c = traffic && b0.id >= 1_000_000 && b0.id < PARKED_IDS ? (traffic as any).byId.get(b0.id) : null;
        what += ` behind a ${kind(b0.id)} ${best.toFixed(0)} m ahead, v ${b0.v.toFixed(1)}${c ? `, stuck ${c.stuck.toFixed(0)} s, waiting on ${c.blocker ? kind(c.blocker) : 'nothing'}` : ''}`;
        if (b0.id >= 16_000_000 && trams) {
          const t = trams.trams.find((t) => t.bodies.some((q) => q.id === b0.id))!;
          const facing = Math.cos(b0.h - a.h);
          const w = t.waitOn;
          what += ` (tram ${facing > 0.5 ? 'going our way' : facing < -0.5 ? 'FACING us' : 'across'}, v ${t.v.toFixed(1)}, dwell ${t.dwell.toFixed(0)}, waiting on ${w ? (w === a.id ? 'US' : kind(w)) : 'nothing'} for ${t.waitFor.toFixed(0)} s)`;
        }
      } else what += ', nothing ahead';
    } else what = ['', '', '', '', 'off route', 'ran a red / stop sign'][a.fate] ?? String(a.fate);
    const key = `${seeds[k] ? 'traffic' : 'empty'}: ${what.replace(/ \d+ m ahead.*| \d.*$/, '')}`;
    tally[key] = (tally[key] ?? 0) + 1;
    console.log(`#${String(k).padStart(2)} ${seeds[k] ? 'traffic' : 'empty  '} ${r.length.toFixed(0)} m, ended at ${a.progress.toFixed(0)} m after ${a.time.toFixed(0)} s at ${a.x.toFixed(0)},${a.y.toFixed(0)}: ${what}`);
  });
});
console.log(`arrived ${arrived}/48`);
console.log(tally);
