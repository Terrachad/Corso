# Performance: the load, the drive's draw calls, the frame's garbage

The performance lead's record. On-screen readings are in `PERF-LOG.md`; every time on screen named here comes from
`tools/perf/live-bench.mjs`. Counters, load marks, the load report and node timings are diagnosis only.

## The load

### Where it started (`review/load-d0.json`, `?v=next&perf=load`, main's code)

- 34.0 s from navigation to ready on the desktop (RTX 2070, 1891 x 884, the harness's fresh profile).
- The worker built the city in one thread from 1.8 to 7.7 s; the start ran in one task of 3.5 s.
- The first frame behind the loader held the thread for 13.6 s, compiling shader programs one after another; models
  that had arrived meanwhile were parsed and compiled after it, with more long tasks, until 33 s.
- 93 programs; the thread waited 20.4 s in all for their links. 16 long tasks, 10 over 200 ms, 25.2 s in all.

### Where it stands: ready after 12.8 s on plain `?v=next` (`review/live-opening-final.json`, the wrap-up)

The table below is the last run with the load report (`review/load-w3.json`, `?perf=load`, ready after 12.6 s); the
wrap-up's plain run of `tools/perf/jobs-opening.json` on the rebased branch read 12.8 s, `readyAtMs` 12 060.

Read with the load marks (`src/loadMarks.ts`) and the load report (`?perf=load`, `src/render/perf/loadProbe.ts`, which
now also times each program's build, made to ready, and lists what was made after the warm-up);
`node tools/perf/load-summary.mjs review/<run>.json` prints them.

| at | what |
|---|---|
| 0.9 s | the build's three workers start (`src/loadEarly.ts`, the page's first script) |
| 1.1 s | the app's code runs; the look is set, its sky prefiltered (0.56 s, programs made in the frame) |
| 1.85 s | the house fronts' program asked for, on a stand-in |
| 2.1 s | the map's streets arrive from the first worker; the simulation's world, traffic and first trip are built (to 3.9 s) |
| 4.3 to 5.4 s | the workers finish: house blocks and trees, ground and marks, pavements and kerbs (the longest, 3.3 s with the others beside it) |
| 5.6 to 7.1 s | the start, in tasks; the city's programs asked for as soon as it is made |
| 8.6 s | the last textures and models in (the plane trees' pictures); their programs asked for |
| 9.2, 9.7 s | textures and buffers sent to the card, a few at a time |
| 10.1 s | the house fronts' program ready, the last but one (built for 8.3 s) |
| 10.9 s | every program ready; 0 made after it |
| 11.5, 11.8 s | the first frame (its reflection capture), the reveal |
| 12.3 s | ready (the interface's 450 ms fade) |

### What was built, and the proofs

| What | Where | Proof |
|---|---|---|
| The build shared between three workers (house blocks and trees; ground and marks; pavements and kerbs); `?split=0` one worker | `build.worker.ts`, `main.ts`, `loadEarly.ts` | `tools/perf/build-hash.ts`: one worker against three, and against main's worker: 1,048 entries, 0 differ; ground hashes as in 9.4j |
| The build started by a small first script, before the app's code has loaded (a development-server gain: a production build bundles the two) | `src/loadEarly.ts`, `index.html` | marks: the workers start at 0.9 s, the app's code at 1.1 s |
| The simulation's world built from the map while the workers build the city; the first trip's route heard where it was | `build.worker.ts` (`map` message), `main.ts` | same calls, same order; build hashes unchanged |
| The ground's cell index in typed arrays, not a map of arrays (380 to 125 ms, on the page and in the road marks) | `src/city/groundMap.ts` | node: 6.2 million points, no answer differs; road marks' hashes identical |
| The flat layers split into tiles in the workers (about 350 ms off the page) | `src/city/tiles.ts`, `build.worker.ts`, `city.ts`, `cityNext.ts` | `tools/perf/tiles-check.ts`: every layer's tiles, order, runs and bounds equal the page's own split |
| The look set as the page opens, so its sky is prefiltered while the workers build and the passes take their final form before their programs are asked for | `main.ts` | the same call; the look in the opening frames |
| One prefilter kept for the sky and the probe (its blur program is no longer let go and made again) | `stage.ts` (`reflectSky`, `updateProbe`, `prepareProbe`) | |
| Programs asked for ahead of the frame that needs them, built by the browser side by side (`KHR_parallel_shader_compile`): the passes' and their effects' inner passes', the scene's, the shadow pass's (each caster with the depth material three gives it), whatever arrives while they build; no frame behind the loader until they are ready; `?warm=0` as before | `src/render/perf/warm.ts`, `main.ts` | the load report: 0 programs made after the warm-up (w2, w3); 0.74 s of link waits in all |
| The house fronts' program (the longest build) asked for on a stand-in as the page opens | `main.ts` | w3: ready at 10.1 s, not 13.4 s |
| Textures and buffers sent a few at a time while the programs build (buffers: each slice drawn once with a plain material into a one-pixel target) | `warm.ts` | w3: the first frame 0.17 s of drawing |
| The start cut into tasks at its stages | `main.ts` | the long-task list |

### Not met, or not mine

- **The house fronts' program builds for 6 to 8 s** on this machine (`facade-next-v1-walls-blind`: about 100 KB of
  straight-line GLSL from `facadeMaterial.ts`, `wallsGlsl.ts`, `bareGlsl.ts`; Direct3D's compiler inlines every call).
  It sets the load's floor near 10 s. Splitting the blind walls into a material of their own, or fewer inlined noise
  calls, would shorten it: the look lead's files.
- **Long tasks over 200 ms remain:** the simulation's world, traffic and first trip (0.45, 0.75, 0.46 s, `src/sim`),
  the look's sky prefiltered at the start (0.74 s), and pieces of the start in other leads' files (city, furniture,
  tree rows: 0.25 to 0.31 s).
- **The opening** (the coordinator's ruling): with no frame drawn behind the loader the descent played on screen and the
  first frames passed against a house front. The camera's easing is now stepped through twelve seconds before the first
  frame, so the picture comes in on the chase view; `jobs-opening.json` frames at 1 to 15 s all show it (`PERF-LOG.md`).

## The drive's draw calls (milestone 2: started, not done)

- The wrap-up's drive (`PERF-LOG.md`): A held 11.7 / 17.9 ms (median / 95th), the drive from A 14.0 to 16.2 /
  19.7 to 26.8: the target (95th within 12.12 ms) is not met, and these are worse than the 07:10 readings; see the log.
- `__milano.draws()` (`src/render/perf/drawCensus.ts`) counts one frame's real draw calls by pass and kind, and the
  objects drawn twice in a pass.
- First census at A (w1): 722 calls, 592 in the scene. The ground's tiles: 230 calls (the previous count, by meshes
  in sight, was 29: not yet explained). Road paint 54 and strips 30 calls with half of them second passes, gutters
  likewise.
- **The flat blended layers in one pass** (`src/render/perf/singlePass.ts`, `?single=0` as before): three drew each
  transparent two-sided tile twice and rebuilt its program parameters before each draw. Scene calls with one pass:
  A 592 to 535, S 141 to 132, H 240 to 224, M 205 to 174, Z 264 to 220, D 154 to 130. Pictures (`__milano.ab`,
  tolerance 6 of 255): 0 pixels differ at S, H, M, Z and D; 16 at A (largest difference 15), not explained. **Off by
  default** (`?single=1` turns it on) until a comparison with no change at A shows whether those 16 are its noise.

## Garbage per frame

- `tools/perf/live-bench.mjs` jobs with `heap: true` list what an expression allocates, by function.
- On a 10 s drive from A (w1, before the one-pass change): 1.2 GB sampled in 15 s. Three's program parameters and
  keys made again at each draw of a transparent two-sided material: 720 MB of it. The simulation's routes and
  traffic, uniforms set by three, the network panel's drawing, the relief and tree sorters follow.
- Done: `hyp()` for two-number distances in the view, the culler, the frame (bit-identical, 24 million pairs); the
  view's switches compared as bits, not a string a frame; the probe's list made once.

## Hand-off (the project wrapped up here, 2026-12-10)

**On by default** on the redesign's desktop tier: the shared build, the early start, the early world, the typed ground
index, the workers' tiles, the early look, the kept prefilter, the warming (programs, textures, buffers), the start in
tasks, the classic atlas drawn early. `?warm=0` and `?split=0` bring back the old start.

**Behind switches, off:** `?single=1` (one pass for the flat blended road layers), `?cull=+reach` (the city's entries
against the view's own frustum).

**Shared lines** (other leads' files): `src/render/city.ts` (ground and skirt tiles taken from the worker, `tilesFor`),
`src/render/cityNext.ts` (`tiled` takes the worker's tiles), `src/render/stage.ts` (`post` getter; `reflectSky` and
`updateProbe` share one kept `PMREMGenerator`; `prepareProbe`; two `hyp` calls in `placeLights`; the `hyp` import),
`index.html` (the early script), `src/city/groundMap.ts` (typed index), `src/ui` untouched.

**Not verified, plainly:**
- the weak-GPU restart (a desktop GPU found weak after the early build started: the workers let go, the classic build
  started again); the lite tier was not loaded (`?v=next&lite=1`);
- the kept prefilter has no pixel proof (the same algorithm on one generator instead of two);
- the long-task target (no task over about 200 ms after the loader shows) is not met: the simulation's world, traffic
  and first trip (0.45, 0.75, 0.46 s, `src/sim`), the look's sky prefiltered at the start (0.56 s, programs made in the
  frame), the city, furniture and tree rows (0.25 to 0.31 s);
- the drive's regression at A is not attributed (see the log).

**A hazard for the look lead:** `main.ts` asks for the house fronts' program on a stand-in made by `nextFacade` as
the page opens, and three finds the city's own by its cache key (`facade-next-v1-walls-blind`). If that shader's text
ever comes to depend on something the stand-in lacks (the build's data, a texture's size), three would silently reuse
the stand-in's program. Keep the key in step with everything the text depends on, or drop the stand-in.

**Next, in order:**
1. The ground's 230 calls at A: prove `?cull=+reach` with `__milano.ab` at every view (`(on) => { __milano.cull.reach = on }`),
   then make it the default: it should cut about 200 scene calls at A.
2. `?single=1`: run `ab` at A with no change at all twice to read its noise; if the 16 pixels are noise, make it the
   default (it also ends three's re-making of program parameters, the largest garbage of the drive).
3. The house fronts' program (6 to 8 s to build, the load's floor): the look lead's shader.
4. The heap job again with `?single=1`; then the network panel's colour strings, `cull.ts` sort, `instanceCuller`.
5. The kerbs and the tram beds share one program: one draw per cell where the pictures allow.
