// Scores networks on the 48 validation trips with the classic score (a trip ends at its first failure), in the world
// the input test trains in. Used to repair in27-s801, whose resumed run re-scored its best networks with the graded
// score (fixed in train-par.ts), and to give g288 its baseline on the same trips.
//
//   npx tsx tools/audit/rescore-arm.ts <ckpt.json | network.json> [more...]   (the input test's world env must be set)
// A checkpoint contributes its hall of fame and the first POP_TOP (default 10) networks of its saved population.
// Prints one line per network and, with OUT_BEST=path, writes the best of the first checkpoint as an arm result.
import { readFileSync, writeFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
import { validationSet, makeRunner } from '../train-world';

const { routes, seeds } = validationSet();
const { scoreClassic } = makeRunner();
const POP_TOP = Number(process.env.POP_TOP ?? 10);

type Cand = { label: string; w: number[] | null; brain: Brain; gen?: number };
const cands: Cand[] = [];
for (const file of process.argv.slice(2)) {
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  if (raw.hof && raw.pop) {
    raw.hof.forEach((h: { w: number[]; gen: number; f: number; arrived: number }, k: number) =>
      cands.push({ label: `${file} hof${k} (gen ${h.gen}, recorded ${h.arrived}/48 ${h.f.toFixed(0)})`, w: h.w, gen: h.gen, brain: new Brain(Float32Array.from(h.w)) }));
    raw.pop.slice(0, POP_TOP).forEach((w: number[], k: number) =>
      cands.push({ label: `${file} pop${k} (gen ${raw.gen})`, w, gen: raw.gen, brain: new Brain(Float32Array.from(w)) }));
  } else {
    cands.push({ label: file, w: null, brain: Brain.fromJSON(raw.brain ?? raw)! });
  }
}

const results = cands.map((c) => {
  const t0 = Date.now();
  const r = scoreClassic(c.brain, routes, seeds);
  console.log(`${c.label}: ${r.arrived}/48 score ${r.f.toFixed(0)}  crashed ${r.crashed}  red ${r.red}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  return { c, r };
});

if (process.env.OUT_BEST) {
  const fromCkpt = results.filter((x) => x.c.w);
  const best = fromCkpt.sort((p, q) => q.r.f - p.r.f)[0];
  writeFileSync(process.env.OUT_BEST, JSON.stringify({
    note: `Input test ${process.env.ARM_ID ?? ''}: the run's best kept network on the 48 validation trips (classic score), re-scored after the resume bug.`,
    generation: best.c.gen, population: 200, seed: Number(process.env.ARM_SEED ?? 0), traffic: 30,
    validation: { trips: 48, arrived: best.r.arrived, score: +best.r.f.toFixed(1) },
    brain: { layout: [27, 24, 2], weights: best.c.w },
  }));
  console.log(`best: ${best.c.label} -> ${process.env.OUT_BEST}`);
}
