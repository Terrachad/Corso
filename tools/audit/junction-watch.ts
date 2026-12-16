// @ts-nocheck — How a junction's traffic gets on with its trams and its lights, watched from a fixed point: the app's
// world (setupLikeApp, 130 cars, 10 trams 180 m apart, two route searches a step) with the traffic, the trams and the
// parked cars living round the junction instead of round the network's car, which is left out (World.step without
// it: as if the camera stood over the junction). Every half second, within R m of the junction:
//   - rings of waits (each car's blocker, a standing tram's through Trams.waitOnOf), told apart by their members, and
//     the longest any car stayed in one without a break;
//   - the share of the cars' time standing 30, 60 and 120 s or more in a row;
//   - every standing tram, by what holds it: a red light, a junction it cannot clear (Trams.boxAhead), a car, a tram,
//     a stop, the end of its line;
//   - the cars standing 30 s or more, by what holds them (light, tram, ring, a car that waits on something else);
//   - the longest a car stood at its stop line held by it without a break (a red light's wait, redMax).
//   npx tsx tools/audit/junction-watch.ts <spot|x,y> [minutes] [seeds]    spots: biancamano, ancona
//   env: R=60 (m), SHOW=1 prints each ring of 20 s or more once; ROOTS=1 prints, per seed, what the cars standing 120 s
//   or more stand for in the end (their waits followed to a ring, a light, a tram, a car held by no one), in car-seconds
import { readFileSync } from 'node:fs';
import { setPriority, constants } from 'node:os';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';

try { setPriority(0, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed */ }
const SPOTS = { biancamano: [-705, -845], ancona: [-1112, 445] };
const spot = process.argv[2] ?? 'biancamano';
const [X, Y] = SPOTS[spot] ?? spot.split(',').map(Number);
const MIN = Number(process.argv[3] ?? 10);
const SEEDS = (process.argv[4] ?? '1,2,3,4').split(',').map(Number);
const R = Number(process.env.R ?? 60);
const TRAM_IDS = 16_000_000, PARKED_IDS = 8_000_000;
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const r1 = (v) => Math.round(v * 10) / 10;
const add = (o, k, v) => { o[k] = (o[k] ?? 0) + v; };

const sum = { carT: 0, s30: 0, s60: 0, s120: 0, rings: 0, ringsTram: 0, ringMax: 0, ring30: 0, redMax: 0, tramT: 0, tramStand: {}, carStand: {} };
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, new Brain(), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  if (w.trams) w.trams.headway = 180;
  const T = w.traffic, tr = w.trams, O = w.obstacles;
  T.planBudget = 2;
  // the traffic put down round the junction (the network's car is not on the road: no route, never added)
  O.clear();
  T.scatter(X, Y, O);
  const byId = new Map(T.cars.map((c) => [c.id, c]));
  const step = () => {
    w.signals.update(STEP);
    O.clear();
    for (const c of T.cars) if (c.active) O.add(c);
    if (w.parked) w.parked.addNear(O, X, Y, 140);
    if (tr) { tr.addTo(O); tr.update(STEP, X, Y, O); }
    T.update(STEP, X, Y, O);
    (w as any).clock += STEP;
  };
  const next = (id) => (id >= TRAM_IDS ? (T.tramWaitOn ? T.tramWaitOn(id) : 0) : id >= PARKED_IDS || id < 1_000_000 ? 0 : byId.get(id)?.active ? byId.get(id).blocker : 0);
  const tramOf = (id) => (id >= TRAM_IDS ? Math.floor(id / 16) * 16 : id);
  const rings = new Map(), inRing = new Map();
  let carT = 0, s30 = 0, s60 = 0, s120 = 0, ringMax = 0, tramT = 0, redMax = 0;
  const atLineFor = new Map();
  const tramStand = {}, carStand = {}, roots = {}, shownRoots = new Set();
  // (ROOTS=1) where the waits of a car end: a ring, or the last car or tram and why it stands (rounded place)
  const rootOf = (c) => {
    const seen = new Map();
    let x = c.id;
    for (let n = 0; n < 80 && x; n++) {
      const key = tramOf(x);
      if (seen.has(key)) {
        const loop = [...seen.keys()].slice(seen.get(key));
        const cars = loop.filter((m) => m >= 1_000_000 && m < PARKED_IDS).map((m) => byId.get(m));
        const mx = cars.reduce((a, o) => a + o.x, 0) / Math.max(1, cars.length), my = cars.reduce((a, o) => a + o.y, 0) / Math.max(1, cars.length);
        // (SHOW=1: each such ring once, as the rings near the junction are)
        const id = [...loop].sort((a, b) => a - b).join(',');
        if (process.env.SHOW === '1' && !shownRoots.has(id)) {
          shownRoots.add(id);
          console.log(JSON.stringify({ seed, t: r1(w.time), rootRing: loop.map((m) => m >= TRAM_IDS ? (() => { const t = tr.trams[Math.floor(m / 16) - 1_000_000]; return { tram: m, on: next(m), x: r1(t.bodies[0].x), y: r1(t.bodies[0].y), h: Math.round(t.bodies[0].h * 57.3), red: r1(Math.min(99, tr.lightAhead(t))) }; })() : (() => { const o = byId.get(m); return { car: m, x: r1(o.x), y: r1(o.y), h: Math.round(o.h * 57.3), stuck: r1(o.stuck), on: o.blocker, box: o.boxWait, soft: o.soft, line: o.atLine, room: r1(o.roomLeft), gap: r1(o.gap) }; })()) }));
        }
        return `ring${loop.some((m) => m >= TRAM_IDS) ? '+tram' : ''} @${Math.round(mx / 10) * 10},${Math.round(my / 10) * 10}`;
      }
      seen.set(key, n);
      if (x >= TRAM_IDS) {
        const t = tr.trams[Math.floor(x / 16) - 1_000_000];
        const nx = next(x);
        if (!nx) { const f = t.bodies[0]; return `tram ${t.dwell > 0 ? 'at a stop' : tr.lightAhead(t) < 3 ? 'at a red' : 'held'} @${Math.round(f.x / 10) * 10},${Math.round(f.y / 10) * 10}`; }
        x = nx; continue;
      }
      if (x < 1_000_000) return 'network car';
      if (x >= PARKED_IDS) return 'parked car';
      const o = byId.get(x);
      if (!o || !o.active) return 'gone';
      if (!o.blocker) return `car ${o.atLine ? 'at its line' : o.car.v > 0.3 ? 'moving' : 'held (gap ' + Math.round(o.gap) + ')'} @${Math.round(o.x / 10) * 10},${Math.round(o.y / 10) * 10}`;
      x = o.blocker;
    }
    return 'long chain';
  };
  const steps = Math.round((MIN * 60) / STEP), every = Math.round(0.5 / STEP);
  for (let k = 0; k < steps; k++) {
    step();
    if (k % every) continue;
    const dtS = every * STEP;
    // rings
    const now = new Set(), ringOf = new Map();
    for (const c of T.cars) {
      if (!c.active || !c.blocker || now.has(c.id)) continue;
      const path = [c.id], pos = new Map([[c.id, 0]]);
      let x = c.blocker;
      for (let n = 0; n < 60 && x; n++) {
        const key = tramOf(x);
        if (pos.has(key)) {
          const loop = path.slice(pos.get(key));
          const cars = loop.filter((m) => m >= 1_000_000 && m < PARKED_IDS).map((m) => byId.get(m));
          if (!cars.some((o) => Math.hypot(o.x - X, o.y - Y) <= R)) break;
          const id = [...loop].sort((a, b) => a - b).join(',');
          for (const o of cars) { now.add(o.id); ringOf.set(o.id, id); }
          let r = rings.get(id);
          if (!r) { r = { first: w.time, last: w.time, tram: loop.some((m) => m >= TRAM_IDS), n: loop.length }; rings.set(id, r); }
          r.last = w.time;
          if (process.env.SHOW === '1' && !r.shown && r.last - r.first >= 20) {
            r.shown = true;
            console.log(JSON.stringify({ seed, t: r1(w.time), ring: loop.map((m) => m >= TRAM_IDS ? { tram: m, on: next(m) } : (() => { const o = byId.get(m); return { car: m, x: r1(o.x), y: r1(o.y), h: Math.round(o.h * 57.3), stuck: r1(o.stuck), on: o.blocker, box: o.boxWait, soft: o.soft, room: r1(o.roomLeft), giveWay: r1(o.giveWayFor), pass: r1(o.passFor) }; })()) }));
          }
          break;
        }
        pos.set(key, path.length); path.push(key);
        x = next(x);
      }
    }
    for (const id of [...inRing.keys()]) if (!now.has(id)) inRing.delete(id);
    for (const id of now) { const a = (inRing.get(id) ?? 0) + dtS; inRing.set(id, a); if (a > ringMax) ringMax = a; }
    // the cars round the junction
    for (const c of T.cars) {
      if (!c.active || Math.hypot(c.x - X, c.y - Y) > R) continue;
      carT += dtS;
      if (c.atLine && c.v < 0.3) { const a = (atLineFor.get(c.id) ?? 0) + dtS; atLineFor.set(c.id, a); if (a > redMax) redMax = a; } else atLineFor.delete(c.id);
      if (c.stuck >= 30) s30 += dtS;
      if (c.stuck >= 60) s60 += dtS;
      if (c.stuck >= 120) { s120 += dtS; if (process.env.ROOTS === '1') add(roots, rootOf(c), dtS); }
      if (c.stuck >= 30) {
        const b = c.blocker;
        const why = now.has(c.id) ? 'ring' : !b ? (c.atLine ? 'light' : 'nothing') : b >= TRAM_IDS ? 'tram' : b >= PARKED_IDS ? 'parked car' : b < 1_000_000 ? 'network car' : c.boxWait ? 'box' : 'a car';
        add(carStand, why, dtS);
      }
    }
    // (SHOW=1: each car standing 90 s, once, with its waits to where they end)
    if (process.env.SHOW === '1') for (const c of T.cars) {
      if (!c.active || c.stuck < 90 || c.shown90 || Math.hypot(c.x - X, c.y - Y) > R) continue;
      c.shown90 = true;
      const chain = [];
      let x = c.id;
      for (let n = 0; n < 12 && x; n++) {
        if (x >= TRAM_IDS) { const t = tr.trams[Math.floor(x / 16) - 1_000_000]; chain.push({ tram: x, v: r1(t.v), dwell: r1(t.dwell), waitOn: t.waitOn, red: r1(Math.min(99, tr.lightAhead(t))), x: r1(t.bodies[0].x), y: r1(t.bodies[0].y) }); x = next(x); continue; }
        if (x < 1_000_000 || x >= PARKED_IDS) { chain.push({ other: x }); break; }
        const o = byId.get(x);
        chain.push({ car: x, x: r1(o.x), y: r1(o.y), h: Math.round(o.h * 57.3), stuck: r1(o.stuck), on: o.blocker, box: o.boxWait, soft: o.soft, line: o.atLine, room: r1(o.roomLeft), gap: r1(o.gap) });
        x = o.blocker;
      }
      console.log(JSON.stringify({ seed, t: r1(w.time), stood90: chain }));
    }
    // the trams round it
    if (tr) for (const t of tr.trams) {
      if (!t.active || !t.modules.some((q) => Math.hypot(q.x - X, q.y - Y) <= R)) continue;
      tramT += dtS;
      if (t.v >= 0.2) continue;
      const why = t.dwell > 0 ? 'stop' : t.waitOn >= TRAM_IDS ? 'tram' : t.waitOn ? (now.has(t.waitOn) ? 'car in a ring' : 'car') : tr.lightAhead(t) < 3 ? 'red light' : 'other (box, headway, end)';
      add(tramStand, why, dtS);
    }
  }
  const R_ = [...rings.values()];
  const row = { seed, spot, min: MIN, carT: Math.round(carT), s30: r1((100 * s30) / carT), s60: r1((100 * s60) / carT), s120: r1((100 * s120) / carT), rings: R_.length, ringsTram: R_.filter((r) => r.tram).length, ringMax: r1(ringMax), ring30: R_.filter((r) => r.last - r.first >= 30).length, redMax: r1(redMax), tramT: Math.round(tramT), tramStand: Object.fromEntries(Object.entries(tramStand).map(([k, v]) => [k, Math.round(v)])), carStand: Object.fromEntries(Object.entries(carStand).map(([k, v]) => [k, Math.round(v)])) };
  console.log(JSON.stringify(row));
  if (process.env.ROOTS === '1') console.log(JSON.stringify({ seed, roots: Object.fromEntries(Object.entries(roots).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => [k, Math.round(v)])) }));
  sum.redMax = Math.max(sum.redMax, redMax);
  sum.carT += carT; sum.s30 += s30; sum.s60 += s60; sum.s120 += s120; sum.rings += R_.length; sum.ringsTram += row.ringsTram; sum.ringMax = Math.max(sum.ringMax, ringMax); sum.ring30 += row.ring30; sum.tramT += tramT;
  for (const [k, v] of Object.entries(tramStand)) add(sum.tramStand, k, Math.round(v));
  for (const [k, v] of Object.entries(carStand)) add(sum.carStand, k, Math.round(v));
}
console.log(`SUM ${spot} ${MIN} min seeds ${SEEDS.join(',')}: ` + JSON.stringify({ ...sum, carT: Math.round(sum.carT), s30: r1((100 * sum.s30) / sum.carT), s60: r1((100 * sum.s60) / sum.carT), s120: r1((100 * sum.s120) / sum.carT), ringMax: r1(sum.ringMax), redMax: r1(sum.redMax), tramT: Math.round(sum.tramT) }));
