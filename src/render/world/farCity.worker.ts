import type { CityFile } from '../../city/data';
import { buildFarCity } from './farCityBuild';
import { attachUses } from '../../city/facadeTypes';

// Builds the far city off the main thread (./farCityBuild.ts). The map file is the one the city's own worker
// has fetched: it comes from the browser's cache.
self.onmessage = async (e: MessageEvent<{ url: string; uses?: string | null }>) => {
  const f = (await (await fetch(e.data.url)).json()) as CityFile;
  await attachUses(f, e.data.url, e.data.uses);
  const far = buildFarCity(f);
  (self as DedicatedWorkerGlobalScope).postMessage(far, [far.position.buffer, far.color.buffer, far.normal.buffer, far.index.buffer]);
};
