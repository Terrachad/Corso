// @ts-nocheck — how much the hero weaves: npx tsx tools/audit/wobble.ts [minutes] [seed]
// On straight-ish stretches (no bend ahead, > 6 m/s), counts steering reversals and the heading-rate jitter.
import { readFileSync } from 'node:fs';
import { World, STEP } from '../../src/sim/world';
import { Brain } from '../../src/sim/brain';
const MIN = Number(process.argv[2] ?? 10), SEED = Number(process.argv[3] ?? 1);
const city = JSON.parse(readFileSync('public/data/milano.json', 'utf8'));
const brain = Brain.fromJSON(JSON.parse(readFileSync(process.env.BRAIN ?? 'public/brains/milano.json', 'utf8')).brain)!;
const landmarks = city.landmarks.map(([label, x, y]) => ({ label, x: x / 10, y: y / 10 }));
const w = new World(city.graph, city.asphalt, city.furniture, city.names, brain, landmarks, SEED, city.bounds.map((v) => v / 10));
w.begin(landmarks.find((l) => l.label.includes('Castello')), landmarks.find((l) => l.label.includes('Duomo')));
let ema = 0, sumHP2 = 0, swerves = 0, inSwerve = false, metres = 0, flips = 0, lastSign = 0, sumYaw2 = 0, n = 0, sumLat2 = 0, sumCmd2 = 0, sumDcmd = 0, lastCmd = 0, lastH = 0;
const hist = new Array(11).fill(0);
for (let i = 0; i < (MIN * 60) / STEP; i++) {
  const h0 = w.hero.h;
  w.step(STEP);
  const h = w.hero;
  if (h.fate !== 0 || w.mode !== 'auto' && w.mode !== undefined && false) continue;
  const inp = h.brain.act[0];
  const straight = inp[16] < 0.02 && Math.abs(inp[9]) < 0.08 && h.v > 6;
  let dh0 = h.h - h0; if (dh0 > Math.PI) dh0 -= 2 * Math.PI; if (dh0 < -Math.PI) dh0 += 2 * Math.PI;
  ema += (dh0 / STEP - ema) * (STEP / 0.5);
  if (!straight) { lastSign = 0; continue; }
  sumHP2 += (dh0 / STEP - ema) ** 2;
  const big = Math.abs(dh0 / STEP - ema) > 0.21; if (big && !inSwerve) swerves++; inSwerve = big;
  let dh = h.h - h0; if (dh > Math.PI) dh -= 2 * Math.PI; if (dh < -Math.PI) dh += 2 * Math.PI;
  const yaw = dh / STEP;
  const cmd = h.car.steerCmd;
  metres += h.v * STEP; n++;
  sumYaw2 += yaw * yaw; sumLat2 += h.lateral * h.lateral; sumCmd2 += cmd * cmd; sumDcmd += Math.abs(cmd - lastCmd);
  lastCmd = cmd;
  hist[Math.max(0, Math.min(10, Math.round((cmd + 1) * 5)))]++;
  const s = h.car.wheel > 0.004 ? 1 : h.car.wheel < -0.004 ? -1 : 0;
  if (s && lastSign && s !== lastSign) flips++;
  if (s) lastSign = s;
}
console.log(JSON.stringify({ seed: SEED, straightKm: +(metres / 1000).toFixed(2), wheelReversalsPerKm: +(flips / (metres / 1000)).toFixed(0),
  yawRmsDegPerS: +(Math.sqrt(sumYaw2 / n) * 57.3).toFixed(2), swayDegPerS: +(Math.sqrt(sumHP2 / n) * 57.3).toFixed(2), swervesPerKm: +(swerves / (metres / 1000)).toFixed(1), latRms: +Math.sqrt(sumLat2 / n).toFixed(2), cmdRms: +Math.sqrt(sumCmd2 / n).toFixed(2), cmdDeltaPerStep: +(sumDcmd / n).toFixed(3) }));
console.log('steer cmd histogram -1..1: ' + hist.map((c) => (c / n * 100).toFixed(0)).join(' '));
