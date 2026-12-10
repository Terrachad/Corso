# Corso

A small neural network learns to drive the real streets of Milan.

Corso rebuilds about 4 × 4 km of central Milan, from the Darsena to Stazione Centrale, straight from OpenStreetMap,
and puts a car in it that is driven by a 19 · 24 · 2 network trained by neuro-evolution. It runs entirely in the
browser: the city, the traffic, the trams and the network's driving are all computed on the visitor's machine.

## Status

In active development. The redesigned city and interface run behind `?v=next`; the page without it is the earlier
look. Not deployed yet.

## Features

- **The real city.** 12,500 buildings with Milanese facades and terracotta roofs, 6,300 streets with their widths,
  one-way rules and turn bans, kerb-rounded junctions, tram tracks, the Navigli, and the Cavalcavia Eugenio Bussa
  as a raised bridge over Porta Garibaldi's tracks.
- **Street life.** Traffic lights, stop and give-way signs, zebra crossings and stop lines where they stand in the
  map; 11,000 trees, 2,800 lamp posts, bins, bollards and bus shelters placed by rules that keep them off the road
  and out of the houses.
- **Three ways to drive.**
  - *Autopilot:* the trained network drives wherever you send it.
  - *Evolve:* neuro-evolution live in the browser, 100 cars a generation on the same trip.
  - *Drive:* you take the wheel, and the network rides along and shows what it would do.
- **A living city.** Rule-based traffic, trams on their real lines and parked cars, all sharing the road with the
  network's car.
- **Day and night.** A warm afternoon look and a night lit by the street lamps and the windows.

## Stack

- TypeScript, Vite and three.js (WebGL 2), with `postprocessing` and N8AO for the image.
- Web Workers build the city's geometry off the main thread.
- `clipper-lib` and `earcut` handle the polygon work in the map pipeline and the worker.
- KTX2 / Basis Universal textures.
- Node and `tsx` for training, audits and the map pipeline.
- Blender scripts (`tools/blender/`) bake the models' levels of detail.

## Getting started

Requirements: Node.js 20 or newer.

```bash
npm install
npm run dev          # http://localhost:5190, add ?v=next for the redesign
npm run build        # type-check, then a static site in dist/
```

The 3D models (`public/models/`) and photographic textures (`public/textures/`) are third-party and are not in the
repository. The app expects them in place, and their sources and licences are credited in the app.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | The development server. |
| `npm run build` | Type-check and build the static site into `dist/`. |
| `npm run preview` | Serve the built site. |
| `npm run map` | Rebuild `public/data/milano.json` from the OpenStreetMap extracts in `data-raw/`. |
| `npm run train:full` | The long training run: resumable, checkpointed every generation. |
| `npm run train:new` | Train a new network from random weights, on trips that lengthen as it learns. |
| `npm run train:pause` / `train:resume` / `train:stop` | Control a running training run. |
| `npm run train:status` / `train:watch` | The state of the newest run, once or live. |
| `npm run drives:start` | Long test drives of the app's world, for comparing networks. |

## Testing and checks

The simulation has no DOM and no three.js, so every check runs headless in Node:

```bash
npx tsx tools/world/check-map.ts            # the whole map: every lane, house and placed object
npx tsx tools/world/check-pavement.ts       # kerbs and pavements, with pinned hashes
npx tsx tools/audit/overlaps-traffic.ts     # cars, trams and parked cars that overlap, by level
npx tsx tools/audit/determinism.ts brain.json 3   # the same network scores the same, run after run
npx tsx tools/check-routes.ts               # every lane line lies on the drivable surface
```

In the browser, `__milano.audit()` checks what was actually placed, and `tools/perf/live-bench.mjs` measures frame
times in a real, visible Chrome window.

## Project layout

```
src/
  city/      map loading, the geometry worker, placement rules, pavements, kerbs and decks
  render/    the stage, facades, roads, trees, props, cars, trams, night lights, culling and frame pacing
  sim/       streets and routing, the car and its sensors, the network, traffic, trams, signals, parking
  ui/        the interface, the network view and the model card
tools/
  build-map.mjs   the map pipeline
  world/          map and placement checks
  audit/          traffic, driving and validation audits
  perf/           frame-time harness and job lists
  blender/        model level-of-detail bakes
data-raw/    OpenStreetMap extracts, training champions and drive caches
public/      the built map, the shipped network, brand files and stats
design/      design direction, world, brand and performance records
research/    training plans, runs and results
```

## How the hard parts work

### The map pipeline (`tools/build-map.mjs`)

Reads the Overpass extracts and writes one JSON file the app and the simulation share.

- **Roadway.** Every drivable centre line is buffered to its width, measured from the gap between facades where
  OSM gives none. The lines are unioned and closed with a 3.5 m radius, so every junction gets a rounded kerb.
- **Houses.** Houses that stand on the ground cut the roadway with 40 cm to spare, so no lane, lamp or parked car
  ends up inside a wall.
- **Bridges and ramps.** They keep their height from what passes under them, and climb from the street at a
  bounded grade.
- **Buildings.** They follow the Simple 3D Buildings rules, with multipolygon courtyards.

### The simulation (`src/sim/`)

- **The car.** A kinematic bicycle model with a speed-dependent steering lock and a 50 km/h limit.
- **What the network sees.** Distance rays, its speed, two look-ahead angles to the route, its offset from the
  lane, the stop line ahead and the braking it needs, and the gap and closing speed to the car in front.
- **Crashes.** The drivable surface is rasterised at 0.5 m from the same polygons the renderer draws. A crash is
  any corner of the car's body leaving it, on the car's own level, so a bridge never collides with the street
  beneath it.
- **Traffic.** Stanley steering, a curvature speed profile and the Intelligent Driver Model. At junctions, cars
  agree on who goes first by projecting their paths. Every car, tram and parked car keeps its real outline clear,
  so nothing drives through anything.

### Training (`tools/train-par.ts`, `tools/train-full.mjs`)

- **The method.** Elitism, tournament selection, uniform crossover and Gaussian mutation, on random trips across
  the real street graph.
- **The training world.** The same as the app's: live lights, traffic, trams and parked cars.
- **Shipping.** A network replaces the shipped one only when it does better on 48 trips it never trained on,
  scored in the same batch. When inputs are added, a trained network is widened without loss and evolution goes on
  from it.

### Rendering at a steady frame rate (`src/render/`)

- **Shaders.** The programs the opening needs are compiled behind the loader, so the first frames on screen don't
  stall.
- **Culling.** Horizon occlusion and a frustum check, and nothing past the far plane while the camera is under
  the roofs.
- **Seen from above.** Each flat layer is drawn as one mesh, and house cells merge into 16 districts.
- **Levels of detail.** Cars and trees switch levels with distance, from baked level-of-detail sets with filled
  texture borders.
- **A governor.** It lowers detail and resolution only when a frame stays over budget, and gives them back.

## Deploying

`npm run build` produces a static site with relative paths, so it can be served from any host or sub-path, with no
runtime services. Serve `.glb`, `.ktx2` and `.wasm` with their content types, cache the models and textures for a
long time, and compress the map JSON.

## Credits and licence

- Map data © OpenStreetMap contributors, under the ODbL.
- 3D models and textures by their authors, as credited in the app.
- Built on the ideas of the [Virtual World](https://github.com/gniziemazity/virtual-world) project.

Copyright © 2026 Vladyslav Olshevkyi. All rights reserved. See [LICENSE](LICENSE) for the terms and the third-party
licences.
