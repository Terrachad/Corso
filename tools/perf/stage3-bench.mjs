// Stage 3 measured on screen in one sitting: each of its switches, on and off, by ab-bench.mjs (the same views and
// drives, jobs-stage.json), and one table of them all at the end.
//
//   node tools/perf/stage3-bench.mjs            all four (about 40 minutes; nothing else should run meanwhile)
//   node tools/perf/stage3-bench.mjs multi=0    one, by its switch
//
// The switches, each off as given: batched drawing of the flat layers (multi=0), sight for the pool's pieces
// (sight=0, run only when public/pool-test/ holds the pool's pieces: design/PERF.md, Stage 3), the shadow map from
// high up kept (shadowcache=0), the simulation in its own thread (simworker=0). Each writes review/ab-<switch>-on.json,
// -off.json and .txt; the table is printed and saved as review/stage3.txt.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../..');
const ALL = [
  ['multi=0', 'v=next&tiles=1', 'batched drawing of the flat layers'],
  ['sight=0', 'v=next&tiles=1&pool=1', 'sight for the pool pieces'],
  ['shadowcache=0', 'v=next&tiles=1', 'shadow map from high up kept'],
  ['simworker=0', 'v=next&tiles=1', 'simulation in its own thread'],
];
const only = process.argv[2];
const runs = ALL.filter(([sw]) => !only || sw === only);
if (!runs.length) { console.error(`no such switch: ${only} (one of ${ALL.map(([s]) => s).join(', ')})`); process.exit(2); }
const out = [];
for (const [sw, query, what] of runs) {
  if (sw === 'sight=0' && !existsSync(resolve(root, 'public/pool-test'))) {
    out.push(`${what} (${sw}): skipped, public/pool-test/ is missing`, '');
    continue;
  }
  console.log(`\n=== ${what}: "${query}" against "${query}&${sw}"`);
  const r = spawnSync(process.execPath, [resolve(here, 'ab-bench.mjs'), query, sw], { stdio: 'inherit', cwd: root });
  if (r.status !== 0) { out.push(`${what} (${sw}): stopped (${r.status})`, ''); continue; }
  out.push(`${what}:`, readFileSync(resolve(root, `review/ab-${sw.replace(/[^a-z0-9]+/gi, '-')}.txt`), 'utf8').trim(), '');
}
const text = out.join('\n');
console.log(`\n${text}`);
writeFileSync(resolve(root, 'review/stage3.txt'), `${text}\n`);
