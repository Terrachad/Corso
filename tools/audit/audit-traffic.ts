// @ts-nocheck — diagnostic script written by the traffic audit; not part of the app
// Traffic audit: runs the World the way tools/soak.ts does (hero cruising between landmarks, traffic
// around it) and checks every active traffic car on every step for misbehaviour. Counts episodes
// (not steps), reports rates per car-km and example events. Touches nothing under src/ or public/.
//   npx tsx tools/audit/audit-traffic.ts [simMinutes=20] [seeds=1,2,3] [brain=public/brains/milano.json]
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { Obstacles, type Body } from '../../src/sim/obstacles';
import { Route } from '../../src/sim/route';
import { CAR } from '../../src/sim/vehicle';
import { StopTracker, StopKind } from '../../src/sim/signals';
import type { Surface } from '../../src/sim/surface';
import type { TrafficCar } from '../../src/sim/traffic';
import type { CityFile } from '../../src/city/data';

const MINUTES = Number(process.argv[2] ?? 20);
const SEEDS = (process.argv[3] ?? '1,2,3').split(',').map(Number);
const BRAIN = process.argv[4] ?? 'public/brains/milano.json';
const city: CityFile = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const brainJSON = JSON.parse(readFileSync(BRAIN, 'utf8')).brain;
const landmarks = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
// city.bounds = [minX, minY, maxX, maxY] in decimetres (verified against build-map.mjs:629)
const [BX0, BY0, BX1, BY1] = city.bounds.map((v) => v / 10);

// Same insets as Agent.onRoad (agent.ts:161-179): five footprint points, the front-centre last.
const HL = CAR.length / 2 - 0.15, HW = CAR.width / 2 - 0.1;
const CORNERS: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0]];
// Two-circle body model, copied from obstacles.ts (R, OFF are module-private there).
const OB_R = 1.05, OB_OFF = 1.15;
const TRAFFIC_ID0 = 1_000_000;

const TAU = Math.PI * 2;
const wrap = (a: number) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
const km = (m: number) => m / 1000;

interface Ev {
  type: string; seed: number; t: number; x: number; y: number; kmh: number;
  street: string; width: number; tags: string[]; note: string; extra: Record<string, number | string>;
}
const events = new Map<string, Ev[]>();
const tags = new Map<string, Map<string, number>>();
let seedNow = 0, timeNow = 0;
let carM = 0; // car-metres driven by active traffic cars (sum of v*dt)
let carSteps = 0;
let spawns = 0, initialSpawns = 0;
const spawnDistBuckets = new Map<string, number>();
const spawnReasons = new Map<string, number>();
let minutesRun = 0;

function log(type: string, e: Omit<Ev, 'type' | 'seed' | 't'>): Ev {
  const ev: Ev = { type, seed: seedNow, t: timeNow, ...e };
  let list = events.get(type);
  if (!list) { list = []; events.set(type, list); }
  list.push(ev);
  let tm = tags.get(type);
  if (!tm) { tm = new Map(); tags.set(type, tm); }
  for (const t of ev.tags) tm.set(t, (tm.get(t) ?? 0) + 1);
  return ev;
}

// ----------------------------------------------------------------- geometry helpers

/** Distance from (x,y) to the nearest drivable cell, searched out to 4.5 m. */
function roadDepth(surface: Surface, x: number, y: number): number {
  if (surface.isRoad(x, y)) return 0;
  for (let r = 0.5; r <= 4; r += 0.5) for (let a = 0; a < 16; a++) {
    const t = (a * Math.PI) / 8;
    if (surface.isRoad(x + Math.cos(t) * r, y + Math.sin(t) * r)) return r;
  }
  return 4.5;
}

/** Nearest street segment (brute force over the network's segments): road index, width, two-way, name. */
function streetAt(world: World, x: number, y: number) {
  const st = world.streets;
  let best = 0, bd = Infinity;
  for (let i = 0; i < st.segA.length; i++) {
    const a = st.segA[i], b = st.segB[i];
    const ax = st.x[a], ay = st.y[a], dx = st.x[b] - ax, dy = st.y[b] - ay;
    const ll = dx * dx + dy * dy || 1e-9;
    let t = ((x - ax) * dx + (y - ay) * dy) / ll;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + dx * t - x, qy = ay + dy * t - y;
    const d = qx * qx + qy * qy;
    if (d < bd) { bd = d; best = i; }
  }
  const road = st.segRoad[best];
  const nm = st.roadName[road];
  return { road, width: st.roadWidth[road], twoWay: st.roadTwoWay[road] === 1, name: nm >= 0 ? city.names[nm] : '(unnamed)' };
}

/** A route node with >=3 neighbours within 15 m (same rule as the brief). */
function junctionNear(world: World, x: number, y: number, route: Route | null | undefined): boolean {
  if (!route) return false;
  const st = world.streets, deg = world.signals.degree;
  for (const n of route.nodes) if (deg[n] >= 3 && Math.hypot(st.x[n] - x, st.y[n] - y) <= 15) return true;
  return false;
}

function headingAtS(route: Route, s: number): number {
  const p = { x: 0, y: 0 };
  const i = route.at(s, p, 0);
  const j = Math.min(route.size - 1, i + 1);
  return Math.atan2(route.y[j] - route.y[i], route.x[j] - route.x[i]);
}
/** Route heading change over the next 20 m of lane line, in degrees. */
function turnAhead20(route: Route, s: number): number {
  return Math.round((Math.abs(wrap(headingAtS(route, s + 20) - headingAtS(route, s))) * 180) / Math.PI);
}

/** True when the lane offset (0 on one-way or narrow streets, up to 1.8 m on wide two-way) changes by >0.5 m across the segments around route sample i. */
function laneStep(world: World, route: Route, i: number): boolean {
  const st = world.streets;
  let k = 0;
  while (k + 1 < route.nodeSample.length && route.nodeSample[k + 1] <= i) k++;
  const offs: number[] = [];
  for (let j = k - 1; j <= k + 1; j++) {
    if (j < 0 || j + 1 >= route.nodes.length) continue;
    const road = st.roadBetween(route.nodes[j], route.nodes[j + 1]);
    if (road < 0) continue;
    const w = st.roadWidth[road];
    offs.push(st.roadTwoWay[road] && w >= 5.5 ? Math.min(w * 0.2, 1.8) : 0);
  }
  return offs.length > 1 && Math.max(...offs) - Math.min(...offs) > 0.5;
}

/** True when any of Agent.onRoad's five footprint points is off asphalt for a car at (x,y) heading h. */
function footOff(surface: Surface, x: number, y: number, h: number): boolean {
  const cx = Math.cos(h), cy = Math.sin(h);
  for (const [l, w] of CORNERS) if (!surface.isRoad(x + cx * HL * l - cy * HW * w, y + cy * HL * l + cx * HW * w)) return true;
  return false;
}

/** Two-circle overlap, same test as Obstacles.overlapsImpl. */
function circlesOverlap(a: Body, b: Body): boolean {
  const ax = Math.cos(a.h) * OB_OFF, ay = Math.sin(a.h) * OB_OFF;
  const bx = Math.cos(b.h) * OB_OFF, by = Math.sin(b.h) * OB_OFF;
  for (let s = -1; s <= 1; s += 2) for (let t = -1; t <= 1; t += 2) {
    const dx = a.x + ax * s - (b.x + bx * t), dy = a.y + ay * s - (b.y + by * t);
    if (dx * dx + dy * dy < 4 * OB_R * OB_R * 0.81) return true;
  }
  return false;
}

// ----------------------------------------------------------------- per-car memory

interface Mem {
  route: Route | null;
  tracker: StopTracker;
  idx: number;
  px: number; py: number; ph: number;
  // state at the end of the previous step, used to label the next respawn
  prevActive: boolean; prevRemaining: number; prevDist: number; seeded: boolean;
  still: number; stillLogged: boolean;
  latRun: number; latLogged: boolean;
  off: Ev | null;
  away: number; awayLogged: boolean;
  outside: boolean;
  spawnT: number;
  stuckEv: Ev | null;
}

function newMem(): Mem {
  return {
    route: null, tracker: new StopTracker(), idx: 0, px: 0, py: 0, ph: 0,
    prevActive: false, prevRemaining: 0, prevDist: 0, seeded: false,
    still: 0, stillLogged: false, latRun: 0, latLogged: false, off: null,
    away: 0, awayLogged: false, outside: false, spawnT: -1e9, stuckEv: null,
  };
}

/** Mirrors drive()'s cone: nearest car ahead in the heading-aligned cone, and any oncoming one. */
function scanCone(world: World, c: TrafficCar) {
  const fx = Math.cos(c.h), fy = Math.sin(c.h);
  let lead: { id: number; dist: number; v: number } | null = null;
  let opp: { id: number; dist: number; v: number } | null = null;
  world.obstacles.near(c.x + fx * 20, c.y + fy * 20, 24, (b) => {
    if (b.id === c.id) return;
    const dx = b.x - c.x, dy = b.y - c.y;
    const ahead = dx * fx + dy * fy;
    if (ahead <= 0 || ahead > 45) return;
    const side = Math.abs(-dx * fy + dy * fx);
    const same = Math.cos(b.h - c.h);
    if (side > (same > 0.6 ? 2.4 : 3.2)) return;
    const g = ahead - CAR.length;
    if (same > 0.6) { if (!lead || g < lead.dist) lead = { id: b.id, dist: g, v: b.v }; }
    else if (!opp || g < opp.dist) opp = { id: b.id, dist: g, v: b.v };
  });
  return { lead, opp };
}

// ----------------------------------------------------------------- the run

function runSeed(seed: number) {
  seedNow = seed;
  const brain = Brain.fromJSON(brainJSON)!;
  const world = new World(city.graph, city.asphalt, city.furniture, city.names, brain, landmarks, seed, city.bounds.map((v) => v / 10));
  const start = landmarks.find((l) => l.label.includes('Castello'))!;
  const first = landmarks.find((l) => l.label.includes('Duomo'))!;
  world.begin(start, first);
  const hero = world.hero;
  const cars = world.traffic.cars;
  const mems = new Map<TrafficCar, Mem>();
  const prevPairs = new Set<string>();
  const sig = world.signals;
  const surface = world.surface;
  const proj = { s: 0, lat: 0, i: 0 };
  const steps = Math.round((MINUTES * 60) / STEP);
  const obs = new Obstacles();

  for (let k = 0; k < steps; k++) {
    world.step(STEP);
    timeNow = world.time;
    // rebuild our own spatial hash from post-step positions (the world's hash holds pre-step poses)
    obs.clear();
    obs.add(hero as unknown as Body);
    for (const c of cars) if (c.active) obs.add(c);

    const heroDist = (c: TrafficCar) => Math.hypot(c.x - hero.x, c.y - hero.y);

    for (const c of cars) {
      let m = mems.get(c);
      if (!m) { m = newMem(); mems.set(c, m); }

      // ---- respawn detection first (route identity), before any per-step check
      if (!c.active) {
        m.prevActive = false;
        continue;
      }
      if (c.route !== m.route) {
        const initial = !m.seeded;
        m.seeded = true;
        const reason = initial ? 'initial scatter'
          : !m.prevActive ? 'retired / cleared'
          : m.prevRemaining < 4 ? 'route finished'
          : m.prevDist > 702 ? 'left bubble' : 'other';
        const dist = heroDist(c);
        const ang = Math.abs(wrap(Math.atan2(c.y - hero.y, c.x - hero.x) - hero.h));
        if (!initial) {
          spawns++;
          spawnReasons.set(reason, (spawnReasons.get(reason) ?? 0) + 1);
          const bucket = dist < 40 ? "<40 m" : dist < 140 ? "40-140 m" : dist < 300 ? "140-300 m" : "300+ m";
          spawnDistBuckets.set(bucket, (spawnDistBuckets.get(bucket) ?? 0) + 1);
          if (dist <= 40) {
            const front = ang <= Math.PI / 3;
            const st = streetAt(world, c.x, c.y);
            log('spawn within 40 m of hero', { x: c.x, y: c.y, kmh: Math.round(c.v * 3.6), street: st.name, width: st.width,
              tags: [front ? 'in front (±60°)' : 'behind/side', `dist ${dist.toFixed(0)} m`, reason],
              note: `spawned ${dist.toFixed(1)} m from hero, reason=${reason}`, extra: { distToHero: +dist.toFixed(1), bearingDeg: Math.round((ang * 180) / Math.PI) } });
          }
        } else initialSpawns++;

        // place the new episode's state
        const route = c.route;
        m.route = route;
        m.tracker = new StopTracker();
        m.idx = route.nearestSample(c.x, c.y);
        route.project(c.x, c.y, m.idx, proj);
        m.idx = proj.i;
        m.tracker.reset(sig.stopsFor(route), proj.s + 3); // same as traffic.ts:63 (s + 3)
        if (m.stuckEv) { m.stuckEv.extra.durationS = +m.still.toFixed(1); m.stuckEv = null; }
        m.still = 0; m.stillLogged = false; m.latRun = 0; m.latLogged = false; m.off = null; m.away = 0; m.awayLogged = false;
        m.outside = false; m.spawnT = timeNow;
        // lane line on the drivable asphalt? (every 2nd sample, once per route)
        if (!initial) {
          let offN = 0, first = -1;
          for (let i = 0; i + 1 < route.size; i += 2) {
            const tg = Math.atan2(route.y[i + 1] - route.y[i], route.x[i + 1] - route.x[i]);
            if (footOff(surface, route.x[i], route.y[i], tg)) { offN++; if (first < 0) first = i; }
          }
          if (offN > 0) {
            const st = streetAt(world, route.x[first], route.y[first]);
            log('route lane-line footprint leaves asphalt (per route)', { x: route.x[first], y: route.y[first], kmh: Math.round(c.v * 3.6),
              street: st.name, width: st.width, tags: [`${offN} sample(s)`, st.twoWay ? 'two-way' : 'one-way'],
              note: `${offN} of ${Math.ceil(route.size / 2)} samples off asphalt, first at arc ${route.s[first].toFixed(0)} m of ${route.length.toFixed(0)} m`, extra: { offSamples: offN, routeLenM: +route.length.toFixed(0) } });
          }
        }
        m.px = c.x; m.py = c.y; m.ph = c.h;
        m.prevActive = true;
        m.prevRemaining = route.length;
        m.prevDist = heroDist(c);
        continue; // no per-step checks on the spawn frame
      }

      const route = c.route;
      const v = c.v;
      carM += v * STEP; carSteps++;
      route.project(c.x, c.y, m.idx, proj);
      m.idx = proj.i;
      const s = proj.s, lat = proj.lat;
      const junction = () => junctionNear(world, c.x, c.y, route);
      const sinceSpawn = timeNow - m.spawnT;
      const phase = sinceSpawn < 3 ? "within 3 s of spawn" : "after spawn";

      // ---- 7. teleports / heading flips (spawn frames excluded above)
      const jump = Math.hypot(c.x - m.px, c.y - m.py);
      if (jump > 3) log('teleport (>3 m in one step, no respawn)', { x: c.x, y: c.y, kmh: Math.round(v * 3.6), street: streetAt(world, c.x, c.y).name,
        width: streetAt(world, c.x, c.y).width, tags: [junction() ? 'junction' : 'mid-street', phase], note: `jump ${jump.toFixed(2)} m`, extra: { jumpM: +jump.toFixed(2) } });
      const dh = wrap(c.h - m.ph);
      if (Math.abs(dh) > Math.PI / 3) {
        const st = streetAt(world, c.x, c.y);
        log('heading flip (>60° in one step)', { x: c.x, y: c.y, kmh: Math.round(v * 3.6), street: st.name, width: st.width,
          tags: [junction() ? 'junction' : 'mid-street', phase], note: `dh ${((dh * 180) / Math.PI).toFixed(0)}° in one step`, extra: { dhDeg: +((dh * 180) / Math.PI).toFixed(0) } });
      }

      // ---- 2. outside map bounds (episode)
      const outside = c.x < BX0 || c.x > BX1 || c.y < BY0 || c.y > BY1;
      if (outside && !m.outside) log('car centre outside map bounds', { x: c.x, y: c.y, kmh: Math.round(v * 3.6), street: streetAt(world, c.x, c.y).name, width: streetAt(world, c.x, c.y).width,
        tags: ['outside'], note: `bounds x ${BX0}..${BX1}, y ${BY0}..${BY1}`, extra: {} });
      m.outside = outside;

      // ---- 1. off-road: Agent.onRoad's five points
      const cx = Math.cos(c.h), cy = Math.sin(c.h);
      let offNow = false, worst = 0, worstPt = 0;
      for (const [l, w] of CORNERS) {
        const px = c.x + cx * HL * l - cy * HW * w, py = c.y + cy * HL * l + cx * HW * w;
        if (!surface.isRoad(px, py)) {
          offNow = true;
          const d = roadDepth(surface, px, py);
          if (d >= worst) { worst = d; worstPt = l; }
        }
      }
      if (offNow) {
        if (!m.off) {
          const st = streetAt(world, c.x, c.y);
          const junc = junction();
          const lp = { x: 0, y: 0 };
          route.at(s, lp, m.idx);
          const laneOff = footOff(surface, lp.x, lp.y, headingAtS(route, s));
          const ev: Omit<Ev, 'type' | 'seed' | 't'> = {
            x: c.x, y: c.y, kmh: Math.round(v * 3.6), street: st.name, width: st.width,
            tags: [junc ? 'junction' : 'mid-street', st.twoWay ? 'two-way' : 'one-way', `turn20 ${turnAhead20(route, s) > 25 ? '>25°' : '≤25°'}`,
              phase, laneOff ? 'footprint on lane line ALSO off asphalt' : 'footprint fits on lane line', laneStep(world, route, m.idx) ? 'lane offset steps at adjacent junction' : 'no lane-offset step'],
            note: `lateral ${lat.toFixed(2)} m, turn20 ${turnAhead20(route, s)}°, ${sinceSpawn.toFixed(1)} s since spawn`,
            extra: { lateralM: +lat.toFixed(2), maxDepthM: 0, cornerIdx: worstPt, turn20Deg: turnAhead20(route, s), sinceSpawnS: +sinceSpawn.toFixed(1) },
          };
          m.off = log('off-road (footprint point off asphalt)', ev);
        }
        if (m.off && worst > +(m.off.extra.maxDepthM as number)) m.off.extra.maxDepthM = +worst.toFixed(2);
      } else m.off = null;

      // ---- 4. stuck (speed < 0.3 m/s for > 15 s, continuous)
      if (v < 0.3) m.still += STEP; else { if (m.stuckEv) { m.stuckEv.extra.durationS = +m.still.toFixed(1); m.stuckEv = null; } m.still = 0; m.stillLogged = false; }
      if (m.still >= 15 && !m.stillLogged) {
        m.stillLogged = true;
        const front = s + CAR.length / 2;
        const d = m.tracker.demand(sig, front, v);
        const cone = scanCone(world, c);
        let reason: string, note: string;
        if (d.dist < 30 && d.hard) {
          reason = d.kind === StopKind.StopSign ? 'waiting at stop sign' : 'waiting at red light';
          note = `stop line ${d.dist.toFixed(1)} m ahead`;
        } else if (cone.lead && cone.lead.dist < 25) {
          reason = `leader ahead (${cone.lead.id === hero.id ? 'HERO' : 'traffic'})`;
          note = `gap ${cone.lead.dist.toFixed(1)} m, leader v ${cone.lead.v.toFixed(1)} m/s`;
        } else if (cone.opp && cone.opp.dist < 25) {
          reason = `face-to-face with oncoming (${cone.opp.id === hero.id ? 'HERO' : 'traffic'})`;
          note = `gap ${cone.opp.dist.toFixed(1)} m, oncoming v ${cone.opp.v.toFixed(1)} m/s`;
        } else {
          reason = 'nothing obvious';
          note = `stop line ${isFinite(d.dist) ? d.dist.toFixed(0) : 'none'} m, no leader in cone`;
        }
        const st = streetAt(world, c.x, c.y);
        m.stuckEv = log('stuck >15 s', { x: c.x, y: c.y, kmh: Math.round(v * 3.6), street: st.name, width: st.width,
          tags: [junction() ? 'junction' : 'mid-street', reason, phase], note, extra: { cStuck: +c.stuck.toFixed(1) } });
      }

      // ---- 5. running a red / unhonoured stop sign: crossing while demanding a stop
      const front = s + CAR.length / 2;
      if (m.tracker.violated(sig, front, v)) {
        const d = m.tracker.demand(sig, front, v);
        const st = streetAt(world, c.x, c.y);
        log(d.kind === StopKind.StopSign ? 'ran unhonoured stop sign' : 'ran red light', { x: c.x, y: c.y, kmh: Math.round(v * 3.6), street: st.name, width: st.width,
          tags: [junction() ? 'junction' : 'mid-street', phase], note: `front crossed line at ${(v * 3.6).toFixed(0)} km/h`, extra: {} });
      }

      // ---- 6. lane discipline: >1.2 m off the lane line for >2 s
      if (Math.abs(lat) > 1.2) {
        m.latRun += STEP;
        if (m.latRun >= 2 && !m.latLogged) {
          m.latLogged = true;
          const st = streetAt(world, c.x, c.y);
          const narrowCentred = st.twoWay && st.width < 5.5;
          log('lane: >1.2 m off lane line for >2 s', { x: c.x, y: c.y, kmh: Math.round(v * 3.6), street: st.name, width: st.width,
            tags: [junction() ? 'junction' : 'mid-street', phase, laneStep(world, route, m.idx) ? 'lane offset steps at adjacent junction' : 'no lane-offset step', narrowCentred ? 'narrow two-way (shared centre)' : st.twoWay ? 'wide two-way' : 'one-way',
              lat > 0 ? 'right of lane' : 'left of lane'],
            note: `lateral ${lat.toFixed(2)} m`, extra: { lateralM: +lat.toFixed(2) } });
        }
      } else { m.latRun = 0; m.latLogged = false; }

      // ---- 8. facing away from the route (heading > 90° off the lane tangent while moving)
      const i = proj.i, j = Math.min(route.size - 1, i + 1);
      const tangent = Math.atan2(route.y[j] - route.y[i], route.x[j] - route.x[i]);
      const misalign = Math.abs(wrap(c.h - tangent));
      if (v > 0.5 && misalign > Math.PI / 2) m.away += STEP; else { m.away = 0; m.awayLogged = false; }
      if (m.away >= 1 && !m.awayLogged) {
        m.awayLogged = true;
        const st = streetAt(world, c.x, c.y);
        log('facing >90° away from lane line for >1 s', { x: c.x, y: c.y, kmh: Math.round(v * 3.6), street: st.name, width: st.width,
          tags: [junction() ? 'junction' : 'mid-street', phase], note: `misalign ${((misalign * 180) / Math.PI).toFixed(0)}°`, extra: {} });
      }

      m.px = c.x; m.py = c.y; m.ph = c.h;
      m.prevActive = true;
      m.prevRemaining = route.length - s;
      m.prevDist = heroDist(c);
    }

    // ---- 3. overlaps between any two bodies (traffic or hero), post-step, every step
    const bodies: Body[] = [hero as unknown as Body];
    for (const c of cars) if (c.active) bodies.push(c);
    const now = new Set<string>();
    for (const a of bodies) {
      obs.near(a.x, a.y, CAR.length + 2, (b) => {
        if (b.id <= a.id) return;
        if (!circlesOverlap(a, b)) return;
        const key = `${a.id}-${b.id}`;
        now.add(key);
        if (prevPairs.has(key)) return;
        const rel = Math.cos(a.h - b.h);
        const relTag = rel > 0.7 ? 'same direction' : rel < -0.7 ? 'opposite' : 'crossing';
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const st = streetAt(world, mx, my);
        const heroPair = a.id === hero.id || b.id === hero.id;
        const aC = cars.find((c) => c.id === a.id), bC = cars.find((c) => c.id === b.id);
        const junc = junctionNear(world, mx, my, (aC ?? bC)?.route ?? (heroPair ? hero.route : null));
        const ma = mems.get(aC as TrafficCar), mb = mems.get(bC as TrafficCar);
        const sinceA = ma ? timeNow - ma.spawnT : 999, sinceB = mb ? timeNow - mb.spawnT : 999;
        const wTag = st.width < 5.5 ? 'w<5.5 m' : st.width <= 8 ? 'w 5.5-8 m' : 'w>8 m';
        const va = a.v, vb = b.v;
        const pairType = heroPair ? 'overlap: hero with traffic' : 'overlap: traffic with traffic';
        log(pairType, { x: mx, y: my, kmh: Math.round(Math.max(va, vb) * 3.6), street: st.name, width: st.width,
          tags: [relTag, wTag, junc ? 'junction' : 'mid-street', Math.min(sinceA, sinceB) < 3 ? 'within 3 s of spawn' : 'after spawn',
            (aC?.stuck ?? 0) >= 5 || (bC?.stuck ?? 0) >= 5 ? 'push-through window (c.stuck>=5)' : 'no push-through',
            Math.max(ma?.still ?? 0, mb?.still ?? 0) >= 5 ? 'one car stalled >=5 s' : 'neither stalled >=5 s'],
          note: `${a.id}(${(va * 3.6).toFixed(0)} km/h) vs ${b.id}(${(vb * 3.6).toFixed(0)} km/h), dh ${((Math.abs(wrap(a.h - b.h)) * 180) / Math.PI).toFixed(0)}°`,
          extra: { aStuckS: ma ? +ma.still.toFixed(1) : 0, bStuckS: mb ? +mb.still.toFixed(1) : 0, aId: a.id, bId: b.id,
            aCStuck: aC ? +aC.stuck.toFixed(1) : -1, bCStuck: bC ? +bC.stuck.toFixed(1) : -1 } });
      });
    }
    prevPairs.clear();
    for (const key of now) prevPairs.add(key);

    minutesRun = (k + 1) * STEP / 60;
  }
  for (const m of mems.values()) if (m.stuckEv) m.stuckEv.extra.durationS = +m.still.toFixed(1); // still stuck at sim end
}

// ----------------------------------------------------------------- main

const t0 = Date.now();
for (const seed of SEEDS) runSeed(seed);
const wall = Math.round((Date.now() - t0) / 1000);

const carKm = km(carM);
console.log(`traffic audit: ${MINUTES} sim-min x seeds [${SEEDS.join(',')}] brain=${BRAIN}`);
console.log(`active traffic car-km ${carKm.toFixed(2)} (${(carSteps / SEEDS.length / (MINUTES * 60 * 30)).toFixed(1)} active cars on average per seed), wall ${wall} s`);
console.log(`respawns (excluding initial scatter): ${spawns} = ${(spawns / carKm).toFixed(1)} per car-km; initial scatter ${initialSpawns}`);
console.log(`respawn reasons: ${[...spawnReasons].map(([k, n]) => `${k}=${n}`).join(', ')}`);
console.log(`respawn distance from hero at spawn: ${[...spawnDistBuckets].map(([k, n]) => `${k}=${n}`).join(', ')}`);
console.log('');

const order = [...events.keys()].sort((a, b) => (events.get(b)!.length - events.get(a)!.length));
console.log('ISSUE | count | per car-km | breakdown (tag: count)');
for (const type of order) {
  const n = events.get(type)!.length;
  const top = [...(tags.get(type) ?? new Map())].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t, c]) => `${t}: ${c}`).join('; ');
  console.log(`${type} | ${n} | ${(n / carKm).toFixed(3)} | ${top}`);
}
console.log('');
for (const type of order) {
  const list = events.get(type)!;
  const k = Math.min(8, list.length);
  console.log(`## ${type} (${list.length} events; ${k} examples spread across the run)`);
  for (let i = 0; i < k; i++) {
    const e = list[Math.floor((i * list.length) / k)];
    console.log(`  seed ${e.seed} t=${e.t.toFixed(1)}s (${e.x.toFixed(0)}, ${e.y.toFixed(0)}) ${e.kmh} km/h "${e.street}" w=${e.width.toFixed(1)} | ${e.tags.join(', ')} | ${e.note}`);
  }
}

// ----------------------------------------------------------------- stuck durations and hotspots
{
  const st = events.get('stuck >15 s') ?? [];
  const buckets: Record<string, number> = { '15-20 s': 0, '20-30 s': 0, '30-45 s': 0, '45-60 s': 0, '>60 s': 0 };
  let red25 = 0, maxD = 0, maxAt = '';
  for (const e of st) {
    const d = Number(e.extra.durationS ?? 0);
    if (d > maxD) { maxD = d; maxAt = `seed ${e.seed} t=${e.t.toFixed(0)}s (${e.x.toFixed(0)}, ${e.y.toFixed(0)}) "${e.street}" ${e.tags.join(', ')}`; }
    buckets[d < 20 ? '15-20 s' : d < 30 ? '20-30 s' : d < 45 ? '30-45 s' : d < 60 ? '45-60 s' : '>60 s']++;
    if (e.tags.includes('waiting at red light') && d > 25) red25++;
  }
  console.log(`\nstuck (>15 s) durations: ${Object.entries(buckets).map(([k, n]) => `${k}=${n}`).join(', ')}; max ${maxD.toFixed(0)} s at ${maxAt || 'n/a'}`);
  console.log(`red-light holds longer than one full signal cycle (>25 s, the longest green+amber+all-red is 21 s): ${red25}`);
}
{
  const cells = new Map<string, { n: number; seeds: Set<number>; types: Map<string, number>; x: number; y: number }>();
  for (const [type, list] of events) {
    if (type.startsWith('spawn') || type.startsWith('respawn')) continue;
    for (const e of list) {
      const key = `${Math.floor(e.x / 50)},${Math.floor(e.y / 50)}`;
      let c = cells.get(key);
      if (!c) { c = { n: 0, seeds: new Set(), types: new Map(), x: Math.floor(e.x / 50) * 50 + 25, y: Math.floor(e.y / 50) * 50 + 25 }; cells.set(key, c); }
      c.n++; c.seeds.add(e.seed); c.types.set(type, (c.types.get(type) ?? 0) + 1);
    }
  }
  console.log('\nhotspots (50 m cells, all issue types except respawn churn; seeds = how many of the runs hit it):');
  for (const c of [...cells.values()].sort((a, b) => b.n - a.n).slice(0, 10)) {
    const top = [...c.types].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([t, n]) => `${t.split(' (')[0]} ${n}`).join('; ');
    console.log(`  (${c.x}, ${c.y}) ${c.n} events, ${c.seeds.size} of ${SEEDS.length} seeds | ${top}`);
  }
}
{
  // top streets per issue type, with width and median |lateral| where logged
  for (const type of ['off-road (footprint point off asphalt)', 'lane: >1.2 m off lane line for >2 s', 'stuck >15 s', 'overlap: traffic with traffic']) {
    const list = events.get(type) ?? [];
    const by = new Map<string, { n: number; w: number; lat: number[]; seeds: Set<number> }>();
    for (const e of list) {
      const k = `${e.street} (w ${e.width.toFixed(1)})`;
      let g = by.get(k);
      if (!g) { g = { n: 0, w: e.width, lat: [], seeds: new Set() }; by.set(k, g); }
      g.n++; g.seeds.add(e.seed);
      if (typeof e.extra.lateralM === 'number') g.lat.push(Math.abs(e.extra.lateralM));
    }
    console.log(`\nstreets with most "${type}" events:`);
    for (const [k, g] of [...by].sort((a, b) => b[1].n - a[1].n).slice(0, 6)) {
      const med = g.lat.length ? [...g.lat].sort((a, b) => a - b)[g.lat.length >> 1].toFixed(2) + ' m' : '-';
      console.log(`  ${k}: ${g.n} events, seeds ${g.seeds.size}, median |lateral| ${med}`);
    }
  }
}
{
  const list = events.get('off-road (footprint point off asphalt)') ?? [];
  const depths = list.map((e) => Number(e.extra.maxDepthM ?? 0)).sort((a, b) => a - b);
  const pick = (q: number) => (depths.length ? depths[Math.min(depths.length - 1, Math.floor(q * depths.length))].toFixed(2) : '-');
  const byPoint: Record<string, number> = {};
  for (const e of list) { const p = Number(e.extra.cornerIdx) > 0 ? 'front' : 'rear'; byPoint[p] = (byPoint[p] ?? 0) + 1; }
  const edges = [0.5, 1, 2, 4, 99];
  console.log(`\noff-road depth bins: ${edges.map((hi, i) => `${i ? edges[i - 1] : 0}-${hi} m: ${depths.filter((d) => d > (i ? edges[i - 1] : -1) && d <= hi).length}`).join(', ')}`);
  const deep = list.filter((e) => Number(e.extra.maxDepthM) >= 2);
  for (const e of deep.slice(0, 400).filter((_, i) => i % 40 === 0)) console.log(`  deep: seed ${e.seed} t=${e.t.toFixed(1)} (${e.x.toFixed(0)}, ${e.y.toFixed(0)}) ${e.kmh} km/h "${e.street}" depth ${e.extra.maxDepthM} | ${e.tags.join(', ')} | ${e.note}`);
  const lat = list.map((e) => Math.abs(Number(e.extra.lateralM ?? 0))).sort((a, b) => a - b);
  const q = (a: number[], p: number) => (a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))].toFixed(2) : '-');
  console.log(`\noff-road detail: worst-point depth outside asphalt median ${pick(0.5)} m, p90 ${pick(0.9)} m, max ${pick(1)} m; worst corner ${JSON.stringify(byPoint)}; |lateral| median ${q(lat, 0.5)} m, p90 ${q(lat, 0.9)} m`);
}
