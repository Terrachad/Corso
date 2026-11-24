// Where do lane lines leave the asphalt? Prints context for the first off-road samples.
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { Surface } from '../../src/sim/surface';
import { Rng } from '../../src/sim/rng';
import { randomTrip } from '../../src/sim/trips';
import { setRouteSurface } from '../../src/sim/route';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph), sf = new Surface(city.asphalt);
setRouteSurface(sf);
const rng = new Rng(3);
let shown = 0;
const hist: Record<string, number> = {};
for (let t = 0; t < 200; t++) {
  const r = randomTrip(st, rng, city.names, { min: 400, max: 1500 })!;
  for (let k = 0; k < r.size; k++) {
    if (sf.isRoad(r.x[k], r.y[k])) continue;
    // nearest route node
    let nk = 0, nd = 1e9;
    for (let q = 0; q < r.nodes.length; q++) { const d = Math.hypot(st.x[r.nodes[q]] - r.x[k], st.y[r.nodes[q]] - r.y[k]); if (d < nd) { nd = d; nk = q; } }
    const where = k === 0 ? 'first' : k === r.size - 1 ? 'last' : nd < 3 ? 'at node' : 'between';
    hist[where] = (hist[where] ?? 0) + 1;
    if (shown++ < 10) {
      const a = r.nodes[Math.max(0, nk - 1)], b = r.nodes[nk], c = r.nodes[Math.min(r.nodes.length - 1, nk + 1)];
      const rd = st.roadBetween(b, c) >= 0 ? st.roadBetween(b, c) : st.roadBetween(a, b);
      console.log(`(${r.x[k].toFixed(1)}, ${r.y[k].toFixed(1)}) sample ${k}/${r.size} ${where} dNode=${nd.toFixed(1)} w=${rd >= 0 ? st.roadWidth[rd] : '?'} twoWay=${rd >= 0 ? st.roadTwoWay[rd] : '?'}`);
    }
  }
}
console.log(hist);
