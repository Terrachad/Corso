import type { CityFile } from '../../city/data';
import { buildFarCity } from './farCityBuild';

// Builds the far city off the main thread (./farCityBuild.ts). The map file is the one the city's own worker
// has fetched: it comes from the browser's cache.
self.onmessage = async (e: MessageEvent<{ url: string }>) => {
  const f = (await (await fetch(e.data.url)).json()) as CityFile;
  const far = buildFarCity(f);
  (self as DedicatedWorkerGlobalScope).postMessage(far, [far.position.buffer, far.color.buffer, far.normal.buffer, far.index.buffer]);
};
