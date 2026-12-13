// The trip sample every simworld check joins to, and what it says on its own: trips drawn exactly as stage B draws
// them (tools/race.ts: 500-1400 m, every other one with a bend under 6 m, TRIP_ORIGIN=length; TRIP_MIX=tramturn's
// trips counted apart), where each one starts, and where a failed car is put back (the graded drive's restart).
//
//   <session env, see simworld-lib.ts> TRIPS=3000 node node_modules/tsx/dist/cli.mjs tools/audit/simworld-trips.ts
//
// Writes review/simworld/trips.json (the trips) and review/simworld/starts.json (the findings).
//  - nodeSample: each route node's sample (Route.mapNodes looks 80 samples ahead of the last one) against the node;
//  - the start pose (Agent.start, 4 m along): in a junction box, past the junction's stop line (a stop list never holds
//    the first node), on or by a tram track, on a parked car, a parked car in the lane radar's or corridor's reach
//    ahead, the level the route gives against the surface;
//  - restarts (makeRunner().drive restart): the share of each route where no restart slot is free of parked cars by its
//    8 m rule (traffic aside), and where the restart pose (Agent.start, facing 3 m on) would stand off the road.
import { Rng } from '../../src/sim/rng';
import { trip, tramTrip, validationSet, city, surface } from '../train-world';
import { Route } from '../../src/sim/route';
import { CAR } from '../../src/sim/vehicle';
import { carOverlap } from '../../src/sim/outline';
import { parkingSpots, carParkSpots, PARKED_IDS } from '../../src/sim/parking';
import { Decks } from '../../src/city/decks';
import { tramLines } from '../../src/sim/appSetup';
import { ON_STREET, ON_DECK } from '../../src/sim/surface';
import { st, names, signals, tracks, boxAt, bodyInBox, cluster, save, pct, fmt, OUT_DIR, type TripRec, type Item } from './simworld-lib';
import { writeFileSync } from 'node:fs';

const N = Number(process.env.TRIPS ?? 3000), NT = Number(process.env.TRAMTRIPS ?? 400);
const t0 = performance.now();
const secs = () => ((performance.now() - t0) / 1000).toFixed(0);

// ---------------------------------------------------------------- the trips, as tools/race.ts draws a generation's
const recs: TripRec[] = [], routes: Route[] = [];
{
  const rng = new Rng(Number(process.env.SEED ?? 1212));
  for (let k = 0; k < N; k++) {
    const r = trip(rng, 500, 1400, k % 2 === 0);
    recs.push({ k, kind: k % 2 === 0 ? 'tight' : 'plain', nodes: r.nodes, seed: 1 + rng.int(1e9), length: Math.round(r.length) });
    routes.push(r);
    if (k % 500 === 499) console.log(`  ${k + 1} trips, ${secs()} s`);
  }
  const tr = new Rng(77);
  for (let k = 0; k < NT; k++) { const r = tramTrip(tr, 500, 1400); recs.push({ k: N + k, kind: 'tramturn', nodes: r.nodes, seed: 1 + tr.int(1e9), length: Math.round(r.length) }); routes.push(r); }
  const v = validationSet();
  v.routes.forEach((r, k) => { recs.push({ k: N + NT + k, kind: 'val', nodes: r.nodes, seed: v.seeds[k], length: Math.round(r.length) }); routes.push(r); });
  writeFileSync(`${OUT_DIR}/trips.json`, JSON.stringify({ when: new Date().toISOString(), N, NT, trips: recs }));
  console.log(`trips: ${recs.length} (${N} as a generation draws them, ${NT} tram-turn, ${v.routes.length} validation), ${secs()} s`);
}
const gen = routes.slice(0, N);

// ---------------------------------------------------------------- the world's fixed parts
const sig = signals(), trk = tracks();
const carDecks = new Decks(city.graph);
const tramPolys = tramLines(city.trams);
const cross: number[] = [];
for (let i = 0; i < city.furniture.crossings.length; i += 2) { const n = city.furniture.crossings[i]; cross.push(st.x[n], st.y[n]); }
const spots = [...parkingSpots(st, surface, tramPolys, cross), ...carParkSpots(city.asphalt.deckBays ?? [], (x, z) => carDecks.heightAt(x, z, Decks.REACH))];
const parked = spots.map((s, i) => ({ x: s.x, y: s.z, h: s.h, v: 0, id: PARKED_IDS + i, lvl: s.lvl ?? 0 }));
const pgrid = new Map<number, number[]>();
const pk = (x: number, y: number) => (Math.floor(x / 10) + 4096) * 8192 + Math.floor(y / 10) + 4096;
parked.forEach((p, i) => { const k = pk(p.x, p.y); let l = pgrid.get(k); if (!l) pgrid.set(k, (l = [])); l.push(i); });
const parkedNear = (x: number, y: number, r: number, f: (i: number) => void) => {
  const n = Math.ceil(r / 10);
  for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) for (const i of pgrid.get(pk(x + a * 10, y + b * 10)) ?? []) if (Math.hypot(parked[i].x - x, parked[i].y - y) < r) f(i);
};
console.log(`parked cars: ${spots.length}, ${secs()} s`);

// ---------------------------------------------------------------- 1) nodeSample against the nodes
let nodes = 0, far = 0, worst = 0;
const farItems: Item[] = [];
let longEdges = 0, longest = 0;
for (let i = 0; i < st.segA.length; i++) { const L = Math.hypot(st.x[st.segB[i]] - st.x[st.segA[i]], st.y[st.segB[i]] - st.y[st.segA[i]]); longest = Math.max(longest, L); if (L > 150) longEdges++; }
for (const r of routes) {
  for (let k = 0; k < r.nodes.length; k++) {
    const q = r.nodeSample[k], n = r.nodes[k], d = Math.hypot(r.x[q] - st.x[n], r.y[q] - st.y[n]);
    nodes++;
    // (the lane line is up to ~4 m off the node, more on a corner arc; 12 m is a node mapped to the wrong place)
    if (d > 12) { far++; farItems.push({ x: st.x[n], y: st.y[n], note: `${fmt(d)} m` }); }
    worst = Math.max(worst, d);
  }
}

// ---------------------------------------------------------------- 2) the start pose
const p = { x: 0, y: 0 }, q = { x: 0, y: 0 }, pr = { s: 0, lat: 0, i: 0 };
type StartKind = 'box' | 'boxLit' | 'track' | 'parkedHit' | 'parkedCorr' | 'levelOff' | 'onDeck';
const startCount: Record<StartKind, number> = { box: 0, boxLit: 0, track: 0, parkedHit: 0, parkedCorr: 0, levelOff: 0, onDeck: 0 };
const startItems: Record<StartKind, Item[]> = { box: [], boxLit: [], track: [], parkedHit: [], parkedCorr: [], levelOff: [], onDeck: [] };
const originDeg: Record<string, number> = {};
gen.forEach((r) => {
  const s = Math.min(4, r.length * 0.1);
  r.at(s, p); r.at(s + 3, q);
  const h = Math.atan2(q.y - p.y, q.x - p.x);
  const a = r.nodes[0], deg = sig.degree[a];
  originDeg[deg >= 3 ? '3+' : String(deg)] = (originDeg[deg >= 3 ? '3+' : String(deg)] ?? 0) + 1;
  const box = bodyInBox(p.x, p.y, h);
  if (box >= 0) {
    startCount.box++; startItems.box.push({ x: p.x, y: p.y, note: `node ${box}` });
    if (sig.junctionCtrl.has(box)) { startCount.boxLit++; startItems.boxLit.push({ x: p.x, y: p.y, note: `node ${box}` }); }
  }
  // (a tram's swept width from its track centre: 1.2 m, and the car's half width 0.93: within 2.2 m the body is over it)
  const fx = Math.cos(h) * 2, fy = Math.sin(h) * 2;
  if (trk.nearTrack(p.x, p.y, 2.2) || trk.nearTrack(p.x + fx, p.y + fy, 2.2) || trk.nearTrack(p.x - fx, p.y - fy, 2.2)) { startCount.track++; startItems.track.push({ x: p.x, y: p.y }); }
  let hit = false, corr = false;
  parkedNear(p.x, p.y, 8, (i) => { if (carOverlap(p.x, p.y, h, parked[i]) > 0) hit = true; });
  if (hit) { startCount.parkedHit++; startItems.parkedHit.push({ x: p.x, y: p.y }); }
  // a parked car within the corridor input's half width (1.95 m) of the lane line in the first 30 m: the network's
  // corridor and lead inputs see it as a car standing in its way from the start
  parkedNear(p.x, p.y, 34, (i) => {
    if (corr) return;
    r.project(parked[i].x, parked[i].y, 0, pr);
    if (pr.s > s && pr.s < s + 30 && Math.abs(pr.lat) < 1.95) corr = true;
  });
  if (corr) { startCount.parkedCorr++; startItems.parkedCorr.push({ x: p.x, y: p.y }); }
  // the level: the route's ground at the start against the surface there
  const on = r.on[r.sampleAt(s)];
  if (on === ON_DECK) startCount.onDeck++;
  if ((on === ON_STREET && !surface.isRoadOn(p.x, p.y, ON_STREET)) || (on === ON_DECK && !surface.isDeck(p.x, p.y))) { startCount.levelOff++; startItems.levelOff.push({ x: p.x, y: p.y }); }
});
console.log(`starts: ${secs()} s`);

// ---------------------------------------------------------------- 3) restarts (makeRunner().drive's restart)
// For each trip, along its length every 2 m: is a restart there possible against the parked cars alone (its rule: no
// body within 8 m of the lane point), and does a car put there (facing 3 m on) stand wholly on the road?
let probes = 0, parkedBlocked = 0, poseOff = 0, poseOffBox = 0, nearParked22 = 0;
const blockedItems: Item[] = [], offItems: Item[] = [];
let tripsMostlyBlocked = 0;
gen.forEach((r) => {
  let blocked = 0, n = 0;
  for (let s = 4; s < r.length - 12; s += 2) {
    r.at(s, p); r.at(s + 3, q);
    n++; probes++;
    let near8 = false, near22 = false;
    parkedNear(p.x, p.y, 8, (i) => { near8 = true; if (Math.hypot(parked[i].x - p.x, parked[i].y - p.y) < 2.2) near22 = true; });
    if (near8) { blocked++; parkedBlocked++; if (probes % 7 === 0) blockedItems.push({ x: p.x, y: p.y }); }
    if (near22) nearParked22++;
    if (!r.fitsAt(s)) { poseOff++; offItems.push({ x: p.x, y: p.y }); if (boxAt(p.x, p.y) >= 0) poseOffBox++; }
  }
  if (n && blocked / n > 0.5) tripsMostlyBlocked++;
});
console.log(`restarts: ${secs()} s`);

// ---------------------------------------------------------------- report
const out = {
  when: new Date().toISOString(),
  trips: { generation: N, tramturn: NT },
  nodeSample: { nodes, over12m: far, worst: Math.round(worst * 10) / 10, edgesOver150m: longEdges, longestEdge: Math.round(longest), spots: cluster(farItems).slice(0, 15) },
  starts: { originDegree: originDeg, counts: startCount, share: Object.fromEntries(Object.entries(startCount).map(([k, v]) => [k, pct(v, N)])), spots: Object.fromEntries(Object.entries(startItems).map(([k, v]) => [k, cluster(v, 20).slice(0, 12)])) },
  restarts: { probes, parkedWithin8m: parkedBlocked, share: pct(parkedBlocked, probes), parkedWithin2_2m: nearParked22, tripsOverHalfBlocked: tripsMostlyBlocked, poseOffRoad: poseOff, poseOffRoadInBox: poseOffBox, offSpots: cluster(offItems, 20).slice(0, 15), blockedSpots: cluster(blockedItems, 40).slice(0, 10) },
};
save('starts.json', out);
console.log(JSON.stringify({ nodeSample: { ...out.nodeSample, spots: out.nodeSample.spots.slice(0, 5) }, starts: { originDegree: originDeg, counts: startCount, share: out.starts.share }, restarts: { ...out.restarts, offSpots: out.restarts.offSpots.slice(0, 6), blockedSpots: undefined } }, null, 1));
for (const k of Object.keys(startItems) as StartKind[]) console.log(`  start ${k}: ${out.starts.spots[k].slice(0, 5).map((c) => `${c.at.join(',')} ${c.street} (${c.n})`).join(' | ')}`);
console.log(`done in ${secs()} s`);
void names; void CAR;
