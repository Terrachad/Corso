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
  draw. The scene pass 752 draws by day, 773 at night. There is no run of main at 01a26f3 beside it: the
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
