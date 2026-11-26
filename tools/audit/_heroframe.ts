// @ts-nocheck — debug: the hero's inputs every 2 s over a time window (seed, from, to)
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const [SEED, T0, T1] = process.argv.slice(2).map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, SEED, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
let next = T0;
while (w.time < T1) { w.step(STEP); if (w.time < next) continue; next += 2;
  const h = w.hero, hx = Math.cos(h.h), hy = Math.sin(h.h), inp = h.brain.act[0], out = h.brain.act[h.brain.act.length - 1];
  const rel = (x, y) => { const dx = x - h.x, dy = y - h.y; return [dx * hx + dy * hy, dy * hx - dx * hy]; };
  const objs = [];
  w.obstacles.near(h.x, h.y, 8, (b) => { if (b.id === h.id) return; const [f, l] = rel(b.x, b.y); const kind = b.id >= 16000000 ? 'T' : b.id >= 8000000 ? 'P' : 'C'; objs.push(`${kind}${b.id % 100} f${f.toFixed(1)} l${l.toFixed(1)} dh${(((b.h - h.h) * 57.3 + 540) % 360 - 180).toFixed(0)} v${(b.v ?? 0).toFixed(1)}`); });
  if (process.env.NEAR) { console.log(`t ${w.time.toFixed(0)} (${h.x.toFixed(1)},${h.y.toFixed(1)}) h${(h.h * 57.3).toFixed(0)} v${h.v.toFixed(1)} thr ${out[1].toFixed(2)} steer ${out[0].toFixed(2)} lead ${inp[14].toFixed(2)} corr ${inp[17].toFixed(2)} rays ${Array.from(h.rays).map((r) => r.toFixed(1)).join(',')} lat ${h.lateral.toFixed(2)} | ${objs.join(' | ')}`); continue; }
  for (const c of w.traffic.cars) if (c.active) { const [f, l] = rel(c.x, c.y); if (f > 0 && f < 32 && Math.abs(l) < 3) objs.push(`C f${f.toFixed(1)} l${l.toFixed(1)} v${c.v.toFixed(1)}`); }
  for (const s of w.parked.spots) { const [f, l] = rel(s.x, s.z); if (f > -2 && f < 32 && Math.abs(l) < 3.5) objs.push(`P f${f.toFixed(1)} l${l.toFixed(1)}`); }
  console.log(`t ${w.time.toFixed(0)} (${h.x.toFixed(0)},${h.y.toFixed(0)}) v${h.v.toFixed(1)} thr ${out[1].toFixed(2)} still ${h.still.toFixed(0)} idle ${h.idle.toFixed(0)} blocked ${h.blocked ? 1 : 0} stop ${h.stopDist === Infinity ? '-' : h.stopDist.toFixed(0)} lead ${inp[14].toFixed(2)} corr ${inp[17].toFixed(2)}/${inp[18].toFixed(2)} rays ${Array.from(h.rays).map((r) => r.toFixed(0)).join(',')} | ${objs.slice(0, 5).join(' | ')}`);
}
