// Shared helpers for the simulation-world audits (tools/audit/simworld-*.ts): the training world as train-world.ts
// builds it, the junction boxes as the lights measure their mouths, street names at a point, clustering of findings,
// and the trip sample every check joins to (review/simworld/trips.json, written by simworld-trips.ts).
//
// Run every simworld script with the training session's settings on the command line (train-world.ts and src/sim read
// them at import):
//   TRAFFIC=30 TRAMS_TRAIN=6 ALL_TRAFFIC=1 WARMUP=30 TIGHT=0.5 RAND_WORLD=1 TRIP_ORIGIN=length \
//     nice -n 19 node node_modules/tsx/dist/cli.mjs tools/audit/simworld-<name>.ts
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { city, streets, surface } from '../train-world';
import { Route } from '../../src/sim/route';
import { Signals } from '../../src/sim/signals';
import { Trams } from '../../src/sim/trams';
import { tramLines } from '../../src/sim/appSetup';
import { neighbours } from '../../src/city/streetRules';

export const OUT_DIR = process.env.SIMWORLD_OUT ?? 'review/simworld';
mkdirSync(OUT_DIR, { recursive: true });
export const st = streets;
export const names: string[] = city.names;
export const nb = neighbours(st);

/** the lights and signs as training has them (cars' stop lines off the tram tracks, as makeRunner sets) */
let sig_: Signals | null = null;
let tracks_: Trams | null = null;
export function tracks() {
  if (!tracks_) { tracks_ = new Trams(tramLines(city.trams), 0, 0); tracks_.orient(st); }
  return tracks_;
}
export function signals() {
  if (!sig_) { sig_ = new Signals(st, city.furniture, surface); const t = tracks(); sig_.trackAt = (x, y) => t.nearTrack(x, y, 2.2); }
  return sig_;
}

/** a road's name, or its index when it has none */
export const roadName = (r: number) => (r >= 0 && st.roadName[r] >= 0 ? names[st.roadName[r]] : `road ${r}`);
export const nodeStreets = (v: number) => [...new Set(nb[v].map((w) => roadName(st.roadBetween(v, w))))].join(' / ');

// ------------------------------------------------------------------ street names at a point
const segGrid = new Map<number, number[]>();
const gk = (x: number, y: number) => (Math.floor(x / 20) + 4096) * 8192 + (Math.floor(y / 20) + 4096);
for (let i = 0; i < st.segA.length; i++) {
  const a = st.segA[i], b = st.segB[i], L = Math.hypot(st.x[b] - st.x[a], st.y[b] - st.y[a]);
  const seen = new Set<number>();
  for (let d = 0; d <= L + 1e-6; d += 10) {
    const t = L ? Math.min(1, d / L) : 0, k = gk(st.x[a] + (st.x[b] - st.x[a]) * t, st.y[a] + (st.y[b] - st.y[a]) * t);
    if (seen.has(k)) continue;
    seen.add(k);
    let l = segGrid.get(k); if (!l) segGrid.set(k, (l = [])); l.push(i);
  }
}
/** the named streets within `r` m of a point, nearest first */
export function streetsAt(x: number, y: number, r = 15): string[] {
  const found = new Map<string, number>();
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    for (const s of segGrid.get(gk(x + i * 20, y + j * 20)) ?? []) {
      const a = st.segA[s], b = st.segB[s], dx = st.x[b] - st.x[a], dy = st.y[b] - st.y[a];
      const t = Math.max(0, Math.min(1, ((x - st.x[a]) * dx + (y - st.y[a]) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(st.x[a] + dx * t - x, st.y[a] + dy * t - y);
      const nm = st.roadName[st.segRoad[s]] >= 0 ? names[st.roadName[st.segRoad[s]]] : '';
      if (d < r && nm && (!found.has(nm) || found.get(nm)! > d)) found.set(nm, d);
    }
  }
  return [...found.entries()].sort((p, q) => p[1] - q[1]).map((e) => e[0]);
}
export const placeName = (x: number, y: number) => streetsAt(x, y, 25).slice(0, 2).join(' x ') || '(no named street)';

// ------------------------------------------------------------------ junction boxes
/**
 * The box of a junction (a node where three or more streets meet, as Signals.degree counts them): the convex hull of
 * its mouths (Mouth: where each street, measured on the asphalt, narrows back to its own width; the lights' stop lines
 * stand there) and of a 3 m disc round the node. Inside it, a car stands in the junction.
 */
export interface Box { j: number; x: number; y: number; r: number; hull: number[] }
let boxes_: Box[] | null = null;
const boxGrid = new Map<number, number[]>();
export function boxes(): Box[] {
  if (boxes_) return boxes_;
  const sig = signals();
  boxes_ = [];
  for (let j = 0; j < st.count; j++) {
    if (sig.degree[j] < 3) continue;
    const pts: number[] = [];
    for (const m of nb[j]) { const mo = sig.mouthOf(m, j); pts.push(mo.x, mo.y); }
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; pts.push(st.x[j] + Math.cos(a) * 3, st.y[j] + Math.sin(a) * 3); }
    const hull = convexHull(pts);
    let r = 0;
    for (let k = 0; k < hull.length; k += 2) r = Math.max(r, Math.hypot(hull[k] - st.x[j], hull[k + 1] - st.y[j]));
    const b: Box = { j, x: st.x[j], y: st.y[j], r, hull };
    const id = boxes_.length;
    boxes_.push(b);
    for (let gx = Math.floor((b.x - r) / 20); gx <= Math.floor((b.x + r) / 20); gx++) for (let gy = Math.floor((b.y - r) / 20); gy <= Math.floor((b.y + r) / 20); gy++) {
      const k = (gx + 4096) * 8192 + gy + 4096; let l = boxGrid.get(k); if (!l) boxGrid.set(k, (l = [])); l.push(id);
    }
  }
  return boxes_;
}
/** the junction node whose box holds (x, y), the nearest node if several, or -1 */
export function boxAt(x: number, y: number): number {
  const B = boxes();
  let best = -1, bd = Infinity;
  for (const id of boxGrid.get((Math.floor(x / 20) + 4096) * 8192 + Math.floor(y / 20) + 4096) ?? []) {
    const b = B[id];
    const d = Math.hypot(x - b.x, y - b.y);
    if (d > b.r || d >= bd) continue;
    if (inHull(b.hull, x, y)) { best = b.j; bd = d; }
  }
  return best;
}
/** a car's body (centre, heading) has a corner or its middle in some junction's box: that node, or -1 */
export function bodyInBox(x: number, y: number, h: number): number {
  const c = Math.cos(h), s = Math.sin(h);
  for (const [l, w] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const px = x + c * 2.0 * l - s * 0.8 * w, py = y + s * 2.0 * l + c * 0.8 * w;
    const j = boxAt(px, py);
    if (j >= 0) return j;
  }
  return -1;
}
function convexHull(p: number[]): number[] {
  const pts: [number, number][] = [];
  for (let i = 0; i < p.length; i += 2) pts.push([p[i], p[i + 1]]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const q of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (let i = pts.length - 1; i >= 0; i--) { const q = pts[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  const h = lower.slice(0, -1).concat(upper.slice(0, -1));
  return h.flat();
}
function inHull(h: number[], x: number, y: number) {
  const n = h.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = h[i * 2], ay = h[i * 2 + 1], bx = h[((i + 1) % n) * 2], by = h[((i + 1) % n) * 2 + 1];
    if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0) return false;
  }
  return true;
}

// ------------------------------------------------------------------ findings: clustered, with names
export interface Item { x: number; y: number; w?: number; note?: string }
/** items within `r` m of each other as spots, the heaviest first: [x, y, items, weight, street, notes] */
export function cluster(items: Item[], r = 15) {
  const parent = items.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const grid = new Map<number, number[]>();
  const key = (x: number, y: number) => (Math.floor(x / r) + 4096) * 8192 + Math.floor(y / r) + 4096;
  items.forEach((it, i) => { const k = key(it.x, it.y); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i); });
  items.forEach((it, i) => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const j of grid.get(key(it.x + a * r, it.y + b * r)) ?? []) if (j < i && Math.hypot(items[j].x - it.x, items[j].y - it.y) < r) parent[find(i)] = find(j);
    }
  });
  const groups = new Map<number, Item[]>();
  items.forEach((it, i) => { const k = find(i); let g = groups.get(k); if (!g) groups.set(k, (g = [])); g.push(it); });
  return [...groups.values()].map((g) => {
    const x = g.reduce((a, b) => a + b.x, 0) / g.length, y = g.reduce((a, b) => a + b.y, 0) / g.length;
    const w = g.reduce((a, b) => a + (b.w ?? 1), 0);
    return { at: [Math.round(x), Math.round(y)] as [number, number], n: g.length, w: Math.round(w * 100) / 100, street: placeName(x, y), notes: [...new Set(g.map((i) => i.note).filter(Boolean))].slice(0, 4) };
  }).sort((a, b) => b.w - a.w || b.n - a.n);
}

// ------------------------------------------------------------------ the trip sample (simworld-trips.ts writes it)
export interface TripRec { k: number; kind: 'tight' | 'plain' | 'tramturn' | 'val'; nodes: number[]; seed: number; length: number }
export function loadTrips(): { recs: TripRec[]; routes: Route[] } {
  const f = `${OUT_DIR}/trips.json`;
  if (!existsSync(f)) throw new Error(`no ${f}: run tools/audit/simworld-trips.ts first`);
  const recs: TripRec[] = JSON.parse(readFileSync(f, 'utf8')).trips;
  return { recs, routes: recs.map((r) => new Route(st, r.nodes, names)) };
}
export function save(name: string, data: unknown) { writeFileSync(`${OUT_DIR}/${name}`, JSON.stringify(data, null, 1)); }
export const fmt = (v: number, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toString();
export const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : '-');
