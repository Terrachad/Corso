// @ts-nocheck
// How the lights behave in the app world (Signals, actuated): green lengths, how long a cycle takes, how often a green
// ran to its maximum, crossing-light walk phases, near the network's car.
//   npx tsx tools/audit/lights.ts [minutes] [seeds]        (CARS, TRAMS as the app; SIG_FIXED=1: the old timing)
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const MIN = Number(process.argv[2] ?? 10), SEEDS = (process.argv[3] ?? '21,22').split(',').map(Number);
const greens = [], cycles = [], walks = [];
let atMax = 0, junctionGreens = 0;
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
  for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
  w.begin(a, b);
  const S = w.signals;
  const n = S.ctrlX.length;
  const prevPhase = new Int8Array(n).fill(-1), prevIn = new Float32Array(n), lastGreenStart = new Float64Array(n * 2).fill(-1);
  for (let k = 0; k < Math.round(MIN * 60 / STEP); k++) {
    w.step(STEP);
    const t = k * STEP;
    for (let c = 0; c < n; c++) {
      if (Math.hypot(S.ctrlX[c] - w.hero.x, S.ctrlY[c] - w.hero.y) > 400) { prevPhase[c] = -1; continue; }
      const ph = S.phase[c];
      if (prevPhase[c] === 0 && ph === 1) { if (S.single[c]) continue; greens.push(prevIn[c]); junctionGreens++; if (prevIn[c] >= 44.9) atMax++; }
      if (prevPhase[c] === 2 && ph === 0 && S.single[c]) walks.push(prevIn[c]);
      if (prevPhase[c] !== 0 && ph === 0 && prevPhase[c] !== -1 && !S.single[c]) {
        const key = c * 2 + S.grp[c];
        if (lastGreenStart[key] >= 0) cycles.push(t - lastGreenStart[key]);
        lastGreenStart[key] = t;
      }
      prevPhase[c] = ph; prevIn[c] = S.inPhase[c];
    }
  }
}
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN; };
console.log(`junction greens: ${greens.length}, median ${q(greens, 0.5).toFixed(1)} s (10% ${q(greens, 0.1).toFixed(1)}, 90% ${q(greens, 0.9).toFixed(1)}), ran to the maximum ${(100 * atMax / Math.max(1, junctionGreens)).toFixed(0)}%`);
console.log(`cycle (one group's green to its next): median ${q(cycles, 0.5).toFixed(0)} s (10% ${q(cycles, 0.1).toFixed(0)}, 90% ${q(cycles, 0.9).toFixed(0)})`);
console.log(`crossing lights: ${walks.length} walk phases`);
