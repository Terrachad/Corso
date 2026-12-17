// The city's build starts before the app's own code has loaded. This module is small (no three.js) and is the page's
// first script (index.html, async): the workers fetch and read the map, and the simulation's part of it is on its
// way, while the page is still loading three.js and the rest. The app (src/main.ts) takes the workers over with
// whatever they have said meanwhile.
import BuildWorker from './city/build.worker?worker';
import type { BuildShare, WorkerMsg } from './city/build.worker';
import { NEXT } from './flags';
import { CULL } from './render/cullFlags';
import { mark } from './loadMarks';
import { paintLoader } from './ui/loader';

const params = new URLSearchParams(location.search);
// (?v=next: the loader is on screen from this script on, while the app's own code still loads: src/ui/loader.ts)
if (NEXT) paintLoader();

/** A build worker whose messages wait for the app: `take` hands them over, those said so far first. */
export interface BuildCrewMember { worker: Worker; only?: BuildShare; take(f: (e: MessageEvent<WorkerMsg>) => void): void }

/**
 * Starts the city's build: one worker, or (`split`, the redesign only) three side by side, each its share: the house
 * blocks and trees (it stays, to stream relief), the ground and what is painted on it, the pavements and kerbs.
 */
export function startBuild(next: boolean, split: boolean): BuildCrewMember[] {
  const request = {
    url: new URL('data/milano.json', document.baseURI).href, next, chunk: CULL.cells ? Math.min(400, CULL.cellSize) : 400,
    // (the side of the ground's, the pavements' and the road layer's tiles: the workers split them, src/city/tiles.ts)
    tile: CULL.cellSize,
    // (?world=...: the world lead's switches for the kerbs and pavements, read by the worker: src/city/pavement.ts)
    world: (params.get('world') ?? '').split(','),
  };
  const one = (only?: BuildShare): BuildCrewMember => {
    const worker = new BuildWorker();
    const held: MessageEvent<WorkerMsg>[] = [];
    let to: ((e: MessageEvent<WorkerMsg>) => void) | null = null;
    worker.onmessage = (e) => { if (to) to(e); else held.push(e); };
    worker.onerror = (e) => mark('worker error', `${only ?? 'build'}: ${e.message} at ${e.filename}:${e.lineno}`);
    worker.onmessageerror = () => mark('worker message error');
    worker.postMessage(only ? { ...request, only } : request);
    return { worker, only, take(f) { to = f; for (const e of held.splice(0)) f(e); } };
  };
  return split && next ? (['buildings', 'ground', 'pavement'] as const).map(one) : [one()];
}

/** a phone, as the stage tells it (src/render/stage.ts): its lite tier builds the classic city */
const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;
/**
 * The build begun here: the redesign's on ?v=next unless the lite tier is certain (a phone, ?lite=1). A weak desktop
 * GPU is known only once the renderer is made; the app then lets these workers go and starts the classic build.
 */
export const early = (() => {
  const next = NEXT && !phone && params.get('lite') !== '1';
  // (the build shared between three workers; ?split=0: one worker builds it all)
  const split = params.get('split') !== '0';
  mark('build started early', next ? (split ? 'three workers' : 'one worker') : 'classic');
  return { next, split, crew: startBuild(next, split) };
})();
