// @ts-nocheck — Why does traffic stand still? For each seed, every few seconds: each car stuck > 45 s is followed
// along its blocker chain to the root, and the root is classified:
//   LINE   the chain ends at a stop line (a queue at a light: spillback if it is long)
//   HERO   the chain ends at the network's car
//   CYCLE  the chain loops (a true deadlock)
//   TRAM   a tram is in the way
//   FREE   the root car is not waiting on anything (a car that won't go: a bug)
// Prints counts per class and the worst spots. npx tsx tools/audit/stalls.ts [min] [seeds] [brain]
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const MIN = Number(process.argv[2] ?? 10), SEEDS = (process.argv[3] ?? '1,2').split(',').map(Number);
const BRAIN = process.argv[4] ?? 'data-raw/champions/PINNED-audit.json';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const bj = JSON.parse(readFileSync(BRAIN, 'utf8')).brain;
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const cls = {}; const spots = {}; let samples = 0, carSamples = 0;
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  // START=next: as the app opens at ?v=next (src/main.ts): trams 180 m apart, two route searches a step, and after the
  // first trip is set the car put on the bastione (HERO_START), 1.1 km from the Castello (tools/audit/start-knots.ts)
  if (process.env.START === 'next') { if (w.trams) w.trams.headway = 180; w.traffic.planBudget = 2; }
  w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
  if (process.env.START === 'next') w.placeHero(-634, -1160, -0.23, 0.97);
  const steps = Math.round(MIN * 60 / STEP);
  for (let k = 0; k < steps; k++) {
    w.step(STEP);
    if (k % Math.round(5 / STEP)) continue;
    samples++;
    const byId = new Map(w.traffic.cars.filter((c) => c.active).map((c) => [c.id, c]));
    for (const c of byId.values()) {
      carSamples++;
      if (c.stuck < 45) continue;
      let x = c, kind = 'FREE', seen = new Set([c.id]);
      for (let n = 0; n < 40; n++) {
        if (!x.blocker) { kind = x.atLine ? 'LINE' : 'FREE'; break; }
        if (x.blocker < 1_000_000) { kind = 'HERO'; break; }
        if (x.blocker >= 16_000_000) { kind = 'TRAM'; break; }
        if (seen.has(x.blocker)) {
          kind = 'CYCLE';
          if (process.env.SHOW && !globalThis.shown) {
            globalThis.shown = true;
            let y = byId.get(x.blocker); const start = y.id;
            console.log(`cycle at t ${w.time.toFixed(0)}:`);
            for (let m = 0; m < 40; m++) {
              const nb = y.blocker === y.cBlocker ? 'pred' : 'lead';
              const st = w.streets, R = y.route; let k = 0; while (k + 1 < R.nodes.length && R.nodeSample[k + 1] <= y.idx) k++;
              const rd = st.roadBetween(R.nodes[k], R.nodes[Math.min(k + 1, R.nodes.length - 1)]);
              const where = `${city.names[st.roadName[rd]] ?? '?'} w${st.roadWidth[rd]} ${st.roadTwoWay[rd] ? 'two-way' : 'one-way'}${R.ring[y.idx] ? ' RING' : ''} bm ${this.beforeMerge ? '' : ''}`;
              console.log(`  #${y.id} (${y.x.toFixed(1)},${y.y.toFixed(1)}) h ${(y.car.h * 57.3).toFixed(0)} v ${y.car.v.toFixed(2)} stuck ${y.stuck.toFixed(0)} lat ${(()=>{const pp={s:0,lat:0,i:0}; y.route.project(y.x,y.y,y.idx,pp); return pp.lat.toFixed(1);})()} aside ${y.aside.toFixed(1)} igF ${y.ignoreFor.toFixed(1)} -> ${y.blocker} ${nb} gap ${y.gap.toFixed(1)} cGap ${y.cGap.toFixed(1)} ign ${y.ignore} left ${(y.route.length - y.progress).toFixed(0)} | ${where}`);
              y = byId.get(y.blocker); if (!y || y.id === start) break;
            }
          }
          break;
        }
        seen.add(x.blocker);
        const nx = byId.get(x.blocker);
        if (!nx) { kind = 'GONE'; break; }
        x = nx;
      }
      cls[kind] = (cls[kind] ?? 0) + 1;
      const key = `${kind} ${Math.round(x.x / 25) * 25},${Math.round(x.y / 25) * 25}`;
      spots[key] = (spots[key] ?? 0) + 1;
    }
  }
}
console.log(`samples ${samples}, car-samples ${carSamples}; stuck>45s car-samples by root:`, cls);
console.log('worst roots:', Object.entries(spots).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k}×${v}`).join('  '));
