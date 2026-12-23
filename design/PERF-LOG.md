# Performance log: on-screen readings

Every reading here was taken with `tools/perf/live-bench.mjs`:
- one fresh-profile Chrome window on the desktop, visible and focused;
- 1891 x 884 at 1x, on the 165 Hz display, RTX 2070, vsync on;
- taken under the desktop browser lock (`tools/perf/desk-lock.sh`).

Frame intervals are in ms. On this display a frame lands on 6.06, 12.12 or 18.2 ms, so holding 60 fps means a frame within 12.12 ms. The JSON files are in `review/` (gitignored).

Earlier readings are in `DIRECTION.md`:
- §9.4j: the first on-screen run, culling on and off;
- §9.4k: after the work was spread across frames.

## 2026-12-10 ~05:35: the default against the hot look and new ground (`live-k3-default.json`, `live-k3-hot.json`)

- **Builds:** HEAD fbb3489 plus the route-planning limit (fbb3489) and the allocation-free distances (fbb3489).
- **Queries:** `?v=next` against `?v=next&lw=hot,setts,tarmac,paving,decals`.
- **Machine:** busy with another project's work. CPU was about 67% during the default run, and the two runs were 7 minutes apart.

| | default: median / 95th / worst | hot + ground: median / 95th / worst | over 20 ms, of 1,200 |
|---|---|---|---|
| A held | 10.1 / 12.9 / 16.1 | 8.5 / 12.9 / 20.5 | 0 / 1 |
| drive from A, first | 12.0 / 16.7 / 28.1 | 9.9 / 13.5 / 20.6 | 6 / 1 |
| drive from A, second | 12.8 / 18.3 / 27.1 | 11.3 / 17.3 / 24.7 | 25 / 7 |
| drive from M | 12.2 / 18.7 / 31.6 | 7.4 / 11.8 / 19.3 | 33 / 0 |
| M held | 7.3 / 10.2 / 18.5 | 6.2 / 8.0 / 12.5 | 0 / 0 |
| H held | 6.1 / 8.1 / 13.2 | 6.2 / 8.3 / 14.4 | 0 / 0 |

**What the numbers show:**
- The hot grade and the packed ground cost nothing that can be read. Draw calls are the same (the drive from A: 551 to 579 scene calls, M 235 to 247) and GPU time is not higher. The default run's worse figures follow the machine's load, not the build. The two identical drives within one run differ by about 1 ms at the median.
- **The longest frames now are draw spikes and probe faces.**
  - The draw part reaches 23 ms in single frames at 680 to 860 calls.
  - The reflection probe's face adds 4 to 9 ms when it lands.
  - The simulation's part peaks at 2 to 6 ms, down from 8 to 13 (§9.4k).
- **Not met yet:** a 95th percentile within 12.12 ms on the drive from A.

**One load never started:** no load marks at all, while the next attempt loaded in 32 s. At that moment another worker's unfinished interface code was in the shared checkout. From then on each worker other than the look lead works in its own git worktree.

## 2026-12-10 ~07:10: the full look against the same look without walls (`live-k4-all.json`, `live-k4-nowalls.json`)

- **Builds:** HEAD around e8e0694, which includes the walls, glass and railings.
- **Queries:** `?v=next&lw=all` against `?v=next&lw=hot,setts,tarmac,paving,stone,park,decals`.
- **Machine:** quiet, with 6.4 and 10.5 GB of headroom. The runs were 29 minutes apart, and both waited about 26 minutes in the lock queue.

| | full look: median / 95th / worst | without walls: median / 95th / worst | over 20 ms, of 1,200 |
|---|---|---|---|
| A held | 7.6 / 11.0 / 14.1 | 7.3 / 11.0 / 18.4 | 0 / 0 |
| drive from A, first | 9.5 / 13.1 / 18.5 | 9.6 / 13.4 / 18.8 | 0 / 0 |
| drive from A, second | 10.1 / 15.5 / 24.4 | 9.2 / 12.7 / 24.0 | 10 / 1 |
| drive from M | 6.1 / 9.5 / 17.5 | 6.1 / 9.5 / 17.1 | 0 / 0 |
| M held | 6.4 / 8.4 / 13.3 | 6.1 / 6.8 / 14.1 | 0 / 0 |
| H held | 6.1 / 12.2 / 14.4 | 6.1 / 6.7 / 13.3 | 0 / 0 |

**What the numbers show:**
- **The walls cost little that repeats.** The scene's GPU time is 4.7 against 4.5 ms at A held, with the same draw calls. The one larger gap, the second drive from A (95th 15.5 against 12.7 ms), is a single sitting and is not seen in the first drive.
- **The full look on a quiet machine runs the drive from A at 95 to 105 fps median,** better than any earlier reading of the default.
- **Not met yet:** a 95th percentile within 12.12 ms on the drive from A (13.1 to 15.5).
- **The longest frames are draw spikes at 700 to 830 calls,** and one simulation step at 6.5 to 8 ms.

## 2026-12-10 ~10:53 to 11:04: the load, warmed and shared (`load-w1.json` to `load-w3.json`, `load-d1.json`, `load-c1.json`)

- **Builds:** branch `perf`, one commit after another in the sitting (the warming and the shared build behind `?warm=1&split=1`; both are the default from `9946707`).
- **Queries:** `?v=next&perf=load&warm=1&split=1` three times with fixes between, then `?v=next&perf=load` with warming and sharing off, then the classic app (`?perf=load`).
- **Machine:** 10.0 to 10.3 GB of headroom; other projects' load not read.
- **The before:** `load-d0.json` (the previous lead's run of `?v=next&perf=load` on main's code): ready after 34.0 s, `readyAtMs` 33 241, 16 long tasks of which 10 over 200 ms, the worst 13.6 s, 25.2 s in all.

| | ready after (harness) | `readyAtMs` | long tasks over 200 ms | worst | all long tasks | programs made after the warm-up |
|---|---|---|---|---|---|---|
| w1: warming and the shared build | 16.8 s | 16 077 | 11 | 1 378 ms | 7.0 s | 8 (1.1 s of waiting) |
| w2: the first frame's misses fixed | 15.8 s | 14 978 | 9 | 688 ms | 5.0 s | 1 (the far city, found by a second look and built before the first frame: 1 s more waiting) |
| w3: the house fronts' program asked for as the page opens | **12.6 s** | **11 802** | 12 | 747 ms | 6.1 s | 0 |
| d1: warming and sharing off (the always-on changes only) | 30.2 s | 28 970 | 15 | 12 394 ms | 23.0 s | |
| c1: the classic app | 8.6 s | 6 933 | 7 | 2 890 ms | 5.4 s | |

**What the numbers show:**
- **The load is down from 34.0 to 12.6 s.** No frame behind the loader waits for a program any more: the thread waited 0.74 s in all for links (20.4 s before), and nothing was made after the warm-up.
- **The critical path is now one program:** the house fronts' (`facade-next-v1-walls-blind`) takes the browser 6.3 to 8.3 s to build (w2: made at 7.1 s, ready at 13.4 s; w3: asked for at 1.85 s, ready at 10.1 s, slower with the workers beside it). Every other program is ready by 9.9 s.
- **The workers:** the pavements' worker is the longest (2.1 s alone in d0, 3.3 s with the three side by side and the world being built).
- **Long tasks over 200 ms that remain** (w3): the look's sky prefiltered at the start (0.74 s: its programs made in the frame), the simulation's world, traffic and first trip (0.45, 0.75, 0.46 s: `src/sim`, not this lead's), the city, furniture and tree rows (0.25 to 0.31 s), two asks (0.31, 0.24 s, cut finer since), the first frame (0.65 s, of which 0.35 s textures that arrived during the wait, sent ahead since), the reveal (0.25 s).
- **The opening:** at 1 and 2 s after ready the descent is still in motion (`w3-open-01s.jpg`, `w3-open-02s.jpg`, looked at): it now plays on screen from the hand-over, where before it ran behind the loader (`open-01s.jpg` shows the chase view at 1 s). The look in those frames is the finished one: leaves on, the ground dark. From 4 s on the frames show the chase view as before (`w3-open-04s.jpg`, looked at).

## 2026-12-10 ~11:48: the wrap-up, plain `?v=next` on the rebased branch (`live-opening-final.json`, `live-drive-final.json`)

- **Build:** branch `perf` rebased on main at b03b649 (warming and the shared build on by default; the one-pass road layers and the reach test behind switches, off).
- **Machine:** 9.6 GB of headroom; nothing else in the lock queue.
- **The opening** (`tools/perf/jobs-opening.json`): ready after **12.8 s** (`readyAtMs` 12 060; the previous lead's same run: 33.7 s). Frames looked at: 1 s (the descent still coming down past a house front, the look finished: leaves on, ground dark), 4 s and 15 s (the chase view, the finished warm look). No program was made after the warm-up; 10 long tasks over 200 ms, the worst 794 ms.
- **The drive** (`tools/perf/jobs-drive.json`, a second load, ready after 12.5 s):

| | median / 95th / 99th / worst | over 20 ms | scene calls |
|---|---|---|---|
| A held | 11.7 / 17.9 / 23.8 / 37.9 | 19 of 829 | 592 |
| drive from A, first | 16.2 / 26.8 / 38.2 / 52.5 | 262 of 1,184 | 747 |
| drive from A, second | 14.0 / 19.7 / 25.3 / 46.2 | 50 of 1,200 | 759 |
| drive from M | 6.4 / 10.3 / 13.5 / 28.1 | 1 | |
| M held | 6.1 / 7.6 / 8.5 / 12.5 | 0 | |
| H held | 6.2 / 12.5 / 13.5 / 15.0 | 0 | |

**What the numbers show, and what they do not:**
- At A and on the drive from A these are worse than the 07:10 readings above (drive from A 9.5 / 13.1). The scene draws 592 calls held at A and 750 driving (551 to 579 then); the longest frames are draw (21 to 46 ms) at 940 to 1,130 calls, the GPU 24 to 52 ms in them.
- Not attributed. The census at A (w1) found the ground's tiles drawn 230 times where the count by meshes in sight was 29: since the far city came in, the stage pushes the camera's far plane to 40 km and three draws every ground tile in the wedge to the map's edge (the view tests them against the horizon only). That predates this branch; `?cull=+reach` tests them against the view's own frustum and is not yet proven by pictures. Main also made the built gutter, the tree pits and the night's light the default since the 07:10 reading. The load now hands over 20 s sooner, so the first jobs run while the stream, the relief and the probe are still settling; the second drive from A reads better than the first.
- No same-hour run of main's code was made to compare.

## 2026-12-10 ~11:55: the opening held behind the loader (`live-opening-hold.json`)

- **Build:** `perf` at 7f6aa58: the camera's descent stepped through twelve seconds before the first frame (the coordinator's ruling: hand over on the chase view).
- **Query:** plain `?v=next`, `tools/perf/jobs-opening.json`. **Machine:** 7.9 GB of headroom (9.6 at 11:48); other load not read.
- **The frames** at 1, 2, 4, 6, 10 and 15 s after ready (all six looked at): the chase view behind the car in every one, the finished warm look (leaves on, ground dark, warm light). The first frame's mark: camera 19 m from the car.
- **Ready after 15.9 s** (`readyAtMs` 15 085), against 12.8 s seven minutes before on the same code without the hold. Every stage came later in this run (the workers done at 6.4 s against 5.5, the programs ready at 13.7 s against 11.0); the hold itself is 720 steps of the camera's easing, about a millisecond. One run each: the difference is not attributed.

## 2026-12-10 ~13:00: the final checks on main after every branch was merged (`final-*.json`)

HEAD 7f6aa58. Every run was on a quiet machine, with 10.5 to 10.8 GB of headroom.

- **The opening** (plain `?v=next`): ready after 13.3 s (`readyAtMs` 12528). The frames at 1, 2, 4, 6, 10 and 15 s after ready all show the chase view in the finished warm look (`review/final-open-*.jpg`).
- **The classic app** (no `?v=next`): ready after 10.4 s, and unchanged (`review/final-classic.jpg`).
- **The drive**, the default against `cull=+reach` (the view tests the city's entries against its own frustum; off by default because it has no pixel proof yet):

| | default: median / 95th, over 20 ms, scene calls | `cull=+reach` |
|---|---|---|
| A held | 9.4 / 11.3, 0, 584 | 7.2 / 13.1, 1, 315 |
| drive from A, first | 13.5 / 18.1, 25, 762 | 10.0 / 14.8, 3, 476 |
| drive from A, second | 13.3 / 18.0, 16, 761 | 10.6 / 16.4, 10, 489 |
| drive from M | 6.5 / 10.4, 0, 209 | 6.0 / 9.5, 0, 207 |
| M held, H held | 6.1 / 7.3 and 6.2 / 12.9 | 6.1 / 6.9 and 6.3 / 13.0 |

**What the numbers show:**
- The drive from A is slower than at 07:10 (9.5 / 13.1) on main as well as on the performance branch. The day's world additions caused it, chiefly the 40 km far plane, which draws every ground tile out to the map's edge.
- `cull=+reach` takes about 290 scene calls off at A and brings the drive back to about 100 fps at the median.
- **First open item:** prove `cull=+reach` pixel-identical, then make it the default.

## 2026-12-10 ~16:00: `reach` proven on pictures and made the default (`reach-proof*.json`, `reach2-*`, `reach3-*`)

**The change.** The view tests the city's entries (ground, pavements, road layer, house blocks) against its own frustum, whose far plane is the rig's, not the 40 km plane the stage draws the far city with. The rig records that plane (`CameraRig.farPlane`) and the view takes it as an argument, so the cut no longer depends on who set the camera's far plane last.

**Comparing pictures.** `__milano.ab` and `abDrive` draw each picture twice, with `reach` on and off, and compare them pixel by pixel at zero tolerance. `abDrive` now takes the same switch as `ab`.

**First run** (the cut at every height):
- It failed at one view. Looking across the map from the north-east corner, 300 m out (about 110 m up), a strip on the far horizon differed by up to 13 levels by day and 40 at night. The far city's lit windows stood in for the real blocks there (`review/reach-night-diag-ne-300-diff.jpg`).
- Every street view and the south-west diagonals were identical.

**The fix.** The cut applies only with the camera under 20 m (`REACH_BELOW`, cull.ts). From there, what lies past the rig's far plane is behind the houses or within a pixel of the horizon.

**Second run** (`?v=next`, day and night). Every view from above has the same calls on and off and zero changed pixels, the north-east corner included. Street views where the cut works:

| view | scene calls, off / on | result |
|---|---|---|
| A, day | 591 / 354 | 1,014 px (max 17) in one run, 0 in the first run's identical cut |
| A, night | 585 / 348 | 1 px, by 1 level |
| H | 240 / 153 | 0 |
| A, frozen view | 569 / 323 | 0 |

**Third run** (attribution):
- **A, three times over with the culling toggled:** 116 px at 1 level, then 0, then 0. Noise.
- **No-change control at Z** (the ~1,000 px class seen at Z, T and in control-A): the same noise.

**The drives from A** differ at the same samples with `reach` toggled and with a control that only re-takes the view (`__resort`, the culling unchanged):

| sample | `reach` toggled | control |
|---|---|---|
| 25 | 105 and 111 px | 111 px |
| 29 | 30 to 32 px | 40 px |

- These are the frozen view's known allowance (DIRECTION.md 9.4k, "Proof that the spreading hides nothing"), around the tram shelter a few hundred metres down the street (`review/reach3-drive-a-diff-0.jpg`), well inside the cut.
- The drive from M is identical in all 60 samples.

**Harness.**
- Chrome now starts with `--disable-backgrounding-occluded-windows`, `--disable-background-timer-throttling` and `--disable-renderer-backgrounding`. A window covered by other windows on the desktop was taken as hidden, its timers slowed to one a second, and a 1,200-frame stepped proof never finished.
- Capture names must be lower case; the helpers now lower-case them.

**Default.** `reach: flag('reach')`, so `?cull=-reach` and `?cull=0` still turn it off.

## 2026-12-10 ~17:30: `reach` timed on screen against `cull=-reach` (`reach-timing-*.json`)

**Setup.**
- HEAD 7f6aa58. Four runs alternated: on, off, on, off (`?v=next` against `?v=next&cull=-reach`), each with A held for 10 s and two 20 s drives from A.
- Commit headroom was 6.6 to 10.9 GB, but the machine was busy: the world lead's checks were running and so was the other project's lock traffic. Absolute times are all above the 13:00 reading, so only the alternated pairs are compared.
- Every job was visible.

| | on: median / 95th, scene calls | off: median / 95th, scene calls |
|---|---|---|
| A held (mean of 2) | 10.4 / 13.6, 350 | 11.6 / 15.5, 551 |
| drive from A, first (mean of 2) | 13.4 / 19.1, 438 | 16.7 / 33.0, 519 |
| drive from A, second (mean of 2) | 14.2 / 23.6, 431 | 18.8 / 28.4, 739 |

- **Off-1's first drive** drew 308 scene calls at 12.3 ms, below every other off run (729 to 741). It looks like a drive that went elsewhere or ran before the stream settled, so it is not trusted.
- **On-1's second drive** had one 890 ms frame (worst), which sets its 99th percentile. Not attributed.

**Result.** Leaving that pair aside, `reach` takes about 300 scene calls off the drive and 3 to 4.5 ms off its median. The draw calls match the 13:00 reading (476 against 762).

**The opening** (`jobs-opening.json`, `review/open-*.jpg`; all frames looked at):
- Ready after 27.2 s on the busy machine. Every frame shows the chase view on the Bastioni in the finished warm look, with the far end of the avenue whole.
- The shot asked for at 2 s was taken at 6.6 s, and the 4 s and 6 s shots at 6.7 and 6.9 s, so no frame came for about 5 s after ready. The walls shader's compile (open item) is the likely cause; this run does not show it.

## 2026-12-10 ~17:50: the starting point of the stability work (`base-*.json`)

- **Build:** 7f6aa58 (main at the hand-over: `reach` on by default).
- **Machine:** quiet, 12.3 to 12.5 GB of headroom, the lock free.
- **Readings:** `tools/perf/jobs-views.json` (`bench`, pinned at full detail, no beat), `jobs-trace.json` and
  `jobs-census.json`; the overview views are `__milano.place({ cam })` at 300 m (`[-520, -760, 300, 1.12, -60]`),
  1,200 m (`[-300, -420, 1200, 0.85, -90]`) and 2,500 m (`[-222, -406, 2500, 0.6, -90]`, the city view's own).

| | median / 95th / 99th / worst | over 20 ms | GPU median | scene / shadow calls |
|---|---|---|---|---|
| A held | 9.1 / 11.4 / 12.8 / 16.3 | 0 | 8.9 | 350 / 102 |
| drive from A | 11.8 / 16.5 / 19.2 / 26.2 | 9 | 8.0 | 425 / 98 |
| drive from M | 8.5 / 12.9 / 15.7 / 24.7 | 5 | 6.1 | 206 / 63 |
| night, A held | 10.0 / 12.4 / 13.7 / 16.8 | 0 | 9.6 | 356 / 102 |
| 300 m out | 13.8 / 16.6 / 18.3 / 29.2 | 2 | 13.3 | 594 / 89 |
| 1,200 m out | 15.8 / 20.3 / 24.2 / 35.5 | 37 | 15.0 | 818 / 126 |
| 2,500 m out | 21.8 / 31.8 / 33.9 / 38.0 | 295 of 450 | 20.9 | 1,225 / 162 |
| street to the city view and back | 19.1 / 36.9 / 50.7 / 82.8 | 402 of 877 | 14.6 | 710 / 122 |

**What the numbers show:**
- **From above the frame is the page sending draws.** At 2,500 m the main thread spends 21 ms in the drawing a frame
  and the timer queries read the same: the card waits for the calls. The census (`base-census.json`) counts 1,414
  calls, of which about 1,100 are the flat layers' tiles: road paint 294 (147 of them second passes of a two-sided
  blended material), the gutters and skirts 255 (84), road strips 166 (83), pavements 228, ground 93. House blocks 78
  in the scene and 90 in the shadow map.
- **The climb drops frames of 70 to 83 ms**: the stream sending house cells to the card two at a time as the reach
  widens (`cells +2`, `geometries +1` in those frames), and once the network card's 28 ms redraw.
- **The app as it runs is not what `bench` measures.** `bench` pins quality 4 and resolution 1. Left alone, the old
  step-down (`Stage.adapt`) read the frames right after the hand-over as slow and stepped quality 4 to 3 at +1.3 s
  (the occlusion pass to half resolution: three programs built in the frame, waits of 129, 205 and 121 ms, a 482 ms
  task), then to 2, 1 and 0 and the resolution to 0.85 and 0.75 by +8.8 s (`d1-tour-base.json`). It came back up
  only after 4 s under 9 ms of GPU time, which the street view never gives. The owner's "compile stall" after the
  load and the softer, flatter picture both come from it; no other program was made after ready (night, both looks,
  the city view, the modes and the sensors were toured).

## 2026-12-10 ~19:00: pictures of the stability work (`proofs-1.json`, `lods-1.json`, `lods-2.json`)

- **Build:** `perf-stable` at 0a8e8b8 to 2957b80; `?v=next&districts=1` for the proofs (districts were opt-in then).
- **How:** `__milano.ab` at zero tolerance, each switch toggled on one held moment (`tools/perf/jobs-proofs.json`).

| switch | where | pixels that differ (largest difference) | scene calls off / on |
|---|---|---|---|
| none (the noise) | A, twice | 1,156 (23), then 0 | 347 / 347 |
| flat blended layers in one pass | A, S, H, M, Z, T, D | 0 at every one | A 347 / 298, Z 265 / 220, M 204 / 173 |
| the same | A at night | 0 | 349 / 300 |
| flat layers whole | owner's junction (95 m) | 5 (1) | 196 / 112 |
| the same | 300 m, north-east diagonal 300 m, 1,200 m, 2,500 m | 2 (2), 1 (1), 2 (1), 0 | 587 / 197, 1,948 / 214, 756 / 118, 1,137 / 120 |
| the same | 1,200 m at night | 0 | 757 / 119 |
| house districts | 1,200 m; 2,500 m; 2,500 m at night | 0; 29 (115); 4 (44) | 157 / 118; 186 / 120 |

The 29 pixels at 2,500 m are two spots on roofs where two cells' roofs meet (`review/p-districts-o2500-diff.jpg`,
looked at): coplanar faces whose draw order changed.

**Levels of detail, looked at** (`review/lod-*.jpg`, each car from a ladder of distances and then with each level
forced at 14 m):
- the Punto's far copy (before the fix, `lods-1`) stood its wheels out of the body on both sides; after the fix
  they sit in the arches (`lod-traffic-punto.jpg`, last cell);
- every far copy shows dark patches with the level forced: the Fiat's roof (a hole in the simplified shell), the
  Prius's flank and front (`lod-parked-fiat-500.jpg`, `lod-traffic-prius.jpg`); mid and near are clean;
- at the owner's junction no two cars stood closer than a car's length (38 cars within 250 m).

## 2026-12-10 ~19:45 to 20:05: the stability work timed (`alt-*.json`, `final-*.json`, `proofs-street.json`, `proofs-farhide.json`)

- **Build:** `perf-stable` at 274d6cb (the far-hide sets off by default) for the final runs; 145befc to 274d6cb for
  the alternation. Lock held as one sitting; the machine's other load not read (headroom 7.5 to 10.7 GB).

**Old against new, alternated** (`jobs-alt-short.json`, pinned at full detail, no beat). Old is the new code with
every change switched off: `?pace=0&govern=0&batches=0&districts=0&single=0&keepcells=0&carfar=42&farhide=0`.

| run (in order) | load | A held: median / 95th / 99th / worst, scene calls | drive from A: median / 95th / 99th / worst, scene calls |
|---|---|---|---|
| new 1 | 39.7 s (the server's first start: its dependency cache was rebuilt) | 9.0 / 12.0 / 13.2 / 15.2, 297 | 11.3 / 16.9 / 20.0 / 27.5, 351 |
| old 1 | 15.7 s | 12.0 / 15.1 / 16.3 / 18.0, 348 | 19.6 / 26.0 / 29.5 / 41.8, 445 |
| new 2 | 17.2 s | 10.2 / 12.4 / 13.6 / 15.6, 297 | 13.8 / 18.6 / 21.6 / 26.6, 367 |
| old 2 | 16.0 s | 11.5 / 13.5 / 14.3 / 16.3, 347 | 16.8 / 22.2 / 26.3 / 33.9, 443 |

The street is faster with the new code in both pairs (the earlier `after-pinned.json`, which read slower than the
starting point, was the machine). The load may be about a second longer (one clean pair: 17.2 against 15.7 and
16.0 s): the house cells and districts are sent while the programs build. The final runs below loaded in 13.7 and
14.3 s.

**The app as it runs** (`final-governed.json`: `bench({ governed: true })`, the beat and the governor at work; the
gaps between frames drawn counted in the display's blanks from the frame callbacks' own times):

| view | frames | gaps of 3 blanks (18.2 ms) | longer | longest gap | page time per frame, median / 95th / 99th | scene / shadow calls | governor |
|---|---|---|---|---|---|---|---|
| A held | 565 | 565 | 0 | 18.6 | 11.1 / 13.4 / 15.2 | 297 / 100 | full |
| drive from A | 1,114 | 1,107 | 6 of 4 blanks | 24.3 | 10.4 / 15.6 / 19.7 | 356 / 99 | full |
| drive from M | 1,101 | 1,068 | 28 of 4, 3 of 5, 1 of 6 | 60.6 | 11.9 / 18.5 / 21.5 | 172 / 65 | full |
| night, A held | 566 | 565 | 0 | 18.6 | 11.1 / 14.3 / 15.8 | 307 / 102 | full |
| night, drive from A | 1,091 | 1,038 | 36 of 4, 15 of 5, 1 of 6 | 36.5 | 13.0 / 20.5 / 27.8 | 379 / 99 | detail 0.85 for part of it (page 18.1 ms, 19 % of beats missed when it stepped) |
| 300 m out | 562 | 561 | 0 | 18.5 | 7.2 / 9.5 / 10.2 | 200 / 89 | full |
| 1,200 m out | 561 | 561 | 0 | 18.6 | 6.1 / 8.1 / 8.9 | 136 / 85 | full |
| 2,500 m out | 561 | 561 | 0 | 18.5 | 4.4 / 6.3 / 7.3 | 138 / 88 | full |
| the owner's junction, 95 m | 561 | 560 | 0 | 18.4 | 5.3 / 7.4 / 8.6 | 114 / 102 | full |
| street to the city view and back | 961 | (not counted) | | 48 (frame record) | 8.2 / 15.3 / 19.2 | 262 / 95 | full |

(A gap of one or two blanks appears once in a few runs: a frame drawn early after the beat restarted.)

**From the hand-over** (`final-tour.json`, `?perf=load`, the app untouched): the first 20 s from +0.9 s, drawn-frame
intervals 18.2 / 18.3 / 18.4 ms (median / 95th / 99th), one of 48 ms at +1.2 s, none over 50 ms. The same frame
read 61 and 73 ms in the two earlier tours of the new code (`d1-tour-new.json`, `d1-tour-2.json`) and 85 ms before
any change (where the old step-down's programs followed it). The page's part of it is 12 ms and no long task holds
the thread: the interface arrives then (the loader lifts from +0.45 s for 1.05 s, and the panels start to arrive at
+1.07 s, one every 80 ms, `--t-wait` and `--t-step` in `src/ui/next.css`), so it is the browser drawing the
interface, not the scene; not attributed further. Then night, both looks, the city view, evolve, drive and the sensors for 60 s: 18.2 / 18.3 / 24.2, one frame
of 133 ms when evolve starts its population (the simulation's step and the relief let go, `sim 9.6`). **No program
made after ready**, the count 102 throughout; one long task, 82 ms, at the hand-over itself. The governor stepped the
resolution to 0.9 for five seconds on the way up to the city view and back. Ready after 14.3 s (`readyAtMs` 13,386);
the house fronts' program built in 9.6 s, every program ready at 12.0 s.

**The opening** (`final-opening.json`): ready after 13.7 s; the shots asked for at 1, 2, 4, 6, 10 and 15 s came at
1.1, 2.1, 4.1, 6.1, 10.1 and 15.1 s (`review/final-open-*.jpg`, looked at: the chase view on the Bastioni in the
warm look).

**The resolution trial** (`final-gpu-trial.json`, `__milano.trial`, five turns each): at 1,200 m the timer queries read
14.8 ms at full resolution and 11.8 at 0.8 (scene 11.0 to 8.9, occlusion 1.06 to 0.68); at A 11.5 and 10.5.

**Pictures:**
- The whole flat layers at the street (`?batches=all`, not the default): 0 px at H, M, T, D and at night at A and M;
  156 px by 1 level at A, 66 px by 1 at Z; 73 px up to 40 levels at S, a cluster of road-wear specks where two tiles'
  marks overlap. Scene calls 300 to 194 at A, 218 to 124 at Z. Not taken: S changes, and drawn whole the ground behind
  the house fronts is shaded before the houses cover it, a cost not yet timed.
- The far-hide sets (`?farhide=1`): 1,285 px up to 34 levels at 1,200 m by day (the trams' windows show the street
  where their interiors stood), 164 px at night, 0 at 300 m. Off by default.
- Before and after from above (`review/fr-before-*.jpg`, `fr-after-*.jpg`, separate loads, so the cars and clouds
  differ): the same picture at 300, 1,200 and 2,500 m, the north-east diagonal and the owner's junction; mean colour
  within 0.3 of a level.

## 2026-12-10 ~20:40: no cap on the frame rate (the owner), measured on main after the three merges

The owner: "No, we don't need to implement the cap on fps". The beat is off by default since b0e3e7f (`?pace=16`
brings it back); the governor stays, with a 16.7 ms budget. Main at 2af21b8 (world-fit, perf-stable, traffic-fit),
`jobs-views-governed.json`, `review/uncapped-governed.json`, 1891 x 884, RTX 2070, 165 Hz.

The frame-gap recorder read nothing (`gaps.n` 0): it counts the pacer's drawn frames, which the pacer did not count
without a beat. Fixed in `FramePacer.skip` with this entry. So the intervals below are the bench's own `dt` (ms,
median / 95th / 99th / worst):

| View | dt | page's own frame |
|---|---|---|
| A held | 9.9 / 13.2 / 14.7 / 17.4 | 8.8 / 11.6 / 13.2 / 15.1 |
| Drive from A | 11.4 / 17.2 / 20.7 / 24.8 | 9.7 / 14.7 / 17.3 / 22.5 |
| Drive from M | 9.3 / 17.1 / 20.9 / 28.0 | 7.7 / 14.9 / 18.0 / 26.8 |
| Night, A held | 9.8 / 13.3 / 14.8 / 16.5 | 8.2 / 10.6 / 12.2 / 15.1 |
| Night drive | 12.0 / 19.0 / 21.3 / 31.4 | 10.1 / 16.3 / 19.4 / 28.9 |
| 300 m / 1,200 m / 2,500 m held | 12.6 to 13.1 / 19.1 to 19.4 / 20.3 / 21.9 to 22.4 | 5.2 to 6.3 at the median: the card holds these |
| Owner's junction, 95 m | 7.4 / 11.2 / 12.8 / 19.5 | 6.4 / 8.1 / 9.1 / 12.0 |
| Street to city view and back | 12.7 / 21.9 / 26.5 / 66.7 | 8.0 / 15.0 / 21.2 / 46.4 |

The governor took no step in any view (lod 1, res 1, empty log). Not settled by this run:
- The load: 30.7 s, ready at 29.8 s, but the script started only at 11.4 s (the review server's first, cold
  transform after the merges), and the worker's parts ran 3 to 30 times their usual length (map parsed in 3.4 s
  against 0.1 s) with other projects' test runs on the machine and commit headroom just back to 6.4 GB. Not a load
  measurement; a controlled pair against 7f6aa58 is owed.
- With no beat the pacer still estimates the refresh, and in the views the card holds at two blanks it read 12.1 ms
  (no single blank in 240 gaps reads as a slower display). Harmless with the beat off; with `?pace=16` it would pick
  a 24.2 ms beat there. To fix before the beat is used again.

## 2026-12-22: page-side counts for the stream and stage 3 (cloud machine, software GPU: no frame times)

These are counts taken in the page (`__milano.draws()`, pictures by `__milano.ab`), not on-screen readings. The
on-screen comparison for each switch is one command on the desktop:
`node tools/perf/ab-bench.mjs "v=next&tiles=1" "multi=0"` (the switch's views and drives, on and off, side by side).

**The flat layers' tiles in one multi-draw from the street** (`src/render/perf/flatBatches.ts`, `?multi=0` as
before). Draw calls a frame, multi-draw against a call a tile; pictures compared at tolerance 6: 0 pixels differ at
every view in both builds.

| view | whole map | tiles (`?tiles=1`) |
|---|---|---|
| A | 315 to 203 | 284 to 182 |
| M | 194 to 144 | 197 to 131 |
| S | 266 to 240 | 257 to 211 |
| Z | 329 to 226 | 309 to 194 |
| D | 207 to 166 | 216 to 159 |
| H | 186 to 154 | 189 to 130 |

A layer whose tiles cast shadows keeps a call a tile (one in the tiled build, 21 tiles): the shadow pass would need
its own ranges.

**Sight for the pool's pieces, sorted in their own worker** (`src/render/pieces.worker.ts`, `?sight=0` off; the pool
test `?pool=1` with its pieces in `public/pool-test/`). The view's own cost first, during a drive from A in tiles
(360 frames at 1/60 s): 0.74 ms a frame on average, 2.9 ms at the 95th, 16.7 ms at worst; the horizon taken 110
times (0.9 ms median, 5 ms at the 95th), the entries sorted 111 times (0.7 / 2 ms). With the horizon off the six views
draw 0 to 37 calls more: little is left for it to leave out once the tiles are batched. The pool's pieces, laid by
the thousand, had no such test. Now, at the same place with sight off and on (pictures at tolerance 6: 0 pixels
differ at all six):

| view | piece triangles | copies left out | worker, ms |
|---|---|---|---|
| A | 989k to 671k | 15,887 | 7.8 |
| S | 1,102k to 675k | 21,490 | 21.9 |
| Z | 969k to 678k | 13,900 | 17.9 |
| H | 847k to 635k | 9,579 | 24.1 |
| M (30 m up) | 997k to 985k | 536 | 28.9 |
| D (111 m up) | 588k to 588k | 0 | 2.7 |

A drive from A (240 frames): 41 answers, the worker 5.8 ms median, 28.6 at the 95th; the page 0.3 ms median to
upload an answer, 0.5 at the 95th (its own sort was 5 to 14 ms every 8 m before); 14,000 copies left out at the
median; the camera never more than 1 m from where its answer was taken (each answer allows 2.5 m and more with
speed). Desktop: `node tools/perf/ab-bench.mjs "v=next&tiles=1&pool=1" "sight=0"`.

**The shadow map from high up kept until its frame moves** (`?shadowcache=0` as before). Maps drawn in 40 held
frames, every frame against kept: 300 m 40 / 40 (under 600 m, unchanged), 700 m 40 / 10, 1,200 m 40 / 10, 2,500 m
40 / 10; an orbit at 1,200 m, 2 degrees a frame: 23 in 90. Pictures at the four heights: 0 pixels differ. At 300 m
a map is 71 calls and 1.04 million triangles. Desktop: `node tools/perf/ab-bench.mjs "v=next&tiles=1" "shadowcache=0"`
(its jobs now hold views from 1,200 m and 2,500 m too).

**The simulation in its own thread** (`?simworker=0` as before). 900 steps from the start, seed 4242, the page's
thread per step: without the worker 3.55 ms mean, 1.5 median, 14.2 at the 95th, 28.7 at the 99th, 48 worst; with it
0.074 ms mean, 0.1 at the 95th, 0.2 at the 99th (taking in the snapshot and saying its events). The worker's own
step 1.9 to 4 ms here. Same seed both ways: equal to the last digit at six placed views, 300 steps on and through
10 s of Drive. Desktop: `node tools/perf/ab-bench.mjs "v=next&tiles=1" "simworker=0"` (the drives show it).

