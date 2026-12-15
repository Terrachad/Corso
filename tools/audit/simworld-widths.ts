// The street's mapped width against its asphalt, map-wide: along every directed street piece a car may drive (every
// 2 m of its middle 60%, clear of the junctions at its ends), the asphalt either side of its centre line (the sim's
// raster, the street's own ground) and the room the lane's body keeps to the right kerb there, with the lane offset
// the lines take (Route: laneOffset for two-way streets and the carriageways of divided roads, keepsRight; a lane
// moved off an oncoming track, tramLaneOf; a one-way street with a bus lane), by the rule that set it.
//   node node_modules/tsx/dist/cli.mjs tools/audit/simworld-widths.ts      (writes review/simworld/widths.json)
import { surface } from '../train-world';
import { laneOffset } from '../../src/sim/route';
import { ON_STREET } from '../../src/sim/surface';
import { st, cluster, save, fmt, roadName, loadTrips, type Item } from './simworld-lib';

const HALF = 0.925;
type Kind = 'two-way' | 'carriageway' | 'one-way' | 'bus' | 'tram';
const T: Record<Kind, { m: number; under0: number; under03: number; tooWide: number }> = {
  'two-way': { m: 0, under0: 0, under03: 0, tooWide: 0 }, carriageway: { m: 0, under0: 0, under03: 0, tooWide: 0 },
  'one-way': { m: 0, under0: 0, under03: 0, tooWide: 0 }, bus: { m: 0, under0: 0, under03: 0, tooWide: 0 }, tram: { m: 0, under0: 0, under03: 0, tooWide: 0 },
};
const items: Record<Kind, Item[]> = { 'two-way': [], carriageway: [], 'one-way': [], bus: [], tram: [] };
// the trip sample's use of each directed piece (how many trips drive it)
const use = new Map<string, number>();
try { const { recs } = loadTrips(); for (const r of recs) if (r.kind === 'tight' || r.kind === 'plain') for (let k = 0; k + 1 < r.nodes.length; k++) { const key = `${r.nodes[k]}>${r.nodes[k + 1]}`; use.set(key, (use.get(key) ?? 0) + 1); } } catch { /* no sample */ }
const edges: { a: number; b: number; kind: Kind; worst: number; trips: number }[] = [];
for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) {
  const b = st.adj[e], r = st.edgeRoad[e];
  if (st.roadTunnel[r] || st.roadDeck[r]) continue;
  const L = Math.hypot(st.x[b] - st.x[a], st.y[b] - st.y[a]);
  if (L < 8) continue;
  const w = st.roadWidth[r], two = st.roadTwoWay[r], keep = !two && st.keepsRight(a, b);
  const moved = st.tramLaneOf(a, b);
  let off = Number.isNaN(moved) ? laneOffset(w, two || keep) : moved, kind: Kind = !Number.isNaN(moved) ? 'tram' : two ? 'two-way' : keep ? 'carriageway' : 'one-way';
  if (Number.isNaN(moved) && !two && !keep && w >= 9 && (st.roadBus[r] === 1 || st.roadBus[r] === 2)) { off = st.roadBus[r] === 2 ? Math.min(1.6, w / 2 - 3.3) : -Math.min(1.6, w / 2 - 3.3); kind = 'bus'; }
  const ux = (st.x[b] - st.x[a]) / L, uy = (st.y[b] - st.y[a]) / L, nx = -uy, ny = ux; // right of travel (y south)
  let worst = Infinity;
  for (let d = L * 0.2; d <= L * 0.8; d += 2) {
    const x = st.x[a] + ux * d, y = st.y[a] + uy * d;
    if (!surface.isRoadOn(x, y, ON_STREET)) continue; // (the centre line itself off the asphalt: a passage, a gap)
    const right = surface.ray(x, y, nx, ny, 20, ON_STREET), left = surface.ray(x, y, -nx, -ny, 20, ON_STREET);
    const room = right - (off + HALF), roomL = left - (HALF - off);
    const least = Math.min(room, roomL);
    T[kind].m += 2;
    if (least < 0) T[kind].under0 += 2;
    if (least < 0.3) { T[kind].under03 += 2; if (d % 6 < 2) items[kind].push({ x, y, note: `${roadName(r)} w ${fmt(w)}, ${fmt(right)} m right, ${fmt(left)} m left, lane ${fmt(off)}` }); }
    if (Math.min(right, left) < w / 2 - 1) T[kind].tooWide += 2;
    worst = Math.min(worst, least);
  }
  if (worst < 0.3) edges.push({ a, b, kind, worst: Math.round(worst * 100) / 100, trips: use.get(`${a}>${b}`) ?? 0 });
}
const out = { when: new Date().toISOString(), byRule: T, edgesUnder03: edges.length, edgesUnder03Driven: edges.filter((e) => e.trips > 0).length, spots: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, cluster(v, 20).slice(0, 12)])), edges: edges.sort((p, q) => q.trips - p.trips).slice(0, 60) };
save('widths.json', out);
console.log(JSON.stringify({ byRule: T, edgesUnder03: out.edgesUnder03, edgesUnder03Driven: out.edgesUnder03Driven }, null, 1));
for (const [k, v] of Object.entries(out.spots)) console.log(`  ${k}: ${(v as any[]).slice(0, 6).map((c) => `${c.at.join(',')} (${c.n}) ${c.notes[0] ?? ''}`).join(' | ')}`);
console.log('  most driven: ' + out.edges.slice(0, 12).map((e) => `${e.a}>${e.b} ${e.kind} ${e.worst} m, ${e.trips} trips`).join(' | '));
