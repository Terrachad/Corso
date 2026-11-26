// @ts-nocheck — debug: whenever the hero has stood for 20 s+, what is around it and what each waits on
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const SEED = Number(process.argv[2] ?? 3), MIN = Number(process.argv[3] ?? 12);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, SEED, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
let shown = 0;
for (let k = 0; k < MIN * 60 / STEP && shown < 6; k++) { w.step(STEP); if (w.time < Number(process.env.FROM ?? 0)) continue;
  const h = w.hero; if (h.still < 20 || k % 300) continue; shown++;
  const hx = Math.cos(h.h), hy = Math.sin(h.h);
  const near = w.traffic.cars.filter((c) => c.active && Math.hypot(c.x - h.x, c.y - h.y) < 30).map((c) => { const dx = c.x - h.x, dy = c.y - h.y; return `id${c.id} f${(dx * hx + dy * hy).toFixed(1)} l${(dy * hx - dx * hy).toFixed(1)} dh${(((c.h - h.h) * 57.3 + 540) % 360 - 180).toFixed(0)} v${c.v.toFixed(1)} st${c.stuck.toFixed(0)} bl${c.blocker}${c.blocker === h.id ? '(HERO)' : ''} cB${c.cBlocker} atLine${c.atLine ? 1 : 0} gF${c.goFirst.toFixed(1)}`; });
  const tr = w.trams.trams.filter((t) => t.active && t.bodies.some((b) => Math.hypot(b.x - h.x, b.y - h.y) < 30)).map((t) => `TRAM v${t.v.toFixed(1)} waitOn ${t.waitOn}${t.waitOn === h.id ? '(HERO)' : ''}`);
  // follow the queue forward from the nearest car ahead of the hero to its root
  let o = null, bd = 1e9; for (const c of w.traffic.cars) { if (!c.active) continue; const dx = c.x - h.x, dy = c.y - h.y, f = dx * hx + dy * hy; if (f > 0 && Math.abs(dy * hx - dx * hy) < 3 && f < bd) { bd = f; o = c; } }
  const chain = []; const seen = new Set();
  while (o && !seen.has(o.id) && chain.length < 25) { seen.add(o.id); chain.push(o); o = o.blocker ? w.traffic.byId.get(o.blocker) : null; }
  const root = chain[chain.length - 1];
  if (process.env.LOOP) for (const o2 of chain) console.log(`     id${o2.id} (${o2.x.toFixed(0)},${o2.y.toFixed(0)}) h${(o2.h * 57.3).toFixed(0)} v${o2.v.toFixed(2)} stuck ${o2.stuck.toFixed(0)} bl ${o2.blocker} cB ${o2.cBlocker} ig ${o2.ignore} igF ${o2.ignoreFor.toFixed(1)} gap ${o2.gap.toFixed(1)} atLine ${o2.atLine} goFirst ${o2.goFirst.toFixed(1)} aside ${o2.aside.toFixed(1)}`);
  const tram = root && root.blocker >= 16000000 ? w.trams.trams.find((t) => t.bodies.some((b) => b.id === root.blocker)) : null;
  console.log(`   chain ${chain.length} cars; root id${root?.id} at (${root?.x.toFixed(0)},${root?.y.toFixed(0)}) v${root?.v.toFixed(1)} st${root?.stuck.toFixed(0)} bl${root?.blocker} cB${root?.cBlocker} atLine${root?.atLine ? 1 : 0} gap${root?.gap?.toFixed(1)} ig${root?.ignore} aside${root?.aside?.toFixed(1)}${tram ? ` TRAM v${tram.v.toFixed(1)} dwell ${tram.dwell.toFixed(0)} waitOn ${tram.waitOn} for ${tram.waitFor.toFixed(0)}` : ''}${seen.has(o?.id) ? ' (LOOP)' : ''}`);
  console.log(`t ${w.time.toFixed(0)} hero (${h.x.toFixed(0)},${h.y.toFixed(0)}) h${(h.h * 57.3).toFixed(0)} still ${h.still.toFixed(0)} stop ${h.stopDist.toFixed(1)} lead ${h.brain.act[0][14].toFixed(2)} corr ${h.brain.act[0][17].toFixed(2)} rays ${Array.from(h.rays).map((r) => r.toFixed(0)).join(',')} blocked ${h.blocked}\n   ${near.join('\n   ')}\n   ${tr.join(' | ')}`);
}
