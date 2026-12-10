# The road rules: how they are built (2026-12-09)

**The owner's calls:**
- "Fix first": the world fixes go in before session 3, and the turn-ban download is approved.
- The network's driver follows the rules too.
- Git is allowed. Today's world is tag `world-v1` (commit 8fe7ad0); every session 1–2 figure belongs to it.

**The data** (kept drivable ways: 5483):
- **Speed limits:** 1331 tagged 30, 890 tagged 50, a handful lower. Untagged ways take Italy's urban default of 50.
- **Access:** about 260 ways are closed to cars or limited to residents, deliveries, customers or permit holders.
- **One-lane two-way ways:** 39 (1.4 km).
- **Bus lanes:** about 150 one-way ways have a bus lane the other way (`oneway:psv=no`, `lanes:psv:backward`).
- **Turn bans:** 393 relations (`data-raw/restrictions/restrictions.json`, Overpass, 2026-12-09), 369 of them on ways in
  the extract. 10 have a via-way and are skipped; conditional ones are skipped.

## The map file (`tools/build-map.mjs`)

**Road flags, new bits:**
- 64 limited: destination, customers, delivery, private, permit, residents;
- 128 no cars: no, psv, bus (a taxi-only loop counts as limited);
- 256 one-lane two-way;
- 512 bus lane on the right, the way cars go;
- 1024 bus lane the other way (contraflow);
- bits 16–23 the speed limit in km/h, 0 when untagged.

**`graph.bans`:** a flat list of `[fromRoad, viaNode, toRoad, only]`. `only` is 1 for `only_*` turns and 0 for `no_*`.

## Routing (`src/sim/streets.ts`)

**The search:** A* over directed edges rather than nodes, so a turn can be banned.
- A turn from road r1 through node v onto road r2 is refused when a `no_*` ban names r2, or when an `only_*` ban names
  another road.
- The incoming edge of a re-plan (`noFirst`) counts, so re-routes obey the bans as well.

**Costs** (still metres, so arterials stay preferred):
- the class cost, times √(50 / limit), so slower streets cost more;
- limited roads: ×4, plus 100 a segment;
- no cars: +3000 a segment, so they are used only when there is no other way;
- one-lane roads: ×1.6.

**Trips:** they start and end only at nodes with an exit onto an open road.

## Traffic (`src/sim/traffic.ts`)

**Speed:** traffic keeps to the limit:
- 0.82 of it on 50 roads, as before;
- 0.95 of it at 30 or below;
- times the driver's temper;
- braking ahead for a lower limit as it does for bends.

**Right of way:** in a predicted conflict at a junction both routes pass through, the rules decide who goes first:
1. **Signals:** the lights separate the crossing flows. Of the rest, a car turning left gives way to oncoming traffic.
2. **Signs:** a stop or give-way sign on one approach and not the other: the signed one gives way.
3. **Road class:** no signs and different classes: the minor road gives way.
4. **Same class, no signs:** a car turning left gives way to oncoming traffic, and otherwise **the car from the right
   goes first**.
5. **Otherwise** (rings, merges, no shared node): as before.

**Gap acceptance:** a car that should give way still goes if it reaches the conflict at least 2.5 s before the car with
priority.

**Against the network's car:**
- If the network's car has priority, or no rule applies: traffic gives way, as before.
- If traffic has priority, traffic goes, unless the network's car can no longer stop comfortably (about 4 m/s²) before
  the conflict. Then traffic gives way.
- **A right-of-way break:** traffic had priority, the network's car was not clearly first, and traffic had to brake
  harder than 2 m/s² or stop for it. Counted once per car per meeting.

**One-lane roads:** a car waits at the entry while an oncoming vehicle is on the stretch. When the network's car enters
while an oncoming car is already on it, that counts as a right-of-way break too.

**Face to face:** a traffic car facing the network's car in a narrow street stops about 6 m short instead of creeping up
to its nose.

**The knot-breaker:** it sees the network's car's lead out to 25 m (was 12 m).

**Forks (the Via Turati fault):**
- **The fault:** Via Filippo Turati is a two-way street. At one node it meets the corner of the Piazza della Repubblica
  gyratory: one one-way carriageway in, one out, close together. One-way roads drive their centre line, so the car
  coming out of the piazza and the car going in both aimed at that node and met nose to nose.
- **The fix:** where a two-way street splits at one node into a carriageway going on and one coming back, leaving
  close together on the far side (`Streets.markForks`), the two segments at the split keep right like a divided road.
  77 such forks on the map. Tagged roundabouts are left out.

## The network's car (`src/sim/agent.ts`, `tools/train-world.ts`)

**The good-driver yardstick** keeps to the limit, braking ahead for a lower one. Keeping to the limit never counts as
hanging back.

**Speeding:** metres driven over the limit, beyond 3 km/h of tolerance, measured at the car's front. Priced `SPEEDING`
a metre (default 3).

**Right-of-way breaks:** priced `G_ROW` each (default 400). The trip goes on, unlike a red light, so the price cannot
teach freezing the way ending the trip would.

**Two sat-nav inputs** join the honest set, which goes from 45 to 47 inputs:
- **45, the limit that matters now:** the lowest of √(limit² + 2·2.5·d) over the next 50 m, scaled by 50 km/h;
- **46, give way ahead:** 1 − d/40 when the next junction within 40 m is one where it must give way (a sign on its
  approach, a minor road, an equal road on its right with no sign, or a left turn across oncoming traffic), else 0.

## The checks before training

1. **The jam test:** g288 in the new world for 192 drives, with no more jams than today's 14.
2. **The new starting line:** g288 and session 2's cand3 re-measured (768 trips and 192 drives each), with speeding
   and right-of-way breaks reported.
3. **The hanging-back price** for session 3 (1 or 1.5), decided from cand3's new figures. **The rule, written before
   the data:** 1.5 if cand3 hangs back more than 10% more than g288 in the new world's app drives (metres a km), or
   stands more than 10% longer behind a standing car (mean gap); otherwise 1. In the old world it was +25% and +20%.

## Result 1: the jam test (2026-12-09, passed)

g288, 192 app drives of 15 min (seeds 201–392, 48 h), new world against the old (`data-raw/drives/review2-g288`
against `data-raw/drives/rules-g288`):

| | Old world | New world | |
|---|---|---|---|
| Jams, nothing moving 90 s | 14 | **9** | passes (at most 14) |
| Waits over 90 s, traffic moving | 9 | 10 | |
| All incidents an hour | 5.9 | **4.2** | −29% (paired −0.43 a drive, SE 0.14) |
| Into traffic cars | 113 | 75 | −34% |
| Into trams | 72 | 38 | −47% |
| Red lights | 22 | 11 | |
| Kerb | 44 | 45 | |
| Parked cars | 11 | 15 | |
| Hanging back (m a km) | 225 | 248 | +11% |
| Arrivals | 264 | 236 | −11% |
| Km driven | 1000 | 985 | −1% |

**The rules, for g288 (never trained on them):** 2.2 right-of-way breaks an hour; 20.7 m a km over the limit.

**Where it changed:**
- **Veronelli:** about 20 incidents there in the old world, none now.
- **Sant'Ambrogio:** the kerb spot at Piazza Sant'Ambrogio (x −1127, y 662) went from 9 to 24 crashes. It is not the
  fork rule: six of its drives re-driven with `FORKS=0` still crash there (10 against 12). The new routes send more
  drives through a turn g288 already failed in the old world.
- **New or larger spots, not yet traced:**
  - Bastioni di Porta Nuova (−33, −1112), 0 to 8 crashes into cars;
  - Largo D'Ancona (−1105, 445), 4 to 11;
  - Piazzale Biancamano (−706, −836), 0 to 7 into trams;
  - Via Ronchetti (786, 474), 0 to 6 into cars.

  They are likely routes now going there; to check in the re-measure.

## Result 2: the first re-measure found a fault in the fork rule (2026-12-09)

**What it showed:** session 2's cand3 in the new world (192 drives) had 6.3 incidents an hour against g288's 4.2. Two
kerb spots made most of the difference:
- **The 4.5 m limited-access loop under Torre UniCredit** (26, −1512): 8 crashes in the old world, 73 now, in
  repeated restart loops;
- **Via Sassetti** (339, −1764): 6 to 21.

**The cause:** both were the fork rule keeping narrow one-ways right, which put the car within a hand of the kerb.
Eight of those drives re-driven:

| | All incidents | Torre UniCredit loop | Sassetti |
|---|---|---|---|
| With every fork | 49 | 39 | 6 |
| Forks off (`FORKS=0`) | 3 | 0 | 1 |
| Forks on carriageways of 7 m and more only | 12 | 0 | 3 |

**What was kept:**
- Turati, the reason for the rule: cand3 had 18 incidents there in the old world (8 of them jams), and none in the new
  one. g288 had 7, now none.
- The remaining keep-right marks round Sassetti are the older divided-road rule (`findTwins`), there in the old world
  too.

**The fix:** forks keep right only on carriageways 7 m or wider (48 forks, Turati included; commit 44c3ad7). The first
re-measure is kept as `data-raw/drives/rules1-*` and `research/driving/world-rules/forks1/`.

**Also from that run, valid in either fork version:** the held-out trips were measured with every fork, so they are
re-run too.
