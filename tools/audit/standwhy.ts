// @ts-nocheck — what the network's car stands for in the app world: each second it stands, the reason, from what
// is in front of it (a red light or stop line, a queue, a tram, a parked car, a car crossing or merging, or nothing).
//   npx tsx tools/audit/standwhy.ts [brain.json] [minutes] [seeds]
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { PARKED_IDS } from '../../src/sim/parking';
const BRAIN = process.argv[2] ?? 'public/brains/milano.json', MIN = Number(process.argv[3] ?? 15), SEEDS = (process.argv[4] ?? '21,22,23,24,25,26').split(',').map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const bj = JSON.parse(readFileSync(BRAIN, 'utf8')).brain;
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const why = {}, gaps = {}; let total = 0, stand = 0;
const add = (k) => { why[k] = (why[k] ?? 0) + STEP; };
const pp = { s: 0, lat: 0, i: 0 };
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
  for (let k = 0; k < Math.round(MIN * 60 / STEP); k++) {
    w.step(STEP);
    const h = w.hero; total += STEP;
    if (h.v >= 0.3) continue;
    stand += STEP;
    const inp = h.brain.act[0];
    {
      let d = 99, bv = 0;
      w.obstacles.near(h.x, h.y, 42, (b) => { if (b.id === h.id) return; h.route.project(b.x, b.y, h.idx, pp); const a2 = pp.s - h.progress; if (a2 > 0 && a2 < 40 && Math.abs(pp.lat) < 2.2 && a2 < d) { d = a2; bv = b.v; } });
      if (d < 40 && bv < 0.3 && !(h.stopDist < d)) { const bin = d < 7 ? '0-7 m' : d < 10 ? '7-10 m' : d < 15 ? '10-15 m' : d < 25 ? '15-25 m' : '25-40 m'; gaps[bin] = (gaps[bin] ?? 0) + STEP; }
    }
    // in the lane ahead within 15 m (route-projected), or across the path within 10 m
    let lane = null, laneD = 99, cross = null;
    w.obstacles.near(h.x, h.y, 18, (b) => {
      if (b.id === h.id) return;
      h.route.project(b.x, b.y, h.idx, pp);
      const ahead = pp.s - h.progress;
      if (ahead <= 0 || ahead > 15) return;
      if (Math.abs(pp.lat) < 1.9) { if (ahead < laneD) { laneD = ahead; lane = b; } }
      else if (Math.abs(pp.lat) < 5 && ahead < 10 && Math.abs(Math.cos(b.h - h.h)) < 0.7) cross = b;
    });
    const kind = (b) => (b.id >= 16e6 ? 'tram' : b.id >= PARKED_IDS ? 'parked car' : b.id >= 1e6 ? 'car' : 'other network');
    if (inp[12] > 0.85 && h.stopDist < 6) add('at a red light / stop line');
    else if (lane) {
      const c = lane.id >= 1e6 && lane.id < PARKED_IDS ? w.traffic.byId?.get(lane.id) : null;
      add(`behind a ${kind(lane)}${lane.v > 0.3 ? ' (moving)' : c && c.stuck > 30 ? ' standing 30 s+ (a jam)' : ' (standing)'}${laneD > 8 ? ', 8-15 m ahead' : ''}`);
    }
    else if (cross) add(`a ${kind(cross)} crossing / merging in front`);
    else if (inp[17] > 0 || inp[14] > 0) {
      // the nearest body on our path 15-40 m ahead: what is it doing?
      let far = null, farD = 99, farLat = 0;
      w.obstacles.near(h.x, h.y, 42, (b) => {
        if (b.id === h.id) return;
        h.route.project(b.x, b.y, h.idx, pp);
        const ahead = pp.s - h.progress;
        if (ahead > 15 && ahead < 40 && Math.abs(pp.lat) < 2.2 && ahead < farD) { farD = ahead; far = b; farLat = pp.lat; }
      });
      if (!far) add(`${inp[17] > 0 ? 'corridor' : 'lead'} signal, but nothing on our path 15-40 m ahead (a car beside the path)`);
      else {
        const c = far.id >= 1e6 && far.id < PARKED_IDS ? w.traffic.byId?.get(far.id) : null;
        const dir = Math.cos(far.h - h.h);
        if (h.stopDist < farD && inp[12] > 0) { add(`a stop line / light ${h.stopDist < 6 ? 'right ahead' : `${h.stopDist.toFixed(0) > 15 ? '15+' : '6-15'} m ahead`} (a car further on)`); continue; }
        add(`a ${kind(far)} 15-40 m ahead${dir < -0.5 ? ' coming towards us' : dir < 0.5 ? ' across' : ''}: ${far.v > 0.3 ? 'moving' : c && c.stuck > 30 ? 'standing 30 s+ (jam)' : 'standing'}`);
      }
    }
    else add('NOTHING in the way (hesitating)');
  }
}
console.log(`${BRAIN}: standing ${(100 * stand / total).toFixed(0)}% of ${(total / 60).toFixed(0)} min`);
console.log('  standing behind a standing car (no stop line nearer), centre-to-centre gap: ' + ['0-7 m', '7-10 m', '10-15 m', '15-25 m', '25-40 m'].map((b) => `${b} ${(100 * (gaps[b] ?? 0) / total).toFixed(1)}%`).join(', '));
for (const [k, v] of Object.entries(why).sort((a, b) => b[1] - a[1])) console.log(`  ${(100 * v / total).toFixed(1).padStart(5)}%  ${k}`);
