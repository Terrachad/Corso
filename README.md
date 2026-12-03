# Milano Autopilot

A small neural network drives the real streets of central Milan.

About 4 × 4 km of the city, from the Darsena to Stazione Centrale, is rebuilt procedurally from OpenStreetMap:

- 12,500 buildings with Milanese facades and pitched terracotta roofs.
- 5,300 streets with their one-way rules, real kerb-rounded junctions, tram tracks and the Navigli.
- The traffic lights, stop signs and zebra crossings where they actually stand.
- 15,000 trees.

An orange car drives through it, steered by a 17 · 24 · 2 network. It sees seven distance rays, the next bend and how hard to brake for it, a radar reading of the car ahead and the next stop line.

## Run it

```bash
npm install
npm run dev        # http://localhost:5190
npm run build      # static site in dist/, all paths relative; drop it under any sub-path
```

There are no runtime services or map tiles. Everything ships in `dist/`: the map, the trained network and the fonts.

## Modes

| | |
|---|---|
| **Autopilot** | The trained network drives wherever you send it. Pick a place from *Where to* or click any street. It stops at red lights and stop signs and brakes for traffic. Traffic is rule-based and obeys the same lights. |
| **Evolve** | Neuro-evolution live in the browser. 100 ghost cars each carry a mutated copy of a network on the same trip; the best become the parents of the next generation. Start from random brains or from the trained one, run at 1×/4×/12× or **Max** (as many steps as fit in each frame: about 16× real time on a desktop, now that the population drives among traffic, trams and parked cars that see it and give way to it), and hand the wheel to your best network (saved in your browser; *Restore the trained network* undoes it). |
| **Drive** | You drive (WASD, arrows or touch). The network rides along and its output bars show what it would do. |

Keys: `1` `2` `3` modes · `C` city view · `F` follow · `N` night · `P` pause · `` ` `` performance readout.

## How it's built

### Map pipeline: `tools/build-map.mjs`

Reads cached Overpass extracts in `data-raw/` and writes `public/data/milano.json` (5.6 MB, 2 MB gzipped):

- Projects everything to local metres and assembles multipolygon courtyards.
- Applies the Simple 3D Buildings rules. An outline is hidden only when its parts really cover it; the Duomo maps only its spires as parts.
- Builds the **street surface** with a polygon clipper:
  1. Every drivable centreline is buffered to its width.
  2. All of them are unioned.
  3. The union is closed with a 3.5 m radius, which gives connected asphalt with rounded kerbs at every junction.
  4. It's cut into 250 m tiles.
- The pavement band is a further 2.6 m offset.
- Keeps OSM traffic-signal, stop, give-way and crossing nodes that sit on the street graph.

### Geometry worker: `src/city/build.worker.ts`

Builds everything off the main thread.

- **Facades:** walls are fitted to whole bays and storeys.
- **Roofs:** pitched with eaves, made by insetting the footprint toward a ridge. Every inset is validated, and a flat terracotta roof is used where a pitch can't be built.
- **Cornices** and **chimney stacks.**
- **Ground:** one painter-ordered mesh for parks, water, piazzas, pavements, kerbs, asphalt, real zebra crossings, stop lines and tram rails.

### Procedural models: `src/render/`

- **Facade atlas** (`facadeAtlas.ts`): painted at startup with stone-framed windows, *persiane* shutters, balconies, rusticated shop fronts, post-war ribbon windows, curtain walls and roof tiles. Each comes with normal detail and a glass mask that drives reflections by day and lit rooms at night.
- **Trees** (`props.ts`): four species (plane, lime, poplar, ornamental) with near and far levels of detail, re-partitioned around the camera.
- **Lamp posts** (`props.ts`): Milanese swan-neck lamps.
- **Street furniture** (`streetFurniture.ts`): signals with live lamps and stop and give-way signs.
- **Cars** (`vehicles.ts`): lofted from superellipse sections.

### Simulation: `src/sim/*`

No DOM and no three.js, so the same code runs in Node for training.

- **Streets:** directed street graph with A* routing. Turns carry a cost (sharp ones a lot, hairpins almost never win), judged over the last 8 m so U-turns through short OSM stubs are caught too.
- **Lane line:** shifted into the right-hand lane, simplified (OSM splits streets at every crossing node), and every bend turned into a circular arc checked against the road surface. Two bends the same way merge into one turn, and a short straight between two bends is shared by need. Random trips with a bend tighter than a car can follow (3.5 m) are rejected.
- **Drivable surface:** rasterised at 0.5 m from the same street polygons the renderer draws.
- **Signals:** controllers clustered from OSM signal nodes, with two phase groups (green 13 s, amber 3 s, all-red 1.5 s). Only the first stop line of a controlled junction counts; once inside, you clear it.
- **Physics:** kinematic bicycle model with a speed-dependent steering lock and a 50 km/h limit.
- **Network inputs (16):** 7 rays, speed, two aim angles, lane offset, distance left, stop-line proximity, the braking needed to stop at it (v²/2d), and radar gap and closing speed to the car ahead.
- **Older networks:** when inputs or hidden neurons are added, a trained network is widened losslessly (new inputs and new neurons start silent), then evolution continues from it; a run can only replace the shipped network with one that validates better.
- **Traffic:** Stanley steering on the front axle with a short preview, a curvature speed profile, and the Intelligent Driver Model for gaps. Red lines act as stationary leaders. At junctions each car projects its own and its neighbours' next 24 m. Whoever reaches the conflict point first goes, both sides reach the same verdict, and the other stops short. Traffic always yields to the network's car and never drives through anyone.

### Training: `tools/train.ts`, `tools/train-par.ts`

Neuro-evolution: elitism, tournament selection, uniform crossover and Gaussian mutation, on random trips across the real street graph, all among traffic (since 2026-11-28; half before), all with live lights. The shipped network is the champion on a fixed set of unseen trips, and its scores are recorded in `public/brains/milano.json`.

**Share the build:** double-click `share-link.bat` (or run `share-link.bat build` to rebuild first). It serves
`dist/` on this machine and opens a Cloudflare quick tunnel; the public `https://….trycloudflare.com` link is printed
in its window and lasts until that window is closed (a new link each time). Needs `cloudflared`
(`winget install --id Cloudflare.cloudflared`).

**The full run (1800 generations, pausable):**

```bash
npm run train:full     # start, or continue where it stopped: Ctrl+C or a reboot loses nothing, the same command resumes (any shell, no bash needed)
npm run train:pause    # pause after the generation that is running (the window stays, the cores go quiet)
npm run train:resume   # go on; a stopped run starts again in its own window, from its last saved generation
npm run train:stop     # stop after the running generation is saved, and close its window (train:stop:now: at once)
npm run train:gentle   # from the next start: 8 of the 12 threads, below-normal priority (kept in .train-gentle)
npm run train:full-power # from the next start: 11 threads, normal priority
npm run drives:start   # test drives of the app's world in a window of their own (48 x 15 min, 6 at a time; LABEL=...)
npm run drives:pause   # the test drives stand still (no CPU) until drives:resume; a closed window picks up where it was
npm run train:new      # a NEW network from random brains instead (its own checkpoint and log; same pause/resume/status)
npm run train:status   # the state of the newest run, once
npm run train:watch    # the same, live (refreshed every 5 s; Ctrl+C leaves the view, training goes on)
```

Training runs at full power, 11 threads at normal priority, or gentle, 8 of the 12 at below-normal priority, as
`npm run train:gentle` / `train:full-power` set it (gentle since the PC kept crashing at full load). (2026-11-30: at full load for hours the PC crashed, a kernel page fault and sudden resets.
Training's memory stays near 4 GB and doesn't grow; the memory modules ran past their rating, 3400 MT/s on a
DDR4-3200 kit at 1.2 V, and are back at 3200.)

Run it in a window of its own (a PowerShell or cmd window): started from an app's built-in terminal tab, it ran about
ten times slower (the app's tab processes are throttled), 25 minutes for the bar instead of about 3.

What you see while it runs:

- **In the training window:** a live line at the bottom (generation, progress through the current step, seconds a
  generation, time left, champion), a line per generation, `new champion at generation N` whenever the app's brain
  file is replaced, and every 10 generations a summary: pace and time left, how often the better half arrives and
  crashes now against 10 generations ago, trip length, who holds the champion title.
- **`train:status` / `train:watch`:** running, paused, or NOT RUNNING (no sign of life for 90 s, with the command
  that continues it); generation and progress bars; pace and finish time; the last generation's best network; the
  10-generation trend; the champion, the bar it has to beat and every new champion; the last six generation lines.
  It reads `train-new-status.json` / `train-full-status.json`, which the run rewrites every few seconds.

`train:new` starts a fresh network on short, easy trips that lengthen as it learns (300 m up to 1.4 km by
generation ~74). The current network stays the bar to beat: the app keeps it until a new one arrives on more of the
48 validation trips, so a half-trained network never reaches `public/brains/milano.json`. Its checkpoint is
`data-raw/training/new-run.ckpt.json`, the log `train-new-log.txt`, the report `train-new-report.txt`. Run only one
of the two at a time.

200 networks a generation, 6 trips each (`POP=320 TRIPS=8` is the full size, about twice as long; keep one size for the whole run); the live line shows the measured time a generation and the time left. It trains on the world as the app runs it: no-despawn traffic (45 cars around the car) on every trip, which has been driving for 30 s before the trip starts so the car meets queues at the lights, trams on the real lines,
parked cars as obstacles, lights and stop signs, half the trips with a bend tighter than 6 m. Every generation is
checkpointed to `data-raw/training/full-run.ckpt.json`; delete that file to start over from the current network. A new
best network lands in `public/brains/milano.json` (and `data-raw/champions/`) only when it beats the reigning one on
the 48 validation trips, both scored in the same batch. When it finishes it writes `train-full-report.txt` (incidents,
standing time, model card). It doesn't rebuild `dist/`.

Other runs and tools:

```bash
npx tsx tools/train.ts 160 200 23                       # stage 1: empty streets, single thread
TRAFFIC=14 GEN0=70 npx tsx tools/train-par.ts 120 220 83  # lights + traffic, all CPU cores
SEED_NEW_INPUTS=1 NEW_INPUTS=14,15 TRAFFIC=14 GEN0=90 npx tsx tools/train-par.ts 100 220 97  # after adding inputs
bash tools/overnight.sh                                 # long run of the 17·24·2 network, then soak report + rebuild
npx tsx tools/soak.ts 30 1           # the full World for 30 sim-minutes: incidents per km, repeat spots
npx tsx tools/diagnose.ts            # failures trip by trip
npx tsx tools/check-routes.ts        # every lane line must lie on the drivable surface
npx tsx tools/audit/audit-traffic.ts 20 1,2,3  # traffic audit: off-road, overlaps, stalls, red lights per car-km
# scored exactly as training scores (the training world is tools/train-world.ts; set the run's env, e.g.
# TRAFFIC=45 TRAMS_TRAIN=6 TIGHT=0.5 RISK=8 STALL=80 CRASH=150):
npx tsx tools/audit/determinism.ts [brain.json] 3   # the same network on the 48 validation trips 3 times: must match
npx tsx tools/audit/valwhy.ts [brain.json]          # every validation trip that fails: what it hit / stood behind, and why
npx tsx tools/audit/quality.ts a.json b.json         # speed, standing, lane keeping, close calls and the training score
# in the app world (Autopilot, 130 cars, trams, parked cars), as a viewer sees it:
npx tsx tools/app-drive.ts a.json b.json             # 12 drives of 15 min from 12 landmarks: km per 90 min, standing, waits over 90 s, incidents, off the lane
npx tsx tools/audit/standwhy.ts a.json 30            # what the car stands for (queue, light, tram, gap to the car ahead)
npx tsx tools/audit/jamroot.ts a.json 15             # what holds up the traffic round the car, at the head of each queue (light, tram, knot)
START=landmarks npx tsx tools/audit/incidents.ts 15 21,22 a.json   # every incident with a black box, and the spots that repeat
npx tsx tools/audit/tightplans.ts                    # Autopilot plans with a bend no car can turn (all landmark pairs)
npx tsx tools/audit/_trackgap.ts                     # how far apart parallel tram tracks run
npx tsx tools/audit/_trackends.ts                    # tram track ends that join nothing inside the map
npx tsx tools/audit/waitwhy.ts a.json 15             # every time the car stands 60 s: what is in front (light, queue and its head, tram, nothing)
# does validation rank networks the way the app does? (drives cached in data-raw/rank-cache.json under WORLD)
TRAFFIC=45 TRAMS_TRAIN=6 TIGHT=0.5 RISK=8 STALL=80 CRASH=150 PACE=8 LANE=0.2 FAR=2 WORLD=w3 npx tsx tools/audit/rank.ts a.json b.json ...
```

**Real roads (2026-11-28, `tools/build-map.mjs`).** Street widths are measured, not guessed: OSM gives a width on 66
of 6,304 drivable ways, and the rest were 6.5 m for any residential street or `lanes x 3.1 + 1`. Across each street,
every 10 m, the gap between the facades on both sides (pooled along the street, 40th percentile), less the pavements
(about a fifth of the gap each side, 1-4 m); streets without facades on both sides, service roads, tunnels, bridges
and ways with a width tag keep their value (2,813 measured: Via Brera 4.6-5 m, Via Torino 10-13 m, Corso Magenta
10-12 m). Tunnels are roads (the underpasses, the ramp and drop-off loop under Torre UniCredit, which used to end at
nothing): driven on their own level (`Obstacles.level`: a car in a tunnel and the traffic above never meet), never
drawn, and a car in one is out of sight (the network's car shows as a faint outline). Service roads closed to all but
taxis (drop-off loops) are kept. Traffic never puts a wheel on the kerb. `TUNNELS=0` / `WIDTHS=0` build the old map;
the old map is in `data-raw/map-backup-1128/`. The lane line drops a vertex that would turn it back on itself (where a
wide street meets a narrow one through a short stub): with real widths a third of the Autopilot's plans had such a
U-turn. Traffic never drives into the network's car: a step that would newly touch its body is undone and the car
stands (`HERO_SOLID`); a car going first past it stops for its body, a car giving way to it stops with its nose clear
of its lane (5 m before the crossing point, was 3.5). The network's car driving into a standing car from any side is
its crash (`SWIPE`; it used to count only straight ahead). Nothing is removed in view: a restart with no free spot
waits and looks again instead of clearing the cars round it, and a tram removes a car blocking it only 200 m away. A parked car near a ring's merge no longer holds
the cars entering it. With the old brain on 12 drives of 15 min: 15.4 km/h, 5 waits over 90 s in 3 hours, 6
incidents per 90 min, 0.16 m off the lane line (after the last fixes: 13.8 km/h, 3 waits, 5.5 incidents); car-tram
contacts in view 2 per 7.5 tram-hours; removals in view 0 (`tools/audit/removals.ts`, with and without trams).

**The app world, fixed on 2026-11-28** (measured with the networks of the last runs; `data-raw/rank/`):

- **Undrivable plans:** 39% of the Autopilot's landmark-to-landmark plans had a bend tighter than a car can turn (a
  U-turn through a stub between two carriageways, bends with no room between them). The car crashed there, was put
  back, and crashed again; two such corners made most of the app's incidents. `World.plan` now goes round the
  junctions of a bend that comes out too tight (`Streets.route` `avoid`). With the same network the incidents fell
  from 10 to 1 in 90 minutes.
- **Repeating failures:** after a third failure within 30 m, the car takes another way round the streets there, or
  another stop, or (on a one-way street with no way round) restarts 40 m past the spot.
- **Trams:** about 4 km of track was drawn 1.5-2.7 m apart; trams overlapped as they passed. `src/sim/tracks.ts` eases
  them to 3 m (sim and rails alike; short pieces at switches stay as drawn, ends that joined still join). It also
  bridges gaps of under 12 m between track ends that line up: the map build drops service track, and where a crossing
  was mapped as such a piece both lines stopped short of it, so trams stood at the cut 30 s each with the next tram
  and the cars queued behind (Via Senato); 13 interior dead ends became 4. Traffic's loop breaker follows a ring through standing trams (a queue on the
  tracks, the tram behind it, a car across the tracks waiting for that tram): the knot at Corso Magenta stood 840 s.
- **Narrow streets and dead ends:** face to face with the network's car in a narrow two-way street, a traffic car moves
  over as far as the road allows and goes by; a car facing a tram moves away from the tram's track, not its front; trips end only where a car can leave without a U-turn, and the Autopilot starts
  on such a street. A car stranded down the cul-de-sac at Torre UniCredit held the network's car for 15 minutes.
- Checked with the integrity audits: no car leaves the road in view any more (was 8 an hour), car-tram contacts in view
  151 -> 45 per 7.5 tram-hours.
- Why the car still gets stuck (waits over 90 s, `tools/audit/waitwhy.ts`): 2-5 in 3 hours per network, mostly a
  queue held by a tram, a tram facing it, a car across its lane; the network itself also stands 10-17 m back from a
  queue, which `FAR` now costs in training.
- Result with the same network, Castello start: the car 11.9 -> 13.9 km/h, standing 47 -> 42%; traffic round it
  standing 41 -> 38% (red lights are now most of it). Every network of the last runs drives 12-14 km/h with 2-7
  incidents per 90 minutes; they used to look bad mostly because of the world.
- Tried and left as they were (switches for the audits): longer greens `SIG_GREEN` (more waits over 90 s), crossing
  lights with a short walk phase `SIG_PED`, a smoothed lane line at tight bends (it cut real right turns into the
  kerb: 1 -> 25 incidents).

**Training v2 (2026-11-29): why the earlier runs could not get smart, and what changed.** Measured first
(`tools/audit/noise.ts`, `noise-report.ts`, data in `data-raw/noise*`): one trip's score swings about ten times more
than similar networks really differ, and not because of how a trip is scored but because driving in traffic is
chaotic (a tiny change to a network changes the outcome on 37-48 of 48 trips; distance, time, crashes and stalls are
each about six times noisier than the differences). So a generation's 3-6 trips ranked networks almost at random
(rank correlation 0.26-0.35 with the true order; 24 trips 0.71), and a run started from a good network with small
changes mostly picked the luckiest. And in 17 of 20 collisions the car had the other car in view 2-3 s before
(`tools/audit/sidecrash.ts`): it reacted wrongly, it was not blind. What `train-par.ts` does now:

- **A new network from random brains** (`npm run train:new`) on a curriculum by skill: empty streets and short trips;
  empty streets; light traffic; traffic and trams; the full world. Up a level once the better half of the population
  arrives on 70% of its trips with crashes on at most a quarter, three generations running.
- **Graded score** from the levels with traffic: each trip runs its time budget, after a crash, a long stall or a red
  light the car is put back on the lane and drives on (as the app does); metres driven plus 6 a second saved on
  arrival, less 150 a crash, 80 a stall, 40 a red light, and the lane, far-standing and close-call costs. The first two
  levels keep the classic score (a trip ends at the first failure), so a network still learning to steer can't creep.
- **Offspring** of three kinds: fine-tuners (small changes), explorers (3x larger), big jumps (0.5 on 30% of the
  weights); each generation logs which kind made the ten best.
- **The run's hall of fame:** its best three networks by the 48 validation trips are carried into every generation.
- **Evolution strategy at the plateau:** when the run's best has not improved for 12 validation rounds in the full
  world, 100 paired variations (+e and -e on the same two trips) a step move the best network along the average
  direction that helps (Adam). Tested from a damaged copy of the old network on empty streets: 2525 -> 2604 -> 2898
  -> 2937 on the validation trips in 12 steps.
- **Promotion to the app:** a run's best that beats the app's network on the validation trips must also beat it on 96
  fresh trips (paired, the mean difference over two standard errors) and drive at least as well in the app.
- **27 inputs:** the 7 rays again for cars only (a kerb and a car read alike before), and a crossing hazard (how soon a
  vehicle crossing the car's way reaches its lane line). Older networks load widened, the new inputs silent.
- **Faster:** networks go to the threads in small batches, tram carriages are placed from one measure of the trail,
  and traffic in training draws routes from the fixed set: about 18% less time a trip; results identical on 11 and
  3 threads.

**The good-driver score (2026-11-29).** The first network from random brains reached the full world in 10 hours and
scored level with the app's network, but in the app it weaved, crashed, ran red lights, stood far back from traffic and
stalled. The aim is a driver that is fast, agile and confident, keeps up with traffic and takes gaps, like a real good
driver. First, everything a viewer sees was measured in the app's world (`tools/audit/viewer.ts`, 8 drives of 15 min):

| | new network | app's network (g24) | the original (g288) |
|---|---|---|---|
| incidents an hour | 15 (kerb 5.5, red 3.5, traffic 3, tram 1.5) | 4.5 | 4.5 (2.5 of them jams) |
| steering work a km (weaving) | 248 | 120 | 100 |
| throttle-brake swings a km (stop-go) | 151 | 70 | 48 |
| standing gap behind a standing car | 8.7 m | 17.2 m | 6.8 m |
| headway behind a moving car | 2.3 s | 3.6 s | 1.6 s |

Training's score could see little of it (`tools/audit/score-why.ts`): a crash cost 150 (25 s of pace), steering and
stop-go cost nothing, and standing far back cost 2 a second only beyond 8 m. Now every trip (training, validation and
the app drive test alike; weights in `tools/score-weights.ts`) is scored against **a good driver in the car's place**
(`Agent.vRef`): full speed on a clear street, a comfortable speed for the coming bends, a metre short of a line that
demands a stop, waiting at the line when the car ahead stands in the junction, 1.2 s behind the car ahead and 2.5 m
behind a standing one, giving way only to a vehicle that would cross its way within 3 s (oncoming ones too where its way
turns across them); it speeds up as the car can. Every metre the car falls behind it costs 1 (one standing spell adds
at most 100), so hanging back, standing far behind a queue, crawling and not taking a gap all cost, at every moment of
every trip. A crash (traffic, tram, parked car, kerb, or lost off the route) costs 500, a red light 300, a stall 300,
steering work 2 a unit and throttle-brake change 0.5 a unit; driving and arriving early still earn.

Checks: the new score ranks the three as a viewer does (on the 48 validation trips the original 1761, the app's 1399,
the new one 1364 before the steering weight went from 1 to 2; with it, the app's 1281 and the original 1647); a car
whose pedals follow the reference speed (`tools/audit/ref-driver.ts`, steered by the original network) runs no red
lights and crashes on 0.23 trips against the original's own 0.35; 6 trips rank 10 related networks with correlation
0.45 (the old score 0.38, on 12); a pilot from random brains steers ~100 a km on the first level (the original 95)
and moves up at generation 33 (the old score 45). The first two levels leave the lag out: there a trip ends at the
first crash or red light, and ending it early stopped the lag adding up (the best ran red lights in 43 of the first
45 generations). The curriculum moves up a level on the better half's means over five generations: arrivals 70%,
steering under 140 a km, crashes at most 0.25 a trip on empty streets, 0.3 in light traffic and 0.4 with trams (the
original crashes 0.15 and 0.25 there), and moves on anyway after 250 generations at a level; three good generations in
a row had let the first run move on while it crashed on 40-50% of trips. A new network must also beat the original
(g288) on the validation trips before it is checked for the app.

World fixes found on the way: a gridlock at Stazione Centrale where the car waited behind a car standing in the
junction, a tram waited on a car, that car on two others, and the last of them gave way to the standing network car
for good (traffic's loop breaker stopped at the network's car; now a car giving way to it goes after 5 s when it has
stood 3 s, never touching it: `HERO_PASS`); the car-only rays no longer see parked cars (a third of the new network's
weaving on empty streets).

**Why the busy app world crawls (2026-11-29).** Measured with a car whose pedals follow the good-driver reference and
whose steering is the original network (`REF_PEDALS=1 tools/audit/viewer.ts`, 12 drives of 12 min): with 45 cars and
no trams it averages 22.6 km/h and never stops for long; with today's 130 cars and trams 12.7 km/h, and in a quarter of
the drives the traffic round it locks up and the last third of the drive runs at 0 km/h, whoever drives. Light timing
was not it (longer greens, mostly-green crossing lights: no measurable difference in six drives); 29% of all red-light
waiting has nobody on the cross street. The locks (`tools/audit/jamroot.ts`, `_freeze.ts`): queues behind trams, and
cars nose to nose inside junctions with a third wedged against them. Two changes so far: **trams stop at red lights**
(they ran every junction with absolute priority; now a tram keeps the phase of its street's axis where its track
crosses a junction under lights, `Trams.obeySignals`, and cars no longer give way to a tram stopping at its red), and
**cars keep out of a junction box with someone standing in it across their way out** (`BOX`). With both, the same 12
drives: 80 cars 18.6 km/h (one drive slows down late), 100 cars 15.2 (three lock up), 130 cars 13.0 (two or three lock
up).

Then, at 130 cars, three more traffic rules were tried and measured over 16 drives each (`PER_DRIVE=1
tools/audit/viewer.ts`): keeping queues off crossing tram tracks (`TRACKS_CLEAR`), handing a knot's right of way to a
car whose way is clear (`KNOT_PASS`), and not stopping to give way once inside a junction (worse: 9.5 km/h). None
reduced the drives that crawl (four to six of 16, with or without trams, with or without the pull of new trips
towards the network's car, `CONT_TOWARD`); the first three are kept as switches, off. Logging the network's car on
those drives showed why: it is not locked or waiting to be put back, it is in a 80-170 m queue that moves a few metres
a minute. The same drives (22, 30, 36) crawl from their first minutes under every rule: at 130 cars the streets on
their way carry more than their lights let through, and the queues spill back into the junctions behind.

**Real lights, and traffic that flows (2026-11-29, later).** The owner asked for real traffic and a network able to
handle it. **Lights** now work like the actuated ones going in across Milan (`src/sim/signals.ts`): every car, tram
and the network's car report to detectors at the stop lines; a green lasts at least 10 s, runs on while cars keep
arriving (within 30 m) and switches once the cross street has someone waiting, at the latest after 45 s; amber 4 s
(Italian practice for 50-60 km/h), all-red 2 s; a tram moving up to its line (or waiting at it) gets its green held
up to 15 s longer or brought forward; a crossing light on one street stays green for the cars until someone on foot
presses the button (about once a minute). Measured near the network's car: greens of 10-59 s (median 13), cycles of
32-76 s (median 43). `SIG_FIXED=1` keeps the old fixed cycle. On their own the smart lights didn't make traffic
faster: at 130 cars within 420 m whole junctions were over capacity. **The spread**: the app's 130 cars now live within
540 m of the network's car (the phone's 70 within 420 m), the density 80 cars had before; with that, a long-standing
knot squeezing open (the car that has stood longest crawls through the others for up to 8 s, never through the
network's car or a tram, `SQUEEZE`) and trams calling only when they can use the green, 16 drives average 19.6 km/h
(11.3 before) with the traffic round the car standing 25% of the time and no rings left; one drive in 16 still crawls,
at Piazzale Antonio Cantore, where the map's square has lights at both ends of a two-way street on one controller and
no stop line between them. Fixed: a square under one controller is entered once (a mid-street node between its two
lit junctions had made the far one a second stop line, so cars that came in on one phase stopped 18 m on, inside the
square, across the tram tracks; `ONE_SQUARE`), and its all-red lasts 2 s plus a second for every 8 m the square spans.
Drive 30 went from 2.8 to 19.1 km/h; the 16 drives average 19.2 km/h; eight fresh ones (37-44) 14.1, with three slow
spots still to trace. Training's full world matches the app's density (30 cars within 260 m).

**The slow spots, traced (2026-11-29, night).** Four drives were slow for four different reasons. *Never put back*
(drive 38): after a crash the car waits until a spot on its route is free, and every car within 8 m counted, so on a
street lined with parked cars (3 m from the lane line) no spot ever was and it waited the whole drive; a parked car
now counts only if it sits in the lane, after a few seconds the search runs the whole route, and a crashed car stops
(its speed had stayed on the speedo and in the measurements). *Nose to nose on a 4 m service road* (drive 44, Porta
Nuova): the rule that lets traffic pass the network's car when it stands made the oncoming car ignore it and drive
into it (every step undone), and while it ignored it, it never pulled aside; face to face that rule no longer
applies, a pass that runs into the network's car is called off, and where the street is too narrow for two the car
pulls 1 m aside onto the kerb edge, as it does for a tram. *A ring through the network's car* (drive 29, Via
Manzoni): 13 cars and the network's car waited on each other in a loop, six trams behind them, and the ring breaker
stopped at the network's car; it now follows on to the car or tram the network's car stands behind (`HERO_RING`).
*All-reds of up to 20 s* (drive 41, and 43 junctions): the Cantore rule gave every controller 2 s plus a second for
every 8 m between its junction points, which at a big square is no car's way across; capped at 6 s, the intergreen of
Milan's big squares. *Through the ground* (drive 35, Porta Nuova again): whether two cars meet used to depend on
where they stand (the tunnels' surface), and that surface ends short of the Porta Nuova tunnel road in places, so
four cars in the tunnel stood nose to nose with the network's car on the promenade above; a car's level now comes
from the road it is on (`Streets.levelAt`), and within 30 m of a tunnel's mouth it meets both levels, so queues
through the mouth still follow each other. *A merge beside the network's car* (drive 36, Via Manzoni): a car whose way
merged into the network's lane beside it had every step undone (it never drives into the network's car), and an
undone step left no record of what it waited on, so the queue in front gave way to a car that seemed to wait on
nothing while the network's car waited on that queue; an undone step now names the network's car as what the car
waits on, the ring breaker sees the ring, and its slow squeeze picks only a car that waits on traffic. *Car lanes on
the oncoming trams' track* (Foro Buonaparte, Piazza Lega Lombarda): where trams run against the traffic (the
contraflow tracks of Via Torino, Corso di Porta Ticinese, Via Meravigli, Corso Italia) the street's width put the car
lane on that track in 192 pieces of street, a tram and the network's car met nose to nose, and neither could move
(traffic edges aside for a tram; the network doesn't). There the lane now runs 2.2 m from that track, as far as the
street allows (`Streets.markTramLanes`, `TRAM_LANE_MOVE=0` turns it off): crashes into trams halved over 24 drives
(13 to 6), speed the same within the spread (20.2 km/h against 20.6). Keeping every tram street's lane right
(`TRAM_LANES=1`, the older rule) measured worse again (19.7 km/h, Cantore locked). Over the day the 24 test drives
went from 17.5 km/h to about 20.5, with no drive left standing for good.

**Spots where crashes repeat (2026-11-29, late).** Test drives now run in a window of their own (`npm run
drives:start`, 48 drives, pausable) and list every incident with its drive, time and place, so a spot hit in several
drives (the world) stands apart from chance (the driver). Three kerb spots took 27 crashes in 48 drives: Via Filippo
Sassetti, Piazza Sant'Ambrogio and the Porta Nuova promenade, where the map's street line runs off the asphalt's
middle and the lane passed 1.0-1.5 m from the kerb; a lane now keeps 1.6 m to the kerb where the street has room on
the other side, eased up to 0.5 m (`LANE_COMFORT=0` turns it off), and parked cars keep clear of the eased lanes
(kerb crashes 38 to 28; the Sassetti corner, a sharp right the old network takes too fast, still takes 10). A knot at
Via Fabio Filzi, by Stazione Centrale, stood for minutes: a car gave way to the path of one that stood aside for a
tram, the tram waited on the first car; a car that gives way to one that has itself stood 20 s takes its turn after
30 s if its own way is clear (`STALE_YIELD`), and a car facing the network's standing car passes it on the same
terms. Over 48 drives: 19.8 km/h and 103 incidents before, 20.2 km/h and 89 after (stalls in jams 10 to 4). A
resumed training run measures its best networks again (`RESCORE_FAME=0` keeps the old scores), since the world
they were scored in has changed.

**What was left (2026-11-30, night).** *Sharp turns*: the Via Sassetti corner (a 6 m right turn from a light) took 10
crashes; on the inside of a turn under 12 m radius a lane now keeps 2.2 m to the kerb, eased up to 0.8 m
(`TURN_COMFORT=0` turns it off): kerb crashes 28 to 10 over 48 drives, the corner none. *Cars already in the
network's lane*: a car coming in at an angle within the 5 m it keeps short of the network's path now goes first while
the network's car stands (`GO_FIRST_AT`, 4 m before): the Fabio Filzi spot 13 crashes to 4-7. *Lights and trams*: a
green that cars are using is no longer cut to 6 s for a tram (`TRAM_EARLY_ALWAYS=1` restores it); a tram's 15 s hold
isn't granted while the cross street, cars waiting, had a short green last time (`TRAM_COMPENSATE=0`); a tram doesn't
enter a lit junction it can't clear (`TRAM_BOX=0`); and a car's stop line that lay past a tram track crossing its
street now sits 1 m before the track (`TRACK_LINE=0`): at Via Carducci the cars waiting at red stood on the tracks,
the tram stood behind them across the junction, and every street there stood. Over 48 drives: 20.6 km/h, 70
incidents, standing 25% (19.8 km/h, 103 incidents, 28% at the start of the day); the slowest drive 11 km/h (2 km/h
before). Left: a lane line that jogs 3 m sideways where a two-way street becomes a one-way carriageway (Via Melchiorre
Gioia at 51,-1199: 5 kerb crashes), and the Fabio Filzi junction by Stazione Centrale.

**Scoring (since 2026-11-28).** Arriving used to be nearly all that counted: the speed bonus was gone after 150 s
(most trips in traffic), waiting cost nothing, and the champion was the network that arrived most. Training bred a
slow driver that stood 10-25 m behind queues and short of lights. Training now sets `PACE=8` (arrivals earn by
average speed), `LANE=0.2` (lane keeping), `FAR=2` (a cost per second standing more than 8 m behind a stopped car or
short of a line), picks champions by that score, and a candidate replaces the app's network only after the app drive
test shows it drives as well there: 12 drives of 15 min from 12 landmarks, the champion and the candidate on the same
drives and new drives every time, a drive score no lower than the champion's, at most one more wait over 90 s, lanes
kept as well (a 2 km margin let a slightly worse network take over at generation 12 of the first full run). The app itself
keeps the old waiting rules (`FITNESS` defaults), so a brain behaves the same in the app as before.

Scoring is repeatable: a trip replays the same way whatever ran before it and on any number of threads (each
`Traffic` keeps its own car ids, and training draws traffic from one frozen set of routes). Networks are stored with
every weight exact since 2026-11-30 (checkpoints, the run's best, saved champions and the app's network): rounded to
1e-6 or 1e-5, a stored network drove its trips differently from the one that had been scored (one weight in the 7th
decimal moves a trip that much), and a resumed run measured its best networks again up to 50 points lower. Before 2026-11-28 it was
not: the same network scored 39 and then 35 of 48, so "new champions" were often just lucky re-scores.

### Model card: `tools/stats/*.ts`

The "Model card" panel in the app shows how the network was trained and how well it drives, in plain words and charts.
- `tools/train-par.ts` writes per-generation stats for every run to `data-raw/training/<stamp>-s<seed>.json`: best fitness, the better half's average fitness, arrival rate, crash rate and validation checkpoints. Name the run with `RUN_NAME` / `RUN_NOTE`.
- `npx tsx tools/stats/training-history.ts` gathers all runs (older text logs plus the JSON runs) into `public/stats/training.json`.
- `npx tsx tools/stats/model-card.ts` measures the live network into `public/stats/model.json`:
  - the 48 held-out test trips, against an untrained network;
  - 12 × 30 min city drives with incidents classified;
  - how much each input moves the decision;
  - driving style.
- `tools/overnight.sh` runs both after training.

### 3D models from Sketchfab

These are CC BY 4.0 models, credited in the About panel and in `models/CREDITS.md`. The raw downloads live in `models/` and are not shipped.
- `tools/blender/hero_outlaw.py`: the network's car (Fiat 500 x Outlaw).
- `tools/blender/traffic_cars.py`: six traffic cars, with their textures folded into flat colours and a tintable `paint`.
- `tools/blender/landmarks.py` plus `src/city/landmarkSites.ts`: Torre Velasca, which replaces its OSM blocks.

No photo scans go in the city.

### Models: `tools/blender/*.py`

Cars, trees and street furniture are modelled in Blender from code (run headless, each script also saves a `.blend` beside itself and can render previews):

```bash
"C:/Program Files/Blender Foundation/Blender 4.5/blender.exe" -b --factory-startup --python tools/blender/cars.py -- --previews data-raw/car-previews
"C:/Program Files/Blender Foundation/Blender 4.5/blender.exe" -b --factory-startup --python tools/blender/trees.py
"C:/Program Files/Blender Foundation/Blender 4.5/blender.exe" -b --factory-startup --python tools/blender/furniture.py
```

- **Cars** (`public/models/cars.glb`): hatchback, saloon, van, white Milan taxi, and the network's hatchback with roof lidar and camera bar. Each body is a lofted control cage with crease loops, then Catmull-Clark subdivision, boolean wheel arches, inset glass, lathed tyres and twin-spoke rims. Grille, plates and arch mouldings are shrink-wrapped onto the body. Traffic swaps to a 1.4k-triangle version beyond 70 m. Only the `paint` material takes each car's colour.
- **Trees** (`public/models/trees.glb`): plane, lime, Lombardy poplar, purple-leaf plum and stone pine, two variants each. Branching skeletons become wood through the Skin modifier, leaf clumps hang on the real branch tips, and shading is baked into vertex colours. Near, mid and far versions switch at 140 m and 420 m.
- **Street furniture** (`public/models/furniture.glb`): traffic signal (hooded three-aspect head, bordered backplate, push button), Milanese swan-neck lamp post, ATM bus shelter.

If a model file is missing, the app falls back to the procedural versions in `src/render/vehicles.ts` and `props.ts`.

### Rendering

three.js with a post chain:

- N8AO ambient occlusion.
- A depth-aware **map-edge dissolve**, where the city blurs into haze at the edge of the data.
- Tilt-shift.
- Neutral tone mapping.
- Bloom (night only).
- Grain, vignette and SMAA.

A GPU timer drives adaptive quality. Every shader and buffer is compiled and uploaded behind the loading screen, so nothing hitches on first sight. `?still` skips the intro; `?cam=x,z,distance,tilt,azimuth` pins the camera for review shots, and `window.__milano.advance(seconds)` steps the simulation without animation frames.

## Honest limits

- **Routing:** the network decides *how* to drive, not *where*. Routes come from A*.
- **Signal timings** are invented. OSM records where lights are, not when they change.
- **Not modelled:** pedestrians and lane-level geometry.
- **Building heights** are estimated where OSM has none.
- **Incidents:** when the network crashes or runs a red, it's shown and counted, and the car restarts nearby. A second failure at the same spot restarts it just past, so it can never loop.

## Credits

The idea and the original course: [Virtual World](https://github.com/gniziemazity/virtual-world) by Radu Mariescu-Istodor. This project is a from-scratch rewrite in TypeScript and WebGL. No code or art from the course is included.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The attribution is shown on screen.

Fonts: Bodoni Moda and Schibsted Grotesk (SIL Open Font License), bundled via Fontsource.
