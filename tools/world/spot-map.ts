// A plan of one spot of the map, from the city file alone: the drawn asphalt, the tunnels' surface, the houses
// (ground-standing darker than raised), the decks (their carriageway blue-green, what lies beside them paler, both
// lighter the higher), the road centre lines with their widths, the tram tracks, and the checker's findings there.   node node_modules/tsx/dist/cli.mjs tools/world/spot-map.ts <x> <z> [half-size m] [out.png] [findings.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { Surface } from '../../src/sim/surface';
import { Streets } from '../../src/sim/streets';
import { Footprints } from '../../src/city/placement';
import { rawTramLines } from '../../src/sim/appSetup';
import { Decks } from '../../src/city/decks';

const [X, Z, HALF = 120] = process.argv.slice(2, 5).map(Number);
const out = process.argv[5] ?? 'review/spot.png', findings = process.argv[6];
const city = JSON.parse(readFileSync(process.env.MAP_FILE ?? 'public/data/milano.json', 'utf8'));
const seen = new Surface({ coords: city.asphalt.coords, rings: city.asphalt.rings });
const under = city.asphalt.under?.rings.length ? new Surface(city.asphalt.under) : null;
const foot = city.footways ? new Surface(city.footways) : null;
const fp = new Footprints(city.buildings);
const deck = city.asphalt.deck?.rings.length ? new Surface(city.asphalt.deck) : null;
const deckSide = city.asphalt.deckSide?.rings.length ? new Surface(city.asphalt.deckSide) : null;
const decks = new Decks(city.graph);
const st = new Streets(city.graph);
const PX = Number(process.env.PX ?? 0.25), W = Math.round((HALF * 2) / PX), H = W;
const img = new Uint8Array(W * H * 3).fill(238);
const set = (i: number, j: number, c: number[]) => { if (i < 0 || j < 0 || i >= W || j >= H) return; const o = (j * W + i) * 3; img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2]; };
const toI = (x: number) => Math.floor((x - (X - HALF)) / PX), toJ = (z: number) => Math.floor((z - (Z - HALF)) / PX);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const x = X - HALF + (i + 0.5) * PX, z = Z - HALF + (j + 0.5) * PX;
  const g = fp.at(x, z), r = fp.at(x, z, 4.5, 1e4), road = seen.isRoad(x, z);
  let c = [238, 236, 230];
  if (foot?.isRoad(x, z)) c = [222, 214, 196];
  if (road) c = [175, 176, 182];
  else if (under?.isRoad(x, z)) c = [200, 190, 225];
  if (r >= 0) c = road ? [120, 130, 200] : [150, 160, 210];
  if (g >= 0) c = road ? [200, 60, 50] : [110, 104, 98];
  const onDeck = deck?.isRoad(x, z), beside = !onDeck && deckSide?.isRoad(x, z);
  if (onDeck || beside) {
    const h = Math.max(0, decks.heightAt(x, z, Decks.REACH)) / 8;
    c = onDeck ? [40 + 120 * h, 130 + 80 * h, 140 + 80 * h] : [150 + 80 * h, 200 + 40 * h, 205 + 40 * h];
    if (g >= 0) c = [c[0] * 0.7, c[1] * 0.6, c[2] * 0.6];
  }
  set(i, j, c);
}
const line = (ax: number, az: number, bx: number, bz: number, c: number[], w = 0) => {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / (PX * 0.5));
  for (let k = 0; k <= n; k++) { const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n; for (let a = -w; a <= w; a++) for (let b = -w; b <= w; b++) set(toI(x) + a, toJ(z) + b, c); }
};
for (const l of rawTramLines(city.trams)) for (let k = 0; k + 3 < l.length; k += 2) line(l[k], l[k + 1], l[k + 2], l[k + 3], [40, 120, 60]);
for (let i = 0; i < st.segA.length; i++) {
  const a = st.segA[i], b = st.segB[i];
  if (Math.hypot(st.x[a] - X, st.y[a] - Z) > HALF * 1.5) continue;
  line(st.x[a], st.y[a], st.x[b], st.y[b], st.roadTunnel[st.segRoad[i]] ? [140, 90, 200] : st.roadTwoWay[st.segRoad[i]] ? [20, 20, 20] : [30, 60, 160]);
}
for (let v = 0; v < st.count; v++) if (Math.abs(st.x[v] - X) < HALF && Math.abs(st.y[v] - Z) < HALF) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) set(toI(st.x[v]) + a, toJ(st.y[v]) + b, [0, 0, 0]);
if (findings) {
  const j = JSON.parse(readFileSync(findings, 'utf8'));
  const COL: Record<string, number[]> = Object.fromEntries(j.legend ?? []);
  for (const [cat, list] of Object.entries(j.clusters) as [string, any[]][]) for (const c of list) {
    if (Math.abs(c.at[0] - X) > HALF || Math.abs(c.at[1] - Z) > HALF) continue;
    const col = COL[cat] ?? [255, 0, 255];
    for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) if (Math.abs(a * a + b * b - 30) < 8) set(toI(c.at[0]) + a, toJ(c.at[1]) + b, col);
  }
}
// a 10 m scale bar
line(X - HALF + 4, Z + HALF - 4, X - HALF + 14, Z + HALF - 4, [0, 0, 0], 1);
const raw = Buffer.alloc((W * 3 + 1) * H);
for (let j = 0; j < H; j++) Buffer.from(img.buffer, j * W * 3, W * 3).copy(raw, j * (W * 3 + 1) + 1);
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b: Buffer) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2;
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log(`wrote ${out} (${W} px, ${PX} m a pixel)`);
