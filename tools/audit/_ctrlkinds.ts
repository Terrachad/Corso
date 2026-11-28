// @ts-nocheck — signal controllers by kind: how many have approaches in both phase groups (a junction where two
// directions take turns) and how many have all approaches in one group (a crossing light on one street)
import { makeRunner } from '../train-world';
const { signals } = makeRunner();
const S = signals as any;
const kinds = {};
for (let c = 0; c < S.ctrlX.length; c++) {
  const ap = S.approaches.filter((a) => a.ctrl === c);
  const g0 = ap.filter((a) => a.group === 0).length, g1 = ap.length - g0;
  const k = !ap.length ? 'no approaches' : g0 && g1 ? `two groups (${ap.length} approaches)` : `one group (${ap.length} approaches)`;
  kinds[k] = (kinds[k] ?? 0) + 1;
}
console.log(S.ctrlX.length, 'controllers'); for (const [k, v] of Object.entries(kinds).sort()) console.log(' ', k, v);
