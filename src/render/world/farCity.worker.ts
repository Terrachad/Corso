import type { CityFile } from '../../city/data';
import { buildFarCity } from './farCityBuild';
import { attachUses } from '../../city/facadeTypes';

// Builds the far city off the main thread (./farCityBuild.ts). The map file is the one the city's own worker
// has fetched: it comes from the browser's cache.
// The houses round the map come with it (`rim`: tools/world/bake-outskirts.py); without them the ground there is paint alone.
self.onmessage = async (e: MessageEvent<{ url: string; rim: string; uses?: string | null }>) => {
  const [f, rim] = await Promise.all([
    fetch(e.data.url).then((r) => r.json() as Promise<CityFile>),
    fetch(e.data.rim).then((r) => (r.ok ? r.arrayBuffer() : undefined)).catch(() => undefined),
  ]);
  await attachUses(f, e.data.url, e.data.uses);
  const far = buildFarCity(f, rim);
  (self as DedicatedWorkerGlobalScope).postMessage(far, [far.position.buffer, far.color.buffer, far.normal.buffer, far.index.buffer]);
};
