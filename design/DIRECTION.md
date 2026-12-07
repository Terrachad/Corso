# Corso: direction (stage 1)

Status: stage 1. The diagnosis, the direction and one hero shot behind `?v=next`. Nothing here changes the app
that opens without the flag.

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

**Buildings and roofs (kept cheap).** No new geometry classes. Photo plaster and stone detail multiplied into
the painted atlas; a roughness channel so window glass and stone bases read apart; shop fronts get awnings and
signs from a second atlas row; roofs get the tile texture and calmer colour (`uRoofCalm`, built). Balconies
and cornices stay as they are.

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

## 6. Stage-2 build plan

Acceptance cameras (all with `?v=next`):
- H (hero): `&at=1208,1372,-0.35,0.94&cam=1209.3,1372.5,12,1.36,123.1` (Viale Monte Nero, looking south-west)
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

- **The hero car.** The Outlaw (green, roof rack, spare wheel) is the one object that still reads as a toy in
  the hero frame. Proposal: a plain current Fiat 500 in a single deep colour. The traffic already uses a
  modern Fiat 500 model (`public/models/cars/fiat_500.glb`), so this needs no download.
- **Photo textures**: listed in `models/SHOPPING.md`.
- **Map data** (frozen): lane counts, parking bays and the tram overhead network would come from a new map
  build. Not needed for stage 2; listed only so it is on record.
