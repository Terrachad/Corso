// Shape of public/data/milano.json (written by tools/build-map.mjs).
// All coordinates are integer decimetres: x east, y south.
import type { GroundBlock } from '../sim/ground';

export interface CityFile {
  v: number;
  attribution: string;
  extracted: string;
  origin: [number, number];
  bounds: [number, number, number, number];
  names: string[];
  /** narrowed: per road, how much narrower its roadway is drawn than before the streets were redrawn (dm), tools/lib/streets.mjs */
  graph: { nodes: number[]; roads: number[]; lift?: number[]; liftField?: number[]; deckSpan?: { coords: number[]; rings: number[] }; narrowed?: number[] };
  buildings: {
    coords: number[];
    rings: number[];
    height: number[];
    minHeight: number[];
    wall: number[];
    roof: number[];
    kind: number[];
    /** per building what it is used for (src/city/facadeTypes.ts): read from the file beside the map, not in the map itself */
    use?: number[];
    /** the railway's station buildings: index among the buildings, the name they bear (null: none found), and whether
     *  they are a grand station hall or one of its wings */
    stations?: { b: number; name: string | null; grand?: boolean }[];
    /** the houses opened over a passage (src/city/passages.ts): per opening the house's index, the clearance OSM tags
     *  (dm, 0 none), the count of points of the passage's floor within the house, and those points */
    openings?: number[];
    /** as measured from the air (tools/google/): the ridge over the ground (dm, 0 unknown) and the roof's kind (0 flat,
     *  1 mono, 2 gable, 3 hip, 4 pitched and many-winged, 5 dome, 255 unknown); `height` is then the measured eave */
    ridge?: number[];
    roofForm?: number[];
  };
  areas: { kind: number[]; coords: number[]; rings: number[] };
  /** the street surface the app draws; `under`: the tunnels' surface, driven but not drawn */
  asphalt: { coords: number[]; rings: number[]; under?: { coords: number[]; rings: number[] }; deck?: { coords: number[]; rings: number[] }; deckSide?: { coords: number[]; rings: number[] }; deckWalk?: { coords: number[]; rings: number[] }; deckCycle?: { coords: number[]; rings: number[] }; deckBays?: number[]; deckZebras?: number[] };
  /** `crossings`: node, flags pairs (1 lights, 2 unmarked, 4 a cycle crossing's own marks only: tools/build-map.mjs) */
  furniture: { signals: number[]; stops: number[]; giveWays: number[]; crossings: number[]; busStops: number[] };
  sidewalk: { coords: number[]; rings: number[] };
  footways?: { coords: number[]; rings: number[] };
  paths: number[];
  trams: number[];
  /** stone street surfaces inside the asphalt outline (rendering only): kind 1 setts, 2 cobbles, 3 slabs */
  surfaces?: { kind: number[]; coords: number[]; rings: number[] };
  trees: number[];
  /** per mapped tree, its measured height against the median tree's, in hundredths (0: not seen) */
  treeScale?: number[];
  landmarks: [string, number, number][];
  /** the railway's stations as the survey gives them (src/city/stationSites.ts): their platforms (per platform its top
   *  over the track bed, the bed and the yard's ground above sea level, cm, and the polygons of its top's bands, cm); the
   *  buildings drawn in exposed brick and in white stone (their indices); the roofs on posts given a shape (index,
   *  shape: src/city/canopies.ts Profile) */
  stationSites?: { platforms: number[]; brick?: number[]; stone?: number[]; profiles?: number[] };
  /** the ground's surveyed heights (tools/lib/ground.mjs, src/sim/ground.ts); absent: level ground */
  ground?: GroundBlock;
}

export const enum AreaKind { Plaza, Park, Water, Parking, Pitch, Garden }

export const enum RoadFlag { Oneway = 1, Reverse = 2, Bridge = 4, Roundabout = 8, Living = 16 }

export interface Road {
  cls: number; // 0 motorway .. 6 service
  width: number; // metres
  flags: number;
  name: number; // index into names, -1 if unnamed
  nodes: number[]; // indices into graph nodes
}

/** Unpacks the flat road list into objects. */
export function readRoads(file: CityFile): Road[] {
  const r = file.graph.roads;
  const out: Road[] = [];
  for (let i = 0; i < r.length; ) {
    const cls = r[i], width = r[i + 1] / 10, flags = r[i + 2], name = r[i + 3], n = r[i + 4];
    out.push({ cls, width, flags, name, nodes: r.slice(i + 5, i + 5 + n) });
    i += 5 + n;
  }
  return out;
}

/** Iterates polygons in a {coords, rings} block: rings = [start, outerLen, holeCount, ...holeLens]. */
export function eachPolygon(
  coords: number[],
  rings: number[],
  fn: (index: number, outerStart: number, outerLen: number, holeLens: number[]) => void,
) {
  let index = 0;
  for (let i = 0; i < rings.length; ) {
    const start = rings[i], len = rings[i + 1], hc = rings[i + 2];
    fn(index++, start, len, rings.slice(i + 3, i + 3 + hc));
    i += 3 + hc;
  }
  void coords;
}

export async function loadCity(url: string, onProgress?: (f: number) => void): Promise<CityFile> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Map data failed to load (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 3_500_000;
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress?.(Math.min(got / total, 1));
  }
  const buf = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { buf.set(p, o); o += p.length; }
  return JSON.parse(new TextDecoder().decode(buf));
}
