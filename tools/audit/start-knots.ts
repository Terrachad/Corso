// @ts-nocheck — Does traffic lock up round the network's car just after the start? Runs the app's world headless as
// the app starts it (src/main.ts startWorld: setupLikeApp, 130 cars in the 540 m bubble, 10 trams 180 m apart, two
// route searches a step) for the first SECONDS and measures the traffic within R m of the network's car:
//   - the share of its car-time standing 30, 60 and 120 s or more in a row, and how many cars did;
//   - wait rings: every half second each car's wait (its blocker; a standing tram's, Trams.waitOnOf) is followed, and
//     a wait that comes back to itself is a ring (a knot: nobody in it can move until someone gives way). Rings are
//     told apart by their members, and the longest a car within R m stayed in one, without a break, is kept;
//   - how the cars came on the road (put down at the start, or arriving later): in a junction's box, on tram tracks,
//     short of a body standing in their lane; for all of them, and for those that were ever in a ring.
//   npx tsx tools/audit/start-knots.ts <start> [seeds] [seconds]        (one JSON line a seed, then the sums)
//   start: app       the plain app: the Castello to the Duomo
//          next      ?v=next as it opens: the same, then the car put on the bastione (main.ts HERO_START)
//          nextb     ?v=next, then sent to Piazzale Biancamano at once (the reported frame)
//          bianca    begun on Via Legnano just short of Piazzale Biancamano, to the Porta Garibaldi
//   env: SHOW=1 prints every ring as it is first seen, R=150 (m), BRAIN=public/brains/milano.json
import { readFileSync } from 'node:fs';
import { setPriority, constants } from 'node:os';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { PARKED_IDS } from '../../src/sim/parking';

try { setPriority(0, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed */ }
const START = process.argv[2] ?? 'app';
const SEEDS = (process.argv[3] ?? '1,2,3,4,5,6,7,8').split(',').map(Number);
const SECONDS = Number(process.argv[4] ?? 180);
const R = Number(process.env.R ?? 150);
const SHOW = process.env.SHOW === '1';
const TRAM_IDS = 16_000_000;
const HERO_START = [-634, -1160, -0.23, 0.97];

const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const bj = JSON.parse(readFileSync(process.env.BRAIN ?? 'public/brains/milano.json', 'utf8')).brain;
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const byName = (s) => lm.find((l) => l.label.includes(s));
const r1 = (v) => Math.round(v * 10) / 10;
const add = (o, k, v = 1) => { o[k] = (o[k] ?? 0) + v; };

const sum = { seeds: 0, carT: 0, s30: 0, s60: 0, s120: 0, cars30: 0, cars60: 0, cars120: 0, seeds60: 0, seeds120: 0, heroStill60: 0, heroStillMax: 0, rings: 0, ringsTram: 0, ringsHero: 0, ring10: 0, ring30: 0, ring60: 0, ringMax: 0, spawns: {}, ringCars: {} };

for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  if (w.trams) w.trams.headway = 180;
  w.traffic.planBudget = 2;
  const T = w.traffic, S = w.streets, sig = w.signals;
  // how each car came on the road: when, where, and what was round it
  const born = new Map(), spawns = {};
  const spawn0 = T.spawn;
  T.spawn = function (c, fx, fy, obstacles, far) {
    spawn0.call(this, c, fx, fy, obstacles, far);
    if (!c.active) return;
    const p = placeOf(c, obstacles);
    born.set(c.id, { t: w.time, far, ...p });
    add(spawns, 'all');
    if (p.box) add(spawns, 'box');
    if (p.track) add(spawns, 'track');
    if (p.queue) add(spawns, 'queue');
  };
  function placeOf(c, obstacles) {
    // in a junction's box: within 7 m of a node where three or more streets meet
    let box = false;
    const n = S.nearest(c.x, c.y, 12);
    if (n >= 0 && sig.degree[n] >= 3 && Math.hypot(S.x[n] - c.x, S.y[n] - c.y) < 7) box = true;
    const track = !!(T.onTrack && T.onTrack(c.x, c.y));
    // short of a body standing (or crawling) in its lane within 30 m
    let queue = 0;
    const hx = Math.cos(c.h), hy = Math.sin(c.h);
    obstacles.near(c.x + hx * 15, c.y + hy * 15, 18, (b) => {
      if (b.id === c.id || (b.id >= PARKED_IDS && b.id < TRAM_IDS) || b.v > 1) return;
      const dx = b.x - c.x, dy = b.y - c.y, ahead = dx * hx + dy * hy;
      if (ahead > 0 && ahead < 30 && Math.abs(-dx * hy + dy * hx) < 2) queue = queue ? Math.min(queue, ahead) : ahead;
    });
    return { x: r1(c.x), y: r1(c.y), box, track, queue: r1(queue), v: r1(c.v) };
  }
  if (START === 'bianca') {
    w.begin({ x: -683, y: -800, label: 'Via Legnano' }, byName('Porta Garibaldi'));
  } else {
    w.begin(byName('Castello'), byName('Duomo'));
    if (START === 'next' || START === 'nextb') {
      w.placeHero(HERO_START[0], HERO_START[1], HERO_START[2], HERO_START[3]);
      // (A/B: RESCATTER=1 scatters the traffic round the new place, as begin does)
      // (the world puts the traffic down round the new place itself since 2026-12-11; RESCATTER=0 does not)
      if (START === 'nextb') {
        const n = S.nearest(-690, -850, 60);
        w.goTo({ x: S.x[n], y: S.y[n], label: 'Piazzale Biancamano' });
      }
    }
  }
  const t0 = w.time;
  const byId = new Map(T.cars.map((c) => [c.id, c]));
  let carT = 0, s30 = 0, s60 = 0, s120 = 0, heroStillMax = 0;
  const reached = { 30: new Set(), 60: new Set(), 120: new Set() };
  const rings = new Map(); // member key -> { first, last, tram, hero, at }
  const inRing = new Map(); // car id -> seconds in a ring without a break
  const ringCars = new Set();
  let ringMax = 0;
  const steps = Math.round(SECONDS / STEP);
  const every = Math.round(0.5 / STEP);
  for (let k = 0; k < steps; k++) {
    w.step(STEP);
    const h = w.hero;
    heroStillMax = Math.max(heroStillMax, h.still ?? 0);
    for (const c of T.cars) {
      if (!c.active || Math.hypot(c.x - h.x, c.y - h.y) > R) continue;
      carT += STEP;
      if (c.stuck >= 30) { s30 += STEP; reached[30].add(c.id); }
      if (c.stuck >= 60) { s60 += STEP; reached[60].add(c.id); }
      if (c.stuck >= 120) { s120 += STEP; reached[120].add(c.id); }
    }
    if (k % every) continue;
    // the waits: car -> its blocker; a standing tram (any of its bodies) -> what it waits on; the network's car -> what
    // it stands behind (Traffic.heroLead)
    const next = (id) => {
      if (id < 1_000_000) return T.heroLead || 0;
      if (id >= TRAM_IDS) { const t = T.tramWaitOn ? T.tramWaitOn(id) : 0; return t; }
      if (id >= PARKED_IDS) return 0;
      const o = byId.get(id);
      return o && o.active ? o.blocker : 0;
    };
    // (a tram is one member whichever body is named: its first body's id)
    const tramOf = (id) => (id >= TRAM_IDS ? Math.floor(id / 16) * 16 : id);
    const nowIn = new Set();
    for (const c of T.cars) {
      if (!c.active || !c.blocker || nowIn.has(c.id)) continue;
      const path = [c.id], pos = new Map([[c.id, 0]]);
      let x = c.blocker;
      for (let n = 0; n < 60 && x; n++) {
        const key = tramOf(x);
        if (pos.has(key)) {
          const loop = path.slice(pos.get(key));
          const id = [...loop].sort((a, b) => a - b).join(',');
          // in view: a member within R of the network's car
          const view = loop.some((m) => { const o = m >= TRAM_IDS ? null : m < 1_000_000 ? h : byId.get(m); return o && Math.hypot(o.x - h.x, o.y - h.y) <= R; });
          if (!view) break;
          for (const m of loop) if (m >= 1_000_000 && m < PARKED_IDS) nowIn.add(m);
          let r = rings.get(id);
          if (!r) {
            const at = byId.get(loop.find((m) => m >= 1_000_000 && m < PARKED_IDS));
            r = { first: w.time - t0, last: 0, tram: loop.some((m) => m >= TRAM_IDS), hero: loop.some((m) => m < 1_000_000), at: at ? [r1(at.x), r1(at.y)] : null, n: loop.length };
            rings.set(id, r);
            if (SHOW) console.log(JSON.stringify({ seed, t: r1(w.time - t0), ring: loop.map((m) => {
              if (m >= TRAM_IDS) return { tram: m, waitsOn: next(m) };
              if (m < 1_000_000) return { hero: m, still: r1(h.still) };
              const o = byId.get(m), b = born.get(m);
              const how = o.boxWait ? 'box' : o.blocker === o.cBlocker ? 'pred' : o.soft ? 'soft' : 'lead';
              return { car: m, x: r1(o.x), y: r1(o.y), hdeg: Math.round(o.h * 57.3), v: r1(o.v), stuck: r1(o.stuck), how, on: o.blocker, track: !!(T.onTrack && T.onTrack(o.x, o.y)), pass: r1(o.passFor), ignore: o.ignore, giveWay: r1(o.giveWayFor), born: b ? { ago: r1(w.time - b.t), far: b.far, box: b.box, track: b.track, queue: b.queue, d: r1(Math.hypot(o.x - b.x, o.y - b.y)) } : null };
            }) }));
          }
          r.last = w.time - t0;
          break;
        }
        pos.set(key, path.length); path.push(key);
        x = next(x);
      }
    }
    for (const id of [...inRing.keys()]) if (!nowIn.has(id)) inRing.delete(id);
    for (const id of nowIn) {
      const a = (inRing.get(id) ?? 0) + 0.5;
      inRing.set(id, a); ringCars.add(id);
      if (a > ringMax) ringMax = a;
    }
  }
  // the cars ever in a ring: how they came on the road
  const rc = {};
  for (const id of ringCars) {
    const b = born.get(id);
    add(rc, 'all');
    if (!b) { add(rc, 'unknown'); continue; }
    if (b.box) add(rc, 'box');
    if (b.track) add(rc, 'track');
    if (b.queue) add(rc, 'queue');
    if (b.t - t0 < 5) add(rc, 'first 5 s');
  }
  const R_ = [...rings.values()];
  const row = {
    seed, start: START, carT: Math.round(carT), s30: r1((100 * s30) / carT), s60: r1((100 * s60) / carT), s120: r1((100 * s120) / carT),
    cars30: reached[30].size, cars60: reached[60].size, cars120: reached[120].size, heroStillMax: r1(heroStillMax),
    rings: R_.length, ringsTram: R_.filter((r) => r.tram).length, ringsHero: R_.filter((r) => r.hero).length, ringMax: r1(ringMax),
    longRings: R_.filter((r) => r.last - r.first >= 10).map((r) => ({ from: r1(r.first), to: r1(r.last), n: r.n, tram: r.tram, hero: r.hero, at: r.at })),
    spawns, ringCars: rc,
  };
  console.log(JSON.stringify(row));
  sum.seeds++; sum.carT += carT; sum.s30 += s30; sum.s60 += s60; sum.s120 += s120;
  sum.cars30 += reached[30].size; sum.cars60 += reached[60].size; sum.cars120 += reached[120].size;
  if (reached[60].size) sum.seeds60++;
  if (reached[120].size) sum.seeds120++;
  if (heroStillMax >= 60) sum.heroStill60++;
  sum.heroStillMax = Math.max(sum.heroStillMax, heroStillMax);
  sum.rings += R_.length; sum.ringsTram += row.ringsTram; sum.ringsHero += row.ringsHero;
  sum.ring10 += ringMax >= 10 ? 1 : 0; sum.ring30 += ringMax >= 30 ? 1 : 0; sum.ring60 += ringMax >= 60 ? 1 : 0;
  sum.ringMax = Math.max(sum.ringMax, ringMax);
  for (const [k, v] of Object.entries(spawns)) add(sum.spawns, k, v);
  for (const [k, v] of Object.entries(rc)) add(sum.ringCars, k, v);
}
console.log(`SUM ${START}${process.env.RESCATTER === '0' ? ' RESCATTER=0' : ''} seeds ${SEEDS.join(',')} ${SECONDS} s: ` + JSON.stringify({ ...sum, s30: r1((100 * sum.s30) / sum.carT), s60: r1((100 * sum.s60) / sum.carT), s120: r1((100 * sum.s120) / sum.carT), carT: Math.round(sum.carT), heroStillMax: r1(sum.heroStillMax), ringMax: r1(sum.ringMax) }));
