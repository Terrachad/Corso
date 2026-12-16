// Jobs for tools/perf/live-bench.mjs that photograph Piazzale Biancamano in the first minutes after the app starts at
// ?v=next, the way it was reported locked: the page's own start (the first trip from the Castello, then the car put on
// the bastione, main.ts HERO_START), the car sent to Piazzale Biancamano at once, the world stepped (held, never shown
// meanwhile) to each of AT seconds after the start, and a frame from above at each: from the side the reported frame
// was taken from (azimuth 125) and, at the first minute, from the side of the earlier frames (71). Each job also says
// how many cars within 60 m of the piazzale have stood 20 s or more, the longest of them, and the longest any car near
// it stayed in a ring of waits (as tools/audit/start-knots.ts follows them, every half second). The page's world is
// not the tools' (not replayed bit for bit), so several seeds are taken, not one.
// SPOT=ancona takes Largo Paolo D'Ancona instead: the car is put down on Corso Magenta 250 m east of it (the traffic
// put down anew round it, as when the car is placed far away) and sent through the largo.
//   node tools/audit/knot-frames.mjs <prefix> <seed> <jobs.json>      then
//   node tools/perf/live-bench.mjs "v=next&seed=<seed>" <jobs.json> <out.json>
import { writeFileSync } from 'node:fs';

const [prefix, seed, out] = process.argv.slice(2);
if (!prefix || !seed || !out) { console.error('usage: node tools/audit/knot-frames.mjs <prefix> <seed> <jobs.json>'); process.exit(2); }
const AT = (process.env.AT ?? '30,55,180').split(',').map(Number);
const SPOT = { biancamano: { c: [-712, -845], to: [-690, -850], label: 'Piazzale Biancamano' }, ancona: { c: [-1112, 445], to: [-1240, 470], label: "Largo Paolo D'Ancona", from: [-865, 395] } }[process.env.SPOT ?? 'biancamano'];
const C = SPOT.c;

// installs window.__knots: steps the held world to a time, following the rings of waits near the piazzale
const setup = `(() => {
  const m = window.__milano, w = m.world, T = w.traffic, C = ${JSON.stringify(C)};
  m.hold(true);
  ${SPOT.from ? `{ const f = w.streets.nearest(${SPOT.from[0]}, ${SPOT.from[1]}, 60); m.place({ at: [w.streets.x[f], w.streets.y[f], -0.98, 0.2] }); }` : ''}
  const n = w.streets.nearest(${SPOT.to[0]}, ${SPOT.to[1]}, 60);
  w.goTo({ x: w.streets.x[n], y: w.streets.y[n], label: ${JSON.stringify(SPOT.label)} });
  const byId = new Map(T.cars.map((c) => [c.id, c]));
  const inRing = new Map();
  const k = window.__knots = { t0: w.time, ringMax: 0, rings: 0, seen: new Set() };
  const next = (id) => id < 1e6 ? (T.heroLead || 0) : id >= 16e6 ? (T.tramWaitOn ? T.tramWaitOn(id) : 0) : id >= 8e6 ? 0 : (byId.get(id)?.active ? byId.get(id).blocker : 0);
  const tramOf = (id) => (id >= 16e6 ? Math.floor(id / 16) * 16 : id);
  k.sample = () => {
    const now = new Set();
    for (const c of T.cars) {
      if (!c.active || !c.blocker || now.has(c.id)) continue;
      const path = [c.id], pos = new Map([[c.id, 0]]);
      let x = c.blocker;
      for (let i = 0; i < 60 && x; i++) {
        const key = tramOf(x);
        if (pos.has(key)) {
          const loop = path.slice(pos.get(key));
          const cars = loop.filter((q) => q >= 1e6 && q < 8e6).map((q) => byId.get(q));
          if (cars.some((o) => Math.hypot(o.x - C[0], o.y - C[1]) < 60)) {
            for (const o of cars) now.add(o.id);
            const id = loop.slice().sort().join(',');
            if (!k.seen.has(id)) { k.seen.add(id); k.rings++; }
          }
          break;
        }
        pos.set(key, path.length); path.push(key);
        x = next(x);
      }
    }
    for (const id of [...inRing.keys()]) if (!now.has(id)) inRing.delete(id);
    for (const id of now) { const a = (inRing.get(id) ?? 0) + 0.5; inRing.set(id, a); k.ringMax = Math.max(k.ringMax, a); }
  };
  k.to = (t) => { let s = 0; while (w.time - k.t0 < t) { w.step(); if (++s % 15 === 0) k.sample(); } };
  k.state = () => {
    const near = T.cars.filter((c) => c.active && Math.hypot(c.x - C[0], c.y - C[1]) < 60);
    const trams = w.trams ? w.trams.trams.filter((t) => t.active && t.modules.some((q) => Math.hypot(q.x - C[0], q.y - C[1]) < 60)).map((t) => ({ v: +t.v.toFixed(1), waitOn: t.waitOn })) : [];
    return { at: +(w.time - k.t0).toFixed(1), near: near.length, standing20: near.filter((c) => c.stuck >= 20).length, longest: +Math.max(0, ...near.map((c) => c.stuck)).toFixed(1), rings: k.rings, ringMax: k.ringMax, heroStill: +(w.hero.still ?? 0).toFixed(1), hero: [+w.hero.x.toFixed(0), +w.hero.y.toFixed(0)], trams };
  };
  return { t0: +w.time.toFixed(1) };
})()`;

const step = (at, shots) => `(async () => {
  const m = window.__milano, k = window.__knots;
  k.to(${at});
  const said = k.state();
  said.shots = [];
  for (const [file, az] of ${JSON.stringify(shots)}) said.shots.push(await m.shot(file, { cam: [${C[0]}, ${C[1]}, 105, 0.35, az] }, 1, 'sera'));
  return said;
})()`;

const jobs = [{ name: `${prefix} s${seed} setup`, timeoutS: 30, expr: setup }];
AT.forEach((at, i) => {
  const base = `knots-${prefix}-s${seed}-${at}`;
  // (the window, interface and all, as last drawn: the reported side)
  const shots = [[`${base}-a125`, 125], ...(i === 1 ? [[`${base}-a71`, 71]] : [])].reverse();
  jobs.push({ name: `${prefix} s${seed} ${at}s`, timeoutS: 600, expr: step(at, shots), file: `review/knots/${prefix}-s${seed}-${at}-window.jpg` });
});
writeFileSync(out, JSON.stringify(jobs, null, 1));
console.log(`${jobs.length} jobs -> ${out}`);
