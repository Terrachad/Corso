// @ts-nocheck — debug: every time the hero has stood 15 s, what its sensors see: corridor/lead inputs, the nearest
// parked car and tram, the stop line, and whether those are what it waits for
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const SEEDS = (process.argv[2] ?? '1,2,3,4').split(',').map(Number), MIN = Number(process.argv[3] ?? 8);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
  let shown = 0, lastShown = -1e9;
  for (let k = 0; k < MIN * 60 / STEP && shown < 12; k++) { w.step(STEP);
    const h = w.hero; if (h.still < 10 || w.time - lastShown < 30) continue;
    const hx = Math.cos(h.h), hy = Math.sin(h.h), inp = h.brain.act[0];
    const rel = (x, y) => { const dx = x - h.x, dy = y - h.y; return [dx * hx + dy * hy, dy * hx - dx * hy]; };
    const pk = w.parked.spots.map((s) => [s, ...rel(s.x, s.z)]).filter(([, f, l]) => f > -3 && f < 30 && Math.abs(l) < 5).sort((a, b) => a[1] - b[1]).slice(0, 3).map(([s, f, l]) => `P f${f.toFixed(1)} l${l.toFixed(2)}`);
    const cars = w.traffic.cars.filter((c) => c.active).map((c) => [c, ...rel(c.x, c.y)]).filter(([, f, l]) => f > 0 && f < 30 && Math.abs(l) < 4).sort((a, b) => a[1] - b[1]).slice(0, 2).map(([c, f, l]) => `C f${f.toFixed(1)} l${l.toFixed(2)} v${c.v.toFixed(1)}`);
    const tr = (w.trams?.trams ?? []).filter((t) => t.active).flatMap((t) => t.bodies.map((b) => [t, b, ...rel(b.x, b.y)])).filter(([, , f, l]) => f > -5 && f < 30 && Math.abs(l) < 6).sort((a, b) => a[2] - b[2]).slice(0, 1).map(([t, b, f, l]) => `T f${f.toFixed(1)} l${l.toFixed(2)} v${t.v.toFixed(1)} waitOn ${t.waitOn === h.id ? 'HERO' : t.waitOn}`);
    // only waits with nothing else to explain them: no stop line close, no car ahead in the lane, but a parked car or tram near
    const explained = h.stopDist < 30;
    const odd = pk.length || tr.length || cars.some((c) => Math.abs(Number(c.split(' l')[1].split(' ')[0])) > 1.9);
    if (explained || !odd) continue;
    lastShown = w.time; shown++;
    console.log(`seed ${seed} t ${w.time.toFixed(0)} hero (${h.x.toFixed(0)},${h.y.toFixed(0)}) still ${h.still.toFixed(0)} stop ${h.stopDist.toFixed(1)} lead ${inp[14].toFixed(2)} corr ${inp[17].toFixed(2)} cClose ${inp[18].toFixed(2)} rays ${Array.from(h.rays).map((r) => r.toFixed(1)).join(',')} lat ${h.lateral.toFixed(2)} | ${[...pk, ...cars, ...tr].join(' | ')}`);
  }
}
