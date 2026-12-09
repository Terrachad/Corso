// The weights of the good-driver score, one place for training (tools/train-world.ts: each trip), validation and the
// app drive test (tools/app-drive.ts: the gate), so they judge a network alike. In metres of driving: a crash costs as
// much as 500 m driven. Env overrides: G_CRASH, G_RED, G_STALL, LAG, SMOOTH, PEDAL.
const env = (globalThis as any).process?.env ?? {};
export const WEIGHTS = {
  /** a crash: into traffic, a tram, a parked car or the kerb, or off its route (lost) */
  crash: Number(env.G_CRASH ?? 500),
  /** a red light (or stop sign) run */
  red: Number(env.G_RED ?? 300),
  /** stuck: standing 6 s with nothing in the way, or 90 s in any wait */
  stall: Number(env.G_STALL ?? 300),
  /** a metre fallen behind the good driver in the car's place (Agent.vRef): hanging back, timid, slow */
  lag: Number(env.LAG ?? 1),
  /** a unit of steering work (|change| x speed share): weaving */
  smooth: Number(env.SMOOTH ?? 2),
  /** a unit of throttle/brake change while moving: stop-go */
  pedal: Number(env.PEDAL ?? 0.5),
  /** (the road rules) a metre driven over the speed limit, beyond 3 km/h of tolerance (Agent.overSpeed) */
  speeding: Number(env.SPEEDING ?? 3),
  /** (the road rules) a right-of-way break: a car with priority had to brake hard or stop for it (Agent.rowBreaks) */
  row: Number(env.G_ROW ?? 400),
};
