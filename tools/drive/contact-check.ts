// The car you drive against solids, headless: a wall, a house's corner, a post, a parked car, on flat ground, at a
// range of speeds and angles, with the default setup (Outlaw G). Each case is checked against what a real car does:
// no step adds energy at a contact, nothing is left more than a few centimetres in, a hit bounces a little and never
// rolls the car, a glancing hit slides along and keeps most of its speed, a car leaning on a wall is quiet (no hits
// counted), it can reverse away, and a car on its roof rights itself without blowing up.
//   npx tsx tools/drive/contact-check.ts        (exit 1 on any failure)
import { HandDrive, DRIVE_STEP, type WallSegments, type Posts } from '../../src/sim/handling';
import { PRESETS } from '../../src/sim/carPhysics';
import { Vehicle } from '../../src/sim/vehicle';
import { Fate } from '../../src/sim/agent';

/** a few houses as wall segments, each closed ring anticlockwise (the house on the left of a to b) */
function walls(rings: number[][][]): { segs: WallSegments; inside: (x: number, y: number) => boolean } {
  const S: { a: number[]; b: number[]; n: number[] }[] = [];
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    S.push({ a, b, n: [(b[1] - a[1]) / L, -(b[0] - a[0]) / L] });
  }
  const inside = (x: number, y: number) => rings.some((r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < r[i][0] + ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1])) c = !c; return c; });
  return { segs: (x, y, r, fn) => { for (const s of S) { const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], t = Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (y - s.a[1]) * dy) / (dx * dx + dy * dy))); if (Math.hypot(s.a[0] + dx * t - x, s.a[1] + dy * t - y) < r + 0.5) fn(s.a[0], s.a[1], s.b[0], s.b[1], s.n[0], s.n[1]); } }, inside };
}
const road = { isRoadOn: () => true, isRoad: (x: number, y: number) => Math.abs(x) < 500 && Math.abs(y) < 500, isUnder: () => false, isDeck: () => false };
class Bodies { level: number | null = null; underAt = null; list: any[] = []; near(_x: number, _y: number, _r: number, fn: (b: any) => void) { for (const b of this.list) fn(b); } }

interface Case { name: string; x: number; y: number; h: number; kmh: number; secs: number; gas?: number; brake?: number; steer?: number; rev?: boolean; houses?: number[][][]; posts?: number[][]; parked?: { x: number; y: number; h: number }[]; roof?: boolean; poison?: (k: any) => void; kerbAt?: number }
const energy = (k: any) => { const s = k.spec, R = k.R; const bx = R[0] * k.wx + R[3] * k.wy + R[6] * k.wz, by = R[1] * k.wx + R[4] * k.wy + R[7] * k.wz, bz = R[2] * k.wx + R[5] * k.wy + R[8] * k.wz; return 0.5 * s.mass * (k.vx ** 2 + k.vy ** 2 + k.vz ** 2) + 0.5 * (s.ixx * bx * bx + s.iyy * by * by + s.izz * bz * bz) + s.mass * 9.81 * k.pz; };

function run(c: Case) {
  const hand = new HandDrive();
  hand.setSpec(PRESETS[0], 0);
  const W = c.houses ? walls(c.houses) : null;
  const P: Posts | null = c.posts ? (x, y, r, fn) => { c.posts!.forEach((p, i) => { if (Math.hypot(p[0] - x, p[1] - y) < r + p[2]) fn(p[0], p[1], p[2], p[3] ?? 0, p[4] ?? 3, 0, p[5] ?? 0, i); }); } : null;
  // (kerbAt: the roadway ends at x = kerbAt, a pavement beyond it, its kerb's edge along y)
  const kx = c.kerbAt;
  const asphalt = kx === undefined ? { coords: [-5000, -5000, 5000, -5000, 5000, 5000, -5000, 5000], rings: [0, 4, 0] } : { coords: [-5000, -5000, kx * 10, -5000, kx * 10, 5000, -5000, 5000], rings: [0, 4, 0] };
  const ground = kx === undefined ? road : { ...road, isRoad: (x: number, y: number) => x < kx && x > -500 && Math.abs(y) < 500 };
  hand.useGround(asphalt as any, ground as any, null, W?.segs ?? null, P);
  const others = new Bodies();
  others.list = (c.parked ?? []).map((p, i) => ({ id: 8_000_000 + i, x: p.x, y: p.y, h: p.h, v: 0 }));
  const a: any = { car: new Vehicle(), id: -1, on: 0, fate: Fate.Driving, under: false, lvl: 0, route: null, progress: 0 };
  const k: any = hand.car;
  k.place(c.x, c.y, c.h, 0, c.kmh / 3.6);
  if (c.rev) k.gear = -1;
  if (c.roof) { k.qw = 0; k.qx = 1; k.qy = 0; k.qz = 0; k.pz = 0.9; (k as any).matrix(); }
  hand.settle(a);
  const I = hand.input;
  I.gas = c.gas ?? 0; I.brake = c.brake ?? 0; I.steer = c.steer ?? 0; I.held = !!c.steer; I.keys = true;
  const o = { maxGain: 0, maxDepth: 0, hits: 0, firstHit: 0, maxUp: 1, minUp: 1, speedAfter: 0, speed0: c.kmh / 3.6, nan: false, x: 0, y: 0, restHits: 0, rolledBack: false, minR8: 1, knocks: 0, lost: [] as string[], drawnOk: true, shoved: [] as number[] };
  let t = 0;
  for (; t < c.secs; t += DRIVE_STEP) {
    if (c.poison && t > 0.2 && t < 0.2 + DRIVE_STEP) c.poison(k);
    const e0 = energy(k);
    hand.drive(DRIVE_STEP, a, road as any, others as any);
    const e1 = energy(k);
    // (the engine may add its power; a contact never more)
    if ((hand as any).nc > 0) o.maxGain = Math.max(o.maxGain, e1 - e0 - 80000 * DRIVE_STEP);
    o.knocks += hand.events.knocks.length / 8;
    if (hand.hit > 0.3) { o.hits++; if (!o.firstHit) o.firstHit = hand.hit; if (t > c.secs - 1) o.restHits++; }
    o.minR8 = Math.min(o.minR8, k.R[8]);
    // the body's deepest corner in a house
    if (W) { const R = k.R, s = k.spec, fx = R[0], fy = R[3], fl = Math.hypot(fx, fy); const ox = k.px + (fx / fl) * (s.bodyX - k.cgx), oy = k.py + (fy / fl) * (s.bodyX - k.cgx); for (const [l, w] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 1], [0, -1], [1, 0], [-1, 0]]) { const px = ox + (fx / fl) * (s.bodyL / 2) * l - (fy / fl) * (s.bodyW / 2) * w, py = oy + (fy / fl) * (s.bodyL / 2) * l + (fx / fl) * (s.bodyW / 2) * w; if (W.inside(px, py)) { let d = Infinity; c.houses!.forEach((r) => r.forEach((p, i) => { const q = r[(i + 1) % r.length], dx = q[0] - p[0], dy = q[1] - p[1], tt = Math.max(0, Math.min(1, ((px - p[0]) * dx + (py - p[1]) * dy) / (dx * dx + dy * dy))); d = Math.min(d, Math.hypot(p[0] + dx * tt - px, p[1] + dy * tt - py)); })); o.maxDepth = Math.max(o.maxDepth, d); } } }
    if (hand.lost && !o.lost.includes(hand.lost)) o.lost.push(hand.lost);
    if (!Number.isFinite(k.px + k.vx + k.wz)) { o.nan = true; break; }
  }
  o.speedAfter = Math.hypot(k.vx, k.vy); o.x = k.px; o.y = k.py; o.rolledBack = k.R[8] > 0.9;
  o.shoved = others.list.map((b, i) => Math.hypot(b.x - c.parked![i].x, b.y - c.parked![i].y));
  o.drawnOk = [a.car.x, a.car.y, a.car.h, a.car.v].every(Number.isFinite) && hand.pose(new Float64Array(7)).every(Number.isFinite);
  return o;
}

const wallX = (x: number) => [[[x, -50], [x + 10, -50], [x + 10, 50], [x, 50]]]; // a house from x eastward: its west face at x
const fails: string[] = [];

const check = (name: string, ok: boolean, what: string) => { if (!ok) fails.push(`${name}: ${what}`); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${what}`); };
// numbers gone bad, a launch, a spin, a fall through the ground (whatever caused them): the car is set aside where it
// was last sound and stands there a second later; nothing that is not a number reaches the world or the drawing
for (const [name, poison] of [
  ['its numbers gone bad', (k: any) => { k.vx = NaN; }],
  ['thrown up at 200 m/s', (k: any) => { k.vz = 200; }],
  ['spun at 60 rad/s', (k: any) => { k.wx = 60; }],
  ['below the ground', (k: any) => { k.pz = -8; }],
] as [string, (k: any) => void][]) {
  const o = run({ name, x: 0, y: 0, h: 0, kmh: 50, secs: 1.6, poison });
  check(name, !o.nan && o.lost.length === 1 && o.rolledBack && o.drawnOk && o.speedAfter < 0.5, `set aside as ${o.lost.join(', ') || 'nothing'}, upright ${o.rolledBack}, drawn sound ${o.drawnOk}, ${o.speedAfter.toFixed(2)} m/s after`);
}
// head-on into a wall, 10 to 100 km/h (the car heads +x, the wall 8 m ahead)
for (const kmh of [10, 30, 50, 80, 120]) {
  // (the deepest a corner may go in the step it meets the wall: a step's travel at that speed, under 15 cm)
  const o = run({ name: '', x: 0, y: 0, h: 0, kmh, secs: 7 / (kmh / 3.6) + 1, houses: wallX(8.5), brake: 0 });
  check(`head-on ${kmh} km/h`, !o.nan && o.hits > 0 && o.maxGain < 50 && o.maxDepth < Math.max(0.05, (kmh / 3.6) * DRIVE_STEP) && o.minR8 > 0.8 && o.speedAfter < Math.max(1.5, 0.3 * o.speed0), `bounced back at ${(o.speedAfter * 3.6).toFixed(1)} km/h, deepest ${(o.maxDepth * 100).toFixed(1)} cm, energy added ${o.maxGain.toFixed(0)} J, least upright ${o.minR8.toFixed(2)}`);
}
// a glancing hit: 12 degrees into the wall at 60 km/h, it slides along
{
  const h = (12 * Math.PI) / 180, o = run({ name: '', x: 0, y: 0, h, kmh: 60, secs: 1.2, houses: [[[-50, 2.5], [200, 2.5], [200, 20], [-50, 20]]] });
  check('glancing 12 deg at 60 km/h', !o.nan && o.hits > 0 && o.maxDepth < 0.07 && o.speedAfter > 0.6 * o.speed0 && o.minR8 > 0.8 && o.y < 2.5, `kept ${(o.speedAfter * 3.6).toFixed(0)} of 60 km/h, y ${o.y.toFixed(2)}, deepest ${(o.maxDepth * 100).toFixed(1)} cm, hits ${o.hits}`);
}
// a house's corner into the car's side: the car slides past a corner 0.3 m into its path
{
  const o = run({ name: '', x: 0, y: 0, h: 0, kmh: 40, secs: 1.5, houses: [[[10, 0.4], [20, 0.4], [20, 10], [10, 10]]] });
  check('house corner into the side at 40 km/h', !o.nan && o.maxDepth < 0.06 && o.minR8 > 0.8, `deepest ${(o.maxDepth * 100).toFixed(1)} cm, speed after ${(o.speedAfter * 3.6).toFixed(0)} km/h, hits ${o.hits}`);
}
// a post (a lamp post, 0.12 m) dead ahead at 40 km/h: stopped, not driven through
{
  const o = run({ name: '', x: 0, y: 0, h: 0, kmh: 40, secs: 1.5, posts: [[8, 0, 0.12]] });
  check('lamp post at 40 km/h', !o.nan && o.x < 8 && o.speedAfter < 3 && o.minR8 > 0.8, `stopped at x ${o.x.toFixed(2)} (post at 8), speed after ${(o.speedAfter * 3.6).toFixed(1)} km/h`);
}
// a bin (15 kg) and then a bollard (40 kg) in the way at 50 km/h: knocked over once each, the car hardly slowed
{
  const o = run({ name: '', x: 0, y: 0, h: 0, kmh: 50, secs: 1.5, posts: [[8, 0.3, 0.24, 0, 1.1, 15], [16, -0.2, 0.09, 0, 0.9, 40]] });
  check('bin and bollard at 50 km/h', !o.nan && o.knocks === 2 && o.x > 18 && o.speedAfter > 0.85 * o.speed0 && o.minR8 > 0.8 && o.hits === 0, `knocked ${o.knocks}, kept ${(o.speedAfter * 3.6).toFixed(0)} of 50 km/h, hits ${o.hits}`);
}
// a parked car ahead at 50 km/h (1250 kg, its handbrake on): shoved on a few metres, sliding on its tyres, the driven
// car slowed to about the speed the two share and never through it
{
  const o = run({ name: '', x: 0, y: 0, h: 0, kmh: 50, secs: 2.5, parked: [{ x: 10, y: 0.4, h: 0 }] });
  check('parked car at 50 km/h', !o.nan && o.shoved[0] > 1 && o.shoved[0] < 6 && o.x < 10 + o.shoved[0] && o.maxGain < 50 && o.minR8 > 0.8, `shoved ${o.shoved[0].toFixed(2)} m, the car on to x ${o.x.toFixed(2)} at ${(o.speedAfter * 3.6).toFixed(1)} km/h, first hit ${o.firstHit.toFixed(1)} m/s, energy added ${o.maxGain.toFixed(0)} J`);
}
// a parked car's side at 30 km/h, square on: pushed sideways a little, turned a little
{
  const o = run({ name: '', x: 0, y: 0, h: 0, kmh: 30, secs: 2.5, parked: [{ x: 8, y: 0, h: Math.PI / 2 }] });
  check('parked car side-on at 30 km/h', !o.nan && o.shoved[0] > 0.3 && o.shoved[0] < 4 && o.maxGain < 50 && o.minR8 > 0.8, `shoved ${o.shoved[0].toFixed(2)} m, the car on to x ${o.x.toFixed(2)}, energy added ${o.maxGain.toFixed(0)} J`);
}
// leaning on a wall with the gas on: quiet once it has met it
{
  const o = run({ name: '', x: 6.5, y: 0, h: 0, kmh: 3, secs: 3, gas: 0.6, houses: wallX(8.5) });
  check('pushing on a wall', !o.nan && o.restHits === 0 && o.maxDepth < 0.05 && o.maxGain < 50, `hits in the last second ${o.restHits}, deepest ${(o.maxDepth * 100).toFixed(1)} cm`);
}
// against a wall, reversing away
{
  const o = run({ name: '', x: 6.6, y: 0, h: 0, kmh: 0, secs: 2.5, brake: 1, rev: true, houses: wallX(8.5) });
  check('reversing off a wall', !o.nan && o.x < 4, `reversed to x ${o.x.toFixed(2)}`);
}
// nosed into a post, then reversing away: never held by it
{
  const o = run({ name: '', x: 6.3, y: 0, h: 0, kmh: 0, secs: 2.5, brake: 1, rev: true, posts: [[8, 0, 0.12]] });
  check('reversing off a post', !o.nan && o.x < 4, `reversed to x ${o.x.toFixed(2)}`);
}
// wedged between two parked cars (touching both sides, one ahead), reversing out
{
  const o = run({ name: '', x: 0, y: 0, h: 0, kmh: 0, secs: 2.5, brake: 1, rev: true, parked: [{ x: 0.5, y: 1.52, h: 0 }, { x: 0.5, y: -1.52, h: 0 }, { x: 3.3, y: 0, h: 0 }] });
  check('reversing out from between parked cars', !o.nan && o.x < -2.5 && o.minR8 > 0.8, `reversed to x ${o.x.toFixed(2)}, least upright ${o.minR8.toFixed(2)}`);
}
// on a bridge's deck 6 m up: a tree standing on the ground under it is not met
{
  const o = run({ name: '', x: 0, y: 0, h: 0, kmh: 40, secs: 1.2, posts: [[8, 0, 0.3, -6, 4]] });
  check('passing over a tree under the deck', !o.nan && o.hits === 0 && o.x > 10, `went on to x ${o.x.toFixed(2)}, hits ${o.hits}`);
}
// set down flat across a kerb, along it (one side's wheels on the pavement) and across it (the front's), standing and
// rolling: laid on the ground's own shape, so it settles on its springs and never kicks over
for (const [name, x, h, kmh] of [['along a kerb, standing', 0, Math.PI / 2, 0], ['along a kerb at 20 km/h', 0, Math.PI / 2, 20], ['across a kerb, standing', 0.4, 0, 0], ['across a kerb at 15 km/h', 0.4, 0, 15]] as [string, number, number, number][]) {
  const o = run({ name, x, y: 0, h, kmh, secs: 2, kerbAt: 0 });
  check(`set down ${name}`, !o.nan && o.minR8 > 0.97 && o.lost.length === 0, `least upright ${o.minR8.toFixed(3)} (${((Math.acos(Math.min(1, o.minR8)) * 180) / Math.PI).toFixed(1)} deg)`);
}
// on its roof: no blow-up, stood back up
{
  const o = run({ name: '', x: 0, y: 0, h: 0, kmh: 0, secs: 3.5, roof: true });
  check('on its roof', !o.nan && o.rolledBack && o.lost.includes('roof'), `set aside as ${o.lost.join(', ') || 'nothing'}, upright at the end ${o.rolledBack}`);
}
console.log(fails.length ? `${fails.length} failed` : 'all passed');
process.exit(fails.length ? 1 : 0);
