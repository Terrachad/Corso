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
