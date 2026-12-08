# The driver: what went wrong, and the plan for one that drives the whole map

2026-12-08. A plan for the owner to approve or reject. Nothing in `src/`, `tools/`, `public/` or `data-raw/` was changed
to write it. The new measurements behind it are in `research/driving/plan/` (scripts) and
`research/driving/plan/out/` (results); every figure below names its file.

## 0. In one page

**Why the later networks drive worse, best-evidenced first.**

1. **Training could not tell good networks from lucky ones.** In today's world one network's graded score over 12
   trips varies more (sd 208) than the spread across all 15 networks on disk (sd 177). The input test's "gains" over
   g288 (37–39 against 32 of 48) were luck: on 96 fresh trips no arm beats g288.
2. **The scores were blind to what the owner sees.** The classic score ranks networks against the app's weaving at
   0.03 and against stop-go at −0.05. Under it, 20 generations from g288 bred a car that hangs back and stands
   further behind traffic ("scared").
3. **The ten inputs added since 11-26 make the car weave.** This is the one controlled test: same start, same recipe,
   same world. The 27-input arm steers back and forth 151 times a km in the app, against 85–92 for the 17-input arms.
4. **Stop-go is learned, not sensed.** Most of it happens while following a car. The network has no memory and the
   pedal has no lag, so nothing in the recipe made it costly.

**The model.** g288's own 17 inputs, 17·24·2 tanh, warm-started from g288 itself. The ten later inputs stay at zero
weight. No new neurons tonight. Memory (previous actions or evolved output smoothing) is a test for night 2.

**The algorithm.** The same evolution as the original build, a GA with elitism, tournaments and Gaussian mutation,
with two changes:

- **The evaluation.** Successive-halving races over 4, 8 and 12 trips. The elites are re-driven every generation and
  keep their scores over up to 48 trips. g288 is driven alongside every generation as a fixed yardstick.
- **The score.** Cost per km against the good driver in the car's own situation (hanging back, crashes, red lights,
  stalls, steering and pedal work), plus penalties when weaving or stop-go per km rise above g288's.
  - **Where it ranks like the app:** on the 48 validation trips it ranks the 15 networks like the app does on
    weaving (0.94), stop-go (0.76) and hanging back (0.48).
  - **Where it doesn't:** incidents, at only 0.19. The classic score does better there (0.54), but no affordable
    score sees incidents well.
  - **Its noise:** 12 trips give sd about 100. That is small against the gap from g288's family (cost about
    525–820) to the v2 networks (about 2000–2500). But it is as large as the spread inside g288's family: sd 45
    without the penalties.
  - **So the weaving and stop-go limits, which are measured precisely, carry tonight's selection.**

**Tonight.**

- **What:** fine-tune g288 with the racing GA and the cost-per-km score, in today's full world, with trips from the
  whole map and traffic density varied trip by trip.
- **Code first:** 5 items and a pre-flight, about 4.5 h with checks (section 5.1). A lighter fallback needs about
  2.5 h, and a last resort needs no code (5.3).
- **How long:** about 150–180 generations, 128 networks each, at about 190–230 s a generation, from 22:00 to
  07:30. The pre-flight timing sets the real count.
- **Safety:** nothing is promoted. The run writes only to `research/driving/night1/`.
- **Morning:** about 1.5 h of tests, then the owner watches it next to g288.

**Decisions for the owner** (section 6.3):

- Make g288 the app default now.
- Drop the ten later inputs.
- Set the price of a crash against weaving.
- Fine-tune g288, not train from scratch.
- Run the PC overnight at 10 threads.
- Map fix after the run, then a 1 h re-check.

---

## 1. Critique: why the later networks drive worse

**How strong the evidence is.** Scores are only repeatable since 11-30, after the determinism and weight-rounding
fixes (README, "Scoring is repeatable"). The v2 run (11-29) changed about seven things at once: inputs, scratch start,
curriculum, graded score, offspring kinds, hall of fame and ES. So nothing about it separates one cause from
another. The input arms (12-06/07) are the only controlled comparison.

Each item below says what the data shows and, apart from that, what I only suspect. The world has not changed since
the 12-06 measurements: the newest file in `src/sim/` is `brain.ts` from 11-30, and the map is from 11-28.
Re-driving g288 over 16 drives reproduces the old figures:

| | Incidents/h | Steering rev/km | Throttle rev/km | Standing | km/h |
|---|---|---|---|---|---|
| Old table | 3.9 | 83 | 38 | 23% | 21.6 |
| This plan | 4.1 | 85.5 | 39.0 | 22% | 21.7 |

### 1.1 Selection is nearly blind in today's world (strongest evidence)

**What the data shows:**

- **Score noise against the gap between networks.** Take g288 on the 96 fresh trips and redraw 6, 12 or 24 of them
  400 times. The spread of its graded score is sd 295 / 208 / 144. The spread between 15 very different networks,
  each on the same 48 trips, is only 177. Its crashes a trip spread by sd 0.21 / 0.15 / 0.11, against 0.09 between
  networks. (`node research/driving/plan/analyse.mjs`, the noise lines.) This agrees with 11-29: one trip's score sd
  about 584 against a spread of about 56 between related networks; rank correlation 0.26–0.35 on 6 trips and
  0.71–0.73 on 24 (README "Training v2", `data-raw/noise*`).
- **Tiny mutants spread widely.** Mutants of one network at σ 0.035 arrive on 30–37 of the same 48 trips, sd 2.8
  (`data-raw/noise/*.trips.json`).
- **The input test's gains were luck.** Each arm's best is the best of about 12 networks scored on the same fixed
  48 trips, which by itself adds about +1.6 sd, or +4.5 arrivals. On 96 fresh trips that no run ever saw (seed
  515151, paired with g288, `plan/out/trips-fresh-*.json`):

  | Network | Clean arrivals | Only it / only g288 | Graded, per trip vs g288 | Cost per km |
  |---|---|---|---|---|
  | g288 | 77/96 | | | 583 |
  | in17-s801 | 80 | 7 / 4 | −25 ± 60 | 815 |
  | in17-s802 | 77 | 11 / 11 | −85 ± 56 | 720 |
  | in27-s801 | 81 | 10 / 6 | −73 ± 61 | 1310 |

  No arm is better. g288's 32/48 on the validation set was itself an unlucky draw: 67% clean there, against 80% on
  the fresh trips.
- **Validation stayed flat.** The input test's validation series over 20 generations ran 36, 35, 37, 36 and 34, 40,
  37, 39 (`arms/*/train-log.txt`).
- **Longer runs went nowhere either.** The 896-generation plain GA never beat g24. The v2 run never reached g288 on
  its own graded score (1827 against 1997).
- **The validation set is not held out.** The hall of fame and the bar to beat are both chosen on the same 48
  trips, again and again (`train-par.ts` `validate()`), so "the run's best" is partly the luckiest on those trips.
- **A cold start wasted the first generations.** When a run starts from a saved brain, half its first population
  is random brains and the other half is σ 0.3 mutants (`train-par.ts` line 155). Generation 1 of every arm had
  its better half arriving on only 29–60% of trips.

**What I suspect:** g288 itself was partly a lucky pick. It came from a 1400-generation run with no gain after
generation 288, in a calmer world (14 cars, no trams) where the noise was smaller.

### 1.2 The scores pay for the wrong things in today's world

**What the data shows:**

- **The classic score is blind to how the car drives.** On the 48 validation trips its rank correlation with what
  the app shows is 0.54 for incidents, 0.03 for weaving, −0.05 for stop-go and −0.28 for hanging back
  (`analyse.mjs`, Spearman table, 15 networks). It also has no pace pressure left: the arrival bonus 600 − 4t is
  zero after 150 s, and today's trips take about 3 minutes.
- **Under it, 20 generations from g288 bred a scared driver** (app world, 16 drives × 10 min, `plan/out/view-*.txt`):

  | | g288 | in17-s801 | in17-s802 |
  |---|---|---|---|
  | Behind the good driver | 231 m/km | 314 | 332 |
  | Gap behind a standing car | 6.5 m | 9.7 | 12.9 |
  | Gap over 8 m | 35% | 64% | 98% |
  | Headway behind a moving car | 1.55 s | 2.19 | 2.38 |
  | Throttle reversals/km | 39 | 64.5 | 43.2 |

  in17-s802 had fewer incidents, 2.2/h, but that is 6 events, within Poisson noise of g288's 11, and it bought them
  by standing back.
- **The v2 graded score lines up better but is too weak on stop-go.** It ranks networks like the app at 0.69 for
  weaving, 0.41 for stop-go and 0.50 for hanging back. But its pedal cost (0.5 a unit) is small next to its lag cost
  (1 per metre behind), and the from-scratch v2 networks settled on pumping the pedals: 101–121 throttle reversals a
  km on the validation trips, against 37 for g288 (`analyse.mjs`, first table).
- **The app gate never looks at stop-go.** `passes()` in `train-par.ts` checks the drive score, long waits, lane and
  steering work, never pedal reversals. It also decides on 12 drives of 15 minutes, which is about 12 incidents.

### 1.3 The ten added inputs make the car weave (the one controlled test)

**What the data shows:** both arms started from g288 with the same recipe and world. Only the inputs differ.

| Where | 27-input arm (in27-s801) | 17-input arms |
|---|---|---|
| App world, steering reversals/km | 150.8 | 85–92 (16 drives each, thousands of reversals) |
| Training trips, steering reversals/km | 140–142 | 84–86 |
| Training logs, steering work/km | 120–155 | 96–129 |
| Swerves over 6 m/s, per km | 156 | 100 (g288) |

(`plan/out/view-*.txt`, `plan/out/seen.txt`, `arms/*/train-log.txt`.)

g318 leans on the car-only rays to see traffic: with them cut it hits traffic 57 times an hour (DATA.md section 4).

**What I suspect:** the car-only rays switch on and off as traffic passes beside and across the car, so their
readings jump. At their seeded weight of 0.4 they are live from the first generation.

### 1.4 Stop-go and weaving come from a memoryless map onto unfiltered actuators

**What the data shows:**

- **Stop-go happens mostly while following a car.** Throttle reversals a km by situation (app world,
  `plan/out/view-*.txt`):

  | Network | Behind a car | Clear road | Standing | At a line |
  |---|---|---|---|---|
  | g288 | 21.3 | 11.4 | 3.3 | 2.9 |
  | g318 | 80.0 | 33.0 | 19.5 | 10.6 |
  | g24 | 34.8 | 22.6 | 4.9 | 4.6 |

- **The network has no memory and the pedal has no lag.** The network maps each step's inputs to outputs with
  nothing carried over. The pedal acts the same step: braking at 8 m/s² × output, throttle at 3.2 m/s² × output.
  Steering has only the wheel's slew limit, 2.4 rad/s (`vehicle.ts`).
- **The side-ray jumps are mostly not the cause.** A jump is a side ray changing by over 7 m in one step, as at a
  street mouth or a passing car. Jumps cover 23–26% of the distance and 40–55% of the steering reversals. But
  timing does not support cause and effect: g288 reverses 1288 times in the 1 s after a jump and 1029 times in the
  1 s before one, out of 2386 (`plan/out/jump-timing.txt`). Reversals and jumps simply happen in the same places:
  junctions and street mouths.

**What I suspect:** the lead-gap and closing inputs (14, 15) wobble as the car ahead moves, and the network passes
that wobble straight to the pedal. Memory or an output filter would let evolution add hysteresis; tonight's recipe
can only penalise the wobble.

### 1.5 The world got harder, and g288 was never retrained for it

**What the data shows:** g288 in a world close to the one it was bred in (14 cars, no trams) drives 33.5 km/h,
stands 8% of the time and makes 67 steering and 23 throttle reversals a km. In today's world it drives 21.7 km/h,
stands 22%, and makes 85 and 39. Its validation fell from 46/48 to 32/48.

The things added after g288 (11-25 01:54):

- parked cars as solid obstacles (render-only until the night of 11-26, memory note `milano-overnight-run`);
- trams;
- actuated lights;
- 30 cars within 260 m;
- real street widths.

Crashes cluster on **trips** that contain a bend under 6 m (junction turns): g288 crashes 0.50 times a trip on the 36
such validation trips and 0.08 on the 12 others (1 crash). Three quarters of all trips contain such a bend, so this
is a per-trip figure, not proof that the crashes happen *at* the bend. Where on the route each crash happens is not
logged yet, so that stays a suspicion. g288's crashes split into car 7, tram 6, kerb 5 and parked car 1
(`trips-val-g288.json`, `kinds`).

### 1.6 From scratch, and ES, threw away competence (weak evidence: seven changes at once)

**What the data shows:**

- **v2 never got back to g288.** In about 500 generations from random brains it never reached g288 on its own
  score.
- **The ES phase made it worse.** Running from generation 391 to 509, it ended at 44/48 against 47/48 at generation
  318. In the app it had 11.6 incidents/h and 159 throttle reversals a km.
- **Why ES could not work here.** Two trips a pair, with a paired difference of sd about 478 a trip, make each step
  mostly noise.

### 1.7 How networks were evaluated and promoted

**What the data shows:**

- **App comparisons rest on 5–15 incidents each.** g288's 3.9/h is 5 events in 80 minutes, and two counts that small
  can only be told apart when they differ about 3-fold. Reversal rates, by contrast, rest on thousands of events and
  are solid.
- **The app default is not the best network on disk.** It is g24, a 27-generation fine-tune ("a couple of minutes"),
  but it sits on about 1000 generations of earlier staged runs (s2027, s5151/5152, s5160, s6040–6042). In today's world it drives worse than g288:

  | | g24 | g288 |
  |---|---|---|
  | Incidents/h | 7.0 | 4.1 |
  | Steering reversals/km | 114 | 85.5 |
  | Throttle reversals/km | 67 | 39 |
  | Behind the good driver | 485 m/km | 231 |

### 1.8 Capacity and curriculum (suspicions only)

**Capacity.** There is no sign that 24 hidden neurons limit anything. The best network by the new score is g36, a
17·24·2 network, and the scripted good driver (pure pursuit steering, reference pedals) still crashes 0.40 times a trip. The limits are in
sensing, scoring and the world.

**Curriculum.** The level curriculum served only the scratch start. A warm start from g288 does not need it.

---

## 2. The model

### 2.1 Inputs

- **Keep 0–16** exactly as g288 reads them: 7 rays, speed, aim near and far, lane offset, arrival, stop ahead,
  brake need, lead car, closing, bend ahead. g288 is fitted to their scaling, so none is renormalised.
- **Drop 17–26** (corridor ×2, car-only rays ×7, crossing) from the driver. They stay computed in `sense()`: the
  good-driver reference and the audits use them. The run sets `MASK_INPUTS=17-26`, which already exists and keeps
  their weights at zero.
- **Add nothing tonight.** It is the only controlled evidence we have, and it is also the owner's call.

### 2.2 Memory and temporal context

**None in the weights tonight.** For night 2, the test is two arms from the night-1 champion against a control,
2 seeds each:

- **(a) Evolved output smoothing.** Two genes per network, `out = α·previous + (1 − α)·net`, one for steering and one
  for the pedal. The genes start at α = 0, so the start is identical to the parent, and they live in the network file
  (`Brain`), not the car.
- **(b) Previous actions as two inputs (27, 28).** They start at zero weight. This is lossless through `widen()`.

Hidden recurrence is not worth its 576 extra weights under this much noise.

### 2.3 Size

17·24·2 tanh, as g288. In the files it is 27·24·2 with the masked columns.

### 2.4 Outputs and filtering: in the network or the car?

**Steering:** the car keeps its 2.4 rad/s wheel slew limit, as now.

**Any new filter belongs in the network file, not the car.** The car is shared physics, and a car-side filter
would change how every brain drives, g24 and g288 included. The fitted networks are also why post-hoc filters
raised crashes on 11-25 (memory note `milano-overnight-run`). A filter evolved with the network adapts with it.

### 2.5 What to test first

1. **Tonight:** the recipe fix alone (evaluation and score), on g288's inputs.
2. **Night 2:** the memory arms above.
3. **Later:** a properly powered input test using the new evaluation, if the owner still wants one.

---

## 3. The learning approach (neuro-evolution only)

### 3.1 The algorithm: a racing GA with re-evaluated elites

**Other algorithms considered:**

- **OpenAI-ES:** drifts under this noise (1.6).
- **CMA-ES / sep-CMA:** adaptation needs uncertainty handling under this noise, and the owner asked for the
  original GA.
- **NEAT:** topology search has no evidence of being needed, and it is slower under noise.

**The GA, one generation:**

The population is 128: 8 elites and 120 children.

1. **Trips.** 12 fresh trips (stage 3 uses all 12). Every network in the generation drives the same trips with the
   same traffic seeds (common random numbers).
2. **Stage 1.** The 120 children drive trips 1–4.
3. **Stage 2.** The best 30 by stage-1 cost drive trips 5–8.
4. **Stage 3.** The best 8 by 8-trip cost drive trips 9–12.
5. **Elites (8).** They drive all 12 trips every generation and keep their pooled sums over their last ≤ 48 trips.
6. **Probation, so luck cannot buy a place.** Up to 2 children from stage 3 that beat the worst elite on this
   generation's 12 trips enter probation. The best of 120 on the same trips it is compared on usually wins by luck.
   So a probationer must beat that elite again on the next generation's 12 trips (paired, trips it was not chosen
   on) before it replaces it.
7. **Yardstick.** g288 drives all 12 trips every generation and is never dropped. The log line carries
   Δ(best elite − g288) on the same trips, so drift in the world or the score shows at once.
8. **Crash guard.** It runs once per rotating-validation round (every 10 generations) on each elite with ≥ 36 pooled
   trips. Under equal rates, the elite's crashes given the joint total with g288 on the same trips is
   Binomial(n, 0.5). The elite is dropped if its one-sided p < 0.02.
   - **False alarms:** about 1% of equally safe elites (simulated: 1.2% at 36 trips, 1.1% at 48).
   - **Power:** it catches a true doubling of crashes 27–38% of the time.
   - A plain "over 1.5 × g288" rule would drop an equally safe elite 17–20% of the time.

   Nothing finer is measurable overnight (1.1); the morning gate is the real check.
9. **Next generation.** Parents come from tournaments of 4 among the stage-2 survivors and the elites. The 120
   children are:
   - 75% fine: σ 0.04 on 20% of the weights;
   - 20% explore: σ 0.12 on 20%;
   - 5% crossover (uniform) then fine.

   There are no "jumps", which never mattered (`arms/*/train-log.txt` top-10 kinds). Masked inputs stay zero.
10. **First population.** g288 plus 127 fine mutants: no random brains and no σ 0.3.

Cost per generation, in trip-drives:

| Who | Drives |
|---|---|
| 120 × 4 | 480 |
| 30 × 4 | 120 |
| 8 × 4 | 32 |
| Elites, 8 × 12 | 96 |
| g288 | 12 |
| Probation, 2 × 12 | 24 |
| Rotating validation, (4 + 4 + 1) × 48 / 10 | 43 |
| **Total** | **about 807** |

### 3.2 The score: cost per km against the good driver, with smoothness limits

For each network, pooled over all the trips it drove (sums first, then divided; lower is better):

```
cost/km = ( lag_m + 500·crashes + 300·stalls + 300·red + 2·steer_work + 0.5·pedal_work ) / km_driven
        + 6 · max(0, ρs − τs) + 12 · max(0, ρt − τt)
km_driven = the odometer (Σ v·dt, restarts included), as measured here; lane keeping is left out (g288 keeps 0.2 m)
ρs = steering reversals per km   (|steer| > 0.2 changes sign, at over 2 m/s: the viewer's definition)
ρt = throttle reversals per km   (|pedal| > 0.3 changes sign, while moving at ≥ 0.3 m/s)
```

**Why this form:**

- **No credit for distance or arrival.** Those mostly measure the luck of lights and queues. The lag term already
  measures pace against a good driver in the same situation, so it works as a control variate.
- **Low noise where it matters.** For g288 the noise is cv 29 / 24 / 17 / 13% over 4 / 6 / 12 / 24 trips, against
  cv 18 / 16 / 10 / 7% for the graded score. But the graded score's spread between networks is 177, against 580 for
  this one.
  - **Inside g288's family**, the 8 networks with 17 inputs, the cost without the limits spreads only sd 45
    (525–686), against about 100 of noise at 12 trips and about 50 at 48.
  - **The reversal rates are another matter.** They spread sd about 8 a km inside the family, against 5.5 of noise
    at 12 trips and about 2.8 at 48.
  - **So the limits on them, and the lag, do most of tonight's selecting.**
- **It ranks like the app, except on incidents.** Its Spearman correlation with the app world is 0.94 for weaving,
  0.76 for stop-go and 0.48 for hanging back. It ranks all three v2 networks last and g36, g16, g652 and g288 first
  (`analyse.mjs`, cost-per-km lines). For incidents it is only 0.19, against 0.54 for clean arrivals and 0.60 for
  crashes a trip. 48 trips cannot rank incidents among similar networks, so safety is held by the crash cost, the
  crash guard and the app gate, not claimed from the score.
- **Where the cost comes from.** For g288 on the fresh trips:

  | Part | Share |
  |---|---|
  | Lag (hanging back) | 29% |
  | Crashes | 21% |
  | Steering work | 38% |
  | Pedal work | 10% |
  | Stalls and red lights | 2% |

  On the validation trips: 23, 30, 34 and 8%.
- **Limits, not weights, for weaving and stop-go.** A weight sets an exchange rate nobody knows. A limit anchored on
  a driver the owner liked means "no worse than g288 first", then a squeeze.
- **The limits ratchet.** τs and τt start at g288's own training-world rates, 82 and 35 (`trips-*-g288.json`: 81.0
  and 34.7 on the validation trips, 83.0 and 34.5 on the fresh). Every
  20 generations, if the elites' median is within 5% of τ, τ ← max(floor, 0.93·τ). The floors are 60 and 22: g288's
  own rates in the light traffic it was bred in were 67 and 23.
- **Driving stays intact.**
  - Reversals are counted only above 2 m/s for steering and while moving for the pedal.
  - A full-lock turn is not a reversal.
  - Crashes still cost 500.
  - Standing still to avoid reversals costs lag (and a stall at 6 s).
  - The crash guard catches the hinge trading safety away.
- **Close calls (RISK) and far-standing (FAR) are left out.** The lag already prices hanging back, and close calls
  are mostly what a crash already costs.

### 3.3 Evaluation design

- **Trips per network:** 4, 8 or 12 by stage; elites pool up to 48. At 4 trips (cv 29%) only a mutant about 50%
  worse stands out, so stage 1 is a coarse screen. At 48 trips the elites are known to within about 9%.
- **Common random numbers:** every network of a generation drives the same trips, traffic seeds and world settings
  (below). The world settings come from each trip's seed, so this holds.
- **Rotating validation** (replaces the fixed 48 for any choice):
  - **When:** every 10 generations.
  - **What:** 48 trips never seen (seed 900000 + generation).
  - **Who drives:** the top 4 elites with ≥ 24 trips, the hall of fame (4) and g288, paired.
  - **What it decides:** the hall of fame keeps each network's pooled rotating-validation cost.
  - **The fixed 48:** every 30 generations, for continuity with history only.
- **The held-out whole-map set (morning only, never used in the run):** 128 trips, seed 777777.
  - **Spread:** 2 per cell of an 8 × 8 grid that has streets, plus 16 forced through tram streets, 8 through tunnels
    and 8 along the four viali.
  - **Report:** paired against g288, by zone, street class and flag (section 4.2).
- **Rank checks:**
  - **Before the run:** done here (Spearman table above).
  - **In the morning:** the held-out ranking of the candidates against their app-gate ranking (g288 included).

### 3.4 Curriculum and robustness

- **No level curriculum.** The run starts from g288 in the full world, like the input test.
- **Whole-map trips.** Trip origins are drawn by street length over the whole graph. Today's ±1600 m square misses
  the outer band: there the training share is 0.0–0.5 × the band's share of street length, and 1500 trips cover only
  62% of the graph's length. The landmark plans cover 20% (`plan/out/coverage.txt`).

  | Share of metres | Training trips | Whole graph |
  |---|---|---|
  | Tram streets | 7.5% | 5.0% |
  | Tunnels | 0.3% | 0.9% |
  | Service roads | 0.8% | 10.5% |

  A* avoids service roads, and so do the app's plans (2.0%).
- **Traffic and trams varied trip by trip, from the seed.**
  - **Cars:** 21–39 within 260 m (0.7–1.3 × the app's density; the app's density equals training's: 130 in 540 m
    is about 30 in 260 m).
  - **Trams:** 4–8.
  - **Warm-up:** 30–60 s, so queues of different ages appear (in the app, jams build over minutes).
- **Tight bends:** TIGHT stays 0.5. 77% of both training trips and landmark plans contain a bend under 6 m anyway.
- **Sensor and actuation noise: off tonight.** It would add variance to a search that is already limited by noise.
  Robustness is checked in the morning instead, by driving the held-out set with ray readings scaled by 0.9 and 1.1.
  If that changes crashes by over 30%, night 2 adds ray-scale randomisation.
- **Day and night are visual only.** Nothing changes for the driver.

### 3.5 Population, generations and budget on this PC

The input test managed 900 trip-drives a generation in 107–191 s on 11 threads, about 0.19 s each. Those were
classic drives, where a trip ends at its first failure. Graded drives run the whole time budget, so expect them to
cost up to 20% more.

- **Per generation:** about 807 drives; +20% for graded drives, +8% for the longer warm-ups and +10% for 10 threads
  at below-normal priority give about 190–230 s.
- **A night:** 22:00 to 07:30 is 9.5 h, about **150–180 generations**, roughly 130,000 trip-drives.
- **The pre-flight's timed generation (5.1, item 6) sets the real count.**

That is a fine-tuning night, not a new network. What it can move reliably are the low-noise traits: weaving,
stop-go and hanging back. Crash rate it can only keep from getting grossly worse (1.1).

---

## 4. Validation and promotion

### 4.1 Targets, paired against g288 on the same code and drives

The app world, `tools/drives.mjs`: 48 drives × 15 min, seeds 101–148, the same seeds for both networks, 12 h each.
g288's reference figures are from the 12-06 table, confirmed above.

| Measure | g288 | Target |
|---|---|---|
| Incidents/h | 3.9 (4.1 here) | Point estimate ≤ g288's on the same drives, and not worse by an exact Poisson test (one-sided p ≥ 0.10). About 48 events each detects a 1.5 × regression with about 80% power. |
| Steering reversals/km | 83 | ≤ 0.85 × g288 (about 71) |
| Throttle reversals/km | 38 | ≤ 0.80 × g288 (about 31) |
| Swerves/km over 6 m/s, front-wheel reversals/km, accel swings/km | 100, 241, 33 (`seen.txt`) | ≤ g288 |
| Standing | 23% | ≤ g288 + 1 point |
| km/h | 21.6 | ≥ g288 − 0.5 |
| Behind the good driver | 231 m/km | ≤ g288 |
| Mean gap behind a standing car | 6.5 m | ≤ 7.5 m |
| Mean headway | 1.55 s | ≤ 1.8 s |
| Waits over 90 s | 0.4/h | ≤ g288 + 0.5/h |
| "Stall: clear road (network)" | 0 | 0 |

### 4.2 The held-out whole-map test (before the gate)

The 128 held-out trips (3.3), paired against g288, must show:

- **Cost per km:** ≤ 0.9 × g288's, with the mean paired difference below −2 SE.
- **Crashes a trip:** ≤ g288's + 0.03.
- **No hot spot:** no zone, street class, tram street, tunnel or viale group of ≥ 10 trips with crashes a trip above
  2 × g288's on the same trips.

### 4.3 The gate before a network replaces `public/brains/milano.json`

1. It passes 4.2.
2. It passes every target in 4.1.
3. **The owner watches it and says yes.**

Until then a candidate only reaches the link as a preview, `public/brains/night1.json` under `?brain=night1`.

On this plan's 16 drives (2.7 h each), g288 beats today's default g24 on every row except standing: 22% against
19%. Its 11 incidents against g24's 19 point the same way but are too few to prove it. So g288 can become the
default now, if he agrees (6.3); the full 12 h gate can confirm it the next morning.

### 4.4 What to show the owner

Show g288 and the candidate side by side (`?brain=g288` and `?brain=night1`), Autopilot, the same three routes,
10 minutes each:

1. **Castello → Duomo:** trams, parked cars, narrow streets.
2. **Stazione Centrale → Porta Venezia:** Via Fabio Filzi, a known crash spot, and wide streets.
3. **Darsena → Sant'Ambrogio:** tight junction turns. Training crashes cluster on trips that have them (1.5).

What to look at:

- weaving past parked cars and side streets;
- pumping the pedals in a moving queue;
- the gap when stopped behind a car (2–6 m is right; 10+ m reads "scared");
- pulling away at green;
- turns across tram tracks.

With it, one table: the 4.1 rows for g288, the candidate and g24. Captions say plainly what improved and what is
only "not worse".

---

## 5. Tonight's run

### 5.1 Code changes, in order

Each item is small and checked before the next.

| # | File | Change | Check | Time |
|---|---|---|---|---|
| 1 | `src/sim/agent.ts` | Counters `steerRev`, `pedalRev` (definitions in 3.2), reset in `start()`. An audit switch `RAY_SCALE` (default 1) multiplies the kerb-ray readings 0–6, for the morning's robustness check, like `NO_CARRAYS`. No behaviour change at the defaults. | `tools/audit/determinism.ts` on g288 is identical before and after. The counts equal `research/driving/plan/trips.ts` on 3 trips. | 20 min |
| 2 | `tools/train-world.ts` | See below. | See below. | 60 min |
| 3 | `tools/train-par.ts` | See below. | See below. | 20 min |
| 4 | `tools/train-par.ts` | `RACE=1`: the racing GA. See below. | See below. | 2 h |
| 5 | `tools/night.mjs` (new) | The launcher. See below. | `start`, `pause`, `resume`, `status` on a POP 16 run. Kill the window and `start` resumes. | 30 min |
| 6 | Pre-flight | One generation at POP 128 with the night's env, timed. Commit headroom ≥ 6 GB (`Get-Counter '\Memory\Committed Bytes','\Memory\Commit Limit'`), otherwise THREADS 6. | | 30 min |

**Item 2, `tools/train-world.ts`:**

- **(a)** `TripScore` and `Result` carry raw sums: lag, crashes, stalls, red, steering work, pedal work, steerRev,
  pedalRev and odometer km (Σ v·dt, restarts included, as `research/driving/plan/trips.ts` counts it). `bank()`
  adds the counters. The merge in `train-par.ts` pools sums, not means.
- **(b)** `SCORE=costkm`: the runner's `f = −cost/km` (3.2), with `KS`, `KT`, `TAU_S`, `TAU_T` from env.
- **(c)** `TRIP_ORIGIN=length`: `trip()` takes its origin from a random directed edge weighted by length.
- **(d)** `RAND_WORLD=1`: per-seed cars, trams and warm-up (3.4), from `new Rng(seed ^ 0x9e3779b9)`.
- **(e)** `freshSet(seed, n)`.
- **Unchanged:** `validationSet()`.

Check:

- With none of the new env set, `determinism.ts` gives bit-identical results.
- `SCORE=costkm` with τ 82 / 35 on g288's 48 validation trips (input-test world, no `RAND_WORLD`) gives
  cost/km 645 ± 1. That is `analyse.mjs`'s figure; g288's own rates 81.0 and 34.7 are under τ, so its penalty is 0.
- The same for in27-s801 gives 1295 ± 1.

**Item 3, `tools/train-par.ts`:**

- `WARM_INIT=1`: the start network plus mutants at σ 0.04 on 20% (replaces line 155).
- The merge of the two halves at line 444 sums the new fields.
- The generation line logs ρs, ρt, crashes a trip and cost/km of the best.

Check: 2 generations at POP 16, TRIPS 4, THREADS 6 run, and the checkpoint resumes. **Items 1–3 alone already allow
the lighter run (5.3).**

**Item 4, `RACE=1`, the racing GA (3.1):**

- the stages, the elites with pooled sums (cap 48), g288 as yardstick (`REF=`) and the crash guard;
- the τ ratchet (`TAU_S_MIN`, `TAU_T_MIN`, step 0.93 every 20 generations);
- rotating validation (`VAL_EVERY=10`, `VAL_TRIPS=48`), the hall of fame by pooled rotating-validation cost, and
  the fixed 48 every 30 generations;
- every piece of new state goes into the checkpoint, and ES stays off.

Check:

- POP 16, 3 generations.
- Kill after generation 2, resume, and generation 3's line matches an uninterrupted run.
- Generation 1 is the same on THREADS 6 and 10.

**Item 5, `tools/night.mjs` (new),** modelled on `tools/input-arms.mjs`:

- `start` opens its own window ("Corso night run") with `tools/keep-awake.ps1`.
- `pause` and `resume` work through `.night-pause`.
- `status` reads `status.json`; `export` writes the top 3 hall-of-fame networks as `cand-{1,2,3}.json`.
- Below-normal priority comes from `os.setPriority`, as `train-full.mjs` does; workers inherit it.
- At start it writes SHA-256 hashes of `src/sim/*.ts`, `tools/train-*.ts`, `tools/score-weights.ts` and
  `public/data/milano.json` to `research/driving/night1/hashes.txt`. It refuses to resume after a change unless
  `FORCE=1`.

**Total about 4.5 h.** For the morning, while the run trains:

- **`tools/audit/heldout.ts`** (3.3, 4.2): 40 min. It logs each crash's kind, its place on the route, and whether it
  lies within 20 m of a bend under 6 m.
- **`tools/audit/viewer.ts`:** gains the measures of `research/driving/plan/view.ts` (throttle reversals by
  situation, swerves, wheel reversals, accel swings): 20 min.
- **`tools/audit/gate.mjs`:** compares two `data-raw/drives/<LABEL>` results against 4.1, with the Poisson test:
  30 min.

### 5.2 The command

The env sits in `tools/night.mjs`. The owner, or the main session, runs `node tools/night.mjs start`, which runs:

```
THREADS=10 START=data-raw/champions/g288-46of48.json REF=data-raw/champions/g288-46of48.json
OUT=research/driving/night1/never-written.json PROMOTE=0 GATE=0 ES_AFTER=100000
MASK_INPUTS=17-26 WARM_INIT=1 RACE=1 SCORE=costkm TRIP_ORIGIN=length RAND_WORLD=1
TRAFFIC=30 TRAMS_TRAIN=6 ALL_TRAFFIC=1 WARMUP=30 TIGHT=0.5
G_CRASH=500 G_STALL=300 G_RED=300 LAG=1 SMOOTH=2 PEDAL=0.5 RISK=0 FAR=0 RESCORE_FAME=0
KS=6 KT=12 TAU_S=82 TAU_T=35 TAU_S_MIN=60 TAU_T_MIN=22
TRIPS=12 ELITES=8 STAGE_TOP=30,8 PROBATION=2 VAL_EVERY=10 VAL_TRIPS=48 HOF=4
CKPT=research/driving/night1/ckpt.json STATUS=research/driving/night1/status.json
STATS_FILE=research/driving/night1/record.json PAUSE_FILE=.night-pause RUN_NAME="Night 1: g288 fine-tune, racing GA, cost per km"
node node_modules/tsx/dist/cli.mjs tools/train-par.ts 200 128 9101   (log tee'd to research/driving/night1/train-log.txt)
```

Why these settings:

- **`RESCORE_FAME=0`:** without it, a resume re-scores the hall of fame and overwrites its pooled scores. The input
  test hit the same class of bug.
- **`OUT` points at a file that does not exist:** so no bar is measured and nothing can be written over the app's
  network.
- **`.night-pause`:** the run has its own pause file. The stale `.train-pause`, `.arms-pause` and `.drives-pause`
  in the project root are not its business.

### 5.3 Fallbacks if the code is not ready by 21:30

**Lighter run (items 1–3 and 5 only).** The same env without `RACE`, `ELITES`, `STAGE_TOP`, `PROBATION`, `REF` and
the ratchet. It uses the existing successive halving (6 + 6 trips), `POP=100 TRIPS=12 VAL_EVERY=6 VAL_TOP=4 HOF=5`,
fixed τ, and the hall of fame on the fixed 48. It is weaker: there is no pooled history, and the final pick must
come from the held-out set.

**Last resort: no code at all, existing tools only.**

- **The score:** graded, with steering and pedal work weighted up. Its Spearman with the app is 0.85 for weaving and
  0.60 for stop-go, but the graded noise drowns most of it (1.1).
- **The first population:** half of it is random brains (`train-par.ts` line 155), which cost the first
  generations.

To run it, open a new PowerShell window yourself (not the app's Terminal tab, which runs about ten times slower,
README) and paste:

```powershell
Set-Location 'D:\v.o-wt\portfolio-projects\milano-drive'
New-Item -ItemType Directory -Force research\driving\night1 | Out-Null
$Host.UI.RawUI.WindowTitle = 'Corso night run (fallback)'
(Get-Process -Id $PID).PriorityClass = 'BelowNormal'   # node and its workers inherit it
New-Item -ItemType File -Force .night-running | Out-Null
Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','tools\keep-awake.ps1','-Flag',(Resolve-Path .night-running).Path
$env:THREADS='10'; $env:START='data-raw/champions/g288-46of48.json'; $env:OUT='research/driving/night1/never-written.json'
$env:PROMOTE='0'; $env:GATE='0'; $env:ES_AFTER='100000'; $env:RESCORE_FAME='0'; $env:MASK_INPUTS='17-26'
$env:TRAFFIC='30'; $env:TRAMS_TRAIN='6'; $env:ALL_TRAFFIC='1'; $env:WARMUP='30'; $env:TIGHT='0.5'
$env:G_CRASH='500'; $env:G_STALL='300'; $env:G_RED='300'; $env:LAG='1'; $env:SMOOTH='4'; $env:PEDAL='2'; $env:RISK='0'; $env:FAR='0'
$env:TRIPS='12'; $env:VAL_EVERY='6'; $env:VAL_TOP='4'; $env:HOF='5'
$env:CKPT='research/driving/night1/ckpt.json'; $env:STATUS='research/driving/night1/status.json'
$env:STATS_FILE='research/driving/night1/record.json'; $env:PAUSE_FILE='.night-pause'
$env:RUN_NAME='Night 1 (fallback): g288 fine-tune, graded, smoothness weighted up'
node node_modules/tsx/dist/cli.mjs tools/train-par.ts 200 100 9101 | Tee-Object -Append research\driving\night1\train-log.txt
```

- **Pause:** `New-Item .night-pause` in the project folder. **Resume:** `Remove-Item .night-pause`.
- **After a crash or reboot:** paste the same block again; `CKPT` resumes it.
- **In the morning:** `Remove-Item .night-running` lets the PC sleep again.

The hall-of-fame pick here comes from the fixed 48 trips, so choose the final network with the held-out set (4.2).
The lighter run is the same block with `SCORE=costkm TRIP_ORIGIN=length RAND_WORLD=1 WARM_INIT=1 KS=6 KT=12 TAU_S=82
TAU_T=35 SMOOTH=2 PEDAL=0.5` added.

### 5.4 Runtime, checkpoints, pause, stop, morning

- **Runtime:** about 190–230 s a generation (the pre-flight measures it), 150–180 generations from 22:00 to 07:30.
  `GENS=200` is only a cap.
- **Checkpoints:** a checkpoint after every generation (`ckpt.json`, written whole then renamed). After a crash or
  reboot, `node tools/night.mjs start` carries on.
- **Pause:** `node tools/night.mjs pause` waits after the running generation (up to about 4 min) and holds 0 CPU.
  `resume` goes on.
- **Stop rule:**
  - pause at 07:30, or at generation 200;
  - stop early if the crash guard has dropped the best elite in 3 rotating-validation rounds running (the limits
    are squeezing safety). Re-run night 2 with KS and KT halved.
  - If Δ(best elite − g288) has not gone below −5% in any 10-generation window by generation 100, the night is a
    null fine-tune. Finish anyway, and still run the morning tests.
- **During the night:** the main session does not edit `src/sim/`, `tools/train-*.ts` or the map. The hashes
  enforce it.

**In the morning (about 1.5 h):**

1. **Read the run.** `node tools/night.mjs status`, then the last 40 lines of `research/driving/night1/train-log.txt`:
   - Δ(best elite − g288) per generation;
   - ρs, ρt and τ;
   - crashes a trip of the elites against g288;
   - the rotating-validation lines every 10 generations.
2. **Export.** `node tools/night.mjs export` writes `cand-1..3.json`.
3. **Held-out.** `npx tsx tools/audit/heldout.ts research/driving/night1/cand-*.json`, with REF g288: about 10 min at
   10 threads. Also the ray-scale check at 0.9 and 1.1.
4. **App gate.** For the best candidate that passes 4.2:
   - `npm run drives:resume`: this clears the stale `.drives-pause`, under which `viewer.ts` and `drives.mjs` hang;
     the input test stays paused by `.arms-pause`.
   - `LABEL=gate-g288 BRAIN=data-raw/champions/g288-46of48.json SEEDS=101-148 MIN=15 JOBS=10 npm run drives`, then
     the same with `LABEL=gate-night1 BRAIN=research/driving/night1/cand-1.json`.
   - `node tools/audit/gate.mjs data-raw/drives/gate-g288 data-raw/drives/gate-night1`.
   - About 25 min.
5. **Preview.** If it passes, it goes on the link as `?brain=night1` for the owner. `milano.json` stays as it is
   until he says yes.
6. **Model card.** Refresh it (`tools/stats/`; every run refreshes it).

**Night 2, decided by the morning:**

| Morning result | Night 2 |
|---|---|
| Passed | The memory arms (2.2), from the night-1 champion. |
| Smoother but incidents only "not worse" | Night 1 continued. If the held-out report (which logs each crash's place on the route) confirms that crashes happen at tight turns, use a junction-heavy trip mix: shorter trips with more such turns put more crash information into each CPU-second. |
| No change in the held-out set | Fewer networks with more trips each (POP 64, 24 trips in stage 1). |

---

## 6. Risks, fallbacks and the owner's decisions

### 6.1 Risks and fallbacks

| Risk | What catches it | Fallback |
|---|---|---|
| Racing code not ready or buggy | Smoke and resume tests (5.1) | Lighter run (5.3) |
| Limits trade safety for smoothness | Crash guard; g288 as yardstick every generation; morning gate | KS and KT halved, night 2 |
| The good driver is wrong at junctions (the scripted one crashes 0.40 a trip), so the lag cost pushes "go" | Crash cost 500 and the crash guard; crash kinds by junction in the held-out report | Lower LAG to 0.7 |
| World or score drift mid-run | Hashes; Δ against g288 in the log | Restart from the checkpoint with `FORCE=1` only if the change is intended |
| PC instability (no page file, earlier resets) | 10 threads, below normal; checkpoint every generation; commit check | THREADS 6 |
| The owner wants the PC | `node tools/night.mjs pause` | |
| Nothing measurable by morning, likeliest for incidents | Morning tests | g288 as default meanwhile (decision 1); night 2 per 5.4 |

**The viali map error.** On Viale Monte Nero, Premuda, Gian Galeazzo and Piave the drivable surface runs 0.4–6.5 m
under the house fronts. **Run tonight on today's map, and make the result robust to it rather than wait:**

- those four viali are 1.6% of the graph's length, 1.9% of training metres and 0.1% of the landmark plans
  (`coverage.txt`);
- the error only lets the side rays read more room there;
- waiting costs a night.

The held-out set carries 8 trips along those viali and reports kerb incidents there apart. After the owner's map fix,
the champion and g288 go through the held-out test and the app gate again on the new map (about 1 h). Retrain only if
kerb crashes there rise against g288's.

### 6.2 What "evolution only" costs (the plan respects it)

Evolution sees one number per trip. Per-trip chaos means crash differences between related networks cannot be
resolved with any affordable number of trips:

- crashes a trip spread by sd 0.21 for one network over 6 trips, against 0.09 between whole networks;
- resolving a 20% difference in crash rate takes several hundred trips per comparison.

Learning from each moment (reinforcement learning with per-step reward) would place the blame on the brake pump or
the late turn itself. That is far more efficient for exactly the owner's complaints.

The plan accepts the limit. Evolution is aimed at what it can see (weaving, stop-go, hanging back), and safety is held
by guards and a large app-world gate. Imitation would have capped at the scripted driver's 0.40 crashes a trip, so
the rejection of imitation costs little today.

### 6.3 Decisions only the owner can make

1. **Make g288 the app default now,** in place of g24. It is measured better on incidents (4.1 against 7.0/h),
   weaving (85 against 114), stop-go (39 against 67) and hanging back (231 against 485 m/km). It stands slightly
   more: 22% against 19%. The incident figures are 11 against 19 events in 2.7 h each: they point the same way but
   prove nothing alone.
2. **Drop the ten inputs added since 11-26 from the driver.** They stay computed for the audits.
3. **The price of a crash against smoothness.** As proposed: a crash costs as much as 500 m behind the good driver.
   At that price, g288's cost is about 38% steering work, 21% crashes, 29% hanging back and 10% pedal work (fresh
   trips). Steering a third less saves about 73 a km, which the score counts as worth one extra crash every 7 km.
   g288 crashes about once every 4 km in training, so that is about 60% more crashes.
   - **What stops such a network:** the app gate (incidents not worse) would reject it. The crash guard only catches
     a doubling.
   - **If he would rather never trade safety for calm:** raise G_CRASH to 1000. The crash share of the cost then
     roughly doubles, and selection gets noisier.
   - **Weaving and stop-go** are capped at g288's level, then squeezed towards 60 and 22 a km. A calmer or brisker
     car is his call.
4. **Fine-tune his "original" (g288) tonight,** not a new network from scratch.
5. **Approve the code changes** in 5.1 (five items and a pre-flight, about 4.5 h) and the overnight run: 10 threads, below normal,
   22:00–07:30. He pauses it with `node tools/night.mjs pause` when he needs the PC.
6. **The map fix after the run,** then the 1 h re-check (6.1).
7. **Night 2's memory test,** if he wants it: smoothing genes (no new neurons) or two previous-action inputs (two
   new input neurons).

---

### Files of this plan

- **Scripts** in `research/driving/plan/`:
  - `view.ts`: a copy of `tools/audit/viewer.ts` without its pause wait, plus breakdowns;
  - `trips.ts`: per-trip numbers in the training world;
  - `run-trips.sh`;
  - `coverage.ts`;
  - `analyse.mjs`.
- **Results** in `research/driving/plan/out/`:
  - `view-*.txt`: app world, 16 drives × 10 min;
  - `jump-timing.txt` and `seen.txt`: 8 drives;
  - `trips-val-*.json`, `trips-fresh-*.json`, `m3-p*.txt`;
  - `coverage.txt`.
- **Re-run the analysis:** `node research/driving/plan/analyse.mjs`.
