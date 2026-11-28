// @ts-nocheck — debug: track ends near points, before and after spacing
import { readFileSync } from 'node:fs';
import { rawTramLines } from '../../src/sim/appSetup';
import { bridgeGaps, spaceTracks } from '../../src/sim/tracks';
const c = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const B = bridgeGaps(rawTramLines(c.trams)), S = spaceTracks(B);
for (const [X, Y] of [[-117, 975], [938, -1880], [-128, 1048]]) {
  console.log('==', X, Y);
  B.forEach((p, i) => { for (const k of [0, p.length - 2]) if (Math.hypot(p[k] - X, p[k + 1] - Y) < 8) { const q = S[i], kk = k ? q.length - 2 : 0; console.log('line', i, k ? 'end' : 'start', 'bridged', p[k].toFixed(2), p[k + 1].toFixed(2), 'spaced', q[kk].toFixed(2), q[kk + 1].toFixed(2), 'pts', p.length / 2, q.length / 2); } });
}
