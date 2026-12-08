# The driver: what went wrong, and the program for a fully capable one

2026-12-08. One plan, kept current; the owner approves or rejects it.

- **What was touched:** nothing in `src/`, `tools/`, `public/` or `data-raw/` was changed to write it.
- **Where the evidence is:** the measurements are in `research/driving/plan/` (scripts) and
  `research/driving/plan/out/` (results); every figure names its file.
- **History:** the first version, a single fine-tune night, is in `research/driving/plan/PLAN-v1.md`.

## 0. In one page

**The goal.** The most impressive honest portfolio piece: Radu's self-driving-course idea in real Milan. A network
that learns, by evolution alone, to drive the whole map from what a real car's **lidar, camera and sat-nav** give
it. "Fully capable" means passing numeric gates (section 2).

**Where it stands.** Session 1 (stage A) has run since 12-08: `tools/race.ts`, launched by `tools/program.mjs`, output
in `research/driving/session1/`.

| Measure (fresh 96-trip tests, 7.8 h, generation 177) | g288 | Session 1 |
|---|---|---|
| Weaving (steering reversals a km) | 84 | about 55 |
| Stop-go (throttle reversals a km) | 35 | about 31 |
| Crashes a trip | about 0.27 | about level |
| Hanging back | | about level |
| Cost per km | | about 24% lower |

- **At 8.7 h (generation 197):**
  - τ is 57/29;
  - the crash guard has dropped nothing;
  - the last rotating validation (96 new trips) gave weaving 51 against g288's 81, stop-go 30 against 33, and
    crashes 0.14 against 0.22 a trip.
- **Pace:** 160 s a generation, so the 12 h review comes at about generation 270.
- **Not yet built:** the review tools (items 7–10).

**Why the later networks drove worse (section 1).**

1. **Training could not tell good networks from lucky ones.** Over 12 trips, one network's score varies more than
   the spread across all networks on disk.
2. **The scores were blind to weaving and stop-go,** and bred timidity.
3. **The ten inputs added after g288 made it weave.** This is the one controlled test.
4. **Stop-go is learned from a memoryless network** with an instant pedal.

**"Fully capable" (section 2).** Judged once, on a sealed exam: 192 h of app driving and 1536 whole-map trips under
five conditions, on seeds never used for any choice.

| | Gate | g288 now |
|---|---|---|
| The driver's own incidents | ≤ 2.0 an hour: kerb ≤ 0.5, cars ≤ 1.0, trams ≤ 0.3, the rest ≤ 0.25 | 3.8 |
| Weaving / stop-go / hanging back | ≤ 50 / ≤ 20 a km / ≤ 180 m a km | 85 / 36 / 231 |
| Whole-map trips | ≥ 90% arrive without an incident; every stratum above about 82% | 80% |
| Robustness | Rays misread ±10%, traffic 0.5–1.5 ×: crashes rise at most 1.4 × | 1.5 × at dense traffic |
| Honest sensors | Every input is a real sensor's (3.1); no route radar | Uses a route radar (inputs 14–15) |

A capable network passes the exam about 95% of the time. A network 30% worse than an incident gate fails it at least
96% of the time.

**What evolution can reach (2.3).**

- **Weaving and hanging back: on track.** Weaving is already −35% in 8 h.
- **Stop-go: slower** (−10% so far). Stage B's smoothing arm targets it.
- **Robustness: yes,** with varied training.
- **Crashes cut in half: uncertain.** The safety work runs in this order:
  1. an incident audit: was each crash visible in the inputs 1.5 s before?
  2. fix the unavoidable ones at the source (sensors, world realism, sim bugs);
  3. deep evaluation in stage C.

  If it still stalls, the owner chooses: more time, a disclosed emergency brake in the car (like real automatic
  braking), or per-step learning.

**The program (section 5).** It runs around the clock; the owner pauses and resumes it himself. A review every 12 h of
training applies explicit rules.

| Stage | Training hours | What |
|---|---|---|
| A | 12–24 (running) | Smooth and confident, from g288 |
| Checks before B | | The incident audit (item 10) and a tram brake check (item 16) |
| B | 12 | Three arms: control, output smoothing, honest sensors (rear and side lidar with earlier readings, camera line of sight, sat-nav track crossings), on trips weighted toward turns across tram tracks |
| C | 24–36 | Safety: fixes from the audit, then deep evaluation |
| D | 12 | Robustness, on the corrected map |
| Exam | About 1.5 | Sealed; then he watches it next to g288 |

Expected: 60–84 h of training, about 3–4 days; the cap is 7 days.

**Compute (4.5).** All 12 threads at normal priority, about 0.22 s a trip. The GPU cannot help. The laptops are worth
at most one optional arm on the XPS.

**Decisions (7.3).**

- **Settled by the owner:**
  - evolution only;
  - the whole desktop, around the clock, paused only by him;
  - at least 12 h before judging session 1;
  - the real-sensor rule and the final sensor set;
  - input 26 stays out;
  - stage B's tram work and the tram realism check;
  - the safety order;
  - the perception view and the Model card sensor list.
- **Settled in practice** (session 1 runs with them): start from g288, crash price 1000, the 17 inputs.
- **Open for him:**
  - make g288 the app default now;
  - when the viali map fix lands;
  - whether world work joins only at reviews;
  - the optional XPS arm;
  - if safety stalls, which of the three options.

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

## 2. "Fully capable" in numbers: the capability gates

### 2.1 Reference points

**g288 in the app world.** 16 drives × 10 min, seeds 21–36 (`plan/out/view-g288-46of48.txt`):

| | g288 |
|---|---|
| Incidents | 4.1/h: kerb 1.5, traffic car 1.9, tram 0.4 (the driver's own: 3.8), plus a 90 s wait 0.4 (the world's jams) |
| Steering reversals | 85.5/km |
| Throttle reversals | 39/km (35.7 while moving) |
| Swerves over 6 m/s | 100/km (`seen.txt`) |
| Behind the good driver | 231 m/km |
| Standing | 22% |
| Speed | 21.7 km/h |
| Gap behind a standing car | 6.5 m |
| Headway | 1.55 s |

**g288 in the training world.** 96 fresh trips, paired (`trips-fresh-g288.json`): 80% arrive without an incident
(77/96), 0.23 crashes a trip, 83 steering and 34.5 throttle reversals a km, 168 m/km behind the good driver.

**g288's robustness.** The same 96 trips (`plan/out/m5-*.txt`):

| Condition | Clean arrivals | Crashes | Steering rev/km |
|---|---|---|---|
| Nominal | 77 | 22 | 83 |
| Rays read 0.9 × the true distance | 82 | 16 | 71 |
| Rays read 1.1 × | 75 | 24 | 86 |
| 15 cars within 260 m (half density) | 77 | 21 | 77 |
| 45 cars (1.5 × density) | 72 | 33 (+50%) | 91 |

**The scripted good driver.** Pure pursuit plus the reference pedals, on the same 96 trips (`m5-ref.txt`): 73/96
clean, 0.28 crashes a trip, 3 steering and 13 throttle reversals a km, 38 m/km behind its own reference. It is
smooth, but it is not safe.

**A good human driver** (reasoning, not measured):

- **Incidents:** no kerb, parked-car or red-light incidents, and car or tram contacts very rarely. Real urban drivers
  go about 10^5 km between crashes. Here, allowing for the sim's own world, about 0.3 an hour at most.
- **Weaving:** a few deliberate steering reversals a km (S-bends, lane changes), about 10–20 at this counter's
  threshold.
- **Stop-go:** about 10–15 throttle reversals a km, like the scripted driver.
- **Following:** 2–3 m behind a standing car and 1.3–2 s headway.
- **Speed:** close to the 50 km/h limit on a clear street.

**What a viewer sees.** The chance he sees an incident while watching 10 minutes is 1 − e^(−rate/6):

| Rate | Chance of an incident in 10 min |
|---|---|
| g288's 4.1/h | 50% |
| 2.0/h | 28% |
| 1.0/h | 15% |
| 0.3/h | 5% |

### 2.2 The gates

**Three kinds of figure:**

- **Hard gate:** must pass for "fully capable".
- **Target:** pursued while reviews keep showing improvement, never required.
- **Ship gate:** "better than g288 in every way". A network that passes it may go on the link as a preview.

**Two separate test sets, so the verdict is not decided by the choices:**

- **The selection set**, used at every 12 h review to pick candidates and decide the base:
  - 48 h of app driving (192 drives × 15 min, seeds 201–392);
  - 768 whole-map trips (seed 777777; 2400 in stage C).

  It is reused at every review, so it can be overfitted a little.
- **The sealed exam**, run only for a candidate the selection set says may pass everything:
  - 192 h of app driving: 768 drives × 15 min, a fresh seed block for each attempt (`20000 + 1000 × attempt + 1…768`);
  - 1536 whole-map trips: a fresh trip seed per attempt (`5000000 + attempt`), stratified;
  - the same 1536 under four perturbations;
  - an avoidability audit of every incident (6.2, item 10).

  Each exam attempt costs about 90 min of desktop and is used for nothing else. The exam's pass rules below are what
  decide R1.

**A. The driver's own incidents, per hour of app driving.**

- **Counted:** crashes (kerb, traffic car, tram, parked car), red lights, getting lost, and "stall: clear road
  (network)".
- **Not counted:** waits over 90 s and stalls where nothing round the car moves. These are the world's jams, gated
  separately in B.
- **The rule:** pass if the exam's observed rate is at or under the gate (192 h, `plan/out/gate-power.txt`).

| Kind, per hour | g288 | Ship gate | Hard gate | Error rates | Target (human-like) |
|---|---|---|---|---|---|
| All the driver's own | 3.8 | ≤ g288 (exact Poisson, one-sided p ≥ 0.10) | **≤ 2.0** | A network at 1.4 passes about 100%; at 2.6, about 0% | ≤ 0.3 |
| Kerb | 1.5 | ≤ g288 | **≤ 0.5** | At 0.35: 99.96%; at 0.65: 0.4% | 0 |
| Traffic car | 1.9 | ≤ g288 | **≤ 1.0** | At 0.7: about 100%; at 1.3: about 0% | ≤ 0.2 |
| Tram | 0.4 | ≤ g288 | **≤ 0.3** | At 0.21: 99.5%; at 0.39: 1.9% | ≤ 0.1 |
| Parked + red + lost + network stalls | 0 | ≤ 0.25 | **≤ 0.25** | At 0.175: 99.3%; at 0.325: 3.5% | 0 |

At these sizes, 192 h of driving holds 270–380 incidents for a network near the total gate. Each kind gets
40–190 events, except the rare group, which pools its kinds to reach 34–62.

**B. How it drives**, from the same 192 h. The rates rest on thousands of events, so the rule "observed at or
beyond the gate" errs only for a network within a few percent of it.

| Measure | g288 | Ship gate | Hard gate | Target |
|---|---|---|---|---|
| Steering reversals/km | 85.5 | ≤ 0.85 × g288 | **≤ 50** | ≤ 20 |
| Throttle reversals/km, moving | 35.7 | ≤ 0.80 × g288 | **≤ 20** | ≤ 13 |
| Swerves/km over 6 m/s | 100 | ≤ g288 | **≤ 70** | ≤ 40 |
| Behind the good driver, m/km | 231 | ≤ g288 | **≤ 180** | ≤ 100 |
| Mean gap behind a standing car | 6.5 m | ≤ 7.5 m | **3–7 m** | 2–4 m |
| Mean headway behind a moving car | 1.55 s | ≤ 1.8 s | **1.2–2.0 s** | 1.3–1.8 s |
| Standing | 22% | ≤ g288 + 1 point | **≤ 23%** | ≤ 18% |
| km/h | 21.7 | ≥ g288 − 0.5 | **≥ 21** | ≥ 23 |
| Clear straight street, km/h | 46.6 | ≥ 45 | **≥ 45** | ≥ 47 |
| Waits over 90 s (the world's jams, for reference) | 0.4/h | ≤ g288 + 0.5 | **≤ 0.5/h** | ≤ 0.2/h |

**C. Whole-map trips** (training world, the exam's 1536 sealed trips, `tools/audit/heldout.ts`, item 7). Six strata
of 256 each:

1. grid trips over the whole map, origins weighted by street length;
2. one-way tram streets;
3. two or more bends under 6 m;
4. dense, at 45 cars within 260 m;
5. light, at 15 cars;
6. the outer band, the viali and tunnels.

| Measure | g288 | Ship gate | Hard gate (rule) | Error rates | Target |
|---|---|---|---|---|---|
| Clean arrivals, overall | 80% | ≥ g288 | **≥ 90%**, observed on 1536 | A network at 93% passes about 100%; at 87%, 0.01% | ≥ 97% |
| Clean arrivals, each stratum | dense 75% (96 trips) | ≥ g288 − 3 pts | **true ≥ 85%: pass if observed ≥ 82% on 256** | At 88% in every stratum: 98.8% all six; a stratum at 79% fails 87% of the time | ≥ 93% |
| Crashes a trip | 0.23 | ≤ g288 | **≤ 0.10** | | ≤ 0.03 |
| Red lights a trip | 0.01 | ≤ g288 | **≤ 0.005** | | 0 |

**D. Robustness.** The 1536 trips under each condition, paired with the network's own nominal run:

- rays reading 0.9 × the distance;
- rays reading 1.1 ×;
- 15 cars;
- 45 cars.

| Measure | g288 (96 trips each) | Hard gate (rule) | Error rates | Target |
|---|---|---|---|---|
| Crashes under each condition ÷ nominal | 0.73, 1.09, 0.95, **1.50** | **≤ 1.4 in all four** | A truly robust network (1.0) passes all four 98%; one at 1.8 passes a condition 1% | ≤ 1.1 |
| Clean arrivals under each condition | nominal − 5 pts at 45 cars | **≥ nominal − 5 pts** | | ≥ nominal − 2 |
| Steering reversals under each condition ÷ nominal | ≤ 1.10 | **≤ 1.15** | | ≤ 1.05 |

**Joint chance.** A capable network (70% of every incident gate, 3 points above the arrival gates, truly robust)
passes the whole exam about 95% of the time (`gate-power.txt`, last line). With a failed attempt, the exam is re-run once on a fresh seed block.
A second fail sends it back to training.

**E. Honest sensors** (a requirement, not a statistic): every live input is one of the sensors in 3.1. The route
radar (inputs 14–15) and inputs 17–26 are masked. The Model card lists each input with its real-world sensor.

**The decision.** It is fully capable when it passes every hard gate in A–E in one sealed exam. Then the owner watches
it (5.4).

### 2.3 What evolution can and cannot be expected to reach

| Gate | Expected? | Evidence |
|---|---|---|
| Weaving ≤ 50, swerves ≤ 70 | **On track** | Session 1: 84 → about 55 a km on fresh trips in 7.8 h, and 51 in the last rotating validation (`session1/train-log.txt`). The signal is precise: sd 5.5 a km over 12 trips. |
| Stop-go ≤ 20 | **Uncertain without memory** | Session 1: 35 → about 31 in 7.8 h, only −10%. Stage B's output-smoothing arm (3.2) attacks the dithering directly; the scripted pedals reach 13. |
| Hanging back ≤ 180, gaps, headway | **Likely** | Level with g288 so far. The lag is in the score (sd 32 over 12 trips), and g288's family spans 139–233 m a km. |
| Robustness | **Yes, stage D** | g288 fails only at 1.5 × density, outside its training. Varied density in training puts it inside. |
| Kerb ≤ 0.5/h, parked, red | **Probably** | Kerb crashes are partly the world: lane lines near kerbs, the viali surface error. They need slower turns (evolvable) and the map fix. Parked and red are about 0 for g288. |
| Cars ≤ 1.0/h, trams ≤ 0.3/h, clean arrivals ≥ 90% | **Uncertain: the hard part** | See below. |
| Honest sensors | **Likely, with a fallback** | The route radar (14–15) must give way to the forward lidar ray and its earlier reading (3.1). If following breaks, a front radar is the honest fallback. |
| Human-level targets (incidents ≤ 0.3/h) | **Not expected** | Same evidence as the crash row; it would need more than evolution. |

**Cars, trams and clean arrivals: the evidence.**

- **Against:**
  - one network's crashes a trip vary by sd 0.11 over 24 trips while whole networks differ by 0.09, so a 20%
    difference needs several hundred trips per comparison;
  - no network on disk is below about 0.15 a trip, and session 1 is level with g288 so far;
  - the 1400- and 896-generation runs plateaued;
  - the scripted driver crashes 0.28 a trip.
- **For:** 17 of 20 collisions had the other car in view 2–3 s before (README "Training v2"), so most are avoidable
  from what the network sees.

**Tram crashes have three known causes.** None is fixed by more evolution alone.

1. **Turning across the tracks on the same green.** Trams share the green of the street they run along, and the
   tram has priority.
2. **A tram coming from behind on a median line.** No forward ray sees it.
3. **Track crossings without lights.**

On top of those, the forward rays see a fast crossing tram only about 0.3 s before impact (`agent.ts`, comment on
input 26). Stage B's sensor arm addresses this with rear and side lidar and the track-crossing input from the map. It
trains on trips weighted toward turns across tracks.

**The surrogate I checked.** "Danger time", seconds under 0.7 s headway or closing fast (`Agent.risk`), ranks
networks against app incidents at only 0.60, about the same as the crash count itself (`plan/surrogate.mjs`). It is
noisy too (cv 40% over 12 trips), so it does not shortcut the crash problem.

### 2.4 Safety: the order of work, and what if a gate stays out of reach

**Within evolution only, in this order:**

1. **The incident audit** (item 10, the top-priority tool). For each crash of the session-1 best and of g288: was
   the obstacle visible in the inputs 1.5 s before? Each crash is sorted three ways:
   - visible now;
   - visible only to the stage-B sensors (rear and side lidar, track-crossing map);
   - not visible at all (a sim bug or unrealistic world behaviour).
2. **Fix the unavoidable ones at the source.**
   - **Sensors:** the stage-B set (3.1).
   - **World realism:** the tram brake check (item 16); traffic that cuts in with no warning.
   - **The map:** the viali surface error; lane lines at kerb hot spots.
   - **Sim bugs** the audit finds.

   Each change joins at a review (R8).
3. **Stage C's deep evaluation** (4.4): fewer networks, many more trips each, weighted toward junction turns and
   track crossings.

**If it still stalls (R6), the owner chooses:**

4. **More time.**
5. **A disclosed emergency brake in the car.** It is rule-based, like real automatic braking: it brakes when a
   collision is due within about 1 s. The network still drives; the brake catches what it misses, and the Model card
   says so.
6. **Per-step learning:** learning from each moment rather than one number a trip. It is outside "evolution only".

---

## 3. The model

### 3.1 The input rule and the sensor set (settled by the owner, 12-08)

**The rule:** the car knows only what a real car's sensors and a sat-nav would give it. Every input has a real-world
sensor, the Model card lists it, and the perception view draws it (3.4).

| Sensor | Inputs | In session 1 | For the final network (stage B on) |
|---|---|---|---|
| **Lidar** | Rays 0–6, front −75° to +75°: distance to kerbs, cars, trams, parked cars | In use | **Add rear and side rays:** ±105°, ±135° and 180°, 5 more. **Add, for every ray, its reading 0.3 s earlier.** The network works out closing speed itself, as lidar tracking does. |
| **Camera** | Stop ahead (12) and brake need (13): red lights and stop signs | In use. The stop line enters at 45 m, already inside a 60–80 m camera range | **Add line of sight.** A tram between the car and the signal head hides it. While hidden, the input keeps the last state seen, as a driver remembers the light was red. The sat-nav keeps the stop line's distance. Lidar cannot read colours, so the lights need the camera. |
| **Sat-nav** | Aim near and far (8, 9), lane offset (10), arrival (11), bend ahead (16) | In use | **Add the distance to where the route next crosses tram tracks,** within 60 m. |
| **Speedometer** | Speed (7) | In use | No change |
| **The car ahead** | Lead gap (14) and closing speed (15) | In use (g288 relies on them) | **Removed.** They measure along the route through bends and hand over closing speed, which no sensor does. The forward lidar ray and its earlier reading replace them. Inputs 14–15 fade to zero over about 60 generations in stage B, so the network learns the change. **Fallback,** only if following breaks: a front radar (gap and closing speed in a narrow forward cone), which real cars have. |

**Never given:** tram arrival times, anything beyond the sensors, other vehicles' intentions, signal timing, or
seeing through objects.

- **Inputs 17–26 stay out** (corridor, car-only rays, crossing hazard).
- **Input 26 is not revived:** no sensor tells when a vehicle will reach your path.

**In numbers.**

- **The final input set:** 12 rays × 2 (now and 0.3 s earlier) + camera 2 + sat-nav 6 + speed 1 = **33 live
  inputs.**
- **The file layout:** positions 0–26 stay as they are, so every older network still loads. The new inputs take
  27–44.
- **Starting point:** the session-1 champion, widened without loss. New inputs start at zero weight, and the faded
  ones end masked.

**Why "0.3 s earlier" rather than the previous step.** At 30 steps a second, one step's change is about 1% of a ray's
length even when closing at 10 m/s: too small to learn from reliably. 0.3 s, about one lidar frame, gives 3 m. 0.1 s
is the variant if 0.3 s reacts too late.

**The risk:** new ray inputs made the car weave before (1.3). The rear and side rays see passing traffic. So the arm
is judged on weaving as much as on trams, and its new weights start at zero.

### 3.2 Memory

- **Stage A (running):** none.
- **The lidar's earlier readings** give the sensor arm its sense of motion (3.1).
- **Stage B, arm b1: evolved output smoothing.** Two genes per network, `out = α·previous + (1 − α)·net`, one for
  steering and one for the pedal.
  - They are stored in the network file, not the car.
  - They start at α = 0, exactly the parent.
  - Older networks load with α = 0 and drive as before.
  - Stop-go moved least in session 1, so this arm targets it.
- **Hidden recurrence: no.** It would add 576 weights under this much noise.

### 3.3 Size and outputs

- **Size:** 24 hidden tanh neurons, 2 outputs (steer, pedal), as g288. Nothing suggests 24 neurons limit it (1.8).
- **Steering:** the car keeps its 2.4 rad/s wheel slew limit.
- **Filters:** any new filter lives in the network file, not the car. The car is shared physics.

### 3.4 Presentation (settled)

The app's perception view draws exactly these sensors, live:

- every lidar ray and its change;
- the camera's view of the light, and when a tram hides it;
- the sat-nav route and the track crossing ahead;
- a tram spotted behind.

A viewer sees that the car drives from its sensors. The Model card lists every input with its real-world sensor
(items 21–22).

---

## 4. The learning approach (neuro-evolution only)

### 4.1 The algorithm: a racing GA with re-evaluated elites

It is the same family as the original build: elitism, tournaments, Gaussian mutation.

**Other algorithms considered:**

- **OpenAI-ES:** it drifted under this noise in v2 (1.6).
- **CMA-ES:** it needs uncertainty handling under this noise.
- **NEAT:** there is no case for topology search here.

**One generation of stage A** (128 networks: 8 elites and 120 children):

1. **Trips.** 12 fresh trips. Every network drives the same trips, traffic seeds and world settings (common random
   numbers).
2. **Stage 1.** The 120 children drive trips 1–4.
3. **Stage 2.** The best 30 drive trips 5–8.
4. **Stage 3.** The best 8 drive trips 9–12.
5. **Elites.** They drive all 12 every generation and keep pooled sums over their last ≤ 96 trips.
6. **Probation.** Up to 2 stage-3 children that beat the worst elite enter probation. A child must beat that elite
   again on the next generation's 12 trips (paired) before it replaces it. The best of 120, judged on the trips it
   was picked on, mostly wins by luck.

   **Seen in session 1:** probation passed in 129 of 197 generations, so the elites churn. From stage B, a child must
   be ahead over 24 paired trips by more than 1 SE (item 17).
7. **Yardsticks.** g288 drives every generation and is never dropped. From stage B, so does the current base. The log
   carries Δ(best elite − yardstick) on the same trips.
8. **Crash guard.** It runs every 10 generations on each elite with ≥ 36 pooled trips. Given the joint crash count
   with g288 on the same trips, the elite's share is Binomial(n, ½) if both are equally safe. The elite is dropped
   at one-sided p < 0.02.
   - **False alarms:** about 1% (simulated: 1.2% at 36 trips, 1.1% at 48).
   - **Power:** it catches a true doubling 27–38% of the time at 36–48 trips, more as the pools deepen to 96.
9. **Next generation.** Parents come from tournaments of 4 among the stage-2 survivors and the elites. The 120
   children are:
   - 75% fine: σ 0.04 on 20% of the weights;
   - 20% explore: σ 0.12 on 20%;
   - 5% crossover, then fine.

   There are no jumps. Masked inputs stay zero.
10. **First population.** g288 plus 127 fine mutants, with no random brains.

Stages B and C reuse it with other sizes (section 5).

### 4.2 The score: cost per km against the good driver, with limits on weaving and stop-go

Pooled over all the trips a network drove (sums first, then divided; lower is better):

```
cost/km = ( lag_m + G_CRASH·crashes + 300·stalls + 300·red + 2·steer_work + 0.5·pedal_work ) / km_driven
        + 6 · max(0, ρs − τs) + 12 · max(0, ρt − τt)
G_CRASH = 1000 (recommended, decision 3; 500 was the first version's)
km_driven = the odometer (Σ v·dt, restarts included)
ρs = steering reversals a km: |steer| > 0.2 changes sign, at over 2 m/s (the viewer's definition)
ρt = throttle reversals a km: |pedal| > 0.3 changes sign, while moving at ≥ 0.3 m/s
τs, τt: 82 and 35 at the start (g288's own: 81.0 and 34.7 on the validation trips). Every 20 generations,
        τ ← max(floor, min(τ, 1.02 × the elites' pooled median)). τ only follows smoothness the elites have actually
        reached, so it never steps on its own. Steering and pedal work keep a steady pull below τ.
        The floors are the hard gates: 50 and 20.
```

**Why this score:**

- **It ranks like the app.** On the 48 validation trips at crash price 1000, its Spearman correlation with the app
  world is 0.95 for weaving, 0.71 for stop-go and 0.41 for hanging back (at 500: 0.94, 0.76, 0.48). It ranks the
  three v2 networks last (`plan/out/analyse-crash1000.txt`).
- **It cannot rank incidents (0.26 at 1000, 0.19 at 500);** neither can any score on 48 trips. Safety is held by the
  crash price, the guard, the deep stage C and the sealed exam.
- **No credit for distance or arrival.** Those mostly measure the luck of lights and queues. The lag against the
  good driver in the same situation measures pace without that luck.

**What the crash price does.** For g288 on the fresh trips, measured (`analyse-crash1000.txt`):

| Part | Share at 500 | Share at 1000 |
|---|---|---|
| Steering work | 38% | about 31% |
| Hanging back | 29% | about 24% |
| Crashes | 21% | **35%** |
| Pedal work | 10% | about 8% |

At 500, steering a third less (−73 a km) is worth one more crash every 7 km, about 60% more crashes for g288. At 1000
it is worth one every 14 km, about 30%, and the hard incident gates refuse that trade at the exam anyway.

**The price is noise.** For g288, the cost's cv goes from 17% to 23% over 12 trips and from 13% to 18% over 24. The
spread inside g288's family without the limits goes from sd 45 to 71: crash differences become visible, but they are
mostly noise at 48 trips. The deeper elite pools (96, then 192) absorb this.

Check for item 2 (measured): g288's cost on its 48 validation trips is 645 at 500 and 836 at 1000.

### 4.3 Evaluation design

- **Trips per network:** 4, 8 or 12 by stage. Elites pool up to 96; finalists in stage C reach 80 per generation and
  192 pooled.
- **Rotating validation:** every 10 generations, 96 never-seen trips (seed 900000 + generation). The top 4 elites, the
  hall of fame (4) and the yardsticks drive them, paired. The hall of fame keeps pooled rotating-validation cost.
- **The fixed 48:** logged every 30 generations, for continuity only.
- **The selection set (2.2):** 48 h of app driving and 768 whole-map trips (2400 in stage C). It is run at the end of
  every 12 h review for the candidates, the base and g288 (cached), and decides R2–R5. It is never used inside a run.
- **The sealed exam (2.2):** 192 h of app driving, 1536 stratified trips and 4 × 1536 perturbed trips, on fresh seeds
  per attempt. It is run only for a candidate whose selection-set figures pass every gate, and it decides R1.
- **Rank checks:** before the run, done here (Spearman, 1.2 and 4.2). At every review, the selection set's trip
  ranking is compared with its app ranking for the candidates and g288.
- **Common random numbers:** every network of a generation shares trips, traffic seeds and randomised world settings
  (all derived from the trip seed).

### 4.4 Where the extra compute goes, by the noise figures

For one network (g288, fresh trips), each signal's sd over k trips, against the true spread inside g288's family
(the 8 networks with 17 inputs, 48 trips each):

| Signal | 12 trips | 48 trips | 96 trips | 192 trips | Family spread | S/N at 12 | S/N at 96 |
|---|---|---|---|---|---|---|---|
| Steering rev/km | 5.5 | 2.7 | 1.9 | 1.3 | 8.1 | 1.5 | 4.3 |
| Throttle rev/km | 3.6 | 1.8 | 1.3 | 0.9 | 3.2 | 0.9 | 2.5 |
| Lag m/km | 32 | 18 | 13 | 9 | 34 | 1.1 | 2.6 |
| Crashes a trip (a 20% difference = 0.046) | 0.15 | 0.075 | 0.053 | 0.037 | none measurable | 0.3 | 0.9 (1.2 at 192) |

(`analyse.mjs` and `surrogate.mjs`; 48+ trips by √k scaling from the measured 6/12/24.)

**So depth buys the most:** more trips for the few networks that might become elites. A bigger population mainly
adds proposals.

- **Stage A:** the extra threads go to depth. Elites pool to 96 and rotating validation is 96 trips. The population
  stays 128.
- **Stage B:** three arms in parallel, 4 threads each. The arms change the mechanism (sensors, memory), so they should
  differ by more than a family spread in reversals. That is visible at 48–96 trips. The selection set (768 trips,
  48 h of app driving) judges the arms on reversals and following. Tram crashes are judged per km of track crossed,
  on trips weighted toward track crossings, and only large differences count.
- **Stage C:** fewer networks (64), finalists 80 trips a generation, elites 192 pooled, junction-heavy trips. Only
  that depth makes a 20–30% crash difference visible (S/N about 1.2 at 192).

**Junction-heavy trips (an estimate, checked in the first hour of stage C).** Crashes cluster on trips with bends
under 6 m (0.50 against 0.08 a trip, 1.5). Trips of 400–900 m with at least two such bends should give about 1.5 ×
the crash information per CPU-second.

### 4.5 Compute: the whole desktop

**Measured on 12-08** (`plan/out/timing-log.txt`): one generation of 128 networks × 12 trips, graded, in the full
world from g288 mutants.

- 11 workers plus the main thread (all 12 threads at 97.7%), normal priority: **1152 trip-drives in 253 s**.
- That is 0.22 s each, 4.55 a second: **about 180,000–196,000 per 12 h of training** (after warm-up overhead), about
  360,000–393,000 a day around the clock.
  Each 12 h review costs about 21–36 min of the whole machine, 3–5%.
- Nothing was promoted; the run wrote only to `plan/out/`.

**Memory.**

- The run commits about 3.7 GB (measured: 3.6 GB private with 11 workers).
- At the start of the measurement, other work held 24.8 of 31.9 GB, so the headroom after starting was about 4.3 GB.
- **Start only with ≥ 6 GB free** (about 25.9 GB committed or less). Otherwise use 8 workers, which commit about
  2.7 GB.

**`train-par.ts` caps workers at 11** (CPU count − 1). The main thread takes the 12th. A 12th worker on 6 cores with
SMT would add only a few percent, so leave it.

**The GPU cannot help.** Each trip is a branchy, step-by-step simulation in JavaScript: about 30 traffic cars with
junction logic, trams, actuated signals, ray casts on a 0.5 m raster, obstacle grids. The network is
27 → 24 → 2, about 700 multiply-adds a step, under a microsecond. Moving the network to the GPU saves nothing. Moving
the world means rewriting `src/sim/` (`traffic.ts` 932 lines, `trams.ts` 718, `world.ts` 627, `signals.ts` 430 and
more) as GPU compute, with exact determinism at risk. That is weeks of work. Drop it.

**The laptops** (memory note `facet-laptop-rigs`):

| | XPS 9570 (i7-8750H, 6c/12t, 16 GB) | Dell 5430 (i5-1245U, 15 W, 7.7 GB) |
|---|---|---|
| Throughput against the desktop (estimate) | About 60–70% when cool | About 35–45% |
| Problems | Shared with the FACET work (Blender, captures); has dropped off the network asleep | Often on battery; little memory; shared |

- **Distributed evaluation** (laptops evaluate batches for the desktop's generations): about a day of work. It needs
  a worker server held in an SSH session (Windows kills children at session end), identical Node versions for
  bit-identical results (desktop v24.21.0), and straggler and failure handling. The gain is +50–100%, but only while
  both laptops are free, and a dropped laptop stalls a generation unless batches time out. **Not worth it now.**
- **An independent arm on the XPS:** about 1.5–2 h. Copy `src/`, `tools/`, `public/data/` and `node_modules/`, run a
  `train-par.ts` arm inside a held SSH session, pull the checkpoint at the review. There is no protocol and the
  desktop's run is untouched. **Optional from stage B,** when the owner and the FACET work don't need the XPS.
- **The Dell:** no.

---

## 5. The program: continuous, with check-ins and 12 h reviews

**How it runs.** Training runs around the clock, across nights and days, with no clock-based pauses.

- **The owner pauses and resumes himself:** `node tools/program.mjs pause` and `resume`.
- **All time below is training hours**, the sum of generation times, so his pauses don't count.
- **The keep-awake** stays on from the start until the program ends.
- **The program ends** only on R1 (the sealed exam passes), on R6 (a stall, or 7 days of training), or on a broken
  run that cannot be resumed.

### 5.1 Stages

| Stage | Length (training hours) | Starts from | Goal | Settings beyond 4.1–4.2 | Judged on |
|---|---|---|---|---|---|
| **A. Smooth and confident** (running since 12-08) | 12, 24 if still improving | g288 | Gates B; incidents not worse | 128 networks; stages 4/4/4 trips; elites pooled to 96; crash price 1000; density 0.7–1.3 ×; trips over the whole map. Measured: about 160 s a generation, **about 270 generations per 12 h** | Weaving, stop-go, lag (48 h of app driving); incidents |
| **Checks before B** | Beside the A review, no training change | | Know what is avoidable | Incident audit (item 10) on A's best and g288; tram brake check (item 16), and the fix if needed | Share of crashes visible now / visible to the new sensors / not visible |
| **B. Sensors and memory** | 12 | A's base, widened without loss | Honest sensors without losing smoothness or safety; pick the memory | Three arms, 4 workers each, 64 networks, about 140 generations each. **b0:** control (A continued, old inputs). **b1:** output-smoothing genes. **b2:** the honest sensor set of 3.1 (rear and side lidar, earlier readings, camera line of sight, track crossing, inputs 14–15 fading out), half its trips weighted toward turns across tram tracks. **b2r** (front radar instead of fading 14–15) only if b2 can't follow cars. Optional **b3** on the XPS: b2 plus smoothing. | **b2:** tram crashes per km of track crossed; weaving (no more than b0 + 5%); car following (gap, headway, car crashes not worse than b0). **b1:** stop-go. The winners combine in C: honest sensors always, smoothing if b1 won. |
| **C. Safety** | 24–36 | B's combined winner | Gates A and C | Fixes from the audit first (R8), then 64 networks; stages 8/24/48 trips (finalists 80 a generation); elites pooled to 192; 60% of trips junction-heavy or crossing tram tracks; crash guard; crash price 1000, raised to 1500 if incidents stall. About 300 s a generation, about 140 per 12 h. | Incidents by kind (48 h of app driving); crashes a trip on 2400 trips |
| **D. Robustness and polish** | 12, on the corrected map | C's base | Gates D, all others kept | Density 0.5–1.5 ×, ray scale 0.9–1.1 per trip, whole map, limits at the floors | Robustness sweeps plus every other gate |
| **Exam** | About 1.5 | When the selection set shows every gate passed, at the latest after D | All hard gates, the honest-sensor rule included | Sealed: 192 h of app driving, 1536 trips × 5 conditions, avoidability audit, fresh seeds per attempt | 2.2 |

**Expected length: 60–84 h of training, about 3–4 days around the clock.** The cap is 7 days (168 h) of training;
then the best network and its gate results go to the owner (R6).

Stage switches and world changes (R8) happen only at a review. The trainer restarts from the base with the next
stage's settings, about 10 min.

### 5.2 Check-ins and reviews

**Check-ins: every 40 generations (about 2 h in stage A), read-only.** Training never stops for them.
Today `node tools/program.mjs watch` and `research/driving/session1/train-log.txt` show it; check-in files come with
item 5b. From the trainer's own log and status:

- generation, s a generation, training hours, pauses so far, commit headroom;
- Δ cost per km of the best elite against g288 on the same trips: the mean of the last 10 generations ± SE;
- the elites' pooled steering and throttle reversals a km and lag a km, against g288's on the same trips (the raw
  rates: the progress signal), and τ;
- the elites' crashes a trip against g288's on the same trips, and the crash guard's drops;
- rotating validation (every 10 generations, 96 fresh trips): the hall of fame against g288, paired;
- the S0 checks: no NaN, checkpoints written, no restarts.

**What "on track" looks like at the check-ins of session 1.**

| By generation | On track |
|---|---|
| 40 (about 2 h) | Elites' pooled ρs and ρt no more than 2% over g288's on the same trips; crashes a trip within ±30% of g288's |
| 120 (about 6 h) | Elites' pooled ρs or ρt (≥ 96 trips) at least 5% under g288's on the same trips; lag not above g288's; crashes within ±30% |
| 200 (about 10 h) | Reversal rates 10–25% under g288's, lag at or under, crashes still within ±30% |

All three use raw pooled rates against g288 on the same trips, not τ or the cost: τ starts at g288's own rates.

None of these stops the run (S0 aside). They only tell the owner how it is going.

**Reviews: at every 12 h of training, the full selection-set evaluation, beside the running trainer.**

- **What runs:** the launcher exports the top 3 of the hall of fame (pooled rotating-validation cost), then the
  evaluator:
  - 768 whole-map trips (2400 in stage C) for the 3 candidates and the base;
  - 48 h of app driving (192 drives × 15 min, seeds 201–392) for the best candidate and the base.

  g288's figures are cached.
- **Can it run without stopping training? Yes,** in stages A, C and D. The work, from the measured 0.22 s a trip
  and about 52 s per 15 min app drive:

  | Review | Work, whole machine |
  |---|---|
  | First (3 × 768 trips plus one 48 h app set) | About 21 min |
  | Later ones (with the base) | About 36 min |
  | Stage C's (2400 trips each) | About 65 min |

  With 4 processes beside the trainer's 12 threads, the evaluator gets about a quarter of the CPU. It finishes in
  about 1.5–2.5 h (4–5 h in stage C), while training runs at about 75% speed. Those two figures are estimates: the
  pre-flight measures them by running the evaluator for 5 min beside one generation.
- **Stage B's review runs after the arms end.** Three arms (about 5 GB) plus the evaluator (about 1.2 GB) would not
  fit in the memory. B lasts one review, so its arms stop at 12 h, the evaluator runs at full width (about 45–60
  min), and stage C starts from the winner. That is the stage switch.
  - **The total cost is the same as a pause of 21–36 min,** about 3–5% of each 12 h session. Running alongside only
    spreads it out.
  - **Memory:** the evaluator adds about 1.2 GB. The launcher starts it only with ≥ 2 GB of headroom left, and
    otherwise uses 2 processes, finishing in about twice the time.
  - **If the owner wants results sooner,** he can pause training during the review, and they come in about
    25–40 min.
- **The verdict.** `node tools/audit/gate.mjs` writes `research/driving/program/<stage>/review-<hours>h.md`:
  - every gate in 2.2 on the selection set, against g288 and the base;
  - the training curves (Δ against g288, ρs, ρt, τ, crashes a trip against g288 over the generations);
  - the rule that fires (5.3).
- **The exam.** If the selection set shows every gate passed, the sealed exam follows (`program.mjs exam <cand>`,
  about 90 min of the whole machine). That takes about 6 h beside the trainer, or about 1.5 h if he pauses it.

### 5.3 Rules

**S0. The only stops before a session's 12 h** (from the owner: "at least the 12 hour training session"):

- **A crash.** The launcher restarts from the checkpoint. A third crash within an hour stops the run.
- **NaN or infinite weights or scores.** Stop.
- **A broken checkpoint.** The launcher falls back to the previous of its last 3. If all 3 are broken, stop.
- **A safety squeeze that is clearly getting worse.** All of these at once:
  - the crash guard drops the best elite in 3 rotating-validation rounds running;
  - the elites' crashes a trip against g288's, on the same trips, rise in each of those 3 rounds;
  - the latest ratio is ≥ 1.5.

  Stop, and restart stage A from the last base with the limits halved (KS 3, KT 6).

  **How often it fires** (`gate-power.txt`, last block; elites pooled over 96 trips):

  | True crash ratio against g288 | Fires |
  |---|---|
  | 1.0 | Essentially never (each drop 1.4%, three running about 0.0003%) |
  | 2.0 | 37% |
  | 2.5 | 87% |

  It stops only a clear squeeze; subtler ones are left to the 12 h review.

**The memory guard.** Below 1 GB of commit headroom the launcher checkpoints and **exits** the trainer: a paused
trainer keeps its processes and its about 3.7 GB. It restarts from the checkpoint once headroom is back above 3 GB.
That protects the PC; it is not a stop. The owner has the same choice:

- `pause` holds the processes (quick to resume, memory kept);
- `stop` checkpoints and exits (memory freed); `start` resumes.

**What "worse" and "better" mean at a review.** These are the same margins as the ship gate in 2.2, so trivia never
fire a rule. The selection set: 48 h of app driving and 768 trips.

| Measure | Counts as worse than the comparison when | False fire for an equal network |
|---|---|---|
| The driver's own incidents, total only | Exact Poisson, one-sided p < 0.05 | 5% |
| Clean arrivals | More than 3 points lower and beyond 2 SE (in effect about 4 points on 768 trips) | About 2% |
| Steering or throttle reversals, swerves, lag | More than 5% higher (the SE is about 1%) | About 0 |
| Standing | More than 1 point higher | About 0 |
| km/h | More than 0.5 lower | About 0 |
| Gap behind a standing car | More than 1 m larger | About 0 |
| Headway | More than 0.25 s longer | About 0 |

**"Better"** is the mirror image (at least 5% lower for the rates).

**Incidents by kind** are reported at reviews but not ruled on: 48 h holds too few tram or kerb events. The exam
judges them.

**Combined false-fire rates.** An "any measure worse" rule (R2, R5) fires for a truly equal network about 7% of the
time. A "two or more" rule (rule 1 below) fires about 0.1% of the time.

**After the first 12 h review (session 1, stage A).** The rules are applied in order; the first that fires decides.

1. **Stop and go back to planning** if the best candidate is worse than g288 (as defined above) on two or more
   measures. That means the recipe is wrong, not slow.
2. **Adjust: safety** if the best is smoother (weaving or stop-go better, as defined above) but its incidents are
   worse. Continue A for 12 h from the review's base with crash price 1500 and the limits halved.
3. **Adjust: timid** if the gap behind a standing car or the headway is worse against g288 ("scared"). Continue A
   with LAG 1.5.
4. **Adjust: stuck** if none of weaving, stop-go and lag is better than g288 (as defined above), and the elites' raw
   pooled rates in the trainer's log are within 5% of g288's on the same trips. The search is not moving. Switch to
   depth (64 networks, stages 8/8/8, elites pooled to 192), or go straight to B's arms if items 11, 12 and 18 are
   ready.
5. **Advance to B** if A's gates (weaving ≤ 50, stop-go ≤ 20, lag ≤ 180) pass on the selection set, or if A improved
   on g288 but the elites' raw pooled rates have not fallen by a further 5% over the last 80 generations. This needs
   items 11, 12, 16–19 and the checks before B; until they are ready, A continues.
6. **Continue A for 12 h more** in every other case: at least one of weaving, stop-go and lag better than g288, nothing
   worse (both as defined above), and the elites' raw rates still falling (at least 5% over the last 80 generations).

**What the owner sees at the 12 h review.**

- **One page**, `review-12h.md`:
  - g288 against the 12 h best on every gate in 2.2: incidents by kind over 48 h, weaving, stop-go, lag, gaps,
    headway, standing, km/h, and clean arrivals by stratum on 768 trips (strata of 128: indicative);
  - the training curves;
  - each gate marked passed, moving or not moving;
  - the rule that fired, and what runs next.
- **The two side by side on the link,** `?brain=g288` and `?brain=session1` (a preview, R7), on the three routes of
  5.4.

**The honest expectation at 12 h.** Weaving, stop-go and hanging back 10–30% better than g288. Incidents not
distinguishable from g288's at 48 h. Most hard gates not yet passed. That would be "on track", and rule 6 fires.

**Every later review (R-rules, every 12 h of training):**

- **R1. Done.** The sealed exam passes every hard gate. The program **stops**; the owner watches it (5.4), and it
  ships on his yes. A failed attempt is re-run once on fresh seeds; a second fail returns to training.
- **R2. New base.** The best candidate becomes the base if:
  - no measure is worse than the base (as defined above);
  - and the stage's measure is better.
- **R3. Continue the stage 12 h more** if its measure improved beyond 2 SE against the previous base: at least 5% in
  A, B and D, and at least 15% in C. A 15% crash cut needs about 356 crashes per network; 2400 trips hold about
  360 at 0.15 a trip (`gate-power.txt`).
- **R4. Advance to the next stage** when the stage's gates pass on the selection set, or when R3 has failed 2 reviews
  running. Stage B always takes one review.
- **R5. Discard the last 12 h** if the best is worse than the base on any measure (as defined above; false fire
  about 7%). Rerun from
  the base with the limits halved (A, B) or the crash price at 1500 (C).
- **R6. Stop and ask the owner** in two cases:
  - stage C advances under R4 with any incident or arrival gate still failing on the selection set; his options are
    2.4, steps 4–5, or more time;
  - 7 days of training pass without R1.

  The program never runs on silently past a stall.
- **R7. Interim previews.** Any base that passes the ship gate against g288 goes on the link as `?brain=<stage><hours>`.
  `public/brains/milano.json` changes only on his yes.
- **R8. World changes.** A change to `src/sim/` or the map joins only at a review. The launcher takes a new frozen
  copy, re-measures g288 and the base on the selection set (about 45 min of the whole machine), and restarts the
  trainer from its checkpoint on the new copy.

### 5.4 What the owner sees at the end

He sees g288 and the exam network side by side (`?brain=g288`, `?brain=final`), Autopilot, 10 minutes on each of
three routes:

1. **Castello → Duomo:** trams, parked cars, narrow streets.
2. **Stazione Centrale → Porta Venezia:** Via Fabio Filzi, wide streets.
3. **Darsena → Sant'Ambrogio:** tight junction turns.

What to watch:

- weaving at parked cars and side streets;
- pedal pumping in queues;
- the gap behind a standing car;
- pulling away at green;
- turns across tram tracks.

Next to it: one page with every gate in 2.2, the network's figures, g288's, and "pass" or "target missed by X".

---

## 6. Session 1 and the work list

### 6.1 Session 1 (stage A): running

- **How it was started:** `node tools/program.mjs start` on 12-08, from g288. Its settings sit in `tools/program.mjs`:
  - 128 networks, 8 elites pooled to 96 trips, 11 worker threads at normal priority;
  - inputs 17–26 masked;
  - crash price 1000;
  - τ 82/35, with floors 50/20;
  - whole-map trips and varied traffic.
- **Commands:**
  - `node tools/program.mjs pause` and `resume` (only the owner pauses);
  - `status`;
  - `watch`: a live view in plain words.
- **Pace:** about 160 s a generation. 12 h of training is about 270 generations; his pauses don't count.
- **Inside the 12 h:** the watcher and the log are the check-ins. Rotating validation runs every 10 generations.
  Nothing stops it except S0 (5.3).
- **At 12 h:**
  - `research/driving/session1/cand-1..3.json` hold the top 3 of the hall of fame;
  - the review (5.2) runs beside the trainer, with the incident audit;
  - the rules for after the first review decide (5.3).
- **Don't disturb it:** no edits to `tools/race.ts`, `tools/train-world.ts`, `src/sim/` or the map until the review.
  Until the frozen-copy feature exists (item 5b), a crash-restart would load edited files.

### 6.2 The work list, in order

**Done:**

- **Items 1–4:** reversal counters, the cost-per-km score, whole-map trips and varied traffic, the racing GA
  (`tools/race.ts`, `tools/train-world.ts`).
- **Item 5, the core:** `tools/program.mjs` with start, pause, resume, status, watch and keep-awake. The trainer
  counts training hours, stops on NaN, and exports the candidates.

**Before the 12 h review (about 3 h of session time left at generation 197). Code only, no CPU:**

| # | Item | What | Time |
|---|---|---|---|
| 10 | `tools/audit/incidents.ts`: the incident audit (**first**) | For each crash of a given network over given trips or drives: its kind and place on the route; whether the obstacle showed in any input 1.5 s before; whether it would have shown on a rear or side ray or the track-crossing map; whether the other vehicle braked. Sorts crashes into visible now / visible to the new sensors / not visible. | 60 min |
| 7 | `tools/audit/heldout.ts` | The selection trips (768, or 2400 in stage C, seed 777777), the exam's 1536 stratified trips (fresh seed per attempt), the density and ray-scale sweeps (via a network wrapper, as `plan/trips.ts` does), and a strata report. Caches g288. | 75 min |
| 8 | `tools/audit/viewer.ts` | Gains the plan's measures from `plan/view.ts`: throttle reversals while moving and by situation, swerves, wheel reversals, accel swings. | 20 min |
| 9 | `tools/audit/gate.mjs` | Every gate of 2.2 with its rule; the "worse/better" margins of 5.3; selection and exam modes. Writes `review-<hours>h.md`. | 60 min |

**At the review (CPU, beside the trainer, 5.2):**

- cache g288's selection set: 48 h of app driving and 768 trips;
- the candidates' selection set;
- the incident audit on the best candidate and on g288.

**Before stage B (code; it joins at the review, R8):**

| # | Item | What | Time |
|---|---|---|---|
| 16 | Tram brake check (world realism) | From the code (`trams.ts`, about lines 555–612): trams already brake for anything standing in their path (service brake, and 6 m/s² under 8 m). They consider a crossing or oncoming car only once it is within max(9 m, stopping distance + 8 m), and they never anticipate a car moving into their path. In training, a traffic car blocking a tram for 8 s is removed anywhere (`retireBeyond = 0`). **Check:** in the audit, do trams hit the network's car at speed, without braking, after it was predictably entering their path? **If so,** give trams a late emergency brake: about 0.7 s reaction, up to 6 m/s², for a car predicted in the swept path within 2 s. | 45 min, plus 45 min if a fix is needed |
| 17 | Probation fix (`tools/race.ts`) | Session 1's probation passed in 129 of 197 generations: beating an elite twice on 12 trips is often luck, so elites churn and the best is often known on only 12–24 trips. From stage B: a child replaces an elite only when ahead over 24 paired trips by more than 1 SE. | 30 min |
| 18 | Honest sensors (`src/sim/agent.ts`, `src/sim/brain.ts`) | See below. | 3–4 h |
| 11 | Output-smoothing genes (`src/sim/brain.ts`) | 3.2. Older networks load at α = 0 and drive bit-identically. | 90 min |
| 12 | Arms mode (`tools/program.mjs`) | 3 runs × 4 workers in separate directories. The pre-flight measures memory: at least 2 GB of headroom must remain after the start, or it runs 2 arms. Stage B's review runs after the arms end. | 30 min |
| 5b | The rest of the launcher | `stop` (checkpoint and exit, freeing memory); the memory guard (exit below 1 GB, restart above 3 GB); restart after a crash; the last 3 checkpoints kept; the frozen copy per stage; check-in files; the review run beside the trainer; `exam`. | 2 h |
| 19 | Weighted trips | `TRIP_MIX=tramturn`: half of b2's trips include a turn across tram tracks or an unlit track crossing. | 45 min |

**Item 18, the honest sensors.**

- **(a) Rear and side lidar:** 5 rays at ±105°, ±135° and 180°, inputs 27–31.
- **(b) Earlier readings:** a 0.3 s reading for all 12 rays (a delay line per ray), inputs 32–43.
- **(c) Track crossing:** the distance to the next point where the route crosses tram tracks (from the tram lines
  and the route), input 44.
- **(d) Camera line of sight** for inputs 12–13. The signal head is hidden when a tram body cuts the line from the
  car to it; while hidden, the light's state is latched.
- **(e) Fading inputs 14–15:** they are scaled by (1 − f), with f rising from 0 to 1 over 60 generations, then
  masked.
- **(f) The front-radar fallback:** a forward-cone gap and closing speed (behind a switch).
- **Layout:** `LAYOUT` grows to 45 inputs; older networks widen losslessly.
- **Check:** with all new switches off, `determinism.ts` gives bit-identical results; g24, g288 and session 1's best
  drive as before.

**Later:**

| # | Item | What | Time |
|---|---|---|---|
| 14 | Stage C trip mix | Junction-heavy and track-crossing-heavy trips. | 45 min |
| 15 | Stage D | Per-trip ray-scale randomisation (0.9–1.1) and density 0.5–1.5 ×. | 45 min |
| 20 | Exam runner | `program.mjs exam <cand>` on fresh seed blocks. | 45 min |
| 21 | Perception view (`src/render/`) | Draws exactly the sensors of 3.1, live: rays and their change, the camera's view and its occlusion, the route and the track crossing, rear rays seeing a tram. | Half a day |
| 22 | Model card (`tools/stats/`) | Lists every input with its real-world sensor. | 1 h |
| 13 | XPS arm (optional) | An independent arm in a held SSH session. | 1.5–2 h |

The fallbacks written for session 1 (the lighter run and the no-code run) were not needed and are dropped from this
plan. They remain in `plan/PLAN-v1.md`.

---

## 7. Risks, the cost of "evolution only", and the decisions

### 7.1 Risks and fallbacks

| Risk | What catches it | Fallback |
|---|---|---|
| Review tools not ready at 12 h | 6.2 order: item 10 first, then 7–9 | The trainer keeps running; the review waits |
| Fading the route radar (14–15) breaks car following | b2 is judged against b0 on gap, headway and car crashes | b2r: a front radar, a real sensor |
| The new rays bring back weaving (1.3) | b2 is judged on weaving (≤ b0 + 5%); new weights start at zero | 0.1 s earlier readings, or fewer side rays |
| Camera line of sight causes red-light runs behind trams | The red-light count in the selection set | Latch the last state seen (already the design) |
| Probation churn makes elites lucky | Rotating validation and the hall of fame hold the line | Item 17 from stage B |
| The tram brake fix changes the world mid-program | R8: g288 and the base are re-measured | |
| Limits trade safety for calm | Crash price 1000, crash guard, the review's "worse" rules | Crash price 1500, limits halved |
| The good-driver reference is wrong at junctions (the scripted driver crashes 0.28 a trip), so the lag pushes "go" | Crash kinds and places in the audit | LAG 0.7 in stage C |
| Crash gates stall (the likeliest failure) | R4, R6 | The owner's choice (2.4) |
| PC memory (no page file; one run commits about 3.7 GB, three arms about 5 GB) | Memory guard (5b), arms headroom check | `stop` instead of `pause`; 2 arms |

**The viali map error** (the drivable surface 0.4–6.5 m under the house fronts on four viali): 1.6% of the graph's
length and 1.9% of training metres (`plan/out/coverage.txt`). Stages A–C run on today's map. The fix must come
before stage D so the exam runs on the final map (open decision 2). It joins under R8.

### 7.2 What "evolution only" costs

Evolution sees one number per trip. Crash differences between related networks need several hundred trips per
comparison (4.4), so the safety stage is slow and may stall. Per-step learning would place the blame on the late
brake or the wrong turn; imitation would cap at the scripted driver (0.28 crashes a trip, more than g288). The plan
stays within evolution, works on what makes crashes unavoidable first (2.4), and R6 stops and asks rather than
running on.

### 7.3 Decisions

**Settled by the owner (12-08):**

1. Evolution only; no imitation.
2. The whole desktop, all 12 threads at normal priority, around the clock. He pauses and resumes it himself; there
   is no clock-based pause.
3. At least 12 h of training before session 1 is judged. Before that, only a broken run stops it (S0).
4. **The real-sensor rule and the final sensor set:**
   - lidar with rear and side rays and earlier readings;
   - camera within range and line of sight;
   - sat-nav with tram-track crossings;
   - speedometer;
   - the car ahead from the forward lidar;
   - a front radar only as the fallback.
5. Input 26 stays out. Stage B's tram work and the tram realism check replace "test input 26".
6. The safety order: incident audit, fixes at the source, then stage C. If it stalls, he picks the option.
7. Presentation: the perception view draws exactly the sensors; the Model card lists each input's sensor.
8. **In practice, by running session 1:** start from g288 (not from scratch), crash price 1000 (not 500), the 17
   original inputs during stage A.

**Open for the owner, with recommended defaults:**

1. **Make g288 the app default now,** in place of g24: **yes.** On 16 drives it beats g24 on weaving (85 against
   114), stop-go (39 against 67), hanging back and incidents (4.1 against 7.0/h, suggestive). Or wait for the
   session-1 review and show its best instead.
2. **The viali map fix:** before stage D, so the exam runs on the final map. This reorders his earlier "after the
   driving test". The alternative is after the program, plus a re-exam of about 90 min.
3. **World work during the program:** it continues by day. Changes join only at a review, through a frozen copy and
   the re-measure (R8). The alternative is to freeze the world for the 3–7 days.
4. **The optional XPS arm in stage B:** yes, when the FACET work doesn't need the XPS.
5. **If stage C stalls:** more time, a disclosed emergency brake, or per-step learning. No default; it changes what
   the piece claims.
6. **Before the default changes:** he watches the final network next to g288 (5.4).

---

### Files of this plan

- **Scripts** in `research/driving/plan/`:
  - `view.ts`: the app-world viewer without its pause wait, plus breakdowns;
  - `trips.ts`: per-trip numbers in the training world, with `RAY_SCALE` and `REF` modes;
  - `run-trips.sh`, `run-robust.sh`;
  - `coverage.ts`;
  - `analyse.mjs`, `surrogate.mjs`;
  - `make-ckpt.ts`, the timing checkpoint;
  - `gate-power.mjs`: the gates' decision rules and error rates;
  - `PLAN-v1.md`, the first version.
- **Results** in `research/driving/plan/out/`:
  - `view-*.txt`: app world, 16 drives × 10 min;
  - `seen.txt`, `jump-timing.txt`;
  - `trips-val-*.json`, `trips-fresh-*.json`, `m3-p*.txt`;
  - `m5-*.txt`: robustness and the scripted driver;
  - `analyse-crash1000.txt`: the score at crash price 1000;
  - `gate-power.txt`: the exam's error rates;
  - `coverage.txt`;
  - `timing-log.txt`: one generation at 12 threads.
- **Session 1** in `research/driving/session1/`: `train-log.txt`, `status.json`, `ckpt.json`, and `cand-1..3.json`
  (the hall of fame's top 3). It runs from `tools/race.ts` via `tools/program.mjs`.
