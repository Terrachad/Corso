# Who makes the jams? (2026-12-09, after the session 2 review)

**The question:** session 2's cand3 had 47 jams (nothing moving round it for 90 s) in its 192 review drives, in 29
of them. g288 had 14, in 11 drives. Does the network's car cause them, or does it wait in knots the world made?

**How:** `tools/audit/jam-probe.ts` re-drives a review drive exactly as the review did. All 61 jams of both networks
came back to the second. Whenever the car has stood 30 s and 75 s, the probe writes:
- what it stands behind, and the chain of waits from there (car to car, through trams), until the chain ends, comes
  back to the network's car, or closes on itself without it;
- the cars waiting on the network's car, with their heading against its own: facing it, crossing its way, or
  queued behind it;
- where it stands: the nearest junction, the gap ahead, its outputs;
- once a second over the 40 s before: both cars' speeds and places.

(Traffic's own junction-box flag is set only with `BOX=1`, which is off, so the probe judges the box by the waiting
cars' headings instead.)

The outputs are in `jams/`.

## What the jams are

| Jams (drives) | cand3 | g288 |
|---|---|---|
| **Passeggiata Luigi Veronelli and Via Filippo Turati: standoffs with oncoming cars** | **19 (13)** | 5 (4) |
| It queues behind a knot of other cars, not through it | 17 (9) | 4 (4) |
| Other standoffs or rings through it | 7 (7) | 2 (2) |
| The queue ahead ends at a signal, a tram, or a car waiting on nothing | 4 (4) | 3 (3) |
| **All** | **47 (29)** | **14 (11)** |

**Does it block junctions? Rarely.**
- cand3 stands within 12 m of a junction node in 15 jams (g288 in 1);
- in only 2 of those does a crossing car wait on it;
- in the other jams with cars waiting on it, they are oncoming cars (18) or the queue behind it.

## The two spots

**Passeggiata Luigi Veronelli, Porta Nuova** (x 30, y −1665):
- **The street:** two-way on the map, but 4.1 m wide, so two cars cannot pass. The traffic code has a special case
  for a 4 m service road at Porta Nuova, very likely this one, and it does not work here.
- **The whole street, every incident within 6 m of it:**
  - g288: 43 of its 285 in 48 h (15%);
  - session 1's cand3: 51;
  - session 2's cand3: 40.
- **The other narrow two-way streets don't matter:** the map has 378 two-way streets under 5 m (17 km). Together
  they add only a handful of incidents. This is one street, not a class.

**Via Filippo Turati, by Piazza della Repubblica** (x 445, y −780):
- **The street:** 12.9 m wide and two-way.
- **What happens:** the oncoming car ends up in the network car's lane, 1.2–1.6 m to the side at the end. There
  should be room to pass, so something in the lanes there is wrong (unknown yet; tram tracks run there).

**How a standoff goes** (18 of 21 approaches):
1. The oncoming car starts waiting on the network's car first, usually 20–45 m away.
2. The network's car drives on, then stops 10–20 m short of it instead of going by.
3. The other car creeps up to its nose.
4. Neither can pass until the stall counter fires. The car is put back, and it starts again.

**That is shared:**
- **the world:** the passing routine fails, and at Veronelli there is no room at all;
- **the network:** it freezes. On Turati, g288 stops just as short in its one case there (13.6 m).

**At the two spots, every network loses:**

| 192 drives | g288 | Session 1 cand3 | Session 2 cand3 |
|---|---|---|---|
| Crashes into traffic cars | 20 | 30 | 14 |
| Jams and waits over 90 s | 6 | 19 | 27 |
| All incidents there | 30 | 54 | 43 |

- **Against session 1's cand3,** session 2's cand3 swapped crashes for stops there.
- **Against g288,** it is not a swap: it has fewer crashes but more incidents overall.
- **The spots explain 14 of its 33 extra jams over g288.**
- **Exposure is not known:** how often each network drives through cleanly is not counted.

## The rest

- **Knots of other cars:** 17 jams, but in 9 drives against 4 for g288. Each knot repeats every ~100 s while the
  car is put back behind it, so this is not clearly more than g288. In 14 of them the car stands 8–10 m behind the
  car in front, a visible sign of its hesitancy.
- **Rings through it:**
  - **The two biggest (6 and 7 cars)** close through the queue behind it. In both, it stands in a junction 9–10 m
    behind the car in front.
  - **The traffic's knot-breaker can't see it there.** The breaker looks only 12 m ahead of the network's car,
    centre to centre (`Traffic.heroLead`). At that gap it misses the car in front, so it never sees the ring and
    never breaks it.

## What it means for session 3

- **The junction cost is not worth it:** a crossing car waits on the network's car in only 2 of 47 jams.
- **World fixes (PLAN 5.3 R8):** made at a review, then g288 and the base are re-measured (about 45 min):
  1. **Veronelli:** take the 4.1 m two-way street out of the cars' routes, or make it one-way. It costs every
     network about 15% of its incidents.
  2. **Via Turati at Repubblica:** find why an oncoming car ends up in the network car's lane there, and fix it.
  3. **The knot-breaker:** let it see the network's car out to the gap it actually keeps, about 25 m instead of
     12 m.
- **The network's part:**
  - it stops short of oncoming cars and freezes there;
  - it stands 8–10 m back in queues;
  - it hangs back.

  That is the hesitancy the review found, so pricing hanging back higher in session 3 (LAG 1.5) still stands.
  Training sees the same streets: with a stall costing 300 and a crash 1000, freezing at Veronelli is probably part
  of what it learned.

## Why jams happen at all: the road rules the map leaves out

**What the map keeps from OpenStreetMap:**
- the street class, width, lanes (used for width only), one-way, roundabouts, tunnels, bridges and names;
- traffic signals (698), stop signs (131) and give-way signs (427), from `data-raw/furniture.json`;
- service roads closed to all, which it leaves out.

**What it leaves out:**

| Rule | In the raw data | What the simulation does |
|---|---|---|
| **Turn bans** (no left turn, only straight on) | Never downloaded: the extract holds only area relations, no `type=restriction` | Every turn is allowed, for the sat-nav and for traffic |
| **Access limits** (destination only, delivery, permit, private) | 898 drivable ways, about 360 of them kept as open roads | Through routes on them, for everyone |
| **One-lane two-way roads** | `lanes=1` with no one-way tag | Two lanes at 4.1 m, so oncoming cars meet head-on |
| **Bus and taxi lanes, bus contraflow** | 440 ways; 155 one-way streets with a bus/taxi lane the other way | Ignored |
| **Speed limits** | 2305 ways, 1403 of them 30 km/h or less | 50 km/h everywhere, for traffic, the network and the good-driver reference |
| **Give way to the right** at junctions with no sign or signal (the Italian default) | (a rule, not data) | Whoever is due first goes |

**Veronelli in the raw data:** `highway=service, access=destination, lanes=1, maxspeed=30, taxi=yes, incline=down`.
That is a one-lane ramp, open only to traffic going there. The map makes it a 4.1 m two-way through street, and
cars and the sat-nav use it as a shortcut.

**Via Turati near Repubblica:** mapped as one-way streets with a bus/taxi lane the other way and tram tracks, beside
two-way sections. The map keeps only one-way or two-way. The exact fault at the jam spot is not traced yet.

**What follows:**
- **Many standoffs and crashes are meetings real rules would prevent:**
  - two cars on a one-lane ramp;
  - turns that are banned in Milan, crossing flows at junctions. Half the car crashes happen while turning.
- **And the world has no way out:** nobody reverses, so a nose-to-nose meeting stands until the stall rule fires.
