// One place, everything the simworld audits know about it: the junctions within R m (lights, phase groups, crossing
// approaches green together, unlit nodes), the tram lights there, and every listed spot and failure within R m in
// review/simworld/*.json (simworld-trips, -signals, -trams, -static, -drive).
//   X=-706 Y=-836 R=40 <session env> node node_modules/tsx/dist/cli.mjs tools/audit/simworld-spot.ts
import { readdirSync, readFileSync } from 'node:fs';
import { city } from '../train-world';
import { st, signals, tracks, nodeStreets, roadName, placeName, OUT_DIR } from './simworld-lib';

const X = Number(process.env.X), Y = Number(process.env.Y), R = Number(process.env.R ?? 40);
const sig = signals();
console.log(`${X},${Y} (${placeName(X, Y)}), within ${R} m`);
const ctrls = new Set<number>();
for (let v = 0; v < st.count; v++) {
  if (sig.degree[v] < 3 || Math.hypot(st.x[v] - X, st.y[v] - Y) > R) continue;
  const c = sig.junctionCtrl.get(v);
  if (c !== undefined) ctrls.add(c);
  console.log(`  junction ${v} at ${Math.round(st.x[v])},${Math.round(st.y[v])}: ${nodeStreets(v)}${c === undefined ? ' (no light)' : ` (light ${c})`}`);
}
for (const c of ctrls) {
  const ap = sig.approaches.filter((a) => a.ctrl === c);
  const bear = (a: { dx: number; dy: number }) => Math.round((Math.atan2(a.dy, a.dx) * 180) / Math.PI);
  const strong: string[] = [];
  for (let i = 0; i < ap.length; i++) for (let j = i + 1; j < ap.length; j++) if (ap[i].group === ap[j].group && Math.abs(Math.cos(Math.atan2(ap[i].dy, ap[i].dx) - Math.atan2(ap[j].dy, ap[j].dx))) < 0.7071) strong.push(`${roadName(st.roadBetween(ap[i].m, ap[i].j))} ${bear(ap[i])}° with ${roadName(st.roadBetween(ap[j].m, ap[j].j))} ${bear(ap[j])}° (group ${ap[i].group})`);
  console.log(`  light ${c}: ${ap.map((a) => `${roadName(st.roadBetween(a.m, a.j))} ${bear(a)}° g${a.group}`).join(', ')}`);
  for (const s of strong) console.log(`    green together: ${s}`);
}
// the signal nodes the map has here
const raw = [...new Set(city.furniture.signals as number[])].filter((n) => Math.hypot(st.x[n] - X, st.y[n] - Y) < R);
console.log(`  signal nodes in the map here: ${raw.length}`);
void tracks;
// everything listed near the spot in the outputs
const near = (at: unknown) => Array.isArray(at) && at.length === 2 && typeof at[0] === 'number' && Math.hypot((at[0] as number) - X, (at[1] as number) - Y) < R;
const walk = (o: any, path: string, out: string[]) => {
  if (!o || typeof o !== 'object') return;
  if (Array.isArray(o)) { o.forEach((v, i) => walk(v, `${path}[${i}]`, out)); return; }
  if (near(o.at)) { out.push(`${path.replace(/\[\d+\]$/, '')}: ${JSON.stringify(o).slice(0, 220)}`); return; }
  if (typeof o.x === 'number' && typeof o.y === 'number' && typeof o.kind === 'string' && near([o.x, o.y])) { out.push(`${path.replace(/\[\d+\]$/, '')}: ${o.kind} trip ${o.trip} t ${o.t} s${o.sinceRestart >= 0 ? `, ${o.sinceRestart} s after a restart` : ''}`); return; }
  for (const [k, v] of Object.entries(o)) walk(v, path ? `${path}.${k}` : k, out);
};
for (const f of readdirSync(OUT_DIR).filter((f) => f.endsWith('.json') && f !== 'trips.json')) {
  const out: string[] = [];
  walk(JSON.parse(readFileSync(`${OUT_DIR}/${f}`, 'utf8')), '', out);
  if (out.length) { console.log(`  ${f}:`); for (const l of out.slice(0, 30)) console.log(`    ${l}`); if (out.length > 30) console.log(`    ... ${out.length - 30} more`); }
}
