// The map in tiles (./mapTiles.ts), fetched off the page's own thread: the list of tiles, the core, then every tile,
// nearest the start first, each sent to every build worker through its own port (its roofs to the house blocks'
// worker alone). The page's thread is busy building the simulation while the tiles come; here nothing waits on it.
import { TILE_M, tileRange, tileBoxM, tileDistance, type TileIndex } from './mapTiles';

/** requests in flight at once */
const IN_FLIGHT = 6;

export interface FeedRequest {
  /** the folder of the map's tiles */
  base: string;
  /** where the start stands (m), and how far round it on either axis its tiles are taken (m) */
  start: [number, number]; reach: number;
  /** whether the tiles' roofs are read */
  roofs: boolean;
  /** each build worker's port, and which of them builds the house blocks */
  ports: MessagePort[]; houses: number;
}
export type FeedMsg =
  | { type: 'plan'; boot: [number, number][]; order: [number, number][] }
  | { type: 'mark'; stage: string; note?: string }
  | { type: 'all'; core: ArrayBuffer; tiles: ArrayBuffer[] }
  | { type: 'error'; message: string };

const say = (m: FeedMsg, transfer: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(m, transfer);

let left: [number, number][] = [];

self.onmessage = async (e: MessageEvent<FeedRequest | { order: [number, number][] }>) => {
  if ('order' in e.data) {
    const keep = new Set(left.map(([i, j]) => `${i},${j}`));
    left = e.data.order.filter(([i, j]) => keep.has(`${i},${j}`));
    return;
  }
  const { base, start: [sx, sz], reach, roofs, ports, houses } = e.data;
  const get = async (name: string) => { const r = await fetch(base + name); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.arrayBuffer(); };
  try {
    const index = JSON.parse(new TextDecoder().decode(await get('index.json'))) as TileIndex;
    if (index.tile !== TILE_M) throw new Error('the map\'s tiles are of another size: npm run split');
    const range = tileRange(index.bounds);
    const listed = index.tiles.map(([i, j]) => [i, j] as [number, number]);
    // (the start's tiles: a rectangle round it, those within `reach` of it on both axes)
    const boot = listed.filter(([i, j]) => { const b = tileBoxM(i, j, range); return Math.max(b[0] - sx, 0, sx - b[2]) < reach && Math.max(b[1] - sz, 0, sz - b[3]) < reach; });
    const order = listed.slice().sort((a, b) => tileDistance(a[0], a[1], sx, sz) - tileDistance(b[0], b[1], sx, sz));
    say({ type: 'plan', boot, order });
    for (const p of ports) p.postMessage({ plan: true, boot, order });
    const core = await get('core.json');
    say({ type: 'mark', stage: 'map core in', note: `${core.byteLength} bytes` });
    for (const p of ports) { const c = core.slice(0); p.postMessage({ core: c }, [c]); }
    const withRoofs = roofs && index.roofs;
    const tiles: ArrayBuffer[] = [];
    const always = withRoofs ? get('always.roofs.bin').then((r) => ports[houses].postMessage({ alwaysRoofs: r }, [r])) : null;
    // (the tiles still to fetch, in the page's latest order: it sends a new one as the car moves)
    left = order.slice();
    const one = async ([i, j]: [number, number]) => {
      const [t, r] = await Promise.all([get(`${i}_${j}.json`), withRoofs ? get(`${i}_${j}.roofs.bin`) : Promise.resolve(undefined)]);
      tiles.push(t);
      ports.forEach((p, n) => { const c = t.slice(0); if (n === houses && r) p.postMessage({ tileData: c, roofData: r }, [c, r]); else p.postMessage({ tileData: c }, [c]); });
    };
    const run = async () => { while (left.length) await one(left.shift()!); };
    await Promise.all([always, ...Array.from({ length: IN_FLIGHT - 1 }, run)]);
    say({ type: 'mark', stage: 'map tiles in', note: `${tiles.length} tiles` });
    say({ type: 'all', core, tiles }, [core, ...tiles]);
  } catch (err) { say({ type: 'error', message: String((err as Error)?.message ?? err) }); }
};
