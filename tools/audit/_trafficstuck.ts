// @ts-nocheck — debug: traffic cars standing 20 s+ and what they wait for: a parked car, a tram (and where that
// tram is now), a car, a stop line, a predicted path
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const SEEDS = (process.argv[2] ?? '1,2').split(',').map(Number), MIN = Number(process.argv[3] ?? 10);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const tally = {}; const ex = [];
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
  const seen = new Set();
  for (let k = 0; k < MIN * 60 / STEP; k++) { w.step(STEP); if (k % 30) continue;
    for (const c of w.traffic.cars) {
      if (!c.active || c.stuck < 20 || seen.has(c.id)) continue;
      const near = Math.hypot(c.x - w.hero.x, c.y - w.hero.y) < 150;
      let kind;
      const b = c.blocker;
      if (b >= 8_000_000 && b < 9_000_000) kind = 'parked car';
      else if (b >= 16_000_000) {
        const t = w.trams.trams.find((t) => t.bodies.some((x) => x.id === b));
        const body = t?.bodies.find((x) => x.id === b);
        const d = body ? Math.hypot(body.x - c.x, body.y - c.y) : 999;
        kind = `tram (${t?.v > 0.3 ? 'moving' : 'standing'}, body ${d.toFixed(0)} m away${d > 12 ? ' GONE' : ''})`;
      } else if (c.atLine) kind = 'stop line';
      else if (b && b < 1_000_000) kind = 'hero';
      else if (b) kind = c.blocker === c.cBlocker ? 'predicted path of a car' : 'car';
      else kind = `nothing (gap ${c.gap?.toFixed(1)}, v0 ${c.v0?.toFixed(1)}, cGap ${c.cGap?.toFixed?.(1)})`;
      const key = kind.replace(/\d+ m away/, 'N m away').replace(/\(gap .*\)/, '') + (near ? ' [in view]' : '');
      tally[key] = (tally[key] ?? 0) + 1; seen.add(c.id);
      if (ex.length < 14 && (kind.startsWith('parked') || kind.includes('GONE') || kind.startsWith('nothing'))) ex.push(`seed ${seed} t ${w.time.toFixed(0)} car ${c.id} at (${c.x.toFixed(0)},${c.y.toFixed(0)}) waits on ${kind} bl ${b} cB ${c.cBlocker} ig ${c.ignore} aside ${c.aside.toFixed(2)}${near ? ' IN VIEW' : ''}`);
    }
  }
}
console.log(Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${String(v).padStart(4)}  ${k}`).join('\n'));
console.log(ex.join('\n'));
