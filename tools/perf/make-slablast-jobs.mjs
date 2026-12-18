// The ground's base slab laid last, where nothing covers it (src/render/perf/slabLast.ts), against the slab laid
// first, as it was: the same held moment both ways at zero tolerance, from the street to the city view (from above,
// the layers are drawn whole: src/render/perf/flatBatches.ts), then interleaved trials, with an A/A pair beside them
// to show the trials' own spread.
//   node tools/perf/make-slablast-jobs.mjs > tools/perf/jobs-slablast.json
const setup = `(function () {
  const m = __milano, V = m.VIEWS;
  V.MZ = { at: [391, -261.6, -0.53, 0.85] }; V.MZD = { at: [391, -261.6, -0.53, 0.85], follow: { d: 9.5, p: 1.3 } };
  V.O300 = { cam: [-520, -760, 300, 1.12, -60] }; V.J95 = { cam: [-604, -711, 95, 0.75, -120] };
  V.O1200 = { cam: [-300, -420, 1200, 0.85, -90] }; V.C2700 = { cam: [-222, -406, 2700, 0.6, -90] };
  // (ab's toggle: false the slab first, as it was; true the slab last)
  window.__sl = (on) => __perf.slabLast(on);
  return { on: __perf.slabLast(true) };
})()`;
const jobs = [{ name: 'setup', expr: setup, timeoutS: 30 }];
for (const v of ['MZ', 'MZD', 'A', 'M', 'Z', 'T', 'S', 'H', 'D', 'J95', 'O300', 'O1200', 'C2700']) jobs.push({ name: `ab slab last ${v}`, expr: `__milano.ab('sl-${v.toLowerCase()}', '${v}', 0, '', false, __sl)`, timeoutS: 90 });
const trial = (v, aa) => ({ name: `trial ${aa ? 'A/A' : 'slab first vs last'} ${v}`, timeoutS: 150, expr: `(async () => { const m = __milano; m.place('${v}'); await m.bench({ view: '${v}', seconds: 0.3, settle: 3 }); const r = await m.trial([() => __perf.slabLast(false), () => __perf.slabLast(${aa ? 'false' : 'true'})], 10, 1.2); __perf.slabLast(true); return { columns: 'scene, shadow, ao ms; total p50 ms; scene, shadow calls; scene ktris; draw cpu ms', before: r[0], after: r[1] }; })()` });
for (const v of ['MZ', 'MZD', 'A', 'M', 'J95', 'O300', 'O1200']) jobs.push(trial(v, false));
for (const v of ['MZ', 'A']) jobs.push(trial(v, true));
console.log(JSON.stringify(jobs, null, 1));
