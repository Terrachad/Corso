// @ts-nocheck
// where the tram tracks lie across a street: lateral offset of every track near a point from the street's centreline
// (positive = left of the edge a->b), and which way trams run on it. Args: X Y A B
import { readFileSync } from 'node:fs';
import { World } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, 1, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
const [X, Y, A, B] = process.argv.slice(2).map(Number);
const st = w.streets, ux = st.x[B] - st.x[A], uy = st.y[B] - st.y[A], l = Math.hypot(ux, uy), hx = ux / l, hy = uy / l;
const rd = st.roadBetween(A, B);
console.log(`street ${A}->${B} heading ${(Math.atan2(uy, ux) * 57.3).toFixed(0)} width ${st.roadWidth[rd]} twoWay ${st.roadTwoWay[rd]}; lane line of a->b at ${-3.2} (right)`);
const T = w.trams;
T.lines.forEach((ln, i) => {
  for (let k = 0; k + 1 < ln.x.length; k++) {
    const mx = (ln.x[k] + ln.x[k + 1]) / 2, my = (ln.y[k] + ln.y[k + 1]) / 2;
    if (Math.hypot(mx - X, my - Y) > 25) continue;
    const vx = ln.x[k + 1] - ln.x[k], vy = ln.y[k + 1] - ln.y[k], m = Math.hypot(vx, vy);
    const lat = -(mx - st.x[A]) * hy + (my - st.y[A]) * hx;
    const along = (vx * hx + vy * hy) / (m || 1);
    console.log(`  line ${i} seg ${k} lateral ${lat.toFixed(1)} m, runs ${along > 0 ? 'with' : 'against'} a->b (cos ${along.toFixed(2)}), way ${T.way[i]}`);
    break;
  }
});
