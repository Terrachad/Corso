// One switch measured on screen, on and off, in one sitting: the same views (street and high) and drives (jobs-stage.json)
// run by live-bench.mjs once with the switch and once without, and the frame intervals and draw calls set side by
// side.
//
//   node tools/perf/ab-bench.mjs "<query>" "<switch>"
//     e.g. node tools/perf/ab-bench.mjs "v=next&tiles=1" "multi=0"
//   The runs are written to review/ab-<switch>-on.json and review/ab-<switch>-off.json ("on" is the query as given,
//   "off" the query with the switch added); the table is printed and saved beside them as .txt.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [query, sw] = process.argv.slice(2);
if (!query || !sw) { console.error('usage: node tools/perf/ab-bench.mjs "<query>" "<switch>"'); process.exit(2); }
const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../..');
const jobs = resolve(here, 'jobs-stage.json'), name = sw.replace(/[^a-z0-9]+/gi, '-');
mkdirSync(resolve(root, 'review'), { recursive: true });
const runs = [['as given', query, `review/ab-${name}-on.json`], [`with ${sw}`, `${query}&${sw}`, `review/ab-${name}-off.json`]];
for (const [, q, out] of runs) {
  const r = spawnSync(process.execPath, [resolve(here, 'live-bench.mjs'), q, jobs, resolve(root, out)], { stdio: 'inherit', cwd: root });
  if (r.status !== 0) { console.error(`live-bench stopped (${r.status}) on ${q}`); process.exit(r.status ?? 1); }
}
const read = (out) => JSON.parse(readFileSync(resolve(root, out), 'utf8')).jobs;
const [a, b] = runs.map(([, , out]) => read(out));
const cell = (v) => {
  if (!v || v.error) return 'error';
  const dt = v.dt ?? {}, calls = v.calls ? Object.values(v.calls).reduce((s, x) => s + (typeof x === 'number' ? x : x?.mean ?? 0), 0) : null;
  return `${dt.p50?.toFixed?.(1) ?? '?'} / ${dt.p95?.toFixed?.(1) ?? '?'} / ${dt.max?.toFixed?.(1) ?? '?'} ms${calls !== null ? `, ${Math.round(calls)} calls` : ''}`;
};
const lines = [`${query}: as given against with ${sw} (frame interval median / 95th / worst, draw calls a frame)`, ''];
a.forEach((j, n) => lines.push(`${j.name}: ${cell(j.value)}  |  ${cell(b[n]?.value)}`));
const text = lines.join('\n');
console.log(`\n${text}`);
writeFileSync(resolve(root, `review/ab-${name}.txt`), `${text}\n`);
