// The training sessions' settings (research/driving/PLAN.md), one place for the launcher (tools/program.mjs) and the
// checks that must judge networks exactly as training does (tools/audit/score-check.mjs).
const base = {
  REF: 'data-raw/champions/g288-46of48.json',
  THREADS: '11', POP: '128', ELITES: '8', POOL: '96', MASK_INPUTS: '17-26',
  TRAFFIC: '30', TRAMS_TRAIN: '6', ALL_TRAFFIC: '1', WARMUP: '30', TIGHT: '0.5', RAND_WORLD: '1', TRIP_ORIGIN: 'length',
  G_CRASH: '1000', G_STALL: '300', LAG: '1', SMOOTH: '2', PEDAL: '0.5', KS: '6', KT: '12',
};
export const SESSIONS = {
  // stage A, 2026-12-08: from g288, cost per km with weaving/stop-go limits, crash 1000
  session1: {
    ...base, DIR: 'research/driving/session1', START: 'data-raw/champions/g288-46of48.json', SEED: '9101',
    G_RED: '300', TAU_S: '82', TAU_T: '35', TAU_S_MIN: '50', TAU_T_MIN: '20',
  },
  // stage A again, after the 12 h review (research/driving/session1/review.md): session 1's networks (weights only),
  // red lights priced as a crash, close calls cost 8 a second, stop-go counted only above 2 m/s (so braking to a
  // stop at a line is free), probation over 24 paired trips with a 1 SE margin. The limits: weaving goes on from
  // session 1's 51; stop-go in the new count (research/driving/session2/score-check.md)
  session2: {
    ...base, DIR: 'research/driving/session2', INIT_FROM: 'research/driving/session1/ckpt.json', SEED: '9201', VAL_BASE: '1900000',
    G_RED: '1000', RISK: '8', PEDAL_V: '2', PROB_TRIPS: '24',
    // stop-go in the new count is 90-92% of the old (score-check.md): session 1's 29 and 20 become 26 and 18
    TAU_S: '51', TAU_T: '26', TAU_S_MIN: '50', TAU_T_MIN: '18', STOPGO_G288: '31',
  },
};
export const CURRENT = 'session2';

// Stage B (PLAN.md 5.1, 12 h): three arms side by side, 4 workers and 64 networks each, from stage A's population
// (weights only, widened without loss) with stage A's best as a second yardstick. Same validation trips in every arm
// (VAL_BASE), so the arms compare. The limits (TAU_*) are carried over from stage A's checkpoint by the launcher.
//   b0: control (stage A continued, old inputs); b1: output-smoothing genes; b2: the honest sensors (3.1), every
//   other trip across tram tracks, inputs 14-15 from an ACC radar on the predicted path (RADAR=path) instead of
//   fading them out: fading to 0.9 alone raised cand3's crashes 40% and close calls 4x, while the ACC radar drives
//   the same (research/driving/plan/stage-b-prep.md).
// Session 3 prices hanging back at 1.5 instead of 1 in every arm (research/driving/session2/review.md, the proposal
// for session 3). The second yardstick is read from the tracked copy of session 2's cand3.
const stageB = {
  ...SESSIONS.session2, POP: '64', THREADS: '4', VAL_BASE: '2900000', LAG: '1.5',
  INIT_FROM: 'research/driving/session2/ckpt.json', REF2: 'research/driving/session2/cand-3.json',
};
export const ARMS = {
  b0: { ...stageB, DIR: 'research/driving/stageB/b0', SEED: '9301' },
  b1: { ...stageB, DIR: 'research/driving/stageB/b1', SEED: '9302', SMOOTH_GENES: '1' },
  // (b2 has 47 inputs since the road rules: 45 the speed limit that matters now, 46 give way ahead, both from the sat-nav)
  b2: { ...stageB, DIR: 'research/driving/stageB/b2', SEED: '9303', INPUTS: '47', HONEST: '1', RADAR: 'path', TRIP_MIX: 'tramturn' },
};
