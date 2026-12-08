// Plan analysis: decision rules for the capability gates and how often they get it wrong. Poisson counts for incidents
// (app driving), binomial for clean arrivals (held-out trips), Poisson ratios for robustness. A "capable" network is
// set at 0.75 x each incident gate, 3 points above each arrival gate, and a robustness ratio of 1.1.
const pois = (k, l) => { let p = Math.exp(-l), c = p; for (let i = 1; i <= k; i++) { p *= l / i; c += p; } return c; }; // P(X <= k)
const binomGE = (n, p, k) => { let s = 0, lc = 0; const lf = (m) => { let x = 0; for (let i = 2; i <= m; i++) x += Math.log(i); return x; }; const ln = lf(n); for (let i = k; i <= n; i++) s += Math.exp(ln - lf(i) - lf(n - i) + i * Math.log(p) + (n - i) * Math.log(1 - p)); return s; }; // P(X >= k)
const T = Number(process.env.HOURS ?? 96), FF = Number(process.env.FALSE_FAIL ?? 0.01), CAPF = Number(process.env.CAP ?? 0.7);
const gates = [['all driver incidents', 2.0], ['kerb', 0.5], ['traffic car', 1.0], ['tram', 0.3], ['parked car', 0.1], ['red light', 0.1], ['lost + network stalls', 0.05]];
let joint = 1;
console.log(`== incidents over ${T} h of app driving (pass if count <= c; c set so a capable network (CAP x the gate) fails <= FALSE_FAIL)`);
for (const [name, g] of gates) {
  const cap = CAPF * g * T; let c = 0; while (1 - pois(c, cap) > FF) c++;
  const pCap = pois(c, cap); joint *= pCap;
  console.log(`${name.padEnd(22)} gate ${g}/h: pass if <= ${c} (${(c / T).toFixed(2)}/h). Passes a capable network ${(100 * pCap).toFixed(1)}%, a 1.25x one ${(100 * pois(c, 1.25 * g * T)).toFixed(1)}%, a 1.5x ${(100 * pois(c, 1.5 * g * T)).toFixed(1)}%, a 2x ${(100 * pois(c, 2 * g * T)).toFixed(1)}%`);
}
// clean arrivals: overall over 768 trips (6 strata x 128), each stratum 128
const arr = (n, gate, cap) => { let k = Math.ceil(n * (gate - 0.15)); while (binomGE(n, cap, k + 1) >= 1 - FF) k++; return k; };
for (const [name, n, gate, strata] of [['overall', 768, 0.90, 1], ['each stratum', 128, 0.85, 6]]) {
  const cap = gate + 0.03, k = arr(n, gate, cap); const pCap = binomGE(n, cap, k); joint *= Math.pow(pCap, strata);
  console.log(`clean arrivals ${name.padEnd(12)} gate ${gate * 100}% on ${n} trips: pass if >= ${k} (${(100 * k / n).toFixed(1)}%). Passes a network at ${(cap * 100).toFixed(0)}%: ${(100 * pCap).toFixed(1)}%${strata > 1 ? ` each, ${(100 * Math.pow(pCap, strata)).toFixed(1)}% all ${strata}` : ''}; one at ${((gate - 0.03) * 100).toFixed(0)}%: ${(100 * binomGE(n, gate - 0.03, k)).toFixed(1)}%; at ${((gate - 0.06) * 100).toFixed(0)}%: ${(100 * binomGE(n, gate - 0.06, k)).toFixed(1)}%`);
}
// robustness: crashes under a condition vs nominal, each over N trips at a base rate of 0.08 a trip (a network near the gate)
const rnd = Math.random;
const pr = (l) => { const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= rnd(); } while (p > L); return k - 1; };
for (const N of [384, 768, 1536]) {
  const base = 0.08 * N; const sim = (ratio, lim) => { let pass = 0; for (let t = 0; t < 20000; t++) { const a = pr(base), b = pr(base * ratio); if (b <= lim * Math.max(a, 1)) pass++; } return pass / 20000; };
  const p11 = sim(1.1, 1.4), p10 = sim(1.0, 1.4), p18 = sim(1.8, 1.4), p20 = sim(2.0, 1.4);
  console.log(`robustness on ${N} trips a condition (base 0.08 crashes a trip), rule ratio <= 1.4: passes a true 1.0x ${(100 * p10).toFixed(1)}%, 1.1x ${(100 * p11).toFixed(1)}% (all 4 conditions ${(100 * Math.pow(p11, 4)).toFixed(1)}%), 1.8x ${(100 * p18).toFixed(1)}%, 2x ${(100 * p20).toFixed(1)}%`);
  if (N === 1536) joint *= Math.pow(p10, 4);
}
console.log(`\njoint chance a capable network (incidents at CAP x the gates, arrivals 3 points above, robustness 1.0x) passes every gate (1536-trip robustness): ${(100 * joint).toFixed(0)}%`);
// stage C's morning measure: trips needed to see a 15% crash reduction beyond 2 SE (paired networks, Poisson)
for (const rate of [0.15, 0.3]) { const ev = Math.ceil(2 * (2 / 0.15) ** 2); console.log(`a 15% crash cut beyond 2 SE needs about ${ev} crashes per network: ${Math.ceil(ev / rate)} trips at ${rate} a trip = ${(Math.ceil(ev / rate) * 0.22 / 60).toFixed(1)} min of desktop each`); }
