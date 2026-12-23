// Writes the survey's man-made steps in the ground, which a height field on a 4 m grid cannot hold: the outdoor
// flights of steps, the retaining walls and made banks, and the raised forecourts that flights lead up to. The field
// (tools/lib/ground.mjs) runs smoothly across each; this file gives each its outline and heights, for a scene to draw
// the steps, the wall or the platform there.
//   npx tsx tools/export-steps.ts [out dir]          (default review/ground-export; MAP_FILE=<city file>)
// Needs data-raw/dbt/ground.json (node tools/fetch-dbt-ground.mjs).
//
// What it writes (steps.json), in the map's frame (metres east and south of 45.470 N, 9.190 E), heights in metres above
// sea level:
//  - flights: every outdoor flight of steps the survey records (an architectural detail of kind '02', "scalinata o
//    scala esterna di edificio"): its outline with each vertex's surveyed height, its lowest and highest vertex, the
//    risers that rise makes at RISER m, what its top meets (an open surface at the top's height, a building's
//    wall, or neither) and the field at its foot and its top. Some flights carry one height along a whole edge, or the
//    height of the wall they run beside: the heights are the survey's, unchecked;
//  - walls: every retaining wall and made bank (the survey's "muro di sostegno", "scarpata artificiale" and the like),
//    its kind, its outline with each vertex's height, the lowest and the highest. The survey draws them three ways:
//    a wall's plan (its two faces, each vertex at the wall's top), a standing ring (its foot line one way, its top
//    line back over nearly the same points), or a bank's plan (its top edge and its toe);
//  - platforms: an open space round a building (a yard of kind '03' or '08') that a flight borders and whose spot
//    heights stand PLATFORM_RISE or more over its outline (a church's sagrato, a raised forecourt): its outline, the
//    outline's height, the spot heights on it and their median (the platform's level), and the flights on its edge.
//    The field leaves those spot heights out.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Ground } from '../src/sim/ground';

const OUT = process.argv[2] ?? 'review/ground-export';
const MAP = process.env.MAP_FILE ?? 'public/data/milano.json';
const RISER = 0.165, PLATFORM_RISE = 0.3, MEET_M = 1, MEET_Z = 0.25;
const city = JSON.parse(readFileSync(MAP, 'utf8'));
const S = JSON.parse(readFileSync('data-raw/dbt/ground.json', 'utf8')).layers;
const G = new Ground(city.ground);
const field = (x: number, y: number) => G.base + G.at(x, y);
const r2 = (v: number) => Math.round(v * 100) / 100;
const ring = (q: number[]) => { const o: number[] = []; for (let k = 0; k + 2 < q.length; k += 3) o.push(q[k] / 10, q[k + 1] / 10, q[k + 2] / 100); return o; };
const median = (a: number[]) => { const s = a.filter(Number.isFinite).sort((p, q) => p - q); return s.length ? s[s.length >> 1] : NaN; };
const inside = (r: number[], x: number, y: number, n = 3) => { let c = false; for (let a = 0, b = r.length - n; a < r.length; b = a, a += n) if ((r[a + 1] > y) !== (r[b + 1] > y) && x < ((r[b] - r[a]) * (y - r[a + 1])) / (r[b + 1] - r[a + 1]) + r[a]) c = !c; return c; };
class Cells<T> {
  m = new Map<number, T[]>();
  constructor(public c: number) {}
  key(a: number, b: number) { return a * 100000 + b; }
  add(x: number, y: number, v: T) { const k = this.key(Math.floor(x / this.c), Math.floor(y / this.c)); let l = this.m.get(k); if (!l) this.m.set(k, (l = [])); l.push(v); }
  near(x: number, y: number) { const o: T[] = []; const a = Math.floor(x / this.c), b = Math.floor(y / this.c); for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) o.push(...(this.m.get(this.key(i, j)) ?? [])); return o; }
}

// ---- what a flight's top can meet: the open surfaces' vertices, and the buildings' outlines
const open = new Cells<number[]>(2);
for (const name of ['veicolare', 'stradale', 'ciclabile', 'pedonale', 'verde', 'yard']) for (const ft of S[name] ?? []) {
  if (ft.sed && ft.sed !== '01') continue;
  if (ft.liv === '01') continue;
  for (const q of ft.rings ?? []) { const r = ring(q); for (let k = 0; k < r.length; k += 3) if (Number.isFinite(r[k + 2])) open.add(r[k], r[k + 1], [r[k], r[k + 1], r[k + 2]]); }
}
const walls = new Cells<number[]>(2);
for (const v of S.volumes ?? []) { const q = v.ring ?? []; for (let k = 0; k + 3 < q.length; k += 2) { const ax = q[k] / 10, ay = q[k + 1] / 10, bx = q[k + 2] / 10, by = q[k + 3] / 10; const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay))); for (let t = 0; t <= n; t++) walls.add(ax + ((bx - ax) * t) / n, ay + ((by - ay) * t) / n, [ax + ((bx - ax) * t) / n, ay + ((by - ay) * t) / n]); } }

// ---- the flights
const flights: any[] = [], byFlight = new Cells<[number, number, number]>(2);
for (const ft of S.detail ?? []) {
  if (ft.ty !== '02') continue;
  const r = ring(ft.rings?.[0] ?? []);
  if (r.length < 9) continue;
  const zs: number[] = []; for (let k = 2; k < r.length; k += 3) zs.push(r[k]);
  const foot = Math.min(...zs.filter(Number.isFinite)), top = Math.max(...zs.filter(Number.isFinite));
  if (!Number.isFinite(foot)) continue;
  let meets = 'none';
  for (let k = 0; k < r.length && meets === 'none'; k += 3) if (r[k + 2] > top - 0.1) for (const p of open.near(r[k], r[k + 1])) if (Math.hypot(p[0] - r[k], p[1] - r[k + 1]) <= MEET_M && Math.abs(p[2] - top) <= MEET_Z) { meets = 'open'; break; }
  if (meets === 'none') for (let k = 0; k < r.length && meets === 'none'; k += 3) if (r[k + 2] > top - 0.1) for (const p of walls.near(r[k], r[k + 1])) if (Math.hypot(p[0] - r[k], p[1] - r[k + 1]) <= 0.5) { meets = 'building'; break; }
  const lo = [], hi = [];
  for (let k = 0; k < r.length; k += 3) { if (r[k + 2] < foot + 0.1) lo.push(field(r[k], r[k + 1])); if (r[k + 2] > top - 0.1) hi.push(field(r[k], r[k + 1])); }
  for (let k = 0; k < r.length; k += 3) byFlight.add(r[k], r[k + 1], [r[k], r[k + 1], ft.id]);
  flights.push({ id: ft.id, outline: r.map(r2), foot: r2(foot), top: r2(top), rise: r2(top - foot), risers: Math.round((top - foot) / RISER), meets, field: { foot: r2(median(lo)), top: r2(median(hi)) } });
}

// ---- the walls and banks
const KIND: Record<string, string> = { '04': 'retaining wall', '01': 'made bank', '0101': 'made bank, natural facing', '0102': 'made bank, built facing', '02': 'embankment', '03': 'gabion wall', '05': 'farming terrace', '95': 'other' };
const wallList: any[] = [];
for (const ft of S.muro ?? []) {
  const r = ring(ft.rings?.[0] ?? []);
  if (r.length < 9) continue;
  const zs = r.filter((_, i) => i % 3 === 2).filter(Number.isFinite);
  const e: any = { id: ft.id, kind: KIND[ft.ty] ?? ft.ty ?? 'unknown', outline: r.map(r2), low: r2(Math.min(...zs)), high: r2(Math.max(...zs)) };
  wallList.push(e);
}

// ---- the raised forecourts (the field's own rule, tools/lib/ground.mjs "a raised forecourt")
const spots: number[][] = []; const SP = S.spots;
for (let i = 0; i * 3 < SP.p.length; i++) if ((SP.sed?.[i] ?? '01') === '01' && Number.isFinite(SP.p[i * 3 + 2])) spots.push([SP.p[i * 3] / 10, SP.p[i * 3 + 1] / 10, SP.p[i * 3 + 2] / 100]);
const spotCells = new Cells<number[]>(20); for (const p of spots) spotCells.add(p[0], p[1], p);
const platforms: any[] = [];
for (const ft of S.yard ?? []) {
  if (ft.ty !== '03' && ft.ty !== '08') continue;
  const r = ring(ft.rings?.[0] ?? []);
  if (r.length < 12) continue;
  const edge = median(r.filter((_, i) => i % 3 === 2));
  if (!Number.isFinite(edge)) continue;
  const on = new Set<number>();
  for (let k = 0; k < r.length; k += 3) for (const p of byFlight.near(r[k], r[k + 1])) if (Math.hypot(p[0] - r[k], p[1] - r[k + 1]) < 1) on.add(p[2]);
  if (!on.size) continue;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < r.length; k += 3) { x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]); y0 = Math.min(y0, r[k + 1]); y1 = Math.max(y1, r[k + 1]); }
  const up: number[][] = [], seen = new Set<number[]>();
  for (let x = x0; x <= x1 + 20; x += 20) for (let y = y0; y <= y1 + 20; y += 20) for (const p of spotCells.near(x, y)) if (!seen.has(p)) { seen.add(p); if (p[2] >= edge + PLATFORM_RISE && inside(r, p[0], p[1])) up.push(p); }
  if (!up.length) continue;
  platforms.push({ id: ft.id, kind: ft.ty === '03' ? 'open space round a building' : 'man-made area', outline: r.map(r2), edge: r2(edge), level: r2(median(up.map((p) => p[2]))), spots: up.map((p) => p.map(r2)), flights: [...on] });
}

mkdirSync(OUT, { recursive: true });
const out = {
  note: 'The survey\'s outdoor flights of steps, retaining walls and made banks, and the raised forecourts flights lead up to (Comune di Milano, DBT 2020, CC BY). Heights as surveyed: a flight\'s vertices can carry one height along a whole edge. tools/export-steps.ts says what each field means.',
  frame: { map: 'x east, y south, metres from 45.470 N, 9.190 E', heights: 'metres above sea level; the page draws them less the datum, 120.1 m' },
  riser: RISER,
  flights, walls: wallList, platforms,
};
writeFileSync(join(OUT, 'steps.json'), JSON.stringify(out));
const count = (a: any[], f: (e: any) => boolean) => a.filter(f).length;
console.log(JSON.stringify({ flights: flights.length, 'rising 0.3 m or more': count(flights, (f) => f.rise >= 0.3), 'top on open ground': count(flights, (f) => f.meets === 'open'), 'top at a building': count(flights, (f) => f.meets === 'building'), walls: wallList.length, platforms: platforms.length }));
