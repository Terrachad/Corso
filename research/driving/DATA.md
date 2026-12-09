# The driver: everything measured, 2026-12-06

This pack collects the data the driving plan is designed from: the owner's verdict, every network's lineage and recipe, everything that changed since the network the owner calls the original, and measurements in the app's world. Numbers come from the files named; nothing here is estimated.

## 1. The owner's verdict

On 2026-12-06 he watched g318 and g509 (the new run) on the share link. His words:

> "it's absolutely horrible, the 318 and 509 too, the model is really dumb, we've added so much just to make the product 100 times worse, the car is horrible at driving, older model was only a couple of minutes of training and it was so good, now everything is terrible"

> "It's scared of other cars, getting stuck, swerves, not smart, we need to rethink the approach completely. we've added new neurons to input and it broke everything"

He then rejected an imitation-learning (teacher/student) proposal:

He wanted the full evolution algorithm, as in the original build, which drove with no issues among other simulated cars: rethink the approach, test the inputs, and make a proper design and plan once all the data is assembled, then present it for approval before it is carried out.

**Constraints that follow:**
- Learning stays neuro-evolution.
- The plan is presented to him before anything is built.
- The 1800-generation run is stopped and stays stopped until he says otherwise.
- The app's default network is still `public/brains/milano.json` (g24).

## 2. Lineage: every network family and how it was made

Input counts come from the weight count: 482 weights = 17 inputs, 530 = 19, 722 = 27. Every network has 24 hidden neurons and 2 outputs (steer, throttle/brake), with tanh activations. The full list of saved networks is in `networks-on-disk.txt`.

| When | Run (seed) | Inputs | Recipe | Notable networks |
|---|---|---|---|---|
| 11-24 early | s2027, `tools/train.ts` then `train-par.ts` | 16, then 17 (bend input added; widened losslessly) | GA: elitism, tournament, uniform crossover, Gaussian mutation. Classic score (a trip ends at its first failure). Empty streets first, then lights and 14 traffic cars on half the trips. Built up by stages. | g60 (16 in), g652 44/48 (17 in) |
| 11-24 day | s5151, s5152, s777 | 17 | Tight-corner curriculum (TIGHT=0.5), from the 44/48 network | g16 46/48, g3 46/48 |
| 11-24 night to 11-25 | **s5160 night run** (`tools/overnight.sh`: TIGHT=0.5 TRAFFIC=14 TRIPS=8 POP=320, 1400 gens) | 17 | Same GA, classic score, 14 cars, no trams, fixed-cycle lights, smaller traffic rule set | **g288 46/48: "the original"** (README). Best at gen 288; no gain over the next ~1100 gens. |
| 11-25 | s5170 | 17 | Continued after the kerb-ray fix | g16 47/48, g36 48/48 |
| 11-25/26 | s6040 "Trams and lanes", "Rings and merges" | 17 | Trams added; 45 cars | g24 35/48 |
| 11-26 | s6041 "Fair traffic, close calls count" | 17 | Crash 150, stuck 80, close calls 8/s | g20 44/48 |
| 11-26 | s6042 "Corridor sense" | **19** (corridor car, corridor closing) | 27 generations from g20, new inputs seeded at 0.4 | **g24 41/48 = today's app default** ("a couple of minutes of training") |
| 11-26 to 11-28 | s6200 "New network 1800" (despite the name, a plain GA continuation) | 19 | 896 generations of plain GA in the app-like world (45 cars, trams, parked cars), crash 150, stall 80 | g344–g728, 32–42/48, never beat the app's |
| 11-29 to 12-05 | **s6200 v2 "New network 1800"** (`train:new`, FROM_SCRATCH) | **27** (+7 car-only rays, +crossing) | From random brains; 5-level curriculum; graded score (put back after a crash and drive on); good-driver lag cost; crash 500, red 300, stall 300; steering cost 2, pedal 0.5; offspring kinds; hall of fame; ES (Adam) after 12 stale validation rounds; 30 cars within 260 m, 6 trams | g264 run-best (graded 2348), g318 (47/48, 1827), g509 (ES centre, stopped) |

## 3. What changed between g288 and today

**World** (the shared sim in `src/sim/`; the app and training use the same code). The README sections dated 11-28 to 11-30 cover these changes:
- **Traffic:** 14 cars, then 45, then the app's 130 within 540 m (training: 30 within 260 m, the same density).
- **Trams:** on the real lines.
- **Parked cars:** placed as obstacles.
- **Lights:** actuated lights with detectors.
- **Streets:** real street widths, tunnels on their own level.
- **Traffic rules:** HERO_SOLID, HERO_PASS, SQUEEZE, STALE_YIELD, GO_FIRST_AT, BOX, ONE_SQUARE, TRACK_LINE, TRAM_BOX, TRAM_COMPENSATE.
- **Lane line:** comfort offsets (LANE_COMFORT, TURN_COMFORT) and the lane moved off oncoming tram tracks (TRAM_LANE_MOVE).

Many of these have A/B env switches (see `tools/drives.mjs` SWITCHES and the README).

**Inputs** (`src/sim/brain.ts` INPUT_LABELS, `src/sim/agent.ts` sense()):
- 0–6: rays (kerb or car).
- 7: speed.
- 8, 9: aim near and far.
- 10: lane offset.
- 11: arrival.
- 12: stop ahead.
- 13: brake need.
- 14, 15: lead car gap and closing.
- 16: bend ahead.
- **17, 18:** corridor car and corridor closing (since 11-26).
- **19–25:** the same 7 rays for cars only (since 11-29; parked cars excluded).
- **26:** crossing hazard (since 11-29).

Every one of inputs 17–26 reads 0 when nothing is sensed.

**Score:**
- Classic `Agent.fitness()` until 11-28.
- Then PACE, LANE and FAR (11-28).
- Then the graded score with the good-driver reference (`tools/train-world.ts` GRADED, `tools/score-weights.ts` WEIGHTS) from 11-29.

**Algorithm:** plain GA, incrementally from earlier networks, until 11-28. From 11-29: from random brains, curriculum, offspring kinds, hall of fame, ES.

## 4. Measured in the app's world

The full table is in `app-world-table.md` (8 drives of 10 min, seeds 21–28, `tools/audit/viewer.ts`); raw outputs are in `viewer/`. Each figure rests on about 12 incidents per network, so the per-cause counts are 1–3 events each.

| Network | Inputs | Incidents/h | Steering reversals/km | Throttle reversals/km | Standing % | km/h |
|---|---|---|---|---|---|---|
| g288 the original | 17 | 3.9 | 83 | 38 | 23 | 21.6 |
| g288, 14 cars, no trams | 17 | 5.3 | 67 | 23 | 8 | 33.5 |
| g36 48/48 | 17 | 8.3 | 77 | 44 | 22 | 21.5 |
| g16 47/48 | 17 | 11.4 | 87 | 53 | 27 | 18.5 |
| g3 46/48 | 17 | 11.4 | 93 | 48 | 18 | 21.9 |
| g652 44/48 | 17 | 9.9 | 66 | 34 | 31 | 18.7 |
| g20 44/48 | 17 | 6.8 | 122 | 51 | 19 | 20.6 |
| g24 app default | 19 | 9.1 | 117 | 67 | 20 | 20.7 |
| g624 (896-gen plain GA) | 19 | 6.9 | 131 | 49 | 22 | 20.8 |
| g728 (896-gen plain GA) | 19 | 3.8 | 123 | 44 | 26 | 20.3 |
| g264 run-best (v2) | 27 | 15.1 | 226 | 115 | 20 | 21.3 |
| g318 (v2) | 27 | 9.2 | 151 | 154 | 30 | 18.4 |
| g509 (v2, ES) | 27 | 11.6 | 139 | 159 | 29 | 18.1 |

**Cut-input and swapped-pedal checks:**

| Check | Incidents/h | Steering reversals/km | Throttle reversals/km | Standing % |
|---|---|---|---|---|
| g318, inputs 19–26 cut (nothing seen) | 70.6 (57 into traffic) | 126 | 108 | 18 |
| g318, inputs 17–26 cut | 23.4 (18.8 into traffic) | 126 | 119 | 21 |
| g318 steering, scripted pedals (REF_PEDALS=1) | 16.5 (13.5 kerb) | 143 | 16 | 20 |
| g288 steering, scripted pedals | 5.4 | 86 | 14 | 23 |
| g318 at 80 cars (lighter than training) | 9.0 (4.5 red) | 119 | 109 | 19 |

**Scripted good driver** (`tools/audit/ref-driver.ts`, pure pursuit plus reference pedals, on the 48 validation trips in training's full world): 43/48 arrived, 0.40 crashes a trip, 0 red lights. Several vehicle crashes show nothing sensed at the moment (`lead 40.0@0.0 corr 30.0`).

**What the measurements say, as facts:**
- **g288 is the best driver on disk in today's world.** No later network beats it on incidents, steering and stop-go together. In a world close to the one it was bred in (14 cars, no trams) it drives 33.5 km/h and stands 8% of the time.
- **Every 17- and 19-input network brakes and accelerates in bursts 34–67 times a km. The three v2 networks do it 115–159 times.** Cutting 318's new inputs doesn't bring that down (108–119), so its stop-go is learned, not read off those inputs.
- **318 leans on the car-only rays to see cars.** With them cut it hits traffic 57 times an hour.
- **Weaving is in every network** (66–131 steering reversals a km, 226 for g264). Memory note from 11-25: the original weaves "mostly steering towards side-street mouths when the side rays jump"; physics filters and softer steering raised crashes, because the network is fitted to its inputs. A 50-generation SMOOTH pilot cut swerves about 25%.
- **The 896-generation plain-GA run of 11-26 to 11-28** (19 inputs, harder world) never beat the app's network on validation. In the app it is about as safe as g288 (3.8–6.9 incidents an hour) but stands further back (402–420 m a km behind the good driver) and keeps its lane worse (0.35–0.39 m).

**Earlier findings in the README (2026-11-29, Training v2):**
- One trip's score swings about ten times more than similar networks differ.
- Six trips rank networks at a rank correlation of 0.26–0.35 with their true order; 24 trips reach 0.71.
- In 17 of 20 collisions the car had the other car in view 2–3 s before.

## 5. The input test (running)

`tools/input-arms.mjs`, results in `arms/`. Both arms start from g288 and use the original recipe: GA, classic score, crash 150, stall 80, close calls 8/s, no steering or pedal cost. They run in today's full world: 30 cars within 260 m, 30 s warm-up, 6 trams, TIGHT 0.5. Each run is 200 networks × 6 trips × 20 generations, with seeds 801, 802 and 803.
- **in17:** inputs 17–26 held at zero weight, so it is g288's own 17 inputs.
- **in27:** all 27 inputs, the 10 new ones seeded at 0.4 (as the 11-26 corridor run did).

Each run's best on the 48 validation trips then drives 16 app-world drives of 10 min (seeds 21–36), next to g288 itself. Results: `arms/summary.txt`.

## 6. Where things are

- **Sim:** `src/sim/` (agent.ts senses and scores; brain.ts; traffic.ts; signals.ts; world.ts).
- **Training:** `tools/train-par.ts`, `tools/train-world.ts`, `tools/score-weights.ts`, `tools/train-full.mjs`, `tools/train-ctl.mjs`.
- **Measuring:**
  - `tools/audit/viewer.ts` (the app world, as a viewer sees it);
  - `tools/audit/ref-driver.ts`;
  - `tools/audit/noise.ts`;
  - `tools/audit/score-why.ts`;
  - `tools/audit/sidecrash.ts`;
  - `tools/audit/wobble.ts`;
  - `tools/drives.mjs` (48 drives, pausable);
  - `tools/app-drive.ts` (promotion gate).
- **History:** the README's Training sections, and `data-raw/training/*.json` (per-run records).
- **Networks:** `data-raw/champions/` and `public/brains/`.
