// @ts-nocheck — split-half reliability of the app drive test from the rank cache: rank correlation of the drive
// score on seeds 21-23 against 24-26 over the same networks (how far two drive tests of the same networks agree)
import { readFileSync } from 'node:fs';
import { sum, driveScore } from '../app-drive';
const c = JSON.parse(readFileSync('data-raw/rank-cache.json', 'utf8'));
const W = process.env.WORLD ?? 'w1', MIN = process.env.MIN ?? '30';
const files = [...new Set(Object.keys(c).filter((k) => k.startsWith(W + '|')).map((k) => k.split('|')[1]))];
const A = (process.env.A ?? '21,22,23').split(','), B = (process.env.B ?? '24,25,26').split(',');
const rows = files.filter((f) => [...A, ...B].every((s) => c[`${W}|${f}|${s}|${MIN}`])).map((f) => ({ f, a: driveScore(sum(A.map((s) => c[`${W}|${f}|${s}|${MIN}`]))), b: driveScore(sum(B.map((s) => c[`${W}|${f}|${s}|${MIN}`]))) }));
const rank = (xs) => { const o = xs.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]); const r = []; o.forEach(([, i], k) => (r[i] = k)); return r; };
const sp = (a, b) => { const ra = rank(a), rb = rank(b), n = a.length, m = (n - 1) / 2; let x = 0, y = 0, z = 0; for (let i = 0; i < n; i++) { x += (ra[i] - m) * (rb[i] - m); y += (ra[i] - m) ** 2; z += (rb[i] - m) ** 2; } return x / Math.sqrt(y * z); };
console.log(`${rows.length} networks: seeds ${A} vs ${B}: rank correlation ${sp(rows.map((r) => r.a), rows.map((r) => r.b)).toFixed(2)}`);
for (const r of rows) console.log(`  ${r.f.replace(/^.*\//, '').padEnd(28)} ${r.a.toFixed(1).padStart(6)} ${r.b.toFixed(1).padStart(6)}`);
