// The city's build starts before the app's own code has loaded. This module is small (no three.js) and is the page's
// first script (index.html, async): the workers fetch and read the map, and the simulation's part of it is on its
// way, while the page is still loading three.js and the rest. The app (src/main.ts) takes the workers over with
// whatever they have said meanwhile.
import BuildWorker from './city/build.worker?worker';
import type { BuildShare, WorkerMsg } from './city/build.worker';
import { NEXT, lookSwitch, USES_FILE, TILED, HERO_START } from './flags';
import { CULL } from './render/cullFlags';
import { mark } from './loadMarks';
import { TILE_M } from './city/mapTiles';
import { soonness } from './city/streamFocus';
import TileFeed from './city/tileFeed.worker?worker';
import type { FeedMsg, FeedRequest } from './city/tileFeed.worker';

const params = new URLSearchParams(location.search);

/** A build worker whose messages wait for the app: `take` hands them over, those said so far first. */
export interface BuildCrewMember { worker: Worker; only?: BuildShare; take(f: (e: MessageEvent<WorkerMsg>) => void): void; say(m: WorkerMsg): void }

/**
 * Starts the city's build: one worker, or (`split`, the redesign only) four side by side, each its share: the house
 * blocks (it stays, to stream relief), the ground and what is painted on it, the pavements and kerbs, the trees.
 */
export function startBuild(next: boolean, split: boolean): BuildCrewMember[] {
  // (the map in tiles: the redesign's four workers only)
  const inTiles = TILED && next && split;
  const request = {
    url: new URL('data/milano.json', document.baseURI).href, next, chunk: CULL.cells ? Math.min(400, CULL.cellSize) : 400,
    // (the side of the ground's, the pavements' and the road layer's tiles: the workers split them, src/city/tiles.ts)
    tile: CULL.cellSize,
    // (?world=...: the world lead's switches for the kerbs and pavements, read by the worker: src/city/pavement.ts)
    world: (params.get('world') ?? '').split(','),
    // (the look work, ?lw=roofs: roofs that meet in ridges, hips and gables, src/city/roofs.ts)
    roofs: lookSwitch('roofs'),
    // (what each building is used for, src/city/facadeTypes.ts: the file beside the map, none with ?lw=-types)
    uses: USES_FILE,
  };
  const one = (only?: BuildShare): BuildCrewMember => {
    const worker = new BuildWorker();
    const held: MessageEvent<WorkerMsg>[] = [];
    let to: ((e: MessageEvent<WorkerMsg>) => void) | null = null;
    worker.onmessage = (e) => { if (to) to(e); else held.push(e); };
    worker.onerror = (e) => mark('worker error', `${only ?? 'build'}: ${e.message} at ${e.filename}:${e.lineno}`);
    worker.onmessageerror = () => mark('worker message error');
    if (!inTiles) worker.postMessage(only ? { ...request, only } : request);
    return { worker, only, take(f) { to = f; for (const e of held.splice(0)) f(e); }, say(m) { worker.onmessage!(new MessageEvent('message', { data: m })); } };
  };
  const crew = split && next ? (['buildings', 'ground', 'pavement', 'trees'] as const).map(one) : [one()];
  if (inTiles) feedTiles(crew, request);
  return crew;
}

/** the tiles round the start that the start waits for: those within this of it, on either axis (m): the four round
 *  where the car stands, 340 m of street on every side of it */
const START_REACH = 300;

/**
 * The map in tiles (src/city/mapTiles.ts): a small worker fetches the list of tiles, the core (the simulation's map
 * and what every build reads), then the tiles nearest the start first, and hands each to every build worker through
 * a port of its own, the page's thread never in between. The workers build the tiles round the start as one piece,
 * then each other tile as it and its neighbours are in hand.
 */
function feedTiles(crew: BuildCrewMember[], request: Record<string, unknown>) {
  let gotAll!: (v: { core: ArrayBuffer; tiles: ArrayBuffer[] }) => void;
  early.tiles = new Promise((r) => { gotAll = r; });
  const feed = new TileFeed();
  early.feed = feed;
  const ports = crew.map((m) => {
    const ch = new MessageChannel();
    m.worker.postMessage({ ...request, only: m.only, tiles: true, port: ch.port1 }, [ch.port1]);
    return ch.port2;
  });
  feed.onmessage = (e: MessageEvent<FeedMsg>) => {
    const m = e.data;
    if (m.type === 'plan') { early.tileOrder = m.order; early.bootTiles = m.boot; early.tileCount = m.order.length; mark('map tiles listed', `${m.order.length} tiles, ${m.boot.length} round the start`); }
    else if (m.type === 'mark') mark(m.stage, m.note);
    else if (m.type === 'all') { gotAll({ core: m.core, tiles: m.tiles }); feed.terminate(); early.feed = undefined; }
    else { mark('map tiles failed', m.message); for (const c of crew) c.say({ type: 'error', message: m.message }); }
  };
  feed.onerror = (e) => mark('worker error', `tile feed: ${e.message}`);
  const req: FeedRequest = { base: new URL('data/map/', document.baseURI).href, start: [HERO_START[0], HERO_START[1]], reach: START_REACH, roofs: !!request.roofs, ports, houses: Math.max(0, crew.findIndex((m) => !m.only || m.only === 'buildings')) };
  feed.postMessage(req, ports);
}

/** the car has moved: the tiles still to build, those it will reach soonest first (src/city/streamFocus.ts) */
export function tilesNear(ways: readonly Float64Array[]) {
  if (!early.tileOrder) return;
  const soon = (t: [number, number]) => soonness(t[0] * TILE_M, t[1] * TILE_M, (t[0] + 1) * TILE_M, (t[1] + 1) * TILE_M, ways);
  const order = early.tileOrder.map((t) => [soon(t), t] as const).sort((a, b) => a[0] - b[0]).map(([, t]) => t);
  early.feed?.postMessage({ order });
  for (const m of early.crew) m.worker.postMessage({ order });
  mark('tiles asked for', `${order[0].join(',')} first`);
}

/**
 * The build begun here: the redesign's, on every device (phones too), unless the lighter tier is asked for (?lite=1),
 * which still builds the classic city.
 */
export const early: {
  next: boolean; split: boolean; crew: BuildCrewMember[];
  /** (the map in tiles) the core and every tile's file once all are in (the far city is built from them), the tiles
   *  nearest the start first, the start's own and how many there are */
  tiles?: Promise<{ core: ArrayBuffer; tiles: ArrayBuffer[] }>; tileOrder?: [number, number][]; bootTiles?: [number, number][]; tileCount?: number; feed?: Worker;
} = { next: NEXT && params.get('lite') !== '1', split: params.get('split') !== '0', crew: [] };
// (the build shared between four workers; ?split=0: one worker builds it all)
mark('build started early', early.next ? (early.split ? (TILED ? 'four workers, the map in tiles' : 'four workers') : 'one worker') : 'classic');
early.crew = startBuild(early.next, early.split);
