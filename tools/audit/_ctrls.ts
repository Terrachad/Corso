// @ts-nocheck — the signal controllers near a point: where, how many approaches, their phase offset
import { city, streets, makeRunner } from '../train-world';
const [x, y, r] = [Number(process.argv[2]), Number(process.argv[3]), Number(process.argv[4] ?? 150)];
const { signals } = makeRunner();
const S = signals as any;
for (let c = 0; c < S.ctrlX.length; c++) {
  const d = Math.hypot(S.ctrlX[c] - x, S.ctrlY[c] - y);
  if (d > r) continue;
  const ap = S.approaches.filter((a) => a.ctrl === c);
  const nodes = [...S.junctionCtrl].filter(([, k]) => k === c).map(([v]) => v);
  console.log(`ctrl ${c} at ${S.ctrlX[c].toFixed(0)},${S.ctrlY[c].toFixed(0)} (${d.toFixed(0)} m): ${nodes.length} junction nodes, ${ap.length} approaches (groups ${ap.map((a) => a.group).join('')}), offset ${S.offset[c].toFixed(1)} s`);
}
