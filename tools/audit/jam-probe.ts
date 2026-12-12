// @ts-nocheck - Who makes a jam? Re-drives one app drive exactly as tools/audit/viewer.ts does (same world, same seed,
// same steps: the drives replay bit for bit) and, whenever the network's car has stood 30 s and 75 s in a row, writes
// what holds it and what it holds:
//   - what it stands behind (Traffic.heroLead), and the chain of waits from there (each car's blocker; a standing
//     tram's through Trams.waitOn), until the chain ends, comes back to the network's car (a ring through it), or
//     closes on itself without it (a knot the world made);
//   - the cars waiting on the network's car, and how (a queue behind it; giving way to its path; its body in the
//     junction box ahead of them);
//   - where it stands: metres to the nearest junction node (3 or more streets), to its next stop line, the gap ahead,
//     whether a light or a give-way holds it.
// Also every stall the viewer would count (reason 'stalled', still over 89 s), classified as the viewer does.
//
//   CARS=130 TRAMS=10 MIN=15 npx tsx tools/audit/jam-probe.ts <brain.json> <seed>     (one JSON line per snapshot)
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { PARKED_IDS } from '../../src/sim/parking';
import { BlackBox } from './blackbox';

const TRAM_IDS = 16_000_000;
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const MIN = Number(process.env.MIN ?? 15);
const [file, seedArg] = process.argv.slice(2);
const seed = Number(seedArg);
const raw = JSON.parse(readFileSync(file, 'utf8'));
const brain = Brain.fromJSON(raw.brain ?? raw)!.clone();

// the same construction as viewer.ts one()
const lm = city.landmarks.map(([l, x, y]: [string, number, number]) => ({ label: l, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, brain, lm, seed, city.bounds.map((v: number) => v / 10));
setupLikeApp(w, city.trams);
let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
// START=next: as the app opens at ?v=next (src/main.ts): trams 180 m apart, two route searches a step, and after the
// first trip is set the car put on the bastione (HERO_START), 1.1 km from the Castello (tools/audit/start-knots.ts)
if (process.env.START === 'next') { if (w.trams) w.trams.headway = 180; w.traffic.planBudget = 2; }
w.begin(a, b);
if (process.env.START === 'next') w.placeHero(-634, -1160, -0.23, 0.97);
const bb = new BlackBox(w.surface, w.trams ? (x, y) => w.trams!.nearTrack(x, y, 1.5) : null);

// junction nodes: 3 or more distinct neighbours
const S = w.streets, nbr = new Map<number, Set<number>>();
for (let i = 0; i < S.segA.length; i++) {
  const p = S.segA[i], q = S.segB[i];
  (nbr.get(p) ?? nbr.set(p, new Set()).get(p)!).add(q);
  (nbr.get(q) ?? nbr.set(q, new Set()).get(q)!).add(p);
}
const junctions: number[] = [];
for (const [n, s] of nbr) if (s.size >= 3) junctions.push(n);
const nearJunction = (x: number, y: number) => {
  let best = Infinity;
  for (const n of junctions) { const d = Math.hypot(S.x[n] - x, S.y[n] - y); if (d < best) best = d; }
  return Math.round(best * 10) / 10;
};

const T = w.traffic as any;
const out = (o: object) => console.log(JSON.stringify({ seed, ...o }));
const r1 = (v: number) => Math.round(v * 10) / 10;

function snapshot(tag: string) {
  const h = w.hero;
  // every car whose wait leads to the network's car (the queue behind it, those giving way to it, and so on back)
  const onHeroIds = new Set<number>();
  for (let grow = true; grow;) {
    grow = false;
    for (const c of T.cars) if (c.active && !onHeroIds.has(c.id) && (c.blocker === h.id || onHeroIds.has(c.blocker))) { onHeroIds.add(c.id); grow = true; }
  }
  // the chain of waits from what the network's car stands behind
  const chain: object[] = [];
  // Traffic.heroLead looks 12 m ahead, centre to centre: a car standing 8 m or more behind the one in front is not
  // seen by it (nor by the ring breaker). Then the chain starts from the nearest car or tram ahead within 25 m.
  let x = T.heroLead, end = 'nothing ahead (heroLead 0)', via = 'heroLead';
  if (!x) {
    const hx = Math.cos(h.h), hy = Math.sin(h.h);
    let best = 25;
    w.obstacles.near(h.x, h.y, 25, (o: any) => {
      if (o.id < 1_000_000 || (o.id >= PARKED_IDS && o.id < TRAM_IDS)) return;
      const dx = o.x - h.x, dy = o.y - h.y, ahead = dx * hx + dy * hy;
      if (ahead > 2 && ahead < best && Math.abs(-dx * hy + dy * hx) < 2.5) { best = ahead; x = o.id; }
    });
    if (x) via = `nearest ahead (${r1(best)} m, beyond heroLead's reach)`;
  }
  const seen = new Set<number>();
  for (let k = 0; k < 40 && x; k++) {
    if (x < 1_000_000) { end = 'RING through the network car'; break; }
    if (onHeroIds.has(x) && k > 0) { end = 'RING through the network car (via the queue behind it)'; break; }
    if (seen.has(x)) { end = 'knot without the network car'; break; }
    seen.add(x);
    if (x >= TRAM_IDS) {
      const next = T.tramWaitOn ? T.tramWaitOn(x) : 0;
      chain.push({ tram: x, waitsOn: next });
      if (!next) { end = 'a tram that waits on nothing (stop, signal, or its own way)'; break; }
      x = next; continue;
    }
    if (x >= PARKED_IDS) { chain.push({ parked: x }); end = 'a parked car'; break; }
    const o = T.byId.get(x);
    if (!o) { end = 'unknown body'; break; }
    chain.push({ car: o.id, v: r1(o.v), stuck: r1(o.stuck), blocker: o.blocker, soft: o.soft, box: o.boxWait, atLine: o.atLine, toHero: r1(Math.hypot(o.x - h.x, o.y - h.y)) });
    if (!o.blocker) { end = o.atLine ? 'a car at a stop line' : o.v > 0.3 ? 'a moving car' : 'a car waiting on nothing'; break; }
    x = o.blocker;
  }
  // the cars waiting on the network's car
  const onHero = T.cars.filter((c: any) => c.active && c.blocker === h.id).map((c: any) => {
    const dx = c.x - h.x, dy = c.y - h.y, hx = Math.cos(h.h), hy = Math.sin(h.h);
    const ahead = dx * hx + dy * hy, side = -dx * hy + dy * hx;
    const behind = ahead < -1 && Math.abs(side) < 2.5;
    // its heading against the network car's: facing it (oncoming), crossing its way, or going its way
    let rel = c.h - h.h; while (rel > Math.PI) rel -= 2 * Math.PI; while (rel < -Math.PI) rel += 2 * Math.PI;
    const deg = Math.abs((rel * 180) / Math.PI);
    const dir = deg > 135 ? 'facing' : deg > 45 ? 'crossing' : behind ? 'behind' : 'sameWay';
    // (Traffic's boxWait is set only with BOX=1, off by default: so 'box' never shows; dir says who it holds)
    return { car: c.id, stuck: r1(c.stuck), how: c.boxWait ? 'box' : c.soft ? 'givesWay' : behind ? 'queue' : 'other', dir, d: r1(Math.hypot(dx, dy)) };
  });
  let moving = 0;
  w.obstacles.near(h.x, h.y, 25, (o: any) => { if (o.id !== h.id && o.id < PARKED_IDS && o.v > 0.3) moving++; });
  out({
    tag, t: Math.round(w.time), x: Math.round(h.x), y: Math.round(h.y), v: r1(h.v), still: r1(h.still), lat: r1(h.lateral),
    junction: nearJunction(h.x, h.y), stopDist: r1(Math.min(h.stopDist, 999)), leadGap: r1(h.leadGap), leadV: r1(h.leadV),
    corrGap: r1(h.corrGap), yieldNow: h.yieldNow, out: Array.from(h.brain.act[h.brain.act.length - 1]).map(r1),
    heroLead: T.heroLead, via, chainEnd: end, chain, onHero, behindHero: onHeroIds.size, moving25: moving,
  });
}

w.on((e: any) => {
  if (e.type !== 'crashed' || e.reason !== 'stalled') return;
  const h = w.hero;
  let moving = 0;
  w.obstacles.near(h.x, h.y, 25, (o: any) => { if (o.id !== h.id && o.id < PARKED_IDS && o.v > 0.3) moving++; });
  out({ tag: 'STALL', t: Math.round(w.time), kind: h.still > 89 ? (moving === 0 ? 'jam, nothing moving' : '90 s wait, traffic moving') : 'other stall' });
});

// the last 50 s, sampled once a second: the network's car and every car within 40 m, so a standoff's approach can be
// read back (who moved into whose way)
const hist: any[] = [];
function sample() {
  const h = w.hero, cars: any[] = [];
  w.obstacles.near(h.x, h.y, 40, (o: any) => { if (o.id >= 1_000_000 && o.id < PARKED_IDS) cars.push({ id: o.id, x: o.x, y: o.y, h: o.h, v: o.v, b: T.byId.get(o.id)?.blocker ?? 0 }); });
  hist.push({ t: w.time, x: h.x, y: h.y, h: h.h, v: h.v, lat: h.lateral, out: Array.from(h.brain.act[h.brain.act.length - 1]), cars });
  if (hist.length > 50) hist.shift();
}
/** the approach to a standoff: the car in front's place in the network car's frame, second by second, until both stood */
function approach(id: number) {
  const rows: object[] = [];
  for (const s of hist) {
    const c = s.cars.find((o: any) => o.id === id);
    if (!c) continue;
    const hx = Math.cos(s.h), hy = Math.sin(s.h), dx = c.x - s.x, dy = c.y - s.y;
    let rel = c.h - s.h; while (rel > Math.PI) rel -= 2 * Math.PI; while (rel < -Math.PI) rel += 2 * Math.PI;
    rows.push({ t: Math.round(s.t), ahead: r1(dx * hx + dy * hy), side: r1(-dx * hy + dy * hx), relDeg: Math.round((rel * 180) / Math.PI), heroV: r1(s.v), heroLat: r1(s.lat), carV: r1(c.v), heroOut: s.out.map(r1), carWaitsOn: c.b });
  }
  return rows;
}

let s30 = false, s75 = false;
for (let k = 0; k < Math.round((MIN * 60) / STEP); k++) {
  w.step(STEP);
  if (w.hero.route) bb.record(w.hero, w.obstacles);
  if (k % 30 === 0) sample();
  const st = w.hero.still;
  if (st < 1) { s30 = false; s75 = false; }
  if (st >= 30 && !s30) {
    s30 = true; snapshot('still30');
    // the car the network car stands nose to nose with (if any): how did they get there
    const front = w.traffic.cars.filter((c: any) => c.active && c.blocker === w.hero.id).map((c: any) => c.id);
    const lead = T.heroLead;
    for (const id of new Set([lead, ...front].filter((x) => x >= 1_000_000 && x < PARKED_IDS))) out({ tag: 'approach', t: Math.round(w.time), car: id, rows: approach(id) });
  }
  if (st >= 75 && !s75) { s75 = true; snapshot('still75'); }
}
