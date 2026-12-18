// The street scene's placing under node: runs the city worker on the map, lays the street kit out by its rules
// (src/render/streetScene.ts) into counting sinks, and says what stands where and what was refused and why.
//   node node_modules/tsx/dist/cli.mjs tools/world/check-street.ts
//   AT=name:x,y;name:x,y  the places counted (60 m round each); OUT=file.json writes every copy (part, x, z, heading)
// The trees' stems and the first kit's own pieces are not there (the page has them), so the page places a little less.
import './pageEnv';
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { Streets } from '../../src/sim/streets';
import { Surface } from '../../src/sim/surface';
import { deckMouths, Decks, withDecks } from '../../src/city/decks';
import { GroundMap } from '../../src/city/groundMap';
import { Footprints, placementRaster } from '../../src/city/placement';
import { streetScene, type StreetData } from '../../src/render/streetScene';
import type { KitSink } from '../../src/render/models/streetKit';

const PLACES: Record<string, [number, number]> = Object.fromEntries((process.env.AT ?? 'magenta:-1000,480;baires:1320,-700;torino:-400,880;brera:-160,10;ticinese:-715,1480;darsena:-1050,1800')
  .split(';').map((s) => { const [n, c] = s.split(':'); const [x, y] = c.split(',').map(Number); return [n, [x, y]]; }));
const g = globalThis as any;
const t0 = performance.now();
let map: any = null;
g.self = {
  postMessage(m: any) {
    if (m.type === 'error') { console.error('worker error', m); process.exit(1); }
    if (m.type === 'map') { map = m.map; return; }
    if (m.type !== 'done' && !m.build) return;
    const b = Object.assign({}, map, m.build ?? m);
    console.log(`worker ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    const streets = new Streets(b.graph), surface = new Surface(b.asphalt);
    deckMouths(surface, b.graph);
    const groundMap = new GroundMap(b.ground);
    const houses = new Footprints(withDecks(b.houses, b.asphalt.deck, new Decks(b.graph), b.asphalt.deckSide, b.deckTop));
    const placeOn = placementRaster(groundMap.raster(surface), houses);
    const data = JSON.parse(readFileSync('public/data/street.json', 'utf8')) as StreetData;
    const copies: [string, number, number, number][] = [];
    const v = new THREE.Vector3(), e = new THREE.Euler();
    const sink: KitSink = { add: (name, mx) => { v.setFromMatrixPosition(mx); e.setFromRotationMatrix(mx, 'YXZ'); copies.push([name, v.x, v.z, e.y]); } };
    const out = { dx: 0, dz: 0, k: -1 };
    const why: Record<string, number> = {};
    const refusedAt: [number, number][] = [];
    const near: Record<string, Record<string, number>> = {};
    const t1 = performance.now();
    const stats = streetScene(streets, placeOn, sink, data, {
      wallOut: (x, z, max) => { const d = houses.wallDist(x, z, max, 0, undefined, out); return Math.abs(d) >= max || out.k < 0 ? null : { x: x - out.dx * d, z: z - out.dz * d, nx: out.dx, nz: out.dz }; },
      walls: b.walls, surfAt: (x, z) => groundMap.surfAt(x, z), busStops: b.furniture.busStops, crossings: b.roadMarks?.crossings,
      note: (reason, x, z) => {
        why[reason] = (why[reason] ?? 0) + 1;
        if (!reason.startsWith('slot') && !reason.startsWith('street')) refusedAt.push([x, z]);
        for (const [n, [px, pz]] of Object.entries(PLACES)) if (Math.hypot(x - px, z - pz) < 60) { const o = (near[n] ??= {}); o[reason] = (o[reason] ?? 0) + 1; }
      },
    });
    console.log(`placing ${(performance.now() - t1).toFixed(0)} ms`, JSON.stringify(stats));
    console.log('refused or passed over, by reason:', JSON.stringify(why));
    const total: Record<string, number> = {};
    for (const c of copies) total[c[0]] = (total[c[0]] ?? 0) + 1;
    console.log('copies:', copies.length, JSON.stringify(total));
    for (const [n, [px, pz]] of Object.entries(PLACES)) {
      const o: Record<string, number> = {};
      for (const c of copies) if (Math.hypot(c[1] - px, c[2] - pz) < 60) o[c[0]] = (o[c[0]] ?? 0) + 1;
      console.log(`${n}: placed ${JSON.stringify(o)}\n   not: ${JSON.stringify(near[n] ?? {})}`);
    }
    // (each copy's two ends, 0.8 m along its heading for what has wheels: on the roadway, or in a house)
    let onRoad = 0, inHouse = 0;
    const LONG = /^(scooter|moto|bicycle|bikemi)/;
    for (const [name, x, z, a] of copies) {
      const h = LONG.test(name) ? 0.8 : 0;
      for (const s of h ? [-1, 0, 1] : [0]) {
        const px = x + Math.cos(a) * h * s, pz = z - Math.sin(a) * h * s;
        if (placeOn.isRoad(px, pz)) { onRoad++; break; }
        if (houses.at(px, pz) >= 0) { inHouse++; break; }
      }
    }
    console.log(`with their ends: on the roadway ${onRoad}, in a house ${inHouse}`);
    // (MAP=x,y: the ground 44 m round a point, 1 m a letter: # house, = roadway, a digit the surface's kind, a letter a copy)
    if (process.env.MAP) {
      const [mx, my] = process.env.MAP.split(',').map(Number);
      for (let z = my - 22; z <= my + 22; z++) {
        let row = '';
        for (let x = mx - 44; x <= mx + 44; x++) {
          const c = copies.find((q) => Math.abs(q[1] - x) < 0.5 && Math.abs(q[2] - z) < 0.5);
          row += c ? c[0][0] : refusedAt.some((q) => Math.abs(q[0] - x) < 0.5 && Math.abs(q[1] - z) < 0.5) ? '!' : houses.at(x, z) >= 0 ? '#' : placeOn.isRoad(x, z) ? '=' : String(groundMap.surfAt(x, z) % 10);
        }
        console.log(row);
      }
    }
    if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(copies.map(([n, x, z, a]) => [n, +x.toFixed(2), +z.toFixed(2), +a.toFixed(2)])));
    process.exit(0);
  },
};
g.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(process.env.MAP_FILE ?? 'public/data/milano.json', 'utf8')) });
await import('../../src/city/build.worker' as string);
g.self.onmessage({ data: { url: 'milano.json', next: true, world: [] } });
