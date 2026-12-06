# Networks driven in the app world

tools/audit/viewer.ts, 8 drives of 10 min (seeds 21-28), 130 cars within 540 m, 10 trams, parked cars, actuated lights, unless the World column says otherwise. About 12 incidents per network, so each cause row holds only 1-3 events.

| Network | Run | Inputs | World | km/h | Arrivals/h | Incidents/h | Incidents by cause | Steering reversals/km | Throttle reversals/km | Standing % | Behind good driver m/km | Lane offset m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| App default (milano.json) | g24 s6042, 11-26, corridor run | 19 | default world | 20.7 | 4.5 | 9.1 | crash: traffic car 8.3, crash: tram 0.8 | 117.0 | 67.0 | 20.3 | 488.0 | 0.17 |
| g288 "the original" | s5160 night run 11-24/25 | 17 | default world | 21.6 | 5.3 | 3.9 | crash: kerb 0.8, stall: 90 s wait, traffic moving 0.8, crash: traffic car 2.3 | 83.0 | 38.3 | 22.6 | 233.8 | 0.20 |
| g288 | same | 17 | 14 cars, no trams (close to the world it was bred in) | 33.5 | 9.8 | 5.3 | crash: kerb 3.8, crash: traffic car 1.5 | 66.9 | 22.8 | 7.8 | 99.9 | 0.17 |
| g288 steering, scripted pedals | same | 17 | REF_PEDALS=1 | 19.8 | 3.0 | 5.4 | crash: traffic car 3.0, crash: kerb 0.8, stall: jam, nothing moving 0.8, crash: tram 0.8 | 86.0 | 13.6 | 23.0 | 39.8 | 0.19 |
| g36 (48/48) | s5170, 11-25, continued from g288 line | 17 | default world | 21.5 | 5.3 | 8.3 | crash: traffic car 6.0, red 1.5, crash: tram 0.8 | 76.6 | 44.2 | 21.8 | 226.8 | 0.18 |
| g16 (47/48) | s5170, 11-25 | 17 | default world | 18.5 | 4.5 | 11.4 | crash: traffic car 6.8, crash: tram 3.0, red 0.8, stall: jam, nothing moving 0.8 | 87.0 | 53.4 | 27.3 | 283.6 | 0.22 |
| g3 (46/48) | s777, 11-24 | 17 | default world | 21.9 | 4.5 | 11.4 | crash: tram 5.3, crash: traffic car 5.3, red 0.8 | 93.3 | 48.0 | 17.9 | 189.4 | 0.19 |
| g652 (44/48) | s2027 long run, 11-24 | 17 | default world | 18.7 | 3.8 | 9.9 | crash: traffic car 3.8, crash: tram 3.8, stall: jam, nothing moving 0.8, stall: 90 s wait, traffic moving 1.5 | 65.9 | 34.2 | 30.6 | 222.6 | 0.17 |
| g20 (44/48) | s6041 "fair traffic", 11-26 | 17 | default world | 20.6 | 3.8 | 6.8 | crash: tram 1.5, crash: traffic car 5.3 | 121.8 | 50.5 | 19.2 | 387.0 | 0.18 |
| g624 (42/48) | s6200 896-gen plain GA, 11-26..28 | 19 | default world | 20.8 | 4.5 | 6.9 | crash: traffic car 5.3, crash: tram 0.8, red 0.8 | 130.6 | 49.1 | 22.3 | 402.2 | 0.35 |
| g728 (42/48) | s6200 896-gen plain GA, 11-26..28 | 19 | default world | 20.3 | 3.8 | 3.8 | crash: traffic car 3.8 | 123.1 | 43.8 | 26.4 | 420.2 | 0.39 |
| g264 run-best (47/48) | new run from scratch (v2), 11-29 | 27 | default world | 21.3 | 5.3 | 15.1 | red 6.0, crash: traffic car 4.5, crash: tram 3.0, crash: kerb 0.8, stall: clear road (network) 0.8 | 225.6 | 115.3 | 20.2 | 255.4 | 0.23 |
| g318 (47/48) | new run from scratch (v2) | 27 | default world | 18.4 | 3.8 | 9.2 | crash: traffic car 3.0, stall: clear road (network) 0.8, crash: kerb 2.3, crash: tram 0.8, red 2.3 | 150.8 | 153.5 | 30.2 | 387.6 | 0.27 |
| g509 (44/48 at g504) | new run, ES phase | 27 | default world | 18.1 | 3.0 | 11.6 | crash: traffic car 2.3, stall: hesitating behind traffic 0.8, crash: kerb 2.3, red 2.3, stall: 90 s wait, traffic moving 0.8, crash: tram 1.5, stall: clear road (network) 0.8, crash: parked car 0.8 | 138.7 | 158.5 | 29.0 | 358.4 | 0.31 |
| g318 steering, scripted pedals | new run | 27 | REF_PEDALS=1 | 20.6 | 3.8 | 16.5 | crash: kerb 13.5, crash: traffic car 3.0 | 142.9 | 15.9 | 19.5 | 35.1 | 0.27 |
| g318 | new run | 27 | 80 cars (lighter than training) | 23.6 | 5.3 | 9.0 | red 4.5, crash: kerb 3.0, crash: traffic car 1.5 | 118.6 | 109.3 | 19.1 | 264.9 | 0.26 |
| g318, inputs 19-26 cut | new run | 27->19 | default world | 23.2 | 6.0 | 70.6 | crash: traffic car 57.0, crash: kerb 3.8, red 5.3, crash: tram 4.5 | 126.4 | 107.6 | 18.4 | 230.5 | 0.25 |
| g318, inputs 17-26 cut | new run | 27->17 | default world | 20.9 | 4.5 | 23.4 | crash: traffic car 18.8, red 2.3, crash: tram 0.8, crash: kerb 1.5 | 125.9 | 119.1 | 21.4 | 238.1 | 0.28 |
