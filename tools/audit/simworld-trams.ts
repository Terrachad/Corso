// Trams against the street, map-wide (src/sim/trams.ts as training runs it), weighted by the trip sample
// (review/simworld/trips.json):
//  - every place a trip's lane line crosses a tram track, classed by what governs it: a light for the car and one for
//    the tram (by the same controller, in different groups or the same), a light for one only, a sign, or nothing.
//    Trams brake only for what stands in their way (TRAM_REACT is off); traffic gives way to a tram's path; the
//    network's car has its crossing input and no rule (rules.ts knows no trams);
//  - the lane lines that run on a track whose trams come the other way (Streets.markTramLanes moves most of them);
//  - where a tram stopping at a red (LIGHT_BACK 9 m before the first node its light governs) stands with its nose in
//    that junction's box or its 35 m across another junction behind it;
//  - where a tram's dwell (12-22 s every 320-600 m of running, wherever the count runs out: trams.ts nextStop) puts its
//    body in a junction box: the share of the track where a dwelling tram stands in one;
//  - track over a tunnel's surface: a tram body there takes the tunnel's level (Obstacles.add reads Surface.isUnder
//    before Decks.pointLevel), and the street's cars and the tram no longer meet.
//   <session env> node node_modules/tsx/dist/cli.mjs tools/audit/simworld-trams.ts      (writes review/simworld/trams.json)
import { surface } from '../train-world';
import { StopKind } from '../../src/sim/signals';
import { st, signals, tracks, boxAt, loadTrips, cluster, save, pct, fmt, placeName, type Item } from './simworld-lib';

const sig = signals(), trk = tracks();
const { lines, way } = trk.tracks();
const { recs, routes } = loadTrips();
const gen = routes.filter((_, i) => recs[i].kind === 'tight' || recs[i].kind === 'plain');
const LIGHT_NEAR = 8, LIGHT_BACK = 9, TRAM_LENGTH = 35;

// ---------------------------------------------------------------- the track's own lights (as Trams.obeySignals lays them)
type TL = { ctrl: number; group: number; sMin: number; sMax: number };
const L = lines.map((l) => { const s = new Float64Array(l.x.length); for (let k = 1; k < l.x.length; k++) s[k] = s[k - 1] + Math.hypot(l.x[k] - l.x[k - 1], l.y[k] - l.y[k - 1]); return { x: l.x, y: l.y, s, len: s[s.length - 1] }; });
const point = (li: number, s: number, out: { x: number; y: number; hx: number; hy: number }) => {
  const l = L[li]; s = Math.max(0, Math.min(l.len, s));
  let k = 1; while (k < l.s.length - 1 && l.s[k] < s) k++;
  const t = (s - l.s[k - 1]) / Math.max(1e-6, l.s[k] - l.s[k - 1]);
  out.x = l.x[k - 1] + (l.x[k] - l.x[k - 1]) * t; out.y = l.y[k - 1] + (l.y[k] - l.y[k - 1]) * t;
  const d = Math.hypot(l.x[k] - l.x[k - 1], l.y[k] - l.y[k - 1]) || 1; out.hx = (l.x[k] - l.x[k - 1]) / d; out.hy = (l.y[k] - l.y[k - 1]) / d;
};
const ctrlNodes: { x: number; y: number; ctrl: number; v: number }[] = [];
for (const [v, ctrl] of sig.junctionCtrl) ctrlNodes.push({ x: st.x[v], y: st.y[v], ctrl, v });
const P = { x: 0, y: 0, hx: 0, hy: 0 };
const lights: TL[][] = L.map((l) => {
  const hits = new Map<number, { sMin: number; sMax: number }>();
  for (const n of ctrlNodes) {
    let best = Infinity, bs = 0;
    for (let k = 0; k < l.x.length - 1; k++) {
      const ax = l.x[k], ay = l.y[k], dx = l.x[k + 1] - ax, dy = l.y[k + 1] - ay, len2 = dx * dx + dy * dy || 1;
      const u = Math.max(0, Math.min(1, ((n.x - ax) * dx + (n.y - ay) * dy) / len2));
      const d = Math.hypot(ax + dx * u - n.x, ay + dy * u - n.y);
      if (d < best) { best = d; bs = l.s[k] + (l.s[k + 1] - l.s[k]) * u; }
    }
    if (best > LIGHT_NEAR) continue;
    const h = hits.get(n.ctrl);
    if (h) { h.sMin = Math.min(h.sMin, bs); h.sMax = Math.max(h.sMax, bs); } else hits.set(n.ctrl, { sMin: bs, sMax: bs });
  }
  return [...hits.entries()].map(([ctrl, h]) => { point(L.indexOf(l), (h.sMin + h.sMax) / 2, P); return { ctrl, group: sig.groupFor(ctrl, Math.atan2(P.hy, P.hx)), sMin: h.sMin, sMax: h.sMax }; });
});

// ---------------------------------------------------------------- track segments in a grid, for crossings
const CELL = 10, grid = new Map<number, number[]>();
const gk = (cx: number, cy: number) => (cx + 5000) * 10000 + cy + 5000;
L.forEach((l, li) => { for (let k = 0; k + 1 < l.x.length; k++) {
  const x0 = Math.min(l.x[k], l.x[k + 1]), x1 = Math.max(l.x[k], l.x[k + 1]), y0 = Math.min(l.y[k], l.y[k + 1]), y1 = Math.max(l.y[k], l.y[k + 1]);
  for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) { const kk = gk(cx, cy); let g = grid.get(kk); if (!g) grid.set(kk, (g = [])); g.push(li, k); }
} });
/** the track segments a segment (ax, ay)-(bx, by) crosses: [line, s on the line, cos of the angle] */
const crossings = (ax: number, ay: number, bx: number, by: number) => {
  const out: [number, number, number][] = [];
  const seen = new Set<number>();
  for (let cx = Math.floor(Math.min(ax, bx) / CELL); cx <= Math.floor(Math.max(ax, bx) / CELL); cx++) for (let cy = Math.floor(Math.min(ay, by) / CELL); cy <= Math.floor(Math.max(ay, by) / CELL); cy++) {
    const g = grid.get(gk(cx, cy)); if (!g) continue;
    for (let n = 0; n < g.length; n += 2) {
      const li = g[n], k = g[n + 1], id = li * 100000 + k;
      if (seen.has(id)) continue; seen.add(id);
      const l = L[li], cx0 = l.x[k], cy0 = l.y[k], dx = l.x[k + 1] - cx0, dy = l.y[k + 1] - cy0;
      const ex = bx - ax, ey = by - ay, den = ex * dy - ey * dx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((cx0 - ax) * dy - (cy0 - ay) * dx) / den, u = ((cx0 - ax) * ey - (cy0 - ay) * ex) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const cs = Math.abs((ex * dx + ey * dy) / (Math.hypot(ex, ey) * Math.hypot(dx, dy) || 1));
      out.push([li, l.s[k] + (l.s[k + 1] - l.s[k]) * u, cs]);
    }
  }
  return out;
};

// ---------------------------------------------------------------- 1) trips crossing tracks, by what governs the crossing
type Kind = 'bothLitApart' | 'bothLitSameGroup' | 'bothLitOtherCtrl' | 'carLitOnly' | 'tramLitOnly' | 'sign' | 'none';
const kinds: Record<Kind, number> = { bothLitApart: 0, bothLitSameGroup: 0, bothLitOtherCtrl: 0, carLitOnly: 0, tramLitOnly: 0, sign: 0, none: 0 };
const kindItems: Record<Kind, Item[]> = { bothLitApart: [], bothLitSameGroup: [], bothLitOtherCtrl: [], carLitOnly: [], tramLitOnly: [], sign: [], none: [] };
/** of each kind, the crossings the car makes while turning (over 35 degrees within 12 m either side): a turn across
 *  a track that runs along its own street, with the trams coming from behind or ahead */
const turning: Record<Kind, number> = { bothLitApart: 0, bothLitSameGroup: 0, bothLitOtherCtrl: 0, carLitOnly: 0, tramLitOnly: 0, sign: 0, none: 0 };
const ta = { x: 0, y: 0 }, tb = { x: 0, y: 0 }, tc = { x: 0, y: 0 };
let crossEvents = 0, tripsCrossing = 0, tripsUnruled = 0, alongOncoming = 0, alongSamples = 0, tripsOncoming = 0;
const oncomingItems: Item[] = [];
const a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
gen.forEach((r) => {
  const stops = sig.stopsFor(r);
  let any = false, unruled = false, onc = false;
  let lastAt = -1e9;
  for (let q = 0; q + 1 < r.size; q++) {
    const hits = crossings(r.x[q], r.y[q], r.x[q + 1], r.y[q + 1]);
    for (const [li, ts, cs] of hits) {
      if (cs > 0.87) continue; // (running along the track, not across it)
      const s = r.s[q];
      if (s - lastAt < 6) continue; // (a double track crossed at once: one event)
      lastAt = s;
      crossEvents++; any = true;
      point(li, ts, P);
      // the car: a light whose line it passed in the 45 m before (and whose junction is within 35 m on), or a sign
      const carStop = stops.filter((x) => x.s <= s + 1 && s - x.s < 45 && Math.hypot(st.x[x.node] - P.x, st.y[x.node] - P.y) < 35);
      const carLight = carStop.find((x) => x.kind === StopKind.Signal), carSign = carStop.find((x) => x.kind === StopKind.StopSign);
      // the tram: a light whose stretch (with its stop line LIGHT_BACK before it) covers this point of the track
      const tl = lights[li].find((x) => ts >= x.sMin - LIGHT_BACK - 1 && ts <= x.sMax + LIGHT_BACK + 1);
      let k: Kind;
      if (carLight && tl) k = carLight.ctrl !== tl.ctrl ? 'bothLitOtherCtrl' : carLight.group === tl.group && !sigSingle(tl.ctrl) ? 'bothLitSameGroup' : 'bothLitApart';
      else if (carLight) k = 'carLitOnly';
      else if (tl) k = 'tramLitOnly';
      else if (carSign) k = 'sign';
      else k = 'none';
      kinds[k]++;
      r.at(Math.max(0, s - 12), ta); r.at(s, tb); r.at(Math.min(r.length, s + 12), tc);
      const turn = Math.abs(Math.atan2((tb.x - ta.x) * (tc.y - tb.y) - (tb.y - ta.y) * (tc.x - tb.x), (tb.x - ta.x) * (tc.x - tb.x) + (tb.y - ta.y) * (tc.y - tb.y)));
      if (turn > 0.61) turning[k]++;
      kindItems[k].push({ x: P.x, y: P.y, note: `${Math.round((Math.acos(cs) * 180) / Math.PI)}°${turn > 0.61 ? ', turning' : ''}` });
      if (k === 'none' || k === 'tramLitOnly' || k === 'bothLitSameGroup') unruled = true;
    }
    // along a track whose trams come the other way (or either way), within a tram's half width and a car's of it
    r.at(r.s[q], a); r.at(r.s[q + 1], b);
    const hx = b.x - a.x, hy = b.y - a.y, hl = Math.hypot(hx, hy) || 1;
    if (q % 2 === 0) {
      alongSamples++;
      if (oncomingAt(a.x, a.y, hx / hl, hy / hl)) { alongOncoming++; onc = true; if (q % 6 === 0) oncomingItems.push({ x: a.x, y: a.y }); }
    }
  }
  if (any) tripsCrossing++;
  if (unruled) tripsUnruled++;
  if (onc) tripsOncoming++;
});
function sigSingle(c: number) { const ap = sig.approaches.filter((x) => x.ctrl === c); return ap.length > 0 && ap.every((x) => x.group === ap[0].group); }
/** a track within 1.7 m of (x, y) running along heading (hx, hy) whose trams come the other way (way 0: both ways) */
function oncomingAt(x: number, y: number, hx: number, hy: number) {
  const g = grid.get(gk(Math.floor(x / CELL), Math.floor(y / CELL)));
  if (!g) return false;
  for (let n = 0; n < g.length; n += 2) {
    const li = g[n], k = g[n + 1], l = L[li];
    const dx = l.x[k + 1] - l.x[k], dy = l.y[k + 1] - l.y[k], m = Math.hypot(dx, dy) || 1;
    const c = (dx * hx + dy * hy) / m;
    if (Math.abs(c) < 0.9) continue;
    const t = Math.max(0, Math.min(1, ((x - l.x[k]) * dx + (y - l.y[k]) * dy) / (m * m)));
    if (Math.hypot(l.x[k] + dx * t - x, l.y[k] + dy * t - y) > 1.7) continue;
    const w = way[li];
    if (w === 0 || w * Math.sign(c) < 0) return true;
  }
  return false;
}
console.log('crossings done');

// ---------------------------------------------------------------- 2) a tram stopped at a red: its nose and its tail
let redStops = 0, noseInBox = 0, tailOverJunction = 0;
const noseItems: Item[] = [], tailItems: Item[] = [];
L.forEach((l, li) => {
  for (const tl of lights[li]) for (const dir of way[li] ? [way[li]] : [1, -1]) {
    const front = dir > 0 ? tl.sMin - LIGHT_BACK : tl.sMax + LIGHT_BACK;
    if (front < 0 || front > l.len) continue;
    redStops++;
    point(li, front, P);
    const j = boxAt(P.x, P.y);
    if (j >= 0 && sig.junctionCtrl.get(j) === tl.ctrl) { noseInBox++; noseItems.push({ x: P.x, y: P.y, note: placeName(P.x, P.y) }); }
    // the body behind the nose, on this piece of track (beyond its end the trail is another piece: not followed)
    for (let d = 4; d <= TRAM_LENGTH; d += 2) {
      const s = front - d * dir;
      if (s < 0 || s > l.len) break;
      point(li, s, P);
      const jb = boxAt(P.x, P.y);
      if (jb >= 0 && sig.junctionCtrl.get(jb) !== tl.ctrl && sig.degree[jb] >= 3) { tailOverJunction++; tailItems.push({ x: P.x, y: P.y, note: `${d} m behind the nose` }); break; }
    }
  }
});

// ---------------------------------------------------------------- 3) a dwelling tram: its body in a junction box
let dwellPos = 0, dwellInBox = 0, dwellInLitBox = 0;
const dwellItems: Item[] = [];
L.forEach((l, li) => {
  for (const dir of way[li] ? [way[li]] : [1, -1]) {
    for (let s = TRAM_LENGTH; s <= l.len; s += 2) {
      const front = dir > 0 ? s : l.len - s;
      dwellPos++;
      let hit = -1;
      for (let d = 0; d <= TRAM_LENGTH && hit < 0; d += 3) { point(li, front - d * dir, P); const j = boxAt(P.x, P.y); if (j >= 0) hit = j; }
      if (hit >= 0) { dwellInBox++; if (sig.junctionCtrl.has(hit)) dwellInLitBox++; if (dwellPos % 5 === 0) dwellItems.push({ x: st.x[hit], y: st.y[hit] }); }
    }
  }
});

// ---------------------------------------------------------------- 4) track over a tunnel's surface, on a deck
let trackM = 0, underM = 0, deckM = 0;
const underItems: Item[] = [], deckItems: Item[] = [];
L.forEach((l) => { for (let k = 0; k + 1 < l.x.length; k++) {
  const len = Math.hypot(l.x[k + 1] - l.x[k], l.y[k + 1] - l.y[k]);
  for (let d = 0; d < len; d += 2) {
    const x = l.x[k] + ((l.x[k + 1] - l.x[k]) * d) / len, y = l.y[k] + ((l.y[k + 1] - l.y[k]) * d) / len;
    trackM += 2;
    if (surface.isUnder(x, y)) { underM += 2; underItems.push({ x, y }); }
    if (st.pointLevel(x, y) !== 0) { deckM += 2; deckItems.push({ x, y }); }
  }
} });
// ... and how many trip metres pass within 20 m of those spots (the cars that would not see such a tram)
const underSpots = cluster(underItems, 25);
let tripsNearUnder = 0;
gen.forEach((r) => { for (let q = 0; q < r.size; q += 3) { if (underSpots.some((c) => Math.hypot(r.x[q] - c.at[0], r.y[q] - c.at[1]) < 20)) { tripsNearUnder++; return; } } });

// ---------------------------------------------------------------- report
const spots = (m: Record<string, Item[]>, n = 10) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, cluster(v, 15).slice(0, n)]));
const out = {
  when: new Date().toISOString(), trips: gen.length,
  trackKm: fmt(trackM / 1000, 2), lines: lines.length, bothWayMetres: Math.round(L.reduce((acc, l, i) => acc + (way[i] ? 0 : l.len), 0)),
  crossings: { events: crossEvents, perTrip: fmt(crossEvents / gen.length, 2), tripsCrossing: pct(tripsCrossing, gen.length), tripsWithUnruledCrossing: pct(tripsUnruled, gen.length), kinds, turning, share: Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, pct(v, crossEvents)])), spots: spots(kindItems, 12) },
  alongOncomingTrack: { samples: alongSamples, on: alongOncoming, share: pct(alongOncoming, alongSamples), trips: pct(tripsOncoming, gen.length), spots: cluster(oncomingItems, 25).slice(0, 12) },
  redStops: { places: redStops, noseInOwnBox: noseInBox, tailAcrossAnotherJunction: tailOverJunction, noseSpots: cluster(noseItems, 15).slice(0, 10), tailSpots: cluster(tailItems, 15).slice(0, 12) },
  dwell: { positions: dwellPos, inBox: pct(dwellInBox, dwellPos), inLitBox: pct(dwellInLitBox, dwellPos), spots: cluster(dwellItems, 20).slice(0, 10) },
  levels: { trackMetres: trackM, overTunnelSurface: underM, onDeckLevel: deckM, underSpots: underSpots.slice(0, 10), deckSpots: cluster(deckItems, 25).slice(0, 6), tripsPassingWithin20m: pct(tripsNearUnder, gen.length) },
};
save('trams.json', out);
const brief = (l: any[], n = 5) => l.slice(0, n).map((c) => `${c.at.join(',')} ${c.street} (${c.n})`).join(' | ');
console.log(JSON.stringify({ ...out, crossings: { ...out.crossings, spots: undefined }, alongOncomingTrack: { ...out.alongOncomingTrack, spots: undefined }, redStops: { ...out.redStops, noseSpots: undefined, tailSpots: undefined }, dwell: { ...out.dwell, spots: undefined }, levels: { ...out.levels, underSpots: undefined, deckSpots: undefined } }, null, 1));
for (const [k, v] of Object.entries(out.crossings.spots)) console.log(`  crossing ${k}: ${brief(v as any[])}`);
console.log(`  along oncoming: ${brief(out.alongOncomingTrack.spots)}`);
console.log(`  nose in box: ${brief(out.redStops.noseSpots)}`);
console.log(`  tail across a junction: ${brief(out.redStops.tailSpots)}`);
console.log(`  dwell in a box: ${brief(out.dwell.spots)}`);
console.log(`  over a tunnel: ${brief(out.levels.underSpots)}`);
console.log(`  on a deck level: ${brief(out.levels.deckSpots)}`);
