// Jobs for tools/perf/live-bench.mjs that photograph the tram squares the lights were added at
// (src/sim/signals.ts, lightTramSquares) from above in the afternoon light, to see the stop lines the road marks paint
// at their lights (src/city/roadMarks.ts lays them from the simulation's own Signals, trams told to obey them). The car
// is put on the street nearest each place; the camera looks straight down, from 55 m over a square and from 22 m over
// a mouth with a painted line (tools/audit/square-lines.ts finds them).
//   node tools/audit/square-frames.mjs <prefix> <jobs.json>      then
//   node tools/perf/live-bench.mjs "v=next" <jobs.json> <out.json>
import { writeFileSync } from 'node:fs';

const [prefix, out] = process.argv.slice(2);
if (!prefix || !out) { console.error('usage: node tools/audit/square-frames.mjs <prefix> <jobs.json>'); process.exit(2); }
// Piazza Cordusio and its mouth with a line; Via Orefici at Via Cesare Cantù and one of its three lined mouths; Largo
// Paolo D'Ancona (whose lights took its unlit tram junctions)
const SQUARES = { cordusio: [-272, 476, 55], 'cordusio-line': [-292, 430, 22], orefici: [-248, 653, 55], 'orefici-line': [-227, 610, 22], ancona: [-1112, 445, 55] };
const shot = (name, [x, y, h]) => `(async () => {
  const m = window.__milano, w = m.world, n = w.streets.nearest(${x}, ${y}, 40);
  m.hold(true);
  const at = [w.streets.x[n], w.streets.y[n], 1, 0];
  return await m.shot('${prefix}-${name}', { at, cam: [${x}, ${y}, ${h}, 0.02, -90] }, 1, 'afternoon');
})()`;
const jobs = Object.entries(SQUARES).map(([name, p]) => ({ name: `${prefix} ${name}`, timeoutS: 300, expr: shot(name, p), file: `review/knots/${prefix}-${name}-window.jpg` }));
writeFileSync(out, JSON.stringify(jobs, null, 1));
console.log(`${jobs.length} jobs -> ${out}`);
