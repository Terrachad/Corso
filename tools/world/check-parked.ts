// The parked cars of a city file, as the app lays them (src/sim/parking.ts), checked one by one:
// - where each stands across its street: the kerb it is parked at (the nearer edge of the asphalt beside it), how far
//   its centre lies inside that edge (a car at its kerb: about 1.1 m; over 1.5 m it stands out in the carriageway),
//   and what lies behind that kerb: asphalt again within 8 m is a reservation between two carriageways or a street
//   and its side road, and the car stands along the middle of the road;
// - whether a lane in use passes through it (the lanes of every street piece, built as the cars' routes are);
// - what it stands on or by: a crossing, a junction's box, a tram track, a bus stop, a driveway's mouth (OSM's
//   service=driveway ways where they meet a street: RAW, default data-raw/milano.json);
// - whether cars stood there before: REF_A and REF_B, two lists written by tools/world/parked.ts (the city file in
//   use, and the one of 16 December before the kerbs were drawn in): kept, given back, new; and the cars of each list
//   with none near them now.
//   MAP_FILE (default public/data/milano.json), OUT (a json of the lists, optional)
import './pageEnv';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp, tramLines } from '../../src/sim/appSetup';
import { Route } from '../../src/sim/route';
import { ON_STREET } from '../../src/sim/surface';
import { PARKED_L, PARKED_W } from '../../src/sim/parking';

const MAP = process.env.MAP_FILE ?? 'public/data/milano.json';
const city = JSON.parse(readFileSync(MAP, 'utf8'));
const lm = city.landmarks.map(([label, x, y]: [string, number, number]) => ({ label, x: x / 10, y: y / 10 }));
const world = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain)!, lm, 1, city.bounds.map((v: number) => v / 10));
setupLikeApp(world, city.trams);
const st = world.streets, sf = world.surface;
const spots = (world.parked?.spots ?? []).filter((s) => !s.park);

class Grid {
  private m = new Map<number, number[]>();
  constructor(private cell: number) {}
  private key(cx: number, cy: number) { return (cx + 4000) * 10000 + cy + 4000; }
  add(x: number, y: number) { const k = this.key(Math.floor(x / this.cell), Math.floor(y / this.cell)); let l = this.m.get(k); if (!l) this.m.set(k, (l = [])); l.push(x, y); }
  /** the nearest point within r, as [distance, x, y] */
  near(x: number, y: number, r: number): [number, number, number] | null {
    let best: [number, number, number] | null = null;
    const n = Math.ceil(r / this.cell), cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const l = this.m.get(this.key(cx + i, cy + j));
      if (l) for (let k = 0; k < l.length; k += 2) { const d = Math.hypot(l[k] - x, l[k + 1] - y); if (d <= r && (!best || d < best[0])) best = [d, l[k], l[k + 1]]; }
    }
    return best;
  }
  each(x: number, y: number, r: number, fn: (px: number, py: number) => void) {
    const n = Math.ceil(r / this.cell), cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { const l = this.m.get(this.key(cx + i, cy + j)); if (l) for (let k = 0; k < l.length; k += 2) fn(l[k], l[k + 1]); }
  }
}

// ---------- what a car may not stand on ----------
const crossings = new Grid(20), boxes = new Grid(20), tracks = new Grid(20), busStops = new Grid(20), driveways = new Grid(20);
{ const C = city.furniture.crossings; for (let i = 0; i < C.length; i += 2) crossings.add(st.x[C[i]], st.y[C[i]]); }
const deg = new Uint16Array(st.count);
for (let i = 0; i < st.segA.length; i++) { deg[st.segA[i]]++; deg[st.segB[i]]++; }
for (let v = 0; v < st.count; v++) if (deg[v] >= 3) boxes.add(st.x[v], st.y[v]);
for (const l of tramLines(city.trams)) for (let k = 0; k + 3 < l.length; k += 2) { const dx = l[k + 2] - l[k], dy = l[k + 3] - l[k + 1], n = Math.max(1, Math.ceil(Math.hypot(dx, dy))); for (let q = 0; q <= n; q++) tracks.add(l[k] + (dx * q) / n, l[k + 1] + (dy * q) / n); }
{ const B = city.furniture.busStops ?? []; for (let i = 0; i < B.length; i += 2) busStops.add(B[i] / 10, B[i + 1] / 10); }
// (a driveway's mouth: where an OSM service=driveway way meets a way cars drive, at the kerb of that street)
const RAW = process.env.RAW ?? 'data-raw/milano.json';
let mouths = 0;
if (existsSync(RAW)) {
  const raw = JSON.parse(readFileSync(RAW, 'utf8')), K = Math.PI / 180, R = 6371008.8, [LAT0, LON0] = city.origin, COS0 = Math.cos(LAT0 * K);
  const at = new Map<number, [number, number]>();
  for (const e of raw.elements) if (e.type === 'node') at.set(e.id, [(e.lon - LON0) * K * COS0 * R, -(e.lat - LAT0) * K * R]);
  const driven = new Set<number>();
  for (const e of raw.elements) if (e.type === 'way' && e.tags?.highway && /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?$/.test(e.tags.highway)) for (const n of e.nodes) driven.add(n);
  for (const e of raw.elements) if (e.type === 'way' && e.tags?.highway === 'service' && e.tags.service === 'driveway' && !/^(no)$/.test(e.tags.access ?? '')) {
    for (const [end, next] of [[e.nodes[0], e.nodes[1]], [e.nodes[e.nodes.length - 1], e.nodes[e.nodes.length - 2]]]) {
      const p = at.get(end), q = at.get(next);
      if (!p || !q || !driven.has(end)) continue;
      // (from the street's line out along the driveway to the street's kerb)
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ux = (q[0] - p[0]) / l, uy = (q[1] - p[1]) / l;
      if (!sf.isRoadOn(p[0], p[1], ON_STREET)) continue;
      const k = sf.ray(p[0], p[1], ux, uy, 15, ON_STREET);
      if (k >= 15) continue;
      driveways.add(p[0] + ux * k, p[1] + uy * k); mouths++;
    }
  }
}

// ---------- the lanes in use: every street piece's routes, each way it is driven (as src/sim/parking.ts builds them) ----------
const lanes = new Grid(10);
{
  const nb: number[][] = Array.from({ length: st.count }, () => []);
  for (let i = 0; i < st.segA.length; i++) { nb[st.segA[i]].push(st.segB[i]); nb[st.segB[i]].push(st.segA[i]); }
  const hasEdge = (a: number, b: number) => { for (let e = st.off[a]; e < st.off[a + 1]; e++) if (st.adj[e] === b) return true; return false; };
  const extend = (from: number, to: number) => { const out: number[] = []; let prev = from, cur = to; for (let k = 0; k < 2; k++) { const next = nb[cur].filter((x) => x !== prev); if (next.length !== 1) break; prev = cur; cur = next[0]; out.push(cur); } return out; };
  const near = new Grid(40);
  for (const s of spots) near.add(s.x, s.z);
  for (let i = 0; i < st.segA.length; i++) {
    const a = st.segA[i], b = st.segB[i];
    if (st.roadTunnel[st.segRoad[i]] || st.roadDeck?.[st.segRoad[i]]) continue;
    // (only the pieces with a parked car within 60 m of their middle and their length)
    const mx = (st.x[a] + st.x[b]) / 2, my = (st.y[a] + st.y[b]) / 2, l = Math.hypot(st.x[b] - st.x[a], st.y[b] - st.y[a]);
    if (!near.near(mx, my, l / 2 + 25)) continue;
    const chain = [...extend(b, a).reverse(), a, b, ...extend(a, b)];
    for (const nodes of [chain, [...chain].reverse()]) {
      let ok = true;
      for (let k = 0; k + 1 < nodes.length && ok; k++) ok = hasEdge(nodes[k], nodes[k + 1]);
      if (!ok) continue;
      const r = new Route(st, nodes);
      for (let k = 0; k < r.size; k++) lanes.add(r.x[k], r.y[k]);
    }
  }
}

// ---------- the lists of where cars stood ----------
const refs: [string, Grid, number[]][] = [];
for (const [name, file] of [['A', process.env.REF_A], ['B', process.env.REF_B]] as const) {
  if (!file || !existsSync(file)) continue;
  const cars: number[] = JSON.parse(readFileSync(file, 'utf8')).cars, g = new Grid(20);
  for (let k = 0; k + 1 < cars.length; k += 2) g.add(cars[k] / 10, cars[k + 1] / 10);
  refs.push([name, g, cars]);
}
const SAME = Number(process.env.SAME ?? 7); // m: a car within it of where one stood is the same row's

// ---------- each car ----------
const nameAt = (x: number, y: number) => {
  const n = st.nearest(x, y, 30);
  let best = -1, bd = Infinity;
  if (n >= 0) for (let e = st.off[n]; e < st.off[n + 1]; e++) {
    const m = st.adj[e], ux = st.x[m] - st.x[n], uy = st.y[m] - st.y[n], l2 = ux * ux + uy * uy || 1, t = Math.max(0, Math.min(1, ((x - st.x[n]) * ux + (y - st.y[n]) * uy) / l2));
    const d = Math.hypot(x - st.x[n] - ux * t, y - st.y[n] - uy * t);
    if (d < bd) { bd = d; best = st.edgeRoad[e]; }
  }
  return best >= 0 && st.roadName[best] >= 0 ? city.names[st.roadName[best]] : '(no name)';
};
type Item = { x: number; y: number; street: string; kerb: number; far: number; behind: number; why: string[]; was: string };
const items: Item[] = [], count: Record<string, number> = {}, byStreet = new Map<string, Record<string, number>>();
const bump = (k: string, street?: string) => { count[k] = (count[k] ?? 0) + 1; if (street) { let s = byStreet.get(street); if (!s) byStreet.set(street, (s = {})); s[k] = (s[k] ?? 0) + 1; } };
for (const s of spots) {
  const ux = Math.cos(s.h), uy = Math.sin(s.h), px = -uy, py = ux;
  const d1 = sf.ray(s.x, s.z, px, py, 30, ON_STREET), d2 = sf.ray(s.x, s.z, -px, -py, 30, ON_STREET);
  const sg = d1 <= d2 ? 1 : -1, kerb = Math.min(d1, d2), far = Math.max(d1, d2);
  // behind the kerb: the first asphalt within 8 m of it, as the width of what lies between
  let behind = -1;
  for (let d = kerb + 0.5; d <= kerb + 8; d += 0.25) if (sf.isRoadOn(s.x + px * sg * d, s.z + py * sg * d, ON_STREET)) { behind = d - kerb; break; }
  const why: string[] = [];
  if (kerb > 1.5 + 0.25) why.push('out in the carriageway');
  if (behind >= 0) why.push('at a reservation');
  let inLane = false;
  lanes.each(s.x, s.z, 6, (lx, ly) => { const dx = lx - s.x, dy = ly - s.z, lon = Math.abs(dx * ux + dy * uy), lat = Math.abs(dy * ux - dx * uy); if (lon < PARKED_L / 2 && lat < PARKED_W / 2 + 0.6) inLane = true; });
  if (inLane) why.push('in a lane');
  if (crossings.near(s.x, s.z, 5)) why.push('on a crossing');
  if (boxes.near(s.x, s.z, 9)) why.push('in a junction');
  if (tracks.near(s.x, s.z, 2.4)) why.push('on a tram track');
  // (a bus stop's pole stands at its kerb: the cars of its side within a bus's length; a driveway's mouth: its width)
  const stopAt = busStops.near(s.x, s.z, 9);
  if (stopAt && Math.abs((stopAt[1] - s.x) * px + (stopAt[2] - s.z) * py) < 4.5) why.push('at a bus stop');
  const drive = driveways.near(s.x, s.z, 3.2);
  if (drive && Math.abs((drive[1] - s.x) * ux + (drive[2] - s.z) * uy) < PARKED_L / 2 + 1) why.push('across a driveway');
  const was = refs.map(([n, g]) => (g.near(s.x, s.z, SAME) ? n : '-')).join('');
  if (refs.length && !/[A-Z]/.test(was)) why.push('where none stood');
  const street = nameAt(s.x, s.z);
  bump('cars', street);
  for (const w of why) bump(w, street);
  if (refs.length) bump(`was ${was}`, street);
  if (why.length) items.push({ x: Math.round(s.x * 10) / 10, y: Math.round(s.z * 10) / 10, street, kerb: Math.round(kerb * 100) / 100, far: Math.round(far * 100) / 100, behind: Math.round(behind * 100) / 100, why, was });
}
// (the cars of each list with none near them now)
const now = new Grid(20);
for (const s of spots) now.add(s.x, s.z);
const gone: Record<string, number> = {};
for (const [name, , cars] of refs) { let n = 0; for (let k = 0; k + 1 < cars.length; k += 2) if (!now.near(cars[k] / 10, cars[k + 1] / 10, SAME)) n++; gone[name] = n; count[`of list ${name} (${cars.length / 2}), none near now`] = n; }

console.log(`${MAP}: ${spots.length} parked cars at the kerbs; ${mouths} driveway mouths, ${(city.furniture.busStops ?? []).length / 2} bus stops`);
console.log('counted:', JSON.stringify(count));
for (const k of ['out in the carriageway', 'at a reservation', 'in a lane', 'on a crossing', 'in a junction', 'on a tram track', 'at a bus stop', 'across a driveway', 'where none stood']) {
  const l = [...byStreet].filter(([, c]) => c[k]).sort((a, b) => b[1][k] - a[1][k]).slice(0, 12);
  if (l.length) console.log(`  ${k}: ` + l.map(([n, c]) => `${n} ${c[k]}/${c.cars}`).join(' | '));
}
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ map: MAP, count, items, byStreet: Object.fromEntries(byStreet) }));
