// The workers' tiles (src/city/tiles.ts) against the page's own split, the loops it used to run, copied here: layer by
// layer, the tiles' order, each tile's run of indices and its bounds.   npx tsx tools/perf/tiles-check.ts
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const map = readFileSync('public/data/milano.json', 'utf8');
const build: any = {};
(globalThis as any).self = { postMessage: (m: any) => { if (m.type === 'done') Object.assign(build, m.build); } };
(globalThis as any).fetch = async () => ({ ok: true, json: async () => JSON.parse(map) });
await import(pathToFileURL(resolve('src/city/build.worker.ts')).href);
await (globalThis as any).self.onmessage({ data: { url: 'map', next: true, chunk: 400, tile: 400 } });
const TILE = 400;
const centroid = (P: Float32Array, I: Uint32Array) => {
  const tiles = new Map<string, number[]>();
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const k = `${Math.floor((P[a] + P[b] + P[c]) / 3 / TILE)},${Math.floor((P[a + 2] + P[b + 2] + P[c + 2]) / 3 / TILE)}`;
    let l = tiles.get(k); if (!l) tiles.set(k, (l = [])); l.push(I[t], I[t + 1], I[t + 2]);
  }
  return [...tiles].map(([k, list]) => { let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity; for (const i of list) { x0 = Math.min(x0, P[i * 3]); y0 = Math.min(y0, P[i * 3 + 1]); z0 = Math.min(z0, P[i * 3 + 2]); x1 = Math.max(x1, P[i * 3]); y1 = Math.max(y1, P[i * 3 + 1]); z1 = Math.max(z1, P[i * 3 + 2]); } return { k, list, box: [x0, y0, z0, x1, y1, z1] }; });
};
const overlap = (GP: Float32Array, GI: Uint32Array) => {
  let lead = 0;
  for (; lead < GI.length; lead += 3) { const a = GI[lead] * 3, b = GI[lead + 1] * 3, c = GI[lead + 2] * 3; if (Math.max(GP[a], GP[b], GP[c]) - Math.min(GP[a], GP[b], GP[c]) < 2000 && Math.max(GP[a + 2], GP[b + 2], GP[c + 2]) - Math.min(GP[a + 2], GP[b + 2], GP[c + 2]) < 2000) break; }
  const tiles = new Map<string, number[]>();
  for (let t = lead; t < GI.length; t += 3) {
    const a = GI[t] * 3, b = GI[t + 1] * 3, c = GI[t + 2] * 3;
    const x0 = Math.floor(Math.min(GP[a], GP[b], GP[c]) / TILE), x1 = Math.floor(Math.max(GP[a], GP[b], GP[c]) / TILE);
    const z0 = Math.floor(Math.min(GP[a + 2], GP[b + 2], GP[c + 2]) / TILE), z1 = Math.floor(Math.max(GP[a + 2], GP[b + 2], GP[c + 2]) / TILE);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const k = `${i},${j}`; let list = tiles.get(k); if (!list) tiles.set(k, (list = [])); list.push(GI[t], GI[t + 1], GI[t + 2]); }
  }
  return { lead, tiles: [...tiles].map(([k, list]) => ({ k, list, box: null as number[] | null })) };
};
const same = (name: string, old: { k: string; list: number[]; box: number[] | null }[], T: any, from = 0) => {
  let bad = 0;
  const n = T.keys.length / 2;
  if (n !== old.length) { console.log(name, 'tile counts', n, old.length); return; }
  if (T.from !== from) { console.log(name, 'from', T.from, from); bad++; }
  for (let t = 0; t < n; t++) {
    if (`${T.keys[t * 2]},${T.keys[t * 2 + 1]}` !== old[t].k) { bad++; if (bad < 4) console.log(name, 'key', t, old[t].k); continue; }
    const run = T.index.subarray(T.start[t], T.start[t + 1]);
    if (run.length !== old[t].list.length || run.some((v: number, q: number) => v !== old[t].list[q])) { bad++; if (bad < 4) console.log(name, 'run', t); }
    if (old[t].box && T.box) for (let q = 0; q < 6; q++) if (!Object.is(T.box[t * 6 + q], old[t].box![q])) { bad++; if (bad < 4) console.log(name, 'box', t, q); break; }
  }
  console.log(`${name}: ${n} tiles, ${bad} differ`);
};
const B = build, T = B.tiles;
const g = overlap(B.ground.position, B.ground.index);
same('ground', g.tiles, T.ground, g.lead);
same('skirt', centroid(B.skirt.position, B.skirt.index), T.skirt);
for (const k of ['strip', 'paint']) same(k, centroid(B.roadMarks[k].position, B.roadMarks[k].index), T[k]);
for (const k of ['pave', 'kerb', 'bed', 'gutter']) same(k, centroid(B.pavement[k].position, B.pavement[k].index), T[k]);
