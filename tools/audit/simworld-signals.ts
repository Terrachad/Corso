// The lights as the simulation reads them (src/sim/signals.ts), map-wide, weighted by the trip sample
// (review/simworld/trips.json, simworld-trips.ts):
//  - conflicting greens: two approaches of one controller in the same phase group whose ways cross (the group is the
//    approach's bearing against one axis, |cos| > 0.7071: a Y or a skewed square puts crossing streets together); at a
//    lit junction rules.ts leaves crossing flows to the lights (priority 0), so nothing then decides who goes;
//  - junction nodes inside a lit square (within 30 m of a controlled node) that no light governs;
//  - the stop line a route stops at (Signals.stopsFor: the node's sample less the mouth's depth, moved back off tram
//    tracks) against the mouth the marks are painted at (Mouth x, y): how far apart, which way, and why;
//  - stop lines inside a junction box (their own or the one before), and stop lines at the route's very start;
//  - the dense tram junctions (Piazzale Biancamano, Largo Paolo D'Ancona, Piazza Cordusio): signal nodes, controllers,
//    groups, and the tracks there that pass no controlled node (no tram light).
//   <session env> node node_modules/tsx/dist/cli.mjs tools/audit/simworld-signals.ts      (writes review/simworld/signals.json)
import { city } from '../train-world';
import { StopKind } from '../../src/sim/signals';
import { st, names, nb, signals, tracks, boxAt, loadTrips, cluster, save, pct, fmt, roadName, nodeStreets, placeName, type Item } from './simworld-lib';

const sig = signals(), trk = tracks();
const { recs, routes } = loadTrips();
const gen = routes.filter((_, i) => recs[i].kind === 'tight' || recs[i].kind === 'plain');
const nCtrl = sig.ctrlX.length;
const ctrlNodes: number[][] = Array.from({ length: nCtrl }, () => []);
for (const [v, c] of sig.junctionCtrl) ctrlNodes[c].push(v);

// ---------------------------------------------------------------- trips through each controller and each approach
const ctrlTrips = new Float64Array(nCtrl);
const apTrips = new Map<string, number>();
const stopItems: { far: Item[]; farNodeSample: Item[]; inOwnBox: Item[]; inPrevBox: Item[]; atStart: Item[]; moved: Item[] } = { far: [], farNodeSample: [], inOwnBox: [], inPrevBox: [], atStart: [], moved: [] };
let nStops = 0, nSignal = 0, nSign = 0, far3 = 0, farNodeSample = 0, moved = 0, inOwnBox = 0, inPrevBox = 0, atStart = 0, strongPasses = 0;
// the approaches in a strong conflict: in one phase group with another whose way crosses it at 45 to 135 degrees
const strong = new Set<string>();
for (let c = 0; c < sig.ctrlX.length; c++) {
  const ap = sig.approaches.filter((a) => a.ctrl === c);
  for (let i = 0; i < ap.length; i++) for (let j = i + 1; j < ap.length; j++) {
    if (ap[i].group !== ap[j].group) continue;
    if (Math.abs(Math.cos(Math.atan2(ap[i].dy, ap[i].dx) - Math.atan2(ap[j].dy, ap[j].dx))) < 0.7071) { strong.add(`${ap[i].m}>${ap[i].j}`); strong.add(`${ap[j].m}>${ap[j].j}`); }
  }
}
const p = { x: 0, y: 0 };
const gaps: number[] = [];
gen.forEach((r) => {
  const seen = new Set<number>();
  for (const s of sig.stopsFor(r)) {
    nStops++;
    if (s.kind === StopKind.Signal) { nSignal++; if (!seen.has(s.ctrl)) { seen.add(s.ctrl); ctrlTrips[s.ctrl]++; } } else nSign++;
    const k = r.nodes.indexOf(s.node), prev = r.nodes[k - 1];
    const key = `${prev}>${s.node}`;
    apTrips.set(key, (apTrips.get(key) ?? 0) + 1);
    const mo = sig.mouthOf(prev, s.node);
    r.at(s.s, p);
    // along the approach (+: the route's line stands further from the junction than the mouth, i.e. earlier)
    const along = (mo.x - p.x) * mo.dx + (mo.y - p.y) * mo.dy;
    const d = Math.hypot(p.x - mo.x, p.y - mo.y);
    // the route's own line without the move off the tracks: the node's sample less the mouth's depth
    const raw = r.s[r.nodeSample[k]] - mo.t;
    const shifted = raw - s.s > 0.5;
    if (shifted) { moved++; stopItems.moved.push({ x: mo.x, y: mo.y, w: 1, note: `${fmt(raw - s.s)} m back off the tracks` }); }
    gaps.push(Math.abs(along));
    // (along the approach only: the mouth is on the street's centre line, the route's line a lane to its right)
    const ns = Math.hypot(r.x[r.nodeSample[k]] - st.x[s.node], r.y[r.nodeSample[k]] - st.y[s.node]) > 12;
    if (Math.abs(along) > 3 && !shifted) {
      far3++; if (ns) farNodeSample++;
      stopItems.far.push({ x: mo.x, y: mo.y, w: 1, note: `${fmt(Math.abs(along))} m ${along > 0 ? 'before' : 'past'} the mouth${ns ? ', node mapped early (Route.mapNodes)' : ''}, ${s.kind === StopKind.Signal ? 'light' : 'stop sign'}` });
      if (ns) stopItems.farNodeSample.push({ x: mo.x, y: mo.y, w: 1, note: `${fmt(Math.abs(along))} m` });
    }
    if (s.kind === StopKind.Signal && strong.has(key)) strongPasses++;
    // the car waiting at the line (its front 1 m short, its body 4.3 m behind): in a junction's box?
    r.at(Math.max(0, s.s - 1 - 2.15), p);
    const b = boxAt(p.x, p.y);
    if (b === s.node) { inOwnBox++; stopItems.inOwnBox.push({ x: p.x, y: p.y, note: roadName(st.roadBetween(prev, s.node)) }); }
    else if (b >= 0) { inPrevBox++; stopItems.inPrevBox.push({ x: p.x, y: p.y, note: `${nodeStreets(b)}` }); }
    if (s.s < 6) { atStart++; stopItems.atStart.push({ x: p.x, y: p.y }); }
  }
});
gaps.sort((a, b) => a - b);

// ---------------------------------------------------------------- conflicting greens
const bearing = (a: { dx: number; dy: number }) => Math.atan2(a.dy, a.dx);
const conflicts: Item[] = [];
const ctrlConf: { ctrl: number; x: number; y: number; pairs: number; strongPairs: number; worst: number; trips: number; where: string; groups: string }[] = [];
let ctrlWithConf = 0, singles = 0;
for (let c = 0; c < nCtrl; c++) {
  const ap = sig.approaches.filter((a) => a.ctrl === c);
  if (ap.length && ap.every((a) => a.group === ap[0].group)) singles++;
  let pairs = 0, worst = 1, strongPairs = 0;
  for (let i = 0; i < ap.length; i++) for (let j = i + 1; j < ap.length; j++) {
    if (ap[i].group !== ap[j].group) continue;
    // (two approaches along one street, each way, or two lanes of one way: parallel within 25 degrees)
    const cs = Math.abs(Math.cos(bearing(ap[i]) - bearing(ap[j])));
    if (cs > 0.906) continue;
    pairs++; worst = Math.min(worst, cs); if (cs < 0.7071) strongPairs++;
  }
  if (pairs) {
    ctrlWithConf++;
    const groups = ap.map((a) => `${Math.round((bearing(a) * 180) / Math.PI)}°:${a.group}`).join(' ');
    ctrlConf.push({ ctrl: c, x: Math.round(sig.ctrlX[c]), y: Math.round(sig.ctrlY[c]), pairs, strongPairs, worst: Math.round((Math.acos(worst) * 180) / Math.PI), trips: ctrlTrips[c], where: placeName(sig.ctrlX[c], sig.ctrlY[c]), groups });
    conflicts.push({ x: sig.ctrlX[c], y: sig.ctrlY[c], w: ctrlTrips[c] });
  }
}
ctrlConf.sort((a, b) => b.trips - a.trips);

// ---------------------------------------------------------------- unlit junctions inside a lit square
const unlit: { node: number; x: number; y: number; ctrl: number; d: number; trips: number; where: string }[] = [];
const nodeTrips = new Float64Array(st.count);
gen.forEach((r) => { for (let k = 1; k + 1 < r.nodes.length; k++) nodeTrips[r.nodes[k]]++; });
for (let v = 0; v < st.count; v++) {
  if (sig.degree[v] < 3 || sig.junctionCtrl.has(v)) continue;
  let best = Infinity, bc = -1;
  for (let c = 0; c < nCtrl; c++) for (const u of ctrlNodes[c]) { const d = Math.hypot(st.x[u] - st.x[v], st.y[u] - st.y[v]); if (d < best) { best = d; bc = c; } }
  if (best < 30) unlit.push({ node: v, x: Math.round(st.x[v]), y: Math.round(st.y[v]), ctrl: bc, d: Math.round(best), trips: nodeTrips[v], where: nodeStreets(v) });
}
unlit.sort((a, b) => b.trips - a.trips);

// ---------------------------------------------------------------- controller spans
const spans = ctrlNodes.map((vs) => { let s = 0; for (const a of vs) for (const b of vs) s = Math.max(s, Math.hypot(st.x[a] - st.x[b], st.y[a] - st.y[b])); return s; });

// ---------------------------------------------------------------- the dense tram junctions
const findPlace = (want: RegExp) => {
  const idx = names.map((n, i) => (want.test(n) ? i : -1)).filter((i) => i >= 0);
  let sx = 0, sy = 0, n = 0;
  for (let i = 0; i < st.segA.length; i++) if (idx.includes(st.roadName[st.segRoad[i]])) { sx += st.x[st.segA[i]] + st.x[st.segB[i]]; sy += st.y[st.segA[i]] + st.y[st.segB[i]]; n += 2; }
  return n ? { x: sx / n, y: sy / n, names: idx.map((i) => names[i]) } : null;
};
const sigNodes = [...new Set(city.furniture.signals as number[])];
const tl = trk.tracks();
const places = [['Piazzale Biancamano', /Biancamano/], ['Largo Paolo D\'Ancona', /D'Ancona/], ['Piazza Cordusio', /Cordusio/]] as const;
const dense = places.map(([label, re]) => {
  const c = findPlace(re);
  if (!c) return { label, found: false };
  const R = 70;
  const raw = sigNodes.filter((n) => Math.hypot(st.x[n] - c.x, st.y[n] - c.y) < R);
  const ctrls = new Map<number, number[]>();
  const junctions: { node: number; at: number[]; streets: string; ctrl: number | null }[] = [];
  for (let v = 0; v < st.count; v++) {
    if (sig.degree[v] < 3 || Math.hypot(st.x[v] - c.x, st.y[v] - c.y) > R) continue;
    const ct = sig.junctionCtrl.get(v);
    junctions.push({ node: v, at: [Math.round(st.x[v]), Math.round(st.y[v])], streets: nodeStreets(v), ctrl: ct ?? null });
    if (ct !== undefined) { const l = ctrls.get(ct) ?? []; l.push(v); ctrls.set(ct, l); }
  }
  const ctrlInfo = [...ctrls.entries()].map(([ct, vs]) => ({ ctrl: ct, nodes: vs.length, span: Math.round(spans[ct]), approaches: sig.approaches.filter((a) => a.ctrl === ct).map((a) => `${roadName(st.roadBetween(a.m, a.j))} ${Math.round((bearing(a) * 180) / Math.PI)}° g${a.group}`) }));
  // track pieces within R that pass within 8 m (LIGHT_NEAR) of no controlled node: trams there see no light
  let trackM = 0, unlitM = 0;
  const unlitAt: Item[] = [];
  tl.lines.forEach((l) => {
    for (let k = 0; k + 1 < l.x.length; k++) {
      const L = Math.hypot(l.x[k + 1] - l.x[k], l.y[k + 1] - l.y[k]);
      for (let d = 0; d < L; d += 2) {
        const x = l.x[k] + ((l.x[k + 1] - l.x[k]) * d) / L, y = l.y[k] + ((l.y[k + 1] - l.y[k]) * d) / L;
        if (Math.hypot(x - c.x, y - c.y) > R) continue;
        trackM += 2;
        let lit = false;
        for (const [v] of sig.junctionCtrl) if (Math.abs(st.x[v] - x) < 30 && Math.abs(st.y[v] - y) < 30 && Math.hypot(st.x[v] - x, st.y[v] - y) < 30) { lit = true; break; }
        if (!lit) { unlitM += 2; unlitAt.push({ x, y }); }
      }
    }
  });
  return { label, found: true, centre: [Math.round(c.x), Math.round(c.y)], names: c.names, rawSignalNodes: raw.length, controllers: ctrlInfo, junctions, trackMetres: trackM, trackMetresOver30mFromAnyLitNode: unlitM, unlitTrackSpots: cluster(unlitAt, 15).slice(0, 6) };
});

// ---------------------------------------------------------------- report
const out = {
  when: new Date().toISOString(),
  controllers: nCtrl, singles, approaches: sig.approaches.length,
  stopSigns: sig.stopApproaches.size, giveWays: sig.giveWayApproaches.length,
  conflictingGreens: { controllers: ctrlWithConf, withStrongPair: ctrlConf.filter((c) => c.strongPairs > 0).length, strongApproaches: strong.size, tripStopsOnStrongApproaches: strongPasses, tripsThroughThem: ctrlConf.reduce((a, b) => a + b.trips, 0), list: ctrlConf.slice(0, 40) },
  unlitInsideLit: { nodes: unlit.length, tripsThroughThem: unlit.reduce((a, b) => a + b.trips, 0), list: unlit.slice(0, 30) },
  spans: { over45: spans.filter((s) => s > 45).length, over90: spans.filter((s) => s > 90).length, max: Math.round(Math.max(...spans)) },
  stopLines: {
    stops: nStops, signal: nSignal, sign: nSign,
    lineVsMouth: { median: fmt(gaps[Math.floor(gaps.length / 2)]), p90: fmt(gaps[Math.floor(gaps.length * 0.9)]), p99: fmt(gaps[Math.floor(gaps.length * 0.99)]), over3m: far3, share: pct(far3, nStops), ofThemNodeMappedEarly: farNodeSample },
    movedOffTracks: moved, waitingCarInOwnBox: inOwnBox, waitingCarInPreviousBox: inPrevBox, lineWithin6mOfStart: atStart,
    spots: Object.fromEntries(Object.entries(stopItems).map(([k, v]) => [k, cluster(v, 15).slice(0, 12)])),
  },
  dense,
};
save('signals.json', out);
const brief = (l: any[], n = 6) => l.slice(0, n).map((c) => `${c.at.join(',')} ${c.street} (${c.n}${c.notes?.length ? `: ${c.notes[0]}` : ''})`).join(' | ');
console.log(`controllers ${nCtrl} (single-group ${singles}), approaches ${sig.approaches.length}, stop signs ${sig.stopApproaches.size}, give-ways ${sig.giveWayApproaches.length}`);
console.log(`conflicting greens: ${ctrlWithConf} controllers (${out.conflictingGreens.withStrongPair} with a pair 45-135 degrees apart), ${out.conflictingGreens.tripsThroughThem} trip passes; ${strongPasses} trip stops of ${nSignal} on a strongly conflicting approach (${strong.size} approaches)`);
for (const c of ctrlConf.filter((c) => c.strongPairs > 0).slice(0, 14)) console.log(`  ctrl ${c.ctrl} ${c.x},${c.y} ${c.where}: ${c.strongPairs}/${c.pairs} pairs, worst ${c.worst}° apart, ${c.trips} trips  [${c.groups}]`);
console.log(`unlit junctions within 30 m of a lit one: ${unlit.length}, ${out.unlitInsideLit.tripsThroughThem} trip passes`);
for (const u of unlit.slice(0, 8)) console.log(`  node ${u.node} ${u.x},${u.y} ${u.where} (${u.d} m from ctrl ${u.ctrl}), ${u.trips} trips`);
console.log(`spans: ${JSON.stringify(out.spans)}`);
console.log(`stop lines: ${JSON.stringify({ ...out.stopLines, spots: undefined })}`);
for (const [k, v] of Object.entries(out.stopLines.spots)) console.log(`  ${k}: ${brief(v as any[])}`);
for (const d of dense) console.log(`${d.label}: ${JSON.stringify(d).slice(0, 1400)}`);
void nb;
