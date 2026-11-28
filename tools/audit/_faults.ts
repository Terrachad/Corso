// @ts-nocheck — debug: exact geometry of the validation failures valwhy reports (trips in ONLY)
import { readFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
import { tramLines } from '../../src/sim/appSetup';
import { city, streets, makeRunner, validationSet } from '../train-world';
const brain = Brain.fromJSON(JSON.parse(readFileSync(process.argv[2] ?? 'public/brains/milano.json', 'utf8')).brain);
const { run, surface } = makeRunner();
const { routes, seeds } = validationSet();
const polys = tramLines(city.trams);
const segDist = (x, y) => { let best = 1e9; for (const p of polys) for (let k = 0; k + 3 < p.length; k += 2) { const ax = p[k], ay = p[k + 1], bx = p[k + 2], by = p[k + 3]; const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)); best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y)); } return best; };
const vtxDist = (x, y) => { let best = 1e9; for (const p of polys) for (let k = 0; k + 1 < p.length; k += 2) best = Math.min(best, Math.hypot(p[k] - x, p[k + 1] - y)); return best; };
const ONLY = (process.env.ONLY ?? '2,6,10,16,22,26,32').split(',').map(Number);
const pp = { s: 0, lat: 0, i: 0 };
for (const k of ONLY) {
  const r = routes[k];
  run(brain, r, seeds[k], ({ a, obstacles, trams }) => {
    console.log(`#${k} fate ${a.fate} at ${a.x.toFixed(1)},${a.y.toFixed(1)} lateral from lane line ${a.lateral.toFixed(2)} m; route lane offset here ${r.lane?.[a.idx]?.toFixed?.(2) ?? '?'}; car on tracks: ${segDist(a.x, a.y).toFixed(2)} m from a track`);
    obstacles.near(a.x, a.y, 30, (b) => {
      if (b.id === a.id) return;
      r.project(b.x, b.y, a.idx, pp);
      const ahead = pp.s - a.progress;
      if (ahead < -2 || ahead > 30) return;
      const kind = b.id >= 16e6 ? 'tram' : b.id >= 8e6 ? 'parked' : b.id >= 1e6 ? 'car' : 'net';
      if (kind === 'car' && Math.abs(pp.lat) > 3) return;
      const t = kind === 'tram' ? trams.trams.find((t) => t.bodies.includes(b)) : null;
      console.log(`   ${kind} ${b.id} ${ahead.toFixed(1)} m ahead, lateral ${pp.lat.toFixed(2)} m from our lane line, v ${b.v.toFixed(1)}, heading vs ours ${(Math.cos(b.h - a.h)).toFixed(2)}${kind === 'parked' ? `, ${segDist(b.x, b.y).toFixed(2)} m from the nearest track (nearest track POINT ${vtxDist(b.x, b.y).toFixed(1)} m)` : ''}${t ? `, tram line ${t.line} dir ${t.dir} waitOn ${t.waitOn} ${t.waitOn >= 8e6 && t.waitOn < 16e6 ? 'parked' : t.waitOn === a.id ? 'US' : ''}` : ''}`);
      if (t && t.waitOn >= 8e6 && t.waitOn < 16e6) obstacles.near(b.x, b.y, 45, (q) => { if (q.id === t.waitOn) console.log(`      the tram's blocker: parked ${q.id} at ${q.x.toFixed(1)},${q.y.toFixed(1)}, ${segDist(q.x, q.y).toFixed(2)} m from the nearest track (nearest POINT ${vtxDist(q.x, q.y).toFixed(1)} m)`); });
    });
  });
}
