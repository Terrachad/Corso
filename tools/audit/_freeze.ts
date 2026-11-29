// @ts-nocheck
// where and why traffic freezes round the network's car: once it has stood 60 s, the chain of waits round it
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const brainFile = process.env.BRAIN ?? 'data-raw/champions/g288-46of48.json';
for (const seed of (process.env.SEEDS ?? '30').split(',').map(Number)) {
  const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync(brainFile, 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
  setupLikeApp(w, city.trams);
  let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
  for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
  w.begin(a, b);
  let still = 0, shown = 0;
  const tr = w.traffic;
  for (let k = 0; k < Math.round(Number(process.env.MIN ?? 12) * 60 / STEP); k++) {
    w.step(STEP);
    const h = w.hero;
    still = h.v < 0.3 ? still + STEP : 0;
    if (still < 60 || shown >= 2 || (shown && still < 120)) continue;
    shown++;
    console.log(`seed ${seed} t ${(k * STEP).toFixed(0)}: the car has stood ${still.toFixed(0)} s @ ${h.x.toFixed(0)},${h.y.toFixed(0)} lead ${h.leadGap.toFixed(1)}@${h.leadV.toFixed(1)} corr ${h.corrGap.toFixed(1)} stop ${h.stopDist.toFixed(1)} yield ${h.yieldNow}`);
    // every chain of waits from the cars round the car, to its head (or round a loop)
    const heads = new Map();
    w.obstacles.near(h.x, h.y, 45, (o) => {
      let c = tr.byId.get(o.id); if (!c) return;
      const seenIds = [];
      for (let n = 0; n < 300 && c; n++) {
        if (seenIds.includes(c.id)) {
          const ring = seenIds.slice(seenIds.indexOf(c.id));
          const desc = ring.map((id) => { const q = tr.byId.get(id); return q ? `
        ${id} @${q.x.toFixed(1)},${q.y.toFixed(1)} h ${(q.car.h * 57.3).toFixed(0)} blocker ${q.blocker} soft ${q.soft} box ${q.boxWait} gap ${q.gap.toFixed(1)} ignore ${q.ignore}/${q.ignoreFor.toFixed(1)} stuck ${q.stuck.toFixed(0)} cB ${q.cBlocker} atLine ${q.atLine} aside ${q.aside.toFixed(2)} ghost ${q.ghostFor.toFixed(1)} pass ${q.passFor.toFixed(1)} v ${q.car.v.toFixed(2)}` : `
        ${id} (tram)`; }).join('');
          heads.set('loop of ' + ring.length + ' through ' + c.id + desc, seenIds.length); return;
        }
        seenIds.push(c.id);
        const bl = c.blocker;
        if (!bl) { heads.set(`head ${c.id} @${c.x.toFixed(0)},${c.y.toFixed(0)} v ${c.car.v.toFixed(1)} atLine ${c.atLine} gap ${c.gap.toFixed(1)} left ${(c.route.length - c.progress).toFixed(0)} stuck ${c.stuck.toFixed(0)}`, seenIds.length); return; }
        if (bl < 1_000_000) { heads.set('the network car', seenIds.length); return; }
        if (bl >= 16_000_000) {
          const T = w.trams, tm = T.trams[Math.floor(bl / 16) - 1_000_000];
          const wo = T.waitOnOf(bl);
          const f = tm.bodies[0];
          const why = tm.dwell > 0 ? `at a stop (${tm.dwell.toFixed(0)} s left)` : T.lightAhead(tm) < 3 ? 'at a red light' : tm.endWait > 0 ? `at a track end (${tm.endWait.toFixed(0)} s)` : wo ? `behind ${wo} for ${tm.waitFor.toFixed(0)} s` : `standing, v ${tm.v.toFixed(1)}`;
          heads.set(`tram ${bl} front @${f.x.toFixed(0)},${f.y.toFixed(0)}: ${why}`, seenIds.length);
          if (!wo) return; seenIds.push(bl); c = tr.byId.get(wo); if (!c) { heads.set(`tram ${bl} behind ${wo} (not a traffic car)`, seenIds.length); return; } continue;
        }
        c = tr.byId.get(bl);
        if (!c) { heads.set('gone ' + bl, seenIds.length); return; }
      }
    });
    for (const [k, n] of heads) console.log(`   CHAIN (${n} cars) -> ${k}`);
    if (process.env.QUIET === '1') continue;
    w.obstacles.near(h.x, h.y, 45, (o) => {
      if (o.id === h.id || (o.id >= 8_000_000 && o.id < 16_000_000)) return;
      const c = tr.byId.get(o.id);
      const fwd = (o.x - h.x) * Math.cos(h.h) + (o.y - h.y) * Math.sin(h.h);
      if (c) console.log(`   car ${o.id} @${o.x.toFixed(0)},${o.y.toFixed(0)} fwd ${fwd.toFixed(0)} v ${o.v.toFixed(1)} blocker ${c.blocker} soft ${c.soft} atLine ${c.atLine} stuck ${c.stuck.toFixed(0)} gap ${c.gap.toFixed(1)} left ${(c.route.length - c.progress).toFixed(0)} aside ${c.aside.toFixed(1)} ignore ${c.ignore}`);
      else if (o.id >= 16_000_000) console.log(`   tram ${o.id} @${o.x.toFixed(0)},${o.y.toFixed(0)} fwd ${fwd.toFixed(0)} v ${o.v.toFixed(1)} waits on ${w.trams?.waitOnOf(o.id)}`);
    });
  }
}
