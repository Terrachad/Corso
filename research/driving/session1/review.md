# Session 1, the 12 h review

2026-12-08. Session 1 (stage A) trained for 12.1 h, 272 generations from g288. It was then paused, and all work was
stopped at the owner's request. This page is the review that PLAN.md 5.2–5.3 asks for, built from what finished.

**What finished:**

- the held-out selection set: 768 whole-map trips, plus the four robustness sweeps, for all three candidates and g288;
- the app-world selection set, 48 h of driving (192 drives × 15 min), for g288 and cand1, and for cand2 (191 of 192
  drives).

**What did not finish:**

- cand3's 48 h of app driving: not started;
- cand2's last drive (seed 392).

The details and every number are in `review/verdict.md`, `review/audit-app.md` and `review/audit-trips.md`.

## The verdict

**Smoother, not yet safer: no candidate replaces g288, and none goes on the link.** By the plan's rules, the first one
fires: *back to planning*. The best candidate, cand2, is worse than g288 on two measures: incidents an hour and clean
arrivals. The cause is narrow and found (below), so "back to planning" here means a small fix to the score, not a new
approach.

## Gates: the best candidate (cand2) against g288

**App world** (48 h each, the same drives for both):

| Measure | cand2 | g288 | Verdict |
|---|---|---|---|
| The driver's own incidents an hour | 7.2 (343) | 5.5 (262) | **Worse** (p = 0.0006) |
| … of which red lights | 93 | 22 | **Worse.** All 93 were creeps over the line below 2 m/s. |
| … without the red-light creeps | 250 | 240 | Level (p = 0.34) |
| Crashes into traffic cars | 141 | 113 | Worse (p = 0.045) |
| Crashes into trams | 51 | 72 | **Better** (p = 0.036) |
| Kerb | 58 | 44 | Level (p = 0.10) |
| Weaving (steering reversals a km) | 57 | 86 | **Better, −34%** |
| Stop-go (throttle reversals a km, moving) | 31.5 | 37 | Better, −15% |
| Swerves a km (over 6 m/s) | 64 | 104 | **Better, −39%** |
| Hanging back (m a km behind the good driver) | 216 | 225 | Level |
| Gap behind a standing car / headway | 7.4 m / 1.67 s | 7.0 m / 1.53 s | Level |
| Speed / standing | 20.9 km/h / 23% | 20.8 km/h / 23% | Level |

**Training world** (768 held-out trips, paired):

| Measure | cand2 | g288 | Verdict |
|---|---|---|---|
| Clean arrivals | 73.2% (±1.6) | 78.8% | **Worse**, mostly the red creeps. Without them: 78.1% against 80.3% (−2.2 ± 1.5, level). |
| Crashes a trip | 0.251 | 0.229 | Level (p = 0.20) |
| Robustness: rays ±10%, 15 or 45 cars | crashes 0.82–1.02 × nominal | 0.94–1.31 × | **Better:** cand2 passes all four; g288 rises to 1.31 × |

**The other candidates:**

- **cand1** is worse: 8.8 incidents an hour. It tailgates, under 0.8 s headway 36% of the time against g288's 12%,
  and it crashes 27% more on the trips.
- **cand3** has the fewest red creeps of the three on the trips (29; g288 18) but 26% more crashes, and kerb
  crashes 74 against 46. Its app-world drives were not run.

**Hard gates of the plan** (2.0 incidents an hour, weaving ≤ 50, stop-go ≤ 20, 90% clean arrivals): not yet passed
by any network, g288 included.

## How training went (from `train-log.txt`)

Rotating validation, 96 new trips every 10 generations:

| Generation | Weaving (g288) | Stop-go (g288) |
|---|---|---|
| 9 | 85 (84) | 36 |
| 99 | 65 (85) | 34 |
| 189 | 51 (81) | 30 |
| 269 | 53 (80) | 31 |

- **Weaving** improved steadily, then flattened over the last 80 generations.
- **Stop-go** fell only about 10%.
- **τ** (the weaving and stop-go limits) came down from 82/35 to 51/29.
- **The crash guard** never fired.
- **Probation** passed in about two thirds of generations, so the elites churned.

**Why the in-run figures looked safer than this review.** In training, crashes showed as level or about 20% better
than g288. Two reasons:

- the log's figure is the best hall-of-fame member of each round, judged on that round's own trips: a lucky pick;
- red lights were not in it.

The review's held-out trips and app drives are free of both.

## The incident audit: was it visible 1.5 s before?

| | g288 (262) | cand2 (343) |
|---|---|---|
| Visible to today's inputs | 86% | 92% |
| Visible only to the sensors planned for stage B (side and rear lidar, the track-crossing map) | 7% | 5% |
| Not visible to either | 7% | 3% |

- **Most crashes are avoidable with what the car already senses.** They are reaction mistakes, not blindness.
- **About half happen while turning** at a junction (a bend under 15 m).
- **Trams:** for g288, half come from the side and 8 of 72 from behind.
- **Cars:** nearly all are into the car ahead.
- **Red lights:** every one, for every network, is a slow creep past the stop line while waiting, not running a light
  at speed.
- **The training-world trips agree:** 77–84% visible now, 13–19% only to the new sensors (mostly the track map for
  trams), 3–5% not visible.

## What fires, and what it means concretely

The rule is "back to planning". The plan change is small and evidence-led, then session 2 (stage A again, at least
12 h) continues from session 1's saved population. That keeps the weaving gains. It needs the owner's approval to
start.

1. **Stop-go counted only above 2 m/s.** Today the limit punishes holding the brake while creeping at a line. Every
   red incident is a creep below 2 m/s.
2. **Red-light price 300 → 1000,** the same as a crash. A creep over the line looks like running a red.
3. **Close-call cost back on** (`RISK=8` a second under 0.7 s headway). It was off; cand1 learned to tailgate.
4. **Probation fix** (PLAN item 17): 24 paired trips and a 1 SE margin.
5. **The in-run log** shows the hall of fame's pooled figures with red lights, not each round's best.

The review is repeated at 12 h with the same tools. Stage B (sensors) waits until a candidate passes the ship gate.

## To finish the remaining runs later (finished seeds are skipped)

Check commit headroom ≥ 6 GB first. Then, from `D:\v.o-wt\portfolio-projects\milano-drive`:

```
LABEL=review-cand2 SEEDS=201-392 MIN=15 JOBS=11 BRAIN=research/driving/session1/cand-2.json node tools/drives.mjs run
LABEL=review-cand3 SEEDS=201-392 MIN=15 JOBS=11 BRAIN=research/driving/session1/cand-3.json node tools/drives.mjs run
npx tsx tools/audit/incidents.ts --report research/driving/session1/review/audit-app.md g288=data-raw/drives/review-g288 cand1=data-raw/drives/review-cand1 cand2=data-raw/drives/review-cand2 cand3=data-raw/drives/review-cand3
node tools/audit/gate.mjs research/driving/session1/review g288 cand1,cand2,cand3 review- research/driving/session1/train-log.txt
```

- **Time:** cand2 is 1 drive (about 1 min); cand3 is 192 drives (about 20 min on 11 jobs).
- **Alternative:** `bash research/driving/session1/review/run-drives.sh` does all four networks and skips every
  finished drive.
- **The held-out trips are complete;** there is no need to rerun them.
- **Training stays paused** (`.program-pause`). Do not start it without the owner's yes.

## Added 2026-12-09: cand3's app drives and the session 2 start

cand3's 48 h of app driving finished before session 2 started (all incidents, stalls in jams included):

| | g288 | cand2 | cand3 |
|---|---|---|---|
| Incidents an hour | 5.9 (285) | 7.9 (380) | 6.9 (330) |
| Red-light creeps | 22 | 94 | 35 |
| Into traffic cars | 113 | 141 | 111 |
| Into trams | 72 | 52 | 46 |
| Kerb | 44 | 59 | 81 |
| Weaving a km | 86 | 57 | 54 |

cand3 creeps far less than cand2 and hits cars no more than g288, but it hits the kerb nearly twice as often
(81 against 44, 67 of them while turning). The verdict stands: no candidate passes the ship gate. The audit
(`review/audit-app.md`) has cand3 too: 88% of its incidents were visible to today's inputs 1.5 s before.

Session 2 started from session 1's networks with the four fixes (research/driving/session2/score-check.md:
the switch changes counting only; red lights and close calls now cost; stop-go limits 26, floor 18 in the new count).
