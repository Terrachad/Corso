// Headless check of the houses' roofs: builds the houses under node and reads every roof triangle the builder laid,
// by the building it belongs to. A roof must keep to its own outline, lie on no neighbour's roof, cover no place
// twice, and every slope must be the plane that rises from one of its own eaves.
//   node node_modules/tsx/dist/cli.mjs tools/world/check-roofs.ts            (ROOFS=0: the slope round a level top)
//   OUT=<file.json>: the counts and the worst roofs, with where they stand
//
// Counted (lengths in metres; a triangle is drawn in by 3 cm before it is measured, so a shared edge is no overlap):
//   outside   roof triangles with any part outside their own outline (holes are outside)
//   neighbour pairs of roof triangles of two buildings that overlap in plan, and how many of those lie in one plane
//             (within 5 cm of each other where they overlap: these fight for the same pixels)
//   twice     pairs of triangles of one roof that overlap in plan within 5 cm of each other
//   beyond    of those, the triangles with any part over a courtyard of their own or more than the eave's 0.5 m
//             outside the outer wall (an eave over open air is allowed that much)
//   offplane  sloped triangles that lie in none of the planes their roof is made of (wrongPitch), or in a plane that
//             does not rise from an edge of the roof's plan (noEdge). A ridged roof names its planes: all at the
//             pitch, each from an edge of the house, from an eave carried on past a gable, or from the turn of an
//             inward corner; the older roofs are measured triangle by triangle
//   level     level triangles inside a ridged roof below its top (a slab where a slope should be)
import './pageEnv';
import { readFileSync, writeFileSync } from 'node:fs';
import earcut from 'earcut';
import ClipperLib from 'clipper-lib';
import type { CityFile } from '../../src/city/data';
import { F32 } from '../../src/city/geomUtil';
import { buildBuildingsNext, type RoofProbe } from '../../src/city/buildingsNext';

const f: CityFile = JSON.parse(readFileSync(process.env.MAP_FILE ?? 'public/data/milano.json', 'utf8'));
const ridged = process.env.ROOFS !== '0';
const probe: RoofProbe[] = [];
const t0 = performance.now();
const built = buildBuildingsNext(f, new F32(), 400, { roofs: ridged, probe });
const buildMs = performance.now() - t0;

const IN = 0.03, AREA = 1e-4, PLANE = 0.05;
type Tri = { b: number; mh: number; kind: string; x: Float64Array; y: Float64Array; z: Float64Array; ix: number[]; iz: number[] | null; level: boolean };

/** a triangle's plan drawn in by `d` (null: nothing is left of it) */
function drawnIn(x: ArrayLike<number>, z: ArrayLike<number>, d: number): [number[], number[]] | null {
  const a2 = (x[1] - x[0]) * (z[2] - z[0]) - (z[1] - z[0]) * (x[2] - x[0]);
  if (Math.abs(a2) < 1e-9) return null;
  const s = a2 > 0 ? 1 : -1, L: [number, number, number][] = [];
  for (let k = 0; k < 3; k++) {
    const j = (k + 1) % 3, ex = x[j] - x[k], ez = z[j] - z[k], l = Math.hypot(ex, ez);
    if (l < 1e-9) return null;
    // (the way in: to the left of an edge of a triangle wound to the left)
    const nx = (-s * ez) / l, nz = (s * ex) / l;
    L.push([nx, nz, nx * x[k] + nz * z[k] + d]);
  }
  const ox: number[] = [], oz: number[] = [];
  for (let k = 0; k < 3; k++) {
    const [a1, b1, c1] = L[(k + 2) % 3], [a2b, b2, c2] = L[k], det = a1 * b2 - a2b * b1;
    if (Math.abs(det) < 1e-12) return null;
    ox.push((c1 * b2 - c2 * b1) / det); oz.push((a1 * c2 - a2b * c1) / det);
  }
  // (drawn in past its own middle: the corners have changed sides)
  for (let k = 0; k < 3; k++) { const [a, b, c] = L[(k + 1) % 3]; if (a * ox[k] + b * oz[k] - c < -1e-9) return null; }
  return [ox, oz];
}
/** the area two convex outlines share, and the middle of it */
function shared(ax: number[], az: number[], bx: ArrayLike<number>, bz: ArrayLike<number>): [number, number, number] {
  let px = ax.slice(), pz = az.slice();
  const nb = bx.length;
  let turn = 0;
  for (let k = 0; k < nb; k++) { const j = (k + 1) % nb; turn += bx[k] * bz[j] - bx[j] * bz[k]; }
  const s = turn > 0 ? 1 : -1;
  for (let k = 0; k < nb && px.length; k++) {
    const j = (k + 1) % nb, ex = bx[j] - bx[k], ez = bz[j] - bz[k];
    const qx: number[] = [], qz: number[] = [];
    for (let i = 0, n = px.length; i < n; i++) {
      const m = (i + 1) % n;
      const d0 = s * (ex * (pz[i] - bz[k]) - ez * (px[i] - bx[k])), d1 = s * (ex * (pz[m] - bz[k]) - ez * (px[m] - bx[k]));
      if (d0 >= 0) { qx.push(px[i]); qz.push(pz[i]); }
      if ((d0 >= 0) !== (d1 >= 0)) { const t = d0 / (d0 - d1); qx.push(px[i] + (px[m] - px[i]) * t); qz.push(pz[i] + (pz[m] - pz[i]) * t); }
    }
    px = qx; pz = qz;
  }
  if (px.length < 3) return [0, 0, 0];
  let a = 0, cx = 0, cz = 0;
  for (let i = 0, n = px.length; i < n; i++) { const m = (i + 1) % n, w = px[i] * pz[m] - px[m] * pz[i]; a += w; cx += (px[i] + px[m]) * w; cz += (pz[i] + pz[m]) * w; }
  if (Math.abs(a) < 1e-12) return [0, 0, 0];
  return [Math.abs(a) / 2, cx / (3 * a), cz / (3 * a)];
}
/** a triangle's height over a point of its plan */
function heightAt(t: Tri, x: number, z: number) {
  const e1x = t.x[1] - t.x[0], e1y = t.y[1] - t.y[0], e1z = t.z[1] - t.z[0], e2x = t.x[2] - t.x[0], e2y = t.y[2] - t.y[0], e2z = t.z[2] - t.z[0];
  const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
  return t.y[0] - (nx * (x - t.x[0]) + nz * (z - t.z[0])) / ny;
}

const ROOF = new Set(['slope', 'slope0', 'top0', 'flat', 'cap']);
const tris: Tri[] = [];
const kinds: Record<string, number> = {};
/** the counts by the kind of triangle, to see what they are made of */
const by: Record<string, number> = {};
const per = new Map<number, { outside: number; outsideM2: number; nb: number; flush: number; twice: number; off: number; level: number; x: number; z: number; kind: string }>();
let terraceM2 = 0, ledgeM2 = 0; const terraces = new Set<number>();
let fort = 0, fortM2 = 0, beyond = 0, beyondM2 = 0, gabled = 0, hipped = 0, outside = 0, outsideM2 = 0, offPitch = 0, offEdge = 0, offEdgeEave = 0, level = 0, levelM2 = 0, slopeTris = 0, slopeM2 = 0;
const pitchOf = (k: string) => (k === 'slope' ? 0.5 : 0.62);
for (const p of probe) {
  const kind = p.runs.some((r) => r[0] === 'slope' && r[2] > r[1]) ? 'ridged' : p.runs.some((r) => r[0] === 'slope0') ? 'simple' : p.runs.some((r) => r[0] === 'flat') ? 'flat' : 'other';
  kinds[kind] = (kinds[kind] ?? 0) + 1;
  const st = { outside: 0, outsideM2: 0, nb: 0, flush: 0, twice: 0, off: 0, level: 0, x: p.rings[0].x[0], z: p.rings[0].z[0], kind };
  per.set(p.bi, st);
  // the outline as triangles
  const flat: number[] = [], holes: number[] = [];
  p.rings.forEach((r, ri) => { if (ri) holes.push(flat.length / 2); for (let k = 0; k < r.x.length; k++) flat.push(r.x[k], r.z[k]); });
  const fp = earcut(flat, holes, 2);
  // (and with the eave's room: the outer ring carried out by 0.5 m, the courtyards as they are)
  const wide: number[] = [], wideHoles: number[] = [];
  {
    const off = new ClipperLib.ClipperOffset(2, 0.25), out: { X: number; Y: number }[][] = [];
    off.AddPath(p.rings[0].x.map((x, k) => ({ X: Math.round(x * 1000), Y: Math.round(p.rings[0].z[k] * 1000) })), ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
    off.Execute(out, 530);
    const o = out.sort((a, b) => Math.abs(ClipperLib.Clipper.Area(b)) - Math.abs(ClipperLib.Clipper.Area(a)))[0] ?? [];
    for (const q of o) wide.push(q.X / 1000, q.Y / 1000);
    p.rings.slice(1).forEach((r) => { wideHoles.push(wide.length / 2); for (let k = 0; k < r.x.length; k++) wide.push(r.x[k], r.z[k]); });
  }
  const wp = earcut(wide, wideHoles, 2);
  if (kind === 'ridged') { if (p.gabled) gabled++; else hipped++; }
  const planOf = p.region ?? p.rings;
  const mine: Tri[] = [];
  let top = p.h;
  for (let ri = 0; ri < p.runs.length; ri++) {
    const [k, from] = p.runs[ri];
    if (!ROOF.has(k)) continue;
    const to = p.runs[ri][2];
    for (let i = from; i < to; i += 3) {
      const t: Tri = { b: p.bi, mh: p.mh, kind: k, x: new Float64Array(3), y: new Float64Array(3), z: new Float64Array(3), ix: [], iz: null, level: false };
      for (let c = 0; c < 3; c++) { const v = p.idx.a[i + c] * 3; t.x[c] = p.pos.a[v]; t.y[c] = p.pos.a[v + 1]; t.z[c] = p.pos.a[v + 2]; }
      const d = drawnIn(t.x, t.z, IN);
      if (!d) continue;
      [t.ix, t.iz] = d;
      t.level = Math.max(t.y[0], t.y[1], t.y[2]) - Math.min(t.y[0], t.y[1], t.y[2]) < 0.005;
      if (k !== 'cap') top = Math.max(top, t.y[0], t.y[1], t.y[2]);
      mine.push(t); tris.push(t);
    }
  }
  for (const t of mine) {
    // ---- outside its own outline: what of the triangle no part of the outline covers
    let a = Math.abs((t.ix[1] - t.ix[0]) * (t.iz![2] - t.iz![0]) - (t.iz![1] - t.iz![0]) * (t.ix[2] - t.ix[0])) / 2, covered = 0;
    const x0 = Math.min(...t.ix), x1 = Math.max(...t.ix), z0 = Math.min(...t.iz!), z1 = Math.max(...t.iz!);
    for (let q = 0; q < fp.length; q += 3) {
      const bx = [flat[fp[q] * 2], flat[fp[q + 1] * 2], flat[fp[q + 2] * 2]], bz = [flat[fp[q] * 2 + 1], flat[fp[q + 1] * 2 + 1], flat[fp[q + 2] * 2 + 1]];
      if (Math.max(...bx) < x0 || Math.min(...bx) > x1 || Math.max(...bz) < z0 || Math.min(...bz) > z1) continue;
      covered += shared(t.ix, t.iz!, bx, bz)[0];
    }
    if (a - covered > Math.max(AREA, a * 1e-3)) {
      outside++; outsideM2 += a - covered;
      let within = 0;
      for (let q = 0; q < wp.length; q += 3) {
        const bx = [wide[wp[q] * 2], wide[wp[q + 1] * 2], wide[wp[q + 2] * 2]], bz = [wide[wp[q] * 2 + 1], wide[wp[q + 1] * 2 + 1], wide[wp[q + 2] * 2 + 1]];
        if (Math.max(...bx) < x0 || Math.min(...bx) > x1 || Math.max(...bz) < z0 || Math.min(...bz) > z1) continue;
        within += shared(t.ix, t.iz!, bx, bz)[0];
      }
      // (a fortress's corbel table stands out round its own courts too: counted apart)
      if (a - within > Math.max(AREA, a * 1e-3) && p.fort) { fortM2 += a - within; fort++; }
      else if (a - within > Math.max(AREA, a * 1e-3)) { by[`beyond ${t.kind} ${kind}`] = (by[`beyond ${t.kind} ${kind}`] ?? 0) + 1; beyond++; beyondM2 += a - within; st.outside++; st.outsideM2 += a - within; }
    }
    if (t.kind === 'cap') continue;
    // ---- its plane
    if (t.level) {
      if (kind === 'ridged' && t.kind === 'slope' && t.y[0] > p.h + 0.02 && t.y[0] < top - 0.02) { level++; levelM2 += a; st.level++; }
      // (level and above the eave: a terrace left in the middle of a block deeper than any slope runs; level at the eave: a ledge)
      else if (kind === 'ridged' && t.kind === 'slope') { if (t.y[0] > p.h + 0.02) { terraceM2 += a; terraces.add(p.bi); } else ledgeM2 += a; }
      continue;
    }
    if (t.kind !== 'slope' && t.kind !== 'slope0') continue;
    slopeTris++; slopeM2 += a;
    if (p.planes) {
      // (a ridged roof says which planes it is made of: each corner of the triangle must lie within a centimetre of one
      // of them, at the pitch, and that plane must rise from an edge of the roof's plan unless it says otherwise)
      let on = -1;
      for (let q = 0; q < p.planes.length && on < 0; q += 4) {
        let ok = true;
        for (let c = 0; c < 3 && ok; c++) ok = Math.abs(Math.max(0, p.planes[q] * t.x[c] + p.planes[q + 1] * t.z[c] - p.planes[q + 2]) * (p.pitch ?? 0.5) - (t.y[c] - p.h)) < 0.01;
        if (ok) on = q;
      }
      if (on < 0) { offPitch++; st.off++; continue; }
      const from = p.planes[on + 3];
      by[`slopes from ${from === 0 ? 'an edge of the house' : from === 1 ? 'an eave carried past a gable' : 'the turn of an inward corner'}`] = (by[`slopes from ${from === 0 ? 'an edge of the house' : from === 1 ? 'an eave carried past a gable' : 'the turn of an inward corner'}`] ?? 0) + 1;
      if (from !== 0) continue;
      let best = Infinity;
      for (const r of planOf) for (let q = 0, n = r.x.length; q < n; q++) {
        const j = (q + 1) % n, ex = r.x[j] - r.x[q], ez = r.z[j] - r.z[q], l = Math.hypot(ex, ez);
        if (l < 0.002) continue;
        best = Math.min(best, Math.max(Math.abs(p.planes[on] * r.x[q] + p.planes[on + 1] * r.z[q] - p.planes[on + 2]), Math.abs(p.planes[on] * r.x[j] + p.planes[on + 1] * r.z[j] - p.planes[on + 2])));
      }
      if (best > 0.05) { offEdge++; st.off++; }
      continue;
    }
    const e1x = t.x[1] - t.x[0], e1y = t.y[1] - t.y[0], e1z = t.z[1] - t.z[0], e2x = t.x[2] - t.x[0], e2y = t.y[2] - t.y[0], e2z = t.z[2] - t.z[0];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const run = Math.hypot(nx, nz), pitch = run / ny, mx = nx / run, mz = nz / run;
    if (Math.abs(pitch - pitchOf(t.kind)) > 0.012) { offPitch++; st.off++; continue; }
    // (where the plane stands at the eave's height: the line m . X = c, m the way the slope faces)
    const c = mx * t.x[0] + mz * t.z[0] + (t.y[0] - p.h) / pitch;
    let best = Infinity;
    for (let ri2 = 0; ri2 < planOf.length; ri2++) {
      const r = planOf[ri2], n = r.x.length;
      for (let q = 0; q < n; q++) {
        const j = (q + 1) % n, ex = r.x[j] - r.x[q], ez = r.z[j] - r.z[q], l = Math.hypot(ex, ez);
        if (l < 0.05 || Math.abs(ex * mx + ez * mz) / l > 0.03) continue;
        const d = Math.max(Math.abs(mx * r.x[q] + mz * r.z[q] - c), Math.abs(mx * r.x[j] + mz * r.z[j] - c));
        if (d < best) best = d;
      }
    }
    if (best > 0.56) { offEdgeEave++; }
    if (best > 0.06) { offEdge++; st.off++; by[`noEdge ${p.gabled ? 'gabled' : 'hipped'}`] = (by[`noEdge ${p.gabled ? 'gabled' : 'hipped'}`] ?? 0) + 1; }
  }
}

// ---- pairs that overlap in plan: a grid of 4 m cells, each pair looked at in the one cell both begin in or after
const CELL = 4, grid = new Map<number, number[]>();
const box = tris.map((t) => [Math.min(...t.ix), Math.max(...t.ix), Math.min(...t.iz!), Math.max(...t.iz!)]);
tris.forEach((t, i) => {
  const [x0, x1, z0, z1] = box[i];
  for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
    const k = (cx + 8192) * 16384 + cz + 8192;
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(i);
  }
});
let nbPairs = 0, nbFlush = 0, nbM2 = 0, twice = 0, twiceM2 = 0;
const nbTris = new Set<number>(), flushPairs = new Map<string, number>();
for (const [key, l] of grid) {
  const cx = Math.floor(key / 16384) - 8192, cz = (key % 16384) - 8192;
  for (let a = 0; a < l.length; a++) for (let b = a + 1; b < l.length; b++) {
    const i = l[a], j = l[b], A = box[i], B = box[j];
    const ox = Math.max(A[0], B[0]), oz = Math.max(A[2], B[2]);
    if (ox > Math.min(A[1], B[1]) || oz > Math.min(A[3], B[3])) continue;
    if (Math.floor(ox / CELL) !== cx || Math.floor(oz / CELL) !== cz) continue;
    const s = tris[i], t = tris[j], same = s.b === t.b;
    if (same && (s.kind === 'cap' || t.kind === 'cap')) continue;
    const [area, mx, mz] = shared(s.ix, s.iz!, t.ix, t.iz!);
    if (area < AREA) continue;
    const flush = Math.abs(heightAt(s, mx, mz) - heightAt(t, mx, mz)) < PLANE;
    // (a part raised on others stands over their roofs)
    if (!same && (Math.max(...s.y) <= t.mh + 0.05 || Math.max(...t.y) <= s.mh + 0.05)) continue;
    if (same) { if (flush) { twice++; twiceM2 += area; per.get(s.b)!.twice++; } continue; }
    { const k = `pair ${[s.kind, t.kind].sort().join('+')}${flush ? ' flush' : ''}`; by[k] = (by[k] ?? 0) + 1; }
    if (process.env.PAIRS) console.log(s.b, s.kind, t.b, t.kind, flush, area.toFixed(2), mx.toFixed(1), mz.toFixed(1));
    nbPairs++; nbM2 += area; nbTris.add(i); nbTris.add(j);
    per.get(s.b)!.nb++; per.get(t.b)!.nb++;
    if (flush) { nbFlush++; per.get(s.b)!.flush++; per.get(t.b)!.flush++; const k = s.b < t.b ? `${s.b},${t.b}` : `${t.b},${s.b}`; flushPairs.set(k, (flushPairs.get(k) ?? 0) + area); }
  }
}

const round = (v: number) => Math.round(v * 10) / 10;
const out = {
  roofs: ridged ? 'ridged' : 'level tops', buildMs: Math.round(buildMs), triangles: built.tris, pitched: built.pitched, kinds, roofTriangles: tris.length,
  ridged: { gabled, hipped },
  outside: { triangles: outside, m2: round(outsideM2) },
  fortressCourts: { triangles: fort, m2: round(fortM2) },
  beyond: { triangles: beyond, m2: round(beyondM2), roofs: [...per.values()].filter((s) => s.outside).length },
  neighbour: { pairs: nbPairs, triangles: nbTris.size, m2: round(nbM2), inOnePlane: nbFlush, roofs: [...per.values()].filter((s) => s.nb).length },
  twice: { pairs: twice, m2: round(twiceM2), roofs: [...per.values()].filter((s) => s.twice).length },
  offplane: { slopes: slopeTris, slopesM2: round(slopeM2), wrongPitch: offPitch, noEdge: offEdge, noEdgeEvenWithEave: offEdgeEave, roofs: [...per.values()].filter((s) => s.off).length },
  level: { triangles: level, m2: round(levelM2), roofs: [...per.values()].filter((s) => s.level).length },
  terraces: { m2: round(terraceM2), roofs: terraces.size }, ledgesM2: round(ledgeM2), pitches: probe.reduce((m: Record<string, number>, p) => { if (p.pitch) m[p.pitch.toFixed(2)] = (m[p.pitch.toFixed(2)] ?? 0) + 1; return m; }, {}),
};
console.log(JSON.stringify(out, null, 1));
console.log(by);
if (process.env.OUT) {
  const worst = (k: 'outsideM2' | 'nb' | 'flush' | 'twice' | 'off' | 'level') => [...per.entries()].filter(([, s]) => s[k] > 0).sort((a, b) => b[1][k] - a[1][k]).slice(0, 40).map(([bi, s]) => ({ bi, ...s, outsideM2: round(s.outsideM2), x: round(s.x), z: round(s.z) }));
  writeFileSync(process.env.OUT, JSON.stringify({ ...out, worst: { outside: worst('outsideM2'), neighbour: worst('nb'), inOnePlane: worst('flush'), twice: worst('twice'), offplane: worst('off'), level: worst('level') }, flushPairs: [...flushPairs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 200) }, null, 1));
}
