// ?rec=1 on the dev server only (never in a build: src/main.ts loads this behind import.meta.env.DEV): the car you
// drive, frame by frame, written to review/drive-logs/ through the dev server (tools/perf/vite.config.ts), so the next
// round of tuning reads how it was really driven. Numbers only: the time, the setup, the keys held and what reached the
// car, the speed, the wheel, the side g, the slip angles, the yaw rate, where it is and which way it points.
import type { Car, CarInput } from '../sim/carPhysics';

export const DRIVE_LOG_COLUMNS = ['ms', 'setup', 'w', 'a', 's', 'd', 'space', 'inSteer', 'inGas', 'inBrake', 'inHandbrake', 'inKeys',
  'kmh', 'wheelDeg', 'latG', 'slipDeg', 'rearSlipDeg', 'frontSlipDeg', 'yawRate', 'x', 'y', 'heading'] as const;

export class DriveLog {
  private rows: string[] = [];
  private t0 = performance.now();
  private lastFlush = performance.now();
  /** frames written and whether the last write reached the server (shown beside the setup's label) */
  frames = 0;
  ok = true;
  /** the writes, one after another: two in flight at once can land in the file out of order */
  private sending: Promise<unknown> = Promise.resolve();
  readonly name: string;

  constructor() {
    const d = new Date(), p = (n: number) => String(n).padStart(2, '0');
    this.name = `drive-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    this.rows.push(JSON.stringify({ columns: DRIVE_LOG_COLUMNS, started: d.toISOString() }));
    addEventListener('pagehide', () => this.flush(true));
  }

  /** Each frame in Drive. */
  push(car: Car, setup: string, keys: Set<string>, inp: CarInput) {
    const u = car.forward, b = car.beta, L = car.spec.wheelbase, bRear = L * (1 - car.spec.rearShare);
    const rear = Math.atan2(u * Math.tan(b) - bRear * car.yawRate, Math.max(0.5, Math.abs(u)));
    const front = Math.max(Math.abs(Math.atan(car.wheels[0].tanA)), Math.abs(Math.atan(car.wheels[1].tanA)));
    const k = (a: string, b2: string) => (keys.has(a) || keys.has(b2) ? 1 : 0);
    const r = (v: number, n = 100) => Math.round(v * n) / n;
    this.rows.push(JSON.stringify([Math.round(performance.now() - this.t0), setup, k('w', 'arrowup'), k('a', 'arrowleft'), k('s', 'arrowdown'), k('d', 'arrowright'), keys.has(' ') ? 1 : 0,
      r(inp.steer), r(inp.gas), r(inp.brake), inp.handbrake ? 1 : 0, inp.keys ? 1 : 0,
      r(u * 3.6, 10), r(car.steer * 57.2958, 10), r(car.ay / 9.81), r(b * 57.2958, 10), r(rear * 57.2958, 10), r(front * 57.2958, 10), r(car.yawRate, 1000), r(car.px), r(car.py), r(car.heading, 1000)]));
    this.frames++;
    if (performance.now() - this.lastFlush > 2000) this.flush(false);
  }

  private flush(leaving: boolean) {
    if (!this.rows.length) return;
    const body = this.rows.join('\n') + '\n';
    this.rows = []; this.lastFlush = performance.now();
    const url = `/__drivelog/${this.name}.jsonl`;
    if (leaving) navigator.sendBeacon(url, body);
    else this.sending = this.sending.then(() => fetch(url, { method: 'POST', body }).then((r) => { this.ok = r.ok; }, () => { this.ok = false; }));
  }
}
