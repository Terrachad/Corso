// @ts-nocheck — How often the give-way input (rules.ts mustGiveWay, the network's input 46) warns of a tram crossing:
// trips drawn as stage B draws them (tools/train-world.ts trip, TRIP_ORIGIN=length with the session's settings), every
// place the route crosses a tram track (its heading more than 35 degrees off the track's), and whether the route node
// there is a give-way, by what governs the crossing (lights there or not; coming in along the tracks or across them).
// TRAM_GIVEWAY=0 shows the input as it was.
//   TRIP_ORIGIN=length TIGHT=0.5 npx tsx tools/audit/tram-giveway.ts [trips]
import { Rng } from '../../src/sim/rng';
import { trip, streets as st, city, surface } from '../train-world';
import { Signals } from '../../src/sim/signals';
import { mustGiveWay } from '../../src/sim/rules';
import { Trams } from '../../src/sim/trams';
import { tramLines } from '../../src/sim/appSetup';

const N = Number(process.argv[2] ?? 500);
const sig = new Signals(st, city.furniture, surface);
const tracks = new Trams(tramLines(city.trams), 0, 0);
tracks.orient(st);
sig.trackAt = (x, y) => tracks.nearTrack(x, y, 2.2);
const rng = new Rng(4242);
const out = { trips: 0, withCrossing: 0, crossings: 0, warned: 0, byKind: {} };
const p = { x: 0, y: 0 }, q = { x: 0, y: 0 };
for (let i = 0; i < N; i++) {
  const r = trip(rng, 500, 1400, i % 2 === 1);
  const y = mustGiveWay(st, sig, r);
  out.trips++;
  let inRun = false, any = false;
  for (let d = 1; d < r.length - 1; d++) {
    r.at(d, p);
    const tb = st.trackNear(p.x, p.y, 2.1);
    if (Number.isNaN(tb)) { inRun = false; continue; }
    r.at(d + 1, q);
    if (Math.abs(Math.cos(Math.atan2(q.y - p.y, q.x - p.x) - tb)) >= 0.82) { inRun = false; continue; }
    if (inRun) continue;
    inRun = true; any = true; out.crossings++;
    let warned = false, lit = false;
    for (let n = 1; n < r.nodes.length - 1; n++) {
      const sn = r.s[r.nodeSample[n]];
      if (Math.abs(sn - d) < 15 && sig.junctionCtrl.has(r.nodes[n])) lit = true;
      if (sn >= d - 15 && sn <= d + 8 && y[n]) warned = true;
    }
    r.at(Math.max(0, d - 12), q); r.at(Math.max(0, d - 10), p);
    const along = Math.abs(Math.cos(Math.atan2(p.y - q.y, p.x - q.x) - tb)) >= 0.82;
    const kind = `${lit ? 'lit' : 'unlit'}, ${along ? 'turning across from along the tracks' : 'crossing'}`;
    const k = (out.byKind[kind] ??= { n: 0, warned: 0 });
    k.n++; if (warned) { k.warned++; out.warned++; }
  }
  if (any) out.withCrossing++;
}
console.log(JSON.stringify(out));
