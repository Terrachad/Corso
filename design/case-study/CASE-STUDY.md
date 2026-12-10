# Corso: case study

Copy for the portfolio item. Every figure names the file it was read from (see "Open before publishing" at
the end).

## Hook

> Real Milan streets from OpenStreetMap, a small evolved neural network at the wheel, shot like a car film. Nobody is steering.

125 characters.

## Brief

Corso is 4 × 4 km of central Milan built from open map data, and one car that a small neural network drives
through it. The network was not programmed to drive; it was evolved, and the piece shows what it learned and
where it still fails. Role: design and development, from the map pipeline to the interface.

Stack: TypeScript, three.js, Vite. No server: the map, the network and the city are built in the browser.

## Chapters

Each chapter is one decision: what was chosen, what it replaced, and what it cost.

### 1. The map is the level designer

**Decision: nothing in the city is placed by hand.** Every street, kerb, signal and building comes from
OpenStreetMap through one pipeline, so a rule that is right once is right on every street.

- The street surface is made with a polygon clipper: every drivable centreline is buffered to its width, all
  of them are unioned, and the union is closed with a 3.5 m radius. That one step gives connected tarmac with
  a rounded kerb at every junction (`tools/build-map.mjs`, `KERB_RADIUS`). The same radius became the mark.
- The pavement is a further 2.6 m offset; signals, stop signs, give-way signs and crossings are kept where
  they are mapped (`README.md`, "Map pipeline").
- The whole city ships as one file of 5.6 MB, 2 MB gzipped (`README.md`), and is turned into geometry in a
  worker. The building, street and tree counts are counted at load and shown in About; read them from the
  running app before publishing (they are not in any file).
- What it cost: the map has no signal timings and no lane counts everywhere. Timings are invented and said to
  be invented; building heights are estimated where they are not tagged.

### 2. Rules of the road before a better driver

**Decision: fix the world's traffic rules before training the driver again.** A driver evolved in a world with
wrong rules learns the wrong rules.

- Signals are clustered from the mapped signal nodes into controllers with two phase groups: green 13 s,
  amber 3 s, all-red 1.5 s (`README.md`, "Simulation").
- Other cars steer with a Stanley controller and keep gaps with the Intelligent Driver Model. At a junction
  each car projects its own and its neighbours' next 24 m; whoever reaches the conflict point first goes, and
  both sides reach the same verdict (`README.md`).
- Measured, not assumed: with 130 cars and trams the reference driver averaged 12.7 km/h and a quarter of the
  drives locked up. Two rules followed: trams stop at red lights, and cars keep out of a junction box with
  someone standing across their way out. Three more rules were tried over 16 drives each and kept switched
  off because they did not reduce the drives that crawl (`README.md`, "Why the busy app world crawls").
- What it cost: at 130 cars some streets still carry more than their lights let through. That is stated in
  the piece, not hidden.

### 3. An evolved driver, tested on trips it never saw

**Decision: evolve a small network instead of writing driving rules, judge it only on held-out trips, and
publish the score as it is.**

- The driver is a 27 · 24 · 2 network, 722 weights (`public/stats/model.json`). It reads seven distance
  rays, its speed, two angles toward the planned route, its lane offset, the stop line ahead and the braking
  that would need, and radar readings of the cars around it. Two numbers come out: steering, and throttle or
  brake (`src/sim/brain.ts`, `INPUT_LABELS`).
- It learned by evolution: populations drive random trips, the best become parents, small mutations follow.
  The training history holds 11 runs, 3,910 generations and 91.9 hours on a desktop CPU
  (`public/stats/training.json`).
- When an input was added, the trained network was widened losslessly (new inputs start silent) and evolution
  continued from it, so no run started from zero (`README.md`, "Older networks").
- The test: 48 held-out trips of 0.5 to 1.4 km, half with a bend tighter than 6 m, traffic on every other one.
  In today's world, with its stricter road rules, the shipped network arrives on 27 of them, stalls on 20 and
  crashes on 1. It finishes 21 of the 24 trips with a tight bend and 6 of the other 24. An untrained network
  finishes 0 (`public/stats/model.json`).
- In the city with traffic: 33 incidents in 112.8 km over 12 half-hour drives, 0.293 per km, each one logged
  with its cause: 13 side or crossing collisions, 12 stalls, 8 into the car ahead. Seven spots failed more than
  once. It averages 29.9 km/h while moving (`public/stats/model.json`).
- What that says, plainly: the network at the wheel is an early generation (24). Later generations, trained
  on the new road rules (chapter 2), are being measured; the piece shows the one that ships and the score it
  has today.
- What it cost, said in the Model card: it weaves, about 66 sharp swerves per km of straight road, because
  training never rewarded smooth steering. A route planner picks the streets; the network only drives them.

### 4. From a map with a dot to a film

**Decision: move the camera into the street and build everything it then sees.** The diagnosis ranked nine
causes of the toy look; the first was the camera (`design/DIRECTION.md` §1).

- The follow camera went from 140 m away and 40° off vertical to 19 m behind the car, 6 m up, on a 42° lens
  (`design/DIRECTION.md` §1, §4). At 140 m the car was about 25 px long and every frame was a map.
- A wall stays one quad; its openings are cut in with parallax: reveals 14 to 45 cm deep, sills, shutters,
  shopfronts, a room behind the glass. What projects (balconies, awnings, cornices) is real geometry, built in
  a worker one 120 m cell at a time and streamed round the camera (`design/DIRECTION.md` §9.2).
- One low winter sun, 25° up at azimuth 188°, chosen by a sweep on one street so that it rakes the near
  facade and lies along the rails (`design/DIRECTION.md` §9.2).
- A measured fix, not a taste call: cards of known albedo laid on the road showed that the grade alone took
  shaded tarmac from 6% of the display range to half a percent. Its contrast pivoted on the wrong value
  (`design/DIRECTION.md` §9.4l).
- The interface gave the picture back: the paper scrims that faded 200 px of the top, 320 px of the bottom
  and 460 px of the right edge are gone, and type sits on the film (`design/DIRECTION.md` §1.8,
  `design/BRAND.md`).
- What it cost: the classic app is still there without the flag; the new look is a second city to maintain
  until it replaces the first.

### 5. Frame time is draw calls, not triangles

**Decision: measure first, then cull.** The first numbers changed the plan.

- Cutting the scene from 6.0 to 2.4 million triangles did not lower its GPU reading; hiding the ground
  (205 calls fewer) or the cars (235 fewer) did (`design/DIRECTION.md` §9.4j).
- With culling, a 20 s drive at 1891 × 884 went from a median frame of 26.6 ms (38 fps) to 15.3 ms (65 fps),
  and after the hitches were taken out, to 10.4 and 9.8 ms (96 and 102 fps) with 2 and 4 frames of 1,200 over
  20 ms (`design/DIRECTION.md` §9.4j, §9.4k, `review/live-k2.json`).
- A load that sometimes never finished was traced to one negative time step: a frame timed before the start
  ended gave the camera's easing a step of minus 3.9 s, the camera went to 1e144 m, and a loop over the
  horizon never ended. Ten fresh loads in a row came up after the fix (`design/DIRECTION.md` §9.4k).
- What it cost: time from navigation to ready is still 10 to 19 s on the desktop (`design/DIRECTION.md`
  §9.4k). The loader is designed for that wait; the wait itself is the next thing to cut.

### 6. One line

**Decision: the brand is the line the network holds.** The mark is a kerb rounding the pipeline's 3.5 m
radius with the car as a dot; the same stroke draws itself in the loader as the map builds, lies on the
street as the planned line, and runs under the street name as the trip's progress. Orange means one thing
everywhere: the network at work (`design/BRAND.md`).

## Open before publishing

- **The driver's figures move.** Chapter 3 was read from `public/stats` as regenerated on 2026-12-10 for the
  shipped network. Read them again after every training session; never round them up.
- **The address.** `corso.vo.digital` is the planned address (`design/DIRECTION.md` §2); it is not live, so
  the social card's absolute image URL is not set.
- **Captures.** None of the frames in `CAPTURES.md` has been taken for the portfolio yet.
