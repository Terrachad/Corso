/// <reference lib="webworker" />
// Fetches the city file and turns it into GPU-ready buffers off the main thread.
// Output space is three.js metres: x east, y up, z south.
import earcut from 'earcut';
import type { CityFile } from './data';
import { Streets } from '../sim/streets';
import { Surface } from '../sim/surface';
import { Signals } from '../sim/signals';
import { tramLines as tramLinesOf } from '../sim/appSetup';
import { kerbDistance, settle, offRoad, neighbours, type Mouth } from './streetRules';
import { Footprints, withFootprints, fitTree, type BuildingLayer, FOREST_CROWNS, forestKind, forestTurn, forestStretch, TREE_FOOT } from './placement';
import { replacedBuildings } from './landmarkSites';
import { passageFloors, passageShape, passageHeight, wallRuns, passagePieces } from './passages';
import { buildBuildingsNext, buildDetail, stationNames, ROOF_MEASURES, DETAIL_CELL, type DetailMesh } from './buildingsNext';
import { roofKey, unpackRoofs } from './roofBake';
import type { HipRoof } from './roofs';
import { buildPavement, pavementSwitches, type Pavement } from './pavement';
import { F32 as NextF32 } from './geomUtil';
import { buildRoadMarks, groundAux, simSignals, type RoadMarks } from './roadMarks';
import { Decks, deckTop, deckStructure, withDecks, type DeckStructure } from './decks';
import { byCentroid, byOverlap, slabEnd, type Tiles } from './tiles';
import { slabStructures, emitSlab, SLAB, type Profile } from './canopies';
import { canopyProfiles } from './stationSites';
import { attachUses, FT, typeOf, lookOf, lookFamily, typeWall, churchWall, brickTone } from './facadeTypes';
import { TYPE_RULES } from './facadeRules';
import { ABSENT, TILE_M, TileStore, tileRange, tileBoxM, clampTile, tileKey, type CoreFile, type TileFile, type Range } from './mapTiles';
import { cutMesh, cutPoints, cutSegments, cutRooms, inBox, type BoxM } from './tileCut';
import { USE_STRIDE, type UsesFile } from './facadeTypes';

export interface BuildingChunk {
  position: Float32Array;
  normal: Float32Array;
  color: Uint8Array;
  facade: Float32Array; // u along wall (m), v height (m), seed, style
  /** ?v=next only: what the facade shader needs to cut the openings (src/city/buildingsNext.ts) */
  fac2?: Float32Array;
  index: Uint32Array;
  center: [number, number];
  radius: number;
}
export interface GroundBuffers {
  position: Float32Array; // x,y,z (y = 0)
  /** surface material per vertex: 0 plain, 1 asphalt, 2 grass, 3 stone paving, 4 water, 5 gravel path */
  surf: Uint8Array;
  color: Uint8Array;
  index: Uint32Array;
  /** ?v=next only, for looks alone: 1 on the vertices of a footpath that runs through a park (src/city/roadMarks.ts) */
  aux?: Uint8Array;
}
export interface SkirtBuffers {
  position: Float32Array; // x,y,z
  alpha: Uint8Array;      // rgba (black, a)
  index: Uint32Array;
}
export interface CityBuild {
  meta: Pick<CityFile, 'attribution' | 'extracted' | 'bounds' | 'names' | 'landmarks'>;
  /** the houses' footprints and heights (decimetres), for the placement rules on the page (src/city/placement.ts) */
  houses: BuildingLayer;
  graph: CityFile['graph'];
  asphalt: CityFile['asphalt'];
  furniture: CityFile['furniture'];
  buildings: BuildingChunk[];
  ground: GroundBuffers;
  skirt: SkirtBuffers;
  trees: Float32Array; // x, z, scale, tint
  streetTrees: number;
  chimneys: Float32Array; // x, y, z, height, rotation
  /** points along every tram track, about 3 m apart (x, z), for keeping parked cars off the rails */
  tramPts: Float32Array;
  /** tram track polylines as in the city file: [n, x0, y0, ...] in decimetres */
  trams: number[];
  stats: Record<string, number>;
  /** ?v=next only: raised pavements and kerbs, and the 120 m cells that have facade relief to stream */
  pavement?: Pavement;
  detailCells?: string[];
  /** the names the stations bear, in the order the relief's lettering reads them (src/city/buildingsNext.ts) */
  stationNames?: string[];
  /** ?v=next only: every wall that stands on the ground, as segments (ax, az, bx, bz) in metres: what a tree's crown must clear */
  walls?: Float32Array;
  /** ?v=next only: what lies on the roadway (street-aligned strips and paint), for looks alone */
  roadMarks?: RoadMarks;
  /** the decks' structure (src/city/decks.ts): edges, undersides, embankments, piers, railings */
  decks?: DeckStructure;
  /** lamp posts along the outer edge of a deck's slab (src/city/decks.ts): x, z, height, heading */
  deckLamps?: Float32Array;
  /** lights under the decks, for the lamps' light field (src/city/decks.ts): x, z */
  deckSoffit?: Float32Array;
  /** the decks' structure as the car you drive meets it (src/city/decks.ts DeckSolids): walls ax, az, bx, bz, lo, hi, nx, nz */
  deckSolids?: Float32Array;
  /** the decks' top, at their heights, for the street's material (as the ground's buffers: x, y, z; colour; surface) */
  deckTop?: { position: Float32Array; index: Uint32Array; color: Uint8Array; surf: Uint8Array };
  /** ?v=next only: every wall drawn from the ground up (ax, az, bx, bz, top in metres): what hides the city behind it */
  occluders?: Float32Array;
  /** (?v=next) the walls and rooms the passages through the houses give the follow camera (buildingsNext.ts) */
  passageCam?: { walls: Float32Array; rooms: Float32Array };
  /** the flat layers split into the page's tiles (src/city/tiles.ts), by layer: ground, skirt, strip, paint, pave, kerb, bed, gutter */
  tiles?: Record<string, Tiles>;
}
/** the parts of a build that come straight from the city file: the simulation's world is built from them */
export type CityMap = Pick<CityBuild, 'meta' | 'graph' | 'asphalt' | 'furniture' | 'trams' | 'houses'>;
export type WorkerMsg =
  | { type: 'progress'; stage: string; value: number }
  /** how long a part of the build took, for the load marks (src/loadMarks.ts) */
  | { type: 'part'; name: string; ms: number }
  /** what the simulation is built from, sent as soon as the map is read, so the page builds its world while the city is built */
  | { type: 'map'; map: CityMap }
  | { type: 'done'; build: CityBuild; share?: BuildShare; region?: [number, number][]; seq?: number; last?: boolean }
  | { type: 'detail'; mesh: DetailMesh }
  | { type: 'error'; message: string };

const post = (m: WorkerMsg, t?: Transferable[]) => (self as DedicatedWorkerGlobalScope).postMessage(m, t ?? []);

// ---------------- palette ----------------
const hex = (h: number): [number, number, number] => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
// Milanese palette: giallo Milano, ochres, plaster pinks, creams and stone greys for facades;
// terracotta roofs on the historic fabric; granite pavements and dark asphalt.
const WALLS = [0xd8b26a, 0xe1c287, 0xcf9f68, 0xe6d7ba, 0xdcc49c, 0xd39c7e, 0xc88a66, 0xe2cfae, 0xbcb1a0, 0xe9e1d1, 0xd5b48a, 0xc9a27a, 0xb98f6e, 0xdfc8a8].map(hex);
const MODERN = [0xc9cdcf, 0xb8bec2, 0xd6d4ce, 0xa9b1b8, 0xcfc9bf].map(hex);
// coppi from fresh orange to weathered brown-grey: every roof its own
const TERRACOTTA = [0xb4603f, 0xa85a3c, 0xbd6c48, 0x9e5540, 0xae6a4e, 0x93574a, 0xb87a5c, 0xa04a32, 0x8f6152, 0xc27a55].map(hex);
// Lombard brick of the Castello and the old gates
const BRICK = [0xa65c42, 0x9b5440, 0xb0664a].map(hex);
const FLAT_ROOFS = [0x8f8a82, 0x9b968d, 0x86827c, 0xa39d92].map(hex);
const LANDMARK_WALL = hex(0xeee7da);

/** a deck's car park and its cycle track (src/city/decks.ts): a lighter grey asphalt, a light strip */
const CAR_PARK = hex(0x75736e), CYCLE_TRACK = hex(0xb9b2a4);
const G = {
  ground: hex(0xbdb4a4),
  plaza: hex(0xd9cdb6),
  park: hex(0x7f9b57),
  garden: hex(0x88a45f),
  pitch: hex(0x72994f),
  water: hex(0x55808f),
  parking: hex(0x8f8a82),
  path: hex(0xc9bea8),
  cycle: hex(0xa65a4a),
  sidewalk: hex(0xc7c1b6),
  curb: hex(0xd9d4ca),
  asphalt: hex(0x525357),
  mark: hex(0xf2efe8),
  zebra: hex(0xefece5),
  rail: hex(0x8d8f93),
  // stone streets (OSM surface): porphyry setts, river cobbles, granite slabs; granite wheel strips; tram rails
  sett: hex(0x9a8a82),
  cobble: hex(0x948a80),
  slab: hex(0xa29e96),
  trott: hex(0xb2aea5),
  groove: hex(0x2b2826),
  ballast: hex(0x8e8880),
  sleeper: hex(0x5b534c),
  steel: hex(0xb4b6b9),
};

const rand = (n: number) => {
  let h = n | 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// ---------------- growable buffers (no rest args: these run millions of times) ----------------
class F32 {
  a = new Float32Array(1 << 16); n = 0;
  private room(k: number) { if (this.n + k > this.a.length) { const b = new Float32Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
  p2(x: number, y: number) { this.room(2); const a = this.a; a[this.n++] = x; a[this.n++] = y; }
  p3(x: number, y: number, z: number) { this.room(3); const a = this.a; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; }
  p4(x: number, y: number, z: number, w: number) { this.room(4); const a = this.a; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; a[this.n++] = w; }
  out() { return this.a.slice(0, this.n); }
}
class U8 {
  a = new Uint8Array(1 << 16); n = 0;
  push3(c: [number, number, number]) { if (this.n + 3 > this.a.length) { const b = new Uint8Array(this.a.length * 2); b.set(this.a); this.a = b; } this.a[this.n++] = c[0]; this.a[this.n++] = c[1]; this.a[this.n++] = c[2]; }
  out() { return this.a.slice(0, this.n); }
}
class U32 {
  a = new Uint32Array(1 << 16); n = 0;
  private room(k: number) { if (this.n + k > this.a.length) { const b = new Uint32Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
  p1(x: number) { this.room(1); this.a[this.n++] = x; }
  p3(x: number, y: number, z: number) { this.room(3); const a = this.a; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; }
  quad(a0: number, a1: number, a2: number, a3: number) { this.p3(a0, a1, a2); this.p3(a0, a2, a3); }
  out() { return this.a.slice(0, this.n); }
}

// ---------------- buildings: fitted facades, cornices, pitched roofs ----------------
// facade attribute (vec4):
//   walls  : x = bay coordinate (whole bays per wall), y = height (m), z = building height, w = style 0..3
//   roofs  : x,y = tile coordinates (m along eave, m up the slope / world xz), z = seed, w = 10 + roof material
//   trim   : w = 30 (plain stone, vertex colour only)
const CHUNK = 400;
const BAY = 3.3;
const STONE: [number, number, number] = [222, 214, 200];
const STONE_DARK: [number, number, number] = [196, 187, 172];

type Ring = { x: number[]; z: number[] };

const signedArea = (r: Ring) => {
  let a = 0;
  for (let i = 0, n = r.x.length; i < n; i++) { const j = (i + 1) % n; a += r.x[i] * r.z[j] - r.x[j] * r.z[i]; }
  return a / 2;
};

/** Offset a ring along its outward normals by d (negative = inward). Mitred, clamped. */
function offsetRing(r: Ring, outwardSign: number, d: number): Ring {
  const n = r.x.length;
  const ox: number[] = [], oz: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n, q = (i + 1) % n;
    const e1x = r.x[i] - r.x[p], e1z = r.z[i] - r.z[p];
    const e2x = r.x[q] - r.x[i], e2z = r.z[q] - r.z[i];
    const l1 = Math.hypot(e1x, e1z) || 1, l2 = Math.hypot(e2x, e2z) || 1;
    // outward normals of both edges (same rule as walls)
    const n1x = (outwardSign * e1z) / l1, n1z = (-outwardSign * e1x) / l1;
    const n2x = (outwardSign * e2z) / l2, n2z = (-outwardSign * e2x) / l2;
    let mx = n1x + n2x, mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { mx = n1x; mz = n1z; } else { mx /= ml; mz /= ml; }
    const cos = Math.max(0.35, mx * n1x + mz * n1z);
    ox.push(r.x[i] + (mx * d) / cos);
    oz.push(r.z[i] + (mz * d) / cos);
  }
  return { x: ox, z: oz };
}

function segsCross(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number) {
  const d1 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx);
  const d2 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
  const d3 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  const d4 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** True if any edges of the rings cross (self-intersection or rings touching each other). */
function ringsTangle(rings: Ring[]) {
  const E: number[] = [];
  for (const r of rings) for (let i = 0, n = r.x.length; i < n; i++) { const j = (i + 1) % n; E.push(r.x[i], r.z[i], r.x[j], r.z[j]); }
  const m = E.length / 4;
  if (m > 400) return true; // very complex footprints keep a flat roof
  for (let a = 0; a < m; a++) for (let b = a + 2; b < m; b++) {
    if (segsCross(E[a * 4], E[a * 4 + 1], E[a * 4 + 2], E[a * 4 + 3], E[b * 4], E[b * 4 + 1], E[b * 4 + 2], E[b * 4 + 3])) return true;
  }
  return false;
}

const CHIM = new F32();
function buildBuildings(f: CityFile): { chunks: BuildingChunk[]; tris: number; pitched: number } {
  const B = f.buildings;
  const C = B.coords;
  type Acc = { p: F32; nrm: F32; col: U8; fac: F32; idx: U32; minX: number; maxX: number; minZ: number; maxZ: number };
  const acc = new Map<string, Acc>();
  let tris = 0, pitched = 0;
  let bi = 0;
  const replaced = replacedBuildings(f);

  for (let i = 0; i < B.rings.length; bi++) {
    const start = B.rings[i], outerLen = B.rings[i + 1], hc = B.rings[i + 2];
    const holeLens = B.rings.slice(i + 3, i + 3 + hc);
    i += 3 + hc;
    if (replaced.has(bi)) continue; // a modelled landmark stands here
    const h = B.height[bi] / 10, mh = B.minHeight[bi] / 10;
    const kind = B.kind[bi] & 7;
    const r = rand(bi * 7919 + 13);
    const historic = kind === 4;
    // glass curtain walls are for modern towers only, never castles or churches
    const tall = !historic && kind !== 1 && (kind === 3 || h > 45 || (B.kind[bi] & 128) !== 0);
    const isPart = mh > 0;

    let areaEarly = 0;
    for (let k = 0; k < outerLen; k++) {
      const j = (k + 1) % outerLen;
      areaEarly += (C[(start + k) * 2] * C[(start + j) * 2 + 1] - C[(start + j) * 2] * C[(start + k) * 2 + 1]) / 100;
    }
    areaEarly = Math.abs(areaEarly) / 2;
    // pinnacles and bell-tower tips of churches only (parts inside a church are tagged as church by the pipeline);
    // generic small tall parts (dormers, turrets, stair towers) stay ordinary buildings
    const taggedPart = (B.kind[bi] & 16) !== 0;
    const spireLike = kind === 1 && taggedPart && areaEarly < 45 && h > 14;
    let wall: [number, number, number];
    if (B.wall[bi] === 0xece6dc || spireLike) wall = LANDMARK_WALL;
    else if (kind === 4) wall = BRICK[Math.floor(r * BRICK.length)];
    else if (B.wall[bi] >= 0) wall = hex(B.wall[bi]);
    else if (tall) wall = MODERN[Math.floor(r * MODERN.length)];
    else if (kind === 1) wall = LANDMARK_WALL;
    else wall = WALLS[Math.floor(r * WALLS.length)];
    // (what the house is, src/city/facadeTypes.ts: its type's wall as the redesign's builder gives it, and a church's
    // brick or warm stone, so the lite tier shows at least what stuff a building is of)
    const use = typeOf(f, bi), look = lookOf(f, bi);
    const typedWall = !historic && !tall && kind !== 1 && !spireLike && B.wall[bi] !== 0xece6dc ? typeWall(use, r, look) : null;
    if (typedWall && (B.wall[bi] < 0 || (TYPE_RULES[use]?.body ?? 0) > 0)) wall = typedWall;
    const mapBrick = B.wall[bi] >= 0 && brickTone(hex(B.wall[bi]));
    if (use === FT.Church && kind === 1 && !spireLike && B.wall[bi] !== 0xece6dc && (lookFamily(look) === 3 || mapBrick || B.wall[bi] < 0)) wall = churchWall(look, lookFamily(look) === 3 || mapBrick);
    // facade style: 0 green shutters, 1 brown shutters + balconies, 2 post-war ribbons, 3 curtain wall
    const sacred = kind === 1 || B.wall[bi] === 0xece6dc;
    // castles: bare brick (style 30 keeps the vertex colour, no apartment windows)
    const style = sacred || historic ? 30 : tall ? 3 : rand(bi + 77) < 0.16 ? 2 : rand(bi + 5) < 0.5 ? 0 : 1;
    // (of these older fronts the post-war one, bands of glass without shutters, stands for an office and a store, and
    // the curtain wall for a glass block; the other types keep the palazzo's front in their own wall: as bands a
    // school, a bank and a public building all read as one office. The roof still follows `style`.)
    // (a stadium's ring and stands are a plain wall, a modern block the post-war bands)
    const frontStyle = style < 3 && use === FT.Glass && h - mh >= 9 ? 3 : style < 3 && use === FT.Sports ? 30 : style < 2 && (use === FT.OfficeGrid || use === FT.OfficeRibbon || use === FT.Store || use === FT.Modern) ? 2 : style;

    const x0 = C[start * 2] / 10, z0 = C[start * 2 + 1] / 10;
    const key = `${Math.floor(x0 / CHUNK)},${Math.floor(z0 / CHUNK)}`;
    let a = acc.get(key);
    if (!a) {
      a = { p: new F32(), nrm: new F32(), col: new U8(), fac: new F32(), idx: new U32(), minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9 };
      acc.set(key, a);
    }
    const A = a;
    const v = (x: number, y: number, z: number, nx: number, ny: number, nz: number, c: [number, number, number], fx: number, fy: number, fz: number, fw: number) => {
      A.p.p3(x, y, z); A.nrm.p3(nx, ny, nz); A.col.push3(c); A.fac.p4(fx, fy, fz, fw);
      if (x < A.minX) A.minX = x; if (x > A.maxX) A.maxX = x;
      if (z < A.minZ) A.minZ = z; if (z > A.maxZ) A.maxZ = z;
      return A.p.n / 3 - 1;
    };
    // a planar quad, wound to face its normal
    const quad = (p: number[][], n: [number, number, number], c: [number, number, number], f: number[][], fw: number) => {
      const ids = p.map((q, k) => v(q[0], q[1], q[2], n[0], n[1], n[2], c, f[k][0], f[k][1], f[k][2], fw));
      const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
      const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
      if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) A.idx.quad(ids[0], ids[1], ids[2], ids[3]);
      else A.idx.quad(ids[0], ids[3], ids[2], ids[1]);
      tris += 2;
    };

    // rings (outer first), with their outward sign
    const rings: Ring[] = [];
    const signs: number[] = [];
    {
      let s = start;
      for (const len of [outerLen, ...holeLens]) {
        const rr: Ring = { x: [], z: [] };
        for (let k = 0; k < len; k++) { rr.x.push(C[(s + k) * 2] / 10); rr.z.push(C[(s + k) * 2 + 1] / 10); }
        let sign = signedArea(rr) > 0 ? 1 : -1;
        if (rings.length > 0) sign = -sign;
        rings.push(rr); signs.push(sign);
        s += len;
      }
    }
    // a part inside an outline that is still drawn sits 8 cm inside it: no coplanar walls, no z-fighting
    if (B.kind[bi] & 32) for (let ri = 0; ri < rings.length; ri++) rings[ri] = offsetRing(rings[ri], signs[ri], -0.08);
    // roofs on posts (building=roof): a slab with its fascia, on the columns and beams that hold it up
    // (src/city/canopies.ts), as the redesign's builder draws them
    if ((B.kind[bi] & 7) === 5) {
      const cap = (rs: Ring[], y: (x: number, z: number) => number, up: boolean, c: [number, number, number], fw: number, fc: (x: number, z: number) => [number, number, number]) => {
        const flat: number[] = [], holesIdx: number[] = [];
        for (let ri = 0; ri < rs.length; ri++) {
          if (ri > 0) holesIdx.push(flat.length / 2);
          for (let k = 0; k < rs[ri].x.length; k++) flat.push(rs[ri].x[k], rs[ri].z[k]);
        }
        const t = earcut(flat, holesIdx, 2), base = A.p.n / 3;
        for (let k = 0; k < flat.length / 2; k++) { const q = fc(flat[k * 2], flat[k * 2 + 1]); v(flat[k * 2], y(flat[k * 2], flat[k * 2 + 1]), flat[k * 2 + 1], 0, up ? 1 : -1, 0, c, q[0], q[1], q[2], fw); }
        if (up) pushUp(A.idx, t, flat, base);
        else for (let k = 0; k < t.length; k += 3) {
          const t0 = t[k], t1 = t[k + 1], t2 = t[k + 2];
          const e = (flat[t1 * 2 + 1] - flat[t0 * 2 + 1]) * (flat[t2 * 2] - flat[t0 * 2]) - (flat[t1 * 2] - flat[t0 * 2]) * (flat[t2 * 2 + 1] - flat[t0 * 2 + 1]);
          if (e > 0) A.idx.p3(base + t0, base + t2, base + t1); else A.idx.p3(base + t0, base + t1, base + t2);
        }
        return t.length / 3;
      };
      const canopy: [number, number, number] = [150, 152, 150];
      const st = slabStructures(f).map.get(bi) ?? null;
      tris += emitSlab(v, (p0, p1, p2) => A.idx.p3(p0, p1, p2), cap, offsetRing, rings, signs, h, h - SLAB, st, { top: canopy, soffit: [176, 174, 168], frame: STONE_DARK, fwTop: 23, fwSoffit: 30, fwFrame: 30 }, true, undefined, (canopyProfiles(f).get(bi) ?? 0) as Profile);
      continue;
    }

    // ---- walls: each wall gets a whole number of bays; u runs left→right seen from outside
    const corniceH = tall || h < 6 ? 0 : 0.55;
    const wallTop = h - corniceH;
    // (a house a street runs through at street level, src/city/passages.ts: its walls open over the passage's mouths)
    const floors = mh === 0 ? passageFloors(f).get(bi) : undefined;
    const pass = floors ? passageShape(floors, rings) : null;
    const passH = floors ? passageHeight({ groundH: 0, floors: 0, floorH: 0 }, wallTop, Math.max(...floors.map((q) => q.clear))) : 0;
    for (let ri = 0; ri < rings.length; ri++) {
      const rr = rings[ri], sign = signs[ri], n = rr.x.length;
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n;
        const ax = rr.x[k], az = rr.z[k], bx = rr.x[j], bz = rr.z[j];
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        const nx = (sign * dz) / len, nz = (-sign * dx) / len;
        const bays = Math.max(1, Math.round(len / BAY));
        // texture +u = cross(up, n) = (nz, -nx); orient the bay coordinate to match
        const forward = (dx * nz - dz * nx) > 0;
        const ua = forward ? 0 : bays, ub = forward ? bays : 0;
        const mouths = pass?.mouths.get(`${ri},${k}`);
        if (mouths) {
          for (const [s0, s1, open] of wallRuns(len, mouths)) {
            const t0 = s0 / len, t1 = s1 / len, y0 = open ? passH : mh, u0 = ua + (ub - ua) * t0, u1 = ua + (ub - ua) * t1;
            quad([[ax + dx * t0, y0, az + dz * t0], [ax + dx * t1, y0, az + dz * t1], [ax + dx * t1, wallTop, az + dz * t1], [ax + dx * t0, wallTop, az + dz * t0]], [nx, 0, nz], wall,
              [[u0, y0, h], [u1, y0, h], [u1, wallTop, h], [u0, wallTop, h]], frontStyle);
          }
        } else quad([[ax, mh, az], [bx, mh, bz], [bx, wallTop, bz], [ax, wallTop, az]], [nx, 0, nz], wall,
          [[ua, mh, h], [ub, mh, h], [ub, wallTop, h], [ua, wallTop, h]], frontStyle);
        if (corniceH > 0) {
          // stone cornice: overhanging band with a soffit, catches the low sun beautifully
          const o = 0.38;
          const cax = ax + nx * o, caz = az + nz * o, cbx = bx + nx * o, cbz = bz + nz * o;
          quad([[cax, wallTop, caz], [cbx, wallTop, cbz], [cbx, h, cbz], [cax, h, caz]], [nx, 0, nz], STONE, [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], 30);
          quad([[ax, wallTop, az], [bx, wallTop, bz], [cbx, wallTop, cbz], [cax, wallTop, caz]], [0, -1, 0], STONE_DARK, [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], 30);
        }
      }
    }
    // the passage through the house: its sides and ceiling in the house's colour, the light the passage leaves them
    // falling off toward its middle, and a stone surround at each mouth (src/city/passages.ts)
    if (pass) {
      const k = (c: readonly number[], f: number): [number, number, number] => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];
      // (this look's fronts are its facade sheet over the house's colour, paler than the colour itself: the sides take
      // the colour half way to its pale stone, and the passage's light falls off more gently. A house of brick or red
      // render frames its mouths in that colour, a shade darker, not in the pale stone)
      const pale = [wall[0] + (STONE[0] - wall[0]) * 0.5, wall[1] + (STONE[1] - wall[1]) * 0.5, wall[2] + (STONE[2] - wall[2]) * 0.5];
      const frameCol = wall[0] > wall[2] * 1.5 && wall[1] < wall[0] * 0.72 ? k(pale, 0.86) : STONE;
      for (const pc of passagePieces(pass, passH, wallTop, style !== 3)) {
        const base = pc.part === 'stone' ? frameCol : pc.part === 'ceiling' ? k(pale, 0.74) : k(pale, 0.92);
        const ids = pc.p.map((q, i) => v(q[0], q[1], q[2], pc.n[0], pc.n[1], pc.n[2], k(base, 1 - (1 - pc.occ[i]) * 0.6), 0, 0, 0, 30));
        const [p0, p1, p2] = pc.p, e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        const f = (e1[1] * e2[2] - e1[2] * e2[1]) * pc.n[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * pc.n[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * pc.n[2] >= 0;
        if (ids.length === 4) { if (f) A.idx.quad(ids[0], ids[1], ids[2], ids[3]); else A.idx.quad(ids[0], ids[3], ids[2], ids[1]); tris += 2; }
        else { if (f) A.idx.p3(ids[0], ids[1], ids[2]); else A.idx.p3(ids[0], ids[2], ids[1]); tris++; }
      }
    }

    // ---- roof
    const seed = rand(bi * 31 + 1);
    const tileCol = TERRACOTTA[Math.floor(rand(bi * 5 + 3) * TERRACOTTA.length)];
    let area = Math.abs(signedArea(rings[0]));
    let perim = 0;
    for (let ri = 0; ri < rings.length; ri++) {
      if (ri > 0) area -= Math.abs(signedArea(rings[ri]));
      const rr = rings[ri];
      for (let k = 0, n = rr.x.length; k < n; k++) { const j = (k + 1) % n; perim += Math.hypot(rr.x[j] - rr.x[k], rr.z[j] - rr.z[k]); }
    }
    const thickness = (2 * area) / Math.max(perim, 1);
    // slender towers and pinnacles (the Duomo's forest of spires, bell towers) get a pointed spire
    const slender = spireLike;
    if (slender) {
      const apex = h + Math.min(14, Math.max(2.5, Math.sqrt(area) * 1.7));
      let cx = 0, cz = 0;
      const o = rings[0];
      for (let k = 0; k < o.x.length; k++) { cx += o.x[k]; cz += o.z[k]; }
      cx /= o.x.length; cz /= o.x.length;
      for (let k = 0, n = o.x.length; k < n; k++) {
        const j = (k + 1) % n;
        const ax = o.x[k], az = o.z[k], bx = o.x[j], bz = o.z[j];
        // face normal of the triangle (a, b, apex), oriented outward
        const e1 = [bx - ax, 0, bz - az], e2 = [cx - ax, apex - h, cz - az];
        let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
        const out = (ax + bx) / 2 - cx, outz = (az + bz) / 2 - cz;
        // (a, b, apex) faces outward when its geometric normal points away from the axis
        const facesOut = nx * out + nz * outz > 0;
        if (!facesOut) { nx = -nx; ny = -ny; nz = -nz; }
        const l = Math.hypot(nx, ny, nz) || 1;
        const ia = v(ax, h, az, nx / l, ny / l, nz / l, LANDMARK_WALL, 0, 0, 0, 30);
        const ib = v(bx, h, bz, nx / l, ny / l, nz / l, LANDMARK_WALL, 0, 0, 0, 30);
        const ic = v(cx, apex, cz, nx / l, ny / l, nz / l, LANDMARK_WALL, 0, 0, 0, 30);
        if (facesOut) A.idx.p3(ia, ib, ic); else A.idx.p3(ia, ic, ib);
        tris++;
      }
      continue;
    }
    // (flag 64: the map says the roof is flat, tools/build-map.mjs)
    const wantPitch = !tall && !isPart && !(B.kind[bi] & 64) && h >= 6 && style !== 2 && !(sacred && h > 30) && thickness > 2.2 && rand(bi + 41) < 0.92;
    const overhang = corniceH > 0 ? 0.38 : 0;
    const eaves = rings.map((rr, ri) => offsetRing(rr, signs[ri], overhang));
    let roofDone = false;
    // try progressively shallower insets before giving up on a pitched roof
    let depth = 0;
    let inset: Ring[] = [];
    if (wantPitch) {
      for (const k of [0.42, 0.28, 0.16]) {
        const d = Math.min(5.5, thickness * k);
        if (d < 0.9) break;
        const ins = rings.map((rr, ri) => offsetRing(rr, signs[ri], -d));
        if (!ringsTangle(ins) && ins.every((rr, ri) => Math.sign(signedArea(rr)) === Math.sign(signedArea(rings[ri])) && Math.abs(signedArea(rr)) > 1)) { depth = d; inset = ins; break; }
      }
    }
    if (depth > 0) {
      {
        const ridge = h + (depth + overhang) * 0.62;
        const mat = 10 + (rand(bi + 3) < 0.7 ? 0 : 1);
        for (let ri = 0; ri < rings.length; ri++) {
          const e = eaves[ri], t = inset[ri], n = e.x.length;
          let along = 0;
          for (let k = 0; k < n; k++) {
            const j = (k + 1) % n;
            const ex = e.x[j] - e.x[k], ez = e.z[j] - e.z[k];
            const len = Math.hypot(ex, ez);
            if (len < 0.05) continue;
            // slope normal: up + outward
            const ox = (signs[ri] * ez) / len, oz = (-signs[ri] * ex) / len;
            const run = depth + overhang, rise = ridge - h;
            const sl = Math.hypot(run, rise);
            const nrm: [number, number, number] = [(ox * rise) / sl, run / sl, (oz * rise) / sl];
            const up = sl;
            quad([[e.x[k], h, e.z[k]], [e.x[j], h, e.z[j]], [t.x[j], ridge, t.z[j]], [t.x[k], ridge, t.z[k]]], nrm, tileCol,
              [[along, 0, seed], [along + len, 0, seed], [along + len, up, seed], [along, up, seed]], mat);
            along += len;
          }
        }
        // flat terrace on top of the inset (courtyard blocks have one)
        const flat: number[] = [], holesIdx: number[] = [];
        for (let ri = 0; ri < inset.length; ri++) {
          if (ri > 0) holesIdx.push(flat.length / 2);
          for (let k = 0; k < inset[ri].x.length; k++) flat.push(inset[ri].x[k], inset[ri].z[k]);
        }
        const tri = earcut(flat, holesIdx, 2);
        const base = A.p.n / 3;
        for (let k = 0; k < flat.length / 2; k++) v(flat[k * 2], ridge, flat[k * 2 + 1], 0, 1, 0, tileCol, flat[k * 2], flat[k * 2 + 1], seed, mat);
        pushUp(A.idx, tri, flat, base);
        tris += tri.length / 3;
        pitched++;
        // chimney stacks along the ridge line
        const t0 = inset[0], nChim = 1 + Math.floor(rand(bi + 61) * Math.min(4, t0.x.length / 2));
        for (let c = 0; c < nChim; c++) {
          const k = Math.floor(rand(bi * 13 + c) * t0.x.length);
          const j = (k + 1) % t0.x.length, u = 0.2 + rand(bi * 17 + c) * 0.6;
          CHIM.p4(t0.x[k] + (t0.x[j] - t0.x[k]) * u, ridge - 0.35, t0.z[k] + (t0.z[j] - t0.z[k]) * u, 1.1 + rand(bi + c) * 1.1);
          CHIM.p4(Math.atan2(t0.z[j] - t0.z[k], t0.x[j] - t0.x[k]), 0, 0, 0);
        }
        roofDone = true;
      }
    }
    if (!roofDone) {
      // flat roof (gravel or metal) on the eave outline
      const flat: number[] = [], holesIdx: number[] = [];
      for (let ri = 0; ri < eaves.length; ri++) {
        if (ri > 0) holesIdx.push(flat.length / 2);
        for (let k = 0; k < eaves[ri].x.length; k++) flat.push(eaves[ri].x[k], eaves[ri].z[k]);
      }
      const tri = earcut(flat, holesIdx, 2);
      // historic fabric keeps terracotta even where a pitch can't be built; modern blocks, and a roof the map gives as
      // flat (kind flag 64), get gravel or metal
      const mat = sacred ? 23 : tall || style === 2 || isPart || B.kind[bi] & 64 ? (rand(bi + 19) < 0.7 ? 22 : 23) : 21;
      const base = A.p.n / 3;
      const roofTint = mat === 21 ? tileCol : FLAT_ROOFS[Math.floor(rand(bi + 9) * FLAT_ROOFS.length)];
      for (let k = 0; k < flat.length / 2; k++) v(flat[k * 2], h, flat[k * 2 + 1], 0, 1, 0, roofTint, flat[k * 2], flat[k * 2 + 1], seed, mat);
      pushUp(A.idx, tri, flat, base);
      tris += tri.length / 3;
    }
  }
  const chunks: BuildingChunk[] = [];
  for (const a of acc.values()) {
    const cx = (a.minX + a.maxX) / 2, cz = (a.minZ + a.maxZ) / 2;
    chunks.push({
      position: a.p.out(), normal: a.nrm.out(), color: a.col.out(), facade: a.fac.out(), index: a.idx.out(),
      center: [cx, cz], radius: Math.hypot(a.maxX - a.minX, a.maxZ - a.minZ) / 2 + 10,
    });
  }
  return { chunks, tris, pitched };
}

/** Pushes earcut triangles so they face +y. */
function pushUp(idx: U32, tri: number[], flat: number[], base: number) {
  for (let k = 0; k < tri.length; k += 3) {
    const t0 = tri[k], t1 = tri[k + 1], t2 = tri[k + 2];
    const e1x = flat[t1 * 2] - flat[t0 * 2], e1z = flat[t1 * 2 + 1] - flat[t0 * 2 + 1];
    const e2x = flat[t2 * 2] - flat[t0 * 2], e2z = flat[t2 * 2 + 1] - flat[t0 * 2 + 1];
    if (e1z * e2x - e1x * e2z > 0) idx.p3(base + t0, base + t1, base + t2);
    else idx.p3(base + t0, base + t2, base + t1);
  }
}

// ---------------- ground (single painter-ordered mesh) ----------------
function buildGround(f: CityFile, sim?: { st: Streets; sig: Signals; nb: number[][]; road: Surface }, decks = true) {
  const P = new F32(); // x,z
  const Col = new U8();
  const I = new U32();
  let SURF = 0;
  const Surf: number[] = [];
  const vert = (x: number, z: number, c: [number, number, number]) => { P.p2(x, z); Col.push3(c); Surf.push(SURF); return P.n / 2 - 1; };
  let deck: ReturnType<typeof deckTop> | null = null;

  const quad = (ax: number, az: number, bx: number, bz: number, w: number, c: [number, number, number], ext = 0) => {
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
    if (l < 0.01) return;
    const ux = dx / l, uz = dz / l;
    const ox = -uz * w / 2, oz = ux * w / 2;
    const sx = ax - ux * ext, sz = az - uz * ext, ex = bx + ux * ext, ez = bz + uz * ext;
    const i0 = vert(sx + ox, sz + oz, c), i1 = vert(ex + ox, ez + oz, c), i2 = vert(ex - ox, ez - oz, c), i3 = vert(sx - ox, sz - oz, c);
    I.quad(i0, i1, i2, i3);
  };
  const disc = (x: number, z: number, r: number, c: [number, number, number], seg = 12) => {
    const ci = vert(x, z, c);
    const first = P.n / 2;
    for (let k = 0; k < seg; k++) { const t = (k / seg) * Math.PI * 2; vert(x + Math.cos(t) * r, z + Math.sin(t) * r, c); }
    for (let k = 0; k < seg; k++) I.p3(ci, first + k, first + ((k + 1) % seg));
  };
  const polyline = (pts: number[], w: number, c: [number, number, number], joins = true) => {
    for (let k = 0; k + 3 < pts.length; k += 2) quad(pts[k], pts[k + 1], pts[k + 2], pts[k + 3], w, c);
    if (!joins) return;
    // round joins only where the line actually bends
    for (let k = 2; k + 2 < pts.length; k += 2) {
      const ax = pts[k] - pts[k - 2], az = pts[k + 1] - pts[k - 1], bx = pts[k + 2] - pts[k], bz = pts[k + 3] - pts[k + 1];
      const cos = (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz) || 1);
      if (cos < 0.985) disc(pts[k], pts[k + 1], w / 2, c, w > 4 ? 10 : 6);
    }
  };
  const polygon = (coords: number[], start: number, outerLen: number, holeLens: number[], c: [number, number, number]) => {
    let total = outerLen;
    const holes: number[] = [];
    for (const hl of holeLens) { holes.push(total); total += hl; }
    const flat = new Float64Array(total * 2);
    for (let k = 0; k < total * 2; k++) flat[k] = coords[start * 2 + k] / 10;
    const tri = earcut(flat, holes, 2);
    const base = P.n / 2;
    for (let k = 0; k < total; k++) vert(flat[k * 2], flat[k * 2 + 1], c);
    for (let k = 0; k < tri.length; k++) I.p1(base + tri[k]);
  };

  // 0) base slab
  const [bx0, by0, bx1, by1] = f.bounds.map((v) => v / 10);
  const pad = 2600;
  const b0 = vert(bx0 - pad, by0 - pad, G.ground), b1 = vert(bx1 + pad, by0 - pad, G.ground), b2 = vert(bx1 + pad, by1 + pad, G.ground), b3 = vert(bx0 - pad, by1 + pad, G.ground);
  I.quad(b0, b1, b2, b3);

  // 1) areas, in kind order so water sits above plazas, parks above parking
  const A = f.areas;
  const order = [3, 0, 4, 1, 5, 2];
  const polys: [number, number, number, number[]][] = [];
  {
    let idx = 0;
    for (let i = 0; i < A.rings.length; ) {
      const st = A.rings[i], ol = A.rings[i + 1], hc = A.rings[i + 2];
      polys.push([A.kind[idx++], st, ol, A.rings.slice(i + 3, i + 3 + hc)]);
      i += 3 + hc;
    }
  }
  const areaCol = [G.plaza, G.park, G.water, G.parking, G.pitch, G.garden];
  const areaSurf = [3, 2, 4, 3, 2, 2];
  for (const k of order) for (const [kind, st, ol, hl] of polys) if (kind === k) { SURF = areaSurf[kind]; polygon(A.coords, st, ol, hl, areaCol[kind]); }
  SURF = 0;

  // 2) paths (and canal ribbons, encoded with negative width)
  const Pt = f.paths;
  const waterLines: number[][] = [];
  for (let i = 0; i < Pt.length; ) {
    const w = Pt[i] / 10, n = Pt[i + 1];
    const pts: number[] = [];
    for (let k = 0; k < n * 2; k++) pts.push(Pt[i + 2 + k] / 10);
    i += 2 + n * 2;
    if (w < 0) { waterLines.push([-w, ...pts]); continue; }
    if (!f.footways) polyline(pts, w, w < 2.3 && w > 2.1 ? G.cycle : G.path);
  }
  SURF = 4;
  for (const [w, ...pts] of waterLines) polyline(pts, w, G.water);
  SURF = 5;
  // footpaths as one unioned network (no per-segment joins)
  if (f.footways) {
    const F = f.footways;
    for (let i = 0; i < F.rings.length; ) {
      const st0 = F.rings[i], ol = F.rings[i + 1], hc = F.rings[i + 2];
      polygon(F.coords, st0, ol, F.rings.slice(i + 3, i + 3 + hc), G.path);
      i += 3 + hc;
    }
  }

  // 3) roads: curbs then asphalt, wide classes painted last
  const N = f.graph.nodes;
  const R = f.graph.roads;
  type RR = { cls: number; w: number; flags: number; ids: number[] };
  const roads: RR[] = [];
  const degree = new Uint16Array(N.length / 2);
  const maxW = new Float32Array(N.length / 2);
  for (let i = 0; i < R.length; ) {
    const n = R[i + 4];
    const ids = R.slice(i + 5, i + 5 + n);
    const w = R[i + 1] / 10;
    // a road in a tunnel is driven but not drawn: no kerbs, markings or lamps over it; one on a deck is drawn with it
    if (R[i + 2] & (32 | 2048)) { i += 5 + n; continue; }
    roads.push({ cls: R[i], w, flags: R[i + 2], ids });
    for (let k = 0; k < ids.length; k++) {
      if (k > 0 && ids[k] !== ids[k - 1]) degree[ids[k]]++;
      if (k + 1 < ids.length && ids[k] !== ids[k + 1]) degree[ids[k]]++;
      if (w > maxW[ids[k]]) maxW[ids[k]] = w;
    }
    i += 5 + n;
  }
  // Street surface = the unioned, kerb-rounded polygons from the map pipeline (the car drives on these too).
  // Painter's order: pavement band, kerb line, asphalt.
  const polySet = (P: { coords: number[]; rings: number[] }, c: [number, number, number]) => {
    for (let i = 0; i < P.rings.length; ) {
      const st = P.rings[i], ol = P.rings[i + 1], hc = P.rings[i + 2];
      polygon(P.coords, st, ol, P.rings.slice(i + 3, i + 3 + hc), c);
      i += 3 + hc;
    }
  };
  SURF = 3;
  polySet(f.sidewalk, G.sidewalk);
  SURF = 0;
  // kerb: a strip straddling every asphalt edge; asphalt painted next hides the inner half.
  // Edges that lie on the 250 m tile seams are not real kerbs and are skipped.
  {
    const A = f.asphalt, C = A.coords;
    const onSeam = (a: number, b: number) =>
      (C[a * 2] === C[b * 2] && C[a * 2] % 2500 === 0) || (C[a * 2 + 1] === C[b * 2 + 1] && C[a * 2 + 1] % 2500 === 0);
    for (let i = 0; i < A.rings.length; ) {
      const st = A.rings[i], ol = A.rings[i + 1], hc = A.rings[i + 2];
      const lens = [ol, ...A.rings.slice(i + 3, i + 3 + hc)];
      i += 3 + hc;
      let s0 = st;
      for (const len of lens) {
        for (let k = 0; k < len; k++) {
          const a = s0 + k, b = s0 + ((k + 1) % len);
          if (onSeam(a, b)) continue;
          quad(C[a * 2] / 10, C[a * 2 + 1] / 10, C[b * 2] / 10, C[b * 2 + 1] / 10, 0.7, G.curb, 0.2);
        }
        s0 += len;
      }
    }
  }
  SURF = 1;
  polySet(f.asphalt, G.asphalt);
  // stone streets over the asphalt where OSM says so (6 setts, 7 cobbles, 8 slabs: patterned in the shader)
  const settRoad: { coords: number[]; rings: number[] } = { coords: [], rings: [] };
  if (f.surfaces) {
    const S = f.surfaces;
    let idx = 0;
    for (let i = 0; i < S.rings.length; ) {
      const st0 = S.rings[i], ol = S.rings[i + 1], hc = S.rings[i + 2];
      const holes = S.rings.slice(i + 3, i + 3 + hc);
      i += 3 + hc;
      const kind = S.kind[idx++];
      SURF = 5 + kind;
      polygon(S.coords, st0, ol, holes, kind === 1 ? G.sett : kind === 2 ? G.cobble : G.slab);
      if (kind === 1) {
        const base = settRoad.coords.length / 2;
        let n = ol; for (const h of holes) n += h;
        for (let k = 0; k < n * 2; k++) settRoad.coords.push(S.coords[st0 * 2 + k]);
        settRoad.rings.push(base, ol, hc, ...holes);
      }
    }
  }
  SURF = 0;
  const nx = (id: number) => N[id * 2] / 10, nz = (id: number) => N[id * 2 + 1] / 10;
  void maxW;

  // 4) tram tracks, as Milan lays them: a band of porphyry setts the width of the track, two grooved
  // steel rails in it (1,445 mm gauge). Only where they actually run on street surface.
  // (a tile's build is handed the whole map's surface: the same raster, so a kerb is measured alike, ./mapTiles.ts)
  const road = sim?.road ?? new Surface({ coords: f.asphalt.coords, rings: f.asphalt.rings });
  // the same tracks the trams drive on (close-drawn pairs eased apart, src/sim/tracks.ts)
  const tramLines = tramLinesOf(f.trams);
  // each piece of track, continuous: a porphyry band with two grooved rails
  const segs = (pts: number[], fn: (ax: number, az: number, bx: number, bz: number, onRoad: boolean) => void) => {
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const ax = pts[k], az = pts[k + 1], bx = pts[k + 2], bz = pts[k + 3];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.01) continue;
      // split long pieces so the on/off-road test follows the street edge
      const n = Math.max(1, Math.ceil(l / 4));
      for (let j = 0; j < n; j++) {
        const x0 = ax + ((bx - ax) * j) / n, z0 = az + ((bz - az) * j) / n, x1 = ax + ((bx - ax) * (j + 1)) / n, z1 = az + ((bz - az) * (j + 1)) / n;
        fn(x0, z0, x1, z1, road.isRoad((x0 + x1) / 2, (z0 + z1) / 2));
      }
    }
  };
  const offset = (ax: number, az: number, bx: number, bz: number, off: number) => {
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const ox = (-(bz - az) / l) * off, oz = ((bx - ax) / l) * off;
    return [ax + ox, az + oz, bx + ox, bz + oz] as const;
  };
  // the track bed is one continuous porphyry corridor, as Milan lays it, whether the track runs in the street,
  // on a reserved median or across a square: never stubs that stop at the kerbs, never rails on bare pavement
  SURF = 6;
  for (const pts of tramLines) segs(pts, (ax, az, bx, bz) => quad(ax, az, bx, bz, 2.7, G.sett, 0.4));
  SURF = 0;
  for (const pts of tramLines) for (const off of [-0.7225, 0.7225]) segs(pts, (ax, az, bx, bz) => {
    // a thin dark groove on the gauge side, the polished rail head beside it
    quad(...offset(ax, az, bx, bz, off + (off > 0 ? -0.03 : 0.03)), 0.045, G.groove, 0.05);
    quad(...offset(ax, az, bx, bz, off + (off > 0 ? 0.025 : -0.025)), 0.06, G.steel, 0.05);
  });
  // granite wheel strips (trottatoie) along porphyry streets without trams: two per lane, under the wheels. Only
  // along a stone street, block by block: a run of 25 m or more with setts under every metre, no more setts either side
  // (a square's paving), that goes on to a junction, a track or the end of the street at both ends. Never a stub on a paved table
  // or a patch in the middle of a block (where a short one crosses an asphalt street the road layer carries the lane
  // lines over), and they stop short of real junctions
  if (settRoad.rings.length) {
    const sett = new Surface(settRoad);
    const TC = new Set<number>();
    const tk = (x: number, z: number) => (Math.floor(x / 9) + 4000) * 8000 + Math.floor(z / 9) + 4000;
    for (const pts of tramLines) for (let k = 0; k + 1 < pts.length; k += 2) TC.add(tk(pts[k], pts[k + 1]));
    const tramNear = (x: number, z: number) => {
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (TC.has(tk(x + i * 9, z + j * 9))) return true;
      return false;
    };
    const RUN = 25, STEP = 1;
    SURF = 8;
    for (const r of roads) {
      if (r.cls > 5) continue;
      const lanes: number[] = r.flags & 3 ? [0] : [-r.w / 4, r.w / 4];
      // (the street's pieces, and how far along the street each starts)
      const P: { ax: number; az: number; ux: number; uz: number; l: number; at: number }[] = [];
      let at = 0;
      for (let k = 0; k + 1 < r.ids.length; k++) {
        const a = r.ids[k], b = r.ids[k + 1];
        const ax = N[a * 2] / 10, az = N[a * 2 + 1] / 10, bx = N[b * 2] / 10, bz = N[b * 2 + 1] / 10, l = Math.hypot(bx - ax, bz - az);
        if (l < 0.05) continue;
        P.push({ ax, az, ux: (bx - ax) / l, uz: (bz - az) / l, l, at });
        at += l;
      }
      if (at < RUN) continue;
      // (the junctions along it: 9 m clear of each)
      const jn: number[] = [];
      {
        let d = 0;
        for (let k = 0; k < r.ids.length; k++) {
          if (k > 0) d += Math.hypot(N[r.ids[k] * 2] - N[r.ids[k - 1] * 2], N[r.ids[k] * 2 + 1] - N[r.ids[k - 1] * 2 + 1]) / 10;
          if (degree[r.ids[k]] >= 3) jn.push(d);
        }
      }
      for (const lane of lanes) for (const wheel of [-0.78, 0.78]) {
        const o = lane + wheel;
        // samples along: piece, distance into it, on setts (off: no setts there, or a square's)
        const S: { p: number; s: number; ok: boolean; off: boolean }[] = [];
        for (let p = 0; p < P.length; p++) {
          const q = P[p], n = Math.max(1, Math.round(q.l / STEP));
          for (let i = p === 0 ? 0 : 1; i <= n; i++) {
            const s0 = (q.l * i) / n, x = q.ax + q.ux * s0 - q.uz * o, z = q.az + q.uz * s0 + q.ux * o;
            const cx = q.ax + q.ux * s0, cz = q.az + q.uz * s0, side = r.w / 2 + 3;
            // (a square's paving, setts on either side past the street's own width, is no stone street)
            const square = sett.isRoad(cx - q.uz * side, cz + q.ux * side) || sett.isRoad(cx + q.uz * side, cz - q.ux * side);
            const off = square || !sett.isRoad(x, z);
            const ok = !off && !tramNear(cx, cz) && !jn.some((d) => Math.abs(d - (q.at + s0)) < 9);
            S.push({ p, s: s0, ok, off });
          }
        }
        for (let i = 0; i < S.length; ) {
          if (!S[i].ok) { i++; continue; }
          let e = i;
          while (e + 1 < S.length && S[e + 1].ok) e++;
          const len = P[S[e].p].at + S[e].s - (P[S[i].p].at + S[i].s);
          if (len >= RUN && !(i > 0 && S[i - 1].off) && !(e + 1 < S.length && S[e + 1].off)) {
            // one quad a piece of the street, run end to run end
            for (let p = S[i].p; p <= S[e].p; p++) {
              const q = P[p], s0 = p === S[i].p ? S[i].s : 0, s1 = p === S[e].p ? S[e].s : q.l;
              if (s1 - s0 < 0.05) continue;
              const x0 = q.ax + q.ux * s0 - q.uz * o, z0 = q.az + q.uz * s0 + q.ux * o, x1 = q.ax + q.ux * s1 - q.uz * o, z1 = q.az + q.uz * s1 + q.ux * o;
              quad(x0, z0, x1, z1, 0.55, G.trott, p === S[i].p && p === S[e].p ? 0 : 0.3);
            }
          }
          i = e + 1;
        }
      }
    }
    SURF = 0;
  }

  let dashes = 0, zebras = 0;

  // 6) stop lines and zebra crossings by rule, measured against the real road surface
  // (a tile's build is handed the whole map's streets and lights, made once: ./mapTiles.ts)
  const st = sim?.st ?? new Streets(f.graph);
  const sig = sim?.sig ?? new Signals(st, f.furniture, road);
  const nb = sim?.nb ?? neighbours(st);
  // ---- rules for anything painted across the road
  const junctionNodes: number[] = [];
  for (let v = 0; v < st.count; v++) if (nb[v].length >= 3) junctionNodes.push(v);
  const JG = new Map<number, number[]>();
  const jk = (x: number, y: number) => (Math.floor(x / 30) + 500) * 1000 + Math.floor(y / 30) + 500;
  for (const v of junctionNodes) { const k = jk(st.x[v], st.y[v]); if (!JG.has(k)) JG.set(k, []); JG.get(k)!.push(v); }
  const nearJunction = (x: number, y: number, r: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const c = JG.get(jk(x + i * 30, y + j * 30));
      if (c) for (const v of c) if (Math.hypot(st.x[v] - x, st.y[v] - y) < r) return true;
    }
    return false;
  };
  const across = (x: number, y: number, dx: number, dy: number) => {
    const rx = -dy, ry = dx;
    return { right: kerbDistance(road, x, y, rx, ry, 25), left: kerbDistance(road, x, y, -rx, -ry, 25) };
  };
  /** cross-section here, but only on a straight, uniform piece of street (not a junction box or a flare) */
  const uniform = (x: number, y: number, dx: number, dy: number) => {
    const a = across(x, y, dx, dy), b = across(x + dx * 2.2, y + dy * 2.2, dx, dy), c = across(x - dx * 2.2, y - dy * 2.2, dx, dy);
    const w = a.right + a.left;
    return Math.abs(w - (b.right + b.left)) < 1.2 && Math.abs(w - (c.right + c.left)) < 1.2 ? a : null;
  };
  const placed: number[] = []; // centres of everything painted across the road
  const clear = (x: number, y: number, d: number) => {
    for (let k = 0; k < placed.length; k += 2) if (Math.hypot(placed[k] - x, placed[k + 1] - y) < d) return false;
    return true;
  };
  const nominalOf = (a: number, b: number) => { const rd = st.roadBetween(a, b); return rd >= 0 ? st.roadWidth[rd] : 7; };
  // zebra (rule 5): kerb to kerb, stripes along the traffic, on a uniform street section outside junction boxes
  const zebra = (x: number, y: number, dx: number, dy: number, nominal: number) => {
    const s = uniform(x, y, dx, dy);
    if (!s || s.right < 1 || s.left < 1) return false;
    const w = s.right + s.left;
    if (w > nominal * 1.3 + 2.5 || nearJunction(x, y, w / 2 + 1.5) || !clear(x, y, 7)) return false;
    const rx = -dy, ry = dx;
    for (let o = -s.left + 0.6; o <= s.right - 0.6; o += 1.0) {
      const sx = x + rx * o, sy = y + ry * o;
      quad(sx - dx * 1.5, sy - dy * 1.5, sx + dx * 1.5, sy + dy * 1.5, 0.5, G.zebra);
    }
    placed.push(x, y);
    zebras++;
    return true;
  };
  // stop line (rule 4): only on a real approach (not an internal link of a junction complex), on a uniform section
  const stopLine = (mo: Mouth) => {
    const len = Math.hypot(st.x[mo.j] - st.x[mo.m], st.y[mo.j] - st.y[mo.m]);
    if (len < 12 || nb[mo.m].length >= 3 && len < 25) return;
    const nominal = nominalOf(mo.m, mo.j);
    // measured at the mouth itself: the right kerb must be a normal lane-width away (not the junction box)
    const s = across(mo.x, mo.y, mo.dx, mo.dy);
    if (s.right > nominal * 0.75 + 1 || s.left > nominal * 1.5 + 2 || !clear(mo.x, mo.y, 2.5)) return;
    const rx = -mo.dy, ry = mo.dx;
    const from = mo.oneway ? -s.left + 0.3 : 0.15, to = s.right - 0.3;
    if (to - from < 1) return;
    quad(mo.x + rx * from, mo.y + ry * from, mo.x + rx * to, mo.y + ry * to, 0.45, G.mark);
  };
  // a zebra for an approach: just inside the stop line, or else just behind it
  const approachZebra = (mo: Mouth) => {
    const nominal = nominalOf(mo.m, mo.j);
    const len = Math.hypot(st.x[mo.j] - st.x[mo.m], st.y[mo.j] - st.y[mo.m]);
    for (const t of [mo.t - 3.2, mo.t + 3.0, mo.t - 1.5, mo.t + 5.5, mo.t + 8.0]) {
      if (t < 2 || t > len - 2) continue;
      if (zebra(st.x[mo.j] - mo.dx * t, st.y[mo.j] - mo.dy * t, mo.dx, mo.dy, nominal)) return true;
    }
    return false;
  };
  const done = new Set<string>();
  for (const a of sig.approaches) { stopLine(a); if (approachZebra(a)) done.add(`${a.m}>${a.j}`); }
  for (const a of sig.stopApproaches.values()) stopLine(a);
  // OSM crossings: near a junction they become that approach's crossing; mid-block ones stay where mapped
  const Fc = f.furniture.crossings;
  for (let i = 0; i < Fc.length; i += 2) {
    const n = Fc[i];
    if (nb[n].length === 0 || nb[n].length > 2) continue;
    let j = -1, m = -1;
    for (const first of nb[n]) {
      let prev = n, cur = first, dist = Math.hypot(st.x[cur] - st.x[n], st.y[cur] - st.y[n]);
      for (let hop = 0; hop < 6 && dist < 25; hop++) {
        if (nb[cur].length >= 3) { j = cur; m = prev; break; }
        const nxt = nb[cur].find((w) => w !== prev);
        if (nxt === undefined) break;
        dist += Math.hypot(st.x[nxt] - st.x[cur], st.y[nxt] - st.y[cur]);
        prev = cur; cur = nxt;
      }
      if (j >= 0) break;
    }
    if (j >= 0) {
      const key = `${m}>${j}`;
      if (done.has(key)) continue;
      done.add(key);
      approachZebra(sig.mouthOf(m, j));
      continue;
    }
    const a = nb[n][0], b = nb[n][1] ?? n;
    let dx = st.x[b] - st.x[a], dz = st.y[b] - st.y[a];
    const l = Math.hypot(dx, dz) || 1;
    zebra(st.x[n], st.y[n], dx / l, dz / l, nominalOf(a, n));
  }
  // centre dashes (two-way streets ≥ 6 m): only on uniform sections, never inside a junction box,
  // and kept clear of anything already painted across the road
  for (const r of roads) {
    if (r.cls > 4 || r.w < 6 || (r.flags & 3)) continue;
    for (let k = 0; k + 1 < r.ids.length; k++) {
      const a = r.ids[k], b = r.ids[k + 1];
      const ax = nx(a), az = nz(a), bx = nx(b), bz = nz(b);
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 8) continue;
      const ux = (bx - ax) / l, uz = (bz - az) / l;
      for (let t = 2; t + 3.5 < l - 2; t += 7.5) {
        const mx = ax + ux * (t + 1.75), mz = az + uz * (t + 1.75);
        if (nearJunction(mx, mz, r.w * 0.8 + 6) || !uniform(mx, mz, ux, uz) || !clear(mx, mz, 4.5)) continue;
        quad(ax + ux * t, az + uz * t, ax + ux * (t + 3.5), az + uz * (t + 3.5), 0.16, G.mark);
        dashes++;
      }
    }
  }
  void degree;
  // the decks' top (each vertex at the deck's height): not in the ground, which is paint laid in order without depth,
  // but handed over on its own and drawn with the street's material over everything under it
  if (decks && f.asphalt.deck?.rings.length) deck = deckTop(f.asphalt.deck, new Decks(f.graph), f.asphalt.deckSide, 4, f.asphalt.deckWalk, f.asphalt.deckCycle);
  const xz = P.out();
  const xyz = new Float32Array((xz.length / 2) * 3);
  for (let k = 0, j = 0; k < xz.length; k += 2, j += 3) { xyz[j] = xz[k]; xyz[j + 2] = xz[k + 1]; }
  return { ground: { position: xyz, color: Col.out(), index: I.out(), surf: Uint8Array.from(Surf) } as GroundBuffers, dashes, zebras, deck };
}

// ---------------- contact shadow skirts around every footprint ----------------
function buildSkirts(f: CityFile): SkirtBuffers {
  const P = new F32(), A: number[] = [], I = new U32();
  const B = f.buildings, C = B.coords;
  const replaced = replacedBuildings(f);
  let bi = 0;
  for (let i = 0; i < B.rings.length; bi++) {
    const start = B.rings[i], outerLen = B.rings[i + 1], hc = B.rings[i + 2];
    const holeLens = B.rings.slice(i + 3, i + 3 + hc);
    i += 3 + hc;
    if (B.minHeight[bi] > 0 || replaced.has(bi) || outerLen < 3) continue; // floating parts don't touch the street
    const h = B.height[bi] / 10;
    const reach = Math.min(4.5, 1.6 + h * 0.06);
    const strength = Math.min(70, 34 + h * 1.0);
    const rings: [number, number, boolean][] = [[start, outerLen, false]];
    let s = start + outerLen;
    for (const hl of holeLens) { rings.push([s, hl, true]); s += hl; }
    for (const [rs, rl, hole] of rings) {
      let area = 0;
      for (let k = 0; k < rl; k++) {
        const j = (k + 1) % rl;
        area += C[(rs + k) * 2] * C[(rs + j) * 2 + 1] - C[(rs + j) * 2] * C[(rs + k) * 2 + 1];
      }
      let sign = area > 0 ? 1 : -1;
      if (hole) sign = -sign;
      const base = P.n / 3;
      for (let k = 0; k < rl; k++) {
        const pk = (k + rl - 1) % rl, nk = (k + 1) % rl;
        const x = C[(rs + k) * 2] / 10, z = C[(rs + k) * 2 + 1] / 10;
        const px = C[(rs + pk) * 2] / 10, pz = C[(rs + pk) * 2 + 1] / 10;
        const nx = C[(rs + nk) * 2] / 10, nz = C[(rs + nk) * 2 + 1] / 10;
        // outward normals of the two edges meeting here (same rule as the walls), averaged
        const ex1 = x - px, ez1 = z - pz, ex2 = nx - x, ez2 = nz - z;
        const l1 = Math.hypot(ex1, ez1) || 1, l2 = Math.hypot(ex2, ez2) || 1;
        let ox = (sign * ez1) / l1 + (sign * ez2) / l2;
        let oz = (-sign * ex1) / l1 + (-sign * ex2) / l2;
        const lo = Math.hypot(ox, oz) || 1;
        const cos = Math.max(0.5, lo / 2);
        ox = (ox / lo) * (reach / cos); oz = (oz / lo) * (reach / cos);
        P.p3(x, 0, z); A.push(0, 0, 0, strength);
        P.p3(x + ox, 0, z + oz); A.push(0, 0, 0, 0);
      }
      for (let k = 0; k < rl; k++) {
        const a = base + k * 2, b = base + ((k + 1) % rl) * 2;
        I.quad(a, b, b + 1, a + 1);
      }
    }
  }
  return { position: P.out(), alpha: Uint8Array.from(A), index: I.out() };
}

// ---------------- trees: mapped trees + scatter inside parks ----------------
// Every tree obeys the placement rules (src/city/placement.ts): its foot off the roadway, the footpaths and the
// houses; its crown, as the Forest draws it (its kind, turn and stretch follow from the tint, as in props.ts), clear
// of every wall standing at its height: nudged away from the wall, then grown smaller, or not planted.
function buildTrees(f: CityFile, whole?: Surface): { trees: Float32Array; street: number; stats: Record<string, number> } {
  const road = whole ?? new Surface({ coords: f.asphalt.coords, rings: f.asphalt.rings });
  const paths = f.footways ? new Surface(f.footways) : null;
  const houses = new Footprints(withDecks(f.buildings, f.asphalt.deck, new Decks(f.graph), f.asphalt.deckSide));
  // trunks keep off the roads, the footpaths and the houses
  const blocked = withFootprints({ isRoad: (x: number, y: number) => road.isRoad(x, y) || (paths ? paths.isRoad(x, y) : false) }, houses);
  const out = new F32();
  // (counted apart: the mapped street trees, and the scatter in the parks)
  const stats = { treesMoved: 0, treesShrunk: 0, treesDropped: 0, mappedTrees: 0, mappedDropped: 0, parkDropped: 0 };
  const drop = (inPark: boolean) => { stats.treesDropped++; if (inPark) stats.parkDropped++; else stats.mappedDropped++; };
  const fit = (x: number, z: number, scale: number, tint: number, inPark: boolean, footOk: (x: number, z: number, s: number) => boolean) => {
    const got = fitTree(houses, FOREST_CROWNS[forestKind(inPark, tint)], x, z, scale, forestTurn(tint), forestStretch(tint), footOk);
    if (!got) { drop(inPark); return false; }
    if (got.moved > 0) stats.treesMoved++;
    if (got.shrunk) stats.treesShrunk++;
    out.p4(got.x, got.z, got.scale, tint);
    return true;
  };
  const T = f.trees;
  let street = 0;
  for (let i = 0; i < T.length; i += 2) {
    // (a tree whose tile is not in hand stands far off the map: src/city/mapTiles.ts)
    if (T[i] >= ABSENT) continue;
    const r = rand(i * 17 + 5);
    // trunks never stand on asphalt or in a house: nudge mapped trees onto the pavement or drop them
    stats.mappedTrees++;
    const spot = settle(blocked, T[i] / 10, T[i + 1] / 10, 0.8, 2.5);
    if (!spot) { drop(false); continue; }
    // (a mapped tree's size as measured from the air, where the map has it: its height against the median tree's)
    const seen = f.treeScale?.[i / 2];
    if (fit(spot[0], spot[1], seen ? seen / 100 : 0.75 + r * 0.6, rand(i * 3 + 1), false, (x, z) => offRoad(blocked, x, z, 0.8))) street++;
  }
  const A = f.areas;
  let idx = 0;
  const C = A.coords;
  for (let i = 0; i < A.rings.length; ) {
    const st = A.rings[i], ol = A.rings[i + 1], hc = A.rings[i + 2];
    const kind = A.kind[idx++];
    i += 3 + hc;
    if (kind !== 1 && kind !== 5) continue;
    let minX = 1e9, minZ = 1e9, maxX = -1e9, maxZ = -1e9;
    for (let k = 0; k < ol; k++) {
      const x = C[(st + k) * 2] / 10, z = C[(st + k) * 2 + 1] / 10;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const inArea = (px: number, pz: number) => {
      let c = false;
      for (let k = 0, j = ol - 1; k < ol; j = k++) {
        const xi = C[(st + k) * 2] / 10, zi = C[(st + k) * 2 + 1] / 10, xj = C[(st + j) * 2] / 10, zj = C[(st + j) * 2 + 1] / 10;
        if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) c = !c;
      }
      return c;
    };
    // park trees keep off the roads, the footpaths and the houses, and stay in their park
    const footOk = (px: number, pz: number, scale: number) => inArea(px, pz) && offRoad(road, px, pz, 2.5) && (!paths || offRoad(paths, px, pz, 1.4)) && houses.clear(px, pz, TREE_FOOT * scale);
    const spacing = kind === 5 ? 9 : 13;
    for (let x = minX; x < maxX; x += spacing) {
      for (let z = minZ; z < maxZ; z += spacing) {
        const s = rand(Math.floor(x * 13 + z * 7919));
        if (s < 0.32) continue;
        const px = x + (rand(Math.floor(x * 31 + z)) - 0.5) * spacing * 0.9;
        const pz = z + (rand(Math.floor(z * 37 + x)) - 0.5) * spacing * 0.9;
        const scale = 0.8 + s * 0.7;
        if (!inArea(px, pz) || !offRoad(road, px, pz, 2.5) || (paths && !offRoad(paths, px, pz, 1.4))) continue;
        // (a tree of the scatter whose foot falls in a house is not planted: the scatter has no place to keep)
        if (!houses.clear(px, pz, TREE_FOOT * scale)) { drop(true); continue; }
        fit(px, pz, scale, rand(Math.floor(px * 3 + pz)), true, footOk);
      }
    }
  }
  return { trees: out.out(), street, stats };
}

/** Footprint edges of the buildings (outer rings and courtyards), for clearance tests on the main thread. */
function wallSegments(f: CityFile) {
  const B = f.buildings, out: number[] = [];
  for (let i = 0; i < B.rings.length; ) {
    const start = B.rings[i], outerLen = B.rings[i + 1], hc = B.rings[i + 2];
    const lens = [outerLen, ...B.rings.slice(i + 3, i + 3 + hc)];
    i += 3 + hc;
    let o = start;
    for (const n of lens) {
      for (let k = 0; k < n; k++) {
        const a = (o + k) * 2, b = (o + ((k + 1) % n)) * 2;
        out.push(B.coords[a] / 10, B.coords[a + 1] / 10, B.coords[b] / 10, B.coords[b + 1] / 10);
      }
      o += n;
    }
  }
  return Float32Array.from(out);
}

// ?v=next keeps the worker (and the city file) alive after the build, to stream facade relief cell by cell
let kept: CityFile | null = null;
/** what a worker builds when the build is shared between three (`only` in the request): the pieces of one CityBuild */
export type BuildShare = 'buildings' | 'ground' | 'pavement' | 'trees';
/** the houses were built with the ridged roofs: their relief keeps the same eaves */
let keptRoofs = false;
/** a tiled build's streets and lights as the simulation has them, each part made when first asked for: over the whole
 *  map, once for all its tiles; or, for the start's piece (`local`), from the asphalt round it alone, which answers the
 *  same within it and costs a fraction (the whole map's are made after the start, for the tiles that follow) */
type Sims = { road?: Surface; ground?: { st: Streets; sig: Signals; nb: number[][]; road: Surface }; marks?: ReturnType<typeof simSignals> & { nb: number[][] } };
let sims: (Sims & { of: object }) | null = null;
function simsFor(f: CityFile, asphalt: CityFile['asphalt'], local = false) {
  const s: Sims = local ? {} : sims?.of === asphalt ? sims : (sims = { of: asphalt });
  const road = () => (s.road ??= new Surface({ coords: asphalt.coords, rings: asphalt.rings }));
  return {
    road,
    ground: () => (s.ground ??= (() => { const st = new Streets(f.graph); return { st, sig: new Signals(st, f.furniture, road()), nb: neighbours(st), road: road() }; })()),
    marks: () => (s.marks ??= (() => { const m = simSignals({ ...f, asphalt } as CityFile, tramLinesOf(f.trams)); return { ...m, nb: neighbours(m.st) }; })()),
  };
}
/** what a build is asked for: the classic request, or the settings of a tiled build (src/city/mapTiles.ts) */
interface BuildRequest { url?: string; next?: boolean; detail?: string; chunk?: number; world?: string[]; only?: BuildShare; tile?: number; roofs?: boolean; uses?: string | null }
/**
 * One share of the build (or all of it, `only` unset) from a city file: the whole map's, or one tile's put together
 * from the tiles in hand (`opt.tiled`). The buffers are made and split into the page's tiles as they always were.
 */
export async function buildShare(f: CityFile, req: BuildRequest, only: BuildShare | undefined, part: (name: string) => void,
  opt: { roofFile: Promise<ArrayBuffer | null> | null; baked?: Map<number, HipRoof | null> | null; tiled?: boolean; owns?: (x: number, z: number) => boolean; decks?: boolean; streetAll?: CityFile['asphalt']; streetLocal?: CityFile['asphalt']; near?: [number, number, number, number] }) {
  const next = req.next === true, does = (share: BuildShare) => !only || only === share;
  // (a tiled build's streets as the simulation has them: the whole map's, or for the start's piece the asphalt round it)
  const S = opt.streetLocal ? simsFor(f, opt.streetLocal, true) : opt.streetAll ? simsFor(f, opt.streetAll) : null;
  const roofFile = opt.roofFile;
  const build: Partial<CityBuild> = {};
  const transfer: Transferable[] = [];
  const stats: Record<string, number> = {};
  // (the flat layers, split into the page's tiles of `tile` m where they are built: src/city/tiles.ts)
  const tile = req.tile, tiles: Record<string, Tiles> = {};
  const keepTiles = (name: string, t: Tiles) => { tiles[name] = t; transfer.push(t.keys.buffer, t.start.buffer, t.index.buffer); if (t.box) transfer.push(t.box.buffer); };
  if (does('buildings')) {
    post({ type: 'progress', stage: 'Raising buildings', value: 0.35 });
    let nextChimneys: NextF32 | null = null;
    let built: { chunks: BuildingChunk[]; tris: number; pitched: number };
    if (next) {
      // (a tiled build keeps its tiles instead: the relief is built from them, src/city/mapTiles.ts)
      if (!opt.tiled) kept = f;
      nextChimneys = new NextF32();
      keptRoofs = !!req.roofs;
      // (a tiled build is handed the roofs of the tiles in hand, already read: src/city/mapTiles.ts)
      const file = roofFile ? await roofFile : null, baked = opt.baked !== undefined ? opt.baked : file ? unpackRoofs(file, roofKey(f, ROOF_MEASURES)) : null;
      // (without the file every roof is worked out here: on a desktop about thirty seconds before the first frame)
      if (req.roofs && !baked) console.warn(`roofs.bin ${file ? 'is for another map, other uses or older roof rules' : 'is missing'}: every ridged roof is worked out in the page, which holds the first frame back by tens of seconds. Bake it: npm run roofs`);
      stats.roofsKept = baked ? baked.size : 0;
      const b = buildBuildingsNext(f, nextChimneys, req.chunk, { roofs: req.roofs, baked, owns: opt.owns });
      built = b; build.detailCells = b.cells; build.occluders = b.occluders; build.passageCam = b.passages; build.stationNames = stationNames(f);
    } else built = buildBuildings(f);
    const { chunks, tris, pitched } = built;
    part('buildings');
    const chimneys = nextChimneys ? nextChimneys.out() : CHIM.out();
    const tp: number[] = [];
    for (const p of tramLinesOf(f.trams)) {
      for (let k = 0; k + 3 < p.length; k += 2) {
        const ax = p[k], az = p[k + 1], bx = p[k + 2], bz = p[k + 3];
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 3));
        for (let t = 0; t < steps; t++) tp.push(ax + ((bx - ax) * t) / steps, az + ((bz - az) * t) / steps);
      }
    }
    Object.assign(build, {
      buildings: chunks, chimneys, tramPts: Float32Array.from(tp),
      walls: next ? wallSegments(f) : undefined,
    } satisfies Partial<CityBuild>);
    Object.assign(stats, { buildings: f.buildings.height.length, pitchedRoofs: pitched, buildingTris: tris, chunks: chunks.length });
    transfer.push(chimneys.buffer);
    for (const c of chunks) { transfer.push(c.position.buffer, c.normal.buffer, c.color.buffer, c.facade.buffer, c.index.buffer); if (c.fac2) transfer.push(c.fac2.buffer); }
    if (build.occluders) transfer.push(build.occluders.buffer);
    if (build.passageCam) transfer.push(build.passageCam.walls.buffer, build.passageCam.rooms.buffer);
    part('walls, tram points');
  }
  // (the trees are a share of their own where the build is shared: the roofs took their place beside the houses)
  if (does('trees')) {
    if (only) post({ type: 'progress', stage: 'Planting trees', value: 0.88 });
    const { trees, street: streetTrees, stats: treeStats } = buildTrees(f, S?.road());
    Object.assign(build, { trees, streetTrees } satisfies Partial<CityBuild>);
    Object.assign(stats, { trees: trees.length / 4, ...treeStats });
    transfer.push(trees.buffer);
    part('trees');
  }
  let crossings: number[] = [];
  // (the kerb drops need the zebras, so with ?world=drops the pavements' worker lays the ground and its marks too, for itself)
  const sw = pavementSwitches(req.world ?? []);
  const groundHere = does('ground') || (only === 'pavement' && next && sw.drops);
  if (groundHere) {
    if (does('ground')) post({ type: 'progress', stage: 'Paving streets', value: 0.7 });
    const { ground, dashes, zebras, deck } = buildGround(f, S?.ground(), opt.decks !== false);
    const skirt = buildSkirts(f);
    part('ground and skirts');
    if (!only) post({ type: 'progress', stage: 'Planting trees', value: 0.88 });
    // (the ground buffers themselves are finished above and not written again: these read them)
    const roadMarks = next ? buildRoadMarks(f, ground, tramLinesOf(f.trams), S?.marks(), opt.near) : undefined;
    part('road marks');
    if (roadMarks) crossings = roadMarks.crossings;
    if (does('ground')) {
      if (next) ground.aux = groundAux(ground);
      part('ground aux');
      Object.assign(build, { ground, skirt, roadMarks } satisfies Partial<CityBuild>);
      Object.assign(stats, { groundTris: ground.index.length / 3, dashes, zebras });
      // the decks' edges, undersides, embankments, piers and railings (src/city/decks.ts): piers stand clear of the
      // street's surface and of the tram tracks under the deck
      // (the decks are one structure: a tiled build makes them once, against the whole map's asphalt)
      if (deck && f.asphalt.deck && opt.decks !== false) {
        const street = S ? S.road() : new Surface({ coords: f.asphalt.coords, rings: f.asphalt.rings });
        const tracks = tramLinesOf(f.trams);
        const clear = (x: number, z: number) => {
          for (let dx = -2; dx <= 2; dx += 2) for (let dz = -2; dz <= 2; dz += 2) if (street.isRoad(x + dx, z + dz)) return false;
          for (const l of tracks) for (let k = 0; k + 3 < l.length; k += 2) {
            const ax = l[k], az = l[k + 1], vx = l[k + 2] - ax, vz = l[k + 3] - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
            if (Math.hypot(ax + vx * t - x, az + vz * t - z) < 4) return false;
          }
          return true;
        };
        const { stats: ds, lamps: deckLamps, soffit, solids, ...decks } = deckStructure(f.asphalt.deck, new Decks(f.graph), deck, clear, f.asphalt.deckSide, f.asphalt.deckBays, f.asphalt.deckZebras);
        build.deckLamps = deckLamps;
        build.deckSoffit = soffit;
        build.deckSolids = solids;
        transfer.push(deckLamps.buffer, soffit.buffer, solids.buffer);
        // (the carriageway in the street's dark asphalt, the car park in a lighter grey, the footways in the pavement's
        // stone, the cycle track a light strip beside the carriageway, as in the aerial reference, a verge the parks' grass)
        const n = deck.position.length / 3, color = new Uint8Array(n * 3), surf = new Uint8Array(n);
        const COL = [G.asphalt, CAR_PARK, G.sidewalk, CYCLE_TRACK, G.park], SURFS = [1, 1, 3, 0, 2];
        for (let k = 0; k < n; k++) { color.set(COL[deck.kind[k]], k * 3); surf[k] = SURFS[deck.kind[k]]; }
        build.decks = decks;
        build.deckTop = { position: deck.position, index: deck.index, color, surf };
        stats.deckTris = decks.index.length / 3 + deck.index.length / 3;
        Object.assign(stats, { deckEdges: ds.edges, deckRailing: ds.railing, deckKerbs: ds.kerbs, deckPiers: ds.piers, deckAbutments: ds.abutments, deckSteep: ds.steep, deckSlabLamps: ds.lamps, deckBays: ds.bays, deckSoffitLights: ds.soffit });
        transfer.push(decks.position.buffer, decks.normal.buffer, decks.color.buffer, decks.index.buffer, deck.position.buffer, deck.index.buffer, color.buffer, surf.buffer);
      }
      transfer.push(ground.position.buffer, ground.color.buffer, ground.index.buffer, ground.surf.buffer, skirt.position.buffer, skirt.alpha.buffer, skirt.index.buffer);
      if (roadMarks) for (const m of [roadMarks.strip, roadMarks.paint]) transfer.push(m.position.buffer, m.uv.buffer, m.a.buffer, m.b.buffer, m.c.buffer, m.index.buffer);
      if (ground.aux) transfer.push(ground.aux.buffer);
      if (tile) {
        // (a tiled build: what lies past the map's tiles is the edge tile's, so the page draws one mesh there, not one
        // for each tile's square a wide stretch of water reaches out over)
        keepTiles('ground', byOverlap(ground.position, ground.index, tile, slabEnd(ground.position, ground.index), opt.tiled ? tileRange(f.bounds) : undefined));
        keepTiles('skirt', byCentroid(skirt.position, skirt.index, tile, true));
        if (roadMarks) for (const name of ['strip', 'paint'] as const) keepTiles(name, byCentroid(roadMarks[name].position, roadMarks[name].index, tile, true));
        part('tiles');
      }
    }
  }
  if (does('pavement') && next) {
    // (after the markings: the kerb drops where a zebra meets it)
    const pavement = buildPavement(f, tramLinesOf(f.trams), sw.drops ? crossings : [], sw, S?.road(), opt.streetAll);
    part('pavements and kerbs');
    build.pavement = pavement;
    for (const m of [pavement.pave, pavement.kerb]) transfer.push(m.position.buffer, m.normal.buffer, m.uv.buffer, m.kind.buffer, m.index.buffer);
    transfer.push(pavement.gutter.position.buffer, pavement.gutter.alpha.buffer, pavement.gutter.index.buffer);
    if (tile) {
      for (const name of ['pave', 'kerb', 'bed', 'bedDepth', 'bedApron', 'gutter'] as const) keepTiles(name, byCentroid(pavement[name].position, pavement[name].index, tile, true));
      part('tiles');
    }
  }
  if (Object.keys(tiles).length) build.tiles = tiles;
  build.stats = stats;
  // (a share is a piece of the build: the page puts them together, src/main.ts)
  return { build, transfer };
}

// ---------------- the tiled build (src/city/mapTiles.ts): the core and the tiles come from the page as they arrive,
// and the page asks for one tile at a time
/** the tiled build's settings (the first message), the tiles in hand, the uses read beside the map, the roofs in hand */
let tiled: (BuildRequest & { tiles: true }) | null = null;
let store: TileStore | null = null;
let usesOf: Promise<UsesFile | null> | null = null;
const roofsInHand = new Map<number, HipRoof | null>();
const textOf = (b: ArrayBuffer) => new TextDecoder().decode(b);
/** the uses, once read */
let usesIn: UsesFile | null = null;
const withUses = (f: CityFile) => {
  if (usesIn && store && usesIn.key === store.core.keys.uses && usesIn.use.length === store.core.counts.buildings * USE_STRIDE) { f.buildings.use = usesIn.use; (f as CityFile & { usesName?: string }).usesName = tiled!.uses!; }
  return f;
};
/** a relief cell's city file: the tiles in hand round it (a long building in the cell keeps its neighbours) */
let detailOf: { key: string; tiles: number; f: CityFile } | null = null;
function detailFile(key: string): CityFile {
  const [cx, cz] = key.split(',').map(Number), m = 1500;
  if (detailOf && detailOf.key === key && detailOf.tiles === store!.tiles.size) return detailOf.f;
  const f = withUses(store!.cityFor([cx * DETAIL_CELL * 10 - m, cz * DETAIL_CELL * 10 - m, (cx + 1) * DETAIL_CELL * 10 + m, (cz + 1) * DETAIL_CELL * 10 + m]));
  detailOf = { key, tiles: store!.tiles.size, f };
  return f;
}

/** what a tile's build lays its road paint in: the tile and 100 m round it (a zebra or a line beside the tile may keep
 *  another off it), in metres */
export const nearOf = (own: [number, number, number, number]): [number, number, number, number] => [own[0] - 100, own[1] - 100, own[2] + 100, own[3] + 100];
/** a set of tiles' share of a build made from them and the ground round them: what falls in the tiles, nothing else */
export function cutRegion(build: Partial<CityBuild>, tiles: readonly TileXY[], range: Range, first: boolean, transfer: Transferable[]): Partial<CityBuild> {
  const box: BoxM = unionOwn(tiles, range), outTiles: Record<string, Tiles> = {}, split = build.tiles ?? {};
  // (a split tile of the page's is the region's where it lies in one of its tiles, or past the map's edge beside one)
  const set = new Set(tiles.map(([i, j]) => tileKey(i, j)));
  const mine = (ti: number, tj: number) => { const [a, b] = clampTile(ti, tj, range); return set.has(tileKey(a, b)); };
  const out: Partial<CityBuild> = { stats: build.stats };
  const keep = (a: ArrayBufferView) => { transfer.push(a.buffer); return a; };
  const keepTiles = (name: string, t: Tiles) => { outTiles[name] = t; transfer.push(t.keys.buffer, t.start.buffer); if (t.box) transfer.push(t.box.buffer); };
  const meshOf = <M extends { position: Float32Array; index: Uint32Array }>(name: string, m: M, lead: boolean): M => {
    const c = cutMesh(m, split[name], mine, lead);
    for (const v of Object.values(c.mesh)) if (ArrayBuffer.isView(v)) transfer.push(v.buffer);
    keepTiles(name, c.tiles);
    return c.mesh;
  };
  if (build.buildings) {
    out.buildings = build.buildings.filter((c) => { const k = (c as BuildingChunk & { key?: [number, number] }).key; return !!k && mine(k[0], k[1]); });
    for (const c of out.buildings) { transfer.push(c.position.buffer, c.normal.buffer, c.color.buffer, c.facade.buffer, c.index.buffer); if (c.fac2) transfer.push(c.fac2.buffer); }
    // (eight numbers a chimney: x, y, z, height, its turn and three spare)
    out.chimneys = keep(cutPoints(build.chimneys!, 8, box, 0, 2)) as Float32Array;
    out.tramPts = keep(cutPoints(build.tramPts!, 2, box)) as Float32Array;
    if (build.walls) out.walls = keep(cutSegments(build.walls, 4, box)) as Float32Array;
    if (build.occluders) out.occluders = keep(cutSegments(build.occluders, 5, box)) as Float32Array;
    if (build.passageCam) out.passageCam = { walls: keep(cutSegments(build.passageCam.walls, 6, box)) as Float32Array, rooms: keep(cutRooms(build.passageCam.rooms, box)) as Float32Array };
    out.detailCells = build.detailCells;
    out.stationNames = build.stationNames;
  }
  if (build.trees) {
    // (the mapped street trees come first in the list: their count is kept for the ones in the tiles)
    const t = build.trees, kept: number[] = [];
    let street = 0;
    for (let k = 0; k < t.length; k += 4) if (inBox(box, t[k], t[k + 1])) { kept.push(t[k], t[k + 1], t[k + 2], t[k + 3]); if (k / 4 < build.streetTrees!) street++; }
    out.trees = keep(Float32Array.from(kept)) as Float32Array;
    out.streetTrees = street;
    out.stats = { ...build.stats, trees: kept.length / 4 };
  }
  if (build.ground) {
    out.ground = meshOf('ground', build.ground, first);
    out.skirt = meshOf('skirt', build.skirt!, false);
    if (build.roadMarks) {
      const R = build.roadMarks;
      out.roadMarks = { strip: meshOf('strip', R.strip, false), paint: meshOf('paint', R.paint, false), crossings: Array.from(cutPoints(Float32Array.from(R.crossings), 5, box)), stats: R.stats };
    }
    // (the decks: one structure, made by the first piece's build alone)
    if (first) for (const k of ['decks', 'deckTop', 'deckLamps', 'deckSoffit', 'deckSolids'] as const) if (build[k] !== undefined) (out as Record<string, unknown>)[k] = build[k];
  }
  if (build.pavement) {
    const P = build.pavement;
    out.pavement = { ...P, pave: meshOf('pave', P.pave, false), kerb: meshOf('kerb', P.kerb, false), bed: meshOf('bed', P.bed, false), bedDepth: meshOf('bedDepth', P.bedDepth, false), bedApron: meshOf('bedApron', P.bedApron, false), gutter: meshOf('gutter', P.gutter, false) };
  }
  out.tiles = outTiles;
  return out;
}

/** a tile's column and row */
export type TileXY = [number, number];
/** what a set of tiles holds, in metres (they make a rectangle) */
function unionOwn(tiles: readonly TileXY[], range: Range): BoxM {
  const u: BoxM = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [i, j] of tiles) { const b = tileBoxM(i, j, range); u[0] = Math.min(u[0], b[0]); u[1] = Math.min(u[1], b[1]); u[2] = Math.max(u[2], b[2]); u[3] = Math.max(u[3], b[3]); }
  return u;
}

/**
 * The tiled build's order of work: the tiles round the start first, as one piece (the page starts with it), then
 * every other tile on its own, nearest the car first (the page sends the order again as the car moves). A piece is
 * built once its tiles and their neighbours are in hand, and, for the house blocks, its tiles' roofs.
 */
let bootLeft: TileXY[] | null = null;
/** how far past what the start's piece reads its streets are taken (m) */
const LOCAL = 300;
let queue: TileXY[] = [];
const roofTiles = new Set<string>();
let alwaysRoofs = false;
let busy = false;
let pieces = 0;
function ready([i, j]: TileXY) {
  if (!store || !store.has(i, j)) return false;
  const listed = (a: number, b: number) => store!.core.tiles.some((t) => t[0] === a && t[1] === b);
  for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) if ((di || dj) && listed(i + di, j + dj) && !store.has(i + di, j + dj)) return false;
  const roofs = (!tiled!.only || tiled!.only === 'buildings') && tiled!.roofs && store.core.roofs;
  return !roofs || (alwaysRoofs && roofTiles.has(tileKey(i, j)));
}
async function pump() {
  if (busy || !store || !tiled) return;
  let job: TileXY[] | null = null;
  const first = !!bootLeft;
  if (bootLeft) { if (bootLeft.every(ready)) job = bootLeft; }
  else { const k = queue.findIndex(ready); if (k >= 0) job = queue.splice(k, 1); }
  if (!job) return;
  busy = true;
  try { await buildPiece(job, first); if (first) bootLeft = null; }
  catch (err) { post({ type: 'error', message: (err as Error)?.message ?? String(err) }); }
  busy = false;
  later();
}
/**
 * A piece is built in a turn of its own, never while a message is handled: the tiles came while the start's piece
 * was built, and each of them, taken in, built the next piece in its own turn, so the page's new order waited behind
 * every one of them. Now the messages waiting are taken in first (they are quick), the new order with them.
 */
let pumpAsked = false;
function later() {
  if (pumpAsked) return;
  pumpAsked = true;
  setTimeout(() => { pumpAsked = false; pump(); }, 0);
}
async function buildPiece(tiles: TileXY[], first: boolean) {
  const only = tiled!.only, name = first ? 'start' : tiles[0].join(',');
  let partAt = performance.now();
  const part = (what: string) => { const n = performance.now(); post({ type: 'part', name: `${what} ${name}`, ms: Math.round(n - partAt) }); partAt = n; };
  if (first && (!only || only === 'buildings')) post({ type: 'progress', stage: 'Building the streets round the car', value: 0.4 });
  await usesOf;
  const s = store!, range = tileRange(s.core.bounds);
  const own = unionOwn(tiles, range), reach: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [i, j] of tiles) { const r = s.reachOf(i, j, range); reach[0] = Math.min(reach[0], r[0]); reach[1] = Math.min(reach[1], r[1]); reach[2] = Math.max(reach[2], r[2]); reach[3] = Math.max(reach[3], r[3]); }
  const f = withUses(s.cityFor(reach));
  part('tiles put together');
  const owns = (x: number, z: number) => x >= own[0] && x < own[2] && z >= own[1] && z < own[3];
  // (the start's piece reads the streets round it alone, LOCAL m past what it reads: src/city/build.worker.ts simsFor)
  // (the decks are built with the start's piece, against those streets: only where they lie within them)
  const local: [number, number, number, number] = [reach[0] - LOCAL * 10, reach[1] - LOCAL * 10, reach[2] + LOCAL * 10, reach[3] + LOCAL * 10];
  const D = s.core.asphalt.deck?.coords ?? [];
  let decksIn = true;
  for (let k = 0; k < D.length; k += 2) if (D[k] < local[0] || D[k] > local[2] || D[k + 1] < local[1] || D[k + 1] > local[3]) { decksIn = false; break; }
  const streetLocal = first && decksIn ? s.cityFor(local).asphalt : undefined;
  const { build } = await buildShare(f, { ...tiled!, chunk: TILE_M, tile: TILE_M }, only, part, { roofFile: null, baked: tiled!.roofs ? roofsInHand : null, tiled: true, owns, decks: first, streetAll: s.core.asphalt, streetLocal, near: nearOf(own) });
  const transfer: Transferable[] = [];
  const cut = cutRegion(build, tiles, range, first, transfer);
  const last = s.tiles.size === s.core.tiles.length && queue.length === 0;
  if ((!only || only === 'buildings') && (first || last)) {
    // (every house in hand, in its place, for the placement rules and the car's walls on the page: with the start's
    // piece, and again with the last)
    const all = s.cityFor([-Infinity, -Infinity, Infinity, Infinity]).buildings;
    const houses = { coords: Int32Array.from(all.coords), rings: Int32Array.from(all.rings), height: Int32Array.from(all.height), minHeight: Int32Array.from(all.minHeight), kind: Int32Array.from(all.kind), openings: Int32Array.from(all.openings ?? []) };
    cut.houses = houses;
    transfer.push(houses.coords.buffer, houses.rings.buffer, houses.height.buffer, houses.minHeight.buffer, houses.kind.buffer, houses.openings.buffer);
  }
  post({ type: 'done', build: cut as CityBuild, share: only, region: tiles, seq: first ? 0 : ++pieces, last }, transfer);
}

/** a tiled build's messages; true where the message was one */
async function onTiled(d: { tiles?: boolean; port?: MessagePort; plan?: boolean; boot?: TileXY[]; order?: TileXY[]; core?: ArrayBuffer; tileData?: ArrayBuffer; roofData?: ArrayBuffer; alwaysRoofs?: ArrayBuffer } & BuildRequest): Promise<boolean> {
  if (d.tiles) {
    tiled = d as BuildRequest & { tiles: true };
    // (what the tile feed sends comes through its own port: src/city/tileFeed.worker.ts)
    if (d.port) d.port.onmessage = (e) => { onTiled(e.data).catch((err) => post({ type: 'error', message: (err as Error)?.message ?? String(err) })); };
    return true;
  }
  if (d.plan) {
    bootLeft = d.boot ?? [];
    const boot = new Set(bootLeft.map(([i, j]) => tileKey(i, j)));
    queue = (d.order ?? []).filter(([i, j]) => !boot.has(tileKey(i, j)));
    later();
    return true;
  }
  if (d.order) {
    // (the car has moved: the tiles still to build, in the page's new order)
    const left = new Set(queue.map(([i, j]) => tileKey(i, j)));
    queue = d.order.filter(([i, j]) => left.delete(tileKey(i, j)));
    for (const k of left) queue.push(k.split(',').map(Number) as TileXY);
    return true;
  }
  if (d.core) {
    let at = performance.now();
    store = new TileStore(JSON.parse(textOf(d.core)) as CoreFile);
    const c = store.core, only = tiled?.only;
    post({ type: 'part', name: 'core parsed', ms: Math.round(performance.now() - at) });
    if (tiled?.uses) usesOf = fetch(new URL(tiled.uses, tiled.url!).href).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((u) => (usesIn = u));
    // (the simulation's map, from the core alone: the houses come with the builds)
    if (!only || only === 'buildings') {
      at = performance.now();
      const n = c.counts.buildings, rings = new Int32Array(n * 3);
      const B = c.buildings;
      const houses = { coords: new Int32Array(0), rings, height: Int32Array.from(B.height), minHeight: Int32Array.from(B.minHeight), kind: Int32Array.from(B.kind), openings: Int32Array.from(B.openings ?? []) };
      post({ type: 'map', map: { meta: { attribution: c.attribution, extracted: c.extracted, bounds: c.bounds, names: c.names, landmarks: c.landmarks }, graph: c.graph, asphalt: c.asphalt, furniture: c.furniture, trams: c.trams, houses } }, [houses.rings.buffer, houses.height.buffer, houses.minHeight.buffer, houses.kind.buffer, houses.openings.buffer]);
    }
    later();
    return true;
  }
  if (d.alwaysRoofs) {
    const name = tiled?.uses && (await usesOf) ? tiled.uses : 'none';
    const got = unpackRoofs(d.alwaysRoofs, store!.core.keys.roofs[name] ?? -1);
    if (got) for (const [k, v] of got) roofsInHand.set(k, v);
    alwaysRoofs = true;
    later();
    return true;
  }
  if (d.tileData) {
    const t = JSON.parse(textOf(d.tileData)) as TileFile;
    store!.add(t);
    if (d.roofData) {
      const name = tiled?.uses && (await usesOf) ? tiled.uses : 'none';
      const got = unpackRoofs(d.roofData, store!.core.keys.roofs[name] ?? -1);
      if (got) for (const [k, v] of got) roofsInHand.set(k, v);
      roofTiles.add(tileKey(t.i, t.j));
    }
    later();
    return true;
  }
  return false;
}

self.onmessage = async (e: MessageEvent<{ url?: string; next?: boolean; detail?: string; chunk?: number; world?: string[]; only?: BuildShare; tile?: number; roofs?: boolean; uses?: string | null }>) => {
  if (e.data.detail !== undefined) {
    // (a tiled build: the relief of a cell from the tiles in hand round it)
    const from = kept ?? (store ? detailFile(e.data.detail) : null);
    if (!from) return;
    const mesh = buildDetail(from, e.data.detail, { roofs: tiled ? !!tiled.roofs : keptRoofs, baked: tiled ? roofsInHand : undefined });
    post({ type: 'detail', mesh }, [mesh.position.buffer, mesh.normal.buffer, mesh.color.buffer, mesh.matl.buffer, mesh.uv.buffer, mesh.index.buffer]);
    return;
  }
  try {
    if (await onTiled(e.data as Parameters<typeof onTiled>[0])) return;
    const next = e.data.next === true;
    // (?v=next: four workers build side by side, each its share of the same build: the house blocks, the trees, the
    // ground with what is painted on it, the pavements and kerbs. Each function is called as it is in a build by
    // one worker and reads only the city file, so the buffers are the same, byte for byte)
    const only = e.data.only, does = (share: BuildShare) => !only || only === share;
    let partAt = performance.now();
    const part = (name: string) => { const n = performance.now(); post({ type: 'part', name, ms: Math.round(n - partAt) }); partAt = n; };
    if (does('buildings')) post({ type: 'progress', stage: 'Downloading map', value: 0.05 });
    // (the roofs worked out for this map, if a file of them lies beside it: ./roofBake.ts)
    const roofFile = next && e.data.roofs && does('buildings') ? fetch(new URL('roofs.bin', e.data.url!).href).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null) : null;
    const res = await fetch(e.data.url!);
    if (!res.ok) throw new Error(`Map data failed to load (${res.status})`);
    const f: CityFile = await res.json();
    await attachUses(f, e.data.url!, e.data.uses);
    part('map fetched and parsed');
    // (the page takes these from this message and adds them to the build: they are not sent twice)
    if (does('buildings')) {
      const B = f.buildings;
      const houses = { coords: Int32Array.from(B.coords), rings: Int32Array.from(B.rings), height: Int32Array.from(B.height), minHeight: Int32Array.from(B.minHeight), kind: Int32Array.from(B.kind), openings: Int32Array.from(B.openings ?? []) };
      post({ type: 'map', map: { meta: { attribution: f.attribution, extracted: f.extracted, bounds: f.bounds, names: f.names, landmarks: f.landmarks }, graph: f.graph, asphalt: f.asphalt, furniture: f.furniture, trams: f.trams, houses } }, [houses.coords.buffer, houses.rings.buffer, houses.height.buffer, houses.minHeight.buffer, houses.kind.buffer, houses.openings.buffer]);
    }
    const { build, transfer } = await buildShare(f, e.data, only, part, { roofFile });
    post({ type: 'done', build: build as CityBuild, share: only }, transfer);
  } catch (err) {
    post({ type: 'error', message: (err as Error).message });
  }
};
