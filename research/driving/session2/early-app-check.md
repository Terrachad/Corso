# Session 2, early app-world check (2026-12-09, during training)

**The network:** session 2's candidate as it stood at the pause (`cand-1.json`, written at generation 113, 5.88 h).
The frozen copy is `backup-gen113/cand-1.json`.

**The drives:** it drove 48 of the review drives in the app's world (seeds 201–248, 15 min each, 12 h in all).

**The comparison:** g288 and session 1's cand3 on the same seeds, from the session 1 review cache
(`data-raw/drives/review-*`; g288's subset is in `review-g288-201-248`).

**The world has not changed:** a re-run of g288 on seed 201 matched the cache exactly, apart from a diagnostic field
added since (`recheck-g288`).

Results are in `data-raw/drives/review2-cand1-g113/`.

| | g288 | Session 1 cand3 | Session 2 at the pause |
|---|---|---|---|
| Incidents an hour, all | 6.8 | 6.6 | 6.4 |
| Crashes into traffic cars | 43 | 28 | 26 |
| Crashes into trams | 20 | 6 | 12 |
| Kerb | 11 | 21 | 14 |
| Red lights (all slow creeps over the line) | 4 | 7 | 11 |
| Jams, nothing moving 90 s | 0 | 13 | 11 (5 drives) |
| Other long waits, parked car | 3 | 4 | 3 |
| Arrivals | 60 | 57 | 65 |
| Weaving (swerves a km) | 90 | 53 | 51 |
| Stop-go (throttle reversals a km) | 41.5 | 36.7 | 32.8 |
| Hanging back (m a km) | 226 | 249 | 252 |

**None of the incident differences is significant on 48 drives:**
- **Paired over drives:** all incidents −0.08 ± 0.29 a drive against g288, −0.04 ± 0.28 against cand3.
- **Exact test against g288:** car crashes 26 vs 43, p = 0.05; trams 12 vs 20, p = 0.22; red lights 11 vs 4, p = 0.12.

**These seeds are hard for g288 on cars.** It crashed into 43 cars here, against about 28 per 48 drives over all 192
(113 in total).

## Reading

- **Where it stands:** about where session 1's best (cand3) was in the app world, and level with g288 on all
  incidents. It is just as smooth as cand3, with a bit less stop-go, a few more arrivals and fewer kerb hits.
- **Red creeps:** 11 here, scaling to about 44 in 192 drives. That is worse than cand3's 35, despite red lights now
  costing as much as a crash in training. Every one is a slow creep over the line (0.5–1.3 m/s), 7 of them while
  turning.
- **Jams are inherited, not new:**
  - g288 had 14 in 192 drives (none on these seeds);
  - session 1's candidates had 24–44;
  - session 2 has 11 here, which scales to about the same as cand3.

  Each jam repeats every ~100 s in place. Whether the hero causes them (stopped in a junction box) or only waits in
  them is not yet known.
- **Not shippable:** the goal is under 2 incidents an hour.

Training continues to the 12 h review. The review repeats this on all 192 drives with the review tools
(`tools/audit/incidents.ts`, `tools/audit/gate.mjs`). Its first questions are the red creep, which the red-light
price has not fixed, and the jams.
