// @ts-nocheck — debug: Evolve mode headless: how ghosts end (crash/stall) and what is around them then
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, Number(process.argv[2] ?? 3), city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
w.setMode('evolve');
const tally = {}; const was = new Map(); const ex = [];
const what = (a) => {
  const hx = Math.cos(a.h), hy = Math.sin(a.h); let best = null;
  const consider = (kind, x, y, extra = '') => { const dx = x - a.x, dy = y - a.y, f = dx * hx + dy * hy, l = dy * hx - dx * hy; if (f > -3 && f < 12 && Math.abs(l) < 3.5 && (!best || Math.hypot(dx, dy) < best.d)) best = { kind, d: Math.hypot(dx, dy), f, l, extra }; };
  for (const s of w.parked.spots) if (Math.abs(s.x - a.x) < 15 && Math.abs(s.z - a.y) < 15) consider('parked', s.x, s.z);
  for (const c of w.traffic.cars) if (c.active && Math.abs(c.x - a.x) < 15 && Math.abs(c.y - a.y) < 15) consider('car', c.x, c.y, ` v${c.v.toFixed(1)}`);
  for (const t of w.trams?.trams ?? []) if (t.active) for (const b of t.bodies) if (Math.abs(b.x - a.x) < 15 && Math.abs(b.y - a.y) < 15) consider('tram', b.x, b.y, ` v${t.v.toFixed(1)}`);
  return best ? `${best.kind} f${best.f.toFixed(1)} l${best.l.toFixed(1)}${best.extra}` : 'nothing near';
};
const names = ['drive', 'arrived', 'crashed', 'stalled', 'offroute', 'red'];
let gens = 0;
for (let k = 0; k < 12 * 60 / STEP; k++) {
  const g0 = w.generation; w.step(STEP); if (w.generation !== g0) { gens++; was.clear(); continue; }
  for (const a of w.population) {
    if (was.get(a) === a.fate) continue; const prev = was.get(a); was.set(a, a.fate);
    if (prev === undefined || a.fate === 0) continue;
    const key = `${names[a.fate]}: ${what(a).split(' ')[0]}`; tally[key] = (tally[key] ?? 0) + 1;
    if (ex.length < 16 && /parked|tram/.test(key)) ex.push(`gen ${w.generation} ${names[a.fate]} at (${a.x.toFixed(0)},${a.y.toFixed(0)}) v${a.v.toFixed(1)} lat ${a.lateral.toFixed(2)} | ${what(a)} | corr ${a.brain.act[0][17].toFixed(2)} lead ${a.brain.act[0][14].toFixed(2)}`);
  }
}
console.log(`generations ${gens}`); console.log(Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${String(v).padStart(4)}  ${k}`).join('\n')); console.log(ex.join('\n'));
