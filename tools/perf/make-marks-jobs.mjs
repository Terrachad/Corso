// Jobs for the road-marks proof sitting (tools/perf/live-bench.mjs): the owner's two views and four junctions, from
// above and from the street, then the frame timing of view A held and a drive.
//   node tools/perf/make-marks-jobs.mjs <tag> > jobs.json
const tag = process.argv[2] ?? 'x';
const views = {
  // [x, z, distance, polar from vertical, azimuth (deg; -90 looks north)]
  'f7-top': [110, 1000, 78, 0.12, -90], 'f7-street': [112, 1001, 24, 1.33, 45],
  'f4-top': [-188, 1403, 52, 0.12, -90], 'f4-street': [-186, 1404, 22, 1.33, 180],
  'xxv-top': [-262, -1168, 92, 0.12, -90], 'xxv-street': [-268, -1167, 30, 1.33, 0],
  'cordusio-top': [-280, 505, 95, 0.12, -90], 'cordusio-street': [-276, 503, 28, 1.33, -45],
  'cairoli-top': [-545, 185, 100, 0.12, -90], 'cairoli-street': [-548, 214, 28, 1.33, -60],
  'missori-top': [-110, 1010, 95, 0.12, -90], 'missori-street': [-102, 1000, 28, 1.33, -90],
};
const jobs = [{ name: 'keep stats', expr: '(__milano.stage.stats && (__milano.stage.stats.keep = 4000), { look: __milano.stage.lookName, gpu: __milano.stage.gpuName })', timeoutS: 10 }];
for (const [k, cam] of Object.entries(views)) jobs.push({ name: `frame ${k}`, expr: `__milano.shot(${JSON.stringify(`mk-${tag}-${k}`)}, { cam: ${JSON.stringify(cam)} }, 1, 'sera')`, timeoutS: 120 });
jobs.push({ name: 'A held 10 s', expr: "__milano.bench({ view: 'A', seconds: 10, live: true })", timeoutS: 90 });
jobs.push({ name: 'drive from A 20 s', expr: "__milano.bench({ view: 'A', drive: true, seconds: 20, live: true })", timeoutS: 120 });
jobs.push({ name: 'f7 held 10 s', expr: `(__milano.place({ cam: ${JSON.stringify(views['f7-street'])} }), __milano.bench({ seconds: 10, live: true }))`, timeoutS: 90 });
console.log(JSON.stringify(jobs, null, 1));
