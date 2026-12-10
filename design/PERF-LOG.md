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
| w2: the first frame's misses fixed | 15.8 s | 14 978 | 9 | 688 ms | 5.0 s | 0 |
| w3: the house fronts' program asked for as the page opens | **12.6 s** | **11 802** | 12 | 747 ms | 6.1 s | 0 |
| d1: warming and sharing off (the always-on changes only) | 30.2 s | 28 970 | 15 | 12 394 ms | 23.0 s | |
| c1: the classic app | 8.6 s | 6 933 | 7 | 2 890 ms | 5.4 s | |

**What the numbers show:**
- **The load is down from 34.0 to 12.6 s.** No frame behind the loader waits for a program any more: the thread waited 0.74 s in all for links (20.4 s before), and nothing was made after the warm-up.
- **The critical path is now one program:** the house fronts' (`facade-next-v1-walls-blind`) takes the browser 6.3 to 8.3 s to build (w2: made at 7.1 s, ready at 13.4 s; w3: asked for at 1.85 s, ready at 10.1 s, slower with the workers beside it). Every other program is ready by 9.9 s.
- **The workers:** the pavements' worker is the longest (2.1 s alone in d0, 3.3 s with the three side by side and the world being built).
- **Long tasks over 200 ms that remain** (w3): the look's sky prefiltered at the start (0.74 s: its programs made in the frame), the simulation's world, traffic and first trip (0.45, 0.75, 0.46 s: `src/sim`, not this lead's), the city, furniture and tree rows (0.25 to 0.31 s), two asks (0.31, 0.24 s, cut finer since), the first frame (0.65 s, of which 0.35 s textures that arrived during the wait, sent ahead since), the reveal (0.25 s).
- **The opening:** at 1 and 2 s after ready the descent is still in motion (`w3-open-01s.jpg`, `w3-open-02s.jpg`, looked at): it now plays on screen from the hand-over, where before it ran behind the loader (`open-01s.jpg` shows the chase view at 1 s). The look in those frames is the finished one: leaves on, the ground dark. From 4 s on the frames show the chase view as before (`w3-open-04s.jpg`, looked at).
