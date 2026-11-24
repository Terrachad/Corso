// @ts-nocheck — why does the network's car get stuck? npx tsx tools/audit/stuck.ts [minutes] [seeds] [brain]
// Runs the World like the browser (autopilot cruise with traffic) and, whenever the hero has stood still
// for 8 s (or the World calls it stalled), records what it saw and did, then classifies the cause.
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { Light } from '../../src/sim/signals';
const MIN = Number(process.argv[2] ?? 15);
const SEEDS = (process.argv[3] ?? '1,2,3,4').split(',').map(Number);
const BRAIN = process.argv[4] ?? 'public/brains/milano.json';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const brainJSON = JSON.parse(readFileSync(BRAIN, 'utf8')).brain;
const landmarks = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const causes = {};
const examples = [];
let km = 0;
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(brainJSON), landmarks, seed, city.bounds.map((v) => v / 10));
  w.begin(landmarks.find((l) => l.label.includes('Castello')), landmarks.find((l) => l.label.includes('Duomo')));
  let logged = false, stalledEv = false;
  w.on((e) => { if (e.type === 'crashed' && e.reason === 'stalled') stalledEv = true; });
  const steps = Math.round((MIN * 60) / STEP);
  for (let k = 0; k < steps; k++) {
    w.step(STEP);
    const h = w.hero;
    km += h.v * STEP / 1000;
    if (h.still < 0.5) logged = false;
    const trigger = (h.still > 8 && !logged) || stalledEv;
    if (!trigger) continue;
    logged = true;
    const wasStalled = stalledEv; stalledEv = false;
    const inp = Array.from(h.brain.act[0]).map((v) => +v.toFixed(2));
    const out = Array.from(h.brain.act[h.brain.act.length - 1]).map((v) => +v.toFixed(2));
    const st = h.stops.stops[h.stops.idx];
    const stopInfo = st ? { kind: st.kind === 1 ? 'stopsign' : 'signal', dist: +(st.s - (h.progress + 2.15)).toFixed(1), light: st.kind === 1 ? '-' : ['green', 'amber', 'red'][w.signals.light(st.ctrl, st.group)], honoured: h.stops.honoured === h.stops.idx } : null;
    // cars around: relative to the hero's heading
    const fx = Math.cos(h.h), fy = Math.sin(h.h);
    const near = [];
    for (const c of w.traffic.cars) {
      if (!c.active) continue;
      const dx = c.x - h.x, dy = c.y - h.y, d = Math.hypot(dx, dy);
      if (d > 18) continue;
      near.push({ ahead: +(dx * fx + dy * fy).toFixed(1), side: +(-dx * fy + dy * fx).toFixed(1), v: +c.v.toFixed(1), stuck: +c.stuck.toFixed(0), dh: Math.round(((c.h - h.h) * 57.3 + 540) % 360 - 180) });
    }
    const minRay = Math.min(...h.rays);
    let cause = 'unknown';
    const ahead = near.filter((c) => c.ahead > 0 && Math.abs(c.side) < 2.6 && c.ahead < 14);
    if (stopInfo && stopInfo.kind === 'stopsign' && !stopInfo.honoured && stopInfo.dist < 15) cause = stopInfo.dist >= 5 ? 'stop sign: halted short of the 5 m zone' : 'stop sign: waiting';
    else if (stopInfo && stopInfo.light === 'red' && stopInfo.dist < 15) cause = 'red light (legit wait)';
    else if (ahead.length && ahead.every((c) => c.v < 0.3)) cause = ahead.some((c) => Math.abs(c.dh) > 120) ? 'face-to-face with traffic' : ahead.some((c) => Math.abs(c.dh) < 45) ? 'queued behind a stopped car' : 'crossing car stopped in front';
    else if (near.some((c) => c.ahead > 0 && c.ahead < 18 && c.v < 0.3)) cause = 'stopped car nearby, not in lane';
    else if (out[1] < 0 && minRay < 0.6 * 1) cause = 'network brakes: something close in rays';
    else if (out[1] < 0) cause = 'network brakes: nothing obvious';
    else cause = 'throttle on but not moving';
    causes[cause] = (causes[cause] ?? 0) + 1;
    if (examples.length < 40) examples.push({ seed, t: +w.time.toFixed(0), at: [Math.round(h.x), Math.round(h.y)], cause, stalled: wasStalled, still: +h.still.toFixed(0), stop: stopInfo, rays: h.rays.map((r) => +r.toFixed(1)), inp, out, near, left: +(h.route.length - h.progress).toFixed(0), minR: +h.route.minRadius.toFixed(1) });
  }
}
console.log(`hero km ${km.toFixed(1)} over ${SEEDS.length} seeds × ${MIN} min`);
console.log(causes);
for (const e of examples) console.log(JSON.stringify(e));
