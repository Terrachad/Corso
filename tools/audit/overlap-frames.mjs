// Jobs for tools/perf/live-bench.mjs that photograph cars in the app at spots where they used to drive through each
// other (tools/audit/overlaps-traffic.ts), the same way before and after a change: in the page, the network's car is
// put on a street near the spot (as the app's Place does) and sent on, traffic is scattered round it, and the world
// is stepped (held, never shown meanwhile) until two outlines within `r` m of the spot overlap by `depth` m or more,
// or `seconds` have passed. Then one frame of that moment, from above, and the deepest overlap seen. The page's world
// is not the tools' (the app world is not replayed bit for bit), so each spot is searched, not replayed. The deepest
// overlap of each kind of pair seen in the whole search is returned too; ALL=1 searches the whole 4 min and stops for
// no overlap of the network's car (to see whether traffic overlaps anything there), SPOTS=a,b picks spots.
//   node tools/audit/overlap-frames.mjs <prefix> <jobs.json>      then
//   node tools/perf/live-bench.mjs "v=next&seed=1&plans=0" <jobs.json> <out.json>
import { writeFileSync } from 'node:fs';

const [prefix, out] = process.argv.slice(2);
if (!prefix || !out) { console.error('usage: node tools/audit/overlap-frames.mjs <prefix> <jobs.json>'); process.exit(2); }

// spots: where the network's car is put (x, y and a direction), where it drives, the spot's centre and the camera's
// azimuth (degrees, the camera behind the spot looking that way)
const SPOTS = [
  // the reported frame: Piazzale Biancamano, the network's car on its way up Via Legnano to Via Tommaso da Cazzaniga
  { name: 'biancamano', at: [-745, -870, 1, 1], goto: [-610, -707, 'Via Tommaso da Cazzaniga'], c: [-712, -838], r: 45, az: 71 },
  // Largo Paolo D'Ancona: knots of cars and trams, cars face to face
  { name: 'ancona', at: [-1090, 382, -0.35, 0.94], goto: [-1200, 520, 'Corso Magenta'], c: [-1112, 445], r: 45, az: 110 },
  // Via Alessandro Manzoni by Piazza della Scala: cars on the tracks, trams over them
  { name: 'scala', at: [60, 150, -0.5, 0.86], goto: [-60, 380, 'Piazza della Scala'], c: [10, 280], r: 50, az: 120 },
  // Viale Giovanni Milton by Via Mario Pagano and Via Antonio Canova: the most overlaps before (23 in an hour of six drives)
  { name: 'milton', at: [-1520, -390, -0.66, -0.75], goto: [-1650, -560, 'Via Antonio Canova'], c: [-1572, -447], r: 45, az: -131 },
];

// the search, run in the page (a string: live-bench evaluates it there). Outlines as tools/audit/overlaps-traffic.ts
// counts them: cars 4.3 x 1.85 m, the drawn tram's modules 2.65 m wide, parked cars as cars
const search = (s) => `(async () => {
  const s = ${JSON.stringify(s)};
  const m = window.__milano, w = m.world;
  m.hold(true);
  w.placeHero(s.at[0], s.at[1], s.at[2], s.at[3]);
  w.traffic.scatter(w.hero.x, w.hero.y, w.obstacles);
  w.goTo({ x: s.goto[0], y: s.goto[1], label: s.goto[2] });
  const depth = (ax, ay, ah, al, aw, bx, by, bh, bl, bw) => {
    const ca = Math.cos(ah), sa = Math.sin(ah), cb = Math.cos(bh), sb = Math.sin(bh), dx = bx - ax, dy = by - ay;
    let best = Infinity;
    for (const [ux, uy] of [[ca, sa], [-sa, ca], [cb, sb], [-sb, cb]]) {
      const ra = al / 2 * Math.abs(ca * ux + sa * uy) + aw / 2 * Math.abs(-sa * ux + ca * uy);
      const rb = bl / 2 * Math.abs(cb * ux + sb * uy) + bw / 2 * Math.abs(-sb * ux + cb * uy);
      const o = ra + rb - Math.abs(dx * ux + dy * uy);
      if (o <= 0) return 0;
      best = Math.min(best, o);
    }
    return best;
  };
  const MOD = [9.2, 6.3, 7.0, 6.3, 9.2];
  const parked = (w.parked?.spots ?? []).filter((p) => Math.hypot(p.x - s.c[0], p.z - s.c[1]) < s.r + 10).map((p) => ({ k: 'parked', x: p.x, y: p.z, h: p.h, l: 4.3, w: 1.85 }));
  let worst = { d: 0 }, found = null, steps = 0;
  const byKind = {};
  const t0 = w.time;
  while (w.time - t0 < s.seconds) {
    w.step(); steps++;
    const B = [];
    const near = (x, y) => Math.hypot(x - s.c[0], y - s.c[1]) < s.r;
    if (near(w.hero.x, w.hero.y) && !w.hero.under) B.push({ k: 'hero', id: w.hero.id, x: w.hero.x, y: w.hero.y, h: w.hero.h, l: 4.3, w: 1.85 });
    for (const c of w.traffic.cars) if (c.active && !c.under && near(c.x, c.y)) B.push({ k: 'car', id: c.id, x: c.x, y: c.y, h: c.h, l: 4.3, w: 1.85 });
    if (w.trams) for (const t of w.trams.trams) if (t.active) t.modules.forEach((q, i) => { if (near(q.x, q.y)) B.push({ k: 'tram', id: t.bodies[0].id, x: q.x, y: q.y, h: q.h, l: MOD[i], w: 2.65 }); });
    for (let i = 0; i < B.length; i++) {
      const a = B[i];
      if (a.k !== 'car' && a.k !== 'hero') continue;
      for (const b of B.slice(i + 1).concat(parked)) {
        if (b === a || (b.k === 'tram' && a.k === 'tram') || Math.hypot(a.x - b.x, a.y - b.y) > 14) continue;
        const d = depth(a.x, a.y, a.h, a.l, a.w, b.x, b.y, b.h, b.l, b.w);
        if (d <= 0) continue;
        const o = { d: +d.toFixed(2), t: +(w.time - t0).toFixed(1), a: a.k + a.id, b: b.k + b.id, x: +((a.x + b.x) / 2).toFixed(1), y: +((a.y + b.y) / 2).toFixed(1) };
        const kind = a.k + '-' + b.k;
        if (!byKind[kind] || d > byKind[kind].d) byKind[kind] = o;
        if (d > worst.d) worst = o;
        if (!found && d >= s.depth && !(s.all && (a.k === 'hero' || b.k === 'hero'))) found = { ...o };
      }
    }
    if (found && s.stopAtFirst && !s.all) break;
  }
  const at = found ?? { x: s.c[0], y: s.c[1] };
  const shot = await m.shot(s.file, { cam: [at.x, at.y, found ? 30 : 60, found ? 0.6 : 0.8, s.az] });
  return { spot: s.name, simSeconds: +(w.time - t0).toFixed(1), steps, found, worst, byKind, hero: [+w.hero.x.toFixed(1), +w.hero.y.toFixed(1)], shot };
})()`;

const jobs = [];
const pick = process.env.SPOTS ? process.env.SPOTS.split(',') : null;
for (const sp of SPOTS) {
  if (pick && !pick.includes(sp.name)) continue;
  // the first overlap of 0.3 m or more within 4 min (before), or the whole 4 min (after: the deepest seen, if any)
  jobs.push({ name: `${prefix} ${sp.name}`, timeoutS: 900, expr: search({ ...sp, seconds: 240, depth: 0.3, stopAtFirst: true, all: process.env.ALL === '1', file: `ov-${prefix}-${sp.name}` }) });
}
writeFileSync(out, JSON.stringify(jobs, null, 1));
console.log(`${jobs.length} jobs -> ${out}`);
