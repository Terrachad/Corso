// Census of what is painted across the roadway (zebras, stop lines, give-way teeth, arrows), measured against the
// city's real crossings and its own ground. Runs the ground share of the city worker under node, reads the paint it
// lays, and counts, for every zebra: in a junction box (over another street's carriageway), on tram tracks or setts,
// a fragment (short of a kerb at either end, or partly off the roadway), skewed to its street, and whether it stands
// on a real crossing (OSM's marked crossings on the drawn streets, data-raw/). Optional plans of spots, from above.
//
//   node node_modules/tsx/dist/cli.mjs tools/world/check-marks.ts [out.json] [--plan name x z half]...
//   (MAP_FILE: another city file; PLAN_DIR: where the plans go, default review/marks)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { Surface } from '../../src/sim/surface';
import { Footprints } from '../../src/city/placement';
import { tramLines as tramLinesOf } from '../../src/sim/appSetup';
import type { CityFile } from '../../src/city/data';
import type { GroundBuffers } from '../../src/city/build.worker';
import { GroundMap } from '../../src/city/groundMap';
import type { RoadMarks, MarkBuffers } from '../../src/city/roadMarks';

const args = process.argv.slice(2);
const outJson = args[0] && !args[0].startsWith('--') ? args[0] : null;
const plans: { name: string; x: number; z: number; half: number }[] = [];
for (let i = 0; i < args.length; i++) if (args[i] === '--plan') { plans.push({ name: args[i + 1], x: +args[i + 2], z: +args[i + 3], half: +args[i + 4] }); i += 4; }
const MAP_FILE = process.env.MAP_FILE ?? 'public/data/milano.json';
const city: CityFile = JSON.parse(readFileSync(MAP_FILE, 'utf8'));

// ---------------------------------------------------------------------------------------------------------------
// the city worker's ground share, under node
// ---------------------------------------------------------------------------------------------------------------
const g = globalThis as any;
let groundOut: GroundBuffers | null = null;
const t0 = performance.now();
const marks: RoadMarks = await new Promise((done) => {
  g.self = {
    postMessage(m: any) {
      if (m.type === 'error') { console.error('worker error', m); process.exit(1); }
      if (m.type === 'part') console.log(`  part ${m.name} ${m.ms} ms`);
      if (m.type === 'done') { groundOut = m.build.ground; done(m.build.roadMarks); }
    },
  };
  g.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(MAP_FILE, 'utf8')) });
  import('../../src/city/build.worker' as string).then(() => g.self.onmessage({ data: { url: 'milano.json', next: true, only: 'ground' } }));
});
console.log(`worker ground share ${((performance.now() - t0) / 1000).toFixed(1)} s`);
const ground = groundOut as GroundBuffers | null;

// ---------------------------------------------------------------------------------------------------------------
// the city: its drawn streets, roadway, stone, tracks, houses
// ---------------------------------------------------------------------------------------------------------------
const N = city.graph.nodes, R = city.graph.roads;
const road = new Surface({ coords: city.asphalt.coords, rings: city.asphalt.rings });
const stone = city.surfaces ? city.surfaces : null;
/** setts (kind 1) streets, cobbles (2), slabs (3), each as its own surface */
const stoneOf = [1, 2, 3].map((kind) => {
  if (!stone) return null;
  const coords: number[] = [], rings: number[] = [];
  let idx = 0;
  for (let i = 0; i < stone.rings.length; ) {
    const st0 = stone.rings[i], ol = stone.rings[i + 1], hc = stone.rings[i + 2];
    const holes = stone.rings.slice(i + 3, i + 3 + hc);
    i += 3 + hc;
    if (stone.kind[idx++] !== kind) continue;
    const base = coords.length / 2;
    let n = ol; for (const h of holes) n += h;
    for (let k = 0; k < n * 2; k++) coords.push(stone.coords[st0 * 2 + k]);
    rings.push(base, ol, hc, ...holes);
  }
  return rings.length ? new Surface({ coords, rings }) : null;
});
const onStone = (x: number, z: number) => stoneOf.some((s) => s?.isRoad(x, z));
const tram = tramLinesOf(city.trams);
const fp = new Footprints(city.buildings);

/** street segments (cls <= 5 drawn, not in a tunnel nor on a deck), hashed in 20 m cells */
type Seg = { ax: number; az: number; bx: number; bz: number; ux: number; uz: number; l: number; hw: number; road: number; cls: number; a: number; b: number };
const segs: Seg[] = [];
const SG = new Map<number, number[]>();
const sk = (x: number, z: number) => (Math.floor(x / 20) + 2000) * 4000 + Math.floor(z / 20) + 2000;
const degree = new Map<number, Set<number>>();
for (let i = 0, r = 0; i < R.length; r++) {
  const cls = R[i], w = R[i + 1] / 10, flags = R[i + 2], n = R[i + 4];
  const ids = R.slice(i + 5, i + 5 + n);
  i += 5 + n;
  if (flags & (32 | 2048) || cls > 6) continue;
  for (let k = 0; k + 1 < n; k++) {
    const a = ids[k], b = ids[k + 1];
    if (a !== b) { (degree.get(a) ?? degree.set(a, new Set()).get(a)!).add(b); (degree.get(b) ?? degree.set(b, new Set()).get(b)!).add(a); }
    const ax = N[a * 2] / 10, az = N[a * 2 + 1] / 10, bx = N[b * 2] / 10, bz = N[b * 2 + 1] / 10, l = Math.hypot(bx - ax, bz - az);
    if (l < 0.05) continue;
    const s = segs.length;
    segs.push({ ax, az, bx, bz, ux: (bx - ax) / l, uz: (bz - az) / l, l, hw: w / 2, road: r, cls, a, b });
    const seen = new Set<number>();
    for (let d = 0; d <= l + 20; d += 10) { const t = Math.min(1, d / l), key = sk(ax + (bx - ax) * t, az + (bz - az) * t); if (seen.has(key)) continue; seen.add(key); (SG.get(key) ?? SG.set(key, []).get(key)!).push(s); }
  }
}
// (one street: ways joined end to end at a node no other way meets; a street kinked there is not a junction)
const chain: number[] = [];
{
  const ends = new Map<number, number[]>();
  for (let i = 0, r = 0; i < R.length; r++) {
    const n = R[i + 4];
    chain.push(r);
    for (const e of [R[i + 5], R[i + 4 + n]]) if (degree.get(e)?.size === 2) (ends.get(e) ?? ends.set(e, []).get(e)!).push(r);
    i += 5 + n;
  }
  const root = (r: number): number => (chain[r] === r ? r : (chain[r] = root(chain[r])));
  for (const l of ends.values()) if (l.length === 2) chain[root(l[0])] = root(l[1]);
  for (let r = 0; r < chain.length; r++) root(r);
}
const segsNear = (x: number, z: number) => { const out = new Set<number>(); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of SG.get(sk(x + i * 20, z + j * 20)) ?? []) out.add(s); return [...out].map((s) => segs[s]); };
const segDist = (s: Seg, x: number, z: number) => { const t = Math.max(0, Math.min(s.l, (x - s.ax) * s.ux + (z - s.az) * s.uz)); return Math.hypot(s.ax + s.ux * t - x, s.az + s.uz * t - z); };

/** tram track points every metre, hashed */
const TG = new Map<number, number[]>();
const tkey = (x: number, z: number) => (Math.floor(x / 8) + 4000) * 8000 + Math.floor(z / 8) + 4000;
for (const l of tram) for (let k = 0; k + 3 < l.length; k += 2) {
  const ax = l[k], az = l[k + 1], bx = l[k + 2], bz = l[k + 3], len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len));
  if (len < 0.01) continue;
  for (let q = 0; q <= n; q++) { const x = ax + ((bx - ax) * q) / n, z = az + ((bz - az) * q) / n; (TG.get(tkey(x, z)) ?? TG.set(tkey(x, z), []).get(tkey(x, z))!).push(x, z, (bx - ax) / len, (bz - az) / len); }
}
/** the nearest track within r: its distance and direction */
const trackNear = (x: number, z: number, r: number) => {
  let best = r, dir: [number, number] | null = null;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const c = TG.get(tkey(x + i * 8, z + j * 8));
    if (c) for (let k = 0; k < c.length; k += 4) { const d = Math.hypot(c[k] - x, c[k + 1] - z); if (d < best) { best = d; dir = [c[k + 2], c[k + 3]]; } }
  }
  return dir ? { d: best, dir } : null;
};

// ---------------------------------------------------------------------------------------------------------------
// the real crossings: OSM's crossing nodes on the drawn streets, with their own tags and those of the footway or
// cycleway crossing through them (data-raw), matched to the city's nodes by position
// ---------------------------------------------------------------------------------------------------------------
const K = Math.PI / 180, R0 = 6371008.8, COS0 = Math.cos(city.origin[0] * K);
const proj = (lat: number, lon: number) => [(lon - city.origin[1]) * K * COS0 * R0, -(lat - city.origin[0]) * K * R0];
const raw = JSON.parse(readFileSync('data-raw/milano.json', 'utf8'));
const furn = JSON.parse(readFileSync('data-raw/furniture.json', 'utf8'));
const rawNode = new Map<number, { lat: number; lon: number; tags?: Record<string, string> }>();
for (const e of raw.elements) if (e.type === 'node') rawNode.set(e.id, e);
for (const e of furn.elements) if (e.type === 'node') { const o = rawNode.get(e.id); rawNode.set(e.id, { ...(o ?? e), tags: { ...(o?.tags ?? {}), ...(e.tags ?? {}) } }); }
/** footway / cycleway crossings by node */
const wayAt = new Map<number, Record<string, string>[]>();
const crossingWays: { id: number; pts: number[]; tags: Record<string, string> }[] = [];
for (const e of raw.elements) {
  if (e.type !== 'way' || !e.tags) continue;
  const t = e.tags;
  if (!(t.footway === 'crossing' || t.cycleway === 'crossing' || (t.crossing && /^(footway|cycleway|path)$/.test(t.highway ?? '')))) continue;
  const pts: number[] = [];
  for (const id of e.nodes) { const n = rawNode.get(id); if (n) pts.push(...proj(n.lat, n.lon)); (wayAt.get(id) ?? wayAt.set(id, []).get(id)!).push(t); }
  crossingWays.push({ id: e.id, pts, tags: t });
}
/** what a crossing is painted with: 'zebra', 'none' (unmarked), 'cycle' (a cycle crossing's own marks only) */
const marking = (node: Record<string, string>, ways: Record<string, string>[]) => {
  const all = [node, ...ways];
  const get = (k: string) => { for (const t of all) if (t[k] !== undefined) return t[k]; return undefined; };
  const cr = get('crossing'), mk = get('crossing:markings'), ref = get('crossing_ref');
  if (mk === 'no' || cr === 'unmarked' || cr === 'informal' || cr === 'no') return 'none';
  if (ref === 'zebra' || mk === 'zebra' || cr === 'zebra' || mk === 'yes') return 'zebra';
  const foot = ways.some((t) => t.footway === 'crossing' || t.highway === 'footway');
  if (mk && /^(dots|dashes|pictograms|lines)$/.test(mk) && !foot) return 'cycle';
  if (!foot && ways.length && ways.every((t) => t.cycleway === 'crossing' || t.highway === 'cycleway')) return 'cycle';
  return 'zebra';
};
/** the city's crossing nodes (furniture.crossings), each with its real marking */
type Real = { n: number; x: number; z: number; mark: string; signals: boolean; matched: number };
const realOf = new Map<number, Real>();
{
  const byPos = new Map<string, number[]>();
  const pk = (x: number, z: number) => `${Math.round(x / 4)},${Math.round(z / 4)}`;
  for (const e of furn.elements) {
    if (e.type !== 'node') continue;
    const t = e.tags ?? {};
    if (!(t.highway === 'crossing' || (t.crossing && t.crossing !== 'no'))) continue;
    const [x, z] = proj(e.lat, e.lon);
    (byPos.get(pk(x, z)) ?? byPos.set(pk(x, z), []).get(pk(x, z))!).push(e.id);
  }
  const Fc = city.furniture.crossings;
  for (let i = 0; i < Fc.length; i += 2) {
    const n = Fc[i], x = N[n * 2] / 10, z = N[n * 2 + 1] / 10;
    let best = 3, id = -1;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const cand of byPos.get(`${Math.round(x / 4) + a},${Math.round(z / 4) + b}`) ?? []) {
      const o = rawNode.get(cand)!, [ox, oz] = proj(o.lat, o.lon), d = Math.hypot(ox - x, oz - z);
      if (d < best) { best = d; id = cand; }
    }
    const tags = id >= 0 ? rawNode.get(id)!.tags ?? {} : {};
    // (only a crossing on a drawn street: not in a tunnel, nor on a deck)
    if (!degree.has(n)) continue;
    realOf.set(n, { n, x, z, mark: marking(tags, id >= 0 ? wayAt.get(id) ?? [] : []), signals: Fc[i + 1] === 1 || tags.crossing === 'traffic_signals', matched: 0 });
  }
}
const reals = [...realOf.values()];
const RG = new Map<number, Real[]>();
for (const r of reals) (RG.get(sk(r.x, r.z)) ?? RG.set(sk(r.x, r.z), []).get(sk(r.x, r.z))!).push(r);
const realsNear = (x: number, z: number) => { const out: Real[] = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...(RG.get(sk(x + i * 20, z + j * 20)) ?? [])); return out; };

// ---------------------------------------------------------------------------------------------------------------
// the paint, quad by quad
// ---------------------------------------------------------------------------------------------------------------
type Quad = { kind: number; x: number; z: number; dx: number; dz: number; hw: number; t0: number; t1: number; a: number[]; b: number[]; c: number[] };
const quads = (M: MarkBuffers): Quad[] => {
  const out: Quad[] = [], P = M.position, A = M.a, B = M.b, C = M.c, U = M.uv;
  for (let v = 0; v + 3 < P.length / 3; v += 4) {
    const p0 = [P[v * 3], P[v * 3 + 2]], p1 = [P[v * 3 + 3], P[v * 3 + 5]], p3 = [P[v * 3 + 9], P[v * 3 + 11]];
    const t0 = U[v * 4 + 1], t1 = U[(v + 3) * 4 + 1], hw = U[(v + 1) * 4];
    const lx = p3[0] - p0[0], lz = p3[1] - p0[1], ll = Math.hypot(lx, lz) || 1, dx = lx / ll, dz = lz / ll;
    // (centre on the axis at along = 0)
    const mx = (p0[0] + p1[0]) / 2 - dx * t0, mz = (p0[1] + p1[1]) / 2 - dz * t0;
    out.push({ kind: Math.round(A[v * 4]), x: mx, z: mz, dx, dz, hw, t0, t1, a: [...A.slice(v * 4, v * 4 + 4)], b: [...B.slice(v * 4, v * 4 + 4)], c: [...C.slice(v * 4, v * 4 + 4)] });
  }
  return out;
};
const paint = quads(marks.paint);
const KIND = ['', 'zebra', 'stop', 'arrow', 'bay', 'bus', 'teeth'];
/** the painted extent of a zebra across (the shader keeps its bars inside hw minus this) */
const painted = (q: Quad) => (q.kind === 1 ? (q.b[3] > 0 ? ((q.b[3] - 1) * q.b[1]) / 2 + q.b[2] : Math.max(0, q.hw - 0.1)) : q.hw);

/** sample points over a quad's painted footprint: across every 0.25 m, along at its ends and middle */
const samples = (q: Quad, inset = 0.05) => {
  const rx = -q.dz, rz = q.dx, h = painted(q) - inset, out: [number, number, number, number][] = [];
  const along = [q.t0 + inset, (q.t0 + q.t1) / 2, q.t1 - inset];
  for (let o = -h; o <= h + 1e-6; o += 0.25) for (const t of along) out.push([q.x + rx * o + q.dx * t, q.z + rz * o + q.dz * t, o, t]);
  return out;
};
/** the street a mark lies across: the nearest segment within 30 degrees of its traffic axis */
const ownSeg = (q: Quad) => {
  let best = 1e9, s: Seg | null = null;
  for (const c of segsNear(q.x, q.z)) { if (Math.abs(c.ux * q.dx + c.uz * q.dz) < 0.866) continue; const d = segDist(c, q.x, q.z); if (d < best) { best = d; s = c; } }
  return best < 12 ? s : null;
};

const stat: Record<string, number> = {};
const inc = (k: string, n = 1) => { stat[k] = (stat[k] ?? 0) + n; };
type Rec = { kind: string; x: number; z: number; why: string[]; real?: number };
const recs: Rec[] = [];
const zebras = paint.filter((q) => q.kind === 1);
const stops = paint.filter((q) => q.kind === 2 || q.kind === 6);
const arrows = paint.filter((q) => q.kind === 3);
inc('zebras', zebras.length); inc('stopLines', stops.length); inc('arrows', arrows.length);

/** a point over the carriageway of another street meeting this one at more than 30 degrees (a junction box) */
const overOther = (x: number, z: number, own: Seg | null, dx: number, dz: number) => {
  for (const c of segsNear(x, z)) {
    if (c.cls > 5 || (own && chain[c.road] === chain[own.road]) || Math.abs(c.ux * dx + c.uz * dz) > 0.866) continue;
    if (segDist(c, x, z) < c.hw - 0.3) return true;
  }
  return false;
};
/** at a kerb, or at the middle between two carriageways: from the end of a mark outward along (ox, oz) */
const endOk = (x: number, z: number, ox: number, oz: number, own: Seg | null, dx: number, dz: number) => {
  if (road.ray(x, z, ox, oz, 2) <= 1.0) return 'kerb';
  for (const c of segsNear(x, z)) {
    if (own && c.road === own.road) continue;
    if (Math.abs(c.ux * dx + c.uz * dz) < 0.94) continue;
    // (another carriageway alongside: the end lies within half a lane of the midline between them)
    const d = segDist(c, x, z), dOwn = own ? segDist(own, x, z) : 0;
    if (Math.abs(d - dOwn) < 2.0) return 'mid';
  }
  return null;
};

for (const q of zebras) {
  const why: string[] = [];
  const own = ownSeg(q);
  if (!own) why.push('noStreet');
  // square to its street
  // (the street's direction there: its nearest piece, or the mean of the two nearest where it bends at a node)
  if (own) {
    const mine = segsNear(q.x, q.z).filter((c) => c.road === own.road && segDist(c, q.x, q.z) < 6).sort((a, b) => segDist(a, q.x, q.z) - segDist(b, q.x, q.z));
    const dirs = [[own.ux, own.uz]];
    if (mine[1]) { const sg = Math.sign(mine[0].ux * mine[1].ux + mine[0].uz * mine[1].uz) || 1, mx = mine[0].ux + mine[1].ux * sg, mz = mine[0].uz + mine[1].uz * sg, ml = Math.hypot(mx, mz) || 1; dirs.push([mx / ml, mz / ml], [mine[1].ux, mine[1].uz]); }
    if (dirs.every(([ux, uz]) => Math.abs(ux * q.dx + uz * q.dz) < Math.cos((8 * Math.PI) / 180))) why.push('skew');
  }
  const S = samples(q);
  let box = 0, off = 0, house = 0, trackOwn = 0, trackForeign = 0, setts = 0;
  for (const [x, z] of S) {
    if (overOther(x, z, own, q.dx, q.dz)) box++;
    if (!road.isRoad(x, z)) off++;
    if (fp.at(x, z) >= 0) house++;
    const tn = trackNear(x, z, 1.45);
    if (tn) { if (Math.abs(tn.dir[0] * q.dx + tn.dir[1] * q.dz) > 0.9) trackOwn++; else trackForeign++; }
    if (onStone(x, z)) setts++;
  }
  // the real crossing it stands on: one of OSM's within its footprint (6 m along the street of its middle)
  let real: Real | null = null;
  for (const r of realsNear(q.x, q.z)) {
    const al = (r.x - q.x) * q.dx + (r.z - q.z) * q.dz, ac = (r.x - q.x) * -q.dz + (r.z - q.z) * q.dx;
    if (Math.abs(al) < 9.5 && Math.abs(ac) < painted(q) + 1.5 && (!real || Math.hypot(r.x - q.x, r.z - q.z) < Math.hypot(real.x - q.x, real.z - q.z))) real = r;
  }
  if (real) inc(Math.abs((real.x - q.x) * q.dx + (real.z - q.z) * q.dz) <= 3 ? 'zebra.atNode3m' : 'zebra.movedUpTo9m');
  const isReal = !!real && real.mark === 'zebra';
  if (real) real.matched++;
  if (!real) why.push('noCrossing'); else if (!isReal) why.push(`crossing-${real.mark}`);
  if (box > S.length * 0.05) why.push('inBox');
  if (trackForeign) why.push('onTracksForeign');
  if (trackOwn && !isReal) why.push('onTracksNotReal');
  if (setts > S.length * 0.05 && !isReal) why.push('onSettsNotReal');
  if (off > S.length * 0.04) why.push('offRoad');
  if (house) why.push('onHouse');
  // whole: wider than 2.4 m, each end at a kerb or a midline
  const rx = -q.dz, rz = q.dx, h = painted(q);
  // (at the nearest of the stripes' middle and ends: at a corner the kerb curves away from one end)
  const endAt = (sg: number) => [q.t0 + 0.05, 0, q.t1 - 0.05].map((t) => endOk(q.x + rx * h * sg + q.dx * t, q.z + rz * h * sg + q.dz * t, rx * sg, rz * sg, own, q.dx, q.dz)).find((e) => e) ?? null;
  const eR = endAt(1), eL = endAt(-1);
  if (h * 2 < 2.4) why.push('short');
  if (!eR || !eL) why.push('endOpen');
  // (an end that stops at tram tracks running on beyond it: the zebra stops short in the middle of a track bed)
  const atTrack = (sg: number) => { const t = trackNear(q.x + rx * (h + 1.0) * sg, q.z + rz * (h + 1.0) * sg, 1.6); return !!t && Math.abs(t.dir[0] * q.dx + t.dir[1] * q.dz) > 0.7; };
  if (atTrack(1) || atTrack(-1)) why.push('endAtTrack');
  // (the old shader: its first bar always cut at the edge, the last one wherever the width falls)
  if (!(q.b[3] > 0)) why.push('cutBars');
  if (trackOwn && isReal) inc('zebraOverOwnTracksReal');
  if (setts > S.length * 0.05 && isReal) inc('zebraOnSettsReal');
  for (const w of why) inc(`zebra.${w}`);
  const fragment = why.some((w) => w === 'short' || w === 'endOpen' || w === 'endAtTrack' || w === 'offRoad' || w === 'cutBars');
  if (fragment) inc('zebra.FRAGMENT');
  if (why.includes('inBox')) inc('zebra.IN_BOX');
  if (why.some((w) => w.startsWith('onTracks') || w === 'onSettsNotReal')) inc('zebra.ON_TRACKS_OR_SETTS');
  if (isReal) inc('zebra.REAL'); else inc('zebra.NOT_REAL');
  if (why.length === 0 || (why.length === 1 && why[0] === 'cutBars')) inc('zebra.clean');
  recs.push({ kind: 'zebra', x: +q.x.toFixed(1), z: +q.z.toFixed(1), why, real: real?.n });
}
// the real crossings: how many carry a zebra
for (const r of reals) {
  inc(`real.${r.mark}`);
  if (r.mark === 'zebra') { if (r.matched) inc('real.zebraDrawn'); else inc('real.zebraMissing'); if (r.matched > 1) inc('real.zebraDoubled'); }
  else if (r.matched) inc(`real.${r.mark}Painted`);
}
// stop lines and teeth: in a box, over a bed, over a zebra, beyond the zebra of their own approach
for (const q of stops) {
  const why: string[] = [];
  const own = ownSeg(q);
  const S = samples(q, 0.02);
  let box = 0, bed = 0, off = 0;
  for (const [x, z] of S) { if (overOther(x, z, own, q.dx, q.dz)) box++; if (trackNear(x, z, 1.45)) bed++; if (!road.isRoad(x, z)) off++; }
  if (box > S.length * 0.05) why.push('inBox');
  if (bed) why.push('onBed');
  if (off > S.length * 0.04) why.push('offRoad');
  for (const z of zebras) {
    const al = (z.x - q.x) * q.dx + (z.z - q.z) * q.dz, ac = Math.abs((z.x - q.x) * -q.dz + (z.z - q.z) * q.dx);
    if (Math.abs(z.dx * q.dx + z.dz * q.dz) < 0.9 || ac > z.hw + q.hw || Math.abs(al) > 8) continue;
    // (the zebra's near edge must lie ahead of the line, by its half-length plus the line's)
    if (al < (z.t1 - z.t0) / 2 + 0.2) why.push(al > -((z.t1 - z.t0) / 2 + 0.25) ? 'overZebra' : 'beyondZebra');
  }
  for (const w of why) inc(`${KIND[q.kind]}.${w}`);
  if (why.length) recs.push({ kind: KIND[q.kind], x: +q.x.toFixed(1), z: +q.z.toFixed(1), why });
}
for (const q of arrows) {
  const why: string[] = [];
  const own = ownSeg(q);
  const S = samples(q, 0.02);
  let box = 0, bed = 0;
  for (const [x, z] of S) { if (overOther(x, z, own, q.dx, q.dz)) box++; if (trackNear(x, z, 1.45)) bed++; }
  if (box > S.length * 0.05) why.push('inBox');
  if (bed) why.push('onBed');
  for (const z of zebras) if (Math.hypot(z.x - q.x, z.z - q.z) < z.hw + 3 && Math.abs((z.x - q.x) * z.dx + (z.z - q.z) * z.dz) < 2.5) why.push('onZebra');
  for (const w of why) inc(`arrow.${w}`);
}
// paving: a block of a street (its ways joined end to end where no other way meets them, up to the junctions) is a
// patchwork when, 10 m clear of its junctions and off its tracks, both setts or stone and asphalt cover 8 m of it or more
// along its middle, or when for 8 m or more a seam runs along it (2 m or more of each across it)
{
  const gm = ground ? new GroundMap(ground) : null;
  const per = new Map<number, [number, number, number]>(), seamAt = new Map<number, [number, number]>();
  for (let i = 0, r = 0; gm && ground && i < R.length; r++) {
    const cls = R[i], flags = R[i + 2], n = R[i + 4], ids = R.slice(i + 5, i + 5 + n);
    i += 5 + n;
    if (flags & (32 | 2048) || cls > 5) continue;
    let d0 = 0;
    const len: number[] = [0];
    for (let k = 0; k + 1 < n; k++) { d0 += Math.hypot(N[ids[k + 1] * 2] - N[ids[k] * 2], N[ids[k + 1] * 2 + 1] - N[ids[k] * 2 + 1]) / 10; len.push(d0); }
    const jn = ids.map((id, k) => ((degree.get(id)?.size ?? 0) >= 3 ? len[k] : -1e9));
    const m: [number, number, number] = per.get(chain[r]) ?? [0, 0, 0];
    const surfAt = (x: number, z: number) => { const t = gm.top(x, z); return t < 0 ? -1 : ground.surf[ground.index[t]]; };
    for (let k = 0; k + 1 < n; k++) {
      const ax = N[ids[k] * 2] / 10, az = N[ids[k] * 2 + 1] / 10, bx = N[ids[k + 1] * 2] / 10, bz = N[ids[k + 1] * 2 + 1] / 10, l = len[k + 1] - len[k];
      const ux = (bx - ax) / l, uz = (bz - az) / l, hw = R[i - 5 - n + 1] / 20;
      for (let s0 = 1; s0 < l; s0 += 2) {
        const x = ax + ux * s0, z = az + uz * s0;
        if (jn.some((d) => Math.abs(d - (len[k] + s0)) < 10) || trackNear(x, z, 2.2)) continue;
        const sf = surfAt(x, z);
        if (sf === 1) m[0] += 2; else if (sf >= 6 && sf <= 8) m[1] += 2;
        // (across, kerb to kerb at the street's own width: a seam running along it, setts on one side, asphalt on the other)
        let tar = 0, stn = 0;
        for (let o = -hw + 0.25; o < hw; o += 0.5) { if (trackNear(x - uz * o, z + ux * o, 2.2)) continue; const q = surfAt(x - uz * o, z + ux * o); if (q === 1) tar += 0.5; else if (q >= 6 && q <= 8) stn += 0.5; }
        if (tar >= 2 && stn >= 2) { m[2] += 2; if (!seamAt.has(chain[r])) seamAt.set(chain[r], [+x.toFixed(1), +z.toFixed(1)]); }
      }
    }
    per.set(chain[r], m);
  }
  let blocks = 0, mixed = 0, seams = 0;
  for (const [c, [tar, stn, seam]] of per) {
    if (tar + stn < 16) continue;
    blocks++;
    if (tar >= 8 && stn >= 8) mixed++;
    if (seam >= 8) { seams++; const [x, z] = seamAt.get(c)!; recs.push({ kind: 'paving', x, z, why: ['seam'] }); }
  }
  inc('paving.blocks', blocks); inc('paving.mixedBlocks', mixed); inc('paving.seamBlocks', seams);
}
console.log(Object.entries(stat).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k} ${v}`).join('\n'));
console.log('builder stats', JSON.stringify(marks.stats));
if (outJson) { mkdirSync(outJson.replace(/[\\/][^\\/]*$/, "") || ".", { recursive: true }); } if (outJson) writeFileSync(outJson, JSON.stringify({ map: MAP_FILE, stat, builder: marks.stats, recs }, null, 1));

// ---------------------------------------------------------------------------------------------------------------
// plans from above: roadway, stone, tracks, houses, the paint as the shader lays it, the real crossings
// ---------------------------------------------------------------------------------------------------------------
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b: Buffer) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const PLAN_DIR = process.env.PLAN_DIR ?? 'review/marks';
/** GROUND=1: the ground as laid (its vertex colours: asphalt, setts, wheel strips, beds), with the strips over it
 *  (green where they carry lane lines, blue where not) */
const GROUND = process.env.GROUND === '1';
const gmap = GROUND && ground ? new GroundMap(ground) : null;
/** MARKS_ONLY=1: the paint and the real crossings alone on black (to lay over an aerial picture) */
const ONLY = process.env.MARKS_ONLY === '1';
if (plans.length) mkdirSync(PLAN_DIR, { recursive: true });
for (const pl of plans) {
  const PX = Number(process.env.PX ?? 0.15), W = Math.round((pl.half * 2) / PX), H = W;
  const img = new Uint8Array(W * H * 3);
  const set = (i: number, j: number, c: number[], a = 1) => { if (i < 0 || j < 0 || i >= W || j >= H) return; const o = (j * W + i) * 3; for (let k = 0; k < 3; k++) img[o + k] = Math.round(img[o + k] * (1 - a) + c[k] * a); };
  const X0 = pl.x - pl.half, Z0 = pl.z - pl.half;
  const roadMask = new Uint8Array(ONLY ? W * H : 0);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = X0 + (i + 0.5) * PX, z = Z0 + (j + 0.5) * PX;
    let c = [206, 200, 188];
    if (ONLY) { set(i, j, [0, 0, 0]); roadMask[j * W + i] = road.isRoad(x, z) ? 1 : 0; continue; }
    if (fp.at(x, z) >= 0) c = [150, 118, 96];
    else if (road.isRoad(x, z)) {
      c = [74, 74, 76];
      if (stoneOf[0]?.isRoad(x, z)) c = [128, 92, 72];
      else if (stoneOf[1]?.isRoad(x, z)) c = [120, 110, 96];
      else if (stoneOf[2]?.isRoad(x, z)) c = [150, 146, 138];
    }
    const tn = trackNear(x, z, 1.45);
    if (tn) c = tn.d > 0.66 && tn.d < 0.78 ? [30, 30, 34] : [112, 80, 62];
    if (gmap && ground) {
      const t = gmap.top(x, z);
      if (t >= 0) { const v = ground.index[t]; c = [ground.color[v * 3], ground.color[v * 3 + 1], ground.color[v * 3 + 2]]; }
    }
    set(i, j, c);
  }
  // (the strips: their triangles tinted, green with lane lines, blue without)
  if (GROUND) {
    const S = marks.strip, P = S.position, B = S.b, I = S.index;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c2 = I[t + 2];
      const xs = [P[a * 3], P[b * 3], P[c2 * 3]], zs = [P[a * 3 + 2], P[b * 3 + 2], P[c2 * 3 + 2]];
      if (Math.max(...xs) < X0 || Math.min(...xs) > X0 + pl.half * 2 || Math.max(...zs) < Z0 || Math.min(...zs) > Z0 + pl.half * 2) continue;
      const lines = B[a * 4 + 3] >= B[a * 4 + 2];
      const i0 = Math.floor((Math.min(...xs) - X0) / PX), i1 = Math.ceil((Math.max(...xs) - X0) / PX), j0 = Math.floor((Math.min(...zs) - Z0) / PX), j1 = Math.ceil((Math.max(...zs) - Z0) / PX);
      for (let j = Math.max(0, j0); j <= Math.min(H - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(W - 1, i1); i++) {
        const x = X0 + (i + 0.5) * PX, z = Z0 + (j + 0.5) * PX;
        const d = (x1: number, z1: number, x2: number, z2: number) => (x - x2) * (z1 - z2) - (x1 - x2) * (z - z2);
        const d1 = d(xs[0], zs[0], xs[1], zs[1]), d2 = d(xs[1], zs[1], xs[2], zs[2]), d3 = d(xs[2], zs[2], xs[0], zs[0]);
        if ((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)) continue;
        set(i, j, lines ? [40, 220, 90] : [60, 120, 255], 0.22);
      }
    }
  }
  // (on black: the roadway's edge, the kerb, in magenta)
  if (ONLY) for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    const m = roadMask[j * W + i];
    if (m && (!roadMask[j * W + i - 1] || !roadMask[j * W + i + 1] || !roadMask[(j - 1) * W + i] || !roadMask[(j + 1) * W + i])) set(i, j, [255, 0, 255]);
  }
  // centrelines
  const toI = (x: number) => (x - X0) / PX, toJ = (z: number) => (z - Z0) / PX;
  const line = (ax: number, az: number, bx: number, bz: number, c: number[], a = 1) => {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / (PX * 0.5));
    for (let q = 0; q <= n; q++) set(Math.floor(toI(ax + ((bx - ax) * q) / n)), Math.floor(toJ(az + ((bz - az) * q) / n)), c, a);
  };
  if (!ONLY) for (const s of segs) if (Math.abs(s.ax - pl.x) < pl.half + 40 && Math.abs(s.az - pl.z) < pl.half + 40) line(s.ax, s.az, s.bx, s.bz, [230, 200, 60], 0.5);
  // the paint, as the shader lays it
  for (const q of paint) {
    if (Math.abs(q.x - pl.x) > pl.half + 10 || Math.abs(q.z - pl.z) > pl.half + 10) continue;
    const rx = -q.dz, rz = q.dx;
    for (let t = q.t0; t <= q.t1; t += PX * 0.5) for (let o = -q.hw; o <= q.hw; o += PX * 0.5) {
      let on = false;
      if (q.kind === 1) {
        if (q.b[3] > 0) {
          // (the new encoding: b = [first bar's centre across, bar pitch, bar half-width, 1], rails cut by c)
          const k = Math.max(0, Math.min(q.b[3] - 1, Math.round((o - q.b[0]) / q.b[1]))), cx = q.b[0] + k * q.b[1];
          on = Math.abs(o - cx) <= q.b[2] && Math.abs(t) <= q.a[2];
          for (const [ro, sl] of [[q.c[0], q.c[1]], [q.c[2], q.c[3]]]) if (ro < 90 && Math.abs(Math.abs(o - (ro + sl * t)) - 0.7225 * Math.sqrt(1 + sl * sl)) < 0.065) on = false;
        } else on = ((((o + q.hw + 0.25) % 1) + 1) % 1) - 0.5 >= -0.25 && ((((o + q.hw + 0.25) % 1) + 1) % 1) - 0.5 <= 0.25 && Math.abs(o) <= q.hw - 0.1 && Math.abs(t) <= q.a[2];
      } else if (q.kind === 2) on = Math.abs(t) <= q.a[2] - 0.02;
      else if (q.kind === 6) on = Math.abs(((o + q.hw) % 0.7) - 0.35) < 0.25 * Math.max(0, Math.min(1, (t + q.a[2]) / (2 * q.a[2])));
      else if (q.kind === 3) on = Math.abs(o) < 0.25 || (t > q.t1 - 1.6 && Math.abs(o) < 0.7 * (q.t1 - t) / 1.6);
      else if (q.kind === 5) on = Math.abs(Math.abs(o) - q.hw) < 0.12 || Math.abs(Math.abs(t) - q.a[2]) < 0.12;
      else if (q.kind === 4) on = Math.abs(o + q.hw - 0.07) < 0.08;
      if (!on) continue;
      const c = ONLY ? (q.kind === 1 ? [0, 255, 255] : [255, 255, 0]) : q.kind === 5 ? [230, 180, 20] : q.kind === 4 ? [60, 90, 200] : q.kind === 3 ? [200, 200, 200] : [245, 245, 240];
      set(Math.floor(toI(q.x + rx * o + q.dx * t)), Math.floor(toJ(q.z + rz * o + q.dz * t)), c);
    }
  }
  // the real crossings: OSM's crossing ways (red: zebra, blue: unmarked, green: a cycle crossing's), and their nodes
  for (const w of crossingWays) {
    const p = w.pts;
    if (!p.length || Math.abs(p[0] - pl.x) > pl.half + 30 || Math.abs(p[1] - pl.z) > pl.half + 30) continue;
    for (let k = 0; k + 3 < p.length; k += 2) line(p[k], p[k + 1], p[k + 2], p[k + 3], [220, 40, 40], 0.7);
  }
  for (const r of reals) {
    if (Math.abs(r.x - pl.x) > pl.half || Math.abs(r.z - pl.z) > pl.half) continue;
    const c = r.mark === 'zebra' ? [230, 30, 30] : r.mark === 'none' ? [40, 90, 240] : [40, 200, 60];
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (a * a + b * b <= 9) set(Math.floor(toI(r.x)) + a, Math.floor(toJ(r.z)) + b, c);
  }
  // real zebra crossings with no zebra on them: a magenta ring
  for (const r of reals) {
    if (r.mark !== 'zebra' || r.matched || Math.abs(r.x - pl.x) > pl.half || Math.abs(r.z - pl.z) > pl.half) continue;
    for (let a = 0; a < 64; a++) { const t = (a / 64) * Math.PI * 2; set(Math.floor(toI(r.x) + Math.cos(t) * 18), Math.floor(toJ(r.z) + Math.sin(t) * 18), [230, 0, 230]); }
  }
  // flagged marks: an orange ring
  if (!ONLY) for (const rc of recs) {
    if (Math.abs(rc.x - pl.x) > pl.half || Math.abs(rc.z - pl.z) > pl.half || !rc.why.length || (rc.why.length === 1 && rc.why[0] === 'cutBars')) continue;
    for (let a = 0; a < 64; a++) { const t = (a / 64) * Math.PI * 2; set(Math.floor(toI(rc.x) + Math.cos(t) * 14), Math.floor(toJ(rc.z) + Math.sin(t) * 14), [255, 140, 0]); }
  }
  const rawB = Buffer.alloc((W * 3 + 1) * H);
  for (let j = 0; j < H; j++) { rawB[j * (W * 3 + 1)] = 0; Buffer.from(img.buffer, j * W * 3, W * 3).copy(rawB, j * (W * 3 + 1) + 1); }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2;
  const out = `${PLAN_DIR}/${pl.name}.png`;
  writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(rawB)), chunk('IEND', Buffer.alloc(0))]));
  console.log('plan', out);
}
