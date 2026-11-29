// Is the good driver (Agent.vRef) a good driver? A scripted car drives every validation trip at the reference speed
// (throttle and brake to Agent.refSpeed, steering by pure pursuit of the network's own aim point). Where the reference
// tells it to go somewhere it shouldn't, it crashes, runs a red or jams; training would then pay a network for that.
// STEER=brain.json: a trained network steers instead (the pure pursuit cuts corners onto kerbs), the reference still
// sets the pedals, so what crashes is the reference's doing.
//
//   <train-full env> npx tsx tools/audit/ref-driver.ts        (N=48 trips; TRIP=k one trip, with the waits at a stall)
import { readFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
import { Agent, Fate } from '../../src/sim/agent';
import { CAR } from '../../src/sim/vehicle';
import { makeRunner, validationSet, debugTrip } from '../train-world';

const STEER = process.env.STEER ? Brain.fromJSON(JSON.parse(readFileSync(process.env.STEER, 'utf8')).brain) : null;
class RefPilot extends Brain {
  agent: Agent | null = null;
  forward(): Float32Array {
    const out = STEER ? super.forward() : this.act[this.act.length - 1], inp = this.act[0], a = this.agent;
    if (!a) { out[0] = 0; out[1] = 0; return out; }
    const v = a.car.v;
    if (!STEER) {
      const ang = inp[8] * 1.2, ld = 5 + v * 0.6;
      const wheel = Math.atan((2 * CAR.wheelbase * Math.sin(ang)) / Math.max(3, ld));
      const lock = Math.min(0.62, Math.atan((9 * CAR.wheelbase) / (v * v + 1)));
      out[0] = Math.max(-1, Math.min(1, wheel / lock));
    }
    const dv = a.refSpeed() - v;
    out[1] = dv > 0 ? Math.min(1, dv * 0.8) : Math.max(-1, dv * 0.6);
    return out;
  }
}

const { drive, surface } = makeRunner();
const { routes, seeds } = validationSet();
const N = Number(process.env.N ?? routes.length);
const ONLY = process.env.TRIP ? Number(process.env.TRIP) : -1;
// what holds each vehicle round the car (TRIP=k prints it at every stall)
const chain = (a: Agent) => {
  const tr: any = debugTrip.traffic, ob = debugTrip.obstacles;
  if (!tr || !ob) return;
  ob.near(a.x, a.y, 30, (o) => {
    if (o.id === a.id || (o.id >= 8_000_000 && o.id < 16_000_000)) return;
    const c = tr.byId.get(o.id);
    const fwd = (o.x - a.x) * Math.cos(a.h) + (o.y - a.y) * Math.sin(a.h);
    console.log(`     ${o.id} fwd ${fwd.toFixed(1)} d ${Math.hypot(o.x - a.x, o.y - a.y).toFixed(1)} v ${o.v.toFixed(1)} ${c ? `blocker ${c.blocker} soft ${c.soft} atLine ${c.atLine} stuck ${c.stuck.toFixed(0)} gap ${c.gap.toFixed(1)}` : o.id >= 16_000_000 ? `tram waits on ${debugTrip.trams?.waitOnOf(o.id)}` : ''}`);
  });
};
const t = { arrived: 0, crashes: 0, stalls: 0, red: 0, lag: 0, metres: 0, time: 0 };
for (let k = 0; k < N; k++) {
  if (ONLY >= 0 && k !== ONLY) continue;
  const pilot = STEER ? new RefPilot(STEER.w) : new RefPilot();
  let metres = 0, last = Fate.Driving as Fate;
  const d = drive(pilot, routes[k], seeds[k], undefined, (a) => {
    pilot.agent = a;
    metres += a.v / 30;
    if (a.fate !== Fate.Driving && a.fate !== last && a.fate !== Fate.Arrived) {
      const what = a.fate === Fate.Crashed ? (a.onRoad(surface) ? 'crash into a vehicle' : 'crash: kerb') : a.fate === Fate.Stalled ? 'stall' : a.fate === Fate.RanSignal ? 'red' : 'lost';
      if (ONLY >= 0 && what === 'stall') chain(a);
      console.log(`  trip ${k}: ${what} @ ${a.x.toFixed(0)},${a.y.toFixed(0)} v ${a.v.toFixed(1)} vRef ${a.vRef.toFixed(1)} lead ${a.leadGap.toFixed(1)}@${a.leadV.toFixed(1)} corr ${a.corrGap.toFixed(1)} stop ${a.stopDist.toFixed(1)} lat ${a.lateral.toFixed(1)} still ${a.still.toFixed(0)}`);
    }
    last = a.fate;
  });
  t.crashes += d.crashes; t.stalls += d.stalls; t.red += d.red; t.lag += d.lag; t.metres += metres;
  if (d.arrived) { t.arrived++; t.time += d.time; }
}
console.log(`the reference driver on ${N} trips: arrived ${t.arrived}, crashes ${(t.crashes / N).toFixed(2)} a trip, stalls ${(t.stalls / N).toFixed(2)}, red ${(t.red / N).toFixed(2)}, mean arrival time ${(t.time / Math.max(1, t.arrived)).toFixed(0)} s, ${(t.lag / (t.metres / 1000)).toFixed(0)} m a km behind its own reference`);
