// Plan analysis: is "danger time" (Agent.risk: seconds under 0.7 s headway or closing with under 1.5 s to impact, on the
// lead or corridor car) a usable stand-in for crashes? Rank agreement with crashes and app incidents, and its noise.
import { readFileSync, readdirSync } from 'node:fs';
const O = 'research/driving/plan/out';
const nets = readdirSync(O).filter((f) => /^trips-val-[^-]+(-s80\d)?\.json$/.test(f)).map((f) => f.slice(10, -5));
const APP = { g288: 4.1, 'in17-s801': 6.4, 'in17-s802': 2.2, 'in27-s801': 3.4, g318: 10.7, g24: 7.0, g36: 8.3, g16: 11.4, g3: 11.4, g652: 9.9, g20: 6.8, g624: 6.9, g728: 3.8, g264: 15.1, g509: 11.6 };
const APPCAR = { g288: 1.9 + 0.4, 'in17-s801': 3.8 + 0.4 + 1.5, 'in17-s802': 1.1, 'in27-s801': 1.9 + 0.8, g318: 3.0 + 0.4 + 1.5, g24: 5.6 + 1.1 }; // vehicle crashes/h (16-drive runs)
const load = (s, n) => JSON.parse(readFileSync(`${O}/trips-${s}-${n}.json`, 'utf8'));
const P = (rows) => { const s = (k) => rows.reduce((a, t) => a + Number(t[k]), 0), km = s('metres') / 1000; const veh = rows.reduce((a, t) => a + (t.kinds ? (t.kinds.car ?? 0) + (t.kinds.tram ?? 0) + (t.kinds.parked ?? 0) : 0), 0); return { risk: s('risk') / km, crash: s('crashes') / rows.length, veh: veh / rows.length, hasKinds: rows.some((t) => t.kinds) }; };
const rank = (xs) => { const o = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = new Array(xs.length); o.forEach(([, i], k) => { r[i] = k; }); return r; };
const spear = (a, b) => { const ra = rank(a), rb = rank(b), n = a.length; return 1 - (6 * ra.reduce((p, x, i) => p + (x - rb[i]) ** 2, 0)) / (n * (n * n - 1)); };
const V = Object.fromEntries(nets.map((n) => [n, P(load('val', n))]));
console.log('network     danger s/km  crashes/trip  app incidents/h');
for (const n of nets) console.log(`${n.padEnd(11)} ${V[n].risk.toFixed(2).padStart(8)}  ${V[n].crash.toFixed(2).padStart(10)}  ${APP[n] ?? '-'}`);
const w = nets.filter((n) => APP[n] !== undefined);
console.log(`Spearman danger time vs crashes a trip (val-48, ${nets.length} networks): ${spear(nets.map((n) => V[n].risk), nets.map((n) => V[n].crash)).toFixed(2)}`);
console.log(`Spearman danger time vs app incidents/h (${w.length}): ${spear(w.map((n) => V[n].risk), w.map((n) => APP[n])).toFixed(2)}; crashes a trip vs app incidents/h: ${spear(w.map((n) => V[n].crash), w.map((n) => APP[n])).toFixed(2)}`);
// noise for g288 over k fresh trips vs spread between networks
const f = load('fresh', 'g288'); let s0 = 7;
const rnd = () => ((s0 = (s0 * 1103515245 + 12345) % 2147483648) / 2147483648);
for (const k of [12, 24, 48]) { const xs = Array.from({ length: 400 }, () => P(Array.from({ length: k }, () => f[Math.floor(rnd() * f.length)])).risk); const m = xs.reduce((a, b) => a + b, 0) / xs.length; console.log(`g288 danger s/km over ${k} trips: mean ${m.toFixed(2)} sd ${Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length).toFixed(2)}`); }
const rs = nets.map((n) => V[n].risk), m = rs.reduce((a, b) => a + b, 0) / rs.length;
console.log(`between networks: sd ${Math.sqrt(rs.reduce((a, b) => a + (b - m) ** 2, 0) / rs.length).toFixed(2)}`);
