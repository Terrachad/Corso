// @ts-nocheck — debug: how far short of the stop line a network stands at lights and stop signs (validation trips,
// nothing in the lane ahead), and how far behind a standing car it stands
import { readFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
import { DT, makeRunner, validationSet } from '../train-world';
const brain = Brain.fromJSON(JSON.parse(readFileSync(process.argv[2], 'utf8')).brain);
const { run } = makeRunner(); const { routes, seeds } = validationSet();
const line = {}, queue = {}, kindAt = {};
const bin = (d) => (d < 3 ? '<3' : d < 6 ? '3-6' : d < 10 ? '6-10' : d < 15 ? '10-15' : d < 25 ? '15-25' : '25+');
routes.forEach((r, k) => run(brain, r, seeds[k], undefined, (a) => {
  if (a.v >= 0.3) return;
  const inp = a.brain.act[0];
  const leadGap = inp[14] > 0 ? (1 - inp[14]) * 40 : 99;
  if (a.stopDist < 45 && a.stopDist < leadGap) { const b = bin(a.stopDist); line[b] = (line[b] ?? 0) + DT; }
  else if (leadGap < 40) { const b = bin(leadGap); queue[b] = (queue[b] ?? 0) + DT; }
}));
const show = (o) => ['<3', '3-6', '6-10', '10-15', '15-25', '25+'].map((b) => `${b} m ${((o[b] ?? 0) / 60).toFixed(1)} min`).join(', ');
console.log(`${process.argv[2]}\n  standing before a stop line (distance to it): ${show(line)}\n  standing behind a car (bumper gap): ${show(queue)}`);
