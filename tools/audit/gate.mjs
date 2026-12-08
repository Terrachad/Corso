// The review verdict (research/driving/PLAN.md item 9, 2.2 and 5.3): every gate for each candidate against the
// yardstick (g288) on the selection set, with exact Poisson tests for incident counts and paired SEs for rates and
// arrivals; the "worse / better" margins of 5.3; the session-1 rules after the first 12 h review. Writes verdict.md.
//
//   node tools/audit/gate.mjs <review-dir> <ref> <cand,cand,...> [drives-label-prefix=review-] [train-log]
// reads <review-dir>/heldout-<name>-<cond>.json (tools/audit/heldout.ts) and data-raw/drives/<prefix><name>/*.json
// (tools/drives.mjs with tools/audit/viewer.ts, 15 min drives).
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';

const [dir, REF, candArg, prefix = 'review-', logFile] = process.argv.slice(2);
const CANDS = (candArg ?? '').split(',').filter(Boolean);
if (!dir || !REF || !CANDS.length) { console.log('usage: node tools/audit/gate.mjs <review-dir> <ref> <cand,...> [drives-prefix] [train-log]'); process.exit(1); }
const NETS = [...CANDS, REF];

// ---------------- statistics
const lf = (m) => { let x = 0; for (let i = 2; i <= m; i++) x += Math.log(i); return x; };
/** P(X >= k), X ~ Binomial(n, 1/2): the exact conditional test of two Poisson counts over equal exposure */
const binTail = (n, k) => { if (k <= 0) return 1; let s = 0; const ln = lf(n); for (let i = k; i <= n; i++) s += Math.exp(ln - lf(i) - lf(n - i) - n * Math.LN2); return Math.min(1, s); };
const pWorse = (kc, kr) => binTail(kc + kr, kc); // candidate's count significantly higher
const pBetter = (kc, kr) => binTail(kc + kr, kr);
const meanSe = (xs) => { const n = xs.length, m = xs.reduce((p, q) => p + q, 0) / n; const sd = Math.sqrt(xs.reduce((p, q) => p + (q - m) ** 2, 0) / Math.max(1, n - 1)); return { m, se: sd / Math.sqrt(n) }; };
const f = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '-');

// ---------------- training-world trips (heldout.ts)
const H = {};
for (const n of NETS) {
  H[n] = {};
  for (const c of ['nominal', 'ray09', 'ray11', 'cars15', 'cars45']) { const p = `${dir}/heldout-${n}-${c}.json`; if (existsSync(p)) H[n][c] = JSON.parse(readFileSync(p, 'utf8')); }
}
const sum = (rs, k) => rs.reduce((p, q) => p + Number(q[k]), 0);
const costKm = (rs) => { const km = Math.max(0.05, sum(rs, 'km')); const c = (sum(rs, 'lag') + 1000 * sum(rs, 'crashes') + 300 * sum(rs, 'stalls') + 300 * sum(rs, 'red') + 2 * sum(rs, 'steer') + 0.5 * sum(rs, 'pedal')) / km; const rs_ = sum(rs, 'sRev') / km, rt = sum(rs, 'pRev') / km; return c + 6 * Math.max(0, rs_ - 82) + 12 * Math.max(0, rt - 35); };
const trips = (n) => {
  const rs = H[n].nominal; if (!rs) return null;
  const km = sum(rs, 'km');
  const strata = {}; for (const s of ['A', 'B', 'C', 'D']) { const r = rs.filter((q) => q.s === s); strata[s] = r.length ? sum(r, 'clean') / r.length : NaN; }
  const rob = {};
  for (const c of ['ray09', 'ray11', 'cars15', 'cars45']) {
    const rc = H[n][c]; if (!rc) continue;
    const base = rs.filter((q) => q.s === 'A' || q.s === 'B');
    rob[c] = { ratio: sum(rc, 'crashes') / Math.max(1, sum(base, 'crashes')), clean: (sum(rc, 'clean') - sum(base, 'clean')) / rc.length, weave: (sum(rc, 'sRev') / sum(rc, 'km')) / (sum(base, 'sRev') / sum(base, 'km')), kC: sum(rc, 'crashes'), kN: sum(base, 'crashes') };
  }
  return { n: rs.length, clean: sum(rs, 'clean') / rs.length, strata, crashes: sum(rs, 'crashes') / rs.length, kCrash: sum(rs, 'crashes'), red: sum(rs, 'red'), stalls: sum(rs, 'stalls'),
    weave: sum(rs, 'sRev') / km, stopgo: sum(rs, 'pRev') / km, lag: sum(rs, 'lag') / km, cost: costKm(rs), rob };
};
const T = Object.fromEntries(NETS.map((n) => [n, trips(n)]));
const pairedClean = (c) => { const a = H[c].nominal, b = H[REF].nominal; return meanSe(a.map((t, k) => (t.clean ? 1 : 0) - (b[k].clean ? 1 : 0))); };
const pairedCost = (c) => { const a = H[c].nominal, b = H[REF].nominal; return meanSe(a.map((t, k) => costKm([t]) - costKm([b[k]]))); };

// ---------------- app world (drives.mjs + viewer.ts)
const OWN = ['crash: kerb', 'crash: traffic car', 'crash: tram', 'crash: parked car', 'red', 'lost', 'stall: clear road (network)'];
const drives = (n) => {
  const d = `data-raw/drives/${prefix}${n}`;
  if (!existsSync(d)) return null;
  const ds = readdirSync(d).filter((x) => /^\d+\.json$/.test(x)).map((x) => JSON.parse(readFileSync(`${d}/${x}`, 'utf8'))).sort((a, b) => a.seed - b.seed);
  if (!ds.length) return null;
  const M = {}; for (const x of ds) for (const k in x.m) M[k] = (M[k] ?? 0) + x.m[k];
  const g = (k) => M[k] ?? 0, MIN = ds[0].min, hours = (MIN * ds.length) / 60, km = g('metres') / 1000;
  const kinds = {}; for (const x of ds) for (const i of x.incidents) kinds[i.kind] = (kinds[i.kind] ?? 0) + 1;
  const own = OWN.reduce((p, k) => p + (kinds[k] ?? 0), 0);
  const per = (x) => { const m = x.m, k = (m.metres ?? 0) / 1000; return { weave: k > 0.2 ? (m.steerRev ?? 0) / k : NaN, stopgo: k > 0.2 ? ((m.throttleRev ?? 0) - (m.trStand ?? 0)) / k : NaN, lag: k > 0.2 ? (m.lag ?? 0) / k : NaN, swerve: (m.mFast ?? 0) > 200 ? (m.swerves ?? 0) / (m.mFast / 1000) : NaN, standing: (100 * (m.standing ?? 0)) / (MIN * 60), kmh: (m.metres ?? 0) / 1000 / (MIN / 60) }; };
  return { seeds: ds.map((x) => x.seed), perDrive: Object.fromEntries(ds.map((x) => [x.seed, per(x)])), n: ds.length, hours, km, kinds, own,
    rate: { own: own / hours, kerb: (kinds['crash: kerb'] ?? 0) / hours, car: (kinds['crash: traffic car'] ?? 0) / hours, tram: (kinds['crash: tram'] ?? 0) / hours,
      rare: ((kinds['crash: parked car'] ?? 0) + (kinds.red ?? 0) + (kinds.lost ?? 0) + (kinds['stall: clear road (network)'] ?? 0)) / hours },
    weave: g('steerRev') / km, stopgo: (g('throttleRev') - g('trStand')) / km, swerve: g('swerves') / (g('mFast') / 1000), lag: g('lag') / km,
    gap: g('gapsSum') / Math.max(1, g('gapsN')), head: g('headSum') / Math.max(1, g('headN')), standing: (100 * g('standing')) / (MIN * 60 * ds.length),
    kmh: km / hours, clear: (3.6 * g('clearV')) / Math.max(1, g('clearSamples')), waits: g('waits90') / hours,
    incidents: ds.flatMap((x) => x.incidents) };
};
const D = Object.fromEntries(NETS.map((n) => [n, drives(n)]));
const pairedRate = (c, key) => {
  const a = D[c], b = D[REF]; if (!a || !b) return { m: NaN, se: NaN };
  const xs = a.seeds.filter((s) => b.perDrive[s]).map((s) => a.perDrive[s][key] - b.perDrive[s][key]).filter(Number.isFinite);
  return meanSe(xs);
};

// ---------------- "worse" and "better" (PLAN.md 5.3), candidate against the reference
function compare(c) {
  const a = D[c], b = D[REF], ta = T[c], tb = T[REF];
  const worse = [], better = [];
  if (a && b) {
    if (pWorse(a.own, b.own) < 0.05) worse.push(`incidents ${f(a.rate.own, 2)}/h against ${f(b.rate.own, 2)}/h`);
    if (pBetter(a.own, b.own) < 0.05) better.push(`incidents ${f(a.rate.own, 2)}/h against ${f(b.rate.own, 2)}/h`);
    for (const [k, label] of [['weave', 'weaving'], ['stopgo', 'stop-go'], ['swerve', 'swerves'], ['lag', 'hanging back']]) {
      const p = pairedRate(c, k);
      if (a[k] > 1.05 * b[k] && p.m > 2 * p.se) worse.push(`${label} ${f(a[k])} against ${f(b[k])}`);
      if (a[k] < 0.95 * b[k] && -p.m > 2 * p.se) better.push(`${label} ${f(a[k])} against ${f(b[k])}`);
    }
    if (a.standing > b.standing + 1) worse.push(`standing ${f(a.standing)}% against ${f(b.standing)}%`);
    if (a.kmh < b.kmh - 0.5) worse.push(`speed ${f(a.kmh)} against ${f(b.kmh)} km/h`);
    if (a.gap > b.gap + 1) worse.push(`gap behind a standing car ${f(a.gap)} m against ${f(b.gap)} m`);
    if (a.head > b.head + 0.25) worse.push(`headway ${f(a.head, 2)} s against ${f(b.head, 2)} s`);
  }
  if (ta && tb) {
    const p = pairedClean(c);
    if (-p.m > Math.max(0.03, 2 * p.se)) worse.push(`clean arrivals ${f(100 * ta.clean)}% against ${f(100 * tb.clean)}%`);
    if (p.m > Math.max(0.03, 2 * p.se)) better.push(`clean arrivals ${f(100 * ta.clean)}% against ${f(100 * tb.clean)}%`);
  }
  return { worse, better };
}

// ---------------- the gates of 2.2 (ship gate against g288; hard gates, indicative on the selection set)
function gates(c) {
  const a = D[c], b = D[REF], ta = T[c], tb = T[REF], rows = [];
  const row = (group, name, val, ref, ship, hard) => rows.push({ group, name, val, ref, ship, hard });
  if (a && b) {
    const ns = (kc, kr) => pWorse(kc, kr) >= 0.10;
    row('A', 'own incidents /h', `${f(a.rate.own, 2)} (${a.own} in ${f(a.hours, 0)} h)`, `${f(b.rate.own, 2)} (${b.own})`, ns(a.own, b.own), a.rate.own <= 2.0);
    row('A', 'kerb /h', f(a.rate.kerb, 2), f(b.rate.kerb, 2), ns(a.kinds['crash: kerb'] ?? 0, b.kinds['crash: kerb'] ?? 0), a.rate.kerb <= 0.5);
    row('A', 'traffic car /h', f(a.rate.car, 2), f(b.rate.car, 2), ns(a.kinds['crash: traffic car'] ?? 0, b.kinds['crash: traffic car'] ?? 0), a.rate.car <= 1.0);
    row('A', 'tram /h', f(a.rate.tram, 2), f(b.rate.tram, 2), ns(a.kinds['crash: tram'] ?? 0, b.kinds['crash: tram'] ?? 0), a.rate.tram <= 0.3);
    row('A', 'parked+red+lost+stalls /h', f(a.rate.rare, 2), f(b.rate.rare, 2), a.rate.rare <= 0.25, a.rate.rare <= 0.25);
    row('B', 'steering reversals /km', f(a.weave), f(b.weave), a.weave <= 0.85 * b.weave, a.weave <= 50);
    row('B', 'throttle reversals /km (moving)', f(a.stopgo), f(b.stopgo), a.stopgo <= 0.80 * b.stopgo, a.stopgo <= 20);
    row('B', 'swerves /km over 6 m/s', f(a.swerve), f(b.swerve), a.swerve <= b.swerve, a.swerve <= 70);
    row('B', 'behind the good driver m/km', f(a.lag, 0), f(b.lag, 0), a.lag <= b.lag, a.lag <= 180);
    row('B', 'gap behind a standing car m', f(a.gap), f(b.gap), a.gap <= 7.5, a.gap >= 3 && a.gap <= 7);
    row('B', 'headway s', f(a.head, 2), f(b.head, 2), a.head <= 1.8, a.head >= 1.2 && a.head <= 2.0);
    row('B', 'standing %', f(a.standing), f(b.standing), a.standing <= b.standing + 1, a.standing <= 23);
    row('B', 'km/h', f(a.kmh), f(b.kmh), a.kmh >= b.kmh - 0.5, a.kmh >= 21);
    row('B', 'clear street km/h', f(a.clear), f(b.clear), a.clear >= 45, a.clear >= 45);
    row('B', 'waits over 90 s /h', f(a.waits, 2), f(b.waits, 2), a.waits <= b.waits + 0.5, a.waits <= 0.5);
  }
  if (ta && tb) {
    const p = pairedClean(c);
    row('C', 'clean arrivals', `${f(100 * ta.clean)}% (±${f(100 * p.se)} paired)`, `${f(100 * tb.clean)}%`, -p.m <= 2 * p.se, ta.clean >= 0.90);
    for (const [s, name] of [['A', 'whole map'], ['B', 'tram streets'], ['C', 'tight bends'], ['D', 'outer, viali, tunnels']]) row('C', `clean arrivals: ${name}`, `${f(100 * ta.strata[s])}%`, `${f(100 * tb.strata[s])}%`, ta.strata[s] >= tb.strata[s] - 0.03, ta.strata[s] >= 0.82);
    for (const [c2, name] of [['cars15', 'light traffic (15 cars)'], ['cars45', 'dense traffic (45 cars)']]) if (ta.rob[c2]) row('C', `clean arrivals change: ${name}`, `${f(100 * ta.rob[c2].clean)} pts`, tb.rob[c2] ? `${f(100 * tb.rob[c2].clean)} pts` : '-', true, ta.rob[c2].clean >= -0.05);
    row('C', 'crashes a trip', `${f(ta.crashes, 3)} (${ta.kCrash})`, `${f(tb.crashes, 3)} (${tb.kCrash})`, pWorse(ta.kCrash, tb.kCrash) >= 0.10, ta.crashes <= 0.10);
    row('C', 'red lights', `${ta.red} in ${ta.n}`, `${tb.red}`, ta.red <= tb.red + 1, ta.red / ta.n <= 0.005);
    for (const [c2, name] of [['ray09', 'rays read 0.9x'], ['ray11', 'rays read 1.1x'], ['cars15', '15 cars'], ['cars45', '45 cars']]) if (ta.rob[c2]) row('D', `crashes ÷ nominal: ${name}`, `${f(ta.rob[c2].ratio, 2)} (${ta.rob[c2].kC}/${ta.rob[c2].kN})`, tb.rob[c2] ? `${f(tb.rob[c2].ratio, 2)} (${tb.rob[c2].kC}/${tb.rob[c2].kN})` : '-', true, ta.rob[c2].ratio <= 1.4);
    for (const [c2, name] of [['ray09', 'rays 0.9x'], ['ray11', 'rays 1.1x'], ['cars15', '15 cars'], ['cars45', '45 cars']]) if (ta.rob[c2]) row('D', `weaving ÷ nominal: ${name}`, f(ta.rob[c2].weave, 2), tb.rob[c2] ? f(tb.rob[c2].weave, 2) : '-', true, ta.rob[c2].weave <= 1.15);
  }
  return rows;
}

// ---------------- the training curves (train-log.txt)
function curves(file) {
  if (!file || !existsSync(file)) return [];
  const lines = readFileSync(file, 'utf8').split('\n');
  const out = []; let gen = 0, hours = 0;
  for (const l of lines) {
    const g = l.match(/^gen\s+(\d+)\s+\d+ s\s+([\d.]+) h/); if (g) { gen = +g[1]; hours = +g[2]; continue; }
    const v = l.match(/validation \(96 new trips\): best of fame (\d+) vs yardstick (\d+).*?weaving (\d+)\/km, stop-go (\d+)\/km, crashes ([\d.]+)\/trip; yardstick weaving (\d+)\/km, stop-go (\d+)\/km, crashes ([\d.]+)\/trip/);
    if (v) out.push({ gen, hours, fame: +v[1], ref: +v[2], weave: +v[3], stopgo: +v[4], crash: +v[5], rweave: +v[6], rstopgo: +v[7], rcrash: +v[8] });
  }
  return out;
}
const CUR = curves(logFile);

// ---------------- the best candidate, the rules, the report
const ranked = CANDS.filter((c) => T[c]).sort((p, q) => T[p].cost - T[q].cost);
const best = ranked[0];
const L = [];
L.push(`# Review verdict: ${dir}`, '', `Reference ${REF}; candidates ${CANDS.join(', ')}. Training-world trips: ${T[REF]?.n ?? 0} paired (the selection set). App world: ${D[REF]?.n ?? 0} drives of 15 min (${f(D[REF]?.hours ?? 0, 0)} h) each, paired seeds.`, '');
L.push('## Candidates on the selection set', '', '| network | cost/km (trips) | vs ref (paired) | clean | crashes/trip | weaving | stop-go | lag | app incidents/h | app weaving | app stop-go |', '|---|---|---|---|---|---|---|---|---|---|---|');
for (const n of NETS) {
  const t = T[n], d = D[n], pc = n !== REF && t ? pairedCost(n) : null;
  L.push(`| ${n} | ${t ? f(t.cost, 0) : '-'} | ${pc ? `${f(pc.m, 0)} ± ${f(pc.se, 0)}` : '-'} | ${t ? f(100 * t.clean) + '%' : '-'} | ${t ? f(t.crashes, 3) : '-'} | ${t ? f(t.weave) : '-'} | ${t ? f(t.stopgo) : '-'} | ${t ? f(t.lag, 0) : '-'} | ${d ? f(d.rate.own, 2) : '-'} | ${d ? f(d.weave) : '-'} | ${d ? f(d.stopgo) : '-'} |`);
}
L.push('', `Best candidate by cost per km on the trips: **${best}**.`, '');
const G = gates(best);
L.push(`## Gates: ${best} against ${REF}`, '', '| | measure | ' + best + ' | ' + REF + ' | ship gate | hard gate |', '|---|---|---|---|---|---|');
for (const r of G) L.push(`| ${r.group} | ${r.name} | ${r.val} | ${r.ref} | ${r.ship ? 'pass' : '**fail**'} | ${r.hard ? 'pass' : 'not yet'} |`);
const shipAll = G.every((r) => r.ship), hardAll = G.every((r) => r.hard);
L.push('', `Ship gate: **${shipAll ? 'passed' : 'not passed'}** (${G.filter((r) => !r.ship).map((r) => r.name).join(', ') || 'every row'}). Hard gates on the selection set: ${G.filter((r) => r.hard).length} of ${G.length} (indicative; only the sealed exam decides).`, '');
const cmp = compare(best);
L.push('## Worse and better (PLAN.md 5.3 margins)', '', `Worse: ${cmp.worse.join('; ') || 'nothing'}.`, '', `Better: ${cmp.better.join('; ') || 'nothing'}.`, '');
// the elites' raw trend over the last 80 generations (rotating validation)
let trend = null;
if (CUR.length >= 4) {
  const last = CUR[CUR.length - 1].gen, early = CUR.filter((x) => x.gen <= last - 70 && x.gen > last - 110), late = CUR.filter((x) => x.gen > last - 30);
  const avg = (xs, k) => xs.reduce((p, q) => p + q[k], 0) / Math.max(1, xs.length);
  if (early.length && late.length) trend = { weave: [avg(early, 'weave'), avg(late, 'weave')], stopgo: [avg(early, 'stopgo'), avg(late, 'stopgo')], crash: [avg(early, 'crash'), avg(late, 'crash')], rcrash: [avg(early, 'rcrash'), avg(late, 'rcrash')], gens: [early.map((x) => x.gen), late.map((x) => x.gen)] };
}
const falling = trend ? trend.weave[1] <= 0.95 * trend.weave[0] || trend.stopgo[1] <= 0.95 * trend.stopgo[0] : true;
const smoother = cmp.better.some((x) => /weaving|stop-go/.test(x));
const incWorse = cmp.worse.some((x) => /^incidents/.test(x));
const timid = cmp.worse.some((x) => /gap|headway/.test(x));
const anyBetter = cmp.better.some((x) => /weaving|stop-go|hanging back/.test(x));
const aGates = D[best] && D[best].weave <= 50 && D[best].stopgo <= 20 && D[best].lag <= 180;
let rule;
if (cmp.worse.length >= 2) rule = '1. Back to planning: worse than g288 on two or more measures.';
else if (smoother && incWorse) rule = '2. Adjust (safety): smoother but more incidents: continue A with crash price 1500 and the limits halved.';
else if (timid) rule = '3. Adjust (timid): continue A with LAG 1.5.';
else if (!anyBetter) rule = '4. Adjust (stuck): nothing better than g288: more depth, or the stage-B arms.';
else if (aGates || !falling) rule = `5. Advance to stage B${aGates ? " (A's gates pass)" : " (the elites' rates stopped falling over the last 80 generations)"}: needs items 11, 12, 16-19 first; until then A would continue.`;
else rule = '6. Continue A for 12 h more: better, nothing worse, still improving.';
L.push('## Training trend (rotating validation, 96 new trips every 10 generations)', '');
if (CUR.length) {
  L.push('| generation | hours | weaving (g288) | stop-go (g288) | crashes/trip (g288) | cost/km (g288) |', '|---|---|---|---|---|---|');
  for (const x of CUR.filter((_, k) => k % 3 === 0 || k === CUR.length - 1)) L.push(`| ${x.gen} | ${f(x.hours)} | ${x.weave} (${x.rweave}) | ${x.stopgo} (${x.rstopgo}) | ${f(x.crash, 2)} (${f(x.rcrash, 2)}) | ${x.fame} (${x.ref}) |`);
  if (trend) L.push('', `Last 80 generations: weaving ${f(trend.weave[0])} -> ${f(trend.weave[1])}, stop-go ${f(trend.stopgo[0])} -> ${f(trend.stopgo[1])}, crashes ${f(trend.crash[0], 2)} -> ${f(trend.crash[1], 2)} a trip (g288 ${f(trend.rcrash[0], 2)} -> ${f(trend.rcrash[1], 2)}); still falling by 5%: ${falling ? 'yes' : 'no'}.`);
}
L.push('', '## The rule that fires (PLAN.md 5.3, after the first 12 h review)', '', `**${rule}**`, '', `Preview (R7): the best candidate ${shipAll ? 'passes' : 'does not pass'} the ship gate against g288${shipAll ? ', so it may go on the link as a preview' : ''}.`);
writeFileSync(`${dir}/verdict.md`, L.join('\n') + '\n');
console.log(L.join('\n'));
console.log(JSON.stringify({ best, shipAll, hardPassed: G.filter((r) => r.hard).length, of: G.length, rule }));
