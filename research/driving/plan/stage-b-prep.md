# Stage B preparation (2026-12-09, during session 2)

Code built while session 2 trains, all behind switches that are off by default. With them off, g288 drives
bit-identically on the same trips (`honest-check/`), and the running session 2 restarts unchanged after a reset.

## What is ready

| Plan item | What | Switch |
|---|---|---|
| 18 honest sensors | Rear and side lidar (inputs 27–31), every ray 0.3 s earlier (32–43), tram tracks on the route ahead (44), the camera's line of sight to the signal head (a tram hides it; the last state seen is kept) | `INPUTS=45 HONEST=1` |
| 18 (f) radar | Inputs 14–15 from a real ACC radar (below) | `RADAR=path` (or `cone`) |
| 18 (e) fade | Inputs 14–15 scaled down over generations | `LEAD_FADE=start,gens` (not used: below) |
| 11 smoothing genes | 2 genes after the weights, `out = α·previous + (1 − α)·network`, start at 0 | `SMOOTH_GENES=1` |
| 19 weighted trips | Every other trip turns across tram tracks or crosses them with no light | `TRIP_MIX=tramturn` |
| 17 probation | 24 paired trips after qualifying, 1 SE margin (bootstrap) | on in session 2 |
| 7 (B) second yardstick | The stage's base drives every generation beside g288 | `REF2=` |
| 12 arms mode | `node tools/program.mjs arms` starts b0, b1, b2 (tools/session-env.mjs `ARMS`), each 4 workers and 64 networks, after a memory check (drops b0 first); `arms-status` | |
| 5b (part) | Error stops restart from the checkpoint (three within an hour end it); the last 3 checkpoints kept, a broken one falls back | on |
| 16 tram brake | A tram driver's late emergency brake (below) | `TRAM_REACT=1` |

The networks widen without loss: 27 inputs → 45, with or without the genes (`tools/race.ts` `fromWeights`).

## Inputs 14–15: an ACC radar instead of fading them out

The plan faded inputs 14–15 (the route radar: gap along the route and closing speed) to zero over 60 generations.
Session 1's networks lean on them hard. Candidate 3 on the same 24 trips, honest sensors on
(`lead-fade/`):

| Inputs 14–15 | Crashes a trip | Close calls s/km | Weaving a km |
|---|---|---|---|
| Full (today) | 0.38 | 1.7 | 49 |
| At 0.9 | 0.54 | 6.5 | – |
| At 0.67 | 1.46 | 20.5 | – |
| Cone radar (±10°, straight ahead) | 0.33 | 2.3 | **82** |
| **ACC radar on the predicted path (`RADAR=path`)** | **0.29** | **1.7** | **48** |

g288: 0.25 crashes a trip today; cone radar 1.04 (weaving 136); ACC radar 0.21 (weaving 80).

A tenth off the input already costs 40% more crashes, so a fade would wreck the population long before it adapted.
The plain cone loses the car ahead in every bend, and the car weaves. The ACC radar is what real cars carry:

- its target is the nearest vehicle on the car's predicted path (the sat-nav route and the lane camera, as
  predictive ACC does) inside a ±45° field of view;
- it reports the straight-line range and the Doppler closing speed along the line of sight, not distance along the
  route;
- it needs a line of sight that stays on the road, so it doesn't see round corner blocks.

It meets the input rule (PLAN.md 3.1) and drives the same as today's inputs, so stage B's sensor arm b2 uses it from
the start. The other honest sensors join with zero weights, as planned.

## The tram brake check (item 16)

All 72 of g288's tram crashes in its 48 h review drives replay to the same second
(`tram-check-review-g288.md`):

- **49:** the tram was moving 1.5 s before;
- **38:** ...and never braked;
- **21:** ...and the car was predictably entering its path (heading and speed held, within 2.5 m inside 2 s).
  Several trams were still speeding up into the crash.
- **23:** the tram was standing or crawling. Several of these repeat within seconds on one drive: the car is put back
  beside the tram it just hit.

The plan's condition holds, so trams get a driver's late emergency brake (`TRAM_REACT=1`, `src/sim/trams.ts`). A
moving car predicted in front of the nose within 2 s, seen for 0.7 s, makes the tram brake at 6 m/s².

**On the 47 drives that had tram crashes:** tram crashes 72 → 16, car crashes 28 → 39, all incidents 122 → 88.
Those drives were chosen for their tram crashes, so this overstates the gain. A fair test on 48 drives not chosen by
outcome follows below.

**The second half (48 drives with no tram crashes at baseline, the first 48 of the other 145 seeds):**

| | Baseline | Tram brake |
|---|---|---|
| Tram crashes | 0 | 10 |
| Jams, nothing moving | 1 | 13 |
| Car crashes | 40 | 31 |
| All incidents | 67 | 77 |
| Standing | 22% | 26% |

This half was chosen by outcome too, the other way round. Together the two halves cover the effect:

- where trams crashed, the brake prevents most of it;
- where they didn't, it creates tram crashes and jams.

Scaled to all 192 drives, about 88 + 77 × 145/48 ≈ 320 incidents against 285, so about 10–15% worse. Most of that
is jams: a tram braking for cars that would have cleared its path, and holding traffic in a junction.

**Verdict: not adopted.** `TRAM_REACT` stays off. A version worth trying would act only on a moving tram (over
3 m/s), ignore a car that is already braking or yielding, and release as soon as the tram stands. The bigger lever
is still the network: 86% of g288's tram incidents were visible to its sensors 1.5 s before (session 1 review).
Whether trams get a brake is a world change, so it waits for a review either way (R8).
