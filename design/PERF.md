# Performance: a frame rate that holds, the load, the drive's draw calls, the frame's garbage

The performance lead's record. On-screen readings are in `PERF-LOG.md`; every time on screen named here comes from
`tools/perf/live-bench.mjs`. Counters, load marks, the load report and node timings are diagnosis only.

## A frame rate that holds (the stability work, 2026-12-10 evening)

The owner: "Fix the walls shader compile stall too, lods are broken, on city overview zoomed out the fps tanks really
bad. We need to implement techniques to deliver fully stable framerate independent of the scene." Branch
`perf-stable`. Readings in `PERF-LOG.md` (from "the starting point of the stability work" on).

### 1. No program made after the hand-over

**What the stall was.** A trace of the app as it runs (`tools/perf/jobs-tour.json`: every frame from ready for 20 s,
then night, both looks, the city view, evolve, drive and the sensors, each program made or let go named as it
happens) found three programs made after ready, at +1.3 to +1.7 s, the thread waiting 129, 205 and 121 ms for them
(a 482 ms task), and none at any later step. They were the occlusion pass's: the old step-down (`Stage.adapt`) read
the first seconds after the hand-over as slow and stepped quality 4 to 3, which turns N8AO to half resolution and
builds its programs anew; it went on to quality 0 and resolution 0.75 by +8.8 s and stayed there, the occlusion,
bloom and grain off. Every `bench` pins quality and resolution, so no measurement had seen it. The walls program was
not built after ready in any run: it is built behind the loader, asked for as the page opens.

**What changed.** The step-down is replaced on the redesign's desktop tier by the governor (section 4), which never
changes anything a program depends on. Tours of the new code: `programsMadeAfterReady: []`, the count steady at
102 to 104 from ready through night, both looks, the city view, the modes and the sensors (`d1-tour-new.json`,
`d1-tour-2.json`). `?govern=0` brings the old step-down back.

**The walls program** (`facade-next-v1-walls-blind`) still takes 9.9 to 15.2 s to build on this machine and is the
load's floor with the far city's night program (asked for when the far city arrives, 11.6 to 17.2 s in). It is not
split: once nothing is made after ready, its length is time behind the loader, not a stall, and splitting it by
kind of wall would add a draw per house cell. Recorded for the look lead.

### 2. Levels of detail

**The Punto's far copy** (`public/models/cars/punto.atlas.glb`, node `far`) had its wheels built 1.4 m wide, from the
car's centre line out to 0.4 m beyond the body on either side: dark slabs at all four corners from above
(`review/owner-lods.webp`, the car in the middle). `car_atlas.py` read the tyre's width from the bounds of every
point of the wheel piece, and the Punto's piece kept loose points of its number plates after the split by parts.
The width is now read from the points faces use (`face_bounds`). The Punto was baked again and only its `far` node
and its `far.*` pictures were taken: its near and mid nodes and pictures, compared byte for byte, are unchanged.

**The lighter copies' pictures.** A far copy is unwrapped into hundreds of small islands on a 256 px picture (the mid
on 512), with black between them; from 40 m on the card reads them several mip levels down, where each island is
averaged with its black surround: cars darkened, white ones scribbled, the paint mask faded. `tools/blender/pad_lods.py`
fills every uncovered texel from the islands round it (push-pull) and writes `<car>.midp.*` and `<car>.farp.*`
beside the old sets; `atlasCar.ts` loads them where they are on disk. Inside the islands the colour moves by about
one level (the pictures are written again as WebP); `car_atlas.py` now writes the filled sets itself.

**The far copies' patches.** Seen side by side with each level forced at 14 m (`review/lod-parked-*.jpg`,
`lod-traffic-*.jpg`, the last three cells) the far copies of all three cars show holes in the simplified shell (the
Fiat's roof) and parts the paint mask misses (the Prius's flank and front). A bake with rays reaching twice as far
and a coarser unwrap left them as they were. The mid copy is clean at every distance, so it now stands in out to
200 m (`CAR_FAR_FROM`, `?carfar=42` as before), where a car is under 25 px; the far copy is still every car's shadow
caster. The far copies want rebuilding by the models lead.

**Bodies through each other.** At the owner's junction (-604, -711), 38 cars within 250 m, none closer than a car's
length to another or to the network's own car (`review/lods-2.json`). The slabs at the corners match the Punto's
wheels. Model sizes against the simulation's car (`CAR` 4.3 x 1.85 m): Fiat 500 3.66 x 1.88, Punto 4.07 x 1.94,
Prius 4.48 x 2.00 (mirrors included): the Prius is drawn 0.18 m longer, all three wider. Not rescaled.

**The other families**, photographed along a ladder of distances as the app draws them (`__perf.lodSheet`,
`tools/perf/jobs-lods.json`, `jobs-lods-above.json`): the junction and its house fronts at 40 to 1,600 m
(`review/lod-junction.jpg`, `lod-houses.jpg`: relief, props and roofs), a park tree and a street-row plane tree at 10
to 600 m (`lod-park-tree.jpg`, `lod-row-tree-above.jpg`: grown model, cards, impostor), the far city's stand-ins past
the map's east edge at 300 m to 3 km (`lod-far-city.jpg`), the owner's view at 95 m (`lod-j95.jpg`), the cars after
the change (`lod-parked-*.jpg`, `lod-traffic-*.jpg`: mid to 152 m). No pop, hole or smear was seen in them apart
from the far copies forced.

### 3. The city view as cheap as the street

| | scene calls before / after | how |
|---|---|---|
| 2,500 m out | 1,225 / 116 | flat layers whole, house cells as 16 districts, small parts left out |
| 1,200 m out | 818 / 114 | the same |
| 300 m out | 594 / 201 | flat layers whole |
| the owner's junction, 95 m | (not read before) / 111 to 119 | flat layers whole |
| A (street) | 350 / 297 | the one-pass road layers |

- **The flat layers in one piece from above** (`src/render/perf/flatBatches.ts`): the ground, skirts, pavements,
  kerbs, tram beds, gutters, road strips, paint and bays are each one buffer cut into 400 m tiles, a mesh a tile, so
  the street view can leave out what is hidden. Each layer also gets one mesh over the same buffers with its whole
  index (the ground's: its untiled index under the base slab's material, whose clip is the whole plane), and the
  camera's height picks one (above 70 m, back under 50 m). Proofs (`__milano.ab`, zero tolerance): 5 px by 1 level at
  the owner's junction, 2, 1 and 2 px at 300 m, the north-east diagonal and 1,200 m, 0 at 2,500 m and at night.
- **House districts** (`src/render/perf/districts.ts`): the 118 cells joined into 16 districts of 1,200 m behind the
  loader while the programs build, sent to the card and drawn in place of the cells whenever the stream holds every
  cell and the camera is over 600 m out. 117 MB more on the card; the joined arrays are let go once sent. Proofs: 0 px
  at 1,200 m; at 2,500 m 29 px at two spots where cells' roofs meet (draw order between coplanar faces).
- **Every house cell kept on the card** (`src/render/perf/cellUpload.ts`): sent behind the loader, never freed, so a
  climb sends nothing; it sent two cells a frame before (frames of 70 to 83 ms).
- **Small things from high up** (`src/render/perf/farHide.ts`): the network's own car's parts under 0.8 m (17 of them,
  cables, chrome, trims) beyond 320 m of camera distance, the trams' interiors beyond 420 m.
- **The flat blended layers in one pass** (`?single=1` until now, the default now): 0 pixels differ at A, S, H, M, Z,
  T, D and A at night; 49 calls off at A, 45 at Z, 31 at M.

### 4. The beat and the governor (`src/render/perf/governor.ts`)

**The beat (off by default since 2026-12-10: the frame rate is not capped; `?pace=16` turns it on).** The display's refresh is read from the browser's own frame callbacks (the middle of the seven smallest
gaps: a callback comes on a blank, and between two beats every callback is cheap). A frame is drawn on every n-th
callback, n the fewest blanks that hold a 16 ms frame (`?pace=<ms>`, `?pace=0` for every blank): **18.18 ms on the
165 Hz desktop (three blanks, 55 fps)**, 16.67 ms at 60 and 120 Hz, 20.8 ms at 144 Hz. The callbacks in between draw
nothing. Why 16 ms: the worst view is the street drive, and the page's own time for its frames runs to 14.8 to 16 ms
at the 95th percentile at full detail on this machine (19 to 20 ms at the 99th); 12.12 ms (two blanks) would be
missed by one frame in five to ten there, which is the uneven 12 / 18 ms the owner sees as stutter. From above the
frame now costs the page 5 to 9 ms and holds either beat. So the median interval goes from about 12 ms to 18.2 ms
on this display, by design: a steady 55 frames a second in every view in place of 60 to 85 with drops.

**The governor** replaces the old step-down on the redesign's desktop tier. Each drawn frame it reads the page's own
time for the frame and whether the frame missed its beat (an interval over 1.4 beats), averaged over half a second,
a single long frame clipped. Over budget (the beat less 0.6 ms) for 1.2 s: the scene's level of detail steps down (a
bias of 1, 0.85, 0.7, 0.55 on the props' reach, the trees' and cards' radii, the relief's shadow reach and the cars'
level distances). Under 80 % of the budget and still missing beats: the drawing buffer steps down (1, 0.9, 0.8),
the graphics card being the slower then. Each step is checked two seconds on and taken back if it did not lower
what it was for (that knob then rests 30 s); well under budget for 4 s, it steps back up, the resolution first. It
is held at full detail for the first 8 s after the hand-over and whenever a helper pins the stage (stills, proofs,
`bench`). It never changes anything a shader program depends on. `?govern=0`: the old step-down.

The timer queries are logged, not used to decide. They do measure the card's work: held at 1,200 m, 14.8 ms at full
resolution and 11.8 ms at 0.8 (`__milano.trial`, `review/final-gpu-trial.json`; at A 11.5 and 10.5). But while the
page is the slower they also count the card waiting for its calls, so alone they cannot say which side holds a frame
back; an earlier version that took them as the card's load stepped the resolution down where it bought nothing.

**Readings, before and after** (`PERF-LOG.md`, 17:50 and 19:45 entries). Before: `base-views.json`, pinned at full
detail, no beat. After: the app as it runs, beat and governor at work (`final-governed.json`); "gaps" are the intervals
between frames drawn, counted in the display's blanks.

| view | before: median / 95th / 99th / worst (ms), scene calls | after: median / 95th / 99th / worst (ms), gaps of one beat, scene calls |
|---|---|---|---|
| A held | 9.1 / 11.4 / 12.8 / 16.3, 350 | 18.2 / 18.4 / 18.5 / 18.6, 565 of 565, 297 |
| drive from A | 11.8 / 16.5 / 19.2 / 26.2, 425 | 18.2 / 18.3 / 18.4 / 24.3, 1,107 of 1,114, 356 |
| drive from M | 8.5 / 12.9 / 15.7 / 24.7, 206 | 18.2 / 18.4 / 24.3 / 60.6, 1,068 of 1,101, 172 |
| night, A held | 10.0 / 12.4 / 13.7 / 16.8, 356 | 18.2 / 18.3 / 18.5 / 18.6, 565 of 566, 307 |
| night, drive from A | (not read) | 18.2 / 18.6 / 30.3 / 36.5, 1,038 of 1,091, 379 |
| 300 m out | 13.8 / 16.6 / 18.3 / 29.2, 594 | 18.2 / 18.3 / 18.4 / 18.5, 561 of 562, 200 |
| 1,200 m out | 15.8 / 20.3 / 24.2 / 35.5, 818 | 18.2 / 18.3 / 18.4 / 18.6, 561 of 561, 136 |
| 2,500 m out | 21.8 / 31.8 / 33.9 / 38.0, 1,225 | 18.2 / 18.3 / 18.4 / 18.5, 561 of 561, 138 |
| the owner's junction, 95 m | (not read) | 18.2 / 18.3 / 18.3 / 18.4, 560 of 561, 114 |
| street to the city view and back | 19.1 / 36.9 / 50.7 / 82.8, 710 | not counted in gaps; frame record 18.6 / 25.8 / 30.6 / 48.0, 262 |

(The after column is the intervals between frames drawn, from the frame callbacks' own times. The camera move was
not gap-counted; in the app's own tour (`final-tour.json`) the steps up to the city view and back down drew three
frames of 36 to 37 ms and none longer, the rest on the beat.)

**Does every view hold the beat?** Held and from above, yes: every gap one beat. Driving, 97 to 99 % of the frames
by day and 95 % at night; the rest come a blank or two late (24 to 30 ms), with one of 60.6 ms in the drive from M.
Pinned at full detail with no beat, the new code is faster at the street than the old in alternated runs (A held
9.0 to 10.2 against 11.5 to 12.0 ms median; drive from A 11.3 to 13.8 against 16.8 to 19.6).

**What still runs over** (the frame records' worst frames): the reflection probe's face in a frame that also sorts
the view (+5 to 9 ms of page time), the simulation's step (2 to 6 ms, peaks of 10), the view and its followers'
sorts (3 to 8 ms at their 99th percentile), the first frames of the climb to the city view (up to 713 calls while the
tiles are still drawn and the cells come in, 48 ms), evolve's start (133 ms). Each is under a beat on its own; it is
their meeting in one frame that drops a beat.

### Switches (all `?v=next`, desktop tier)

| switch | default | as before |
|---|---|---|
| frames on a beat | off: every blank draws (since 2026-12-10) | `?pace=16` (the frame budget in ms) |
| the governor | on | `?govern=0` (the old step-down) |
| flat layers whole from 70 m up | on | `?batches=0`; `?batches=all` at every height (not proven at S) |
| house districts from 600 m out | on | `?districts=0` |
| every house cell kept on the card | on | `?keepcells=0` |
| the flat blended layers in one pass | on | `?single=0` |
| the cars' mid copy out to 200 m | on | `?carfar=42` |
| small parts left out from high up | off | `?farhide=1` |

### Not met, or not done

- **Not every frame of a drive holds the beat**: 1 to 5 % come a blank or two late (above). A 12.12 ms beat (two
  blanks) is out of reach at the street on this machine: the drive's page time runs to 15.6 to 20.5 ms at its 95th
  percentile, most of it three.js sending 350 to 450 draws.
- **The load** may be about a second longer with the cells and districts sent behind the loader (one clean pair);
  the final runs loaded in 13.7 and 14.3 s against 13.5 to 15.8 s at the start. The house fronts' program (9.6 to
  15.2 s to build) is still the floor.
- **The far copies of the cars** have holes and stray dark patches (all three, `review/lod-*.jpg`, far forced); the
  mid copy stands in to 200 m instead. A rebuild of the far shells is the models lead's.
- **The network's own car** was photographed close (`review/lod-hero.jpg`, 12 and 31 m, clean); from 60 m on, one
  ladder looks at a roof and the steep one (`lod-hero-above.jpg`) into the plane tree it stands under at A. It is one
  model with no levels of detail. Set beside the owner's middle car (`review/owner-car-vs-hero.png`: the owner's crop,
  and the network's car from 40 m above in the drive view M, `fr-after-m.jpg`) it is not that car: the network's car
  reads green with a chequered rack and its wheels inside its outline, the owner's car grey with dark slabs standing
  out of both sides at both axles, as the Punto's far copy did. The traffic Punto no longer shows them from above at
  13 to 152 m (`lod-traffic-punto.jpg`, `lods-above.json`). The 60 to 100 m shots of the network's car at the junction
  (`tools/perf/jobs-hero-owner.json`) were not run: the lock was held elsewhere.
- **Shared files outside git**: `public/models` in every worktree is a junction into the main checkout's folder. The
  Punto's `punto.atlas.glb` and `punto.far.{base,fx,mask}.webp` there were replaced (near and mid byte for byte the
  same; the old far copy is not kept anywhere), and 18 files were added (`*.midp.*`, `*.farp.*`). The bake outputs are
  in `review/bake/`.
- **The trams' interiors and the car's small parts** from high up: built, off (they changed the trams from 1,200 m).
- **Whole flat layers at the street**: 106 calls fewer at A and pictures the same at seven of nine views, but 73 px
  of road wear change at S and the ground behind the houses would be shaded; not timed, not taken.
- **The frame at +1.2 s after the hand-over** read 48 ms in the final tour but 61 and 73 ms in the two before it:
  "no frame over 50 ms in the first 20 s" held once in three. It is the interface arriving (PERF-LOG), not the scene.
- **"No program after ready"** was shown over the local server. The hand-over waits for every file three's loaders
  fetch (cars, tram, trees, the landmark) for up to 90 s (`assetsReady`); on a link slower than that, a model that
  lands after the hand-over still builds its programs in the frame that first draws it.
- **What changed at the street**: the near copies and the full-detail look are untouched, but a car 20 to 45 m off
  now wears the mid copy's filled picture and one 42 to 200 m off the mid copy in place of the far (pixel changes on
  those cars, by design). Every house cell held on the card plus the districts: about 170 MB more card memory at the
  street than before (cells 117 MB in all, of which 55 to 65 MB were held there before; districts 117 MB).
- **History**: commit 145befc bundles four small steps and its job generator did not parse; 0b096a2 fixes it.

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

**Behind switches, off** (at the wrap-up; both are on by default since: `reach` from 7f6aa58, the one-pass layers from
728cb61, see "A frame rate that holds" above): `?single=1` (one pass for the flat blended road layers),
`?cull=+reach` (the city's entries against the view's own frustum).

**Shared lines added by the stability work** (other leads' files, each in a block of its own):
`src/main.ts` (the imports; the batches, districts and far-hide blocks after the bays; the cells' and districts'
upload in the warming; `city.detail?.drain()` before the first frame; the beat and governor block before `frame`; the
skip at the head of `frame` and the governor at its tail; `bench`'s `governed`; `PERF.lodSheet`; the traffic's far
distance), `src/render/stage.ts` (`governed`, `drawMs`, `setRenderScale`), `src/render/cityStream.ts` (`keepAll`,
`meshes`, `allUp`, eight held cells a frame), `src/render/cityNext.ts` (`DetailStream`: one relief cell a frame,
`drain`), `src/render/parkedCars.ts` (`CAR_FAR_FROM`), `src/render/models/atlasCar.ts` (the filled sets),
`tools/blender/car_atlas.py` (`face_bounds`, the filled sets, the far bake's options).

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

## The map in tiles and the stream round the car (`?tiles=1`)

**Stage 1, the load in tiles.** `tools/world/split-map.ts` cuts the map into a core (the simulation's map and what
every build reads: 0.95 MB brotli) and 80 tiles of 500 m with their roofs. A small worker fetches them
(`src/city/tileFeed.worker.ts`) and hands each to the four build workers through ports; the workers build the four
tiles round the start as one piece, then each other tile, in turns of their own (`build.worker.ts` `later`), in the
order the car will reach them. The page boots on the start's piece and takes the others in, one a frame. Once every
tile is in, the flat layers and the ground are joined across tiles (`src/render/perf/joinTiles.ts`; the ground clips by
each vertex's tile, `src/render/city.ts` `clipByTile`), the house districts are joined and sent, and the placement
is made again over the whole map.

**Stage 2, the stream.**
- *Where the city is wanted next* (`src/city/streamFocus.ts`): a focus's way, along its route under Autopilot, else
  straight on at its speed (30 s of it, 250 to 1500 m). A place counts as half the way along to it plus its distance
  off the way. Tile builds, the pieces taken in and the house cells sent to the card all go in that order. More than
  one focus is allowed (the car, and the view's centre where it looks away).
- *What goes to the card in a frame* (`src/render/perf/uploads.ts`): 6 MB a frame on the desktop, 1.5 MB on a phone or
  the lighter tier (`?upf=<MB>`); a piece of the map, a house cell and a relief cell each ask first. The first ask of a
  frame always goes, so nothing waits for ever behind a large one.
- *Far detail let go:* in tile mode the house cells come and go with the car (`?keepcells=1` keeps them all, as a
  whole build does); from high up the districts stand in for them once they are sent, whether or not every cell is.
- *The pool's pieces* (`src/render/pieceField.ts`): one instanced mesh a piece a level of detail for the whole city,
  each piece drawn out to a distance of its own; shadows from the near level of pieces a metre high or more. Since
  stage 3 the copies are held and sorted in a worker of their own (`src/render/pieces.worker.ts`, below).
  `?pool=1` lays 20 of the pool's published pieces at the planned counts (`src/render/poolTest.ts`; the models are
  served from `pool-test/` beside the app and are not in the repository).

**Page-side numbers** (the cloud machine, software GPU; graphics-card buffers counted from the WebGL calls):

| | whole map | tiles, stage 2 |
|---|---|---|
| ready (car drives) | 59.9 s | 39.0 s |
| memory at ready, all processes | 3.1 GB | 1.84 GB |
| card buffers, every tile in, at rest | 753 MB | 481 MB |
| card buffers after a 3 km drive | 672 MB | 514 MB |
| card buffers in the city view | 689 MB | 556 MB |
| draw calls, street view A / city view | 319 / 168 | 304 / 173 |

The house districts were 226 MB of the 481: a full copy of the house blocks for the high view. They are now built and
sent as the camera climbs past 300 m (one at a time, behind the frames) and let go once it has stayed down 20 s
(`?districts=keep` keeps them, as a whole build does). At street level the card holds 310 MB; on the climb the
districts stand in from the 15th frame here, the largest frame sends 15.5 MB (43 MB before the joined layers' lists
were sent behind the drive), and the city view holds 683 MB, as the whole build does (689).

**The pool test at planned counts** (32,000 copies a tile, 2.6 million over the map; street view A): about 1 million
of the pieces' triangles drawn, 380 more draw calls, a re-sort of 6 ms (median) and 12 ms (worst) on this machine.
Most of the draw calls come from pieces of two to ten materials: each material is a draw a level a pass.

**Stage 3.** Each step has a switch, is proven by pictures taken with it on and off from the same place, and is
timed on the desktop with `node tools/perf/ab-bench.mjs "<query>" "<switch>"`; all of them in one sitting with
`node tools/perf/stage3-bench.mjs` (about 40 minutes, a table in `review/stage3.txt`).

1. *The flat layers' tiles in one multi-draw* (`src/render/perf/flatBatches.ts`, `?multi=0` off). From the street,
   each flat layer (pavements, kerbs, tram beds, gutters, paint, ground) draws the tiles in sight with one call in
   place of one a tile. Street views draw 25 to 37% fewer calls (A 284 to 182 in tiles), 0 pixels differ.
2. *Sight for what is laid by the thousand* (`src/render/pieces.worker.ts`, `?sight=0` off). The view
   (`src/render/cull.ts`) already leaves out what stands behind the house fronts, and costs 0.7 ms a frame on this
   machine during a drive (the horizon is taken again every metre: 0.9 ms median, 5 ms at the 95th); after the
   batching it saves only 0 to 37 calls a view, because what it can leave out is mostly joined into tiles now. The
   pool's pieces had no such test: at the street views 70 to 80% of their copies within reach stand behind fronts.
   A sight baked for each stretch of street was tried first and dropped: the view keeps a corridor open from the
   camera to the car (the cutaway), and where the car stands in front of the camera is not known ahead. So the
   pieces' copies are now held and sorted in their own worker, which takes the horizon itself (`src/render/horizon.ts`,
   the view's code, no three.js) at the camera every metre, with the corridor to the car, and leaves out each 25 m
   cell whose tallest copy does not rise into sight. Nothing is left out within 40 m of the camera, nor where a piece's
   near copies throw shadows. The page only uploads the copies each answer picks.

   | view | piece triangles drawn, sight off / on | copies left out |
   |---|---|---|
   | A | 989k / 671k | 15,887 |
   | S | 1,102k / 675k | 21,490 |
   | Z | 969k / 678k | 13,900 |
   | H | 847k / 635k | 9,579 |
   | M (30 m up) | 997k / 985k | 536 |
   | D (111 m up) | 588k / 588k | 0 |

   0 pixels differ at all six. The worker takes 8 to 29 ms an answer (2 to 14 without sight), and the page 0.2 to
   0.4 ms to upload it, where the page's own sort took 5 to 14 ms every 8 m before. The pool's pieces are not in the
   repository: for the desktop bench, copy the 20 pieces `src/render/poolTest.ts` lists, and the folder
   `material-street-furniture-01` their textures are in, from the pool's `pieces/` into `public/pool-test/`.
3. *The shadow map from high up kept* (`src/render/stage.ts`, `SHADOW_CACHE`, `?shadowcache=0` draws it every frame).
   From 600 m out the map covers a kilometre or more and what moves in it (a car, a tram, a crown in the wind)
   throws a shadow of a few texels at most, while the house districts cast 1.3 to 1.5 million triangles into it.
   It is drawn again once its frame has moved a texel, grown or shrunk by 2% or the sun has moved, and every fourth
   frame for what moves; until then the map and the matrix it is read with are both the last ones drawn. Held at
   700 m, 1,200 m and 2,500 m: 10 maps in 40 frames in place of 40, 0 pixels differ; orbiting at 1,200 m, 23 in 90.
   Nearer than 600 m it is drawn every frame, as before. A split of the street's own map into what stands still and
   what moves would need the still part moved with the camera every frame (the map is a packed-depth picture that
   follows the camera); not done.
4. *The simulation in its own thread* (`src/sim/sim.worker.ts`, `src/sim/link.ts`, `src/sim/snapshot.ts`;
   `?simworker=0` steps it on the page as before). A step of the traffic, trams, lights and the network's car took
   the page's thread 3.5 ms on average here, 14 ms at the 95th and 48 ms at worst (route planning as the traffic
   fills; in Node 1.5 / 5.9 / 16.5 ms), and left about 1 MB of garbage. The worker builds the world from the same
   map, calls and seed as the page (a checksum after the start proves it; if they differ the page keeps its own),
   and makes a step when the page asks. Each step's state comes back in one array handed over without a copy: the
   cars' poses and wheels, the trams' modules, the lights that changed, the network's car and the car the camera
   follows with its rays and its network's activations; a route's line is sent once, the first time a car takes it,
   and a brain's weights when they change. The page writes it into its own world, which every drawing and read-out
   reads as before. The page runs a step behind: at step n it takes in step n - 1 and asks for n, which the worker
   then has 33 ms to make. A command (a car put down, a destination, a mode) runs at once on the page's copy, so it
   shows at once, and in the worker at the very step it would have run on the page; the car you drive is driven on
   the page and its pose sent with each ask; a push or a shove it gives rides with the next ask. Proven with the
   same seed both ways: every car, tram module, light and the network's car equal to the last digit at six placed
   views and 300 steps on, and through 10 s of Drive with a steered car. The page's share of a step: 0.07 ms on
   average, 0.2 ms at the 99th. Evolve runs in the worker too, and Max runs it flat out there, each frame showing
   its latest step. The cars are drawn one step (33 ms) later than before. Helpers that step the world without
   frames (`advance` with seconds, the synchronous bench, `abDrive`) need `?simworker=0`; `capture` and `ab` wait
   for the worker's answer before the picture.

**The game's exposure from a grey card** (`?exposure=<reading>`; not a performance step). The model repository's
light rule asks that an 18% matte card facing the sun read a set value before tone mapping. `__milano.card()` draws
such a card 6 m in front of the camera, lit by the sun, the sky and the street's reflections, into a float target and
reads it: in the look `sera` at A it reads 0.45 to 0.48 (the light on it about 8: sun 7.2, sky 1.05), the exposure
being 1. With `?exposure=0.72` the exposure is set once a look, ten frames after the look changes, so the card reads
0.72 (1.50 here); `?exposure=0.18` would set 0.37. Without the switch nothing changes.
The rule is for clear daylight only (sun at mid-morning, light balanced to white). `?look=mattina` is such a look:
the sun 35 degrees up in the south-east, its light white, and its `card` value 0.72, so its exposure is set from the
card (it reads 0.62 at exposure 1 at A, and the exposure is set to 1.16). The evening looks (`sera`, `vespro`) have
no card value and keep an exposure of 1.

**Pictures that stay compressed on the card (KTX2).** The decoder that ships with three.js (`KTX2Loader` and its Basis
Universal transcoder): the transcoder's two files are taken from the installed three.js at build time and served at
`basis/` (`vite.config.ts`), one loader is told the card's formats once the renderer exists (`src/render/ktx2.ts`),
and every model loader is given it, so a GLB with `KHR_texture_basisu` textures loads like any other. The transcoder
is 15 KB of script and 230 KB of WebAssembly with brotli, and starts in 88 ms here. A 2048 set of colour, normal and
occlusion-roughness-metal then holds about 17 MB on the card in place of 67 MB. Nothing changes for other files.

