// @ts-nocheck — trams against each other: overlapping bodies of two trams, and trams standing face to face
//   npx tsx tools/audit/tramtram.ts [minutes] [seeds]
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const MIN = Number(process.argv[2] ?? 15), SEEDS = (process.argv[3] ?? '1,2,3').split(',').map(Number);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
let overlapPairs = 0, overlapView = 0, faceToFace = 0, tramSec = 0; const ex = [];
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  w.begin(lm.find((l) => l.label.includes('Castello')), lm.find((l) => l.label.includes('Duomo')));
  const touching = new Set(), standing = new Map();
  for (let k = 0; k < MIN * 60 / STEP; k++) { w.step(STEP); if (k % 3) continue;
    const T = w.trams.trams.filter((t) => t.active); tramSec += T.length * STEP * 3;
    for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) {
      let hit = false;
      for (const a of T[i].bodies) for (const b of T[j].bodies) if (Math.hypot(a.x - b.x, a.y - b.y) < 2.4) hit = true;
      const key = `${T[i].bodies[0].id}:${T[j].bodies[0].id}`;
      if (hit && !touching.has(key)) { touching.add(key); overlapPairs++; const f = T[i].bodies[0]; const view = Math.hypot(f.x - w.hero.x, f.y - w.hero.y) < 150; if (view) overlapView++; if (ex.length < 10) ex.push(`seed ${seed} t ${w.time.toFixed(0)} trams ${T[i].bodies[0].id}/${T[j].bodies[0].id} at (${f.x.toFixed(0)},${f.y.toFixed(0)}) v ${T[i].v.toFixed(1)}/${T[j].v.toFixed(1)} headings ${(T[i].bodies[0].h * 57.3).toFixed(0)}/${(T[j].bodies[0].h * 57.3).toFixed(0)} lines ${T[i].line}/${T[j].line} way ${w.trams.way[T[i].line]}/${w.trams.way[T[j].line]}${view ? ' IN VIEW' : ''}`); }
      if (!hit) touching.delete(key);
      // face to face: fronts within 25 m, opposite headings, both standing
      const fi = T[i].bodies[0], fj = T[j].bodies[0];
      if (Math.hypot(fi.x - fj.x, fi.y - fj.y) < 25 && Math.cos(fi.h - fj.h) < -0.7 && T[i].v < 0.2 && T[j].v < 0.2) { const s = (standing.get(key) ?? 0) + STEP * 3; standing.set(key, s); if (Math.abs(s - 30) < STEP * 3) { faceToFace++; if (ex.length < 14) ex.push(`FACE seed ${seed} t ${w.time.toFixed(0)} at (${fi.x.toFixed(0)},${fi.y.toFixed(0)}) lines ${T[i].line}/${T[j].line} way ${w.trams.way[T[i].line]}/${w.trams.way[T[j].line]}`); } } else standing.delete(key);
    }
  }
}
console.log(`tram-hours ${(tramSec / 3600).toFixed(1)}: tram-tram overlaps ${overlapPairs} (${overlapView} in view), face-to-face standoffs over 30 s ${faceToFace}`);
console.log(ex.join('\n'));
