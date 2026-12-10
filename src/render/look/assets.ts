import * as THREE from 'three';
import { photoSetsReady } from '../textures';

/**
 * What the first frame shows, as one promise: the photo sets and the look's packed arrays (their own list, in
 * src/render/textures.ts) and every file fetched through three's loaders (leaves, bark, car and tram models, the
 * landmark), which all report to the default loading manager. The loader hands over to the picture only after it,
 * so no frame is drawn on a stand-in.
 */
let busy = false;
const waiting: (() => void)[] = [];
const manager = THREE.DefaultLoadingManager;
manager.onStart = () => { busy = true; };
manager.onLoad = () => { busy = false; for (const w of waiting.splice(0)) w(); };
const idle = () => (busy ? new Promise<void>((r) => waiting.push(r)) : Promise.resolve());

/**
 * Resolves true when everything asked for so far has arrived (a file that fails counts as arrived: its stand-in
 * stays), or false after `limitMs`, so a stalled download can never hold the loader for good. The limit is long:
 * on the desktop the last file settled 21 s after the wait began, most of it one frame that held the main thread.
 */
export async function assetsReady(limitMs = 90000): Promise<boolean> {
  const all = (async () => {
    // (a model that has arrived may ask for its own pictures: look again until a pass finds nothing in flight)
    for (let pass = 0; pass < 4; pass++) {
      await photoSetsReady();
      await idle();
      await new Promise((r) => setTimeout(r, 0));
      if (!busy) break;
    }
    await photoSetsReady();
    return true;
  })();
  return Promise.race([all, new Promise<boolean>((r) => setTimeout(() => r(false), limitMs))]);
}
