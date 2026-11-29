// @ts-nocheck — reads data-raw/noise/*.trips.json (tools/audit/noise.ts): for samples of k trips (as a generation
// gives each network), how often the network best on the sample is among the truly best (on all 48), and the rank
// correlation of sample means with the full means; plus the spread of the networks' true scores.
import { readFileSync, readdirSync } from 'node:fs';
const files = readdirSync(process.env.NOISE_DIR ?? 'data-raw/noise').filter((f) => f.endsWith('.trips.json'));
const nets = files.map((f) => ({ name: f.replace('.trips.json', ''), f: JSON.parse(readFileSync(`${process.env.NOISE_DIR ?? 'data-raw/noise'}/${f}`, 'utf8')).map((t) => t.f) }));
const N = nets[0].f.length, mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
const full = nets.map((n) => mean(n.f));
console.log('true score on all 48 trips:'); nets.map((n, i) => [n.name, full[i]]).sort((a, b) => b[1] - a[1]).forEach(([n, v]) => console.log(`  ${n.padEnd(28)} ${v.toFixed(0)}`));
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
console.log(`spread of true scores (sd) ${sd(full).toFixed(0)}; per-trip sd of one network ~${mean(nets.map((n) => sd(n.f))).toFixed(0)}`);
const rank = (xs) => { const o = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = []; o.forEach(([, i], k) => (r[i] = k)); return r; };
const sp = (a, b) => { const ra = rank(a), rb = rank(b), n = a.length, m = (n - 1) / 2; let x = 0, y = 0, z = 0; for (let i = 0; i < n; i++) { x += (ra[i] - m) * (rb[i] - m); y += (ra[i] - m) ** 2; z += (rb[i] - m) ** 2; } return x / Math.sqrt(y * z); };
let seed = 1; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const trueTop = full.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, i]) => i);
for (const k of [3, 6, 12, 24]) {
  let rs = 0, hit = 0; const D = 2000;
  for (let d = 0; d < D; d++) {
    const idx = []; while (idx.length < k) { const t = Math.floor(rnd() * N); if (!idx.includes(t)) idx.push(t); }
    const s = nets.map((n) => mean(idx.map((t) => n.f[t])));
    rs += sp(s, full);
    const best = s.indexOf(Math.max(...s)); if (trueTop.includes(best)) hit++;
  }
  console.log(`${String(k).padStart(2)} trips: rank correlation with the true order ${(rs / D).toFixed(2)}; the best on the sample is a true top-3 ${(100 * hit / D).toFixed(0)}% of the time (chance ${(300 / nets.length).toFixed(0)}%)`);
}
