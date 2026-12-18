// The car you drive (the default setup, Outlaw G) steered on flat dry asphalt, headless, as the page steers it, at
// 20, 40, 60 and 90 km/h. Keys (the touch pad's arrows are the same input: on or off) held for 0.12 s (a tap), 0.35 s
// (his median press) and 1.3 s (his long presses), coasting at the speed, with W held and with S held; a gamepad's
// stick (through its own curve) nudged, at half and full throw. Then the abuse a slide belongs to: the handbrake, a
// standing start on full gas, a flick from lock to lock at speed, a corner taken far too fast.
// Per row: the most slip each tyre reached (1 = its grip's peak), the road wheel's angle, the side force (g), the
// steps a skid mark is laid on (src/render/skidMarks.ts lays one past 1.15), and how soon the car answers (ms from
// the input to 0.15 g across).
//   npx tsx tools/drive/steer-table.ts [--json out.json]        (IMPL=dir: the sim from another tree's copy)
import { writeFileSync } from 'node:fs';
import { stickCurve } from '../../src/sim/handling';

const IMPL = process.env.IMPL;
const { HandDrive, DRIVE_STEP } = IMPL ? await import(`${IMPL}/handling`) : await import('../../src/sim/handling');
const { PRESETS } = IMPL ? await import(`${IMPL}/carPhysics`) : await import('../../src/sim/carPhysics');
const { Vehicle } = await import('../../src/sim/vehicle');
const { Fate } = await import('../../src/sim/agent');

const road = { isRoadOn: () => true, isRoad: (x: number, y: number) => Math.abs(x) < 500 && Math.abs(y) < 500, isUnder: () => false, isDeck: () => false };
const others = { level: null, underAt: null, near() {} };
/** the skid marks' own test (src/render/skidMarks.ts) */
const marks = (w: any) => w.contact && w.load > 300 && w.slip > 1.15 && Math.hypot(w.vx, w.vy) + Math.abs(w.w * w.r - w.vx) > 1.5;

/** an input over time: the steer (-1..1), held or not, keys or a stick, the pedals; `hold`: keep the speed */
interface Drive { steer: (t: number) => number; dev: 'keys' | 'stick'; gas?: (t: number) => number; brake?: (t: number) => number; hb?: (t: number) => boolean; hold?: boolean }
const key = (s: number) => (t: number) => (t < s ? 1 : 0);

/** OLD=1: G as it was before its steering was fixed (its own spec values; the code otherwise the same) */
export const OLD_G = { feel: 1.2, feelAhead: false, ackermann: 0, keyReach: 0, stickGrip: 0, feelGive: false, brakeFeel: 0, rollCentre: 0 };
const SPEC = process.env.OLD ? { ...PRESETS[0], ...OLD_G } : PRESETS[+(process.env.SETUP ?? 0)];
export function run(kmh: number, d: Drive, secs = 2.5, spec = SPEC) {
  const hand = new HandDrive();
  hand.setSpec(spec, 0);
  hand.useGround({ coords: [-5000, -5000, 5000, -5000, 5000, 5000, -5000, 5000], rings: [0, 4, 0] } as any, road as any, null);
  const a: any = { car: new Vehicle(), id: -1, on: 0, fate: Fate.Driving, under: false, lvl: 0, route: null, progress: 0 };
  const k: any = hand.car, u0 = kmh / 3.6;
  k.place(0, 0, 0, 0, u0);
  let g = 1; for (let q = spec.gears.length; q >= 1; q--) { const rpm = (u0 / spec.radiusR) * spec.gears[q - 1] * spec.final * 9.549; if (rpm > 2600 || q === 1) { g = q; break; } }
  k.gear = g;
  hand.settle(a);
  const I = hand.input;
  const o = { slip: [0, 0, 0, 0], wheel: 0, g: 0, marks: 0, yaw: 0, answerMs: -1, kmhOut: 0 };
  // (a second straight first: the tyres and the springs settled at that speed)
  for (let t = -1; t < secs; t += DRIVE_STEP) {
    const on = t >= 0, sv = on ? d.steer(t) : 0;
    I.steer = d.dev === 'stick' ? stickCurve(sv) : sv; I.held = d.dev === 'stick' ? true : sv !== 0; I.keys = d.dev === 'keys';
    const hold = Math.max(0, Math.min(1, (u0 - k.forward) * 0.8 + 0.15));
    I.gas = on && d.gas ? d.gas(t) : on && !d.hold ? 0 : hold; I.brake = on && d.brake ? d.brake(t) : 0; I.handbrake = on && d.hb ? d.hb(t) : false;
    hand.drive(DRIVE_STEP, a, road as any, others as any);
    if (!on) continue;
    k.wheels.forEach((w: any, i: number) => { o.slip[i] = Math.max(o.slip[i], w.slip); if (marks(w)) o.marks++; });
    o.wheel = Math.max(o.wheel, Math.abs(k.steer)); o.g = Math.max(o.g, Math.abs(k.ay) / 9.81); o.yaw = Math.max(o.yaw, Math.abs(k.yawRate));
    if (o.answerMs < 0 && Math.abs(k.ay) > 0.15 * 9.81) o.answerMs = Math.round(t * 1000);
  }
  o.kmhOut = k.forward * 3.6;
  return o;
}

export const ROWS: { name: string; kmh: number[]; d: Drive; secs?: number }[] = [];
const SPEEDS = [20, 40, 60, 90];
for (const [name, s] of [['tap 0.12 s', 0.12], ['half: 0.35 s', 0.35], ['full: 1.3 s', 1.3]] as [string, number][]) {
  ROWS.push({ name: `keys ${name}`, kmh: SPEEDS, d: { dev: 'keys', steer: key(s), hold: true } });
}
for (const [name, s] of [['half: 0.35 s', 0.35], ['full: 1.3 s', 1.3]] as [string, number][]) {
  ROWS.push({ name: `keys ${name}, W held`, kmh: SPEEDS, d: { dev: 'keys', steer: key(s), gas: () => 1 } });
  ROWS.push({ name: `keys ${name}, S held`, kmh: SPEEDS, d: { dev: 'keys', steer: key(s), brake: () => 1 }, secs: 1.5 });
}
ROWS.push({ name: 'S held straight (keys)', kmh: [40, 60, 90], d: { dev: 'keys', steer: () => 0, brake: () => 1 }, secs: 1.5 });
ROWS.push({ name: 'stick tap: 0.3 for 0.12 s', kmh: SPEEDS, d: { dev: 'stick', steer: (t) => (t < 0.12 ? 0.3 : 0), hold: true } });
ROWS.push({ name: 'stick half', kmh: SPEEDS, d: { dev: 'stick', steer: (t) => 0.5 * Math.min(1, t / 0.15), hold: true } });
ROWS.push({ name: 'stick full', kmh: SPEEDS, d: { dev: 'stick', steer: (t) => Math.min(1, t / 0.15), hold: true } });
// the abuse a slide belongs to
ROWS.push({ name: 'ABUSE handbrake turn (key + space 0.6 s)', kmh: [50], d: { dev: 'keys', steer: key(1.2), hb: (t) => t > 0.2 && t < 0.8 } });
ROWS.push({ name: 'ABUSE standing start, full gas', kmh: [0], d: { dev: 'keys', steer: () => 0, gas: () => 1 }, secs: 3 });
ROWS.push({ name: 'ABUSE flick lock to lock (keys)', kmh: [90], d: { dev: 'keys', steer: (t) => (t < 0.5 ? 1 : t < 1.0 ? -1 : t < 1.4 ? 1 : 0), hold: true }, secs: 3 });
ROWS.push({ name: 'ABUSE flick lock to lock (stick)', kmh: [90], d: { dev: 'stick', steer: (t) => (t < 0.5 ? 1 : t < 1.0 ? -1 : t < 1.4 ? 1 : 0), hold: true }, secs: 3 });
ROWS.push({ name: 'ABUSE far too fast: key held, S held', kmh: [110], d: { dev: 'keys', steer: () => 1, brake: (t) => (t < 1.2 ? 1 : 0) }, secs: 2.5 });

if (process.argv[1]?.endsWith('steer-table.ts')) {
  const out: any[] = [];
  console.log(`${PRESETS[+(process.env.SETUP ?? 0)].name}${IMPL ? ` (${IMPL})` : ''}: peak slip FL FR RL RR, road wheel (deg), g across, mark steps, answer (ms to 0.15 g)`);
  for (const r of ROWS) for (const kmh of r.kmh) {
    const o = run(kmh, r.d, r.secs);
    out.push({ input: r.name, kmh, ...o });
    console.log(`${r.name.padEnd(42)} ${String(kmh).padStart(3)}  slip ${o.slip.map((v) => v.toFixed(2)).join(' ')}  wheel ${((o.wheel * 180) / Math.PI).toFixed(1).padStart(5)}  ${o.g.toFixed(2)} g  marks ${String(o.marks).padStart(4)}  answer ${o.answerMs}`);
  }
  const j = process.argv.indexOf('--json');
  if (j > 0) writeFileSync(process.argv[j + 1], JSON.stringify(out, null, 1));
}
