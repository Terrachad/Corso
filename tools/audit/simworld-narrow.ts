// The streets too narrow for a car, measured on the simulation's own road (the 0.5 m raster, the street's level with
// its tunnels and passages): every 0.5 m along every street's centre line (tunnels and decks apart), straight across
// it, the widest run of road within the street's own width of the line (at most 3 m each side), sampled every 0.1 m.
// A street with a metre or more of such runs under PASS m (1.85 m + 0.3 m each side), some road among them, is listed,
// with whether the map closes it to cars (flag 128): a check on the map builder's own measure (tools/build-map.mjs,
// "the streets no car gets through"), which reads the polygons the raster is made from.
//   CITY_FILE=<map> TAG=now node node_modules/tsx/dist/cli.mjs tools/audit/simworld-narrow.ts
//   (writes review/simworld/narrow-<TAG>.json)
import { city, surface } from '../train-world';
import { ON_STREET } from '../../src/sim/surface';
import { st, save, roadName } from './simworld-lib';

const TAG = process.env.TAG ?? 'now', PASS = Number(process.env.PASS ?? 2.45), STEP = 0.5, PINCH = 3;
// (the road list: class, width, flags, name, count, nodes)
const R = city.graph.roads, flags: number[] = [], ids: number[][] = [];
for (let i = 0; i < R.length; i += 5 + R[i + 4]) { flags.push(R[i + 2]); ids.push(R.slice(i + 5, i + 5 + R[i + 4])); }
const uses = new Map<number, number>();
for (const l of ids) { for (const v of l) uses.set(v, (uses.get(v) ?? 0) + 1); uses.set(l[0], (uses.get(l[0]) ?? 0) + 1); uses.set(l[l.length - 1], (uses.get(l[l.length - 1]) ?? 0) + 1); }
const widest = (x: number, y: number, nx: number, ny: number, half: number) => {
  let best = 0, run = 0;
  for (let t = -half; t <= half + 1e-6; t += 0.1) {
    if (surface.isRoadOn(x + nx * t, y + ny * t, ON_STREET)) { run += 0.1; if (run > best) best = run; } else run = 0;
  }
  return best;
};
const listed: { street: string; road: number; closed: boolean; least: number; at: string; metres: number; pieces: string }[] = [];
let stations = 0;
ids.forEach((l, r) => {
  if (flags[r] & (32 | 2048)) return;
  const half = Math.min(3, Math.max(st.roadWidth[r], 4.4) / 2);
  // per piece (between the junctions along the road): the longest run of narrow stations, some road among them
  const pieces = new Map<number, { least: number; x: number; y: number; len: number }>();
  let piece = 0, inRun = 0, some = 0, least = Infinity, lx = 0, ly = 0;
  const close = () => {
    if (inRun >= PINCH && some >= PINCH) { const p = pieces.get(piece); if (!p || least < p.least) pieces.set(piece, { least, x: lx, y: ly, len: inRun * STEP }); }
    inRun = 0; some = 0; least = Infinity;
  };
  for (let k = 0; k + 1 < l.length; k++) {
    if (k > 0 && (uses.get(l[k]) ?? 0) > 1) { close(); piece++; }
    const a = l[k], b = l[k + 1], L = Math.hypot(st.x[b] - st.x[a], st.y[b] - st.y[a]);
    if (L < 0.01) continue;
    const ux = (st.x[b] - st.x[a]) / L, uy = (st.y[b] - st.y[a]) / L;
    for (let d = 0; d < L; d += STEP) {
      const x = st.x[a] + ux * d, y = st.y[a] + uy * d, w = widest(x, y, -uy, ux, half);
      stations++;
      if (w >= PASS) { close(); continue; }
      inRun++; if (w > 0) some++;
      if (w < least) { least = w; lx = x; ly = y; }
    }
  }
  close();
  if (!pieces.size) return;
  const worst = [...pieces.values()].sort((p, q) => p.least - q.least)[0];
  listed.push({ street: roadName(r), road: r, closed: (flags[r] & 128) !== 0, least: Math.round(worst.least * 100) / 100, at: `${Math.round(worst.x)},${Math.round(worst.y)}`, metres: worst.len, pieces: `${pieces.size} of ${piece + 1}` });
});
const out = { tag: TAG, pass: PASS, stations, listed: listed.length, closed: listed.filter((e) => e.closed).length, streets: listed };
console.log(JSON.stringify(out, null, 1));
save(`narrow-${TAG}.json`, out);
