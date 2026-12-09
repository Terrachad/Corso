# World fixes saved for later (2026-12-09)

**The owner's call:** "Not yet, save for later so we have fair comparison." The world stays exactly as it is, so
every network until then is judged in the same world as g288 and sessions 1–2.

**When they go in:** all together, at one review (PLAN 5.3 R8). Then g288 and the current base are re-measured on the
new world (the selection-set trips and the 192 app drives) before anything is compared again.

**The evidence:**
- `research/driving/session2/jams.md`;
- the drive replays in `research/driving/session2/jams/`;
- the probe, `tools/audit/jam-probe.ts`.

## The fixes

**1. Turn bans** (no left turn, only straight on):
- **The data:** not in the current extract, which holds only area relations. It needs a new Overpass download of
  `type=restriction` relations in the map's box, about 1–3 MB (an estimate). The owner's yes is needed for the
  download, with its file, source and size.
- **The work:** the sat-nav and traffic routing then honour them (from-way, via-node, to-way bans in the route
  search).
- **Why:** half the car crashes happen while turning.

**2. Access limits:**
- **The problem:** 898 drivable ways carry them (destination only, delivery, permit, private), and about 360 are kept
  today as open roads.
- **The fix:** keep them out of through routes; a trip may use them only to reach or leave a place on them.

**3. One-lane two-way roads** (`lanes=1`, no one-way tag): one lane, taken in turn, or kept out of routes.

**4. Passeggiata Luigi Veronelli:**
- **The data:** `highway=service, access=destination, lanes=1, maxspeed=30, taxi=yes, incline=down`, a one-lane ramp.
- **Today:** a 4.1 m two-way through street, and about 15% of every network's incidents (g288: 43 of 285 in 48 h).
- **The fix:** fixes 2 and 3 cover it.

**5. Via Filippo Turati by Piazza della Repubblica:**
- **The data:** one-way streets with a bus/taxi lane the other way and tram tracks, beside two-way sections.
- **Today:** an oncoming car ends up in the network car's lane, and the two freeze nose to nose.
- **The work:** trace the fault, then fix the lanes.

**6. Bus and taxi lanes:** 440 ways, and 155 one-way streets with a bus/taxi lane the other way. At least the road
width and lane placement should allow for them.

**7. Speed limits:**
- **The data:** 2305 ways, 1403 of them at 30 km/h or less.
- **Today:** 50 km/h everywhere.
- **What it touches:** the good-driver reference (and so the hanging-back measure), traffic, and possibly a network
  input. This is the largest change.

**8. Give way to the right** at junctions with no sign or signal (the Italian default). Today whoever is due first
goes.

**9. The traffic's knot-breaker:**
- **The problem:** it sees the network's car only 12 m ahead, centre to centre (`Traffic.heroLead`). With an 8–10 m
  standing gap, it misses the car in front, and rings that close through the network car's queue stand for good.
- **The fix:** about 25 m.

**10. Nose-to-nose meetings:**
- **Today:** nobody reverses, so a nose-to-nose meeting stands until the stall rule fires.
- **The fix:** a traffic car that meets the network's car head-on where there is no room backs off or waits short
  (at least 6 m away) instead of creeping up to its nose.

## Effect on the comparisons

Every cached figure (the review drives, the held-out trips, g288's yardstick numbers) belongs to today's world.
After these fixes, old and new figures must not be mixed.
