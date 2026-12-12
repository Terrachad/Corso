// The parked cars a trip's lane line runs into (the crash test's two circles a car touch), with their kind (a kerbside
// car or one of a deck's car park), their level, and the route's ground and level where it passes them.
//   <session env> node node_modules/tsx/dist/cli.mjs tools/audit/simworld-parkedlane.ts
import { city, surface } from '../train-world';
import { parkingSpots, carParkSpots } from '../../src/sim/parking';
import { Decks } from '../../src/city/decks';
import { tramLines } from '../../src/sim/appSetup';
import { st, loadTrips, roadName, placeName } from './simworld-lib';

const carDecks = new Decks(city.graph);
const cross: number[] = [];
for (let i = 0; i < city.furniture.crossings.length; i += 2) { const n = city.furniture.crossings[i]; cross.push(st.x[n], st.y[n]); }
const spots = [...parkingSpots(st, surface, tramLines(city.trams), cross), ...carParkSpots(city.asphalt.deckBays ?? [], (x, z) => carDecks.heightAt(x, z, Decks.REACH))];
const grid = new Map<number, number[]>();
const gk = (x: number, y: number) => (Math.floor(x / 10) + 4096) * 8192 + Math.floor(y / 10) + 4096;
spots.forEach((sp, i) => { const k = gk(sp.x, sp.z); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i); });
const { recs, routes } = loadTrips();
const p = { x: 0, y: 0 }, q = { x: 0, y: 0 };
const seen = new Map<number, number>();
let passes = 0;
routes.forEach((r, ti) => {
  if (recs[ti].kind !== 'tight' && recs[ti].kind !== 'plain') return;
  for (let s = 0; s < r.length; s += 1) {
    r.at(s, p); r.at(Math.min(r.length, s + 0.5), q);
    const h = Math.atan2(q.y - p.y, q.x - p.x), ax = Math.cos(h) * 1.15, ay = Math.sin(h) * 1.15;
    const near: number[] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) near.push(...(grid.get(gk(p.x + a * 10, p.y + b * 10)) ?? []));
    near.forEach((i) => {
      const sp = spots[i];
      if (Math.abs(sp.x - p.x) > 5 || Math.abs(sp.z - p.y) > 5) return;
      const bx = Math.cos(sp.h) * 1.15, by = Math.sin(sp.h) * 1.15;
      let hit = false;
      for (const a of [-1, 1]) for (const b of [-1, 1]) { const dx = p.x + ax * a - (sp.x + bx * b), dy = p.y + ay * a - (sp.z + by * b); if (dx * dx + dy * dy < 4 * 1.05 * 1.05 * 0.81) hit = true; }
      if (!hit || seen.has(i * 100000 + ti)) return;
      seen.set(i * 100000 + ti, 1); passes++;
      const k = r.nodeAhead(s, 0), rd = k > 0 ? st.roadBetween(r.nodes[k - 1], r.nodes[k]) : -1;
      console.log(`trip ${ti}: spot ${i} at ${sp.x.toFixed(1)},${sp.z.toFixed(1)} ${sp.park ? 'car park' : 'kerbside'} level ${sp.lvl ?? 0}; route at s ${s.toFixed(0)} on ${r.on[r.sampleAt(s)]} level ${st.levelAt(r, s, p.x, p.y)} z ${r.zAt(s).toFixed(1)} ${roadName(rd)} (${placeName(p.x, p.y)})`);
    });
  }
});
console.log(`${passes} trip passes run into a parked car`);
