<p align="center">
  <img src="public/brand/card-og.png" alt="Corso, Milano. A small neural network learns to drive the real streets of Milan." width="100%">
</p>

<p align="center">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.6-1a1510?style=flat-square">
  <img alt="three.js" src="https://img.shields.io/badge/three.js-r170-1a1510?style=flat-square">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-6-1a1510?style=flat-square">
  <img alt="WebGL 2" src="https://img.shields.io/badge/WebGL-2-1a1510?style=flat-square">
  <img alt="OpenStreetMap" src="https://img.shields.io/badge/map-OpenStreetMap-1a1510?style=flat-square">
  <img alt="All rights reserved" src="https://img.shields.io/badge/licence-all%20rights%20reserved-ff5b14?style=flat-square">
</p>

**Corso** rebuilds four square kilometres of central Milan, from the Darsena to Stazione Centrale, straight from
OpenStreetMap, and hands the wheel to a small neural network. Nobody programmed it to drive: it was evolved, trip
after trip, on the real street graph, among traffic, trams and red lights. Everything runs in the browser, on the
visitor's own machine: the city, the traffic and the network's every decision.

<p align="center">
  <img src=".github/readme/city-from-1200m.jpg" alt="Central Milan from 1,200 m: terracotta roofs, the Parco Sempione, the Castello Sforzesco and the Arena" width="49%">
  <img src=".github/readme/via-della-spiga.jpg" alt="Via della Spiga at street level: ochre and plaster facades, green shutters, a gelateria and a florist" width="49%">
</p>
<p align="center"><sub>The city from 1,200 m, and Via della Spiga at street level. Frames from the app.</sub></p>

## Status

In active development. The redesigned city and interface run behind `?v=next`; the page without it shows the
earlier look. A public deployment is coming.

## What's in it

- **The real city.** 12,500 buildings with Milanese facades and terracotta roofs, 6,300 streets with their
  widths, one-way rules and turn bans, kerbs rounded at every junction, tram tracks, the Navigli, and the
  Cavalcavia Eugenio Bussa as a raised bridge over Porta Garibaldi's tracks.
- **The street, by rules.** Traffic lights, stop and give-way signs, zebra crossings and stop lines where they
  stand in the map. 11,000 trees, 2,800 lamp posts, bins, bollards and bus shelters placed by rules that keep
  them off the road and out of the houses.
- **A living city.** Rule-based traffic, trams on their real lines and parked cars, all sharing the road with
  the network's car and keeping their outlines clear of each other.
- **Three ways to drive.**
  - *Autopilot:* send the trained network anywhere in the map and watch it drive there.
  - *Evolve:* neuro-evolution live in the browser, 100 cars a generation on the same trip.
  - *Drive:* take the wheel yourself while the network rides along and shows what it would do.
- **Day and night.** A warm, low afternoon sun, and a night lit by street lamps, shop windows and headlights.

## The brand

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/lockup-place-film.svg">
    <img src="public/brand/lockup-place.svg" alt="Corso, Milano" height="56">
  </picture>
</p>

- **The mark** is a kerb line rounding two corners on the 3.5 m radius the map pipeline gives every junction.
  The orange dot at its upper end is the car, where Bodoni puts the ball of an *r*.
- **Type:** *Bodoni Moda* italic for names (the word, streets, places) and roman for figures. *Schibsted
  Grotesk* for everything the interface says.
- **Colour** is tuned to the picture's hot, low light. Orange means one thing only: the network at work, its
  car, its planned line and what it is computing.

| | Token | Value | Job |
|---|---|---|---|
| ![](https://img.shields.io/badge/%20-%20-efe8da?style=flat-square) | Paper | `#efe8da` | The loader and the sheets: warm plaster |
| ![](https://img.shields.io/badge/%20-%20-1a1510?style=flat-square) | Ink | `#1a1510` | Type and the kerb on paper |
| ![](https://img.shields.io/badge/%20-%20-fbf4e6?style=flat-square) | Film | `#fbf4e6` | Type and icons over the picture |
| ![](https://img.shields.io/badge/%20-%20-ff5b14?style=flat-square) | Signal | `#ff5b14` | The network at work |
| ![](https://img.shields.io/badge/%20-%20-a85a3c?style=flat-square) | Cotto | `#a85a3c` | Roof clay, for charts |
| ![](https://img.shields.io/badge/%20-%20-d8b26a?style=flat-square) | Ocra | `#d8b26a` | Giallo Milano, for charts |

The full guidelines, written as checks, are in [`design/BRAND.md`](design/BRAND.md).

## Stack

- **App:** TypeScript, Vite and three.js on WebGL 2, with `postprocessing` and N8AO for the image.
- **Geometry:** the city's geometry is built in Web Workers, off the main thread, with `clipper-lib` and
  `earcut` for the polygon work.
- **Textures:** KTX2 / Basis Universal.
- **Offline work:** training, audits and the map pipeline run in Node with `tsx`.
- **Models:** Blender scripts in `tools/blender/` bake the models' levels of detail.

## Getting started

Requirements: Node.js 20 or newer.

```bash
npm install
npm run dev          # http://localhost:5190, add ?v=next for the redesign
npm run build        # type-check, then a static site in dist/
```

The 3D models (`public/models/`) and photographic textures (`public/textures/`) come from third parties and are
not in the repository. The app expects them in place; their sources and licences are credited in the app.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | The development server |
| `npm run build` | Type-check and build the static site into `dist/` |
| `npm run preview` | Serve the built site |
| `npm run map` | Rebuild `public/data/milano.json` from the OpenStreetMap extracts in `data-raw/` |
| `npm run train:full` | The long training run, resumable and checkpointed every generation |
| `npm run train:new` | Train a new network from random weights, on trips that lengthen as it learns |
| `npm run train:pause` / `train:resume` / `train:stop` | Control a running training run |
| `npm run train:status` / `train:watch` | The state of the newest run, once or live |
| `npm run drives:start` | Long test drives of the app's world, for comparing networks |

## Testing and checks

The simulation has no DOM and no three.js, so every check runs headless in Node:

```bash
npx tsx tools/world/check-map.ts            # the whole map: every lane, house and placed object
npx tsx tools/world/check-pavement.ts       # kerbs and pavements, against pinned hashes
npx tsx tools/audit/overlaps-traffic.ts     # cars, trams and parked cars that overlap, level by level
npx tsx tools/audit/determinism.ts brain.json 3   # the same network scores the same, run after run
npx tsx tools/check-routes.ts               # every lane line lies on the drivable surface
```

In the browser, `__milano.audit()` checks what was actually placed, and `tools/perf/live-bench.mjs` times frames
in a real, visible Chrome window.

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

### From OpenStreetMap to a street you can drive (`tools/build-map.mjs`)

- **Roadway.** Every drivable centre line is buffered to its width, measured from the gap between facades where
  OSM gives none. The lines are unioned and closed with a 3.5 m radius, so every junction gets a rounded kerb.
- **Houses.** Houses that stand on the ground cut the roadway with 40 cm to spare, so no lane, lamp or parked car
  ends up inside a wall.
- **Bridges and ramps.** They keep their height from what passes under them, and climb from the street at a
  bounded grade.
- **Buildings.** They follow the Simple 3D Buildings rules, with multipolygon courtyards.

### A car that has to earn its licence (`src/sim/`)

- **The car.** A kinematic bicycle model with a speed-dependent steering lock and a 50 km/h limit.
- **What it sees.** The network's 19 inputs: seven distance rays, its speed, two look-ahead angles to the route,
  its offset from the lane, the stop line ahead and the braking it needs, and the gap and closing speed to the
  car in front. Two outputs: steer and throttle.
- **Crashes.** The drivable surface is rasterised at 0.5 m from the same polygons the renderer draws. Any corner
  of the car's body leaving it, on the car's own level, counts as a crash, so a bridge never collides with the
  street beneath it.
- **Traffic.** Stanley steering, a curvature speed profile and the Intelligent Driver Model. At junctions, cars
  agree on who goes first by projecting their paths.

### Evolution, not instruction (`tools/train-par.ts`, `tools/train-full.mjs`)

- **The method.** Elitism, tournament selection, uniform crossover and Gaussian mutation, on random trips
  across the real street graph.
- **The training world.** The same as the app's: live lights, traffic, trams and parked cars.
- **Shipping.** A network replaces the shipped one only when it does better on 48 trips it never trained on,
  scored in the same batch. When inputs are added, a trained network is widened without loss and evolution
  goes on from it.

### A whole city at frame rate (`src/render/`)

- **Shaders.** The programs the opening needs are compiled behind the loader, so the first frames on screen
  don't stall.
- **Culling.** Horizon occlusion and a frustum check; nothing past the far plane while the camera is under the
  roofs.
- **Seen from above.** Each flat layer draws as one mesh and the house cells merge into 16 districts. The
  city view went from 1,225 draw calls to 138.
- **Levels of detail.** Cars and trees switch levels with distance, from baked level-of-detail sets with
  filled texture borders.
- **A governor.** It lowers detail and resolution only when frames stay over budget, and gives them back.

## Deploying

`npm run build` produces a static site with relative paths, so it can be served from any host or sub-path,
with no runtime services. Serve `.glb`, `.ktx2` and `.wasm` with their content types, cache the models and
textures for a long time, and compress the map JSON.

## Credits and licence

- Map data © OpenStreetMap contributors, under the ODbL.
- 3D models and textures by their authors, as credited in the app.
- Built on the ideas of the [Virtual World](https://github.com/gniziemazity/virtual-world) project.

Copyright © 2026 Vladyslav Olshevkyi. All rights reserved. See [LICENSE](LICENSE) for the terms and the
third-party licences.
