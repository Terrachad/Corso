// The jobs of an atmosphere sitting (tools/perf/live-bench.mjs): the City camera at four distances, oblique and
// steep, the map's four sides, the drive out of the north side, the owner's five views, and the frame intervals
// of the heaviest of them.   node tools/perf/make-air-jobs.mjs <prefix> [night] > jobs.json
const [prefix, night] = process.argv.slice(2);
const jobs = [];
const view = (name, v, city = true) => {
  const n = `${prefix}-${name}`;
  jobs.push({ name: n, expr: `(async () => { ${city ? "if (!__milano.rig.zoomedOut) __milano.ui.overview.click();" : ''} const r = await __milano.shot(${JSON.stringify(n)}, ${JSON.stringify(v)}, 1); await new Promise((q) => setTimeout(q, 700)); return r; })()`, file: `review/air/win-${n}.jpg`, timeoutS: 180 });
};
const frames = (name, v) => jobs.push({ name: `frames ${name}`, timeoutS: 60, expr: `(async (name, view) => { const m = __milano; m.place(view); m.hold(false); await new Promise((r) => setTimeout(r, 2000)); const dts = []; let last = performance.now(); await new Promise((res) => { const t0 = last; const f = (t) => { dts.push(t - last); last = t; if (t - t0 < 5000) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); }); dts.shift(); const sum = dts.reduce((a, b) => a + b, 0); dts.sort((a, b) => a - b); const q = (p) => +dts[Math.floor(p * (dts.length - 1))].toFixed(1); m.hold(true); return { name, fps: Math.round((1000 * dts.length) / sum), medianMs: q(0.5), p95Ms: q(0.95), p99Ms: q(0.99), maxMs: q(1), gpuMs: +m.stage.gpu.ms.toFixed(1), quality: m.stage.qualityLevel, dpr: m.stage.pixelRatio }; })(${JSON.stringify(name)}, ${JSON.stringify(v)})` });
const V = {};
for (const d of [1000, 2700, 4000, 5200]) { V[`h${d}-oblique`] = { cam: [0, 0, d, 1.0, -90] }; V[`h${d}-steep`] = { cam: [0, 0, d, 0.18, -90] }; }
V['owner-5200'] = { cam: [0, 0, 5200, 0.4, -90] };
const sides = { north: [0, -1100, -90], south: [0, 1100, 90], east: [1050, 0, 0], west: [-1050, 0, 180] };
for (const [k, [x, z, az]] of Object.entries(sides)) V[`side-${k}`] = { cam: [x, z, 2700, 1.0, az] };
V['over-north'] = { cam: [0, -2000, 2700, 0.18, -90] }; V['over-east'] = { cam: [1950, 0, 2700, 0.18, -90] };
V['over-south'] = { cam: [0, 2000, 2700, 0.18, -90] }; V['over-west'] = { cam: [-1950, 0, 2700, 0.18, -90] };
const D = {
  'north-follow': { at: [0, -1850, 0, -1], follow: { d: 19, p: 1.33 } }, 'north-drive': { at: [0, -1850, 0, -1], follow: { d: 9.5, p: 1.3 } },
  'north-edge': { cam: [0, -1990, 19, 1.33, -90] }, 'north-past-150': { cam: [0, -2150, 19, 1.33, -90] }, 'north-past-400': { cam: [0, -2400, 19, 1.33, -90] },
  'north-past-back': { cam: [0, -2300, 19, 1.33, 90] }, 'north-roof': { cam: [0, -1700, 300, 1.25, -90] },
  o1: { cam: [-1270, -190, 380, 0.9076, -50, 0] }, o2: { cam: [-1050, 205, 230, 1.0472, 200, 0] }, o3: { cam: [-1085, 198, 75, 1.4486, 185, 0] },
  o4: { cam: [-1260, 120, 430, 0.5236, 240, 0] }, o5: { cam: [-1222, 82, 45, 1.4137, 230, 0] },
};
const pick = night ? ['h1000-oblique', 'h2700-oblique', 'h2700-steep', 'h4000-oblique', 'h4000-steep', 'h5200-steep', 'owner-5200', 'side-north', 'side-west', 'over-north'] : Object.keys(V);
for (const k of pick) view(k, V[k]);
for (const k of night ? ['north-follow', 'north-past-150', 'north-roof', 'o1', 'o4'] : Object.keys(D)) view(k, D[k], false);
if (!night) for (const k of ['h2700-oblique', 'h4000-steep', 'h5200-steep', 'owner-5200', 'side-north', 'over-north']) frames(k, V[k]);
if (!night) for (const k of ['north-follow', 'north-past-150', 'o2', 'o4']) frames(k, D[k]);
// (what the rig itself allows from its greatest distance: as steep and as leaning as it goes, on four bearings, and
// steep from the limit of its roam past each side)
if (process.env.AIR_RIG) {
  for (const [k, az] of Object.entries({ north: -90, east: 0, south: 90, west: 180 })) { view(`max-lean-${k}`, { cam: [0, 0, 4200, 1.12, az] }); }
  view('max-steep', { cam: [0, 0, 4200, 0.12, -90] });
  for (const [k, c] of Object.entries({ north: [0, -2400], east: [2350, 0], south: [0, 2400], west: [-2350, 0] })) view(`roam-${k}`, { cam: [...c, 4200, 0.12, -90] });
  view('low-past', { cam: [0, -2250, 160, 0.5, -90] });
}
// (the drive out of the north side by hand, from Drive's camera and from Follow's distance: the frames as shown and
// the page's own frame intervals over 13 s)
if (process.env.AIR_DRIVE) for (const [tag, cam] of [['drive', ''], ['follow', 'm.rig.frame(19, 1.33);']]) {
  jobs.push({ name: `drive out ${tag}`, timeoutS: 60, clip: { seconds: 13.5, dir: `review/air/out-${prefix}-${tag}` }, expr: `(async () => { const m = __milano, w = m.world; let ok = null; for (let x = -1500; x <= 1500 && !ok; x += 50) { w.placeHero(x, -1985, 0, -1); const h = w.hero; if (h.y < -1950 && Math.abs(Math.sin(h.h) + 1) < 0.15) ok = [Math.round(h.x), Math.round(h.y)]; } m.hold(false); m.setMode('drive'); ${cam} await new Promise((r) => setTimeout(r, 2500)); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', bubbles: true })); window.__dts = []; let last = performance.now(); const t0 = last; const f = (t) => { __dts.push(t - last); last = t; if (t - t0 < 13000) requestAnimationFrame(f); }; requestAnimationFrame(f); return ok; })()` });
  jobs.push({ name: `drive out ${tag} result`, expr: `(() => { window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w', code: 'KeyW', bubbles: true })); const d = __dts.slice(1).sort((a, b) => a - b), q = (p) => +d[Math.floor(p * (d.length - 1))].toFixed(1); const r = __milano.rig; return { camAt: [Math.round(r.target.x), Math.round(r.target.z)], frames: d.length, medianMs: q(0.5), p95Ms: q(0.95), p99Ms: q(0.99), maxMs: q(1) }; })()` });
}
// (variants in one sitting: `vary` as name:mist:haze, each the mist's and the haze's extinction as a multiple of the built-in)
for (const v of (process.env.AIR_VARY ?? '').split(',').filter(Boolean)) {
  const [vn, km, kh] = v.split(':');
  jobs.push({ name: `set ${vn}`, expr: `(() => { const u = __milano.stage.air.uniforms; window.__k0 ??= [u.get('uFogK').value, u.get('uFogHaze').value]; u.get('uFogK').value = __k0[0] * ${km}; u.get('uFogHaze').value = __k0[1] * ${kh}; return [u.get('uFogK').value, u.get('uFogHaze').value]; })()` });
  for (const k of ['h4000-oblique', 'owner-5200', 'side-north', 'h5200-steep']) view(`${vn}-${k}`, V[k]);
}
// (the seams: straight down over each side and a corner with the air's end taken off, so the streets are seen to meet)
if (!night) {
  jobs.push({ name: 'air off', expr: "(__milano.stage.air.uniforms.get('uFogK').value = 0, 'off')" });
  for (const [k, c] of Object.entries(process.env.AIR_SEAMS === '0' ? {} : { north: [0, -2000], east: [1955, 0], south: [0, 2000], west: [-1955, 0], corner: [1955, -2000] })) view(`seam-${k}`, { cam: [...c, 1500, 0.18, -90] });
  view('seam-high', { cam: [0, 0, 5200, 0.18, -90] });
}
console.log(JSON.stringify(jobs, null, 1));
