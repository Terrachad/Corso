// A load read by the live harness (tools/perf/live-bench.mjs), in a page of text: the stages with their times, what
// the graphics side held the thread for (with ?perf=load), the long tasks.
//   node tools/perf/load-summary.mjs review/<out>.json [all]
import { readFileSync } from 'node:fs';
const r = JSON.parse(readFileSync(process.argv[2], 'utf8')), all = process.argv[3] === 'all';
console.log(`${r.query}  loadS ${r.loadS}  readyAtMs ${r.page?.readyAtMs}  root ${r.root}`);
const quiet = /^present|^frame|^asset |^file in/;
for (const m of r.marks ?? []) if (all || !quiet.test(m.stage) || /programs/.test(m.note ?? '')) console.log(String(m.t).padStart(6), m.stage, m.note ? `| ${m.note.slice(0, 140)}` : '');
const L = r.load;
if (L) {
  console.log(`\nprograms ${L.programs}, thread held waiting for them ${L.waitedMs} ms`);
  console.log('calls by kind', JSON.stringify(L.totals));
  console.log('slowest programs');
  for (const p of L.slowest.slice(0, 14)) console.log(`  ${String(p.waitMs).padStart(7)} ms  made ${p.madeAt} asked ${p.askedAt}  ${p.name}`);
  if (L.longestBuilds) {
    console.log('longest builds, made to ready');
    for (const p of L.longestBuilds) console.log(`  ${String(p.buildMs).padStart(6)} ms  made ${p.madeAt} ready ${p.readyAt}  ${p.name.replace(/\s+/g, ' ').slice(0, 110)}`);
  }
  console.log('slowest calls');
  for (const c of L.slowCalls.slice(0, 14)) console.log(`  ${String(c.ms).padStart(7)} ms at ${c.at} ${c.kind} ${c.program ?? ''}`);
  console.log('stages with programs made or 250 ms and more');
  for (const s of L.stages) if (s.made || s.lasts >= 250) console.log(`  ${String(s.at).padStart(6)} +${String(s.lasts).padStart(5)}  ${s.stage}: made ${s.made} ${JSON.stringify(s.by)}`);
  // (with ?warm=1: what the first frames still had to make after the warming said the programs were ready)
  const ready = (r.marks ?? []).find((m) => m.stage === 'programs ready');
  if (ready && L.list) {
    const late = L.list.filter((p) => p.madeAt >= ready.t);
    console.log(`made after 'programs ready' (${ready.t}): ${late.length}, waited ${Math.round(late.reduce((a, p) => a + p.waitMs, 0))} ms`);
    for (const p of late) console.log(`  ${String(p.waitMs).padStart(7)} ms  made ${p.madeAt}  ${p.name}`);
  }
  const lt = L.longTasks;
  console.log(`long tasks ${lt.n}, over 200 ms ${lt.over200}, worst ${lt.worst}, sum ${lt.sum}:`, lt.list.filter((x) => x.ms > 100).map((x) => `${x.t}+${x.ms}`).join(' '));
}
for (const j of r.jobs ?? []) if (j.error) console.log('JOB ERROR', j.name, j.error);
