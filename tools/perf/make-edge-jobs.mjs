// The jobs of a sitting that proves the map's end is never in a frame unveiled (tools/perf/live-bench.mjs): the City
// camera asked for the worst it could do over every side and corner and over the Darsena (as far out, as high and
// as steep as it will go, and leaning out as far as it will), left to the rig's own limits to settle, then shot,
// with the map's sides as they fall on the screen returned beside each frame (review/air/mark-edge.py draws them).
// And the drive out of the north side by hand, from Drive's camera and from Follow's distance.
//   node tools/perf/make-edge-jobs.mjs <prefix> [night|lite|classic] > jobs.json
const [prefix, kind] = process.argv.slice(2);
const jobs = [];
const proof = (name, cam) => {
  const n = `${prefix}-${name}`;
  jobs.push({ name: n, timeoutS: 180, file: `review/air/win-${n}.jpg`, expr: `(async () => { const m = __milano; if (!m.rig.zoomedOut) m.ui.overview.click(); m.hold(true); m.place({ cam: ${JSON.stringify(cam)} }); for (let i = 0; i < 500; i++) m.rig.update(1 / 30, 0, 0, 0); const r = await m.capture(${JSON.stringify(n)}, 1); const cam = m.stage.camera, b = m.rig.bounds, V = m.THREE_.Vector3, pts = []; const edge = (x0, z0, x1, z1) => { for (let i = 0; i <= 80; i++) { const v = new V(x0 + ((x1 - x0) * i) / 80, 0, z0 + ((z1 - z0) * i) / 80).project(cam); if (v.z < 1 && v.z > -1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2) pts.push([Math.round(((v.x + 1) / 2) * innerWidth), Math.round(((1 - v.y) / 2) * innerHeight)]); } }; edge(b.minX, b.minZ, b.maxX, b.minZ); edge(b.maxX, b.minZ, b.maxX, b.maxZ); edge(b.maxX, b.maxZ, b.minX, b.maxZ); edge(b.minX, b.maxZ, b.minX, b.minZ); await new Promise((q) => setTimeout(q, 700)); return { r, pts, at: [Math.round(m.rig.target.x), Math.round(m.rig.target.z), Math.round(m.rig.distance), +m.rig.polar.toFixed(2)] }; })()` });
};
const F = 9999;
const places = { north: [0, -F, -90], east: [F, 0, 0], south: [0, F, 90], west: [-F, 0, 180], 'north-east': [F, -F, -45], 'south-east': [F, F, 45], 'south-west': [-F, F, 135], 'north-west': [-F, -F, -135], darsena: [-990, 1924, 135] };
const full = !kind;
for (const [k, [x, z, az]] of Object.entries(places)) {
  if (kind === 'classic') break;
  if (kind === 'lite' && !['north', 'south-west', 'darsena'].includes(k)) continue;
  proof(`${k}-max-steep`, [x, z, 3000, 0, az]);
  if (full || k === 'darsena' || kind === 'lite') proof(`${k}-1100-steep`, [x, z, 1100, 0, az]);
  if (full || ['north', 'south-west', 'darsena', 'east'].includes(k)) proof(`${k}-max-lean`, [x, z, 3000, 1.5, az]);
  if (full && ['north', 'darsena', 'south-west'].includes(k)) { proof(`${k}-250-steep`, [x, z, 250, 0, az]); proof(`${k}-600-lean`, [x, z, 600, 1.5, az]); }
}
if (kind === 'classic') { proof('centre-2700', [0, 0, 2700, 0.6, -90]); proof('north-max-steep', [0, -F, 3000, 0, -90]); }
// (his frame of 18 December: Piazzale Cadorna from low, looking west past the basin)
if (full || kind === 'lite') for (const az of [200, 225, 250]) proof(`cadorna-${az}`, [-1050, 205, 150, 1.3, az]);
if (kind === 'night') proof('centre-max', [0, 0, 3000, 0, -90]);
// (the drive out: the car on the street that leaves the north side, W held for 13 s; the frames as shown, the page's own frame intervals, and where the car got to)
if (full || kind === 'night') for (const [tag, cam] of full ? [['drive', ''], ['follow', 'm.rig.frame(19, 1.33);']] : [['follow', 'm.rig.frame(19, 1.33);']]) {
  jobs.push({ name: `drive out ${tag}`, timeoutS: 60, clip: { seconds: 13.5, dir: `review/air/out-${prefix}-${tag}` }, expr: `(async () => { const m = __milano, w = m.world; if (m.rig.zoomedOut) m.ui.overview.click(); let ok = null; for (let x = -1500; x <= 1500 && !ok; x += 50) { w.placeHero(x, -1985, 0, -1); const h = w.hero; if (h.y < -1950 && Math.abs(Math.sin(h.h) + 1) < 0.15) ok = [Math.round(h.x), Math.round(h.y)]; } m.hold(false); m.setMode('drive'); ${cam} await new Promise((r) => setTimeout(r, 2500)); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true })); window.__dts = []; let last = performance.now(); const t0 = last; const f = (t) => { __dts.push(t - last); last = t; if (t - t0 < 13000) requestAnimationFrame(f); }; requestAnimationFrame(f); return ok; })()` });
  jobs.push({ name: `drive out ${tag} result`, expr: `(() => { document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true })); const d = __dts.slice(1).sort((a, b) => a - b), q = (p) => +d[Math.floor(p * (d.length - 1))].toFixed(1); const k = __milano.world.manual.car; return { carAt: [Math.round(k.px), Math.round(k.py)], kmh: Math.round(k.forward * 3.6), frames: d.length, medianMs: q(0.5), p95Ms: q(0.95), p99Ms: q(0.99), maxMs: q(1) }; })()` });
}
console.log(JSON.stringify(jobs, null, 1));
