// The city build, hashed buffer by buffer, headless: the worker's own code run in this process on the shipped map.
// It shows that a build shared between workers (src/city/build.worker.ts, `only`) is the build of one, and
// reads the ground's hashes of DIRECTION.md 9.4j (no drivable vertex moves).
//
//   npx tsx tools/perf/build-hash.ts [path to another build.worker.ts to compare with]
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const map = readFileSync('public/data/milano.json', 'utf8');
const fnv = (u: Uint8Array, h = 0x811c9dc5) => { for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 0x01000193); return h >>> 0; };
const hex = (n: number) => n.toString(16).padStart(8, '0');
const text = new TextEncoder();

/** every buffer and list of a build, by its path in it */
function hashes(build: unknown) {
  const out = new Map<string, string>();
  const walk = (v: unknown, path: string) => {
    if (v === undefined) return;
    if (ArrayBuffer.isView(v)) out.set(path, `${hex(fnv(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)))} ${v.byteLength}`);
    else if (Array.isArray(v) && (v.length === 0 || typeof v[0] !== 'object')) out.set(path, `${hex(fnv(text.encode(JSON.stringify(v))))} [${v.length}]`);
    else if (v && typeof v === 'object') for (const k of Object.keys(v).sort()) walk((v as Record<string, unknown>)[k], `${path}.${k}`);
    else out.set(path, String(v));
  };
  walk(build, 'build');
  return out;
}

async function run(file: string, requests: Record<string, unknown>[]) {
  const builds: Record<string, unknown>[] = [];
  // (the map's own parts come in a message of their own, ahead of the build: the page adds them to it. Copied as
  // a message copies them, when sent: a later change to the city file would show)
  const maps: Record<string, unknown>[] = [];
  for (const req of requests) {
    let done: (b: Record<string, unknown>) => void;
    const got = new Promise<Record<string, unknown>>((r) => { done = r; });
    (globalThis as any).self = { postMessage: (m: any) => { if (m.type === 'done') done(m.build); else if (m.type === 'map') maps.push(structuredClone(m.map)); else if (m.type === 'error') throw new Error(m.message); } };
    (globalThis as any).fetch = async () => ({ ok: true, json: async () => JSON.parse(map) });
    // (a fresh copy of the module for each request, as each worker has its own)
    await import(`${pathToFileURL(resolve(file)).href}?run=${Math.random()}`);
    await (globalThis as any).self.onmessage({ data: { url: 'map', next: true, chunk: 400, tile: 400, ...req } });
    builds.push(await got);
  }
  return Object.assign({}, ...maps, ...builds, { stats: Object.assign({}, ...builds.map((b) => b.stats)), tiles: Object.assign({}, ...builds.map((b) => b.tiles)) });
}

const here = 'src/city/build.worker.ts';
const one = hashes(await run(here, [{}]));
// (every share the page asks for: the trees are a share of their own, src/loadEarly.ts)
const three = hashes(await run(here, [{ only: 'buildings' }, { only: 'ground' }, { only: 'pavement' }, { only: 'trees' }]));
// (`skip`: entries one side does not make, such as the tiles an older worker did not split)
const compare = (name: string, a: Map<string, string>, b: Map<string, string>, skip?: RegExp) => {
  const keys = new Set([...a.keys(), ...b.keys()].filter((k) => !skip?.test(k)));
  const off = [...keys].filter((k) => a.get(k) !== b.get(k));
  console.log(`${name}: ${keys.size} entries, ${off.length} differ`);
  for (const k of off.slice(0, 20)) console.log(`  ${k}: ${a.get(k)} | ${b.get(k)}`);
};
compare('one worker against its shares', one, three);
if (process.argv[2]) compare(`this worker against ${process.argv[2]}, tiles aside`, one, hashes(await run(process.argv[2], [{}])), /^build\.tiles\./);
const g = (k: string) => one.get(`build.ground.${k}`);
console.log(`ground: position ${g('position')}, index ${g('index')}, surface ids ${g('surf')}, colour ${g('color')}`);
const build = await run(here, [{ only: 'buildings' }]) as any;
console.log(`asphalt outline ${hex(fnv(new Uint8Array(Int32Array.from(build.asphalt.coords).buffer)))}`);
