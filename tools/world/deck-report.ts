// The decks as the city's worker builds them, headless: their roads and heights, what is drawn (top, structure,
// railing, kerbs, piers, steep triangles), and the cars a sample of routes over them would drive at.
// npx tsx tools/world/deck-report.ts   (MAP_FILE: another map)
import './pageEnv';
import { readFileSync } from 'node:fs';
import { Decks } from '../../src/city/decks';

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
