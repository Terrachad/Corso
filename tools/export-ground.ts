// Writes the city's ground, its buildings' feet and its water for other tools (Blender scenes, checks) to read
// without the page: the height field of the map (`ground`, tools/lib/ground.mjs) as plain floats, the survey's
// building volumes with their foot heights, the foot and plinth each of the map's houses stands on in the page, and
// the water bodies with their levels, their banks and the bridges over them.
//   npx tsx tools/export-ground.ts [out dir]          (default review/ground-export; MAP_FILE=<city file>)
// Needs data-raw/dbt/ground.json (node tools/fetch-dbt-ground.mjs) for the survey's own layers.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { Ground } from '../src/sim/ground';
import { Lift } from '../src/city/lift';
import { houseGround } from '../src/city/buildingsNext';

const OUT = process.argv[2] ?? 'review/ground-export';
const MAP = process.env.MAP_FILE ?? 'public/data/milano.json';
const city = JSON.parse(readFileSync(MAP, 'utf8'));
if (!city.ground) { console.error(`${MAP} has no ground: build it first (npm run ground)`); process.exit(1); }
const survey = existsSync('data-raw/dbt/ground.json') ? JSON.parse(readFileSync('data-raw/dbt/ground.json', 'utf8')).layers : null;
const G = new Ground(city.ground);
const L = Lift.forMap(city.ground, city.graph, city.asphalt);
const base = G.base, n = G.n;
mkdirSync(OUT, { recursive: true });
const r1 = (v: number) => Math.round(v * 10) / 10, r2 = (v: number) => Math.round(v * 100) / 100;

// ---- the height field: n x n float32, metres above sea level, row by row from the north-west corner
const f32 = new Float32Array(n * n);
for (let i = 0; i < n * n; i++) f32[i] = G.h[i] + base;
writeFileSync(join(OUT, 'ground-field.f32'), Buffer.from(f32.buffer));
const frame = {
  map: 'x east, y south, in metres from 45.470 N, 9.190 E (the city file\'s own frame: its coordinates are decimetres of it)',
  toLatLon: 'lat = 45.470 - y / 6371008.8 * 180 / pi;  lon = 9.190 + x / (6371008.8 * cos(45.470 deg)) * 180 / pi',
  heights: 'metres above sea level (the survey\'s, RDN2008 / Genova); the page draws them less `datum`',
};
writeFileSync(join(OUT, 'ground-field.json'), JSON.stringify({
  file: 'ground-field.f32', format: 'float32 little-endian, n x n, row j (y) after row j - 1, column i (x) along each row',
  n, step: G.step, x0: G.x0, y0: G.z0, datum: base,
  node: 'the height of node (i, j) is at x = x0 + i * step, y = y0 + j * step; between nodes the page reads the field through a mesh within `meshError` of it',
  meshError: 0.2,
  pastSquare: { edge: r2(G.edge + base), tiltEast: G.tiltX, tiltSouth: G.tiltZ, note: 'past the square the ground is the plane edge + tiltEast * x + tiltSouth * y' },
  box: city.bounds.map((v: number) => v / 10), source: G.source, frame,
}, null, 1));

// ---- the map's houses: the floor each stands on in the page and the foot of its plinth
const R = city.buildings.rings, C = city.buildings.coords, houses: unknown[] = [];
for (let i = 0, bi = 0; i < R.length; bi++) {
  const start = R[i], len = R[i + 1], hc = R[i + 2], holes = R.slice(i + 3, i + 3 + hc);
  i += 3 + hc;
  const rings: { x: number[]; z: number[] }[] = [];
  let s = start;
  for (const m of [len, ...holes]) { const r = { x: [] as number[], z: [] as number[] }; for (let k = 0; k < m; k++) { r.x.push(C[(s + k) * 2] / 10); r.z.push(C[(s + k) * 2 + 1] / 10); } rings.push(r); s += m; }
  const mh = city.buildings.minHeight[bi] / 10, canopy = (city.buildings.kind[bi] & 7) === 5;
  const gr = houseGround(L, { rings, canopy, bi });
  let cx = 0, cz = 0;
  for (let k = 0; k < len; k++) { cx += rings[0].x[k] / len; cz += rings[0].z[k] / len; }
  houses.push({ i: bi, x: r1(cx), y: r1(cz), height: city.buildings.height[bi] / 10, minHeight: mh, canopy: canopy || undefined,
    floor: canopy ? undefined : r2(gr.lift + base), plinthFoot: canopy || mh > 0 ? undefined : r2(gr.low + base),
    ...(gr.survey !== undefined ? { surveyFoot: r2(gr.survey + base) } : {}), ...(gr.tilt ? { slope: gr.tilt.map((t) => Math.round(t * 1e4) / 1e4) } : {}) });
}
writeFileSync(join(OUT, 'houses.json'), JSON.stringify({ note: 'the map\'s buildings in the order of the city file: centroid (map frame), height and the height its walls start at (m), the floor it stands on in the page at its middle and the foot of its plinth (m above sea level); surveyFoot: the survey\'s own foot under it, where one was found; slope: a long house on falling ground follows it, its floor rising that much a metre east and south', frame, houses }));

// ---- the survey's building volumes: their foot (m above sea level), their top, their outline (map frame)
if (survey) {
  const vols = (survey.volumes ?? []).filter((v: any) => v.foot != null && v.ring).map((v: any) => {
    const ring: number[] = [];
    for (let k = 0; k + 1 < v.ring.length; k += 2) ring.push(r1(v.ring[k] / 10), r1(v.ring[k + 1] / 10));
    return { id: v.id, foot: v.foot / 100, top: v.qe != null ? v.qe / 100 : undefined, portico: v.por, ring };
  });
  writeFileSync(join(OUT, 'building-feet.json'), JSON.stringify({ note: 'Comune di Milano, DBT 2020 (CC BY): every building volume with the height of its foot and of its top (m above sea level), its outline x, y pairs in the map frame. portico: the survey\'s own code, as it gives it', frame, volumes: vols }));
}

// ---- the water: each body's level, its banks every 2 m, and the bridges over it
const inRing = (x: number, y: number, r: number[]) => {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const nodeAt = (x: number, y: number) => {
  const i = Math.round((x - G.x0) / G.step), j = Math.round((y - G.z0) / G.step);
  return i < 0 || j < 0 || i >= n || j >= n ? NaN : G.h[j * n + i] + base;
};
const median = (a: number[]) => { if (!a.length) return NaN; const s = [...a].sort((p, q) => p - q); return s[s.length >> 1]; };
// (the survey's points that tell a bank: its walls' tops, and the surfaces along the water's edge)
const walls: number[] = [], edges: number[] = [], waterPts: number[] = [];
if (survey) {
  for (const ft of survey.muro ?? []) for (const r of ft.rings ?? []) for (let k = 0; k + 2 < r.length; k += 3) walls.push(r[k] / 10, r[k + 1] / 10, r[k + 2] / 100);
  for (const name of ['veicolare', 'stradale', 'ciclabile', 'pedonale']) for (const ft of survey[name] ?? []) {
    if (ft.liv === '01') continue;
    for (const r of ft.rings ?? []) for (let k = 0; k + 2 < r.length; k += 3) edges.push(r[k] / 10, r[k + 1] / 10, r[k + 2] / 100, ft.sed === '02' ? 1 : 0);
  }
  for (const [name, list] of Object.entries(survey)) if (name.startsWith('water-')) for (const ft of list as any[]) for (const r of ft.rings ?? []) for (let k = 0; k + 2 < r.length; k += 3) waterPts.push(r[k] / 10, r[k + 1] / 10, r[k + 2] / 100);
}
const grid = (pts: number[], stride: number) => {
  const m = new Map<number, number[]>();
  for (let k = 0; k < pts.length; k += stride) { const key = Math.floor(pts[k] / 10) * 100000 + Math.floor(pts[k + 1] / 10); let l = m.get(key); if (!l) m.set(key, (l = [])); l.push(k); }
  return (x: number, y: number, r: number, fn: (k: number) => void) => {
    for (let a = Math.floor((x - r) / 10); a <= Math.floor((x + r) / 10); a++) for (let b = Math.floor((y - r) / 10); b <= Math.floor((y + r) / 10); b++)
      for (const k of m.get(a * 100000 + b) ?? []) if (Math.hypot(pts[k] - x, pts[k + 1] - y) <= r) fn(k);
  };
};
const nearWalls = grid(walls, 3), nearEdges = grid(edges, 4), nearWater = grid(waterPts, 3);
type Body = { kind: 'area' | 'canal'; ring?: number[]; line?: number[]; width?: number };
const bodies: Body[] = [];
{
  const A = city.areas;
  for (let i = 0, idx = 0; i < A.rings.length; idx++) {
    const st = A.rings[i], len = A.rings[i + 1], hc = A.rings[i + 2];
    if (A.kind[idx] === 2) { const ring: number[] = []; for (let k = 0; k < len; k++) ring.push(A.coords[(st + k) * 2] / 10, A.coords[(st + k) * 2 + 1] / 10); bodies.push({ kind: 'area', ring }); }
    i += 3 + hc;
  }
  for (let i = 0; i < city.paths.length; ) {
    const w = city.paths[i], m = city.paths[i + 1];
    if (w < 0) bodies.push({ kind: 'canal', line: city.paths.slice(i + 2, i + 2 + m * 2).map((v: number) => v / 10), width: -w / 10 });
    i += 2 + m * 2;
  }
}
let lvl = 0;
const inSquare = (x: number, y: number) => x >= G.x0 && y >= G.z0 && x <= G.x1 && y <= G.z1;
const bank = (x: number, y: number, nx: number, ny: number) => {
  // (the ground 3 m out from the water's edge, the highest wall top within 2.5 m of the edge, the survey's surfaces
  // within 3 m of it on the land side)
  const out: Record<string, number> = { x: r1(x), y: r1(y), ground: r2(G.at(x + nx * 3, y + ny * 3) + base) };
  // (a wall's top no lower than the water and no more than 8 m over it: the survey's walls also run under the ground)
  let coping = -Infinity;
  nearWalls(x, y, 2.5, (k) => { if (walls[k + 2] >= lvl - 0.5 && walls[k + 2] <= lvl + 8) coping = Math.max(coping, walls[k + 2]); });
  if (coping > -Infinity) out.coping = r2(coping);
  const sv: number[] = [];
  nearEdges(x + nx * 1.5, y + ny * 1.5, 3, (k) => { if (!edges[k + 3]) sv.push(edges[k + 2]); });
  if (sv.length) out.edge = r2(median(sv));
  return out;
};
const outWater = bodies.map((b, bi) => {
  const pts: number[] = [], banks: unknown[] = [];
  const surveyed: number[] = [];
  if (b.ring) {
    const r = b.ring;
    let area = 0;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) area += (r[j] - r[i]) * (r[j + 1] + r[i + 1]);
    const sgn = area > 0 ? 1 : -1;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < r.length; k += 2) { x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]); y0 = Math.min(y0, r[k + 1]); y1 = Math.max(y1, r[k + 1]); }
    for (let x = Math.ceil(x0 / G.step) * G.step; x <= x1; x += G.step) for (let y = Math.ceil(y0 / G.step) * G.step; y <= y1; y += G.step) if (inRing(x, y, r)) { pts.push(nodeAt(x, y)); nearWater(x, y, 3, (k) => surveyed.push(waterPts[k + 2])); }
    lvl = median(pts.filter(Number.isFinite));
    for (let i = 0; i + 2 < r.length + 2; i += 2) {
      const ax = r[i], ay = r[i + 1], bx = r[(i + 2) % r.length], by = r[(i + 3) % r.length], len = Math.hypot(bx - ax, by - ay);
      if (len < 0.1) continue;
      const nx = (sgn * (by - ay)) / len, ny = (-sgn * (bx - ax)) / len;
      for (let s = 0; s < len; s += 2) { const x = ax + ((bx - ax) * s) / len, y = ay + ((by - ay) * s) / len; if (inSquare(x, y)) banks.push(bank(x, y, nx, ny)); }
    }
  } else if (b.line) {
    const l = b.line, hw = b.width! / 2;
    for (let i = 0; i + 1 < l.length; i += 2) if (inSquare(l[i], l[i + 1])) pts.push(nodeAt(l[i], l[i + 1]));
    lvl = median(pts.filter(Number.isFinite));
    pts.length = 0;
    for (let i = 0; i + 3 < l.length; i += 2) {
      const ax = l[i], ay = l[i + 1], bx = l[i + 2], by = l[i + 3], len = Math.hypot(bx - ax, by - ay);
      if (len < 0.1) continue;
      const nx = (by - ay) / len, ny = -(bx - ax) / len;
      for (let s = 0; s < len; s += 2) {
        const x = ax + ((bx - ax) * s) / len, y = ay + ((by - ay) * s) / len;
        if (!inSquare(x, y)) continue;
        pts.push(nodeAt(x, y)); nearWater(x, y, hw + 1, (k) => surveyed.push(waterPts[k + 2]));
        banks.push({ side: 'right', ...bank(x + nx * hw, y + ny * hw, nx, ny) }, { side: 'left', ...bank(x - nx * hw, y - ny * hw, -nx, -ny) });
      }
    }
  }
  const level = median(pts.filter(Number.isFinite));
  return { id: bi, kind: b.kind, ...(b.ring ? { ring: b.ring.map(r1) } : { line: b.line!.map(r1), width: b.width }),
    level: r2(level), levelFrom: surveyed.length ? `the survey's water surface (${surveyed.length} points, median ${r2(median(surveyed))} m)` : 'the lowest ground along its banks, 0.5 m under it (the survey has no water surface here)',
    bed: null, banks };
});
// (the bridges: the survey's bridge outlines over a water body, with the heights of their decks)
const bridges: unknown[] = [];
if (survey) for (const ft of survey.ponte ?? []) for (const r of ft.rings ?? []) {
  const xy: number[] = [], zs: number[] = [];
  for (let k = 0; k + 2 < r.length; k += 3) { xy.push(r[k] / 10, r[k + 1] / 10); if (Number.isFinite(r[k + 2])) zs.push(r[k + 2] / 100); }
  const over = outWater.filter((w: any) => {
    for (let k = 0; k < xy.length; k += 2) {
      if (w.ring && inRing(xy[k], xy[k + 1], w.ring)) return true;
      if (w.line) for (let i = 0; i + 3 < w.line.length; i += 2) {
        const ax = w.line[i], ay = w.line[i + 1], dx = w.line[i + 2] - ax, dy = w.line[i + 3] - ay, t = Math.max(0, Math.min(1, ((xy[k] - ax) * dx + (xy[k + 1] - ay) * dy) / (dx * dx + dy * dy || 1)));
        if (Math.hypot(ax + dx * t - xy[k], ay + dy * t - xy[k + 1]) <= w.width / 2 + 4) return true;
      }
    }
    return false;
  }).map((w: any) => w.id);
  if (!over.length) continue;
  // (the deck's own surfaces on the structure inside the outline)
  const deck: number[] = [];
  for (let k = 0; k < edges.length; k += 4) if (edges[k + 3] && inRing(edges[k], edges[k + 1], xy)) deck.push(edges[k + 2]);
  const dz = deck.length ? deck : zs;
  bridges.push({ id: ft.id, over, outline: xy.map(r1), deck: dz.length ? { min: r2(Math.min(...dz)), max: r2(Math.max(...dz)), median: r2(median(dz)) } : null, deckFrom: deck.length ? 'the survey\'s road and footway surfaces on the bridge' : 'the bridge outline\'s own heights' });
}
writeFileSync(join(OUT, 'water.json'), JSON.stringify({
  note: 'the map\'s water bodies (areas and canals with their widths, map frame) with their level (m above sea level), their banks every 2 m (ground: the ground 3 m out from the water\'s edge; coping: the highest top of a surveyed wall within 2.5 m; edge: the surveyed surfaces on the land side), and the surveyed bridges over them with their deck heights. bed: the survey has no depth for the water, and the field none either',
  frame, water: outWater, bridges,
}));
console.log(`wrote ${OUT}: the field (${n} x ${n}), ${houses.length} houses, ${survey ? (survey.volumes ?? []).length : 0} volumes, ${outWater.length} water bodies, ${bridges.length} bridges`);
