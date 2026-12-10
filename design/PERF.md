# Performance: the load, the drive's draw calls, the frame's garbage

The performance lead's record. On-screen readings are in `PERF-LOG.md`; every number there and here that is a time
on screen comes from `tools/perf/live-bench.mjs`. Counters, load marks and node timings are diagnosis only.

## Where it started (2026-12-10, `review/load-d0.json`, `?v=next&perf=load`)

- 33.7 s from navigation to ready on the desktop (RTX 2070, 1891 x 884, the live harness's fresh profile).
- The worker built the city in one thread from 1.8 to 7.7 s: buildings 0.95 s, ground and skirts 0.84, trees
  0.67, road marks 1.1, pavements and kerbs 2.07.
- The start ran in one task of 3.5 s (7.7 to 11.2 s).
- The first frame behind the loader held the thread for 13.6 s, compiling shader programs one after another; the
  models that had arrived meanwhile were parsed and compiled after it, with more long tasks, until 33 s.
- 93 programs; the thread waited 20.4 s in all for their links. The slowest single program: 4.4 s.
- Long tasks: 16, 10 of them over 200 ms, worst 13.6 s, 25.2 s in all.

## What is built

Each behind a switch until it is measured, then made the default.

| What | Where | Switch | Proof |
|---|---|---|---|
| The build shared between three workers (house blocks and trees; ground and marks; pavements and kerbs) | `build.worker.ts`, `main.ts` | `?split=1` | `tools/perf/build-hash.ts`: one worker against three, and against main's worker: 1,048 entries, 0 differ; ground hashes as in 9.4j |
| Programs asked for ahead of the frame that needs them (`KHR_parallel_shader_compile`), the scene's, the shadow pass's and the full-screen passes'; no frame behind the loader until they are ready; the start cut into tasks | `src/render/perf/warm.ts`, `main.ts` | `?warm=1` | the load report's programs made after `programs ready` (misses) |
| The simulation's world (streets, traffic, trams, first trip) built from the map while the workers build the city | `build.worker.ts`, `main.ts` | always | the same calls in the same order; build hashes unchanged |
| The ground's cell index in typed arrays (was a map of arrays, 5.5 million pushes) | `src/city/groundMap.ts` | always | node: 6.2 million points, no answer differs; road marks' hashes identical; 380 to 125 ms |

## Not done yet, in order

1. Read a load with `?warm=1&split=1` and fix what the first frame still compiles; then make both the default.
2. The first frame's uploads (textures, buffers) and the reveal's warm-up frame, spread over tasks.
3. Fewer programs: variants that differ only by uniforms merged; the slowest program's compile.
4. Draw calls on the drive (milestone 2), garbage per frame (milestone 3).
