import type { CityFile } from '../../city/data';
import { buildFarCity } from './farCityBuild';
import { attachUses } from '../../city/facadeTypes';
import { TileStore, type CoreFile, type TileFile } from '../../city/mapTiles';

const text = new TextDecoder();
function wholeOf(core: ArrayBuffer, tiles: ArrayBuffer[]): CityFile {
  const store = new TileStore(JSON.parse(text.decode(core)) as CoreFile);
  for (const t of tiles) store.add(JSON.parse(text.decode(t)) as TileFile);
  return store.cityFor([-Infinity, -Infinity, Infinity, Infinity]);
}

// Builds the far city off the main thread (./farCityBuild.ts). The map file is the one the city's own worker
// has fetched: it comes from the browser's cache.
// The houses round the map come with it (`rim`: tools/world/bake-outskirts.py); without them the ground there is paint alone.
self.onmessage = async (e: MessageEvent<{ url: string; rim: string; uses?: string | null; core?: ArrayBuffer; tiles?: ArrayBuffer[] }>) => {
  const { core, tiles } = e.data;
  const [f, rim] = await Promise.all([
    // (the map in tiles, src/city/mapTiles.ts: the whole map put together from the core and every tile)
    core && tiles ? Promise.resolve(wholeOf(core, tiles)) : fetch(e.data.url).then((r) => r.json() as Promise<CityFile>),
    fetch(e.data.rim).then((r) => (r.ok ? r.arrayBuffer() : undefined)).catch(() => undefined),
  ]);
  await attachUses(f, e.data.url, e.data.uses);
  const far = buildFarCity(f, rim);
  (self as DedicatedWorkerGlobalScope).postMessage(far, [far.position.buffer, far.color.buffer, far.normal.buffer, far.index.buffer]);
};
