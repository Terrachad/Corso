// @ts-nocheck — debug: the street vote for one tram line
import { readFileSync } from 'node:fs';
import { Trams } from '../../src/sim/trams';
import { Streets } from '../../src/sim/streets';
import { tramLines } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const st = new Streets(city.graph); const t = new Trams(tramLines(city.trams), 1, 0);
const before = Int8Array.from(t.way); t.orient(st);
for (const i of process.argv.slice(2).map(Number)) {
  const l = t.lines[i];
  console.log(`line ${i} len ${l.len.toFixed(0)} pts ${l.x.length} from (${l.x[0].toFixed(0)},${l.y[0].toFixed(0)}) to (${l.x[l.x.length - 1].toFixed(0)},${l.y[l.y.length - 1].toFixed(0)}) way before ${before[i]} after ${t.way[i]}`);
  // per sample: nearest parallel two-way street offset (same as orient)
  const out = [];
  for (let k = 0; k < l.x.length - 1; k++) {
    const len = l.s[k + 1] - l.s[k]; if (len < 0.5) continue;
    const ux = (l.x[k + 1] - l.x[k]) / len, uy = (l.y[k + 1] - l.y[k]) / len;
    for (let d = Math.min(1, len / 2); d < len; d += 3) {
      const px = l.x[k] + ux * d, py = l.y[k] + uy * d; let best = 6, off = 0, name = '';
      for (let q = 0; q < st.segA.length; q++) { if (!st.roadTwoWay[st.segRoad[q]]) continue; const a = st.segA[q], b = st.segB[q]; const vx = st.x[b] - st.x[a], vy = st.y[b] - st.y[a], m = Math.hypot(vx, vy); if (m < 1 || Math.abs((ux * vx + uy * vy) / m) < 0.9) continue; const tt = Math.max(0, Math.min(m, ((px - st.x[a]) * vx + (py - st.y[a]) * vy) / m)); const qx = st.x[a] + vx / m * tt, qy = st.y[a] + vy / m * tt; const dd = Math.hypot(px - qx, py - qy); if (dd < best) { best = dd; off = (px - qx) * -uy + (py - qy) * ux; name = city.names[st.roadName[st.segRoad[q]]]; } }
      out.push(`${off.toFixed(1)}${best < 6 ? '' : '(none)'}`);
    }
  }
  console.log('  offsets:', out.join(' '));
}
