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

- **Builds:** HEAD 0b9e6c8 plus the route-planning limit (e018adc) and the allocation-free distances (9c1505e).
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

- **Builds:** HEAD around 964af74, which includes the walls, glass and railings.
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

- **Build:** branch `perf` rebased on main at c842f27 (warming and the shared build on by default; the one-pass road layers and the reach test behind switches, off).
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

- **Build:** `perf` at 2ff0fe9: the camera's descent stepped through twelve seconds before the first frame (the coordinator's ruling: hand over on the chase view).
- **Query:** plain `?v=next`, `tools/perf/jobs-opening.json`. **Machine:** 7.9 GB of headroom (9.6 at 11:48); other load not read.
- **The frames** at 1, 2, 4, 6, 10 and 15 s after ready (all six looked at): the chase view behind the car in every one, the finished warm look (leaves on, ground dark, warm light). The first frame's mark: camera 19 m from the car.
- **Ready after 15.9 s** (`readyAtMs` 15 085), against 12.8 s seven minutes before on the same code without the hold. Every stage came later in this run (the workers done at 6.4 s against 5.5, the programs ready at 13.7 s against 11.0); the hold itself is 720 steps of the camera's easing, about a millisecond. One run each: the difference is not attributed.

## 2026-12-10 ~13:00: the final checks on main after every branch was merged (`final-*.json`)

HEAD 8de1cfb. Every run was on a quiet machine, with 10.5 to 10.8 GB of headroom.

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
- HEAD 51e11ae. Four runs alternated: on, off, on, off (`?v=next` against `?v=next&cull=-reach`), each with A held for 10 s and two 20 s drives from A.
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
