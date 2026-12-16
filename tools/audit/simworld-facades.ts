// Where a street's facades stand on its asphalt with no pavement between, map-wide. Along every street a car may drive
// (tunnels and decks apart), every 2 m of each piece clear of the junctions at its ends (8 m): from the centre line
// straight out to the asphalt's edge each side (the sim's raster, the street's own ground), then on to the first
// building standing on the ground. Under PAVE m (1.0) between the two is a facade on the asphalt; under 0.6 m, no
// pavement at all (the 0.4 m the houses are cut back by: a stretch whose least is under it is `bare`). A run of such samples
// along one side of one piece is a stretch; stretches are counted and measured by street and, with the builder's width
// report (tools/build-map.mjs WIDTH_REPORT), by how the street's width came about. With them, what a narrower
// carriageway may cost: the cars parked along the kerbs (src/sim/parking.ts parks only where the lane leaves room) and
// the tram tracks' samples off the street's ground.
//   CITY_FILE=<map> REPORT=<width report> TAG=now node node_modules/tsx/dist/cli.mjs tools/audit/simworld-facades.ts
//   (writes review/simworld/facades-<TAG>.json)
import { readFileSync } from 'node:fs';
import { city, surface } from '../train-world';
import { ON_STREET } from '../../src/sim/surface';
import { Footprints } from '../../src/city/placement';
import { tramLines } from '../../src/sim/appSetup';
import { parkingSpots } from '../../src/sim/parking';
import { st, save, fmt, roadName } from './simworld-lib';

const TAG = process.env.TAG ?? 'now', PAVE = Number(process.env.PAVE ?? 1.0), NONE = 0.6, STEP = 2, CLEAR = 8;
type How = { how: string; w: number; lanes: number; sidewalk: string; corridor?: number; near?: number; side?: number; sw?: number; w0?: number; offWhy?: string; highway: string };
const report: How[] | null = process.env.REPORT ? JSON.parse(readFileSync(process.env.REPORT, 'utf8')) : null;
const fp = new Footprints(city.buildings);
const deg = new Uint16Array(st.count);
for (let i = 0; i < st.segA.length; i++) { deg[st.segA[i]]++; deg[st.segB[i]]++; }

/** why a road's asphalt may reach its facades: its family */
const family = (r: number, a: number, b: number) => {
  const w = st.roadWidth[r];
  // (the old city's lanes: mapped 4.1 m or less by the width rule the margin was ruled on, `w0` in the report)
  if ((report?.[r]?.w0 ?? w) <= 4.1) return 'lane (mapped 4.1 m or less)';
  let twin = false;
  for (const [p, q] of [[a, b], [b, a]]) for (let e = st.off[p]; e < st.off[p + 1]; e++) if (st.adj[e] === q && st.twinEdge[e]) twin = true;
  if (twin) return 'carriageway of a divided road (the whole corridor)';
  const h = report?.[r];
  if (!h) return 'no report';
  if (/^(no|none)$/.test(h.sidewalk)) return 'sidewalk=no';
  if (h.how === 'tagged') return 'width tag';
  if (h.how === 'service') return 'service road (class default)';
  if (h.how === 'unmeasured') return 'facades on under 40% of samples (class default)';
  if (h.how === 'measured') {
    const room = (h.corridor ?? 0) - (h.side ?? 0) * (h.sw ?? 2);
    if (w > room + 0.3) return 'floor over the corridor (lanes x 3 m or 3 m)';
    if (w >= 23.9) return 'the 24 m cap';
    // (the nearer facade, by the same 40th percentile, well inside half the corridor: the way is drawn off the middle)
    if (h.near !== undefined && h.near < (h.corridor ?? 0) / 2 - 0.5) return `measured, the way off its street's middle${h.offWhy ? ` (${h.offWhy})` : ''}`;
    return 'measured (facades closer here than the street at large)';
  }
  return h.how;
};

type Stretch = { road: number; street: string; family: string; side: 'L' | 'R'; len: number; least: number; x: number; y: number };
const stretches: Stretch[] = [];
let samples = 0, onAsphalt = 0, none = 0;
const seen = new Set<string>();
for (let i = 0; i < st.segA.length; i++) {
  const a = st.segA[i], b = st.segB[i], r = st.segRoad[i];
  if (st.roadTunnel[r] || st.roadDeck[r]) continue;
  const key = a < b ? `${a},${b}` : `${b},${a}`;
  if (seen.has(key)) continue;
  seen.add(key);
  const L = Math.hypot(st.x[b] - st.x[a], st.y[b] - st.y[a]);
  if (L < 1) continue;
  const ux = (st.x[b] - st.x[a]) / L, uy = (st.y[b] - st.y[a]) / L;
  const d0 = deg[a] !== 2 ? CLEAR : 0, d1 = deg[b] !== 2 ? L - CLEAR : L;
  for (const side of [1, -1] as const) {
    const nx = -uy * side, ny = ux * side;
    let run: Stretch | null = null, gap = 0;
    const close = () => { if (run && run.len >= STEP) stretches.push(run); run = null; };
    for (let d = d0; d <= d1; d += STEP) {
      const x = st.x[a] + ux * d, y = st.y[a] + uy * d;
      if (!surface.isRoadOn(x, y, ON_STREET)) { close(); continue; }
      samples++;
      const e = surface.ray(x, y, nx, ny, 15, ON_STREET);
      let pave = Infinity;
      if (e < 15) for (let q = 0; q <= PAVE + 1e-6; q += 0.1) if (fp.at(x + nx * (e + q), y + ny * (e + q)) >= 0) { pave = q; break; }
      if (pave < NONE) none++;
      if (pave < PAVE) {
        onAsphalt++;
        gap = 0;
        if (!run) run = { road: r, street: roadName(r), family: family(r, a, b), side: side > 0 ? 'R' : 'L', len: 0, least: pave, x: Math.round(x), y: Math.round(y) };
        run.len += STEP; run.least = Math.min(run.least, pave);
      } else if (run && ++gap > 1) close();
    }
    close();
  }
}

// totals by family, and the longest streets in each
const fam = new Map<string, { stretches: number; metres: number; bare: number; streets: Map<string, { m: number; at: string }> }>();
for (const s of stretches) {
  let f = fam.get(s.family);
  if (!f) fam.set(s.family, (f = { stretches: 0, metres: 0, bare: 0, streets: new Map() }));
  f.stretches++; f.metres += s.len;
  if (s.least < NONE) f.bare++;
  const e = f.streets.get(s.street) ?? { m: 0, at: `${s.x},${s.y}` };
  e.m += s.len; f.streets.set(s.street, e);
}
const byFamily = [...fam].sort((p, q) => q[1].metres - p[1].metres).map(([k, f]) => ({
  family: k, stretches: f.stretches, bare: f.bare, metres: f.metres, streets: f.streets.size,
  longest: [...f.streets].sort((p, q) => q[1].m - p[1].m).slice(0, 12).map(([n, e]) => `${n} ${e.m} m at ${e.at}`),
}));
const out = {
  tag: TAG, pave: PAVE, samples, facadeOnAsphalt: onAsphalt, share: fmt((100 * onAsphalt) / samples, 2) + '%',
  noPavement: none, noPavementShare: fmt((100 * none) / samples, 2) + '%',
  stretches: stretches.length, bare: stretches.filter((s) => s.least < NONE).length, metres: stretches.reduce((t, s) => t + s.len, 0), stretches10m: stretches.filter((s) => s.len >= 10).length,
  byFamily, all: stretches,
};
// the guards: parked cars, and tram tracks on the street's ground (every 2 m of every line)
const cross: number[] = [];
for (let i = 0; i < city.furniture.crossings.length; i += 2) { const n = city.furniture.crossings[i]; cross.push(st.x[n], st.y[n]); }
const tracks = tramLines(city.trams);
const parked = parkingSpots(st, surface, tracks, cross).length;
let trackSamples = 0, trackOff = 0;
for (const line of tracks) for (let k = 0; k + 3 < line.length; k += 2) {
  const ax = line[k], ay = line[k + 1], bx = line[k + 2], by = line[k + 3], L = Math.hypot(bx - ax, by - ay);
  for (let d = 0; d < L; d += 2) { trackSamples++; if (!surface.isRoadOn(ax + ((bx - ax) * d) / L, ay + ((by - ay) * d) / L, ON_STREET)) trackOff++; }
}
Object.assign(out, { parked, trackSamples, trackOff });
const { all: _all, ...head } = out;
console.log(JSON.stringify(head, null, 1));
save(`facades-${TAG}.json`, out);
