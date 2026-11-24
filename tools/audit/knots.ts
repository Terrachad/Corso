// @ts-nocheck — traffic knots: groups of cars stuck >10 s away from a red line. npx tsx tools/audit/knots.ts [min] [seeds]
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { CAR } from '../../src/sim/vehicle';
const MIN = Number(process.argv[2] ?? 15), SEEDS = (process.argv[3] ?? '1,2,3,4').split(',').map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const bj = JSON.parse(readFileSync(process.env.BRAIN ?? 'public/brains/milano.json', 'utf8')).brain;
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
let knots = 0, carSec = 0; const where = {}; const seen = new Set();
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), lm, seed, city.bounds.map((v) => v / 10));
  w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
  const steps = Math.round(MIN * 60 / STEP);
  for (let k = 0; k < steps; k++) {
    w.step(STEP);
    if (k % 30) continue;
    const byId = new Map(w.traffic.cars.map((c) => [c.id, c]));
    // chains of waiting cars whose head is itself stuck, not at a stop line (a queue at a red is fine)
    for (const c of w.traffic.cars) {
      if (!c.active || c.stuck < 10 || !c.blocker) continue;
      let x = c.blocker, head = c, n = 1, ring = false;
      const seenIds = new Set([c.id]);
      while (x && n < 8) {
        const o = byId.get(x);
        if (!o) { head = null; break; } // waiting on the hero
        if (seenIds.has(o.id)) { ring = true; break; }
        seenIds.add(o.id); head = o; n++; x = o.blocker;
      }
      if (!head || (!ring && (head.atLine || head.stuck < 10 || head.gap > 59))) continue;
      carSec++;
      if (c.blocker && byId.get(c.blocker)?.blocker === c.id) {} // counted
      const key = `${Math.round(c.x / 30) * 30},${Math.round(c.y / 30) * 30}`;
      where[key] = (where[key] ?? 0) + 1;
      if (carSec <= 8 && !seen.has(key)) { seen.add(key); console.log(`seed ${seed} t=${w.time.toFixed(0)} car ${c.id % 1000} at (${c.x.toFixed(0)},${c.y.toFixed(0)}) stuck ${c.stuck.toFixed(0)}s; chain of ${n}${ring ? ' RING' : ''}; head ${head.id % 1000} at (${head.x.toFixed(0)},${head.y.toFixed(0)}) v ${head.v.toFixed(1)} stuck ${head.stuck.toFixed(0)}s atLine ${head.atLine} blocker ${head.blocker} gap ${head.gap.toFixed(1)}`); }
    }
  }
}
console.log(`car-seconds stuck in a chain whose head is stuck away from a line: ${carSec}`);
console.log(Object.entries(where).sort((a, b) => b[1] - a[1]).slice(0, 8));
