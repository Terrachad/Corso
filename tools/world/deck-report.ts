// The decks as the city's worker builds them, headless: their roads and heights, what is drawn (top, structure,
// railing, kerbs, piers, steep triangles), and the cars a sample of routes over them would drive at.
// npx tsx tools/world/deck-report.ts   (MAP_FILE: another map)
import './pageEnv';
import { readFileSync } from 'node:fs';
import { Decks, deckTop, deckStructure } from '../../src/city/decks';
import { Surface } from '../../src/sim/surface';
import { tramLines as tramLinesOf } from '../../src/sim/appSetup';

const MAP = process.env.MAP_FILE ?? 'public/data/milano.json';
const readCity = () => JSON.parse(readFileSync(MAP, 'utf8'));
const city = readCity();
const g = globalThis as any;
g.self = { postMessage() {} };
g.fetch = async () => ({ ok: true, json: async () => readCity() });
const runWorker = async (only: string) => new Promise<any>((done, fail) => {
  g.self.postMessage = (m: any) => {
    if (m.type === 'error') fail(new Error(m.message));
    else if (m.type === 'done') done(m);
  };
  g.self.onmessage({ data: { url: 'milano.json', next: true, only, world: [] } });
});
await import('../../src/city/build.worker' as string);
const t0 = performance.now();
const m = await runWorker('ground');
const b = m.build;
console.log(`ground share ${((performance.now() - t0) / 1000).toFixed(1)} s`);
const st = m.stats ?? b.stats ?? {};
console.log('deck stats', JSON.stringify(Object.fromEntries(Object.entries(st).filter(([k]) => k.startsWith('deck')))));
console.log('deck top', b.deckTop ? `${b.deckTop.index.length / 3} triangles, ${b.deckTop.position.length / 3} vertices` : 'none');
console.log('deck structure', b.decks ? `${b.decks.index.length / 3} triangles` : 'none');
const d = new Decks(city.graph);
let lo = Infinity, hi = -Infinity;
if (b.deckTop) for (let k = 1; k < b.deckTop.position.length; k += 3) { lo = Math.min(lo, b.deckTop.position[k]); hi = Math.max(hi, b.deckTop.position[k]); }
console.log(`deck top heights ${lo.toFixed(2)} .. ${hi.toFixed(2)} m; Bussa over Via Ferrari: ${d.heightAt(-353.5, -1596.5).toFixed(2)} m`);

// Each deck road's heights along it and its steepest piece between two nodes (none may be steeper than the ramp grade,
// 12 %), then every edge the structure draws checked against the streets: a piece of fascia, bank wall, slope or
// abutment standing 0.1 m or more whose middle lies in another street's carriageway (0.25 m inside its edge) or within
// 3 m of a zebra's node. There must be none at any deck's foot.
const N = city.graph.nodes, R = city.graph.roads, lift = new Map<number, number>();
for (let i = 0; i + 1 < (city.graph.lift ?? []).length; i += 2) lift.set(city.graph.lift[i], city.graph.lift[i + 1] / 10);
const streets: { ax: number; az: number; bx: number; bz: number; hw: number; name: string }[] = [];
for (let i = 0, ri = 0; i < R.length; ri++) {
  const w = R[i + 1] / 10, f = R[i + 2], k = R[i + 4], ids = Array.from(R.slice(i + 5, i + 5 + k)) as number[];
  if (f & 2048) {
    let len = 0, steep = 0;
    for (let j = 0; j + 1 < k; j++) { const l = Math.hypot(N[ids[j + 1] * 2] - N[ids[j] * 2], N[ids[j + 1] * 2 + 1] - N[ids[j] * 2 + 1]) / 10; len += l; if (l > 0.5) steep = Math.max(steep, Math.abs((lift.get(ids[j + 1]) ?? 0) - (lift.get(ids[j]) ?? 0)) / l); }
    console.log(`deck road ${ri} ${city.names[R[i + 3]] ?? '-'}: ${len.toFixed(0)} m, heights ${ids.map((id) => (lift.get(id) ?? 0).toFixed(1)).join(' ')}, steepest ${(steep * 100).toFixed(1)} %`);
  } else if (!(f & 32)) for (let j = 0; j + 1 < k; j++) streets.push({ ax: N[ids[j] * 2] / 10, az: N[ids[j] * 2 + 1] / 10, bx: N[ids[j + 1] * 2] / 10, bz: N[ids[j + 1] * 2 + 1] / 10, hw: Math.max(w, 4.4) / 2, name: city.names[R[i + 3]] ?? '-' });
  i += 5 + k;
}
const A = city.asphalt;
if (A.deck?.rings.length) {
  const top = deckTop(A.deck, d, A.deckSide, 4, A.deckWalk, A.deckCycle), report: number[] = [];
  // (open ground as the city's worker has it: no street's asphalt within 2 m, no tram track within 4 m)
  const street = new Surface({ coords: A.coords, rings: A.rings }), tracks = tramLinesOf(city.trams);
  const clear = (x: number, z: number) => {
    for (let dx = -2; dx <= 2; dx += 2) for (let dz = -2; dz <= 2; dz += 2) if (street.isRoad(x + dx, z + dz)) return false;
    for (const l of tracks) for (let k = 0; k + 3 < l.length; k += 2) {
      const ax = l[k], az = l[k + 1], vx = l[k + 2] - ax, vz = l[k + 3] - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
      if (Math.hypot(ax + vx * t - x, az + vz * t - z) < 4) return false;
    }
    return true;
  };
  deckStructure(A.deck, d, top, clear, A.deckSide, A.deckBays, A.deckZebras, report);
  const zebras: number[] = [];
  for (let i = 0; i + 1 < city.furniture.crossings.length; i += 2) { const n = city.furniture.crossings[i]; zebras.push(N[n * 2] / 10, N[n * 2 + 1] / 10); }
  const inLane = (x: number, z: number) => {
    for (const s of streets) {
      if (Math.min(s.ax, s.bx) - s.hw > x || Math.max(s.ax, s.bx) + s.hw < x || Math.min(s.az, s.bz) - s.hw > z || Math.max(s.az, s.bz) + s.hw < z) continue;
      const vx = s.bx - s.ax, vz = s.bz - s.az, t = Math.max(0, Math.min(1, ((x - s.ax) * vx + (z - s.az) * vz) / (vx * vx + vz * vz || 1)));
      if (Math.hypot(s.ax + vx * t - x, s.az + vz * t - z) < s.hw - 0.25) return s.name;
    }
    return null;
  };
  const KIND = ['', 'fascia', 'bank wall', 'slope', 'abutment'], counts: Record<string, number> = {}, hits: string[] = [];
  for (let i = 0; i + 6 < report.length + 1; i += 7) {
    const [x0, z0, x1, z1, y0, y1, kind] = report.slice(i, i + 7);
    counts[KIND[kind]] = (counts[KIND[kind]] ?? 0) + 1;
    // (a piece high enough for a car to pass under it, 4.5 m and more, is over the street, not in it)
    if (Math.max(y0, y1) < 0.1 || Math.min(y0, y1) >= 4.5) continue;
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, lane = inLane(mx, mz);
    let zebra = false;
    for (let k = 0; k + 1 < zebras.length; k += 2) if (Math.hypot(zebras[k] - mx, zebras[k + 1] - mz) < 3) zebra = true;
    if (lane || zebra) hits.push(`${KIND[kind]} at ${mx.toFixed(1)},${mz.toFixed(1)} ${Math.max(y0, y1).toFixed(2)} m up${lane ? ` in ${lane}` : ''}${zebra ? ' on a zebra' : ''}`);
  }
  console.log(`edges drawn: ${JSON.stringify(counts)}; in a lane or on a zebra: ${hits.length} (of them 0.3 m up or more: ${hits.filter((h) => Number(h.split(' m up')[0].split(' ').pop()) >= 0.3).length})`);
  for (const h of hits) console.log(`  ${h}`);
}
