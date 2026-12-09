// The racing GA (research/driving/PLAN.md 4.1-4.3): neuro-evolution as the original build, with selection that can
// tell a good network from a lucky one.
//   - every generation: 12 fresh trips from the whole map (common to all networks, each with its own traffic world);
//     children race over them in stages (4, then the best 30 four more, then the best 8 the last four);
//   - the elites drive all 12 every generation and keep pooled sums over their last POOL trips; a child replaces an
//     elite only after a probation of 24 more trips paired with it, ahead by more than 1 SE (from session 2);
//   - the yardstick (REF, g288) drives all 12 every generation; the crash guard drops an elite that crashes
//     significantly more than it on the same trips;
//   - the score: cost per km against the good driver (tools/train-world.ts costkm terms), with penalties above the
//     weaving and stop-go limits tau, which follow the elites down every 20 generations to their floors;
//   - every 10 generations a rotating validation (96 trips never used before) for the top elites, the hall of fame
//     and the yardstick; the hall of fame keeps pooled validation sums. Nothing is ever promoted to the app.
//
//   <env> npx tsx tools/race.ts            DIR=research/driving/session1 (checkpoint, log, status, candidates)
// Env: START, REF, THREADS, POP, ELITES, POOL, MASK_INPUTS, TRAFFIC, TRAMS_TRAIN, WARMUP, TIGHT, RAND_WORLD, WHOLE_MAP,
//      G_CRASH, G_STALL, G_RED, LAG, SMOOTH, PEDAL, KS, KT, TAU_S, TAU_T, TAU_S_MIN, TAU_T_MIN, PAUSE_FILE, SEED,
//      RISK (cost a second of close calls), PEDAL_V (stop-go counted above this speed), PROB_TRIPS, VAL_BASE,
//      INIT_FROM (a new run from an earlier checkpoint's networks, weights only).
// Stage B (PLAN.md 4.1, 3.1-3.2; all off by default): INPUTS=45 HONEST=1 (the honest sensors, train-world.ts),
//      LEAD_FADE=start,gens (inputs 14-15 fade out over those generations, for every network but the yardsticks),
//      SMOOTH_GENES=1 (output-smoothing genes, starting at 0), TRIP_MIX=tramturn (every other trip turns across tram
//      tracks or crosses them unlit), REF2 (a second yardstick: the stage's base).
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, copyFileSync, appendFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { Rng } from '../src/sim/rng';
import { Brain, LAYOUT, SMOOTH_GENES } from '../src/sim/brain';
import { SENSORS } from '../src/sim/agent';
import { Route } from '../src/sim/route';
import { city, streets, trip, tramTrip, makeRunner, worldFor, FULL } from './train-world';
import { WEIGHTS } from './score-weights';

// risk: seconds of close calls (Agent.risk: under 0.7 s of headway, or closing with under 1.5 s to impact)
type Sums = { n: number; km: number; lag: number; crashes: number; stalls: number; red: number; steer: number; pedal: number; sRev: number; pRev: number; arrived: number; risk: number;
  /** (the road rules) metres over the limit, right-of-way breaks */
  speeding: number; row: number };
const zero = (): Sums => ({ n: 0, km: 0, lag: 0, crashes: 0, stalls: 0, red: 0, steer: 0, pedal: 0, sRev: 0, pRev: 0, arrived: 0, risk: 0, speeding: 0, row: 0 });
const add = (a: Sums, b: Sums) => { for (const k of Object.keys(a) as (keyof Sums)[]) a[k] += b[k] ?? 0; return a; };
const total = (list: Sums[]) => list.reduce((a, b) => add(a, b), zero());

if (!isMainThread) {
  // ---------------- worker: each network over the given trips, raw sums per trip
  const { drive } = makeRunner();
  parentPort!.on('message', (m: { id: number; weights: Float32Array[]; routes: number[][]; seeds: number[]; lead?: number[] }) => {
    const routes = m.routes.map((nodes) => new Route(streets, nodes, city.names));
    const out = m.weights.map((w, wi) => routes.map((r, k) => {
      const s = zero();
      SENSORS.leadScale = m.lead?.[wi] ?? 1;
      const d = drive(new Brain(w), r, m.seeds[k], worldFor(m.seeds[k], FULL));
      s.n++; s.km += d.km; s.lag += d.lag; s.crashes += d.crashes; s.stalls += d.stalls; s.red += d.red;
      s.steer += d.steer; s.pedal += d.pedal; s.sRev += d.steerRev; s.pRev += d.pedalRev; s.arrived += d.arrived ? 1 : 0; s.risk += d.risk;
      s.speeding += d.speeding ?? 0; s.row += d.row ?? 0;
      return s;
    }));
    parentPort!.postMessage({ id: m.id, out });
  });
} else {
  const env = process.env;
  const DIR = env.DIR ?? 'research/driving/session1';
  mkdirSync(DIR, { recursive: true });
  const POP = Number(env.POP ?? 128), NE = Number(env.ELITES ?? 8), POOL = Number(env.POOL ?? 96), TRIPS = 12;
  const THREADS = Math.max(1, Math.min(cpus().length - 1, Number(env.THREADS ?? 11)));
  const KS = Number(env.KS ?? 6), KT = Number(env.KT ?? 12);
  const TAU_MIN = [Number(env.TAU_S_MIN ?? 50), Number(env.TAU_T_MIN ?? 20)];
  const MASK = (env.MASK_INPUTS ?? '17-26').split(',').filter(Boolean).flatMap((p) => { const [a, b] = p.split('-').map(Number); return Array.from({ length: (b ?? a) - a + 1 }, (_, k) => a + k); });
  const PAUSE = env.PAUSE_FILE ?? '.night-pause';
  // how often (generations): the crash guard, the limits' ratchet, the rotating validation
  const EVERY = [Number(env.GUARD_EVERY ?? 10), Number(env.TAU_EVERY ?? 20), Number(env.VAL_EVERY ?? 10)];
  const CKPT = `${DIR}/ckpt.json`, LOG = `${DIR}/train-log.txt`, STATUS = `${DIR}/status.json`;
  const log = (s: string) => { console.log(s); appendFileSync(LOG, s + '\n'); };
  const load = (f: string) => { const j = JSON.parse(readFileSync(f, 'utf8')); return Brain.fromJSON(j.brain ?? j)!; };
  /** a network from bare weights of any earlier size (27 inputs, with or without smoothing genes), widened to this run's */
  const fromWeights = (w: ArrayLike<number>) => {
    const a = Array.from(w), g = (a.length - 50) % 24 === 0 ? 0 : SMOOTH_GENES, ni = (a.length - g - 50) / 24 - 1;
    return Brain.fromJSON({ layout: [ni, 24, 2], weights: a })!;
  };
  /** SMOOTH_GENES=1: every network carries the two output-smoothing genes (new ones at 0: the parent exactly) */
  const GENES = env.SMOOTH_GENES === '1';
  const genes = (b: Brain) => (GENES && !b.smoothing ? new Brain(Float32Array.from([...b.w, ...new Array(SMOOTH_GENES).fill(0)])) : b);
  /** LEAD_FADE=start,gens: inputs 14-15 scaled by 1 - f, f from 0 to 1 over those generations (then 0: masked) */
  const FADE = env.LEAD_FADE ? env.LEAD_FADE.split(',').map(Number) : null;
  const leadNow = (g: number) => (FADE ? 1 - Math.max(0, Math.min(1, (g - FADE[0]) / Math.max(1, FADE[1]))) : 1);
  const TRIP_MIX = env.TRIP_MIX ?? '';
  const masked = (b: Brain) => { const [ni, nh] = b.layout; for (let j = 0; j < nh; j++) for (const i of MASK) b.w[j * (ni + 1) + i] = 0; return b; };

  // ---- workers and a shared queue of jobs (a few networks on a few trips each)
  const workers = Array.from({ length: THREADS }, () => new Worker(new URL(import.meta.url)));
  let jobId = 0;
  const pending = new Map<number, (s: Sums[][]) => void>();
  const queue: { id: number; msg: any }[] = [];
  const idle = [...workers];
  const pump = () => { while (idle.length && queue.length) { const w = idle.pop()!, j = queue.shift()!; (w as any).job = j.id; w.postMessage(j.msg); } };
  for (const w of workers) w.on('message', (m: { id: number; out: Sums[][] }) => { pending.get(m.id)!(m.out); pending.delete(m.id); idle.push(w); pump(); });
  /** every network over the trips with the given indices, per trip (in idx order); one job per network and slice of up to 4 trips */
  // live progress for the watcher: trip-drives done of those queued, per named step
  const work: Record<string, { done: number; total: number }> = {};
  const evaluatePer = async (brains: Brain[], routes: Route[], seeds: number[], idx: number[], what = 'trips') => {
    const slices: number[][] = [];
    for (let i = 0; i < idx.length; i += 4) slices.push(idx.slice(i, i + 4));
    const wk = (work[what] = { done: 0, total: brains.length * idx.length });
    const res = await Promise.all(brains.map((b) => Promise.all(slices.map((sl) => new Promise<Sums[][]>((resolve) => {
      const id = ++jobId;
      const done = (s: Sums[][]) => { wk.done += sl.length; liveStatus(); resolve(s); };
      pending.set(id, done);
      queue.push({ id, msg: { id, weights: [b.w], routes: sl.map((k) => routes[k].nodes), seeds: sl.map((k) => seeds[k]), lead: [yard.has(b) ? 1 : leadNow(gen)] } });
      pump();
    })))));
    return res.map((parts) => parts.flatMap((p) => p[0]));
  };
  /** the same, summed over the trips */
  const evaluate = async (brains: Brain[], routes: Route[], seeds: number[], idx: number[], what = 'trips') =>
    (await evaluatePer(brains, routes, seeds, idx, what)).map(total);

  // ---- the score
  let tau = [Number(env.TAU_S ?? 82), Number(env.TAU_T ?? 35)];
  // RISK: cost per second of close calls (0 in session 1); the same formula as tools/train-world.ts COSTKM
  const RISK = Number(env.RISK ?? 0);
  const cost = (s: Sums) => {
    const km = Math.max(0.05, s.km);
    return (s.lag + WEIGHTS.crash * s.crashes + WEIGHTS.stall * s.stalls + WEIGHTS.red * s.red + WEIGHTS.smooth * s.steer + WEIGHTS.pedal * s.pedal + RISK * (s.risk ?? 0)
      + WEIGHTS.speeding * (s.speeding ?? 0) + WEIGHTS.row * (s.row ?? 0)) / km
      + KS * Math.max(0, s.sRev / km - tau[0]) + KT * Math.max(0, s.pRev / km - tau[1]);
  };
  const rates = (s: Sums) => { const km = Math.max(0.05, s.km), n = Math.max(1, s.n); return `weaving ${(s.sRev / km).toFixed(0)}/km, stop-go ${(s.pRev / km).toFixed(0)}/km, crashes ${(s.crashes / n).toFixed(2)}/trip, red lights ${(s.red / n).toFixed(2)}/trip, close calls ${((s.risk ?? 0) / km).toFixed(1)} s/km`; };

  // ---- state: elites with per-generation sums, probation, hall of fame, the yardstick's sums per generation
  type Elite = { w: Float32Array; hist: { g: number; s: Sums }[] };
  type Fame = { w: Float32Array; val: Sums; rounds: number };
  // probation (PLAN item 17, from session 2): a child that beat the worst elite on a generation's 12 trips then drives
  // the next 24 trips paired with that elite (the qualifying trips don't count: they chose it). It replaces the elite
  // only when ahead over those 24 by more than 1 SE (bootstrap over the trip pairs); behind after the first 12 = out.
  // tw: the target's weights (found by identity, so a dropped or replaced target ends the probation)
  type Prob = { w: Float32Array; tw: Float32Array; c: Sums[]; e: Sums[] };
  const PROB_TRIPS = Number(env.PROB_TRIPS ?? 24);
  // for test runs only: stop after MAX_GENS generations; VAL_TRIPS validation trips (96)
  const MAX_GENS = Number(env.MAX_GENS ?? Infinity), VAL_TRIPS = Number(env.VAL_TRIPS ?? 96);
  const ref = masked(load(env.REF ?? 'data-raw/champions/g288-46of48.json'));
  // REF2: the stage's base as a second yardstick (PLAN.md 4.1 item 7, from stage B)
  const ref2 = env.REF2 ? masked(genes(load(env.REF2))) : null;
  /** the yardsticks keep their own sensors (inputs 14-15 never fade for them) */
  const yard = new Set<Brain>([ref, ...(ref2 ? [ref2] : [])]);
  const rng = new Rng(Number(env.SEED ?? 9101));
  // VAL_BASE: the rotating validation's trips come from seed VAL_BASE + generation (a new session gets a new base)
  const VAL_BASE = Number(env.VAL_BASE ?? 900000);
  const NAME = DIR.split('/').pop()!.replace(/^session/, 'Session ');
  let gen = 0, hours = 0;
  let trend: any[] = [], valHist: any[] = [];
  let elites: Elite[] = [], probation: Prob[] = [], fame: Fame[] = [];
  let children: Brain[] = [];
  let refHist: { g: number; s: Sums }[] = [];
  const pooled = (e: Elite) => total(e.hist.map((h) => h.s));
  const toArr = (w: Float32Array) => Array.from(w);
  // the last 3 checkpoints are kept; a broken one falls back to the one before (PLAN.md 5.3 S0)
  const ckptFile = [CKPT, CKPT + '.prev', CKPT + '.prev2'].find((p) => { try { return existsSync(p) && !!JSON.parse(readFileSync(p, 'utf8')).elites; } catch { return false; } });
  if (ckptFile && ckptFile !== CKPT) log(`the checkpoint was broken: resuming from ${ckptFile}`);
  if (!ckptFile && [CKPT, CKPT + '.prev', CKPT + '.prev2'].some((p) => existsSync(p))) { log('all 3 checkpoints are broken: stopping'); process.exit(2); }
  if (ckptFile) {
    const c = JSON.parse(readFileSync(ckptFile, 'utf8'));
    gen = c.gen; hours = c.hours; rng.state = c.rng; tau = c.tau;
    elites = c.elites.map((e: any) => ({ w: Float32Array.from(e.w), hist: e.hist }));
    probation = c.probation.filter((p: any) => elites[p.target] && p.c).map((p: any) => ({ w: Float32Array.from(p.w), tw: elites[p.target].w, c: p.c, e: p.e }));
    fame = c.fame.map((f: any) => ({ w: Float32Array.from(f.w), val: f.val, rounds: f.rounds }));
    children = c.children.map((w: number[]) => new Brain(Float32Array.from(w)));
    refHist = c.refHist; trend = c.trend ?? []; valHist = c.valHist ?? [];
    log(`resuming from the checkpoint: generation ${gen} done, ${hours.toFixed(2)} h of training`);
  } else if (env.INIT_FROM) {
    // a new session from an earlier one's networks: their weights only. Their sums were scored under the earlier
    // rules (another stop-go count, no close calls), so the elites start with no history, the hall of fame empty
    // (it refills at the first validation), the limits from env
    const c = JSON.parse(readFileSync(env.INIT_FROM, 'utf8'));
    elites = c.elites.slice(0, NE).map((e: any) => ({ w: masked(genes(fromWeights(e.w))).w, hist: [] }));
    const seen = (w: Float32Array, list: Float32Array[]) => list.some((x) => x.length === w.length && x.every((v, i) => v === w[i]));
    const pool: Float32Array[] = [];
    for (const w of [...c.fame.map((f: any) => f.w), ...c.children]) {
      const f = masked(genes(fromWeights(w as number[]))).w;
      if (!seen(f, elites.map((e) => e.w)) && !seen(f, pool)) pool.push(f);
    }
    children = pool.slice(0, POP - elites.length).map((w) => masked(new Brain(w)));
    while (children.length < POP - elites.length) children.push(masked(new Brain(elites[children.length % elites.length].w).mutate(rng, 0.04, 0.2)));
    log(`new run from ${env.INIT_FROM} (generation ${c.gen}): ${elites.length} elites and ${children.length} children carried over (weights only), ${THREADS} threads, crash ${WEIGHTS.crash}, red ${WEIGHTS.red}, close calls ${RISK}/s, stop-go above ${env.PEDAL_V ?? 0.3} m/s, tau ${tau.join('/')}`);
  } else {
    const start = masked(genes(load(env.START ?? 'data-raw/champions/g288-46of48.json')));
    children = [start];
    while (children.length < POP) children.push(masked(start.clone().mutate(rng, 0.04, 0.2)));
    log(`new run: ${POP} networks (the start network and fine mutants), ${NE} elites, ${THREADS} threads, inputs ${MASK.length ? MASK[0] + '-' + MASK[MASK.length - 1] : 'none'} masked, crash ${WEIGHTS.crash}, tau ${tau.join('/')}`);
  }
  const save = () => {
    const c = { gen, hours, rng: rng.state, tau, elites: elites.map((e) => ({ w: toArr(e.w), hist: e.hist })), probation: probation.map((p) => ({ w: toArr(p.w), target: elites.findIndex((e) => e.w === p.tw), c: p.c, e: p.e })),
      fame: fame.map((f) => ({ w: toArr(f.w), val: f.val, rounds: f.rounds })), children: children.map((b) => toArr(b.w)), refHist, trend: trend.slice(-200), valHist };
    if (existsSync(CKPT + '.prev')) copyFileSync(CKPT + '.prev', CKPT + '.prev2');
    if (existsSync(CKPT)) copyFileSync(CKPT, CKPT + '.prev');
    writeFileSync(CKPT + '.tmp', JSON.stringify(c)); renameSync(CKPT + '.tmp', CKPT);
  };
  const exportBest = () => {
    const list = [...fame].sort((a, b) => cost(a.val) - cost(b.val)).slice(0, 3);
    list.forEach((f, i) => writeFileSync(`${DIR}/cand-${i + 1}.json`, JSON.stringify({ note: `${NAME} candidate ${i + 1}: generation ${gen}, rotating validation ${f.val.n} trips, cost/km ${cost(f.val).toFixed(0)}`, generation: gen, brain: { layout: [...LAYOUT], weights: toArr(f.w) } })));
  };
  // the status file the watcher reads (node tools/program.mjs watch): rewritten as work progresses and after every generation
  const REVIEW_H = Number(env.REVIEW_HOURS ?? 12);
  let summary: any = {}, lastVal = '', genStart = Date.now(), lastLive = 0;
  const status = (state: string, extra: any = {}) => {
    const s = { state, gen, hours: +hours.toFixed(3), reviewHours: REVIEW_H, tau: tau.map((x) => Math.round(x)), elites: elites.length, probation: probation.length, fame: fame.length,
      genRunning: gen, genSeconds: Math.round((Date.now() - genStart) / 1000), work, summary, trend: trend.slice(-40), valHist: valHist.slice(-20), lastValidation: lastVal, updated: new Date().toISOString(), ...extra };
    try { writeFileSync(STATUS + '.tmp', JSON.stringify(s, null, 1)); renameSync(STATUS + '.tmp', STATUS); } catch { /* busy: next time */ }
  };
  const liveStatus = () => { if (Date.now() - lastLive > 2000) { lastLive = Date.now(); status('training'); } };
  const r1 = (s: Sums) => { const km = Math.max(0.05, s.km), n = Math.max(1, s.n); return { cost: Math.round(cost(s)), weaving: Math.round(s.sRev / km), stopGo: Math.round(s.pRev / km), crashPerTrip: +(s.crashes / n).toFixed(2), redPerTrip: +(s.red / n).toFixed(2), closeCallsPerKm: +((s.risk ?? 0) / km).toFixed(1), lagPerKm: Math.round(s.lag / km), speedingPerKm: +((s.speeding ?? 0) / km).toFixed(1), rowPerTrip: +((s.row ?? 0) / n).toFixed(3), trips: s.n }; };
  const dur = (h: number) => { const m = Math.max(0, Math.round(h * 60)); return `${Math.floor(m / 60)} h ${m % 60} min`; };
  const binomTail = (k: number, n: number) => { let p = 0, c = 1; for (let i = 0; i <= n; i++) { if (i > 0) c = (c * (n - i + 1)) / i; if (i >= k) p += c; } return p / 2 ** n; };

  for (;;) {
    while (existsSync(PAUSE)) { status('paused'); await new Promise((r) => setTimeout(r, 3000)); }
    const t0 = Date.now();
    gen++;
    genStart = t0;
    for (const k of Object.keys(work)) delete work[k];
    status('training');
    // 12 trips common to every network this generation
    const routes: Route[] = [], seeds: number[] = [];
    for (let k = 0; k < TRIPS; k++) { routes.push(TRIP_MIX === 'tramturn' && k % 2 === 1 ? tramTrip(rng, 500, 1400) : trip(rng, 500, 1400, k % 2 === 0)); seeds.push(1 + rng.int(1e9)); }
    const all12 = Array.from({ length: TRIPS }, (_, k) => k);
    // elites, probation and the yardstick on all 12; the children's stage 1 on trips 1-4, at the same time
    const ys = ref2 ? [ref, ref2] : [ref], NY = ys.length;
    const fixed = [...ys, ...elites.map((e) => new Brain(e.w)), ...probation.map((p) => new Brain(p.w))];
    const [fxPer, s1] = await Promise.all([evaluatePer(fixed, routes, seeds, all12, 'elites and g288, 12 trips'), evaluate(children, routes, seeds, [0, 1, 2, 3], `stage 1: ${children.length} children, trips 1-4`)]);
    const fx = fxPer.map(total);
    const refS = fx[0], ref2S = ref2 ? fx[1] : null, eliteS = fx.slice(NY, NY + elites.length);
    const elitePer = fxPer.slice(NY, NY + elites.length), probPer = fxPer.slice(NY + elites.length);
    // stages 2 and 3
    const order1 = s1.map((s, i) => i).sort((a, b) => cost(s1[a]) - cost(s1[b])).slice(0, Math.min(30, children.length));
    const s2 = await evaluate(order1.map((i) => children[i]), routes, seeds, [4, 5, 6, 7], 'stage 2: best 30, trips 5-8');
    const sum2 = order1.map((i, k) => add({ ...s1[i] }, s2[k]));
    const order2 = sum2.map((s, k) => k).sort((a, b) => cost(sum2[a]) - cost(sum2[b])).slice(0, Math.min(NE, sum2.length));
    const s3 = await evaluate(order2.map((k) => children[order1[k]]), routes, seeds, [8, 9, 10, 11], 'stage 3: best 8, trips 9-12');
    const finals = order2.map((k, j) => ({ b: children[order1[k]], s: add({ ...sum2[k] }, s3[j]) }));
    if (![refS, ...eliteS, ...finals.map((f) => f.s)].every((s) => Number.isFinite(cost(s)))) { log(`generation ${gen}: a score is not a number; stopping`); status('stopped: NaN'); process.exit(2); }
    // the elites keep this generation's sums
    elites.forEach((e, i) => { e.hist.push({ g: gen, s: eliteS[i] }); while (total(e.hist.map((h) => h.s)).n > POOL) e.hist.shift(); });
    refHist.push({ g: gen, s: refS }); while (refHist.length > 40) refHist.shift();
    let note = '';
    // probation (see Prob): each probationer adds these 12 trips, paired with its target elite's same trips
    // (an elite is replaced at most once a generation; the one further ahead goes first)
    const replaced = new Set<number>(), keep: Prob[] = [], decide: { p: Prob; t: number; d: number; se: number }[] = [];
    probation.forEach((p, i) => {
      const t = elites.findIndex((e) => e.w === p.tw);
      if (t < 0) { note += ' | probation ended (its elite left)'; return; }
      p.c.push(...probPer[i]); p.e.push(...elitePer[t]);
      const d = cost(total(p.c)) - cost(total(p.e));
      if (p.c.length < PROB_TRIPS) { if (d < 0) keep.push(p); else note += ' | probation failed (behind after 12)'; return; }
      // bootstrap over the trip pairs: the SE of the cost difference
      const br = new Rng(77 + gen * 13 + i), n = p.c.length, diffs: number[] = [];
      for (let b = 0; b < 400; b++) {
        const cs: Sums[] = [], es: Sums[] = [];
        for (let k = 0; k < n; k++) { const j = br.int(n); cs.push(p.c[j]); es.push(p.e[j]); }
        diffs.push(cost(total(cs)) - cost(total(es)));
      }
      const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      const se = Math.sqrt(diffs.reduce((a, b) => a + (b - mean) ** 2, 0) / (diffs.length - 1));
      decide.push({ p, t, d, se });
    });
    decide.sort((a, b) => a.d / (a.se || 1e-9) - b.d / (b.se || 1e-9)).forEach(({ p, t, d, se }) => {
      if (d < -se && !replaced.has(t)) {
        elites[t] = { w: p.w, hist: [{ g: gen, s: total(p.c.slice(-TRIPS)) }] }; replaced.add(t);
        note += ` | probation passed -> elite ${t} (${d.toFixed(0)} cost/km over ${p.c.length} paired trips, SE ${se.toFixed(0)})`;
      } else note += ` | probation failed (${d.toFixed(0)} cost/km, SE ${se.toFixed(0)})`;
    });
    probation = keep.filter((p) => elites.some((e) => e.w === p.tw));
    if (elites.length < NE) {
      // the first generations: the stage-3 finishers fill the elites
      for (const f of finals) if (elites.length < NE) elites.push({ w: Float32Array.from(f.b.w), hist: [{ g: gen, s: f.s }] });
    } else {
      // free places (2 at most): finishers that beat the worst elite not already on trial, on these same 12 trips
      const onTrial = new Set(probation.map((p) => p.tw));
      const order = eliteS.map((s, i) => i).filter((i) => !onTrial.has(elites[i].w) && !replaced.has(i)).sort((a, b) => cost(eliteS[b]) - cost(eliteS[a]));
      for (const f of finals) {
        if (probation.length >= 2 || !order.length) break;
        const worst = order[0];
        if (cost(f.s) < cost(eliteS[worst])) { probation.push({ w: Float32Array.from(f.b.w), tw: elites[worst].w, c: [], e: [] }); order.shift(); }
      }
    }
    // the crash guard: against the yardstick on the same trips, every 10 generations, elites with >= 36 pooled trips
    if (gen % EVERY[0] === 0) {
      elites = elites.filter((e, i) => {
        const p = pooled(e);
        if (p.n < 36) return true;
        const r = total(refHist.filter((h) => e.hist.some((x) => x.g === h.g)).map((h) => h.s));
        const n = p.crashes + r.crashes;
        const pv = n ? binomTail(p.crashes, n) : 1;
        if (pv < 0.02) { note += ` | guard dropped elite ${i} (${p.crashes} vs ${r.crashes} crashes, p ${pv.toFixed(3)})`; return false; }
        return true;
      });
      // (a dropped elite shifts the others: probation targets are no longer valid)
      if (elites.length < NE) probation = [];
    }
    // the limits follow the elites down every 20 generations (never below the floors)
    if (gen % EVERY[1] === 0 && elites.length) {
      for (const [k, key] of [[0, 'sRev'], [1, 'pRev']] as const) {
        const r = elites.map((e) => { const p = pooled(e); return p[key] / Math.max(0.05, p.km); }).sort((a, b) => a - b);
        tau[k] = Math.max(TAU_MIN[k], Math.min(tau[k], 1.02 * r[Math.floor(r.length / 2)]));
      }
      note += ` | tau ${tau.map((x) => x.toFixed(0)).join('/')}`;
    }
    // rotating validation: 96 never-used trips for the top 4 elites, the hall of fame and the yardstick
    if (gen % EVERY[2] === 0 && elites.length) {
      const vr = new Rng(VAL_BASE + gen), vRoutes: Route[] = [], vSeeds: number[] = [];
      for (let k = 0; k < VAL_TRIPS; k++) { vRoutes.push(trip(vr, 500, 1400, k % 2 === 0)); vSeeds.push(1 + vr.int(1e9)); }
      const top = elites.map((e) => ({ e, c: cost(pooled(e)) })).sort((a, b) => a.c - b.c).slice(0, 4).map((x) => x.e.w);
      // the fair test: the hall of fame's best as chosen BEFORE this round, on 96 trips it has never driven
      const prevBest = fame[0] ?? null;
      const cands = [...top.filter((w) => !fame.some((f) => f.w.every((v, i) => v === w[i]))).map((w) => ({ w, val: zero(), rounds: 0 })), ...fame];
      const vs = await evaluate([ref, ...cands.map((c) => new Brain(c.w))], vRoutes, vSeeds, Array.from({ length: VAL_TRIPS }, (_, k) => k), `validation: ${VAL_TRIPS} new trips`);
      const held = prevBest ? vs[1 + cands.indexOf(prevBest)] : null;
      cands.forEach((c, i) => { add(c.val, vs[i + 1]); c.rounds++; });
      fame = cands.sort((a, b) => cost(a.val) - cost(b.val)).slice(0, 4);
      exportBest();
      const best = fame[0];
      valHist.push({ gen, best: r1(held ?? vs[1 + cands.indexOf(best)]), heldOut: !!held, ref: r1(vs[0]), famePooled: r1(best.val) });
      lastVal = `gen ${gen}: fame best ${cost(best.val).toFixed(0)}/km pooled over ${best.val.n} trips (${rates(best.val)}) | g288 this round ${cost(vs[0]).toFixed(0)}/km (${rates(vs[0])})`;
      log(`   validation (96 new trips): ${held ? `the previous best ${cost(held).toFixed(0)} (${rates(held)})` : `best of fame ${cost(vs[1 + cands.indexOf(best)]).toFixed(0)}`} vs yardstick ${cost(vs[0]).toFixed(0)} cost/km (${rates(vs[0])}) | fame best pooled ${cost(best.val).toFixed(0)} over ${best.val.n} trips: ${rates(best.val)}`);
    }
    // the next children: tournaments of 4 among the stage-2 survivors and the elites
    const parents = [...order1.map((i, k) => ({ w: children[i].w, c: cost(sum2[k]) })), ...elites.map((e) => ({ w: e.w, c: cost(pooled(e)) }))];
    const pick = () => { let b = parents[rng.int(parents.length)]; for (let k = 0; k < 3; k++) { const o = parents[rng.int(parents.length)]; if (o.c < b.c) b = o; } return new Brain(b.w); };
    const next: Brain[] = [];
    const nChildren = POP - elites.length - probation.length;
    while (next.length < nChildren) {
      const u = rng.next();
      const child = u < 0.75 ? pick().mutate(rng, 0.04, 0.2) : u < 0.95 ? pick().mutate(rng, 0.12, 0.2) : Brain.cross(pick(), pick(), rng).mutate(rng, 0.04, 0.2);
      next.push(masked(child));
    }
    children = next;
    const secs = (Date.now() - t0) / 1000;
    hours += secs / 3600;
    const be = elites.map((e) => ({ e, p: pooled(e) })).sort((a, b) => cost(a.p) - cost(b.p))[0];
    const beThis = be ? eliteS[elites.indexOf(be.e)] ?? finals[0].s : finals[0].s;
    // the generation's report, in the window and the log; the watcher shows the same from status.json
    const bp = be ? r1(be.p) : null, rf = r1(refS), rel = (cost(beThis) / cost(refS) - 1) * 100;
    summary = { best: bp, yardstickThisGen: rf, bestVsYardstickThisGen: +rel.toFixed(1), note: note.replace(/^ [|] /, '') };
    trend.push({ gen, best: bp?.cost ?? null, yardstick: rf.cost, rel: +rel.toFixed(1), weaving: bp?.weaving ?? null, stopGo: bp?.stopGo ?? null });
    log(`gen ${String(gen).padStart(4)}  ${secs.toFixed(0)} s  ${hours.toFixed(2)} h | best elite pooled ${be ? cost(be.p).toFixed(0) : '-'} (${be ? be.p.n : 0} trips; ${be ? rates(be.p) : ''}) | this gen: best elite ${cost(beThis).toFixed(0)} vs yardstick ${cost(refS).toFixed(0)} (${rel.toFixed(0)}%), yardstick ${rates(refS)}${ref2S ? ` | base ${cost(ref2S).toFixed(0)} (${((cost(beThis) / cost(ref2S) - 1) * 100).toFixed(0)}%)` : ''}${FADE ? ` | inputs 14-15 at ${leadNow(gen).toFixed(2)}` : ''}${note}`);
    console.log(`   ${(100 * hours / REVIEW_H).toFixed(0)}% of the ${REVIEW_H} h to the review, about ${dur(REVIEW_H - hours)} left at ${Math.round(secs)} s a generation | limits: weaving ${tau[0].toFixed(0)}, stop-go ${tau[1].toFixed(0)} a km | elites ${elites.length}, probation ${probation.length}, hall of fame ${fame.length}`);
    save();
    status('training', { lastGenSeconds: Math.round(secs), bestElite: be ? Math.round(cost(be.p)) : null, yardstick: Math.round(cost(refS)) });
    if (gen >= MAX_GENS) { status('stopped: MAX_GENS'); await Promise.all(workers.map((w) => w.terminate())); break; }
  }
}
