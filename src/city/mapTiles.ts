// The city file in pieces (tools/world/split-map.ts): a core the page loads first and 500 m tiles it loads as it needs
// them, and the build's side of it: a city file put together from the core and the tiles in hand for one tile's build.
//
// A tile's build reads the features that touch the tile and those within MARGIN of it, so a kerb, a blind wall or a
// tree's fit at the tile's edge comes out as it does in the whole city's build; it keeps only what falls in the tile
// (./build.worker.ts, `region`). Features keep their indices in the city file wherever an index matters to a build:
// a building's index picks its colours, its use, its baked roof and its station, a mapped tree's its size and turn.
// The buildings and the trees not in hand are therefore kept in their place as an empty outline and a tree far off
// the map (`ABSENT`), which every builder passes over; the areas, pavements, footways, surfaces and paths are only
// drawn and laid in their order, so those not in hand are left out.
import type { CityFile } from './data';

/** a tile's side (m), and in the city file's decimetres */
export const TILE_M = 500;
const TILE_DM = TILE_M * 10;
/** raised whenever the pieces' shape changes */
export const TILE_REV = 1;
/** how far round a tile its build reads (m): the widest reach of a builder across a tile's edge (a kerb's drop, a
 *  wall's neighbour, a crown's fit, a pavement's band) */
export const MARGIN = 40;
/** a mapped tree not in hand: its place in decimetres, far off every map */
export const ABSENT = 1e8;

/** the tile a point (dm) lies in */
export const tileOf = (x: number, y: number): [number, number] => [Math.floor(x / TILE_DM), Math.floor(y / TILE_DM)];
export const tileKey = (i: number, j: number) => `${i}_${j}`;

type Polys = { ids: number[]; coords: number[]; rings: number[] };
export interface TileFile {
  v: number;
  i: number;
  j: number;
  buildings: Polys;
  areas: Polys & { kind: number[] };
  sidewalk: Polys;
  footways?: Polys;
  surfaces?: Polys & { kind: number[] };
  /** [width, n, x0, y0, ...] each, as the city file's `paths` */
  paths: { ids: number[]; data: number[] };
  trees: { ids: number[]; xy: number[]; scale: number[] };
}
export interface CoreFile extends Pick<CityFile, 'v' | 'attribution' | 'extracted' | 'origin' | 'bounds' | 'names' | 'graph' | 'asphalt' | 'furniture' | 'trams' | 'landmarks' | 'stationSites'> {
  tileRev: number;
  /** every building's measures, without its outline (which is in its tiles) */
  buildings: Omit<CityFile['buildings'], 'coords' | 'rings'>;
  hasTreeScale: boolean;
  hasFootways: boolean;
  hasSurfaces: boolean;
  /** how many features of each kind the city file has */
  counts: { buildings: number; areas: number; sidewalk: number; footways: number; surfaces: number; paths: number; trees: number };
  /** worked out over the whole map: the uses' key (src/city/facadeTypes.ts usesKey) and the baked roofs' key by the
   *  uses file read beside the map ('none': no uses), src/city/roofBake.ts roofKey */
  keys: { uses: number; roofs: Record<string, number> };
  /** what every tile's build reads whole, wherever it lies, as a tile of its own: the stations' buildings (a station's
   *  name is lettered on the largest building that bears it, and a grand hall's canopies are found from it, over the
   *  whole map) and the areas wider than a kilometre (the water of the canals and the Lambro, kilometres long) */
  always: TileFile;
  /** each tile's baked roofs lie beside it (<i>_<j>.roofs.bin, and always.roofs.bin for `always`) */
  roofs?: boolean;
  /** the tiles' side (m) and every tile: column, row, its size in bytes */
  tile: number;
  tiles: [number, number, number][];
}

/** what the page reads first (public/data/map/index.json): the tiles' side, the map's box, whether roofs lie beside
 *  the tiles, the core's size and every tile: column, row, its size in bytes */
export interface TileIndex { rev: number; tile: number; bounds: number[]; roofs: boolean; core: number; tiles: [number, number, number][] }

/** a box in decimetres: x0, y0, x1, y1 */
export type Box = [number, number, number, number];
/** the tiles of a map's box (dm): first and last column and row */
export type Range = [number, number, number, number];
export const tileRange = (bounds: ArrayLike<number>): Range => { const [i0, j0] = tileOf(bounds[0], bounds[1]), [i1, j1] = tileOf(bounds[2], bounds[3]); return [i0, j0, i1, j1]; };
/** the tile a point lies in, or the tile at the map's edge nearest it: what lies past the map's box belongs to the
 *  tile at its edge, so a tile there reaches out without end */
export const clampTile = (i: number, j: number, r: Range): [number, number] => [Math.min(r[2], Math.max(r[0], i)), Math.min(r[3], Math.max(r[1], j))];
/** tile i, j in metres (x0, z0, x1, z1), reaching out without end at the map's edge */
export function tileBoxM(i: number, j: number, r: Range): [number, number, number, number] {
  return [i === r[0] ? -Infinity : i * TILE_M, j === r[1] ? -Infinity : j * TILE_M, i === r[2] ? Infinity : (i + 1) * TILE_M, j === r[3] ? Infinity : (j + 1) * TILE_M];
}
/** tile i, j and MARGIN round it, in decimetres */
export function reachOf(i: number, j: number, r: Range, margin = MARGIN): Box {
  const m = margin * 10, b = tileBoxM(i, j, r);
  return [b[0] * 10 - m, b[1] * 10 - m, b[2] * 10 + m, b[3] * 10 + m];
}

/** the box of a polygon's outer ring in a {coords, rings} block, at the ring's offset `at` */
function ringBox(C: ArrayLike<number>, st: number, ol: number): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < ol; k++) {
    const x = C[(st + k) * 2], y = C[(st + k) * 2 + 1];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}
const meets = (a: Box, b: Box) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/**
 * The features of the tiles in hand, each once, by kind and index: what a build in any of those tiles reads. Tiles
 * are added as they arrive; a feature in two tiles is kept once.
 */
export class TileStore {
  readonly tiles = new Map<string, TileFile>();
  /** per kind: index -> [the tile it came from, its place in that tile's list] */
  private at: Record<string, Map<number, [TileFile, number]>> = { buildings: new Map(), areas: new Map(), sidewalk: new Map(), footways: new Map(), surfaces: new Map(), paths: new Map(), trees: new Map() };
  /** where each path's record starts in its tile's data */
  private pathAt = new Map<TileFile, number[]>();

  /** what every build reads, wherever it lies (CoreFile.always) */
  private always: TileFile;
  constructor(readonly core: CoreFile) {
    this.always = core.always;
    this.add(core.always, true);
  }

  has(i: number, j: number) { return this.tiles.has(tileKey(i, j)); }

  add(t: TileFile, always = false) {
    const k = tileKey(t.i, t.j);
    if (!always) {
      if (this.tiles.has(k)) return;
      this.tiles.set(k, t);
    }
    for (const kind of ['buildings', 'areas', 'sidewalk', 'footways', 'surfaces'] as const) {
      const P = t[kind];
      if (!P) continue;
      const m = this.at[kind];
      for (let n = 0; n < P.ids.length; n++) if (!m.has(P.ids[n])) m.set(P.ids[n], [t, n]);
    }
    const starts: number[] = [];
    for (let o = 0, n = 0; n < t.paths.ids.length; n++) { starts.push(o); o += 2 + t.paths.data[o + 1] * 2; }
    this.pathAt.set(t, starts);
    for (let n = 0; n < t.paths.ids.length; n++) if (!this.at.paths.has(t.paths.ids[n])) this.at.paths.set(t.paths.ids[n], [t, n]);
    for (let n = 0; n < t.trees.ids.length; n++) this.at.trees.set(t.trees.ids[n], [t, n]);
  }

  /** the ring offsets of polygon n of a tile's list (its rings run in list order) */
  private ringsOf(P: Polys): number[] {
    const out: number[] = [];
    for (let r = 0; r < P.rings.length; r += 3 + P.rings[r + 2]) out.push(r);
    return out;
  }
  private ringCache = new Map<Polys, number[]>();
  private ring(P: Polys, n: number) {
    let r = this.ringCache.get(P);
    if (!r) { r = this.ringsOf(P); this.ringCache.set(P, r); }
    return r[n];
  }

  /**
   * What tile i, j's build reads (dm): the tile and MARGIN round it, grown to hold every building the tile keeps (one
   * whose first corner lies in it) and MARGIN round that: a long building's far end has its neighbours too.
   */
  reachOf(i: number, j: number, r: Range, margin = MARGIN): Box {
    const own = tileBoxM(i, j, r), box = reachOf(i, j, r, margin), m = margin * 10;
    for (const [id, [t, n]] of this.at.buildings) {
      void id;
      const P = t.buildings, k = this.ring(P, n), st = P.rings[k], ol = P.rings[k + 1];
      if (!ol) continue;
      const x = P.coords[st * 2] / 10, z = P.coords[st * 2 + 1] / 10;
      if (x < own[0] || x >= own[2] || z < own[1] || z >= own[3]) continue;
      const b = ringBox(P.coords, st, ol);
      if (b[0] - m < box[0]) box[0] = b[0] - m; if (b[1] - m < box[1]) box[1] = b[1] - m;
      if (b[2] + m > box[2]) box[2] = b[2] + m; if (b[3] + m > box[3]) box[3] = b[3] + m;
    }
    // and every square (an area of kind 0) that meets the tile, with all those whose boxes meet one of them, and so on:
    // a square's stone band is cut out of the squares it goes with and of what lies over them, and comes out the same
    // only from the same polygons (./pavement.ts)
    const near = [own[0] * 10 - m, own[1] * 10 - m, own[2] * 10 + m, own[3] * 10 + m] as Box, squares: Box[] = [];
    for (const [t, n] of this.at.areas.values()) {
      if (t.areas.kind[n] !== 0) continue;
      const P = t.areas, k = this.ring(P, n), ol = P.rings[k + 1];
      if (ol) squares.push(ringBox(P.coords, P.rings[k], ol));
    }
    const taken = squares.map((b) => meets(b, near)), todo = squares.filter((_, k) => taken[k]);
    for (let b = todo.pop(); b; b = todo.pop()) {
      if (b[0] - m < box[0]) box[0] = b[0] - m; if (b[1] - m < box[1]) box[1] = b[1] - m;
      if (b[2] + m > box[2]) box[2] = b[2] + m; if (b[3] + m > box[3]) box[3] = b[3] + m;
      for (let k = 0; k < squares.length; k++) if (!taken[k] && meets(squares[k], b)) { taken[k] = true; todo.push(squares[k]); }
    }
    return box;
  }

  /**
   * A city file for a build that reads `box` (dm): every feature in hand that touches it. The buildings and mapped
   * trees keep their indices (those not in hand, or not touching the box, are empty outlines and absent trees); the
   * asphalt keeps the polygons that touch the box, the graph, the furniture, the trams and the rest come whole.
   */
  cityFor(box: Box): CityFile {
    const c = this.core;
    const polys = (kind: 'areas' | 'sidewalk' | 'footways' | 'surfaces', keepAll: boolean, withKind: boolean) => {
      const out = { coords: [] as number[], rings: [] as number[], kind: [] as number[] };
      const ids = [...this.at[kind].keys()].sort((a, b) => a - b);
      for (const id of ids) {
        const [t, n] = this.at[kind].get(id)!, P = t[kind]!, r = this.ring(P, n);
        const st = P.rings[r], ol = P.rings[r + 1], hc = P.rings[r + 2];
        if (!keepAll && t !== this.always && !meets(ringBox(P.coords, st, ol), box)) continue;
        let total = ol;
        const holes = P.rings.slice(r + 3, r + 3 + hc);
        for (const h of holes) total += h;
        out.rings.push(out.coords.length / 2, ol, hc, ...holes);
        for (let k = st * 2; k < (st + total) * 2; k++) out.coords.push(P.coords[k]);
        if (withKind) out.kind.push((P as Polys & { kind: number[] }).kind[n]);
      }
      return out;
    };
    // the buildings, every one in its place
    const B = { coords: [] as number[], rings: [] as number[] };
    for (let id = 0; id < c.counts.buildings; id++) {
      const got = this.at.buildings.get(id);
      let wrote = false;
      if (got) {
        const [t, n] = got, P = t.buildings, r = this.ring(P, n);
        const st = P.rings[r], ol = P.rings[r + 1], hc = P.rings[r + 2];
        if (t === this.always || meets(ringBox(P.coords, st, ol), box)) {
          let total = ol;
          const holes = P.rings.slice(r + 3, r + 3 + hc);
          for (const h of holes) total += h;
          B.rings.push(B.coords.length / 2, ol, hc, ...holes);
          for (let k = st * 2; k < (st + total) * 2; k++) B.coords.push(P.coords[k]);
          wrote = true;
        }
      }
      if (!wrote) B.rings.push(B.coords.length / 2, 0, 0);
    }
    // the asphalt's polygons that touch the box (the tunnels, decks and bays whole: they are few)
    const A = c.asphalt, asphalt = { ...A, coords: [] as number[], rings: [] as number[] };
    for (let r = 0; r < A.rings.length; r += 3 + A.rings[r + 2]) {
      const st = A.rings[r], ol = A.rings[r + 1], hc = A.rings[r + 2];
      if (!meets(ringBox(A.coords, st, ol), box)) continue;
      let total = ol;
      const holes = A.rings.slice(r + 3, r + 3 + hc);
      for (const h of holes) total += h;
      asphalt.rings.push(asphalt.coords.length / 2, ol, hc, ...holes);
      for (let k = st * 2; k < (st + total) * 2; k++) asphalt.coords.push(A.coords[k]);
    }
    // the paths that touch it, in their order
    const paths: number[] = [];
    for (const id of [...this.at.paths.keys()].sort((a, b) => a - b)) {
      const [t, n] = this.at.paths.get(id)!, o = this.pathAt.get(t)![n], D = t.paths.data, len = 2 + D[o + 1] * 2;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = o + 2; k < o + len; k += 2) { const x = D[k], y = D[k + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (!meets([x0, y0, x1, y1], box)) continue;
      for (let k = o; k < o + len; k++) paths.push(D[k]);
    }
    // every mapped tree in its place: those not in hand, or outside the box, far off
    const trees = new Array<number>(c.counts.trees * 2).fill(ABSENT);
    const treeScale = c.hasTreeScale ? new Array<number>(c.counts.trees).fill(0) : undefined;
    for (const [id, [t, n]] of this.at.trees) {
      const x = t.trees.xy[n * 2], y = t.trees.xy[n * 2 + 1];
      if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue;
      trees[id * 2] = x; trees[id * 2 + 1] = y;
      if (treeScale) treeScale[id] = t.trees.scale[n];
    }
    const areas = polys('areas', false, true);
    const f: CityFile = {
      v: c.v, attribution: c.attribution, extracted: c.extracted, origin: c.origin, bounds: c.bounds, names: c.names,
      graph: c.graph, buildings: { ...c.buildings, coords: B.coords, rings: B.rings } as CityFile['buildings'],
      areas: { kind: areas.kind, coords: areas.coords, rings: areas.rings }, asphalt, furniture: c.furniture,
      sidewalk: (({ coords, rings }) => ({ coords, rings }))(polys('sidewalk', false, false)),
      paths, trams: c.trams, trees, landmarks: c.landmarks, stationSites: c.stationSites,
    };
    if (c.hasFootways) f.footways = (({ coords, rings }) => ({ coords, rings }))(polys('footways', false, false));
    if (c.hasSurfaces) { const s = polys('surfaces', false, true); f.surfaces = { kind: s.kind, coords: s.coords, rings: s.rings }; }
    if (treeScale) f.treeScale = treeScale;
    // (the uses' and the roofs' keys are the whole map's: src/city/facadeTypes.ts, src/city/roofBake.ts)
    (f as CityFile & { keys?: CoreFile['keys'] }).keys = c.keys;
    return f;
  }
}

/** a tile's distance from a point (m), 0 inside it; `ahead`, a heading: a tile ahead counts as up to half as far, one
 *  behind as up to half again as far */
export function tileDistance(i: number, j: number, x: number, z: number, ahead?: [number, number]) {
  const b = [i * TILE_M, j * TILE_M, (i + 1) * TILE_M, (j + 1) * TILE_M];
  const dx = Math.max(b[0] - x, 0, x - b[2]), dz = Math.max(b[1] - z, 0, z - b[3]);
  let d = Math.hypot(dx, dz);
  if (ahead && d > 0) {
    const cx = (i + 0.5) * TILE_M - x, cz = (j + 0.5) * TILE_M - z;
    d *= 1 - 0.5 * ((cx * ahead[0] + cz * ahead[1]) / (Math.hypot(cx, cz) || 1));
  }
  return d;
}
