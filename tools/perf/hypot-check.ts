// Proof that src/sim/fmath.ts hyp(x, y) returns the very same bits as Math.hypot(x, y): random pairs over many
// scales and signs, the values the simulation meets (metres, metres a second, small offsets), and the edge cases.
//   npx tsx tools/perf/hypot-check.ts [millions of pairs, default 20]
import { hyp } from '../../src/sim/fmath';

const N = Number(process.argv[2] ?? 20) * 1e6;
const special = [0, -0, 1, -1, 0.5, 1e-310, -1e-310, 5e-324, 1e308, -1e308, Number.MAX_VALUE, Number.MIN_VALUE, Infinity, -Infinity, NaN, 3, 4, 1e-8, 13.9, 0.1, 0.2];
let bad = 0, n = 0;
const same = (a: number, b: number) => Object.is(a, b);
const check = (x: number, y: number) => {
  n++;
  const a = Math.hypot(x, y), b = hyp(x, y);
  if (!same(a, b)) { if (bad++ < 10) console.log(`differs: hypot(${x}, ${y}) = ${a}, hyp = ${b}`); }
};
for (const x of special) for (const y of special) check(x, y);
let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 4294967296; };
for (let i = 0; i < N; i++) {
  const k = i % 5;
  const sc = k === 0 ? 1 : k === 1 ? 2000 : k === 2 ? 1e-3 : k === 3 ? Math.pow(10, rnd() * 600 - 300) : 40;
  const x = (rnd() * 2 - 1) * sc, y = (k === 4 ? x * (1 + (rnd() - 0.5) * 1e-6) : (rnd() * 2 - 1) * sc);
  check(x, y);
  // whole metres and decimetres, as the map's coordinates are
  if (k === 1) check(Math.round(x * 10) / 10, Math.round(y * 10) / 10);
}
console.log(`${n} pairs, ${bad} differ`);
process.exit(bad ? 1 : 0);
