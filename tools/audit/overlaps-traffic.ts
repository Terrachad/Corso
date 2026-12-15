// @ts-nocheck — Do cars drive through each other? Runs the app's world headless (src/sim/appSetup.ts: 130 cars in a
// 540 m bubble, 10 trams, parked cars, the network's car cruising between landmarks) and, after every step, finds
// every pair of bodies whose drawn outlines overlap: traffic with traffic, with the network's car, with trams and
// with parked cars (a car in a tunnel and one on the street above never count). Each overlap is followed as an
// episode (the pair inside each other, until apart for a second), classified by what the two cars were doing when
// it began and where, and reported per class, per car-km and by spot. It also compares the simulated car with the
// sizes of the drawn models.
//   npx tsx tools/audit/overlaps-traffic.ts [minutes per seed] [seeds] [brain] [out.json]
//   env: START=spread (see begin below), AT=x,y[,dx,dy] puts the network's car there at AT_T s (GOTO=x,y: then drives there), DEPTH=0.15 (m: the least overlap counted as one, see below), NEAR=160 (m: "in view" of the network's car),
//        SHOW=class[,class] prints each such episode with both cars' last 2 s, SIZES=0 skips the model sizes
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { CAR } from '../../src/sim/vehicle';
import { PARKED_IDS } from '../../src/sim/parking';
import { TRAM_MODULES } from '../../src/sim/trams';
import { Fate } from '../../src/sim/agent';
import { overlapDepth, TRAM_WIDTH } from '../../src/sim/outline';
import { Decks, levelsMeet } from '../../src/sim/decks';

const MIN = Number(process.argv[2] ?? 10);
const SEEDS = (process.argv[3] ?? '1,2,3,4').split(',').map(Number);
const BRAIN = process.argv[4] ?? 'public/brains/milano.json';
const OUT = process.argv[5] ?? '';
/** an overlap shallower than this (m, the least push that parts the two outlines) is a touch, not driving through:
 *  the bodies the simulation keeps apart are two circles each, whose ends are rounder than the drawn car's corners */
const DEPTH = Number(process.env.DEPTH ?? 0.15);
const NEAR = Number(process.env.NEAR ?? 160);
const SHOW = new Set((process.env.SHOW ?? '').split(',').filter(Boolean));
/** the drawn tram's width (public/models/tram.glb: its sides 1.3 to 1.35 m from the centre line; the simulation keeps
 *  cars clear of a 2.4 m tram, TRAM_WIDTH, so a car beside one is drawn up to 0.125 m into its flank: under DEPTH) */
const TRAM_W = Number(process.env.TRAM_W ?? 2.65);
/** the drawn models, mirrors included (the render side's measure), by the model a car wears: main.ts picks it from the
 *  car's tint (Fiat 500, Punto, Prius), the parked cars' layer from the spot's t in the same order. Counted apart, as
 *  "drawn": two cars clear by the simulation's 4.3 x 1.85 m can touch on screen, a Prius being 0.18 m longer */
const DRAWN = { fiat_500: [3.66, 1.88], punto: [4.07, 1.94], prius: [4.48, 2.0], hero: [3.77, 2.11] };
const modelOf = (t) => { const u = (t * 7.31) % 1; return u < 0.42 ? 'fiat_500' : u < 0.8 ? 'punto' : 'prius'; };
const parkedModel = (t) => ['fiat_500', 'punto', 'prius'][Math.floor(t * 3) % 3];
void TRAM_WIDTH;
const TRAM_IDS = 16_000_000;

const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
/** per road: the map's bridge flag (bit 4), for the decks (src/sim/decks.ts) */
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const bj = JSON.parse(readFileSync(BRAIN, 'utf8')).brain;

// ---------------------------------------------------------------- oriented rectangles
// (the same test traffic keeps its outlines apart with, src/sim/outline.ts)
const depth = overlapDepth;

// ---------------------------------------------------------------- the drawn models' sizes
function glbBounds(file) {
  const buf = readFileSync(file);
  const len = buf.readUInt32LE(12);
  const json = JSON.parse(buf.slice(20, 20 + len).toString('utf8'));
  const mul = (a, b) => { const o = new Array(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
  const trs = (n) => {
    if (n.matrix) return n.matrix;
    const [tx, ty, tz] = n.translation ?? [0, 0, 0], [qx, qy, qz, qw] = n.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = n.scale ?? [1, 1, 1];
    return [(1 - 2 * (qy * qy + qz * qz)) * sx, 2 * (qx * qy + qz * qw) * sx, 2 * (qx * qz - qy * qw) * sx, 0,
      2 * (qx * qy - qz * qw) * sy, (1 - 2 * (qx * qx + qz * qz)) * sy, 2 * (qy * qz + qx * qw) * sy, 0,
      2 * (qx * qz + qy * qw) * sz, 2 * (qy * qz - qx * qw) * sz, (1 - 2 * (qx * qx + qy * qy)) * sz, 0, tx, ty, tz, 1];
  };
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const visit = (i, parent) => {
    const n = json.nodes[i], m = mul(parent, trs(n));
    if (n.mesh !== undefined) for (const p of json.meshes[n.mesh].primitives) {
      const a = json.accessors[p.attributes.POSITION];
      if (!a?.min) continue;
      for (let c = 0; c < 8; c++) {
        const v = [c & 1 ? a.max[0] : a.min[0], c & 2 ? a.max[1] : a.min[1], c & 4 ? a.max[2] : a.min[2]];
        for (let r = 0; r < 3; r++) { const w = m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]; lo[r] = Math.min(lo[r], w); hi[r] = Math.max(hi[r], w); }
      }
    }
    for (const c of n.children ?? []) visit(c, m);
  };
  const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const r of json.scenes[json.scene ?? 0].nodes) visit(r, id);
  return { lo, hi };
}
const sizes = [];
if (process.env.SIZES !== '0') {
  for (const f of ['cars/fiat_500.glb', 'cars/punto.glb', 'cars/prius.glb', 'cars/fiat_500.atlas.glb', 'cars/punto.atlas.glb', 'cars/prius.atlas.glb', 'hero.glb']) {
    const p = `public/models/${f}`;
    if (!existsSync(p)) continue;
    const { lo, hi } = glbBounds(p);
    // nose at +x, up +y, right +z (tools/blender/modern_cars.py)
    sizes.push({ model: f, length: +(hi[0] - lo[0]).toFixed(2), width: +(hi[2] - lo[2]).toFixed(2), height: +(hi[1] - lo[1]).toFixed(2), centreX: +((hi[0] + lo[0]) / 2).toFixed(2), centreZ: +((hi[2] + lo[2]) / 2).toFixed(2) });
  }
  console.log(`simulated car: ${CAR.length} x ${CAR.width} m (the outline counted here); its body for collisions: two circles r 1.05 m at +-1.15 m, ${(2 * (1.15 + 1.05)).toFixed(2)} x 2.10 m, touching below 1.89 m between circle centres (${(2.3 + 1.89).toFixed(2)} m nose to tail, 1.89 m side by side)`);
  for (const s of sizes) console.log(`  drawn ${s.model.padEnd(24)} ${s.length.toFixed(2)} x ${s.width.toFixed(2)} m (h ${s.height.toFixed(2)}), centre off ${s.centreX.toFixed(2)} along, ${s.centreZ.toFixed(2)} across${s.length > CAR.length + 0.05 ? `  LONGER than the simulated car by ${(s.length - CAR.length).toFixed(2)} m` : ''}`);
}

// ---------------------------------------------------------------- the run
const eps = [];               // finished episodes
const epsD = [];              // the same, by the drawn models' outlines
const totals = { steps: 0, carKm: 0, carSteps: 0 };
const overlapSteps = {};      // class -> steps with an overlap (>= DEPTH)
const guardedAll = {};        // traffic steps undone by the solid-body rule, by what they would have hit
const guardRuns = [];         // runs of them, a car at a time
const graded = new Map();     // outlines that overlap in plan, a deck between them (not counted)

for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  // (the app's first trip, the Castello to the Duomo, so that every episode replays in the app at ?seed=N&plans=0; the
  // network's car then cruises to landmarks the seed picks. START=spread: a start and first stop by seed instead)
  let a = lm.find((l) => l.label.includes('Castello')), b = lm.find((l) => l.label.includes('Duomo'));
  if (process.env.START === 'spread') {
    a = lm[seed % lm.length]; b = lm[(seed * 7 + 3) % lm.length];
    for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
  }
  // START=next: as the app opens at ?v=next (src/main.ts): trams 180 m apart, two route searches a step, and after the
  // first trip is set the car put on the bastione (HERO_START), 1.1 km from the Castello (tools/audit/start-knots.ts)
  if (process.env.START === 'next') { if (w.trams) w.trams.headway = 180; w.traffic.planBudget = 2; }
  w.begin(a, b);
  if (process.env.START === 'next') w.placeHero(-634, -1160, -0.23, 0.97);
  // AT=x,y[,dx,dy]: the network's car put on the street there (as the app's Place does) after AT_T s, traffic scattered
  // round it (in the page: hold, step to AT_T, world.placeHero and world.traffic.scatter, as tools/audit/_at.ts)
  const atT = Number(process.env.AT_T ?? 0);
  let placed = !process.env.AT;
  const place = () => { const [x, y, dx = 1, dy = 0] = process.env.AT.split(',').map(Number); w.placeHero(x, y, dx, dy); w.traffic.scatter(w.hero.x, w.hero.y, w.obstacles); if (process.env.GOTO) { const [gx, gy] = process.env.GOTO.split(',').map(Number); w.goTo({ x: gx, y: gy, label: 'goal' }); } placed = true; };
  const st = w.streets, T = w.traffic, sig = w.signals;
  const junc = new Map();
  for (let v = 0; v < st.count; v++) if (sig.degree[v] >= 3) { const k = `${Math.floor(st.x[v] / 20)},${Math.floor(st.y[v] / 20)}`; (junc.get(k) ?? junc.set(k, []).get(k)).push(v); }
  const nearJunction = (x, y, r = 10) => {
    const gx = Math.floor(x / 20), gy = Math.floor(y / 20);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const v of junc.get(`${gx + i},${gy + j}`) ?? []) if (Math.hypot(st.x[v] - x, st.y[v] - y) < r) return true;
    return false;
  };
  const roadOf = (r, s) => {
    if (!r) return '-';
    const k = Math.min(r.nodes.length - 2, Math.max(0, r.nodeAhead(s, 0) - 1));
    const rd = st.roadBetween(r.nodes[k], r.nodes[k + 1]);
    return rd >= 0 ? city.names[st.roadName[rd]] ?? 'unnamed' : '?';
  };
  // levels, counted here whatever the simulation does: the street 0, a tunnel 1 and its mouth 2 (Streets.levelAt), a
  // deck 3 and where it is low 4 (decks.ts, from the map's raised roads and their heights). A car on the Cavalcavia
  // Eugenio Bussa and one on Via Giuseppe Ferrari under it are not inside each other
  const decks = new Decks(st, st.roadDeck);
  const routeLevel = (r, s, x, y) => {
    let l = st.levelAt(r, s, x, y);
    if (l !== 0) return l;
    const N = r.nodes.length;
    let lo = 0, hi = N - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (r.s[r.nodeSample[m]] <= s) lo = m; else hi = m - 1; }
    const k = Math.min(lo, N - 2), a = r.nodes[k], b = r.nodes[k + 1];
    const d = decks.onRoad(st.roadBetween(a, b), a, b, x, y);
    return d >= 0 ? d : 0;
  };
  const pointLevel = (x, y) => (w.surface.isUnder(x, y) ? 1 : decks.pointLevel(x, y));
  // per car: when it last appeared (spawned or re-seeded), its pose a step ago, and a 2 s trace
  const born = new Map(), last = new Map(), trace = new Map(), tramBorn = new Map(), tramLast = new Map();
  const open = new Map();     // pair key -> episode
  const openD = new Map();    // the same for the drawn models' outlines
  const parkedGrid = new Map();
  if (w.parked) for (const [i, p] of w.parked.spots.entries()) {
    const b = { kind: 'parked', id: PARKED_IDS + i, x: p.x, y: p.z, h: p.h, l: CAR.length, w: CAR.width, lvl: p.lvl ?? pointLevel(p.x, p.z), v: 0, dl: DRAWN[parkedModel(p.t)][0], dw: DRAWN[parkedModel(p.t)][1] };
    const key = (Math.floor(b.x / 12) + 4096) * 8192 + Math.floor(b.y / 12) + 4096;
    (parkedGrid.get(key) ?? parkedGrid.set(key, []).get(key)).push(b);
  }
  // the solid-body rule's undone steps (src/sim/traffic.ts, drive): runs of them by car, where and against what
  const gRuns = new Map();
  T.onGuard = (c, by) => {
    let g = gRuns.get(c.id);
    if (!g || w.time - g.t1 > 0.5) { if (g) guardRuns.push(g); g = { seed, car: c.id, by, t0: +w.time.toFixed(2), t1: w.time, n: 0, x: +c.x.toFixed(1), y: +c.y.toFixed(1), road: roadOf(c.route, c.progress), blocker: c.blocker, ignore: c.ignore, ghost: c.ghostFor > 0, aside: +c.aside.toFixed(2), dHero: Math.round(Math.hypot(c.x - w.hero.x, c.y - w.hero.y)) }; gRuns.set(c.id, g); }
    g.n++; g.t1 = w.time;
  };
  const steps = Math.round((MIN * 60) / STEP);
  // (the network's own: the distance it drove and its incidents by reason)
  let heroM = 0;
  const why = {};
  w.on((e) => { if (e.type === 'crashed') why[e.reason] = (why[e.reason] ?? 0) + 1; });
  let tScatter = 0;
  for (let k = 0; k < steps; k++) {
    if (!placed && w.time >= atT - 1e-6) place();
    w.step(STEP);
    if (w.hero.fate === Fate.Driving) heroM += w.hero.v * STEP;
    const t = w.time;
    totals.steps++;
    // ---- the bodies drawn: the network's car, traffic, tram modules, parked cars (all as rectangles)
    const B = [];
    const h = w.hero;
    if (h.route) B.push({ kind: 'hero', id: h.id, x: h.x, y: h.y, h: h.h, l: CAR.length, w: CAR.width, lvl: routeLevel(h.route, h.progress, h.x, h.y), v: h.v, ref: h, dl: DRAWN.hero[0], dw: DRAWN.hero[1] });
    for (const c of T.cars) {
      if (!c.active) continue;
      totals.carKm += (c.car.v * STEP) / 1000; totals.carSteps++;
      const p = last.get(c.id);
      if (!p || Math.hypot(p.x - c.x, p.y - c.y) > 3) born.set(c.id, t);
      B.push({ kind: 'car', id: c.id, x: c.x, y: c.y, h: c.h, l: CAR.length, w: CAR.width, lvl: routeLevel(c.route, c.progress, c.x, c.y), v: c.car.v, ref: c, dl: DRAWN[modelOf(c.tint)][0], dw: DRAWN[modelOf(c.tint)][1] });
    }
    for (const c of T.cars) {
      if (!c.active) { last.delete(c.id); continue; }
      last.set(c.id, { x: c.x, y: c.y });
      let tr = trace.get(c.id);
      if (!tr) trace.set(c.id, (tr = []));
      tr.push([+t.toFixed(2), +c.x.toFixed(2), +c.y.toFixed(2), Math.round(c.h * 57.3), +c.car.v.toFixed(2), c.blocker, +Math.min(99, c.gap).toFixed(1), +Math.min(99, c.cGap).toFixed(1), c.ignore, +c.ghostFor.toFixed(1), +c.passFor.toFixed(1), +c.goFirst.toFixed(1), c.atLine ? 1 : 0, +c.stuck.toFixed(1), +c.aside.toFixed(2)]);
      if (tr.length > 60) tr.shift();
    }
    if (w.trams) for (const tm of w.trams.trams) {
      if (!tm.active) { tramLast.delete(tm); continue; }
      // (a tram that appeared, or turned round at a stub end, this second: its front jumped or its way flipped)
      const f = tm.bodies[0], p = tramLast.get(tm);
      if (!p) tramBorn.set(tm, { t, how: 'appeared' });
      else if (Math.cos(p.h - f.h) < 0) tramBorn.set(tm, { t, how: 'reversed' });
      else if (Math.hypot(p.x - f.x, p.y - f.y) > 3) tramBorn.set(tm, { t, how: 'appeared' });
      tramLast.set(tm, { x: f.x, y: f.y, h: f.h });
      let tr = trace.get(f.id);
      if (!tr) trace.set(f.id, (tr = []));
      tr.push([+t.toFixed(2), +f.x.toFixed(2), +f.y.toFixed(2), Math.round(f.h * 57.3), +tm.v.toFixed(2), tm.waitOn, +tm.dwell.toFixed(1), tm.dir, tm.line, +tm.waitFor.toFixed(1)]);
      if (tr.length > 60) tr.shift();
      tm.modules.forEach((m, i) => B.push({ kind: 'tram', id: tm.bodies[0].id + 8 + i, tram: tm, x: m.x, y: m.y, h: m.h, l: TRAM_MODULES[i].len, w: TRAM_W, lvl: pointLevel(m.x, m.y), v: tm.v }));
    }
    // ---- pairs, through a 12 m grid (parked cars in their own, built once)
    const grid = new Map();
    B.forEach((b, i) => { b.i = i; const key = (Math.floor(b.x / 12) + 4096) * 8192 + Math.floor(b.y / 12) + 4096; (grid.get(key) ?? grid.set(key, []).get(key)).push(b); });
    const now = new Set(), nowD = new Set();
    for (let i = 0; i < B.length; i++) {
      const a = B[i];
      if (a.kind === 'tram') continue;
      const gx = Math.floor(a.x / 12), gy = Math.floor(a.y / 12);
      const cand = [];
      for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) {
        for (const b of grid.get((gx + di + 4096) * 8192 + gy + dj + 4096) ?? []) if (b !== a && (b.kind === 'tram' || b.i > i)) cand.push(b);
        for (const b of parkedGrid.get((gx + di + 4096) * 8192 + gy + dj + 4096) ?? []) cand.push(b);
      }
      for (const b of cand) {
        if (!levelsMeet(a.lvl, b.lvl)) {
          // (apart by a deck: the earlier counts took these for overlaps; listed apart)
          if ((a.lvl >= 3 || b.lvl >= 3) && depth(a.x, a.y, a.h, a.l, a.w, b.x, b.y, b.h, b.l, b.w) >= DEPTH) {
            const k = `${seed} ${a.kind}${a.id}-${b.kind}${b.kind === 'tram' ? b.tram.bodies[0].id : b.id}`;
            const g = graded.get(k);
            if (g && t - g.t1 < 1) g.t1 = t; else graded.set(k, { seed, t0: +t.toFixed(2), t1: t, x: +((a.x + b.x) / 2).toFixed(1), y: +((a.y + b.y) / 2).toFixed(1), levels: `${a.lvl}/${b.lvl}`, n: (g?.n ?? 0) + 1 });
          }
          continue;
        }
        if (Math.hypot(a.x - b.x, a.y - b.y) > (a.l + b.l) / 2 + 2) continue;
        const d = depth(a.x, a.y, a.h, a.l, a.w, b.x, b.y, b.h, b.l, b.w);
        // (the drawn models' outlines, mirrors included: an episode of their own, counted apart)
        const dd = depth(a.x, a.y, a.h, a.dl ?? a.l, a.dw ?? a.w, b.x, b.y, b.h, b.dl ?? b.l, b.dw ?? b.w);
        if (dd > 0) {
          const k = `${a.id}-${b.kind === 'tram' ? 'T' + b.tram.bodies[0].id : b.id}`;
          nowD.add(k);
          let g = openD.get(k);
          if (!g) openD.set(k, (g = { seed, t0: +t.toFixed(2), t1: t, max: 0, pair: `${a.kind}-${b.kind}`, gone: 0, x: +((a.x + b.x) / 2).toFixed(1), y: +((a.y + b.y) / 2).toFixed(1), models: `${a.kind === 'car' ? modelOf(a.ref.tint) : a.kind}/${b.kind === 'car' ? modelOf(b.ref.tint) : b.kind === 'parked' ? 'parked' : b.kind}`, sim: 0 }));
          g.max = Math.max(g.max, dd); g.t1 = t; g.gone = 0; g.sim = Math.max(g.sim, d);
        }
        if (d <= 0) continue;
        const pairKey = b.kind === 'tram' ? `${a.id}-T${b.tram.bodies[0].id}` : `${a.id}-${b.id}`;
        if (now.has(pairKey)) { const e = open.get(pairKey); if (e) e.max = Math.max(e.max, d); continue; }
        now.add(pairKey);
        let e = open.get(pairKey);
        if (!e) {
          // ---- a new episode: what the two were doing
          const pairKind = `${a.kind}-${b.kind}`;
          const cars = [a, b].filter((x) => x.kind === 'car').map((x) => x.ref);
          const tags = [];
          for (const c of cars) {
            if (t - (born.get(c.id) ?? -99) < 1) tags.push('spawn');
            if (c.ghostFor > 0) tags.push('squeeze');
            if (c.passFor > 0) tags.push('knot-turn');
            if (c.goFirst > 0) tags.push('go-first');
            if (Math.abs(c.aside) > 0.1) tags.push('aside');
            if (c.route.ring[c.idx] === 1) tags.push('ring');
            for (const m of c.route.merges) if (m - c.progress > -6 && m - c.progress < 15) { tags.push('merge'); break; }
          }
          if (b.kind === 'tram') { const tb = tramBorn.get(b.tram); if (tb && t - tb.t < 1) tags.push(`tram-${tb.how}`); }
          const other = (c) => (c === a.ref ? b : a);
          for (const c of cars) if (c.ignore && c.ignore === other(c).id) tags.push(other(c).kind === 'hero' ? 'passes-hero' : 'passes');
          if (a.kind === 'hero' && h.fate === Fate.Crashed) tags.push('hero-crashed');
          if (a.kind === 'hero' && h.fate !== Fate.Driving && h.fate !== Fate.Crashed) tags.push('hero-' + ['driving', 'arrived', 'crashed', 'stalled', 'offroute', 'signal'][h.fate]);
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          if (nearJunction(mx, my)) tags.push('junction');
          if (T.onTrack && T.onTrack(mx, my)) tags.push('tracks');
          // relative heading, and how they meet
          const cs = Math.cos(b.h - a.h);
          const ax = Math.cos(a.h), ay = Math.sin(a.h);
          const lat = Math.abs(-(b.x - a.x) * ay + (b.y - a.y) * ax);
          let geo = cs > 0.85 ? (lat < 1.0 ? 'nose-to-tail' : 'side-by-side') : cs < -0.85 ? 'face-to-face' : 'across';
          if (b.kind === 'tram') geo = cs > 0.85 ? (lat < 1.6 ? 'behind or ahead, same way' : 'alongside, same way') : cs < -0.85 ? (lat < 1.6 ? 'nose to nose' : 'passing, other way') : 'across';
          if (b.kind === 'parked') geo = cs > 0.85 || cs < -0.85 ? 'along the kerb' : 'across';
          // who moved into whom: the one moving faster (the other standing)
          const movers = [a, b].filter((x) => x.v > 0.3).map((x) => x.kind).join('+') || 'none';
          // the situation: what made it, where the rules say so, else how the two met
          let sit;
          if (tags.includes('spawn')) sit = 'car appeared';
          else if (tags.includes('tram-appeared') || tags.includes('tram-reversed')) sit = tags.includes('tram-appeared') ? 'tram appeared' : 'tram turned round';
          else if (tags.includes('hero-crashed') || (a.kind === 'hero' && h.fate !== Fate.Driving)) sit = 'network car crashed';
          else if (tags.includes('squeeze')) sit = 'squeeze (knot)';
          else if (tags.includes('passes')) sit = 'pass (ring breaker)';
          else if (tags.includes('passes-hero')) sit = 'pass (network car)';
          else if (tags.includes('aside')) sit = 'edging aside';
          else sit = geo;
          const cls = `${pairKind}: ${sit}`;
          e = {
            seed, t0: +t.toFixed(2), t1: t, max: d, cls, pair: pairKind, sit, tags: [...new Set(tags)], movers, x: +mx.toFixed(1), y: +my.toFixed(1),
            a: { kind: a.kind, id: a.id, v: +a.v.toFixed(2), road: a.kind === 'car' ? roadOf(a.ref.route, a.ref.progress) : a.kind === 'hero' ? roadOf(h.route, h.progress) : '' },
            b: { kind: b.kind, id: b.kind === 'tram' ? b.tram.bodies[0].id : b.id, v: +b.v.toFixed(2), road: b.kind === 'car' ? roadOf(b.ref.route, b.ref.progress) : b.kind === 'hero' ? roadOf(h.route, h.progress) : '' },
            dHero: Math.round(Math.hypot(mx - h.x, my - h.y)),
            gone: 0,
            trace: [a, b].filter((x) => x.kind === 'car' || x.kind === 'tram').map((x) => x.kind === 'tram' ? { id: x.tram.bodies[0].id, tram: true, tr: (trace.get(x.tram.bodies[0].id) ?? []).slice() } : { id: x.id, tr: (trace.get(x.id) ?? []).slice() }),
          };
          if (a.kind === 'hero') e.trace.push({ id: 'hero', tr: [[t, h.x, h.y, h.h * 57.3, h.v, h.fate]] });
          open.set(pairKey, e);
        }
        e.max = Math.max(e.max, d); e.t1 = t; e.gone = 0;
        if (d >= DEPTH) overlapSteps[e.cls] = (overlapSteps[e.cls] ?? 0) + 1;
      }
    }
    for (const [key, g] of openD) {
      if (nowD.has(key)) continue;
      g.gone += STEP;
      if (g.gone >= 1) { openD.delete(key); epsD.push(g); }
    }
    // episodes apart for a second end
    for (const [key, e] of open) {
      if (now.has(key)) continue;
      e.gone += STEP;
      if (e.gone >= 1) { open.delete(key); eps.push(e); }
    }
  }
  for (const e of open.values()) eps.push(e);
  for (const g of openD.values()) epsD.push(g);
  for (const g of gRuns.values()) guardRuns.push(g);
  console.log(`seed ${seed}: ${MIN} min, ${eps.filter((e) => e.seed === seed && e.max >= DEPTH).length} overlaps (>= ${DEPTH} m), hero crashes ${w.stats.crashes} ${JSON.stringify(why)} in ${(heroM / 1000).toFixed(1)} km${T.guarded ? `, steps undone (would have driven into): ${JSON.stringify(T.guarded)}` : ''}`);
  for (const [k, n] of Object.entries(T.guarded ?? {})) guardedAll[k] = (guardedAll[k] ?? 0) + n;
}

// ---------------------------------------------------------------- the report
const deep = eps.filter((e) => e.max >= DEPTH);
const km = totals.carKm;
console.log(`\n${SEEDS.length} seeds x ${MIN} min: traffic drove ${km.toFixed(1)} car-km; ${deep.length} overlaps of ${DEPTH} m or more (${eps.length - deep.length} touches below), ${(deep.length / km).toFixed(3)} per car-km; ${deep.filter((e) => e.dHero < NEAR).length} within ${NEAR} m of the network's car`);
if (graded.size) {
  console.log(`grade-separated, not counted: ${graded.size} pairs overlapping in plan with a bridge deck between them (levels a/b; 3 a deck, 4 where it lands):`);
  for (const g of graded.values()) console.log(`  seed ${g.seed} t ${g.t0}-${g.t1.toFixed(1)} @${g.x},${g.y} levels ${g.levels}`);
}
if (Object.keys(guardedAll).length) console.log(`traffic steps undone because they would have driven into something: ${Object.entries(guardedAll).map(([k, n]) => `${k} ${n} (${(n / km).toFixed(2)}/car-km)`).join(', ')}`);
if (guardRuns.length) {
  console.log(`  in ${guardRuns.length} runs (a car's undone steps less than 0.5 s apart); the longest:`);
  for (const g of guardRuns.slice().sort((p, q) => q.n - p.n).slice(0, 8)) console.log(`    seed ${g.seed} t ${g.t0}-${g.t1.toFixed(1)} car ${g.car} x${g.n} into ${g.by} @${g.x},${g.y} ${g.road} (waits on ${g.blocker}, passing ${g.ignore}${g.ghost ? ', squeezing' : ''}, aside ${g.aside}) dHero ${g.dHero}`);
}
const by = {};
for (const e of deep) { const g = (by[e.cls] ??= { n: 0, near: 0, s: 0, max: 0, deep05: 0 }); g.n++; if (e.dHero < NEAR) g.near++; g.s += e.t1 - e.t0 + STEP; g.max = Math.max(g.max, e.max); if (e.max >= 0.5) g.deep05++; }
console.log(`\n${'class'.padEnd(34)} ${'n'.padStart(5)} ${'/car-km'.padStart(8)} ${'in view'.padStart(8)} ${'>=0.5m'.padStart(7)} ${'mean s'.padStart(7)} ${'deepest'.padStart(8)}`);
for (const [k, g] of Object.entries(by).sort((p, q) => q[1].n - p[1].n)) console.log(`${k.padEnd(34)} ${String(g.n).padStart(5)} ${(g.n / km).toFixed(3).padStart(8)} ${String(g.near).padStart(8)} ${String(g.deep05).padStart(7)} ${(g.s / g.n).toFixed(1).padStart(7)} ${g.max.toFixed(2).padStart(8)}`);
{
  const dd = epsD.filter((g) => g.max >= DEPTH), only = dd.filter((g) => g.sim < DEPTH);
  const by = {}; for (const g of dd) by[g.pair] = (by[g.pair] ?? 0) + 1;
  const mods = {}; for (const g of only) mods[g.models] = (mods[g.models] ?? 0) + 1;
  console.log(`
by the drawn models (mirrors included): ${dd.length} overlaps of ${DEPTH} m or more (${(dd.length / km).toFixed(3)} per car-km; ${Object.entries(by).map(([k, n]) => `${k} ${n}`).join(', ')}), ${only.length} of them where the simulation's outlines overlap less (${Object.entries(mods).map(([k, n]) => `${k} ${n}`).join(', ')})`);
}
const byPair = {};
for (const e of deep) { const g = (byPair[e.pair] ??= { n: 0, near: 0 }); g.n++; if (e.dHero < NEAR) g.near++; }
console.log(`
by pair: ${Object.entries(byPair).sort((p, q) => q[1].n - p[1].n).map(([k, g]) => `${k} ${g.n} (${(g.n / km).toFixed(3)}/car-km, ${g.near} in view)`).join(', ')}`);
const tagCount = {};
for (const e of deep) for (const t of e.tags) tagCount[t] = (tagCount[t] ?? 0) + 1;
console.log(`\ntags: ${Object.entries(tagCount).sort((p, q) => q[1] - p[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
// spots: 25 m cells
const spots = {};
for (const e of deep) { const k = `${Math.round(e.x / 25) * 25},${Math.round(e.y / 25) * 25}`; const s = (spots[k] ??= { n: 0, cls: {}, roads: {} }); s.n++; s.cls[e.cls] = (s.cls[e.cls] ?? 0) + 1; for (const r of [e.a.road, e.b.road]) if (r) s.roads[r] = (s.roads[r] ?? 0) + 1; }
console.log('\nworst spots (25 m):');
for (const [k, s] of Object.entries(spots).sort((p, q) => q[1].n - p[1].n).slice(0, 15)) console.log(`  ${k.padEnd(12)} ${String(s.n).padStart(3)}  ${Object.keys(s.roads).sort((p, q) => s.roads[q] - s.roads[p]).slice(0, 3).join(' / ')}  | ${Object.entries(s.cls).map(([c, n]) => `${c} ${n}`).join(', ')}`);
console.log('\ndeepest:');
for (const e of deep.slice().sort((p, q) => q.max - p.max).slice(0, 12)) console.log(`  seed ${e.seed} t ${e.t0} ${(e.t1 - e.t0).toFixed(1)} s depth ${e.max.toFixed(2)} ${e.cls} [${e.tags.join(' ')}] movers ${e.movers} @${e.x},${e.y} ${e.a.kind}${e.a.id} ${e.a.road} / ${e.b.kind}${e.b.id} ${e.b.road} dHero ${e.dHero}`);
for (const e of deep) if (SHOW.has(e.cls) || SHOW.has('all')) {
  console.log(`\n== seed ${e.seed} t ${e.t0}-${e.t1.toFixed(2)} depth ${e.max.toFixed(2)} ${e.cls} [${e.tags.join(' ')}] @${e.x},${e.y} ${e.a.kind}${e.a.id} (${e.a.road}) / ${e.b.kind}${e.b.id} (${e.b.road})`);
  for (const c of e.trace) { console.log(`  ${c.id}: ${c.tram ? 't x y h v waitOn dwell dir line waitFor (front)' : 't x y h v blocker gap cGap ignore ghost pass goFirst atLine stuck aside'}`); for (const r of c.tr.slice(-12)) console.log(`    ${r.join(' ')}`); }
}
if (OUT) writeFileSync(OUT, JSON.stringify({ minutes: MIN, seeds: SEEDS, brain: BRAIN, depth: DEPTH, carKm: km, sizes, guarded: guardedAll, guardRuns, graded: [...graded.values()], drawn: epsD.filter((g) => g.max >= DEPTH), by, spots, episodes: eps.map(({ trace, ...e }) => e) }, null, 1));
