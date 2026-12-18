// Headless check of the redesign's pavement build: runs the city worker under node on the map file and reads
// what it hands over. The drivable ground must be what it was (hashes, DIRECTION.md 9.4j); the pavement and kerb
// meshes must be sound (finite, indexed in range, no triangle without area, every top facing up).
//   node node_modules/tsx/dist/cli.mjs tools/world/check-pavement.ts
import { readFileSync } from 'node:fs';

const fnv = (b: ArrayBufferView) => {
  const u = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  let h = 0x811c9dc5;
  for (let i = 0; i < u.length; i++) { h ^= u[i]; h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
};
// (since 2026-12-16 a band narrows to the next way's where one runs on into it, tools/build-map.mjs: before, 03d36178
// 3f08770e 96c91035 3f4f65e3 8c91b3a6; passages keep their streets through the pavement rules: before, 318221f7
// 262eaa38 b87f2a1a 3956dc7b ec82a2d4; main's streets through houses are merged in: before, b2625f7f c13840dc c8491d67
// 78ba9ce3 7763e1bc; facades keep 1.5 m of pavement and islands are convex: before, 0d087ad9 8d50a3c5 6f6d5d12 d17a76bd
// af6c6ee7; kerbs are lines along the lanes: before, a860a27d 90ea636a d5ce68c9 72b73787 3429fd17; the turns' room
// comes from the network's furthest misses: before, 0aff782c bc79cced 56d32db4 d664d1e7 2e78fe2d; the kerb is rounded
// where the pavement meets the asphalt: before, e98dde0c 9b003fab 70da892f 84158069 88bca922; the pavement keeps to the
// lanes the simulation draws: before, 9368f849 b6c3aa98 8a6ca4d4 d1eb619b 16293607; ways drawn off their street's
// middle are moved to it: before, d398b9b8 93511c92 54c7429d a971a463 949e95a8; the pavement runs round the corners:
// before, 860b32d7 f486dd1f 98d44651 db1f2f59 2a766780; the lane cap leaves carriageways with trees on them: before,
// b52e90a8 c12d7534 a7d103a3 008819e3 7dd073b2; OSM's missing pavements are given back outside the old city: before,
// e9a36778 9df8a50d 62f86747 5aa9ed01 0a3dc95a; a street's carriageway is what its lanes need: before, e182937e
// 47a828da 4b03a06e f28d3745 0bcca28b; every street keeps its pavement: before, 95ae07f6 4371efd2 8fb7e826 2ce3cce9
// ac6d668e; and the old city's lanes run to their walls: before, a83d44f4 9e048fd0 4480368f 8be151a5 f432fddf; since
// 2026-12-10 the houses cut the roadway: before, d74760a1 eaa162e0 a3712e06 2bc6fcb5 9b68628c)
const WANT = { position: 'edc6e2df', index: '8b217223', surf: '7ac32a9c', color: '5f0cb38d', outline: 'c708c2b6' };

const g = globalThis as any;
const t0 = performance.now();
// (the map's own layers come first, in a message of their own: the asphalt outline is among them)
let map: any = null;
g.self = {
  postMessage(m: any) {
    if (m.type === 'error') { console.error('worker error', m); process.exit(1); }
    if (m.type === 'map') { map = m.map; return; }
    if (m.type !== 'done' && !m.build && !m.ground) return;
    const b = m.build ?? m;
    const got = { position: fnv(b.ground.position), index: fnv(b.ground.index), surf: fnv(b.ground.surf), color: fnv(b.ground.color), outline: fnv(Int32Array.from((b.asphalt ?? map.asphalt).coords)) };
    let bad = 0;
    for (const k of Object.keys(WANT) as (keyof typeof WANT)[]) { const ok = got[k] === WANT[k]; if (!ok) bad++; console.log(`${ok ? 'same   ' : 'CHANGED'} ground ${k} ${got[k]}`); }
    const pv = b.pavement;
    for (const name of ['pave', 'kerb', 'bed'] as const) {
      const M = pv[name], P = M.position as Float32Array, I = M.index as Uint32Array, K = M.kind as Uint8Array, N = M.normal as Float32Array;
      let nan = 0, range = 0, thin = 0, down = 0, low = 0, minY = 1e9, maxY = -1e9;
      for (let i = 0; i < P.length; i++) if (!Number.isFinite(P[i]) || !Number.isFinite(N[i])) nan++;
      for (let i = 1; i < P.length; i += 3) { minY = Math.min(minY, P[i]); maxY = Math.max(maxY, P[i]); if (P[i] < 0.118 && P[i] > 0.008) low++; }
      for (let t = 0; t < I.length; t += 3) {
        const a = I[t] * 3, c = I[t + 1] * 3, d = I[t + 2] * 3;
        if (a >= P.length || c >= P.length || d >= P.length) { range++; continue; }
        const e1 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]], e2 = [P[d] - P[a], P[d + 1] - P[a + 1], P[d + 2] - P[a + 2]];
        const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const area = Math.hypot(n[0], n[1], n[2]) / 2;
        if (area < 1e-8) thin++;
        // (tops: kinds 0, 3, 4, 5 and 6 with all three corners of that kind)
        const top = (k: number) => k === 0 || k === 3 || k === 4 || k === 5 || k === 6;
        if (top(K[I[t]]) && top(K[I[t + 1]]) && top(K[I[t + 2]]) && n[1] <= 0 && area >= 1e-8) down++;
      }
      console.log(`${name}: ${P.length / 3} vertices, ${I.length / 3} triangles, y ${minY.toFixed(3)} to ${maxY.toFixed(3)}, ${low} vertices in a ramp; not finite ${nan}, out of range ${range}, no area ${thin}, tops facing down ${down}`);
      if (nan || range || down) bad++;
    }
    console.log(`gutter: ${pv.gutter.index.length / 3} triangles; zebra ends ${(b.roadMarks.crossings?.length ?? 0) / 5}; kerb backs drawn in at sharp turns ${pv.stats?.kerbSpikes}; ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    process.exit(bad ? 1 : 0);
  },
};
g.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync('public/data/milano.json', 'utf8')) });
await import('../../src/city/build.worker' as string);
// (the arguments are ?world= switches: `drops`, `gutter`)
g.self.onmessage({ data: { url: 'milano.json', next: true, world: process.argv.slice(2) } });
