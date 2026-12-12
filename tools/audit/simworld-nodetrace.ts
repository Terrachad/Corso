// Route.mapNodes maps each route node to the sample nearest its lane vertex, looking 80 samples (160 m) past the
// last node's sample: after a street piece longer than that the node lands early. Prints the routes of the trip
// sample (review/simworld/trips.json) whose node near (X, Y) lies over 12 m from its sample, with the nodes round it.
//   X=-1133 Y=428 <session env> node node_modules/tsx/dist/cli.mjs tools/audit/simworld-nodetrace.ts
import { st, loadTrips, roadName } from './simworld-lib';
const { recs, routes } = loadTrips();
const X = Number(process.env.X), Y = Number(process.env.Y);
let shown = 0;
routes.forEach((r, i) => {
  if (shown >= 2) return;
  for (let k = 0; k < r.nodes.length; k++) {
    const q = r.nodeSample[k], n = r.nodes[k], d = Math.hypot(r.x[q] - st.x[n], r.y[q] - st.y[n]);
    if (d > 12 && Math.hypot(st.x[n] - X, st.y[n] - Y) < 30) {
      shown++;
      console.log(`trip ${i} (${recs[i].kind}) node#${k} of ${r.nodes.length}: off ${d.toFixed(1)} m`);
      for (let j = Math.max(0, k - 4); j <= Math.min(r.nodes.length - 1, k + 3); j++) {
        const qq = r.nodeSample[j], nn = r.nodes[j];
        const e = j > 0 ? Math.hypot(st.x[nn] - st.x[r.nodes[j - 1]], st.y[nn] - st.y[r.nodes[j - 1]]) : 0;
        console.log(`   #${j} node ${nn} at ${st.x[nn].toFixed(0)},${st.y[nn].toFixed(0)} sample ${qq} s=${r.s[qq].toFixed(0)} at ${r.x[qq].toFixed(0)},${r.y[qq].toFixed(0)} off ${Math.hypot(r.x[qq] - st.x[nn], r.y[qq] - st.y[nn]).toFixed(1)}  edge ${e.toFixed(0)} m ${j > 0 ? roadName(st.roadBetween(r.nodes[j - 1], nn)) : ''}`);
      }
      // nearest sample anywhere to that node
      let best = 0, bd = Infinity;
      for (let q2 = 0; q2 < r.size; q2++) { const dd = Math.hypot(r.x[q2] - st.x[n], r.y[q2] - st.y[n]); if (dd < bd) { bd = dd; best = q2; } }
      console.log(`   nearest sample to it: ${best} (${bd.toFixed(1)} m), route size ${r.size}`);
      break;
    }
  }
});
