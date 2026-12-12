// @ts-nocheck — every hero incident with an 8 s black box, classified. npx tsx tools/audit/incidents.ts [min] [seeds] [brain]
import { readFileSync, writeFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
// --report (research/driving/PLAN.md item 10, the avoidability audit): every incident's black box (tools/audit/blackbox.ts,
// written by tools/audit/viewer.ts into tools/drives.mjs results and by tools/audit/heldout.ts), counted by kind and by
// whether the thing hit was visible 1.5 s before in today's inputs, only to stage B's sensors, or not at all.
//   npx tsx tools/audit/incidents.ts --report <out.md> name=<drives-dir>[,<heldout.json>] [name=...]
if (process.argv[2] === '--report') {
  const { readdirSync, existsSync } = await import('node:fs');
  const outFile = process.argv[3];
  const L = ['# The incident audit: was it visible 1.5 s before?', ''];
  const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '-');
  for (const arg of process.argv.slice(4)) {
    const [name, srcs] = arg.split('=');
    for (const src of srcs.split(',')) {
      let incs = [], where = '';
      if (src.endsWith('.json')) { incs = JSON.parse(readFileSync(src, 'utf8')).flatMap((t) => t.inc.map((i) => ({ kind: i.audit.kind, audit: i.audit }))); where = `training-world trips (${src.replace(/^.*[\/]/, '')})`; }
      else if (existsSync(src)) { incs = readdirSync(src).filter((f) => /^\d+\.json$/.test(f)).flatMap((f) => JSON.parse(readFileSync(`${src}/${f}`, 'utf8')).incidents).filter((i) => i.audit); where = `app world (${src})`; }
      const crashes = incs.filter((i) => ['car', 'tram', 'parked', 'kerb', 'red', 'lost'].includes(i.audit.kind) || (i.audit.kind === 'stall' && i.kind === 'stall: clear road (network)'));
      L.push(`## ${name}: ${where}`, '', `${crashes.length} incidents of the driver's own (stalls in jams left out).`, '');
      const now = crashes.filter((i) => i.audit.seenNow), nw = crashes.filter((i) => !i.audit.seenNow && i.audit.seenNew), none = crashes.filter((i) => !i.audit.seenNow && !i.audit.seenNew);
      L.push(`- visible in today's inputs 1.5 s before: **${now.length}** (${pct(now.length, crashes.length)})`, `- visible only to stage B's sensors (rear/side lidar, the track-crossing map): **${nw.length}** (${pct(nw.length, crashes.length)})`, `- not visible to either: **${none.length}** (${pct(none.length, crashes.length)})`, '');
      L.push('| kind | n | visible now | only new sensors | not visible | turning | from ahead / side / behind | other braked |', '|---|---|---|---|---|---|---|---|');
      const kinds = ['tram', 'car', 'parked', 'kerb', 'red', 'lost', 'stall'];
      for (const k of kinds) {
        const g = crashes.filter((i) => i.audit.kind === k); if (!g.length) continue;
        const c = (fn) => g.filter(fn).length;
        L.push(`| ${k === 'stall' ? 'stall on a clear road' : k} | ${g.length} | ${c((i) => i.audit.seenNow)} | ${c((i) => !i.audit.seenNow && i.audit.seenNew)}${k === 'tram' ? ` (map ${c((i) => !i.audit.seenNow && i.audit.seenNew === 'track map')})` : ''} | ${c((i) => !i.audit.seenNow && !i.audit.seenNew)} | ${c((i) => i.audit.turning)} | ${c((i) => i.audit.from === 'ahead')} / ${c((i) => i.audit.from === 'side')} / ${c((i) => i.audit.from === 'behind')} | ${['car', 'tram'].includes(k) ? c((i) => i.audit.otherBraked) : '-'} |`);
      }
      L.push('');
    }
  }
  const text = L.join('\n');
  console.log(text);
  if (outFile) writeFileSync(outFile, text + '\n');
  process.exit(0);
}
const MIN = Number(process.argv[2] ?? 30), SEEDS = (process.argv[3] ?? '1,2,3,4,5,6').split(',').map(Number);
const BRAIN = process.argv[4] ?? 'public/brains/milano.json';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const bj = JSON.parse(readFileSync(BRAIN, 'utf8')).brain;
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const all = []; let km = 0;
for (const seed of SEEDS) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(bj), lm, seed, city.bounds.map((v) => v / 10));
  if (process.env.BARE !== '1') setupLikeApp(w, city.trams); // as the app runs it
  // START=landmarks: the app drive test's start for the seed (tools/app-drive.ts); else Castello to the Duomo
  let a = lm.find((l) => l.label.includes('Castello')), b = lm.find((l) => l.label.includes('Duomo'));
  if (process.env.START === 'landmarks') { a = lm[seed % lm.length]; b = lm[(seed * 7 + 3) % lm.length]; for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length]; }
  // START=next: as the app opens at ?v=next (src/main.ts): trams 180 m apart, two route searches a step, and after the
  // first trip is set the car put on the bastione (HERO_START), 1.1 km from the Castello (tools/audit/start-knots.ts)
  if (process.env.START === 'next') { if (w.trams) w.trams.headway = 180; w.traffic.planBudget = 2; }
  w.begin(a, b);
  if (process.env.START === 'next') w.placeHero(-634, -1160, -0.23, 0.97);
  const box = []; let since = 0;
  w.on((e) => {
    if (e.type !== 'crashed') return;
    const h = w.hero, b = box.slice(-16);
    const f = b[b.length - 1] ?? {};
    const maxV = Math.max(...b.map((s) => s.v)), maxBend = Math.max(...b.map((s) => s.bend)), maxBrake = Math.max(...b.map((s) => s.brake));
    const maxLead = Math.max(...b.map((s) => s.lead)), maxClose = Math.max(...b.map((s) => s.close));
    let cause = e.reason;
    if (e.reason === 'off-road') cause = since < 3 ? 'off-road: right after a restart' : f.v < 1.5 ? 'off-road: at walking pace (pose/tight spot)' : maxBend > 0.5 ? 'off-road: bend taken too fast' : Math.abs(f.lat) > 1.2 ? 'off-road: drifted off the lane' : 'off-road: other';
    if (e.reason === 'collision') cause = maxLead > 0.75 && maxClose > 0.05 ? 'collision: ran into the car ahead' : 'collision: side/crossing';
    if (e.reason === 'signal') cause = f.v < 1.2 ? 'signal: crept over the line' : maxBrake > 0.6 ? 'signal: braked too late' : 'signal: did not react';
    all.push({ seed, t: +w.time.toFixed(0), at: [Math.round(h.x), Math.round(h.y)], cause, sinceStart: +since.toFixed(1),
      v: b.map((s) => s.v.toFixed(1)).join(' '), thr: b.map((s) => s.thr.toFixed(1)).join(' '), steer: b.map((s) => s.steer.toFixed(1)).join(' '),
      bend: b.map((s) => s.bend.toFixed(2)).join(' '), stop: b.map((s) => s.stop.toFixed(2)).join(' '), lead: b.map((s) => s.lead.toFixed(2)).join(' '), lat: b.map((s) => s.lat.toFixed(1)).join(' '), minR: +h.route.minRadius.toFixed(1) });
    since = 0;
  });
  for (let k = 0; k < Math.round(MIN * 60 / STEP); k++) {
    w.step(STEP);
    const h = w.hero; km += h.v * STEP / 1000; since += STEP;
    if (k % 15 === 0) {
      const a = h.brain.act[0], o = h.brain.act[h.brain.act.length - 1];
      box.push({ v: h.v, thr: o[1], steer: o[0], bend: a[16] ?? 0, stop: a[12], brake: a[13], lead: a[14], close: a[15], lat: h.lateral });
      if (box.length > 40) box.shift();
    }
  }
}
const by = {};
for (const e of all) by[e.cause] = (by[e.cause] ?? 0) + 1;
console.log(`hero km ${km.toFixed(1)}, incidents ${all.length} = ${(all.length / km).toFixed(2)}/km`);
console.log(Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${String(n).padStart(3)}  ${k}`).join('\n'));
const spots = {};
for (const e of all) { const k = `${Math.round(e.at[0] / 25) * 25},${Math.round(e.at[1] / 25) * 25}`; spots[k] = (spots[k] ?? 0) + 1; }
console.log('repeat spots:', Object.entries(spots).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}×${n}`).join('  '));
writeFileSync(process.env.INC_OUT ?? 'tools/audit/incidents.json', JSON.stringify(all, null, 1));
