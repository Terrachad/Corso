// Math.hypot for two numbers without the garbage: the engine's own Math.hypot copies its arguments into a fresh
// array on every call, about a tenth of what a simulation step allocated. This is the same computation in the same
// order (normalise by the larger, Kahan-compensated sum of squares, square root, scale back), so it returns the very
// same bits and a drive replays exactly as before (tools/perf/hypot-check.ts proves it on random and edge values).
export function hyp(x: number, y: number): number {
  const ax = Math.abs(x), ay = Math.abs(y);
  if (ax !== ax || ay !== ay) return ax === Infinity || ay === Infinity ? Infinity : NaN;
  const max = ax > ay ? ax : ay;
  if (max === Infinity) return Infinity;
  if (max === 0) return 0;
  let sum = 0, comp = 0;
  const n0 = ax / max, s0 = n0 * n0 - comp, p0 = sum + s0;
  comp = p0 - sum - s0;
  sum = p0;
  const n1 = ay / max, s1 = n1 * n1 - comp, p1 = sum + s1;
  sum = p1;
  return Math.sqrt(sum) * max;
}
