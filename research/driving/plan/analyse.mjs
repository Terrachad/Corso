// Plan analysis of M3 (research/driving/plan/out/trips-*.json): per network, the numbers training could select on;
// paired comparisons on the fresh trips (never used for any selection); how candidate scores rank the networks
// against what the app-world drives show; and how noisy each candidate selection signal is over 6 / 12 / 24 trips.
//   node research/driving/plan/analyse.mjs
import { readFileSync, readdirSync, existsSync } from 'node:fs';
const O = 'research/driving/plan/out';
const load = (set, n) => { const f = `${O}/trips-${set}-${n}.json`; return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; };
const nets = [...new Set(readdirSync(O).filter((f) => f.startsWith('trips-val-')).map((f) => f.slice(10, -5)))];

// app world (tools/audit/viewer.ts, MIN=10): 16 drives (seeds 21-36) where this plan measured them, else the 8-drive
// table of research/driving/app-world-table.md. [incidents/h, steering rev/km, throttle rev/km, standing %, lag m/km, km/h]
const APP = {
  g288: [4.1, 85.5, 39.0, 22.2, 230.6, 21.7], 'in17-s801': [6.4, 91.5, 64.5, 23.6, 314.4, 19.8], 'in17-s802': [2.2, 84.7, 43.2, 20.4, 331.9, 21.0],
  'in27-s801': [3.4, 150.8, 67.7, 23.2, 255.3, 20.3], g318: [10.7, 145.4, 143.2, 28.7, 354.0, 18.8], g24: [7.0, 114.0, 66.9, 19.1, 485.0, 20.8],
  g36: [8.3, 76.6, 44.2, 21.8, 226.8, 21.5], g16: [11.4, 87.0, 53.4, 27.3, 283.6, 18.5], g3: [11.4, 93.3, 48.0, 17.9, 189.4, 21.9],
  g652: [9.9, 65.9, 34.2, 30.6, 222.6, 18.7], g20: [6.8, 121.8, 50.5, 19.2, 387.0, 20.6], g624: [6.9, 130.6, 49.1, 22.3, 402.2, 20.8],
  g728: [3.8, 123.1, 43.8, 26.4, 420.2, 20.3], g264: [15.1, 225.6, 115.3, 20.2, 255.4, 21.3], g509: [11.6, 138.7, 158.5, 29.0, 358.4, 18.1],
};
const APP_COLS = ['incidents/h', 'steer rev/km', 'throttle rev/km', 'standing %', 'lag m/km', 'km/h'];

const arrival = (t) => (t.arrived ? 100 + (t.len / 3 + 70 - t.time) * 6 : 0);
// the v2 graded score as score-weights.ts sets it (lane and close-call costs left out)
const graded = (t, w = {}) => t.driven + arrival(t) - (w.crash ?? 500) * t.crashes - (w.stall ?? 300) * t.stalls - (w.red ?? 300) * t.red - (w.lag ?? 1) * t.lag - (w.smooth ?? 2) * t.steer - (w.pedal ?? 0.5) * t.pedal;
const pooled = (rows) => {
  const s = (k) => rows.reduce((p, q) => p + Number(q[k]), 0), km = s('metres') / 1000;
  return { n: rows.length, km, clean: s('clean'), arrived: s('arrived'), crashes: s('crashes') / rows.length, stalls: s('stalls') / rows.length, red: s('red') / rows.length,
    sr: s('steerRev') / km, tr: s('thrRevMoving') / km, trAll: s('thrRev') / km, lag: s('lag') / km, steerW: s('steer') / km, pedalW: s('pedal') / km, standing: s('standing') / s('time'),
    graded: rows.reduce((p, q) => p + graded(q), 0) / rows.length };
};
const hinge = (p, tau, k = 8) => k * Math.max(0, p.sr - tau.sr) + k * Math.max(0, p.tr - tau.tr);

const val = Object.fromEntries(nets.map((n) => [n, load('val', n)]));
const P = Object.fromEntries(nets.map((n) => [n, pooled(val[n])]));
const f = (x, d = 0) => x.toFixed(d);
console.log('== the 48 validation trips, training full world (input-test env), graded runner');
console.log('network     clean  arrived crash/trip stall red   steerRev/km thrRev/km(moving) lag m/km steerWork/km pedalWork/km standing graded');
for (const n of nets) { const p = P[n]; console.log(`${n.padEnd(11)} ${String(p.clean).padStart(3)}/48 ${String(p.arrived).padStart(4)}   ${f(p.crashes, 2).padStart(6)} ${f(p.stalls, 2)} ${f(p.red, 2)}  ${f(p.sr).padStart(6)}     ${f(p.tr).padStart(6)} (${f(p.trAll)})  ${f(p.lag).padStart(6)}  ${f(p.steerW).padStart(8)}  ${f(p.pedalW).padStart(8)}   ${f(100 * p.standing).padStart(3)}%  ${f(p.graded).padStart(5)}`); }

// paired on the fresh trips: each network against g288, trip by trip (same trips, same traffic seeds)
const fresh = Object.fromEntries(nets.map((n) => [n, load('fresh', n)]).filter(([, r]) => r));
if (fresh.g288) {
  console.log(`\n== fresh trips (${fresh.g288.length}, seed 515151; never used for selection), paired with g288`);
  for (const n of Object.keys(fresh)) {
    const a = fresh[n], b = fresh.g288, p = pooled(a);
    const d = a.map((t, k) => graded(t) - graded(b[k])), m = d.reduce((x, y) => x + y, 0) / d.length;
    const se = Math.sqrt(d.reduce((x, y) => x + (y - m) ** 2, 0) / (d.length - 1) / d.length);
    const onlyA = a.filter((t, k) => t.clean && !b[k].clean).length, onlyB = a.filter((t, k) => !t.clean && b[k].clean).length;
    console.log(`${n.padEnd(11)} clean ${p.clean}/${a.length} (only it ${onlyA}, only g288 ${onlyB}), crash/trip ${f(p.crashes, 2)}, steerRev/km ${f(p.sr)}, thrRev/km ${f(p.tr)}, lag m/km ${f(p.lag)}, graded ${f(p.graded)}; vs g288 ${m >= 0 ? '+' : ''}${f(m)} ± ${f(se)} a trip`);
  }
}

// rank agreement: how each candidate score orders the networks vs the app-world numbers (Spearman)
const rank = (xs) => { const o = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = new Array(xs.length); o.forEach(([, i], k) => { r[i] = k; }); return r; };
const spear = (a, b) => { const ra = rank(a), rb = rank(b), n = a.length; const d2 = ra.reduce((p, x, i) => p + (x - rb[i]) ** 2, 0); return 1 - (6 * d2) / (n * (n * n - 1)); };
const withApp = nets.filter((n) => APP[n]);
const tau = { sr: P.g288?.sr ?? 90, tr: P.g288?.tr ?? 40 };
const SCORES = {
  'clean arrivals (classic)': (p) => p.clean,
  'graded v2 (smooth 2, pedal 0.5)': (p) => p.graded,
  'graded v2 - reversal hinge (8 per rev/km over g288)': (p) => p.graded - hinge(p, tau),
  'graded, smooth 4, pedal 2': (p, rows) => rows.reduce((s, t) => s + graded(t, { smooth: 4, pedal: 2 }), 0) / rows.length,
  'crashes a trip (lower better)': (p) => -p.crashes,
  'steer rev/km (lower better)': (p) => -p.sr,
  'throttle rev/km (lower better)': (p) => -p.tr,
};
console.log(`\n== Spearman: score on the 48 validation trips (higher = better) vs app-world figure (sign: + means it ranks like 'lower is better'), ${withApp.length} networks`);
console.log('score'.padEnd(52) + APP_COLS.map((c) => c.padStart(16)).join(''));
for (const [name, fn] of Object.entries(SCORES)) {
  const s = withApp.map((n) => fn(P[n], val[n]));
  const cols = APP_COLS.map((_, j) => { const r = spear(s, withApp.map((n) => APP[n][j])); return f(j === 5 ? r : -r, 2).padStart(16); });
  console.log(name.padEnd(52) + cols.join(''));
}
console.log('ranks by the hinge score: ' + withApp.map((n) => [n, SCORES['graded v2 - reversal hinge (8 per rev/km over g288)'](P[n])]).sort((a, b) => b[1] - a[1]).map(([n, v]) => `${n} ${f(v)}`).join(', '));

// noise: the spread of each signal over k trips drawn from g288's fresh trips (bootstrap), against the spread between networks
if (fresh.g288) {
  const rows = fresh.g288, rng = (() => { let s = 12345; return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648); })();
  console.log('\n== noise of a selection signal for ONE network (g288, fresh trips), sd over 400 draws of k trips; vs sd between the networks above on 48 trips');
  for (const k of [6, 12, 24]) {
    const draws = Array.from({ length: 400 }, () => pooled(Array.from({ length: k }, () => rows[Math.floor(rng() * rows.length)])));
    const sd = (key) => { const xs = draws.map((d) => d[key]); const m = xs.reduce((p, q) => p + q, 0) / xs.length; return Math.sqrt(xs.reduce((p, q) => p + (q - m) ** 2, 0) / xs.length); };
    console.log(`k=${String(k).padStart(2)} trips: graded sd ${f(sd('graded'))}, crash/trip sd ${f(sd('crashes'), 2)}, steerRev/km sd ${f(sd('sr'), 1)}, thrRev/km sd ${f(sd('tr'), 1)}, lag/km sd ${f(sd('lag'))}`);
  }
  const between = (key) => { const xs = nets.map((n) => P[n][key]); const m = xs.reduce((p, q) => p + q, 0) / xs.length; return Math.sqrt(xs.reduce((p, q) => p + (q - m) ** 2, 0) / xs.length); };
  console.log(`between networks (48 trips each): graded sd ${f(between('graded'))}, crash/trip sd ${f(between('crashes'), 2)}, steerRev/km sd ${f(between('sr'), 1)}, thrRev/km sd ${f(between('tr'), 1)}, lag/km sd ${f(between('lag'))}`);
}

// a lower-noise candidate: cost per km against the good driver in the car's own situation (no distance or arrival
// credit, which mostly measure the luck of lights and queues), plus the reversal hinges
const costKm = (rows, w = {}) => {
  const p = pooled(rows), s = (k) => rows.reduce((a, t) => a + Number(t[k]), 0), km = p.km;
  const c = (s('lag') + (w.crash ?? Number(process.env.CRASH_W ?? 500)) * s('crashes') + 300 * s('stalls') + 300 * s('red') + 2 * s('steer') + 0.5 * s('pedal')) / km;
  return c + (w.hinge === 0 ? 0 : (6 * Math.max(0, p.sr - tau.sr) + 12 * Math.max(0, p.tr - tau.tr)));
};
{
  const s1 = withApp.map((n) => -costKm(val[n])), s0 = withApp.map((n) => -costKm(val[n], { hinge: 0 }));
  for (const [name, s] of [['cost per km (lag, incidents, work) + hinges', s1], ['cost per km without hinges', s0]]) {
    console.log(name.padEnd(52) + APP_COLS.map((_, j) => { const r = spear(s, withApp.map((n) => APP[n][j])); return f(j === 5 ? r : -r, 2).padStart(16); }).join(''));
  }
  console.log('ranks by cost per km + hinges (lower better): ' + withApp.map((n) => [n, costKm(val[n])]).sort((a, b) => a[1] - b[1]).map(([n, v]) => `${n} ${f(v)}`).join(', '));
  if (fresh.g288) {
    const rows = fresh.g288; let sd0 = 1;
    const rng2 = (() => { let s = 999; return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648); })();
    for (const k of [4, 6, 12, 24]) {
      const xs = Array.from({ length: 400 }, () => costKm(Array.from({ length: k }, () => rows[Math.floor(rng2() * rows.length)])));
      const m = xs.reduce((p, q) => p + q, 0) / xs.length; const sd = Math.sqrt(xs.reduce((p, q) => p + (q - m) ** 2, 0) / xs.length);
      const gx = Array.from({ length: 400 }, () => { const sub = Array.from({ length: k }, () => rows[Math.floor(rng2() * rows.length)]); return sub.reduce((a, t) => a + graded(t), 0) / k; });
      const gm = gx.reduce((p, q) => p + q, 0) / gx.length, gsd = Math.sqrt(gx.reduce((p, q) => p + (q - gm) ** 2, 0) / gx.length);
      console.log(`k=${String(k).padStart(2)} trips, g288: cost/km mean ${f(m)} sd ${f(sd)} (cv ${f(100 * sd / m)}%); graded mean ${f(gm)} sd ${f(gsd)} (cv ${f(100 * gsd / gm)}%)`);
    }
    const all = withApp.map((n) => costKm(val[n])); const m = all.reduce((p, q) => p + q, 0) / all.length;
    console.log(`between networks (48 trips): cost/km sd ${f(Math.sqrt(all.reduce((p, q) => p + (q - m) ** 2, 0) / all.length))}`);
    // paired on fresh: arms vs g288 by cost per km, split into halves of 48 to show the spread
    for (const n of Object.keys(fresh)) console.log(`fresh ${n}: cost/km ${f(costKm(fresh[n]))} (without hinges ${f(costKm(fresh[n], { hinge: 0 }))}), crashes ${fresh[n].reduce((a, t) => a + t.crashes, 0)}`);
  }
}
