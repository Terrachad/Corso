// The whole map, checked: every lane a car can follow and everything placed in the city, against everything it must
// not overlap. Exhaustive, not sampled.
//   node node_modules/tsx/dist/cli.mjs tools/world/check-map.ts      (MAP_FILE=<city file> to check another build)
//
//  - Lanes: every allowed turn a -> v -> b at every node (one-way streets, turn bans; no U-turns), as the lane line a
//    car follows (Route, with one more node of the most straight-on street before and after, so each bend shares
//    its straights as it does on a trip), swept with the car's body from the middle of a -> v to the middle of
//    v -> b, every 0.5 m. Flagged: a corner off the asphalt (training counts it a crash), the body in a building
//    that stands on the ground (raised ones apart, and a passage through one: src/city/passages.ts; in a passage, off
//    its floor: lane.passageWall), the body on a
//    parked car (a collision), the asphalt drawn as something else.
//  - Buildings: ground-standing footprints on the visible asphalt (1 m2 or more; a passage's floor apart), roads drawn
//    through them.
//  - What is placed: the city's worker run headless (the single trees as the page gets them), then the page's own
//    placers called in the order main.ts calls them (furniture, tram overhead, lamps, tree rows, street life),
//    with the street kit's batches recording each part. Feet in houses, crowns, arms and spans into walls at their
//    height, anything on a lane's swept path, parked cars in houses or on a lane or a track.
//  - Heights (src/sim/ground.ts, src/city/lift.ts), when the map has a ground: every triangle of the ground, the
//    pavements, kerbs and tram beds on the field (none cutting through it, none off it), every wall of every drawn
//    house reaching the ground or a surface at its foot (none floating), and the decks over the streets that pass
//    under them no lower than they were built over level ground.
// Writes review/map-check.json and review/map-check.png (the map at 2 m a pixel, a dot per finding).
import './pageEnv';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import * as THREE from 'three';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp, tramLines } from '../../src/sim/appSetup';
import { Route } from '../../src/sim/route';
import { Surface } from '../../src/sim/surface';
import { CAR, bodyOnRoad } from '../../src/sim/vehicle';
import { PARKED_L, PARKED_W } from '../../src/sim/parking';
import { GroundMap } from '../../src/city/groundMap';
import { Footprints, GROUND_CLEAR, EAVE, FOREST_CROWNS, FOREST_SPECIES, forestKind, forestTurn, forestStretch, crownDisc, TREE_FOOT, PART_FOOT, CLASSIC_REACH, type Crown } from '../../src/city/placement';
import { crownExtent } from '../../src/render/cardTrees';
import { StreetFurniture } from '../../src/render/streetFurniture';
import { tramOverhead } from '../../src/render/tramWires';
import { streetLamps } from '../../src/render/nightLights';
import { avenueTrees } from '../../src/render/avenueTrees';
import { streetLife, mappedEdicole } from '../../src/render/streetLife';
import { TALL, KERB } from '../../src/render/models/streetKit';
import { placementRaster } from '../../src/city/placement';
import { Decks, withDecks } from '../../src/city/decks';
import { ON_STREET as ON_STREET_ONLY, ON_DECK, ON_BOTH } from '../../src/sim/surface';
import { levelsMeet, LEVEL } from '../../src/sim/decks';
import { passageFloors, inPassage } from '../../src/city/passages';
import { lift } from '../../src/city/lift';
import { plinthStats } from '../../src/city/buildingsNext';

const t0 = performance.now();
const secs = () => ((performance.now() - t0) / 1000).toFixed(1);
const MAP = process.env.MAP_FILE ?? 'public/data/milano.json';
const OUT = process.env.OUT ?? 'review/map-check';
const readCity = () => JSON.parse(readFileSync(MAP, 'utf8'));
const city = readCity();

// ------------------------------------------------------------------ the city's worker, headless
const g = globalThis as any;
const runWorker = async (only: string) => new Promise<any>((done, fail) => {
  g.self.postMessage = (m: any) => {
    if (m.type === 'error') fail(new Error(m.message));
    else if (m.type === 'done') done(m.build);
  };
  g.self.onmessage({ data: { url: 'milano.json', next: true, only, world: [] } });
});
g.self = { postMessage() {} };
g.fetch = async () => ({ ok: true, json: async () => readCity() });
await import('../../src/city/build.worker' as string);
const built = await runWorker('buildings');
// (the trees are a share of their own where the build is shared: the roofs took their place beside the houses)
const planted = await runWorker('trees');
Object.assign(built, { trees: planted.trees, streetTrees: planted.streetTrees });
Object.assign(built.stats, planted.stats);
const houseLift = { ...plinthStats };
const ground = await runWorker('ground');
const paved = await runWorker('pavement');
console.log(`worker: ${secs()} s`);

// ------------------------------------------------------------------ the world, as the app builds it
const lm = city.landmarks.map(([label, x, y]: [string, number, number]) => ({ label, x: x / 10, y: y / 10 }));
const world = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain)!, lm, 1, city.bounds.map((v: number) => v / 10));
setupLikeApp(world, city.trams);
const st = world.streets, sf = world.surface;
/** the asphalt that is drawn (the tunnels' surface is driven, not seen) */
const seen = new Surface({ coords: city.asphalt.coords, rings: city.asphalt.rings });
/** the houses (for the lanes: a car on a deck passes over the houses lower than it) */
const fp = new Footprints(city.buildings);
/** the passages through houses, by house: their floors are street (the city draws the house open over them) */
const passages = passageFloors(city);
/** (the map's points are whole decimetres: a passage's floor and the house's outline lie a few centimetres apart) */
const PASSAGE_TOL = 0.05;
/** the houses and the decks as solids, as the app places its trees, lamps and poles (src/city/decks.ts withDecks) */
const decks = new Decks(city.graph);
const fpPlace = new Footprints(withDecks(city.buildings, city.asphalt.deck, decks, city.asphalt.deckSide));
const groundMap = new GroundMap(ground.ground);
const names: string[] = city.names;
console.log(`world: ${secs()} s`);

// ------------------------------------------------------------------ findings
interface Item { cat: string; x: number; z: number; v?: number; note?: string }
const items: Item[] = [];
const flagAt = (cat: string, x: number, z: number, v?: number, note?: string) => items.push({ cat, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, v: v === undefined ? undefined : Math.round(v * 100) / 100, note });
const flag = flagAt;
const counts: Record<string, number> = {};
const count = (k: string, n = 1) => { counts[k] = (counts[k] ?? 0) + n; };

// ------------------------------------------------------------------ the lane raster (every car body swept along every lane)
const RES = 0.5;
const B = city.bounds.map((v: number) => v / 10);
const LX0 = B[0] - 50, LZ0 = B[1] - 50, LW = Math.ceil((B[2] - B[0] + 100) / RES), LH = Math.ceil((B[3] - B[1] + 100) / RES);
const laneBits = new Uint32Array(Math.ceil((LW * LH) / 32));
const markLane = (x: number, z: number) => {
  const c = Math.floor((x - LX0) / RES), r = Math.floor((z - LZ0) / RES);
  if (c < 0 || r < 0 || c >= LW || r >= LH) return;
  const i = r * LW + c; laneBits[i >>> 5] |= 1 << (i & 31);
};
const onLane = (x: number, z: number) => {
  const c = Math.floor((x - LX0) / RES), r = Math.floor((z - LZ0) / RES);
  if (c < 0 || r < 0 || c >= LW || r >= LH) return false;
  const i = r * LW + c; return (laneBits[i >>> 5] & (1 << (i & 31))) !== 0;
};
const discOnLane = (x: number, z: number, r: number) => {
  if (onLane(x, z)) return true;
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; if (onLane(x + Math.cos(a) * r, z + Math.sin(a) * r)) return true; }
  return false;
};

// ------------------------------------------------------------------ heights: what stands on the ground stands on it
const heights: Record<string, number | string> = {};
if (lift.any) {
  const G = lift.ground;
  // the field over the map's box, every 4 m (m over the datum; the datum's own height over the sea: G.base)
  let lo = Infinity, hi = -Infinity, loAt = [0, 0], hiAt = [0, 0];
  for (let z = B[1]; z <= B[3]; z += 4) for (let x = B[0]; x <= B[2]; x += 4) {
    const h = G.at(x, z);
    if (h < lo) { lo = h; loAt = [x, z]; }
    if (h > hi) { hi = h; hiAt = [x, z]; }
  }
  Object.assign(heights, { source: G.source + (G.sample ? ' (sample)' : ''), datum: +G.base.toFixed(2), low: +(G.base + lo).toFixed(2), high: +(G.base + hi).toFixed(2), range: +(hi - lo).toFixed(2), lowAt: loAt.map(Math.round).join(','), highAt: hiAt.map(Math.round).join(','), leaves: G.count() });
  // a layer laid on the field: every vertex `lo..hi` m over the ground (on a deck, over its base), and every
  // triangle that is not a face (a kerb's, a bed's) running with the ground: its middle as far over the ground as its
  // corners are on average, to 2 cm
  const onField = (name: string, m: { position: Float32Array; index: Uint32Array | Uint16Array } | undefined, vlo: number, vhi: number) => {
    if (!m) return;
    const P = m.position, I = m.index, n = P.length / 3, d = new Float32Array(n);
    let off = 0, cut = 0, worstCut = 0, worstOff = 0;
    for (let i = 0; i < n; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      const deck = lift.decks?.reaches(x, z) && y - G.at(x, z) > 0.3;
      d[i] = y - (deck ? lift.decks!.baseAt(x, z) : G.at(x, z));
      if (!deck && (d[i] < vlo || d[i] > vhi)) { off++; const e = d[i] < vlo ? vlo - d[i] : d[i] - vhi; if (e > worstOff) worstOff = e; if (off <= 200) flag(`height.${name}Off`, x, z, e); }
    }
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c = I[t + 2];
      const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2], cx = P[c * 3], cy = P[c * 3 + 1], cz = P[c * 3 + 2];
      // (a face: its plan has no area)
      const area = Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) / 2;
      if (area < 0.02) continue;
      const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3, mz = (az + bz + cz) / 3;
      if (lift.decks?.reaches(mx, mz) && my - G.at(mx, mz) > 0.3) continue;
      const e = Math.abs(my - G.at(mx, mz) - (d[a] + d[b] + d[c]) / 3);
      if (e > 0.02) { cut++; if (e > worstCut) worstCut = e; if (cut <= 200) flag(`height.${name}Cuts`, mx, mz, e); }
    }
    heights[`${name} vertices off the field`] = off;
    heights[`${name} triangles cutting the field`] = cut;
    if (off) heights[`${name} worst off (m)`] = +worstOff.toFixed(3);
    if (cut) heights[`${name} worst cut (m)`] = +worstCut.toFixed(3);
  };
  onField('ground', ground.ground, -0.05, 0.4);
  const pv = paved.pavement;
  if (pv) for (const name of ['pave', 'kerb', 'bed', 'bedApron'] as const) onField(name, pv[name], -0.05, 0.45);
  // houses: every wall of every drawn house, its foot against the ground under it (every half metre along it). A
  // foot over the ground stands on something only where a surface faces up at its height there (a platform under a
  // roof's posts, a floor); otherwise the house floats there. Walls over 1.5 m are passages, arcades and the like
  const CELL = 0.5, foot = new Map<number, number>();
  const cellOf = (x: number, z: number) => (Math.floor(x / CELL) + 20000) * 40000 + Math.floor(z / CELL) + 20000;
  const lowest = (k: number, y: number) => { const o = foot.get(k); if (o === undefined || y < o) foot.set(k, y); };
  for (const c of built.buildings) {
    const P = c.position, Nn = c.normal, I = c.index;
    for (let t = 0; t < I.length; t += 3) {
      const v = [I[t], I[t + 1], I[t + 2]];
      if (Math.abs(Nn[v[0] * 3 + 1]) > 0.2) continue;
      v.sort((p, q) => P[p * 3 + 1] - P[q * 3 + 1]);
      const a = v[0], b = v[1];
      if (P[b * 3 + 1] - P[a * 3 + 1] > 0.02) { lowest(cellOf(P[a * 3], P[a * 3 + 2]), P[a * 3 + 1]); continue; }
      const ax = P[a * 3], az = P[a * 3 + 2], bx = P[b * 3], bz = P[b * 3 + 2], ay = P[a * 3 + 1], by = P[b * 3 + 1];
      const m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL / 2)));
      for (let q = 0; q <= m; q++) lowest(cellOf(ax + ((bx - ax) * q) / m, az + ((bz - az) * q) / m), ay + ((by - ay) * q) / m);
    }
  }
  const over = new Map<number, number>();
  for (const [k, y] of foot) {
    const x = (Math.floor(k / 40000) - 20000 + 0.5) * CELL, z = ((k % 40000) - 20000 + 0.5) * CELL, d = y - G.at(x, z);
    if (d > 0.05 && d <= 1.5) over.set(k, y);
  }
  // (what faces up under such a foot, at its height: the foot stands on it)
  for (const c of built.buildings) {
    const P = c.position, Nn = c.normal, I = c.index;
    for (let t = 0; t < I.length; t += 3) {
      const i0 = I[t], i1 = I[t + 1], i2 = I[t + 2];
      if (Nn[i0 * 3 + 1] < 0.7) continue;
      const x0 = Math.min(P[i0 * 3], P[i1 * 3], P[i2 * 3]), x1 = Math.max(P[i0 * 3], P[i1 * 3], P[i2 * 3]), z0 = Math.min(P[i0 * 3 + 2], P[i1 * 3 + 2], P[i2 * 3 + 2]), z1 = Math.max(P[i0 * 3 + 2], P[i1 * 3 + 2], P[i2 * 3 + 2]);
      if (P[i0 * 3 + 1] - G.at(P[i0 * 3], P[i0 * 3 + 2]) > 2) continue;
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = (cx + 20000) * 40000 + cz + 20000, fy = over.get(k);
        if (fy === undefined) continue;
        // (the face's height at the cell's middle, or its nearest corner's for a cell it only touches)
        const px = (cx + 0.5) * CELL, pz = (cz + 0.5) * CELL;
        const ax = P[i0 * 3], az = P[i0 * 3 + 2], bx = P[i1 * 3], bz = P[i1 * 3 + 2], qx = P[i2 * 3], qz = P[i2 * 3 + 2];
        const det = (bz - qz) * (ax - qx) + (qx - bx) * (az - qz);
        if (Math.abs(det) < 1e-9) continue;
        let w0 = ((bz - qz) * (px - qx) + (qx - bx) * (pz - qz)) / det, w1 = ((qz - az) * (px - qx) + (ax - qx) * (pz - qz)) / det;
        w0 = Math.max(0, Math.min(1, w0)); w1 = Math.max(0, Math.min(1 - w0, w1));
        const y = P[i0 * 3 + 1] * w0 + P[i1 * 3 + 1] * w1 + P[i2 * 3 + 1] * (1 - w0 - w1);
        if (Math.abs(y - fy) <= 0.06) over.delete(k);
      }
    }
  }
  let floating = 0, worstFloat = 0;
  const bands = [0.05, 0.1, 0.3, 1], inBand = [0, 0, 0, 0];
  for (const [k, y] of over) {
    const x = (Math.floor(k / 40000) - 20000 + 0.5) * CELL, z = ((k % 40000) - 20000 + 0.5) * CELL, d = y - G.at(x, z);
    floating++; worstFloat = Math.max(worstFloat, d);
    for (let b = bands.length - 1; b >= 0; b--) if (d > bands[b]) { inBand[b]++; break; }
    if (floating <= 400) flag('height.houseFloats', x, z, d);
  }
  Object.assign(heights, { houses: houseLift.houses, 'houses on a plinth': houseLift.plinths, 'houses following a slope': houseLift.tilted, 'tallest plinth (m)': +houseLift.tallest.toFixed(2), 'plinths over 1 m': houseLift.over1m,
    'wall feet floating (half-metre cells)': floating, 'floating 5-10 cm, 10-30 cm, 30 cm-1 m, 1-1.5 m': inBand.join(', ') });
  if (floating) heights['worst float (m)'] = +worstFloat.toFixed(3);
  // the decks: built over level ground at their feet, each now stands on its feet's ground (src/city/decks.ts
  // setGround). Where a street passes under one, the ground there may stand higher than its feet: the clearance lost
  let squeezed = 0, worstSqueeze = 0, deckM = 0;
  if (lift.decks) for (const [ax, az, bx, bz, ha, hb] of lift.decks.segments()) {
    const L2 = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L2 / 2));
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n, hz = ha + ((hb - ha) * k) / n;
      if (hz < 2.5 || !seen.isRoad(x, z)) continue;
      deckM += L2 / n;
      const lost = G.at(x, z) - lift.decks.baseAt(x, z);
      if (lost > 0.3) { squeezed++; worstSqueeze = Math.max(worstSqueeze, lost); flag('height.deckSqueezed', x, z, lost); }
    }
  }
  Object.assign(heights, { 'deck metres over a street': Math.round(deckM), 'deck points 30 cm lower over the street than built': squeezed });
  if (squeezed) heights['worst clearance lost (m)'] = +worstSqueeze.toFixed(2);
  for (const [k, v] of Object.entries({ ...built.stats, ...ground.stats, ...paved.stats })) if (k.startsWith('draped.')) heights[`triangles added, ${k.slice(7)}`] = v as number;
  console.log('\nheights:', JSON.stringify(heights, null, 1));
} else console.log('\nheights: the map has no ground (level)');
// ------------------------------------------------------------------ parked cars, for the lane sweep's collisions
const spots = world.parked?.spots ?? [];
const parkedGrid = new Map<number, number[]>();
const pk = (x: number, z: number) => (Math.floor(x / 10) + 4096) * 8192 + (Math.floor(z / 10) + 4096);
spots.forEach((s, i) => { const k = pk(s.x, s.z); let l = parkedGrid.get(k); if (!l) parkedGrid.set(k, (l = [])); l.push(i); });
/** the parked car a car at (x, z) heading h would touch, by the simulation's own test (two circles each), or -1 */
const R2 = 4 * 1.05 * 1.05 * 0.81, OFF = 1.15;
const hitParked = (x: number, z: number, h: number, lvl: number = LEVEL.street) => {
  const ax = Math.cos(h) * OFF, az = Math.sin(h) * OFF;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const l = parkedGrid.get(pk(x + i * 10, z + j * 10));
    if (l) for (const n of l) {
      const b = spots[n], bx = Math.cos(b.h) * OFF, bz = Math.sin(b.h) * OFF;
      if (!levelsMeet(b.lvl ?? LEVEL.street, lvl)) continue;
      for (let s = -1; s <= 1; s += 2) for (let t = -1; t <= 1; t += 2) { const dx = x + ax * s - (b.x + bx * t), dz = z + az * s - (b.z + bz * t); if (dx * dx + dz * dz < R2) return n; }
    }
  }
  return -1;
};

// ------------------------------------------------------------------ lanes
{
  const N = st.count;
  const inOff = new Int32Array(N + 1);
  for (let e = 0; e < st.adj.length; e++) inOff[st.adj[e] + 1]++;
  for (let i = 0; i < N; i++) inOff[i + 1] += inOff[i];
  const inE = new Int32Array(st.adj.length), fillAt = inOff.slice(0, N);
  for (let e = 0; e < st.adj.length; e++) inE[fillAt[st.adj[e]]++] = e;
  const edgeOf = (a: number, b: number) => { for (let e = st.off[a]; e < st.off[a + 1]; e++) if (st.adj[e] === b) return e; return -1; };
  const cos = (a: number, b: number, c: number) => {
    const ux = st.x[b] - st.x[a], uy = st.y[b] - st.y[a], vx = st.x[c] - st.x[b], vy = st.y[c] - st.y[b];
    return (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1);
  };
  // the street most straight on, one node before a (into a -> v) and after b (out of v -> b)
  const before = (a: number, v: number) => {
    let best = -1, bc = -2;
    const r = st.edgeRoad[edgeOf(a, v)];
    for (let ii = inOff[a]; ii < inOff[a + 1]; ii++) { const e = inE[ii], p = st.edgeFrom[e]; if (p === v || !st.turnAllowed(st.edgeRoad[e], a, r)) continue; const c = cos(p, a, v); if (c > bc) { bc = c; best = p; } }
    return best;
  };
  const after = (v: number, b: number) => {
    let best = -1, bc = -2;
    const r = st.edgeRoad[edgeOf(v, b)];
    for (let e = st.off[b]; e < st.off[b + 1]; e++) { const n = st.adj[e]; if (n === v || !st.turnAllowed(r, b, st.edgeRoad[e])) continue; const c = cos(v, b, n); if (c > bc) { bc = c; best = n; } }
    return best;
  };
  const hl = CAR.length / 2 - 0.15, hw = CAR.width / 2 - 0.1;
  const HL = CAR.length / 2, HW = CAR.width / 2;
  // (the streets at each node, either way)
  /** a way on from node b other than back where the turn came from (`label` a>v>b or a>v|): a dead end has none */
  const onward = (b: number, label: string) => {
    const ids = label.split(/[>|]/).filter(Boolean).map(Number), v = ids[ids.indexOf(b) - 1] ?? -1;
    const rIn = v >= 0 ? st.roadBetween(v, b) : -1;
    for (let e = st.off[b]; e < st.off[b + 1]; e++) if (st.adj[e] !== v && st.turnAllowed(rIn, b, st.edgeRoad[e])) return true;
    return false;
  };
  /** a node a car reaches only from v (a dead end, seen from v) */
  const deadEnd = (a: number, v: number) => { for (let ii = inOff[a]; ii < inOff[a + 1]; ii++) if (st.edgeFrom[inE[ii]] !== v) return false; return true; };
  const deg = new Uint16Array(N);
  for (let i = 0; i < st.segA.length; i++) { deg[st.segA[i]]++; deg[st.segB[i]]++; }
  const p = { x: 0, y: 0 }, q = { x: 0, y: 0 };
  // (trips stay 25 m inside the map's edge, src/sim/trips.ts: what lies beyond is counted apart)
  const TRIP = [B[0] + 25, B[1] + 25, B[2] - 25, B[3] - 25];
  const inTrips = (x: number, z: number) => x > TRIP[0] && x < TRIP[2] && z > TRIP[1] && z < TRIP[3];
  /** sweep a route from arc length s1 to s2; `road(s)`: the road under that stretch */
  const sweep = (r: Route, s1: number, s2: number, roadAt: (s: number) => number, label: string, into = -1) => {
    let off = false, inB = false, raised = false, drawn = false, park = false, inW = false;
    // (never driven by a trip, so listed apart: a bend tighter than 3.5 m, which training's trips have none of
    // (src/sim/trips.ts) and the planner goes round (src/sim/world.ts DRIVABLE); and a turn into a street a car can't
    // leave without a U-turn, where no trip ends (its goal is a through node) and none turns back)
    const untaken = r.minRadius < 3.5 || (into >= 0 && !onward(into, label));
    const flag = (cat: string, x: number, z: number, v?: number, note?: string) => flagAt(!inTrips(x, z) ? `${cat}.edge` : untaken && cat.startsWith('lane.') ? `${cat}.untaken` : cat, x, z, v, note);
    for (let s = s1; s <= s2 + 1e-6; s += RES) {
      // (the pose Route.bodyAt takes: on the line, facing the point half a metre on)
      r.at(s, p); r.at(Math.min(r.length, s + 0.5), q);
      if (s + 0.5 > r.length) r.at(s - 0.5, q), (q.x = 2 * p.x - q.x), (q.y = 2 * p.y - q.y);
      let hx = q.x - p.x, hy = q.y - p.y; const l = Math.hypot(hx, hy) || 1; hx /= l; hy /= l;
      count('lane samples');
      const rd = roadAt(s), tunnel = rd >= 0 && st.roadTunnel[rd] === 1;
      // (on a deck: the body stands at the deck's height, over the ground and what is drawn on it)
      const on = r.on[r.sampleAt(s)], deck = on === ON_DECK, base = on === ON_STREET_ONLY ? 0 : r.zAt(s);
      if (deck) count('lane samples on a deck'); else if (on === ON_BOTH) count('lane samples at a ramp foot');
      // the body in the lane raster (cells under it: the ground's lanes, for what stands on the ground)
      if (!tunnel && !deck) for (let a = -HL; a <= HL; a += RES * 0.7) for (let b = -HW; b <= HW; b += RES * 0.7) markLane(p.x + hx * a - hy * b, p.y + hy * a + hx * b);
      // (1) a corner off the asphalt: Agent.onRoad
      if (!off && !r.bodyAt(s)) {
        {
          off = true;
          // (why: the line itself off the asphalt; a band 1.1 m either side of it off, which Route would have moved;
          // or only a corner, 2 m ahead or behind, which Route does not test; and whether the line bends there)
          const band = sf.isRoad(p.x - hy * 1.1, p.y + hx * 1.1) && sf.isRoad(p.x + hy * 1.1, p.y - hx * 1.1);
          const why = !sf.isRoad(p.x, p.y) ? 'line' : !band ? 'band' : 'corner';
          if (!untaken) count(`lanes off the asphalt: ${why}`);
          // (the room across the line there, and how much the line turns over the car's length round it)
          const across = sf.ray(p.x, p.y, -hy, hx, 20) + sf.ray(p.x, p.y, hy, -hx, 20);
          const a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
          r.at(Math.max(0, s - 3), a); r.at(Math.min(r.length, s + 3), b);
          const turn = Math.abs(Math.atan2((b.y - p.y) * (p.x - a.x) - (b.x - p.x) * (p.y - a.y), (b.x - p.x) * (p.x - a.x) + (b.y - p.y) * (p.y - a.y)));
          // (a street that ends at a house: a dead end within its half width and a metre of a wall, among the turn's nodes)
          const ids = label.split(/[>|]/).filter(Boolean).map(Number);
          const gate = ids.some((n) => deg[n] === 1 && fp.wallDist(st.x[n], st.y[n], 6) < 6);
          const kind = gate ? 'gateway' : across < 2.6 ? 'narrow' : turn > 0.35 ? 'turn' : 'straight';
          if (!untaken) count(`lanes off the asphalt, ${kind}`);
          flag('lane.offAsphalt', p.x, p.y, across, `${why} ${kind} ${label}`);
        }
      }
      // (2) the body in a building (nine points), not in a tunnel
      if (!tunnel && (!inB || !raised)) for (const [L, W] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = p.x + hx * HL * L - hy * HW * W, z = p.y + hy * HL * L + hx * HW * W;
        if (!inB) { const kb = fp.at(x, z, base, base + GROUND_CLEAR); if (kb >= 0 && !sf.isUnder(x, z) && !inPassage(passages.get(kb), x, z, PASSAGE_TOL)) { inB = true; flag('lane.building', p.x, p.y, undefined, label); } }
        if (!raised && fp.at(x, z, base + GROUND_CLEAR, 1e4) >= 0) { raised = true; flag('lane.underRaised', p.x, p.y, undefined, label); }
      }
      // (2b) in a passage through a house (a covered road): the body off the passage's floor, into the house's walls
      if (tunnel && !inW) for (const [L, W] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = p.x + hx * HL * L - hy * HW * W, z = p.y + hy * HL * L + hx * HW * W, kb = fp.at(x, z, base, base + GROUND_CLEAR);
        if (kb < 0 || !passages.has(kb)) continue;
        count('passage body points (under a house)');
        if (!inPassage(passages.get(kb), x, z, PASSAGE_TOL)) { inW = true; flag('lane.passageWall', p.x, p.y, undefined, label); break; }
      }
      // (3) asphalt the city draws as something else (a lawn, a footpath, a square) under the car's corners
      if (!drawn && !tunnel && !deck) for (const [L, W] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const x = p.x + hx * hl * L - hy * hw * W, z = p.y + hy * hl * L + hx * hw * W;
        // (what is drawn there: the ground's surface id, src/city/build.worker.ts. 0 on the asphalt is paint, the lane
        // lines and zebras, and counts as road; 2 lawn, 3 square or pavement, 5 footpath do not)
        const surf = seen.isRoad(x, z) && !groundMap.roadLike(x, z) ? groundMap.surfAt(x, z) : 0;
        if (surf === 2 || surf === 3 || surf === 5) {
          drawn = true;
          flag('lane.drawnNotRoad', p.x, p.y, surf, label);
          break;
        }
      }
      // (4) a parked car in the way: the simulation's collision test
      if (!park && !tunnel) { const n = hitParked(p.x, p.y, Math.atan2(hy, hx), deck ? LEVEL.deck : on === ON_BOTH ? LEVEL.ramp : LEVEL.street); if (n >= 0) { park = true; flag('lane.parkedCar', spots[n].x, spots[n].z, undefined, label); } }
    }
    count('lanes swept');
    if (untaken) { count('lanes no trip drives (bends under 3.5 m, into dead ends)'); return; }
    if (off) count('lanes off the asphalt');
    if (inB) count('lanes through a building');
  };
  const covered = new Uint8Array(st.adj.length * 2); // per edge: its end half swept (0), its start half swept (1)
  for (let v = 0; v < N; v++) {
    for (let ii = inOff[v]; ii < inOff[v + 1]; ii++) {
      const ei = inE[ii], a = st.edgeFrom[ei], rIn = st.edgeRoad[ei];
      for (let eo = st.off[v]; eo < st.off[v + 1]; eo++) {
        const b = st.adj[eo], rOut = st.edgeRoad[eo];
        if (b === a || !st.turnAllowed(rIn, v, rOut)) continue;
        const pre = before(a, v), post = after(v, b);
        const nodes = [...(pre >= 0 ? [pre] : []), a, v, b, ...(post >= 0 ? [post] : [])];
        const r = new Route(st, nodes, names);
        // (a bend tighter than the planner takes, src/sim/world.ts DRIVABLE: plans go round such a junction)
        if (r.minRadius < 3.5) count('turns tighter than the planner takes');
        const ka = pre >= 0 ? 1 : 0, sa = r.s[r.nodeSample[ka]], sv = r.s[r.nodeSample[ka + 1]], sb = r.s[r.nodeSample[ka + 2]];
        // (out of a dead end: a car is there only because its trip began there, 4 m along (Agent.start), and no trip
        // begins where that pose is off the road (src/sim/trips.ts))
        let from = (sa + sv) / 2;
        if (deadEnd(a, v)) { if (!r.fitsAt(sa + 4)) { count('turns out of a dead end no trip starts on'); continue; } from = Math.max(from, sa + 4); }
        if (from < (sv + sb) / 2) sweep(r, from, (sv + sb) / 2, (s) => (s < sv ? rIn : rOut), `${a}>${v}>${b}`, b);
        covered[ei * 2] = 1; covered[eo * 2 + 1] = 1;
      }
    }
  }
  // ends no turn reaches: the half of a street into a dead end (a trip ends on a street it can leave, and arrives 9 m
  // before its goal: Agent.track, so only up to 9 m short of the end is driven, on the way to a turn back elsewhere),
  // and out of a node with no way in (a trip may begin there, 4 m in: Agent.start)
  for (let e = 0; e < st.adj.length; e++) {
    const a = st.edgeFrom[e], v = st.adj[e], rd = st.edgeRoad[e];
    if (!covered[e * 2]) {
      const pre = before(a, v), nodes = [...(pre >= 0 ? [pre] : []), a, v], r = new Route(st, nodes, names);
      const ka = pre >= 0 ? 1 : 0, sa = r.s[r.nodeSample[ka]], sv = r.s[r.nodeSample[ka + 1]];
      if (sv - 9 > (sa + sv) / 2) sweep(r, (sa + sv) / 2, sv - 9, () => rd, `${a}>${v}|`, v);
    }
    if (!covered[e * 2 + 1]) {
      const post = after(a, v), nodes = [a, v, ...(post >= 0 ? [post] : [])], r = new Route(st, nodes, names);
      // (a trip is 400 m or more: it begins 4 m along, and only where the car stands on the road there)
      const sa = r.s[r.nodeSample[0]], sv = r.s[r.nodeSample[1]], from = sa + 4;
      if (!r.fitsAt(from)) { count('turns out of a dead end no trip starts on'); continue; }
      if ((sa + sv) / 2 > from) sweep(r, from, (sa + sv) / 2, () => rd, `|${a}>${v}`);
    }
  }
  console.log(`lanes: ${secs()} s`);
}

// ------------------------------------------------------------------ buildings on the roadway
{
  for (let k = 0; k < fp.count; k++) {
    if (fp.bottom[k] >= GROUND_CLEAR) continue;
    const [x0, z0, x1, z1] = fp.boxOf(k);
    if (!(x1 > x0)) continue;
    let cells = 0, sx = 0, sz = 0;
    for (let x = Math.floor(x0 / RES) * RES + RES / 2; x < x1; x += RES) for (let z = Math.floor(z0 / RES) * RES + RES / 2; z < z1; z += RES) {
      if (!seen.isRoad(x, z) || !fp.contains(k, x, z) || inPassage(passages.get(k), x, z, PASSAGE_TOL)) continue;
      cells++; sx += x; sz += z;
    }
    const area = cells * RES * RES;
    if (area >= 1) flag('building.onAsphalt', sx / cells, sz / cells, area);
  }
  // a road's centre line drawn through a ground-standing house (not a tunnel; a deck's at its height, over the house)
  for (let i = 0; i < st.segA.length; i++) {
    const rd = st.segRoad[i];
    if (st.roadTunnel[rd]) continue;
    const a = st.segA[i], b = st.segB[i], L = Math.hypot(st.x[b] - st.x[a], st.y[b] - st.y[a]);
    let run = 0, sx = 0, sz = 0;
    for (let d = 0.25; d < L; d += 0.5) {
      const x = st.x[a] + ((st.x[b] - st.x[a]) * d) / L, z = st.y[a] + ((st.y[b] - st.y[a]) * d) / L;
      const y = st.roadDeck[rd] ? st.z[a] + ((st.z[b] - st.z[a]) * d) / L : 0;
      if (fp.at(x, z, Math.max(0, y - 1), y + GROUND_CLEAR) >= 0) { run += 0.5; sx += x; sz += z; }
    }
    if (run >= 1) flag('building.roadThrough', sx / (run / 0.5), sz / (run / 0.5), run, names[st.roadName[rd]] ?? '');
  }
  console.log(`buildings: ${secs()} s`);
}

// ------------------------------------------------------------------ decks: what is raised, and where a deck meets a street
// (a node of a deck road that a street road shares is where the deck comes down to it: its height there must be ~0;
// any higher and a car would turn off the deck into thin air, or the two would cross at grade under it)
{
  const R = city.graph.roads, N2 = city.graph.nodes;
  const deckAt = new Uint8Array(N2.length / 2), streetAt = new Uint8Array(N2.length / 2);
  const list: string[] = [];
  for (let i = 0, ri = 0; i < R.length; ri++) {
    const f = R[i + 2], k = R[i + 4], ids = R.slice(i + 5, i + 5 + k);
    for (const id of ids) (f & 2048 ? deckAt : streetAt)[id] = 1;
    if (f & 2048) {
      let top = 0, len = 0;
      for (let j = 0; j < k; j++) { top = Math.max(top, st.z[ids[j]]); if (j) len += Math.hypot(N2[ids[j] * 2] - N2[ids[j - 1] * 2], N2[ids[j] * 2 + 1] - N2[ids[j - 1] * 2 + 1]) / 10; }
      list.push(`${names[R[i + 3]] ?? '-'} (road ${ri}): ${len.toFixed(0)} m, up to ${top.toFixed(1)} m, at ${(N2[ids[0] * 2] / 10).toFixed(0)},${(N2[ids[0] * 2 + 1] / 10).toFixed(0)}`);
      count('deck roads'); count('deck road metres', Math.round(len));
    }
    i += 5 + k;
  }
  for (let v = 0; v < deckAt.length; v++) if (deckAt[v] && streetAt[v] && st.z[v] > 0.3) flag('deck.joinsStreetHigh', st.x[v], st.y[v], st.z[v]);
  // no crossing at grade: two drivable pieces whose centre lines cross with no node in common must be on levels that
  // never meet (obstacles.ts levelsMeet): a deck over a street, a street over a tunnel. Each piece's level: a tunnel's
  // 1; a deck's 3 where both its ends are high, 4 (the ramp: both grounds) where one is under LOW_DECK; else 0
  const lvlOf = (i: number) => { const r = st.segRoad[i]; if (st.roadTunnel[r]) return LEVEL.tunnel; if (st.roadDeck[r]) return Math.min(st.z[st.segA[i]], st.z[st.segB[i]]) >= 2.5 ? LEVEL.deck : LEVEL.ramp; return LEVEL.street; };
  const G = 30, cells = new Map<number, number[]>();
  for (let i = 0; i < st.segA.length; i++) {
    const a = st.segA[i], b = st.segB[i];
    for (let gx = Math.floor(Math.min(st.x[a], st.x[b]) / G); gx <= Math.floor(Math.max(st.x[a], st.x[b]) / G); gx++) for (let gz = Math.floor(Math.min(st.y[a], st.y[b]) / G); gz <= Math.floor(Math.max(st.y[a], st.y[b]) / G); gz++) {
      const k = (gx + 4096) * 8192 + gz + 4096; let l = cells.get(k); if (!l) cells.set(k, (l = [])); l.push(i);
    }
  }
  const side = (ax: number, ay: number, bx: number, by: number, px: number, py: number) => Math.sign((bx - ax) * (py - ay) - (by - ay) * (px - ax));
  const seenPair = new Set<number>();
  let crossings = 0;
  for (const l of cells.values()) for (let p = 0; p < l.length; p++) for (let q = p + 1; q < l.length; q++) {
    const i = Math.min(l[p], l[q]), j = Math.max(l[p], l[q]), key = i * 65536 + j;
    if (seenPair.has(key)) continue;
    seenPair.add(key);
    const a1 = st.segA[i], b1 = st.segB[i], a2 = st.segA[j], b2 = st.segB[j];
    if (a1 === a2 || a1 === b2 || b1 === a2 || b1 === b2) continue;
    if (side(st.x[a1], st.y[a1], st.x[b1], st.y[b1], st.x[a2], st.y[a2]) === side(st.x[a1], st.y[a1], st.x[b1], st.y[b1], st.x[b2], st.y[b2])) continue;
    if (side(st.x[a2], st.y[a2], st.x[b2], st.y[b2], st.x[a1], st.y[a1]) === side(st.x[a2], st.y[a2], st.x[b2], st.y[b2], st.x[b1], st.y[b1])) continue;
    crossings++;
    const li = lvlOf(i), lj = lvlOf(j);
    const t = ((st.x[a2] - st.x[a1]) * (st.y[b2] - st.y[a2]) - (st.y[a2] - st.y[a1]) * (st.x[b2] - st.x[a2])) / ((st.x[b1] - st.x[a1]) * (st.y[b2] - st.y[a2]) - (st.y[b1] - st.y[a1]) * (st.x[b2] - st.x[a2]) || 1);
    const x = st.x[a1] + (st.x[b1] - st.x[a1]) * t, z = st.y[a1] + (st.y[b1] - st.y[a1]) * t;
    if (levelsMeet(li, lj)) flag('cross.atGrade', x, z, undefined, `${names[st.roadName[st.segRoad[i]]] ?? '-'} x ${names[st.roadName[st.segRoad[j]]] ?? '-'} (levels ${li}, ${lj})`);
    else {
      count(`crossings apart: levels ${Math.min(li, lj)} and ${Math.max(li, lj)}`);
      // the crash test where one passes over the other: a car's body along each piece, 12 m either side of the crossing,
      // on its own ground (Agent.onRoad), is on the road; the other's outline must not cut it
      for (const [q, lv] of [[i, li], [j, lj]] as [number, number][]) {
        const a = st.segA[q], b = st.segB[q], L = Math.hypot(st.x[b] - st.x[a], st.y[b] - st.y[a]) || 1, ux = (st.x[b] - st.x[a]) / L, uy = (st.y[b] - st.y[a]) / L;
        const tx = (x - st.x[a]) * ux + (z - st.y[a]) * uy;
        const view = { isRoad: (px: number, py: number) => sf.isRoadOn(px, py, lv === LEVEL.deck ? ON_DECK : lv === LEVEL.ramp ? ON_BOTH : ON_STREET_ONLY) };
        for (let d = Math.max(0, tx - 12); d <= Math.min(L, tx + 12); d += 0.5) {
          count('crossing body tests');
          if (!bodyOnRoad(view, st.x[a] + ux * d, st.y[a] + uy * d, ux, uy)) { flag('cross.offRoad', st.x[a] + ux * d, st.y[a] + uy * d, lv, `${names[st.roadName[st.segRoad[q]]] ?? '-'} (level ${lv})`); break; }
        }
      }
    }
  }
  count('drivable pieces crossing with no node in common', crossings);
  console.log(['decks:', ...list].join('\n  '));
}

// ------------------------------------------------------------------ parked cars
const parkSf = city.asphalt.deckSide?.rings.length ? new Surface(city.asphalt.deckSide) : null;
for (const s of spots) {
  if (s.park) count('parked cars in a car park');
  const ux = Math.cos(s.h), uz = Math.sin(s.h);
  let off = false, inB = false, track = false;
  // (the corners 0.3 m in: the raster's cells are 0.5 m and a parked car stands 0.25 m off the kerb)
  for (const [L, W] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 0]]) {
    const x = s.x + ux * (PARKED_L / 2 - 0.3) * L - uz * (PARKED_W / 2 - 0.3) * W, z = s.z + uz * (PARKED_L / 2 - 0.3) * L + ux * (PARKED_W / 2 - 0.3) * W;
    // (a car parked on a deck stands on the deck's surface, at its height; one in a car park's bay, on the car park)
    if (s.park ? !parkSf?.isRoad(x, z) : !sf.isRoadOn(x, z, s.lvl === LEVEL.deck ? ON_DECK : ON_STREET_ONLY)) off = true;
    if (fp.at(x, z, s.y ?? 0, (s.y ?? 0) + GROUND_CLEAR) >= 0) inB = true;
  }
  if (s.lvl === LEVEL.deck) count('parked cars on a deck');
  if (off) flag('parked.offAsphalt', s.x, s.z);
  if (inB) flag('parked.building', s.x, s.z);
  void track;
}
count('parked cars', spots.length);

// ------------------------------------------------------------------ the crowns the renderer draws (checked against their sources)
const manifest = JSON.parse(readFileSync('public/models/trees-next/trees.json', 'utf8'));
const grownOf = (name: string, f = 1): Crown => {
  const v = manifest.variants.find((x: any) => x.name === name), e = v.extent;
  return { c: (f * (e.front - e.back)) / 2, r: (f * (e.front + e.back)) / 2, rz: f * e.side, base: f * e.bottomMin, top: f * e.top };
};
{
  const young = manifest.variants.find((x: any) => x.name === 'plane_young'), big = manifest.variants.find((x: any) => x.name === 'plane_free_b');
  const want: Crown[][] = FOREST_SPECIES.flatMap((sp) => [0, 1].map(() => { const e = crownExtent(sp); return [{ c: 0, r: e.front, base: e.bottom, top: 0 }]; }));
  const grown = [grownOf('plane_young'), grownOf('plane_free_b', young.height / big.height), grownOf('lime_a'), grownOf('lime_b')];
  let drift = 0;
  FOREST_CROWNS.forEach((list, k) => {
    const card = list[0], w = want[k][0];
    if (Math.abs(card.r - w.r) > 0.01 || Math.abs(card.base - w.base) > 0.01) { drift++; console.log(`crown table: kind ${k} card ${JSON.stringify(card)} but cardTrees says r ${w.r} base ${w.base}`); }
    const gr = list[1], gw = grown[k];
    if (gw && (!gr || Math.abs(gr.r - gw.r) > 0.01 || Math.abs((gr.rz ?? gr.r) - (gw.rz ?? gw.r)) > 0.01 || Math.abs(gr.c - gw.c) > 0.01 || Math.abs(gr.base - gw.base) > 0.01)) { drift++; console.log(`crown table: kind ${k} grown ${JSON.stringify(gr)} but the manifest says ${JSON.stringify(gw)}`); }
  });
  // the lighter tier's models: the near model's furthest reach from the stem, across, in its bounding box
  const glb = readFileSync('public/models/trees.glb'), jl = glb.readUInt32LE(12), gj = JSON.parse(glb.subarray(20, 20 + jl).toString());
  FOREST_SPECIES.forEach((sp, k) => [0, 1].forEach((v) => {
    const node = gj.nodes.find((n: any) => n.name === `tree_${sp}_${v}_near`);
    if (!node) return;
    let reach = 0;
    for (const pr of gj.meshes[node.mesh].primitives) { const a = gj.accessors[pr.attributes.POSITION]; reach = Math.max(reach, -a.min[0], a.max[0], -a.min[2], a.max[2]); }
    if (Math.abs(CLASSIC_REACH[k * 2 + v] - reach) > 0.06) { drift++; console.log(`crown table: kind ${k * 2 + v} lighter tier ${CLASSIC_REACH[k * 2 + v]} but trees.glb reaches ${reach.toFixed(2)}`); }
  }));
  if (drift) { console.error('the crown table in src/city/placement.ts has drifted from the trees: fix it first'); process.exit(2); }
}

// ------------------------------------------------------------------ the single trees (worker), filtered as main.ts filters them
const trees: { x: number; z: number; s: number; t: number; park: boolean }[] = [];
{
  const T: Float32Array = built.trees;
  for (let i = 0; i < T.length; i += 4) {
    if (groundMap.roadLike(T[i], T[i + 1]) || groundMap.roadLike(T[i] + 0.6, T[i + 1]) || groundMap.roadLike(T[i] - 0.6, T[i + 1]) || groundMap.roadLike(T[i], T[i + 1] + 0.6) || groundMap.roadLike(T[i], T[i + 1] - 0.6)) continue;
    trees.push({ x: T[i], z: T[i + 1], s: T[i + 2], t: T[i + 3], park: i / 4 >= built.streetTrees });
  }
  count('single trees', trees.length);
}
/** a tree's crowns against the walls standing at their height: how far in the worst reaches (m) */
const crownInto = (crowns: Crown[], x: number, z: number, scale: number, turn: number, stretch: number) => {
  let worst = 0;
  for (const cr of crowns) {
    const d = crownDisc(cr, x, z, scale, turn, stretch);
    // (into the walls themselves: the placement keeps EAVE more)
    const room = Math.abs(d.rz - d.r) < 0.01 ? fpPlace.wallDist(d.x, d.z, d.r + 0.01, d.from, d.to) : fpPlace.ellipseRoom(d.x, d.z, d.r, d.rz, d.turn, d.from, d.to);
    worst = Math.max(worst, d.r - room);
  }
  return worst;
};
for (const tr of trees) {
  const kind = forestKind(tr.park, tr.t), crowns = FOREST_CROWNS[kind], turn = forestTurn(tr.t), stretch = forestStretch(tr.t);
  const tag = tr.park ? 'park' : 'mapped';
  if (!fpPlace.clear(tr.x, tr.z, TREE_FOOT * tr.s)) flag(`tree.foot`, tr.x, tr.z, undefined, tag);
  const into = crownInto(crowns, tr.x, tr.z, tr.s, turn, stretch);
  if (into > 0.05) flag('tree.crown', tr.x, tr.z, into, `${tag} ${FOREST_SPECIES[kind >> 1]}`);
  if (discOnLane(tr.x, tr.z, TREE_FOOT * tr.s)) flag('tree.onLane', tr.x, tr.z, undefined, tag);
  // (a crown low enough to brush a car's roof, over a lane)
  for (const cr of crowns) {
    const d = crownDisc(cr, tr.x, tr.z, tr.s, turn, stretch);
    if (d.from < 2.0 && discOnLane(d.x, d.z, d.r * 0.85)) { flag('tree.lowCrownOverLane', tr.x, tr.z, d.from, tag); break; }
  }
}
console.log(`trees: ${secs()} s`);

// ------------------------------------------------------------------ the page's placers, in main.ts's order (?v=next with the kit)
const rec: Record<string, number[]> = {};
const batch = (list: string[]) => ({
  counts: {} as Record<string, number>,
  has: (n: string) => list.includes(n),
  add(n: string, m: THREE.Matrix4) { const e = m.elements; (rec[n] ??= []).push(e[12], e[14], e[13], Math.atan2(e[2], e[0])); },
});
const kit: any = { tall: batch(TALL), kerb: batch(KERB), kit: { parts: new Map() }, uNight: { value: 0 } };
// (BARE=1: the raster without the houses, as the placers had it before the foot rule)
const placeOn = process.env.BARE === '1' ? groundMap.raster(sf) : placementRaster(groundMap.raster(sf), fpPlace);
const crossingPts: number[] = [];
for (let i = 0; i < city.furniture.crossings.length; i += 2) { const n = city.furniture.crossings[i]; crossingPts.push(st.x[n], st.y[n]); }
const furniture = new StreetFurniture(st, world.signals, placeOn, city.furniture.busStops ?? [], kit, built.walls);
const overhead = tramOverhead(tramLines(city.trams), placeOn, furniture.poles, kit, fpPlace);
const lampsOut = streetLamps(st, { value: 0 }, placeOn, world.signals.degree, furniture.poles, kit, overhead.lamps, fpPlace, ground.deckLamps, ground.deckSoffit);
const xz = (mesh: THREE.InstancedMesh, out: number[]) => { const a = mesh.instanceMatrix.array; for (let i = 0; i < mesh.count; i++) out.push(a[i * 16 + 12], a[i * 16 + 14]); };
const tall: number[] = [];
xz(lampsOut.posts as THREE.InstancedMesh, tall);
xz(overhead.poles, tall);
const mapped: number[] = [];
for (const tr of trees) if (!tr.park) mapped.push(tr.x, tr.z);
const pv = manifest.variants.filter((v: any) => v.habit <= 2);
// (as main.ts gives them)
const extents = [0, 1, 2].map((h) => { const vs = pv.filter((v: any) => v.habit === h); return { back: Math.max(...vs.map((v: any) => v.extent.back)), front: Math.max(...vs.map((v: any) => v.extent.front)), side: Math.max(...vs.map((v: any) => v.extent.side)), bottom: Math.min(...vs.map((v: any) => v.extent.bottomMin)) }; });
const rows = avenueTrees({
  roads: city.graph.roads, narrowed: city.graph.narrowed, nodeX: st.x, nodeY: st.y, degree: world.signals.degree, names,
  raster: placeOn, surfAt: (x, z) => groundMap.surfAt(x, z), walls: built.walls, mapped, poles: furniture.poles.flat(), lamps: tall, crossings: crossingPts,
  extents, foot: Math.max(...pv.map((v: any) => v.footRadius)), footprints: fpPlace,
});
const trunks: number[] = [];
for (const t of rows.trees) trunks.push(t.x, t.z);
// (ROWS_OUT=<file>: the row trees as planted on this map, dm: the map build keeps the kerbs off those of an earlier map,
// tools/lib/trees-before.json)
if (process.env.ROWS_OUT) writeFileSync(process.env.ROWS_OUT, JSON.stringify({ note: `the row trees planted on ${MAP} (src/render/avenueTrees.ts), x, y in dm`, rows: rows.trees.flatMap((t) => [Math.round(t.x * 10), Math.round(t.z * 10)]) }));
const life = streetLife(st, placeOn, trunks, kit, built.walls, (x, z) => groundMap.surfAt(x, z), city.furniture.busStops, mappedEdicole(city.buildings, (x, z) => placeOn.isRoad(x, z)));
console.log(`placers: ${secs()} s`, JSON.stringify(Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, v.length / 4]))));
// what the rules did on the way (the worker's trees, the rows, the tram overhead)
for (const k of ['treesMoved', 'treesShrunk', 'treesDropped', 'mappedTrees', 'mappedDropped', 'parkDropped']) count(k, built.stats[k] ?? 0);
count('mapped street trees given to the page', built.streetTrees);
count('row trees: no room for the crown among the walls', rows.stats.walls ?? 0);
count('tram spans anchored on a facade', overhead.stats.wallAnchors ?? 0);
count('tram spans not hung (a wall in the way)', overhead.stats.noSpan ?? 0);

// the row trees: grown planes per habit and variant, and the cards beyond them
{
  const NAMES = [['plane_free_a', 'plane_free_b'], ['plane_lean_a', 'plane_lean_b'], ['plane_over_a', 'plane_over_b']];
  for (const t of rows.trees) {
    const v = NAMES[t.habit][t.seed > 0.5 ? 1 : 0];
    const card = crownExtent(`viale${t.habit}`);
    const crowns: Crown[] = [grownOf(v), { c: (card.front - card.back) / 2, r: (card.front + card.back) / 2, rz: card.side, base: card.bottom, top: 30 }];
    // (AvenueRows: x scale `scale` along the habit's axis, the height at least 0.95)
    const stretch = Math.max(0.95, t.scale * (0.94 + ((t.seed * 7.1) % 1) * 0.12)) / t.scale;
    if (!fpPlace.clear(t.x, t.z, 0.68 * t.scale)) flag('avenue.foot', t.x, t.z);
    const into = crownInto(crowns, t.x, t.z, t.scale, t.rot, stretch);
    if (into > 0.05) flag('avenue.crown', t.x, t.z, into, `habit ${t.habit}`);
    if (discOnLane(t.x, t.z, 0.68 * t.scale)) flag('avenue.onLane', t.x, t.z);
  }
  count('row trees', rows.trees.length);
}

// poles, lamps, signs, posts, kiosks: the foot (radius), and what reaches out from it
const FOOT = PART_FOOT;
for (const [part, list] of Object.entries(rec)) {
  if (part === 'hung_lamp') continue;
  const r = FOOT[part] ?? 0.2;
  count(`${part}s`, list.length / 4);
  for (let i = 0; i < list.length; i += 4) {
    const x = list[i], z = list[i + 1];
    // (a post on a deck, its matrix half a metre above the kit's ground: tested from above the deck's railing)
    const y = Math.max(0, list[i + 2] - 0.15), up = y > 0.5;
    if (up) count(`${part}s on a deck`);
    // (an edicola the map stands where it is, a building of kind 6, stands in its own footprint: streetLife.ts)
    const own = part === 'edicola' && ((k) => k >= 0 && k < city.buildings.height.length && (city.buildings.kind[k] & 7) === 6)(fpPlace.at(x, z));
    if (own) count('edicolas the map stands');
    else if (!fpPlace.clear(x, z, r, up ? y + 1.7 : 0, up ? y + 4.5 : GROUND_CLEAR)) flag(`pole.foot`, x, z, undefined, part);
    if (!up && discOnLane(x, z, r)) flag('pole.onLane', x, z, undefined, part);
    // the lampione's swan neck reaches 1.9 m over the street at 8.2 to 9.5 m
    if (part === 'lampione') {
      const ex = x + Math.cos(list[i + 3]) * 1.9, ez = z + Math.sin(list[i + 3]) * 1.9;
      if (fpPlace.firstWall(x, z, ex, ez, y + 8.2, y + 9.5) >= 0) flag('pole.arm', x, z, undefined, part);
    }
  }
}
// the shelters (their own mesh): the 3.7 by 1.6 m box
for (const mesh of furniture.instanced) {
  if (mesh.count === 0 || (mesh.geometry.boundingBox ?? (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox))!.max.x - mesh.geometry.boundingBox!.min.x < 2.5) continue;
  const a = mesh.instanceMatrix.array, m = new THREE.Matrix4(), v = new THREE.Vector3();
  for (let i = 0; i < mesh.count; i++) {
    m.fromArray(a, i * 16);
    let inB = false, road = false;
    for (const [px, pz] of [[0, 0], [-1.8, -0.75], [1.8, -0.75], [-1.8, 0.75], [1.8, 0.75]]) { v.set(px, 0, pz).applyMatrix4(m); if (fpPlace.at(v.x, v.z) >= 0) inB = true; if (sf.isRoad(v.x, v.z) && !sf.isUnder(v.x, v.z)) road = true; }
    count('shelters');
    if (inB) flag('pole.foot', a[i * 16 + 12], a[i * 16 + 14], undefined, 'shelter');
    if (road) flag('pole.onRoad', a[i * 16 + 12], a[i * 16 + 14], undefined, 'shelter');
  }
}
// the tram overhead's wires: the contact wire over the track and each span from a pole's head, at their heights
{
  const P = overhead.wires.geometry.getAttribute('position').array as Float32Array;
  let spans = 0;
  for (let i = 0; i < P.length; i += 6) {
    const y = Math.min(P[i + 1], P[i + 4]), y1 = Math.max(P[i + 1], P[i + 4]);
    if (fpPlace.firstWall(P[i], P[i + 2], P[i + 3], P[i + 5], y, y1 + 0.01) >= 0) { flag('pole.span', (P[i] + P[i + 3]) / 2, (P[i + 2] + P[i + 5]) / 2, y, P[i + 1] === P[i + 4] ? 'contact wire' : 'span'); spans++; }
  }
  count('wire pieces', P.length / 6);
  const H = rec.hung_lamp ?? [];
  for (let i = 0; i < H.length; i += 4) if (fpPlace.at(H[i], H[i + 1], H[i + 2] - 0.5, H[i + 2] + 0.5) >= 0) flag('pole.foot', H[i], H[i + 1], undefined, 'hung_lamp');
  count('hung_lamps', H.length / 4);
}
void life; void EAVE;
console.log(`furniture: ${secs()} s`);

// ------------------------------------------------------------------ clusters (within 15 m), with the street there
const segGrid = new Map<number, number[]>();
for (let i = 0; i < st.segA.length; i++) { const a = st.segA[i], b = st.segB[i]; const k = pk((st.x[a] + st.x[b]) / 2, (st.y[a] + st.y[b]) / 2); let l = segGrid.get(k); if (!l) segGrid.set(k, (l = [])); l.push(i); }
const streetAt = (x: number, z: number) => {
  let best = -1, bd = 40;
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
    const l = segGrid.get(pk(x + i * 10, z + j * 10));
    if (l) for (const s of l) {
      const a = st.segA[s], b = st.segB[s], dx = st.x[b] - st.x[a], dz = st.y[b] - st.y[a];
      const t = Math.max(0, Math.min(1, ((x - st.x[a]) * dx + (z - st.y[a]) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(st.x[a] + dx * t - x, st.y[a] + dz * t - z);
      if (d < bd && st.roadName[st.segRoad[s]] >= 0) { bd = d; best = st.roadName[st.segRoad[s]]; }
    }
  }
  return best >= 0 ? names[best] : '';
};
const cats = [...new Set(items.map((i) => i.cat))].sort();
const clusters: Record<string, any[]> = {};
for (const cat of cats) {
  const list = items.filter((i) => i.cat === cat);
  const parent = list.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const grid = new Map<number, number[]>();
  list.forEach((it, i) => { const k = (Math.floor(it.x / 15) + 4096) * 8192 + Math.floor(it.z / 15) + 4096; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i); });
  list.forEach((it, i) => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = grid.get((Math.floor(it.x / 15) + a + 4096) * 8192 + Math.floor(it.z / 15) + b + 4096);
      if (l) for (const j of l) if (j < i && Math.hypot(list[j].x - it.x, list[j].z - it.z) < 15) parent[find(i)] = find(j);
    }
  });
  const groups = new Map<number, Item[]>();
  list.forEach((it, i) => { const r = find(i); let g2 = groups.get(r); if (!g2) groups.set(r, (g2 = [])); g2.push(it); });
  clusters[cat] = [...groups.values()].map((g2) => {
    const x = g2.reduce((a, b) => a + b.x, 0) / g2.length, z = g2.reduce((a, b) => a + b.z, 0) / g2.length;
    const notes = [...new Set(g2.map((i) => i.note).filter(Boolean))].slice(0, 4);
    const worst = g2.reduce((a, b) => Math.max(a, b.v ?? 0), 0);
    return { at: [Math.round(x), Math.round(z)], n: g2.length, worst: worst || undefined, street: streetAt(x, z), notes };
  }).sort((a, b) => (b.worst ?? 0) - (a.worst ?? 0) || b.n - a.n);
}
const summary: Record<string, { items: number; spots: number }> = {};
for (const cat of cats) summary[cat] = { items: items.filter((i) => i.cat === cat).length, spots: clusters[cat].length };
const byPart: Record<string, number> = {};
for (const i of items) if (i.cat.startsWith('pole.')) byPart[`${i.cat} ${i.note}`] = (byPart[`${i.cat} ${i.note}`] ?? 0) + 1;
console.log('\ncounted:', JSON.stringify(counts));
console.log('\nfindings (items, spots within 15 m):');
for (const cat of cats) console.log(`  ${cat.padEnd(24)} ${String(summary[cat].items).padStart(6)} ${String(summary[cat].spots).padStart(6)}   ${clusters[cat].slice(0, 3).map((c) => `${c.at.join(',')} ${c.street}${c.worst ? ` (${c.worst})` : ''}`).join(' | ')}`);
console.log('  by part:', JSON.stringify(byPart));
mkdirSync('review', { recursive: true });
writeFileSync(`${OUT}.json`, JSON.stringify({ map: MAP, when: new Date().toISOString(), counted: counts, heights, summary, byPart, clusters }, null, 1));

// ------------------------------------------------------------------ the overview picture: 2 m a pixel
{
  const PX = 2, W = Math.ceil((B[2] - B[0]) / PX), H = Math.ceil((B[3] - B[1]) / PX);
  const img = new Uint8Array(W * H * 3).fill(232);
  const set = (i: number, j: number, c: number[]) => { if (i < 0 || j < 0 || i >= W || j >= H) return; const o = (j * W + i) * 3; img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2]; };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = B[0] + (i + 0.5) * PX, z = B[1] + (j + 0.5) * PX;
    if (fp.at(x, z, 0, 1e4) >= 0) set(i, j, [150, 146, 140]);
    else if (sf.isRoad(x, z)) set(i, j, [196, 196, 200]);
  }
  const COL: Record<string, number[]> = {
    'lane.offAsphalt': [230, 20, 20], 'lane.building': [150, 0, 180], 'lane.passageWall': [210, 0, 120], 'lane.parkedCar': [255, 120, 0], 'lane.drawnNotRoad': [0, 160, 230], 'lane.underRaised': [120, 120, 255],
    'building.onAsphalt': [90, 40, 20], 'building.roadThrough': [200, 0, 120], 'tree.foot': [0, 120, 0], 'tree.crown': [40, 200, 40], 'tree.onLane': [0, 90, 60], 'tree.lowCrownOverLane': [150, 200, 120],
    'avenue.foot': [0, 80, 120], 'avenue.crown': [60, 170, 170], 'avenue.onLane': [0, 60, 90], 'parked.building': [255, 200, 0], 'parked.offAsphalt': [255, 170, 120],
    'pole.foot': [20, 20, 20], 'pole.onLane': [90, 90, 0], 'pole.arm': [120, 60, 0], 'pole.span': [255, 0, 255],
    'height.houseSunk': [120, 70, 0], 'height.houseFloats': [0, 200, 255], 'height.deckSqueezed': [255, 60, 160],
  };
  for (const it of items) {
    // (what no trip drives, and the map's edge: the kind's colour, paler)
    const base = it.cat.replace(/\.(untaken|edge)$/, ''), pale = base !== it.cat;
    const c = (COL[base] ?? [0, 0, 0]).map((v) => (pale ? Math.round(v + (255 - v) * 0.6) : v));
    const i0 = Math.floor((it.x - B[0]) / PX), j0 = Math.floor((it.z - B[1]) / PX);
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (a * a + b * b <= 9) set(i0 + a, j0 + b, c);
  }
  // legend: a swatch per category down the left edge, in the order of the JSON's `legend`
  const legend = Object.keys(COL);
  legend.forEach((k, n) => { for (let a = 0; a < 18; a++) for (let b = 0; b < 18; b++) set(8 + a, 8 + n * 22 + b, COL[k]); });
  writeFileSync(`${OUT}.png`, png(W, H, img));
  writeFileSync(`${OUT}.json`, JSON.stringify({ map: MAP, when: new Date().toISOString(), counted: counts, heights, summary, byPart, legend: legend.map((k) => [k, COL[k]]), clusters }, null, 1));
}
console.log(`\nwrote ${OUT}.json and ${OUT}.png in ${secs()} s`);
process.exit(0);

function png(w: number, h: number, rgb: Uint8Array) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let j = 0; j < h; j++) { raw[j * (w * 3 + 1)] = 0; Buffer.from(rgb.buffer, j * w * 3, w * 3).copy(raw, j * (w * 3 + 1) + 1); }
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (b: Buffer) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
