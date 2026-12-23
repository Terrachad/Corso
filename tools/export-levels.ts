// Writes where the surveyed ground steps away from the city's height field: the sunken yards, the ramps down to
// courtyards and garages, the lowered squares and the raised ones, the platforms on steps. The field (tools/lib/ground.mjs)
// is the ground at the streets' level on a 4 m grid and keeps out what lies in such a pocket; this file gives each
// pocket its outline and its floor, for a scene to cut or raise there, with walls or steps along the outline.
//   npx tsx tools/export-levels.ts [out dir]          (default review/ground-export; MAP_FILE=<city file>)
// Needs data-raw/dbt/ground.json (node tools/fetch-dbt-ground.mjs).
//
// The survey's surfaces in the open at the ground's level (seat '01', level '02': carriageways, roads, footways, cycle
// tracks) are laid on a grid of CELL m, each cell at the surface's height there (from the surface's own outline,
// the nearest heights along it); a footway stands a kerb (KERB m) over the street, as the field does not. A cell
// more than STEP m under the field is sunken, more than STEP m over it raised. Cells of a kind that touch make one
// pocket; one under MIN_AREA m2 is left out (a gully, a manhole, a single step).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Ground } from '../src/sim/ground';

const OUT = process.argv[2] ?? 'review/ground-export';
const MAP = process.env.MAP_FILE ?? 'public/data/milano.json';
const CELL = 1, STEP = 0.5, KERB = 0.12, MIN_AREA = 6, WALL_M = 1.2, HOUSE_M = 1.5;
const city = JSON.parse(readFileSync(MAP, 'utf8'));
const S = JSON.parse(readFileSync('data-raw/dbt/ground.json', 'utf8')).layers;
const G = new Ground(city.ground), base = G.base;
const field = (x: number, y: number) => base + G.at(x, y);
const [bx0, by0, bx1, by1] = city.bounds.map((v: number) => v / 10);
const W = Math.ceil((bx1 - bx0) / CELL), H = Math.ceil((by1 - by0) / CELL);
const r2 = (v: number) => Math.round(v * 100) / 100, r1 = (v: number) => Math.round(v * 10) / 10;
const median = (a: number[]) => { if (!a.length) return NaN; const s = [...a].sort((p, q) => p - q); return s[s.length >> 1]; };

// ---- the surfaces that stand off the field somewhere, laid on the grid
const surf = new Float32Array(W * H).fill(NaN);
let looked = 0, laid = 0;
for (const name of ['veicolare', 'stradale', 'ciclabile', 'pedonale']) for (const ft of S[name] ?? []) {
  if (ft.sed !== '01' || ft.liv !== '02') continue;
  const kerb = name === 'pedonale' || name === 'ciclabile' ? KERB : 0;
  // (its outline every half metre, each point with its height)
  const pts: number[] = [], rings: number[][] = [];
  let off = false;
  for (const r of ft.rings ?? []) {
    const ring: number[] = [];
    for (let k = 0; k + 2 < r.length; k += 3) {
      const j = (k + 3) % r.length, ax = r[k] / 10, ay = r[k + 1] / 10, az = r[k + 2] / 100, bx = r[j] / 10, by = r[j + 1] / 10, bz = r[j + 2] / 100;
      ring.push(ax, ay);
      if (!Number.isFinite(az) || !Number.isFinite(bz)) continue;
      const m = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
      for (let q = 0; q < m; q++) { const t = q / m, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = az + (bz - az) * t - kerb; pts.push(x, y, z); if (Math.abs(z - field(x, y)) > STEP) off = true; }
    }
    if (ring.length >= 6) rings.push(ring);
  }
  if (!off || !rings.length) continue;
  looked++;
  const idx = new Map<number, number[]>();
  for (let k = 0; k < pts.length; k += 3) { const kk = Math.floor(pts[k] / 4) * 100000 + Math.floor(pts[k + 1] / 4); let l = idx.get(kk); if (!l) idx.set(kk, (l = [])); l.push(k); }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < rings[0].length; k += 2) { x0 = Math.min(x0, rings[0][k]); x1 = Math.max(x1, rings[0][k]); y0 = Math.min(y0, rings[0][k + 1]); y1 = Math.max(y1, rings[0][k + 1]); }
  for (let j = Math.max(0, Math.floor((y0 - by0) / CELL)); j <= Math.min(H - 1, Math.floor((y1 - by0) / CELL)); j++) {
    for (let i = Math.max(0, Math.floor((x0 - bx0) / CELL)); i <= Math.min(W - 1, Math.floor((x1 - bx0) / CELL)); i++) {
      const x = bx0 + (i + 0.5) * CELL, y = by0 + (j + 0.5) * CELL;
      let inside = false;
      for (const ring of rings) for (let a = 0, b = ring.length - 2; a < ring.length; b = a, a += 2) {
        if ((ring[a + 1] > y) !== (ring[b + 1] > y) && x < ((ring[b] - ring[a]) * (y - ring[a + 1])) / (ring[b + 1] - ring[a + 1]) + ring[a]) inside = !inside;
      }
      if (!inside) continue;
      // (the height there: the points of its outline within the nearest few metres, by inverse square distance)
      let sw = 0, sz = 0;
      for (let rr = 1; rr <= 64 && !sw; rr *= 2) {
        for (let a = Math.floor((x - rr * 4) / 4); a <= Math.floor((x + rr * 4) / 4); a++) for (let b = Math.floor((y - rr * 4) / 4); b <= Math.floor((y + rr * 4) / 4); b++) {
          for (const k of idx.get(a * 100000 + b) ?? []) { const d = (pts[k] - x) ** 2 + (pts[k + 1] - y) ** 2; if (d > (rr * 4) ** 2) continue; const w = 1 / Math.max(0.25, d); sw += w; sz += w * pts[k + 2]; }
        }
      }
      if (!sw) continue;
      surf[j * W + i] = sz / sw; laid++;
    }
  }
}

// ---- the pockets: sunken (-1) and raised (1) cells that touch
const kind = new Int8Array(W * H);
for (let k = 0; k < W * H; k++) {
  if (!Number.isFinite(surf[k])) continue;
  const d = surf[k] - field(bx0 + ((k % W) + 0.5) * CELL, by0 + (Math.floor(k / W) + 0.5) * CELL);
  kind[k] = d < -STEP ? -1 : d > STEP ? 1 : 0;
}
// (the surveyed walls, by their foot along the ground, to tell a walled edge from steps or a slope)
const wallPts: number[] = [];
for (const ft of S.muro ?? []) for (const r of ft.rings ?? []) for (let k = 0; k + 2 < r.length; k += 3) {
  const j = (k + 3) % r.length, ax = r[k] / 10, ay = r[k + 1] / 10, bx = r[j] / 10, by = r[j + 1] / 10, m = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
  for (let q = 0; q < m; q++) wallPts.push(ax + ((bx - ax) * q) / m, ay + ((by - ay) * q) / m);
}
const wallGrid = new Map<number, number[]>(), key = (x: number, y: number) => Math.floor(x / 4) * 100000 + Math.floor(y / 4);
for (let k = 0; k < wallPts.length; k += 2) { const kk = key(wallPts[k], wallPts[k + 1]); let l = wallGrid.get(kk); if (!l) wallGrid.set(kk, (l = [])); l.push(wallPts[k], wallPts[k + 1]); }
const nearWall = (x: number, y: number) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const l of [wallGrid.get(key(x, y) + a * 100000 + b)]) if (l) for (let k = 0; k < l.length; k += 2) if (Math.hypot(l[k] - x, l[k + 1] - y) <= WALL_M) return true; return false; };
// (the map's houses, by their outline, to name the ones a pocket meets)
const B = city.buildings, houseRings: { bi: number; ring: number[] }[] = [];
for (let i = 0, bi = 0; i < B.rings.length; bi++) {
  const st = B.rings[i], len = B.rings[i + 1], hc = B.rings[i + 2];
  const ring: number[] = [];
  for (let k = 0; k < len; k++) ring.push(B.coords[(st + k) * 2] / 10, B.coords[(st + k) * 2 + 1] / 10);
  houseRings.push({ bi, ring });
  i += 3 + hc;
}
const houseGrid = new Map<number, number[]>();
houseRings.forEach((h, n) => { const seen = new Set<number>(); for (let k = 0; k < h.ring.length; k += 2) { const kk = key(h.ring[k], h.ring[k + 1]); if (seen.has(kk)) continue; seen.add(kk); let l = houseGrid.get(kk); if (!l) houseGrid.set(kk, (l = [])); l.push(n); } });
const segDist = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)); return Math.hypot(ax + t * dx - x, ay + t * dy - y); };
const housesNear = (x: number, y: number) => {
  const o: number[] = [];
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const n of houseGrid.get(key(x, y) + a * 100000 + b) ?? []) {
    const r = houseRings[n].ring;
    for (let k = 0; k < r.length; k += 2) { const j = (k + 2) % r.length; if (segDist(x, y, r[k], r[k + 1], r[j], r[j + 1]) <= HOUSE_M) { o.push(houseRings[n].bi); break; } }
  }
  return o;
};

/** the outline of a set of cells: rings of corners, counter-clockwise round what is inside (holes the other way) */
function outline(cells: Set<number>): number[][] {
  const next = new Map<number, number[]>(), V = W + 1, at = (i: number, j: number) => j * V + i;
  const add = (a: number, b: number) => { let l = next.get(a); if (!l) next.set(a, (l = [])); l.push(b); };
  for (const c of cells) {
    const i = c % W, j = Math.floor(c / W);
    if (j === 0 || !cells.has(c - W)) add(at(i, j), at(i + 1, j));
    if (i === W - 1 || !cells.has(c + 1)) add(at(i + 1, j), at(i + 1, j + 1));
    if (j === H - 1 || !cells.has(c + W)) add(at(i + 1, j + 1), at(i, j + 1));
    if (i === 0 || !cells.has(c - 1)) add(at(i, j + 1), at(i, j));
  }
  const rings: number[][] = [];
  for (const [start] of next) {
    while ((next.get(start) ?? []).length) {
      const ring: number[] = [];
      let v = start;
      do {
        const l = next.get(v)!, w = l.pop()!;
        if (!l.length) next.delete(v);
        ring.push(v); v = w;
      } while (v !== start && next.has(v));
      // (corners where the outline goes straight on are left out)
      const pts = ring.map((p) => [bx0 + (p % V) * CELL, by0 + Math.floor(p / V) * CELL]);
      const keep: number[] = [];
      for (let k = 0; k < pts.length; k++) {
        const a = pts[(k + pts.length - 1) % pts.length], b = pts[k], c = pts[(k + 1) % pts.length];
        if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) !== 0) keep.push(r1(b[0]), r1(b[1]));
      }
      if (keep.length >= 6) rings.push(keep);
    }
  }
  return rings;
}

const seen = new Uint8Array(W * H), pockets: unknown[] = [];
let sunken = 0, raised = 0;
for (let s = 0; s < W * H; s++) {
  if (!kind[s] || seen[s]) continue;
  const k0 = kind[s], cells = new Set<number>([s]), list = [s];
  seen[s] = 1;
  for (let q = 0; q < list.length; q++) {
    const c = list[q], i = c % W, j = Math.floor(c / W);
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = i + di, jj = j + dj, n = jj * W + ii;
      if (ii < 0 || jj < 0 || ii >= W || jj >= H || seen[n] || kind[n] !== k0) continue;
      seen[n] = 1; cells.add(n); list.push(n);
    }
  }
  const area = cells.size * CELL * CELL;
  if (area < MIN_AREA) continue;
  const floor: number[] = [], rim: number[] = [];
  let cx = 0, cy = 0;
  for (const c of cells) { floor.push(surf[c]); const x = bx0 + ((c % W) + 0.5) * CELL, y = by0 + (Math.floor(c / W) + 0.5) * CELL; cx += x; cy += y; }
  cx /= cells.size; cy /= cells.size;
  const rings = outline(cells);
  // (along the outline: the field there (the street's level round it), whether a surveyed wall stands on it, and the houses it meets)
  let walled = 0, along = 0;
  const houses = new Set<number>();
  for (const ring of rings) for (let k = 0; k < ring.length; k += 2) {
    const j = (k + 2) % ring.length, ax = ring[k], ay = ring[k + 1], bx = ring[j], by = ring[j + 1], m = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay)));
    for (let q = 0; q < m; q++) { const x = ax + ((bx - ax) * q) / m, y = ay + ((by - ay) * q) / m; rim.push(field(x, y)); along++; if (nearWall(x, y)) walled++; for (const h of housesNear(x, y)) houses.add(h); }
  }
  floor.sort((p, q) => p - q);
  const f = { low: r2(floor[0]), median: r2(median(floor)), high: r2(floor[floor.length - 1]) }, rm = r2(median(rim));
  if (k0 < 0) sunken++; else raised++;
  pockets.push({ kind: k0 < 0 ? 'sunken' : 'raised', at: [r1(cx), r1(cy)], area: Math.round(area), floor: f, rim: rm, step: r2(f.median - rm),
    walled: r2(walled / Math.max(1, along)), houses: [...houses].sort((p, q) => p - q), outline: rings });
}
pockets.sort((p: any, q: any) => q.area - p.area);
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'levels.json'), JSON.stringify({
  note: 'Where the surveyed ground (Comune di Milano, DBT 2020, CC BY) stands more than 0.5 m under (sunken) or over (raised) the height field: '
    + 'sunken yards, ramps down to courtyards and garages, lowered and raised squares, platforms on steps. The field keeps the streets\' level '
    + 'and leaves these out; draw each at its own floor, with walls or steps along its outline. floor: the surveyed surface inside (m above sea '
    + 'level, the street\'s level: a footway\'s kerb taken off), low, median, high (a high far over low is a ramp or a flight of steps). rim: the '
    + 'field along the outline. step: floor median less rim. walled: share of the outline within 1.2 m of a surveyed wall (the rest is steps, a '
    + 'ramp or a kerb; the survey does not say which). houses: the map\'s buildings (city-file order, as houses.json) within 1.5 m of the outline. '
    + 'outline: rings of x, y in the map frame (x east, y south, m), the first the outer one, cells of 1 m.',
  frame: { map: 'x east, y south, metres from 45.470 N, 9.190 E', heights: 'metres above sea level; the page draws them less the datum, 120.1 m' },
  pockets,
}));
console.log(`wrote ${join(OUT, 'levels.json')}: ${sunken} sunken and ${raised} raised pockets of ${MIN_AREA} m2 or more (${looked} surfaces stand off the field somewhere, ${laid} cells laid)`);
