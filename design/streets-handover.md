# fix-map: paused 2026-12-18 (handover)

Worktree `corso-fixmap`, branch `fix-map` from main 88e51ca. Paused softly on the owner's word; nothing is pushed.

**Done (committed):**
- The hand car on the Cavalcavia Bussa: its ground reads a deck's top by position, its walls are the houses at its
  own height plus the deck as built (`DeckSolids`: railings, guardrails, fascia, bank slopes, piers, abutments); the
  banks are one mitred slope with an even foot and a grass verge in the gap between ramp and footway. Proven headless
  (`review/fixmap/ramp-drive.ts`, not tracked) and on the rigs in Drive: from Via Maurizio Quadrio up, across at
  6.6 m and down to Via Guglielmo Pepe at 33 km/h; from Via Borsieri up the one-way ramp and onto the span (it stops
  there against the oncoming traffic). Before: stopped at either mouth.
- The street redraw keeps the old ground where it made islands (165 holes closed) or reservations (58 strips given
  back), never over a house or a tree; kerbs held 0.9 m off the mapped trees and the old map's row trees
  (`tools/lib/trees-before.json`); pedestrian streets widened no further than their trees; `graph.narrowed` lets the
  row trees keep a street's old width. The spawn on Bastioni di Porta Volta is one carriageway with its plane trees
  again (frames: `F:/corso-captures/fixmap/sheet-spawn.jpg`).
- No two buildings' walls in one plane (build-map pass after every building is final).
- No tree on a playing field (pitches, tracks, stadiums, inside a ring of grandstands): 2 mapped trees, 16 parks cut
  (28,231 m2), 2 fields drawn.

**Map files (local, never committed unless named):**
- OSM map of the final code: `G:/corso-streets/fixmap/fix3/milano.json` (+ `uses.json`, `roofs.bin`); see the last
  commit for whether it is in `public/data`.
- Earlier OSM builds: `fix1/`, `fix2/` (fix2 = before the fields rule and with the tree notches); main rebuilt:
  `base-osm.json` (byte-identical to main's map), its redraw dump `dump-base-osm.json`.
- Google map: NOT built from the final code. `G:/corso-streets/fixmap/google/milano.json` is from the code before the
  fields rule and the notch removal; `G:/corso-streets/fixmap-google.json` and its warm copy were not written.

**Next, in order:**
1. Build the Google map from the branch tip (`MAP_OUT=G:/corso-streets/fixmap/google2/milano.json`), copy it to
   `G:/corso-streets/fixmap-google.json`, run `node F:/corso-captures/unplaster.cjs G:/corso-streets/fixmap-google.json
   public/data/milano.json G:/corso-streets/fixmap-google-warm.json`.
2. Re-run check-map, check-streets, check-marks and the two 30-minute soaks on the committed map (they were run on
   fix2: see the report numbers) and the rig frames of the fixed build for the glass front and the Arena Civica.
3. "Patchy roads": not found on the map's side. The stone surfaces and the ground's surfaces match the old map; what
   differs by eye is the shade of the lost trees and the islands splitting a street into strips, both fixed here.
   If he still sees it, it needs his frame.
4. The flickering glass front: the slab round the office is gone since Porta Nuova's rule; the beige panes left in
   a still are the glass type's own panes (also on the s5 map, with no coplanar partner): render side, fix-zfight.

# streets: where it stands and what is next

Worktree `corso-streets`, branch `streets-clean` (the old `streets` branch must never be pushed: its commit 831ff9f
holds points traced from the air pictures; `streets-clean` was rebuilt without them and a search of its history for the line's points
finds nothing in it). Main e96dafe and `world-fixes` 4ec5d47 (Porta Nuova) are merged in.

The owner's order of 2026-12-18: "a lot of roads which end ... like random circle, check Google data we have and
build proper roads/buildings", "we care about looks of city overall ... mostly geometry", "make streets not empty".

## What the map build does now
All of it is in `tools/lib/streets.mjs` (its header lists the rules), called from `tools/build-map.mjs`. `STREETS=0`
builds the map as before.

- **Runs and kerbs.** A run is a street from junction to junction. Each side takes one kerb offset (the old asphalt's
  35th percentile), never under the lanes' band and never nearer than 1.5 m to the nearest facade of the whole run:
  the houses' steps are the pavement's, the kerb runs straight.
- **Corners.** Each corner between two neighbouring arms of a junction is rounded on its own, to the kerb radius
  (3.5 m). `CORNER_RADII=350,500,700,1000,1400` makes each corner take the smallest radius that holds the turning
  cars' room; measured on the whole city it is worse (more kerb wander, no fewer lanes off the asphalt), so one
  radius is the default. The turning cars' room beside the body is 1.0 m (`TURN_BODY`); 2.1 m draws every turn's own
  shape onto the kerbs (reversals 8 to 12.7 per km).
- **Ends.** Square, a car's half length past the last node; run on to a wall within 7 m; 8 m on at the map's edge.
- **The old city's lanes** are drawn as the other streets, at their widest (`LANE_OLD=1` keeps their old ground
  instead: no fewer lanes off the asphalt, 2 more kerb reversals per km).
- **Parked cars.** A side of a run gets its row of parked cars only where cars stood on the city file of 16 December
  (b80658d, before the kerbs were drawn in): `tools/lib/parked-before.json`, written by `tools/world/parked.ts`.
  `PARK_REF=''` falls back to the rule by OSM tags (which overshot by 6,000).
- **Kept spots.** `tools/lib/streets-keep.json`: nine circles of 35 m where the old ground is kept exactly, because
  the lanes the simulation fits to the redrawn ground left the asphalt or met a house there. Found by the map check
  against main's; `F:/corso-captures/streets-1218/census2/keep.js` adds new ones from two check files.
- **A tile at a time.** The city is put together in 500 m tiles: the redrawing takes under 2 minutes, not 9.
- **Passage mouths** keep their old ground (8 m round each end).

## Tools
- `tools/lib/streets-run.mjs <dump> <out|-> [x z half out.png ...]`: the redrawing alone on a build's dump
  (`STREETS_DUMP=<file>` on a map build). `CROP=x,z,half` one spot in a second; `PARTS=1` draws the corners and the
  cars' room; `STREETS_OFF=need,house,facade,clamp,corner,cap` leaves a layer out; `PATCH=<city file>
  PATCH_OUT=<file>` writes that city file with the redrawn asphalt, for the checks without a map build (the lanes'
  count on a patched file runs higher than on a real build: 21 against 14 on the same rules).
- `tools/world/parked.ts [street ...]`: the parked cars of a city file, by street.
- `tools/world/check-streets.ts`, `check-kerbs.ts`, `check-map.ts`, `check-marks.ts`: the census.
- `tools/soak.ts` takes `MAP_FILE`.

## The third pass (2026-12-18)
- **Parked rows by the run's whole side** (was `PARK_BY=run`, now the default; `PARK_BY=way` is the old rule). Built
  both ways: the same lanes and kerbs (8.3 reversals per km each), Via Melchiorre Gioia 14 cars against 38, and no row
  starting half way along the Duomo frame's kerb.
- **Where cars stood** is both older city files' cars (`tools/lib/parked-before.json`: b80658d and d584272), each car
  given to its nearest way only. Before, a carriageway counted the cars of the side road across its reservation.
- **No row where none stood.** The app parks wherever the kerb leaves a parked car's room. A side no car stood along,
  whose kerb would leave just that (within 1 m), is drawn 0.3 m under it; a side the old ground had no kerb on (the
  other carriageway beside it, as on Via Melchiorre Gioia and Bastioni di Porta Venezia, where the redrawing makes the
  reservation) always. On those sides the lanes' band and bodies end at the kerb. `STREETS_OFF=norow` leaves it out.
- **Bus stops.** Where a row's room passes a stop, the pavement comes out over it for 15 m (`STREETS_OFF=stops`).
  It costs 0.3 kerb reversals per km and 4 km of the "wandering over 1 m" count.
- **Holes under 6 m2** the redrawing leaves where the old ground was asphalt are closed.
- **`tools/world/check-parked.ts`**: every parked car against its kerb, the lanes, crossings, junctions, tracks, bus
  stops, driveways' mouths and the two older lists.
- **The houses from the air**: `data-raw/google/extra-drop.json` (local) names the doubtful ones; two are in it.

## Numbers, main's city file (d584272) to this branch's (OSM and survey only)
| | main | second pass | now |
|---|---|---|---|
| round-capped road ends | 293 | 11 | 13 (the two new ones lie outside the map's bounds, at its edge) |
| kerb reversals per km | 15.4 | 8.0 | 8.3 |
| kerb running straight | 0.781 | 0.787 | 0.787 |
| kerb wandering over 1 m, km | 28.7 | 28.0 | 33.0 (29.4 without the bus stops) |
| islands (under 6 m2, thin) | 332 (1, 1) | 459 (16, 2) | 488 (0, 0) |
| lanes off the asphalt | 13 | 12 | 12 |
| lanes through a building | 7 | 7 | 7 |
| parked cars | 12,040 | 15,141 | 14,604 |
| ... where none stood on either older file | 0 | 919 | 535 |
| ... along a reservation | 152 | 552 | 279 (171 of them stood there on main's files) |
| ... at a bus stop | 39 | 58 | 14 |
| ... on a crossing, in a junction, on a tram track, across a driveway | 0 | 0 | 0 |
| main's cars with none near now | 0 | 569 | 556 |
| soak, 30 min each, seeds 1 and 2 | 4 incidents in 15.5 km | 2 in 19.7 km | 2 in 15.3 km |

Via Borgonuovo 0 to 13, Corso Venezia 14 to 51, Via Emilio Morosini 0 to 29, Via Giovanni Boccaccio 7 to 45, Via
Melchiorre Gioia 18 to 14 (84 on the second pass), Bastioni di Porta Venezia 0 (43). Zebra fragments 10 to 13.

**The islands are not the tiles' seams.** Of the 159 islands main does not have, 6 lie within 6 m of a 500 m line (as
many as chance gives), and the check finds no seam hole. They are reservations: where the old ground was one slab
under two carriageways, the redrawing leaves the strip between them unpaved.

Census files: `F:/corso-captures/streets-1218/census3` (`s5o-*` this map, `s5w-*` built with `PARK_BY=way`,
`q-*` the quick checks), main's in `census2/main-*`. Frames: `F:/corso-captures/streets-1218/r3` (before = main's
city file on this branch's code): the Duomo and XXV Aprile views, Via Melchiorre Gioia and the four parking streets,
the ten road ends from a low camera and from above.

## Maps (G:/corso-streets)
- `s5-osm.json`: this branch's `public/data/milano.json`, `GOOGLE=0`.
- `s5-google.json`: the same with the measured heights, colours, trees and the houses from the air. LOCAL ONLY, for
  the try build: put it in place with `npm run roofs` and `USES_AS=uses.json npm run uses`, never commit it.
- `dump5-osm.json`, `dump5-google.json`: the redrawing's inputs.

## Open
1. **535 cars where none stood**, on streets wide enough for a row with a car or two on the older files (Via
   Sant'Andrea 26), and 106 along reservations of wide carriageways. `NO_ROW_SPARSE=5000` and `NO_ROW_PULL=200`
   were tried: each takes out as many real cars as new ones, or bends more kerb.
2. **14 cars at bus stops** still (a stop whose pole the rule gives to another way), 39 on main.
3. **Driveways**: OSM maps 117 mouths on these streets and no car stands across one; the build has no rule for them.
4. **Squares** and **the houses from the air** beyond the two dropped: not done.
5. The street kit stands scooters and bicycles on the new reservation of Via Melchiorre Gioia (render side).
6. The soak is two seeds of 30 minutes a map: a smoke test, not a gate.
