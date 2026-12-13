// The rest of the world the simulation reads, map-wide, weighted by the trip sample (review/simworld/trips.json):
//  - parked cars: in a junction's box, by a track, and in reach of the network's inputs from its lane line (the lead
//    radar, inputs 14-15, counts anything within 1.9 m of the line, parked cars included, and the good driver's speed
//    follows it; the corridor input 1.95 m; the crash test two circles a car);
//  - lane lines that pass a kerb with less than 0.3 m to spare at the body's corners (on the road, so trips take them;
//    the network's car leaves the line by more than that in a turn), and why trip draws are turned down (randomTrip:
//    a bend under 3.5 m, the line off the road, the start pose off the road);
//  - levels along the trips: the route's own ground (Route.on) against Streets.levelAt and the surface (a deck's,
//    a tunnel's), and the tunnel mouths' 30 m where a car on the ramp meets the street's cars above;
//  - the road rules: speed limits by road class (untagged roads at 50), stop and give-way signs that bind to no
//    approach (dropped: no stop for traffic, no give-way input), the give-way input along trips by its reason;
//  - dead ends a car can only leave by turning straight back, counting the turn bans.
//   <session env> node node_modules/tsx/dist/cli.mjs tools/audit/simworld-static.ts      (writes review/simworld/static.json)
import { city, surface } from '../train-world';
import { Rng } from '../../src/sim/rng';
import { Route } from '../../src/sim/route';
import { bodyOnRoad } from '../../src/sim/vehicle';
import { ON_STREET, ON_DECK, ON_BOTH } from '../../src/sim/surface';
import { parkingSpots, carParkSpots, PARKED_IDS } from '../../src/sim/parking';
import { Decks } from '../../src/city/decks';
import { tramLines } from '../../src/sim/appSetup';
import { mustGiveWay, wayAt, priority, type Way } from '../../src/sim/rules';
import { URBAN_LIMIT } from '../../src/sim/route';
import { st, names, nb, signals, tracks, boxAt, loadTrips, cluster, save, pct, fmt, roadName, placeName, type Item } from './simworld-lib';

const sig = signals(), trk = tracks();
const { recs, routes } = loadTrips();
const gen = routes.filter((_, i) => recs[i].kind === 'tight' || recs[i].kind === 'plain');
const genKm = gen.reduce((a, r) => a + r.length, 0) / 1000;
const t0 = performance.now();
const secs = () => ((performance.now() - t0) / 1000).toFixed(0);
const p = { x: 0, y: 0 }, q = { x: 0, y: 0 }, pr = { s: 0, lat: 0, i: 0 };

// ================================================================ parked cars
const carDecks = new Decks(city.graph);
const cross: number[] = [];
for (let i = 0; i < city.furniture.crossings.length; i += 2) { const n = city.furniture.crossings[i]; cross.push(st.x[n], st.y[n]); }
const spots = [...parkingSpots(st, surface, tramLines(city.trams), cross), ...carParkSpots(city.asphalt.deckBays ?? [], (x, z) => carDecks.heightAt(x, z, Decks.REACH))];
const pgrid = new Map<number, number[]>();
const pk = (x: number, y: number) => (Math.floor(x / 10) + 4096) * 8192 + Math.floor(y / 10) + 4096;
spots.forEach((s, i) => { const k = pk(s.x, s.z); let l = pgrid.get(k); if (!l) pgrid.set(k, (l = [])); l.push(i); });
const parkedNear = (x: number, y: number, r: number, f: (i: number) => void) => {
  const n = Math.ceil(r / 10);
  for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) for (const i of pgrid.get(pk(x + a * 10, y + b * 10)) ?? []) if (Math.hypot(spots[i].x - x, spots[i].z - y) < r) f(i);
};
let pInBox = 0, pOnTrack = 0;
const pBoxItems: Item[] = [], pTrackItems: Item[] = [];
spots.forEach((s) => {
  if (s.park) return;
  const c = Math.cos(s.h), sn = Math.sin(s.h);
  let box = -1;
  for (const [l, w] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const j = boxAt(s.x + c * 1.6 * l - sn * 0.7 * w, s.z + sn * 1.6 * l + c * 0.7 * w); if (j >= 0) { box = j; break; } }
  if (box >= 0) { pInBox++; pBoxItems.push({ x: s.x, y: s.z, note: sig.junctionCtrl.has(box) ? 'lit junction' : 'junction' }); }
  // (a tram 1.2 m either side of its track, the car 0.89 m: closer than 2.1 m the two overlap)
  if (trk.nearTrack(s.x, s.z, 2.1)) { pOnTrack++; pTrackItems.push({ x: s.x, y: s.z }); }
});
// along the trips: parked cars the lane line passes within 1.9 m (lead radar), 1.95 m (corridor), or touches (crash)
const PARK_R = 1.05, OFF = 1.15;
const touches = (x: number, y: number, h: number, i: number) => {
  const s = spots[i], ax = Math.cos(h) * OFF, ay = Math.sin(h) * OFF, bx = Math.cos(s.h) * OFF, by = Math.sin(s.h) * OFF;
  for (const a of [-1, 1]) for (const b of [-1, 1]) { const dx = x + ax * a - (s.x + bx * b), dy = y + ay * a - (s.z + by * b); if (dx * dx + dy * dy < 4 * PARK_R * PARK_R * 0.81) return true; }
  return false;
};
let leadHits = 0, corrHits = 0, crashHits = 0, tripsLead = 0;
const leadItems: Item[] = [], crashItems: Item[] = [];
gen.forEach((r) => {
  const seen = new Set<number>();
  let any = false;
  for (let s = 0; s < r.length; s += 2) {
    r.at(s, p); r.at(Math.min(r.length, s + 0.5), q);
    const h = Math.atan2(q.y - p.y, q.x - p.x);
    parkedNear(p.x, p.y, 6, (i) => {
      if (seen.has(i) || (spots[i].lvl ?? 0) !== 0 && r.on[r.sampleAt(s)] === ON_STREET) return;
      r.project(spots[i].x, spots[i].z, r.sampleAt(Math.max(0, s - 8)), pr);
      if (Math.abs(pr.s - s) > 3) return;
      seen.add(i);
      const lat = Math.abs(pr.lat);
      if (lat < 1.95) corrHits++;
      if (lat < 1.9) { leadHits++; any = true; leadItems.push({ x: spots[i].x, y: spots[i].z, note: `${fmt(lat, 2)} m off the line` }); }
      if (touches(p.x, p.y, h, i)) { crashHits++; crashItems.push({ x: spots[i].x, y: spots[i].z }); }
    });
  }
  if (any) tripsLead++;
});
console.log(`parked: ${secs()} s`);

// ================================================================ lane lines near the kerb, and why trip draws fail
// the body 0.3 m bigger each side: on the road still means 0.3 m to spare at every corner
const wide = (on: number) => ({ isRoad: (x: number, y: number) => surface.isRoadOn(x, y, on) });
let tightM = 0, allM = 0, tripsTight = 0;
const tightItems: Item[] = [];
const BODY: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0]];
const spare = (r: Route, s: number, by: number) => {
  r.at(s, p); r.at(Math.min(r.length, s + 0.5), q);
  const l = Math.hypot(q.x - p.x, q.y - p.y) || 1, hx = (q.x - p.x) / l, hy = (q.y - p.y) / l;
  const v = wide(r.on[r.sampleAt(s)]);
  const HL = 4.3 / 2 - 0.15 + by, HW = 1.85 / 2 - 0.1 + by;
  for (const [a, w] of BODY) if (!v.isRoad(p.x + hx * HL * a - hy * HW * w, p.y + hy * HL * a + hx * HW * w)) return false;
  return true;
};
gen.forEach((r) => {
  let any = false;
  for (let s = 1; s < r.length - 1; s += 1) {
    allM++;
    if (!spare(r, s, 0.3)) { tightM++; any = true; if (allM % 3 === 0) tightItems.push({ x: p.x, y: p.y }); }
  }
  if (any) tripsTight++;
});
console.log(`kerbs: ${secs()} s`);
// trip draws turned down, by reason (src/sim/trips.ts randomTrip, as train-world's trip draws its ends)
const reasons: Record<string, number> = { drawn: 0, kept: 0, noRoute: 0, length: 0, outside: 0, tightBend: 0, offRoad: 0, startOff: 0 };
const offAt: Item[] = [];
{
  const rng = new Rng(4242);
  const edges: number[] = [];
  for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) edges.push(a);
  const B = city.bounds.map((v: number) => v / 10);
  for (let k = 0; k < 2500; k++) {
    const a = edges[rng.int(edges.length)];
    if (!st.openNode[a]) continue;
    const ang = rng.range(0, Math.PI * 2), dist = rng.range(500 * 0.7, 1400 * 0.8);
    const b = st.nearest(st.x[a] + Math.cos(ang) * dist, st.y[a] + Math.sin(ang) * dist, 120, true);
    if (b < 0 || b === a || !st.openNode[b]) continue;
    reasons.drawn++;
    const nodes = st.route(a, b, -1, 1, null);
    if (!nodes || nodes.length < 3) { reasons.noRoute++; continue; }
    if (nodes.some((n) => st.x[n] < B[0] + 25 || st.x[n] > B[2] - 25 || st.y[n] < B[1] + 25 || st.y[n] > B[3] - 25)) { reasons.outside++; continue; }
    const r = new Route(st, nodes, names);
    if (r.length < 500 || r.length > 1400) { reasons.length++; continue; }
    if (r.minRadius < 3.5) { reasons.tightBend++; continue; }
    if (r.offRoadAt.length) { reasons.offRoad++; r.at(r.offRoadAt[0], p); offAt.push({ x: p.x, y: p.y }); continue; }
    if (!r.fitsAt(Math.min(4, r.length * 0.1))) { reasons.startOff++; continue; }
    reasons.kept++;
  }
}
console.log(`draws: ${secs()} s`);

// ================================================================ levels along the trips
const lv = { samples: 0, deckNotOn: 0, onDeckNotLevel: 0, deckNoSurface: 0, tunnelNotUnder: 0, mouth: 0, streetOverTunnelSurface: 0 };
const lvItems: Record<string, Item[]> = { deckNotOn: [], onDeckNotLevel: [], deckNoSurface: [], tunnelNotUnder: [], mouth: [] };
gen.forEach((r) => {
  for (let i = 0; i < r.size; i += 1) {
    const s = r.s[i], x = r.x[i], y = r.y[i];
    lv.samples++;
    const L = st.levelAt(r, s, x, y), on = r.on[i];
    const deckLv = L === 3 || L === 4;
    if (deckLv && on === ON_STREET) { lv.deckNotOn++; lvItems.deckNotOn.push({ x, y, note: `level ${L}, route on the street` }); }
    if (!deckLv && L !== 2 && (on === ON_DECK)) { lv.onDeckNotLevel++; lvItems.onDeckNotLevel.push({ x, y, note: `level ${L}, route on the deck` }); }
    if (on === ON_DECK && !surface.isDeck(x, y)) { lv.deckNoSurface++; lvItems.deckNoSurface.push({ x, y }); }
    if (L === 1 && !surface.isUnder(x, y)) { lv.tunnelNotUnder++; lvItems.tunnelNotUnder.push({ x, y }); }
    if (L === 2) { lv.mouth++; if (i % 4 === 0) lvItems.mouth.push({ x, y }); }
    if (L === 0 && surface.isUnder(x, y)) lv.streetOverTunnelSurface++;
  }
});
void ON_BOTH;
// tunnel mouths: the streets in the open within 30 m of one whose pieces pass over the tunnel's road (a car on the
// ramp there is on both levels and meets them)
const portals: { node: number; at: number[]; overhead: string[] }[] = [];
{
  const tun = new Uint8Array(st.count), open = new Uint8Array(st.count);
  for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) { const b = st.adj[e]; if (st.roadTunnel[st.edgeRoad[e]]) tun[a] = tun[b] = 1; else open[a] = open[b] = 1; }
  for (let v = 0; v < st.count; v++) {
    if (!(tun[v] && open[v])) continue;
    // the tunnel pieces within 30 m of the mouth, and the open pieces crossing them in plan with no node in common
    const over = new Set<string>();
    for (let i = 0; i < st.segA.length; i++) {
      if (!st.roadTunnel[st.segRoad[i]]) continue;
      const a = st.segA[i], b = st.segB[i];
      if (Math.hypot(st.x[a] - st.x[v], st.y[a] - st.y[v]) > 40 && Math.hypot(st.x[b] - st.x[v], st.y[b] - st.y[v]) > 40) continue;
      for (let k = 0; k < st.segA.length; k++) {
        if (st.roadTunnel[st.segRoad[k]]) continue;
        const c = st.segA[k], d = st.segB[k];
        if (c === a || c === b || d === a || d === b) continue;
        const side = (ax: number, ay: number, bx: number, by: number, px: number, py: number) => Math.sign((bx - ax) * (py - ay) - (by - ay) * (px - ax));
        if (side(st.x[a], st.y[a], st.x[b], st.y[b], st.x[c], st.y[c]) === side(st.x[a], st.y[a], st.x[b], st.y[b], st.x[d], st.y[d])) continue;
        if (side(st.x[c], st.y[c], st.x[d], st.y[d], st.x[a], st.y[a]) === side(st.x[c], st.y[c], st.x[d], st.y[d], st.x[b], st.y[b])) continue;
        // where they cross: within 30 m of the mouth?
        const t = ((st.x[c] - st.x[a]) * (st.y[d] - st.y[c]) - (st.y[c] - st.y[a]) * (st.x[d] - st.x[c])) / ((st.x[b] - st.x[a]) * (st.y[d] - st.y[c]) - (st.y[b] - st.y[a]) * (st.x[d] - st.x[c]) || 1);
        const x = st.x[a] + (st.x[b] - st.x[a]) * t, y = st.y[a] + (st.y[b] - st.y[a]) * t;
        if (Math.hypot(x - st.x[v], y - st.y[v]) < 30) over.add(roadName(st.segRoad[k]));
      }
    }
    if (over.size) portals.push({ node: v, at: [Math.round(st.x[v]), Math.round(st.y[v])], overhead: [...over] });
  }
}
console.log(`levels: ${secs()} s`);

// ================================================================ the road rules
// speed limits by class (metres of road)
const CLASS = ['motorway/trunk', 'primary', 'secondary', 'tertiary', 'residential/unclassified', 'living street', 'service'];
const limits: Record<string, Record<string, number>> = {};
for (let i = 0; i < st.segA.length; i++) {
  const r = st.segRoad[i], L = Math.hypot(st.x[st.segB[i]] - st.x[st.segA[i]], st.y[st.segB[i]] - st.y[st.segA[i]]);
  const c = CLASS[st.roadClass[r]] ?? `class ${st.roadClass[r]}`, kmh = Math.round(st.roadLimit[r] * 3.6);
  const k = st.roadLimit[r] >= URBAN_LIMIT - 1e-3 ? '50 (or untagged)' : `${kmh}`;
  (limits[c] ??= {})[k] = Math.round(((limits[c] ??= {})[k] ?? 0) + L);
}
// trips: metres by limit, and limit changes closer than 30 m apart (a 30 stretch the car can't settle into)
const tripLimitM: Record<string, number> = {};
let shortStretches = 0;
gen.forEach((r) => {
  let last = r.vlim[0], from = 0;
  for (let i = 1; i < r.size; i++) {
    const k = String(Math.round(r.vlim[i] * 3.6));
    tripLimitM[k] = (tripLimitM[k] ?? 0) + (r.s[i] - r.s[i - 1]);
    if (r.vlim[i] !== last) { if (r.s[i] - from < 30 && from > 0) shortStretches++; last = r.vlim[i]; from = r.s[i]; }
  }
});
// signs: bound to an approach (Signals: the junction ahead within 40 m, 6 hops, not on a junction node itself, not at
// a lit junction), or dropped
const signFate = (list: number[], kept: (m: string) => boolean) => {
  const out = { mapped: 0, kept: 0, onJunctionNode: 0, litJunction: 0, noJunction: 0 };
  const dropped: Item[] = [];
  for (const n of new Set(list)) {
    out.mapped++;
    if (sig.degree[n] >= 3) { out.onJunctionNode++; dropped.push({ x: st.x[n], y: st.y[n], note: 'on the junction node' }); continue; }
    // walk as Signals.bind does
    const prev = new Map<number, number>([[n, -1]]);
    let frontier = [n], found: [number, number] | null = null;
    for (let hop = 0; hop < 6 && frontier.length && !found; hop++) {
      const next: number[] = [];
      for (const v of frontier) for (const w of nb[v]) {
        if (found || prev.has(w) || Math.hypot(st.x[w] - st.x[n], st.y[w] - st.y[n]) > 40) continue;
        prev.set(w, v);
        if (sig.degree[w] >= 3) { found = [v, w]; break; }
        next.push(w);
      }
      frontier = next;
    }
    if (!found) { out.noJunction++; dropped.push({ x: st.x[n], y: st.y[n], note: 'no junction within 40 m' }); continue; }
    if (sig.junctionCtrl.has(found[1])) { out.litJunction++; continue; }
    if (kept(`${found[0]}>${found[1]}`)) out.kept++;
    else { dropped.push({ x: st.x[n], y: st.y[n], note: 'a one-way the wrong way' }); }
  }
  return { ...out, spots: cluster(dropped, 15).slice(0, 10) };
};
const stopFate = signFate(city.furniture.stops, (k) => sig.stopApproaches.has(k));
const giveFate = signFate(city.furniture.giveWays, (k) => sig.giveWayKeys.has(k));
// the give-way input along the trips, by why (rules.ts priority against each other street in, it going straight on)
const why: Record<string, number> = { junctions: 0, giveWay: 0, ring: 0, sign: 0, minorRoad: 0, fromRight: 0, leftTurn: 0 };
const way: Way = { j: 0, m: 0, o: 0, inX: 0, inY: 0, outX: 0, outY: 0, turn: 0 }, other: Way = { j: 0, m: 0, o: 0, inX: 0, inY: 0, outX: 0, outY: 0, turn: 0 };
const ins: number[][] = Array.from({ length: st.count }, () => []);
for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) ins[st.adj[e]].push(a);
const signed = (m: number, j: number) => sig.stopApproaches.has(`${m}>${j}`) || sig.giveWayKeys.has(`${m}>${j}`);
gen.forEach((r) => {
  const y = mustGiveWay(st, sig, r);
  for (let k = 1; k + 1 < r.nodes.length; k++) {
    if (!wayAt(r, k, way) || sig.degree[way.j] < 3) continue;
    why.junctions++;
    if (!y[k]) continue;
    why.giveWay++;
    // the first other street that makes it give way, and by which rule
    for (const u of ins[way.j]) {
      if (u === way.m) continue;
      let ix = st.x[way.j] - st.x[u], iy = st.y[way.j] - st.y[u]; const l = Math.hypot(ix, iy); if (l < 0.5) continue; ix /= l; iy /= l;
      Object.assign(other, { j: way.j, m: u, o: -1, inX: ix, inY: iy, outX: ix, outY: iy, turn: 0 });
      if (st.isRing(u, way.j) && !st.isRing(way.m, way.j)) { why.ring++; break; }
      if (priority(st, sig, way, other) >= 0) continue;
      const dIn = way.inX * ix + way.inY * iy;
      if (dIn < -0.7) why.leftTurn++;
      else if (signed(way.m, way.j) !== signed(u, way.j)) why.sign++;
      else if (st.roadClass[st.roadBetween(way.m, way.j)] !== st.roadClass[st.roadBetween(u, way.j)] && !signed(way.m, way.j)) why.minorRoad++;
      else why.fromRight++;
      break;
    }
  }
});
console.log(`rules: ${secs()} s`);

// ================================================================ dead ends, with the turn bans
let deadEdges = 0;
const deadItems: Item[] = [];
for (let a = 0; a < st.count; a++) for (let e = st.off[a]; e < st.off[a + 1]; e++) {
  const v = st.adj[e], rIn = st.edgeRoad[e];
  let onward = false;
  for (let f = st.off[v]; f < st.off[v + 1]; f++) if (st.adj[f] !== a && st.turnAllowed(rIn, v, st.edgeRoad[f])) { onward = true; break; }
  if (!onward) { deadEdges++; if (st.openNode[v]) deadItems.push({ x: st.x[v], y: st.y[v], note: roadName(rIn) }); }
}

// ================================================================ nodes mapped early (Route.mapNodes: 80 samples ahead)
const early = { tripsAffected: 0, nodes: 0, junction: 0, lit: 0, limitChange: 0, ringOrMerge: 0, deck: 0 };
const earlyItems: Item[] = [];
gen.forEach((r) => {
  let any = false;
  for (let k = 1; k < r.nodes.length; k++) {
    const n = r.nodes[k], qn = r.nodeSample[k], d = Math.hypot(r.x[qn] - st.x[n], r.y[qn] - st.y[n]);
    if (d <= 12) continue;
    any = true; early.nodes++;
    if (sig.degree[n] >= 3) early.junction++;
    if (sig.junctionCtrl.has(n)) early.lit++;
    const ra = st.roadBetween(r.nodes[k - 1], n), rb = k + 1 < r.nodes.length ? st.roadBetween(n, r.nodes[k + 1]) : ra;
    if (ra >= 0 && rb >= 0 && st.roadLimit[ra] !== st.roadLimit[rb]) early.limitChange++;
    if (k + 1 < r.nodes.length && st.isRing(n, r.nodes[k + 1]) && !st.isRing(r.nodes[k - 1], n)) early.ringOrMerge++;
    if ((ra >= 0 && st.roadDeck[ra]) || (rb >= 0 && st.roadDeck[rb])) early.deck++;
    earlyItems.push({ x: st.x[n], y: st.y[n], note: `${fmt(d)} m early${sig.junctionCtrl.has(n) ? ', a light' : sig.degree[n] >= 3 ? ', a junction' : ''}` });
  }
  if (any) early.tripsAffected++;
});

// ================================================================ report
const out = {
  when: new Date().toISOString(), trips: gen.length, tripKm: fmt(genKm, 1),
  parked: { kerbside: spots.filter((s) => !s.park).length, carPark: spots.filter((s) => s.park).length, inJunctionBox: pInBox, byTrack: pOnTrack, alongTrips: { withinLeadRadar: leadHits, withinCorridor: corrHits, touchingTheLine: crashHits, perKm: fmt(leadHits / genKm, 2), trips: pct(tripsLead, gen.length) }, boxSpots: cluster(pBoxItems, 15).slice(0, 10), trackSpots: cluster(pTrackItems, 15).slice(0, 8), leadSpots: cluster(leadItems, 15).slice(0, 12), crashSpots: cluster(crashItems, 15).slice(0, 8) },
  kerbs: { lineMetres: allM, under30cmSpare: tightM, share: pct(tightM, allM), tripsWithSome: pct(tripsTight, gen.length), spots: cluster(tightItems, 15).slice(0, 15) },
  tripDraws: { ...reasons, offRoadSpots: cluster(offAt, 20).slice(0, 12) },
  levels: { ...lv, spots: Object.fromEntries(Object.entries(lvItems).map(([k, v]) => [k, cluster(v, 20).slice(0, 8)])), mouthsUnderStreets: portals },
  rules: { limitsByClass: limits, tripMetresByLimit: Object.fromEntries(Object.entries(tripLimitM).map(([k, v]) => [k, Math.round(v)])), limitStretchesUnder30m: shortStretches, stopSigns: stopFate, giveWaySigns: giveFate, giveWayInput: why },
  nodesMappedEarly: { ...early, trips: pct(early.tripsAffected, gen.length), spots: cluster(earlyItems, 20).slice(0, 15) },
  deadEnds: { directedEdges: deadEdges, intoOpenNodes: deadItems.length, spots: cluster(deadItems, 15).slice(0, 10) },
};
save('static.json', out);
const brief = (l: any[], n = 6) => (l ?? []).slice(0, n).map((c: any) => `${c.at.join(',')} ${c.street} (${c.n}${c.notes?.length ? `: ${c.notes[0]}` : ''})`).join(' | ');
console.log(JSON.stringify({ parked: { ...out.parked, boxSpots: undefined, trackSpots: undefined, leadSpots: undefined, crashSpots: undefined }, kerbs: { ...out.kerbs, spots: undefined }, tripDraws: { ...out.tripDraws, offRoadSpots: undefined }, levels: { ...out.levels, spots: undefined }, rules: { ...out.rules, stopSigns: { ...stopFate, spots: undefined }, giveWaySigns: { ...giveFate, spots: undefined } }, deadEnds: { ...out.deadEnds, spots: undefined } }, null, 1));
console.log(`  parked in a box: ${brief(out.parked.boxSpots)}`);
console.log(`  parked by a track: ${brief(out.parked.trackSpots)}`);
console.log(`  parked in the lead radar's reach: ${brief(out.parked.leadSpots)}`);
console.log(`  parked touching a lane: ${brief(out.parked.crashSpots)}`);
console.log(`  lanes under 0.3 m spare: ${brief(out.kerbs.spots, 10)}`);
console.log(`  trip draws off the road: ${brief(out.tripDraws.offRoadSpots, 8)}`);
for (const [k, v] of Object.entries(out.levels.spots)) console.log(`  level ${k}: ${brief(v as any[])}`);
console.log(`  stop signs dropped: ${brief(stopFate.spots)}`);
console.log(`  give-way signs dropped: ${brief(giveFate.spots)}`);
console.log(`  dead ends: ${brief(out.deadEnds.spots)}`);
console.log(`nodes mapped early: ${JSON.stringify({ ...out.nodesMappedEarly, spots: undefined })}`);
console.log(`  ${brief(out.nodesMappedEarly.spots, 10)}`);
console.log(`done in ${secs()} s`);
void PARKED_IDS; void ON_DECK; void placeName; void bodyOnRoad;
