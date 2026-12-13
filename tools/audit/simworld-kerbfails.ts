// The kerb crashes of the driven trips (simworld-drive.ts outputs) against the lane line where they happened: the
// least room the line leaves the car's body to the kerb within 15 m before the crash (the body 0.3 m larger each
// side still on the road means 0.3 m to spare), so a crash on a line that leaves almost none is told from one where
// the driver ran wide on a roomy street.
//   <session env> node node_modules/tsx/dist/cli.mjs tools/audit/simworld-kerbfails.ts main-cand3 main-ref
import { readdirSync, readFileSync } from 'node:fs';
import { surface } from '../train-world';
import { loadTrips, OUT_DIR, placeName } from './simworld-lib';

const { routes } = loadTrips();
const p = { x: 0, y: 0 }, q = { x: 0, y: 0 }, pr = { s: 0, lat: 0, i: 0 };
const BODY: [number, number][] = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0]];
/** the most the body can grow each side (to 0.6 m, in 0.1 m steps) and still stand on the road, on the line at s */
const spare = (r: (typeof routes)[number], s: number) => {
  r.at(s, p); r.at(Math.min(r.length, s + 0.5), q);
  const l = Math.hypot(q.x - p.x, q.y - p.y) || 1, hx = (q.x - p.x) / l, hy = (q.y - p.y) / l, on = r.on[r.sampleAt(s)];
  let best = -0.1;
  for (let by = 0; by <= 0.6 + 1e-9; by += 0.1) {
    const HL = 4.3 / 2 - 0.15 + by, HW = 1.85 / 2 - 0.1 + by;
    if (BODY.some(([a, w]) => !surface.isRoadOn(p.x + hx * HL * a - hy * HW * w, p.y + hy * HL * a + hx * HW * w, on))) break;
    best = by;
  }
  return best;
};
for (const tag of process.argv.slice(2)) {
  const fails = readdirSync(OUT_DIR).filter((f) => f.startsWith(`drive-${tag}-gen-`)).flatMap((f) => JSON.parse(readFileSync(`${OUT_DIR}/${f}`, 'utf8')).fails).filter((f: any) => f.kind === 'kerb');
  const bins: Record<string, number> = { 'under 0.1 m': 0, '0.1-0.3 m': 0, '0.3 m or more': 0 };
  const tight: string[] = [];
  for (const f of fails) {
    const r = routes[f.trip];
    r.project(f.x, f.y, r.nearestSample(f.x, f.y), pr);
    let least = 1;
    for (let s = Math.max(0, pr.s - 15); s <= Math.min(r.length, pr.s + 3); s += 0.5) least = Math.min(least, spare(r, s));
    const k = least < 0.1 ? 'under 0.1 m' : least < 0.3 ? '0.1-0.3 m' : '0.3 m or more';
    bins[k]++;
    if (least < 0.3) tight.push(`${f.x},${f.y} ${placeName(f.x, f.y)} (${least.toFixed(1)} m)`);
  }
  console.log(`${tag}: ${fails.length} kerb crashes; least room the line leaves within 15 m before: ${JSON.stringify(bins)}`);
  for (const t of tight) console.log(`  ${t}`);
}
