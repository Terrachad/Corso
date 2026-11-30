// @ts-nocheck
// is a training trip's score repeatable? the same network on the same trips in two orders (with other trips between),
// and the same network with its weights rounded to 1e-6 as the checkpoint stores them. Env as training (train-full.mjs)
import { readFileSync } from 'node:fs';
import * as TW from '../train-world';
import { Brain } from '../../src/sim/brain';
const load = (f) => Brain.fromJSON(JSON.parse(readFileSync(f, 'utf8')).brain);
const A0 = load('public/brains/milano.json'), B = load('data-raw/champions/g288-46of48.json');
// an offspring as training makes them: the network with a tiny change on every weight (full float precision)
let h = 12345; const rnd = () => ((h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296 - 0.5);
const A = new Brain(Float32Array.from(A0.w, (x) => x + rnd() * 0.002));
const R = new Brain(Float32Array.from(A.w, (x) => Math.round(x * 1e6) / 1e6));
let changed = 0; for (let i = 0; i < A.w.length; i++) if (R.w[i] !== A.w[i]) changed++;
console.log(`weights ${A.w.length}, changed by rounding ${changed}`);
const runner = TW.makeRunner();
const { routes, seeds } = TW.validationSet();
const N = Number(process.env.N ?? 12);
const idx = Array.from({ length: N }, (_, k) => k);
const go = (brain, order) => { const out = {}; for (const k of order) out[k] = runner.drive(brain, routes[k], seeds[k]).score; return out; };
const first = go(A, idx);
go(B, idx.slice(0, 4));                 // other trips in between
const again = go(A, [...idx].reverse());
const rounded = go(R, idx);
let sameOrder = 0, sameRound = 0;
for (const k of idx) {
  const a = first[k], b = again[k], c = rounded[k];
  if (a === b) sameOrder++; if (a === c) sameRound++;
  console.log(`trip ${k}: ${a.toFixed(2)} | again, other order ${b.toFixed(2)}${a === b ? '' : '  <-- DIFFERS'} | rounded weights ${c.toFixed(2)}${a === c ? '' : '  <-- DIFFERS'}`);
}
console.log(`same in another order: ${sameOrder}/${N}; same with rounded weights: ${sameRound}/${N}`);
