// @ts-nocheck — why are bends tight? classify each bend that ends up under 4 m
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { Surface } from '../../src/sim/surface';
import { setRouteSurface, Route } from '../../src/sim/route';
import { randomTrip } from '../../src/sim/trips';
import { Rng } from '../../src/sim/rng';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph); setRouteSurface(new Surface(city.asphalt));
const rng = new Rng(7); const b = city.bounds.map((v) => v / 10);
const D = []; (globalThis as any).__RDBG = D;
for (let i = 0; i < 600; i++) randomTrip(st, rng, city.names, { min: 250, max: 900, radius: 1500, bounds: b, minRadius: 0 });
// actual radius of an arc: chord step = R * sweep/steps... recompute R from Rfit/Rcap loop is easier:
const cls = { fitLimited: 0, roadShrunk: 0, noArc: 0, fine: 0 };
const ex = [];
for (const d of D) {
  const R0 = Math.min(d.Rfit, d.Rcap);
  if (!d.ok) { cls.noArc++; if (ex.length < 6) ex.push(d); continue; }
  // estimate final R from chord: steps = ceil(R*phi/0.8), chord = 2R sin(phi/(2 steps))
  let R = R0; while (R >= 2.5) { const steps = Math.max(2, Math.ceil((R * d.phi) / 0.8)); const ch = 2 * R * Math.sin(d.phi / (2 * steps)); if (Math.abs(ch - d.R) < 0.01) break; R *= 0.8; }
  if (R >= 4) cls.fine++; else if (R0 < 4) cls.fitLimited++; else cls.roadShrunk++;
}
console.log(D.length, cls);
for (const d of ex) console.log(JSON.stringify(d, (k, v) => typeof v === 'number' ? +v.toFixed(2) : v));
const fl = D.filter((d) => Math.min(d.Rfit, d.Rcap) < 4 && d.ok).slice(0, 8);
for (const d of fl) console.log('fit', JSON.stringify(d, (k, v) => typeof v === 'number' ? +v.toFixed(2) : v));
