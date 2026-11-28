// @ts-nocheck — why the network's car gets stuck: the app drive test's drives (tools/app-drive.ts: rotating landmark
// starts), and every time the car has stood 60 s in a row, what is in front of it at that moment: a red light, a queue
// (and what the head of that queue waits on), a tram, a parked car, a car crossing or facing it, or nothing at all
// (the network itself won't go).
//   npx tsx tools/audit/waitwhy.ts [brain.json] [minutes] [seeds]
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { PARKED_IDS } from '../../src/sim/parking';
const BR = process.argv[2] ?? 'public/brains/milano.json', MIN = Number(process.argv[3] ?? 15);
const SEEDS = (process.argv[4] ?? '21,22,23,24,25,26,27,28,29,30,31,32').split(',').map(Number);
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = c.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const kind = (id) => (id < 1e6 ? 'the network car' : id >= 16e6 ? 'a tram' : id >= PARKED_IDS ? 'a parked car' : 'a car');
const tally = {}, lines = [];
const x0 = (t, w) => { let x = t, n = 0; while (x.blocker && x.blocker >= 1e6 && x.blocker < PARKED_IDS && n++ < 30) { const o = w.traffic.byId.get(x.blocker); if (!o) break; x = o; } return x; };
let standing = 0, total = 0;
for (const seed of SEEDS) {
  const w = new World(c.graph, c.asphalt, c.furniture, c.names, Brain.fromJSON(JSON.parse(readFileSync(BR, 'utf8')).brain), lm, seed, c.bounds.map((v) => v / 10));
  setupLikeApp(w, c.trams);
  let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
  for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
  w.begin(a, b);
  let still = 0, said = false;
  for (let k = 0; k < Math.round(MIN * 60 / STEP); k++) {
    w.step(STEP);
    const h = w.hero;
    total += STEP;
    if (h.v < 0.3) { still += STEP; standing += STEP; } else { still = 0; said = false; }
    if (still < 60 || said) continue;
    said = true;
    // what is in front: the nearest body ahead within 30 m, in the lane (or across it)
    // (measured along and across the car's lane line, as its own radar does: a car parked at the kerb beside a
    // bend is not in the way)
    let best = 30, bb = null;
    const pp = { s: 0, lat: 0, i: 0 };
    w.obstacles.near(h.x, h.y, 34, (o) => {
      if (o.id === h.id) return;
      h.route.project(o.x, o.y, h.idx, pp);
      const al = pp.s - h.progress - 4.3;
      if (al > -2 && Math.abs(pp.lat) < 1.9 && al < best) { best = Math.max(0, al); bb = o; }
    });
    let why;
    const line = h.stopDist;
    if (bb && best < Math.min(line, 30)) {
      const rel = Math.cos(bb.h - h.h);
      const how = rel > 0.6 ? 'ahead' : rel < -0.6 ? 'facing it' : 'across its lane';
      why = `${kind(bb.id)} ${how}`;
      const t = bb.id >= 1e6 && bb.id < PARKED_IDS ? w.traffic.byId.get(bb.id) : null;
      if (t && rel > 0.6) {
        // the head of that queue
        let x = t, n = 0;
        while (x.blocker && x.blocker >= 1e6 && x.blocker < PARKED_IDS && n++ < 30) { const o = w.traffic.byId.get(x.blocker); if (!o) break; x = o; }
        why += x.atLine ? ', queue at a red light' : x.blocker >= 16e6 ? ', queue held by a tram' : x.blocker && x.blocker < 1e6 ? ', queue waiting on the network car' : x.v > 0.3 ? ', queue moving off' : ', queue standing for nothing visible';
      }
      if (best > 8 && rel > 0.6) why += ` (stands ${best.toFixed(0)} m back)`;
      if (t && rel > 0.6) why += `; head of queue at (${x0(t, w).x.toFixed(0)},${x0(t, w).y.toFixed(0)})`;
    } else if (line < 45) why = line > 8 ? `a stop line ${line.toFixed(0)} m ahead (red)` : 'at a red light / stop line';
    else why = 'nothing in front (the network won\'t go)';
    const key = why.replace(/; head of queue.*$/, '').replace(/ \(stands \d+ m back\)/, ' (stands far back)').replace(/ \d+ m ahead/, ' far ahead');
    tally[key] = (tally[key] ?? 0) + 1;
    lines.push(`seed ${seed} t ${w.time.toFixed(0)} at (${h.x.toFixed(0)},${h.y.toFixed(0)}) ${h.route.streets?.[0] ?? ''}: ${why}`);
  }
}
console.log(`${BR}: ${SEEDS.length} x ${MIN} min, standing ${(100 * standing / total).toFixed(0)}%; stood 60 s in a row ${lines.length} times`);
for (const [k, v] of Object.entries(tally).sort((p, q) => q[1] - p[1])) console.log(`  ${String(v).padStart(3)}  ${k}`);
console.log(lines.join('\n'));
