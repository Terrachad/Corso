# Corso: the world's record

The world lead's own record, from the fifth world sitting on. The four sittings before it are in
`design/DIRECTION.md` (9.4n, 9.4p, 9.4r, 9.4t). Frames are in `review/` of the `corso-world` worktree, 1891 x 884,
from `tools/world/vite.config.ts` on port 5197.

## Fifth sitting (2026-12-10): the air, and a night

The owner's words stand as in 9.4n. Four milestones were set: the air, night, the rest of the kerbs, shimmer.
This sitting built the first two. Kerbs and shimmer are not started. Behind `?v=next` on the desktop tier only.

### How to shoot

- **A look is pinned by the address:** `?look=sera` (or `blue`, `fog`, `afternoon`). The director's `pickLook`
  returns at once when the address names a look, so nothing undoes `stage.setLook(name)` in that tab, and one tab
  can go through every look. Without it only `__milano.shot(name, view, scale, look)` holds one.
- **Night is held by the address:** `?night` (two lines in `main.ts`, outside the probe lines: the night goal
  starts at 1 and the button shows pressed). A tab opened so takes its reflections at night; a tab switched to
  night by `ui.night.click()` keeps the day's capture until a frame forces the probe, and is too bright.
- **A view that faces the sun:** `W.sunNdc()` in `review/w.js` projects the sun through the camera (load the
  script with `fetch('/review/w.js', { cache: 'no-store' })`: a fresh tab was once given an older copy). For `sera`
  at A, `{ at: VIEWS.A.at, follow: { d: 9, p: 1.5, az: -0.1 } }` has the sun at x 0.01, y 1.49 (straight ahead,
  just over the frame), and `{ d: 4, p: 1.74, az: -0.1 }` at x 0.01, y 0.94 (in the frame, behind the crowns).
- `W.keep` after an `await` reads an empty canvas: keep in the same turn as the frame, or use `shot` and put the
  sheet together from the files.
- `__milano.rig.lift = 28` (the park view) stays set: put it back to its own value before a street view. This
  sitting lost its last street frames to it.
- **Motion:** `node tools/world/live.mjs "<query>" <jobs.json> <out.json>` is the main checkout's live harness
  for this worktree (its root, port 5197, the lock taken as `world`; `CORSO_KEEP_LOCK=1` when the sitting holds
  the lock already). Run once (section 3).

### 1. The air (`sky.ts`, `stage.ts`, `world/atmosphere.ts`)

- **Why no shaft was ever seen.** The shadow map's read was right (the depth is packed as three.js packs it).
  Under a row of planes nearly all of the first 130 m of a ray stands in shade, so cutting the glow by the lit
  share took the glow away: `a1-air-now.jpg` (glow off, glow whole, glow cut: the third is the first again).
- **Now.** The shade takes half of the glow off the near air, and the lit air between the shadows is added on
  its own as beams (`beam` by look, 1.4; a wider lobe round the sun than the glow's). Along an avenue the gaps
  add up to a gold haze between the rows, not to separate rays: `a2-beams.jpg` (0.8, 2, and from low),
  `a2-sun-frame.jpg` (the sun in the frame; beams above, the whole glow below), `a2-sun-crop.jpg` (1:1: no grain
  from the twelve reads in a still). `?world=noshafts` still gives the whole glow.
- **`blue` from 2,600 m** (`a1-blue-bisect.jpg`). Two faults. The deep air took the horizon's colour, which in
  that look is the afterglow, at every bearing and looking down: orange. And with the air off the city was
  nearly black (mean 6, 2, 5): the look's lights were set for the older sky. Now a look may give its deep air
  the sky overhead for its colour away from the sun (`veil`), and may multiply its own sky fill and sun (`fill`,
  `sunGain`); `blue` has 0.9 at gain 3, fill 5, sun 2. `a4-f3-blue.jpg`: a city in blue dusk, the towers
  catching the last light. `looks.ts` is not edited.
- **The far shadows by look** (`a3-looks.jpg`, F3 in each look with the shade's value in the label): deep in
  `sera` (0.13, 0.22, 0.39), softer in `afternoon`, none to speak of in `fog` and `blue`. `a4-f3-sera.jpg`,
  `a4-f3-fog.jpg` at full size.
- **Cost.** No draw added. A pixel toward the sun in a street view reads the shadow map twelve times as before;
  one more read of the air's panorama a pixel in a look with a veil (`blue` alone). Not timed.

### 2. Night (`skyBake.ts`, `sky.ts`, `stage.ts`, `nightLights.ts`, new `world/lampField.ts`, `world/farCity.ts`)

- **The sky.** A deep sky lifted toward the horizon by the city's own light, stars (few, none low down), the
  moon where the day's sun stands (the night's shadows are laid from there) with its seas and a halo, the
  cumulus dark against it and warm underneath. The air too deep to see through is the same warm dark at night
  (`NIGHT_AIR`), so the far ground, the horizon and the sky still meet without a line.
- **The lamps.** Every lamp's pool is laid once into one picture of the map from above (2 m a texel, one
  channel, about 4.6 MB). The air pass, which has depth and position, multiplies what it finds by the lamps'
  light there: whole on the ground, fading up a house front between 5 and 14 m. Stone keeps its joints, tarmac
  its patches, cars and the lower storeys are lit. The pools' own draw is gone on this tier (count 0, so the
  stage hides it): one draw less by day and by night. The lite tier draws the pools as before. The lamps are
  where the models lead put them (posts and hung lanterns); only their light is new.
- **The night's own light** is a little higher under the computed sky (moon 0.42, sky 0.5; they were 0.25 and
  0.22), or a tab opened at night was black between the lamps.
- **The far city.** One room in four is lit on the unmapped fronts and on the mapped prisms, each its own
  warmth, their mean where the rows are too fine; the painted streets carry their lamps' light.
- **Car lamps.** The beam on the road is a soft pool that thins ahead, not a wedge. The lamps themselves are
  the models lead's.
- **Frames.** `n1-first.jpg` (first take; switched to night in a day tab, so too bright), `n2-night.jpg`
  (opened at night: too dark), `n3-night.jpg` (the build committed: A, Z, S, K4, F3, the south-east edge from
  300 m, the park's sky to the south, F1), each also at full size as `n3-*.jpg`.
- **Cost.** Draws: one fewer (the pools). The air pass: one read of the lamp picture a pixel at night, none by
  day. The far city's fragment: a hash and a few steps more on walls at night, none by day. Memory: the lamp
  picture. Not timed.

### 3. The second load and the live run (after the first hand-off was written)

- **The shadow reads are off by default.** `a5-street.jpg`, A in `sera` facing the sun (x 0.01, y 1.49): the
  beams as committed, the reads over 40 m instead of 130, and the whole glow at 1.6 with no reads. The three
  are one picture, and no ray separates in any. So the glow is whole at 1.6 and reads nothing;
  `?world=shafts` brings the reads back (`noshafts` is now the default and means nothing).
- **The mist.** `sera`, `vespro` and `afternoon` carry a low layer, 0.0011 a metre at the ground, thinning
  over 11 m (it was 0.00012 over 30: nothing). Tried at 0.0009 over 12 and 0.0022 over 8 in the same sheet; the
  second washes the far end to white.
- **Streets by look** (same sheet): `blue` from A reads as the blue hour, with a blocky orange patch of
  afterglow through the far crowns; `fog` from A has a slate sky at the avenue's end; Z in `sera`.
- **What shines takes no lamp light** (a lamp's head, a tail lamp, a lit pane, the planned line: held back from
  0.25 to 0.9 of the drawn value), and `setNight` reads the look's atmosphere once.
- **The reflections are taken again when night has fully come** (`main.ts`, the probe's line in the frame):
  the button's night and a tab opened with `?night` now end the same.
- **Live** (`review/jobs-night.json`, `review/l1.json`, sheet `l1-live.jpg`): the app at 35 s by day, night by
  the button at +3 s and +15 s, after a 20 s drive from A at night, after one by day. Night by the button holds
  from 3 s on; hung lanterns light the tram street's stone; nothing under a lamp is blown out.
- **Timed, live, 1891 x 884, RTX 2070:** the drive from A at night 14.6 ms median (p95 20.0, none over 34), by
  day 14.1 ms (p95 19.3, one frame of 39.9). The air pass 0.27 ms on the card by day and 0.31 at night, one
  draw. The scene pass 752 draws by day, 773 at night. There is no run of main at 0b5d1e4 beside it: the
  9.5 ms the coordinator had is from before the street kit, so what of the 14 is this branch's is not known.
  Nothing here adds a draw.

### Wrong, not done, not verified

- In motion only five live stills were looked at: no orbit, no film. Stars and lamp pools may still shimmer.
- The mist and the glow at 1.6 were seen in the live day frames (`l1-live.jpg`: a warm haze down the tram
  street, strong; if it is too much, `mist` in `world/atmosphere.ts`). From 2,600 m they were not looked at again.
- The far rooms' day guard was loaded (no shader error) and not looked at from the edge again.
- Car lamps: the beam is a faint pool in every frame. Open.
- `a4-f3-*` and `n3-*` were looked at in half-size sheets, not at full size.
- `blue` runs its sky fill at five times and its sun at twice the look's own, in the street too: the look lead
  should know. The orange patch and the fog's slate sky at an avenue's end are open.
- No separate ray was ever seen, with the reads or without. A side view across one row was not tried.
- There is no before and after pair for night on one build.
- From 2,600 m at night the mapped city is darker than the ring round it (`n3-night.jpg`, F3): the held blocks
  show rooms only near the camera, the lamps are sparse dots, and the painted streets of the ring are a flat
  tan. The ring's lamps want a dotted pattern and less light; the mapped roofs want a mean of their rooms.
- H and S have few lamps in sight at night (the kit's placement): the tram street at H is dark.
- The lamps' light takes no account of which way a wall faces or of what stands between: a wall behind a lamp
  post is lit like the one in front, and the inside of an arcade would be.
- The moon jumps when the director cuts between the two suns at night.
- Night in `fog`, `blue`, `afternoon`: not looked at. The lite tier and the plain app: not loaded.

### Hand-off, in order

1. A live orbit and a film of a drive by day and at night for shimmer; main and this branch timed one after
   the other on the same jobs.
2. Night from above: the ring's lamps dotted, rooms' mean on the mapped prisms' roofs or walls from far.
3. Kerbs, as in 9.4t's list: the tick at H, the step at (-168, 1305), the one 115 m from Z; gutters as built
   form; tactile paving; drops along rounded corners; tree pits against `treeFeet(trees)`.
4. Shimmer: an orbit on the live harness; the knobs are in `world/farCity.ts`.

## Sixth sitting (2026-12-10): rays, night lights, the kerbs' built forms

The owner's words stand as in 9.4n. Four milestones in his order: the air, night, the rest of the kerbs, shimmer.
The desk lock was held by another bench for the first part of the sitting, so the kerbs were built and checked
under node first; everything new waits behind a `?world=` switch until it has been seen in the app.

### Switches (`?world=a,b,...`) and defaults

- **Default now:** the night's own light (`night1` turns it off): the lamps' light on the darkest ground, the
  street's haze lit under each lamp, the followed car's headlamps on what stands before it and in the haze of its
  beams, the city's glow in the night sky (`sky.ts`, `skyBake.ts`, `stage.ts`, `nightLights.ts`,
  `world/lampField.ts`); the tree pits (`nopits`); the far city's streets dotted with lamps and its blocks
  dimmed at night (`world/farCity.ts`); the kerb passing by outline points within 15 cm of the last one kept.
- **Still behind a switch:** `drops` (dropped kerbs along each end's own kerb line, with tactile paving: the
  cost below is the coordinator's to rule on); `gutter` (its row does not read from the car at 1:1, below);
  `rays` (screen-space rays from the sun) and `shafts` (the fourth sitting's shadow-map reads): not resolved,
  below. Both stay in the shader, off; they cost nothing then.

### The kerbs, under node (`src/city/pavement.ts`, `tools/world/check-pavement.ts`)

- `check-pavement` exits 0 plain, with `drops`, with `gutter` and with both; the five ground hashes are the same in
  each; no top faces down (kind 4 is now counted among the tops).
- **Drops along the kerb's own line.** Each zebra end finds the roadway outline within 1.5 m and walks it 3.2 m each
  way, stopping where the outline has turned by more than about 110 degrees (an island's nose); the line is kept
  to 2 cm, and a straight one is one length. The drop reads metres along that line and behind it, so the stone
  and the pavement come down round a rounded corner. The ramps are cut out of the pavement by bands along the
  line (one per length, wedges at the turns).
- **Tactile paving** (with `drops`): a band 60 cm deep behind the kerb, 2.8 m wide, laid 4 mm over the ramp along
  the kerb's own line, in 40 cm lengths (`puv.x` in lengths). It is kind 4, which the pavement material
  (`cityNext.ts`, the look lead's) draws as the kerb's granite: a pale band of slabs, no domes. For true tactile
  domes the material needs a kind-4 branch; the geometry does not change.
- **The gutter as built** (`gutter`): a row of granite blocks 30 cm wide at the stone's foot, in the kerb's own
  buffers (no new tile, so no new draw), kind 5 (the tram bed's blocks, 40 cm courses), its across coordinate set
  so no joint runs along the row. The soft dark band stays over it.
- **Tree pits** (`pits`; `main.ts` one line after `new AvenueRows`): the existing pit mesh is given a new geometry,
  material and matrices: a square of earth sized to each foot (2 x foot + 0.4 m, 1.3 to 2.4 m a side), an edging
  of four granite stones 3 cm proud, dry leaves, an iron grate of concentric bars and a ring round the stem on
  one pit in three. Still one draw.
- **Costs under node** (the worker, this PC, Idle priority): plain 9.2 s; `drops` 16.5 s (9.4t had 15 s: the
  kerb lines add about 1.5 s); `gutter` alone 10.4 s. Triangles plain / `drops`: pavement 425,516 / 1,224,558
  (tactile about 100 thousand of it), kerb 502,607 / 989,657; `gutter` adds 125 thousand kerb triangles and 251
  thousand vertices (about 8 MB). Of the drops' cost the ramps' refining (0.5 m) is 3.3 s and 380 thousand
  triangles (measured by refining at 2.5 m instead); the rest is the kerb cut at the folds and the clipping.
  Cutting straight ramps along their folds instead of refining them was tried and dropped: only 931 of 6,408
  ramp parts lie under one straight end (most zebras end at a rounded corner).

### Seen in the app (one baseline load, three loads with the switches; 1891 x 884; lock held 10:28 to 10:41 UTC)

Frames in `review/` of `corso-world`: `x0-*` and `x0n-*` before (every switch off; this is not main: the kerb's
passed-by points and the far city's lamp dots were already in, so the night F3 "before" has the dots and the
passed-by points have no before frame), `x1-*`, `x2-*`, `x3-*` after, each with `drops` on, and `x4-*`, `x4n-*`
the defaults as committed (no `world=` at all; a fifth load, lock 11:28 to 11:33 UTC): `s6-defaults-pairs.jpg`
(before left, after right: A and K1 by day, A, S and the lamps view at night) and `s6-pit-1to1.jpg`. The console
was clean in every load. Every sheet named here was opened; the 1:1 crops are `s6-crops-1to1.jpg`.

- **The air.** `s6-day-pairs.jpg` (A toward the sun, the sun at y 0.94 and 1.49 by `W.sunNdc`, and 50 degrees off
  it): the warm mist and the glow read down the avenue; nothing separates into rays. `s6-rays-test.jpg` and
  `s6-rays-test2.jpg` (rays at 0, 0.9 and 2.5 or 3): weighted by nearness, the open far end of the street glows
  as a halo below the sun; weighted by the sky's nearness to the sun, nothing shows, because at every view
  facing the sun the crowns close the sky round it. `s6-shafts-test.jpg` (the shadow-map reads forced on, beam 3,
  across the row both ways and toward the sun): a brighter haze, no ray. Not resolved rather than failed: the
  across-row test kept 12 reads over 130 m and the weighting by s squared and s to the twelfth, which hide rays 50
  degrees off the sun; and the screen-space test never had the sun's disc in open sky in the frame (A is under
  crowns, H's sun stood above the frame, the view meant to look up reported the same sun). `s6-f3-looks.jpg` (F3 in `sera`, `blue`, `fog`, `afternoon`): `blue` is a
  city in blue dusk, no longer an orange field; the far shadows are deep in `sera`, softer in `afternoon`, none
  in `fog` and `blue`.
- **Night.** `s6-night-pairs.jpg` (the first take: the lamps' haze at 0.0012 a metre washed every street to beige,
  the beams too wide and white), `s6-night-pairs2.jpg` (haze 0.00008, beams narrowed), `s6-night-final.jpg` (as
  committed, haze 0.00004, against the baseline at A, S, Z and the ring from 1,200 m before and after the far
  blocks' dimming). The followed car's beams now light the road ahead, a fan on the tram street at H, a long
  beam at the pool view; the street carries a faint warm haze; the ring's blocks no longer stand pale against
  the mapped city. `s6-far-night.jpg`: the mapped city from 400 and 1,200 m at night, lamp pools along the
  streets, rooms lit in the far blocks.
- **Kerbs.** `s6-kerb-pairs.jpg` (K1, Z from the car, R2, a pit: before and after), `s6-kerb-close.jpg` (R1, R2,
  a pit from above, Z's island from 14 m), `s6-gutter.jpg` (the gutter's first tone and the darker one), the
  crops `s6-crack.jpg` and `s6-crops-1to1.jpg`. The pit reads as built (granite edging, earth, leaves; the leaves
  were large and orange at 1:1; smaller and duller in `s6-pit-1to1.jpg`, the pit at 1.5 m clear of the kerb). The tactile band shows as pale
  slabs behind the dropped kerb and follows the kerb round Z's corner. The gutter row cannot be told from the
  road at 1:1 from the car (K1): it went back behind its switch.
- **At 1:1 at night** the haze of the beams showed fine level lines in the first take (its noise was not the
  lamps' one); at the committed strength they are faint, and it now starts on the same noise. Not seen since.
- **The dark line at Z's island** (9.4n's "pale strip with a dark crack"): hiding layers by render order
  (`s6-crack.jpg`) shows it is the pavement's own edge face (order -4.2), where the raised pavement meets the
  setts of the square at road level with no kerb between: a 15 cm step in shade. Not a hole. A kerb along such
  edges, or the square at the pavement's height, would answer it; not done.
- **Shimmer** (`x0-shimmer.jpg`: F2, the north-east edge from 400 m, F3; eight frames turned 0.03 degrees each,
  the change of each pixel times eight). Mean change a step, by thirds of the frame: F3 top row 5.5, 8, 6.8, 5.4
  against 4.3 to 5.7 lower down: the far ring and the plain at the horizon change about 40 % more than the mapped
  city for the same turn. In the edge view the window rows of the far slabs light up across their fronts. No
  knob was changed: proposed, in `world/farCity.ts`, the windows to their mean between 0.55 and 1.2 m a pixel
  (now 0.9 and 2.2: a 2.7 m period is under two pixels before it fades), the crown gaps between 0.35 and 0.9
  (now 0.5 and 1.6), the painted town to its mean between 8 and 30 m (now 14 and 50). Measure again after.

### Cost, counted (not timed)

- Draw calls: none added by construction (the pits keep their one draw; the gutter lies in the kerb's own tiles,
  tactile in the pavement's); not counted: `__milano.draws` is not on this branch.
- Default build: kerb 454,973 triangles (main 502,607: the passed-by points take 48 thousand off). With `gutter`
  114 thousand more and about 5 MB. The pits: 26 triangles a pit for 2, 1.2 to 1.5 m a side (they were up to
  2.4 m in the frames above; a stem stands from 0.8 m behind the kerb, so the cap keeps them off its top), culled
  by distance as before with a box of 1.6 m.
- The air pass at night: 8 reads of the lamp picture a pixel for the haze, the headlamps' beam once on the surface
  and 16 times in their haze (two lamps, arithmetic only). By day nothing: every new branch is off.
- `drops` (unchanged from above): +7.3 s of worker under node, pavement 1.22 million triangles and kerb 0.99
  million (plain 0.43 and 0.57).

### Wrong, not done, not verified

- The shafts: not resolved (above). Untested: the shadow-map reads with about 32 taps over 60 m and a flatter
  weighting across a row; screen-space rays with the sun's disc in open sky (from a climb, or over a square).
- The followed car's beams were taken in a tunnel by the first car after it (the first car added was taken for
  it); now the hero's own call says so (`main.ts`, the line `beams.add(x, z, h, true)`). Not seen in a tunnel.
- `drops` is not the default: its cost is for the coordinator. The tactile band has no domes: kind 4 is drawn by
  the look lead's pavement material as granite; a kind-4 branch there would give the pattern.
- The tick at H and the step 115 m from Z were not looked at; the scatter at -168, 1305 is passed by in code and
  not seen in the app.
- Night was seen in `sera` only; `fog`, `blue`, `afternoon` at night, the lite tier and the plain app were not
  loaded. Nothing was watched in motion or timed live; the moon's jump at a cut is still there.
- The street lamps' pools between the lamps are still faint on dark tarmac at A; the lamps' light still takes no
  account of which way a wall faces.
- The review server caches `review/*.js` (the config's watcher ignores the folder): a helper edited mid-sitting is
  served only after a restart. Capture names must be lower case (the capture route answers 403 otherwise, and
  `shot` still returns its line: check the file is there). This sitting shot at scale 0.9999 (full size).

### Hand-off, in order

1. The coordinator's word on `drops` (cost above); if yes, `pavementSwitches` turns it on.
2. Shimmer: apply the three knobs above and run `W.shimmer` at the same three views (the helper is in
   `review/w2.js`; the server serves an edited helper only after a restart), then an orbit on the live harness.
3. Night in the other looks; the lamps' pools on dark tarmac; a wall's facing for the lamps' light (normals from
   the depth's derivatives in the air pass).
4. The square at Z's island: a kerb where a raised pavement meets setts at road level.

## Seventh sitting (2026-12-10): night under the lamps, stopped unseen

The coordinator's list: (1) night that reads as Milan's, (2) shimmer, (3) light shafts, (4) kerbs and the cost of
`drops` (they stay off by default until they add under 1 s to the worker). The desk lock never came round (models,
then the other project's Blender jobs, held it the whole sitting), and the owner then called the project to a
close. Nothing of this sitting was loaded in the app, so nothing of it is on `world`: `world` is as at b03b649
but for this section.

### 1. Night: built on the side branch `world-night3` (a8c7086), not seen

- **What was wrong** (`x4n-a.jpg`, `x4n-s.jpg`, `x4n-lamps.jpg`, the committed defaults): the lamps' light was the
  surface's night colour times 14. That colour is lit by the moon and the sky, which are blue, so blue times the
  lamps' orange came out grey, and on dark tarmac it came to almost nothing: no pool reads at S, and at A the
  bright patches on the road are the moon through the crowns, not lamps. Walls took the ground's light by height
  alone, whichever way they faced. Junctions are dark: no post stands within 24 m of a junction node
  (`nightLights.ts`, `blocked`).
- **What the branch does** (`world/lampField.ts`, `sky.ts`, `stage.ts`, `nightLights.ts`; type-checks; no draw
  added; one RGBA picture instead of a one-channel one, about 18 MB on the card instead of 4.6):
  - The lamp field holds the light as a vector: red, the light on level ground (now up to twice one lamp, so
    pools may overlap); green and blue, the side light on a wall 3 m up, as signed x and z parts. Each lantern at
    its own height: posts 8.5 m, the tram spans' lanterns 6.5 m (brighter under them and narrower).
  - The air pass takes a surface's own colour as what is drawn over the night's own light on level ground
    (`uLampAmb`: the moon's and the sky's light from `setNight`, times `AMB_K`), so the lamps' light keeps its
    sodium warmth. Its normal comes from the depth round the pixel (four reads, the nearer of each pair): level
    ground takes the pool, a front facing a lamp takes the side light up to above the lanterns, one with its back
    to it none. Past 180 to 320 m it falls back to the old rule (ground light, fading up the walls by height).
  - The haze under the lamps reads the new field's level light; the headlamps are as they were.
- **To do first on it:** load `?v=next&night&look=sera`, shoot A, S, Lamps, Pool, H and Z at full size and set
  `LAMP_GAIN` and `AMB_K` (`stage.ts`) by eye; both are first guesses. The night frames say the drawn night colour
  is ten to twenty times what `uLampAmb` computes (tarmac reads about 45 of 255), so `AMB_K` near 10 to 20 is
  likely; at 1 every surface takes the lamps' full colour and the pools are flat. `review/w7.js` (untracked, as
  the rest of `review/`) holds both over the build in a tab: `W.lamps(gain, amb)` multiplies the lamps' colour
  and the night light after every `setNight`. Then night in `fog`, `blue`, `afternoon`, `?lite=1` (draws the old
  pool meshes, untouched) and the plain app (no `v=next`; untouched). The lamp field's bake time on the main
  thread was not measured (three sums a texel instead of one).
- **Not built:** posts at junction corners (the kit's `lampione`, placed in `streetLamps` on the corner's
  bisector behind the kerb, at most two a junction, clear of signals; instances only, no draw).

### 2. Shimmer: the knobs written, then taken out unmeasured

The edit, in `world/farCity.ts`, made the three proposals a table chosen once from the address, so
`?world=shimmer0` gives the sixth sitting's values for a before frame in the same sitting:
`panes` (the window rows' fade and the rooms' at night, two places) 0.55 to 1.2 m a pixel (was 0.9, 2.2), `gaps`
(the crowns' cut-outs) 0.35 to 0.9 (was 0.5, 1.6), `town` (the painted town's mean, and its lamps' mean) 8 to 30
(was 14, 50). It type-checked; it was taken out because it was never measured. Then `W.shimmer` (`review/w2.js`)
at F2, the north-east edge from 400 m and F3, both switches, same tab order.

### 3. Shafts: not started (the two untested conditions are as in the sixth sitting's list)

### 4. Kerbs and the cost of `drops`: measured under node only, nothing kept

- Worker under node, this PC at Idle priority with the other project's Blender jobs running: plain 9.6 s, with
  `drops` 16.5 s (as the sixth sitting had). The ground hashes were the same in both.
- A profile of the `drops` build (`node --cpu-prof` passed to the child through `NODE_OPTIONS`; tsx runs the
  script in a child, so `--cpu-prof` on the command line profiles only the launcher): of `buildPavement`, about
  40 % is Clipper (the pavement cut against the ramp zones twice, difference and intersection, and the kerb), a
  quarter is `refine`, most of the rest the drop field read at every vertex and quarter point (`along` walks each
  kerb line's every length).
- Tried and taken out: `refine` asks each edge's plane test once (a map by its two corners), since an edge stays
  in the triangles cut from its own and was asked again each time. It changed 5 of 1.6 million vertices (the two
  triangles on an edge now always agree, as the comment says they should); the time could not be told from the
  noise with Blender on the machine. Worth keeping once timed on a quiet machine. Other cheap cuts to try: the
  drop field read once a vertex (a cache by vertex in `refine`, and `cuts` reading its quarter points from it),
  and the ramps' refining only where the field is not a plane in (u, v): the bilinear corners of each ramp.
- The kerb at Z's island, the tick at H and the step 115 m from Z: not started.

### Hand-off, in order

1. `world-night3`: load it, tune the two gains, look at every frame against `x4n-*`, then the other looks, the
   lite tier and the plain app; merge it into `world` only then. Junction corner posts after.
2. Shimmer: the edit in section 2, measured both ways in one sitting.
3. Shafts, as in the sixth sitting's list.
4. `drops`: the cuts in section 4, timed on a quiet machine; they become the default under 1 s of worker. Then the
   kerbs at Z, H and 115 m from Z.

This sitting held no lock at its end, left no waiting `acquire` (its ticket and its orphaned waiter were removed)
and started no server.

## Eighth sitting (2026-12-10): the map checked whole; houses, trees, poles and lanes by rules

Branch `world-fit` (from 7f6aa58). The owner's words, with two frames: over Via Giuseppe Ferrari, "There is a road
going through the curb directly … and building intesecting the street"; "find all issues like this so the training
doesnt gets crashes when there isn't none. Do a programatic approach which check all map directly"; at a park, "There
is also trees inside of buldings ecc, do a programatic approach to build it properly"; and then "Also check lamps and
poles inside buildings". Frames are in `review/` (`wf-b-*` before, `wf-a-*` after, 1891 x 884, look `afternoon`, the
live harness on port 5198), plans of spots as `wf-plan-*`, `wf-spot-*`.

### The checker (`tools/world/check-map.ts`, about 15 s) and the page's audit (`__milano.audit()`)

- `node node_modules/tsx/dist/cli.mjs tools/world/check-map.ts` (`MAP_FILE=` another city file, `OUT=` another name,
  `BARE=1` the placement raster without the houses, `ROUTE_BODY=0` the old lane rule). Writes `review/map-check.json`
  (counts, findings in spots merged within 15 m, each with its street) and `review/map-check.png` (the map at 2 m a
  pixel, a dot per finding, a swatch per kind down the left edge in the order of the JSON's `legend`).
  `tools/world/spot-map.ts <x> <z> [half] [out.png] [findings.json]` draws one spot: drawn asphalt, the tunnels' and
  passages' surface, houses (ground-standing dark, raised blue, red where a house stands on the asphalt), centre
  lines (two-way black, one-way blue, tunnel purple), nodes, trams, the checker's findings as rings.
- **Lanes, exhaustively.** Every allowed turn a → v → b at every node (one-way streets, turn bans, no U-turns), built
  as the lane line a car follows (`Route`, with one more node of the most straight-on street before and after, so a
  bend shares its straights as on a trip), walked every 0.5 m from the middle of a → v to the middle of v → b with
  the crash test itself (`bodyOnRoad`, the four corners and the nose, as `Agent.onRoad`). Also the car's whole body
  in a house that stands on the ground (raised ones apart), on a parked car (the simulation's own two-circle test),
  on asphalt drawn as lawn, square or footpath (markings and zebras are paint on the road, not counted). What no trip
  drives is listed apart, not dropped: bends under 3.5 m (training's trips have none, the planner goes round them),
  turns into a street with no way on but back, the last 9 m before a dead end, starts no trip can take, and the 25 m
  along the map's edge.
- **Houses:** ground-standing footprints on the drawn asphalt (1 m2 or more), centre lines run through them.
- **What is placed:** the city's worker run headless (the single trees as the page gets them, after `main.ts`'s
  filter), then the page's own placers in `main.ts`'s order (furniture, tram overhead, lamps, rows, street life) with
  the street kit's two batches recording each part. Feet in houses, crowns, lamp necks and spans into walls at their
  heights, anything on a lane's swept path, parked cars in houses.
- **The crown sizes are the renderer's:** the cards' (`cardTrees.ts crownExtent`), the grown planes' and limes'
  (`public/models/trees-next/trees.json`), the lighter tier's (`public/models/trees.glb`, the near models' reach). The
  table in `src/city/placement.ts` is checked against all three on every run; the checker stops if it has drifted.
- `__milano.audit()` (any tier, on demand, 152 ms): every drawn instance read back (the kit's batches and plain
  meshes through the distance culler's full lists, the Forest's and the rows' matrices, the tram wires' pieces, the
  parked cars) and tested by the same rules. Returns `{ total, placed, found, spots }`. In the app after the
  changes (`review/wf-shots-after.json`) it placed exactly what the checker counts (930 signals, 3,133 tram poles,
  2,809 lamp posts, 4,821 bins, 5,205 bollards, 1,924 panettoni, 11,418 trees, 2,295 row trees, 15,838 parked cars)
  and found the residuals below; its first run also found 3 bus shelters with a corner over the kerb, which neither
  the placer nor the checker tested: both do now (238 shelters, none over the kerb).

### What was wrong, and where it is fixed

1. *(Taken back in the ninth sitting: the owner, "Nope, it's a ramp on top of tracks". The Cavalcavia is now raised
   over the tracks on its ramps and the house cut below is gone.)*
   **The owner's frame is the Cavalcavia Eugenio Bussa** (a bridge, layer 2) where it crosses the tram on Via
   Giuseppe Ferrari, at about (-330, -1630), not (-600, -1740). In a flat city its deck runs at grade, straight
   through Porta Garibaldi's station building (OSM 251066029) and on with its parked cars (`wf-b-ferrari.jpg`,
   `wf-b-bridge.jpg`, plan `wf-plan-bussa-before.png`). **Fix (`tools/build-map.mjs`, new step "the roadway yields to
   the houses"):** a ground-standing house under a bridge's deck gives way to the deck (2 houses, cut into 3 pieces;
   the first piece keeps the house's place in the list, so every other house keeps the looks seeded by its index).
   `wf-a-bridge.jpg`, `wf-plan-bussa-after.png`: the street runs between the two pieces and on.
   **And the "road going through the curb":** the two pieces of Via Giuseppe Ferrari under the Cavalcavia are tagged
   `covered=yes`, and the pipeline took any covered way for a tunnel: driven out of sight, its asphalt not drawn, the
   pavement and its kerb drawn straight across the street beside the tram. 19 drivable ways were so (Via Giuseppe
   Ferrari, Piazza Luigi di Savoia and Piazza Sigmund Freud under the stations' galleries, Via Messina, 9 service
   ways). **Fix:** a street only covered is drawn (a flat city draws what covers it at grade); where it runs inside a
   house that stands on the ground, the passage rule below hides that piece (4 of them).
2. **The roadway ran into 1,569 houses** (1,343 spots, 277 of them over 100 m2: Viale Emilio Caldara 451 m2, Via
   Fratelli Castiglioni 404 m2). The roadway is each street's centre line buffered by a measured or guessed width
   (only 66 ways carry a width tag), and where the centre line is off the middle of the street or the width is
   guessed wide, the buffer runs into the facades. Everything measured from the kerb followed it in: 597 parked cars,
   538 lamp posts, 1,155 bins, 814 bollards, 336 panettoni, 220 tram poles, 83 signals. **Fix:** the houses standing
   on the ground cut the roadway with 40 cm to spare (the car drives on a 0.5 m raster that reads a cell by its
   centre). Where a street's centre line itself runs inside a house, that piece is a passage, driven out of sight like
   a tunnel (7: Via Nicola Piccinni 35 m, Via Anselmo Ronchetti 16.5 m, Corso di Porta Nuova 15 m, Viale Monte Grappa,
   Via Servio Tullio and two more). Platform canopies are open below and cut nothing. `HOUSES=0` builds the old map.
   Drawn asphalt 2,846,831 m2 to 2,749,911 m2 (-3.4 %); the tunnels' and passages' surface 12,520 m2 to 12,973 m2.
3. **Nothing placed knew the houses.** The placers measured the kerb and tested a disc against the roadway only;
   trees were nudged off asphalt and footpaths only; the rows fitted the crown's back to the nearest wall of any
   height and ignored its sides. **Fix: `src/city/placement.ts`, one module every placer calls.**
   - A foot stands outside every ground-standing footprint (underside under 4.5 m). The test is folded into the
     placement raster (`withFootprints`: `occupied` beside `isRoad`), so `offRoad` and `settle`
     (`streetRules.ts`) keep every disc out of the roadway and the houses in one test, for signals, signs, shelters,
     lamps, tram poles, bollards, bins, racks, kiosks and the worker's trees alike; kerbs are still measured on the
     roadway alone. The houses come to the page in the worker's `map` message (typed arrays, transferred).
   - A crown is an ellipse in the tree's own frame (its reach behind, in front and to the side, as drawn), from its
     lowest leaves up; it must stay 40 cm clear of every wall of a building standing at those heights. A tree is
     nudged away from the wall (up to 2.5 m, the foot still clear), then grown smaller down to 0.6, else not planted.
     The Forest's kind, turn and stretch come from the same module (`forestKind`, `forestTurn`, `forestStretch`), so
     the worker fits the crown the page draws. Rows: after the habit is picked by the room behind, the whole crown is
     tested the same way, shrunk by up to a fifth, else the next habit, else no tree.
   - Tram overhead: the walk out from the track stops at the first wall the span would meet at its heights (raised
     storeys over the pavement included) and at the first house on the ground. A pole stands in the open before
     both, its shaft clear of anything overhead; with no room for one, the span is anchored on the facade if the house
     stands at the span's height (444 spans), else not hung (5). A pole and its span go together.
   - Lamp posts: the shaft clear of anything overhead up to the lantern, the swan neck (1.9 m at 8.2 to 9.5 m) clear
     of the walls at that height.
4. **Lanes.** `Route` kept a band 1.1 m either side of the line on the road, while training scores a crash on the
   body's four corners and nose, 2 m ahead and behind. On the old map 48 lane pieces where trips drive put a body
   corner off the asphalt for a car on its line (a crash before it did anything wrong), and 286 ran a body through a
   house (no crash, as houses are not colliders, but a car through a wall on screen). Cutting the houses out of the
   roadway turned most of those 286 into lanes that fit and some into misfits. **Fixes (`src/sim/route.ts`,
   `vehicle.ts`, `trips.ts`, `world.ts`):** one body test (`bodyOnRoad`) for the agent, the lanes and the checker; the
   lane rule tests the body at each sample and half a metre and a metre either way; arcs are fitted so the body stays
   on where one can be; a last pass walks the line every half metre and eases failing pieces sideways (15 cm steps,
   at most 1 m); what still fails is recorded on the route (`offRoadAt`). **Trips refuse such routes and the planner
   goes round them, as for bends under 3.5 m; a trip begins only where the car stands on the road.** So a training
   trip never asks a car that follows its line to leave the roadway. `ROUTE_BODY=0` keeps the old lane rule but not
   the old trips (the refusal stays on). The hero's planner takes a plan with a misfit only when no attempt is clean
   (it does the same with tight bends): of the 306 landmark-to-landmark plans none came back with one (40 keep a
   bend under 3.5 m, 39 at HEAD), 2 % longer on average (3.22 km against 3.16), 19.7 ms a plan against 10.4 at HEAD
   (Route itself +40 %, 0.71 to 1.00 ms a km; the rest is planning again round refused turns). `tripTo` has no
   caller.
5. The pavement check (`tools/world/check-pavement.ts`) read the asphalt outline from the build, which since the map
   message split no longer carries it: it failed at HEAD. Fixed first; its hashes are now the new ground's.

### Counts, the same checker on both (before: HEAD's sources and map; after: `world-fit`)

| finding | before (items / spots) | after |
|---|---|---|
| houses on the drawn asphalt | 1,569 / 1,343 | 0 |
| centre lines through a ground-standing house | 4 / 4 | 7 / 7, now passages (driven out of sight) |
| lane pieces off the asphalt where trips drive | 48 (35 in the trips' area, 23 spots) | 65 (63, 44 spots), all refused by trips and the planner |
| lane pieces with the body through a house | 286 (270, 130 spots) | 24 (24, 19 spots), the same places as above |
| parked cars in a house | 597 / 205 | 3 / 3 |
| feet in a house: lamp posts, bins, bollards, panettoni, tram poles, signals, signs | 3,209 / 1,698 (538, 1,155, 814, 336, 220, 83, 63) | 1 (a panettone, Via Fieno) |
| lamp necks into a wall | 420 | 0 |
| tram spans through a wall | 181 | 0 (+ 2 contact-wire pieces, below) |
| single trees: foot in a house / crown into a wall | 350 / 2,034 | 0 / 0 |
| row trees: crown into a wall | 81 | 0 |

What stands now (before, after): single trees 12,397, 11,418: of the 5,955 mapped street trees 5,287 were planted,
now 4,929; the parks' scatter 7,267, now 6,643 (the worker moved 865 trees, shrank 426, did not plant 1,652
candidates: 1,026 mapped, 626 in parks; 124 of all those for the lighter tier's wider planes); row trees 2,414, 2,300
(166 found no room among the walls); tram poles 3,355, 3,133 (+444 facade anchors); lamp posts 3,205, 2,809; signals 1,004, 930; bins 6,101,
4,821; bollards 6,603, 5,205; panettoni 2,257, 1,924; shelters 237, 238; parked cars 15,491, 15,838. Turns with a bend under 3.5 m (no
trip takes them) 403, 450. Route construction 0.71 to 1.00 ms a km of route, warm (+40 %); 200 random trips 2.0 to 2.3 s,
all found.

### Seen (`review/wf-a-*` against `wf-b-*`)

- `wf-a-ferrari.jpg` against `wf-b-ferrari.jpg` (the owner's view, shot after every fix): Via Giuseppe Ferrari is
  drawn under the Cavalcavia from the tram to the station building, kerbed along its sides with cars parked on both,
  where before the pavement and its kerb ran across it and the street was a paved square. The long roof still seems
  to cross the Cavalcavia's street from this height: its gap is drawn higher up the frame than the street by the
  roof's height (the cut facade shows in it); the plan and the low frames agree.
- `wf-a-bridge.jpg`, `wf-a-bridge-low.jpg`: the Cavalcavia's street runs between the station building's two pieces
  and on; before (`wf-b-bridge.jpg`) it ended in its wall with a parked car against it.
- `wf-a-trees-sempione.jpg` (the curved one-storey pavilion in Parco Sempione, the owner's second frame): no stem on
  its roof, no crown through it; one pine's crown, its lowest leaves above the 5 m roof, overhangs the eave, as the
  rule allows.
- `wf-a-colombo.jpg`: the tram pole that stood in the wall corner on Corso Cristoforo Colombo, and its span into the
  wall, are gone.
- `wf-a-spiga.jpg`: Via della Spiga, its facades as before (a first build spliced the bridge's extra piece into the
  list of houses and every later house took another's looks; the pieces now keep their places), its lamps and bins
  out of the walls. `wf-a-trees-arco.jpg`, `wf-a-ciovassino.jpg`, `wf-a-view-a.jpg` as checks of nothing else
  moved; the page loaded in 14.8 s with no failure in its marks.

- The other tiers load this code (the houses' message, their index on the page, the lighter tier's crowns):
  `?v=next&lite=1` ready in 12.8 s, `wf-a-lite-sempione.jpg` and `wf-a-lite-bridge.jpg` (no tree on the pavilion,
  the street between the station's pieces); its audit found 3 bus shelters with a corner in a house, as that tier
  gives the furniture no wall list: the shelter's corners now ask the placement raster, which carries the houses on
  every tier (under node, the same call: 266 shelters, none in a house). The plain app, ready in 10.7 s,
  `wf-a-plain-*.jpg`: its audit finds only the 3 parked cars below.

### Left, with the reason

- **44 spots (63 lane pieces) where a turn is refused** because the body does not fit on the roadway as cut: junction
  corners where a house corner now meets the turn (Via Luigi Settembrini, Via Francesco Viganò, Via Bagnera), side
  streets' mouths, 4 passages narrower than a car (Passaggio Mario Achille Severgnini). Listed in
  `review/map-check-after.json` (`lane.offAsphalt`). Trips and plans go round them; a street left with no fitting
  turn is not driven that way. The cure at source, where it matters, is the street's width or centre line in the
  pipeline, spot by spot.
- 2 contact-wire pieces through the Porta Ticinese gate (the tram runs through its arches, mapped as a solid house).
- 3 parked cars in a house (Via Filippo Sassetti, Via Sant'Eufemia, Corso di Porta Romana): `parking.ts` tests the
  car's centre-line ends and its kerb side only; a house corner can still touch a far corner.
- **1 spot where a lane runs into a parked car** (Viale Umbria, (1896, 1924), 2 lane pieces, before and after): a
  collision for a car on its line, which `offRoadAt` does not see. `parking.ts` checks the lanes along the street,
  not a turn's arc at its end; the spot should go.
- 1 panettone foot touching a facade (Via Fieno): the disc test samples nine points.
- 224 parked cars with a corner over the kerb by more than 5 cm (a kerb that is not parallel to the street there):
  seen only, not a crash.
- 17 low crowns (under 2 m) over a lane, Viale Francesco Crispi, Corso di Porta Vittoria: a car's roof is lower.
- A house cut whole by a bridge would still shift the indices after it (none in this map).
- **For training:** the drivable surface and the lane lines changed, and trips through the refused turns are no
  longer drawn; the trip sets of a seed differ from before. The shipped brain has not been driven on this map.

### Ground hashes (`check-pavement.ts`)

Before: position d74760a1, index eaa162e0, surf a3712e06, color 2bc6fcb5, outline 9b68628c. After: position
ac9b54f2, index 34325acb, surf 902ea5ec, color c5ca6917, outline 283304a2. Pavement, kerb and bed meshes sound.

### Load, not timed

One load each, not controlled (my own node jobs ran beside the two before): the worker's trees part 0.97 s and
2.57 s before, 1.37 s after; the boot from the street furniture to the tree rows (where the houses' index is built
on the page) 1.16 s and 0.99 s before, 1.28 s after. A timed pair on a quiet machine is owed.

## Ninth sitting (2026-12-10): the Cavalcavia Bussa raised over the tracks, and every other bridge looked at

Branch `world-fit`, on `main` at 2af21b8 (the perf lead's render path, the traffic lead's levels), built in a worktree of its own. The owner, on the eighth sitting's fix
(the station building cut so that the Cavalcavia ran through it at grade): "Nope, it's a ramp on top of tracks", with
his aerial (`review/owner-bussa-google.jpg`: the deck crossing the platform canopies diagonally, a car park on it,
the station's low flat-roofed hall beside it) and his street view from the deck (`review/owner-bussa-street.jpg`:
wide asphalt, a concrete kerb, a pavement, a railing of wavy vertical bars on posts with a mesh behind, the yard
below). Frames are in `review/` (`br-b-*`, `br-b2-*` before, on `world-fit` as it was; `br-a-*` after; 1891 x 884,
look `afternoon`, by day and with `?night`), plans as `br-plan-*`.

### The rule: a raised road keeps its height (`tools/build-map.mjs`, "raised roads")

A road is raised when OSM says so (a bridge, an embankment, a layer above the street, or a ramp with an incline that
meets one). Its height comes from what passes under it: a rail yard's platforms or canopies 6.8 m, a tram 6.8 m, a
street 5.6 m (a street or tram running along it, within 30 degrees, is beside it, not under it); a bridge with nothing
known under it clears what its layer says it spans (layer 1 a street, 5.6 m; layer 2 rails, 6.8 m). From each such
need the deck falls at 6 % and from each end where it meets a street it climbs at no more than 12 %, so its ramps are
as long as the climb needs (the heights are per graph node; deck ways get a node every 8 m). It stays at grade when:

- **nothing passes under it**, or **it never comes down to a street** (nowhere to climb from);
- **it is a cutting**: its approaches cannot lift it to three quarters of what it must clear (what it crosses is
  below the street, as the Ferrovie Nord's trench under Via Andrea Massena, Via Abbondio Sangiorgio and Viale Curie);
- **it carries the tram** along it (Via Carlo Farini over the Farini yard, Via Mario Pagano, one way of Viale
  Gorizia): its tracks, wires and trams are drawn at grade, and lifting them with it is a job of its own (below);
- **it crosses a canal**: the Navigli's bridges are all but level (water needs no height).

Each deck road carries flag 2048, its nodes' heights are `graph.lift` ([node, decimetres, ...]), its carriageway is
`asphalt.deck` (driven, whole, not in tiles) and what lies on it beside the carriageway is `asphalt.deckSide` (the car
park on the Bussa, its aisles, the footways and cycleways on the bridge, and every gap under 12 m between them: one
slab from parapet to parapet, as in the aerial). The ground's roadway leaves the decks, and gives way to a deck where
it is too low for a car to pass under it, above its mouth (0.6 to 4.5 m: its embankment, its low span).

**Porta Garibaldi's hall (OSM 251066029)** is kept, by the owner's frames: a long low station block stands under
and beside the deck there, flat-roofed, not a house. Its height in OSM is not given; the tag's default made it a
22 m six-storey house. A station's default is now 10 m (three rows of windows, as the halls in his street view), a
station hall with no height in OSM has a flat roof (Garibaldi's two; Porta Genova's and the one by Centrale give
their levels and keep theirs), and a house whose height is only a guess and that a deck passes over is lowered to stand
under the deck's underside (251066029: 5.4 m under the 6.8 m deck). A house with a known height that reaches a deck
would give way to it (none in this map). The eighth sitting's cut is gone.

### Every bridge, embankment and raised way, and what became of it

The extract has 91 drivable ways that are bridges, embankments, on a layer above the street or tagged with an incline.
24 of them are driven and raised by their tags (or are a ramp joined to one); the other 67 are inclines alone (garage
ramps and driveways going down, 59), car park aisles and driveways on bridges, not in the driven graph, or ways in
the graph with only an incline and no deck to meet: all at grade, as before. The 24, with what the pipeline decided
(its log, `raised roads`), and the frames (`br-a-day-*`):

| Way (OSM) | Name | Tags | Under it | Became |
|---|---|---|---|---|
| 233508508 | Cavalcavia Eugenio Bussa | bridge, layer 2, 202 m | Via Giuseppe Ferrari (three ways) and its tram, the platform canopies | **deck, 6.8 m** (`overview`, `parapet`, `under`, `under2`, `hero`) |
| 29230222 | Cavalcavia Eugenio Bussa | embankment, layer 1 | its west approach | **deck, up to 6.8 m** |
| 4969362 | Cavalcavia Eugenio Bussa | embankment, incline | the ramp up from Via Maurizio Quadrio | **ramp, 0 to 5.3 m** |
| 267037338 | Cavalcavia Eugenio Bussa | bridge, layer 1 | the yard east of the span | **deck, 6.8 m** |
| 172815651 | Cavalcavia Eugenio Bussa | bridge, layer 1 | the yard | **deck, 5.6 m** |
| 4969361 | Cavalcavia Eugenio Bussa | incline, joined to the bridge | the ramp down to Via Guglielmo Pepe, Via Borsieri, Via De Castillia | **ramp, 5.6 to 0 m** |
| 28116598, 28116599, 28116600, 266640546 | Via Carlo Farini | bridge, layer 1 | the Farini yard (not in the map) | at grade: carries the tram (`farini`) |
| 1121696516 | Via Mario Pagano | bridge, layer 1 | the Ferrovie Nord trench (not in the map) | at grade: carries the tram (`pagano`) |
| 183860224 | Viale Gorizia | bridge | the Naviglio | at grade: carries the tram (`gorizia`) |
| 297207166 | Viale Gorizia | bridge | the Naviglio | at grade: a canal bridge, level |
| 436804988, 436804993 | Via Andrea Massena, Via Abbondio Sangiorgio | bridge, layer 1 | the Ferrovie Nord trench | at grade: a cutting (`massena`) |
| 28099609, 373801293 | Viale Pietro e Maria Curie | bridge, layer 1 | a footway (Viale Emilio Zola) | at grade: a cutting (`curie`) |
| 278540727 | Via Melchiorre Gioia | layer 1 | the covered Naviglio di San Marco | at grade: a cutting (`bastioni`) |
| 8432333, 160520504, 160520509, 278540726 | Bastioni di Porta Nuova | layer 1 | the covered Naviglio, a cycle underpass | at grade: nothing to clear (`bastioni`) |
| 367884332 | (service) | bridge | nothing | at grade: nothing to clear |
| 1333449103 | (service) | bridge, layer 1 | a service way | at grade: it meets only a tunnel, never a street |

### What is drawn (`src/city/decks.ts`, built in the city's worker)

- The top: the carriageway and the slab beside it in 4 m squares, every vertex at the deck's height there (the
  carriageway at its own centre line's height, what lies beside it blended from the centre lines near it), in the
  street's own material and colours (asphalt, pavement), written into depth.
- Along the outer edge, where the deck stands above the ground: a fascia 1 m deep (down to the ground where it is
  an embankment, under 2.2 m), a concrete kerb 0.45 m wide and 0.15 m high, and the railing of his street view:
  posts every 2.4 m, a top and a bottom rail, vertical bars every 0.15 m pressed wide and narrow by turns, a mesh
  behind on taller posts. A kerb where the carriageway meets the pavement or car park beside it.
- The underside, abutments where the deck leaves its embankment, piers every 24 m over open ground (not in a street
  nor on a tram line).
- Lamp posts at the deck's height every 30 m along its carriageway, and along the outer edge of the slab beside
  it where that is more than 6 m from a carriageway (23 on the Bussa); nothing of the street (lamps, signals, shelters, bins, row
  trees) stands on the ground under a deck's edge or reaches into it: the placement rules read the decks as slabs
  from their underside to above their railings, from the ground where they are embankments.
- The network's car, the traffic and the parked cars at the height of the road under them, their beams too; the
  following camera rises with the car, its reflection probe and contact shadow too; a view may give its own height
  (`cam: [x, z, distance, polar, azimuth, height]`).

On the Cavalcavia (`tools/world/deck-report.ts`): its top 2,071 triangles, its structure 32,106 (two meshes, two draws),
838 m of railing, 538 m of kerb between the carriageway and the slab, 14 piers, 2 abutments, 23 lamp posts; one top
triangle steeper than 15 % (where the east ramp leaves the level deck beside it, their heights blended). The deck is
built before the programs are warmed, so it is in the warm pass with its shadow casters (the governor changes no
program after the hand-over), and it is no flat layer's tile: it is drawn from every height, as it is in the views
from 300, 1,200 and 2,500 m.

### The simulation: no crossing at grade, one layer for all

The traffic lead had given bridge decks a level of their own (`src/sim/decks.ts`, `Streets.decks`, `levelAt`,
`pointLevel`, on `main`), from the map's bridge flag where a bridge crossed another road. It now reads the map's own
layer instead, so the simulation, the cars' drawn height, the placement rules and the checks all read one thing:
`Streets.roadDeck` (road flag 2048) and `Streets.z` (`graph.lift`, the deck's height per node).

- **Levels** (`src/sim/decks.ts`): `LEVEL` (street 0, tunnel 1, a tunnel's mouth 2, deck 3, ramp 4), `LEVEL_MASK`
  and `levelsMeet(a, b)`: two levels meet when they share a ground (street with street, mouth and ramp; deck with
  deck and ramp; never deck with street). `Decks.onRoad` gives 3 on a deck and 4 where it is lower than 2.5 m
  (`LOW_DECK`, near its foot), from the heights; `pointLevel` the same for a body off the graph (a tram); a parked car
  keeps its own (`Body.fixedLvl`, 3 on the deck). `Streets.levelAt(route, s, x, y)` and `Obstacles.add` stamp each
  body; every query that senses, blocks or collides filters by `levelsMeet`. Traffic, trams, parked cars, the
  network's car and the trainers all go through it.
- **Surface** (`src/sim/surface.ts`): the street's ground (with the tunnels', as before) and the decks' are two
  rasters with their own kerb edges. `isRoadOn(x, y, on)` and `ray(x, y, dx, dy, max, on)` read one of them:
  `ON_STREET` 1, `ON_DECK` 2, `ON_BOTH` 3. Below 0.6 m (`DECK_MOUTH`, where a ramp meets the street) a deck is the
  street's ground too (`deckMouths`, called by the app's world and both trainers).
- **Route** (`src/sim/route.ts`): `on` and `z` per sample, `zAt(s)`. A deck road's samples are `ON_DECK`, or
  `ON_BOTH` under 2.5 m; the street's `ON_STREET`. The line is fitted, nudged, eased and tested (`offRoadAt`,
  `bodyAt`, `fitsAt`) on each sample's own ground, so a lane under the Bussa is never fitted onto its deck, nor the
  deck's onto Via Ferrari.
- **The crash test** (`Agent.onRoad`, `bodyOnRoad`): on the car's own ground where it is on its route, so neither
  car is scored off the road where the other's outline crosses its own; the rays and the radar's line of sight too.
  `check-map` proves it where it matters: at every pair of drivable pieces that cross with no node in common on
  levels apart, a car's body along each, 12 m either side of the crossing, on its own ground (422 bodies): none off
  the road at the Bussa (`cross.offRoad`: 1, a garage ramp's loop by Piazza Sigmund Freud, way 1333449103 over its
  own tunnel, whose surface ends at the building it goes down into; no deck).
- **Parking** (`src/sim/parking.ts`): a spot on a deck measures its kerb on the deck and stands at its height
  (`ParkedSpot.y`, `lvl`); none on a ramp (a deck road sloping more than 1.5 %); every spot tests its four corners
  on the road; a spot by one street is not kept out by a street on the other level.

**For the traffic code:** two cars may overlap only when `levelsMeet(streets.levelAt(ra, sa, xa, ya),
streets.levelAt(rb, sb, xb, yb))` (per sample without tunnels: `(ra.on[ia] & rb.on[ib]) !== 0`). The map's side:
road flag 2048, `graph.lift`, `asphalt.deck`, `asphalt.deckSide`. The overlaps audit (`tools/audit/overlaps-traffic.ts`)
now counts its levels from the same layer, a parked car by its own: six seeds of ten minutes (`research/overlaps/runs/deck-overlaps.*`; `main` at 2af21b8 without
the decks, `deckmain-overlaps.*`):

| | `main` | with the decks |
|---|---|---|
| car-km | 2,210.5 | 2,225.2 |
| overlaps of 0.15 m or more | 8 (0.004 per car-km), 4 in view | 11 (0.005 per car-km), 6 in view |
| by pair | car-tram 4, the network's car with a car 4 | car-tram 5, the network's car with a car 6 |
| at a deck, counted | 0 | 0 |
| grade-separated, not counted (levels 3/0: the deck over Via Ferrari) | 1 pair | 13 pairs |
| touches under 0.15 m | 16 | 13 |
| the network's car's crashes | 3 | 6 |

None of the 11 is at a deck or its ramps (the worst spots: Bastioni di Porta Nuova, Via Francesco Melzi d'Eril, Via
Antonio Canova, Piazzale Antonio Baiamonti, all at grade); the 13 pairs at the Bussa are cars on the deck over cars
on Via Ferrari, now that the whole Cavalcavia and its ramps are driven on the deck's level, kept apart. The rise (8 to
11 overlaps, 3 to 6 of the network car's crashes) is not attributed: one run each, and any change to the lanes or the
parked cars (the corner test moved them city-wide) sends the seeds' traffic elsewhere.

The checker (`tools/world/check-map.ts`) sweeps every lane on its own level (on a deck its body at the deck's height
over the houses, its parked cars by level), lists the decks, flags a deck node that a street shares above 0.3 m
(`deck.joinsStreetHigh`: none), and tests the whole map for crossings at grade (`cross.atGrade`).

### Counts, the same checker on both (before: `world-fit` as it was, its map; after: `world-deck`)

`tools/world/check-map.ts` on `world-fit`'s map (before) and on this branch's (after), the same checker
(`review/map-check-base.json`, `review/map-check-deck.json`):

| Finding | Before | After |
|---|---|---|
| `cross.atGrade`: drivable pieces crossing with no node on levels that meet | 6 (3 at the Bussa) | **3** (none at a deck) |
| `building.roadThrough` | 7 | 7 |
| `lane.building` | 24 | 24 |
| `lane.offAsphalt` (spots) | 63 (44) | **65 (45)**: +2 on Via Maurizio Quadrio |
| `lane.parkedCar` | 2 | 2 |
| `lane.underRaised` | 190 | 190 |
| `parked.building` | 3 | **1** |
| `parked.offAsphalt` | 224 | **70** |
| `pole.foot` | 1 | 1 |
| `pole.span` | 2 | 2 |
| `tree.lowCrownOverLane` | 17 | 17 |
| page audit, `__milano.audit()` (`?v=next`) | 6 | **4** (a parked car in a house 3 to 1) |

The 9 pairs of drivable pieces that cross with no node in common: 3 are Via Giuseppe Ferrari under the deck (levels 0
and 3, apart), 3 a street over a tunnel (0 and 1, apart), and 3 at grade, two streets that cross themselves in OSM
(Piazza Luigi di Savoia, Via San Marco), as before. What moved with the decks, all within 260 m of the Bussa (their
positions diffed): 13 row trees (2,300 to 2,287), the lamp posts under the deck and its ramps (2,809 to 2,823 with the
deck's 23), 7 bins, 1 tram pole under the deck, and 4 more tram spans not hung (5 to 9; not diffed by position). Parked cars 15,853 to 15,632: every spot now tests its
four corners as the checker does (with a corner over the kerb 224 to 70, in a house 3 to 1; the spots after the
first change are laid anew, the gaps between them being drawn at random), 17 of them on the deck.

### Seen

Before on `world-fit` as it was (`br-b-*`, `br-b2-*`), after on this branch (`br-a-*`), day and `?night`, the
same cameras; the plans `br-plan-bussa-a1.png` (the deck in ribbons, first build) and `br-plan-bussa-a2.png` (one
slab).

- `overview` (his aerial's angle, 260 m): before, the Cavalcavia ran at grade between the canopies into the cut
  station building, a six-storey house with a tiled roof; after, the deck crosses over the canopies and Via Ferrari
  diagonally on its ramps, one slab with its car park, railings and lamps, the low station hall under it.
- `parapet`, `deck` (on the deck, as his street view): a carriageway with its kerbs, the slab's pavement, the railing
  of posts, rails and pressed bars with the mesh's wires behind, the canopies of the yard below; parked cars along
  the level deck at its height (`deck`). Before, the same cameras stood in a street between houses at grade.
- `ferrari`, `under`, `under2` (on Via Giuseppe Ferrari): the street and its tram pass under the deck, a pier on the
  pavement, its fascia, railing and the cars parked on it above; a tram under it in `under2`. Before, the deck's
  street crossed Via Ferrari at grade (`under2`: a crossing with the tram).
- `hero`: the network's car on the deck, drawn at its height, the chase camera raised with it.
- `up300`, `up1200`, `up2500`: the deck shows over the canopies from the flat layers' and the districts' views.
- `westfoot`, `eastfoot`: the ramps rising out of Via Maurizio Quadrio and down to Via Pepe's junction, walled
  where they are low, an abutment where the deck leaves the embankment, piers beyond; `pitch-w`, `pitch-e`: the
  network's car on each ramp, pitched with it; `traffic`: a car of the traffic on the deck at 5.6 m, on its level
  (3), the network car's route drawn on the deck.
- `farini`, `pagano`, `massena`, `curie`, `bastioni`, `gorizia`: the bridges left at grade, as before.
- At night (`br-a-night-*`): the deck lit warm along its carriageway and the slab's edge, the railing and the parked
  cars in its light (`parapet`); from Via Ferrari under it (`under`) the fascia and the underside face away from every
  lamp and read cool blue: a possible miss of the warm look, left (no lamp stands under the deck).
- The other tiers load it (`br-a-lite-*`, `?v=next&lite=1`; `br-a-plain-*`, the plain app): the deck, its railings,
  lamps and the cars at its height; their audits find 1 each, the parked car in a house on Via Anselmo Ronchetti.
- Programs (`renderer.info.programs`, the same 16 views, by day): 103 at ready against 102 on `main` without the
  decks (the deck's structure material, warmed with the scene), 118 after the views against 116. The city already
  compiles 14 programs late in these views (the looks, the reflection probe); the decks add one more of the same kind,
  a standard material's variant for another target. The lighter tier 48 before and after, the plain app 71 and 71.

### Left, with the reason

- **Via Maurizio Quadrio beside the west ramp** (-447, -1546): OSM draws the ramp and the street leaving one node
  4 m apart; where the ramp's embankment rises the street's roadway gives way to it, and 2 lane pieces along
  Quadrio no longer fit (refused by trips and the planner, as every `lane.offAsphalt`). The cure is the two centre
  lines' true spacing in the pipeline.
- **Bridges that carry the tram stay at grade** (Via Carlo Farini over the Farini yard, Via Mario Pagano, one way of
  Viale Gorizia): raising them means lifting the tracks, the overhead's poles and wires, the trams and their level in
  the simulation with the deck. Neither the Farini yard nor the Ferrovie Nord trench is in the map, so nothing passes
  through them at grade.
- **The yard under the Bussa** is the canopies and platforms OSM has; the main-line tracks are not in the extract.
- **195142669** (`building=office`, no height), beside the deck's south-east end, draws with a tiled hip roof; the
  owner's aerial shows Porta Garibaldi's flat roofs there. OSM gives no roof shape; a station-area pass.
- **At night** the slab beside the carriageway (the car park) is lit only by the lamps along the carriageway; its far
  railing takes the night's sky light. The lamps' light field is a picture of the plan: a lamp on the deck also
  lights the street under it, and the network's car's headlights light Via Ferrari when it crosses over.
- **Lane paint** is not laid on decks (their lines would need the deck's height): the Bussa's carriageway is plain.
- **`DECKS=0`** (the traffic lead's switch in `streets.ts`) now puts every car on the street's level while the
  surfaces stay split: an A/B for the levels only.
- **One late program**: the deck's standard material compiles one variant after ready in the 16 views, besides the
  14 the city already compiles there; the warm pass takes the scene's own, not each target's.
- **`cross.offRoad` 1**: a garage ramp's loop by Piazza Sigmund Freud (way 1333449103 over its own tunnel); its
  surface ends at the building it goes down into. No deck.
- **For training:** the Cavalcavia is now driven on its own level with its ramps; the trip sets of a seed differ from
  before near it. The brain has not been driven on this map. Nothing here was timed.

### Ground hashes (`check-pavement.ts`)

Before (eighth sitting): position ac9b54f2, index 34325acb, surf 902ea5ec, color c5ca6917, outline 283304a2. After:
position b0b66d31, index bad07e75, surf 7d487513, color b931ef57, outline ec67cbd3 (the deck roads' surface is no
longer the ground's). Pavement, kerb and bed meshes sound, none in a ramp.

## Tenth sitting (2026-12-11): the Bussa's car park, its parapet and night, flat roofs, Via Maurizio Quadrio

Branch `world-fit`, on `main` at 4f57ed0. A refinement of the ninth sitting against three references: the aerial
reference at an angle, the street-level photographs from the deck, and an aerial reference from straight above. That
last one's compass sits about 25 degrees off north, so the frames set beside it are matched by the deck's axis, not
by north; its cars, about 4.3 m long, give its scale (about 8 px a metre; its scale bar's two lengths disagree).
Frames are in `review/` (`br-r0-*` before, on `main`; `br-r1-*` after; 1891 x 884, look `afternoon`, by day and
with `?night`); the pairs against the reference from above as `br-r1-pair-topdown.jpg` (the whole deck) and
`br-r1-pair-south.jpg` (its south end by Viale Sturzo).

### The car park (`tools/build-map.mjs`, "the slab's parts"; `src/city/decks.ts`; `src/sim/parking.ts`)

What the reference from above shows: one carriageway along the west parapet, dark asphalt with yellow lines, a light
strip between it and the parapet; east of it a light band with people on it, then the car park, lighter grey
asphalt with white bay lines, about 20 m across. Along the south half a row of cars square to the carriageway on the
band's side and a row along the east parapet, the aisle between them about 10 m; some 50 to 60 cars there, fullest
by Viale Sturzo; in the north half the same marked bays, a handful of cars, and faint marked bays in the middle,
empty. A zebra crosses the carriageway a third of the way from the north end.

What OSM gives on the bridge: the car park polygon, a footway on each side of the carriageway, the cycle track, the
parking aisles. The slab beside the carriageway is now split into its parts (`asphalt.deckWalk`, `deckCycle`, the
rest the car park), and the map lays the bays (`asphalt.deckBays`: x, z, the way the car faces, how often the bay is
taken):

- **Bays** 2.5 by 5 m, square to the carriageway, every 2.5 m along each deck road, each wholly on the car park and
  0.6 m in from the slab's outer edge (the parapet's kerb, the lamp posts' line). No two cars in them come closer
  than 0.3 m by the largest drawn car's outline (the Prius, 4.48 by 2.00 m; checked pair by pair: none).
- **Rows by the car park's width across**: 15.5 m and more, a row on the carriageway's side and one along the far
  parapet with the aisle between; 32 m and more, a back-to-back pair between them too, with an aisle each side;
  narrower, one row. The Bussa's car park is 16 to 18 m across beyond OSM's east footway (measured every 10 m along
  it), so it has the two rows and a 6 to 7 m aisle, as the reference's south half has them: 158 bays.
- **Cars**: a car stands centred in its bay, nose to the aisle, within half a degree. A bay is taken by a hash of
  the bay at the rate the map gives it: some 55 cars expected in the south half, fullest at its south end and
  falling towards the middle, 6 in the north half; 61 expected, 62 laid. They stand at the deck's height on the
  deck's level (`Body.fixedLvl` 3), in the app's world and the training world alike (`carParkSpots`). The nearest
  slab lamp post stands 0.41 m from a car's outline (its centre; `deckLamps`). Nobody parks
  at the deck's own kerbs any more (its carriageway is a through road): the 17 kerbside spots on the deck are gone.
- **Drawn**: the carriageway in the street's dark asphalt with yellow edge lines, the car park in a lighter grey
  asphalt with its bay lines, the footways in the pavement's stone (OSM maps them), the cycle track as a light strip;
  the zebra. The car park's cars are all drawn while the focus is within 900 m (besides the 24 nearest kerbside
  ones), so it reads full from above.
- **Per-street seeds** (`parkingSpots`): the kerbside cars were drawn from one sequence for the whole city, so
  dropping the deck's spots moved every parked car in Milan. Each street piece now draws from a seed of its own two
  nodes, and a car's slight angle to the kerb is drawn before its corners are tested: kerbside cars 15,615 to 15,500,
  laid afresh once, and none with a corner off the asphalt (`parked.offAsphalt` 70 to 0).

### The parapet (`deckStructure`)

The railing was drawn edge by edge, each piece offset on its own, so it broke and kinked where the slab's outline
turned (`br-a-day-heroramp-w`, the left railing). Now each ring of the outline takes one outward side (the side most
of its edges' probes find off the deck) and the kerb's inner line and the railing's are the ring offset inward (0.45
and 0.15 m), mitred at the corners: the kerb, rails, bars and mesh run on unbroken. A low concrete kerb 0.15 m high,
steel posts every 2.4 m, a top and a bottom rail, vertical bars every 0.12 m pressed in a wave, and where the deck
stands 4.5 m up or more (over the tracks and the streets) a mesh screen to 2 m behind them on taller posts, as in the
street-level photographs. After a stretch with no railing (a ramp's foot) the bars and posts start afresh.

The colours: weathered concrete [158, 148, 134], its underside [122, 112, 100], the kerb [168, 160, 146], galvanised
steel [112, 111, 106], the mesh [96, 95, 92]. They are sRGB and are now read so (`src/render/city.ts` converts them
once): read as linear, as before, they came out a pale near-white.

### Night

Under the deck there was no lamp, so its fascia and underside, lit only by the night sky, read navy from Via
Ferrari. The deck now gives the lamps' light field lights under its slab (`soffit`): on a 10 m grid over the whole
slab and every 8 m along its outer edge, 2 m in, where it stands 4.5 m up or more, 167 on the Bussa. They light the
street under the deck, its underside, fascia and railing like every other surface; on the lighter tier they are
only pools on the street (`br-r1-litenight-under`), the fascia and underside dark there. No post is drawn for them.
The light field is laid by plan, so the lights along the slab's edge also warm what stands just beside it: the
platform canopies' ends next to the deck and the ground south of it glow in `br-r1-night-overview`.

### Programs after ready

Counted with `renderer.info.programs` (each program's name and cache key) at ready and after the views, in the same
page (`review/br-shots-p1.json`, `-p1n`, `-p3`):

- **The app's own looks**: none. By day and at night, the network's car placed on the deck, the overview, along
  the car park, from under it on Via Ferrari, from 1,200 m: 103 at ready, 103 after. Switched to `sera` and back to
  `vespro` (the app picks one of the two when a trip starts), over the deck, under it and from above: 103, 103.
- **The review frames' look** (`__milano.shot(..., 'afternoon')`, which sets a look the redesign never uses and
  takes the reflection capture again): 15 after the first view, the same with or without the decks bar one. That
  look has no reflections (`reflect` unset), so materials are asked for again without an environment. Traced to the
  materials that hold them (`review/br-shots-r1-p4.json`, each material's programs by its key): the flat road
  layers' physical material, 5 (its look variants for setts and tarmac, paving and stone twice, and two without an
  environment); the house cells' and districts' standard material, 1; the deck's structure, 1 (its standard
  material without an environment, `review/br-shots-p2.json`); 7 more standard materials on unnamed meshes (the
  car models' parts among them); the post chain's effect, 1.

So the deck's materials are built behind the loader, by the warm-up as it stands (`src/render/perf/warm.ts` asks
for the whole scene); nothing was added to it.

### Flat roofs by rule (`tools/build-map.mjs`, building flag 64)

The block beside the deck's south-east, Porta Garibaldi's station hall, was flat already but drawn in terracotta
tiles, which read as a tiled roof from above. The map now flags a roof flat where OSM tags `roof:shape=flat`, or,
untagged and not historic, where the building is an office, commercial, retail or transport block of 1,500 m2 or
more, or a station hall of unknown height; both builders never pitch a flagged roof and draw it in gravel or metal,
not terracotta (`src/city/buildingsNext.ts`, `src/city/build.worker.ts`). Works and stores are left out: the first
list flattened the Fabbrica del Vapore's pitched sheds.

What it changes (`review/roof-flips.txt`): 172 buildings flagged. 144 of them could take a pitched roof before (not
tall, not a part, 6 m and more; the builders' own draws still choose); 48 of those by OSM's own tag, 96 by the rule.
The largest: a 19,907 m2 station hall at (1127, -1780), the office block east of the deck (way 195142669, 10,218 m2,
the ninth sitting's open item), office blocks of 4,000 to 7,000 m2 (way 44052193; Palazzo RAS, way 330149095; way
406275470), Porta Nuova's E1 and E2 (tagged flat), the Centro congressi Olona. None turns the other way: no station
hall the old test kept flat is pitched now.

### Via Maurizio Quadrio (`tools/build-map.mjs`, "street widths")

OSM draws the street and the Bussa's west ramp from one node a few metres apart, so its 10 m roadway ran under the
ramp's embankment (2 lane pieces refused, `lane.offAsphalt` 63 to 65 in the ninth sitting). Where a street leaves a
deck's foot, the deck's own first nodes within 15 m are eased up to 1.5 m off it, and where the deck has begun to
rise the street's centre line moves into the room between the deck's edge and the facades across (at most 3 m), its
width narrowed to that room: Quadrio 10 m to 4.5 m, Via Guglielmo Pepe 5.2 m to 4.5 m, 10 nodes moved.
`lane.offAsphalt` is back to 63.

### The ramps' feet

`br-r1-day-westfoot`, `-eastfoot` and their views from above (`-westfoot-top`, `-eastfoot-top`), with the plans
`br-plan-quadrio-r3.png` and `br-plan-pepe-r3.png`: Via Maurizio Quadrio leaves the west ramp's foot beside it, its
roadway clear of the ramp's wall; the railing starts afresh where each ramp rises. Along the east ramp the slab's
outline (the carriageway and OSM's footway beside it, joined) is wavy, and the kerb and railing follow it.

### The other tiers

`?v=next&lite=1` (ready in 9.2 s) and the plain app (`?x=1`, 9.6 s), `br-r1-lite-*`, `br-r1-plain-*`: the car park,
its cars and the railing drawn; each audit finds 1, the parked car in a house on Via Anselmo Ronchetti, as before.

### Counts, the same checker on both (before: the ninth sitting's map; after: this one's)

`tools/world/check-map.ts` (`review/map-check-deck.json`, `review/map-check-r3.json`):

| Finding | Before (spots) | After (spots) |
|---|---|---|
| `cross.atGrade` | 3 (2) | 3 (2) |
| `building.roadThrough` | 7 | 7 |
| `lane.building` | 24 (19) | 24 (19) |
| `lane.offAsphalt` | 65 (45) | **63 (44)** |
| `lane.parkedCar` | 2 (1) | 2 (1) |
| `lane.underRaised` | 190 (71) | 190 (71) |
| `parked.building` | 1 | 1 |
| `parked.offAsphalt` | 70 (69) | **0** |
| `pole.foot`, `pole.span` | 1, 2 | 1, 2 |
| `tree.lowCrownOverLane` | 17 (16) | 17 (16) |
| page audit, `__milano.audit()` (`?v=next`) | 4 | 4 (a panettone, 2 contact-wire pieces, a parked car in a house) |

Parked cars 15,632 to 15,562: 15,500 at the kerbs, 62 in the car park.

### The overlaps audit (`tools/audit/overlaps-traffic.ts`, six seeds of ten minutes)

`research/overlaps/runs/deck2-overlaps.*` against the ninth sitting's `deck-overlaps.*` (the decks as on `main`):

| | ninth sitting | now |
|---|---|---|
| car-km | 2,225.2 | 2,148.2 |
| overlaps of 0.15 m or more | 11 (0.005 per car-km), 6 in view | **8** (0.004 per car-km), 3 in view |
| by pair | the network's car with a car 6, car-tram 5 | car-tram 5, the network's car with a car 3 |
| at a deck, counted | 0 | 0 |
| grade-separated, not counted | 13 pairs | 40 pairs (levels 0 and 3: the car park's cars and the deck's traffic over Via Ferrari) |
| touches under 0.15 m | 13 | 14 |
| the network's car's crashes | 6 | 6 |

All 8 are at grade, none near the deck (Bastioni di Porta Nuova, Via Antonio Canova, Via Vincenzo Monti, Piazza
Sempione, Largo Quinto Alpini). One run each; the kerbside cars laid afresh send the seeds' traffic elsewhere.

### Left, with the reason

- **Four rows at the south end.** Read from the reference, the south half has two rows of cars with the aisle
  between (`br-r1-pair-south.jpg`, the reference's south end beside ours); the faint middle bays are in its north
  half and empty. Four rows of perpendicular bays need about 32 m across; the reference's car park is about 20 m and
  OSM's 16 to 18 m. The rule lays the pair where there is room for it; there is none on the Bussa.
- **The car park is narrower than the reference's** (16 to 18 m against about 20 m): OSM's east footway takes 3.5 m
  between the carriageway and the car park, where the reference has a light band with people on it, likely the same
  footway, narrower.
- **The zebra across the car park's south end** in the reference is not drawn (only the carriageway's).
- **The review frames' look** (`afternoon`) still compiles 15 programs late, the deck's one among them, as above; the
  app never uses it.
- **The deck's top** has 6 triangles steeper than 15 % (3 before): the four parts meet in more places near the
  ramps' feet.
- **The lighter tier at night** shows the lights under the deck only as pools on the street.
- **The office block's parapet** by the deck's north-east (red-trimmed in the reference, with plant on its roof) is
  drawn as a plain flat roof.
- **For training:** every kerbside car was laid afresh once (the per-street seeds) and the Bussa's car park is new;
  the brain has not been driven on this map. Nothing here was timed.

### Ground hashes (`check-pavement.ts`)

Before: position b0b66d31, index bad07e75, surf 7d487513, color b931ef57, outline ec67cbd3. After: position a83d44f4,
index 9e048fd0, surf 4480368f, color 8be151a5, outline f432fddf (Quadrio's and Pepe's moved roadways). Pavement,
kerb and bed meshes sound, none in a ramp.

## Eleventh sitting (2026-12-11): the haze over the map's edge, the railway's stations

Branch `world-fit`, on `main` at d55b57e. Two faults named after the Bussa round: Porta Garibaldi's station looked
like an ordinary building, and the map's edge no longer faded into haze. Frames in `review/` (1891 x 884): the
edge as `fog-a-*` (before) and `fog-c-*`, `fin/fog-d-*` (after, the review look and the app's own); the stations as
`stations/st-a-*` (before) and `fin/st-f-*`, `fin/st-fn-*` (after, day and night); the search as `bisect/`.

### The haze (`src/render/sky.ts`, the air pass)

Found by frames, not by reasoning. The performance switches (`?districts=0`, `?batches=0`, `?cull=-reach`,
`?govern=0`) changed nothing at the edge; the same five cameras on older commits (a side worktree, the current
harness) put the loss between 622afbf, hazed from 2,500 m, and b3575da, "Light the blue hour and the night", clear.
The air pass's uniforms read the same on both; the commit had made the low street mist thin faster with height (11
m, was 30 m), and the pass integrated haze and mist as the density at the camera times a growth along the ray. From
a camera about a kilometre up, a ray down to the street grew past what a float holds (exp(159)), the product came
out undefined, and the whole haze dropped: the city stood hard and clear from the City view (2,700 m), the edge
included, and blue at night. Set live in the page, the older mist brought the haze back (`fog-m-*`). The integral
now takes the density at the ray's two ends, whose exponents are never positive. The street, 300 m and 1,200 m
views are as they were (no overflow there); from 2,500 m and the City view the edge fades into haze again, warm at
night (`fin/fog-d-*`). 39d3ba2 itself had replaced the cloud bank the map once ended in with the far city and the
air: what comes back is that air, not the bank.

### Stations (`tools/build-map.mjs`, `src/city/buildingsNext.ts`, `src/render/look/bareGlsl.ts`)

- **Names.** The extract has no station nodes; `tools/fetch-stations.mjs` keeps the railway's stations in the
  map's box (`data-raw/stations.json`, OpenStreetMap). A `building=train_station` takes the name of the nearest
  station within 250 m (the underground's left out): Milano Porta Garibaldi (two buildings), Milano Cadorna, Milano
  Centrale; Porta Genova's, closed, finds none.
- **Roofs.** Every station building is flat-roofed (Porta Genova's was the one left pitched). A grand station hall,
  10,000 m2 and more with its levels given and no height, has storeys of 7.5 m: the Centrale from 14.4 to 30 m. Its
  plain neighbours (`building=yes`, a quarter of their corners within 3 m of it) are its wings: its front block
  (21.6 m guessed, now 30 m) and its two side blocks. Nothing else changed roof or height (listed against the map
  before).
- **A station** (Porta Garibaldi's two, Cadorna, Porta Genova) is drawn in white concrete and clear glass, its
  storeys' count standing for the variant: a stone plinth, the hall glazed to 5 m with mullions every 1.6 m and a
  transom, ribbon windows between white spandrels above, a flat parapet; no relief (no shutters, balconies or
  awnings); lit warm through the glass at night. Its front is the wall under its own canopy (a compact roof on
  posts before it, not a platform's), else over a square, else the most open; where it has no canopy of its own a
  white slab 4.5 m deep is added over the middle of the front (the low Garibaldi building, Cadorna, Porta Genova),
  and the name is lettered once per station, on its largest building: on the roof over the front, or under the
  parapet where its own canopy stands before it (Porta Garibaldi, `fin/st-f-garibaldi-under`).
- **A grand hall** (the Centrale and its wings) is pale stone in 0.6 m courses, rusticated below 6 m, a row of
  arched bays 4.8 m wide every 9 m with iron and glass in them, rows of windows over them, a cornice; lit warm at
  night.
- **The far city** (`src/render/world/farCityBuild.ts`) stood a prism for every mapped building under the real
  blocks; a roof on posts has only its thin roof, so its prism stood as a solid block (the canopy on Porta
  Garibaldi's square, the platform roofs, the Centrale's shed). Roofs on posts are left out of the prisms; from
  1,200 m the yard's roofs still show, with and without the districts (`fin/can-*`).
- Programs: 103 at ready; the review look's switch compiles the same 15 as before, no more. Page audit 4
  (panettone 1, contact wire 2, parked car 1), the lighter tier and the plain app 1 each, as before; the checker's
  counts and the ground's hashes unchanged.

### Left

- **The Centrale** reads as a monumental stone hall, not its own building: no central portico, no sculpture, and
  its shed (54,502 m2 of roof, no height in OSM) is a flat slab 5 m up where five iron and glass vaults stand.
- **Porta Genova**, closed and nineteenth-century, is drawn as a modern station; **Cadorna**'s low hall was not
  seen close (the camera before its front stood in a house).
- **The lighter tier and the plain app** build houses with the older builder: their stations still read as houses.
- **Station names** come from an Overpass instance (`tools/fetch-stations.mjs` lists three); one answered a request
  without a client name with a ban notice, and the request with one.

## Twelfth sitting (2026-12-11): the Centrale's front, Porta Genova, the audit begun

Branch `world-fit`, on `main` at d267207. Frames in `review/round2/` (after) against `review/fin/` and
`review/stations/` (before), the tour in `review/tour/` (1891 x 884, by day; a few at night).

- **The Centrale** (`GRAND_HALL_WALL`, `Sites.grandFront`): windows cut 0.4 m into the stone inside a raised frame
  with a shadow edge and a sill, arches 0.8 m deep, each seen in its own box (`boxSeen`); the front, the face of its
  buildings over the most open ground and turned to the city's centre (a stepped face taken as one), ends in two
  pavilions 7 m over the roof, and carries a portico of three great arches 3 m deep at its middle. From 300 m the
  pavilions show at the front's ends (`r3-centrale-300`); the portico was not caught in a frame yet.
- **Porta Genova** keeps its 1870s house look and its roof: a station building with no railway station near it now.
- **A glass office block at Gae Aulenti** ("Porta Nuova - Edificio E1 E2") and a hotel stood as fortresses of bare
  brick, a long blank brick wall along the street: the fortress test read Porta Nuova anywhere in a name; the gates
  are matched by their whole name now (`r2-aulenti-*` against `tour/tour-day-aulenti-*`).
- **The car's placement** failed without a word where the nearest piece of street could not be driven from (seen at
  Centrale, Cordusio, the east edge and on Corso Magenta): it now tries the nearest 16 pieces within 60 m and says why
  when none will do. Squares with no street within 60 m (Piazza del Duomo, the Castello, Brera) still refuse.

### Left, from the tour and the README captures, worst first

- Suspended lamps over tram streets hang in front of the follow camera (`tour/tour-day-edge-w-st`).
- In narrow streets the follow camera stands among balconies and awnings (`tour/tour-day-edge-n-st`,
  `tour/tour-day-manzoni-st`); in Evolve it goes inside facades when low.
- Trams bunch nose to tail on one street (Evolve); the ghost cars pile in a still; the destination beacon reads as an
  orange slab over the roofs from above.
- The Duomo reads as a white stepped block with a spire from 300 m (`tour/tour-day-duomo-300`); the Castello's round
  towers read as pale silos in the afternoon sun (`tour/tour-day-castello-300`).
- At night flat roofs, squares and the ground before the stations read navy (`fin/st-fn-*`); some streets read grey
  dusk.
- An overhead wire runs diagonally through the frame on Via Torino; blank brick walls on Corso Magenta and Via
  Manzoni were not yet traced (the Gae Aulenti one was the fortress rule).
- The Centrale's portico is not yet seen in a frame; its shed is still a flat slab 5 m up.

## Thirteenth sitting (2026-12-11): the modern offices written down, the Centrale's portico

Branch `world-fit`, on `main` at b339b69. Frames in `review/r13/` (1891 x 884), against `review/round2/` and
`review/tour/` (before).

### The modern offices (b339b69, recorded here)

Porta Nuova's offices took the palazzo's bays, balconies and shop awnings. The map now flags a modern office (bit
128 of a building's kind, `tools/build-map.mjs`): a building used as an office, a shop or commercial premises, not
tagged historic, that has any of

- walls of glass, steel or metal (`building:material`);
- a height of 40 m or more;
- a name with Porta Nuova or Varesine in it;
- its outline's first corner within 350 m of Piazza Gae Aulenti (the towers' district).

29 buildings in the map. All three builders (`buildingsNext.ts`, the older `build.worker.ts`, the far city's
`farCityBuild.ts`) draw such a building with the towers' curtain wall, whatever its height, as they do a tower
(style 3) or anything over 45 m. A church or a castle never gets one.

### The Centrale's portico (`src/city/buildingsNext.ts`, `src/render/look/bareGlsl.ts`)

Read back from the builder run headless (the walls' second facade attribute, vertex by vertex), two faults:

- **The wrong front.** The front was taken on the hall (building 12443), whose face over Piazza Duca d'Aosta stands
  26 to 38 m behind the front block (12441, same name). Its ground was probed from 30 m on, where the front block's
  recessed sides (26 to 28 m deep) leave it open: 11 of 12 probes open, and 215 m long against the block's 176 m, it
  won. The portico was coded on that hidden wall. The probes now start at 8 m, and the front is the block's face.
  The portico stands in the middle of the block that stands 2 to 12 m proud of the front over its middle (the
  Centrale's, 11 m proud, 51 m wide), the most proud one when several do; the pavilions stand at the block's ends.
- **The measure along a wall.** The shader measured along each wall by that wall's own tangent from the world's
  origin. The Centrale's front is fourteen edges whose normals differ by up to 5 degrees; 2 km from the origin, two
  edges meeting at one corner measured 3.4 and -42.9 there. Every joint cut an arch in two or set two windows side
  by side (`round2/r5-portico-1`), and the portico's middle fell on one edge's measure only. A grand hall's wall now
  carries, in its second facade attribute's third value, what turns its own measure into its straight run's (edges
  turning under 8 degrees from the one before and 14 from the run's first), from the run's middle; on the front, past
  100,000, the front's, from the portico's middle. Checked headless: every joint of a run agrees within 0.2 m; three
  joints between two buildings' walls (a wing against the hall) do not, being two runs.
- **The front's bays** stand evenly either side of the portico (a pier of 4.6 m between); windows over the portico in
  the same storeys as the rest, three to an arch, from the first storey clear of its heads; in the loggia a glazed
  door 3.2 by 6 m in a stone surround in each arch, lit warm at night. A pavilion's faces are measured from their
  own middles.

Frames (`review/r13/`, 1891 x 884, look `afternoon`): `before/r13b-portico-wide` and `round2/r5-portico-wide` |
`r13a-portico-wide`; `before/r13b-portico-eye` | `r13a-portico-eye` (18 m up); at eye height, 1.7 m in the piazza,
`r13a-portico-eye-far` (90 m), `-near` (40 m), `-oblique`. The eye-height stills hold the camera where the follow rig
cannot go (it keeps its polar under 1.36): `review/r13/eye.js` wraps the rig's update for one still.

### The train shed (`buildingsNext.ts`, `src/render/look/wallsGlsl.ts`, style 24)

A roof on posts of 20,000 m2 and more within 40 m of a grand hall, its outline within a tenth of its oriented
rectangle and twice as long as wide, is a train shed (the Centrale's, 161 by 343 m, no height in the map); a roof on
posts of that shape lying along it, a long side within 4 m of one of its own, is part of it (its outer vaults, 22 and
25 m across, 190 m long, tagged 15 m). Each stands as barrel vaults along the tracks: springing 6 m up, a circular
segment rising 0.38 of its span, or to the map's height for a single vault; a shed over 90 m across stands on three,
the middle one 1.6 times as wide as its neighbours (45, 72 and 45 m; the middle 33 m high). Inside and outside faces,
each end framed by an iron band 1.4 m deep; 416 vertices in all. The shader: iron ribs every 14.4 m (widening to a
pixel from afar), purlins every 2.6 m of arc, glass over the middle half of each arc in 1.2 m panes, zinc either
side, the glass lit from under at night. Frames: `before/r13b-centrale-300` | `r13a-centrale-300`; `r13a-shed-end`,
`r13a-shed-low`. Not seen at night yet.

### Hung lamps before the follow camera (`src/render/models/streetKit.ts`)

A lamp hung over a tram street hangs at the follow camera's height (`tour/tour-day-edge-w-st`, the Corso Magenta
frame of the README). A hung lamp (the tall batch's `hung_lamp` part, `KIT_CLEAR`) now thins out by the cutaway's
ordered dither from 13 to 9 m from the camera, and within 1.8 to 3 m of the line from the camera to the car (the
`uFocus` the facades' cutaway keeps in sight), its whole copy at once, measured at its hanging point in the vertex
shader; its shadow stays (the depth material is untouched). Frames: `r13/pair-lamp-edge-w-st` (before over after:
the lamp at the upper right is gone, the lamps down the street stay).

### The follow camera out of the houses (`src/render/cameraClear.ts`, `src/render/cameraRig.ts`)

The city's walls (`build.occluders`: every wall standing on the ground, as drawn, with its top) in cells of 8 m.

- **Pulled in.** Where a wall stands on the line from the car (1.2 m up) to the camera, below the line, the camera
  comes in along it to 1.5 m short of the wall (and so lower). Lines turned 6 and 12 degrees either side ask for
  three fifths and a fifth of that, so a wall coming toward the line draws the camera in by degrees.
- **Kept clear.** From every wall that reaches within a metre of its height, the camera keeps 3.4 m on plan (a
  balcony or an awning stands 1.2 to 1.5 m out), pushed straight out from where it was nearest; in a street under
  7 m it stands in the middle.
- **Smooth.** The rig takes the offset with a critically damped spring (smooth time 0.28 s in, 0.6 s out; the
  speed never jumps). Measured in the page, 20 s of driving stepped at 30 frames a second from four places, the
  largest change of the camera's step from one frame to the next: Via Manzoni 0.074 m (0.02 without the rule),
  the narrow street at 150, 300 0.107 m (0.014), Corso Magenta 0.013 (0.015), the west edge 0.010 (0.010). A first
  take eased the offset directly and jumped 3 to 4 m in a frame where a corner cut the line of sight.
- Only while following, under 300 m: the review views by `cam` and from the side are as they were. Evolve uses the
  same rig: brought low, it keeps out of the fronts the same way.

Frames, before over after: `r13/pair-cam-manzoni-st` (the camera stood against the balconies, dithered by the
cutaway; now in the street, lower and nearer), `pair-cam-narrow-st` (a dithered block of balcony filled the upper
left; now the balconies and awnings read whole), `pair-cam-t-st` (a side view: unchanged).

### Trams, ghost cars, the beacon

- **Trams** (`src/sim/trams.ts`, `headway`; the app sets 180 m in `main.ts`, the trainer and the tools keep 0). A
  tram running behind another the same way (within 6 m of the line ahead of its front, headings within 32 degrees)
  eases off to stand no nearer than a third of the headway behind its rear; out of sight (past `hideBeyond`), one
  within two thirds of it leaves and appears elsewhere; none appears within the headway of another. In the page, two
  minutes of driving from A, the gaps behind the nearest same-way tram ahead: 8, 8, 8, 83, 95, 201 m before (three
  queued nose to tail, eight of ten trams within 300 m of the car); none within 400 m after, four within 300 m.
  Evolve, a minute and three on: 17 and 62 m before, none after. Frames: `r13/pair-trams` (before: four trams nose
  to tail on one street).
- **Ghost cars** (`main.ts`, `drawCars`): drawn at most two to a spot of 2.5 m, and none within 2.5 m of the
  followed car: a generation sets off together, and its translucent cars summed to an opaque orange fan on the
  leader (`r13/e/r13e-evolve-start`; after, a different trip, `r13/f/r13f-evolve-start`).
- **The beacon** (`src/render/overlays.ts`): its 140 m column thins to a seventh as the view steepens from 17 to 44
  degrees down; the ring and dot at its foot stay. The slab was seen in the city view (README `city.jpg`, by the
  Duomo); in the 450 m and 900 m stills here it was faint before and is fainter now (`r13/e|f/r13?-beacon-*`).

### Milestone (items 0 to 4)

Commits on `world-fit` (see `git log b339b69..`): the modern-office rule written down; stills saved lower-cased (the
hero views' captures were refused by the review server, whose names are `[a-z0-9-]`, with an empty 403, so `shot` said
nothing; they now save as `tour-day-a-st`, and a refusal says NOT SAVED); the Centrale's front and portico; the train
shed; hung lamps; the camera out of the houses; trams; ghosts; the beacon. Checks: the map check's findings are those
of the start (`r13/check-map-*.log`), the pavement check's hashes unchanged; the page audit 4 (panettone 1, contact
wire 2, parked car 1), as before.

### The Duomo, the Castello, the monument (`buildingsNext.ts`, `bareGlsl.ts`)

No modelled Duomo under CC BY downloadable without signing in was found (Sketchfab needs an account; the rest are
sold), so both landmarks are built by rule.

- **The Duomo** (`Sites.cathedral`: the building of the landmark wall over 5,000 m2 holding the landmark named
  Duomo; `CATH_H`): its outline is the outer aisles, 26 m; over them the inner aisles, 34 m wide, to 35 m, and the
  nave, 17 m wide, to 43 m under a slab roof ridged at 48 m, along the nave (its middle line the outline's oriented
  rectangle's) and across the transept (the crossing where the outline is widest, 89 m against 64). Each band runs as
  far as the outline does on its middle line, cut 4 to 8 m short of the apse; the front is the nave's end further
  from the crossing. Pinnacles, a square marble shaft and its spire, every 9.4 m round the outer walls (1.6 m wide,
  12.5 m), on the inner aisles' edges and across the transept (1.4 m, 11 m), taller at the front (16 m) and two of
  21 m where the nave's walls meet the front. The map's own spire parts, the tiburio and the Madonnina's spire stay.
  Frames, before over after: `r13/pair5-duomo-300` (from the west), `pair5-duomo-300se`, `pair5-duomo-eye`
  (1.7 m in the piazza); `r13/sheet-landmarks.jpg`.
- **The monument before it** (Vittorio Emanuele II, four tagged parts) stood as a house with a laundry's sign and a
  tiled roof. A tagged part under 150 m2 and 15 m in a square, not a church's or a landmark's, is now plain stone,
  flat, nothing on it; a green one is bronze (seven parts in the map: this monument's four, three small parts by
  Piazza Gae Aulenti).
- **The Castello.** Its own walls (fortress within 45 m of it) end in a corbel table 1.1 m deep and 0.8 m out, and
  merlons; the two round towers (grey stone, `bare` 4) are included now, their merlons laid round the whole ring
  (their outlines are short edges), and no longer pitched (a cone). Their stone is rusticated: courses of 62 cm,
  blocks of 1.25 m breaking joint measured round the tower (the wall's metres along the outline, not the edge's
  tangent), deep joints, chamfered and pitted faces, a warmer, deeper grey. The wings keep their tiled roofs.
  Frames: `r13/pair5-castello-300a`, `pair5-castello-tower` (eye height), `pair5-castello-300`.

### Night colour (`src/render/stage.ts`)

The moon was blue (0x8fa4d8), the sky's light navy (0x3b4a70), the ground's bounce and the haze blue-blacks. Now
`NIGHT_MOON` 0xb59a82, `NIGHT_SKY` 0x4a3a2e, `NIGHT_GROUND` 0x1d1510, `NIGHT_HAZE` 0x110c09, the moon 0.34 (was 0.42)
and the sky 0.38 (0.5). Flat roofs, the Centrale's piazza and its roofs read warm-dark (`r13/pairs/pairn-centrale-300`,
`pair6-*`); walls lose their lavender. The overall brightness barely moved (the frames come out as bright: the picture
is evened out after the light), so Corso Magenta at night still reads more dusk than night (`pairs/pairn-magenta-st`).

### Remaining faults

- **Large palazzi as brick fortresses.** Every historic building over 2,500 m2 was a fortress: bare brick, no
  opening. The 35 taken for their size alone (Corso Magenta's at -896, 292, Via Manzoni's at -29, 120 and 56, 290)
  are palazzi again; a fortress is now what stands by the Castello or rises over 30 m. Frames:
  `r13/pairs/pair-palazzo-*` (before over after).
- **The diagonal wire on Via Torino** was not found: the tour's `torino` spot (-200, 850) is a narrow street off it
  with no wires, and its 300 m view shows none. It needs the frame it was seen in.

### Re-shoot (item 8)

Every frame of the start (`r13/before/`: the seven hero views, the twenty spots at street level and from 300 m, the
night set, the Centrale's piazza) against the end (`r13/z/`, same cameras and looks), side by side in `r13/pairs/`
(62 pairs) and `r13/sheet-hero.jpg` (the hero views: unchanged, as they should be: none of them is in a narrow
street, under a hung lamp or by a landmark). Page audit 4 (panettone 1, contact wire 2, parked car 1) at every load;
map check and pavement check as at the start.

### Left

- **The Duomo** at street level: its front is a plain stepped screen of white stone with pinnacles; no portals, no
  pointed windows, no buttresses on the front (a shader's work, like the grand hall's). From 300 m its roof terraces
  read light grey-beige.
- **The shed at night** still reads pale, though its zinc was darkened (0.3 to 0.17): suspected the lamp field (the
  platforms' lamps under it) lighting it by plan position; not traced.
- **The camera**: where a wall stands right behind the car (Viale Monte Grappa's spot), it comes in to a fifth of its
  distance and looks at a front over the car's roof (`pairs/pairn-viale-st`). The eye-height helper can put its
  camera in a house (`pair5-duomo-eye3q`: balconies seen from behind).
- **Tree levels of detail**: at 100 to 200 m from a low camera, some crowns show as flat yellow shapes
  (`r13a-shed-end`, `r13a-shed-low`, bottom left).
- The beacon's slab was not reproduced in a still before the fix (only in the README's city frame).
- Not done: the lighter tier and the plain app use the older builder: none of the landmark work is there.

### Closing checks (after a review of the above)

- **The Duomo's far block.** The far city stood its prism at the map's 45 m, and in the 300 m views it rose over the
  stepped aisles and nave as one white block (the first take's frames, `r13/i/`, show its walls carrying on above the
  aisles' cornice). The far prism now stands at 26 m (`farCityBuild.ts`), and the terraces are the nave roof's pale
  slabs. `r13/sheet-duomo.jpg` (before, after: from the west, from the south-east, at eye height) is the state now;
  `r13/crop-duomo-pair.jpg` shows the two takes.
- **The camera's clearance** acts under 45 m only, and a wall pulls the camera in only where it reaches within a metre
  of the camera's height. Over 20 s from Via Manzoni and the narrow street at 150, 300: no pull at Evolve's 170 m nor
  Drive's 60 m; at the chase camera 309 and 137 frames pulled, the largest frame-to-frame change of the camera's step
  0.145 and 0.107 m; brought to 30 m, 0.27 m. The opening descent was not filmed.
- **Historic palazzi** no longer take the plain modern front (style 2) and its gravel roof: one by Cordusio went from
  tiles to gravel when it stopped being a fortress (`r13/sheet-cordusio.jpg`). This touches every historic house that
  drew style 2, not only the 35.
- **Via Torino**, the follow camera on the street itself (four places, `r13/sheet-viatorino.jpg`): the span wires run
  from facade to facade, some at a slant where their anchors stand far apart along the street. No single wire across
  the frame stands out; without the frame it was reported in, not traced.
- **Every pair looked at**: `r13/contact-00.jpg` to `-07.jpg` (62 pairs, labelled; before left). Besides what is
  written above: the hero views, the edges, Aulenti, Brera, Buenos Aires, the Darsena and Sempione are unchanged; at
  night the Centrale, its piazza and the narrow streets lose their blue; the Castello's towers are darker with crowns.
- **At HEAD**: map check findings and pavement hashes as at the start (`r13/check-map-end.log`,
  `check-pavement-end.log`); page audit 4 at every load. The desk lock is free, the review server down, no stash.
- Commits on `world-fit` since b339b69 were rewritten once (unpushed) to bring three subjects to 50 characters.

## Reported from the running app (2026-12-11): the next world list

Sixteen frames taken in the app at `?v=next`, kept untracked in `review/reported-1211/` (numbered as below). None is
fixed yet. Ranked by how much each hurts the picture, worst first.

| # | Where | What is wrong | Likely area |
|---|---|---|---|
| 01 | Piazza Cordusio | The tram bed breaks apart where the lines cross: setts slabs overlap at odd angles, pale ground shows through the gaps, and loose patches of cobbles sit between them | tram bed meshes at crossings and switches (`roadLayer`, tram bed build in the worker) |
| 09 | Via Melchiorre Gioia | Hundreds of lane dashes scattered across a wide road in every direction | lane-marking generation on wide or multi-way roads (`roadMarks`) |
| 07, 14 | Viale Bianca Maria; Viale Regina Giovanna | Zebra crossings overlap and double at junctions, stop lines run across the tram bed, and the "BUS" lettering reads mirrored | road-marks placement at junction mouths; text orientation |
| 15 | Viale Regina Giovanna | A single overhead wire runs diagonally across the whole street and frame | tram span wires between far-apart anchors (`tramWires`) |
| 12, 02 | Bastioni di Porta Volta; Via Francesco Sforza | Large hard-edged dark wedges and rectangles on road and pavement that match no object | shadow casters left in the shadow map, or ground decals |
| 13, 16, 06 | Via Vittorio Alfieri; Via Livorno; Via Conservatorio | Roofs: a flat beige roof meets a pitched orange one with a striped band at the join, dark outline strokes overshoot the roof corners and cross the slopes; a curved facade renders as wavy bulges | roof joins and outlines in the house builder; curved-wall handling |
| 10, 11 | Via Melchiorre Gioia; Viale Luigi Sturzo | A roof split into a dark and a light half with an odd block joining it to the tower; a flat roof drawn as one dark green slab | roof shading and flat-roof material by type |
| 08 | Via Ceresio | A small building (a kiosk or hut) stands on the asphalt of the junction; the zebra beside it is staggered | furniture and small-building placement against the roadway; zebra layout |
| 02 | Via Francesco Sforza | Blue parking-bay lines broken into disjointed strokes beside the parked cars | bay-line generation (`parking`, road marks) |
| 04, 05 | Via Francesco Sforza | Shop signs, doors and lower windows show a fine speckle, like dithering, at mid distance | the dithered level-of-detail fade or the parallax interiors on shopfronts |
| 03 | Drive mode | The hint text runs off the right edge of the screen, and a lone "km/h" shows without its figure | interface (`hudNext`, `next.css`) |

Also seen in the same frames: some ground in piazzas reads as one flat tile pattern over large areas.

More frames from the same session (17 to 21), folded into the ranking:

| # | Where | What is wrong | Likely area |
|---|---|---|---|
| 21 | Piazza Sempione | The Arco della Pace is drawn as a block of flats with balconies, and the two toll houses beside it as apartment towers on round bases. The worst of all: the city's triumphal arch reads as housing | landmark handling: the arch and the Caselli need their own forms, not the house builder |
| 20 | Largo Paolo D'Ancona | Where several tram lines meet, the overhead wires cross in a tangle and the bed shows pale gaps and jagged edges; poles stand in the bed | tram wires at junctions (`tramWires`); bed edges (`roadLayer`) |
| 19 | Viale Emilio Caldara | Zebra crossings stacked several deep and laid at odd angles across a large junction; scattered lane dashes again | junction mouths in `roadMarks` (same family as 07 and 09) |
| 17, 18 | Via Carlo Freguglia; Via della Commenda | Wide streets read as empty asphalt fields cut by long hard shadow wedges, with stray lane dashes; flat roofs read as plain beige slabs | street width and marking density; flat-roof material |

With these the order of work is: 21, 01 and 20 (the tram beds and wires), 09, 07 and 19 (the road marks), 15, 12 and 17
(wires and shadows), then the roofs, placements and the interface.

## Fourteenth sitting (2026-12-12 and 13): the reported list, the landmarks and roofs first

Branch `world-fit`, main 78a554e merged in. Frames (1891 x 884) first in `review/fixed-1211/`, then, with the disk
full, in a capture folder on another drive (`fixed-1211/`, `b3/` and on; the thirteenth sitting's `review/r13/` moved
there as `r13/`): the review server takes `CORSO_SITE_PORT` (5204 here) and `CORSO_CAPTURE_DIR` (`tools/world/live.mjs`,
`vite.config.ts`).

### 21, Piazza Sempione (`landmarkSites.ts` `sempioneSites`, `buildingsNext.ts`, `farCityBuild.ts`)

The arch was drawn by the house builder as a block of flats, the ten statue parts on it as posts from the ground (their
`min_height` lost), and the two toll houses as apartment towers on white blocks.
- **The arch** (the historic building whose outline holds the landmark): a triumphal arch of white marble in the frame
  of its outline's oriented rectangle (26.3 by 15.3 m): a body 12 m deep with three passages through it, the middle one
  6.8 by 14 m, the side ones 3.2 by 8.2 m, under round vaults with banded coffers; on each face four columns on
  pedestals in the outline's front 1.6 m, capitals, the entablature broken forward over them; an attic 18.4 to 24 m
  with relief and inscription panels, a cornice; the bronze six-horse chariot of Peace on a plinth over the middle (1.4
  times a horse), a Victory on horseback at each corner. Its statue parts are left out. About 2,900 vertices.
- **The toll houses**: the part in each outline (12 m square, 20 m with a pyramidal roof of 4 m in the map) is a
  pavilion in the grand hall's stone and bays (`GRAND_HALL_WALL`, its runs as for the Centrale) under a copper pyramid
  on its cornice.
- **The far city** stood the arch's outline as a brick prism that filled its passages, and the pavilions' prisms
  over their pyramids: the arch and its statues are left out of it, the pavilions lowered under their pyramids.
- Frames: the owner's `reported-1211/21` against `fx-s3-arco-160`, `fx-s3-arco-eye`, `fx-s3-sempione-300`.

### The Duomo's front (`buildingsNext.ts`, `bareGlsl.ts` `GOTHIC_FRONT`)

The outline's front faces and the stepped bands' front ends stand in one plane, measured across from the nave's middle
line (bareMat 5): six buttress piers where the outline has them (1.9 m proud), statues in pointed niches up them, five
portals with bronze doors in deep reveals, the middle one under a pediment, pointed windows with tracery in every bay,
the great window over the middle portal into the gable, string courses. Frames `d2-duomo-near`, `d2-duomo-eye`.

### Roofs (`buildingsNext.ts`)

- **Dark strokes over the roofs' corners** (13, 16, 06): the copper gutter along every eave ran half a metre past both
  ends of its wall (`box(-EAVE, len + EAVE, ...)` in the detail): past a building's corner it stood out, at an inner
  corner it crossed the slope, along a bow window it lay in crossed pieces. It now runs between the eave line's mitred
  corners (`eaveSpan`). Frames `pair-roof-livorno-b`, `pair-roof-alfieri-a` (before over after).
- **The striped band where a flat roof meets a pitched one**: the eave overhung the neighbour's roof in its own plane.
  No eave now over an edge where a neighbour's roof stands within 2 m of this one's height (`offsetRingEdges`).
- **Flat roofs as plain slabs** (17, 18, 11): on every flat roof of 250 m2 and more, a pale coping band 0.4 m wide
  along each open edge of 4 m and more (not on towers, whose wall shader draws its own parapet), a stair and lift
  housing (3.2 to 5.2 m by 4 to 5.6 m, 2.7 m tall, in the house's render), and on 700 m2 and more a machinery box,
  set square to the roof's longest edge where clear of the edges and each other. About 78,000 triangles (8% of the
  building mesh, 977,901 before). Frames `pair-rc-conserv-b` (the coping round a courtyard, the housings),
  `pair-rc-commenda` (the big roofs: the housings read small there; one per 1,200 m2 is prepared, not applied:
  `review/fixed-1211/prep/roofmore.cjs`). The dark green of 11 and the split of 10 are a tower's shade on the roof:
  a lighting matter (the shade colour), not the roof's form.
- **06, the bow windows**: runs of three edges and more, each under 3.6 m, turning under 50 degrees one way
  (`bowRuns`), are laid out as one wall: bays along the run, a window may turn a joint, the joints take the mean
  normal; the detail keeps only what fits its facet. Frame `pair-rc-conserv-a` (the building at 1070, 529).
- **10, the block on the roof**: a hip inset whose edge turned round across a narrow wing folded into a block standing
  on the roof (the building at 383, -1590 by the tower). Such an inset is refused (`keepsTurn`); a shallow slope of
  1.6 or 1.1 m is tried before falling back to flat. Roofs pitched: 7,776 (7,713 before).

### Left at the pause (2026-12-13)

Prepared and tested offline (typechecked, the builder run headless, the wall shader compiled), not yet seen in frames,
kept as patches in `review/fixed-1211/pending/` (apply with `git apply --recount`):
- `camera-clearance.patch` (cameraClear.ts): no more pulling in to a fifth (it put the camera in the wall at Viale Monte
  Grappa); the camera never drops under 55% of its height; past half its distance it swings round the car up to 60
  degrees. The side view on Via Francesco Sforza also needs the rig to clear a camera held beside the car:
  `review/fixed-1211/rig-clear-side-views.patch` (in cameraRig.ts).
- `bn-plinth.patch` with `plinth-other-files.patch`: the toll houses' outline (24 m square, a storey in the map, but
  only the 12 m pavilion is a part) drawn as a 0.8 m rusticated plinth with a paved top, not a 4.5 m white platform.
- `bn-pin.patch`: the Duomo's pinnacles as guglie (gablets, crocketed needles, a statue on each); `duomo-lace.patch`
  (bareGlsl.ts): blind tracery in rows of lancets over the front's upper walls and piers.
- Job list for all of them and the kiosk diagnosis: `review/fixed-1211/jobs-batch2.json` (helpers in `prep/`).
- Not started: 08, the kiosk at Via Ceresio (first find whether it is the kit's edicola, `streetLife.ts`, or a mapped
  small building: `prep/kiosk-diag.js` lists every edicola with the ground under it).

## Fifteenth sitting (2026-12-15 and 16): the rest of the reported list

Frames (1891 x 884, untracked) in `review/g4/` to `review/g8/`; the older befores in the capture folder above.
- A job that runs past its time-out goes on in the page while the runner starts the next: five jobs of `g4` overlapped
  (its `g4-du-eye` came out from 40 m up, not from eye height). They were shot again in `g5`, every job given 900 s.
- A review shot of a follow view (`__milano.shot` with `at`) is taken before the camera's clearance has moved it (the
  rig springs toward it over the next half second): it shows the camera's wish, not where the clearance puts it. The
  camera frames are taken after 90 updates of the rig (`__settle` in `review/fixed-1211/jobs-batch8.json`), and the
  before by the previous solver put in its place in the same page.

### Roofs (`buildingsNext.ts`)

- A stair housing for every 1,200 m2 of flat roof (up to four) and a machinery box for every 700 m2 (up to five), the
  places taken from a 7 m grid set square to the roof as well as the triangles' centres (the centres alone gave a wide
  rectangle two places, and the Commenda's big roof one housing). Run headless, the big roofs there take all they ask
  (8,478 m2: nine; 5,696 m2: nine; 1,681 m2: four). 1,070,587 triangles in the building mesh (1,070,539 with the
  kiosks below). Frames `g4-rd-commenda`,
  `g4-rd-conserv-a` against `fixed-1211/fx-rc-commenda`, `fx-rc-conserv-a`.

### 21, the toll houses' bases (`landmarkSites.ts`, `buildingsNext.ts`, `farCityBuild.ts`)

- Each outline (24 m square, a corner rounded, a storey in the map) holds one part, the 12 m pavilion; nothing in the
  map gives the outline a form of its own. It is the pavilion's ground and is not drawn; the pavilion stands on a
  podium of two grey stone steps, 0.4 m each, 1.6 and 0.9 m out. (A 0.8 m plinth over the whole outline still read as
  a slab from above.) Frames `g5-pl-arco-160`, `g5-pl-casello-eye` against `fixed-1211/fx-s3-arco-160`.

### The Duomo's front (`buildingsNext.ts`, `bareGlsl.ts`)

- The pinnacles as guglie: a slender shaft, a gablet over each face, a needle with crockets up its arrises at three
  heights, a statue on the tip, about 50 triangles each (square shafts under one long pyramid before).
- The lace: blind lancets in rows over the walls above the portals' string course and up the gable (0.9 m apart, 3.4 m
  tall; on the piers half that), shading only, whole down to twelve pixels a lancet and gone at four.
- Frames `g5-du-near`, `g5-du-eye` against `fixed-1211/d2-duomo-near`, `d2-duomo-eye`. Still short of the real front:
  the lace is in the wall's shading, not in relief, and the real piers carry clusters of pinnacles, not one.

### 08, the kiosk on Piazzale Baiamonti (`placement.ts` `pavedKiosks`, `buildingsNext.ts`, `farCityBuild.ts`)

- What it is: OSM way 354923816, `building=kiosk`, a greengrocer's on Piazzale Antonio Baiamonti where Via Ceresio
  meets it; not the street kit's edicola (all fifteen of those stand on pavement).
- Why it stood on the asphalt: the street widths measured facade to facade are pooled by the street's name, and the
  piazzale's ways (one lane each, some four) take its 24 m (`tools/build-map.mjs`, the measured widths). Their union
  paves the whole piazzale with the kiosk's island; the asphalt keeps a hole of 57 m2 for its 44 m2, edged by the kerb.
  The lanes' swept bodies pass 0.71 m from its walls (the map checker's lane raster): no island fits round it.
- The rule (placement rule 4): a ground-standing house no taller than 4.5 m and under 70 m2, in a hole of the asphalt
  at most 2.5 times its own area, stands on that hole drawn as an island in the pavements' poured-asphalt tone, a
  centimetre over the street's kerb round it. First tried with the house left out and only the island drawn: that
  took real kiosks away and left empty slabs, so the houses are drawn again on their islands. Eleven in the map, each checked in OSM and seen standing on the asphalt before: five newsagents' kiosks and a florist's
  (305135002, 315667481, 481168613, 481168614, 481168616, 507715002), the greengrocer's, and three one-storey huts
  (266915712, 421653267, 452827186) and a 2 m booth (992543290). Taller houses in such holes are kept: the Archi di
  Porta Nuova's parts (6 m) and three columns of 18 to 21 m.
- Frames: `g9/pairs-kiosks-a.jpg`, `-b.jpg` (each site from low, before against after; the befores `g7-before-*`),
  `g9/pair-kiosk-az180.jpg` (the reported frame's view). The hole leaves 0.25 to 0.45 m of island round the walls, the
  street's kerb on its edge: from the street it reads as the kerbed plinth the kiosk stood on before, so the fault as
  reported stays until the island can be wider. The lanes' swept bodies pass 0.25 to 0.85 m from seven of the eleven
  (0.71 m at Piazzale Baiamonti); 1.5 to 3.8 m from the other four.
- The cause stays in the map pipeline: with the measured width capped by a way's tagged lanes (one lane, about 4.5 m)
  the piazzale would keep its island and the kiosk could stand on it. That moves the lanes the cars drive: agreed in
  principle, it belongs with the map's driven side.

### 05, the camera at Viale Monte Grappa and the side view on Via Francesco Sforza (`cameraClear.ts`)

- No pulling in to a fifth of the distance (with a wall nearer than that it put the camera in the wall, looking at a
  front over the car's roof). Past half its distance the camera swings round the car up to 60 degrees, to the side the
  line runs clearest (the swung line tested 6 degrees either side too), keeping the side it last took, and never drops
  under 55% of its height. A swing is tried where it would end, pushed clear of the walls beside it: one that stands
  2 m from every wall and sees the car is taken first (nearer on its line if need be, down to 4 m). On Viale Monte
  Grappa the camera now settles swung 40 degrees, 2.8 m from the nearest wall (the first swing alone ended 0.9 m from a
  front). Frames `g8/pair-viale.jpg` (the previous solver over the new, both settled), `g8/pair-manzoni.jpg` (a narrow
  street: the same).
- Where no swing fits (a car facing a wall in a lane between houses) the camera still comes in over the car's roof, at
  55% of its height: headless, two of twelve headings at the Viale spot.
- Tried and dropped: testing a swing from either side of the car a metre out, so a corner would not hide half the car.
  With the car against a wall every swing failed and the camera came in over its roof again (`g5-cam-viale-st`).
- The side view (`cameraRig.ts`): the rig asked the clearance only while it followed the car; a view held at its own
  angle beside the car does not follow, and stood inside the houses with their balconies cut away. It now asks it for
  any camera on the car (following it, or its target within 2 m of the car). The side view swings 60 degrees off its
  77 and frames the car in the street, 6.2 m from the nearest wall: `g9/pair-sforza-side.jpg` (settled, no clearance
  over the change). A chase view is unchanged: `g9/pair-manzoni-chase.jpg` (the same camera, 82.0, 5.7, 76.3), and the
  Viale camera settles where it did (`g9-cam-viale`).

### Checks

- Map checker: 63 lanes off the asphalt, one pole foot, one parked car in a building, two spans, as before
  (`review/fixed-1211/check-map-4.log`, with the kiosks on their islands). The page's audit in every batch: a panettone, two contact
  wires, a parked car, as before.

## Sixteenth sitting (2026-12-16 and 17): the stations, their roofs on posts, the Triennale

Branch `stations`, on `main` at b80658d. The owner: "Design proper garibaldi station too", with five frames of the try
build: the Triennale on Viale Emilio Alemagna drawn as a block of flats under a tiled roof, a small tower house beside
it; on Piazzale Cadorna a roof slab floating beside a house, and the station's flat roof running on as a huge slab
over the square; Cadorna's platform roofs plain grey sheets over brown ground, nothing holding them up. Frames (1891 x
884, untracked) in `review/stations/`: `pairs/` (Google Earth 3D beside the app, for looking only), `pairs/ba-*`
(main | this branch), the sheets `sheet-*.jpg`.

### Sources (`tools/fetch-station-sites.mjs`, `licenses/station-sites.txt`)

- `data-raw/stations/dbt.json`: the Comune di Milano's topographic database (DBT 2020, CC BY) round Cadorna, Porta
  Garibaldi, the Centrale, the Triennale and the park along Viale Alemagna: the buildings' volumes
  with their heights (020101), the railway platforms (020205, type 12), the tracks (010202), spot heights; fetched
  2026-12-17. The survey has no roofs on posts (none of its building, minor building, roof or detail layers draws
  them): their heights stay OSM's.
- `data-raw/stations/osm.json`: OSM's platform areas in the two yards (the extract has none of them), ODbL.
- The surveys lay platforms and tracks in one plane at both stations (Porta Garibaldi's yard at 120.50 m throughout):
  the platforms' 0.55 m over the rails is the national standard height, not a measurement. Each platform keeps its
  track bed and its yard's ground (the streets round it) above sea level: Porta Garibaldi's bed 120.50 m under streets at
  123.48 m, Cadorna's 120.55 m under 121.26 m. On this branch the yards lie at grade and `yardGround`
  (src/city/stationSites.ts) gives 0; where the rail work sinks a yard it gives the bed less the ground (Porta
  Garibaldi's -2.98 m), and the platforms, their roofs and the columns on them follow it.

### What holds the slabs up (`src/city/canopies.ts`, `tools/world/slab-report.ts`)

- One rule for both builders and the count. A slab is carried by the walls it stands against (a house whose walls reach
  its underside, within 1.2 m of its outline), by what stands under it (a house, a part it is stacked on), and where
  neither reaches by columns: a roof on posts reaches 4.5 m past its supports, a high one further (its underside over
  1.5, at most 8 m: Porta Garibaldi's canopy 12 m up over its drop-off), a building's upper floors 6.5 m. The columns: one
  row down a long narrow roof (under 16 m across and 2.5 times as long; two rows past 11 m), a grid on any other, 10 m
  apart, beams across each column and along each row; then posts at the edge, posts under any part still out of
  reach, and where the roadway runs under it two posts at its edges either side of the road with a beam between them,
  up to 16 m apart. A column never stands on the roadway nor in a house, stands on a platform or on the roof of a lower
  house under it, and is never longer than 15 m. A roof held round 60% of its outline spans between its walls
  (Palazzo Lombardia's glass roof over its piazza). A roof nothing can be stood under and nothing carries (the roadway
  drawn under the whole of it) is not drawn.
- Drawn: the slab 0.32 m deep, a fascia 0.55 m deep round it (down to its base for a raised glass roof), its underside
  lit at night (style 25: rows of lamps 1.6 m in from its long edges, a pool of light round them), columns 0.4 m
  square, beams 0.38 m deep. The Centrale's shed stands on iron columns under every vault's springing, at every rib off
  the roadway, with a girder along each springing (the vaults had stood 6 m up on nothing).
- Count (a slab with 4 m2 or more further from every support than it reaches; the buildings a model stands in for, the
  Torre Velasca's, not counted): main, as drawn, 127 of 219 floating, all roofs on posts. Now 6 of 200, and 4 not drawn:
  floating, Porta Garibaldi's front canopy over the lane along its north-east edge (206 of 3,094 m2: the roadway runs
  under the outline's edge, beyond any kerb), three of the six canopies over the Centrale's taxi rank on Piazza Luigi di
  Savoia (12 to 24 m2 each), one in San Vittore's courts (18 m2), the Triennale's loggia over its portico at its corners
  (42 of 242 m2); not drawn, two of the Centrale's taxi rank canopies and two small roofs over roads (28 and 43 m2: the
  roadway under the whole of each). About 940 columns.
- Not roofs: the Arena Civica's 24 stands, mapped as sloping roofs 5 m high over nothing, are solid at their mean height.

### The stations (`tools/build-map.mjs` "the stations' sites", `buildingsNext.ts`, `stationSites.ts`)

- **Buildings**, cut along the survey's volumes (pieces at the end of the list, the largest keeping the place):
  Cadorna's hall 3.8 to 13.8 m (OSM: 4.5 m) and its office tower 39.1 to 42.3 m (37.5 m), the tower drawn as the
  station's own, teal panels between bands of windows over a glazed hall (it stood as a palazzo with shutters; as an
  office tower's curtain wall it lost its teal); Porta Garibaldi's station building 10.2, 15.5 and 18.9 m (10 m
  guessed), its hall under the Bussa 3.8 and 4.1 m (5.4 m), every piece under the deck's underside. A station's own
  white slab over its front, where it has no canopy, goes on its lettered building only (its other pieces each took one).
- **Platforms**: 5 at Cadorna, 11 at Porta Garibaldi, 0.55 m over the yard, concrete sides, on top the paving, a white
  edge 0.4 m wide and the yellow line 0.12 m wide 0.9 m in (bands cut in the build, in centimetres).
- **Roofs over the platforms**, by station: Porta Garibaldi's 15 butterflies (1963: two halves falling 0.7 m to a dark
  gutter down the middle, white edges, a central row of columns with beams falling to the gutter); Cadorna's 5 flat
  roofs, a pale membrane over a rust-brown fascia 0.9 m deep; Cadorna's canopy over its square (Gae Aulenti's, 2000)
  glazed ridges, bays 6.5 m wide rising 1.1 m, in a teal frame on slim red columns under its gutters (style 26: panes
  1.25 by 1.6 m, the sky given back from above, seen through from below).
- **The Centrale**, checked only: the hall, its wings and its portico unchanged; its shed now stands on columns; its
  platforms (under the shed, 7 m over the square) are not drawn.

### The Triennale (`build-map.mjs`, `bareGlsl.ts` `BRICK_HALL_WALL`)

- Cut along its 25 volumes: 21 to 23.6 m (OSM: 20 m), the drum in the apse's court 10.7 m, two stair towers 29 m;
  flat-roofed. The outline already had its semicircular end and its court.
- Exposed brick (its storeys' count -3): courses of 8.5 cm, each brick its own shade, a stone plinth and coping, tall
  windows a bay, laid round the apse as along one wall (2 by 4.4 m on the ground storey, 1.6 by 3 m every 5.4 m above),
  in stone frames, steel bars.
  Its loggia over the garden: white stone, its volume over a portico 3.5 to 10.2 m on columns.
- The small tower house was a 50 m2 kiosk ("retail") guessed at 12 m: every guessed height in the boxes fetched takes
  the survey's (this one 5 m), and so does a house under a roof on posts (Cadorna's shed under its canopy over the
  square, 4.5 m in OSM and 3.5 m surveyed, put its tiles through the glass).

### Frame rate (`review/stations/_tools/fps.mjs`, the page's own frames, vsync on, 1891 x 884)

City view (2,700 m away, polar 0.6) over each station and Drive (the chase camera on Via Guglielmo Pepe beside Porta
Garibaldi's platforms, and on Piazzale Cadorna past its canopy), 8 s each after 3 s, the app as it runs; main from its
own checkout in the same window. Frames a second (mean), and the scene's GPU time (median, ms):

| | main | this branch | again |
|---|---|---|---|
| Porta Garibaldi, City | 80.1 (11.0) | 83.1 (11.1) | 86.9 (10.7) |
| Porta Garibaldi, Drive | 89.4 (10.2) | (window hidden) | 109.8 (7.9) |
| Cadorna, City | 65.6 (13.7) | 62.6 (14.2) | 71.9 (13.7) |
| Cadorna, Drive | 89.0 (9.4) | 89.6 (9.5) | (window hidden) |

The differences are within one run and the next (Cadorna's City view 62.6 and 71.9 on this branch); the GPU time at
each place is main's within half a millisecond.

### Left

- **The yards** lie at grade: the track bed, ballast and rails and the sunk yard are the rail work's (branch `ramps`).
  The platforms carry their surveyed bed and ground, and `yardGround` is where that yard joins.
- **Six slabs still float** in part (listed above): over the roadway at Porta Garibaldi's drop-off and the Centrale's
  taxi rank, in San Vittore, and the Triennale's loggia at its corners.
- **The Centrale's platforms** under its shed (7 m over the square in OSM) are not drawn; its hall is as it was.
- **The roofs on posts' heights** are OSM's (the survey has none of them): Cadorna's platform roofs 4.5 m, Porta
  Garibaldi's 5 m guessed.
- **After the merge** with `passage-walls` (its own survey heights for small houses, its edicole) and `ramps` (its
  lowered canopies under the Bussa): rebuild the map; the code merges cleanly with all three branches (only the map
  file conflicts, as it is rebuilt).
## Fix round, step 1 (2026-12-16): the Cavalcavia Bussa on its real heights, its banks and its feet

Branch `ramps`, from `main` at ef797be. The audit behind it (`review/ramps/`, gitignored) set the map against the
Comune di Milano's topographic database (DBT 2020, CC BY): the Bussa's deck stood 5.6 to 6.8 m over flat streets,
where the survey has it 4.4 to 4.8 m over its feet on ramps of 85 to 95 m. The owner's frame 6
(`review/ramps/owner-refs/6-ramp-at-via-pepe-app.webp`) showed the east ramp's wall ending as a block in the lane a
car takes from Via Gaetano De Castillia into Via Guglielmo Pepe, and a raised slab with its own wall corner on the
pavement beside it.

### The heights (`tools/build-map.mjs`, "the decks' real heights"; `BUSSA_DBT=0`: as before, byte for byte)

- The data: `data-raw/dbt/bussa.json`, a 140 kB extract of six DBT layers round the bridge (vehicle, cycle and foot
  surfaces, road areas, the bridge's outline, retaining walls), every vertex with its height; `tools/fetch-dbt.mjs`
  fetches it from the city's service; credit in `licenses/DBT-Comune-di-Milano.txt`.
- Each deck node takes the surveyed surface round it (the most specific surface covering it, its six nearest vertices
  weighted by nearness) over the street at its feet: east foot 123.44 m (node 1076, Via Pietro Borsieri), west foot
  123.01 m (node 1077, Via Maurizio Quadrio), the two blended along the deck by the distance to each. No piece between
  two nodes climbs more than RAMP_GRADE as the map stores the heights (to the decimetre, with a fifth to spare).
- In a flat city what passes under the deck stands on the street's ground, while Via Giuseppe Ferrari runs 1.6 m below
  the west foot and the yard 2.3 to 3 m below it. So over a tram track the deck keeps the survey's own clearance over
  the street the track runs in (127.8 over 121.35 m: 6.45 m; the tram's wire hangs at 5.5 m, the deck is 1 m deep, the
  tram model's collector reaches 5.16 m), and over a street the 4.5 m a car needs. One node is raised for it: 8694,
  over Via Ferrari's tram, 6.60 m against a surveyed 4.67 m. With the ways' own nodes the deck rises to it from the
  west ramp's top at 6 % (4.5 m at node 3529, 35 m away) and comes down over the yard at 1.7 % (4.4 m at node 8695,
  131 m on); the survey has the deck level there. Over the yard nothing in the map needs more.
- By road (heights at the ways' nodes, m):

  | Road | Length | Main | Now |
  |---|---|---|---|
  | 242, west ramp (Quadrio) | 58 m | 0, 0.5, 3.6, 4.0, 4.3, 4.8, 5.3 | 0, 0, 1.4, 1.7, 1.9, 2.5, 3.2 |
  | 769, west approach | 25 m | 5.3, 6.0, 6.8 | 3.2, 3.8, 4.5 |
  | 2116, the span | 202 m | 6.8 all along | 4.5, 6.6, 4.4, 4.5, 4.4 |
  | 2665 and 1711 | 28 + 29 m | 6.8 down to 5.6 | 4.4 to 4.5, then 4.5 down to 3.5 |
  | 241, east ramp (Pepe) | 67 m | 5.6, 5.1, 4.4, 3.4, 2.3, 1.0, 0.8, 0 | 3.5, 3.0, 2.4, 2.0, 1.1, 0.3, 0.3, 0 |

  The west ramp climbs 4.5 m over 83 m and the east one 4.5 m over 96 m (main: 6.8 m over 83 m, 5.6 m over 67 m). The
  steepest piece between two nodes, as stored, is now 9.3 % (main 27.5 % over 0.7 m at the east foot, 13 % on the
  west ramp).
- What stands under the lower deck and has a guessed height is lowered to stand under its underside, as the hall
  already was: Porta Garibaldi's hall 251066029 to 4.4 m (5.4 m on main), nine platform canopies from 5 m to 3.0 to
  4.3 m. Nothing is cut.

### The span, the banks and the slab (`tools/build-map.mjs`; `src/city/decks.ts`)

- The span is the database's own bridge outline, grown 2 m (`graph.deckSpan`): from 12 m past OSM's bridge at its west
  end to 18 m short of it at its east end. Over it the deck keeps its fascia, parapet with mesh, piers, underside and
  its lights, and an abutment across its end where it begins. Off it the deck is a ramp on an earth bank, as the Street
  View frames of the east foot show it (`review/ramps/pairs/_sv/`): a grass slope from its edge to the ground, out
  1.5 m a metre of height as far as the open ground goes, and a galvanised guardrail along its edge (posts every 2 m,
  a W-beam 0.45 to 0.75 m up). Where a street leaves the slope less than 0.6 m a metre the bank is a concrete wall
  instead: 43 m in all, along Via Maurizio Quadrio beside the west ramp (the Earth view `p09b` shows a parapet wall on
  the school's side there) and 4 m at the span's east end by Via Pepe, where the database has a retaining wall (5215).
  Off the span the bank is solid to the ground for the placement rules.
- Off the span the slab is no longer one piece from parapet to parapet: the footways and cycle tracks keep their own
  bands (320 m2 of filled gaps beside the ramps gone). The cycle tracks that run on from the bridge's own down beside
  its ramps (OSM tags them a bridge only on the deck: 345552958 and 392238359 to Via Borsieri, 711958015, an
  embankment, to Via Quadrio) are the slab's too, each on its own bank, with no guardrail.
- The slab takes the height of its own place (`graph.liftField`, a 2 m grid, 2,696 points): its carriageways' height
  there (the lines within 6 m of the nearest blended by nearness, each weight fading out at 6 m), and off the span the
  surveyed difference between the surface there and at the nearest point of its line, up to 1.5 m, coming in from
  0.5 to 3.5 m past the carriageway's edge and 1 to 4 m off the span. Over a street's carriageway it holds 4.5 m; on a
  street that meets the deck at its foot it lies at the street's level. The cycle path beside the east ramp comes down
  to Via Borsieri on its own bank, short of the ramp, where before the slab beside the ramp took the ramp's height
  from 40 m away.

### The east foot and frame 6

- What made it: the east ramp (road 241) and Via Guglielmo Pepe (road 491) leave the same node, 1076, about 60
  degrees apart, and the deck's surface is its centre line buffered by its half width, 3.6 m: for its last 6 m it lay
  over Pepe's carriageway and the zebra there. Its edge stood 0.3 to 0.7 m up there (the rules lifted the ramp to 1.0 m
  9 m from the foot), and the fascia was drawn wherever the edge stood 0.3 m or more and stopped dead below it, its
  kerb and railing at 0.6 m: blocks of 0.45 and 0.75 m in Pepe's lane. In the simulation the deck above 0.6 m is not
  the street's ground, so a car turning from De Castillia into Pepe met the ramp's corner as a kerb and stood
  (`review/ramps/frames/before-eastfoot-pepe-04` to `-08`). The same held for any deck end where a street forks off.
- The fix, for every deck end: the deck gives way to the carriageway of each street that meets it at its foot, past
  4 m round the foot's node, wherever it has risen 0.15 m or more and the street's asphalt is there (23 m2 of
  carriageway and 21 m2 of slab at the two feet; at the west foot the ramp's mouth is left as a disc round its node
  and Quadrio's asphalt runs between it and the ramp, where the ramp lies at 0 to 0.1 m); an edge no taller than 0.2 m
  with the street's asphalt beside it draws nothing; and an edge comes down with the deck: the fascia's top and the
  kerb fall to the ground instead of ending in a block. `tools/world/deck-report.ts` now lists every deck road's
  heights and steepest piece, and counts every piece of fascia, bank wall, slope or abutment standing 0.1 m or more,
  below 4.5 m, whose middle lies in another street's carriageway or by a zebra: main 11 (5 of them 0.3 m or more, what
  main draws), now 0. The car now turns from De Castillia into Pepe without stopping
  (`review/ramps/frames/after-eastfoot-pepe-*`).

### Frames and checks

- Frames (1891 x 884, untracked) in `review/ramps/frames/`: `f6-before-after.jpg` (the owner's frame 6 on main and
  now, Drive, chase camera, De Castillia toward the foot); `before-across-*`, `after-across-*` (Drive over the whole
  Bussa, Via Quadrio to Via Borsieri, the way it runs one-way); `before-`, `after-eastfoot-pepe-*` (De Castillia into
  Via Pepe past the east foot); `before-`, `after-westfoot-quadrio-*` (Via Quadrio past the west foot, beside the ramp).
  The pairs `p07`, `p07b`, `p08`, `p09` and the new `p09b` (the west ramp, Google Earth for looking only) are retaken
  in `review/ramps/pairs/`, their befores in `review/ramps/pairs/before/`.
- Map checker: the same findings as main. Counts that moved: lane samples on a deck 736 to 630 and at a ramp's foot
  99 to 204 (the ramps are lower for longer: a car is on both levels under 2.5 m); lamp posts 2,827 to 2,822, all on
  the deck (21 to 16), a bin and a panettone: along the ramps' low ends, where their feet now stand in the solid bank.
- The deck report: no piece steeper than 9.3 %; nothing in a lane or on a zebra; the structure 59,358 triangles
  against 76,146; 22 triangles of the top steeper than 15 % against 6, where a cycle track's or footway's own surface
  meets its carriageway's at another height (11 by the span's west end at node 3529, where the survey has the walk
  beside the approach up to 1 m below it; 6 along the west ramp's cycle track; 5 by the east span's end and at the
  east foot's bend).
- Gates against main (`review/ramps/gates/`), the network over trips 0 to 299 and the reference driver over 0 to 99
  of main's sample, three traffic seeds each (per seed, main then now):

  | Driver | Arrived | Failures | Kerb |
  |---|---|---|---|
  | Network | 291 / 294 / 297, now 291 / 293 / 297 | 84 / 102 / 77, now 84 / 101 / 77 | 45 / 57 / 50, the same |
  | Reference driver | 95 / 98 / 97, the same | 55 / 54 / 52, the same | 36 / 38 / 38, the same |

  The tram checks are main's (no car against a tram, the same one jump far from the Bussa; the map-wide tram audit
  the same, line for line); the frame time over the yard is the same with main's map and this one on this branch's
  code (from 520 m up: 13.6 and 13.1 ms of scene on the graphics card; the Farini bridge 6.1 ms a frame, vsync);
  `npx tsc --noEmit` and `npm run build` clean. With `BUSSA_DBT=0` the build writes main's map, byte for byte.

## Seventeenth sitting (2026-12-17 and 18): the look's slice: roofs, far trees, the map's end

Branch `look`, on the base at 166193d (main 76f8240 merged). Render-side only: no map build, nothing in `src/sim`.
Judged on three fixed cameras and the owner's five (`tools/perf/jobs-look-slice.json`: Via Manzoni from the chase
camera, Piazzale Cadorna at street level, Cadorna from above), all under `sera`, the default look. The golden grade,
its amber air and its warm shade are as they were: a take with the shade lit blue and the air thinned was shown and
taken back the same day ("it lost that orangy warm look"), and is not in the code.

### Roofs (`src/city/roofs.ts`, `buildingsNext.ts`, `look/wallsGlsl.ts`; `?lw=-roofs`: as before)

A pitched roof was a slope up to 5.5 m deep round a level top at one height: from above every block was an orange
slab with bevelled edges. Now every free edge carries a slope at 26 degrees, the slopes meet in ridges, hips and
valleys, and an edge with a neighbour's wall against two thirds of it ends in a gable with its own wall under the
roof's edge. The surface is the distance to the nearest free edge times the pitch, laid as bands between mitred
insets of the outline (clipper), a band's edge kept only just before a wing closes into its ridge; no slope runs
further in than 7.5 m (a deeper block keeps a level top). Ridge and hip tiles lie as a paler course over each line
where two slopes part by 50 degrees and more. In the shader no two roofs are of one clay (all warm: orange, burnt
umber, a darker fifth), and two roofs in five carry roof lights in their slopes.

- `tools/world/roof-report.ts`: the houses' build 2.2 s with the level tops and about 7 s with these in node
  (the page's worker: 2.7 s and 6.8 s); 1,097,675 triangles and 1,675,257; 7,483 pitched roofs and 8,329.
- The trees are planted by a build worker of their own (four workers, was three), which takes 1.7 s off the houses'
  worker; the page was ready in 18.9 to 21.7 s over these sittings against 19.3 s before, other work on the PC
  moving it more than the roofs do. Still owed: the roofs' time. Their steps are the same for every load, so they
  belong in the map build (a list of kept insets a house), which this slice does not touch.

### The parks' far trees (`src/render/props.ts`, `planeTrees.ts`; `?lw=-trees`: as before)

Past 130 m a park's planes and limes were the older leaf cards, a dark tuft a third of the crown's width: from a
roof Parco Sempione read as scrub. They are the grown trees' own impostors now (the eight sides and the top already
baked for the avenue rows), with a shadow: the same card turned toward the sun in the depth pass (that pass is
not told where its camera stands, so the card is given the sun's way itself).

### The map's end (`src/render/edgeFog.ts`, `sky.ts`; rewritten, no switch)

The bank had an outline, a top and a plan in a texture, began 277 to 899 m inside the map and lit itself where it
was first met: it lay over Stazione Centrale, the Bosco Verticale, the Darsena and the west of Parco Sempione, read
as solid gold past the edge and showed a dark hump before a car driven out. It is one field of the city's own warm
haze now. Its share rises from nothing to whole over 660 m along a line that is no square's: a rounded square
through the map's sides, brought into the map in bays up to 520 m deep and two to four kilometres across. Round
every named place within 850 m of the map's side (ten of the eighteen) it stands off, clear to 380 m; past the
map's own side it is whole within 170 m, so the plain ground out there is never seen half veiled (a first take
left it so, and from the highest views a dark rim traced the map). It falls off with height as air does (140 m, a
trace to a kilometre), and is followed along each ray in eight stretches that lengthen from the eye, the height's
part of each exact. Nothing in it is lit apart from the rest. Its colour is the look's gold, orange toward the
sun, a deeper gold seen from above, and along the horizon half the sky's own colour at that bearing, warmed, so it
meets the sky without a line. No texture; a ray with both ends in the middle of the city costs two reads of the plan.

- Not seen at night (the review helper's shots came out by day), nor with the landmarks' labels on, nor in motion.
- The plain app's pass (`edgeFade.ts`) carries the same field; it was built, not looked at.

### Smaller

- A break in the tarmac is grey stone a third as bright as its photograph (they read as splashes of paint).
- `Look.atm`: a look's own sky and air over the defaults of `world/atmosphere.ts`.

### Frames and frame rate

Sheets in `review/look/` (untracked): `sheet-three-cameras.jpg` (base, the cool take, now), `sheet-owner-five.jpg`
(base and now), `sheet-fog.jpg`. On the two street cameras the frame is the base's but for the sky's end and the
tarmac's breaks: the roofs and the far trees are the overview's. The street's own ground and fronts are still owed. The page's own frames over 6 s at 1891 x 884, vsync, full quality held, one
browser: Via Manzoni driving 98 a second before and 114 now, Cadorna at street level 105 and 117, Cadorna from above
84 and 93 (the graphics card's share 9.0, 8.8 and 11.1 ms before; 8.0, 8.3 and 10.4 ms now). Other builders' jobs ran
on the PC through all of it: a reading, not a measurement.

### Left, for the roll-out

- The owner's o3 camera stands inside a row tree's crown (the tree is new with the pavement rules).
- The basin drawn as flat teal water on Piazzale Cadorna; the Castello's flat brick roof; Cadorna's tower front.
- Dormers, roof terraces and aerials; chimneys by kind.

## Eighteenth sitting (2026-12-18): the map's end: nothing ends

Branch `atmosphere`, from `look` at 1d85343 with Corso's look as the plain address (0f4b601) and main's lock at
1b6c2e0. Render-side only. The owner, on the seventeenth sitting's haze: "The fog is fully broken". From high and
steep it was a flat, closed tan sheet with the city cut out of it as an island, and at night the sheet glowed
brighter than the city.

### Why it was broken

- The haze was 140 m deep at 1/45 a metre: looked down through, 97 % closed, whatever its outline.
- Past the map's own side it was forced whole, so its far line was the data's rectangle.
- Under it the ground was blanked to plain brown for 1,200 m. There was nothing to see through to.
- Distance cannot hide an edge from above: every ground point is about as far from a high camera as any other.

### What stands there now

- **The ground goes on** (`src/render/world/farCity.ts`, `farCityBuild.ts`). Greater Milan for 12 km each way from
  the centre, painted from OpenStreetMap by `tools/world/bake-outskirts.py` (fetched by `fetch-outskirts.mjs`; raw
  answers in the assets store, credits in `licenses/OpenStreetMap-outskirts.txt`):
  - `milano-near.webp`, 4096 px over 5,120 m each way (2.5 m a pixel): 53,834 roofs each in its own clay or grey,
    27,144 streets by class, 50,170 plane crowns along the avenues, parks, water, railways;
  - `milano-near-height.png`: what stands how high, so the material lays each roof's shadow along the look's sun
    (two reads);
  - `milano-far.webp`, 2048 px over 12,288 m each way: land use, main roads, railways, water, a fleck of roof for
    each of 147,453 buildings, fields in strips where the land is farmed or empty;
  - `milano-rim.bin`: 8,988 real houses within 650 to 1,100 m of the map's side as solids (outline, height, the
    roof colour of the paint under them), thinned out over their last 350 m so no line shows where they end.
  The map's own projection, so the map's streets run on into it without a break (seen with the air taken off,
  straight down over the north side and the north-east corner; measured over all four sides the paint is within 0.04
  of the city's brightness and 0.09 of its saturation). Past 12 km the older plain of fields by rule takes over. The blocks
  laid out by rule round the map are gone (`FAR.ring` 0). No aerial imagery anywhere.
- **The air** (`src/render/edgeFog.ts`, `sky.ts`): a ground mist 12 m deep at 1/85 a metre and a haze of distance
  900 m deep that thickens away from the centre. Along the ground the mist closes a view in some 300 m; looked
  down through it is an eighth, and its light is held to a fifth when seen from straight above, so it tints the
  ground and does not whiten it. Its line comes into the map in bays, stands off the named places, and breaks
  into banks a kilometre out. The first version (`?v=classic`) keeps its old bank whole in `edgeFade.ts`: nothing
  is drawn past its map.
- **A car driven out** goes on over bare ground: within 420 m of a camera under 130 m the paint gives way to earth
  (its streets a shade darker on it) and the houses round the map are not drawn. They stand in the mist ahead and
  to the sides as silhouettes.
- **Night**: the painted streets carry lamps as points (one place in each 20 m square, lit where it falls on a
  roadway), the houses round the map their lit rooms; the mist is a dark amber, an eighth of it from above.
- **The camera** from above 900 m may lean out to 1.12 rad (was 0.95), so the horizon's haze comes into the frame.

### Cost

Frame intervals at 1891 x 884, vsync, full quality held, one browser, other builders' jobs on the PC (a reading):

| View | Before: per second, graphics card ms | Now |
|---|---|---|
| City 2,700 m oblique | 35, 38.1 | 58, 17.1 |
| City 4,000 m steep | 25, 41.7 | 71, 13.2 |
| 5,200 m steep | 26, 24.7 | 85, 11.8 |
| 5,200 m, his frame | 67, 13.4 | 76, 12.1 |
| North side from 2,700 m | 69, 15.4 | 71, 13.5 |
| Straight down over the north side | 57, 27.7 | 83, 10.1 |
| Past the north side at car height | 142, 3.5 | 160, 3.9 |
| his o2, o4 | 89, 10.2; 88, 10.4 | 90, 10.3; 90, 10.7 |

The before column was taken under other builders' load and is not a fair pair. Memory: three textures, about 110 MB on the card uncompressed (the near sheet
85 MB with its levels); downloads 3.6 MB together. Still owed: the sheets as compressed textures (KTX2, as the
ground's are), and a half-size near sheet for weaker cards.

### Left

- From a low City camera just past the map (under about 300 m, steep) the paint is 2.5 m a pixel and soft.
- The houses round the map are flat-topped; the map's own have pitched roofs. From above the difference is small,
  from a roof at the map's side it shows.
- The lite tier draws no far city, so it keeps the bank that stood there before (140 m deep, closed from above,
  `setEdgeFogClosed`): the old sheet. The painted ground alone would be cheap enough for it; owed.
- Not seen: `fog`, `blue`, `afternoon`.

### The rule since (18 December, the owner: "We still expose boundary, we dont need to do it, darsena example")

No view the app allows shows where the modelled city ends, except far off and under haze.

- **The camera** (`src/render/cameraRig.ts`, `limits`): the greatest distance is 3,000 m (was 4,200). Up to 1,100 m
  a view may look almost straight down (0.18 rad); from there to 3,000 m it must lean, to 0.62. Its target stays
  inside the map: 200 m in up to 1,100 m, 950 m in at 3,000 m, and further in the steeper it looks (0.55 of its
  distance less 150 m when looking straight down). The target is eased to its limit each frame, so a view dragged or
  zoomed past it glides back; nothing stops dead. `EDGE_ROAM` is 0. Chase cameras under 60 m are not held.
- **The houses round the map** now reach 1,400 to 1,900 m from its side (18,607 of 70 m2 and more), each clay roof
  sloping up from its sides at 26 degrees to a level top, so the modelled city passes into them roof for roof.
- **The haze of distance** is three times thicker from 0.9 to 2.1 km past the map: the ground that is paint alone
  lies under it.
- **The lite tier** (phones, weak cards) has the painted ground too (`src/render/world/farGroundLite.ts`): one ring,
  two reads a pixel, half-size sheets (about 27 MB on the card), under the scene's own fog. It draws without the
  air pass, so it has neither the mist nor the houses round the map.
- Proof: `tools/perf/make-edge-jobs.mjs` asks the City camera for the worst it could do over every side and corner
  and the Darsena, lets the rig settle, and returns the map's sides as they fall on the screen;
  `review/air/mark-edge.py` draws them on each frame.

### Handover (2026-12-18, second)

Seen on the laptops and the desktop (frames in `review/air/`, untracked; `sheet-7` to `sheet-13`):

- **Every side, every corner and the Darsena**, the City camera asked for its worst and left to the rig: by day
  the map's own line crosses the frame, and what stands across it is solid sloped-roof houses for 1.4 to 1.9 km;
  where those end lies in haze or off the frame. At 1,100 m straight down by the Darsena a large flat yard past
  the line still reads as paint in the frame's corner.
- **Night**: from 3,000 m the lamps run on past the line as thick and as warm as the map's. From 1,100 m they were
  still points beside the map's pools; their pools were widened to 11 m after the last sitting (3f5b962), not seen.
- **The drive out of the north side by hand**, Drive's camera and Follow's distance, day and night: 300 m past the
  side at 135 km/h, even ground into even haze, the houses a band of silhouettes (lit windows at night) that keeps
  its distance; no squares seen to drop, no hump, no wall. The page's own frames over the 13 s: median 11.6 to
  12.1 ms, 99th centile 18 to 24 ms, one 303 ms frame at night and one 103 ms by day.
- **His frame of the beige wall** (Piazzale Cadorna from low, three bearings): the city carries on to a hazy
  horizon. His exact standpoint was not found.
- **The lite tier**: the painted ground is there and the streets meet, but it does not pass: the lite city is lit
  and coloured differently from the full one (bright, blue-shadowed, block trees), the paint beside it read dark
  and green, with no houses and no haze on it, so the map's end is plain to see. The paint was raised 1.8 times
  after that sitting (not seen). For phones to have the desktop look the lite tier itself has to change; the
  ground past the map cannot do it alone.
- **`?v=classic`**: loads without an error and keeps its own bank (two frames, `sheet-14-classic.jpg`: the map
  fades into it at the sides, as before). The camera's new limits hold there too, the rig being one.

### Handover (2026-12-18, first; kept for the record, superseded above)

Seen on the code as it stands or within two small edits of it (frames in `review/air/`, untracked): every City
height steep and oblique, the four sides, straight down over each side, a 6 s pan over the north side by day and
by night, a zoom from 300 m to 4,200 m, a free camera at car height 150 m and 400 m past the north side, his o1
to o5 (unchanged). Not yet seen, in the order they matter:

1. **The drive out by hand.** The jobs (`AIR_DRIVE=1` in `tools/perf/make-air-jobs.mjs`) put the car on Viale
   Francesco Restelli where it leaves the north side and send a W key, but the page did not take the key: the car
   stood for 13 s (the frames from Drive's camera at the side itself are right: bare ground ahead, houses in the
   mist, no wall). Still to see with the car moving: whether the houses round the map leave in 14 m squares as it
   nears, whether the 420 m ring of bare ground is seen to travel with it, whether the darker bands read as humps.
2. **Night on the last code** (mist a fifth as bright from above, lamps one to a 20 m square), **the lite tier**
   (`?lite=1`: the old bank by depth) and **the first version** (`?v=classic`: its bank kept in `edgeFade.ts`).
   Their sittings were queued (`review/air/jobs-now-night.json`, `jobs-lite.json`, `jobs-classic.json`).
3. **A fair pair of timings**: `review/air/jobs-frames.json` run back to back here and in a checkout of 7f24d63
   (`D:/v.o-wt/portfolio-projects/corso-air-before`, a detached worktree with three junctions: take the junctions
   off with `cmd /c rmdir` before removing it, never by force).

Seen since: the rig's own limits (4,200 m at 0.12 and at 1.12 rad on four bearings, steep from the roam's limit
past each side: the near sheet's own side does not show), and his two frames of 18 December
(`F:/corso-captures/owner-1218/`: the Darsena from above, and low cameras by the west and south sides). From the
high steep views a pale wedge lay over the roofs, in the base as well: the sun's screen rays taking everything far
for open sky. They are the street's now, gone above 900 m (`sky.ts`). From 160 m straight down just past the side
the ground is soft paint with boxes on it: the weakest view left.

Next, by what it changes on screen:

- The houses round the map with the map's own pitched roofs (`src/city/roofs.ts` takes an outline).
- The lamps past the map at the map's own density and size, counted against the map's.
- The sheets as KTX2; a 2048 near sheet for weaker cards; the painted ground alone on the lite tier.
- Google's data is allowed since 18 December (the owner's word; the key is read by Vite as
  `VITE_GOOGLE_MAPS_KEY`). Not used here. Where it would help most is the ring just past the map seen from a low
  camera, where paint at 2.5 m a pixel is soft; from high up the painted ground already carries the frame, costs
  one draw and no request. If it is drawn, it goes under the same mist and haze (they read depth alone), with
  Google's attribution on screen, and the painted ground stays as what is drawn without a key.

## Eighteenth sitting (2026-12-18): the street's own ground and fronts

Branch `look`, on main 1b6c2e0 (the look is the app now; `?v=classic` is the first version). Render-side and the
build worker only: no map build, nothing in `src/sim`. Judged on the fixed street cameras of
`review/look/spec-s.mjs` (Via Manzoni from the chase camera, low and from the side; Piazzale Cadorna; the owner's o3
and o5), under `sera`. The warmth is as it was.

### The pavements' tops (`src/city/pavement.ts`, `src/render/cityNext.ts`)

A top was one sheet of poured asphalt with world coordinates: nothing on it knew which way its street ran. Each
top now carries a street frame: metres along its kerb and metres behind it.

- **Runs.** The roadway's outline (the rings the kerb stones are laid along, `outlineRings`) is read as runs: a
  stretch that keeps within 10 cm of one straight line. A run's frame is that line's, carried past both its ends,
  so nothing laid in it is stretched or bent. 55,141 runs. Metres along are the kerb stones' own, less a whole
  number of metres.
- **Joints.** A top's triangles are first turned into ones that keep to their own neighbourhood (`squarer`:
  Lawson's flips; earcut leaves fans of slivers as long as the street, and nothing can be cut cleanly out of
  those). A triangle on one line of kerb is then cut along the joints between that line's runs, each the line
  through the point where two runs meet that halves the angle between them; where two lines of kerb's grounds
  meet (a corner cut square, the middle of an island) it is cut where the nearer kerb changes. Round a bend the
  paving turns wedge by wedge, as stone is laid round one.
- **Two takes that were dropped.** Metres along and behind carried at each point and blended across the triangles
  sheared every course on the long slivers (a kerb that bows by a hand turned the courses aslant); halving
  triangles until the blend held came to 2.2 to 3.7 million triangles and 20 to 80 s.
- **Cost** (`tools/world/pave-report.ts`, node): the build 10.0 s against 10.9 to 12.1 s before, within the PC's
  noise; the tops and faces 690,619 triangles against 512,225; 1,302,963 vertices against 856,215. The kerbs are
  bit for bit what they were (the report prints a hash of each mesh).
- **Stone** (kind 6): within 900 m of the Duomo, the map build's own old city, chosen run by run. Courses 70 cm
  wide square to the kerb, each of slabs 1 to 1.7 m long, grey granite warmed by dust with one slab in three the
  pink of Baveno, the joints a finger wide, each slab a little out of level.
- **Asphalt** (kind 0), everywhere else: as before, and where it was cut and relaid a trench along the kerb
  (4 to 10 m long, three in five of every 17 m) or across it (one in three of every 11 m), newer or older than its
  ground, with a sealed edge. Away from any kerb (over 8 m) the older patches.
- **Lids**: the roadway's photographed iron lids, square to the kerb, about one every 23 m.

Not done: the stone strip at the wall's foot. A pavement is the roadway's outline moved out by 2.6 m, and its back
edge is not where the houses stand; the strip belongs to the houses' own geometry (a band along each front that
stands on a pavement).

`tools/world/check-pavement.ts` passes on the meshes (no triangle without area, no top facing down; stone tops are
now among the tops it reads). Its five ground hashes read as changed before this work too: they are of an older map.

Frames: `review/look/sheet-step1-pavements.jpg` (the six street cameras, before and now) and
`still-step1-pavement-low.jpg`. The page's own frames over 6 s at 1891 x 884, vsync, full quality, one browser,
other builders' jobs running: Via Manzoni driving 102 a second (the card's share 9.6 ms), Cadorna at street level
115 (8.5 ms), Cadorna from above 82 (10.2 ms); the sitting before, with the pavement's material not drawn, read
119, 120 and 101 (8.0, 8.1, 9.8 ms), and the first slice 114, 117 and 93. A reading, not a measurement. The asphalt's
trenches were not looked at from close by: the Cadorna cameras stand over the square's own paving.

### The tarmac's tone (`src/render/streetMaterial.ts`)

The binder's albedo from 0.076 to 0.1: on Piazzale Cadorna the roadway read near black. In the frame the same
piece of roadway goes from 65, 50, 37 to 75, 59, 45 (of 255); its red over blue from 1.75 to 1.66, the whole frame's
unchanged at 1.73. The lids and breaks still read. `review/look/sheet-step3-tarmac.jpg`. No shader reported an error
(the sittings now ask the renderer for every program that did not link).

### Shop windows (`src/render/look/wallsGlsl.ts`)

The rooms behind the glass were already followed to their walls, shelves and counter; by day they stood at a
quarter of the street's light behind a strong, rippled mirror, and read as flat dark panes with streaks across them.
A shop now keeps its lamps on through the day (the room at half the street's light, warm, with half of the lamps'
pools and scallops), its back wall holds (the fall with depth 0.1 a metre, was 0.16), the pane mirrors about half
of what it did (0.07, was 0.13) and plate glass barely leans or ripples (a quarter and a fifth of a house window's).
House windows are as they were. `review/look/sheet-step2-shop-glass.jpg`.

### Not proven in this sitting

- **The asphalt's trenches and the lids on it, from close by.** The two cameras sent to asphalt pavements outside
  the old city came back from one and the same street with a plain top (`sheet-step2-extra-cameras.jpg`, rows 3
  and 4): either the `at` with `follow` did not move the car, or the trenches do not read. To be looked at first.
- **The paving round a bend, a corner and an island.** The three cameras sent to bends in the old city landed in
  courtyards. Metres along now run on through a line of kerb's joints (they started again at each run, about every
  10 m, and every course and lid changed there); the wedges with depth round a tight corner are not yet seen.
- **Frame rate after the shop glass**: the three frame jobs timed out (the window gave no frames), so there is no
  reading for this step.
- A lid or a trench can still be cut by a joint on a bend (nothing keeps them clear of a run's end).

### Handover (2026-12-18, end of the eighteenth sitting)

The order since changed (the owner's frames in `F:/corso-captures/owner-1218/`); nothing of it is started here:

1. **The roofs** (`src/city/roofs.ts`, from da9a386) are held back in the try build: roofs past their walls over
   courtyards, flat-coloured slabs, z-fighting at joins, ridges that do not meet. To fix: every roof inside its own
   footprint, courtyard blocks sloped round their inner ring, no coplanar overlap with a neighbour or a party wall,
   a flat or simple roof where the insets fail; proved by a count of roof triangles outside their footprint or over
   a neighbour (before, and none after) and from his two views.
2. **Kerb oddities** in his street frames: a kink in the kerb with an empty diamond tree pit (`6-kerb-pit.webp`),
   a post lying flat by the kerb (`5-tram-street.webp`).
3. **This step's open proofs** (above), then the **stone strip at the wall's foot**, then the **street kit**
   (scooters, bicycles and racks, café tables and chairs, planters, A-frame signs: modelled, with LODs, instanced,
   placed by rule from the shop bytes the fronts already carry so nothing stands at a shut roller). Not begun.
4. After those: roof dressing, street identity (lamps on wires, Metro signs, the Ventotto), landmarks.

Tools left for the next sitting (untracked, `review/look/`): `spec-pv.mjs` (the street cameras, extra ones with
`EXTRA=1`, a job that lists every shader that did not link, the frame jobs), `step.py` (a step's sheet beside the
last step's kept frames in `prev/`). GLSL ES 3 reserves `patch`, `sample`, `filter`, `input`, `output` and more:
the first pavement shader did not link for two sittings because of one, and the frames looked plausible (the
ground map's own paving showed through).

- The frame jobs that timed out ran after the extra cameras; `spec-pv.mjs` now runs them before. The extra cameras'
  coordinates were guessed and all five missed: pick them in node from `streetFrame`'s runs (a stone run on a line
  that turns, a run outside the 900 m, a small island) and pin the camera (`cam`), since both `at` with `follow`
  shots came back from the same street. One of those frames (row 3, left) shows olive ground with lane dashes from
  under a balcony: seen, not attributed.
- "Slabs in the centre" was read as the city's centre. If the middle of each pavement was meant, it is a change in
  the shader on the metres behind the kerb.
- Word that Google's imagery may now be used for reference and measurement came through the coordinator, not from
  the owner to this sitting: have him confirm it before anything is taken from it. Keys stay with him.

## Nineteenth sitting (2026-12-18): the roofs, built again from their eaves

Branch `look`, on 2a02c8f. Render-side and the build worker only: no map build, nothing in `src/sim`. The owner on the
build before, of both roofs it could show: "New z fighting on the roofs, roofs got mangled in new build, there is the
bordeur issues where it sticks out z fighting too", "all roofs got mangled", and of the level tops his build fell back
to, "roofs are still mangled". His frames: `F:/corso-captures/owner-1218/3-roofs.webp`, `9-roofs-overview.webp`.

### What was wrong (`tools/world/check-roofs.ts`, on the roofs as they were)

- **Slabs and broken hips.** The roof was laid as bands between mitred insets of the outline, each band filled by
  earcut from the two outlines' corners alone. A triangle with its three corners on one outline is a level slab; one
  that joins two edges' corners lies on neither edge's slope. 69,439 level triangles (674,210 m2) stood inside the
  ridged roofs below their tops, and 192,347 of 259,814 sloped triangles lay on no plane that rises from an edge of
  their house.
- **Past the walls.** The eave's half metre was carried round every ring, the courtyards' too, and the cornice with
  it on every wall, a party wall's as well: 221,958 roof triangles had a part outside their own outline (507,669 m2).
- **On the neighbour.** 272,061 pairs of roof triangles of two buildings overlapped in plan, 9,049 of them in one
  plane (within 5 cm: these fight for the same pixels). Eaves over the next roof, and outlines the map draws through
  each other with both roofs laid in full.
- The level tops (`?lw=-roofs`) read 171,004 outside, 110,632 pairs (1,933 in one plane) and 120,272 off their planes
  by the same count.

### The roofs now (`src/city/roofs.ts`, the roof's part of `buildingsNext.ts`)

- **One plane to an eave.** Every free edge has one plane, rising from the edge at 26.6 degrees (0.5), and holds it
  over the ground square in from the edge, on to the bisector where the outline turns inward (a valley; a turn past
  100 degrees is taken in steps). The roof is the lowest plane at each point; past 9.5 m from every eave it is level, a
  terrace in gravel in the middle of a deep block, not tiles. Each face is cut out of its plane's ground in floating
  point as convex pieces, the pieces joined again, corners within 3 mm made one: no face is fitted, and none can
  leave the plan it was cut from.
- **Gables.** An edge with a neighbour's wall against three fifths of it, no more than 2.5 m lower than the eave,
  carries no slope. The roof with gables is the roof of a wider outline (the eaves either side of a run of gable
  walls carried straight on past it) cut back to the house; the wall under the roof's edge is drawn wherever the
  roof ends above the eave.
- **The plan a roof may cover.** Its own outline, less any taller building the map draws through it (of two as tall
  the first keeps the ground), with the eave's overhang only along the outer ring and only where no building at all
  stands under it; where two eaves would hang over the same air the first keeps it. The cornice, the gutter and the
  downpipe's head follow the same edges: flush with the wall against a neighbour and round a courtyard.
- **Looked over.** A roof is kept only if its faces cover the plan once (to 0.3%) and no two meet at different
  heights. One with gables that fails (212 roofs) is built again with every edge an eave; one that fails so (4), or
  that has no free edge to rise from, keeps a flat roof (27 of the 9,994 that wanted a pitched one).
- **What is pitched.** A house of 2.8 m and more (was 6 m: the low buildings in the courtyards were flat slabs in tile
  colour); a modern front keeps a flat roof only on a compact house without a courtyard (under 1,200 m2); no house is
  flat by chance (one in twelve was); a flat roof is gravel or metal, never tiles laid level. The 320 the map gives as
  flat stay flat. 9,967 pitched roofs (7,652 with gables), 2,327 flat.
- **Ridge and hip tiles** stop a hand short of the roof's edge and keep their own width clear of it.
- **Far slopes** (`look/wallsGlsl.ts`): runs of tiles of another firing up the slope and broader bands along it stay
  when the rows have gone to their mean; a roof past a hundred metres was one flat colour.

### The count, before and after (the same checker; a triangle is drawn in by 3 cm before it is measured)

| | ridged, as they were | level tops | now |
|---|---|---|---|
| roof triangles with a part over their own courtyard, or more than the eave's 0.5 m outside the outer wall | (221,958 outside at all) | (171,004 outside at all) | 0 |
| pairs of two buildings' roof triangles that overlap in plan | 272,061 | 110,632 | 0 |
| of those, in one plane | 9,049 | 1,933 | 0 |
| pairs of one roof's triangles covering a place twice | 1,092 | 1,541 | 0 |
| sloped triangles off every plane of their roof, or on a plane from no edge | 192,347 + 66,382 off the pitch | 120,272 + 24,565 | 0 |
| level triangles inside a ridged roof below its top | 69,439 | n/a | 0 |

Still outside their own outline, by design: the eave over open air along the streets (200,948 triangles reach into it,
380,325 m2 in all), and the Castello's corbel table round its own courts (81 triangles, 483 m2: a fortress's wall-walk
does stand out; counted apart). Of the 297,461 sloped triangles 250,327 lie on planes from an edge of their own house,
42,361 on an eave carried on past a gable, 4,773 on the turn of an inward corner.

### Cost

The houses' build in node: 3.3 s with the level tops, about 7 s with the roofs as they were, 15.6 to 19 s with these
worked out in place (1,394,353 triangles against 1,097,675 and 1,675,257). So they are worked out once:
`npm run roofs` (`tools/world/bake-roofs.ts`) writes `public/data/roofs.bin` beside the map (8.6 MB, 3.2 MB gzipped,
not tracked), keyed to the map's buildings, the roofs' measures and `ROOF_REV` (`src/city/roofBake.ts`: raise it when
the roofs' rules change). The worker takes its roofs from the file where the key is this map's (the houses' build
2.8 s) and works out any it does not find, all of them without the file.

**For the map build (not done here: listed).** `npm run roofs` after every `npm run map`, and before a production
build; better, the roofs' file written by the map build itself.

### Frames and frame rate

`review/look/sheet-roofs.jpg` (untracked): his two frames of the roofs held back, then seven cameras with the level
tops (his build now, `?lw=-roofs`) beside the roofs as they are, under `sera` on the plain address. The cameras are
pinned (`review/look/spec-rf.mjs`) over the blocks west of Via Statuto, a courtyard block there, straight above,
toward Brera, the centre and round the Duomo; they are near his two views, not the same ones (his frames carry no
coordinates). No shader failed to link in either sitting (`[]`). Offline, `review/look/roofs/plan.ts` and `plan.py`
draw any part of the city's roofs from straight above without a browser.

The page's own frames over 6 s at 1891 x 884, vsync, full quality, one browser, the roofs and the level tops loaded
in turn twice under one hold of the lock (other builders' work on the PC throughout: a reading):

| | the roofs now | level tops |
|---|---|---|
| Via Manzoni, driving | 99 and 96 a second (the card 8.4, 8.5 ms) | 97 and 101 (8.3, 8.6 ms) |
| Piazzale Cadorna, street | 103 and 104 (8.5, 8.7 ms) | 109 and 111 (8.4, 8.3 ms) |
| Cadorna from above | 91 and 92 (10.7, 10.5 ms) | 92 (10.4 ms; the second run's job gave none) |
| the page ready | 21.7 and 22.0 s | 19.7 and 19.4 s |

The page is ready some 2.3 s later with the roofs, their file in place (27.3 s against these in an earlier, busier
sitting without it). In node the houses build faster from the file than with the level tops, so the time is not the
worker's roofs: not attributed (the file's 8.6 MB read into plain arrays, 297,000 more triangles handed to the page).
To be looked at with the worker's own part times.

### Not done, and what is left

- **The roofs' exact places in his frames**, and the roofs at night and in motion: not looked at.
- **Flat roofs.** 2,327 remain: the map's 320, the towers and modern offices, parts of buildings, compact modern
  fronts. West of Via Statuto several large blocks with courtyards are among the map's 320 and read as pale slabs
  beside the tiles; whether they are flat is the map's to say (the measured roof forms, when they come).
- **Small wings and jogs** give small hips and gablets, true to the outline and busy from above in the old city; an
  outline drawn smoother for the roof alone would calm them.
- The Duomo's and the Castello's own roofs are as they were (only cut where the map draws their parts through each
  other).
- The order after this: the kerb's kink and the empty tree pit (`6-kerb-pit.webp`), the post lying by the kerb
  (`5-tram-street.webp`), then, by the owner's word since, textures and models before the pavements' close proofs:
  facade materials, bases, cornices, shopfronts, shops lit and windows alive toward dusk, the street kit. He allowed
  every texture download (credits in `licenses/` and `public/textures/CREDITS.md`, new files under `v2/`). The
  laptops take the frames now (`tools/rig/rig-bench.mjs` on main); the desktop's bench is for timings.

### Second pass, the same day: calmer outlines, deep blocks closed (what stands now; the counts above the line are the first pass's)

Looked at again on his own view (the cameras of the first sheet were near it, not on it) and on the old city from close:

- **The level terrace was the shape he rejected**, a slope round a level top, in gravel. A block deeper than 9.5 m from
  its eaves is now built again with a longer run (14, 20, 30 m) at a lower pitch (0.34, 0.24, 0.22; the ridge stands
  no higher than a house's 4.75 m) until its slopes meet: 523, 115 and 26 roofs. Only past 30 m from every eave is a
  terrace left, in gravel; a level ridge under 4 m2 stays in tiles (549 m2 of level top in 162 roofs, all told).
- **Jogs made the old city busy**: every bump and notch of an outline was a hip, a valley or a gablet. A roof is built
  to its outline with the jogs under 1.5 m taken out (drawn in by 0.75 m, out by 1.5 m, in again). A bump left off
  keeps a level ledge at the eave in the cornice's stone (1,926 m2 in all); a notch is roofed across, the roof's edge
  standing above it on its own wall. Nothing leaves the house's plan: the faces are still cut to it.
- **Order of trials**: gables on the calmer outline; every edge an eave on it; then the same two on the house's own
  outline; then flat. 341 roofs failed with gables and were hipped, 197 failed hipped on the calmer outline and were
  built on their own; none failed there (14 of the 9,994 that wanted a pitched roof are flat: they have no free
  edge). A face whose ring fills twice over (it touches itself) now fails the roof instead of being drawn.
- **Counts now** (`tools/world/check-roofs.ts`): 9,980 pitched roofs (7,517 with gables), 2,314 flat; beyond the
  eave's room or over a courtyard 0; pairs over a neighbour 0 (in one plane 0); a place covered twice 0; off its
  planes 0; level inside a roof below its top 0. Of 309,514 sloped triangles 260,678 lie on planes from an edge of
  their own house, 44,364 on an eave carried past a gable or along the calmer outline, 4,472 on the turn of an inward
  corner. The eave over open air: 206,503 triangles reach into it, 377,359 m2; the Castello's courts as before.
- **The file** (`npm run roofs`): 9,993 roofs, 9.7 MB; the bake now builds the houses from it and compares them with
  the worked-out ones corner for corner (the furthest 7.9 mm apart: the file's centimetre), so the count above holds
  for what the page draws. The houses' build in node: 19 to 27 s worked out on a busy PC, 2.6 s from the file;
  1,458,174 triangles. `ROOF_REV` is 2; nothing raises it by itself, so a file from older rules is used silently
  until it is raised or the file is written again.
- **Frames**: `review/look/sheet-roofs.jpg` again, from the laptops (`review/look/spec-rg.mjs`): his frame 9 beside
  the same streets now (Via Statuto runs from -425, -859 to -257, -602 in the map; the camera `-330, -700, 330, 0.5,
  -90` has north up and the street on his diagonal), his frame 3 beside a courtyard block there (his place is not
  known), then six cameras with the level tops beside the roofs now, the old city from close among them. No shader
  failed to link (`[]`). The frame rates and the page's time above are the first pass's: not taken again.
- **Shared with the facades' work** (branch `facades`, cut from 0faa4ff, before this pass): in `buildingsNext.ts` the
  roof's part of `buildBuildingsNext` (from "---- roof" to the flat roofs' dressing), `Sites.foot`, `around`, `topAt`,
  `eaveEdges`, `eaveLine`, `prepOf`, the cornice's `o` per edge in the walls and the gutter in `buildDetail`;
  `build.worker.ts` where the roofs' file is fetched.

### Handover (2026-12-18, end of the nineteenth sitting)

The roofs are done to the count and the sheet; the try build's hold-back is the coordinator's to lift (preview 0909b9d:
`roofs: on2('roofs')` in lookKit, the `lw=roofs` test in loadEarly; on this branch the roofs are already the
default), with `npm run roofs` run in that checkout, or its page works every roof out (about 6 s more to ready).

The order since, by the owner's word through the coordinator: no facade work here any more (materials, building
types, the Google look classes, lit windows and shopfronts are the `facades` branch's); the kerb's LINE is the
`streets` branch's. Left for this branch, nothing of it begun:

1. **How kerbs and pavements look**: granite kerbs with a true height, bevel, joints and wear, corners, dropped kerbs
   at crossings; the empty tree pit of `6-kerb-pit.webp` (pits are dressed per tree foot in
   `src/render/world/treePits.ts`: a pit without its tree means the tree was dropped after its foot was listed) and
   the post lying by the kerb in `5-tram-street.webp` (a tram street toward Corso Italia: not found yet).
2. **The street kit**, downloads allowed, credits kept: scooters and motorbikes in rows, bicycles and BikeMi racks,
   café tables, chairs and umbrellas, planters, bins, bollards, kiosks, ATM shelters and stop poles, signs, lamp
   types, A-frame signs, crates; with LODs, instanced, placed by rule from the map's shops, amenities and stops. No
   people. The coordinator wants to know where the café tables stand.
3. The pavements' close proofs (corners, islands, trenches, lids) last.

Frames go to the laptops (`node ../milano-drive/tools/rig/rig-bench.mjs any "" <jobs> <out>`; both sittings here
waited 30 minutes and more for a free one), timings stay on the desktop's bench.

## Twentieth sitting (2026-12-18): the fronts by what the building is

Branch `facades`, cut from `look` at 0faa4ff and merged with it again at 1005e87. The owner: "a lot of building ate non
residential but still render like residental apartments, do a proper job". Until now every building with bays was a
palazzo with shutters or a post-war front, by a random number; an office, a bank, a school and a garage were all
flats over shops. No map build; nothing in `src/sim`.

### What a building is (`tools/fetch-uses.mjs`, `tools/world/build-uses.ts`, `src/city/facadeTypes.ts`)

- **Sources.** The map's extract holds the buildings' own tags but none of the points mapped inside them (one
  `amenity` among 5,955 tagged nodes), and 4,138 buildings are `building=yes`. `tools/fetch-uses.mjs` fetches
  those points from OpenStreetMap into `data-raw/uses.json` (tracked): 9,011 uses (3,982 shops, 3,789 amenities, 686
  offices, 372 of tourism) and 162 grounds of schools, universities, hospitals, barracks and works.
- **The bake.** `npm run uses` writes `public/data/uses.json` beside the map: per building its type, the share of its
  ground floor that is shops (sixteenths) and a measured look (0 on main). A building is matched to its tags by
  place, not by number, so any map is served (cut, joined or added buildings: what has no tags and nothing mapped
  inside it is a house). The file carries a key of the map's outlines; beside another map it is ignored with a
  warning. **To run after every map build**, as `npm run roofs`.
- **With the measured looks** (`data-raw/google/buildings.json` present, `GOOGLE` unset) the bake writes
  `public/data/uses-google.json` instead (git-ignored, this PC only): the family decides glass blocks, ribbon or
  grid offices, brick, and the stone of a front. The page reads it with `?uses=uses-google`; for the try build copy it
  over `uses.json` on the local-only branch, built against that branch's map (`MAP_FILE=`).
- **Order of the rules.** What the builder already draws its own way keeps it (stations, roofs on posts, kiosks,
  towers, fortresses, monuments, anything under 4.5 m). Then the building's own tags; then the grounds it stands in;
  then what is mapped inside it (a hotel, a department store, a school, a bank that fills it); then offices (tagged,
  or a plain building in a business district, or measured as glass). The rest are houses.
- **The ground floor** is its own axis: the share of shop bays follows the street uses mapped at the house's doors
  (a point within 6 m of its wall), and where none are, how busy the street is within about 75 m (20%, 34% or 50%;
  first 6, 16 and 30%, which left ordinary streets bare beside the frames before: raised after the sittings, not yet
  seen in a frame). It was six bays in ten everywhere.

### The census (12,512 buildings; before: every one a house)

| type | OpenStreetMap alone (main) | with the measured looks (local) |
|---|---|---|
| house | 10,997 | 10,938 |
| office, stone grid | 347 | 342 |
| office, ribbon windows | 195 | 178 |
| glass block | 8 | 89 |
| civic, travertine | 133 | 133 |
| bank | 48 | 48 |
| institution | 91 | 91 |
| school | 130 | 130 |
| hospital | 59 | 59 |
| store | 72 | 72 |
| hotel | 148 | 148 |
| works and garages | 128 | 128 |
| church | 156 | 156 |

1,515 buildings (12%) are no longer drawn as flats; among the houses 675 are the special or low ones. Ground floors:
737 with no shops (banks, schools, churches and the like), the rest by their street or their own mapped shops.

### The types (`src/city/facadeRules.ts` `TYPE_RULES`, `src/render/look/typesGlsl.ts`)

One table of numbers per type, read by the geometry worker (`openingAt`, the relief) and written out into the wall
shader, so a bay holds the same thing in both. The type rides in the wall's attribute above the table's row and the
wall's salt (`fac2.x`: 4096 times the type, 65536 times the shops): no new attribute, no draw call, one program.
`style` is untouched: it still decides roof, cornice and passages.

- **Office, stone grid** (1930s to 60s): large square windows in a grid of panes, blinds part way down, cladding in
  travertine slabs or limestone, clinker tile where the wall is red; a base of polished dark slabs; a glazed hall or
  shops on the ground floor.
- **Office, ribbon windows** (1950s to 70s): bands of glass between spandrel panels a half bay wide, uprights only.
- **Glass block**: the towers' curtain wall at any height from 9 m (the builder's `tall`).
- **Civic** (1920s to 40s): travertine, tall narrow openings 0.45 m deep, a portal, barred windows below.
- **Bank**: rusticated through two storeys, round-headed windows on the first, ashlar above, grilles, no shops.
- **Institution**: a palazzo's stone trim, tall windows, no shutters.
- **School, hospital**: pale yellow render over a banded base, large windows in grids; a hospital's with blinds.
- **Store**: display glass through a ground floor of up to 7.5 m in every bay, stone above with windows in four bays
  of ten.
- **Hotel**: a palazzo with balconies on most bays, a glazed hall, and over its way in a canopy of dark metal with
  its name (relief).
- **Works and garages**: wide roller doors (the photographed shutters), a strip of high windows, old brick or ribbed
  concrete panels.
- **Church**: on the bare brick or stone, round-headed leaded windows about 5 m apart, and on the front (the short
  open end that faces a square most) a portal under a tympanum and a rose. 
- **Lit windows**: a share of rooms by type (a hotel's half, an office's quarter, a school's few), each room on its
  own hours: it changes every two to six minutes, never two together, over three seconds. Shops and halls are lit.
- A balcony's and a hood's shadow follow the type's own rules.

### Materials (`tools/look/facades.json`, `build-textures.mjs facade`)

Six CC0 sets (Poly Haven, ambientCG; 21 files, 43 MB, in `corso-assets/facades-src/`): travertine, limestone slabs,
ashlar, facade tiles, old brick, concrete panels. Packed as one array of 1024 px with its mips,
`public/textures/v2/facades/facade_c.ktx2` and `facade_n.ktx2` (6.0 and 4.4 MB), each layer bound to the wall's own
colour as the renders are, so warmth stays the palette's: `typeWall` gives travertine, honey stone, warm ceppo grey,
clinker; nothing cold. Credits: `licenses/facade-textures.txt`, `public/textures/CREDITS.md`.

### Shared lines changed (for the merge)

- `src/city/buildingsNext.ts`: `Prep` (four fields), `prep` (the use, `tall` for a glass block, the typed wall
  colour, the plan, `church`), a new method `churchFront`, `P.hi +` in the three places a wall with bays writes
  `g0`, one line where a plain wall writes `g2` for a church, and in `buildDetail` `classic`/`postwar` for
  `style < 2`/`style === 2` in the courses, modillions, hoods, brackets and balconies, plus the hotel's canopy. The
  roofs' part, the cornice offset and the gutter are not touched.
- `src/city/build.worker.ts` (3 lines), `src/render/world/farCity.ts`, `farCity.worker.ts`, `farCityBuild.ts` (the
  prisms take the same typed wall colour), `src/loadEarly.ts` (1), `src/flags.ts` (`USES_FILE`), `src/city/data.ts`
  (`buildings.use`), `src/render/look/lookKit.ts` (`types`, the facade slots), `lookTextures.ts` (the v2 array),
  `src/render/facadeMaterial.ts` (two uniforms), `tools/look/fetch-assets.mjs` and `build-textures.mjs` (a source
  folder and the `facade` array, only when named).
- `?lw=-types`: every front a house again, the ground floors' shops as before.

### Not done, and for others

- **Roofs and cornices by type** (the art lead's): a ribbon office, a store and a workshop keep the cornice and the
  tiled roof their `style` gives them. They want a parapet and a flat roof; `P.type` and `P.classic` say which.
  A glass block is already `tall`, so it takes the flat roof now: with a baked `roofs.bin` the bake must see the
  uses too (`tools/world/bake-roofs.ts` reads the map alone).
- **Post-war houses** are still one in six by chance; the measured family and glass share could pick them, which
  changes roofs too.
- **Dusk** has no state of its own: the app's night is on or off, so the proofs are day and night.
- Offices in old palazzi are houses by design; `building=yes` without anything mapped inside stays a house.

### Frames and cost

Eight places, each from its street and from above, by day and by night, with the types and with `?lw=-types` from the
same build (four sittings on the laptops, the plain address, `sera`): `review/facades/sheet-street-day.jpg`,
`sheet-above-day.jpg`, `sheet-street-night.jpg`, `sheet-above-night.jpg` (untracked; before on the left). Corso
Vittorio Emanuele (a store), Piazza Cordusio (a bank), Piazza San Babila (a stone office), Corso Buenos Aires and
Piazza della Repubblica (hotels), Brera (a school), Via Melchiorre Gioia (a ribbon office), the Policlinico (a
hospital). The cameras are picked in node from the map and the uses (`review/facades/cams.ts`): a typed building's
longest open front, seen along its street. Shaders that did not link, at the start and the end of every sitting: `[]`
(four laptop sittings, four desktop runs). Offline, the wall's fragment compiles under glslang
(`_milano-look-tools/glsl/check-facades.mts`). Not in the frames, made after the last build was taken: a hall's lamps
a third lower (they burnt out white at night) and the ashlar's own contrast lower (a bank's upper wall read blotched).

The desktop, 1891 x 884, vsync, full quality (4), pixel ratio 1, the page's own frames over 6 s, two runs each way
under one hold of the lock (frames a second; the card's ms). Taken before the brick test was tightened, when most
ochre houses read the brick layer as well: an upper bound.

| | with the types | `?lw=-types` |
|---|---|---|
| Via Manzoni, driving | 105 and 105 (8.6, 8.6 ms; p95 18.1) | 110 and 111 (8.5, 8.7 ms; p95 12.2) |
| Piazzale Cadorna, street | 111 and 111 (8.7, 8.7) | 112 and 112 (8.7, 8.8) |
| Cadorna from above | 84 and 84 (11.3, 11.0) | 84 and 83 (11.4, 12.1) |
| Piazza Cordusio, street | 136 and 138 (6.7, 6.7) | 141 and 141 (6.7, 6.5) |
| Piazza San Babila, street | 111 and 106 (8.8, 8.8) | 110 and 111 (8.9, 8.8) |
| Via Melchiorre Gioia, street | 142 and 142 (6.8, 6.4) | 142 and 141 (6.4, 6.3) |
| Cordusio from above | 83 and 83 (11.9, 11.5) | 83 and 83 (11.7, 11.8) |
| the page ready | 40.3 and 42.4 s | 44.3 and 42.7 s |

The card's time is the same within the runs' spread; Via Manzoni driving lost 5 frames a second and its p95 rose
from 12 to 18 ms in both runs, not attributed. Download: 10.4 MB for the array, 0.2 MB for the uses.

### Handover

- **Not seen in any frame yet** (compiled and built only): the churches' windows, portal and rose and the choice of
  their front; civic, institution, works and garages, the glass blocks; the raised shop shares on ordinary streets;
  the hall lamps and the ashlar as last changed. One sitting with a pinned camera per type, with and without the
  types, day and night, before any of it is called done.
- **Lit panes read white, not warm**, at night (houses' too): bring the lamps under the clip until the tint holds.
- **Dusk**: not shown. The app's night is on or off and eases between; a job that presses the night button and
  takes frames during the ease would show it.
- **The try build**: its map is the measured one, so main's `uses.json` does not fit it (the key differs: every
  front a house, with a warning). On the local-only branch, after its map is in place:
  `USES_AS=uses.json npm run uses` (with `data-raw/google` present), and never carry that file to main.
- **Cost again at the tip** (Via Manzoni driving, with and without), on Haiku: the table above is from before the
  brick fix.
- The lite tier and `?lw=-walls` draw the older wall shader: relief and wall colours follow the type there, the
  openings do not. Not looked at.
- `tools/look/write-credits.mjs` rewrites `CREDITS.md` whole and would drop the typed fronts' section.
- Next after those: the bank's upper wall and the ribbon office's yellow by eye on a fresh sheet; a second look at the night's
  white in lit panes (houses too); Via Manzoni's p95 with the brick test as it is now.
- Tools (untracked, `review/facades/`): `cams.ts` (the cameras), `jobs.mjs <tag> <look>` (the jobs, with the
  shaders' list first and last), `smoke.ts [uses file]` (the houses built in node).

## Twentieth sitting (2026-12-18): tiles on the plain fronts, kerbs, and the pavements lived in

Branch `look`, on 1005e87 (clean: nothing of the nineteenth sitting was left staged). Render-side, the build worker
and tools; no map build (the lock was another builder's throughout), nothing in `src/sim`. The owner: "Download
whatever you need to make strrests not empty too, fix the looks as well, side curbs ecc ... do a proper job".

### 1. Roofs: the coordinator's rule, and the file written by the map build

- **Pitched now:** every plain modern front (the 16 in a hundred taken for style 2), whatever its size. Flat stay the
  towers and glass offices (`P.tall`), a building's parts, what the map gives as flat (flag 64), and a plain front
  that carries a part of its own on its top (one: a lantern on a pavilion by Sant'Ambrogio, whose new roof stood
  through it). 11,616 pitched roofs (8,759 with gables), 678 flat (were 9,980 and 2,314).
- **A flat roof is a warm terrace:** tawny gravel (`FLAT_ROOFS`), or on half of those that are no tower square cotto
  paving, 30 cm tiles each of its own firing with dark joints (`COTTO_ROOFS`; the roofs' shader knows it by its red,
  `wallsGlsl.ts` kind 22). Sheet metal only on three towers in ten. The Duomo's marble is as it was.
- **The count** (`tools/world/check-roofs.ts`): beyond the eave's room 0, over a neighbour 0 (in one plane 0), a place
  covered twice 0, off its planes 0, level inside a roof 0.
- **The file:** `ROOF_REV` 3. `tools/build-map.mjs` ends by running `tools/world/bake-roofs.ts` on the map it wrote
  (its last seven lines; `ROOFS=0` skips it; a failure leaves the map and sets the exit code). The bake writes
  `roofs.bin` beside `milano.json` and `<name>.roofs.bin` beside a map of any other name, so two maps in one folder
  keep their own: a map copied in as `milano.json` needs its roofs copied as `roofs.bin`. Run by hand on the map as
  it is (11,633 roofs, 11.0 MB, the furthest corner 7.9 mm from the worked-out one); **not run through a whole map
  build**.

### 2. Kerbs (`src/city/pavement.ts`, the granite in `src/render/cityNext.ts`)

- **Stones:** 0.6 to 1.8 m long (a joint at a 0.6 m mark where the stones' numbers say so), each its own tone, a
  street's length from one quarry (grey, or Baveno's pink), darker and warmer than the cream band they read as from
  above. The arris worn pale and chipped beside one joint in three; tyres' rubber along the face; grit and leaves at
  its foot; damp green in some joints; dirt in the joint against the paving; rust and oil blots on the top.
- **Dropped at every zebra** by default now (`?world=nodrops` turns them off). **The coordinator's call:** the gate
  recorded for this was under 1 s of worker, and they cost 4 to 6 s and 0.9 million triangles; they are on because
  the order asked for them. the ramps are meshed at 1.6 m, not
  0.5. Under node the whole worker takes 24 to 26 s against 20 s without them; the pavement is 1.20 million triangles
  (0.69 without), the kerb 1.29 (0.89). **The page's cost is not measured.**
- **The post lying by the kerb** (`5-tram-street.webp`): **not found.** A fault of that kind was mended: at a sharp
  turn of the outline the mitre carried the stone's back up to 0.86 m into the pavement, a pale bar on the paving,
  and the back now keeps within 0.4 m of the line (4,725 corners in the city). But in his frame the bar lies on the
  roadway's side of the kerb, so it may be something else; his spot (a tram street toward Corso Italia) was not
  located, and no frame of it was taken before or after.
- **The empty tree pit** (`6-kerb-pit.webp`): not found. Every row tree listed has a pit and a drawn copy (one list
  feeds both), and a pit is turned to the street's middle line, so it sits askew where the kerb kinks. The kink is the
  streets' work. Why that pit showed no stem is open (a level of detail's fade, or the tree giving way to the camera).
- **Not done:** round corners (the line is the streets'); dropped kerbs at driveways (the carriage doors are drawn by
  the wall shader: no geometry knows where they are); tactile domes.

### 3. The street kit (`tools/blender/street_kit2.py`, `src/render/streetScene.ts`, `tools/fetch-street.mjs`)

- **Models:** fifteen parts modelled from code and baked to one atlas (`public/models/v2/street-kit2.*`, 0.85 MB):
  scooter, motorbike, bicycle, BikeMi post, bistro table and chair, parasol open and furled, vase of box, planter
  with a hedge, pavement board, crates, ATM stop pole, bench, the green drinking fountain. Nothing downloaded, and
  **no library was searched**: finer scooters, motorbikes and bicycles (modelled, no scans, a licence read on its
  own page) are still to be looked for. Paint and cloth are baked white and coloured copy by copy
  (the mask's blue; the instance colour's green carries the paint). They are simple models, right from the car and
  from above; none would stand a close-up. One level of detail each, drawn by distance through the culler.
- **Data:** `public/data/street.json` from OpenStreetMap (2,670 bars and restaurants, 3,811 shops, 352 bicycle
  stands, 116 motorcycle stands, 159 BikeMi stations, 1,631 benches, 124 fountains, 287 tram stops). The map build
  does not read it.
- **Rules:** at the head of `streetScene.ts`. Each bar or shop is looked at against its street: kerb, pavement depth,
  house front. Nothing on the roadway (`sceneStats.onRoad` 0 in the page), in a house, on a lawn where it needs
  paving, at a tree, at the first kit's posts and kiosks, at a shelter or within 3.5 m of a zebra's end. The four
  batches are in `__milano.audit()`. `?scene=0` leaves the pavements bare.
- **Where the tables stand:** at the bars and restaurants OSM maps, along their front, on pavements of 2 m and more;
  the shop the wall shader draws there may be another trade, since the fronts' signs are dealt by chance.
- **Not done:** levels of detail; traffic signs beyond the first kit's; newspaper kiosks and shelters beyond the first
  kit's; anything in the squares; the kit at night.

### What the page placed, and the frames

`__milano.sceneStats` on the plain address (a laptop, `review/look/k6.json`): 1,055 terraces (3,412 tables, 7,510 chairs,
1,230 parasols, 258 planters), 1,908 vases, 680 boards, 265 stacks of crates, 13,771 scooters, 4,176 motorbikes, 13,386
bicycles, 1,844 BikeMi posts, 1,470 benches, 109 fountains, 117 stop poles; 7,150 spots refused by the rules; the
placing took 1.2 s on the laptop (27 s before the front test stopped asking every wall of its row: the page was ready
at 55 s, and is at 28 s again). `__milano.audit()` finds nothing against the four new batches (53,000 copies); what it
does find is older: 13 edicole in a house, 2 row trees on the roadway, 2 wires through a wall. No shader failed to
link in any sitting (`[]`), no page error.

Sheets (untracked, `review/look/`): `sheet-roofs-kerbs-a.jpg` (Via Torino, Corso Magenta, Corso Buenos Aires from
above and from the side, before beside after), `sheet-street-kit.jpg` (the six places from the follow camera, the
driving camera and the side, before beside after), `kit2-a.png`, `kit2-b.png`, `kit2-c.png` (the parts alone). The
cameras are in `spec-k.mjs` (`TAG`, `CLOSE`, `STATS`, `KERB`, `AUDIT`); the "Navigli" place is the Darsena's north bank
(the Naviglio Grande itself is outside the map), with Corso di Porta Ticinese as a sixth.

**As the frames stand:** Corso Magenta (a terrace under parasols, vases at the doors, bicycles), Corso Buenos Aires
and the Darsena (rows of scooters and motorbikes) and Corso di Porta Ticinese (bicycles at the wall, boards) read
lived in. Via Torino's bend and Via Brera are as bare as before: Brera's pavements are under 1.5 m, and the bend opens
on a square the rules do not reach. The first pass had four of the six bare: the streets' rule left out the map's
class 6 (the old centre's limited streets) and every length under 26 m (a bend is all short lengths), and gave a slot
every 40 m; it now takes every class, lengths from 12 m and a slot every 22 m. The `close` cameras were guessed and
missed, as the last sitting's did. The models are simple: the motorbike and the bicycle read as models from a few
metres (`kit2-c.png`), and the owner has called flat low models slop, so they want judging before the try build.

### Handover (end of the twentieth sitting)

1. **Cost, not measured at all** (the order asked for the desktop's bench at 1891 x 884: not run): page ready and
   three cameras for the plain address, `?world=nodrops` and `?scene=0`, under one hold of the lock. The drops are
   0.9 million triangles; the kit is four draws and their shadows, and each batch runs all its parts' vertices for
   every copy (some 2,700 a copy of the motor batch, 1,700 of the bicycles'), 53,000 copies before the culler.
2. **Finer wheeled models:** a search for a modelled scooter, motorbike and bicycle that may be used (none was made),
   or a second modelling pass; levels of detail; the kit at night.
3. **The bare places:** the squares, and pavements under 1.5 m (a vase by a door, a bicycle on the wall's hook).
4. The tables follow OSM's bars while the fronts' signs are dealt by chance: a terrace may stand under "Cartoleria".
   That is the facades' data to share (a front's trade by its place), not this file's to guess.
5. A whole map build with the roofs' step at its end, under the lock. Every checkout needs `npm run roofs` once
   (`ROOF_REV` is 3), and the kit's files (`public/models/v2/street-kit2.*`) are in the shared store, not in git.
6. The empty pit (follow `usePlaneTrees`' `if (!g) continue`: a habit without a model leaves a pit and no tree), the
   post in his frame 5, the driveways' kerbs; one flat roof still reads pale in "magenta above" (top right: which
   tint it takes was not looked up) and no frame shows a cotto terrace; then the pavement proofs and the wall-foot
   strip, not begun.

## Twenty-first sitting (2026-12-18): the fronts finished: lamps, dusk, churches, roofs by what a house is

Branch `facades`, on e17ced3 merged with `look` at 28a9e29 (8a77b50). Render-side, the build workers and tools; no
map build, nothing in `src/sim`. What the twentieth sitting's handover left open, in its order.

### Lit windows (`src/render/look/wallsGlsl.ts`, `bareGlsl.ts`, `typesGlsl.ts`, `src/render/city.ts`)

They read white because a lit room sent up to 2.7 into a tone curve (the winter look's is AgX) that washes any
bright colour out toward white: at 1.0 a lamp of (1, 0.82, 0.6) leaves the curve as (201, 192, 182). Deepening the tint alone
does nothing up there. Now nothing in a room is over a half before the curve, and each room has its own lamp: tungsten
(1, 0.42, 0.10), an amber shade (1, 0.33, 0.05), a warmer white (1, 0.52, 0.20) or a deep amber, and its own level
(a third of them one small lamp). Offices, schools and wards are lit evenly by warm tubes, never cool. A shop is lit
by halogen's warm white, an amber or a paler one by its own byte, its ceiling lamps held under the clip (they were
five times the ceiling: the white sheet), a hall's glass lower still. Lit cloth, a station's lamps, the glass
towers' storeys and a church's glass follow. The lite tier's and the classic app's panes were 2.4 times a pale
orange: now 0.65 of a deep one.

Measured on the frames (pixels of the fronts brighter than 110, the road's lamp pools cut off; before and after):
Corso Buenos Aires (156, 143, 123) to (131, 94, 60), red over blue 1.27 to 2.20; Piazza Cordusio 1.24 to 2.26; Piazza
della Repubblica 1.26 to 1.94; Via Melchiorre Gioia 1.21 to 1.95; Corso Vittorio Emanuele 1.21 to 1.76.
`review/facades/sheet-night-streets.jpg` carries the numbers on each frame.

### Dusk (`LAMPS` in `src/render/facadeMaterial.ts`, `src/main.ts`)

The night is still on or off and eases over about two seconds. A second clock, `uLamps`, follows it slowly: nine
seconds up, two down, at once for a still (`advance`) and with reduced motion. Each room's lamp comes on at its own
moment of that clock, so after the sky has gone dark the windows come on one after another; shops, already lit by
day, follow the night itself. One uniform, no state, no cost. `review/facades/sheet-dusk.jpg`: two views, eight
moments of a 13 s clip each (the night button pressed 0.6 s in).

### Churches (`CHURCH_WALL` in `typesGlsl.ts`, `prep` and `churchFront` in `buildingsNext.ts`, `build-uses.ts`)

Seen for the first time, they were white boxes: 96 of the 98 drawn as churches stood in the landmark's pale stone,
Sant'Eustorgio, San Marco, San Simpliciano and the Carmine among them; their windows, portal and rose were small on
walls of 24 m; seven churches the map draws as plain historic buildings stood as flats with shutters over shops
(Santa Maria della Passione, San Fedele, San Pietro in Gessate, San Celso).

- **Brick.** `tools/world/build-uses.ts` knows Milan's churches of bare brick by name (`NAME_BRICK`, 20 names) or by
  the map's `building:material`: 24 buildings, the family in the look's low bits (so OpenStreetMap alone carries it).
  The others take one of eight warm stones and plasters (`CHURCH_STONE`), never white; the variant is the name's
  hash in the look's high bits, so a church, its tower and its parts are of one stuff. Where the map gives a church
  its own colour that is kept, unless it is brick; an orange the map gives for brick (Sant'Ambrogio's) is the
  brick palette's too, not a flat paint.
- **Sacred by use.** A building the uses call a church is drawn as one whatever its `kind`, unless it is a fortress
  or a tower: 109 are now drawn as churches (98), 25 of brick (2).
- **The front.** `churchFront` looks 40 m out instead of 18 (a square counts, a street behind does not), takes
  walls from 5.5 m (a nave's bay between buttresses), prefers the wider of two and the one that looks west.
  Checked against the churches whose fronts are known: Sant'Eustorgio now west (it was the apse's side), San Carlo
  south-east on its square, San Marco, San Simpliciano, the Carmine, San Babila, Santo Stefano west, San Fedele on
  its square. 86 churches have a front (79).
- **The wall.** A stone plinth; flat strips a bay apart standing 0.18 m out, each with its line of shade; at the
  eave on brick the Lombard band (small hanging arches with pale plaster in them under a saw-tooth course), on
  stone an architrave, a frieze and a cornice; both grow with the wall (1.3 m on a wall of 13 m, 2.3 m on one of
  24 m) and run round the outline's short jogs as well. Windows taller and wider in their surrounds; on the front a
  portal up to 4.6 m wide between two strips and a rose up to 6.4 m across. At night two churches in three are lit
  from inside, dimly, through their own glass. The fortress brick's battered foot and stone cordon, a pale stripe
  a third of the way up, are no longer drawn on a church.
- Still a box: the map gives most churches no height (24 m by default) and no nave, so there is no gable and no
  aisle. A gabled front is a roof matter.

### The other types never seen

- **Historic buildings** took no type at all: 37 banks, public buildings, museums, schools and hotels in listed
  palazzi stood as flats with green shutters. The types whose rule is `classic` now apply to them, in the map's own
  colour; a historic office stays a palazzo, as before.
- **Travertine and pale stone** read white in the sun (a civic front at 228, 214, 184): the palettes are a step
  deeper and warmer.
- **Works and garages:** the photographed concrete panels are a patchwork of stained and clean ones, a quilt on a
  whole wall: two thirds of the picture's play is taken out. The brick ones were right.
- **Glass blocks, civic, institution, bank, school, hospital, hotel, the offices:** seen at street level by day
  and night, nothing else changed. `review/facades/sheet-types-day.jpg`, `sheet-types-night.jpg`, `sheet-glass.jpg`
  (with the measured uses, this PC only).

### Roofs by type (`prep`, one line of the roofs' part, the cornice's face, the bed mould; `farCityBuild.ts`)

Flat, behind a parapet: the glass blocks (already `tall`) and an office, grid or ribbon, of seven storeys and more
(`storeysOf` in `facadeRules.ts`: the type's own ground floor and storey heights on the wall's height, the ground
floor counted; from about 24 m). Every other typed building is roofed in tiles, whatever the map's flat flag says
of it. A front of cladding, panels or ribbons (grid and ribbon offices, stores, works) ends in a plain eave: the
band under the tiles in the wall's own colour a shade darker, no bed mould; the gutter stays. The classic types keep
the stone cornice on modillions. Counted in node, pitched before and after: stone-grid offices 286 to 307, ribbon
offices 163 to 117, banks 35 to 39, institutions 61 to 65, stores 59 to 66, hotels 138 to 144, civic 126 to 129;
11,609 pitched in all both times. The far city's prisms take the same choice. `review/facades/sheet-roofs.jpg`.

Lines in the roofs' part of `src/city/buildingsNext.ts`, for the art lead: `wantPitch` (`!P.flatTop`, and the map's
flat flag only where the house has no type); the cornice's face (`P.plainEave ? eaveBand : STONE`) with `eaveBand`
beside the walls' destructuring; in `buildDetail` the bed mould under `!P.plainEave`. `flatTop` and `plainEave` are
set in `prep`, where `corniceH` is 0 for a flat top.

### The roofs' file (`tools/world/bake-roofs.ts`, `src/city/roofBake.ts`, `tools/build-map.mjs`)

`ROOF_REV` 4. The bake attaches the uses as the page does (`USES_FILE`, default `uses.json` beside the map, its key
checked; `none` for a page without types) and the roofs' key holds every building's type, so a file baked for other
uses, or for none, is refused by the page, which then works its roofs out itself. Tried: baked with `uses.json`,
taken with it (11,626 roofs, corner for corner the same houses), refused beside `uses-google.json` and with
`?lw=-types`. The map build works the uses out before the roofs (the block before the roofs' at the end of
`tools/build-map.mjs`; `USES=0` skips; with `data-raw/google` present
set `GOOGLE=0` for main's file or `USES_AS=uses.json` for the local build, as before). A `roofs.bin` baked from the
measured uses is this PC's only.

### The credits (`tools/look/write-credits.mjs`)

Rewrites its own sections and keeps every other `## ` section of `CREDITS.md` as it stands, after them. Run twice
on a copy with the download log: the file comes out byte for byte, both foreign sections kept.

### Cost

The desktop, 1891 x 884, vsync, full quality, pixel ratio 1, two sittings each way, interleaved, at the tip before
the last church changes. Via Manzoni driving, three takes a sitting: with the types 112, 110, 107 and 111, 111, 96
frames a second; without 103, 109, 105 and 110, 110, 105; the card 8.4 to 9.0 ms both ways. The p95 that rose
from 12.2 to 18.1 ms in the twentieth sitting is not the types': at 165 Hz a frame is 6.06 ms, the card needs 8.6,
so frames take two refreshes or three, and whether 5% of them take three (18.2 ms) falls either way from take to
take: 18.1 without the types in three takes of six, with them in one of six. Piazza Cordusio 141 and 142 with, 142
and 142 without; Piazza San Babila 110 and 110, 111 and 108. The page ready in 42.0 and 44.4 s, 42.7 and 43.7 s.

### The lite tier and `?lw=-walls`

- **The lite tier does not draw the typed fronts at all**: on a weak card the page builds the classic city
  (`buildBuildings` in `src/city/build.worker.ts`, the atlas fronts of `src/render/city.ts`), not the older wall
  shader, as the twentieth sitting's handover had it. There a building now takes its type's wall (and a church its
  brick or warm stone, where it stood grey-white), an office and a store the atlas's post-war front of glass bands
  instead of shutters, a glass block the curtain wall; the roof still follows the old `style`. Tried with every
  type as bands first: a school, a bank and a public building all read as one dark-striped office, so the other
  types keep the palazzo's front in their own colour. Its lit panes are warm. `review/facades/sheet-lite.jpg`
  (before on the left).
- **`?lw=-walls`** (the look work's wall shader off): the wall's colour and the relief follow the type, a church is
  its brick or stone without openings, the lit panes are warm; the bays are still a palazzo's with shutters. Left
  so: the switch is a review tool. `review/facades/sheet-old-walls.jpg`.

### Frames

All on the laptops, the plain address, `sera`, shaders that did not link `[]` at the start and end of each of the
fifteen sittings (four of them the before; the last two on the tip), and `[]` in the four desktop runs. The before frames are of 8a77b50 (this branch as it was, merged
with `look`), from a second worktree, at the same cameras. Street-level frames stand at 1.7 m and look up the front
(the rig's own camera looks down from its height: `review/facades/jobs3.mjs` sets the eye by hand after the rig has
placed and streamed the view). Sheets in `review/facades/` (untracked): `sheet-night-streets.jpg`, `sheet-dusk.jpg`,
`sheet-churches-day.jpg`, `sheet-churches-night.jpg`, `sheet-types-day.jpg`, `sheet-types-night.jpg`,
`sheet-glass.jpg`, `sheet-roofs.jpg`, `sheet-lite.jpg`, `sheet-old-walls.jpg`, `sheet-tip.jpg` (the tip: the churches
without the cordon, ordinary shop streets by day, a glass block and Cadorna's tower at night: their lit panes
(125, 95, 66) and (107, 80, 57)).

### Handover (2026-12-18, end of the twenty-first sitting)

- **After every map build**: `npm run uses`, then `npm run roofs` (the map build now runs both, in that order). For
  main with `data-raw/google` on the disk: `GOOGLE=0`. For the local build on the measured map:
  `USES_AS=uses.json`, and neither that `uses.json` nor the `roofs.bin` baked from it goes to main.
- **The try build** needs its `uses.json` built again on its own map (the churches' brick and stone variants are
  in the file's look byte now) and its roofs baked again (`ROOF_REV` 4, the key holds the types).
- **Not done:** a church has no gable, nave or aisles (a roof and a map matter); the older wall shader's bays do not
  follow the type; in the lite tier only the wall, the banded offices and the lit panes do (the classic app, `?v=classic`, builds the
  same city and takes the same three). The far city colours a
  plain post-war house's roof as flat, which the near city has tiled since the look's twentieth sitting (not this
  branch's line; typed buildings agree).
- **By eye, on a fresh sheet:** the travertine and the stone-grid offices are yellower than they were (the step
  away from white).
- Tools (untracked, `review/facades/`): `census.ts [uses] [out]` (street-level cameras per type and the named
  churches), `churches.ts` (every church, its name, how it is drawn, which way its front looks), `count.ts` and
  `roofcount.ts` (drawn as its type; pitched and flat by type), `roofcams.ts`, `jobs3.mjs <tag> <cams> <d|k|n>`
  (day, the dusk clips, night), `sheet.py`, `bake-check.ts` (the roofs' file refused beside other uses).
  `frontsCensus` in `buildingsNext.ts` is what they read.
## Fix round (2026-12-18): the house under Torre UniCredit, and roofs on posts at their own height

Branch `world-fixes`, from `main` at 52d112b (the map and its builder as at 4e9a3d3). The owner: "Why we have building
now at unicredit tower? wth (garibaldi station)", without a frame. Frames (1891 x 884, untracked) in `review/frames/`:
`uc-*` round the tower and the station on b80658d's app (`uc-b80code`, its own map, `?v=next`), on main's code with
b80658d's map (`uc-b80map`), on main as it opens (`uc-now-fog`, the plain address; `uc-classic-fog`, `?v=classic`) and
on main with the fog bank set aside to see (`uc-now`); `fx-*` before and after this change; `earth/loop-above` (Google
Earth 3D, for looking only).

### What he may have meant (two places; which one is his call)

- A trip to Torre UniCredit ("Where to") ends in the drop-off loop at the tower's foot, the car at (21, -1510). On the
  island in the loop stood a house of 31 m2, eight-sided, 5 m high (a guess) under a tiled roof (b80658d drew it with a
  flat red top): OSM's relation 9386691, `building=service`, `advertising=screen`, a screen mapped as a building. The
  city's survey (DBT 2020, its volumes, layer 020101, asked for the loop) has nothing on the island, though it has the
  kiosks and sheds; the tower, its podium and the porticoes round it are all it has there. Google Earth shows a curved
  glass screen standing on a planted plinth inside a ring of bollards: no house, but not an empty island either (the
  change leaves it empty, paved; the screen itself is not drawn). The house is in b80658d's map too, so it is not new;
  what is new is the look's tiled roof, which makes it read as a house where the trips stop.
- Porta Garibaldi's station building is cut along the survey's volumes (the sixteenth sitting): 10.2, 15.5 and 18.9 m
  over 5,645 m2 where OSM's one outline of 5,654 m2 stood at a guessed 10 m, its hall under the Bussa 1,141 m2 against
  1,131. The pieces tile the old outline and no two overlap (pair by pair, under 1 m2; the three overlaps within 420 m
  of the tower, a Garibaldi tower standing in the long block beside it and two office blocks' parts, are b80658d's too).
  Nothing new stands on a road, a square, the tracks, the podium or the passage under the tower. Cadorna, the Centrale
  and the Triennale show only their survey cuts and survey heights, Porta Genova two small houses lowered to the
  survey's. The hall's heights are the survey's own volumes; the next section gives it back its one long low block, as
  the owner had approved it.
- One roof on posts did rise there: the roof along the station's south-west front (OSM 251653594, 106 m2, no height)
  from 5 m to 15.5 m, level with the hall's tallest volume. The rule that gives a small house with a guessed height the
  survey's (the passages round, `data-raw/dbt/heights.json`) took for a roof on posts the volume of the building it
  stands against or over; the survey draws no roofs on posts. 26 roofs had moved: up to 31.7 m (Via Crocefisso), 24 (Via
  Quadronno), 22 (Via del Vecchio Politecnico), 15.5 (the station), 15.2 (Via della Commenda), 11.1 m (Via di Porta
  Tenaglia), and down to 2.5 to 4.9 m. With this change all 26 stand at b80658d's heights again.
- The whole district lies in the fog bank's thinning edge (`src/render/edgeFog.ts`, merged after b80658d): the bank's
  whole-ness 0.28 at the tower, 0.36 on Piazza Freud, 0.38 at the station (1 at the bank, extinction 1/20 m), so from
  the drive the tower, the station and Gae Aulenti stand in a thick golden haze (`uc-now-fog-*`). That is render side
  and not this branch's; it is for the owner's call.

### The changes (`tools/build-map.mjs`)

- "What OSM maps as a building and is none": a building tagged `advertising` (the one in the extract is the screen in
  the loop) is not drawn as a house. The last house in the list takes its place, so no other house's look, seeded by its
  place in the list, changes; only that last one, a piece of 14 m2 at the Triennale under a flat roof, takes the
  screen's number. `SCREENS=0`: as before.
- "Small buildings' heights, given": a roof on posts keeps its own height (5 m where OSM gives none); only the rule for
  the smallest, 3 m, still holds for them. `ROOF_HEIGHTS=0`: as before.
- With both off the build writes main's map, byte for byte.

### Checks

- Map checker against main: the same findings; one mapped tree fewer given to the page (5,024 to 5,023), at (331, 1762),
  3.3 m from the roof in Via Quadronno: with the roof 24 m up the tree stood under it, at 5 m it no longer fits. Nothing
  else moves. In Via Crocefisso the roof that stood 31.7 m up now shows as a slab 5 m up between two houses
  (`fx-roof-crocefisso`).
- The map differs from main's only in the houses: 26 roofs on posts' heights, the screen gone, the last house in its
  place (and so the white stone's list of houses, which names it). No station, opening or brick entry names either
  number. The pavement check gives main's own ground hashes (its `WANT` line in `tools/world/check-pavement.ts` was
  already behind main's map, and stays for the next change of the ground).
- On 52d112b with this change, `npx tsc --noEmit` and `npm run build` clean. With `SCREENS=0 ROOF_HEIGHTS=0` the build
  writes main's map, byte for byte.
- Frames: `fx-main-*`, `fx-fix-*` (the fog bank set aside), `fx-main-fog-*`, `fx-fix-fog-*` (as the plain address
  opens): the stop at the tower in Drive, from the follow camera, from the street and from above; the station's
  south-west roof from the street and above; the roofs in Via Crocefisso and Via Quadronno. `earth/loop-above` is the
  loop in Google Earth 3D.

## Porta Nuova's towers stand on their own ground (2026-12-18)

The owner, after the screen in the loop: "only remove buildings on bottom of Unicredit zone where we have skyscrapers
and glitched houses inside of them". Every house of the towers' district (Torri Garibaldi and Porta Garibaldi's station,
Torre UniCredit and Piazza Gae Aulenti, Torre Unipol, Torri Varesine with Torre Solaria and Torre Diamante, Bosco
Verticale, and along Via Melchiorre Gioia Palazzo Lombardia and Gioia 22) was laid against the towers, footprint by
footprint (holes counted), and against the city's survey (DBT 2020, its 2,345 volumes there, fetched to look). Of the 95
towers of 60 m and more in the map, two stood inside lower houses here. Elsewhere the overlaps are the Duomo's and the
Castello's spires and the bell towers in their own churches, as they should be, and two left for later, out of the
district: by the Centrale the old Hotel Michelangelo (OSM 287284686, a guess of 21.3 m, 1,656 m2) holds an 18-storey
tower (287283884) whole, and a guessed house at Torre Velasca (relation 18238294) runs 38 m2 into it.

### What was wrong

- OSM's way 195142669, `building=office` and nothing else, 10,217 m2 from Torre Garibaldi B to Torre UniCredit's podium:
  a guessed 19.4 m slab with Torre Garibaldi A standing inside it (938 of its 939 m2) and Torre Garibaldi B against it.
  Because it held the Garibaldi Complex (OSM 711958017, four storeys, mapped) whole, the rule that drops a house hidden
  in a taller one had dropped that. The survey has no slab of 19 m there: under most of it stands a wedge 10 m high
  along Via Sassetti (its volume 131314), beside the two towers and the Garibaldi Complex (32 m by the survey, 14.4 m by
  OSM's four storeys). The wedge goes with the slab; drawing it from the survey is the owner's call.
- Palazzo Lombardia's wings (relation 2570199, 30 m) held the 150 and 161.3 m parts of its tower whole.
- Its helipad, mapped from 32 to 33 m on the roof, had been grounded (nothing within 1.5 m under its base: the wings are
  mapped at 30 m) and stood as a block 33 m high from the ground through the wings.
- Piazza Alvar Aalto, the raised square the Varesine towers and Torre Solaria stand round, is mapped as a building
  (`highway=pedestrian`, `building=yes`, 1.89 m): a slab of 2.5 m the towers rose out of.
- Porta Garibaldi's station building, cut along the survey's volumes (10.2, 15.5 and 18.9 m), read as blocks stacked on
  the long low hall the owner had approved. Taking it back to that hall, on his word, undoes the station sites' cut
  there (the stepped hall Google Earth shows too, `earth/pnE-station-above`).

### The change (`tools/build-map.mjs`, `PORTA_NUOVA=0`: as before)

One section, "Porta Nuova: no house holds a tower" (`portaNuova`, before the coincident houses are weighed), called
three times: after that pass, on the station sites' cuts, and before the list is numbered. In the district (a box from
Torri Garibaldi to Via Melchiorre Gioia, from Torre Diamante to Palazzo Lombardia):

- a house of a guessed height holding half a tower or more, and a square mapped as a building, go; they share no space
  while the coincident houses are weighed (since the next change, only such a house), so what they hid stands as OSM
  maps it: the slab goes and the Garibaldi Complex (14.4 m) stands in its place in the list; Piazza Alvar Aalto goes;
- any other lower house running into a tower has the tower cut out of it: Palazzo Lombardia's wings lose the tower's
  1,124 m2 and fall into two pieces, the second put last in the list;
- a raised piece grounded over a roof at most 3 m under its base rests on that roof: the helipad, 30 to 31 m;
- Porta Garibaldi's building and its hall under the Bussa are not cut along the survey: OSM's one outline, 5,654 m2 at
  10 m, and the hall's 1,131 m2, as in b80658d.

A house's look is seeded by its place in the list, so places are kept: the Garibaldi Complex fills the slab's, the last
house the square's, the wings' second piece goes last. The Triennale's pieces, cut after Porta Garibaldi's, come eight
places earlier; nothing else in the city moves.

### Checks

- Map checker against a96cc79: the same findings; one park tree no longer stands in a house (single trees 11,514 to
  11,515, park trees dropped 625 to 624). Nothing else moves.
- The map differs from a96cc79's only in the houses above: places 31 and 1862 (the station's hall and its hall under the
  Bussa), 1733 (the helipad), 1737 (the slab's, now the Garibaldi Complex), 11700 (the wings), 11723 (the square's, now
  the Triennale's last piece) and from 12478 on (the Triennale's pieces, eight places earlier; the wings' second piece
  last). The 690 houses of the district are the same, house for house, as those of the build the frames below were taken
  on (which differed only in places outside it).
- The pavement check: the ground gains 100 vertices of pavement and 156 of kerb where the slab and the square stood;
  nothing in it broken (no faces down, out of range or without area).
- No code outside the builder changed: `npx tsc --noEmit` and `npm run build` as for a96cc79, clean. With
  `PORTA_NUOVA=0` the build writes a96cc79's map, byte for byte.
- Frames (untracked, `review/frames/`), on a laptop rig: `pnB-fog`/`pnA-fog` as the plain address opens, `pnB`/`pnA`
  with the fog bank set aside, main 52d112b before and this change after: Torri Garibaldi and the station from above,
  Piazza Freud and Gae Aulenti from the street, Via Melchiorre Gioia, Palazzo Lombardia, Torri Varesine from above and
  from the street, the district from afar; `tri-*` the Triennale (on that build its pieces sat one place further than in
  the map committed). Google Earth 3D (looked at only): `earth/pnE-*`, `earth/station-above`.

### Then: the towers' own low parts

The towers' low parts, mapped inside their outlines, drew at their feet as houses of plaster and tiles: Torre UniCredit
A, B and C's of 10 m (OSM's own note on them: "altezza approssimata rispetto al livello di Piazza Aulenti"), A's beside
the drop-off loop as a brick shop front, and the two-storey ones of Torre Solaria, Solea and Aria as villas between the
towers. In the same section, a part under 20 m of a tower (an outline whose tallest part is 45 m or more) goes too.
They, and the square, are weighed with the coincident houses as before (one of Torre Solea's was already dropped there,
hidden in another part), and those still standing give their places, once the list is complete, to the last houses;
until then they stand as before for the steps after this one. Only the slab, which hid a house, shares no space while
the houses are weighed.

Checks, against 79b7d51's map:

- The map differs only in the houses: the parts' eight places (5225, 5231, 5235, 5238, 5240, 5418, 5419, 5421) and the
  square's (11723) now hold the Triennale's last nine pieces (one of them held the square's place before); the wings'
  second piece is still last (12494). The station sites' list of brick houses follows them. Ground, pavement, kerbs,
  trees, furniture and every other layer are the same, byte for byte.
- Map checker: the 54 counters and the findings the same.
- In the district no lower house overlaps a house of 45 m or more any more; five touch one without entering it: the
  wings' two pieces along the cut, a roof on posts by Torre Garibaldi, and two houses against two other towers' walls.
- Builder only: no code the app runs changed. With `PORTA_NUOVA=0` the build writes a96cc79's map, byte for byte (run
  before the last correction, which changed no line the switched-off path reaches).
- Frames (untracked, `review/frames/`), on a laptop rig: `ftB`/`ftA` with the fog bank set aside, `ftB-fog`/`ftA-fog`
  as the plain address opens, main 52d112b before and this change after: the drop-off loop, Piazza Freud, Via Sturzo,
  Torre UniCredit from the south and the southwest, Torri Varesine and Gae Aulenti from the street, Torri Garibaldi from
  above, Via Melchiorre Gioia by Palazzo Lombardia; after, on this map; and `ftA/tri-*`, the Triennale, whose last nine
  pieces changed place (before: `pnB/tri-*`): it reads the same, but for one small block on its roof, brick before and
  pale after. Both sittings ran the same code; only the map differs.
- As the plain address opens, the fog bank covers most of the district: from the drop-off loop the towers' feet show,
  from Piazza Freud or Via Melchiorre Gioia hardly anything does.

## Twenty-first sitting (2026-12-18): the street kit's models, taken from modelled sources

Branch `look`, on 28a9e29. Render-side and tools only; no map build, nothing in `src/sim`, no facade code. The order:
replace the second kit's toy-like models with realistic ones, place them so the pavements read lived in, measure,
then make the kit the default again. **The first half is done; the kit is still held back (`?scene=1`).**

### The models (`tools/blender/street_kit3.py`, `public/models/v2/street-kit3-motor.*` and `-life.*`)

- **Sources:** eighteen models by their authors, Creative Commons Attribution, none a scan: four scooters (two old
  Vespas, a Vespa-like one, a Yamaha Vino), four motorbikes (a naked three-cylinder, a touring one, a classic, a
  cafe racer), three city bicycles and a hire bicycle, a Tolix chair, two bar tables, a parasol, a crate and a crate
  of fruit. Authors, addresses and licences: `licenses/street-kit3.md`, `public/textures/CREDITS.md`, the About
  panel. Each licence was read from the model's own Sketchfab record; the files came from the Objaverse mirror of
  Sketchfab's CC models, so no account or token was used. The search, the fetch and each record are in
  `../corso-assets/street-kit3/` (`tools/search.mjs`, `tools/fetch.mjs`, `src/<slot>/record.json`).
- **The build:** each source brought to its real size and stood on z = 0 with its front to +X (motorbikes and
  bicycles leant on their stands), welded and cut to 9 to 15 thousand triangles (a chair 1,400, a table 500 to
  900), unwrapped anew and baked from the source by rays (colour, roughness, metalness, occlusion) to one 2048
  picture a set. A far copy of each, a tenth of it on the same picture, is `<name>__far`. Body paint and cloth are
  found by hue (or by material) and baked near white with the mask's blue, so the app colours each copy as before.
  Packed with gltfpack (meshopt): 1.58 MB and 0.73 MB of mesh, 3.4 MB of pictures.
- **Left as they were:** the second kit's BikeMi post, furled parasol, vase, planter, pavement board, stop pole,
  bench and drinking fountain, and all of the first kit (bins, bollards, kiosk, shelter, racks). Milan's own
  pieces want modelling by hand. For the board, the planters and the vases Poly Haven has CC0 models (a standing
  chalkboard, planter boxes, clay pots) that were listed and **not tried**; each wants checking that it is no scan. A second chair (a woven bistro chair) came apart
  in the build and was left out.

### In the page (`src/render/models/streetKit.ts`, `streetScene.ts`, `main.ts`)

- `LodBatch`: one instanced mesh a part and level. A copy within 24 m of the camera is drawn in full, out to 190 m
  as its far copy, beyond that not at all; sorted again each 2.5 m the camera moves. Only parts with copies in
  reach are drawn. The material is the kits' own, two-sided. `?kit3=0` puts the second kit's models back; they also
  stand in if the files are missing.
- Placement: each row draws its models by chance (more of today's scooters than old Vespas); a slot every 15 m of
  a street's side in place of 22; rows of four to eleven on pavements of 3.4 m, two to four machines in line along
  the kerb on 2.3 m, a bicycle leant on the wall down to 0.95 m.
- A laptop's sitting (`review/look/n3.json`, `?scene=1`): no program failed to link (`[]`), no page error,
  `onRoad` 0; 34,476 scooters, 10,534 motorbikes, 16,540 bicycles, 1,055 terraces. **The placing took 4.4 s on the
  laptop** (1.2 s before): the denser slots ask the front test three times as often.

### Frames (untracked, `review/look/`)

`sheet-models-3m.jpg` and `sheet-models-10m.jpg` (the second kit's parts, then the third's, each alone from 3 m
and 10 m, the far copies from 30 m; Blender, not the page), `sheet-street-kit3-a.jpg` (Corso Magenta, Corso Buenos
Aires, the Darsena: follow, drive, beside the kerb, before beside after), `sheet-street-kit3-b.jpg` (Via Torino,
Brera, Corso di Porta Ticinese), `sheet-street-kit3-all.jpg`.

**As they stand:** from beside the kerb the scooters, motorbikes and bicycles read as the real things. Magenta,
Buenos Aires and the Darsena have rows and terraces. **Via Torino's bend, Brera and Corso di Porta Ticinese are
still nearly bare** (one bicycle, one board): the rule for narrow pavements found almost no room there.

### Handover

1. **Not measured:** the desktop's bench at 1891 x 884 (kit on against off, draws and GPU time), the laptops with
   the far copies in motion, night. The default was not changed for that reason and for item 2.
2. **The bare old streets:** why `put` refuses the narrow pavements (the wall's 0.3 m, the kerb's disc, or
   `frontAt` finding no kerb within 2 m of a class 6 street's middle) was not looked into; `stats.refused` is
   14,936. The squares have nothing.
3. **The placing's 4.4 s:** `frontAt` walks 48 steps a slot; a street's side could be measured once and its slots
   share it.
4. **Milan's own pieces by hand:** the grey-green bin, bollards, the edicola, the vedovella, the shelter and the
   stop pole, the BikeMi post, a square bar parasol, a second chair.
5. **Finish, as the model sheet shows it:** the two old Vespas' paint mask is patchy over the body (pale blots from
   3 m); the classic motorbike's tyres carry pale patches; the first bicycle keeps its source's green, orange and
   blue parts and reads as a toy beside the others; the hire bicycle is another operator's e-bike, not a BikeMi, and
   takes the yellow only in part. The far copies are specks in the 30 m tiles and were not judged from the follow
   camera, where they are most of what is seen (it sits 19 m back, the full models reach 24 m).
6. **The kits' material on these models:** it takes a baked metalness of 0.17 to 0.66 for paint on iron and lifts
   it (tuned for the first kit). The third kit's engines, forks and chrome fall in that band; the model sheets are
   Blender's and do not show it. One frame of the page from 3 m is owed before the look is claimed.
7. **In motion, not seen:** the change of level at 24 m has no fade and no band of its own to stop it flickering;
   the third kit's copies are not tested against what is in sight, as the culler's are.
8. `public/textures/CREDITS.md` is in the shared store, outside git: its new section is there only.
9. The audit (`__milano.audit`) does not read the third kit's copies (`sceneLod[i].all()` has them).

## Twenty-second sitting (2026-12-18): the street kit finished and made the default

Branch `look`, on 6782fa8. Render-side and tools only; no map build, nothing in `src/sim`, no facade code. **The kit
is on at the plain address; `?scene=0` leaves the pavements to the first kit alone.**

### The models (`tools/blender/street_kit4.py`, `street_kit4_milano.py`, `kitprims.py`; `public/models/v2/street-kit4-*`)

- `street-kit4-motor` and `-life`: the third kit's sources built again. Charts cut by xatlas (the third kit's
  thousands of one-triangle charts were what blotched the Vespas' paint once the picture was minified), the paint
  worked out on the picture, the classic motorbike's tyres made rubber, the first bicycle's bright parts made black,
  steel and leather. The hire bicycle is modelled here (step-through, white mudguards and carrier, frame tinted
  orange by the page, one in eight red). Three levels a part: full, `__far` (900 triangles a machine, 600 a
  bicycle, 250 furniture), `__far2` (an outline of 120, 60).
- `street-kit4-milano`, modelled here, no outside source: the grey-green bin, the iron post, the panettone, the
  vedovella, the stop pole, the shelter (open steel, bench, route board; no panes), the BikeMi dock and its terminal,
  the chalkboard, the planter, the potted tree, the bench. 6.6 MB for the three sets. Sources and tools:
  `../corso-assets/street-kit4/`. Sheets: `review/look/sheet-models4-*.jpg`.
- The third and second kits' files are no longer read by the page (they stay in the store).

### In the page

- `LodBatch` (`src/render/models/streetKit.ts`): three levels to 26, 78 and 170 m, each going over to the next by
  the cutaway's ordered dither across a band (7, 14, 30 m; the two levels take the pattern's two halves, so nothing
  pops or doubles); only the full models cast shadows; the copies lie in 48 m cells, so a sorting reads what is in
  reach (0.04 to 0.07 ms held, 0.3 ms driving) and leaves out what is well behind the camera. The finer kits keep
  their sources' metal (the paint-on-iron rule is the first kit's alone).
- The first kit's bin, post, panettone and shelter are drawn from the Milan set where it loaded (`KitBatch.fine`).
- The placing (`src/render/streetScene.ts`) is a generator, run 6 ms a turn after the page is up: it adds nothing to
  the load and the pavements fill 4 to 5 s after ready, while the opening is still in the air (`?scene=now` lays it
  out before). What has wheels is tested and kept clear at its two ends, not only its middle (before: 467 copies
  with an end on the roadway, 42 with one in a house; now 0 and 0, by `tools/world/check-street.ts` and by
  `__milano.audit()`, which reads the kit's copies now).
- **Why the old streets were bare:** the pavement's depth stops a step short of the wall (the wall is 0.25 to 0.5 m
  further), so a "0.95 m" pavement was refused when it had 1.3 m; a bicycle "at the wall" stood 0.55 m off it and its
  disc was then tested against the houses' raster, which refuses anything within its cell of a wall; and a bend's
  lengths under 10 m had no slot. Now the wall's own distance is measured (`Front.room`), what leans on a wall is
  tested against the walls themselves, lengths from 6 m have a slot, and a narrow pavement (0.8 to 2.3 m) takes a
  bicycle on the wall, a row of iron posts along the kerb, a vase by the wall or a scooter at the kerb. Bars and shops
  that no street's kerb leads to (squares, footways) are placed against their own house front (`wallOut`): 210
  terraces. Greengrocers' crates need 1.3 m.
- What the page placed (desktop): 1,265 terraces, 4,705 tables, 10,225 chairs, 2,091 parasols, 2,781 vases, 821
  boards, 375 crates, 35,888 scooters, 11,196 motorbikes, 16,028 bicycles, 1,890 docks, 5,190 posts, 1,470 benches,
  109 fountains, 117 stop poles; `onRoad` 0; programs that failed to link `[]`.

### Cost (desktop, RTX 2070, 1891 x 884, live-bench, `review/look/cost1.json`; a map build was running throughout)

The scene's copies drawn against hidden and not sorted, in one page (the first kit's pieces from the Milan set stay
in both): GPU +0.19 and +0.23 ms at Corso Buenos Aires, +0.18 and +0.24 at the Darsena, -0.27 and +0.19 at Corso
Magenta (two passes each; the spread is the measurement's), -0.01 and +0.32 from 300 m up, +0.03 and +0.05 driving
from Corso Magenta; 52 to 63 more draws; frame interval p95 unchanged (12.5 to 12.8 ms against 12.8, driving 14.2 and
13.8 against 13.8). Ready: 19.9 and 17.8 s with the kit, 19.5 and 19.2 s without (two loads each; the placing is 2.6
to 2.8 s of work spread after ready).

### Frames (untracked, `review/look/`)

`sheet-street-kit4-a.jpg` (six places, Follow and Drive, before beside after), `-kerb.jpg` (from beside the kerb),
`-night.jpg`; from a laptop rig (`q3.json`). The raw frames are deleted.

### Open

1. **Via Torino's bend** (`[-400, 880]`) is still bare: the map has no houses on the block beside it, 64 m of plain
   ground (kind 0) that no rule reads as a square. That is the streets' (missing buildings), not a placing rule.
2. **Doorways:** nothing here knows where a front's doors are (the wall shader draws them), so a bicycle, a vase or a
   crate at the wall may stand before one. Unproven either way.
3. The tables still follow OSM's bars while the fronts' signs are dealt by chance.
4. The potted tree's ball of leaves reads near black from the kerb; the Milan set's finishes are soft from 3 m; the
   naked motorbike's tail keeps jagged shards up close; no second chair, no square parasol; the edicola is the first
   kit's. BikeMi's frames are orange by the order (`BIKEMI` in `streetScene.ts` is the one colour to change).
5. In motion the level change was not watched by eye (the frames are stills); the bicycles' far copies are flat
   outlines and thin seen end-on.
6. The cost was taken under a map build: one more pass on a quiet PC would settle the +-0.3 ms spread. The laptops'
   frames are visual only.
7. The placing takes 2.6 s on the desktop (3.2 s on a laptop) between frames; it could move into the build worker.

### After the cost run (same sitting; not measured again on the desktop)

- A full model's shadow goes with it over the same band (`lodDepth`: the shadow pass has the sun for its camera, so
  the view's eye is handed in); every set's pictures go to the card at boot, since the scene's own batches are built
  seconds after the page is up; plain crates stand again (their disc clashed with the fruit crate beside them); the
  check's "road" refusals are split from the houses' raster's.
- Brera and Via Torino, by `MAP=x,y` of `tools/world/check-street.ts`: Brera's pavements are 1 m (posts and wall
  bicycles are what fits); the refusals left there are slots of streets the map runs through houses, rightly refused.
- A laptop's sitting after these changes (`review/look/qc.json`, `qc2.json`): programs that failed `[]`, no page
  error; `sheet-kit4-close.jpg` and `-close2.jpg` show the stop pole, the docks with their orange and white
  bicycles and terminal, the potted trees and the rows in the page, but **the cameras were aimed over the models**:
  a true 3 m frame of the Vespas' paint, the classic's tyres and an engine in the page is still owed (the kerb
  frames at 5 m in `sheet-street-kit4-kerb.jpg` show clean paint and metal that reads as metal).
- **Not measured:** the frames in the seconds after ready while the placing runs and its batches are built
  (`tools/perf/jobs-opening.json`, plain against `?scene=0`), the level change and the shadows' fade in motion, and
  the desktop's cost with the shadow material.

## Fix round (2026-12-18): the Arena, Porta Nuova's low buildings and the census of types

Branch `fix-types`, from main b4e782d. The owner: "Parco sempione ring is still residential buildings for some
reason" and "there is still houses in the skyscrappers". Render side, the build workers and the uses' bake; no map
build, nothing in `src/sim`.

### Why

- **The Arena Civica.** Its ring is mapped as the stands' tiers (24 parts, `building:part=roof`, 3 m, inside three
  `building=grandstand` outlines), the grass-roofed bank round them (two `building=sports_centre`, one
  `building=yes`), the Carceri on the north curve with their two corner towers, and the Porta Trionfale on the south
  curve. No rule knew a stand or a sports building: the bank, the Carceri and their towers stood as palazzi with
  shutters under tiles, the tiers as plain low boxes. The `leisure=stadium` (Arena Civica Gianni Brera) is a point in
  `data-raw/uses.json`, not an outline.
- **Porta Nuova.** On main's map the podium houses of the owner's frame are already gone (the towers' own low parts,
  dropped by the Porta Nuova section of `tools/build-map.mjs`). What was left: 36 buildings in the district drawn as
  houses, 40 under tiles: La Corte Verde, the Varesine villas, the residences by Via De Castillia, Torri Garibaldi's
  complex, the Casa della Memoria, the Comune's podium of 1966, and Palazzo Lombardia's wings (13,276 m2, 30 m),
  which took the tags of the glass dome over their court (`building=roof`, mapped inside them) and so had no use.

### The rules (`tools/world/build-uses.ts`, `src/city/facadeTypes.ts`, `facadeRules.ts`)

- **Two types.** `Sports` (13): a wall of Lombard brick (or warm stone where measured so) with round-headed arches to
  the ground in three bays of five, dark passages behind iron gates (ground mode 5, `sub` 4), tall round-headed windows
  above, no shutters, no balconies, no base. `Modern` (14): a glazed hall and shops in stone and glass on the ground
  floor over a base of polished slabs, large single panes in stone cladding above, a blind down in one in five.
- **Roofs by type** (`flatByType`, read by `prep`, the far city and the roofs' bake): flat behind a parapet for an
  office of seven storeys and more (as before), every modern block, and every stadium building but a gate or lodge
  under 150 m2 and 15 m, which keeps its own roof (the Porta Trionfale). The Palazzina Appiani is a listed building
  and keeps its tiles. `ROOF_REV` 5.
- **The stands.** A low stadium building's flat top is its tiers, painted on the flat top, not modelled: steps of pale stone 0.8 m deep running along the
  edges it shows to open ground (the field), each corner's distance from them carried to the roofs' shader (a terrace
  whose seed is below zero), treads, risers in shade, slab joints, a line every third step further off; no stair
  housings or plant on a stadium's roof. A modern block's and a stadium's flat roofs are gravel, never the cotto
  terrace, which reads as tiles from above.
- **A stadium's ring:** every building tagged `stadium`, `grandstand`, `sports_centre`, `sports_hall` or
  `riding_hall`, or `leisure=stadium|sports_centre|sports_hall|swimming_pool|ice_rink` on itself; and any building
  that says nothing of itself inside the hull of a mapped stadium's stands (6 m out): the Arena's bank, Carceri,
  towers and gates (5).
- **Porta Nuova** (five polygons: Gae Aulenti with the Torri Garibaldi and Corso Como's new court; the Varesine;
  Bosco Verticale with the Casa della Memoria; the Comune's tower, Gioia 20 and the Giardini d'Inverno; Palazzo
  Lombardia): every building in them but a historic one, a church, a station, a roof on posts, a glass block or a
  stadium is `Modern`; elsewhere a house or office begun since 1990 (`start_date`), a building being built
  (`building=construction`), and a listed office or shop begun since 1930 (Gio Ponti's Montedoria) are too. The towers
  are drawn as glass already. Old Isola, Garibaldi and the Guardia di Finanza's barracks lie outside.
- **The tags no rule read:** a parish's halls, a convent, a charity's or an order's house (institution); a kiosk or a
  café that is a pavilion of its own (store); a station building the railway's sites do not draw (Porta Genova's,
  institution); a bell tower or an old tower, `man_made=tower` (church: bare brick or stone); the Monumentale's
  buildings (church); a building tagged as a nursery (school); and a use that fills a building, a theatre, a cinema,
  a museum, a library, a school, a hospital, a hotel, a civic office, a pool or a sports hall up to 20 m, when nothing
  else is mapped inside but shops, in a building that says nothing of itself. A clinic, a gallery, a gym, a club, a
  hall for events or a charity's rooms is a tenant on a floor of a palazzo and leaves it a house.
- **Matching:** a roof on posts or a raised piece mapped inside a building is no longer that building's own outline; a
  part's own use and name count for the part (the Torre dei Carceres).

### The census (`tools/world/check-types.ts`)

Every building whose own tags or mapped uses say it is no home, drawn as a house with shutters or balconies (style 0
to 2 with no type), as `prep` draws it; a use inside counts only in a building not tagged as homes, and only where it
is all that is mapped there (else it shares the building: justified); a tenant's use (a clinic, a gym, a club, a hall,
a nursery, a sports hall in a house over 20 m) is justified as a floor of it. It counts one way only: what the rules
retype is checked by its own list (below) and by eye. Main's map, OpenStreetMap alone, the same tool both times (the
before on b4e782d's uses):

| | before (b4e782d) | after |
|---|---|---|
| no home, drawn as a house | 149 | 45 |
| of them unjustified | 99 (39 kiosks, 12 of the Monumentale, 9 parishes, 9 being built, 8 towers, 8 theatres, 8 museums, sports halls and pools, schools, stations ...) | 0 |
| Porta Nuova's polygons: houses / tiled roofs | 36 / 40 of 88 | 0 / 0 |
| the Arena's ring: houses under tiles | 7 (bank, Carceri, towers, gate) | 0 (the gate keeps its tiles) |

The 45 left: a tenant on a floor of an untagged house (13); listed buildings drawn as the palazzi they are (16: 12
tagged offices or shops, and four whose only mapped use is an events venue, a conference room, an arts centre or a
place of worship); a use that shares its building with others (9); a congregation's rooms in an untagged house (3);
two bridges, a ruin and the Museo della Scienza's submarine mapped as buildings. On a copy of the try build's map
(Google-derived, local; uses from OpenStreetMap alone) the same rules leave none to fix. 12,491 buildings: 35
stadium, 87 modern; 10 typed by the one use that fills them (five theatres, two museums, Istituto Marangoni, the
Redentore's nursery school, Piscina Colonna, Hotel Fenice).

### Checks

`npx tsc --noEmit` clean; the wall fragment compiles offline; the roofs baked again (11,560 roofs, the file read back
corner for corner). Frames (untracked, `review/types/`, sheets `sheet-*.jpg`), before and after, on the laptop rigs, the before taken on
this tip with b4e782d's uses (every change here keys on the two new types, so with the old uses the tip draws what
b4e782d draws; a fresh checkout lacks the untracked `public/textures` and was not used):
the Arena from above twice, from the park on its east straight and by the Carceri, from the field; Gae Aulenti from
above twice, from Via Rosales and Via De Castillia; the Varesine and Palazzo Lombardia from above. On main's map the
ring of podium houses in the owner's frame is already gone (the towers' own low parts, dropped by the map's Porta
Nuova section), so the piazza itself does not change there; it is proven on b80658d's map, which still has them
(UniCredit A, B and C's parts of 10 m, and the 5 m house in the drop-off loop): with the old uses and the new, from
above and on the piazza (`sheet-gae-aulenti-b80658d.jpg`). The retyped kinds seen once each: the Monumentale, the
Torre dei Gorani, a kiosk, Porta Genova's station, a block being built, Piscina Colonna, Gio Ponti's Montedoria
(`sheet-retyped.jpg`). Shaders that did not link: `[]` at the start and end of each sitting.
- **Not changed:** the lite tier draws a stadium as a plain wall and a modern block with the post-war bands, but its
  roofs still follow the old `style`; the trees standing in the Arena's field are the map's (its pitch is not kept
  clear of trees); fix-map's "Gae Aulenti podium modern" meets this at the map: a part given the modern flag (128)
  draws as glass whatever its type, one left without it as a modern block.

### For the merge

- `src/city/buildingsNext.ts` (lines at the tip): 14 the import of `flatByType`; 41-42 `STANDS_TOP`; in `prep`
  700-701 `oldType` (a listed modern block) and 732-735 `flatTop` (by `flatByType`); in the flat roof's branch
  1943-1944 the cotto choice, 1946-1974 the stands' top, 1982 no roof dressing on a stadium. Nothing in the eave,
  cornice or gutter lines.
- The try build: `USES_AS=uses.json` with its own map and `data-raw/google`, then `npm run roofs` (`ROOF_REV` 5).
