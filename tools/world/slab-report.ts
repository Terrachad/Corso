// The city's slabs and what holds them up (src/city/canopies.ts): every roof on posts and every raised building, the
// part of each further than CANTILEVER from any support, as drawn before its columns (walls round it and a house under
// it only) and with them. A slab with such a part of FLOAT m2 or more is floating.
//   node node_modules/tsx/dist/cli.mjs tools/world/slab-report.ts      (MAP_FILE=<city file> for another build;
//   LIST=1 lists the floating ones)
import { readFileSync } from 'node:fs';
import type { CityFile } from '../../src/city/data';
import { slabStructures, holdOf, ringsOf, slabUnder, FLOAT } from '../../src/city/canopies';
import { replacedBuildings } from '../../src/city/landmarkSites';
import { shedStructure } from '../../src/city/buildingsNext';

const MAP = process.env.MAP_FILE ?? 'public/data/milano.json';
const f: CityFile = JSON.parse(readFileSync(MAP, 'utf8'));
const t0 = performance.now();
const { index, map } = slabStructures(f);
// (the buildings a model stands in for are not drawn: src/city/landmarkSites.ts)
const replaced = replacedBuildings(f);
const dropped: number[] = [];
const B = f.buildings;
const rows: { bi: number; kind: string; area: number; before: number; after: number; by: string; cols: number; x: number; z: number; h: number; mh: number }[] = [];
let bi = 0;
for (let i = 0; i < B.rings.length; bi++) {
  const start = B.rings[i], ol = B.rings[i + 1], hc = B.rings[i + 2];
  const holeLens = B.rings.slice(i + 3, i + 3 + hc);
  i += 3 + hc;
  // (a train shed is drawn as vaults on its own iron columns, each vault spanning between two rows of them:
  // src/city/buildingsNext.ts)
  const st = shedStructure(f, bi) ?? map.get(bi);
  if (!st || replaced.has(bi)) continue;
  const canopy = (B.kind[bi] & 7) === 5, h = B.height[bi] / 10, mh = B.minHeight[bi] / 10;
  const rings = ringsOf(f, bi, start, ol, holeLens), under = slabUnder(f, bi);
  const shed = shedStructure(f, bi);
  // (a vault spans between its springings: held where every springing has its columns, two or more; a slab nothing can
  // stand under is not drawn)
  const shedHeld = !!shed && shed.cols.length / 3 >= 2 * (shed.beams.length / 4);
  const before = holdOf(index, bi, rings, under, null), after = st.drop ? { free: 0 } : shed ? { free: shedHeld ? 0 : before.free } : holdOf(index, bi, rings, under, st);
  if (st.drop) dropped.push(bi);
  const x = rings[0].x.reduce((a, b) => a + b, 0) / rings[0].x.length, z = rings[0].z.reduce((a, b) => a + b, 0) / rings[0].z.length;
  rows.push({ bi, kind: canopy ? 'roof on posts' : 'raised', area: before.area, before: before.free, after: after.free, by: st.by, cols: st.cols.length / 3, x, z, h, mh });
}
const count = (k: string, key: 'before' | 'after') => rows.filter((r) => r.kind === k && r[key] >= FLOAT).length;
console.log(`slabs: ${rows.length} (${rows.filter((r) => r.kind === 'roof on posts').length} roofs on posts, ${rows.filter((r) => r.kind === 'raised').length} raised buildings), in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
for (const k of ['roof on posts', 'raised']) console.log(`  ${k}: floating ${count(k, 'before')} before their columns, ${count(k, 'after')} with them`);
console.log(`  columns: ${rows.reduce((s, r) => s + r.cols, 0)}; held by: ${JSON.stringify(rows.reduce((o: Record<string, number>, r) => ((o[r.by] = (o[r.by] ?? 0) + 1), o), {}))}; not drawn (nothing can stand under them): ${dropped.length ? dropped.join(', ') : 'none'}`);
if (process.env.LIST) {
  for (const r of rows.filter((q) => q.before >= FLOAT || q.after >= FLOAT).sort((p, q) => q.after - p.after || q.before - p.before))
    console.log(`  ${String(r.bi).padStart(5)} ${r.kind.padEnd(13)} ${r.mh}-${r.h} m ${r.area.toFixed(0).padStart(6)} m2 at ${r.x.toFixed(0)},${r.z.toFixed(0)}: free ${r.before.toFixed(0)} -> ${r.after.toFixed(0)} m2, ${r.cols} columns, ${r.by}`);
}
