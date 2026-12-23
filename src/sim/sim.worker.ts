// The simulation in its own thread (src/sim/link.ts is the page's side). It builds the world from the map the same way
// the page does (src/main.ts startWorld), so a seed gives the same world on both sides (checked once: `ready` carries
// a checksum the page compares), then steps it only when the page asks for a step, and sends what each step left
// (src/sim/snapshot.ts). What the page does to the world (a car put down, a new destination, a mode) reaches it as a
// command, run at the step the page ran it at; what the car you drive does to the traffic (a push, a parked car
// shoved) rides with the next ask.
import { World, STEP, type WorldEvent, type Destination, type Mode } from './world';
import { Brain, useInputs } from './brain';
import { SENSORS } from './agent';
import { setupLikeApp } from './appSetup';
import { PARKED_IDS } from './parking';
import { SnapWriter, checksum, type Snap } from './snapshot';
import type { GraphSource } from './streets';
import type { Asphalt } from './surface';
import type { Furniture } from './signals';

/** everything the page built its world from, and the calls it made */
export interface SimInit {
  graph: GraphSource; asphalt: Asphalt; furniture: Furniture; names: string[]; landmarks: Destination[];
  bounds: [number, number, number, number]; seed: number; pilot: unknown; inputs: number;
  sensors: { honest: boolean; radar: '' | 'cone' | 'path'; leadScale: number; nearTrack: boolean };
  trams: ArrayLike<number>; phone: boolean; tramCount: number; cars?: number; headway: number; plans: number; begin: [number, number];
}
/** a place as the page names it: one of the map's landmarks by number, or a point */
export type Place = { lm: number } | { x: number; y: number; label: string };
export type Ask = { t: 'ask'; to: number; hero: number[] | null; placedSeen: number; metres: number; pushes: number[]; shoves: number[] };
export type Cmd = { t: 'cmd'; seq: number; name: string; args: unknown[]; local: boolean };
export type ToSim = { t: 'init'; init: SimInit } | Ask | Cmd | { t: 'turbo'; on: boolean };
export type FromSim =
  | { t: 'ready'; check: number; ms: number }
  | ({ t: 'snap'; cmd: number; ms: number; turbo: boolean } & Snap)
  | { t: 'error'; message: string };

let w: World | null = null;
let writer: SnapWriter;
let k = 0;
let events: WorldEvent[] = [];
/** the command being run (its events are the page's own when the page ran it too) */
let cmdNow = 0;
let turbo = false;
let stepMs = 0;

const post = (m: FromSim, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
const place = (p: Place, world: World): Destination => ('lm' in p ? world.landmarks[p.lm] : { x: p.x, y: p.y, label: p.label });

function build(o: SimInit) {
  // (as the page: a network trained on the honest sensors drives with them on, src/main.ts loadPilot)
  if (o.inputs) useInputs(o.inputs);
  SENSORS.honest = o.sensors.honest; SENSORS.radar = o.sensors.radar; SENSORS.leadScale = o.sensors.leadScale;
  const pilot = Brain.fromJSON(o.pilot) ?? new Brain();
  const world = new World(o.graph, o.asphalt, o.furniture, o.names, pilot, o.landmarks, o.seed, o.bounds);
  setupLikeApp(world, o.trams, o.phone, o.tramCount, o.cars);
  if (world.trams) world.trams.headway = o.headway;
  if (o.sensors.nearTrack && world.trams) { const t = world.trams; SENSORS.nearTrack = (x, y) => t.nearTrack(x, y, 2.0); }
  world.traffic.planBudget = o.plans || Infinity;
  world.begin(world.landmarks[o.begin[0]], world.landmarks[o.begin[1]]);
  // (the car you drive is driven on the page, frame by frame: here it never drives itself, it only stands where the
  // page says it is, src/sim/handling.ts catchUp)
  world.manual.clock = Infinity;
  return world;
}

function snap(cmd = 0) {
  const s = writer.write(k, events);
  events = [];
  post({ t: 'snap', cmd, ms: stepMs, turbo, ...s }, [s.buf.buffer]);
}

function step() {
  const t0 = performance.now();
  w!.step(STEP);
  k++;
  stepMs = performance.now() - t0;
}

function ask(a: Ask) {
  const world = w!;
  for (let i = 0; i + 1 < a.pushes.length; i += 2) {
    const c = world.traffic.cars.find((t) => t.id === a.pushes[i]);
    if (c) c.car.v = Math.max(0, c.car.v + a.pushes[i + 1]);
  }
  for (let i = 0; i + 3 < a.shoves.length; i += 4) {
    const n = a.shoves[i] - PARKED_IDS, sp = world.parked?.spots[n], body = (world.parked as any)?.bodies?.[n];
    if (sp) { sp.x = a.shoves[i + 1]; sp.z = a.shoves[i + 2]; sp.h = a.shoves[i + 3]; }
    if (body) { body.x = a.shoves[i + 1]; body.y = a.shoves[i + 2]; body.h = a.shoves[i + 3]; }
  }
  // the car you drive stands where the page drove it, unless the world has put it down since and the page has not
  // seen that yet
  if (world.mode === 'drive' && a.hero && a.placedSeen === writer.placed) {
    const v = world.hero.car, p = a.hero;
    v.x = p[0]; v.y = p[1]; v.h = p[2]; v.v = p[3]; v.px = p[4]; v.py = p[5]; v.ph = p[6]; v.wheel = p[7]; v.odo = p[8];
  }
  (world.manual as any).metres += a.metres;
  while (k < a.to) { step(); snap(); }
}

function command(c: Cmd) {
  const world = w!;
  cmdNow = c.seq;
  const a = c.args as any[];
  switch (c.name) {
    case 'placeHero': world.placeHero(a[0], a[1], a[2], a[3]); break;
    case 'goTo': world.goTo(place(a[0], world)); break;
    case 'setMode': world.setMode(a[0] as Mode); break;
    case 'adopt': { const b = Brain.fromJSON(a[0]); if (b) world.adopt(b); break; }
    case 'startEvolution': world.startEvolution(!!a[0]); break;
    case 'endGeneration': world.endGeneration(); break;
    case 'destination': world.destination = a[0] ? place(a[0] as Place, world) : null; break;
    case 'setCount': world.traffic.setCount(a[0]); break;
  }
  cmdNow = 0;
  // (what the command made the world say: the page said it already when it ran the command itself)
  if (c.local) events = events.filter((e) => !(e as any).__cmd);
  snap(c.seq);
}

function burst() {
  if (!turbo) return;
  const t0 = performance.now();
  // (Max: as many steps as fit in about 12 ms, then a snapshot of the last, then again; a message in between can stop it)
  while (performance.now() - t0 < 12) step();
  snap();
  setTimeout(burst, 0);
}

self.onmessage = (e: MessageEvent<ToSim>) => {
  const m = e.data;
  try {
    if (m.t === 'init') {
      const t0 = performance.now();
      w = build(m.init);
      writer = new SnapWriter(w);
      w.on((ev) => { if (cmdNow) (ev as any).__cmd = true; events.push(ev); });
      // (each time the network's car is put down: the page takes its pose from here then, while it drives it)
      const hero = w.hero, start = hero.start.bind(hero);
      hero.start = (r, s) => { start(r, s); writer.placed++; writer.placedBy = cmdNow; };
      post({ t: 'ready', check: checksum(w), ms: performance.now() - t0 });
    } else if (!w) return;
    else if (m.t === 'ask') ask(m);
    else if (m.t === 'cmd') command(m);
    else if (m.t === 'turbo') {
      if (m.on && !turbo) { turbo = true; burst(); }
      else if (!m.on && turbo) { turbo = false; snap(); }
    }
  } catch (err) {
    post({ t: 'error', message: err instanceof Error ? `${err.message}\n${err.stack}` : String(err) });
  }
};
