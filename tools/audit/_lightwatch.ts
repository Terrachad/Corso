// @ts-nocheck
// the light a traffic car stands at, second by second: SEEDS=41 CAR=1000014 FROM=140 TO=320
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
import { setupLikeApp } from '../../src/sim/appSetup';
import { CAR } from '../../src/sim/vehicle';
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const lm = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const seed = Number(process.env.SEEDS ?? 41), ID = Number(process.env.CAR ?? 1000014), FROM = Number(process.env.FROM ?? 140), TO = Number(process.env.TO ?? 320);
const w = new World(city.graph, city.asphalt, city.furniture, city.names, Brain.fromJSON(JSON.parse(readFileSync('data-raw/champions/g288-46of48.json', 'utf8')).brain), lm, seed, city.bounds.map((v) => v / 10));
setupLikeApp(w, city.trams);
let a = lm[seed % lm.length], b = lm[(seed * 7 + 3) % lm.length];
for (let k = 1; Math.hypot(a.x - b.x, a.y - b.y) < 500 && k < lm.length; k++) b = lm[(seed * 7 + 3 + k) % lm.length];
w.begin(a, b);
const S = w.signals;
let last = '';
for (let k = 0; w.clock < TO; k++) {
  w.step(STEP);
  if (w.clock < FROM || k % Math.round(1 / STEP)) continue;
  const c = w.traffic.byId.get(ID);
  if (!c) { console.log(`t ${w.clock.toFixed(0)} car gone`); break; }
  const front = c.progress + CAR.length / 2, st = c.stops.stopAhead(front);
  let line = 'no stop ahead';
  if (st) {
    const ct = st.ctrl;
    line = `stop kind ${st.kind} ctrl ${ct} group ${st.group} dist ${(st.s - front).toFixed(1)} light ${S.light(ct, st.group)} | ctrl grp ${S.grp[ct]} phase ${S.phase[ct]} inPhase ${S.inPhase[ct].toFixed(0)} single ${S.single[ct]} clear ${S.clearFor[ct].toFixed(1)}`;
  }
  const s = `car @${c.x.toFixed(0)},${c.y.toFixed(0)} v ${c.car.v.toFixed(1)} blocker ${c.blocker} soft ${c.soft} atLine ${c.atLine} gap ${c.gap.toFixed(1)} stuck ${c.stuck.toFixed(0)} | ${line}`;
  console.log(`t ${w.clock.toFixed(0)} ${s}`);
}
