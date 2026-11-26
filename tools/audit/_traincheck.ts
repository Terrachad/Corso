// @ts-nocheck — debug: does traffic density change a training trip's outcome?
import { readFileSync } from 'node:fs';
import { Streets } from '../../src/sim/streets';
import { Surface } from '../../src/sim/surface';
import { setRouteSurface, Route } from '../../src/sim/route';
import { Signals } from '../../src/sim/signals';
import { Agent, FITNESS } from '../../src/sim/agent';
FITNESS.risk = 8; FITNESS.stall = 80; FITNESS.crash = 150;
import { Brain } from '../../src/sim/brain';
import { Traffic } from '../../src/sim/traffic';
import { Obstacles } from '../../src/sim/obstacles';
import { Rng } from '../../src/sim/rng';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const streets = new Streets(city.graph); const surface = new Surface(city.asphalt); setRouteSurface(surface);
const signals = new Signals(streets, city.furniture, surface);
const brain = Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain);
const B = city.bounds.map((v) => v / 10);
const rng = new Rng(11);
for (let t = 0; t < 6; t++) {
  let nodes; do { const a = streets.nearest(B[0] + rng.next() * (B[2] - B[0]), B[1] + rng.next() * (B[3] - B[1]), 250, true), b = streets.nearest(B[0] + rng.next() * (B[2] - B[0]), B[1] + rng.next() * (B[3] - B[1]), 250, true); nodes = a >= 0 && b >= 0 ? streets.route(a, b) : null; } while (!nodes || nodes.length < 8);
  const route = new Route(streets, nodes, city.names);
  const out = [];
  for (const N of [0, 14, 45]) {
    const a = new Agent(brain); a.sig = signals; signals.time = (route.length * 7.31) % 1000; a.start(route);
    const obstacles = new Obstacles(); const traffic = N ? new Traffic(streets, city.names, new Rng(99 + t), N) : null;
    let near = 0;
    if (traffic) { traffic.sig = signals; traffic.bounds = B; traffic.bubble = 260; traffic.lodRadius = 120; obstacles.add(a); traffic.scatter(a.x, a.y, obstacles); }
    while (a.alive && a.time < route.length / 3 + 70) {
      if (traffic) { obstacles.clear(); obstacles.add(a); for (const c of traffic.cars) if (c.active) { obstacles.add(c); if (Math.hypot(c.x - a.x, c.y - a.y) < 40) near++; } traffic.update(1 / 30, a.x, a.y, obstacles); }
      signals.update(1 / 30); a.step(1 / 30, surface, traffic ? obstacles : null);
      if (a.hitBy && traffic) { traffic.retire(a.hitBy); a.hitBy = 0; }
    }
    out.push(`N${N}: fit ${a.fitness().toFixed(0)} close ${a.risk.toFixed(1)}s fate ${a.fate} t ${a.time.toFixed(0)} active ${traffic ? traffic.cars.filter((c) => c.active).length : 0} near-samples ${near}`);
  }
  console.log(`trip ${t} ${route.length.toFixed(0)} m |`, out.join(' | '));
}
