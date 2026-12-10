// The beat's refresh estimate in node: a display at each common rate, callbacks with +-0.4 ms of jitter, a page busy
// for its first 20 s (one to three blanks a callback, as behind the loader), then paced, for 15 minutes each.
//   npx tsx tools/perf/pacer-sim.ts
import { FramePacer } from '../../src/render/perf/governor';
// Simulated frame callbacks: a display at `hz`, jitter of +-0.4 ms, a page that is busy (frames of 1 to 3 blanks)
// for the first 20 s (as behind the loader), then paced; one hour of callbacks.
function run(hz: number, seed: number) {
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const vb = 1000 / hz, p = new FramePacer(16);
  let t = 0, drawn = 0, skipped = 0;
  const gaps: number[] = [];
  let lastDraw = 0, worstBeat = 0, minBeat = 1e9;
  for (let i = 0; t < 900_000; i++) {
    const busy = t < 20_000;
    // next callback: busy pages skip blanks; otherwise the next blank, or later when a drawn frame overran
    const k = busy ? 1 + Math.floor(rnd() * 3) : 1;
    t += vb * k + (rnd() - 0.5) * 0.8;
    const skip = p.skip(t);
    if (!skip) { drawn++; if (lastDraw && t > 30_000) { const g = t - lastDraw; worstBeat = Math.max(worstBeat, g); minBeat = Math.min(minBeat, g); gaps.push(g); } lastDraw = t; } else skipped++;
  }
  gaps.sort((a, b) => a - b);
  return { hz, vblank: +p.vblank.toFixed(3), interval: +p.interval.toFixed(2), blanks: p.blanks, beatMedian: +gaps[gaps.length >> 1].toFixed(2), beatMin: +minBeat.toFixed(2), beatMax: +worstBeat.toFixed(2) };
}
for (const hz of [60, 75, 120, 144, 165, 240]) for (const seed of [1, 7]) console.log(JSON.stringify(run(hz, seed)));
