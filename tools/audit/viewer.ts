// What a viewer sees, in numbers: a network drives the World as the app runs it (Autopilot, a new trip after every
// arrival, the app's traffic, trams and parked cars) and every issue the eye picks up is counted, with its cause:
//   crashes by what was hit (traffic, tram, parked car, the kerb) and getting lost (off its route)
//   red lights run; stalls by cause (a clear road ahead = the network's; a jam where nothing round it moves = the world's)
//   weaving (steering reversals, steering work a km) and stop-go (throttle reversals a km)
//   hanging back: metres behind a good driver in its place (Agent.vRef), standing gaps behind a standing car,
//   following headway behind a moving one, speed on a clear straight street
//
//   npx tsx tools/audit/viewer.ts brain.json [brain2.json ...]      (MIN=15 SEEDS=21,...,28; CARS, TRAMS as the app)
// Also (research/driving/PLAN.md item 8): throttle reversals while moving and by situation, swerves, front-wheel reversals,
// accel/brake swings; and every incident's black box (tools/audit/blackbox.ts: was it visible 1.5 s before?) in its
// INCIDENT line (JSONL=1, as tools/drives.mjs reads them).
import { readFileSync, existsSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { CAR } from '../../src/sim/vehicle';
import { setupLikeApp } from '../../src/sim/appSetup';
import { PARKED_IDS } from '../../src/sim/parking';
import type { Agent } from '../../src/sim/agent';
import { BlackBox, type Audit } from './blackbox';

// REF_PEDALS=1: the pedals follow the good driver's speed (Agent.refSpeed) and the network only steers: the most a
// network could make of this world (tools/audit/ref-driver.ts does the same on the validation trips)
class RefPedals extends Brain {
  agent: Agent | null = null;
  forward(): Float32Array {
    const out = super.forward(), a = this.agent;
    if (!a) return out;
    const dv = a.refSpeed() - a.car.v;
    out[1] = dv > 0 ? Math.min(1, dv * 0.8) : Math.max(-1, dv * 0.6);
    return out;
  }
}

const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const MIN = Number(process.env.MIN ?? 15);
// tools/drives.mjs: a drive stands still while this file exists (npm run drives:pause), and reports each incident and
// its numbers as lines the runner reads (JSONL=1)
const PAUSE = '.drives-pause', JSONL = process.env.JSONL === '1';
const nap = new Int32Array(new SharedArrayBuffer(4));
const SEEDS = (process.env.SEEDS ?? '21,22,23,24,25,26,27,28').split(',').map(Number);

type M = Record<string, number>;
const spots: Record<string, number> = {};

function one(brain: Brain, seed: number, label: string): M {
  const lm = city.landmarks.map(([l, x, y]: [string, number, number]) => ({ label: l, x: x / 10, y: y / 10 }));
  const pilot = process.env.REF_PEDALS === '1' ? new RefPedals(brain.w) : brain;
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, pilot, lm, seed, city.bounds.map((v: number) => v / 10));
  setupLikeApp(w, city.trams);
  if (pilot instanceof RefPedals) pilot.agent = w.hero;
  let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
  for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
  w.begin(a, b);
  const m: M = {};
  const add = (k: string, v = 1) => { m[k] = (m[k] ?? 0) + v; };
  const bb = new BlackBox(w.surface, w.trams ? (x, y) => w.trams!.nearTrack(x, y, 1.5) : null);
  const spot = (k: string, audit?: Audit) => {
    const key = `${label} ${k} @ ${Math.round(w.hero.x / 20) * 20},${Math.round(w.hero.y / 20) * 20}`; spots[key] = (spots[key] ?? 0) + 1;
    if (JSONL) console.log('INCIDENT ' + JSON.stringify({ seed, t: Math.round(w.time), kind: k, x: Math.round(w.hero.x), y: Math.round(w.hero.y), audit }));
    bb.reset();
  };
  w.on((e) => {
    const h = w.hero;
    if (e.type === 'arrived') add('arrivals');
    // (the road rules) a right-of-way break: counted apart from the incidents, so old and new drives compare
    if (e.type === 'rowBreak') { add('rowBreaks'); if (JSONL) console.log('RULE ' + JSON.stringify({ seed, t: Math.round(w.time), kind: 'right of way', x: Math.round(h.x), y: Math.round(h.y) })); return; }
    if (e.type !== 'crashed') return;
    if (e.reason === 'signal') { add('red'); spot('red', bb.analyse(h, 0, 'red')); return; }
    if (e.reason === 'stalled') {
      // whose stall: a jam where nothing within 25 m has moved is the world's; a clear way ahead is the network's
      let moving = 0;
      w.obstacles.near(h.x, h.y, 25, (o) => { if (o.id !== h.id && o.id < PARKED_IDS && o.v > 0.3) moving++; });
      const clear = h.leadGap > 15 && h.stopDist > 25 && h.corrGap > 12;
      const k = h.still > 89 ? (moving === 0 ? 'stall: jam, nothing moving' : 'stall: 90 s wait, traffic moving') : clear ? 'stall: clear road (network)' : 'stall: hesitating behind traffic';
      add(k); spot(k, bb.analyse(h, 0, 'stall')); return;
    }
    if (Math.abs(h.lateral) > 9) { add('lost (off its route)'); spot('lost', bb.analyse(h, 0, 'lost')); return; }
    const other = w.obstacles.overlapping(h.x, h.y, h.h, h.id);
    const k = !other ? 'crash: kerb' : other >= 16_000_000 ? 'crash: tram' : other >= PARKED_IDS ? 'crash: parked car' : 'crash: traffic car';
    add(k); spot(k, bb.analyse(h, other, 'crash'));
  });
  let prevS = 0, sgn = 0, tsg = 0, cur = 0, jumpT = 0, prevS0 = 0, prevT0 = 0;
  const prevInp = new Float32Array(32);
  const revT: number[] = [], jumpTs: number[] = [];
  let yawEma = 0, inSwerve = false, wSgn = 0, prevH = 0, accel = 0, prevV = 0;
  const gaps: number[] = [], heads: number[] = [];
  for (let k = 0; k < Math.round((MIN * 60) / STEP); k++) {
    if (k % 300 === 0) while (existsSync(PAUSE)) Atomics.wait(nap, 0, 0, 2000);
    const lag0 = w.hero.lag;
    prevH = w.hero.h; prevV = w.hero.v;
    w.step(STEP);
    if (w.hero.route) bb.record(w.hero, w.obstacles);
    // the first and last third of the drive (does it slow down as knots build up?)
    if (k < Math.round((MIN * 20) / STEP)) add('metresFirst', w.hero.v * STEP); else if (k >= Math.round((MIN * 40) / STEP)) add('metresLast', w.hero.v * STEP);
    const h = w.hero;
    const out = h.brain.act[h.brain.act.length - 1];
    const s = Math.max(-1, Math.min(1, out[0])), th = Math.max(-1, Math.min(1, out[1]));
    add('metres', h.v * STEP);
    add('laneM', Math.abs(h.lateral) * h.v * STEP);
    add('steerWork', Math.abs(s - prevS) * (h.v / CAR.vmax));
    prevS = s;
    // plan breakdowns: a side ray (inputs 0, 1, 5, 6) jumping by over 0.25 (7 m) in one step = a street mouth or gap
    // opening/closing beside the car; the next 1 s counts as 'after a jump'
    const inp = h.brain.act[0];
    let jump = false;
    for (const r of [0, 1, 5, 6]) { if (Math.abs(inp[r] - prevInp[r]) > 0.25) jump = true; prevInp[r] = inp[r]; }
    jumpT = jump && h.v > 2 ? 1.0 : jumpT - STEP;
    if (jump && h.v > 2) jumpTs.push(k * STEP);
    const inJump = jumpT > 0;
    if (inJump) add('mJump', h.v * STEP);
    const straight = inp[16] < 0.02 && Math.abs(inp[9]) < 0.08 && h.v > 6;
    if (straight) add('mStraight', h.v * STEP);
    if (h.v > 2 && Math.abs(s) > 0.2) { const g = Math.sign(s); if (sgn && g !== sgn) { add('steerRev'); revT.push(k * STEP); add(inJump ? 'srJump' : 'srOther'); if (straight) add('srStraight'); } sgn = g; }
    // stop-go: throttle swinging between pushing and braking (beyond 0.3 either way)
    if (Math.abs(th) > 0.3) { const g = Math.sign(th); if (tsg && g !== tsg) { add('throttleRev'); add(h.v < 0.3 ? 'trStand' : h.leadGap < 30 ? 'trLead' : h.stopDist < 45 ? 'trLine' : 'trClear'); } tsg = g; }
    // output chatter: mean |change| of each output per step while moving
    if (h.v > 0.3) { add('nMove'); add('dSteer', Math.abs(s - prevS0)); add('dPedal', Math.abs(th - prevT0)); }
    prevS0 = s; prevT0 = th;
    // what the eye sees of the car itself (wobble.ts measures, everywhere the car goes over 6 m/s): front-wheel
    // reversals, swerves (yaw rate off its 0.5 s average by over 0.21 rad/s, 12 deg/s) and jerky speed changes
    let dh = h.h - prevH; if (dh > Math.PI) dh -= 2 * Math.PI; if (dh < -Math.PI) dh += 2 * Math.PI;
    const yaw = dh / STEP;
    yawEma += (yaw - yawEma) * (STEP / 0.5);
    if (h.v > 6) {
      add('mFast', h.v * STEP);
      const big = Math.abs(yaw - yawEma) > 0.21; if (big && !inSwerve) add('swerves'); inSwerve = big;
      const ws = h.car.wheel > 0.004 ? 1 : h.car.wheel < -0.004 ? -1 : 0; if (ws && wSgn && ws !== wSgn) add('wheelRev'); if (ws) wSgn = ws;
    } else inSwerve = false;
    // longitudinal: sign changes of acceleration beyond 1 m/s2 while moving (stop-go as the eye sees it)
    if (h.v > 0.3 && prevV > 0.3) { const acc = (h.v - prevV) / STEP; if (Math.abs(acc) > 1) { const g = Math.sign(acc); if (accel && g !== accel) add('accRev'); accel = g; } }
    // lag (a new trip resets the agent's count), and where it was lost: behind a standing queue, following moving
    // traffic, at a light or stop line, giving way to a crossing vehicle, or with none of these (a clear way, a junction
    // with no vehicle due within 3 s: not taking the gap)
    const dl = h.lag >= lag0 ? h.lag - lag0 : h.lag;
    add('lag', dl);
    add(h.yieldNow ? 'lagYield' : h.stopDist < 45 ? 'lagLine' : h.leadGap < 30 && h.leadV < 1 ? 'lagQueue' : h.leadGap < 40 ? 'lagFollow' : 'lagClear', dl);
    add('refMetres', h.vRef * STEP);
    if (h.v < 0.3) { add('standing', STEP); cur += STEP; } else { if (cur > 90) add('waits90'); cur = 0; }
    // standing behind a standing car: the gap a viewer sees (sampled once a second)
    if (k % 30 === 0) {
      if (h.v < 0.3 && h.leadV < 0.5 && h.leadGap < 30 && h.stopDist > 30) gaps.push(h.leadGap);
      if (h.v > 4 && h.leadV > 3 && h.leadGap < 40) heads.push(h.leadGap / h.v);
      // a clear straight street: how fast does it go
      if (h.leadGap > 35 && h.stopDist > 45 && h.corrGap > 25 && !h.yieldNow && h.vRef > CAR.vmax - 0.5) { add('clearSamples'); add('clearV', h.v); }
    }
  }
  if (cur > 90) add('waits90');
  // reversals in the 1 s after a jump vs the 1 s before one (does the jump lead the reversal, or the steering the jump?)
  for (const t of revT) {
    let after = false, before = false;
    for (const j of jumpTs) { if (t - j >= 0 && t - j < 1) after = true; if (j - t > 0 && j - t < 1) before = true; }
    if (after) add('revAfterJump'); if (before) add('revBeforeJump');
  }
  m.gapsN = gaps.length; m.gapsOver4 = gaps.filter((g) => g > 4).length; m.gapsOver8 = gaps.filter((g) => g > 8).length;
  m.gapsSum = gaps.reduce((p, q) => p + q, 0);
  m.headN = heads.length; m.headOver3 = heads.filter((x) => x > 3).length; m.headUnder08 = heads.filter((x) => x < 0.8).length;
  m.headSum = heads.reduce((p, q) => p + q, 0);
  // (the road rules) metres driven over the speed limit, beyond 3 km/h
  m.overSpeed = w.hero.overSpeedAll;
  return m;
}

const f1 = (x: number) => x.toFixed(1);
for (const file of process.argv.slice(2)) {
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  const brain = Brain.fromJSON(raw.brain ?? raw)!;
  const label = file.replace(/^.*[\/]/, '').replace(/\.json$/, '');
  const t: M = {};
  for (const seed of SEEDS) {
    const m = one(brain.clone(), seed, label);
    for (const k in m) t[k] = (t[k] ?? 0) + m[k];
    if (JSONL) console.log('DRIVE ' + JSON.stringify({ seed, min: MIN, m }));
    if (process.env.PER_DRIVE === '1') console.log(`   drive ${seed}: ${(m.metres / 1000 / (MIN / 60)).toFixed(1)} km/h (first third ${((m.metresFirst ?? 0) / 1000 / (MIN / 180)).toFixed(1)}, last third ${((m.metresLast ?? 0) / 1000 / (MIN / 180)).toFixed(1)}), standing ${(100 * (m.standing ?? 0) / (MIN * 60)).toFixed(0)}%, incidents ${Object.keys(m).filter((k) => k.startsWith('crash') || k.startsWith('lost') || k === 'red' || k.startsWith('stall')).reduce((p, k) => p + m[k], 0)}`);
  }
  const g = (k: string) => t[k] ?? 0;
  const hours = (MIN * SEEDS.length) / 60, km = g('metres') / 1000;
  console.log(`== ${label} (${MIN * SEEDS.length} min, ${SEEDS.length} drives): ${f1(km / hours)} km/h, ${f1(g('arrivals') / hours)} arrivals an hour`);
  const per = (k: string) => f1(g(k) / hours);
  const crashKeys = Object.keys(t).filter((k) => k.startsWith('crash') || k.startsWith('lost') || k.startsWith('stall') || k === 'red');
  console.log(`   incidents an hour: ${crashKeys.map((k) => `${k} ${per(k)}`).join(', ') || 'none'}`);
  console.log(`   weaving: ${f1(g('steerRev') / km)} steering reversals a km, steering work ${f1(g('steerWork') / km)} a km; stop-go: ${f1(g('throttleRev') / km)} throttle reversals a km; lane ${(g('laneM') / g('metres')).toFixed(2)} m`);
  console.log(`   PLAN steering reversals a km: within 1 s of a side-ray jump ${f1(g('srJump') / Math.max(0.001, g('mJump') / 1000))} (on ${f1(100 * g('mJump') / g('metres'))}% of the distance, ${f1(100 * g('srJump') / Math.max(1, g('steerRev')))}% of reversals), elsewhere ${f1(g('srOther') / Math.max(0.001, (g('metres') - g('mJump')) / 1000))}; on straight streets ${f1(g('srStraight') / Math.max(0.001, g('mStraight') / 1000))} (${f1(100 * g('mStraight') / g('metres'))}% of the distance)`);
  console.log(`   PLAN seen: front-wheel reversals ${f1(g('wheelRev') / Math.max(0.001, g('mFast') / 1000))} a km and swerves ${f1(g('swerves') / Math.max(0.001, g('mFast') / 1000))} a km over 6 m/s (${f1(100 * g('mFast') / g('metres'))}% of the distance); accel/brake swings (over 1 m/s2) ${f1(g('accRev') / km)} a km`);
  console.log(`   PLAN jump timing: reversals in the 1 s after a side-ray jump ${g('revAfterJump')}, in the 1 s before one ${g('revBeforeJump')} (of ${g('steerRev')})`);
  console.log(`   PLAN throttle reversals a km by situation: standing ${f1(g('trStand') / km)}, behind a car ${f1(g('trLead') / km)}, at a line ${f1(g('trLine') / km)}, clear ${f1(g('trClear') / km)}; output change a step while moving: steer ${(g('dSteer') / Math.max(1, g('nMove'))).toFixed(3)}, pedal ${(g('dPedal') / Math.max(1, g('nMove'))).toFixed(3)}; incidents ${crashKeys.reduce((p, k) => p + g(k), 0)} in ${f1(hours)} h`);
  console.log(`   road rules: right-of-way breaks ${per('rowBreaks')} an hour, speeding ${f1(g('overSpeed') / km)} m over the limit a km`);
  console.log(`   hanging back: ${f1(g('lag') / km)} m behind a good driver a km (the good driver would have covered ${f1(g('refMetres') / g('metres') * 100 - 100)}% more); standing ${f1(100 * g('standing') / (MIN * 60 * SEEDS.length))}% of the time, waits over 90 s ${per('waits90')} an hour`);
  console.log(`   where it hangs back (m a km): behind a standing queue ${f1(g('lagQueue') / km)}, following traffic ${f1(g('lagFollow') / km)}, at a light or line ${f1(g('lagLine') / km)}, giving way ${f1(g('lagYield') / km)}, clear way or a gap not taken ${f1(g('lagClear') / km)}`);
  console.log(`   standing behind a standing car: mean gap ${f1(g('gapsSum') / Math.max(1, g('gapsN')))} m, over 4 m ${f1(100 * g('gapsOver4') / Math.max(1, g('gapsN')))}%, over 8 m ${f1(100 * g('gapsOver8') / Math.max(1, g('gapsN')))}% | following a moving car: mean headway ${(g('headSum') / Math.max(1, g('headN'))).toFixed(2)} s, over 3 s ${f1(100 * g('headOver3') / Math.max(1, g('headN')))}%, under 0.8 s ${f1(100 * g('headUnder08') / Math.max(1, g('headN')))}% | clear straight street: ${f1(3.6 * g('clearV') / Math.max(1, g('clearSamples')))} km/h (limit 50)`);
}
const worst = Object.entries(spots).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 12);
if (worst.length) console.log('repeat spots:\n' + worst.map(([k, n]) => `   ${n}x ${k}`).join('\n'));
