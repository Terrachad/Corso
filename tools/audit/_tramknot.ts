// @ts-nocheck — debug: trams waiting long on a car (app world): the car, what it waits on, along the chain
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const BR = process.argv[2] ?? 'data-raw/champions/full-start-1126-2323.json', SEEDS = (process.argv[3] ?? '21,22').split(',').map(Number), MIN = Number(process.argv[4] ?? 15);
const kind = (id) => (id < 1e6 ? 'NET' : id >= 16e6 ? 'tram' : id >= 8e6 ? 'parked' : 'car');
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync(BR, 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
  const said = new Set();
  for (let k = 0; k < Math.round(MIN * 60 / STEP); k++) {
    w.step(STEP);
    if (k % 30) continue;
    for (const t of w.trams.trams) {
      if (!t.active || t.waitFor < 25 || !t.waitOn || t.waitOn >= 16e6) continue;
      const key = `${t.bodies[0].id}:${t.waitOn}`; if (said.has(key)) continue; said.add(key);
      const f = t.bodies[0];
      let s = `seed ${seed} t ${w.time.toFixed(0)} tram at (${f.x.toFixed(0)},${f.y.toFixed(0)}) h ${(f.h * 57.3).toFixed(0)} waits ${t.waitFor.toFixed(0)} s on ${kind(t.waitOn)} ${t.waitOn}; d-hero ${Math.hypot(f.x - w.hero.x, f.y - w.hero.y).toFixed(0)}\n`;
      let id = t.waitOn;
      for (let n = 0; n < 14 && id; n++) {
        if (id < 1e6) { s += `   -> NET v ${w.hero.v.toFixed(1)}\n`; break; }
        if (id >= 16e6) { s += `   -> tram\n`; break; }
        const c = w.traffic.byId.get(id); if (!c) { s += `   -> gone\n`; break; }
        const along = (c.x - f.x) * Math.cos(f.h) + (c.y - f.y) * Math.sin(f.h), side = -(c.x - f.x) * Math.sin(f.h) + (c.y - f.y) * Math.cos(f.h);
        s += `   -> car ${id} at (${c.x.toFixed(0)},${c.y.toFixed(0)}) h ${(c.h * 57.3).toFixed(0)} [tram-rel along ${along.toFixed(1)} side ${side.toFixed(1)}] v ${c.v.toFixed(1)} stuck ${c.stuck.toFixed(0)} atLine ${c.atLine} gap ${c.gap.toFixed(1)} soft ${c.soft} aside ${c.aside.toFixed(1)} onTrack ${w.traffic.onTrack?.(c.x, c.y)} blocker ${kind(c.blocker)} ${c.blocker}\n`;
        id = c.blocker;
      }
      console.log(s);
    }
  }
}
