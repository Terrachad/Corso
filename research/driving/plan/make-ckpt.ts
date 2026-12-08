// Plan measurement M6 (timing): a train-par checkpoint at generation 0 whose population is g288 plus fine mutants
// (inputs 17-26 at zero), so one generation can be timed the way the plan's run starts, with no random brains.
//   npx tsx research/driving/plan/make-ckpt.ts <out.json> [POP=128] [SEED=9101]
import { writeFileSync, readFileSync } from 'node:fs';
import { Rng } from '../../../src/sim/rng';
import { Brain } from '../../../src/sim/brain';

const out = process.argv[2];
const POP = Number(process.argv[3] ?? 128), SEED = Number(process.argv[4] ?? 9101);
const g = Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain)!;
const rng = new Rng(SEED);
const [ni, nh] = g.layout;
const mask = (b: Brain) => { for (let j = 0; j < nh; j++) for (let i = 17; i <= 26; i++) b.w[j * (ni + 1) + i] = 0; return b; };
const pop = [g.clone(), ...Array.from({ length: POP - 1 }, () => mask(g.clone().mutate(rng, 0.04, 0.2)))];
const stats = {
  name: 'Plan timing (one generation, nothing promoted)', note: '', finished: '', gens: 0, seconds: 0, baseline: null, champion: null,
  validationTrips: 48, tight: true, setup: {},
  series: { gen: [], best: [], bestArrived: [], topMean: [], topArrivedRate: [], topCrashRate: [] }, validation: { gen: [], champion: [] },
};
writeFileSync(out, JSON.stringify({
  seed: SEED, gen: 0, rng: rng.state, champion: null, championBrain: null, pop: pop.map((b) => Array.from(b.w)),
  stats, statsFile: 'research/driving/plan/out/timing-record.json', champs: [],
  level: 4, levelHist: [], levelGens: 0, kinds: pop.map(() => 'start'), hof: [], staleRounds: 0, phase: 'ga', es: null,
}));
console.log(`checkpoint: ${POP} networks (g288 + ${POP - 1} mutants, sigma 0.04 on 20%), seed ${SEED} -> ${out}`);
