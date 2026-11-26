// @ts-nocheck — debug: the 48 validation trips of train-par, how each ends, with and without traffic
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { Surface } from '../../src/sim/surface';
import { Rng } from '../../src/sim/rng';
import { Brain } from '../../src/sim/brain';
import { Agent } from '../../src/sim/agent';
import { randomTrip } from '../../src/sim/trips';
import { Obstacles } from '../../src/sim/obstacles';
import { Traffic } from '../../src/sim/traffic';
import { Signals } from '../../src/sim/signals';
import { Route, setRouteSurface } from '../../src/sim/route';
import { Trams } from '../../src/sim/trams';
import { tramLines } from '../../src/sim/appSetup';
const DT = 1 / 30, TRAFFIC = Number(process.env.TRAFFIC ?? 45), ONLY = process.env.ONLY;
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const streets = new Streets(city.graph);
// one-way streets with tram tracks keep their lane right, as in the app (Streets.markTramEdges)
streets.markTramEdges(tramLines(city.trams)); const surface = new Surface(city.asphalt); setRouteSurface(surface);
const BOUNDS = city.bounds.map((v) => v / 10);
const signals = new Signals(streets, city.furniture, surface); const tramPolys = tramLines(city.trams);
const brain = Brain.fromJSON(JSON.parse(readFileSync(process.argv[2] ?? 'public/brains/milano.json', 'utf8')).brain);
const trip = (r, min, max, tight) => { for (let k = 0; ; k++) { const t = randomTrip(streets, r, city.names, { min, max, radius: 1600, bounds: BOUNDS }); if (t && (!tight || t.minRadius < 6 || k > 200)) return t; } };
const vr = new Rng(424242);
const val = Array.from({ length: 48 }, (_, k) => trip(vr, 500, 1400, k % 2 === 0));
const F = ['drive', 'arrived', 'crashed', 'stalled', 'offroute', 'red'];
const tally = {};
val.forEach((route, k) => {
  if (ONLY && !ONLY.split(',').includes(String(k))) return;
  const seed = k % 2 === 0 ? 7000 + k : 0;
  const a = new Agent(brain); a.sig = signals; signals.time = (route.length * 7.31) % 1000; a.start(route);
  const limit = route.length / 3 + 70; let why = '';
  if (seed) {
    const obstacles = new Obstacles(); const traffic = new Traffic(streets, city.names, new Rng(seed), TRAFFIC);
    traffic.sig = signals; traffic.bounds = BOUNDS; traffic.bubble = 260; traffic.lodRadius = 120;
    const trams = new Trams(tramPolys, seed, 6); trams.bubble = 450; trams.onBlocked = (id) => traffic.retire(id); trams.retireBeyond = 0; trams.hideBeyond = 0; trams.orient(streets); traffic.onTrack = (x, y) => trams.nearTrack(x, y);
    obstacles.add(a); traffic.scatter(a.x, a.y, obstacles);
    while (a.alive && a.time < limit) {
      obstacles.clear(); obstacles.add(a); for (const c of traffic.cars) if (c.active) obstacles.add(c);
      trams.addTo(obstacles); trams.update(DT, a.x, a.y, obstacles);
      traffic.update(DT, a.x, a.y, obstacles); signals.update(DT); a.step(DT, surface, obstacles);
      if (a.hitBy) { traffic.retire(a.hitBy); a.hitBy = 0; }
    }
    if (a.fate !== 1 && process.env.CHAIN) {
      let o = null, best = 99;
      for (const c of traffic.cars) if (c.active) { const d = Math.hypot(c.x - a.x, c.y - a.y); const f = (c.x - a.x) * Math.cos(a.h) + (c.y - a.y) * Math.sin(a.h); if (f > 0 && d < best) { best = d; o = c; } }
      const seen = new Set();
      for (let n = 0; o && n < 8 && !seen.has(o.id); n++) {
        seen.add(o.id);
        console.log(`   ${n} id${o.id} at ${o.x.toFixed(0)},${o.y.toFixed(0)} v${o.v.toFixed(1)} stuck ${o.stuck?.toFixed(0)} bl ${o.blocker} ig ${o.ignore} merge ${o.mergeYield ?? ''} gap ${o.gap?.toFixed?.(1) ?? ''} street ${city.names[o.route?.names?.[o.idx]] ?? ''} ring ${o.route?.ring?.[o.idx]}`);
        o = o.blocker ? traffic.byId.get(o.blocker) ?? (o.blocker === a.id ? (console.log('   -> hero'), null) : (console.log('   -> ' + o.blocker), null)) : null;
      }
    }
    if (a.fate !== 1 && process.env.CHAIN) for (const t of trams.trams) if (t.active && t.bodies.some((b) => Math.hypot(b.x - a.x, b.y - a.y) < 60)) {
      const w = traffic.byId.get(t.waitOn);
      console.log(`   tram ${t.bodies.map((b) => b.id).join('/')} v${t.v.toFixed(1)} dwell ${t.dwell.toFixed(0)} waitOn ${t.waitOn} for ${t.waitFor.toFixed(0)} ${w ? `-> car at ${w.x.toFixed(0)},${w.y.toFixed(0)} v${w.v.toFixed(1)} stuck ${w.stuck.toFixed(0)} bl ${w.blocker} ig ${w.ignore} d-hero ${Math.hypot(w.x - a.x, w.y - a.y).toFixed(0)} cB ${w.cBlocker} carH ${(w.h * 57.3).toFixed(0)} tramH ${(t.bodies[0].h * 57.3).toFixed(0)} tramFront ${t.bodies[0].x.toFixed(0)},${t.bodies[0].y.toFixed(0)} carInTram along ${(((w.x - t.bodies[0].x) * Math.cos(t.bodies[0].h) + (w.y - t.bodies[0].y) * Math.sin(t.bodies[0].h))).toFixed(1)} side ${(((w.y - t.bodies[0].y) * Math.cos(t.bodies[0].h) - (w.x - t.bodies[0].x) * Math.sin(t.bodies[0].h))).toFixed(1)} blIsTram ${t.bodies.some((b) => b.id === w.blocker)} street ${city.names[w.route.names?.[w.idx]] ?? w.route.name?.(w.idx) ?? ''}` : t.waitOn === a.id ? '-> HERO' : ''}`);
    }
    const near = traffic.cars.filter((c) => c.active && Math.hypot(c.x - a.x, c.y - a.y) < 12).length;
    why = `near ${near} lead ${a.brain.act[0][14].toFixed(2)}`;
  } else while (a.alive && a.time < limit) { signals.update(DT); a.step(DT, surface, null); }
  const timeout = a.alive; if (a.alive) a.fate = 3;
  const key = `${seed ? 'traffic' : 'empty'} ${F[a.fate]}${timeout ? ' (time)' : ''}`;
  tally[key] = (tally[key] ?? 0) + 1;
  if (a.fate !== 1) console.log(`#${k} ${route.length.toFixed(0)} m minR ${route.minRadius.toFixed(1)} ${key} at ${a.x.toFixed(0)},${a.y.toFixed(0)} t ${a.time.toFixed(0)} v ${a.v.toFixed(1)} idle ${a.idle.toFixed(1)} still ${a.still.toFixed(1)} lat ${a.lateral.toFixed(1)} prog ${a.progress.toFixed(0)} ${why}`);
});
console.log(tally);
