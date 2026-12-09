# Session 2: the 12 h review (2026-12-09)

Session 2 trained for 12.0 h (generations 1–248, resumed once after the owner's pause at generation 113), from
session 1's networks, with red lights priced as a crash, close calls costing 8 a second and the stricter probation
(`tools/session-env.mjs`). Training was paused for the review on the owner's word, so the review had the whole PC.

**How it was checked:**
- The top 3 of the hall of fame are frozen in `review/cand-*.json`.
- **Training world:** each drove 768 new whole-map trips (seed 777777) plus the four robustness sweeps. g288's
  figures are session 1's, on the same trips. The world has not changed:
  - g288 re-driven on all 768 trips matched the cache trip for trip, apart from a tram diagnostic added since;
  - one app drive matched too (`early-app-check.md`).
- **App world:** the best of the three drove 192 drives of 15 min (48 h), seeds 201–392, against g288's cached
  drives.
- **The verdict:** `review/verdict.md` (`tools/audit/gate.mjs`).
- **The incident audit:** `review/audit-app.md`.
- **The drives** are in `data-raw/drives/review2-cand3/`.

## Results

**On the 768 new trips:**

| | g288 | cand1 | cand2 | cand3 |
|---|---|---|---|---|
| Clean arrivals | 78.8% | 72.9% | 76.8% | **78.5%** |
| Crashes a trip | 0.229 | 0.273 | 0.223 | **0.207** |
| Weaving a km | 82 | 45 | 46 | 46 |
| Stop-go a km | 34 | 28 | 28 | 28 |
| Hanging back (m a km) | 189 | 192 | 208 | 212 |

cand3 is the best. It also holds up better when its sensors read 10% short: its crashes rise 4%, against 31% for
g288.

**In the app world, cand3 against g288 (48 h each):**

| | g288 | cand3 | |
|---|---|---|---|
| All incidents, jams and long waits included | 285 (5.9 an hour) | 306 (6.4 an hour) | worse, because of the jams |
| The driver's own incidents (jams left out) | 262 (5.5 an hour) | 234 (4.9 an hour) | −11%, not significant (p = 0.23) |
| Into trams | 72 | 34 | **halved** (p = 0.0003) |
| Into cars | 113 | 114 | level |
| Kerb | 44 | 54 | not significant |
| Red lights (all slow creeps) | 22 | 29 | not significant |
| Jams, nothing moving 90 s | 14 | 47 | **more** (p < 0.0001) |
| Waits over 90 s an hour | 0.48 | 1.46 | more |
| Weaving a km | 86 | 53 | −39% |
| Stop-go a km | 37 | 27 | −26% |
| Hanging back (m a km) | 225 | 282 | **+25%** |
| Standing | 23.3% | 26.9% | more |
| Gap behind a standing car | 7.0 m | 8.4 m | larger |
| Headway | 1.53 s | 1.84 s | longer |
| Speed | 20.8 km/h | 20.0 km/h | slower |

**The audit:** 87% of cand3's incidents were visible to today's inputs 1.5 s before (g288 86%). Only 7% would
need the new sensors.

Car crashes are the largest group and have not moved in 24 h of training. 95 of the 114 hit a car ahead, and half
happened while turning.

## The verdict

**Rule 1 fires: back to planning.** cand3 is worse than g288 on five measures:
- hanging back;
- standing;
- speed;
- gap behind a standing car;
- headway.

It is better on weaving, stop-go and swerves.

**All five worse measures are one habit: it is cautious to a fault.** It keeps its distance, waits, and hangs back.

**The habit began in session 1, and session 2 made it stronger.** Session 1's cand3 against session 2's cand3, both
over all 192 drives:

| | g288 | Session 1 cand3 | Session 2 cand3 |
|---|---|---|---|
| Own incidents an hour | 5.5 | 5.7 | **4.9** (better than session 1, by the plan's margins) |
| Clean arrivals on the trips | 78.8% | 74.1% | **78.5%** (better) |
| Crashes a trip on the trips | 0.229 | 0.289 | **0.207** |
| Hanging back (m a km) | 225 | 236 | 282 (worse) |
| Standing | 23.3% | 24.6% | 26.9% (worse) |
| Headway | 1.53 s | 1.64 s | 1.84 s |
| Gap behind a standing car | 7.0 m | 7.6 m | 8.4 m |
| Jams, nothing moving 90 s | 14 | 44 | 47 |

**What that means:**
- **The jams came with session 1's recipe.** Session 2's changes did not add them.
- **Session 2 cut session 1's incidents** and raised its clean arrivals to g288's level, but it made the driver more
  hesitant again. The close-call cost and the red-light price are the likely reason, not yet proven.
- **Against g288, safety is still level overall:**
  - half the tram crashes;
  - the same car crashes;
  - all incidents worse once the jams are counted.

**The training curve agrees.** The best network's lead over g288 on training trips has not grown since about
generation 20. The settings move the driver along a trade-off (smooth against prompt, cautious against quick) more
than they make it more skilled.

The ship gate is not passed, and nothing goes on the link.

## Proposal for session 3

**This reverses session 1's review,** which said stage B waits until a candidate passes the ship gate. Stage A has
stopped improving, and the honest sensors are needed before anything ships. So the proposal is to move on to stage B
now.

**1. The jams first** (about 30 min, no training). Replay about ten jam episodes and see where the car stands. If it
stops inside the junction and blocks the cross traffic, that is the car's fault, and a cost for standing inside a
junction joins the score. If it only waits in a knot the world made, the jams are the world's (a fix for R8, at a
review).

**2. Stage B: three arms side by side for 12 h,** from session 2's networks (`tools/program.mjs arms`; the code is
built and checked, `plan/stage-b-prep.md`):
- **b0:** stage A continued;
- **b1:** the output-smoothing genes;
- **b2:** the honest sensors. Rear and side lidar, the camera's view of the signal, the tram-track map, and a real ACC
  radar instead of today's route radar for inputs 14–15. Every other trip turns across tram tracks.

**3. Against the hesitancy,** every arm prices hanging back at 1.5 instead of 1 (the plan's 5.3 rule 3), plus the
junction cost if step 1 calls for it. **This is an untested bet in all three arms.**
- b1 and b2 still compare cleanly with b0.
- No arm keeps the old price, so whether the bet worked is judged only roughly, against session 2's end.

**The yardsticks:** g288, plus session 2's cand3 as the second.

**Why B now, not more of A:**
- the honest sensors are required before anything ships (the owner's input rule), and the safety stage (C) should
  train the final sensor set;
- stage A has been flat for over 200 generations;
- the plan's rule 4 (stuck) points to B's arms when they are ready, and they are.

**What B will not fix:** the car crashes. 92 of the 114 were already visible to today's inputs. That is the job of
stage C:
- networks judged on many more trips (8/24/48 trips, elites pooled to 192), so a safer network can be told from a
  lucky one;
- 60% of trips through junctions and over tram tracks.

**Afterwards:** stage B ends with its own review (arms stopped, about an hour). The winner becomes C's base.

## Added: the jams (`jams.md`)

**The car rarely blocks junctions:** a crossing car waits on it in only 2 of its 47 jams.

**Two spots make 19 of the 47.** At each, an oncoming car and the network's car end up nose to nose and freeze:
- Passeggiata Luigi Veronelli, a 4.1 m two-way street at Porta Nuova. It costs every network about 15% of its
  incidents (g288: 43 of 285).
- Via Filippo Turati by Piazza della Repubblica.

**The rest:** 17 jams are knots of other cars that it only queues behind, often 8–10 m back.

**Changes to the proposal:**
- the junction cost is dropped;
- three world fixes come first (R8):
  - Veronelli out of the cars' routes, or made one-way;
  - the lanes at Turati;
  - a longer view of the network's car for the traffic's knot-breaker (12 m to about 25 m).

## The proposal after the jam check (2026-12-09)

**The world stays as it is** (the owner: "save for later so we have fair comparison"). The world fixes, the road
rules among them, are listed in `plan/world-rules-later.md` and go in together at a later review.

**Session 3 as now proposed:**
- the three stage B arms (b0, b1, b2) for 12 h, from session 2's networks;
- hanging back priced at 1.5 instead of 1 in every arm;
- no junction cost;
- yardsticks g288 and session 2's cand3.

It starts only on the owner's word.
