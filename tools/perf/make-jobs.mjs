// Writes the live harness's job files (tools/perf/live-bench.mjs) from functions, so no expression is escaped by hand.
// A job's expression is a function's own source called in the page with its arguments: `(<fn>)(<args as JSON>)`.
//
//   node tools/perf/make-jobs.mjs        writes every list below into tools/perf/
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const job = (name, timeoutS, fn, ...args) => ({ name, expr: `(${fn.toString()})(${args.map((a) => JSON.stringify(a)).join(', ')})`, timeoutS });

/** the overview views by name (300, 1,200 and 2,500 m out), two more, and a longer frame record */
function views() {
  const V = __milano.VIEWS;
  V.O300 = { cam: [-520, -760, 300, 1.12, -60] };
  V.O1200 = { cam: [-300, -420, 1200, 0.85, -90] };
  V.O2500 = { cam: [-222, -406, 2500, 0.6, -90] };
  // (the north-east diagonal where the far-plane cut once failed, and the junction in the reported picture)
  V.NE300 = { cam: [1450, -1500, 300, 1.2, 134] };
  V.J95 = { cam: [-604, -711, 95, 0.75, -120] };
  __milano.stage.stats.keep = 4000;
  return { look: __milano.stage.lookName, gpu: __milano.stage.gpuName, quality: __milano.stage.qualityLevel, dpr: __milano.stage.pixelRatio };
}

/**
 * From the moment it starts until `seconds` have passed: every frame's interval, each program made or let go (by
 * name and the ends of its key), and each change of the quality and resolution the stage runs at. Nothing here pins
 * the stage: it is the app as it runs. `tour`: [seconds, step] pairs the page is put through meanwhile.
 */
function trace(seconds, tour) {
  const m = __milano, R = m.stage.renderer, ready = window.__readyAt, t0 = performance.now();
  const nl = String.fromCharCode(10);
  const key = (p) => { const k = (p.cacheKey ?? '').split(nl).join(' '); return `${p.name || '-'} | ${k.slice(0, 40)} ... ${k.slice(-90)}`; };
  const mode = (name) => () => document.querySelector(`[data-mode=${name}]`).click();
  const steps = {
    nightOn: () => m.ui.night.click(), nightOff: () => m.ui.night.click(),
    vespro: () => m.stage.setLook('vespro'), sera: () => m.stage.setLook('sera'),
    overview: () => m.ui.overview.click(), street: () => m.ui.overview.click(),
    evolve: mode('evolve'), drive: mode('drive'), autopilot: mode('autopilot'),
    sensors: () => m.ui.sensors.click(),
  };
  const plan = (tour ?? []).slice();
  const G = window.__perf?.governor, Pc = window.__perf?.pacer;
  let lastDrawn = Pc ? Pc.stats.drawn : 0;
  let prev = new Set(R.info.programs), last = 0, q = m.stage.qualityLevel, dpr = m.stage.pixelRatio, lod = G?.lodBias ?? 1;
  const events = [], long = [], iv = [];
  // (the frame statistics record each frame's parts meanwhile, so the longest can say where their time went)
  const st = m.stage.stats;
  if (st) { st.keep = 4000; st.clear(); st.detail = true; }
  return new Promise((res) => {
    const f = (t) => {
      const at = Math.round(t - ready), s = (performance.now() - t0) / 1000;
      while (plan.length && plan[0][0] <= s) { const [, name] = plan.shift(); steps[name](); events.push({ at, step: name }); }
      const now = new Set(R.info.programs);
      for (const p of now) if (!prev.has(p)) events.push({ at, added: key(p) });
      for (const p of prev) if (!now.has(p)) events.push({ at, removed: key(p) });
      prev = now;
      if (m.stage.qualityLevel !== q || m.stage.pixelRatio !== dpr || (G?.lodBias ?? 1) !== lod) { q = m.stage.qualityLevel; dpr = m.stage.pixelRatio; lod = G?.lodBias ?? 1; events.push({ at, quality: q, dpr, lod }); }
      // (with the beat on, the interval between frames drawn: a callback between two beats draws nothing)
      const drawn = Pc ? Pc.stats.drawn !== lastDrawn : true;
      if (Pc) lastDrawn = Pc.stats.drawn;
      if (drawn) {
        if (last) { iv.push(t - last); if (t - last > 34) long.push([at, Math.round(t - last)]); }
        last = t;
      }
      if (s < seconds) requestAnimationFrame(f);
      else {
        const a = iv.slice().sort((x, y) => x - y), pq = (p) => Math.round(a[Math.min(a.length - 1, Math.floor(a.length * p))] * 10) / 10;
        const pacer = Pc ? { vblank: Math.round(Pc.vblank * 100) / 100, interval: Math.round(Pc.interval * 100) / 100, blanks: Pc.blanks, ...Pc.stats } : null;
        const longest = st ? m.worstFrames('dt', 8) : null;
        if (st) st.detail = false;
        res({ startAfterReadyMs: Math.round(t0 - ready), frames: iv.length, p50: pq(0.5), p95: pq(0.95), p99: pq(0.99), worst: pq(1), over50: iv.filter((v) => v > 50).length, programs: R.info.programs.length, pacer, governorLog: G ? G.log.slice() : null, events, longFrames: long, longest });
      }
    };
    requestAnimationFrame(f);
  });
}

/** the long tasks since ready and the programs made since ready, from the load report (?perf=load) */
function afterReady() {
  const r = window.__loadReport(), ready = window.__readyAt;
  return {
    readyAtMs: Math.round(ready), longTasksAfterReady: r.longTasks.list.filter((t) => t.t >= ready - 50),
    programsMadeAfterReady: r.list.filter((p) => p.madeAt >= ready - 50).map((p) => ({ name: p.name, madeAfterReadyMs: p.madeAt - Math.round(ready), waitMs: p.waitMs })),
    longestBuilds: r.longestBuilds.slice(0, 6),
  };
}

/** one frame's draw calls by pass and kind at a named view, after it has settled */
async function census(view) {
  await __milano.bench({ view, seconds: 0.5, settle: 6 });
  return __milano.draws();
}

/**
 * Cars at their levels of detail: per model, a parked car near (x, z) photographed from a ladder of distances (what
 * the app shows), then at 14 m with each level forced. Then a traffic car the same way, and the cars that stand
 * closer to one another than a car is long (two bodies through each other), with their headings.
 */
async function carSheets(x, z) {
  const m = __milano, P = m.parked, F = P.fleet, T = m.modelTraffic, CAR = 4.3;
  m.hold(true);
  const types = F.types, typeOf = (s) => types[Math.floor(s.t * types.length) % types.length];
  const spots = P.nearest(x, z, 80), seen = new Map();
  for (const s of spots) if (!seen.has(typeOf(s))) seen.set(typeOf(s), s);
  const keep = [F.nearFrom, F.farFrom, T.nearFrom, T.farFrom];
  const back = () => { F.nearFrom = keep[0]; F.farFrom = keep[1]; T.nearFrom = keep[2]; T.farFrom = keep[3]; P.setSpots(P.spots); };
  const force = (fl, level) => () => {
    if (level === 'near') { fl.nearFrom = 1e9; fl.farFrom = 1e9; }
    else if (level === 'mid') { fl.nearFrom = 0; fl.farFrom = 1e9; }
    else { fl.nearFrom = 0; fl.farFrom = 0; }
    P.setSpots(P.spots);
  };
  const ladder = (fl) => [12, 30, 60, 90, 150].map((d) => ({ d, label: 'as drawn' })).concat(['near', 'mid', 'far'].map((l) => ({ d: 14, label: `${l} forced`, setup: force(fl, l), undo: back })));
  // (from above, as the reported picture was taken: 60 to 100 m up, looking down at the street)
  const POLAR = 0.8;
  const out = [];
  for (const [type, s] of seen) out.push(await __perf.lodSheet(`lod-parked-${type.replace('_', '-')}`, [s.x, 0.7, s.z], ladder(F), 7, POLAR, (s.h * 180) / Math.PI + 60));
  // a traffic car (the simulation held): its model by the app's own mix
  const cars = m.world.traffic.cars.filter((t) => t.active && !t.under).map((t) => ({ t, d: Math.hypot(t.car.x - x, t.car.y - z) })).sort((a, b) => a.d - b.d);
  const modelOf = (t) => { const u = (t * 7.31) % 1; return u < 0.42 ? 'fiat_500' : u < 0.8 ? 'punto' : 'prius'; };
  const done = new Set();
  for (const { t } of cars) {
    const type = modelOf(t.tint);
    if (done.has(type)) continue;
    done.add(type);
    out.push(await __perf.lodSheet(`lod-traffic-${type.replace('_', '-')}`, [t.car.x, 0.7, t.car.y], ladder(T), 7, POLAR, (-t.car.h * 180) / Math.PI + 60));
    if (done.size === 3) break;
  }
  back();
  // bodies through each other: traffic and the network's own car, centres closer than a car's length
  const all = cars.filter((c) => c.d < 250).map(({ t }) => ({ x: t.car.x, z: t.car.y, h: t.car.h, who: 'traffic' }));
  all.push({ x: m.world.hero.x, z: m.world.hero.y, h: m.world.hero.h, who: 'hero' });
  const close = [];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const d = Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z);
    if (d < CAR) close.push({ a: all[i].who, b: all[j].who, d: Math.round(d * 100) / 100, at: [Math.round(all[i].x), Math.round(all[i].z)], headingDiffDeg: Math.round((((all[i].h - all[j].h) * 180) / Math.PI % 360 + 540) % 360 - 180) });
  }
  return { sheets: out, carsWithin250m: all.length, closerThanACar: close };
}

/** a ladder of distances on a point, as the app draws it: every family's levels change along it */
async function ladderSheet(name, x, y, z, ds, box, polar, az) {
  __milano.hold(true);
  return __perf.lodSheet(name, [x, y, z], ds.map((d) => ({ d, label: 'as drawn' })), box, polar, az);
}

/** the nearest street-row tree to (x, z), from the rows' own lists */
async function treeSheet(name, x, z, ds, polar = 1.25) {
  const A = __milano.avenue;
  let best = null, bd = Infinity;
  for (const pos of A.pos) for (let i = 0; i < pos.length; i += 2) { const d = Math.hypot(pos[i] - x, pos[i + 1] - z); if (d < bd) { bd = d; best = [pos[i], pos[i + 1]]; } }
  __milano.hold(true);
  return __perf.lodSheet(name, [best[0], 7, best[1]], ds.map((d) => ({ d, label: 'as drawn' })), 22, polar, 20);
}

/** the network's own car, from above as in the reported picture, out to where its small parts are left out */
async function heroSheet(name, ds, polar = 0.8, az) {
  const h = __milano.world.hero;
  __milano.hold(true);
  return __perf.lodSheet(name, [h.x, 0.8, h.y], ds.map((d) => ({ d, label: 'as drawn' })), 8, polar, az ?? (-h.h * 180) / Math.PI + 60);
}

/** the nearest park tree (the map's trees after the street ones) to (x, z) */
async function parkTreeSheet(name, x, z, ds) {
  const b = __milano.build, T = b.trees;
  let best = null, bd = Infinity;
  for (let i = b.streetTrees; i < T.length / 4; i++) { const d = Math.hypot(T[i * 4] - x, T[i * 4 + 1] - z); if (d < bd) { bd = d; best = [T[i * 4], T[i * 4 + 1]]; } }
  __milano.hold(true);
  return __perf.lodSheet(name, [best[0], 6, best[1]], ds.map((d) => ({ d, label: 'as drawn' })), 22, 1.25, 20);
}

/** a picture proof (`__milano.ab`, zero tolerance) of one switch: 'none' (the noise), 'single' (the flat blended layers
 *  in one pass) or 'batches' (the whole flat layers from above); `night`: the same at night */
async function proof(what, view, night) {
  const m = __milano, B = __perf.batches;
  const D = __perf.districts;
  const H = __perf.farHide;
  const toggles = { none: () => {}, single: (on) => m.flat(on), batches: (on) => { B.force = on; }, districts: (on) => { D.force = on; }, farhide: (on) => { if (H.hero) { H.hero.off = !on; H.trams.off = !on; } } };
  if (night) { m.ui.night.click(); await new Promise((r) => setTimeout(r, 4500)); }
  const r = await m.ab(`p-${what}-${view}${night ? '-night' : ''}`, view, 0, '', false, toggles[what]);
  if (B) B.force = null;
  if (D) D.force = null;
  if (H?.hero) { H.hero.off = false; H.trams.off = false; }
  if (night) { m.ui.night.click(); await new Promise((r2) => setTimeout(r2, 4500)); }
  return { differ: r.differ, max: r.max, box: r.box, callsOff: r.off?.calls?.scene, callsOn: r.on?.calls?.scene, levels: r.levels };
}

/** the shader text of the programs whose key holds `match`: as three wrote it, and as the browser translated it */
function shaderDump(match) {
  const R = __milano.stage.renderer, gl = R.getContext(), ext = gl.getExtension('WEBGL_debug_shaders');
  const out = [];
  for (const p of R.info.programs) {
    if (!(p.cacheKey ?? '').includes(match)) continue;
    const sh = gl.getAttachedShaders(p.program) ?? [];
    out.push({ key: (p.cacheKey ?? '').slice(-80), shaders: sh.map((x) => ({ type: gl.getShaderParameter(x, gl.SHADER_TYPE) === gl.VERTEX_SHADER ? 'vs' : 'fs', glsl: gl.getShaderSource(x), translated: ext ? ext.getTranslatedShaderSource(x) : null })) });
  }
  return out;
}

/** a held or driven view, timed on screen: `governed` leaves the governor and the beat at work, else pinned */
async function timed(view, drive, seconds, governed, night) {
  const m = __milano, Pc = window.__perf?.pacer;
  if (night) m.ui.night.click();
  const settle = night ? 5 : 6;
  // (beside the bench: the gaps between frames drawn, in the display's blanks, from the frame callbacks' own times)
  const gaps = [];
  let lastT = 0, lastN = Pc ? Pc.stats.drawn : 0, on = false;
  const tick = (t) => { if (!on) return; const n = Pc ? Pc.stats.drawn : lastN + 1; if (n !== lastN) { if (lastT) gaps.push(t - lastT); lastT = t; lastN = n; } requestAnimationFrame(tick); };
  setTimeout(() => { on = true; requestAnimationFrame(tick); }, (settle + 0.6) * 1000);
  const r = await m.bench({ view, drive, seconds, live: true, settle, governed });
  on = false;
  const vb = Pc?.vblank || 6.06, blanks = {};
  for (const g of gaps) { const k = Math.min(6, Math.round(g / vb)); blanks[k] = (blanks[k] ?? 0) + 1; }
  const gs = gaps.slice().sort((a, b) => a - b), gq = (p) => Math.round(gs[Math.min(gs.length - 1, Math.floor(gs.length * p))] * 10) / 10;
  if (night) { m.ui.night.click(); await new Promise((x) => setTimeout(x, 4000)); }
  const G = window.__perf?.governor;
  return { gaps: { n: gaps.length, p50: gq(0.5), p95: gq(0.95), p99: gq(0.99), max: gq(1), inBlanks: blanks, beat: Pc ? Math.round(Pc.interval * 100) / 100 : null }, gpu: r.gpu, dt: r.dt, gpuTotal: r.gpuTotal, calls: r.calls, tris: r.tris?.scene, frames: r.frames, spread: { frame: r.spread?.frame, draw: r.spread?.draw, sim: r.spread?.sim, sort: r.spread?.sort, hud: r.spread?.hud, gpu: r.spread?.gpu, dt: r.spread?.dt }, worst: r.worst?.slice(0, 5), look: r.look, metres: r.metres, size: r.size, governor: G ? { lod: G.lodBias, res: G.resolution, log: G.log.slice(-8) } : null };
}

/** from the street to the city view and back, as the button does, timed on screen */
async function move(governed) {
  const m = __milano, s = m.stage, st = s.stats;
  if (governed) delete s.adapt; else { s.adapt = () => {}; s.dpr = 1; s.setQuality(4); s.resize(); }
  m.place('A'); m.hold(false);
  const w = (t) => new Promise((r) => setTimeout(r, t * 1000));
  await w(5);
  st.keep = 4000; st.detail = true; st.clear();
  m.ui.overview.click(); await w(9); m.ui.overview.click(); await w(9); await w(0.3);
  const sum = st.summary(); st.detail = false;
  const G = window.__perf?.governor;
  return { dt: sum.dt, gpuTotal: sum.gpuTotal, calls: sum.calls, frames: sum.frames, spread: { frame: m.spreadOf().frame, draw: m.spreadOf().draw, gpu: m.spreadOf().gpu, dt: m.spreadOf().dt }, worst: m.worstFrames('dt').slice(0, 6), governor: G ? { lod: G.lodBias, res: G.resolution, log: G.log.slice(-8) } : null };
}

const viewRuns = (governed) => [
  job('views', 10, views),
  job('A held 10 s', 90, timed, 'A', false, 10, governed),
  job('drive from A 20 s', 120, timed, 'A', true, 20, governed),
  job('drive from M 20 s', 120, timed, 'M', true, 20, governed),
  job('night: A held 10 s', 120, timed, 'A', false, 10, governed, true),
  job('night: drive from A 20 s', 150, timed, 'A', true, 20, governed, true),
  job('overview 300 m held 10 s', 120, timed, 'O300', false, 10, governed),
  job('overview 1200 m held 10 s', 120, timed, 'O1200', false, 10, governed),
  job('overview 2500 m held 10 s', 120, timed, 'O2500', false, 10, governed),
  job('owner junction 95 m held 10 s', 120, timed, 'J95', false, 10, governed),
  job('street to overview and back', 120, move, governed),
];

/** the timer queries against the resolution at one view: held, `rounds` turns of full and 0.8 (`__milano.trial`) */
async function resTrial(view) {
  const m = __milano, S = m.stage;
  m.place(view);
  await m.bench({ view, seconds: 0.3, settle: 5 });
  const r = await m.trial([() => { S.setRenderScale(1); }, () => { S.setRenderScale(0.8); }], 5, 1.5);
  S.setRenderScale(1);
  return { view, full: r[0], at08: r[1], columns: 'scene, shadow, ao ms; total p50 ms; scene, shadow calls; scene ktris; draw cpu ms' };
}

const TOUR = [[1, 'nightOn'], [6, 'nightOff'], [11, 'vespro'], [14, 'sera'], [17, 'overview'], [27, 'street'], [36, 'evolve'], [42, 'autopilot'], [45, 'drive'], [49, 'autopilot'], [52, 'sensors'], [55, 'sensors']];

const lists = {
  'jobs-trace.json': [
    job('trace from ready, 20 s', 60, trace, 20),
    job('after ready', 20, afterReady),
  ],
  'jobs-tour.json': [
    job('views', 10, views),
    job('trace from ready, 20 s', 60, trace, 20),
    job('tour: night, looks, city view, modes, sensors', 120, trace, 60, TOUR),
    job('after ready', 20, afterReady),
  ],
  'jobs-lods.json': [
    job('views', 10, views),
    job('owner view, held', 120, async () => __milano.shot('lod-j95', __milano.VIEWS.J95)),
    job('cars', 300, carSheets, -604, -711),
    job('street row tree', 120, treeSheet, 'lod-row-tree', -634, -1160, [15, 35, 70, 140, 300, 600], 0.8),
    job('the network own car', 120, heroSheet, 'lod-hero', [12, 30, 60, 95, 150, 350]),
    job('the far city at the east edge of the map', 120, ladderSheet, 'lod-far-city', 1850, 10, -300, [300, 800, 1600, 3000], 600, 0.9, 180),
    job('park tree', 120, parkTreeSheet, 'lod-park-tree', -900, -300, [15, 35, 70, 140, 300, 600]),
    job('junction', 120, ladderSheet, 'lod-junction', -604, 2, -711, [40, 95, 200, 400, 800, 1600], 70, 1.0, -120),
    job('house fronts', 120, ladderSheet, 'lod-houses', -604, 10, -711, [25, 60, 150, 300, 600, 1200], 45, 1.3, -120),
  ],
  'jobs-proofs.json': [
    job('views', 10, views),
    job('noise at A, first', 240, proof, 'none', 'A'),
    job('noise at A, second', 240, proof, 'none', 'A'),
    ...['A', 'S', 'H', 'M', 'Z', 'T', 'D'].map((v) => job(`single at ${v}`, 240, proof, 'single', v)),
    job('single at A, night', 240, proof, 'single', 'A', true),
    ...['J95', 'O300', 'NE300', 'O1200', 'O2500'].map((v) => job(`batches at ${v}`, 240, proof, 'batches', v)),
    job('batches at O1200, night', 240, proof, 'batches', 'O1200', true),
    job('districts at O1200', 240, proof, 'districts', 'O1200'),
    job('districts at O2500', 240, proof, 'districts', 'O2500'),
    job('districts at O2500, night', 240, proof, 'districts', 'O2500', true),
    job('noise at O1200', 240, proof, 'none', 'O1200'),
  ],
  'jobs-views-pinned.json': viewRuns(false),
  'jobs-views-governed.json': viewRuns(true),
  'jobs-proofs-street.json': [
    job('views', 10, views),
    job('noise at A', 240, proof, 'none', 'A'),
    ...['A', 'S', 'H', 'M', 'Z', 'T', 'D'].map((v) => job(`whole layers at ${v}`, 240, proof, 'batches', v)),
    job('whole layers at A, night', 240, proof, 'batches', 'A', true),
    job('whole layers at M, night', 240, proof, 'batches', 'M', true),
  ],
  ...Object.fromEntries(['before', 'after'].map((tag) => [`jobs-frames-${tag}.json`, [
    job('views', 10, views),
    ...['O300', 'O1200', 'O2500', 'NE300', 'J95', 'A', 'M'].map((v) => job(`frame ${v}`, 120, async (name, view) => __milano.shot(name, view, 1, 'sera'), `fr-${tag}-${v.toLowerCase()}`, v)),
  ]])),
  'jobs-alt-short.json': [
    job('views', 10, views),
    job('A held 10 s', 90, timed, 'A', false, 10, false),
    job('drive from A 20 s', 120, timed, 'A', true, 20, false),
  ],
  'jobs-gpu-trial.json': [
    job('views', 10, views),
    job('resolution trial at 1,200 m', 180, resTrial, 'O1200'),
    job('resolution trial at A', 180, resTrial, 'A'),
  ],
  'jobs-proofs-farhide.json': [
    job('views', 10, views),
    job('far-hide at O1200', 240, proof, 'farhide', 'O1200'),
    job('far-hide at O1200, night', 240, proof, 'farhide', 'O1200', true),
    job('far-hide at O300', 240, proof, 'farhide', 'O300'),
    job('far-hide at O2500, night', 240, proof, 'farhide', 'O2500', true),
  ],
  'jobs-lods-above.json': [
    job('views', 10, views),
    job('the network own car, steeply from above', 120, heroSheet, 'lod-hero-above', [12, 30, 60, 95, 150, 350], 0.4),
    job('street row tree, steeply from above', 120, treeSheet, 'lod-row-tree-above', -634, -1160, [15, 35, 70, 140, 300, 600], 0.4),
    job('cars at the reported junction', 300, carSheets, -604, -711),
  ],
  'jobs-hero-owner.json': [
    job('views', 10, views),
    ...[60, 80, 100].map((d) => job(`the network own car at the reported junction, ${d} m`, 120, async (name, at, dist) => __milano.shot(name, { at, follow: { d: dist, p: 0.8 } }, 1, 'sera'), `hero-owner-${d}`, [-604, -711, 0.05, 1], d)),
  ],
  'jobs-census.json': [
    job('views', 10, views),
    job('house cells: bytes', 20, () => { const B = __milano.build.buildings; let bytes = 0, tris = 0; for (const c of B) { for (const k of ['position', 'normal', 'color', 'facade', 'fac2', 'index']) bytes += c[k]?.byteLength ?? 0; tris += c.index.length / 3; } return { cells: B.length, MB: Math.round(bytes / 1048576), tris, batches: __perf.batches?.stats ?? null, districts: __perf.districts?.stats ?? null, farHide: { hero: __perf.farHide?.hero?.parts, trams: __perf.farHide?.trams?.parts } }; }),
    ...['A', 'J95', 'O300', 'O1200', 'O2500'].map((v) => job(`census ${v}`, 120, census, v)),
    job('shader dump: house fronts', 60, shaderDump, 'facade-next-v1-walls'),
  ],
};

for (const [file, list] of Object.entries(lists)) {
  writeFileSync(join(here, file), JSON.stringify(list, null, 1) + '\n');
  console.log('wrote', file, list.length, 'jobs');
}
