// @ts-nocheck — debug: at time T (seed), every standing tram near the hero and what it waits on (hero included)
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const [SEED, T] = process.argv.slice(2).map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, SEED, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
while (w.time < T) w.step(STEP);
const h = w.hero;
for (const t of w.trams.trams) { if (!t.active) continue; const f = t.bodies[0]; if (Math.hypot(f.x - h.x, f.y - h.y) > 160) continue;
  const who = t.waitOn === h.id ? 'HERO' : t.waitOn >= 16000000 ? `TRAM body ${t.waitOn} (tram ${Math.floor(t.waitOn / 16) - 1000000})` : t.waitOn; const o = t.waitOn === h.id ? h : w.traffic.byId.get(t.waitOn);
  const g = o ? (() => { const dx = o.x - f.x, dy = o.y - f.y; return `along ${(dx * Math.cos(f.h) + dy * Math.sin(f.h)).toFixed(1)} side ${(dy * Math.cos(f.h) - dx * Math.sin(f.h)).toFixed(1)}`; })() : '';
  console.log(`tram ${w.trams.trams.indexOf(t)} line ${t.line} way ${w.trams.way[t.line]} dir ${t.dir} front ${f.id} (${f.x.toFixed(1)},${f.y.toFixed(1)}) h${(f.h * 57.3).toFixed(0)} v${t.v.toFixed(1)} dwell ${t.dwell.toFixed(0)} next ${t.nextStop.toFixed(0)} waitOn ${who} for ${t.waitFor.toFixed(0)} ${g} ${o && o !== h ? `| that car v${o.v.toFixed(1)} bl ${o.blocker} cB ${o.cBlocker} atLine ${o.atLine} stuck ${o.stuck.toFixed(0)}` : ''}`);
}
console.log(`hero (${h.x.toFixed(1)},${h.y.toFixed(1)}) h${(h.h * 57.3).toFixed(0)}`);
