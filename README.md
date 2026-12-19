<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/brand/lockup-place-film.svg">
  <img src="public/brand/lockup-place.svg" alt="Corso, Milano" height="40">
</picture>

Central Milan rebuilt in the browser from OpenStreetMap, with a car driven through it by a small neural network
trained by neuro-evolution.

![The first frame after the loader: the car on Bastioni di Porta Volta in the low afternoon sun, with its speed, street, destination and the live network on screen](.github/readme/opening.jpg)

*The first frame after the loader, on Bastioni di Porta Volta.*

Corso builds about 3.9 × 4 km of the city, from the Darsena to Stazione Centrale, out of OpenStreetMap data: 12,461
buildings, 5,483 streets with their widths, one-way rules and turn bans, the tram lines, and the traffic lights,
stop signs and crossings where they are mapped. Streets, kerbs and buildings come from the map; rules place the park
trees, the lamps and the street furniture.

Rule-based traffic, trams and parked cars share those streets with one car, driven by a 27 · 24 · 2 network. A route
planner chooses the streets; the network does the driving, steering and braking from distance rays, its speed, the
route ahead, the next stop line and a radar for the cars around it. It is not a finished driver. It weaves on
straight roads and sometimes stalls, and when it crashes or runs a red light the app says so and counts it.

Autopilot sends it to any of 18 places, or to any street you click. Evolve breeds a population of 100 networks in
your browser, from random weights or from the trained one, and lets you hand the wheel to the best of them. Drive
gives you the wheel while the network rides along and shows what it would do. There is no server: the city, the
traffic and the network run on the visitor's machine.

<img src=".github/readme/drive.gif" width="100%" alt="Seven seconds of Autopilot on Corso Magenta: the car speeds up along the tram tracks under the overhead wires, the orange planned line ahead of it">

*Seven seconds of Autopilot on Corso Magenta.*

## Running it

The project is in development. The redesign shown here runs at `?v=next`; without the flag the page shows the
earlier look. There is no public deployment yet.

It is TypeScript, three.js on WebGL 2 and Vite, with Clipper and earcut for the polygon work and no UI framework.

```bash
npm install
npm run dev      # http://localhost:5190/?v=next
npm run build    # type-check, then a static site in dist/
```

It needs Node.js 18, 20 or 22 and later, as Vite 6 does.

The 3D models (`public/models/`) and photographic textures (`public/textures/`) come from third parties and are not
in this repository, so a fresh clone will not look like these pictures. The loaders fall back to procedural cars and
trees and to flat colours when a file is missing, but a checkout without them has not been tested end to end.

The simulation has no DOM and no three.js, so its checks run in Node:

```bash
npx tsx tools/world/check-map.ts           # every lane, house and placed object on the map
npx tsx tools/check-routes.ts              # 200 random trips, and how much of each route leaves the road
npx tsx tools/audit/overlaps-traffic.ts    # cars, trams and parked cars that overlap, over headless drives
```

`npm run map` rebuilds `public/data/milano.json` from the extracts in `data-raw/`. `npm run train:full` runs the
trainer, which can be paused and resumed (`npm run train:status` reports on it).

## How it works

### The map

`tools/build-map.mjs` turns three Overpass extracts in `data-raw/` (the city, its street furniture and its turn
restrictions) into one file, `public/data/milano.json`, 8.1 MB and 2.9 MB gzipped. Each drivable centre line is
buffered to its width: the `width` tag where OSM has one, otherwise the gap measured between the facades on either
side, otherwise an estimate from its lanes and class. The buffers are unioned with Clipper and closed with a 3.5 m
radius, which rounds the kerb at every junction; the same radius draws the logo. Buildings that stand on the ground
then cut the roadway with 40 cm to spare, so nothing placed on the road ends up inside a wall. Each street between two junctions is then redrawn with one straight kerb a side, kept 1.5 m off its facades, rounded corners and square ends that run on to the wall or the square (`tools/lib/streets.mjs`, `STREETS=0` builds without it); pedestrian streets are paved wall to wall, and parked rows stand only where cars stood on earlier city files, never on a crossing, junction, track or bus stop. Bridges become decks
raised by what passes under them and reached by ramps no steeper than 12%. Heights come from the `height` and
`building:levels` tags; 6,449 of the buildings have neither and get an estimate: a typical height for their type, or
17 to 24 m for an ordinary block.

The ground is not level. `tools/fetch-dbt-ground.mjs` fetches the topographic database's spot heights, the feet of
its building volumes, its road surfaces and its track beds for the whole box, and the build turns them into a height
field on a 4 m grid (`tools/lib/ground.mjs`; `npm run ground` redoes only that step on a built map). The page drapes
every street, pavement and lawn over it, stands each house on the highest ground round it with a stone plinth down
to the lowest, and draws the cars and trams on it, pitched with the slope. Bridges keep their own line over the dips
under them. The simulation and the network still drive on the level plan, so nothing they learned changes. Without
the fetched file the ground comes from the Bussa extract alone and is level elsewhere.

In the browser, three Web Workers build the city's geometry from that file while the loader runs.

![The city view over the centre: Parco Sempione, the Castello Sforzesco, Brera, La Scala and the Duomo, with the ring that marks the car](.github/readme/city.jpg)

*The city view, zoomed in over the centre. The ring marks the car, on Piazzale Cadorna.*

### The simulation

The simulation in `src/sim/` is the same code in the page and in the trainer, stepped 30 times a second. The car is
a kinematic bicycle model, limited to 50 km/h, with a steering lock that narrows with speed. The crash rule is
geometric: the drivable surface is rasterised at 0.5 m from the same polygons the renderer draws, and the car has
crashed when any of five points on its body (the four corners and the middle of the nose) leaves it. Each car reads
the surface of its own level, so a car on a bridge never collides with the street beneath. Touching another car,
running a red light or a stop sign, making no progress for 6 s with nothing in the way and drifting 9 m off the lane
are incidents too. The app captions each one, counts it and restarts the car a few metres back.

The car you drive yourself (Drive) has its own handling model, stepped at 240 Hz: four tyres with load, slip and grip, a steering rate that slows with speed, and a roll centre that keeps it on its wheels in a hard corner. It slides only when pushed: the handbrake, a flick at full lock, a corner taken far too fast. Its contacts with walls, posts, parked cars and kerbs are solved together, so a hit never adds energy; bins, bollards and signs are knocked over and lie where they fall, and a car left on its roof is set back on the nearest lane. The networks keep the kinematic car above, so this model changes nothing they learn.

The other cars follow rules: Stanley steering, a speed profile from the curvature ahead and the Intelligent Driver
Model for the gap in front. At a junction each car projects its next 24 m, and whoever reaches the conflict point
first goes, so both sides agree. Lights are actuated: a green lasts 10 to 45 s and is held while a car approaches
within 30 m, then come 4 s of amber and an all-red that grows with the size of the junction. The timings are
invented, since OpenStreetMap records where lights stand but not when they change. Trams run on the mapped lines and
stop at red lights. On a desktop the app runs 130 cars within 540 m of the network's car, and 10 trams.

![Corso Magenta in the afternoon: a yellow tram comes the other way on the tracks while the car follows its orange planned line](.github/readme/corso-magenta.jpg)

*Corso Magenta, a tram coming the other way.*

### The network

The network is fully connected, with 27 inputs, 24 hidden units and 2 outputs, all tanh: 722 weights. It reads seven
distance rays, the same rays again for cars only, its speed, the route ahead, its lane offset, the next stop line
and the braking it would need, radar readings of the cars ahead and in its path, the next bend and a crossing
hazard; the network card below names all 27. It outputs steering and throttle, which brakes when negative.

The network in the app was evolved with the first 19 of those inputs (530 weights). It is widened as it loads: the
new inputs start with zero weights, so it drives exactly as it was trained, and evolution can carry on from it
(`widen` in `src/sim/brain.ts`).

![The network card open during a left turn on Piazzale Cadorna: 27 named inputs, the hidden layer, the strongest signals drawn bright, and the answers in words, Steering 37% left and Throttle 50%](.github/readme/network.jpg)

*The network card open during a left turn on Piazzale Cadorna, its answers in words: steering 37% left, throttle 50%.*

### Evolution and validation

`tools/train-par.ts` evolves populations across worker threads, on the same world the app runs: actuated lights,
traffic, trams and parked cars. Every generation drives random trips over the street graph. The best 5% carry over
unchanged, parents are picked by tournaments of four, and each child is a copy or a uniform crossover of its parents
with Gaussian noise on about a fifth of its weights. The score is the distance driven and the time saved on arrival,
less penalties for crashes, red lights, stalls, weaving, and falling behind what a careful driver would do in the
car's place.

Champions are chosen on 48 fixed trips of 0.5 to 1.4 km that are never used for fitness, half of them with a bend
tighter than 6 m. As the trainer stands now, a candidate takes over the app only if it beats the current network on
96 fresh trips by two standard errors, and then drives at least as well in the app's own world over the same twelve
15-minute drives.

The network in the app (generation 24, `public/brains/milano.json`) arrived on 41 of the 48 trips when it was
promoted. Its figures in the app's Model card were last measured on 10 December 2026, under stricter road rules: 27
of the 48 trips arrived, 20 stalled and 1 crashed, where an untrained network arrives on none; 33 incidents in 112.8
km of city driving; and about 66 sharp swerves per km of straight road (`public/stats/model.json`). The training
record holds 11 runs, 3,910 generations and 91.9 hours on one desktop CPU, including three later runs whose networks
did not replace it.

### Rendering

`?v=next` draws with three.js on WebGL 2. The shader programs the first frames need are compiled in parallel behind
the loader, so the picture does not stall when it appears. A wall is a single quad whose windows and doors are drawn
by parallax, 14 to 45 cm deep, with a room behind the glass; what projects from it (cornices, sills, balconies,
awnings, signs) is real geometry, built for 120 m cells around the camera. House blocks stream in 400 m cells and
are culled against a horizon occlusion map and the frustum, and while the camera is down in the street nothing past
the far plane is drawn. From above, the flat layers draw as single meshes and the house cells join into districts,
which took the city view's main pass from 1,225 draw calls to under 140. Cars and trees switch between levels of
detail baked in Blender. A governor lowers detail, then resolution, only while frames stay over budget, and gives
them back.

Each roof is built from its eaves, one plane to each, and baked once for the map by `npm run roofs`
(`public/data/roofs.bin`, not tracked; without it the page works the roofs out itself). A building's front is drawn
by what it is: its OpenStreetMap tags and the shops, offices and banks mapped inside it make it one of 13 types (a
house, offices, a bank, a school, a hospital, a store, a hotel, a church and others), and set how much of its ground
floor is shops (`npm run uses`, `public/data/uses.json`). Past the map the city carries on: greater Milan for 12 km
each way, painted from OpenStreetMap, with the real houses along the map's side standing as solids, under a ground
mist and a distance haze. The camera is eased back from any view that would show where the modelled city ends. The pavements carry what Milan leaves on them, placed by rule from the bars, shops and stops OpenStreetMap maps: scooters and motorbikes in rows at the kerb, bicycles against walls and at BikeMi docks, café terraces, bins, posts, panettoni, the green drinking fountains and tram shelters (models credited in `licenses/street-kit3.md`; `?scene=0` leaves the pavements bare).

Of two warm afternoon lights, the app picks the one whose sun lies closer to the street's axis, so it rakes the
facades. Night swaps it for street lamps, lit windows and headlights. On the machine it was built on (an RTX 2070,
1891 × 884, no frame cap) a drive runs at a median of 11.4 ms between frames, about 88 fps (`design/PERF-LOG.md`, 10
December 2026).

![Largo Cairoli at night: the car turns left across a zebra crossing, its headlights on the stone, lit windows behind](.github/readme/night.jpg)

*Largo Cairoli at night.*

## Layout

```
src/
  city/      map loading, the geometry workers, placement rules, pavements, kerbs, decks
  render/    the stage, facades, roads, trees, cars, trams, night lights, culling, the frame governor
  sim/       streets and routing, the car and its sensors, the network, traffic, trams, signals
  ui/        the interface, the network view, the Model card
tools/       the map pipeline, the trainer, map and traffic checks, the frame-time harness, Blender bakes
data-raw/    OpenStreetMap extracts, training champions, drive caches
public/      the built map, the shipped network, brand files, stats
design/      design, world, brand and performance records
research/    training plans and results
```

## Credits and licence

Map data © OpenStreetMap contributors, under the ODbL. The Comune di Milano's topographic database (DBT 2020),
under CC BY, gives the heights of the small buildings OpenStreetMap leaves without one, the stations' buildings,
platforms and track beds, the Cavalcavia Bussa's surveyed road surfaces and the ground's heights (`licenses/DBT-Comune-di-Milano.txt`,
`licenses/DBT-Comune-di-Milano-heights.txt`, `licenses/DBT-Comune-di-Milano-ground.txt`, `licenses/station-sites.txt`). The textures are CC0 sets from Poly Haven and ambientCG
(`public/textures/CREDITS.md`). The models are from Sketchfab under CC BY 4.0, modified: Fiat 500 x Outlaw by Subin,
Torre Velasca by fox_emperor, Fiat Abarth 500 by Luquita, 2011 Fiat Punto by tonielpro520 and Toyota Prius 2012 by
Doz3; the tram is JoTrain's CAF Urbos 3, under the Sketchfab Free Standard licence, repainted. The type is Bodoni
Moda and Schibsted Grotesk, under the SIL Open Font License. It builds on the ideas of the
[Virtual World](https://github.com/gniziemazity/virtual-world) project.

Copyright © 2026 Vladyslav Olshevkyi. All rights reserved; see [LICENSE](LICENSE) for the terms and the third-party
licences.
