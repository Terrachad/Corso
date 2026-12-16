# Corso: direction

Status: stage 2, a vertical slice (the latest sections are 9.4k, performance, and 9.4l, the look). Two places (camera H, Viale Monte Nero; camera S, the Via Cusani junction)
are built toward the new bar behind `?v=next`. The app that opens without the flag is unchanged. Sections 1 to 8
are stage 1 as written; where stage 2 overturns them it says so there, and section 9 holds the stage-2 bar, what
was built, what still falls short and the plan to roll the slice out.

All saved frames are the WebGL canvas at 1891 × 884 (the owner's window), captured right after a render through
the dev-only endpoint in `vite.config.ts`. They do not include the HTML overlay. Traffic is seeded from the
clock, so cars other than the hero differ between page loads.

## 1. Diagnosis: why it reads as a toy

Line numbers are those of the files as they stand after stage 1. Diagnostic camera: `?cam=-936,96,140,0.7,-19` with the camera following the car, which is the view the app
opens on (`?still` gives it without the opening descent; Piazza Castello side, a junction, a park, buildings,
the car, and the cutaway that the follow view always has). Pairs: `review/diag-<n>-<cause>-on.jpg` is the app as it is, `-off.jpg`
the same frame with that one cause neutralised.

Ranked by how much each contributes. The figure after each pair is the mean change per pixel channel (0–255)
between its two frames, measured on the saved frames; it is a check that the switch did something and a rough
size, not the ranking itself.

1. **The camera makes every frame a map.** `src/main.ts:42` `CHASE = { d: 140, p: 0.7 }`: 140 m from the car,
   40° off vertical, 38° lens (`src/render/stage.ts:18`). The car is about 25 px long, there is no horizon and
   no sky, and roofs fill half the frame. A scene seen from there is read as a model on a table whatever its
   materials are. Pair `diag-1-camera` (66; the off frame is a pinned camera, so it has no cutaway): off = 17 m behind the car, 5.7 m up. Note what the off frame also
   proves: the low camera alone is not enough, because of cause 2.
2. **The ground is coloured paper.** `src/render/city.ts:228` `groundMaterial`: a `MeshLambertMaterial`, so no
   surface in the street can shine; the sett, slab and cobble patterns fade out long before 140 m (their
   `fwidth` guards), which leaves flat fills; asphalt is one colour (`build.worker.ts:83`, `0x525357`) that
   turns navy in shade; kerbs are a flat 0.7 m strip (`build.worker.ts:606`); paint is new and vector-sharp
   (`G.mark`, `G.zebra`). There is no isolated pair for this cause: its evidence is `review/hero-before.jpg` /
   `hero-after.jpg` (the same low camera), where the light and the grade change together with the ground.
3. **Colour and tone are at full strength everywhere.** Khronos Neutral tone mapping (`stage.ts:134`) keeps
   saturation by design; the grade is the identity (`looks.ts:35`); the roof palette (`build.worker.ts:65`,
   ten oranges) only varies ±11% (`city.ts:106`, roof `weather`), so a district is one orange; lawns are
   `0x7f9b57`. Pairs `diag-2-saturation` (10; grade saturation 1 → 0.72) and `diag-3-tonemap` (23; Neutral → AgX).
4. **The light is flat and there is no air.** `looks.ts:31-33`: sun 3.9 at 32°, sky fill 1.95, so shade is half
   as bright as sun and shadows are short and soft. Fog starts at `distance × 2.2 + 400` m
   (`stage.ts:270`), which is beyond anything in a close frame; the sky is a two-colour gradient with no sun
   (`stage.ts:96-112`). Pair `diag-4-light` (68; off = the existing `golden` look; it also shows the opposite
   failure: orange light on orange roofs).
5. **Trees are clumps on sticks.** `src/render/props.ts:190` `Forest` (and `public/models/trees.glb`): a dozen
   smooth blobs per crown, Lambert, vertex greens `0x5d7d36`–`0x7a8f3c`. Pair `diag-6-trees` (7; off = removed,
   to show how much of the toy read they carry in a park frame; it is not a fix).
6. **Game-like overlays sit on the world.** The route is a ribbon at least 1.6 m wide with white chevrons
   (`overlays.ts:5-58`, width at `main.ts:755`); the sensor fan; and in a live follow the cutaway
   (`city.ts:55-68`, switched at `main.ts:752`) bites a 10 m disc out of any roof between camera and car.
   The first frame of the app has that bite, because the start street passes under a building.
   Pairs `diag-5-overlays` (0.6: small in pixels at 140 m; `hero-before.jpg` shows the ribbon at car height) and
   `diag-9-cutaway` (8.5; off = the same camera pinned, which draws no cutaway: the car is then under the roof).
7. **The post chain is not a cause.** Vignette 0.3 and grain 3.5% (`stage.ts:135-137`) barely register
   (`diag-7-vignette-grain`, 1.2); ambient occlusion (`stage.ts:126`) helps and should stay
   (`diag-8-ambient-occlusion`, 1.4). Tilt-shift is already dead: built at `stage.ts:132`, never added to a pass
   (`:139`), its strength pinned to nothing at `:235`. No pair: there is nothing to switch off.
8. **The overlay washes the frame to paper.** `src/styles.css:74-77`: scrims fade the top 200 px, the bottom
   320 px and the right 460 px toward `#efeae2`, so the city sits on a page. These are HTML, so the canvas
   frames do not show them; see them in the running app.
9. **The hero car is a novelty.** `public/models/hero.glb` is the Fiat 500 "Outlaw": green, a roof rack, a
   spare wheel on top. At 140 m it is a dot; at the new camera it is the subject, and it reads as a toy car.
   This needs an owner decision (section 7).

### Frames of the new look (`?v=next`)

- `review/hero-before.jpg` / `review/hero-after.jpg`: camera H. The "before" is the app without the flag, with
  only the lens (42°) and the gaze height set to the new values so both frames have the same framing.
- `review/after-first-frame.jpg`: `?v=next&still`, the follow view the opening descent arrives at.
- `review/after-diag-camera.jpg`: camera D. `review/after-city.jpg`: camera C. `review/after-night.jpg`:
  camera N. `review/after-setts-junction.jpg`: camera S.

How they were taken: the pane the app ran in was in the background, where frames arrive at about ten a second
and the app's own quality control steps down to its lowest tier. For every saved frame the quality was pinned
to the full desktop tier (level 4, 1× pixel ratio), which is what a 60 fps desktop shows. Whether the new look
holds 60 fps is not verified; the owner asked for no measuring until the look is approved.

What the hero does not show yet, and what is wrong in these frames:
- The hero is mid-block, chosen for the sun running down the street; `after-setts-junction.jpg` is the
  junction frame (setts, tram rails, a tram, signals).
- In `hero-after.jpg` the edge of the building's shadow on the asphalt is wavy (roof and chimney outlines
  stretched by the low sun through a soft shadow filter) and the car's shadow breaks into streaks. Both need
  the cascaded shadows of section 7.
- Sunlit asphalt glares to a pale sand tone against the light; it needs the photo detail and a tuned sheen.
- No kerb height, no street direction in the surfaces (slab joints follow the world axes, not the street).
- Night is not designed: lit windows are flat white panels, the cloud bank at the map edge stays bright.
- Trees are still the low-polygon clumps; at car height they are the most toy-like thing left after the car.
- In a live follow at the new camera the cutaway stipples the corner of a building that stands between camera
  and car (`after-first-frame.jpg`, right edge). The camera needs to avoid walls instead (step 8).
- Some buildings are windowless single-colour boxes (`after-setts-junction.jpg`, right edge).
- The HTML overlay is unchanged apart from the wordmark; its dark ink and paper scrims are made for the old
  bright frame.

## 2. Name

Held in one place: `src/brand.ts` (the wordmark, the loader word and the page title read it).

- **Corso** (recommended). A *corso* is a main street of an Italian city (Corso Buenos Aires, Corso Venezia,
  Corso Sempione), and the word also means a course: the line a car holds, and a course of lessons. "In corso"
  is Italian for "in progress", which is what a learning driver is. One word, five letters, and Bodoni Moda
  italic sets it beautifully. It sits beside *Tension* without echoing it.
- **Pavé**. What the Milanese call their stone streets. It names the thing the piece is most careful about, but
  it says nothing about a driver, and the accent is awkward in a URL.
- **Guida**. Italian for both "driving" and "a guide". Accurate, but soft, and it reads as a travel product.

One-line pitch: *A small neural network learns to drive the real streets of Milan.*
Address by the sibling's pattern: `corso.vo.digital`.

## 3. Design language

**Concept.** A driving lesson, filmed. The piece is shot like a car film on location in Milan, and what you
watch is a 27 · 24 · 2 network holding its line through real junctions. Not a map with a dot on it.

**The one thing people remember.** Low sun running down a stone street, tram rails catching it, and a small
car that nobody is driving.

**Voice.** Plain, exact, first-hand; short sentences; numbers from the Model card rather than adjectives.
Italian for places and times of day (*Tardo pomeriggio*, *Ora blu*), English for everything else. The driver is
"the network", never a character. Incidents are stated, not softened ("Ran a red light").

**Type.** Bodoni Moda and Schibsted Grotesk only.
- Bodoni Moda italic 400: the wordmark, street and place names, captions. Display sizes only (≥ 24 px), tight
  tracking (−0.02 em).
- Bodoni Moda roman 400: figures (speed, generation, Model card numbers), 84–148 px, tracking −0.04 em.
- Schibsted Grotesk 400/500: everything read at text size. Labels are 10–12 px caps, tracked 0.06–0.14 em,
  tabular figures. No monospace.

**Colour tokens.**
- `--ink` `#17140f`, `--paper` `#efeae2` (dialogs and the loader only; the paper no longer veils the city).
- `--signal` `#ff5b14`: the planned line, the active state, one dot. Nothing else is orange in the interface.
- `--stone` `#b9b2a6` (granite), `--porfido` `#8f6f66` (porphyry), `--ocra` `#d8b26a` (giallo Milano),
  `--cotto` `#a85a3c` (roof clay): sampled from the city palette, for charts and the Model card.
- Over the picture, type is `--on-film` `#f4efe6` with a soft dark shadow, set on a short gradient that only
  sits under the text block, not across the frame.

**Mark.** A *C* drawn as a kerb line: one stroke that runs straight, rounds a corner on a 3.5 m junction
radius (the radius the map pipeline uses) and stops, with a signal-orange dot where the car would be. The same
stroke is the loader bar and the progress hairline.

**Motion.** Camera moves are car-film moves: damped, never snapped, one move at a time. Interface elements
arrive in reading order, 80 ms apart, 16 px of travel, then stay still. Nothing loops except the planned line's
slow pulse. `prefers-reduced-motion` gets cuts instead of moves.

**The first ten seconds.**
- 0–2 s, loader: paper, the word *Corso* in Bodoni italic rising from the baseline, the kerb-line stroke
  drawing itself as the map builds, the coordinates.
- 2–3 s: the paper lifts off the frame. First image: the street at car height, low sun ahead, the car at rest.
- 3–7 s: the car pulls away; the camera lets it go three car lengths, then follows. The street name sets in
  Bodoni italic, lower left, with the speed.
- 7–10 s: for two seconds the perception layer (below) draws over the street (the planned line, the next
  stop line, the seven rays) with one caption, "Seven rays, two outputs. Nobody is steering." Then it fades
  and the interface arrives.

**Overlay layout.** The picture runs edge to edge; no full-width scrims.
- Top left: wordmark. Top centre: the three modes. Top right: Model card, About.
- Lower left: speed, street, destination and progress hairline.
- Right edge: "Where to", collapsed to its heading until hovered or focused.
- Lower right: the network card, half its current size, expanding on click.
- View toggles become one row of icons with labels on hover: City, Follow, Night, Perception, Place.
- Phone: wordmark and modes on top, speed and street at the bottom, places as a horizontal strip.

**The perception layer (the owner's SimForge reference).** Yes, as a view and as a moment in the intro; no as
the default picture.
- Why yes: the app already holds what such a layer shows (the planned lane line, stop lines and junction
  mouths, signal phases, traffic paths, the rays and the radar lead), and drawing it precisely is what makes
  the piece read as a driving tool rather than a toy. It is also the honest explanation of the network.
- Why not the default: the owner's first rule is the street itself, in real Milan colours. A data layer over
  every frame hides the surfaces and turns the city back into a diagram.
- Form: hairlines 6–10 cm wide on the ground, signal orange for the hero's own plan and off-white for
  everything else; stop lines that fill as their signal turns; junction mouths as short ticks; other cars'
  paths as dotted lines with a dot at each conflict point; rays as single strokes with a ring at the hit.
  No fills, no glow. Toggle: "Perception" (replaces "Sensors").
- In the hero: only the first element is built, the planned line as a thin drawn stroke
  (`overlays.ts`, `RouteLine.fine`). The rest is stage 2, step 6.

## 4. World direction

**Light and time.** Default look `sera` (*Tardo pomeriggio*, `looks.ts`): sun at 17° from the south-west, warm
but not orange (`#ffd6a4`), neutral sky fill. At that height the sun runs down the south-west streets and
leaves the cross streets in open shade, so a drive alternates between the two. Other looks stay (`afternoon`
for the city view if the low sun leaves it too dark, `fog`, `blue`); `golden` is retired (orange on orange).
The owner's "any sun position" becomes a time-of-day control in stage 2 (step 9).
(Stage 2 moved this look's sun to 25° at azimuth 188°, a low winter sun, after a sweep at H: see 9.2. The
look's key is still `sera`; its label is now *Sole d’inverno*.)

**Sky and air.** A sun glow and horizon haze in the sky shader, thin cirrus, and haze that starts 30 m past the
camera distance so the far end of a street lightens (`hazeNear`/`hazeFar` on a look). The cloud bank at the map
edge stays.

**Post chain.** AgX instead of Neutral (it lets ochre and terracotta roll off instead of clipping to candy),
a small grade (contrast 1.14), bloom only on the sun's disc and glints, ambient occlusion kept, SMAA kept.
No tilt-shift, lighter vignette, grain kept at 3.5%.

**Streets (the main effort).**
- Stage 1 (built, `src/render/streetMaterial.ts`): the ground becomes a lit material with a roughness per
  surface. Granite strips and rail heads are the smoothest and catch the sun; setts are in between; asphalt
  is dry with polished patches, repairs and aggregate; paint is worn through to the road; kerbs are
  pale granite; lawns are dry olive.
- Stage 2: surfaces need a direction. Slabs, setts and wear are all laid along the street, and the shader only
  knows world x/z. The worker writes one more vertex attribute (the street's tangent) for visual use only.
  With it: *masselli* (the big diagonal granite blocks of Milan's centre) laid at 45° to the street, the
  *trottatoie* as true long slabs, slab pavements square to the kerb, tyre polish and oil along the lanes,
  drain covers and patches aligned to the road.
- Kerbs and pavements get height (12–15 cm), built as visual geometry beside the flat drive surface.
- Tram rails get their groove and a granite band each side; overhead wires and their poles (a Milan
  signature) as instanced lines.
- Road paint: worn stop lines and zebras (yellow-edged where Milan has them), blue parking bays, the yellow
  ATM stop boxes, arrows.
- With the approved CC0 photo textures: asphalt, granite, porphyry and plaster detail come from tiled 1K–2K
  sets blended with the procedural masks (never a visible repeat: two scales, rotated, broken by the masks).

**Buildings and roofs.** Stage 1 said "kept cheap, no new geometry classes". The owner overturned that on
2026-12-07 ("the world looks extremely flat"): buildings need real relief. Stage 2 builds it by rule; see 9.2.

**Trees.** Replace the clumps with card-cluster crowns (planes, limes, the park species) with alpha-tested
leaves, two-sided translucency and wind in the vertex shader; the far level stays one sculpted crown.

**Cars.** Keep to few models, all modern. They need the sky reflection (built), contact shadows, real lamps at
night, and a paint that is not flat. The hero car is an owner decision (section 7).

**Night.** A real night, not a blend: lamp pools that light the stone (clustered or baked into a light
texture per tile), lit windows with depth, wet-look reflections on rails and granite, headlights that reach
facades, signal lights that glow.

**Camera.** Follow at 19 m, 6 m up, gaze lifted to the street ahead, 42° lens (built). Stage 2: a small
library of film positions the director cuts between on its own: kerb-level pass-by, front three-quarter,
junction overhead, long lens down a street; the city view stays one key away.

## 5. Budgets

Target: 60 fps at 1891 × 884 on an RTX 2070-class GPU (16.7 ms), so about 10 ms of GPU time with headroom.
The figures below are estimates. The owner has asked for no measurement sittings until the look is approved;
the only real numbers are the app's own GPU timer read in passing while frames were taken (about 8.7 ms for
the current look at the diagnostic camera, 6–7 ms for an earlier state of `?v=next` at a hero camera): two
different views and builds, so they say nothing about the difference.

| Item | Estimated cost per frame | Note |
|---|---|---|
| Lit street material (built) | +0.6–1.0 ms | several painted layers overdraw; stage 2 can cap it with a depth pre-pass on the asphalt |
| Sky reflection map (built) | ~0 (built once per look) | 256 px cube |
| 4096 shadow map (built, desktop only) | +0.3–0.6 ms | same draw calls, more fill |
| AgX, grade, bloom (built) | +0.2 ms | bloom was already in the chain |
| Street tangent attribute, masselli, wear | +0.2 ms, +4 bytes per ground vertex | |
| Raised kerbs and pavements | +0.1 ms, about +150 k triangles | |
| Photo detail textures (6–8 sets at 1K) | +0.4 ms, about 40 MB of GPU memory | 2K on desktop only |
| Card-cluster trees | +0.8–1.2 ms near, 0 far | alpha test, no blending |
| Night lamps on the stone | +0.6–1.0 ms | |
| Perception layer | +0.1 ms | lines only |
| Wires, poles, paint, bays | +0.2 ms | instanced |

Lite and phone tiers: `?v=next` on a weak GPU keeps the old Lambert ground, the 1–2 K shadow map and no
reflection map; it gets the camera, the look's sun, sky and haze, and the drawn route line. The lite tier has no post chain,
so it has no filmic curve and no grade.

## 6. Stage-2 build plan (as planned in stage 1; superseded by 9.5)

Acceptance cameras (all with `?v=next`):
- A (hero since pass 6): no `at`, `&still` (Bastioni di Porta Volta, heading south: where the app opens)
- H (the first hero, kept as a check): `&at=1208,1372,-0.35,0.94&cam=1209.3,1372.5,12,1.36,123.1` (Viale Monte Nero, looking south-west)
- D (diagnostic): `&cam=-936,96,140,0.7,-19`
- C (city): `&cam=0,0,2700,0.6,-90`
- N (night): camera H with Night on
- S (setts): `&at=-410,134,1,-0.27&cam=-409,139,14,1.36,-4` (Via Cusani)
- F (first frame): no `cam`, `&still`

| # | Step | Files | Accept on | Risk |
|---|---|---|---|---|
| 1 | Make `?v=next` the default; keep `?v=classic` for one release | `flags.ts`, `main.ts` | F, D | low |
| 2 | Street tangent attribute; masselli, true trottatoie, kerb-square slabs, lane wear | `build.worker.ts` (visual attribute only), `streetMaterial.ts` | H, S | medium: must not move any drivable vertex; compare the ground position buffer before and after |
| 3 | CC0 photo detail for asphalt, granite, porphyry, plaster, roof tile | `streetMaterial.ts`, `city.ts`, `facadeAtlas.ts`, `public/textures/` | H at 1:1 zoom, D | medium: repeats; phones get 1K |
| 4 | Raised kerbs and pavements, rail grooves, paint set, parking bays | `build.worker.ts`, `streetMaterial.ts` | H, a zebra junction | medium: z-fighting against the flat ground; draw order |
| 5 | Trees | `props.ts`, `tools`-free: built in code or from an approved model | D, H | medium: alpha cost on phones |
| 6 | Perception layer and the intro moment | `overlays.ts`, `main.ts`, `hud.ts` | H with the layer on | low |
| 7 | Overlay redesign, the mark, loader, About and Model card restyle | `hud.ts`, `styles.css`, `modelCard.ts`, `index.html` | F in the running app at 1891 × 884 and at 390 × 844 | low |
| 8 | Camera library and the director | `cameraRig.ts`, `main.ts` | a 60 s recording of Autopilot | medium: the cutaway at low angles |
| 9 | Night, and the time-of-day control | `nightLights.ts`, `stage.ts`, `looks.ts` | N, C at night | high: cost |
| 10 | Cars: paint, contact shadows, lamps; the hero car decision | `vehicles.ts`, `modelFleet.ts` | H | low |
| 11 | Wires and poles, shop awnings and signs | `streetFurniture.ts`, `facadeAtlas.ts` | H, D | low |
| 12 | README in the house form, share image, site config, deploy | `README.md`, `index.html`, `vite.config.ts`, `site.config.json` | the share image | low |
| 13 | One performance sitting on the desktop and the phones | — | 60 fps at H, D, C | — |

## 7. From this look to a clean, photoreal-grade city

The owner's bar: as close to photoreal as possible but clean by construction (nothing baked in, any sun, a
real night, the same quality on every street). That is this city taken to the level of a good flight-sim or
racing-game city. The path, in the order that buys the most per millisecond:

1. **Materials** (steps 2–3). The largest gain. Physically based surfaces with photo detail: asphalt,
   granite, porphyry, plaster, tile. About +1 ms and 40 MB.
2. **Street relief and furniture** (steps 4, 11). Kerb height, grooves, wires, paint. Small cost; it removes
   the "printed on a plane" read at car height.
3. **Light** (step 9 and after). Cascaded shadows (two cascades instead of one moving map) so far streets keep
   their shadows: +0.8 ms. Sky-driven ambient that changes with the sun. Screen-space reflections on wet stone
   are optional and cost 1–1.5 ms; a cheaper planar trick for rails and granite strips is enough.
4. **Facades** (step 3, 11). Kept as a painted atlas with photo detail and a second parallax layer for window
   depth (interior mapping): +0.3 ms. No per-building modelling.
5. **Trees and cars** (steps 5, 10).
6. **Post**: AgX, restrained bloom, optional temporal anti-aliasing in place of SMAA for stable fine detail:
   about the same cost.

What this route reaches: consistent, relightable streets and blocks that hold up from a car-height camera in
motion, at any hour, with correct roads everywhere, because every street is built by the same rules.

What it cannot reach, compared with photogrammetry: the particular. The real shop on a real corner, graffiti,
one building's true ornament, the exact tree. Facades will be right in type, colour, height and rhythm, not in
identity. Landmarks need models of their own (not scans). At a distance of a few metres from a wall it will
look like a good game, not a photograph.

## 8. Proposals that need the owner

- **The hero car.** *Declined by the owner on 2026-12-07: the Outlaw stays. Not to be proposed again.* The Outlaw (green, roof rack, spare wheel) is the one object that still reads as a toy in
  the hero frame. Proposal: a plain current Fiat 500 in a single deep colour. The traffic already uses a
  modern Fiat 500 model (`public/models/cars/fiat_500.glb`), so this needs no download.
- **Photo textures**: listed in `models/SHOPPING.md`.
- **Map data** (frozen): lane counts, parking bays and the tram overhead network would come from a new map
  build. Not needed for stage 2; listed only so it is on record.

## 9. Stage 2: the bar, the slice, what is left

### 9.1 The bar

An Awwwards Site of the Day, not a careful game city (owner, 2026-12-07). Every frame is judged against that,
not against stage 1. The hero car stays the Outlaw. Everything is built by rules that hold for every street and
building; nothing in the slice is placed by hand.

### 9.2 What the slice builds (all behind `?v=next`, desktop tier)

- **Facade relief, cut in.** A wall is still one quad. `src/render/facadeMaterial.ts` cuts every opening into it
  with true parallax: reveals 14 to 45 cm deep, a stone sill, then glass with frame and bars, closed louvred
  shutters, a roller blind, a shopfront with a stall riser and a door, a panelled street door, or a grilled
  ground-floor window. Behind the glass is a room (walls, floor, ceiling, curtains; a shop has shelves, a counter
  and lamps). The sun enters an opening only where its ray clears the opening's edge, so reveal shadows are exact
  at any distance and for any sun. Courses, sills, hoods, balcony slabs and the cornice shade the wall beneath
  them analytically. Rusticated ground floors, plinth, splash and rain streaks; plaster grain and relief from the
  photographed set, colour from the Milan palette.
- **Facade relief, standing out.** `src/city/buildingsNext.ts` builds what projects: sills, hoods, balcony slabs
  with brackets and iron railings (or rendered parapets on post-war blocks), awnings, shop fascias with names set
  in Bodoni Moda and Schibsted Grotesk, street-door pilasters and lintels, string courses, a bed mould and
  modillions under the cornice, copper gutters and downpipes. It is built in the geometry worker one 120 m cell
  at a time and streamed around the camera (`DetailStream`, `src/render/cityNext.ts`): about 1.1 to 1.4 million
  triangles held near H, none in the city view.
- **One source of truth for bays.** `src/city/facadeRules.ts`: a building's storeys, ground-floor height and bay
  width, and a 64 × 64 table of bytes that says what each bay of each storey holds. The worker reads the table;
  the shader reads the same bytes as a texture.
- **Blind party walls.** A wall with a neighbour at least 70% as tall standing against it gets no openings and
  no relief.
- **Roofs.** Eaves 50 cm out, the photographed coppi along the eave with relief, each roof its own clay.
- **Streets.** Raised pavements and granite kerbs 15 cm high as new geometry (`src/city/pavement.ts`: pavement
  band minus roadway minus tram corridors; a kerb prism on every roadway edge, jointed stone by stone; a dark
  gutter band). Photographed asphalt and porphyry setts with relief and roughness, two placements cross-faded so
  no repeat can be followed (`src/render/streetMaterial.ts`). A depth-only plane gives the flat ground the depth
  it never wrote, so ambient occlusion finds the wall-to-street corner.
- **Light and air.** One low sun (25° up, azimuth 188°), chosen by a sweep at H: it rakes the near facade, lies
  along the roadway and the rails, and throws the far side's shadow on the far pavement. A fine shadow map fitted
  to the 300 m of street ahead of the camera with a centimetre-scale bias. A sky with a sun disc, glow, lit
  cumulus and cirrus; aerial perspective from depth that glows toward the sun (`src/render/sky.ts`); reflections
  from a generic street probe (sky, a ragged ring of house fronts, the dark roadway); bloom only on what is far
  brighter than a sunlit wall; a firmer grade.
- **Furniture.** The tram overhead by rule (`src/render/tramWires.ts`): a contact wire over every track, 3,355
  poles on pavements, span wires. Zero poles on a roadway surface (counted after placement).
- **Trees.** Crowns of leaf cards with alpha-cut leaves, lit as one soft mass, three levels of detail
  (`src/render/cardTrees.ts`), in place of the clumps.
- **The Outlaw.** A clear coat on the paint, chrome that mirrors the street probe, a soft contact shadow.

### 9.3 Proofs

- The ground the car drives on is untouched. FNV-1a hashes of the ground buffers, taken before any stage-2 edit
  and after the last one, with and without the flag: position `d74760a1` (3,490,725 floats), index `eaa162e0`,
  surface ids `a3712e06`, colour `2bc6fcb5`; the asphalt outline `9b68628c`. All equal.
- `src/sim/` is byte-identical to the pre-stage-2 backup. Nothing under `tools/`, `public/data/`,
  `public/brains/`, `data-raw/` or `research/` was edited. `src/city/streetRules.ts` (imported by the simulation)
  was not edited.
- Without the flag: no pavement, no relief stream, the classic materials, look and fog
  (`review/s2-classic-check.jpg`).

### 9.4 What still falls short of the bar

Frames: `review/s2-H.jpg`, `s2-S.jpg`, `s2-D.jpg`, `s2-C.jpg` (and `-before`), `s2-motion-h-0…4.jpg`.

- **Not yet a Site of the Day.** The slice no longer reads as a toy or as flat, and H in motion reads as a
  street. It does not yet read as a place: the list below is why.
- The streets are still nearly empty. No parked cars within 70 m of H or S (the simulation's layout), no bins,
  signs, bollards, bicycles, cafe tables, kiosks or people. Lamps exist but are thin and sparse.
- Facade variety is two palazzo types and one post-war type with one window proportion each. No arches, no
  quoins, no pediments, no loggias, no attic storeys, no corner treatment; every shop has the same layout.
  Painted shutters beside open windows are flat (they only throw a painted shadow).
- Beyond about 300 m only the cut-in relief remains (no balconies, no awnings); balconies appear as a cell
  loads. At H this is hidden by haze; from a long lens it would show.
- Shop windows are schematic: a room with shelves, not a shop. Glass mirrors a generic probe, not the street
  opposite.
- Flat fills remain: squares and parking (the grey patch at the left of S), lawns, the fortress roof in D. No
  street direction in any surface: masselli and trottatoie along the street are not built, pavements are poured
  asphalt everywhere (true for most of Milan, wrong for the centre).
- The pavement at H's right side is under a metre wide in the map data, so the raised kerb barely shows there.
- Looking toward the sun (H) the sky is a backlit grey deck with a bright horizon; away from it (S) it is blue
  with cumulus. The cloud layer does not cast shadows on the city.
- The rails glare as two white lines at H. It is the image the direction asked for, and it is on the edge of
  too much.
- The city view (C) keeps one clay tone across districts, and its haze is thinner than stage 1's.
- Night is untouched: lamp pools lie under the raised pavements, lit rooms are not designed.
- Motion was judged from stills taken along a drive and from frame differences, not from watching at 60 fps
  (the review pane runs in the background at about 10 fps). There is no temporal anti-aliasing: fine louvres and
  railings on near facades can crawl. Far-field change for a 1 cm camera move measured 0.5 to 1.2 of 255.
- Cost is not measured (owner's rule). In passing, with quality pinned to the full tier at 1×, the app's GPU
  timer read 11 to 14 ms in the follow view at H once settled: over the 10 ms budget. Likely first cuts: relief
  shadows only within 120 m, the facade shader's room behind far windows, the 4096 shadow map.
- Lite and phone tiers get none of this (they keep the stage-1 fallbacks).
- The building pass and the pavement clip run at load in the worker (clipper over the whole city); they belong
  in the map build, which is frozen while the driving test runs.

### 9.4b Pass 2 (2026-12-07, after the owner's "build and perfect the world first")

Frames: `review/p2-H.jpg`, `p2-S.jpg`, `p2-D.jpg` (with `p2-*-before.jpg` = the pass-1 frames) and
`p2-motion-h-0…4.jpg`. Note: `p2-D.jpg` predates the last change (the calmer reflection probe).

Built:
- Rails are worn steel with a glint, not glowing lines (`streetMaterial.ts`; bloom threshold raised in `stage.ts`).
- A city that has lived, by rule (`facadeMaterial.ts`): one age per building from its table row and colour drives
  faded and greyed render, repaired patches, dirt run-off under every sill, stronger grime at the foot and
  streaks from the eaves, sun-faded shutters. Brown shutters no longer turn red in sun.
- Shops: dark interiors, more roller shutters down (`facadeRules.ts` and the shader, same threshold), a calmer
  reflection probe (`sky.ts`).
- Street life (`streetLife.ts`): 49,593 cast-iron bollards and 6,156 litter bins on pavements, each spot measured
  from the kerb and tested against the roadway raster; 0 on a road surface. None at H's right side, where the
  pavement is under 1.5 m.
- Fewer clouds toward the sun.

Still wrong after pass 2:
- Shop windows and shaded upper windows now read as black holes (`p2-S.jpg`, right): the interiors were turned
  down too far and the probe gives them nothing to mirror. Worse than pass 1 for shops; needs real reflections.
- Closed brown shutters in shade are close to black.
- Not built in this pass: the tram bed's build-up at H, one light that serves both H and S (or a look per place),
  far impostors against pop-in, street direction and real paving materials, bike racks, cafe tables, signs,
  real reflections, temporal anti-aliasing, a richer sky toward the sun.
- Ageing touches upper storeys and the foot of walls; rusticated bases keep one clean stone.

### 9.4c Pass 3 (2026-12-07): reflections, value structure, the tram bed, a second sun

Frames (every one looked at before reporting): `review/p3-H.jpg`, `p3-S.jpg` (look `vespro`), `p3-D.jpg`,
`p3-motion-h-1…3.jpg`, `p3-H-wet.jpg`. Before: the pass-1 frames `s2-H.jpg`, `s2-S.jpg`, `s2-D.jpg`.

Built:
- **Real reflections.** `Stage.updateProbe` renders the street around the car into a cube every 12 m of travel
  and prefilters it as the scene's environment; the car, the route line and the other interface marks are left
  out, and the capture is lit by the sky's own environment so light cannot feed on itself. Glass, paint, rails
  and stone now mirror the actual house fronts and sky. Shop windows show a reflection over a lit interior again.
- **Value structure.** Lower, more neutral sky fill, stronger occlusion, a firmer curve; less of the invented
  bounce on shaded walls.
- **A second sun.** Look `vespro` (*Tardo pomeriggio*: azimuth 250°, 20° up) for streets that run east to west;
  `sera` stays the default. S is shown with `&look=vespro`: its foreground is half in sun, half in long shadow.
  The director may cut between the two between places; nothing chooses automatically yet.
- **The tram bed.** Granite blocks laid across every track in three strips that leave the rails showing, with a
  coordinate along the track, so they follow curves (`pavement.ts`, `cityNext.ts`). New geometry 4 mm over the
  ground; the ground buffers are unchanged (same hashes).
- **After rain** (`?wet`, optional; dry is the default): every street surface darker, a water film that pools
  in hollows and mirrors the probe.
- The Outlaw's paint is paint under lacquer (the model's was pure metal and went black once it mirrored a real
  street).

Still wrong after pass 3:
- The tram bed's blocks read as pale chequered tiles in sun (`p3-H.jpg`, left): too light, too much tone per
  block, too regular. The wide paved area around the tracks is still one flat surface.
- Reflections come from one probe at the car: correct in kind, wrong in position. In the wet frame the facade's
  mirror image is stretched columns, not the facade. No screen-space or planar pass.
- The probe costs six extra scene renders each time it updates; a hitch every 12 m is likely and not measured.
- Window reveals and frames in shade take a pale blue cast from the sky fill (`p3-motion-h-1.jpg`, right).
- Toward the sun the sky is still a grey deck.
- H and S each have a sun that suits them, but picking it is manual (`?look=`).
- Not built: far impostors (balconies still appear near 300 m), street direction in the paving and real pavement
  materials, cafe tables, bike racks, signs, temporal anti-aliasing.

### 9.4d Pass 4 (2026-12-07): the tram bed, the director's sun, a sliced probe

Frames (every one looked at): `review/p4-H.jpg`, `p4-S.jpg`, `p4-D.jpg`, `p4-motion-h-1…3.jpg`. Before: the
pass-3 frames `p3-H.jpg`, `p3-S.jpg`, `p3-D.jpg`.

Built:
- The tram bed's granite is dark, matt and calm (no per-block roughness, a tenth of the tone spread, fainter
  joints): two quiet bands with the rails in them, not a chequer (`cityNext.ts`). Flat paving is darker and matt.
- The director chooses the sun (`main.ts`, `pickLook`): of `sera` and `vespro`, the one whose azimuth lies closer
  to the axis of the street the car is on, decided when a trip starts or the car is placed. H gets `sera` and S
  gets `vespro` with no `look` in the address.
- The street probe renders one cube face a frame (six frames, then the prefilter) while driving; review frames
  and a change of look still take all six at once (`stage.ts`).
- Reveals and window frames in shade are warm, not sky-blue (`facadeMaterial.ts`). Toward the sun the warm band
  is tighter and the cloud thinner (`sky.ts`).

Still wrong after pass 4:
- The wide surface around the tram bed at H is still pale and flat in the glare (it is the sett surface, washed
  out looking into the sun); nothing was built up there beyond the bed itself.
- Toward the sun the sky is still a pale grey deck, lighter than before but without depth.
- No screen-space reflections: wet and glass still mirror one cube taken at the car, so the wet mirror is still
  wrong in position. `?wet` was not re-shot.
- The probe's prefilter still lands in one frame after the sixth face; whether that shows as a hitch is not
  measured. The look can change at a trip's start, which is a visible cut.
- Not built: far impostors (balconies still appear near 300 m), street direction in the paving, real Milan
  pavement materials, cafe tables, bike racks, signs, temporal anti-aliasing.

### 9.4e Pass 5 (2026-12-08): avenue trees, a computed sky, the stone at H, and what the map does to H

Frames (every one looked at): `review/p5-H.jpg`, `p5-S.jpg`, `p5-D.jpg` with `p5-*-before.jpg` (the pass-4 build,
re-shot in the same session), `p5-A.jpg` (a new place: Bastioni di Porta Volta, `&at=-634,-1160,-0.23,0.97&still`),
`p5-motion-h-1…3.jpg` (the follow view down Viale Monte Nero), `p5-motion-a-1…3.jpg` (the follow view down the
bastione), `p5-n.jpg` (H at night), `p5-classic-check.jpg` (no flag), `p5-diag-map-h.jpg` (drive mask, mapped
pavement and building walls round H; diagnostic).
`p5-A.jpg` and the two motion sets were taken one edit before the last: before the haze was held back toward the
sun, and with 3,842 trees rather than 3,787 (a 1.7 m pavement minimum and a smaller road test). The re-shoot was
dropped: the review tab stopped answering and commit headroom had fallen to 6.1 GB.

**The finding that decides H.** On Viale Monte Nero the map's roadway is wider than the street. The carriageway
carries a width of 22.7 m, so the asphalt outline runs under the house fronts: measured at H and 100 and 200 m
on, 5.3 to 6.5 m under the west fronts (the right of the frame) and 0.4 to 4.1 m under the east ones. Between
the walls everything is drive mask, the tram reservation with its real tree rows included (`p5-diag-map-h.jpg`:
the red walls stand in the grey roadway; in `p5-classic-check.jpg` the car's lane runs along the wall). The kerb
and pavement the map does have lie inside the buildings. So at H there is no ground off the drive mask on which
a tree, a kerb or a pavement may stand, and the rule plants nothing there. City-wide, at most 15.4 km of wall
(1.2% of 1,337 km) stand at least 2.5 m inside the drive mask outside tunnels: an upper bound, since the wall
list includes raised building parts. The longest stretches: Viale Monte Nero 1.4 km, Viale Premuda 0.8, Viale
Gian Galeazzo 0.7, Viale Piave 0.5. This is the map build's (road widths, a median for the viali), which is
frozen while the driving test runs. It needs the owner.

Built:
- **Avenue rows by rule** (`src/render/avenueTrees.ts`). A street qualifies as a viale or bastione by name, or
  with 15 m of roadway (the corsi stay bare but for the few laid out as avenues). Stems at an even 10.5 m along
  the whole street, both sides, 0.8 to 1.7 m behind the measured kerb on a pavement at least 1.9 m wide; none
  within 11 m of a junction, 4 m of a crossing, 1.8 m of a pole or lamp, 7.5 m of a mapped tree; none inside a
  building footprint. The distance to the nearest wall picks one of four habits of the same plane tree (free,
  leaning, grown over the street: `src/render/cardTrees.ts`), so no crown passes through a front or its
  balconies; crowns start above the tram wires and the follow camera. 3,787 trees on 677 streets; 2,127 spots
  rejected as indoors; 0 on a road surface (`stats.onRoad`: a disc the size of the stem's flared foot, 0.65 to
  0.79 m, tested against everything that reads as roadway, at placement and again on the finished set).
  Bollards and bins give way to stems (0 of them on a road surface either).
- **Trees that read at street height**: plane bark, a flared foot, a pit in the pavement, smaller leaves, and
  dappled shade. The shadow pass cuts gaps into every crown on the plane square to the sun, so a fleck of sun
  reaches the ground through the whole depth of the crown (all card trees, the park's too: `p5-D.jpg`).
- **A computed sky** (`src/render/skyBake.ts`): single scattering through a Rayleigh, Mie and ozone atmosphere,
  and a layer of cumulus marched as a volume on a curved earth, lit by a second march toward the sun, faded by
  distance, with cirrus above. Baked once per look into a 6144 x 768 half-float panorama (about one texel per
  screen pixel at the horizon); the dome, the reflection probe and the haze read it, so nothing is marched per
  frame. Both suns' skies are baked behind the loader. The haze takes its colour from the sky behind it.
- **Stone at H**: porphyry setts darker, each sett its own tone, matt enough to keep their colour looking into
  the sun; pavements, squares and the plain ground inside blocks darker and less mirror-like; lawns olive.

Proofs: ground hashes with and without the flag equal 9.3's (`d74760a1`, `eaa162e0`, `a3712e06`, `2bc6fcb5`,
`9b68628c`), taken before the first edit and after the last. `src/sim/` is byte-identical to the pre-stage-2
backup; `src/city/streetRules.ts` unchanged. Without the flag: no rows, no wall list, no pavement, the classic
sky. Backup of this pass's starting point: `../_milano-backups/pre-pass5-20261207`.

Still wrong after pass 5:
- **H is still an empty corridor** (`p5-H.jpg`, `p5-motion-h-1…3.jpg`): no trees, no kerb, no pavement on the
  right, for the reason above. Its sky and stone are better; its composition is not. `p5-A.jpg` is what the same
  rules give on a street the map has right.
- The haze takes the colour of the sky behind it, lifted away from the sun and held back toward it by hand; at H
  the far end of the street is still a pale wedge.
- Near the camera the leaf cards read as painted blobs and the bark's plates are too large (`p5-A.jpg`, right
  edge; `p5-motion-a-3.jpg`). No wind. Lamps stand inside crowns (`p5-motion-a-1.jpg`).
- Which streets carry rows is a rule, not a survey: some real rows are missing and some streets get rows they do
  not have. The lean of the tightest habit is strong (`p5-S.jpg`).
- The change of tree level of detail at 150 m on a row's axis was not A/B tested for a pop in crown or shadow.
- The sky does not drift and throws no cloud shadow on the city. The dome no longer reads a look's `horizon` and
  `zenith`, so `afternoon`, `fog` and `blue` under `?v=next` now get a computed clear sky with cumulus (wrong for
  fog); none of them was looked at. Night (`p5-n.jpg`) is as undesigned as before: the map-edge cloud bank
  stays bright, a tree glows, the street is near black. The fill light from the sky is scaled by hand (x2.2, at
  night too) to match what the materials were tuned to. The bake's time was not measured.
- Two panoramas cost about 100 MB of GPU memory. Cost per frame is not measured (owner's rule); the readings
  printed while frames were taken (23 to 56 ms) include the six probe faces and say nothing about a drive.
- Not built: screen-space reflections, far impostors (balconies still appear near 300 m), paving laid along the
  street, the flat pale squares (`p5-S.jpg`, left), cafe tables, bike racks, signs, temporal anti-aliasing.

### 9.4f Pass 6, first milestone (2026-12-08): the bastione as hero, trees up close

Frames (every one looked at): `review/p6-A.jpg` (the new hero and the app's first frame: `?v=next&still`),
`p6-motion-a-1…3.jpg` (the follow view down the bastione), `p6-S.jpg`, `p6-H.jpg` (H kept as a check),
`p6-diag-lod-a.jpg` / `-b.jpg` (half size: tree level-of-detail switch at 150 m and at 55 m, same moment).
Before: `p5-A.jpg`, `p5-motion-a-1…3.jpg`, `p5-S.jpg`, `p5-H.jpg`.

Built:
- **Hero A.** Under `?v=next` the car starts on Bastioni di Porta Volta heading south (`HERO_START` in
  `src/main.ts`, through the same `placeHero` call `?at=` uses), so the first frame and the opening descent land
  there. Acceptance camera A: `?v=next&still`. H stays as a check of a street the map has wrong. Chosen from the
  streets looked at in pass 5 (this one and Viale Bianca Maria); no wider search was made.
- **Leaves**: sprays of lobed plane leaves on twigs, sparse toward the card's rim, in place of overlapping
  ovals; seen against the sun a leaf lights up (`cardTrees.ts`). **Bark** plates four times finer. **Wind**: the
  crown sways and each spray flutters, in the shadow pass too, so the dapple on the street moves with it.
- **Lamps and tram poles**: no stem within 5.2 m of one (1,384 spots given up). 3,308 trees on 659 streets;
  0 on a road surface.
- The tightest habit's stem leans about half as far.

Proofs: ground hashes equal 9.3's after the last edit; `src/sim/` byte-identical to the pre-stage-2 backup.
Backup of this pass's start: `../_milano-backups/pre-pass6-20261208`.

Still wrong:
- A lamp still stands under a crown's edge (`p6-motion-a-1.jpg`, right): 5.2 m clears the stem, not the whole
  crown, which reaches up to 9 m over the street.
- The tight habit still leans visibly and its crown is now thin and dark (`p6-S.jpg`).
- Wind was judged from code and from stills that differ frame to frame, not watched. The level-of-detail pair
  shows no difference at half size in a still; a pixel comparison was useless (wind and grain move every frame),
  so a pop in motion is not ruled out.
- Leaves glow by the sun's direction only: a tree in a building's shadow glows as well, and at night.
- Not started from pass 6: the pale flat fills (traffic island in `p6-motion-a-2.jpg`, the square in `p6-S.jpg`,
  the forecourt in `p6-A.jpg`), cloud drift and shadows, the `fog` / `afternoon` / `blue` skies, screen-space
  reflections, far impostors, paving direction.

### 9.4g Pass 6, second sitting (2026-12-08), and the owner's verdict

Frames (looked at): `review/p6b-A.jpg`, `p6b-motion-a-2.jpg`, `p6b-S.jpg`, `p6b-n.jpg` (A at night, half size),
`p6b-wind-sheet.jpg` (six moments 0.25 s apart, crowns at A).

Built: leaves light up only where the shadow map says the sun reaches them and only as strongly as the sun
shines (no glow in shade or at night: `p6b-n.jpg`); no stem within 7.2 m of a lamp or tram pole; the tightest
habit is no longer planted (2,682 trees on 598 streets, 0 on a road surface); block ground and squares darker,
with joints; `fog`, `afternoon` and `blue` given their own cloud cover in `looks.ts`. Ground hashes equal 9.3's.

Not done or not verified: the three other skies were never seen (the review capture resets the look to the
director's choice, so those frames showed `sera`). The island's inner field (`p6b-motion-a-2.jpg`) and the square
at the left of `p6b-S.jpg` are still pale: they are not the surfaces that were darkened, and what they are was
not found. The darkened block ground reads red-brown. The wind sheet shows the crowns hold their shape; the
motion itself is too small to judge from it. No cloud drift, no cloud shadows, no reflections, impostors or
paving direction.

**Owner, on `p6-A.jpg` and `p6-motion-a-2.jpg`: "Trees are still kind of horrible, some roads too, after driving
fix."** The map fix for the over-wide viali waits for the driving test. Trees and roads come before everything
else. Not started; the brief for the next session:
- Trees: card crowns on straight poles are dropped as the near tree. A plane tree with real structure (a massive
  trunk forking low into a few limbs in a vase, branches, twigs, dense leaf clusters on the twigs), in a few
  sizes, crowns wide enough to meet over the road, bark peeling in large irregular patches, wind on the limbs,
  levels of detail down to an impostor. Grown in code (space colonisation) or with `tools/blender/` headless.
  One tree judged beside the car before any roll-out. The placement rule (`avenueTrees.ts`) stays; its crown
  sizes and the lamp clearance must be re-fitted to the new crown.
- Roads: asphalt dark grey with fine aggregate, repairs, sealed cracks, tyre polish, manholes and drains
  (`streetMaterial.ts`: the photographed tarmac now reads as brown gravel under the low sun); the worn marking
  set by rule from the map's lanes and crossings (the worker already writes dashes and zebras: find why none
  shows at A), all visual, no drivable vertex moved. Then the pale island and square.

### 9.4h Roads, first milestone (2026-12-08): tarmac, the marking set, the street's shade

Frames (every one looked at): `review/r1-a.jpg`, `r1-s.jpg`, `r1-z.jpg` (a signalled zebra junction on Via della
Moscova, view Z), `r1-m.jpg` (the same street in a building's shade from the drive camera, view M: the owner's
"shadows are making street completely black" frame), `r1-h.jpg`, `r1-d.jpg`, `r1-arrow.jpg` (from above: arrow,
stop line, zebra, drains, a cover), `r1-motion-a-1…4.jpg` (0.4 s apart at 43 km/h), `r1-classic-check.jpg` (no
flag). Before: `r1-a-before.jpg`, `r1-s-before.jpg`, `r1-m-before.jpg`. Sheets: `r1-a-compare.jpg` (top: `p6-A`,
the flat interim grade that was dropped; bottom: now, and this session's start), `r1-m-compare.jpg`,
`r1-s-compare.jpg` (`p3-S`, this session's start, now, `p6-S`).
Views by name from the console: `__milano.shot('name', 'A' | 'S' | 'H' | 'D' | 'M' | 'Z')`.

**Why no marking showed at A.** Three causes, all rules, none a draw bug. (1) Both carriageways of the bastione
are one-way, and the worker's only line rule was a centre dash on two-way streets: one-way streets had no lane
line at all, and no street had an edge line. (2) The nearest stop line was 91 m ahead and the nearest zebra
130 m: a pixel tall from A. (3) The zebra rule refused most of what the map has: 380 zebras for 3,979 mapped
crossing nodes, because a crossing sits a few metres before its junction and the rule kept everything out of a
radius round every junction node and demanded a uniform section (read from the rule; its refusals were not
counted one by one).

**Why the street went black and brown.** Not the albedo and not the fill. The grade's contrast is a straight
line through 0.5 applied to linear values, so everything under 0.106 (a third of the way up the display's range)
was cut to zero one channel at a time: a street in open shade lost all three channels (black), a dark warm grey
lost blue and green first (the red-brown block ground and pavement, the brown tarmac, the black awnings).
`looks.ts`: the same line down to a knee at 0.16, then a toe taken on the brightest channel with the colour
scaled along it, so darks keep their hue and reach black only at black. Above the knee nothing changed, which is
what keeps the warm low sun of p5 and p6 (a first try that softened the whole curve read flat and was dropped
after the owner's "lost that touch of sweet light"). The street's shade is then lifted by light, not exposure:
tarmac, paving, pavement tops and the road layer take 1.8 times the indirect light of a wall, a little warm
(`ROAD.uSkyFill`, `streetMaterial.ts`): the open sky lies over a street, a wall sees half of it. Porphyry setts
are left out of it (they went pale and flat at S with it).

Built (all behind `?v=next`, desktop tier):
- **Tarmac** (`streetMaterial.ts`, `asphalt()`): dark blue-grey binder; the fine photographed set (`asphalt_03`)
  at two scales and turns for grain, relief and roughness, the worn set large for weathering as tone only; pale
  aggregate chips up close; sections tens of metres across, each a little older or newer; polish in broad
  patches. Colour from the palette only, no photo colour, no repeat to follow.
- **The street-aligned layer** (`src/city/roadMarks.ts`, `src/render/roadLayer.ts`): one ribbon per stretch of
  street, kerb to kerb (kerbs measured by ray against the asphalt outline every 3 m), with metres along and
  across. The shader lays on it lane lines (3 m on, 4.5 off), a solid centre line on main two-way streets, edge
  lines, wheel-track rubber and polish, an oil line, trenches along and cuts across with sealed edges, square
  patches, sealed cracks, round and square cast-iron covers in their collars, drains at the foot of each kerb.
  151.6 km of ribbon, 80.3 km of lane line.
- **Lanes from the rule the cars drive by** (`laneOffset`, carriageways of divided roads keeping right): a
  two-way street gets its centre line; a carriageway under 12.8 m a line between its two lanes; wider ones and
  plain one-ways from 9 m get 3.2 m lanes with the cars' own lane in the middle of one, and a line only where a
  lane is left between it and the cars parked at the kerb (4.7 m). Counted on all 26,743 line stations: no line
  closer than 1.30 m to the lane centre the builder derives from that rule (per street; divided roads by the
  majority of their pieces). Not checked against routes as driven: keep-right per piece, lanes moved off tram
  tracks and lanes eased from a kerb can differ. The map carries no lane counts.
- **Across the street** (same file): 540 stop lines at the measured mouths; 3,724 zebras (522 at signals, 3 m
  past the stop line; 3,202 at mapped crossings, moved back along the street while it is still flaring);
  182 arrows by the movements the junction allows; 18 rows of give-way teeth; 145 yellow bus boxes with BUS from
  the map's stops; 19,198 parking bays, one under every parked car of the simulation's layout and the empty ones
  between two cars of a row, blue, yellow or white by street.
- **Every edge is coverage** (the share of the pixel a line covers), blended, no cut-outs; the layer writes no
  depth and is ordered after the ground and before everything that stands on it, as the ground's own paint is:
  nothing to z-fight. The paint written into the ground mesh is discarded in the shader (the buffers stay).
- **The pale fields.** The square at the left of S is a street the map tags as slabs (surface id 8): it was
  drawn as pale polished granite; now masselli, diagonal courses of dark granite. The island's inner field and
  the forecourts are the base under the whole city (no map polygon; `bdb4a4` never met the test meant for it):
  now poured concrete in bays. Footways mapped on their own (id 5) were pale gravel everywhere: now pavement
  asphalt, gravel only where a path has grass on both sides (`groundAux`, a new per-vertex byte). Car parks are
  tarmac. The red-brown block ground was the grade, above.

Proofs: ground hashes with and without the flag `d74760a1`, `eaa162e0`, `a3712e06`, `2bc6fcb5`, `9b68628c`,
taken before the first edit and after the last. `src/sim/` and `src/city/streetRules.ts` byte-identical to
`../_milano-backups/pre-roads-20261208`. Without the flag: no road layer, no aux, the straight grade
(`r1-classic-check.jpg`). `vite.review.config.ts` is new: the dev server on 5191 without hot reload, for a
review tab while other sessions save files.

Still wrong:
- A itself has little paint: the rule gives a 9 m one-way with parking no lane line, so the hero frame shows
  bays and, further on, the dashes of the 13.4 m stretch. Honest to how the car drives; thin for a hero.
- Tarmac close to the camera is still too clean and even: the grain is finer than a pixel beyond a few metres
  and streaks along the view under anisotropic filtering. Wear reads from above (M, Z) more than from A.
- Tar bands are matt on purpose: with any gloss they flashed white against the sun.
- Zebras and arrows are over-worn in places (`r1-arrow.jpg`), near-new in others; no yellow edging, no STOP
  lettering, no hatching, no cycle lanes. Bus and taxi lanes: the map has none, so none are laid.
- Streets with tram tracks carry no ribbon (no lines, no wear) and the bays' colour is a hash, not a survey.
- Ribbons end at junction boxes: wear stops there and the box is plain tarmac. Where two streets meet end to
  end the lines can jog.
- Arrows stand in the simulation's lane only; lane offsets moved for trams or eased from a kerb are not followed.
- Squares in direct sun still lean ochre (`r1-arrow.jpg`); masselli read as flat dark from S; the forecourt is
  15 cm below the raised pavement beside it.
- The awning the owner saw as a floating orange rectangle: by the builder's code it is a shop awning seen from
  above, a bare sloped quad with no arms; not confirmed from the street, not changed. Awnings no longer go black
  (the grade).
- The knee is one number for every look; `fog`, `afternoon`, `blue` and night were not looked at with it.
- Cost not measured (owner's rule). The ribbon is one more blended layer over most of the roadway.
- Motion judged from four stills 0.4 s (4.8 m) apart, not watched: flicker and crawl of thin lines are untested.
- At S the shaded setts are now grey-black where they were deep red-brown (`r1-s-compare.jpg`): the toe keeps
  hue, and the red was the old clip. Whether that reads as a loss is the owner's call.
- The base under the city and its 2.6 km pad is now dark concrete everywhere; the city view C was not shot.
- The street fill also applies at night and with `?wet`; the road layer has no wet path. Neither was looked at.
- Streets with tram tracks lost the centre dashes the ground mesh gave them (discarded, not laid again).
- The worker builds a second street graph, surface raster, signal set and ground map for the marks: load time
  is up and not measured.

### 9.4i Pass 7 (2026-12-09): the grown plane tree finished, the city held in cells; a hand-off

The owner, the same day: "the world is still ugly, chunk streaming isn't on, performance is poor, graphics are
still horrible"; on pass 6: "Trees are still kind of horrible, some roads too". Of the four steps asked for
(trees, streaming, performance, graphics) the first two are built. Performance and graphics are not started:
the session ran out of room, and no cost could be measured while the driving measurement ran.

Frames (1891 x 884, every one named here looked at unless said otherwise): `review/p7-a-before.jpg`,
`p7-s-before.jpg`, `p7-m-before.jpg` (and `-h-`, `-z-before`, taken but not opened) before any edit;
`p7-tree-t2.jpg` (one tree beside the car, from the side: the frame the tree is judged on), `p7-tree-a.jpg`,
`p7-tree-t.jpg`; `p7-t1-a.jpg` is an accident worth keeping in mind (the leaf shader failed to compile on its
first run, so that file once showed the bare wood); `p7-st-d.jpg`, `p7-st-c.jpg` (the park and the city view
with the cell stream on). `p7-tree-d.jpg`, `p7-tree-s.jpg`, `p7-st-a.jpg`, `p7-st-s.jpg`, `p7-st-a2.jpg` were
taken and not opened.

**The tree.** A third session had grown a plane tree (`tools/blender/plane_trees.py`: space colonisation from a
hand-set trunk and a low fork, pipe-model radii, swept tubes, leaf sprays on folded cards, three mesh levels,
wind weights; `src/render/planeTrees.ts`) and wired it into the rows and the parks, but left no frame of it in
the app. Seen there (`p7-a-before.jpg`) the structure was right and two things were wrong: the canopy was a
black tunnel, and the bark read as camouflage. It was finished, not redone:
- **Light through the canopy** (`planeTrees.ts`, the leaf material). A low sun along an avenue reaches a leaf
  through the crowns ahead, and a solid shadow test leaves every leaf under the canopy unlit. The shadow map is
  now asked twice: the usual test, and one with a bias 26 m deep (is anything further than a row of crowns
  toward the sun). A leaf under the canopy takes the light filtered down to it, less the deeper it hangs in its
  crown, as a lit pane against the sun and as green light scattered about inside.
- **Bark** plates at half size (the tubes wrap whole turns, so the seam stays closed), the darkest plates lifted
  to grey-olive. The atlas's turned leaves are held to yellow-olive (lit from behind they were red dots).
- **Placement re-fitted**: no stem within 5 m of a lamp or tram pole (7.2 m was sized for the card crowns and
  cost two trees in five). The rows already took the grown crowns' measured reach from the manifest. 2,258
  trees on 557 streets (1,453 free, 248 leaning, 557 over the street), 0 on a road surface.
- Review: view `T`, a side view that holds its azimuth; `__milano.shot(name, view, scale, look)` holds a look
  by name across shots (`''` hands it back to the director), which is what kept `fog`, `afternoon` and `blue`
  from ever being seen. They were still not looked at.

**The city in cells** (`src/render/cityStream.ts`). What "streaming" was before: only the facade relief came in
120 m cells; the house blocks (118 cells of 400 m), ground, pavements and road layer were built whole, uploaded
whole in a warm-up frame from above, and drawn to a far plane of 2.5 km or more. Now, under `?v=next`:
- a street view holds the cells within 1,500 m of the view's centre; a cell is uploaded the first time it is
  drawn, at most two new ones a frame, nearest first; cells more than a quarter of that behind are freed from
  the graphics card (their arrays stay, so coming back is an upload, not a rebuild);
- the air closes between 72% and 96% of that distance (`AirEffect.uEdge`, `stage.setStreamEdge`), so a cell
  comes and goes behind haze;
- the reach grows with the camera's distance, so the city view fills from the centre outward
  (`p7-st-c.jpg`: all 118 cells);
- the warm-up no longer uploads the city: at A 54 of 118 cells are held. Counted over five review views: 62
  frees and as many re-uploads, no error.

Proofs: ground hashes after the last edit equal 9.3's for position, index, surface ids and colour (`d74760a1`,
`eaa162e0`, `a3712e06`, `2bc6fcb5`), as before the first. The asphalt-outline hash (`9b68628c`) could not be
reproduced: how it was taken is not written down (the outline is a plain array, and four ways of hashing it
gave other values, before and after alike). Neither the map nor the worker was edited; `git diff` since
`648f23f` touches only `src/main.ts`, `src/render/planeTrees.ts`, `avenueTrees.ts`, `city.ts`, `cityStream.ts`,
`sky.ts`, `stage.ts` and this file. Nothing off limits was edited.

Still wrong, and not seen or not verified:
- **No impostor.** Beyond 320 m the card tree's far copy still stands in for the grown tree: a change of
  silhouette at that distance. The bake is written (`plane_trees_render.py impostor-a`, `impostor-n`, then
  `plane_trees.py merge` and `impostor`; `planeTrees.ts` has the material) and was never run.
- The limbs are smooth, evenly curved tubes with no elbows; the leaning habits cross the frame at A like falling
  trees; `plane_lean_a`'s lowest leaves hang 3.6 m over the road, under the tram wire's height. All three need
  the generator re-run, which was not done. The trunk is about a metre through beside the Fiat.
- The filtered light ignores anything nearer than 26 m toward the sun: leaves in the shade of a house across a
  narrow street still glow. Night and the other looks were not looked at with it.
- The canopy at A is closed: the sky at the end of the street, which `p5-A.jpg` had, is a small gap.
- Wind, the tree's level-of-detail switches and the cell stream's edge were not watched in motion. No drive
  was recorded this pass; every claim about pop is from stills and counters.
- The relief stream still pops at 300 m (no far impostors of balconies and awnings: 9.5 step 4, not built).
  Ground tiles, pavements, skirts, the road layer and the tree lists are still built and held whole; the worker
  still builds the whole city at load (9.5 step 9, the map build, off limits now).
- **Performance: nothing measured** (the driving measurement held the CPU all session). The readings printed
  with review frames (36 to 64 ms) include the probe faces and a busy machine and say nothing about a drive.
  Likely costs, unmeasured: the near tree (about 35,000 triangles, alpha-tested, in the shadow pass too, and
  now four more shadow taps a leaf fragment); the 4096 shadow map; the facade shader on every block out to
  the stream's edge; the blended road layer.
- **Roads and graphics: not started.** The marking layer still lanes by `laneOffset` alone. The driving side
  now moves the cars off bus lanes on one-way streets 9 m and wider (`Route`), keeps right at 77 forks
  (`Streets.markForks`, `twinEdge`), and the map carries bus lanes (flag bits 512, 1024), 30 km/h limits
  (bits 16 to 23) and no-car streets (128): `roadMarks.ts` reads none of it. 9.4h's list stands as it was.
- Once, with the Browser pane hidden, the review page stopped answering for minutes after a reload and had to
  be closed; the cause was not found. Shots are best started without waiting on them and read back after.

Hand-off, in order: (1) run the impostor bake and switch the rows to it beyond 320 m; (2) re-run the generator
with elbows in the limbs, a gentler lean, and the lean habit's underside lifted over 5.5 m; (3) one
performance sitting once the drives are gone (GPU timer in the follow view at A, vsync on), then the cuts
above; (4) the marking layer on the lanes as driven, bus lanes by the map's flags; (5) relief impostors.

**The owner, late in the pass: "Culling and other game techniques should be implemented."** To be built with the
cell stream and reported with it as one milestone, with numbers before and after (GPU time per pass by timer
query, draw calls and triangles per frame from `renderer.info`, at A and on the drive), once the driving
measurement is done. Not started. Where the app stands, read from the code, nothing measured:
- *Frustum culling.* House blocks are one mesh per 400 m cell with their own bounds, ground and pavements per
  800 m tile, relief per 120 m cell: culled by three.js. Not culled: the tree rows and the forest (instanced,
  `frustumCulled = false`, split by distance only), the ground's base slab, the sky. A 400 m cell is coarse for a
  street canyon: 120 to 200 m cells would drop more.
- *Occlusion.* None, and likely the largest win: from the drive camera most of the 54 held cells stand behind
  the fronts either side. The wall list (`build.walls`) and the street graph give the occluders. Two ways:
  a potentially-visible set per street segment, computed in the worker by casting rays along the graph's sight
  lines against the walls; or occlusion queries on each cell's box against last frame's depth, with a frame of
  grace. The first has no latency and no pop.
- *Distance.* Props go through `InstanceCuller`, trees and relief by radius. No fade: relief and props appear
  at a radius, and the grown tree hands over to the card tree at 320 m (the impostor bake was never run).
- *Shadows.* One 4096 map over 300 m of street; every mesh with `castShadow` inside the light's box is drawn
  into it, the near and mid trees included. Casters are not limited to what can throw a shadow into view, and
  the map is redrawn every frame though the sun never moves (only wind and cars change it).
- *Draw calls.* One material per ground tile (same program), rows as habit x variant x level x wood and leaf
  instanced meshes; not counted.
- The cell stream above is the base for all of it: `CityStream` holds the cells and is where a visible set or a
  query result would switch them.

### 9.4j Pass 7, second sitting (2026-12-10): culling, measured

The owner: "Culling and other game techniques should be implemented." This is that milestone, with the numbers
it was asked to carry. Everything is behind `?v=next` on the desktop tier and behind switches
(`src/render/cull.ts`): `?cull=0` draws the city as it was drawn before, `?cull=-occlusion,-casters` turns the
named ones off, and `occlusion`, `frustum`, `casters` and `order` flip while the app runs.

Frames (1891 x 884). Looked at: `review/c1-a-before.jpg`, `c1-m-before.jpg`, `c1-a.jpg`, `c1-t.jpg`,
`c1-far.jpg` (the avenue from 120 m back), `c1-a-flatcars.jpg`, the sheets `c1-sh-compare.jpg` and
`c1-mzd-compare.jpg` (before left, after right, for S, H and M, Z, D), and the crops of two difference
pictures. Taken and seen only inside those sheets at reduced size: `c1-s`, `c1-h`, `c1-m`, `c1-z`, `c1-d` and
their `-before`. `c1-m-cull0.jpg` was compared by numbers, not opened.

**What a frame costs, and how it is read.** `src/render/frameStats.ts`: the frame is cut into segments that
follow one another (a timer query cannot be nested): the shadow pass, the scene, each full-screen pass, the
reflection probe's face. Per segment: GPU milliseconds, draw calls, triangles. `__milano.bench()` holds the
full tier at 1x and steps the frames itself, one every 15 ms or slower (never uncapped), so it reads the same
with the pane hidden; `__milano.trial()` takes settings in turn several times over and compares medians;
`__milano.census()` lists what is drawn by kind; `__milano.ab()` draws one held moment with culling on and off
and compares the two pictures pixel by pixel.

**What the numbers said first** (and what changed the plan):
- At A the scene pass drew 7.0 million triangles in 624 calls, the shadow pass 4.0 million in 274, the
  occlusion pass another 231 calls (it drew every blended mesh again each frame), and each face of the
  reflection probe 5.1 million. Cars were the largest single thing in view (about 2.2 million: a parked car's
  far copy is 12,000 to 15,000 triangles), then the trees (1.2 million), the relief, the ground.
- **Triangles are not what a frame costs here; draw calls are the likelier bound, not proven.** Cutting the scene
  from 6.0 to 2.4 million triangles did not lower its GPU reading. With whole kinds hidden in turn (interleaved,
  medians of five), no trees, no relief and no house blocks each left the scene at 12 ms; no ground (205 calls
  fewer) took it to 9.4, no cars (235 fewer) to 10.9. A first cut into 200 m cells drew a third of the triangles
  and read higher than before, with 680 calls at A and 1,118 on the drive; cells are 400 m now. It is not ground
  drawn twice: a ground triangle lands in 1.02 tiles at 800 m, 1.05 at 400 m and 1.10 at 200 m (counted). What
  was not done: the scene's floor with everything hidden, and any count of fragments. The main thread's time
  follows the calls plainly (see the table).
- GPU readings drift by several milliseconds from one minute to the next on this machine (the same setting
  read 15.3 and 20.5 ms a few minutes apart), with the pane hidden throughout. The totals below are one sitting
  each; differences under about 3 ms mean nothing. Calls, triangles and the picture comparison do not drift.

**Built:**
- **Occlusion** (`Horizon`, `cull.ts`). The worker hands over every wall drawn from the ground up (122,962,
  with its top). From the camera, per direction (1,024 round it), the walls within 420 m leave a staircase:
  beyond this distance nothing below this slope is seen. A cell, a tree, a lamp or a car is tested against the
  stairs of the directions it spans. No rendering, no latency, nothing appears late. Walls are taken narrower
  and lower by what the camera can move before the next take (1.5 m), boxes wider and taller; walls in the
  cutaway's corridor between camera and car hide nothing. About 3,000 walls are used at A; a take costs 1.1 to
  1.4 ms and happens about once a metre of travel.
- **Frustum**. three.js culls a mesh with bounds; instanced things had none. Trees (rows and parks), props,
  parked cars, traffic and trams now ask the view per copy (`View.sees`), re-sorted when the camera has moved
  1 m or turned 3 degrees.
- **Shadow casters** (`View.show`, a hook round the shadow pass in `stage.ts`). A cell is drawn into the shadow
  map only if the box its shadow can cover (its plan pushed down-sun by its height) is in the view and not
  behind the fronts; a copy likewise. The rows' shadows are cast by stand-ins drawn into the shadow map only,
  each at the detail its shadow needs (near within 25 m, mid to 70 m, the far copy to 260 m), whether or not
  the tree itself is in sight; relief casts within 110 m of the eye.
- **Cells**. Ground, pavements, kerbs, gutters, skirts and the road layer in 400 m tiles (were 800), each
  entered in the view with the house blocks and the relief cells (1,745 entries at 400 m; 5,717 at 200 m), sorted when the view changes. A cell just handed over by the stream is drawn for two frames wherever it is, so its buffers are on
  the card before it comes into sight.
- **Detail by distance**. A row tree's level goes by its distance from the eye (near to 34 m, mid to 100 m),
  not from the view's centre. Beyond 320 m a row tree is its own impostor (the bake ran: nine frames a
  variant), so its outline no longer changes there. Parked cars wear the far copy from 24 m (they never roll:
  a draw per material instead of a body and four wheel sets). Beyond 40 m (parked) and 60 m (traffic) a car is
  one mesh in flat colours, its materials' mean colours baked per vertex: one draw for every such car of a
  model. Trams out of sight are not drawn (twelve were, always).
- **The reflection probe** sees the street (fronts, ground, trees, sky) to 350 m and not its furniture.
- **The occlusion pass** no longer redraws the blended meshes (`autoDetectTransparency` off): 231 calls to 6.
- **Order** (house blocks before the ground, the sky after everything solid): built, timed, switched off. It
  gained nothing that could be read (12.0 against 12.7 ms where readings drift by more) and it moves pixels
  (below). `?cull=+order` turns it on.

**Numbers** (RTX 2070, 1891 x 884 at 1x, full tier, pane hidden, frames stepped; GPU ms are means over 5 s held
or 18 s driven). "Before" is `?cull=0` on the same build in the same hour, so the new trees are in both and the
table shows what the switches do, not what the trees did. The counts first read at `be3098f` (A: 624 calls and
7.0 million triangles in the scene, 274 and 4.0 million in the shadow pass) were with the old trees and other
traffic on the street: `?cull=0` gives 578 and 5.96 million, 330 and 5.86 million, and of that difference only
the traffic (1.7 million triangles of cars near A in this run) was looked at.

| | A before | A after | M before | M after | H before | H after | drive before | drive after |
|---|---|---|---|---|---|---|---|---|
| frame, GPU ms (mean) | 28.4 | 21.6 | 24.3 | 19.7 | 21.8 | 16.2 | 33.5 | 22.7 |
| 95th percentile | 36.7 | 27.3 | 32.6 | 26.4 | 27.6 | 23.7 | 45.5 | 35.9 |
| scene | 7.3 | 10.6 | 5.2 | 8.4 | 5.1 | 7.5 | 8.4 | 11.1 |
| shadow | 5.5 | 2.1 | 5.2 | 1.2 | 5.5 | 1.2 | 6.6 | 2.9 |
| occlusion pass | 7.0 | 4.7 | 6.7 | 6.1 | 4.7 | 4.2 | 9.4 | 3.8 |
| grade + bloom | 6.1 | 2.7 | 4.4 | 2.1 | 4.1 | 1.8 | 5.8 | 2.9 |
| draw calls, scene / shadow / occlusion | 578 / 330 / 214 | 497 / 240 / 6 | 398 / 245 / 118 | 225 / 87 / 6 | 315 / 148 / 104 | 152 / 54 / 6 | 659 / 373 / 239 | 478 / 182 / 6 |
| triangles, scene / shadow (millions) | 5.96 / 5.86 | 2.46 / 1.50 | 4.23 / 4.36 | 1.43 / 0.83 | 3.58 / 3.16 | 0.67 / 0.36 | 5.93 / 5.95 | 2.12 / 1.20 |
| main thread, ms a frame | 16.7 | 8.9 | 12.2 | 6.3 | 9.1 | 4.9 | 23.9 | 16.2 |

The grade's and the occlusion pass's readings moving with switches that do not touch them (the grade halves)
says the passes are not read apart cleanly: a pass's query also waits on what was queued before it. Trust the
frame's total and the counts over any one row. An earlier sitting of the same after-build read 21.5, 18.4,
17.2 and 23.9 ms, and 11.4 ms of main thread on the drive (other traffic).

Read honestly: the frame's GPU total is down by a fifth to a third, the main thread's share by a third to a
half, the shadow pass is a third of what it was. The scene's own reading is higher after, in every view; it is
not explained. **Whether the piece holds 60 frames a second is not measured at all:** every figure here is GPU
time from a hidden pane with stepped frames, and no frame interval on a visible window was recorded
(`__milano.bench({ live: true })` is there for it, and needs the pane on screen). 16 to 23 ms of GPU time
against a 16.7 ms frame says it does not yet, at the full tier, on this card.

**Proofs.**
- Culling changes nothing that is seen, at a held moment: with occlusion, frustum and casters on against off,
  0 pixels differ at A, S, H, M, Z and D (tolerance 6 of 255; grain off, time held). Across five such runs a
  view now and then gave 2 to 9 pixels of small difference (H once, S, M and Z once, D once) and 0 on the next
  run; not explained (the order of blended copies inside an instanced mesh changes with culling and is a
  candidate).
- The allowances: after a take, the camera moved by just under what makes the view take again (0.6 and 0.3 m
  on the plan, 0.35 m up, 2.9 degrees round; the view confirmed unchanged) and the picture drawn from the old
  answers, against culling off from the same place: 0 pixels at all six views. Levels of detail are held fixed
  for this (`CULL.proof`), since a tree changing level between two sorts is not what is under test.
- Along a drive (30 s from A, 196 m, a sample every 20 frames, each frame as it was drawn against the same
  moment with culling off, levels held): 74 of 90 samples identical; 16 differ by 1 to 44 pixels of 1.67
  million. What those pixels are was not found. A first version of this test showed a parked car missing at the
  far end of a row in three samples: the parked cars are re-picked twice a second, so the two pictures held
  different cars; with the pick made every frame for the test, those went. The drive had no sharp corner in it.
- On the way three faults were found by that comparison and fixed: chimneys tested from the ground instead of
  from their roofs, parked cars picked from a different set, a sparse list in the horizon.
- The order switch is not pixel-identical (one-pixel lines where a wall's foot meets the pavement: S 390 pixels,
  D 38, M 10, H 3, A and Z 0), which is one reason it is off.
- Ground hashes after the last edit: position `d74760a1`, index `eaa162e0`, surface ids `a3712e06`, colour
  `2bc6fcb5`, asphalt outline `9b68628c`, as before the first (read with the flag at `e19d1e0` and without it on
  the last commit of the sitting). The outline's hash, which pass 7 could not
  reproduce, is FNV-1a over the bytes of `Int32Array.from(build.asphalt.coords)`.
- Nothing off limits was edited. The worker's change (`buildingsNext.ts`, `build.worker.ts`) adds the wall list
  and a cell-size parameter; no drivable vertex moved. Without `?v=next` every switch is off, there is no view, no cell stream and no frame statistics (read from the
  running page), and the classic look is as it was (`review/c2-classic-check.jpg` beside `r1-classic-check.jpg`,
  looked at; not the same view, so not compared pixel by pixel).

**The trees** (the generator was re-run by a second session, commits `1159b36` to `611b2a1`): limbs in straight
lengths with elbows, stems close to plumb at 60 to 81 cm, leaves above 5.8 m on the road side, bark painted as
flakes in four sizes, wood triangles down by a third (near) and a half (mid), impostors baked. In the app
(`c1-a.jpg`, `c1-t.jpg`) the avenue reads as planes for the first time. The session advised removing the bark
softening in `planeTrees.ts`; tried and put back: without it the bark is dark camouflage at A.

Still wrong, not seen or not verified:
- **Next cuts**, none of them ordered by proof: the near cars' draw calls (a model is 15 to 21 materials and
  four wheel sets; one baked atlas a car, made in Blender, would be two draws); the ground's seven layers a
  cell merged where their order allows; the occlusion pass at half resolution; and first of all the scene
  pass's floor with everything hidden and a frame-interval run on a visible window, so the next cut is chosen
  by a number.
- No fades. Relief still appears at 300 m, props at their radius, and tree levels switch at 34 and 100 m with
  no cross-fade; the flat car copy takes over at 40 and 60 m with a visible change of surface if looked for.
  Nothing was watched in motion: every claim about pops is from stills and counters.
- Shadows: one 4096 map as before, not cascaded, redrawn every frame. Only its casters were cut.
- Relief impostors, the marking layer on the lanes as driven, bus lanes and 30 km/h streets: not started.
- `c1-far.jpg`: from 100 m and more the crowns' sunlit side breaks into white speckle (the leaf cards' lit-pane
  term on the far copies), and the held city's edge shows as a grey band under the sky from high up.
- The far car copy's shading is blotchy within about 30 m (`c1-a-flatcars.jpg`, the white Prius): it is used
  from 24 m now, not checked closer than that again.
- `c1-m-before.jpg` shows M's right-hand facade in sun; every M frame since, with culling and with `?cull=0`,
  shows it in shade (mean of a facade crop 137 against 98 and 103). The sun's direction says shade is right
  (the wall faces away from it). Why the first frame differs is not explained.
- Park and single street trees (the `Forest`) are sorted by the view but keep their old shadow rule; their
  impostors are not used. In the city view tree shadows near the centre are dropped.
- Load time is up again (the wall list, the view's entries, two more atlases): not measured. A reload in a
  hidden pane hangs the page; every load in this sitting was a new tab.
- The other looks, night and `?wet` were not looked at.
- The measurements were taken on the main session, not in a separate measuring session.

**On screen (2026-12-10, after the sitting).** `tools/perf/live-bench.mjs` opens one fresh-profile Chrome window
on the desktop (vsync on, viewport 1891 x 884, 1x, the 165 Hz display), loads the page once and runs
`__milano.bench({ live: true })`: real frame intervals, the page visible and focused throughout. Two loads, culling
on (`?v=next`) and fully off (`?v=next&cull=0`), a few minutes apart. Frame interval in ms; fps at the median.

| | A | M | H | drive from A, 20 s |
|---|---|---|---|---|
| culling off: median / 95th / worst | 16.8 / 25.9 / 34.3 (60 fps) | 18.3 / 28.1 / 53.8 (55) | 12.7 / 19.7 / 37.3 (79) | 26.6 / 47.5 / 68.9 (38) |
| culling on: median / 95th / worst | 9.7 / 16.3 / 22.4 (103 fps) | 6.4 / 9.3 / 12.6 (156) | 6.2 / 13.3 / 22.8 (161) | 15.3 / 28.0 / 65.6 (65) |
| frames over 20 ms, off / on | 138 of 582 / 3 of 998 | 192 / 0 | 34 / 3 | 584 of 709 / 292 of 1200 |
| main thread draw, off / on | 16.3 / 9.3 | 17.3 / 5.5 | 12.0 / 4.5 | 22.9 / 12.4 |

- Held, the culled city is well over 60 everywhere. **The drive is not:** its median is 65 fps, but a quarter of
  its frames take more than 20 ms, 23 more than 34 ms, and the worst 66 ms. Those are hitches while driving.
- The scene's floor (stepped, A): everything but the lights hidden leaves 3.2 ms of GPU a frame (scene 1.0,
  shadow 0.6, occlusion pass 0.6, the rest the full-screen passes) and 1.8 ms of draw on the main thread, against
  10.1 and 8.2 with everything drawn.
- **A load hung.** The first load with culling on never reached `ready`: the page's renderer ran a full core for
  18 minutes at 741 MB and was stopped. The next two loads came up in 31 and 28 s. Not explained. With the earlier
  hang after a reload in a hidden pane, that is twice.
- Switching the culling off and on again at runtime is not a fair test: after the switch back on the stream
  showed all 118 cells, and the run read 850 m of travel while held. Those rows are not used. One later run read
  the page as hidden (no frames).

Hand-off (the sitting stopped here because its context was long), in order:
1. The two numbers that choose the next cut: `__milano.trial` with everything hidden (the scene's floor), and
   `__milano.bench({ live: true })` with the pane on screen (frame intervals; ask the owner or the coordinator to
   have the window visible). Loads: always a new tab, never a reload; check 6 GB of commit headroom first.
2. Cars in Blender (`tools/blender/modern_cars.py`): one baked atlas a car so every level is two draws, a far
   copy under 2,500 triangles. Then the ground's layers merged per cell.
3. Fades: a dithered cross-fade between tree levels and into the impostor, relief and props faded in by distance.
4. The trees' remaining faults: the white speckle on far crowns (`c1-far.jpg`), bark paler high up (a height or
   radius mix in `planeTrees.ts`), a row tree scaled under 0.95 hangs its leaves under 5.5 m (clamp the row scale
   in `avenueTrees.ts`), `LAMP_CLEAR` reasoned from a 3 m fork that is now 3.9 to 4.6 m.
5. The marking layer on the lanes as driven, bus lanes (flag bits 512, 1024) and 30 km/h streets (bits 16 to 23);
   relief impostors; then 9.4h's and 9.4i's lists. None of these was started.

### 9.4k Pass 8 (2026-12-10): the load that hung, the drive's hitches, culling in motion, fades, the trees

The owner: "The world is still ugly, chunk streaming isn't on, performance is poor, graphics are still horrible."
This pass takes the performance faults in order, one milestone at a time. Everything stays behind `?v=next`.

**1. The load that never became ready: found, fixed.**

- *The cause.* The page's loop takes each frame's time from the browser (`requestAnimationFrame`'s argument: when
  the browser began the frame) and compares it with a clock read at the end of the start (`performance.now()`).
  The start is one task of four to six seconds. When the browser had already begun a frame during it, the first
  frame arrives with a time *older* than the clock: the step was minus 3.9 s. The camera rig eases with
  `1 - exp(-rate * dt)`; with a negative step that is a large negative number, and one update took the camera's
  distance from 1,900 m to 1.7e144 m. The horizon then walks its 100 m grid from `camera - reach` to
  `camera + reach`, and at 1e144 adding one changes nothing: the walk never ends. The page spins a core and
  never reaches the warm-up frame. Read from a hung load's own marks: `frame time 6845, clock 10732, last 10726`,
  then `dt -3.88, camera 1.13e+144, 1.07e+144, -6.2e+143`, and nothing after.
- *Why only sometimes.* It needs a frame to be delivered between the end of the start and the warm-up (a 30 ms
  timer). A hidden pane delivers none, which is why most loads there came up; a window on screen, or a tab just
  fronted, often does. In this sitting a fronted tab met the condition in five loads of nine on the fixed build, and in three of four before the fix.
- *The fix* (`e19d1e0`). The loop's step is never negative (`main.ts`); the camera rig takes a step that is not
  positive as none (`cameraRig.ts`); the horizon takes a camera that is nowhere (beyond 1,000 km, or not a
  number) as "hide nothing" and returns (`cull.ts`), so no input can make that walk endless again.
- *Load marks* (`src/loadMarks.ts`). Every stage of the start is marked as it is reached: each worker stage,
  each awaited file, the blocks of the start (view, city, world with its seed, traffic, furniture, tree rows,
  first trip), the first frame and what is in it, each step of the warm-up, `ready`. They are kept on the page
  (`window.__loadMarks`, and the performance timeline as `load:<stage>`), and on the dev server each is sent out
  of the thread at once (`navigator.sendBeacon` to `/__mark`, appended to `review/load-marks.log`), so a page
  that no longer answers has its last stage on disk. Checked: a mark sent just before a four-second busy loop
  was in the file four seconds before the loop ended. Uncaught errors, unhandled rejections (the start runs
  inside an async handler: a throw there was silent) and worker errors are marked with their stacks.
  `?seed=N` replays a start with the simulation's seed (it is in the `boot: world` mark).
- *Ruled out.* The simulation's seed (the world is seeded from the clock): `tools/perf/seed-sweep.ts` built the
  world as the app does and ran its first four seconds for seeds 0 to 699; all returned (0.9 to 2 s each, one at
  12 s while a page was loading beside it).
- *Proof.* Three loads on the old build with a frame before the warm-up: all three hung at the same mark. The
  same condition on the fixed build (`frame time 8813, clock 13368`): step 0, ready. Then ten fresh loads in a
  row, each a new tab in the Browser pane at 1891 x 884, never a reload; all ten ready, no error marks. Time
  from navigation to the `ready` mark: 10.8, 18.2, 11.4, 10.8, 10.2, 10.8, 10.3, 18.7, 18.7, 18.6 s. Five of the
  ten met the old hang's condition (their first frame was timed 2.4 to 3.3 s before the clock). The 18 s loads
  are the ones where the worker took 10.8 s instead of about 5 (two of them with a tab just closed beside them);
  why the worker's time doubles was not looked into.
- *Not verified.* No load was made in a visible Chrome window (the coordinator's harness does that): the pane
  was hidden throughout. The earlier hang "after a reload in a hidden pane" was not replayed, since reloads are
  not allowed here; the same fault explains it (a frame queued across the reload) but that is inference. Load
  time itself was not worked on: 10 to 19 s here, of which the worker is 5 to 11 s and the start 5 s.

**2. The drive's long frames: what they are, what was spread. Not yet measured on screen.**

- *How it was read.* The frame's main-thread time is now cut by part in every record (`frameStats.ts`, `main.ts`:
  simulation, cars, the view's take, park trees, rows, relief, cell stream, probe, props, draw, read-outs), with
  what changed since the frame before (programs compiled, geometries and textures taken up, sorts, horizon
  takes, cells handed over). `__milano.bench` returns the longest frames with that breakdown (`worst`) and the
  median / 95th / 99th / largest of each part (`spread`), stepped or live. Read on a stepped drive from A (20 s,
  189 m, the pane hidden, 1891 x 884): these are main-thread milliseconds for diagnosis, not frame rates.
- *What the long frames were* (before any change, a quiet machine): the whole frame 10.6 / 17.3 / 20.5 / 25.8 ms
  (median / 95th / 99th / worst), of which draw 9.0 / 13.0 / 15.2 / 19.6.
  - About once a metre the view was taken again (2 to 3 ms: the horizon and 1,745 entries), and in the same frame
    the park trees (1.3 ms), the props (1.1 ms) and the parked cars were sorted, and every one of their instance
    buffers was sent to the card whole: buffers sized for every tree, chimney and lamp in the city, megabytes a
    sort. Those frames drew in 13 to 19 ms against 9.
  - The car fleets flagged every instance buffer of every part of every model every frame: about 250 buffers
    sent whole, cars in them or not.
  - A face of the reflection probe: 3 to 6 ms, sometimes on a sort frame.
  - The read-outs (speed, street, the network drawing): 1.0 to 1.5 ms when they run.
  - The simulation's steps: median 0.8, 95th 1.8, 99th 5.5, worst 9.6 ms (a second run on a busy machine: 99th
    6.3, worst 13.9). A step is a thirtieth of a second, so at most one falls in a frame at 60 frames a second and
    one in every five or six at 165. `src/sim` is not this pass's to edit: handed to the coordinator.
  - Not a cause: no shader program and no texture was first met during the drive (the warm-up frame at load
    covers them); eight geometries were (cells and relief handed over, one a time).
  - Garbage: the heap figure the browser gives is too coarse to cut by part (a first read-out that tried was
    removed); it fell 84 times in 1,200 frames, about two collections a second.
- *Built.*
  - **Only the copies in use are sent** (`instanceUpload.ts`): every sorter (park trees, rows, props, parked
    cars, traffic, trams, headlight pools, signal lamps) sends the first `count` copies of a buffer, and nothing
    for none. The copies are written without a typed-array view per copy (thousands of small objects a sort).
  - **One piece of work a frame.** The view is taken in one frame; the park trees follow in the next, the props
    in the one after, the parked cars in the third (`View.due`). A probe face, a cell's upload and the read-outs
    wait for a frame more than three after a take (the stream hands over one cell a frame, not two). So that a
    follower three frames late still draws everything in sight, the allowance every test carries went from 1.5
    to 2 m with the take still at 1.05 m of travel, and the frustum the copies are tested against opens by 7
    degrees a side in place of 5 (it is sorted again at 3).
    The waiting is bounded: a follower goes at once when the camera has travelled half a metre since the take
    (so its lag cannot use up the allowance at speed or at a low frame rate), and the work that waits for a quiet
    frame waits eight frames at most. From 400 m up (the opening descent, the city view) none of it applies: the
    whole city is coming in, two cells a frame as before.
  - **Nothing built in the frame loop for the marks or the read-out.** The load marks' notes are composed in the
    first frame only; the per-part times and counters are taken only while a measurement records.
  - **The view asks less.** Walls no longer than twice the allowance are never entered (they were narrowed to
    nothing from anywhere); cells the stream does not hold are not tested until it hands them over.
  - **Car shadows from one mesh a model.** With the culling on, every car's shadow is cast by a stand-in drawn
    into the shadow map only (the far copy merged, wheels and all: one draw a model), and the visible copies
    cast nothing. Shadow pass at M: 70 calls (87 in 9.4j's table).
- *Untouched:* the worker and every ground file, so the ground hashes of 9.4j stand (not re-read). The range
  uploads and the frame read-out also run under `?cull=0`, so an on/off comparison's baseline moves with them.
- *Proof that the spreading hides nothing:* `__milano.abDrive` from A, 20 s, a sample every 20 frames, each frame
  as drawn against the same moment with culling off: 49 of 60 identical, 11 differ by 1 to 30 pixels of 1.67
  million; before this pass it was 74 of 90 and 1 to 44 pixels. The same class of small difference, still not
  explained, no corner in it yet (item 3).
- *Frames looked at:* `review/k1-a.jpg`, `k1-t.jpg` (cars close, their shadows from the stand-ins: nothing
  missing, no stripes on the bodies; both are mostly in tree shade, so a car in open sun at close range was not
  judged), `k1-classic-check.jpg` (the classic look, without the flag: trees, props and cars all there).
- *After the last commit (`b2b79a1`), one load:* the opening as the app plays it (no view placed): the descent
  ran to the chase view, the stream went from 56 cells held to 67 with 9 freed on the way, the read-outs ran, no
  error marks; `review/k2-descent.jpg` is the frame at its end (looked at: the street whole, a white and a grey
  parked car in open sun with clean bodies and their shadows under them). No frame from the middle of the
  descent was saved. On a stepped drive from A the instance buffers sent came to 14 KB a frame in 74 calls
  (counted by wrapping `bufferSubData` in the page); the same count was not taken before the change, where by
  construction each sort sent every buffer whole. Draw calls on that stretch: about 610 a frame against 780.
  The simulation in that run: 0.9 / 2.4 / 10.0 / 14.7 ms (median / 95th / 99th / worst), machine not quiet.
- *Not verified, plainly.* Whether any of this moved the drive on screen. After the changes every stepped run
  was on a machine busy with other work (draw read 10 to 15 ms at the median against 9 before), so there is no
  clean after-number at all, not even a main-thread one; in those runs the longest frames no longer carried a
  sort, its followers and a probe face together. The target (95th percentile at or under 16.7 ms, under 2% of
  frames over 20 ms) is the coordinator's live run to read.
- *What the live run will most likely still show.* The drive's median is bound by draw calls, not by hitches:
  about 860 a frame on this stretch (scene 517, shadow 181 before the stand-ins), 9 ms of main thread at rest.
  On a 165 Hz display a frame that misses 12.1 ms lands on 18.2, so the target needs the whole frame under 12 ms
  nineteen times in twenty. By kind at A: parked cars 90 calls, traffic 35, the hero 35, trams 28, the ground's
  layers 187 (street 29, pavements 75, kerbs and gutters 57, road strips 26), house fronts and relief 26, trees
  47. The next cuts by those counts: the ground's seven layers a cell merged where their order allows; one atlas
  a car (two draws a level, in Blender); the hero's 35 materials merged.

**The live run on `b2b79a1` (coordinator, 2026-12-10).** `tools/perf/live-bench.mjs` with
`tools/perf/jobs-drive.json`: one visible Chrome window, 1891 x 884, 165 Hz, the machine at 22 to 28% CPU from
other work (`review/live-k2.json`). Frame interval in ms, median / 95th / 99th / worst, and frames over 20 ms of
1,200:

| | median / 95th / 99th / worst | over 20 ms | fps at the median |
|---|---|---|---|
| drive from A, first | 10.4 / 14.8 / 17.9 / 20.6 | 2 | 96 |
| drive from A, second | 9.8 / 14.8 / 18.4 / 29.6 | 4 | 102 |
| drive from M | 6.5 / 9.6 / 13.1 / 15.7 | 0 | 154 |
| A held | 7.6 / 10.0 / 11.3 / 13.2 | 0 | 132 |
| M held, H held | 6.1 / 7.3 and 7.2 / 8.2 and 11.8 / 9.3 and 13.5 | 0 | 164 |

- Against the first on-screen run (§9.4j): the drive from A went from 15.3 / 28.0 / 40.6 / 65.6 with 292 frames
  over 20 ms to the rows above. The hitches are gone as a class; the brief's target (95th at or under 16.7 ms,
  under 2% over 20 ms) is met.
- Not met: a frame that holds two vblanks on this display (12.1 ms) nineteen times in twenty. On the drive from A
  the 95th is 14.8. The longest frames are of two kinds: the simulation's step (8 to 13 ms in the worst frames,
  its spread 1.3 to 1.5 at the 95th, 2.4 to 5.5 at the 99th) and draw (11.5 at the 95th, 15.9 worst, at 700 to
  870 calls). The probe face adds 3 to 5 ms when it runs.
- Main thread at the median on the drive: draw 8.2, frame 9.4; GPU 6.8. The drive is bound by the main thread.

**Hand-off (the sitting stopped after item 2 because its context was long), in order:**
1. The coordinator's live run of the drive on `b2b79a1` or later, on a quiet machine; the bench result carries
   `worst` and `spread`, so if the target is missed the frames say where. If it is missed by the median (draw
   calls), the cuts are in item 2's last paragraph, the ground's layers first; if by single frames, read `worst`:
   the simulation's steps (99th percentile 5.5 to 10 ms, worst 9.6 to 14.7) are the coordinator's.
2. Item 3, culling in motion: `__milano.abDrive` through a sharp corner and a junction turn (it needs a start
   and a route with both; `?at=` and `world.goTo`, or a new named view). The staggered sorters and the 2 m
   allowance are what it now tests. The 1 to 44 pixel differences on the straight are still not explained.
3. Item 4, fades (dithered cross-fade between tree levels and into the impostor; relief, props and the flat car
   copy by distance), judged on a contact sheet of a drive. Not started.
4. Item 5, the trees' faults (far-crown speckle, bark pale high up, row scale under 0.95, `LAMP_CLEAR`). Not started.
5. Load time: the worker is 5 to 11 s and the start another 5 s in one task (`review/load-marks.log` has every
   stage of every load). Splitting the start across frames would also end the long first task.
6. Then, as briefed: the marking layer on the lanes as driven, bus lanes (bits 512, 1024) and 30 km/h streets
   (bits 16 to 23), relief impostors, cars in Blender (the counts in item 2 point there: 160 of the scene's 517
   calls at A are cars).

### 9.4l The look, first sitting in the app (2026-12-10): values, the ground on packed arrays, decals

The audit, references and plan are in `design/LOOK-PLAN.md`. Everything here is behind `?v=next` and behind its
own switch, `?lw=values,setts,tarmac,paving,decals` (any of them, or `all`; `src/render/look/lookKit.ts`).
Without a switch nothing changes and the array loader is not even fetched. (`?look=` was taken: it names a
lighting look.)

Frames (1891 x 884). Opened at full size: `review/v0-a-sep.jpg`, `v0-t-sep.jpg` (the separation sheets), `v1-t.jpg`,
`v1-h.jpg`, `v2-s.jpg`, `v2-top-z.jpg`, and the two comparison sheets `v2-sheet-atz.jpg` (A, T, Z) and
`v2-sheet-shm.jpg` (S, H, M): before, values only, values and ground, left to right. Seen only inside those
sheets at a third of their size: `v0-*`, `v1-*`, `v2-*` for a, t, z, s, h, m (for M the before is `c1-m.jpg`).
Earlier takes of `v1-s`, `v1-a`, `v2-a`, `v2-z`, `v2-m` were opened at full size before the last tuning; the
files of those names now hold the final take. `v0-s-sep`, `v0-z-sep`, `v0-h-sep` were measured, not opened.

**What made the street black: the grade, not the lights.** Cards of known albedo (0.18 and 0.9) were laid on the
road beside the car and the same moment drawn four ways: as it was, with the grade at identity, with the tone
curve linear as well, and with the air and bloom off too. Display values, mean of a patch, read from the files:

| At T, all in shade | 18% card | tarmac | yellow front | cream front |
|---|---|---|---|---|
| as it was | 42,44,41 | 15,15,13 | 46,42,31 | 117,109,90 |
| grade off | 93,95,94 | 69,71,68 | 93,89,80 | 133,129,120 |
| grade off, linear | 82,84,83 | 62,64,61 | 83,81,72 | 124,120,108 |
| and air off | 76,80,79 | 57,59,58 | 73,70,64 | 118,114,103 |

The grade alone took the shaded tarmac from 6% of the display's linear range to half a percent. AgX against a
linear curve changes little; the air adds a thin veil. With everything off the card reads 0.076 in shade and
0.22 to 0.26 in sun (A, H): the lights give a sun to shade step near three to one and expose an 18% card in
sun at about a quarter, which is sound. So the hemisphere light and the two lifts LOOK-PLAN meant to replace
were left alone: the measurement did not ask for it. The cause is in `GradeEffect` (`looks.ts`): its contrast
is a line through 0.5 of the linear display value, which is three quarters of the way up the range as the eye
reads it, so everything darker than a sunlit wall was pushed toward zero, one channel at a time (blue first:
the warm cast, the orange setts, the khaki pavements were this too; the cards in shade are neutral without it).

**Built.**
- `values`: for `sera` and `vespro` the contrast is a curve in the display's own scale about a pivot near
  mid-grey (0.43), taken on the brightest channel with the colour scaled along it; contrast 1.5, saturation
  1.15, gain 1.18, no added warmth; the sun a little less orange (`ffe2c0`, `ffdcb4`). No draw call, no
  texture, no sampler; the full-screen pass it lives in was already there.
- `setts`: porphyry cubes from the packed ground array at their true size (one repeat 1.45 m, against a
  country cobble laid at 3.3 m), fields relaid in greyer cubes with the border following the stones' relief,
  the field's mean hue taken far off (one repeat's red cubes otherwise gather into a grid of rusty spots).
  Laid plainly: a fan is a repeating pattern, and patches of it at other offsets would break the arcs.
- `tarmac`: the fine set for grain, the cracked grey set on old sections on a hexagon lattice of offsets (laid
  plainly, its cracks repeated every 3 m and could be followed from above), tone a car to a junction wide from
  the cracked set laid 11 m across. Colour still from the binder constant.
- `paving`: raised pavements in the photographed poured asphalt on the lattice; kerbs and pavement edges in
  the photographed granite, mid-grey where they were near white (albedo 0.47 to 0.33), a joint a metre, a
  darker foot; squares in long granite slabs; yard concrete from its set.
- `decals`: in the road layer the drawn lids become four photographed covers, the kerb drains a photographed
  grate, and here and there the tarmac is broken through in a wheel path. Colour and coverage only: the layer
  has no normal of its own.
- The texture build levels each repeating picture's own broad patches (`flat` in `build-textures.mjs`), so a
  field of repeats shows no grid of smudges.
- Two faults met on the way: the tree impostor's vertex shader named a matrix `im`, as the renderer does, and
  failed to compile under the `afternoon` look (renamed); parked cars kept the one-mesh copy chosen from 40 m
  when the opening descent brought the camera to 20 m (`review/k2-descent.jpg`: the grey Punto): their detail
  is chosen again once the camera has swept 12 m (`parkedCars.ts`). The second is reasoned from the code and
  was not seen in a descent.

**Cost, by construction and by count, none of it timed** (the coordinator times it on the live bench):
- Draw calls: no mesh was added by any switch.
- Samplers: with every switch on, the program with the most active samplers in the whole scene has 9 (a wall);
  the device's limit read 16. Counted after the frames were drawn.
- Fetches a fragment, counted in the source: setts 7 before, 4 now. Tarmac 9 before, 9 now (2 fine, 6 cracked
  on the lattice, 1 wide). Raised pavement 5 before, 7 now. Kerb 0 before, 2 now. Slabs 3 before, 3 now. A lid
  or a grate: 1 inside its rectangle, none outside it.
- Texture memory, computed: the three arrays in use are 28 + 6.3 MB as BC7 (the device has it); the JPEG sets
  they stand in for are still loaded while the old branches remain, so today the total is up, not down.
- Download: 22 MB for the ground pair and 3.3 MB for the decals come in addition to what was fetched before.
- Load: every load of this sitting came up; none was timed.

**Still wrong, or not known.**
- The picture is now readable and neutral, and it is also paler and cooler than the frames the owner liked for
  their low warm light (p5, p6). Whether the pivot grade keeps enough of that is his call; `v2-sheet-atz.jpg`
  shows it side by side.
- H, toward the sun, is milky: the air's glow and the roadway's mirror term over a now lighter road.
- From straight above at Z a pale wedge two metres long lies on the roadway behind the car
  (`v2-top-z.jpg`, right of centre, low). It stays put when the car moves. Not identified.
- Decals were seen from above only (one round cover, one square one, two grates): from the driving camera none
  was found in a frame. The breaks were not found in any frame. The covers' foreign lettering was therefore not
  judged either.
- Roofs went pale pink with the new grade (M); the walls' ageing shows more than before but was not touched.
- Tram streets, the masselli, the lawn, gravel paths, the granite strips and the tram bed's stone still run on
  the old branches. The old photo sets cannot be dropped until they do not.
- `fog`, `afternoon`, `blue` and night keep the old grade; night was not looked at with anything here.
- Nothing was watched in motion: shimmer of setts and cracks at speed, and the lattice's seams, are untested.
- The viewport setting of the review pane is dropped between sittings: two trial frames came out at 1024 x 768
  before it was set again. Every frame named above is 1891 x 884.

### 9.4m The look, second sitting (2026-12-10): the hot light back, the crush still gone

The owner on the sheets of 9.4l: "It lost that sweet hot look." He wants the warm, low, sun-baked picture of
the earlier frames (`c1-a`, `c1-t`, `p5-A`, `p6b-A`, the left column of the v2 sheets), not a neutral one.
Behind `?v=next&lw=hot` (it wins over `values`, so `?lw=all` now gives it; `values` is kept as it was for
comparison). `?lw=hotb` is a second take, by name only.

**Why 9.4l went pale.** Undoing its sun colour would not have been enough. The old warmth setting was 0.01:
the heat of the old picture was the old contrast line working on each channel, which pushed blue down first
and so deepened every warm tone under a sunlit wall. 9.4l's curve is taken on the brightest channel with the
colour scaled along it: that holds the hue, and with the crush it took the depth of colour away. It also
exposed higher (gain 1.18 about a pivot of 0.43), which put shaded tarmac at 67 to 81 of 255.

**Built (`looks.ts`, `lookKit.ts`).**
- `hot`: the same pivot curve, in the display's own scale, taken on each channel (`chan` 1), about a pivot of
  0.5, contrast 1.9, from a lower exposure (gain 0.78), saturation 1.3, warmth 0.012, the bright end balanced
  a little warm (1.02, 1, 0.97). A power about the pivot reaches zero only at zero, so nothing is cut: the
  fix of the crush stays. The sun is the golden one again (`ffd9ae`, `ffc890`), the bounce from the ground a
  little warmer (`8a7a66` for `80786c`), the air thinner (0.00035 a metre for 0.0006), which is what cleared H.
- `hotb`: the hue held along the curve as in 9.4l (`chan` 0), the warmth from balance (0.045) and saturation
  (1.5) alone. Same exposure, pivot, contrast, sun, bounce and air.
- The grade gained three uniforms (`uChan`, `uShade`, `uLight`); with their defaults the `values` path computes
  what it did, and without a switch the older branch runs untouched. `uShade` (a balance of the dark end) is
  wired and unused: leaning the darks cool was tried and dropped.
- The ground textures of 9.4l were not changed: under this light they were looked at (below) and left.

**Frames** (1891 x 884, each set from a fresh load of its own; the cars parked and passing differ from load to
load). Sheets, opened at full size: `review/h-sheet-atz.jpg` (A, T, Z) and `review/h-sheet-shm.jpg` (S, H, M):
before | the last sitting | hot | hot, second take. Single frames: `h0-*` before (no switch), `h1-*` the last
sitting (`values,setts,tarmac,paving,decals`), `h-*` hot, `hb-*` the second take, for a, t, s, h, m, z. The six
`h-*` frames were opened at full size in the take before the last (the dark-end lean still on; the patch
values moved by three units at most when it was dropped) and in the sheets after; `h0-*`, `h1-*`, `hb-*` were
seen in the sheets only, at a third of their size.

Display values, mean of a patch, read from the files (r,g,b and red over blue):

| Patch | before | last sitting | hot | second take |
|---|---|---|---|---|
| T, tarmac in shade | 17,16,14 | 67,71,70 | 29,31,27 | 31,31,28 |
| A, tarmac in shade | 30,27,24 | 81,83,80 | 35,36,31 | 37,37,32 |
| A, tarmac in sun | 157,136,109 | 198,186,171 | 162,133,97 | 170,146,115 |
| A, yellow front in sun | 99,79,36 (2.75) | 136,128,109 (1.25) | 91,72,44 (2.07) | 98,83,56 (1.75) |
| T, cream front in shade | 130,115,94 (1.38) | 158,154,144 (1.10) | 113,101,79 (1.43) | 120,109,91 (1.32) |
| Z, front in sun | 179,149,110 (1.63) | 206,186,161 (1.28) | 180,143,91 (1.98) | 187,148,100 (1.87) |
| S, setts in sun | 129,79,24 (5.38) | 149,129,111 (1.34) | 109,66,36 (3.03) | 117,86,56 (2.09) |
| S, setts in shade | 47,35,22 | 78,75,69 | 39,31,22 | 43,36,28 |
| M, roof | 152,89,43 (3.53) | 190,148,123 (1.54) | 161,86,43 (3.74) | 172,111,65 (2.65) |
| H, far air | 143,124,100 | 180,168,153 | 141,116,86 | 148,127,100 |

**The pick: `hot`.** It puts the roofs back at the old terracotta (161,86,43 against 152,89,43; the second
take leaves them orange-pink at 172,111,65), the fronts at the old depth of ochre, and the red car red (the
second take turns it orange). Shaded tarmac sits at about twice the old display value with no channel near
zero, and its cracks, patches and the setts' joints read in the shade (`h-t`, `h-z`, `h-s`), where the old
frames had a black slab. The second take is the cleaner, yellower picture and the safer one for skin-pale
creams; it is shown because it is credible, not because it is closer to what he liked.

**Cost, by construction, none of it timed.** No draw call, no sampler, no texture, no fetch, no download. In
the full-screen grade pass that was already there: three vector powers and a smoothstep a pixel more than
`values`. The coordinator times `?lw=hot` against `?lw=values` on the live bench.

**Still wrong, or not known.**
- Tarmac in the trees' shade is neutral to faintly olive (35,36,31), not warm: the light there is what the
  crowns pass. Left alone.
- The setts in sun are a red-brown (109,66,36): half as orange as before, redder than porphyry is. If he finds
  them too rusty, the layer's `keep` of its own hue is the knob, not the grade.
- The roofs' tile pattern still aliases from M's height, and the shops' rooms are still blocks of colour:
  both were there before and the deeper contrast shows them more.
- H is clear and golden to the vanishing point; the sky right at the sun is white there.
- Night, `fog`, `afternoon` and `blue` were not looked at with these switches. The balance uniforms fade out
  toward night by construction; no night frame was taken.
- While tuning in one tab, the shade read warmer than in the fresh loads (something taken once at load, the
  sky's panorama or the first environment, kept the first take's colours). Every number above is from fresh
  loads; a look changed while the page runs is not to be trusted for colour.
- Nothing was watched in motion. The pale wedge at Z from above (9.4l) was not looked for again.
- Not done this sitting: the walls' grime and render, decals from the driving camera, motion.

**Second milestone of the sitting: the rest of the ground on the packed array.** Switches `stone` and `park`
(both in `?lw=all`); two notes on `hot` from the coordinator answered in the materials, not in the grade.
- `stone`: the masselli streets, the granite strips and the tram bed's blocks take their grain from the
  photographed granite (layer 9, read once, turned off the axes); layout, joints and tones stay drawn. The
  masselli's drawn pink and blue blocks read as coloured brick under the warm light and are held to 45% of
  their colour.
- `park`: the lawn and the park paths from two new layers, `lawn_worn` (Poly Haven sparse_grass) and
  `gravel_path` (gravelly_sand), both CC0, on the lattice of offsets; their colour stays the palette's. Their
  repeat (2 m) was not read from the source: an estimate.
- With `setts`, `tarmac` and `paving` on, the three older street sets and the pavement's set are no longer
  fetched (flat stand-ins take their slots; no drawn branch reads them). Read from the page's own list of
  requests: the only JPEG sets left are the wall plaster and the roof tiles.
- Under `hot`: the setts' field is pulled toward porphyry's grey-violet brown, and that is only partly met. In
  sun at S they went 109,66,36 (red over blue 3.03) to 100,66,39 (2.56), in shade 1.77 to 1.33; a pull half as
  strong had given the same in sun, so the material's knob is spent. In the same sun a zebra's white paint
  reads 148,117,81 (1.83) and a white front 154,131,92 (1.67): what is left is vespro's orange sun through
  the per-channel curve, and bringing the setts nearer grey means the sun's colour or the curve, not the stone;
  the open
  sky's share on the street leans from green to red (`uSkyFill` 1.88, 1.56, 1.42), so tarmac in the trees' shade
  went from 35,36,31 to 39,33,26 at A and 29,31,27 to 32,28,24 at T.
- Frames (1891 x 884, `?lw=hot,setts,tarmac,paving,stone,park,decals`), opened at full size: `review/m2-lawn.jpg`
  (a masselli street, strips, the lawn, from above), `m2-bed.jpg` (the tram bed at H with setts between the
  tracks), `m2-a.jpg`, and `m2-s.jpg` in its first take. Two paths of the shader text edited here were not
  compiled: `?v=next` with no switch, and `hot` with the ground but without `stone` and `park` (the string the
  owner's frames and the bench used); the browser lock was held by another sitting. The `h-*` frames are
  superseded for the setts and the tarmac's shade by these. `m2-t`, `m2-h`, `m2-m`, `m2-z` were measured, not opened.
  `m2-a`, `m2-t`, `m2-z` and `m2-bed` hold the sky-share value set while the page ran; it is the value now in
  the source, not yet seen from a fresh load.
- Cost, counted, none timed. Draw calls: none added. Samplers: the fullest program still has 9. Fetches a
  fragment: masselli, strips and tram bed 0 before, 2 now; lawn 0 before, 6 now; every fragment of the footway
  kind, park path or not, 6 more than before (the lattice read is taken before the two are mixed). Texture memory, computed: the ground pair 27.9 to 33.5 MB as BC7 (12 layers); nine 1K JPEG maps of
  about 5.6 MB each with their mips are no longer created. Download: the ground pair 21.5 to 26.3 MB; 8.8 MB of
  JPEG no longer fetched.
- Not done or not known: a gravel path was not found in a frame; the lawn was seen from 26 m up only; the
  strips only at that height; nothing in motion. The world lead now owns kerb and walkway geometry, the air,
  sky, fog and lights: the air density `hot` sets in `looks.ts` stays as it is and is theirs to supersede.
- A load that hangs at "downloading the map 0%" on the review server is the dependency cache gone stale
  after another worker added a package: restart the server.

### 9.4n The world, first sitting (2026-12-10): kerb stones and dropped kerbs; a hand-off for sky, bounds, air, lights

The owner: "Fix the world too so everything is flawless (curbs, walkways, lights ecc) current world is too fake
still ... fix sky dome, bounds, fog ecc." Five milestones were set (kerbs and walkways, sky, bounds, air,
lights). This sitting did part of the first and stopped, its context long. Behind `?v=next` only; the dropped
kerbs also behind `?world=drops` (off by default: their worker time and one unexplained strip, below).

**Built (`src/city/pavement.ts`, two lines each in `roadMarks.ts` and `build.worker.ts`).**
- A kerb stone in section: a face that leans back 1 cm, an arris rounded over 3 cm (one bevel with the normals
  turning from the face to the top), a level top 30 cm deep. Along a curve neighbouring lengths share their
  normals (under 44 degrees between them), so a corner reads as turned stone, not as facets.
- Dropped kerbs: at each end of every zebra (7,448 ends; `RoadMarks.crossings`, written where the zebra is
  laid) the stone sinks to 4 cm over the 3 m of the crossing with a metre of flare each side, and the pavement
  behind it ramps to full height over 1.45 m. One function of the plan (`dropField`) gives the drop; kerb,
  pavement top and edge faces all read their heights from it. The ramps are cut out of the pavement polygon and
  split only along the folds.
- Kinds and UVs are as they were (0 pavement top, 1 its edge face, 2 kerb face, 3 kerb top, 5 tram bed; `puv.x`
  metres along the kerb), so the look lead's material is untouched.
- `tools/world/check-pavement.ts` runs the city worker under node on the map and checks the hand-over: the five
  ground hashes (position `d74760a1`, index `eaa162e0`, surface ids `a3712e06`, colour `2bc6fcb5`, asphalt outline
  `9b68628c`: all the same), nothing not finite, no index out of range, tops facing up.

**Frames** (1891 x 884, `review/` of the `corso-world` worktree, own server on port 5197). Opened at full size:
`w0-k1`, `w0-f2`, `w0-f3` (before), `w1-k1`, `w1-k4`, `w1-r1`, `w1-r2` (after), `w2-zc`, the crops `w1-z-crop` and
`w2-z-crop`, the sheet `w1-kerb-compare.jpg` (before left, after right: K1, K2, Z, T) and `w1-drive-sheet.jpg`
(twelve moments of a drive from A, 1.5 s apart, a third size). Saved and not opened: `w0-*` and `w1-*` for a, t,
s, h, m, z, d, `w1-views-compare.jpg`, `w1-k2`, `w1-k3`, `w1-k5`, `w1-r3`, `w0-f1`. The sheets compare the first build
(dropped kerb at 2.5 cm); the last commit holds it at 4 cm and only `w2-z`, `w2-zc` are of that build.

**The views** (for `__milano.shot(name, view)`; every frame from `?v=next&lw=hot,setts,tarmac,paving,decals&still`):
K1 `{ at: [-446, -858, 0.96, 0.27], follow: { d: 7, p: 1.47, az: 1.25 } }`, K2 the same with `{ d: 10, p: 1.45, az: -0.9 }`,
K3 `{ at: [-470, -864, 0.96, 0.27], follow: { d: 6, p: 1.5, az: 0.5 } }`, K4 `{ cam: [-452, -868, 5, 1.42, 20] }`,
K5 `{ cam: [-441, -866, 3.2, 1.3, 200] }`, F1 `{ cam: [-936, 96, 700, 1.25, -19] }`, F2 `{ cam: [-400, -800, 1500, 1.32, 160] }`,
F3 `{ cam: [0, 0, 2600, 1.0, 0] }`, `w2-zc` `{ at: [-446, -858, 0.96, 0.27], follow: { d: 5, p: 1.0 } }`. R1 to R3 were aimed at
the zebra ends nearest Z (`build.roadMarks.crossings`: -434.4, -855.8 and -436.5, -849), R1 `{ cam: [-434.4, -855.8, 4.5, 1.25, 320.7] }`,
R2 `{ cam: [-434.4, -855.8, 3.5, 1.4, 25.7] }`. Every `w1-*` and `w2-*` frame was taken with the drops on (they were
not yet behind the switch).

**Cost, counted, none of it timed on screen.**
- Draw calls: none added by construction (the same buffers in the same tiles); `__milano.census` was not read.
- Without `?world=drops` (run headless): pavement 426 thousand triangles as before, kerbs 514 thousand (were
  385 thousand: the bevel), the pavement build 3.4 s. The figures below are with the drops.
- The start task on the main thread walks every triangle of these buffers into tiles (`tiled`, a string key
  each): 0.94 million before, 2.25 million with the drops. Not timed.
- Triangles in the whole city: pavement 426 thousand to 993 thousand, kerbs 385 thousand to 1,007 thousand,
  gutter 128 thousand to 252 thousand. Vertices 1.48 million to 2.82 million: about 44 MB more on the card and in
  memory (33 bytes a vertex; the attribute buffers are shared by all tiles and uploaded whole).
- The worker: the pavement build went from about 3.4 s to about 8 s under node (the two clips of the whole
  pavement against the ramps are 4.5 s of it). In the browser it was not timed. This is the cost to cut first:
  clip per map tile, or move the pass into the map build (9.5 step 9).
- No texture, sampler, fetch or download.

**Still wrong, not done, not verified.**
- Not done of milestone 1: gutters as built form (still the soft dark band), tree pits and grates (the rows are
  placed on the main thread in `avenueTrees.ts`, the models lead's file: a hook is needed), tactile paving,
  joints of the pavement field, kerb and pavement in one buffer (it would halve their draws; the two tops must
  then come from one partition of the polygon, they are coplanar today and held apart by polygon offset).
- The drop is laid out in the zebra's straight frame, not along the kerb's arc: where a zebra ends beside a
  rounded corner the stone round the corner stays high. Seen so at Z's left island.
- At Z's left island a pale strip with a dark crack lies in the ramp behind the bollard (`w2-z-crop.jpg`). It is
  there at 2.5 and at 4 cm. A kerb stub ends beside it in the before frame too, so a sliver of roadway runs
  into the pavement there; what the strip is was not proven. To settle it: at Z hide in turn the road layer,
  the gutter tiles, the kerb tiles and the pavement tiles and take the crop again, or cast a ray down at the
  strip and list what it meets. A hole in the ramp, something on the road a full pavement used to cover, or a
  second kerb ring dropped by the same field (then the field must drop only the ring the zebra meets).
- Bollards, bins and signal poles stand at 15 cm (`avenueTrees.ts` plants at 0.15 too): inside a ramp they
  float by up to 11 cm. None was seen floating in the frames; not searched for. The models lead's files.
- The first before frames are lighter than the after frames throughout (tarmac too). Not explained (the look's
  arrays or the probe not settled on that first load are candidates). The sheet is good for form, not for tone.
- Motion was seen only as stills 1.5 s apart: shimmer on the arris and the joints at speed is untested.
- Night, `fog`, `afternoon`, `blue` not looked at.

**What the baseline frames say about milestones 2 to 5** (nothing built):
- Bounds (`w0-f2`, `w0-f3`): from high up the map ends in a flat white bank on every side (`edgeFade.ts`), with
  towers standing half in it. From the street the far end of a long street is a pale grey slab under the sky
  (`w1-k4`, `w2-zc`, centre): `AirEffect`'s `uEdge` forces the air closed over the last quarter of the stream's
  reach, whatever the sky behind it is. A far ring has to be drawn where depth is written and has to be let
  through that closing, or the closing has to take the sky's own colour at that bearing and height.
- Sky: the panorama (`skyBake.ts`) is baked once a look and cached by the look's name, so clouds cannot drift
  and a look tuned in one tab does not re-bake. The dome, the air and the reflection probes all read it.
- Port 5191 belongs to the look lead's server and 5193, 5196 were taken: start the review server with
  `--port <free> --strictPort`.

Hand-off, in order: (1) the worker's cost above; (2) tree pits (ask the coordinator for the hook), gutters, the
drop along the kerb's arc; (3) sky: cloud drift as a second layer drawn in the dome over a clear-air bake,
horizon matched to the air; (4) bounds: a far ring in one or two draws, skyline and Alps in the dome, the white
bank replaced; (5) air; (6) lights and night.

### 9.4o The look, third sitting (2026-12-10): the house fronts and roofs on the packed array

Behind `?v=next&lw=walls` (in `?lw=all`). The older wall path is kept as it was for comparison; the new one is
its own shader text, `src/render/look/wallsGlsl.ts`, chosen in `facadeMaterial.ts`. No vertex was touched and no
rule of `facadeRules.ts` changed: every opening is where the worker's sills and balconies expect it.

**First, the two checks left open by 9.4m.** One fresh load each of `?v=next` and of
`?v=next&lw=hot,setts,tarmac,paving,decals`, the car placed at A, S, H and M so every ground material was drawn:
every program linked (`diagnostics.runnable` read for all 89 and 88 programs), no shader error in the console.
Nothing to fix. The only warning is the dev server's "Multiple instances of Three.js" when the array loader comes in.

**Built.**
- Render by house: one of the five photographed renders of the building array per house (chosen, placed and
  aged from the house's own colour and table row), bound to its palette colour; the two photographs of ruined
  plaster lend a fifth to a third of their contrast and relief only (at full strength a front read as camouflage).
- Dirt by mask (`grime.ktx2`): runs under the cornice and each string course, runs and a wash under sills, drips
  under balcony slabs, damp standing at the foot, soot under the eaves, blotches a storey wide; a ground floor is
  a shade darker than the storeys above. How much of each is the house's age. Dirt is a warm grey, never black.
- The base: courses 46 cm high whose joint is a channel 4 cm wide and 4 cm deep, with a floor and sides found
  along the view ray and the sun let in only where its ray clears the lip; arrises that take light from above
  in open shade. A house has blocks breaking joint or plain bands (bugnato liscio).
- Surrounds stand 3 cm proud and shutter leaves 4 cm (the mask is taken twice along the view ray: face and
  footprint) and both throw a line of shadow; window frames have a face and a return to the glass.
- Louvres: slats 52 mm apart with the dark under each moving with the eye; a middle rail; each leaf faded its
  own amount. They give way to a flat tone before the slats fall under three pixels.
- Glass: the mirror it was, each pane leaning its own way by a hair; behind some, lace, drapes or a blind part
  way down, which take the sun as cloth and glow at night with the room's lamp.
- Closed shops from the two photographed roller shutters, painted grey, green, blue-grey or cream; street doors
  from the photographed wood with sunk panels.
- Shops: the back wall is shelving (uprights, boards 40 cm apart) stocked with things of one trade, each its own
  height, in that trade's two colours, shaded by the board above; round ceiling lamps. No texture: it replaces
  the cells of random colour.
- Roofs: coppi from the array at their true size in two makes (the old one is laid at 1.4 m a repeat: its
  picture holds about seven tiles across, not the 4 m its source states), each roof its own clay, relaid
  patches, soot and lichen in drifts and toward the eave; the tiles' relief fades with distance.
- Relief pieces (sills, slabs, courses) take their grain from the array too, so with `walls` on the last two
  JPEG sets are not fetched: the page's own list of requests held only the seven look files and the trees' pictures.

**Frames** (1891 x 884). Before is `?lw=hot,setts,tarmac,paving,decals`, after is `?lw=all`, each from one fresh
load. Sheets, before | after, each frame at half its size, opened: `review/w1-sheet-atk.jpg` (A, T, close beside the car),
`w1-sheet-shz.jpg` (S, H, Z), `w1-sheet-mdk2.jpg` (M, D from 140 m, a sunlit front at S). Single frames `w0-*`
and `w1-*` for a, t, s, h, m, z, d, k, k2, k3. Opened at full size in an earlier take of this sitting: `w1-k`,
`w1-k2`, `w1-k3`, `w1-t`, and crops at twice their size of the base, the upper windows and the shops; of the
last take only the sheets and the roofs of `w1-m` and `w1-d` were opened.

**Cost, counted, none timed.**
- Draw calls: none added.
- Samplers: a wall had 9, now 6 (the table, two arrays, the mask, the shadow map, the environment), read from
  the linked program; the fullest program in the scene has 7.
- Fetches a fragment, counted in the source. Plaster: 5 before, 5 now (render 2, blotch 1, foot 1, runs 1), one
  more under a sill. A street door or a closed shop: 2 more. A roof: 4 before, 2 now. Relief pieces: 2 before, 1 now.
  The shader does more arithmetic than before on every wall fragment (the channel, the proud masks, the cloth).
- Texture memory, computed: the building pair (30.7 MB as BC7) and the mask (1.4 MB) were already loaded with
  any ground switch and are now read; six 1K JPEG maps with their mips (about 5.6 MB each) are no longer created.
- Download: nothing new; the two JPEG sets are no longer fetched.
- The frame timer's own figure at each still moved between 13 and 125 ms within one load, and another GPU job
  ran on the PC: nothing can be said from it. The coordinator times `?lw=all` against the same without `walls`.

**Still wrong, or not known.**
- Nothing was watched in motion: the louvres, the base's joints, the shelves and the roofs' tiles each fade by
  pixel size, and none of those fades was seen moving. From 140 m a few roofs of the old make show a diagonal weave.
- The glass was not tested as a perfect mirror to see what the probe holds; at H the big shop panes toward the
  sun are still a pale sheet (the probe's bright air), with the room faint behind.
- The cream fronts in shade still carry blotches that read a little heavy; the mask's sideways seam was not
  looked for close up.
- Shops are drawn, not baked rooms: no lettering on the glass, no people, one layout. Fascia names read at 10 m.
- Shutters are open or closed as before; no leaf ajar. Windows have one order; arched heads, quoins and attic
  storeys (9.5 step 3) are not started.
- Night was not looked at with `walls`. `fog`, `afternoon`, `blue` neither.
- The roofs stay a strong orange under `vespro`: that is the sun and the curve, as with the setts in 9.4m.
- Seen and not mine: from the far side the hero car's numbers read mirrored (`w1-k2`); the route line went from
  red to near white at T between the two loads (main moved in between).
- Not started: the lawn and parks, decals from the driving camera, a drive as a contact sheet.

### 9.4q The look, fourth sitting (2026-12-10): the walls in motion and in every look

Behind `?v=next&lw=walls` as before (in `?lw=all`), except the railing bars, which are drawn the same with and
without a switch. No rule of `facadeRules.ts` changed.

**How motion was judged.** Two tools, both in `review/mk.js` (a review script the page imports; not part of the
app). A strip: the car driven from a view in steps of 1/30 s, a crop of each frame at full size side by side,
and the mean change between frames at 236 x 110 as a list, where a pop is a spike. A map: the same moment drawn
again with the view shifted half a pixel across and half a pixel down; where the shifted picture is not the
mean of two neighbours of the first, the picture does not survive the shift, and that is what crawls when the
camera moves. Geometry edges and thin lines light up in it too, so it is read by eye, not as a score.

**Opened at full size from the last sitting:** `w1-h`, `w1-z`. At H the shop panes were pale sheets and the far
railings black slabs with holes; at Z the square's setts show their patches (ground, milestone 3).

**What the maps and strips said** (`q0-al-a`, `q1-al-h`, both opened; S, M, D by their figures only). The wall
surfaces are quiet at A and H: louvres, joints of the base, surrounds and reveals hold. What crawls on a front is
the railings; besides them the trees' leaves, the setts of the tram bed and the tarmac's grain (not walls). Over
90 frames from A the change between frames ran 8 to 12 with no spike.

**Built.**
- Glass (`wallsGlsl.ts`, `facadeMaterial.ts`). The mirror test first (`q1-mirp-h`: every pane a perfect mirror,
  read as before): the panes at H showed bright blurred sky and sunlit road, because a pane 12 m from the car
  read the probe as if it stood where the car does. Now the mirror ray is followed to the fronts across the
  street (the street taken as twice as wide as the car is far from that wall, 9 to 44 m) or to the roadway, and
  the probe is read toward that point from where it stood; above the roofs opposite, the ray's own direction.
  The same test again (`q1-mir-h`, crops side by side in `q1-c-mir.jpg`): the pane shows the roadway, the tram
  bed, the fronts opposite as a band, the sky above. The room behind fades as the pane is seen along itself.
- Railings (`facadeMaterial.ts`, also without a switch). The bar's edge was a ramp one pixel wide added to its
  width, so with distance its share of the pixel grew toward one: black slabs. Bars under a pixel can only be
  dithered, and a dither crawls. Now a bar keeps a pixel and a half: with distance every second bar thins away
  while the others widen, the iron's share (18 mm in 11 cm) held, and past sixteen times the first distance
  only the two rails are left, each at least 1.3 pixels (`q1-c-rail.jpg`, `q2-c-rail.jpg`).
- Fine patterns given an edge a pixel wide or a fade before three pixels: the dark under a louvre slat, the
  roller blind's saw, cloth folds, the blind's slats behind glass, the shelves' goods and boards.
- Roofs: the weave from 140 m was the tile rows beating against the pixels. The picture is read up to two and
  a half levels coarser once a tile nears a pixel; tone and drifts stay (`q3-pair-dm.jpg`, `q3-c-roof.jpg`:
  from M's height the rows of coppi still read and do not beat). A first try, fading the picture's contrast to
  its mean, left the roofs pale and flat and was dropped.
- Stains: a blotch of the same depth read twice as heavy on cream as on ochre. Its strength now falls to half
  on the palest fronts, and on the rusticated base to two thirds of what it was (`q2-c-blot.jpg`).
- Night: a shop's lamp is a third as bright and warmer (it was a white sheet: `q3n-sheet.jpg`, `w2n-c-shop.jpg`).

**Frames** (1891 x 884). Before | after sheets, each frame at half size: `review/w2-sheet-hs.jpg` (H, S; opened),
`w2-sheet-athz.jpg` and `w2-sheet-smd.jpg` (made, not opened). Singles `w2-*` for a, t, s, h, m, z, d from one fresh
load of `?lw=all`; `w2n-a`, `w2n-h`, `w2n-s` at night in that load. The other looks, each from a fresh load with the
look in the address: `q4-sheet-looks.jpg` (fog, afternoon, blue at A and H; opened). A strip from A:
`w2-mo-a-wall.jpg` (opened). Opened at full size this sitting: `q0-a`, `q1-h`, `q2-s`, the crops named above.
In every load (`sera`/`vespro`, `fog`, `afternoon`, `blue`, night, and `?v=next` with no switch) every program
linked and the console held no error.

**Cost, counted, none timed.** Draw calls: none added. Samplers: none added (a wall has 6). Fetches a fragment:
none added; a far roof reads the same two at a coarser level. Texture memory and download: unchanged. More
arithmetic on a pane (one reflect, two divides, a normalize) and on a railing (a log and an exp).

**Still wrong, or not known.**
- The street in the glass is the probe's: 256 pixels a face and taken within 12 m of the car, so it is soft, and
  a pane far down the street shows what the car's place sees toward that point, not what stands opposite it.
  The street's width is a guess from the car's distance to the wall. A probe of its own is the world lead's file.
- Thin lines (rails, bars, wires, mullions far away) still step from pixel to pixel as the camera moves: the map
  marks them. That needs temporal anti-aliasing (9.5 step 7), not a shader.
- At S the car stood at its light, so the strip there shows nothing moving; S was judged by its map only.
- `blue` is near black on the ground (`q4-sheet-looks.jpg`): it keeps the older grade; not compared without `walls`.
- Night: shops are calmer but still a lit pane more than a room; upper rooms glow as before. No street lamp was
  lit in the night frames (the world lead's).
- A house in the two ruined renders still reads patchy close up (the terracotta front at S, `q2-s`).
- The mask's sideways seam was not looked for close up.

**Second milestone: the lawn and the parks** (`streetMaterial.ts`, behind `park`).
- The lawn was one olive carpet (`g0-p3`, `g0-p5`). Now, by scale: straw patches some metres across, darker clumps,
  tufts half a metre across, earth worn bare with an edge that follows the turf's relief, the planes' leaves in
  drifts (single leaves near, a tint far), blades a few millimetres wide in tufts lying their own ways once a
  pixel is under a centimetre, and a paler, more even tone seen along the ground.
- Gravel paths: seen at last. More of the photographed grit, darker where water stands, leaves on it, its own relief.
- Path edges are the mesh's own edges: straight and clean, no fight between surfaces in any frame. A ragged turf
  edge needs the distance to the edge from the mesh (the worker's), not the shader.
- No shell or fur layer: it would be draw calls. The blades are drawn in the lawn's own fragment and only show
  within about 6 m; from the driving camera a lawn is 10 m off or more and reads by its patches.
- Frames: before | after `review/g3-pair-park.jpg` (opened; a low view and one from above, park at -921, 47);
  singles `g0-p2..p5`, `g3-p2..p6`, `g3-d`. `g3-p6` (2 m) was seen at half size only in its earlier take `g1-p6`.
- Cost, counted: no draw call, sampler or fetch added (lawn 6 fetches, paths 6, as before); about ten more noise
  reads of arithmetic on a lawn fragment, five on a path.

**Third milestone: decals and the ground in motion.**
- Lids: found from the driving camera by a drive as a contact sheet (`g2-hunt2.jpg`, frame 7; `g3-lid-drive.jpg`).
  A concrete-filled square lay on the tarmac like a pale card; the lids' tone is 0.5 for 0.85 and it now sits in
  the road with its rusted frame (`g4-c-lid.jpg`, before | after from above). No round lid was met in 300 m of
  drives from A and H at the sheets' scale, so the foreign lettering was not judged; at the driving camera a lid is under 30 pixels
  across and its letters under 4. No break in the tarmac was met either.
- Setts: a cube nearing a pixel can only glitter, so its tilt gives way to roughness with distance (`setts`).
  The half-pixel map does not tell fine stone from shimmer (it marks any detail near a pixel), so this rests on
  the reasoning and on a strip, not on a figure.
- A strip on a masselli street beside S (`g4-mo-s-setts.jpg`, six frames 1/30 s apart, opened): diagonal joints,
  kerb stones, pavement and the base hold from frame to frame. The contact sheets show rings in the setts
  (`g4-hunt.jpg`): that is the sheet's own shrinking, the full frames do not have them.
- Not seen moving: the porphyry fans at S themselves (the car had left them when the strip was taken), the
  tram bed, the lattice's seams on tarmac; the square's slabs at Z still show their patches from 13 m.
- Cost: none counted (one smoothstep on a sett).

**Fourth: the look is the default.** After the bench (`design/PERF-LOG.md`: the full look costs nothing that
repeats; the drive from A 9.5 ms median, 13.1 at the 95th percentile, same draw calls) `?v=next` turns every switch
on (`lookKit.ts`). `?lw=-walls` turns one off, `?lw=setts,tarmac` asks for some only, `?lw=none` gives the look
as it was. The classic app reads none of it. Frames from one fresh load of `?v=next`: `review/d5-sheet-default.jpg`
(A, T, S, H, M, Z; opened), against the old default `m4-sheet-default.jpg` (left column; its right column for H
and S is the cool take described below). `?lw=none`, `?lw=-park` and the default each linked every program.

**Found on the way, not mine to fix: the ground has two colours, and the owner's link opens in the cool one.**
Same build, same views, patches read from the files (r,g,b):

| Patch | A shot first (`w2`, `d5`) | S or a free camera first (`g3`, `d1`..`d4`) |
|---|---|---|
| S, setts in shade | 35,32,27 | 43,42,48 |
| S, setts in sun | 102,67,42 | 106,75,60 |
| Z, tarmac in sun | 48,36,30 | 44,41,47 |
| Z, pavement | 89,65,47 | 84,70,67 |
| H, tarmac | 140,110,81 | 142,115,95 |

The house fronts do not move by a unit. In a review load the second state stays for the whole load (60 more
frames, other views and back) when the first shot is not at A. The lights, the sky's share and the grade read the
same in both. The running app, loaded as `?v=next` with nothing placed and nothing shot, saved from its own
canvas: six seconds in, during the opening descent, tarmac in shade reads 43,47,60 and pavement 76,69,72
(`review/e1-live.jpg`, opened: a blue street under warm fronts); fifteen seconds in the same patches read
37,34,30 and 55,48,37 (`e2-live.jpg`), the warm state of `w2`. So the ground starts lit by something cool and
changes when something is taken (the street's probe replacing the sky's environment is the likely one:
`stage.ts`, `main.ts`), and in some review orders it is never taken. What a drive that reaches S shows was not
established. 9.4m met the same thing as a warmer shade while tuning.

**Checked after the flip.** The classic app (no `?v=next`): every switch reads off, the arrays are not fetched,
all 73 programs linked, the console clean (`e3-classic.jpg` saved, not opened). The setts' far relief: `w2-s`
against `d5-s`, same view and state, cropped at full size (`d5-c-setts.jpg`, opened): the fans keep their warm
sheen; patches 102,67,42 both.

**The lids do not add up.** By the shader a lid lies in about six of every ten 29 m cells; in some 300 m of
drives one was found. Either dark round lids are lost at the contact sheets' scale or most are not drawn. Not
resolved; the lettering is unjudged for that reason, and decals are now on by default with it unjudged.

**Hand-off.**
- For the world lead: the ground's two states above (the link opens blue); a probe that is sharper or nearer the pane; lamps at night.
- Open in the look: round lids and breaks never met; the fans and the tram bed not watched moving; night shops;
  the patchy ruined renders; `blue` and the other looks keep the older grade; the grime mask's seam.
- `?v=next` with no switch is now the full look: the older wall, ground and grade branches run only under
  `?lw=none` or a minus, and can go, with the JPEG sets, once the owner has seen the default.
- Tools: `_milano-look-tools/mk.js` (copy to `review/`, `await import('/review/mk.js')`): `multi` (strips),
  `alias` (half-pixel map), `hunt` (a drive as a sheet), `broken` (programs that did not link). Serve with
  `../_milano-look-tools/vite.look.config.ts`: its own dependency cache, so another server cannot blank the page.
  Shoot A first in a load, or the ground stays cool.

### 9.4p The world, second sitting (2026-12-10): the sky drifts, the city goes on past the map

The owner's words stand as in 9.4n. Milestones in his order: sky, bounds and street ends, air, lights, the rest of
the kerbs. This sitting built the first two. Behind `?v=next` on the desktop tier only; the plain app and the
lite tier draw what they drew.

**1. The sky (`skyBake.ts`, `sky.ts`, `stage.ts`, new `world/atmosphere.ts`).** The scattering and the marched
cumulus of 9.4e were already computed, so they were kept and taken apart:
- Two panoramas a look instead of one: the clear air with its cirrus (2048 x 512, it stands still) and the
  cumulus alone (6144 x 768: their light, and how much of the sky behind them they let through).
- The dome reads the cumulus through a shift along the wind on the cloud layer (1.9 km up, on the curved earth),
  so a bake is true for some seconds either side of its moment. The next moment (16 s on) is baked into one
  spare panorama, a strip of 32 texels at a time, in step with the clock, and faded in over 5 s where the two
  agree. Each look has its own clock, which runs only while it is shown: a cut to the other sun finds its clouds
  where it left them.
- The smaller levels of a panorama are built once a bake. Before, the target rebuilt them after each of its 24
  strips.
- The sun's clearing in the cumulus is taken against the sun where it stands (it was baked in, and a drifting
  bake would have carried cloud over a sun that still lit the street hard). The disc is half a degree across
  with a darker limb.
- The cumulus of the last two degrees above the horizon are let go: sixty kilometres off and edge on, marched in
  400 m steps, they came out as fine level lines over the roofs (`s1-horizon-crop.jpg` before, `b1-park-0-crop.jpg`
  after).
- Per-look settings of the sky and the air that are not the look lead's are in `world/atmosphere.ts` (wind, the
  upper air, the Alps), keyed by the look's name; `looks.ts` is not edited.
- Review hooks on the stage: `__milano.stage.skyAdvance(seconds)` (the wind carried on, the bake finished at
  once), `skyStill(true)` (frames that must repeat).

**2. Bounds and street ends (new `world/farCity.ts`, `farCityBuild.ts`, `farCity.worker.ts`; `sky.ts`, `stage.ts`).**
- The far city, one draw: every mapped building again as a plain prism in its wall and roof colour, 0.7 m
  inside the real walls and 1.1 m under the eaves (where the real block is on the card it covers its prism; the
  prisms are also cut out within 0.8 of the stream's reach of the camera, so the roof cutaway never shows one);
  2,782 unmapped blocks by rule on a bent grid from the map's edge out to 1.3 km (a lot that reaches
  over the edge is cut back to it; none stands on a mapped building; perimeter blocks round a court under a tiled roof, sheds, slabs, parks); and the ground from
  the map's edge to 30 km, painted in the material with the same grid as roofs and streets, thinning into
  fields. Built in its own worker from the map file (from the browser's cache), about 0.4 s under node.
- The bank of cloud (`edgeFade.ts`) is no longer built for `?v=next`: one full-screen pass less. The plain app
  keeps it.
- The air no longer closes over the last quarter of the stream's reach. It closes between 20 and 27 km, where the
  painted ground ends, and what it closes to is `farAir`: the clear sky a degree above the horizon at that
  bearing. The dome wears the same colour at the horizon and below it, so far ground, horizon and sky are one
  surface. The air's own colour is that colour too (it was the panorama at 2.7 degrees, lifted by 1.45 away
  from the sun and held to 0.8 toward it).
- An upper air was added to the haze (`high`, 0.00003 a metre, the same at every height): from 2.6 km up the low
  haze alone left the plain clear to its edge.
- The far plane is moved out to 40 km at draw time only: the rig keeps it at the held city's end, which is what
  the city's culling is taken against.
- The Alps: two ridge lines in the dome north of the city (the Prealps, and the high chain with snow and the
  Monte Rosa group to the north-west), each a shade of the air in front of it, under the cumulus. Drawn taller
  than they stand (up to about 5 degrees), as a long lens shows them. Off in `fog`.
- The skyline is the map's own: the Porta Nuova towers and the Velasca's neighbours are in the prisms at their
  mapped heights.
- `tools/world/check-far.ts` builds the far city under node and checks the buffers.

**3. Also in this sitting.**
- The air toward the sun is held back to 0.78 of itself over a street's length (whole again past 9 km), so fronts
  against the light keep their tone now that the air's colour there is the horizon's own. The rest of the third
  milestone is not built.
- Dropped kerbs (`pavement.ts`): each pavement is cut only by the ramps that lie over it. The worker with
  `?world=drops` went from 11.9 s to 10.1 s under node (6.8 s without drops); triangle counts and the five ground
  hashes are the same. Still 3.3 s more than without: what is left is the size of the result (the ramps' 567
  thousand triangles and the kerbs' 620 thousand more), not the clip. Not yet the default.
- Tree pits: the models lead offers `treeFeet(trees)` (`{ x, z, trunk, foot }[]`, trees at 0.15 m, none within
  7.5 m of a crossing), on the `models` branch. Not used yet.

**Frames** (1891 x 884, `review/` of `corso-world`, `?v=next&lw=hot,setts,tarmac,paving,stone,park,decals&still`,
port 5197). `s0-*` before (main at 4817de3), `s1-*` the sky alone, `b1-*`, `b2-*`, `b3-*` three takes with the far
city (`b3` is the build committed).
- Opened at full size: `s0-k4`, `s0-f3`, `s1-k4`, `b1-f3`, `b1-f2`, `b1-h`, `b2-f3`, `b2-edge`, `b3-edge`, `b3-k4`,
  `b3-night-park`; the pairs `b3-f3-compare.jpg` (before above, after below), `b3-h-compare.jpg`, `b1-k4-compare.jpg`
  (before left, after right); the crops `s1-horizon-crop`, `s1-sun-crop`, `b1-park-0-crop`, `b2-park-270-crop`,
  `b2-f3-crop`; the sheets `s1-park-sheet` and `b1-park-sheet` (the park's sky toward east, south, west, north),
  `s1-drift-sheet` (twelve moments 2 s apart across two fades, half size).
- Saved and not opened: `b3-a`, `b3-z`, `b3-t`, `b3-m`, `b3-s`, `b3-h` and `b3-f2` alone, `b3-night-h`,
  `b3-plain`, `b3-edge-n`, `b3-drift-*` and its sheet, `b2-drive-*` and its sheet, `b3-f2-compare`.
- The park view for the sky: `__milano.rig.lift = 28`, then `{ cam: [-981, -370, 90, 1.5, az] }`; az 270 looks
  north, 0 east, 90 south, 180 west. A `cam` view keeps the car where the last view put it, and the director
  picks the sun by the car's street: name the look or give `at` when two frames must agree.

Means of the lower half and of the upper third of each named view, before and with the far city (r, g, b):

| View | lower, before | lower, after | upper, before | upper, after |
|---|---|---|---|---|
| A | 49,44,36 | 52,40,31 | 78,67,36 | 81,64,32 |
| H | 109,88,64 | 111,91,73 | 139,115,88 | 147,121,94 |
| Z | 58,48,37 | 58,45,35 | 126,97,64 | 124,94,61 |
| T | 46,37,29 | 42,33,26 | 80,63,38 | 84,64,38 |
| M | 109,80,54 | 107,78,53 | 117,78,49 | 115,76,48 |
| S | 78,56,38 | 76,54,37 | 141,113,81 | 141,113,81 |

With the sky alone (`s1`) every one of these was within one unit of before: the split changed no light. The
shifts above are the air's new colour and the parked cars, which differ from load to load.

**Cost, counted, none of it timed.**
- Draw calls: the bank of cloud's full-screen pass gone (1), the far city added (1). The sky adds one draw in
  a frame that bakes a strip: 192 strips in about 10 s of every 16, so about one frame in five at 100 fps, none
  in a frame that draws a face of the reflection probe. It has its own segment in the frame's record (`sky`).
- Triangles: 426,824 more in every frame's scene pass (the far city is never culled; it is in neither the
  shadow pass nor the probe). 775,762 vertices.
- Memory: the far city's buffers 20.6 MB, on the card and in memory. Sky textures, computed: the air's
  panorama 11 MB a look with its levels (two looks: 22 MB) and one spare cumulus panorama of 50 MB; the cumulus
  panoramas of the two looks are the size they were. 72 MB more in all.
- Samplers: the dome 3 (was 1). Fetches a sky pixel: 2, and 3 during a fade (was 1). The air pass as before.
- A second worker for 0.4 s of build (under node); it parses the map file again (8 MB, from the cache).
- No download, no new file fetched.

**Still wrong, not done, not verified.**
- The unmapped blocks are more regular, more orange and less shadowed than the mapped city beside them
  (`b3-f3-compare`): one size of lot, no shadows cast or received, no trees. They read as city in haze, not as
  Milan. Next: lots of several sizes, a radial avenue or two carried on from the mapped ones, trees.
- From the street the far city was seen only at H and K4 (a house front closing the street in warm air). No
  street that runs out of the map was looked down from inside it: `b3-edge` looks inward. The prisms have no
  windows; nearer than about 1.2 km they are never drawn.
- A cell arriving at the stream's edge now changes a prism for its real block in clear air (the curtain is
  gone). Not watched in motion: `b2-drive` stops at a red light after 190 m and each of its frames flushed the
  stream first.
- The mapped roads and pavements that reach past the map's edge (up to 220 m) lie under the painted ground.
- From 2.6 km up the whole city is dustier than before (the upper air): `high` in `world/atmosphere.ts` is the knob.
- `b3-k4` came out with the junction in shade and blue, unlike `b1-k4` of the same view and look. It was shot
  straight after two views from high up, `b1-k4` after a street view: taken to be the shadow's casters not yet in
  sight on the first frame after the jump, not proven, and not known to be older than this sitting.
- The Alps are faint behind the cumulus in the one frame that looks north (`b2-park-270-crop`); not seen on a
  cloudless bearing, not seen from high up.
- The drift was watched as stills 2 s and 3 s apart at half size. No doubling was seen across a fade at that
  size; overhead, where the shift is least true (a cloud's base and top move differently), it was not looked at.
  Not watched at speed, and the strip's cost on the card was not read.
- Night: the frame holds (no band at the horizon, the far towers dark), the sky is still the flat gradient, the
  far city has no lights. `fog`, `afternoon`, `blue` not looked at. The lite tier not loaded.
- The review server answers 403 for the font files under the main checkout's `node_modules` (the junction):
  frames from this worktree have fallback fonts in the interface. Not part of the picture.

**Hand-off, in order.** (1) Watch a drive for the stream's edge and the drift at speed; fix what pops (a short
cross-fade of a cell against its prism, or a partial curtain). (2) The unmapped blocks' variety, shadows and
trees; a street view out of the map. (3) Air: light shafts, height fog by look, the sun's glow on the air.
(4) Lights and night: lamp light on stone and fronts as a term of the air pass from a grid of lamps (it has
depth and position; no draw added, the pools' draw removed), a night sky, lit windows on the far city, car
lamps. (5) Kerbs: ramps cut along their folds so their tops need no refining (that is the triangle count and
the rest of the build time), the strip at Z, drops along the kerb's arc, gutters, tactile paving, tree pits
from `treeFeet`.

### 9.4r The world, third sitting (2026-12-10): the edge in motion, the far city made a city; a hand-off

The owner's words stand as in 9.4n. Five milestones were set in order: the edge in motion, the far city made
real, the air, lights and night, the rest of the kerbs. This sitting did the first two and one fix the coordinator
sent ahead of them. The air, the lights and the kerbs are not started.

**0. The cool street at load (`main.ts`, two edits).** Until the street's reflection probe had been captured once,
the ground was lit by the bare sky environment, and the probe was only captured below a camera distance of 400 m:
the whole opening descent ran on the sky and its shaded tarmac was blue. `probe.force` now starts true and a forced
capture does not wait for the distance, so the first drawn frame of a load, and a change of look from high up,
takes all six faces at once. `p1-descent-compare.jpg`: one frame from 240 m up with each environment (lower half
125.7, 93.6, 73.2 with the sky; 128.1, 91.8, 58.2 with the capture). The frames of a live load are the
coordinator's: this session's browser pane never runs animation frames.

**1. The edge in motion (`stage.ts`, `cityStream.ts`, `sky.ts`, `world/farCityBuild.ts`).**
- How it was watched. Every frame here is stepped (`__milano.advance`), because the pane runs no animation frames.
  Review helpers are in `review/w.js` (not tracked): a view with the cells beyond a distance switched off against
  all on, differing pixels counted (`W.swap`); a list of views one frame a step with nothing flushed (`W.run`);
  contact sheets.
- The swap of a prism for its real block, at 1,200 m from 70 m up over A: 1.4 % of the pixels differ by more than
  10 levels, 0.2 % by more than 25, the largest 54 (`m1-swap-crops-before.jpg`, `m1-swap-crops-after.jpg`). What
  showed was the towers: their prisms were darker than their glass. They now carry no dark foot and are 12 %
  lighter. The cut was at 1,200 m, nearer than the stream's real 1,500 m, and there is no like-for-like count
  from before the change. A cell still comes in within one frame: nothing is cross-faded (that needs the
  blocks' own material, the look lead's).
- A prism took the map's own roof colour where it had one (275 buildings, 67 of them pale); the city's worker
  never reads it and tiles those roofs. So on a climb such a roof stood white until its cell arrived
  (`m2-e-climb.jpg`, frames 13 to 22, centre right: frame 13 has it before any new cell is in). The prisms' roofs
  now follow the worker's rule (tiles; gravel or metal on towers, parts, post-war fronts, tall sacred ones). This
  last change was made after the lock was given back: it passes `check-far` and was not seen in the browser.
- The prisms were cut out as far as 0.8 of the held city's reach, whether or not the cells there had arrived, so
  a climb to the city view (the reach grows 9 m for each metre, two cells a frame) could show bare ground. They
  are now left out only where the roofs are cut away between the camera and the car; everywhere else they stand
  inside their real blocks, which cover them.
- A cell leaves 80 m further out than it comes in: a car that turns round at the edge swaps nothing.
- A thin dark line stood on the horizon at four bearings (`m1-line.jpg`). The far ground was a square of 30 km
  half-side: its corners lay 42 km off, past the last depth the air pass could tell from sky, and came out bare.
  The ground is a disc of 29 km, and the air takes for sky only what is at the far plane itself.
- A deck 5 m thick 30 m up (a station's canopy) is no longer made a prism.
- Sheets: `m1-drive-a.jpg`, `m1-drive-m.jpg` (sixteen moments 2 s apart of the network driving from A and from M),
  `m1-climb-after.jpg` and `m2-e-climb.jpg` (24 steps from the follow view to 2,600 m), `m2-d-orbit.jpg` (eight
  bearings from 2,300 m). In the drives the stream's edge is never in sight (a street closes the view; M looks
  down).

**2. The far city (`world/farCityBuild.ts`, `world/farCity.ts`, `world/atmosphere.ts`, `sky.ts`).** The bent grid
of one lot is gone (its inverse was wrong as well: the blocks stood up to 520 m off the streets painted for them).
- Districts some 640 m across, seeded on a jittered lattice; each has its own grid turned roughly to face the
  centre, its own lot (78 to 122 m by 62 to 96 m, larger for slabs and sheds) and its own kind: old blocks (64 %),
  slabs and towers in green (26 %), sheds (5 %), a park (5 %). Two lots in a row are one now and then.
- Avenues 30 m wide run between districts, 62 % of them under two rows of plane crowns.
- An old block is houses round a court: one to three a side, each with its own height (three to eight floors),
  wall colour and roof (tiles from new to weathered, a quarter of them flat and grey), a gable end wherever the
  neighbour is lower, a low garage now and then, a tree in some courts.
- Slabs stand two or three to a lot with a stair head on the roof and crowns on the lawn; a tower now and then.
- Every roof and crown lays a shadow: its outline at roof height, which the vertex shader lays on the ground
  along the sun (four times the height at most) and draws 0.3 % nearer the eye so it lies over the ground. It is
  one opaque colour, so shadows do not add up, and it follows a cut to the other sun.
- The ground's paint follows the same districts, grids, avenues and tree rows from the same hashes (integer for
  integer), so streets run on from the built ring into the paint; out there the lots carry painted roofs, and a
  painted shadow on the street up-sun of a built lot.
- House fronts carry rows of windows where a pixel is under about a metre; beyond that their mean tone.
- Crowns are broken into leaf and gap in the fragment (gaps are cut out near enough to resolve).
- The upper air is 0.000016 a metre (was 0.00003), and the air seen looking down is a darker veil (0.7 of the
  horizon's colour at 35 degrees down and steeper).
- Frames: `m2-e-views.jpg` (F3, the north-east edge from 400 m, the west edge from 120 m, F2: its label says
  night and it is day), `m2-e-f3.jpg`, `m2-e-edge-ne.jpg` at full size, `m2-d-crops.jpg`, `m2-d-views.jpg`,
  `m2-d-orbit.jpg`; the stages before: `m2-a-*`, `m2-b-*`, `m2-c-*`. Against `b3-f3-compare.jpg` of 9.4p.

**Cost, counted, none of it timed.**
- Draw calls: none added, none removed. The far city is still one draw, in neither the shadow pass nor the probe.
- Triangles: 702,288 in the far city (were 426,824): 275,464 more in every frame's scene pass.
- Buffers: 34.9 MB (were 20.6): 14.3 MB more on the card and in memory. 1,322,164 vertices.
- Fragment work: the far ground's paint reads eighteen district seeds a pixel (was a single grid); the far house
  fronts and crowns one or two noise reads. Samplers and textures: none. Fetches, downloads: none.
- The worker's build: about 0.37 s under node (was 0.36).
- The first frame of a load draws six probe faces (it drew them on the first frame under 400 m before).

**Still wrong, not done, not verified.**
- Nothing was watched in real time. The pane runs no animation frames: every sheet is stepped, the drift of the
  clouds was held still, and the opening descent could not be played.
- The window rows on the far fronts, the gaps cut out of the crowns and the painted lots all sit near the size
  of a pixel and were judged in stills only: they may shimmer in an orbit. The knobs, in `world/farCity.ts`: the
  windows give way to their mean between 0.9 and 2.2 m a pixel (widened after the last frame they were looked
  for in), the crowns' gaps close between 0.5 and 1.6 m, the painted lots go to their mean between 14 and 50 m.
- The white roofs of the climb (above) are fixed in code and not re-shot; the opening descent, which passes the
  same heights, was not looked at for them.
- There is no before and after of the far city on one build: `b3-f3-compare.jpg` was shot under another state of
  the look.
- The far shadows are one fixed dark colour: never seen in `fog`, `blue` or at night, where they should fade.
- The unmapped house fronts are plain beside the mapped ones from nearer than about 700 m (`m2-d-crops.jpg`):
  windows are not resolved there and the walls are one tone a house.
- Seen from 2,600 m a single old district still reads as its own regular grid (`m2-e-climb.jpg`, frame 23, the
  foot of the frame), and the painted lots past the ring are paler and more regular than the built ones
  (`m2-e-views.jpg`, the north-east edge, the top). No one grid runs through the whole.
- Shadows fall on the ground only: not on a neighbour's wall, not on a lawn's crowns. The mapped prisms beyond
  the stream's reach lay none.
- No street that runs out of the map was looked down from inside it: the one view tried stood inside a house.
- The glass tone of the towers was judged from one view; the swap in `fog`, `blue`, `afternoon` and at night was
  not looked at. Night shows the far city dark, as before.
- `tools/world/check-pavement.ts` exits 1 on main as it does here (599 kerb tops facing down, 24 of no area); the
  five ground hashes are the same. `src/city` was not touched in this sitting.
- The `high` and the veil were chosen from F3 and one edge view of `sera`.

**Hand-off, in order.** (1) The air: sun glow on the air, shafts through the rows where cheap, height fog by
look; judge `high` and the veil in every look. (2) Lights and night as in 9.4p's hand-off, with lit windows on the
far fronts (the window pattern is in the far material now) and lamps along the far avenues. (3) Kerbs as in
9.4p's hand-off. (4) The far city: lots split within a district and a second lot size, so no district is one
grid; shadows of the mapped prisms; a facade pattern that holds at 300 to 700 m; a view down a street that
leaves the map. Each load needs the desk lock; the review server is `tools/world/vite.config.ts` on port 5197.

### 9.4s The look, fifth sitting (2026-12-10): the walls without openings, the Castello

Behind `?lw=blind` (on by default with `walls`; `?lw=-blind` turns it off), in `src/render/look/bareGlsl.ts`, a
part of the wall shader. The worker (`src/city/buildingsNext.ts`) tells the shader what such a wall is; that and
the merlons are geometry and are there with or without the switch.

**What the flat orange plane was.** `review/g3-pair-park.jpg` shows the Castello's curtain wall, not a party wall:
a ray cast at it in the app hit a quad of style 30 (plain), brick by the fortress rule, 19 m high. The census
(`_milano-look-tools/scan/walls.ts`, `blind.ts`, the worker run offline on the map) gave every wall without
openings its share:

| Class | Quads | Area | What shows |
|---|---|---|---|
| party walls (blind, styles 0 to 2) | 15 700 | 2.85 km2 | only the strip above the lower neighbour: 0.32 km2 in 10 700 walls, up to 7 m high |
| plain, bare brick (fortress, red churches) | 2 500 | 0.19 km2 | all of it: the Castello (its merlons' faces counted), campanili |
| plain, dressed stone (churches, grey towers) | 1 480 | 0.18 km2 | all of it |
| plain, low (yard walls, sheds) | 620 | 0.01 km2 | all of it |
| towers (style 3, curtain wall) | 316 | 0.23 km2 | all of it; NOT touched, see below |

A party wall facing a neighbour's courtyard and so blind by mistake: 20 walls in the map, left.

**Built, shader** (all in the wall's own fragment):
- Party walls and low walls: render weathered in fields of 22 m and 7 m from value noise in world metres (a tiled
  mask repeats along sixty metres with no window to hide it); render fallen from the brick under it, sooner toward
  the foot, the coping and the neighbour's roof, its broken edge 2 cm proud with its shadow and a paler rim;
  mends in cement render, one cell of 6.5 x 4.5 m in two and a half; rain as dark runs of each column's own
  length and pale washed lanes, the photographed runs for the near view; soot under the coping, splash above the
  neighbour's roof, damp at the foot. The rusticated base and the frieze no longer run round onto a party wall.
- On a party wall with nine metres of length and 3.6 m clear above the neighbour, one in three: the ghost of a
  painted sign, a ruled panel and one word from the shop names (`Merceria`, `s4-c-blind.jpg`), worn through by
  noise and by the runs. It reads from the right side whichever way the wall was built.
- Brick: courses of 7 cm breaking joint, each brick its own firing and the firings in clusters, pale joints; the
  days' lifts; stretches relaid paler; putlog holes in rows 1.5 m apart, a third of them missing, each weeping;
  on a wall over 11 m a stone cordon at a third of its height and a darker, damp, battered foot under it; salts
  low down; soot and runs from the top. The palette's brick is taken deeper by a third: in this sun it bleached to salmon.
- Dressed stone: courses of 46 cm, blocks of their own tone, a fine joint, a dark crust where rain does not reach.
  The photographed render is not read here: on the church at -144, 1414 its stains repeated as a wallpaper
  (`s5-pair-walls.jpg`, middle row, left).
- The photographed render on a bare wall is read twice (turned, at another size) and the two change places in
  fields of 3 m, so its own repeat cannot be followed.
- Every pattern gives way to its mean before it nears two pixels. Half-pixel maps at 16 m and 80 m from the
  Castello's wall (`s5-al-w1.jpg`, opened): the wall's face is quiet; trees and the merlons' edges light up. The
  map at 16 m (`s5-al-w2.jpg`) is not evidence: the picture changed between two takes of the same view (still 13.7 against a mean of 0.8).

**Built, worker.**
- A blind wall carries, in place of a bay width, one negative number: its length and the height of the
  neighbour it stands against; it runs in metres along. A plain wall carries its building's row and its material.
  No rule of `facadeRules.ts` changed, and the older wall shader reads none of it.
- What is tagged historic and stands inside the Castello's outline or within 45 m of it is brick like it (the
  Castello only: a first take applied it to all 78 fortresses and blanked some 340 house fronts across their
  streets, found by the recount and never drawn in a frame of record): the house
  with shops in the Castello's park (an `Erboristeria` under the curtain wall) is now an outwork. A fortress's
  towers that the map colours grey are dressed stone (the two round towers), not brick.
- The Castello (the fortress within 60 m of the landmark of that name, and its outworks) ends in Ghibelline
  merlons: 751 of them, 1.5 m wide, a metre apart, 1.95 m high with a swallow tail, standing on the cornice, which
  there is brick and reads as the corbel table. 10 514 triangles (1.1% of the building mesh), 1.6 MB of buffers.

**Frames** (1891 x 884, each load shot A first). Before | after, `?lw=-blind` against the default, each from one
fresh load: `review/s5-pair-castle.jpg` (the curtain wall from 80 m and 16 m, view D; opened) and
`s5-pair-walls.jpg` (a party wall's strip with its sign, the stone church, a yard wall; opened). The merlons are in
both columns (geometry); the Castello before any of it is `d5-d.jpg` and `g3-pair-park.jpg`. From above:
`s3-sheet.jpg` (opened: the Castello whole, as the opening shot sees it). Party walls above the roofs:
`s4-sheet.jpg`, crops `s4-c-blind.jpg` (opened). Night: `s5n-w1`, `s5n-b4` (opened in `s5-sheet-al.jpg`: nothing glows).
Every program linked and the console was clean in the default, `?lw=-blind`, `?lw=-walls` and the classic app (73 programs).

**Cost, counted, none timed.** Draw calls: none. Samplers: a wall has 7 for 6 (the shop names, read only inside a
sign's panel). Fetches on a bare wall's fragment: 2 more of the render (colour and normal), 1 of the grime runs;
a wall with openings reads what it read. Texture memory and download: none. Arithmetic on a bare wall: about
forty noise reads on render (three takes of the fallen field for the edge), fifteen on brick. Geometry: 10 514
triangles, 1.6 MB.

**The opening seconds (asked for by the coordinator, ahead of the rest).** A live load of plain `?v=next`, shot
after the page said ready: at 1 s the ground was white as snow and the avenue's trees bare, at 6 s the leaves were
in and the ground still pale, at 15 s the picture was right (`review/open-sheet.jpg`, opened). Cause: the loader
handed over while the look's arrays, the photo sets and the tree models were still arriving, and a ground shader
divides its picture by the layer's mean, so a mid-grey stand-in read three times too bright.
- `src/render/look/assets.ts` (new): one promise for what the first frame shows, the list of
  `src/render/textures.ts` (photo sets, the look's arrays) and every file three's loaders fetch (leaves, bark,
  cars, tram, landmark: they report to the default loading manager); it gives up after 90 s so a stalled file
  cannot hold the loader. Only `?v=next` on the desktop tier waits; the classic app and the lite tier hand over as before.
- `src/main.ts`, three edits and nothing else: two imports; `lookTextures(stage.renderer)` called as soon as the
  desktop tier is known, so the arrays download and transcode while the worker builds the city (they were asked
  for only once the city was built); and where `reveal` was queued on a 30 ms timer it is now queued when
  `assetsReady()` settles, with `probe.force = true` so the street is captured for the ground's light with the
  real textures in (and once more if the assets were late). The loader's own behaviour and the probe's are untouched.
- `lookKit.ts`: a stand-in array has one texel a layer at that layer's mean colour and roughness (from
  `lookLayers.ts`), so a layer that is late reads as the palette's colour, never white.
- Proof: `node tools/perf/live-bench.mjs "v=next" tools/perf/jobs-opening.json review/live-opening.json`, six
  frames from 1 to 15 s after ready (`review/open-sheet-after.jpg`, opened): every one shows the finished warm
  look, leaves on, ground dark. `loadS` 33.7 s (31.3 before), `readyAtMs` 32 940 (30 375 before): the gate costs
  about 2.5 s on this load. Where the 33 s go, by the load's marks: the worker 7.7 s, boot 4 s, then one frame
  drawn before `reveal` that takes 13.7 s (11.7 to 25.4 s: cells, probe and every program compiled), the plane
  trees in at 28.9 s, the last asset at 32.7 s, the warm-up frame 0.1 s. The downloads already overlap the build;
  what is long is that first frame, which holds the main thread while models wait to be parsed. Not changed here.
  The proof is one load from localhost on the desktop. Not seen: the late path (the stand-ins at their means),
  a slow link, and the classic app after the gate was made conditional (it type-checks; it was loaded clean before the gate).
  Which file settled last was not logged; if it is the tram or the landmark it could leave the gate.

**Still wrong, or not known.**
- The towers of style 3 (316 quads, 0.23 km2, the skyline) are flat tinted slabs with no glazing: untouched here.
- The Castello's roofs are the worker's flat brown slabs over every wing; its court sides have no windows; the
  outwork in the park is a blank brick block.
- The fortress rule takes every historic building over 2 500 m2 (78 in the map) as bare brick: some are palazzi.
- Motion on these walls was judged by the half-pixel maps only (a free camera does not move with `advance`).
- Far roofs seen obliquely from above show the tile picture's rows as soft bands (`s4-sheet.jpg`): last sitting's
  coarser read holds from M's height, not from every angle.
- A mend can lie across a sign (as in life), and a sign's word is one of thirty-two.

**Hand-off** (the sitting stopped here, after the walls and the opening; the lids and the rest are not done).
- Written, compiled offline, never seen in the app, NOT in the tree: `_milano-look-tools/wip-unseen.patch`
  (`git apply` it). It holds: a curtain wall for the style 3 towers (storeys, spandrels, mullions, mirror glass,
  blinds, offices lit at night; under `blind`); a shop at night lit by its own downlights (pools on the floor,
  scallops down the back wall, the counter a dark shape) for "rooms, not panes"; far roofs read with a round
  filter footprint so the tile rows cannot band when seen along the roof; the round lids at worn iron's tone
  (0.82 for 0.5) and sheen, the second lid's blue ring taken to iron, a firmer collar. Each needs a before and an
  after from the app before it is committed.
- The lids, as far as reasoning went without the app: the decal array holds all nine pictures with sound alpha
  (`ktx extract`, looked at). Strips are laid only on tarmac without tram tracks, so the drive from H never had a
  lid. On the drive from A the hash gives about three covers in 150 m, six in ten of them round, and a round cast
  lid at tone 0.5 is the tarmac's own value (0.06 against 0.065 to 0.085): drawn, and lost. `mk.js` has `lids(x, z, R)`,
  the shader's hash redone in single precision, to put a camera over each. Lettering: at the chase camera (19 m,
  42 degrees of view) a lid 6 m off is 136 x 33 pixels and its letters two pixels high: it cannot read. Not yet seen.
- Not started: the `blue` look's ground (`LOOKS` is on `window.__milano`: tune sky, hemisphere and a pivot grade
  live); the grime mask's seam (measured offline: across the wrap its columns differ no more than neighbours
  inside it do, 10 against 5 to 14 of 255, so sideways it tiles; top to bottom it does not, by design); the fans
  at S and the tram bed in motion; the setts in sun.
- For the coordinator's edge fade (`STREAM_FADE` of `cityStream.ts`, not in main when this was written): add the
  uniform, `STREAM_FADE.glsl` and `if (streamGone(vWorld.xz)) discard;` to `facadeMaterial` and `detailMaterial`
  in `src/render/facadeMaterial.ts` (roofs are drawn by `facadeMaterial` too).
- Offline shader check: `npx tsx ../_milano-look-tools/glsl/check.mts [lw]` from the main checkout compiles the whole
  wall fragment with glslang (official npm `@webgpu/glslang`, wasm) and names the line of an error: use it before a load.
- The desk lock: never start `acquire` twice for one name (a second waiter re-makes the ticket and takes the lock
  again after a release).

### 9.4t The world, fourth sitting (2026-12-10): the kerbs' barbs, a first pass at the air; a hand-off

The owner's words stand as in 9.4n. Six milestones were set: the 599 kerb tops, the air, lights and night, the
rest of the kerbs, the edge's last pop, shimmer. This sitting finished the first, built a first pass of the
second that is not yet good enough, and wrote the hook for the fifth. Most of the sitting was spent waiting for
the desk lock; the context ran out before the air could be tuned. Lights, kerbs and shimmer are not started.

**1. The kerb tops (`src/city/pavement.ts`).** `check-pavement` exits 0, plain and with `drops`; the five ground
hashes are the same.
- What the 599 were: every one was half of a folded top (its other half faced up). Where the road outline takes
  a jog shorter than the stone is deep, the lines offset from it (1, 3.5 and 30 cm) pass themselves, and the
  quad over that length is a bow. The kerb material draws front faces only, so the half was missing, not dark;
  but that was the small part of it. In the app each such place stood out as a barb of granite each side of the
  kerb line (`t1-kerb-before.jpg`: eight places from straight above, at Z, H, S, D among them).
- Three changes. The kerb passes by a point of the outline where a length under 45 cm turns by more than about
  70 degrees and leaving it out moves the line less than 30 cm (never a point on a map tile's seam); the
  roadway keeps every point. An offset line that still passes itself is gathered to a point over that length
  (or closed onto the line in front where gathering would carry it more than a metre). The quad writer cuts a
  quad bent inward from its bent corner and writes no half without area.
- Counts: kerb 770,256 vertices and 513,504 triangles before, 754,236 and 502,607 now (995,895 triangles with
  drops); gutter 128,376 to 125,706. No draw call, texture or fetch. The worker's time is as it was (about 9 s
  under node, 15 s with drops).
- Frames: `t1-kerb-before.jpg` against `t1-kerb-after.jpg` (the same eight views; in the after sheet the tile
  `x` shows a kerb across a pavement, a seam the first rule lost, which the seam clause then fixed:
  `t1-kerb-after2.jpg`), `t1-kerb-after3.jpg` (H, the largest, and the one nearest Z from 2.2 m),
  `t1-kerb-street.jpg` (K1 at Z, T, kerbs at A and S from the street, after only).
- Still there: at H a tick of a few centimetres, at -168, 1305 a step of about 40 cm that is in the outline
  itself and reads as a stepped kerb, the same smaller near Z. Nothing nearer than 115 m to Z or 60 m to S was
  among the 599; the nearest to A was not computed.

**2. The air, first pass (`sky.ts`, `stage.ts`, `world/atmosphere.ts`, `world/farCity.ts`).** No draw added.
- The sun's glow on the air: in the air pass, the sun's colour (half way to its square, so it is amber, not
  white) added toward the sun, building along the sunlit length of the ray at `dust` a metre and gone past
  20 km, where the sky's own glow stands. By look in `atmosphere.ts` (`sunAir`, `dust`): none in `fog`.
- Shafts: in street views the first 130 m of each ray are read against the sun's own shadow map, twelve reads
  a pixel at a start that differs from pixel to pixel, and the glow builds only where the air is lit.
  `?world=noshafts` leaves it whole.
- A low mist by look (`mist`: extinction at the ground and the height it thins over), and the haze's fall with
  height as a setting (`fall`). `fog` has a deep one, `blue` a thin one, the others next to none.
- The far city's shadows are no longer one fixed colour: a shadow is the ground it lies on times the sky's
  share of the light, colour by colour, from the stage's own sun and hemisphere lights (so it follows a look
  and night, where it goes to none). The painted shadows and the shade under painted rows take the same.
- Frames: `t2-air-sera-1.jpg` (first strength: nothing to see), `t2-air-sera-2.jpg` (A, A and S toward the sun,
  off left and on right), `t2-air-looks.jpg` (F3 in `fog`, `afternoon`, `blue`, air off and on; its A columns
  are all `sera`, see below).
- Cost, counted: the air pass reads the shadow map twelve times a pixel in street views wherever the view is
  within about 75 degrees of the sun (4096 squared, nearest), plus two exponentials; the far shadows' pixels
  now run the ground's paint (eighteen district seeds) where they ran a constant. Not timed.

**What is wrong with it, and not verified.**
- It is too little to carry the milestone. At A in `sera` the end of the avenue is warmer and the crowns stand
  in a gold haze (`t2-air-looks.jpg`, top right pair); in the other pairs the change is hard to find. No shaft
  was seen in any frame: the views named "to sun" were not checked to face it, and A's air may simply be too
  thin over 130 m at `dust` 0.0028. No noise from the twelve reads was seen at half size; full size and motion
  were not looked at.
- The far shadows were not seen by look. The stage's `far.shade` read 0.13, 0.22, 0.39 after each look, because
  by then the director had put the street back to `sera`; from F3 the shadows of `fog` and `afternoon` look no
  different from before at 0.4 size. `sera`'s value is very blue; judge it at F3 at full size.
- `blue` from F3 is a dark orange field with or without this sitting's air (`t2-air-looks.jpg`, bottom left):
  older than this sitting, not looked into.
- Night was not shot: `setNight` from the console is undone by the next frame of the director. A review hook to
  hold night is needed before milestone 3.
- A look named in a loop does not hold for street views: only `__milano.shot(name, view, scale, look)` holds it,
  and a `W.settle()` after it at a street view was seen to return `sera`. Use `shot` for the frame itself.
- Nothing was watched in motion; the live harness was not run (its server and port were not read).

**5. The edge's fade, as a hook (`cityStream.ts`).** `STREAM_FADE`: one uniform for all cells (the view's
centre and two distances) and a GLSL function `streamGone(xz)` that thins the blocks out pixel by pixel over
the last 18 % (220 m at most) before the edge, 60 m inside the reach and never past the nearest cell still
waiting for the card; the edge goes out at 400 m a second, so a climb unrolls. The stream sets it every
update. It does nothing until a material reads it. For each material drawn on the streamed block meshes
(`facadeMaterial`, `detailMaterial`, the roofs): `s.uniforms.uStreamFade = STREAM_FADE.uniform;` in
`onBeforeCompile`, `STREAM_FADE.glsl` with the fragment's declarations, and `if (streamGone(vWorld.xz)) discard;`
as the first line of `main()`. Type-checked; never run with a material.

**Hand-off, in order.** (1) The air again: a view that does face the sun under a row (take the bearing from
`stage.sunUniform`, check it in the frame), shafts made to read or taken out, the glow's strength by look at
full size, `fog` and `blue` from the street with the look held, the far shadows at F3 by look. (2) A hook to
hold night, then lights and night as in 9.4p's hand-off. (3) Kerbs as in 9.4p's hand-off; the steps left at
jogs over 30 cm. (4) The fade: the look lead's three lines, then a climb and a drive on the live harness.
(5) Shimmer. Each load needs the desk lock; wait 30 s after a load before the first frame (the look's arrays
arrive late and a frame before them is flat tones).

### 9.4u The look, sixth sitting (2026-12-10): the towers, the lids, the edge's fade taken up

Four loads of plain `?v=next` at 1891 x 884, each shot A first, the look held to `sera`, every program linked in
each (`broken()` empty; 89 programs counted in the first; the console was not read). Load 1 was the tree before the patch (with the fade's lines), load 2 the
patch as written, load 3 the towers retuned and the lids left out (their before from new cameras), load 4 all of
it. Frames are `review/u1-*` to `u4-*`; before | after sheets are named below and were all opened.

**1. The patch of 9.4s, seen and committed in four parts.**
- The towers (`TOWER_WALL` in `bareGlsl.ts`, under `blind`). Before, a style 3 wall was a pale slab with the
  grime mask tiled across it as a wallpaper (`u-pair-towers2.jpg`, left column: the Pirelli from 330 m, a
  64 m slab at -1896, -1080 from 170 m, the skyline from 900 m, the last two at night). As written the patch
  read wrong: the glass gave back a fifth of the sky and stood black, the blinds were white, and the two made a
  bar code; at night a fifth of the storeys were white bars (`u-pair-towers.jpg`, right column). Changed: the
  glass is a mirror of half the sky with a share of the tower's own colour, each pane a shade apart; a blind is
  on one pane in six and is seen through the tinted glass; one storey in eight is lit and one pane in ten,
  at a third of the strength, lamp light or a warmer tube light by storey. After: `u-pair-towers2.jpg`, right
  column (load 3: the tube light was still a cool white there) and `u4-n5c.jpg` (the skyline at night as
  committed, full size). Storeys, spandrels and mullions read from 170 m
  and go to their mean from 900 m with no pattern.
- A shop at night lit by its own lamps: `u-pair-shops.jpg` (three shop fronts from 12 m, full size). The change
  is small: the room is darker toward the floor and the counter is a shape against the back wall; pools under
  the lamps do not read at this size. Kept as written. It is not yet "rooms, not panes".
- Far roofs with a round footprint: `u-pair-roofs.jpg` (roofs 120 m off, seen along) and `u-pair-roofs2.jpg`
  (a roof at 60 m: unchanged near the eye, as meant). The bands of `u1-rf3` are softer, not gone; no line
  shows where the wider read comes in. What still bands is not established: at that width the tile rows
  cannot be it, so look at the roof's own noise in world metres and at the zone between the two reads. A modest gain; the view of `s4-sheet.jpg` that banded worst was not retaken.
- The round lids: see 3.

**2. The edge's fade (`STREAM_FADE`).** `facadeMaterial` and `detailMaterial` (walls, roofs, relief) take the
uniform, the function and the discard as the first statement of `main()`. With the uniform as it stands before
a stream sets it (the classic app, the lite tier) nothing is discarded. In the app the uniform read
-634, -1160, 1220, 1440 at A. That is all that is shown: the lines link and the stream sets the uniform. Stills
with the fade on and off from 290 m up (`u1-fade.jpg`, three views) show no difference that is the fade's: the
two sets differ by 1 to 3 of 255 all over the city (`_milano-look-tools/fdiff.mjs`: moving cars, the sky), with
nothing gathered at the far band, and a full-size crop of the far tower is the same in both. So no thinned
block has been seen yet, still or moving. To see one, hold the edge near: replace `city.stream.fade` by a
function that sets the uniform to about x, z, 150, 400 (the module is `/src/render/cityStream.ts`), shoot from
the roofs' height with it and without, and look at walls, roofs and relief together, at what stands behind,
and at the shadows the thinned blocks still throw.
The climb and the drive need the live harness, and another lead's bench was queued under the harness's own
name the whole sitting (a second `acquire bench` is the failure 9.4s names). The jobs are written:
`_milano-look-tools/jobs-climb.json` (a climb from 19 m to 1 700 m over five seconds, eight frames to
`review/u5-climb-*.jpg`, then the stream's state): `node tools/perf/live-bench.mjs "v=next" ../_milano-look-tools/jobs-climb.json review/live-climb.json`.
The rig's `distance` and `polar` are set from the page each frame; whether the rig takes them so was not tried.
Also not checked: a block discarded in colour still stands in the shadow pass (the default depth material), so
at the edge a faded block throws a shadow until its cell leaves; the edge is 1.2 km off in a street view.

**3. Covers and breaks.**
- `lids()` of `mk.js` gives the places; of nine round lids it named near A, seven were found there and two lay
  under parked cars. Before: the concrete-filled round lid showed (pale), its ring blue; the cast one was a
  dark rust disc at the tarmac's value, lost from the driving height (`u-pair-lids-drive.jpg`, first and third
  crop; `u-pair-lids-close.jpg`). After: both read from the chase camera's height (19 m off, polar 1.15) as a
  small ellipse in the lane, the filled one pale, the cast one worn iron; the blue ring is iron; the cast
  lid's rust, an orange disc in this light, is taken half way to the same iron (this last is new this sitting).
- Density: 102 covers and breaks at full wear within 400 m of A, 35 of them round lids; on the two streets shot
  from the driving height one lid is in view at a time. That is natural; no rate was changed.
- Lettering: from 4 m straight above (`u-pair-lids-close.jpg`, full size) the foundry letters are a ring of
  marks and no word can be read; from the car they are under a pixel. No cover was swapped.
- Breaks appear: one at -728, -1132 beside a parked car (`u1-lids.jpg`, second tile), grey gravel in a ragged
  hole, right in size and tone.
- NOT done: tram streets. A station within half the street's width plus 1.2 m of a track carries no strip at
  all (`roadMarks.ts`, `ok[k]`), so H's tarmac lane has no wear, patch, lid or drain (`u4-rest.jpg`, first
  tile: a clean grey lane beside the bed). `lids()` names seven covers and breaks within 120 m of H; where they lie was not looked at.
  A way in, for the coordinator to rule on (`src/city/roadMarks.ts` is on no lead's list): lay the strip there with lines and wheel tracks off (a flag), and keep everything off the bed,
  which needs the bed's place across the street at each station (free in `mb.x`, `mb.y` where a street has no
  lane lines). A tile whose only streets are tram streets would gain a draw call: count them first.

**Cost, counted, none timed.** Draw calls: none. Samplers, texture memory, download: none. The fade: one
uniform, a distance and a compare on every wall, roof and relief fragment, a hash on those in the last 220 m.
A tower fragment: three hashes and no fetch of its own, in place of the flat tint. A shop's room at night: four
exponentials. A far roof: the same two fetches, now with explicit gradients and a round footprint (fewer taps
than the stretched one). A round lid: no new fetch.

**Still wrong, or not known.**
- The fade in motion; the walls under `?lw=-blind` and `?lw=-walls` with the fade's lines: neither was
  loaded (`-blind` compiles offline with `check.mts -blind`; `-walls` and the classic app were not compiled at all).
- `shot(name, view, scale, 'blue')` does not hold the look for a view that places the car: both frames taken
  that way came back `sera` and `vespro` (`u4-rest.jpg`, lower row). Load `?v=next&look=blue` instead: a look
  in the query is never changed by the director.
- The towers have no crown, no plant floor and no entrance storey; every tower has the same 3.6 m storey and
  1.5 m mullion. The Pirelli is one of them and deserves its own tapering plan.
- Shops at night: see above. Roofs: banding softer, not gone.

**Hand-off, in order.** (1) The fade held near, as in 2, and `?lw=-walls` loaded for `broken()`; the climb on the live harness when no
other bench waits (try `rig.distance = 900; advance(0)` in a tab first and read the uniform: if it does not
grow, the jobs' expression is dead); then a drive of 20 s from
A and from M watching the far end of each street. (2) Tram streets' strips as above. (3) `blue` from
`?look=blue` at A, Z and F3: its ground. (4) The grime mask close up, the fans at S and the tram bed in motion,
the setts in sun (`u4-rest.jpg`, second tile, is S now: the setts are a red brown beside grey tarmac).
Views used this sitting, as `{ cam: [x, z, distance, polar, azimuth] }`: towers 529, -1710, 330, 1.3, 40.5 and
-1896, -1080, 170, 1.3, -132.6; skyline 529, -1710, 900, 1.25, 40.5; roofs -446, -858, 120, 1.2, 200 and
-600, -1120, 90, 1.15, 30; lids -562.9, -1076.5 and -576.1, -1009.4 with 19, 1.15, 90 (driving height) or
4, 0.4, 0 (close); shops `{ at: A, follow: { d: 12, p: 1.45, az: 1.25 } }` at night. `mk.js` gained `night(on)`.

### 9.4v The look, seventh sitting (2026-12-10): the edge's fade seen, tram streets, roofs, setts, shops, blue

Eight loads at 1891 x 884, the first seven shot A first: `?v=next&lw=-blind` at HEAD (the "before" of everything
below and its own link check), `?v=next` with the changes, `?v=next` again after the roofs and shops were taken
further, `?v=next&look=blue`, then `?lw=-walls`, `?lw=-blind` and the classic app on the tree as committed, and an
eighth `?v=next` to try the climb's expression by stepping. Every program linked in every load (`broken()` empty:
90, 123, 90, 133, 90, 90 and 73 programs counted in the first seven); the console was read in five (the first
two, `-walls`, `-blind`, classic) and was clean; not in the third, the blue load or the eighth. Frames are
`review/v1-*` (before) to `v8-*`; every sheet named here was opened.

**1. The edge's fade, seen** (`mk.js` gained `fade(near, far)`: holds `STREAM_FADE` at that ring round the view's
centre; `fade()` gives it back to the stream). Held at 150 to 400 m and shot from 30 m over the roofs at A against
the free edge (`v-crop-f3z.jpg`, full size): the far blocks thin out pixel by pixel and the far city's plain prism
shows through each, a flat tan box where the block had its roofs and fronts; held at 100 to 150 m
(`v-crop-f3g.jpg`, `v-crop-f5.jpg`) everything past 150 m is prisms. So the lines work and the thinning is a
screen-fixed dither: still it reads as a ghost; moving, the dots stay on the screen while the block slides under
them. At the edge's real distance (1.2 to 1.44 km in a street view, in haze) that is a band a few pixels high.
- Shadows: faded blocks do NOT stop casting. The shadow pass draws them with the default depth material, which
  has no discard; a block past the edge but still held is drawn whole there. Whether it shows, by numbers: a
  street view's shadow map is 150 m either side of a point 110 m ahead of the camera, its depth 10 to 900 m from a
  sun placed 420 m out, so nothing beyond about 480 m casts into it, and the edge is 1.2 km off. In the city views
  (camera 160 m and more) the map widens with the distance (573 m at 600 m, 1 618 m at 1 700 m, read from the
  app), so there a faded block's shadow can be drawn. That it falls where the far city's prism stands in for the
  block (the prism casts nothing) is reasoned, not seen; `v-crop-f5.jpg` (H's viale, everything past 150 m gone)
  shows no stray shadow but does not resolve the stretch at 150 to 260 m where one could fall. No change was
  made. The fix, for the coordinator: a depth material with the same `streamGone` discard as each block's
  `customDepthMaterial`, attached where the blocks are built (`src/render/city.ts`, not on the look lead's list).
- The climb's jobs (`_milano-look-tools/jobs-climb.json`) now drive the rig by `frame(d, p)` as well as the
  distance (alone, the rig eased back to 19 m each frame), and log the uniform; tried in a tab by stepping:
  the rig follows and the edge grows. NOT run on the live harness: the run was queued behind four sittings and
  stopped unrun when the work was wrapped up.
- Links: `?lw=-blind` (at HEAD and as committed), `?lw=-walls` and the classic app, each with towers, a night
  view and shops drawn before counting.

**2. Tram streets** (`b3575da`, `src/city/roadMarks.ts`). The last lead's edit was sound and is kept: a station
with a tram bed in its roadway carries a strip on the tarmac beside the bed (1.6 m at least, so a cover's collar
is never cut). Added to it: a ribbon never joins across a bed (not where it changes from kerb-to-kerb to the side
of a bed, not to a station whose kerbs lie over a bed, not where the bed's edge steps more than 0.7 m from one
station to the next) and its wear fades to nothing at each break; a track near whose bed is not in the roadway
(beyond a kerb, or still ahead) leaves the street its wear but not its lines; lines need three stations that carry
them (one or two left a stub of a dash). Proved offline first (`_milano-look-tools/scan/marks.ts`, HEAD against the
tree on the real map): zebras, stop lines and the zebra ends (`crossings`) identical; painted line metres 75.51 km
against 75.43 (80 m of stubs and of lines over beds gone); plans with the beds drawn under the strips
(`v-plan-h.jpg`, `v-plan-h2.jpg`, `v-plan-s.jpg`): nothing lies on a bed. In the app: H's lane from above,
before | after (`v-pair-h.jpg`, lower row: a patch, sealed cracks), and from the driving height a cover in the
lane (`v2-hl1.jpg`) and the twin carriageway beside its bed with a double cover, a drain, lids at the bed's edge
(`v2-hl4.jpg`). S is setts, so it gains nothing. The overlapping twin ways of H's viale (two OSM ways of 24 m, 4 m
apart) each lay their own strip, so there the wear is drawn twice; a map matter.
- Cost: strip triangles 106 098 to 119 504 (+12.7 %), 20 km of new strip; 400 m tiles with strips 130 to 132:
  two tram-only tiles at the map's edge (5, 2 with 48 triangles; -6, 2 with 55) add a draw call each when in
  view, none in the shadow pass (strips cast nothing); at 800 m cells, none. The marks' build, run offline: 1.04 to 1.24 s.

**3. Roofs** (`b3575da`). The banding was found by taking the roof's shader apart in the app (one recompile per
guess, no reload): not the sun's shadow (off: bands stay), not the ambient occlusion, the air, the environment
or the roof's noise; with the colour flat the bands went, and with the photograph's colour left out they went. The
coppi picture is lit unevenly across itself, so its copies make a grid of squares a shade apart every 1.4 or
2.5 m: a checker on a near roof (`v-crop-n1.jpg`, left), soft bands on a far one seen along (`v-crop-rf1-v5.jpg`,
left, the flat roof and the dark slope). Now the tiles are taken against the picture's own mean over a quarter of
it (a second, fixed-level read), and where the rows have gone to their mean (`far`) the picture gives way to the
roof's noise in world metres; the finer scales of that noise also give way before two pixels (a filter; they were
not the cause). After: `v-crop-n1.jpg` right (tiles each their own, no grid) and `v-crop-rf1-v5.jpg` right (no
bands). Those two "after" frames were drawn by the shader patched in the running page; the committed source,
loaded fresh (`?lw=-blind`, roofs untouched by that switch), draws the same (`v-crop-rf1-final.jpg`; `fdiff`
1.4 to 5 grey levels, moving cars and grain). Cost: one fetch of the colour array at a fixed level on a tiled
roof's fragment, a `fwidth`.

**4. Setts in sun** (`b3575da`). Before, the fans at S read one honey-terracotta, cube for cube (`v-crop-setts.jpg`,
left, full size). Each cube now keeps its difference from the picture's mean hue, laid on a violet grey: grey, rose
and violet-brown stones, warmed by the sun, the grade untouched (`v-crop-setts.jpg` right, `v-pair-setts.jpg`).
Measured in the close view (`rg.mjs`, mean R/G): the open field 1.52 to 1.39; a fresher, less greyed field
1.58 to 1.52, so less red but now redder than the field round it, where before the two were nearer. Cost: a
division and a mix.

**5. Shops at night** (`b3575da`). Before, a lit shop was a grey sheet with a counter (`v-crop-nshops.jpg` left).
Each downlight now throws a scallop down the back wall, a hard-rimmed cone that opens as it falls (the soft wide
ones of 9.4u ran together into an even wash); the light is a warmer white (about 2800 K), stronger, and the back
keeps its light (`v-crop-nshops2.jpg`: left before, right after). The whole night frame is darker in some later
loads: the upper fronts measure 15.6, 15.3 and 15.5 (mean grey) in the loads where S was shot before night was
turned on (the first, the second, `-walls`) and 9.3 and 10.0 where it was not (the third, `-blind`); those fronts
run none of the changed code. So it is load order (S is where the director turns to `vespro`), not the shops.
Cost: an `abs`, a `smoothstep` and a `step` on a shop's back wall, at night only. Closer to rooms, not there: there is no light on the pavement in front of a lit
shop, which is the strongest cue a real one gives (that is the night lights' work, `nightLights.ts`).

**6. The blue hour** (`b3575da`). From `?look=blue` (`v-pair-blue.jpg`: A, Z, H; `v-crop-blue-f3.jpg`: F3): its
shade, which is all of it with the sun at 3 degrees, went to black under the older contrast line, and the thick
default air turned the city an orange murk from above. Under `hot` it now takes the pivot curve (a little warm),
a brighter, greyer sky light, a warm bounce, the last sun on the roofs, a thin air and the filmic curve: a slate
blue street under warm fronts and a glowing end to each street; from F3 the roofs warm, the streets blue. A look
set with `stage.setLook` draws its leaves a frame late (programs compile): shoot twice. These frames come from a
load begun under the old values and retuned in the page; a fresh `?look=blue` load: see below. Cost: none (values
only; the filmic curve is the one `sera` already uses).

**7. Not changed.** The grime mask's sideways tiling: close up along the fronts at A from 9 to 30 m
(`v1-wall.jpg`, `v1-wall2.jpg`, `v1-foot.jpg`), no repeat of the foot's 3.4 m or the blotches' 9 m could be
followed (the rusticated bases cover most feet). That is three frames of one street: not a full answer. A second read at another width, crossfaded in
fields, is written and compiled but not in the tree: `_milano-look-tools/wip-walls-grime.patch`.

**Still wrong, or not known.**
- The fade is a dither fixed to the screen; a block thins to a plain tan prism. At 1.2 km it is a few pixels;
  in a climb it is wider. Not changed (the dither is the world lead's `STREAM_FADE`, the prisms `farCity.ts`).
- Tram-street wear is drawn twice where two ways overlap (H's viale).
- Shops: no light on the pavement in front. Night as a whole reads grey and flat (outside these files).
- NOT run, all three queued on the live harness and stopped unrun at the wrap-up: the climb in real time
  (`jobs-climb.json`), the fans at S and the tram bed in motion (`jobs-motion.json`, which places the car only
  after a throwaway shot at 12 s), and a fresh `?v=next&look=blue` load (`jobs-blue.json`: A twice, Z, H, F3).
  The blue look as committed has been judged only in a load retuned in the page, never in a fresh load.

**Hand-off** (the sitting ended at the owner's wrap-up; everything above is committed, nothing half-done is in
the tree, the desk lock is released, no server or bench of this sitting runs). (1) Run the three harness jobs
named above: `node tools/perf/live-bench.mjs "v=next" ../_milano-look-tools/jobs-climb.json review/live-climb.json`,
the same with `jobs-motion.json`, and `"v=next&look=blue"` with `jobs-blue.json`; open every frame, and check the
climb's log reaches 1 700 m. (2) Faded blocks' shadows: the depth material named under 1, in `city.ts`.
(3) Light from a lit shop onto the pavement, with the night lights' owner. (3) The towers' crowns and entrance storeys, the Pirelli's own plan (9.4u). (4) If a
grime repeat is ever seen, the patch above. Views added: the fade over the roofs at A `{ cam: [-634, -1160, 100,
1.3, 103.3] }`; H's lane from above `{ cam: [1200, 1388, 12, 0.55, 111.7] }` and at the driving height
`{ cam: [1199.5, 1399.3, 19, 1.15, 111.7] }`; the setts close `{ cam: [-404, 129, 7, 0.95, -4] }`; a near roof
`{ cam: [-416, -803, 40, 0.75, 200] }`; shops at night `{ at: A, follow: { d: 7, p: 1.52, az: 1.5 } }`.
Tools: `scan/marks.ts` (`npx tsx marks.ts x,z,R[,r] [dump|plot name]`), `vcrop.mjs` (side by side crops).

### 9.5 Revised plan

| # | Step | Files | Accept on |
|---|---|---|---|
| 1 | Owner looks at the slice: H, S, the drive | — | his yes on the look |
| 1b | Owner decides H: keep it and fix the viali in the map build (road widths, the tram reservation as a median, after the driving test), or move the hero frame to a street the map has right (`p5-A.jpg`) | `tools/build-map.mjs` or section 6 | H |
| 2 | Street life by rule: parked cars near the hero frames (needs the simulation's layout: after the driving test), bins, bollards, signs, bicycles, cafe tables under awnings | `streetFurniture.ts`, new prop builders | H, S |
| 3 | Facade kit, second pass: three more window orders, arched and pedimented openings, quoins and corner bays, attic storeys, loggias, real shutter leaves near the camera, shop layouts by trade | `facadeRules.ts`, `facadeMaterial.ts`, `buildingsNext.ts` | H, S at 1:1 |
| 4 | Far relief: balcony and awning impostors in the wall shader, so nothing appears as cells load | `facadeMaterial.ts` | a 60 s drive |
| 5 | Street direction: tangent from the road graph for masselli, trottatoie, slab pavements in the centre; squares, lawns | `streetMaterial.ts`, `pavement.ts`, the map build | S, a centre street |
| 6 | Reflections of the real street (a probe re-rendered along the drive, or screen-space on glass and wet stone) | `stage.ts` | H |
| 7 | Temporal anti-aliasing in place of SMAA; cloud shadows | `stage.ts`, `sky.ts` | a 60 s drive |
| 8 | Night for the new city: lamps that light stone and facades, rooms | `nightLights.ts`, `facadeMaterial.ts` | N |
| 9 | Move the building, pavement and overhead passes into the map build; lite and phone fallbacks | `tools/build-map.mjs` (after the driving test) | load time, phones |
| 10 | Make `?v=next` the default; overlay redesign, perception layer, camera library (stage-1 steps 6 to 8) | `flags.ts`, `hud.ts`, `cameraRig.ts` | F |
| 11 | One performance sitting | — | 60 fps at H, D, C |

### 9.4w Traffic: cars that drove through each other (2026-12-10)

The owner: "Also fix the cars driving through each other". His frame (`review/owner-cars.webp`) is Piazzale
Biancamano from above (identified against `review/ov-area-1463.jpg`), the network's car on its way up Via Legnano to
Via Tommaso da Cazzaniga, a white car merged into its rear corner. (What he also saw as a garbled car was the Punto's
broken far copy, its wheels built 1.4 m out; that is the render side's, fixed there.)

**How it was counted.** `tools/audit/overlaps-traffic.ts` runs the app's world headless (`setupLikeApp`: 130 cars in
the 540 m bubble, 10 trams, the parked cars; the network's car from the Castello to the Duomo and cruising on, as the
app starts) and after every step finds every pair of outlines that overlap: cars and the network's car as the
simulation's 4.3 x 1.85 m, trams as their five drawn modules at the model's width (2.65 m), parked cars as cars; and,
counted apart, the drawn models with their mirrors (Fiat 500 3.66 x 1.88, Punto 4.07 x 1.94, Prius 4.48 x 2.00, the
network's car 3.77 x 2.11, by the model each car wears). Pairs on different levels never count: a tunnel and the street
above it, a bridge deck and the street under it (below). An overlap is an episode from the step two outlines first
overlap until they have been apart for a second; it counts when its deepest point is 0.15 m or more (the least push
that parts them; shallower ones are touches). Six seeds of ten minutes; results in `research/overlaps/` (every
multi-seed run in `runs/`, added up in `runs/SUMMARY.txt`: `main-*` the main without the branch, `final-*` the branch on it, `base-*` the old main, `after-*`
the change alone on the old main, `nobox-*` and `rect-*` the two switches below).

| | main (`b0e3e7f`) | `traffic-fit` on it |
|---|---|---|
| overlaps of 0.15 m or more | 208 in 2,239 car-km (0.093 per car-km) | 8 in 2,210 car-km (0.004 per car-km) |
| within 160 m of the network's car | 23 | 4 |
| touches under 0.15 m | 34 | 16 |
| car with car | 112 (on the old main: 61 across, 22 a knot's pass, 16 face to face, 15 edging aside of 114) | 0 |
| car with tram | 92 (on the old main 103: 36 a tram appeared on a car, 22 across, 15 alongside, 12 a car appeared) | 4, 0.16 to 0.19 m deep |
| the network's car with a car or tram | 4 | 4 (0.21 to 0.61 m: three with only the network's car moving, one with both) |
| by the drawn models | | 10, 4 of them only by the models' size (a Prius or Punto with its mirrors against a tram's flank, 0.15 to 0.24 m); none car with car |

(The old main, `7f6aa58`, before the world's lane fit: 220 in 2,197 car-km, 0.100 per car-km, 30 in view.) The worst
spots there were the junction of Viale Giovanni Milton, Via Mario Pagano and Via Antonio Canova (23 overlaps in the
hour) and Largo Paolo D'Ancona (14). Nothing was counted at a bridge deck before.

**Why.** Traffic was solid only to the network's car. Against other cars, trams and parked cars a car had its rules
and nothing else: a leader straight ahead in its lane, an oncoming car within 1.4 m of its line, a crossing car's
predicted path, the rules of the road at junctions and rings. Wherever they misjudged, it drove on through:
- a car on a ring never saw a car waiting to enter it, even with its nose in the ring lane; a car with the right of
  way drove into one standing in the junction;
- on two-way streets under 4.5 m the two lane lines are closer than a car is wide, and an oncoming car counted only
  within 1.4 m;
- the knot breakers drove through by design: a pass ignored the passed car's body with its path, the long-knot squeeze
  ignored all traffic for 8 s, two cars face to face inside each other both passed, and a car edging aside shuffled
  sideways into whatever was there;
- trams looked for what was in their way along a straight line from the front, 1.75 m either side: they missed cars
  across the track with a nose or a tail and passed oncoming cars 1.75 to 2.25 m off through their flanks; a car saw a
  crossing tram's flank only within 6 m; trams appeared on top of cars; a tram that turned round was laid anew along
  the piece of track under its rear, which on a short piece piled 30 m of tram into 5 (Corso Magenta); and the
  simulation kept cars from eight 4.4 m pieces along a tram's trail while it is drawn as five rigid modules up to
  9.2 m long, which on a curve stand up to 0.7 m off the track (a car clear of the pieces stood inside a module's
  flank at Piazzale Biancamano, 1.08 m deep, seen in the app);
- the network's car was kept apart by two circles a car, which leave a car's corners 0.4 m proud: a car turning in
  behind it could stand with its corner in the network's car's rear corner, as in the owner's frame.

**What changed** (in `src/sim`; nothing on the render side):
- `outline.ts`: the drawn outline as a rectangle (a tram's body takes its module's) and its overlap depth, one function
  for the simulation and the audit.
- `traffic.ts`: a step after which a car's outline would overlap any body on its level, where it did not or less
  deep, is undone and the car stands (the old rule held for the network's car only, with circles). Each step a car
  looks along its lane line (to its stopping distance and 8 m more) and along the arc it is steering (3 m) for bodies
  its outline would meet: standing ones anywhere on that stretch, a tram across its way moving or not (0.3 m more from
  its flank), moving ones within 6 m; a tram that stands waiting for the car is not in its way (it clears the tracks).
  A knot's pass goes to a car whose own way is clear (it went to the lowest id, who drove through the car it passed);
  passes and squeezes pass others' ways, never their bodies. Facing cars in a street too narrow for both each pull
  1 m onto their kerb edge. Two cars in each other's way, or a ring of them, after 6 s (10 s for a ring): the one with
  room behind backs off at walking pace up to 3 m and stands up to 8 s while the other passes. And the junction-box
  rule is on: a car enters a junction only when nobody stands in it across its way out (off until now, as knots
  dissolved anyway; solid, six cars and two trams wedged at Corso Sempione and Via Antonio Canova for good in one
  drive of eight on the old main; on the main, over 8 drives, 1,894 car-samples standing over 45 s without the rule
and 223 with it).
- `trams.ts`: the front's outline runs along the curving track to find what is in the way (a margin of 0.15 m only for
  what stands across it); the modules never step into a car; a tram appears only where it stands clear and turns
  round in place. The simulation's tram is 2.4 m wide, as Milan's are: the map puts car lanes 2.2 m from an oncoming
  track (`Streets.markTramLanes`), and kept apart at the model's 2.65 m every such car and tram waited for each other.
- `world.ts`: the network's car is in the obstacle field when traffic is first scattered round it.
- `decks.ts`, `streets.ts`, `obstacles.ts`: bridge decks over other roads are a level of their own, from the map's
  bridge flag (bit 4; tunnels as before from bit 32): a bridge that crosses another road's segment is a deck, the
  Cavalcavia Eugenio Bussa over Via Giuseppe Ferrari and an unnamed 4.5 m bridge over a tunnel near (-75, -1661). The
  other bridges (Viale Pietro e Maria Curie, Via Carlo Farini, Viale Gorizia, Via Andrea Massena, Via Abbondio
  Sangiorgio, Via Mario Pagano) have no road under them and stay the street. Within 10 m of where a deck lands a car is
  on both. Levels are masks now (street, tunnel, deck), and parked cars and trams take the level of where they stand.
  Round the Cavalcavia (2 x 4 min) six pairs passed over and under each other, uncounted and not stopping for each
  other. When the world's per-road layer lands, it replaces the flag in `Streets.levelAt` and `Streets.pointLevel`.
- `agent.ts` (off): `CRASH_OUTLINE=1` makes the network's car crash on its drawn outline too. Measured on the change
  alone on the old main (seeds 1 to 3, 20 min each): its incidents rose from 5 in 21.9 km to 13 in 19.2 km, and its overlaps with cars
  fell (the deepest 0.64 m to 0.19 m, ten minutes a seed). Left off: it
  changes what the network is scored on, the remaining overlaps of the network's car are its own driving (corners it
  scrapes past at 0.2 to 0.6 m, four in the hour), and the way to remove them is to train with that test, the owner's
  call.

**Side effects**, the main against the branch on it (the same seeds; a second comparison, the change alone on the old main
before the box rule and the trams' modules, in brackets):
- Cars standing over 45 s (`tools/audit/stalls.ts`, 8 seeds x 10 min, car-samples by what holds them): main 1,822
  (1,701 a tram, 78 the network's car, 42 a light), the branch 223 (82 a ring of cars, 70 a tram, 59 the network's car,
  12 a light). (Old main 474; the change alone 2,318, of it 2,228 in one seed: six cars and two trams wedged at Corso
  Sempione and Via Antonio Canova, which the box rule now prevents.) With the box rule off on the branch: 1,894, so it
  stays on.
- Traffic round the network's car (`tools/audit/_trafficflow.ts`, seeds 21 to 26 x 15 min): main standing 39.9% of
  car-time, 10.8% over 60 s, 11.4 km/h; the branch 32.0%, 2.9%, 12.8 km/h. (Old main 23.1%, 0%, 15.1 km/h; the change
  alone 33.6%, 4.2%, 12.8 km/h: on the old main the change made it worse.)
- The network's incidents (`tools/audit/incidents.ts`, 6 seeds x 20 min): main 10 in 38.0 km (0.26 per km: 5 stalls,
  3 side or crossing, 2 into the car ahead); the branch 5 in 40.9 km (0.12 per km: 3 into the car ahead, 1 side or
  crossing, 1 stall). (Old main 0.25 per km; the change alone 0.34, more of them into the car ahead: traffic stood
  where the network's car did not expect it.)
- The network's car stood over 75 s (`tools/audit/jam-probe.ts`, 4 seeds x 15 min, its own starts): never on main
  nor the old main; 3 times on the branch (2 counted as stalls), each behind a knot of cars and a tram at Largo Paolo
  D'Ancona, the knot that used to dissolve by cars passing through each other (8 for the change alone, 6 with the box
  rule off). This is the one measure still worse than main.
- Training world (`tools/audit/determinism.ts`, 48 validation trips twice): repeatable on the branch; 39 of 48
  arrived (and 39 for the change alone on the old main, as before it).
- The step's cost, measured apart before the box rule and the trams' modules (headless `World.step`, 3 seeds x 2 runs
  x 3,600 steps): 1.88 ms on the old main, 2.37 ms with the change on average (median 1.41 to 2.09 ms), of which traffic
  1.49 to 1.90 ms: about 0.5 ms more a step, a step every other frame. Handed to the perf lead.

**What is left.** The network's car still scrapes cars with its own corners (4 in the hour, 0.21 to 0.61 m; its crash
test, above). Trams brush cars beside the track by up to 0.19 m (the model is drawn 2.65 m wide against the
simulation's 2.4; 0.24 m counting a Prius's mirrors). And the dense tram junctions now queue and, at times, knot for
minutes where cars passed through each other before; out of sight a knot dissolves (its cars leave the road after
20 s), in view it waits.

**Frames** (the live harness at 1891 x 884; `tools/audit/overlap-frames.mjs` puts the network's car near a spot, steps
the page's world held and searches up to 4 min for the first overlap of 0.3 m within 45 m, keeping the deepest of each
kind; the page's world is not the tools' world, not even on the old main, so spots are searched, not replayed).
Before, served from an export of the old main with the audit only (its first commit here): `review/ov-before-biancamano.jpg` (two cars wedged corner into corner on
the tracks, 0.32 m, 19 s in), `review/ov-before-ancona.jpg` (the network's car and a car side by side inside each
other, 0.31 m), `review/ov-before-milton.jpg` (two cars corner into corner in the junction, 0.34 m). After, the branch
on the main, the whole 4 min each: `review/ov-final-biancamano.jpg` (nothing past 0.09 m, a car and a tram),
`review/ov-final-ancona.jpg` (no car with car; a tram and a car 0.23 m, the network's car into a car 0.49 m),
`review/ov-final-milton.jpg` (nothing).

**What the network's car meets differently.** Traffic, trams and parked cars no longer drive into each other or into
it at corners (traffic keeps a 4.3 x 1.85 m rectangle clear of it, where it kept two circles); cars stop for anything
standing in their lane outline, including a nose in a ring or a car in the junction, keep out of a junction box with
someone standing across their way out, and sometimes back off up to 3 m in a knot, so queues and give-ways hold where
cars used to slip through; on narrow two-way streets two cars pull onto their kerb edges; trams wait for oncoming cars
within 2.2 m of their track (they passed through them), stop for cars across the track with a nose or a tail, keep
their modules out of cars, never appear on a car and turn round in place; on and under the Cavalcavia Eugenio Bussa
nothing on the other level is seen or met, its rays included. Knots at the dense tram junctions can hold it up.

### 9.4x Traffic: knots at the start and at the tram squares (2026-12-11 to 12-16)

The owner, right after the app's start at `?v=next`: "Deadlocks on spawn even". His frame
(`review/reported-1211/22-biancamano-deadlock.webp`) is Piazzale Biancamano from above: a tram across the junction, cars
from four directions nose to nose in the junction and on the tracks, queues behind them, the network's car waiting at
the bottom. A map-wide audit of what the simulation reads (2026-12-12, `tools/audit/simworld-*.ts`) then ranked the
world's own faults behind the failures of the training trips: trams dwelling in junctions, tram crossings with no rule
or on the same green as the car, crossing streets green together at 50 lights, a third of the trips starting inside a
junction, the dense tram squares half lit.

**How it was counted.** New probes, all on the app's world as `src/main.ts` sets it up (`setupLikeApp`: 130 cars in the
540 m bubble, 10 trams 180 m apart, two route searches a step):
- `tools/audit/start-knots.ts`: the first 180 s after the start, traffic within 150 m of the network's car: the share of
  its car-time standing 30, 60 and 120 s or more, and every half second the rings of waits (each car's blocker, a
  standing tram's through `Trams.waitOnOf`, the network's car through `Traffic.heroLead`), with the longest a car stayed
  in one. Starts: `app` (the Castello to the Duomo), `next` (`?v=next` as it opens: then the car put on the bastione,
  `HERO_START`), `nextb` (the same, sent to Piazzale Biancamano at once, the reported frame).
- `tools/audit/junction-watch.ts`: a junction watched from a fixed point for 10 minutes, the traffic, trams and parked
  cars living round it and the network's car off the road: standing shares, rings, the longest wait at a red line, and
  what holds standing trams and cars.
- `tools/audit/lights-check.ts`, `tools/audit/tram-crossings.ts`, `tools/audit/tram-stops.ts`,
  `tools/audit/tram-giveway.ts`: map-wide, the lights' phase groups, every place a tram line crosses a junction's box
  and what governs it, where trams stand at stops and reds, and how often the give-way input warns of a tram.
- `tools/audit/knot-frames.mjs`: frames of Piazzale Biancamano 30, 55 and 180 s after the start at `?v=next`.
- The audits of 9.4w take `START=next` for the `?v=next` opening; the overlap audit counts the network car's kilometres
  and incidents too.

Every change below has a switch. With all of them off the world was the one before (`fdfb52a`) step for step (the start
probe on two seeds, the same to the last figure), checked before the main's later world fixes (lanes, tunnel seams) were
merged into the branch. "Before" in the tables is `fdfb52a` itself, run with the same probes.

**Why.**
1. *The start at `?v=next`.* The traffic is put down round the Castello, then the car is placed on the bastione 1.1 km
   away. Every car came back on the road within two seconds, on the few routes planned so far near the new place (26 to
   38 routes, up to 22 cars on one), 24 to 29 of them within 120 m of Piazzale Biancamano. Cars put down in junctions
   (10% of them) and on tracks (21%) were no more often in the knots than elsewhere; the density was the cause.
2. *Rings through trams that nothing opened.* A car waits on a tram across its way, the tram on a car in its way, that
   car on another tram, which waits on the first car: two trams on the two tracks through Piazzale Biancamano, each with
   its body across one carriageway and its nose at a car on its track in the other. The breakers acted only where a car
   waits on a car.
3. *Lights.* An approach's phase group was its bearing against one axis per controller: at five-arm squares, Y junctions
   and skewed piazzas crossing streets were green together (50 lights, 283 pairs), and a tram took the group of its
   track's bearing, green with a car crossing its tracks at 188 of its 531 lights. Of the 1,529 places a tram line
   crosses a junction's box with a street across it, 38% were governed by nothing, 17% lit for both on the same green,
   4% lit for the cars only (the track passed the lit nodes more than 8 m off); 144 of the trams' 517 stop lines lay
   inside the junction they governed. Largo Paolo D'Ancona had one light for its five junctions; Piazza Cordusio none.
4. *Trams standing in junctions.* A tram dwelt wherever its count ran out: 43 of 80 dwells in a junction's box. At a red
   it stopped 9 m short of its light, with its tail where it fell.
5. *Largo Paolo D'Ancona, watched.* Moving one lane of a two-way piece off an oncoming track put it 1.46 m from the
   other lane, so every car met the next nose to nose; the junction-box rule counted a car standing in the oncoming lane
   as across the way, and the heads of Corso Magenta's two queues each waited on the other; a car at its trip's end
   never found a way on, as `Route.project` looks 40 samples on from its hint and the hint was the route's start (four
   in five of the ways on that came to that check failed it), and stood in the lane for good; a tram 365 m off on the
   tracks beside a car's lane held it at the start of a one-lane stretch; trams queued behind cars stood with their
   tails across the junction behind; cars turning off Corso Magenta waited on a queue crawling across their turn, with a
   tram and a queue behind them.
6. *Trip starts.* A third of the training trips began inside a junction's box (9% in a lit one, past its stop line,
   where no stop list holds the first node), a sixth on tram tracks.

**What changed** (in `src/sim`; nothing on the render side):
- `traffic.ts`:
  - a car is never put down within 10 m of a junction's node along its way, on tram tracks, within 30 m short of a body
    standing in its lane, or on a route two other cars drive (`SPAWN_RULES`);
  - a ring that runs through a tram: after 6 s one of the cars the ring's trams wait on backs off at 0.8 m/s up to 6 m
    and stands while the tram is within 25 m (`TRAM_CLEAR`; asking only a car across the tram's way measured worse at
    Largo D'Ancona, 34.4 / 20.8 / 12.7% against 28.9 / 14.6 / 7.5% over 12 seeds, and was dropped); a car that backs
    into the car behind it makes that car back off in turn (`ROOM_CASCADE`);
  - nose to nose with the network's car for 8 s, the car in front of it backs off up to 4 m (`HERO_ROOM`);
  - the junction-box rule counts only bodies the car's outline would meet on its way through the box (`BOX_PATH`);
  - a way on is matched to the car from where it stands (`CONT_HINT`); at its trip's end a car waits on nothing, and
    after 8 s takes a fresh trip from its street (`END_REPLAN`); no way on whose new part puts the body off the road
    (`ROAD_BODY`; every metre of the new part, as `Route.offRoadAt` walks a trip), and a fresh trip takes its search
    from the step's budget (`REPLAN_BUDGET`);
  - at a one-lane stretch a tram holds a car only where the car's lane runs on its tracks (`ONE_LANE_TRACK`);
  - a tram's path is watched about 5 s ahead, 42 m at its full speed, onto its next piece of track (`TRAM_LOOK`; in
    `trams.ts`, `TRAM_AHEAD`);
  - held 30 s at a junction by what will not move, a car takes another way on from the junction ahead whose next stretch
    is clear (`DETOUR`).
- `world.ts`: the car placed further away than the bubble: the traffic is put down anew round it, as at the start, the
  running trams in the field (`RESCATTER`).
- `signals.ts`: approaches that cross (45 to 135 degrees) never share a phase group (`SIG_CONFLICT`): as many groups as
  the crossings need, up to four of cars, given green in turn to those with someone waiting; with three or four the
  greens end sooner and run on for no tram, so a red lasts about a minute (`CYCLE_SHARE`). A tram takes the group of the
  cars that run along its tracks, or a group of the trams' own, green only when a tram calls for it. Lit squares take
  their unlit tram junctions within 30 m, and four or more unlit tram junctions with no light within 60 m get lights of
  their own (`SQUARES`; Cordusio among 7).
- `trams.ts`: a tram's light covers its tracks across the whole junction box, its line a metre before the box
  (`BOX_LIGHTS`); it dwells only where its whole body is clear of every junction's box, and waits at a red clear of the
  junctions behind it (`TRAM_KEEP_CLEAR`); it stays out of any junction it can't clear, lit or not (`TRAM_BOX_ALL`).
- `streets.ts`: the two lanes of a two-way piece stay a car's width apart where one moves off a track (`TWIN_LANES`);
  where tracks run and how far a junction's box reaches, for the trips and the rules.
- `trips.ts`: a trip starts where the car stands clear of every junction's box and tram track, from a later node within
  80 m if it must (`TRIP_CLEAR`); traffic's trips are untouched.
- `rules.ts`: rule 6, a car crossing a tram track gives way to the tram unless the lights keep them apart: the give-way
  input now warns of it (`TRAM_GIVEWAY`).

**Before and after.** Before: the world before the branch (`fdfb52a`). After: the branch's tip. The start probe, 12
seeds of the first 180 s, traffic within 150 m of the network's car:

| Start | Standing 30 / 60 / 120 s or more (share of car-time) | Cars standing 60 s | Starts with one | Network's car standing 60 s | Longest ring |
|---|---|---|---|---|---|
| Plain app (the Castello), before | 0.1 / 0 / 0% | 0 | 0 | 0 starts (longest 27 s) | 9 s |
| Plain app, after | 0.3 / 0 / 0% | 0 | 0 | 0 (37 s) | 22.5 s |
| `?v=next` as it opens, before | 14.9 / 6.6 / 0.2% | 126 | 6 of 12 | 4 (stalled at 90 s) | 108 s |
| `?v=next` as it opens, after | 3.9 / 0.1 / 0% | 5 | 3 | 1 (63 s) | 23.5 s |
| Sent to Piazzale Biancamano, before | 16.3 / 7.4 / 0.6% | 162 | 9 | 6 (stalled at 90 s) | 108 s |
| Sent to Piazzale Biancamano, after | 6.4 / 0.2 / 0% | 14 | 4 | 1 (66 s) | 4 s |

(The standing 30 s share after is mostly red lights: the junctions that were green for crossing streets together now
hold one of them.)

The two tram squares watched from a fixed point (`junction-watch.ts`, 12 seeds of 10 minutes, cars within 60 m):

| | Standing 30 / 60 / 120 s or more | Longest a car stayed in a ring | Longest red wait | Tram time held by cars |
|---|---|---|---|---|
| Piazzale Biancamano, before | 44.5 / 36.5 / 28.5% | 544 s | 77 s | 6,338 of 16,451 s |
| Piazzale Biancamano, after | 22.3 / 0.8 / 0.2% | 18.5 s | 68 s | 1,710 of 14,407 s |
| Largo Paolo D'Ancona, before | 69.5 / 61.3 / 49.0% | 520 s | 70 s | 12,766 of 16,467 s |
| Largo Paolo D'Ancona, after | 28.9 / 14.6 / 7.5% | 136.5 s | 78 s | 4,965 of 10,691 s |

(Six seeds are not enough there: one commit gave 20 / 9.7 / 3.7% on seeds 1 to 6 and 33.7 / 18.4 / 7.6% on 7 to 12. A
seed in a few locks for minutes and decides the sum; every figure here is over the twelve. The standing 30 s share after
is mostly the lights.)

Map-wide (`lights-check.ts`, `tram-crossings.ts`, `tram-stops.ts` 3 seeds of 5 min, `simworld-trips.ts` 1,000 trips,
`tram-giveway.ts` 400 trips):

| | Before | After |
|---|---|---|
| Crossing approaches green together (45 to 135 degrees) | 283 pairs at 50 lights | 0 |
| A tram green with a car crossing its tracks | 188 of 531 tram lights | 1 of 679 |
| Junction tram crossings governed by nothing / a sign / lights apart / lights together / the cars' light only | 37.9 / 14.3 / 25.6 / 16.6 / 3.9% | 32.1 / 12.8 / 53.5 / 0.2 / 0% |
| Tram stop lines inside the junction they govern | 144 of 517 | 0 of 584 |
| Tram dwells in a junction's box | 43 of 80 | 0 of 76 |
| Tram red waits with the body across another junction | 9 of 51 | 11 of 55 |
| Training trips starting in a junction's box / a lit one / on tram tracks | 33.0 / 8.9 / 15.3% | 0 / 0 / 0.2% |
| Tram crossings in trips where the give-way input warns | 200 of 639 | 357 of 639 (all 108 unlit ones, 165 of 166 turns across) |
| Controllers (car groups 1 / 2 / 3 / 4; with trams' own groups) | 226 (12 / 214 / 0 / 0; 0) | 233 (9 / 176 / 45 / 3; 40) |

The app's world (the audits of 9.4w; the Castello start unless it says `?v=next`):
- Overlaps of 0.15 m or more (`overlaps-traffic.ts`, 6 seeds x 10 min): before 8 in 2,204 car-km, six of them a car and
  a tram (0.20 to 0.23 m) and two the network's car into a car; after 3 in 2,203 car-km, all three the network's car
  into a car (0.30 to 0.52 m), none car with car or car with tram.
- The network's incidents (`incidents.ts`, 6 seeds x 10 min, the shipped network): before 2 in 18.5 km (0.11 per km),
  after 3 in 16.3 km (0.18 per km: two into the car ahead, one at a crossing). With the old lights on the new traffic it
  had 6 in 17.5 km. (The shipped network reads 19 inputs: none of the give-way input.)
- The network's car standing 75 s (`jam-probe.ts`, 4 seeds x 15 min): before 4 times (two in knots without it) and 5
  stalls; after none, and no stall (6 standings of 30 s, from 11).
- Cars standing over 45 s (`stalls.ts`, car-samples by what holds them), 8 seeds x 10 min: before 68 (29 a light, 30 the
  network's car, 5 a tram, 4 nothing), after 144 (70 a light, 38 the network's car, 27 a tram, 9 nothing), no ring: the
  lights' extra groups hold queues longer, and at Piazzale Biancamano cars wait behind trams at their own reds. At the
  `?v=next` opening, 4 seeds x 10 min: before 3,718 (1,859 in rings, 929 a tram, 424 a light), after 69 (54 a light, 15
  a tram). The box rule as it was (`BOX_PATH=0`) gave 166 at the Castello start.
- At the `?v=next` opening (3 seeds x 10 min) the network's car drove 4.1 km with 8 incidents before (stalled in the
  knots), 9.8 km with 2 after.


**What reaches training** (`tools/train-world.ts` builds its own traffic, trams, lights and trips from the same
classes): everything above but the placement (`world.ts`). Its trips start clear of junctions and tracks (the validation
set changes with them); its lights have the new groups and lit squares; its trams stop clear of junctions; the give-way
input (46) of a 47-input network warns of tram crossings (357 of 639 crossings in 400 trips, from 200). The shipped
network has 19 inputs and reads none of it.

**Frames** (the live harness at 1891 x 884; `tools/audit/knot-frames.mjs`: the page's own `?v=next` start, the car sent
to Piazzale Biancamano at once, the world stepped held, a frame from above at 30, 55 and 180 s; the page's world is not
the tools' world, so seeds 3, 4, 5 and 11 are taken, not one). Before, served from a checkout of the main before the
branch: `review/knots/before2-s3-180-window.jpg` (the reported knot: two trams across the junction, cars nose to nose on
the tracks between them, 23 cars within 60 m standing 20 s or more, the longest 148 s), `before2-s5-180-window.jpg` (the
network's car stalled at 90 s behind it), `before2-s11-180-window.jpg`. After, the tip:
`review/knots/tip-s3-180-window.jpg`, `tip-s5-180-window.jpg`, `tip-s11-180-window.jpg`, `tip-s4-180-window.jpg`: the
junction open, the trams on their tracks, at most 8 cars within 60 m standing 20 s, the longest 54 s (at a red), no
ring.

**What is left.**
- Largo Paolo D'Ancona watched from a fixed point still knots now and then (a car stayed up to 2 min 17 s in a ring, and
  7.5% of the car-time stands 2 min or more): two cars meeting at the turn into Via Vincenzo Monti, each in the other's
  way, and cars turning off Corso Magenta across a queue that crawls the other way. Tries at them (giving way to no car
  held at its red, the car with its nose in the other's lane backing out, another way on after a minute whatever holds
  the car, keeping a queue on the tracks out of the junction behind, never asking a car twice to make room for a tram)
  measured worse or no different, and were dropped. In the app the network's car passes the square; a knot there that it
  doesn't stand in dissolves once it is 160 m off.
- Lights with three or four groups of cars hold a red for about a minute: round the network's car 3.9 to 6.4% of the
  car-time at the `?v=next` start stands 30 s or more, where with the old groups, once the knots were gone, it was 0.2
  to 1.4%; and twice as many car-samples stand 45 s at the Castello start (144 against 68). The network's car meets
  lights it was not trained with (3 incidents in 16.3 km against 2 in 18.5 km; with the old lights on the new traffic, 6
  in 17.5 km).
- A tram that passes the place it should wait at before the light turns red still stops at the light's line, with its
  tail where it falls (11 of 55 red waits had it across another junction, against 9 of 51 before): the hold is laid
  along the tram's own piece of track only.
- The new lights at the seven tram squares are drawn (their poles and heads come from the same lights) but the road
  marks paint no stop lines there yet: the marks build lights of their own.
- Training: its validation trips change with the clear starts, so a training run's numbers before and after are not
  comparable; the give-way input of a 47-input network now warns of trams, which earlier networks never saw.

### 9.4y Traffic: Largo D'Ancona's last knots, trams' tails at reds, the squares' stop lines (2026-12-16)

What 9.4x left: Largo Paolo D'Ancona still knotted now and then (a car up to 2 min 17 s in a ring, 7.5% of the car-time
standing 2 min or more, 12 seeds); a tram waiting at a red still stood with its tail across the junction behind it at 11
of 55 red waits; the seven squares lit for the trams were thought to have no stop lines.

**How it was counted.** As in 9.4x, on the app's world (`setupLikeApp`), "before" being the main as merged (`6106595`)
run with the same probes, "after" the branch as it ships, and "with the holds" the branch with `HOLD_WAY=1` (below);
and:
- `tools/audit/junction-watch.ts ROOTS=1` follows the waits of every car standing 120 s or more to where they end (a
  ring of waits, a light, a tram at a red or held, a car held by nothing) and sums them in car-seconds per place; with
  `SHOW=1` it prints each such ring once.
- `tools/audit/tram-stops.ts` counts besides, at a red wait, a tail across any junction but the one whose light the tram
  stands at, along the trail it came on (the piece of track before counts too), and the trams' kilometres and minutes at
  reds.
- `tools/audit/square-lines.ts` runs the city worker under node and counts the stop lines the road marks paint at the
  lights the squares add or join; `tools/audit/square-frames.mjs` frames those squares from above.
- `tools/audit/knot-frames.mjs` takes Largo Paolo D'Ancona too (`SPOT=ancona`: the car put down 250 m east of it).
- With every new switch off (`HOLD_WAY`, `BOX_CAP`, `TURN_CLEAR`, `TIGHT_LANES`, `TRAM_BEHIND`, `MERGE_TRAM`,
  `UNDO_WAIT`, `BOX_KEEP`, `TURN_COURTESY`) the world is main's, step for step (the start probe at Piazzale Biancamano,
  seeds 3 and 5, and the stalls audit, 3 min, seeds 1 and 2: the same to the last figure). The switches 9.4x added last
  (`ROAD_BODY`, `REPLAN_BUDGET`, `CYCLE_SHARE`) were checked the same way, each version against the one before it: the
  same.

**Why.**
1. *The tight piece of Largo Paolo D'Ancona.* Between Via Carducci and Corso Magenta the square's two-way street has a
   piece of 6 m whose lane was moved off the oncoming track (9.4x, `TWIN_LANES`) but had no room to keep a car's width
   from the other lane: 2.05 m apart, the moved lane swinging 1.7 m over and 2.2 m back at the piece's ends. Cars coming
   at each other met nose to nose in the swing and stood, giving way and backing off in turn; a tram coming along the
   track the swing crosses met them there, the car's way back held by its queue (7 min). Three such pieces in the map
   (Largo Paolo D'Ancona, Largo Quinto Alpini, Piazza Duca d'Aosta). Taking the piece in turn, from outside the junction
   before it, was tried first and measured worse: the cars waiting for their turn stood in the junction's box.
2. *Rings round the trams on Corso Magenta,* east of the square: the queues of both ways rolled into the junctions
   behind them (a car kept a box clear only behind a queue under 2 m/s, and never where its lane ran on a tram track,
   which on Corso Magenta it always does); a car turning off across the other way waited on that way's crawling queue,
   which never left it a gap, the queue behind the turning car with a tram in it waited on the car, and both ways stood
   for minutes.
3. *Cars and trams waiting on each other with no one backing off.* A car pressed against a tram's flank (every step into
   it undone, 9.4w) waited on nothing it saw, so the ring of the two was never found from the car's side; the ring
   breaker asked a car to back off for a tram that followed it on its track (backing brought it nearer the tram's nose);
   a car entering a ring gave way to a tram standing at the merge that waited on that car; a tram turning round in a
   queue of cars (two trams face to face on one track) put its new nose 4 m from a car.
4. *Tram tails.* A tram saw only the lights of its own piece of track. Where the junction behind a light lay at the
   start of a piece, its place to wait lay on the piece before, unseen: the tram arrived past it and stood at the line
   with its tail across that junction. Trams crossed 37 of their 157 stop lines at red for the same reason (the light of
   the next piece came into view too late to stop). A light's green also ended under a tram already past the place to
   wait, and a tram could appear just short of it as the amber came on. And at 14 junctions the box the trams keep clear
   of reached as far as a mouth measured 25 m to 229 m out (a street with no kerb found near the node); one by Piazzale
   Biancamano, 129 m, lay over the trams' tracks there, and a tram waiting at the next light counted itself in it.
5. *The squares' stop lines.* The road marks of `?v=next` (`src/city/roadMarks.ts`) are laid from the simulation's own
   lights, its trams told to obey them, so the squares lit for the trams get lines as any light does: 14 of the 26 outer
   approaches of the seven squares have one, against 508 of 856 over all the lights (the rest are a junction's inner
   links, open ground, or a mouth measured inside the box, by the same rules). They are painted as worn as all the
   marks. The road marks without `?v=next` (the ground's own, `build.worker.ts`) build lights without the trams, and
   have no squares.

**What changed** (on in the app unless said):
- `streets.ts`: where a lane moved off an oncoming track would lie under 2.6 m from the other lane, both lanes stay
  where the street lays them (`TIGHT_LANES`; on the track, a car makes way for a tram facing it as anywhere a lane runs
  on one).
- `traffic.ts`:
  - a car keeps a junction's box clear behind a queue moving under 5 m/s, and where its lane runs along a tram track too
    (only tracks that cross its way are kept off, `BOX_KEEP`);
  - a car crawling up to where another, turning across its way, has stood 12 s waiting on it lets it go first and stops
    short, and the ring breaker gives the turning car its turn (`TURN_COURTESY`);
  - pressed against a body for 2 s, a car waits on it, for as long as a step on would still run into it (`UNDO_WAIT`);
  - no car backs off for, or stands for, a tram following it on its track (`TRAM_BEHIND`);
  - a car entering a ring gives no way to a tram that waits on it (`MERGE_TRAM`).
- `trams.ts`: a tram turns round only where no car stands within 8 m before its new front, unless neither of the two
  face to face may, after 20 s (`TURN_CLEAR`).
- `trams.ts`, `signals.ts`, off in the app (`HOLD_WAY=1`):
  - a tram sees the lights of the pieces of track it will take, 160 m on; at red it waits where its whole length clears
    every junction's box but the light's own and every place two tracks cross, measured along its way (behind a box,
    behind the one before it, as far back as it must); it calls the light from there (`CROSS_HOLD`);
  - once past that place, or too close to it to stop there, the light holds its green until the tram is over the line,
    20 s past its longest at most (`Signals.commit`); a tram never appears past that place nor too close to it to stop;
  - behind a standing tram, a tram closes up instead of holding 60 m back where that fell, in a junction's box;
  - a junction's box, as the trams keep clear of it and take its lights, reaches 20 m from its node at most (`BOX_CAP`;
    without the holds it moved a few trams' lights at Largo Cairoli, where the trams then stood in a knot).

  With them the trams' tails stay out of the junctions behind their lights, but the trams, no longer running the reds of
  the next piece's lights, waiting well back and served at their lights in turn, hold the cars (the table below). They
  stay off until the lights serve trams and cars both.

**Before and after.** The start probe (12 seeds of the first 180 s, traffic within 150 m of the network's car):

| Start | Standing 30 / 60 / 120 s or more | Cars standing 60 s | Network's car standing 60 s (longest) | Longest ring |
|---|---|---|---|---|
| Plain app, before / after / with the holds | 0.3 / 0 / 0%; 0.9 / 0 / 0%; 0.3 / 0 / 0% | 0; 0; 0 | 0 (37 s); 0 (51 s); 0 (31 s) | 22.5; 1.5; 2.5 s |
| `?v=next` as it opens | 3.9 / 0.1 / 0%; 2.2 / 0 / 0%; 3.3 / 0 / 0% | 5; 0; 0 | 1 (63 s); 0 (56 s); 1 (60 s) | 23.5; 4; 7 s |
| Sent to Piazzale Biancamano | 6.4 / 0.2 / 0%; 4.8 / 0 / 0%; 6.5 / 0.1 / 0% | 14; 0; 7 | 1 (66 s); 0 (54 s); 2 (64 s) | 4; 3.5; 5.5 s |

The two tram squares watched from a fixed point (12 seeds of 10 minutes, cars within 60 m):

| | Standing 30 / 60 / 120 s or more | Longest a car stayed in a ring | Rings of 30 s or more | Longest red wait |
|---|---|---|---|---|
| Largo Paolo D'Ancona, before | 28.9 / 14.6 / 7.5% | 136.5 s | 39, in 10 seeds | 78 s |
| Largo Paolo D'Ancona, after | 18.0 / 2.3 / 0.7% | 27 s | 1 | 77 s |
| Largo Paolo D'Ancona, with the holds | 32.4 / 10.0 / 1.0% | 40.5 s | 1 | 121 s |
| Piazzale Biancamano, before | 22.3 / 0.8 / 0.2% | 18.5 s | 4, in 2 seeds | 68 s |
| Piazzale Biancamano, after | 22.2 / 0.9 / 0% | 7.5 s | 1 | 69 s |
| Piazzale Biancamano, with the holds | 22.9 / 0.7 / 0% | 10.5 s | 0 | 78 s |

The trams and the app's world (the Castello start unless it says `?v=next`):

| | Before | After | With the holds |
|---|---|---|---|
| Tram red waits with the tail across another junction (6 seeds x 10 min; strict count) | 35 of 207 (45) | 29 of 185 (40) | 0 of 312 (0) |
| Tram dwells in a junction's box | 0 of 247 | 0 of 243 | 0 of 214 |
| Trams' kilometres; minutes standing at reds | 171; 32 | 173; 29 | 157; 99 |
| Cars standing over 45 s, car-samples (8 seeds x 10 min): at a line / the network's car / a tram / other | 70 / 38 / 27 / 9 | 87 / 12 / 3 / 3 | 414 / 8 / 24 / 5 |
| The same at the `?v=next` opening (4 seeds x 10 min) | 58 / 0 / 15 / 0 | 48 / 0 / 1 / 1 | 729 / 123 / 20 / 38 |
| The network's car standing 30 s / 75 s / stalled (`jam-probe.ts`, 4 seeds x 15 min) | 6 / 0 / 0 | 6 / 0 / 0 | 24 / 3 / 3 |
| Overlaps of 0.15 m or more (6 seeds x 10 min) | 3 in 2,203 car-km, all the network's car into a car | 4 in 2,106 car-km, the same | 3 in 2,045 car-km, the same |
| The network's incidents (6 seeds x 10 min, the shipped network) | 3 in 16.3 km | 3 in 15.9 km | 1 in 15.2 km |

(Car-with-car and car-with-tram overlaps: none in any of the three.)

**Frames** (the live harness at 1891 x 884, the whole app; `tools/audit/knot-frames.mjs`,
`tools/audit/square-frames.mjs`): after, `review/knots/bia-tip-s3-180-window.jpg`, `bia-tip-s5-…`, `bia-tip-s11-…`,
`bia-tip-s4-…` (Piazzale Biancamano 180 s after the `?v=next` start: the junction open, trams on their tracks, no ring),
`anc-tip-s3-180-window.jpg`, `anc-tip-s5-…`, `anc-tip-s11-…` (Largo Paolo D'Ancona, the car put down 250 m east of it:
open; a queue on Via Carducci at its red); before, `bia-main-s3-180-window.jpg`, `anc-main-s3-180-window.jpg`,
`anc-main-s11-…`. The squares: `squares-cordusio-window.jpg`, `squares-orefici-window.jpg` from 55 m, and
`squares-cordusio-line-window.jpg`, `squares-orefici-line-window.jpg` from 22 m over a mouth with a line (a worn white
bar across the lane at the light's pole).

**What is left.**
- The trams' tails at reds: 29 of 185 red waits as the branch ships (35 of 207 before). The holds that take them to none
  are in (`HOLD_WAY=1`) but off: the lights do not serve trams and cars both well enough for them. With the holds the
  cars' long reds came at the lights with trams' own groups, served in turn after a tram had called; giving a car's
  green 20 or 30 s before a tram cuts it was tried and did not help (152 and 291 car-samples standing 45 s at a line, 4
  seeds, against 203).
- Largo Paolo D'Ancona: one seed of twelve still holds a ring round a tram on Corso Magenta east of the square (8.1% of
  that seed's car-time standing 2 min or more; 27 s the longest a car stayed in a ring).
- The road marks without `?v=next` have no lights at the tram squares (they build lights without the trams).
- Training: the rules for cars reach the trainer (`tools/train-world.ts` builds its traffic from the same classes); the
  tight lanes put back on the track change three short pieces of its streets.
