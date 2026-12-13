// Where the graded drive puts a failed car back, over the trip sample (review/simworld/trips.json): a failure every
// 6 m along each trip, the place the restart picks against the parked cars, the junction boxes, the tram tracks and the
// kerbs (traffic and trams move, so they are left out here: the drive waits for them), by the rule before 2026-12-13
// (the first of six places, back then on, with no body within 8 m, parked cars included) and by the rule now
// (tools/train-world.ts restartPlace with restartCheck). A failure with no place is a trip that stands out its budget
// (before) or ends (now).
//   <session env> node node_modules/tsx/dist/cli.mjs tools/audit/simworld-restarts.ts      (writes review/simworld/restarts.json)
import { city, surface, restartCheck, restartPlace } from '../train-world';
import { Obstacles } from '../../src/sim/obstacles';
import { parkingSpots, carParkSpots, ParkedBodies } from '../../src/sim/parking';
import { Decks } from '../../src/city/decks';
import { tramLines } from '../../src/sim/appSetup';
import { st, signals, loadTrips, cluster, save, pct, fmt, type Item } from './simworld-lib';

const sig = signals();
const check = restartCheck(sig);
const carDecks = new Decks(city.graph);
const cross: number[] = [];
for (let i = 0; i < city.furniture.crossings.length; i += 2) { const n = city.furniture.crossings[i]; cross.push(st.x[n], st.y[n]); }
const parked = new ParkedBodies([...parkingSpots(st, surface, tramLines(city.trams), cross), ...carParkSpots(city.asphalt.deckBays ?? [], (x, z) => carDecks.heightAt(x, z, Decks.REACH))]);
const obstacles = new Obstacles();
parked.addNear(obstacles, 0, 0, 1e5);
const { recs, routes } = loadTrips();
const p = { x: 0, y: 0 };

type Tally = { failures: number; none: number; kerb: number; box: number; track: number; parked: number; clean: number; dist: number; tripsWithNone: number };
const zero = (): Tally => ({ failures: 0, none: 0, kerb: 0, box: 0, track: 0, parked: 0, clean: 0, dist: 0, tripsWithNone: 0 });
const before = { first: zero(), again: zero() }, after = { first: zero(), again: zero() };
const noneItems: Item[] = [], afterNone: Item[] = [];
const oldFree = (r: (typeof routes)[number], at: number) => {
  r.at(at, p, 0);
  let ok = true;
  obstacles.near(p.x, p.y, 10, (b) => { if (Math.hypot(b.x - p.x, b.y - p.y) < 8) ok = false; });
  return ok;
};
const tally = (t: Tally, r: (typeof routes)[number], fp: number, at: number) => {
  t.failures++;
  if (at < 0) { t.none++; return; }
  t.dist += Math.abs(at - fp);
  const why = check(r, at, obstacles, -1);
  if (why === 'kerb') t.kerb++; else if (why === 'box') t.box++; else if (why === 'track') t.track++; else if (why === 'parked') t.parked++; else t.clean++;
};
routes.forEach((r, i) => {
  if (recs[i].kind !== 'tight' && recs[i].kind !== 'plain') return;
  const had = { b1: false, b2: false, a1: false, a2: false };
  for (let fp = 8; fp < r.length - 20; fp += 6) {
    for (const again of [false, true]) {
      // (a first failure here: put back from 4 m behind it; one more at the same spot: from 18 m past it, on only)
      const s = again ? fp + 18 : Math.max(0, fp - 4);
      if (s > r.length - 12) continue;
      const tries = again ? [0, 8, 16, 24] : [0, -8, -16, -24, 12, 24];
      const old = tries.map((d) => s + d).find((x) => x > 2 && x < r.length - 12 && oldFree(r, x)) ?? -1;
      const now = restartPlace(r, s, again, 0, (x) => check(r, x, obstacles, -1));
      tally(again ? before.again : before.first, r, fp, old);
      tally(again ? after.again : after.first, r, fp, now);
      if (old < 0) { if (again) had.b2 = true; else had.b1 = true; if (!again && fp % 24 === 8) { r.at(fp, p); noneItems.push({ x: p.x, y: p.y }); } }
      if (now < 0) { if (again) had.a2 = true; else had.a1 = true; r.at(fp, p); afterNone.push({ x: p.x, y: p.y, note: again ? 'again' : 'first' }); }
    }
  }
  if (had.b1) before.first.tripsWithNone++; if (had.b2) before.again.tripsWithNone++;
  if (had.a1) after.first.tripsWithNone++; if (had.a2) after.again.tripsWithNone++;
});
const show = (t: Tally) => ({ failures: t.failures, noPlace: `${t.none} (${pct(t.none, t.failures)})`, tripsWithAFailureWithNoPlace: t.tripsWithNone, placedOffTheRoad: t.kerb, placedInABox: t.box, placedOnATrack: t.track, placedOnAParkedCar: t.parked, placedClean: `${t.clean} (${pct(t.clean, t.failures - t.none)})`, meanMetresFromTheFailure: fmt(t.dist / Math.max(1, t.failures - t.none)) });
const out = { when: new Date().toISOString(), trips: 3000, before: { first: show(before.first), again: show(before.again) }, after: { first: show(after.first), again: show(after.again) }, noPlaceBefore: cluster(noneItems, 40).slice(0, 10), noPlaceAfter: cluster(afterNone, 20).slice(0, 10) };
save('restarts.json', out);
console.log(JSON.stringify({ ...out, noPlaceBefore: out.noPlaceBefore.map((c) => `${c.at.join(',')} ${c.street} (${c.n})`), noPlaceAfter: out.noPlaceAfter.map((c) => `${c.at.join(',')} ${c.street} (${c.n}: ${c.notes[0]})`) }, null, 1));
