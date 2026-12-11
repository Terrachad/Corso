// Parallel neuro-evolution: same algorithm and evaluation as tools/train.ts, with candidates
// evaluated across worker threads.
//   SEED_NEW_INPUTS=1 TRAFFIC=14 GEN0=60 npx tsx tools/train-par.ts [generations] [population] [seed]
//   OUT=path writes the champion elsewhere; SMOOTH=k penalises weaving (see FITNESS in agent.ts)
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname } from 'node:path';
import { Rng } from '../src/sim/rng';
import { Brain } from '../src/sim/brain';
import { FITNESS } from '../src/sim/agent';
import { Route } from '../src/sim/route';
import { city, streets, trip, validationSet, makeRunner, TRAFFIC, TRAMS_TRAIN, TIGHT, ALL_TRAFFIC, WARMUP, FULL, type Result, type WorldCfg } from './train-world';
import { driveOne, sum, describe, driveScore, type Drive } from './app-drive';

if (!isMainThread) {
  // ---------------- worker: evaluate brains on routes (the world and runner: tools/train-world.ts)
  const { score, scoreClassic } = makeRunner();
  parentPort!.on('message', (m: { id: number; weights: Float32Array[]; routes: number[][]; seeds: number[]; drive?: number[]; seed?: number; minutes?: number; cfg?: WorldCfg; classic?: boolean }) => {
    // the app drive test (tools/app-drive.ts): one seed of it
    if (m.drive) { parentPort!.postMessage({ id: m.id, results: [driveOne(m.drive, m.seed!, m.minutes!)] }); return; }
    const routes = m.routes.map((nodes) => new Route(streets, nodes, city.names));
    const tick = () => parentPort!.postMessage({ tick: m.id });
    // the graded score in the world the message names (the curriculum's level); the classic one on its first levels
    const results: Result[] = m.weights.map((w) => (m.classic ? scoreClassic(new Brain(w), routes, m.seeds, tick) : score(new Brain(w), routes, m.seeds, tick, m.cfg ?? FULL)));
    parentPort!.postMessage({ id: m.id, results });
  });
} else {
  // ---------------- main: the genetic algorithm
  const GENS = Number(process.argv[2] ?? 120);
  const POP = Number(process.argv[3] ?? 160);
  const SEED = Number(process.argv[4] ?? 7);
  const OUT = process.env.OUT ?? 'public/brains/milano.json';
  const TRIPS = Number(process.env.TRIPS ?? 6);
  const THREADS = Math.max(1, Math.min(cpus().length - 1, Number(process.env.THREADS ?? 11)));
  const rng = new Rng(SEED);
  const workers = Array.from({ length: THREADS }, () => new Worker(new URL(import.meta.url)));
  let jobId = 0;
  const pending = new Map<number, (r: Result[]) => void>();
  // ---- live state (STATUS=path): what the run is doing right now, rewritten every few seconds and after every
  //      generation, for `npm run train:status` / `train:watch` and the live line of train-full.mjs
  const STATUS = process.env.STATUS ?? '';
  const status: any = { state: 'starting', run: process.env.RUN_NAME ?? '', pid: process.pid, started: new Date().toISOString(), gens: GENS, population: POP, trips: TRIPS, done: 0, work: null, recent: [] };
  let statusAt = 0;
  const writeStatus = (force = false) => {
    if (!STATUS || (!force && Date.now() - statusAt < 2000)) return;
    statusAt = Date.now();
    status.updated = new Date().toISOString();
    try { writeFileSync(STATUS + '.tmp', JSON.stringify(status, null, 1)); renameSync(STATUS + '.tmp', STATUS); } catch { /* busy: next time */ }
  };
  // a heartbeat, so a reader can tell a long validation from a run that has stopped
  if (STATUS) setInterval(() => writeStatus(true), 20_000).unref();
  for (const w of workers) w.on('message', (m: { id: number; results: Result[]; tick?: number }) => {
    if (m.tick !== undefined) { if (status.work) { status.work.done++; writeStatus(); } return; }
    pending.get(m.id)!(m.results); pending.delete(m.id);
  });

  type EvalOpts = { cfg?: WorldCfg; classic?: boolean };
  const evaluateAll = async (brains: Brain[], routes: Route[], seeds: number[], what = '', opts: EvalOpts = {}) => {
    status.work = { what, done: 0, total: brains.length * routes.length };
    writeStatus(true);
    // fewer networks than threads (the bar, a validation round): each network's trips are split over the threads
    // and the parts merged (every trip is scored on its own, so the result is the same as on one thread)
    const parts = Math.max(1, Math.min(routes.length, Math.floor(THREADS / brains.length)));
    if (parts > 1) {
      const size = Math.ceil(routes.length / parts);
      let k = 0;
      const per = await Promise.all(brains.map((b) => Promise.all(Array.from({ length: parts }, (_, p) => {
        const r = routes.slice(p * size, (p + 1) * size), sd = seeds.slice(p * size, (p + 1) * size);
        if (!r.length) return Promise.resolve(null);
        const id = ++jobId, w = workers[k++ % workers.length];
        return new Promise<Result[]>((res) => {
          pending.set(id, res);
          w.postMessage({ id, weights: [b.w], routes: r.map((q) => q.nodes), seeds: sd, ...opts });
        }).then((x) => ({ r: x[0], n: r.length }));
      }))));
      status.work = null;
      return per.map((ps) => {
        const q = ps.filter((x): x is { r: Result; n: number } => !!x);
        const n = q.reduce((a, x) => a + x.n, 0);
        return q.reduce((a, x) => ({ f: a.f + (x.r.f * x.n) / n, arrived: a.arrived + x.r.arrived, crashed: a.crashed + x.r.crashed, time: a.time + x.r.time, red: a.red + x.r.red, risk: a.risk + x.r.risk, steer: a.steer + x.r.steer, metres: a.metres + x.r.metres }), { f: 0, arrived: 0, crashed: 0, time: 0, red: 0, risk: 0, steer: 0, metres: 0 } as Result);
      });
    }
    // the networks go out in small batches, each to the next thread that is free: in fixed blocks of ~18 a thread,
    // the whole generation waited for the block that drew the slowest trips (generations of 240 s and of 700 s)
    const BATCH = 4;
    const batches: Brain[][] = [];
    for (let i = 0; i < brains.length; i += BATCH) batches.push(brains.slice(i, i + BATCH));
    const results: Result[][] = new Array(batches.length);
    let nextBatch = 0;
    const jobs = workers.map((w) => (async () => {
      while (nextBatch < batches.length) {
        const k = nextBatch++, id = ++jobId;
        results[k] = await new Promise<Result[]>((res) => {
          pending.set(id, res);
          w.postMessage({ id, weights: batches[k].map((b) => b.w), routes: routes.map((r) => r.nodes), seeds, ...opts });
        });
      }
      return [] as Result[];
    })());
    await Promise.all(jobs);
    status.work = null;
    return results.flat();
  };

  // the 48 validation trips (with TIGHT half include a tight bend, so the champion must handle them)
  const { routes: validation, seeds: validationSeeds } = validationSet();

  // ---- checkpoints: CKPT=path keeps the whole run (population, generation, random state, champion, statistics)
  //      after every generation, so a stopped run (Ctrl+C, a reboot) continues where it was with the same command.
  //      PAUSE_FILE=path: while that file exists, training waits between generations (create it to pause, delete
  //      it to go on)
  const CKPT = process.env.CKPT ?? '';
  const PAUSE_FILE = process.env.PAUSE_FILE ?? '';
  let ck: any = CKPT && existsSync(CKPT) ? JSON.parse(readFileSync(CKPT, 'utf8')) : null;
  if (ck && (ck.seed !== SEED || ck.pop.length !== POP)) { console.log(`checkpoint ${CKPT} is for another run (seed ${ck.seed}, population ${ck.pop.length}): starting fresh`); ck = null; }
  const brainOf = (w: number[]) => new Brain(Float32Array.from(w));

  // FROM_SCRATCH=1: train a new network from random brains; the network in OUT stays the bar a new one must beat
  // before it replaces it (so the app never gets an untrained network in the meantime)
  const SCRATCH = process.env.FROM_SCRATCH === '1';
  // Test runs (tools/input-arms.mjs) set these; a normal run leaves them unset and behaves as before.
  //   START=path: the network the population starts from (default OUT, the app's)
  //   MASK_INPUTS=17-26 (or 17,18): those inputs keep zero weights in every network of the run, so it is the smaller
  //     network widened (the same behaviour, whatever the inputs read)
  //   CLASSIC=1: the classic score (a trip ends at the first failure) at every level and in validation
  //   PROMOTE=0: never replace OUT or write data-raw/champions; the run's best stays in its checkpoint
  //   STATS_FILE=path: the run's record (default data-raw/training/, which the Model card reads)
  const START = process.env.START ?? OUT;
  const MASK = (process.env.MASK_INPUTS ?? '').split(',').filter(Boolean).flatMap((p) => {
    const [a, b] = p.split('-').map(Number);
    return Array.from({ length: (b ?? a) - a + 1 }, (_, k) => a + k);
  });
  const masked = (b: Brain) => {
    if (!MASK.length) return b;
    const [ni, nh] = b.layout;
    for (let j = 0; j < nh; j++) for (const i of MASK) b.w[j * (ni + 1) + i] = 0;
    return b;
  };
  const CLASSIC = process.env.CLASSIC === '1';
  const PROMOTE = process.env.PROMOTE !== '0';
  let pop: Brain[] = [];
  if (ck) {
    pop = ck.pop.map(brainOf);
    rng.state = ck.rng;
    console.log(`resuming from checkpoint: generation ${ck.gen} of ${GENS} done`);
  } else if (SCRATCH) {
    // a new network: the whole population random (the current one is only the bar to beat, below)
    while (pop.length < POP) pop.push(Brain.random(rng, 0.7));
    console.log('new network: training from random brains');
  } else if (existsSync(START) && process.env.FRESH !== '1') {
    const b = Brain.fromJSON(JSON.parse(readFileSync(START, 'utf8')).brain);
    if (b) { pop.push(b); console.log('resuming from saved brain'); }
  }
  // WARM_INIT=1: the start network and fine mutants of it only (no random brains, which cost the first generations)
  const WARM = process.env.WARM_INIT === '1' && !ck && pop.length > 0;
  while (pop.length < POP) pop.push(WARM ? pop[0].clone().mutate(rng, 0.04, 0.2) : pop.length && pop[0] && rng.next() < 0.5 ? pop[0].clone().mutate(rng, 0.3, 0.3) : Brain.random(rng, 0.7));
  // hidden neurons added by widening start silent; give the population variety on them
  if (process.env.NEW_HIDDEN && !ck) {
    const [h0, h1] = process.env.NEW_HIDDEN.split('-').map(Number);
    const [ni, nh, no] = pop[0].layout;
    const o = nh * (ni + 1);
    for (let p = 1; p < pop.length; p++) for (let j = h0; j <= h1; j++) {
      for (let i = 0; i <= ni; i++) pop[p].w[j * (ni + 1) + i] = rng.gauss() * 0.8;
      for (let k = 0; k < no; k++) pop[p].w[o + k * (nh + 1) + j] = rng.gauss() * 0.5;
    }
  }
  // NEW_INPUT_SCALE: spread of the seeded weights on new inputs (they are live whenever a car is ahead: keep it small)
  const NEW_INPUT_SCALE = Number(process.env.NEW_INPUT_SCALE ?? 1.4);
  if (process.env.SEED_NEW_INPUTS === '1' && !ck) {
    const ni = pop[0].layout[0], nh = pop[0].layout[1];
    const fresh = (process.env.NEW_INPUTS ?? '12,13').split(',').map(Number);
    for (let p = 1; p < pop.length; p++) for (let j = 0; j < nh; j++) for (const i of fresh) pop[p].w[j * (ni + 1) + i] = rng.gauss() * NEW_INPUT_SCALE;
  }
  if (MASK.length && !ck) { pop.forEach(masked); console.log(`inputs ${MASK.join(',')} masked: they keep zero weights`); }

  let champion: { arrived: number; f: number } | null = null;
  // the reigning champion drives the same fresh trips as every candidate checked against it, paired trip by trip:
  // a single lucky evaluation never sets the bar
  let championBrain: Brain | null = null;
  // the bar to beat is always the network in OUT (the app's), also when a checkpoint is resumed: a run can only
  // ever replace it with something better
  const outBrain = existsSync(OUT) && process.env.FRESH !== '1' ? Brain.fromJSON(JSON.parse(readFileSync(OUT, 'utf8')).brain) : null;
  if (outBrain) {
    status.state = 'measuring the current network (the bar to beat)';
    console.log(`measuring the current network (${OUT}) on the ${validation.length} validation trips (a few minutes).`);
    const [v] = await evaluateAll([outBrain], validation, validationSeeds, 'validation trips');
    champion = { arrived: v.arrived, f: v.f };
    championBrain = outBrain.clone();
    console.log(`the bar to beat: the current network arrives on ${v.arrived}/${validation.length} validation trips, score ${v.f.toFixed(0)} (it stays until a new one does better)`);
  } else if (ck) {
    champion = ck.champion;
    championBrain = ck.championBrain ? brainOf(ck.championBrain) : null;
  }
  // BAR_ALSO=path: another network a candidate must also beat on the validation trips before it is checked (the
  // reference network, the first of the old line, g288, outscores the app's on the good-driver score)
  let alsoBar = -Infinity;
  const BAR_ALSO = process.env.BAR_ALSO ?? '';
  if (BAR_ALSO && existsSync(BAR_ALSO)) {
    const also = Brain.fromJSON(JSON.parse(readFileSync(BAR_ALSO, 'utf8')).brain);
    if (also) {
      const [v] = await evaluateAll([also], validation, validationSeeds, 'validation trips');
      alsoBar = v.f;
      console.log(`also to beat: ${BAR_ALSO} arrives on ${v.arrived}/${validation.length} validation trips, score ${v.f.toFixed(0)}`);
    }
  }

  // ---- the app drive test (tools/app-drive.ts): a candidate that beats the champion on the validation trips
  //      replaces the app's network only if it also drives as well in the app (distance, incidents, long waits,
  //      lane keeping). GATE=0 turns it off.
  const GATE = process.env.GATE !== '0';
  // 12 drives of 15 min from 12 landmarks, the champion and the candidate on the same drives, new drives every time
  // (seeds 1000 + 12 x the generation; GATE_SEEDS fixes them). One drive of 30 min from Castello swung by ±10 km per
  // 90 min on a single knot or crash spot; and a bar measured once on fixed drives kept a lucky score for good (the
  // network that started the test run had 1 long wait where 4-7 is usual, and no equal could pass it)
  const GATE_MIN = Number(process.env.GATE_MIN ?? 15);
  const gateSeeds = (gen: number) => process.env.GATE_SEEDS ? process.env.GATE_SEEDS.split(',').map(Number) : Array.from({ length: 12 }, (_, k) => 1000 + gen * 12 + k);
  // how much worse (drive score, km per 90 min) a candidate may drive than the champion on the same drives and still
  // pass: none. (With 2, a candidate 1.7 worse with two more long waits took over at generation 12 of the first full
  // run; champion after champion could have slid down that way)
  const GATE_MARGIN = Number(process.env.GATE_MARGIN ?? 0);
  /** the drive test of several networks on the same drives, all at once over the workers */
  const driveTests = async (brains: Brain[], seeds: number[], what: string): Promise<Drive[]> => {
    status.work = { what, done: 0, total: brains.length * seeds.length };
    writeStatus(true);
    let k = 0;
    const out = await Promise.all(brains.map((b) => Promise.all(seeds.map((seed) => {
      const id = ++jobId, w = workers[k++ % workers.length];
      return new Promise<Drive>((res) => {
        pending.set(id, (r) => { status.work.done++; writeStatus(); res(r[0] as unknown as Drive); });
        w.postMessage({ id, drive: Array.from(b.w), seed, minutes: GATE_MIN });
      });
    })).then(sum)));
    status.work = null;
    return out;
  };
  // at least as good as the champion on the same drives: a drive score (km less incidents and long waits, see
  // app-drive.ts) no lower, at most one more long wait, lanes kept as well
  // ... and weaves no more than it (steering work a km, 10% slack): the drive score can't see weaving
  const passes = (c: Drive, a: Drive) => driveScore(c) >= driveScore(a) - GATE_MARGIN && c.waits90 <= a.waits90 + 1 && c.lane <= a.lane + 0.02 && c.steer <= a.steer * 1.1;

  const t0 = Date.now() - (ck ? ck.stats.seconds * 1000 : 0);
  // per-run statistics for the Model card (tools/stats/training-history.ts gathers them):
  //   RUN_NAME / RUN_NOTE describe the run; the file is rewritten every generation, so a cut run keeps its stats
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const statsFile: string = ck ? ck.statsFile : (process.env.STATS_FILE ?? `data-raw/training/${stamp}-s${SEED}.json`);
  mkdirSync(dirname(statsFile), { recursive: true });
  const stats = ck ? ck.stats : {
    name: process.env.RUN_NAME ?? `Run ${stamp}`, note: process.env.RUN_NOTE ?? '', finished: '', gens: 0, seconds: 0,
    baseline: champion ? (champion as { arrived: number }).arrived : null as number | null, champion: null as number | null,
    validationTrips: validation.length, tight: TIGHT > 0,
    setup: { population: POP, trips: TRIPS, traffic: TRAFFIC, tight: TIGHT, smooth: FITNESS.smooth, risk: FITNESS.risk, stall: FITNESS.stall, crash: FITNESS.crash, trams: TRAMS_TRAIN, seed: SEED, threads: THREADS },
    series: { gen: [] as number[], best: [] as number[], bestArrived: [] as number[], topMean: [] as number[], topArrivedRate: [] as number[], topCrashRate: [] as number[] },
    validation: { gen: [] as number[], champion: [] as number[] },
  };
  // timing of this session's generations (pauses left out), for the pace and the time left
  const genSecs: number[] = [];
  const champs: { gen: number; arrived: number }[] = ck?.champs ?? [];
  const startGen = ck ? ck.gen + 1 : 1;
  Object.assign(status, {
    gens: GENS, population: POP, trips: TRIPS, validationTrips: validation.length, newNetwork: SCRATCH,
    bar: stats.baseline, champion: champion ? (champion as { arrived: number }).arrived : null, champions: champs,
    resumedAt: ck ? ck.gen : null, done: ck ? ck.gen : 0, statsFile,
  });
  const pct = (x: number) => `${(100 * x).toFixed(0)}%`;
  const hms = (sec: number) => { const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60); return h ? `${h} h ${m} min` : sec >= 60 ? `${m} min` : `${Math.round(sec)} s`; };
  const env = process.env;
  const meanOf = (a: number[]) => a.reduce((p, q) => p + q, 0) / Math.max(1, a.length);
  const sdOf = (a: number[]) => { const m = meanOf(a); return Math.sqrt(meanOf(a.map((x) => (x - m) ** 2))); };

  // ---- the curriculum (on for a new network; CURRICULUM=0/1 overrides). A network starts on empty streets and short
  //      trips and moves up a level when the better half of the population arrives on 70% of its trips with crashes on
  //      at most a quarter, three generations running. (The last run from random brains reached full-length trips by
  //      generation 74 while it still arrived on under a quarter of them until generation 300.) The first two levels use
  //      the classic score: with the graded one a network still learning to steer would rather creep than pay for each
  //      restart.
  const CURRICULUM = env.CURRICULUM ? env.CURRICULUM === '1' : SCRATCH;
  type Level = { name: string; cfg: WorldCfg; min: number; max: number; tight: number; graded: boolean; sigma: number };
  const LEVELS: Level[] = [
    { name: 'empty streets, short trips', cfg: { traffic: 0, trams: 0, warmup: 0 }, min: 150, max: 400, tight: 0, graded: false, sigma: 0.25 },
    { name: 'empty streets', cfg: { traffic: 0, trams: 0, warmup: 0 }, min: 300, max: 800, tight: 0.25, graded: false, sigma: 0.15 },
    { name: 'light traffic', cfg: { traffic: Math.round(TRAFFIC * 0.45), trams: 0, warmup: 10 }, min: 400, max: 1000, tight: TIGHT, graded: true, sigma: 0.1 },
    { name: 'traffic and trams', cfg: { traffic: Math.round(TRAFFIC * 0.75), trams: Math.ceil(TRAMS_TRAIN / 2), warmup: 20 }, min: 500, max: 1400, tight: TIGHT, graded: true, sigma: 0.07 },
    { name: 'the full world', cfg: FULL, min: 500, max: 1400, tight: TIGHT, graded: true, sigma: 0.05 },
  ];
  const LAST = LEVELS.length - 1;
  // generations whose mean decides a level-up (see the curriculum below)
  const LEVEL_UP = Number(process.env.LEVEL_UP ?? 5);
  // crashes a trip the better half may have to move up from each level: the original network (g288) crashes on 0.15
  // a trip in light traffic and 0.25 in traffic with trams (tools/audit/score-why.ts), so those levels allow more
  const LEVEL_CRASH = [0.25, 0.25, 0.3, 0.4];
  // and at most this many generations at a level: the run moves on rather than stand still
  const LEVEL_MAX = Number(process.env.LEVEL_MAX ?? 250);
  let level: number = ck?.level ?? (CURRICULUM ? 0 : LAST);
  // the last generations at this level (the better half's arrivals and crashes a trip, steering work a km): see LEVEL_UP
  let levelHist: { a: number; c: number; s: number }[] = ck?.levelHist ?? [];
  let levelGens: number = ck?.levelGens ?? 0;
  const SIGMA_MIN = Number(env.SIGMA_MIN ?? 0.03);

  // ---- offspring: most are fine-tuners (small changes), some explorers (3x larger, at least 0.15), a few big jumps
  //      (0.5 on 30% of the weights), so the run can still leave a driving style once the small steps stop helping. Each
  //      generation logs which kind made the ten best.
  const EXPLORE = Number(env.EXPLORE ?? 0.25), JUMP = Number(env.JUMP ?? 0.05);
  let kinds: string[] = ck?.kinds ?? pop.map(() => (SCRATCH ? 'random' : 'start'));

  // ---- the run's own hall of fame: its best networks by the validation trips, carried into every generation (they
  //      can't be lost to one unlucky batch of trips). Not the app's network: in a run from random brains that would
  //      turn it back into a fine-tune of the old one.
  type Fame = { w: number[]; f: number; arrived: number; gen: number; tested?: boolean };
  let hof: Fame[] = ck?.hof ?? [];
  const HOF = Number(env.HOF ?? 3);
  // a resumed run measures its best networks again: the world may have changed since they were scored (lights, lanes,
  // traffic rules), and a candidate would race against a score from another world (RESCORE_FAME=0: keep the old)
  if (ck && hof.length && env.RESCORE_FAME !== '0') {
    status.state = "measuring the run's best networks again";
    console.log(`measuring the run's ${hof.length} best networks again on the ${validation.length} validation trips (the world may have changed).`);
    const vs = await evaluateAll(hof.map((h) => brainOf(h.w)), validation, validationSeeds, 'validation trips', CLASSIC ? { classic: true } : {});
    hof.forEach((h, k) => { console.log(`  generation ${h.gen}: ${h.arrived}/${validation.length} score ${h.f.toFixed(0)} -> ${vs[k].arrived}/${validation.length} score ${vs[k].f.toFixed(0)}`); h.f = vs[k].f; h.arrived = vs[k].arrived; });
    hof.sort((p, q) => q.f - p.f);
  }
  let staleRounds: number = ck?.staleRounds ?? 0;

  // ---- phases: 'ga' (selection, above) until the full world's validation stops improving for ES_AFTER rounds, then
  //      'es': an evolution strategy fine-tunes the best network. One trip's score swings about ten times more than
  //      similar networks differ (data-raw/noise, 2026-11-29), so picking the best of a few small variations is mostly
  //      picking the luckiest; the strategy instead tries many paired variations (+e and -e on the same trips) and
  //      moves the network a small step in the direction that helps on average. PHASE=es starts there.
  let phase: 'ga' | 'es' = ck?.phase ?? (env.PHASE === 'es' ? 'es' : 'ga');
  let es: { theta: number[]; m: number[]; v: number[]; t: number } | null = ck?.es ?? null;
  const ES_AFTER = Number(env.ES_AFTER ?? 12), ES_SIGMA = Number(env.ES_SIGMA ?? 0.02), ES_LR = Number(env.ES_LR ?? 0.01), ES_TRIPS = Number(env.ES_TRIPS ?? 2);
  const startEs = (w: ArrayLike<number>) => { es = { theta: Array.from(w), m: new Array(w.length).fill(0), v: new Array(w.length).fill(0), t: 0 }; };
  if (phase === 'es' && !es) startEs(hof[0]?.w ?? (championBrain ?? pop[0]).w);

  // ---- per-trip scores of a few networks on the same trips (one job per network and trip), for paired comparisons
  const perTrip = async (brains: Brain[], routes: Route[], seeds: number[], what: string): Promise<number[][]> => {
    status.work = { what, done: 0, total: brains.length * routes.length };
    writeStatus(true);
    const jobs: { b: number; k: number }[] = [];
    for (let k = 0; k < routes.length; k++) for (let b = 0; b < brains.length; b++) jobs.push({ b, k });
    const out = brains.map(() => new Array<number>(routes.length).fill(0));
    let next = 0;
    await Promise.all(workers.map((w) => (async () => {
      while (next < jobs.length) {
        const j = jobs[next++], id = ++jobId;
        const r = await new Promise<Result[]>((res) => { pending.set(id, res); w.postMessage({ id, weights: [brains[j.b].w], routes: [routes[j.k].nodes], seeds: [seeds[j.k]], cfg: FULL }); });
        out[j.b][j.k] = r[0].f;
      }
    })()));
    status.work = null;
    return out;
  };

  // ---- promotion to the app: a hall-of-fame network that beats the app's on the validation trips must also beat it on
  //      CONFIRM fresh trips it was never picked on (paired, the mean difference over two standard errors: on 48 trips
  //      the best of six beat the bar by chance at generations 4, 8 and 12 of the first full run), then drive at least as
  //      well in the app (the drive test, on the same drives as the app's network).
  const CONFIRM = Number(env.CONFIRM ?? 96);
  // a validation round every VAL_EVERY generations, of the VAL_TOP best (six every four cost about 5 min in traffic,
  // nearly as much as the generations between)
  const VAL_EVERY = Number(env.VAL_EVERY ?? 6), VAL_TOP = Number(env.VAL_TOP ?? 3);
  const promote = async (cand: Fame, gen: number) => {
    const cb = brainOf(cand.w);
    if (championBrain) {
      status.state = 'confirming a candidate on fresh trips';
      const cr = new Rng(SEED * 7919 + gen);
      const routes = Array.from({ length: CONFIRM }, (_, k) => trip(cr, 500, 1400, TIGHT > 0 && k % 2 === 0));
      const seeds = routes.map(() => 1 + cr.int(1e9));
      const [mine, theirs] = await perTrip([cb, championBrain], routes, seeds, `checking the candidate on ${CONFIRM} fresh trips`);
      const d = mine.map((x, k) => x - theirs[k]);
      const m = meanOf(d), se = sdOf(d) / Math.sqrt(d.length);
      console.log(`  candidate from generation ${cand.gen} (validation ${cand.arrived}/${validation.length}, score ${cand.f.toFixed(0)} vs the app's ${champion!.f.toFixed(0)}) on ${CONFIRM} fresh trips: ${m >= 0 ? '+' : ''}${m.toFixed(0)} ± ${se.toFixed(0)} a trip against the app's network`);
      if (m < 2 * se) { console.log('  -> not clearly better on fresh trips: the app keeps its network'); return false; }
      if (GATE) {
        status.state = 'app drive test';
        const [ad, cd] = await driveTests([championBrain, cb], gateSeeds(gen), 'app drive test: the app network and the candidate');
        console.log(`  candidate in the app:                       ${describe(cd)}`);
        console.log(`  the app's network on the same drives:       ${describe(ad)}`);
        if (!passes(cd, ad)) { console.log('  -> drives worse in the app: the app keeps its network'); return false; }
        console.log('  -> drives at least as well in the app: it takes over');
      }
    }
    champion = { arrived: cand.arrived, f: cand.f };
    championBrain = cb.clone();
    mkdirSync('public/brains', { recursive: true });
    mkdirSync('data-raw/champions', { recursive: true });
    writeFileSync(OUT, JSON.stringify({
      note: `Evolved offline on the Milan street graph (tools/train-par.ts) with live traffic lights and stop signs${TRAFFIC ? ` and ${TRAFFIC} traffic cars on ${ALL_TRAFFIC ? `every trip${WARMUP ? `, driving ${WARMUP} s before it starts` : ''}` : 'half the trips'}` : ''}; ${SCRATCH ? 'a network trained from random brains' : 'fine-tuned'}, ${phase === 'es' ? 'by an evolution strategy' : 'by selection'}. Validation = ${validation.length} unseen trips, 500–1400 m, graded score.`,
      generation: gen, population: POP, seed: SEED, traffic: TRAFFIC,
      validation: { trips: validation.length, arrived: cand.arrived, score: +cand.f.toFixed(1) },
      brain: cb.toJSON(),
    }));
    writeFileSync(`data-raw/champions/g${gen}-${cand.arrived}of${validation.length}.json`, readFileSync(OUT));
    champs.push({ gen, arrived: cand.arrived });
    console.log(`  new champion at generation ${gen}: ${cand.arrived}/${validation.length} validation trips, score ${cand.f.toFixed(0)} -> ${OUT}`);
    return true;
  };

  /** a validation round: the networks on the 48 validation trips (graded, full world), the hall of fame updated, and its
   *  best checked for promotion. Returns the line to log. */
  const validate = async (cands: Brain[], gen: number) => {
    status.state = 'validating';
    const vres = await evaluateAll(cands, validation, validationSeeds, 'validation trips', CLASSIC ? { classic: true } : {});
    const before = hof[0]?.f ?? -Infinity;
    vres.forEach((v, i) => {
      if (hof.some((h) => Math.abs(h.f - v.f) < 1e-6)) return; // the same network again (it was carried over)
      // (the weights exactly as scored: rounded to 1e-6, the network kept drove its trips differently from the one the
      // score belongs to, and a resumed run measured its best again 50 points lower)
      hof.push({ w: Array.from(cands[i].w), f: v.f, arrived: v.arrived, gen });
    });
    hof.sort((a, b) => b.f - a.f);
    hof = hof.slice(0, HOF);
    staleRounds = hof[0].f > before + 1e-6 ? 0 : staleRounds + 1;
    const best = vres.reduce((p, q) => (q.f > p.f ? q : p));
    let note = `  | validation best ${best.arrived}/${validation.length} score ${best.f.toFixed(0)}, run's best ${hof[0].arrived}/${validation.length} ${hof[0].f.toFixed(0)} (gen ${hof[0].gen}), app ${champion ? champion.f.toFixed(0) : '-'}`;
    const top = hof[0];
    if (alsoBar > -Infinity) note += `, also to beat ${alsoBar.toFixed(0)}`;
    if (PROMOTE && !top.tested && (!champion || top.f > champion.f) && top.f > alsoBar) {
      top.tested = true;
      console.log(`gen ${String(gen).padStart(3)}  the run's best beats the app's network${alsoBar > -Infinity ? ' and the reference' : ''} on the validation trips: checking it`);
      if (await promote(top, gen)) note += '  -> promoted';
    }
    stats.validation.gen.push(gen); stats.validation.champion.push(hof[0].arrived); stats.champion = champion?.arrived ?? null;
    return note;
  };

  for (let gen = startGen; gen <= GENS; gen++) {
    const genStart = Date.now();
    status.state = 'training'; status.gen = gen;
    let line = '';
    let topArrivedRate = 0, topCrashRate = 0, topMean = 0, bestF = 0, bestArrived = 0, sigmaShown = 0, tripLen = 0;
    if (phase === 'ga') {
      const L = LEVELS[level];
      tripLen = L.max;
      const routes = Array.from({ length: TRIPS }, (_, k) => trip(rng, L.min, L.max, k < TRIPS * L.tight));
      const seeds = routes.map(() => (L.cfg.traffic > 0 ? 1 + rng.int(1e9) : 0));
      const opts = { cfg: L.cfg, classic: !L.graded || CLASSIC };
      // successive halving: everyone drives the first half of the trips, only the better half drives the rest
      const half = Math.ceil(TRIPS / 2);
      status.tripLength = Math.round(L.max);
      const res1 = await evaluateAll(pop, routes.slice(0, half), seeds.slice(0, half), `all ${POP} networks, trips 1-${half}`, opts);
      const order = pop.map((_, i) => i).sort((a, b) => res1[b].f - res1[a].f);
      const topIdx = order.slice(0, Math.ceil(POP / 2)), lowIdx = order.slice(Math.ceil(POP / 2));
      const res2 = TRIPS > half ? await evaluateAll(topIdx.map((i) => pop[i]), routes.slice(half), seeds.slice(half), `the better ${topIdx.length}, trips ${half + 1}-${TRIPS}`, opts) : [];
      const top = topIdx.map((i, k) => {
        const a = res1[i], b2 = res2[k];
        if (!b2) return { b: pop[i], kind: kinds[i], ...a };
        return { b: pop[i], kind: kinds[i], f: (a.f * half + b2.f * (TRIPS - half)) / TRIPS, arrived: a.arrived + b2.arrived, crashed: a.crashed + b2.crashed, time: a.time + b2.time, red: a.red + b2.red, risk: a.risk + b2.risk, steer: a.steer + b2.steer, metres: a.metres + b2.metres };
      }).sort((p, q) => q.f - p.f);
      const low = lowIdx.map((i) => ({ b: pop[i], kind: kinds[i], ...res1[i] })).sort((p, q) => q.f - p.f);
      const scored = [...top, ...low];
      const best = scored[0];
      const n = top.length;
      topArrivedRate = top.reduce((p, q) => p + q.arrived, 0) / (n * TRIPS);
      topCrashRate = top.reduce((p, q) => p + q.crashed, 0) / (n * TRIPS);
      topMean = top.reduce((p, q) => p + q.f, 0) / n;
      bestF = best.f; bestArrived = best.arrived;
      // which kind of offspring made the ten best
      const made: Record<string, number> = {};
      for (const s0 of scored.slice(0, 10)) made[s0.kind] = (made[s0.kind] ?? 0) + 1;
      // the next generation
      const sigmaF = Math.max(SIGMA_MIN, L.sigma), sigmaE = Math.max(0.15, 3 * sigmaF);
      sigmaShown = sigmaF;
      const nextPop: Brain[] = [], nextKinds: string[] = [];
      for (const s0 of scored.slice(0, Math.max(4, POP / 20))) { nextPop.push(s0.b.clone()); nextKinds.push('elite'); }
      for (const h of hof) { nextPop.push(brainOf(h.w)); nextKinds.push('fame'); }
      const pick = () => {
        let w = scored[rng.int(POP / 2)];
        for (let k = 0; k < 3; k++) { const c = scored[rng.int(POP / 2)]; if (c.f > w.f) w = c; }
        return w.b;
      };
      const crossRate = level <= 2 ? 0.4 : 0.1;
      while (nextPop.length < POP) {
        const child = rng.next() < crossRate ? Brain.cross(pick(), pick(), rng) : pick().clone();
        const r = rng.next();
        if (r < JUMP) { child.mutate(rng, 0.5, 0.3); nextKinds.push('jump'); }
        else if (r < JUMP + EXPLORE) { child.mutate(rng, sigmaE, 0.2); nextKinds.push('explore'); }
        else { child.mutate(rng, sigmaF, 0.2); nextKinds.push('fine'); }
        nextPop.push(masked(child));
      }
      line = `gen ${String(gen).padStart(3)}  L${level}  best ${best.f.toFixed(0).padStart(5)}  arrived ${best.arrived}/${TRIPS}  crashed ${best.crashed}  red ${best.red}  close ${best.risk.toFixed(0)}s  σ ${sigmaF.toFixed(3)}/${sigmaE.toFixed(2)}  top 10: ${Object.entries(made).map(([k, v]) => `${k} ${v}`).join(', ')}  ${((Date.now() - t0) / 1000).toFixed(0)}s`;
      // the curriculum: up a level once the better half, over the last five generations, arrives on 70% of trips with
      // at most a crash in four trips and steers calmly (steering work under 140 a km: the old networks run ~110, the
      // first new one weaved at 260 from its first levels on). Three generations in a row let luck through: the first
      // new run went up with the better half crashing on 40-50% of trips
      const topSteer = top.reduce((p, q) => p + q.steer, 0) / Math.max(0.001, top.reduce((p, q) => p + q.metres, 0) / 1000);
      line += `  steer ${topSteer.toFixed(0)}/km`;
      if (level < LAST) {
        levelGens++;
        levelHist.push({ a: topArrivedRate, c: topCrashRate, s: topSteer });
        if (levelHist.length > LEVEL_UP) levelHist.shift();
        const m = (k: 'a' | 'c' | 's') => levelHist.reduce((p, q) => p + q[k], 0) / levelHist.length;
        const ready = levelHist.length >= LEVEL_UP && m('a') >= 0.7 && m('c') <= LEVEL_CRASH[level] && m('s') <= 140;
        if (ready || levelGens >= LEVEL_MAX) {
          level++;
          line += `\n  -> level ${level}: ${LEVELS[level].name} (${ready ? '' : `after ${LEVEL_MAX} generations at the last level: `}the better half over ${levelHist.length} generations: arrived on ${pct(m('a'))} of trips, crashes ${m('c').toFixed(2)} a trip, steering ${m('s').toFixed(0)} a km)`;
          levelHist = []; levelGens = 0;
        }
      }
      // validation from the first level with traffic on (the earlier ones are not comparable with the full world)
      if (level >= 2 && (gen % VAL_EVERY === 0 || gen === GENS)) line += await validate(scored.slice(0, VAL_TOP).map((s0) => s0.b), gen);
      pop = nextPop; kinds = nextKinds;
      // the plateau: switch to the evolution strategy
      if (level === LAST && staleRounds >= ES_AFTER && hof.length) {
        startEs(hof[0].w);
        phase = 'es';
        line += `\n  -> the run's best has not improved for ${ES_AFTER} validation rounds: fine-tuning it with the evolution strategy from here`;
      }
    } else {
      // ---- one step of the evolution strategy: P pairs (+e, -e) on the same ES_TRIPS fresh trips in the full world;
      //      each pair's difference, ranked, weights its e; the centre moves by Adam along the average
      const E = es!;
      const W = E.theta.length, P = Math.max(2, Math.floor(POP / 2));
      const theta = Float32Array.from(E.theta);
      const eps: Float32Array[] = [], nets: Brain[] = [];
      for (let p = 0; p < P; p++) {
        const e = new Float32Array(W);
        for (let i = 0; i < W; i++) e[i] = rng.gauss();
        eps.push(e);
        const plus = new Brain(theta), minus = new Brain(theta);
        for (let i = 0; i < W; i++) { plus.w[i] += ES_SIGMA * e[i]; minus.w[i] -= ES_SIGMA * e[i]; }
        nets.push(plus, minus);
      }
      const routes = Array.from({ length: ES_TRIPS }, (_, k) => trip(rng, 500, 1400, k % 2 === 0 && TIGHT > 0));
      const seeds = routes.map(() => 1 + rng.int(1e9));
      tripLen = 1400;
      const res = await evaluateAll(nets, routes, seeds, `${P} pairs of variations, ${ES_TRIPS} trips`, { cfg: FULL });
      const d = Array.from({ length: P }, (_, p) => res[2 * p].f - res[2 * p + 1].f);
      const order = d.map((x, p) => [x, p]).sort((a, b) => a[0] - b[0]);
      const wgt = new Array(P).fill(0);
      order.forEach(([, p], r) => { wgt[p] = r / (P - 1) - 0.5; });
      const g = new Float64Array(W);
      for (let p = 0; p < P; p++) { const wp = wgt[p] / (P * ES_SIGMA); if (wp) for (let i = 0; i < W; i++) g[i] += wp * eps[p][i]; }
      E.t++;
      const b1 = 0.9, b2 = 0.999;
      let step = 0;
      for (let i = 0; i < W; i++) {
        E.m[i] = b1 * E.m[i] + (1 - b1) * g[i];
        E.v[i] = b2 * E.v[i] + (1 - b2) * g[i] * g[i];
        const u = (ES_LR * (E.m[i] / (1 - b1 ** E.t))) / (Math.sqrt(E.v[i] / (1 - b2 ** E.t)) + 1e-8);
        E.theta[i] += u; step += u * u;
      }
      const all = res.map((r) => r.f);
      topMean = meanOf(all); bestF = Math.max(...all); sigmaShown = ES_SIGMA;
      topArrivedRate = res.reduce((p, q) => p + q.arrived, 0) / (res.length * ES_TRIPS);
      topCrashRate = res.reduce((p, q) => p + q.crashed, 0) / (res.length * ES_TRIPS);
      line = `es  ${String(gen).padStart(3)}  centre ≈ ${topMean.toFixed(0)} (the variations' mean)  arrived ${pct(topArrivedRate)}  pair differences ±${sdOf(d).toFixed(0)}  step ${Math.sqrt(step).toFixed(3)}  ${((Date.now() - t0) / 1000).toFixed(0)}s`;
      if (gen % VAL_EVERY === 0 || gen === GENS) line += await validate([new Brain(Float32Array.from(E.theta))], gen);
    }

    stats.series.gen.push(gen); stats.series.best.push(+bestF.toFixed(1)); stats.series.bestArrived.push(bestArrived);
    stats.series.topMean.push(+topMean.toFixed(1));
    stats.series.topArrivedRate.push(+topArrivedRate.toFixed(4));
    stats.series.topCrashRate.push(+topCrashRate.toFixed(4));
    stats.gens = gen; stats.seconds = Math.round((Date.now() - t0) / 1000); stats.finished = new Date().toISOString();
    writeFileSync(statsFile, JSON.stringify(stats));
    console.log(line);
    // ---- live state and, every 10 generations, a summary in the log
    genSecs.push((Date.now() - genStart) / 1000);
    const lastN = genSecs.slice(-12), perGen = lastN.reduce((p, q) => p + q, 0) / lastN.length;
    const ser = stats.series, k = ser.gen.length;
    const mean = (a: number[], from: number, to: number) => { const xs = a.slice(Math.max(0, from), Math.max(0, to)); return xs.length ? xs.reduce((p, q) => p + q, 0) / xs.length : null; };
    Object.assign(status, {
      gen, done: gen, secondsPerGen: +perGen.toFixed(1), secondsLeft: Math.round(perGen * (GENS - gen)),
      eta: new Date(Date.now() + perGen * (GENS - gen) * 1000).toISOString(), elapsedSeconds: stats.seconds,
      sigma: +sigmaShown.toFixed(4), tripLength: Math.round(tripLen), phase, level, levelName: phase === 'es' ? 'fine-tuning (evolution strategy)' : LEVELS[level].name,
      last: { best: +bestF.toFixed(1), arrived: bestArrived, topArrivedRate: ser.topArrivedRate[k - 1], topCrashRate: ser.topCrashRate[k - 1], topMean: ser.topMean[k - 1] },
      trend: {
        arrivedRate10: mean(ser.topArrivedRate, k - 10, k), arrivedRatePrev10: mean(ser.topArrivedRate, k - 20, k - 10),
        crashRate10: mean(ser.topCrashRate, k - 10, k), crashRatePrev10: mean(ser.topCrashRate, k - 20, k - 10),
      },
      champion: champion ? (champion as { arrived: number }).arrived : null, champions: champs,
      runBest: hof[0] ? { arrived: hof[0].arrived, score: +hof[0].f.toFixed(0), gen: hof[0].gen } : null,
      lastValidation: stats.validation.gen.length ? { gen: stats.validation.gen.at(-1), champion: stats.validation.champion.at(-1) } : null,
    });
    status.recent = [...status.recent, ...line.split('\n').map((x) => x.trim())].slice(-12);
    if (gen % 10 === 0 || gen === GENS || gen === startGen) {
      const t = status.trend;
      const where = phase === 'es' ? 'fine-tuning with the evolution strategy' : `level ${level}: ${LEVELS[level].name}`;
      const holder = champs.length ? `app network from generation ${champs.at(-1)!.gen}` : 'the app keeps its network';
      console.log(`-- generation ${gen}/${GENS} (${pct(gen / GENS)})  ${perGen.toFixed(0)} s a generation, about ${hms(perGen * (GENS - gen))} left  |  ${where}  |  ` +
        `${phase === 'es' ? 'variations' : 'top half'} arrive on ${pct(t.arrivedRate10)} of trips${t.arrivedRatePrev10 === null ? '' : ` (10 generations ago ${pct(t.arrivedRatePrev10)})`}, crash ${pct(t.crashRate10)}  |  ` +
        `run's best ${hof[0] ? `${hof[0].arrived}/${validation.length} score ${hof[0].f.toFixed(0)}` : '-'}  |  ${holder}`);
    }
    writeStatus(true);
    if (CKPT) {
      // written whole, then moved into place: a stop in the middle of writing never leaves a broken checkpoint
      writeFileSync(CKPT + '.tmp', JSON.stringify({
        seed: SEED, gen, rng: rng.state, champion, championBrain: championBrain ? Array.from(championBrain.w) : null,
        pop: pop.map((b) => Array.from(b.w)), stats, statsFile, champs,
        level, levelHist, levelGens, kinds, hof, staleRounds, phase, es,
      }));
      renameSync(CKPT + '.tmp', CKPT);
    }
    if (PAUSE_FILE && existsSync(PAUSE_FILE)) {
      console.log(`paused after generation ${gen} (delete ${PAUSE_FILE} to go on)`);
      status.state = 'paused'; status.pausedAt = new Date().toISOString(); writeStatus(true);
      while (existsSync(PAUSE_FILE)) await new Promise((r) => setTimeout(r, 3000));
      delete status.pausedAt;
      console.log('resumed');
    }
  }
  status.state = 'finished'; status.work = null; writeStatus(true);
  await Promise.all(workers.map((w) => w.terminate()));
}
