// Buildings of the redesign (?v=next). Two products, both made by rule from the same footprints:
//
//  1. The city's building mesh (walls, cornice, roofs), like the classic one, with what the facade shader
//     needs to cut real openings into the walls: storeys, ground-floor height, bay width and the table row
//     each wall reads (src/city/facadeRules.ts). Walls that stand against a neighbour stay blind.
//  2. Relief that projects from the walls (sills, hoods, balconies and their railings, awnings, shop signs,
//     string courses, bed moulds and modillions under the cornice, gutters and downpipes), built on request
//     for one 120 m cell at a time, so only the streets near the camera carry it.
import earcut from 'earcut';
import { planeRoof, regionPieces, roofRegion, RS, type HipRoof, type Path } from './roofs';
import type { CityFile } from './data';
import { replacedBuildings, sempioneSites, PAVILION_ROOF, type Sempione } from './landmarkSites';
import { F32, U8, U32, rand, hex, offsetRing, signedArea, ringsTangle, pushUp, type Ring } from './geomUtil';
import { BAY, planFacade, wallSalt, openingAt, AWNINGS, TYPE_RULES, flatByType, type FacadePlan } from './facadeRules';
import { FT, typeOf, shopsOf, lookOf, lookFamily, typeWall, churchWall, brickTone } from './facadeTypes';
import { passageFloors, passageShape, passageHeight, wallRuns, passagePieces, PASSAGE_SHADE, SURROUND } from './passages';
import { pavedKiosks, ISLAND_TOP } from './placement';
import { slabStructures, emitSlab, SLAB, RAISED, COL_R, type SlabLook, type Structure, type Profile } from './canopies';
import type { Lift } from './lift';
import { platformsOf, brickHalls, stoneHalls, canopyProfiles, yardGround, Band } from './stationSites';

export interface NextChunk {
  position: Float32Array; normal: Float32Array; color: Uint8Array;
  facade: Float32Array; fac2: Float32Array; index: Uint32Array;
  center: [number, number]; radius: number;
}
export interface DetailMesh {
  key: string;
  position: Float32Array; normal: Float32Array; color: Uint8Array;
  /** kind, roughness, metalness, spare (bytes) */
  matl: Uint8Array; uv: Float32Array; index: Uint32Array;
}

const WALLS = [0xd8b26a, 0xe1c287, 0xcf9f68, 0xe6d7ba, 0xdcc49c, 0xd39c7e, 0xc88a66, 0xe2cfae, 0xbcb1a0, 0xe9e1d1, 0xd5b48a, 0xc9a27a, 0xb98f6e, 0xdfc8a8].map(hex);
const MODERN = [0xc9cdcf, 0xb8bec2, 0xd6d4ce, 0xa9b1b8, 0xcfc9bf].map(hex);
const TERRACOTTA = [0xb4603f, 0xa85a3c, 0xbd6c48, 0x9e5540, 0xae6a4e, 0x93574a, 0xb87a5c, 0xa04a32, 0x8f6152, 0xc27a55].map(hex);
const BRICK = [0xa65c42, 0x9b5440, 0xb0664a].map(hex);
// (a flat roof is a warm terrace, never a cream or white slab: river gravel gone tawny, or square cotto paving, whose
// red the roofs' shader reads as tiles laid as a floor, src/render/look/wallsGlsl.ts; a tower's is gravel)
const FLAT_ROOFS = [0x8c7358, 0x96795a, 0x846a50, 0x9a7f62].map(hex);
const COTTO_ROOFS = [0xa8603f, 0x9c5a3c, 0xb06a45, 0xa4654a].map(hex);
// (a stadium's tiers: warm pale stone, as the Arena's steps)
const STANDS_TOP = hex(0xbcae96);
const LANDMARK_WALL = hex(0xeee7da);
const STONE: [number, number, number] = [214, 205, 190];
/** the grey serizzo of a fortress's round towers */
const FORT_STONE: [number, number, number] = [158, 150, 136];
const STONE_DARK: [number, number, number] = [186, 177, 162];
const IRON: [number, number, number] = [34, 33, 32];
const COPPER: [number, number, number] = [74, 58, 48];
const BRONZE: [number, number, number] = [62, 70, 58];
/** a station of the railway: white concrete and glass (Porta Garibaldi's), and a grand hall's pale stone (the Centrale's) */
const STATION_WALL: [number, number, number] = [228, 226, 219];
const GRAND_STONE: [number, number, number] = [222, 212, 192];
/** a station's lettering, set on its canopy */
const STATION_INK: [number, number, number] = [52, 54, 58];
/** the first row of the lettering atlas that holds a station's name (src/render/facadeMaterial.ts, signAtlas) */
export const STATION_ROW = 32;
/** a station's canopy over its front: from u0 to u1 of the wall's length (the middle, 56 m at most), its underside
 *  y m up the wall, depth m out */
export function stationCanopy(len: number, wallH: number) {
  const w = Math.min(len * 0.64, 56);
  return { u0: 0.5 - w / len / 2, u1: 0.5 + w / len / 2, y: Math.min(5.2, Math.max(3.6, wallH * 0.42)), depth: 4.5, width: w };
}
/** the station names the lettering atlas holds, in its row order */
export const stationNames = (f: CityFile): string[] => [...new Set((f.buildings.stations ?? []).map((s) => s.name).filter((n): n is string => !!n))];

const CHUNK = 400;
export const DETAIL_CELL = 120;
/** how far the cornice and the eaves stand out from the wall (m) */
const EAVE = 0.5;
const CORNICE_H = 0.55;
/** the Castello's corbel table: deeper and further out than a cornice, its machicolations a band of shadow under it */
const CORBEL_H = 1.1, CORBEL_OUT = 0.8;
/** a merlon's width and the pitch merlons stand at */
const M_W = 1.5, M_PITCH = 2.5;
/** the Duomo's heights: the outer aisles (its outline), the inner aisles, the nave's walls, the nave's ridge */
const CATH_H = [26, 35, 43, 48];
/** Porta Sempione: the arch's marble, the toll houses' pavilions' stone, their pyramids' height and copper */
const PLINTH_STONE: [number, number, number] = [176, 166, 150];
const ARCH_STONE: [number, number, number] = [234, 228, 214], PAVILION_STONE: [number, number, number] = [230, 220, 200];
const COPPER_GREEN: [number, number, number] = [92, 108, 96];
/** a road island's top, in the tone of the pavements' poured asphalt (src/render/cityNext.ts) */
const ISLAND_PAVE: [number, number, number] = [128, 123, 116];

interface Prep {
  bi: number; h: number; mh: number; kind: number; flags: number;
  wall: [number, number, number]; style: number;
  rings: Ring[]; signs: number[];
  corniceH: number; wallTop: number; plan: FacadePlan;
  tall: boolean; sacred: boolean; isPart: boolean; spire: boolean; canopy: boolean;
  /** what a plain wall is built of: 1 bare brick, 2 dressed stone, 3 a low rendered wall */
  bare: number;
  /** the Castello's own brick walls: they end in merlons */
  crenel: boolean;
  /** a station of the railway: 1 a station (glass walls, a canopy over its front, its name), 2 a grand station
   *  hall, 10,000 m2 and more (pale stone and tall arched bays) */
  station: number;
  /** the Duomo: its nave, aisles and transept stand over its outline (Sites.cathedral) */
  cathedral: Cathedral | null;
  /** a monument in a square: plain stone or bronze, flat, nothing on it */
  monument: boolean;
  /** Porta Sempione's arch, its statues and its toll houses (Sites.site) */
  sempione: Sempione | null;
  /** its name's row in the lettering atlas (-1: none) */
  stationRow: number;
  /** a hall of exposed brick with tall windows under a flat roof (src/city/stationSites.ts, the Triennale's pieces) */
  brick: boolean;
  /** what the house is (src/city/facadeTypes.ts; 0 where its front keeps the style's own rules), whether its relief is
   *  a palazzo's (courses, hoods, brackets), and the type and the ground floor's shops as the wall's attribute carries
   *  them above the table's row and the wall's salt */
  type: number; classic: boolean; hi: number;
  /** a church whose walls take windows, a portal and a rose (src/render/look/typesGlsl.ts, CHURCH_WALL); the edge of
   *  its outline that is its front (-1: none found) */
  church: boolean; churchFront: number;
  /** an office block that ends in a parapet and a flat roof; a typed front whose eave is plain */
  flatTop: boolean; plainEave: boolean;
}

interface Site { start: number; outerLen: number; holeLens: number[]; bi: number }
/** a part of a train shed: its vaults run along (ux, uz) from a0 to a1, and stand side by side between the `cuts`
 *  across (measured along (-uz, ux)); `tagged`: its height in the map, 0 where none is given */
interface Shed { ux: number; uz: number; a0: number; a1: number; cuts: number[]; tagged: number }
/** the Duomo's bands: the nave's middle line at vc across, the crossing at ut along; each band's extent along its
 *  own length (the nave's and the inner aisles' along, the transept's across) */
interface Cathedral { ux: number; uz: number; vc: number; ut: number; hiFront: boolean; front: number; nave: [number, number]; inner: [number, number]; tNave: [number, number]; tInner: [number, number] }

class Sites {
  list: Site[] = [];
  replaced: Set<number>;
  /** footprints by 32 m cell, for the party-wall test */
  private grid = new Map<number, number[]>();
  private outer: (Ring | null)[] = [];
  /** outlines of the fortresses */
  private forts: Ring[] = [];
  /** of those, the Castello: what is tagged historic and stands inside it, or under its walls, is part of it */
  private castle: Ring[] = [];
  /** the railway's station buildings: the row of their name in the lettering atlas (-1: none), a grand hall's or not */
  stations = new Map<number, { row: number; grand: boolean }>();
  /** every footprint, platform roofs and parts included, by 32 m cell: what stands before a station's front */
  private any = new Map<number, Ring[]>();
  private fronts = new Map<number, [number, number, number, number, number, number, number, number] | null>();
  /** the buildings of exposed brick and of white stone (src/city/stationSites.ts) */
  readonly brick: Set<number>;
  readonly stone: Set<number>;
  constructor(readonly f: CityFile) {
    const B = f.buildings;
    this.brick = brickHalls(f);
    this.stone = stoneHalls(f);
    const named = stationNames(f);
    // (a name is lettered once, on the largest of the buildings that bear it)
    const largest = new Map<number, [number, number]>();
    for (const st of B.stations ?? []) {
      const row = st.name ? STATION_ROW + named.indexOf(st.name) : -1;
      // (a station building the railway no longer serves, no station near it, keeps its own house look: Porta Genova's)
      if (row < 0 && !st.grand) continue;
      this.stations.set(st.b, { row, grand: !!st.grand });
      if (st.grand && st.name) this.grandOf.set(st.b, st.name);
      if (row < 0) continue;
      let i = 0;
      for (let b = 0; b < st.b; b++) i += 3 + B.rings[i + 2];
      const r: Ring = { x: [], z: [] };
      for (let k = 0; k < B.rings[i + 1]; k++) { r.x.push(B.coords[(B.rings[i] + k) * 2]); r.z.push(B.coords[(B.rings[i] + k) * 2 + 1]); }
      const a = Math.abs(signedArea(r));
      if (!largest.has(row) || largest.get(row)![1] < a) largest.set(row, [st.b, a]);
    }
    for (const [bi, st] of this.stations) if (st.row >= 0 && largest.get(st.row)![0] !== bi) st.row = -1;
    this.replaced = replacedBuildings(f);
    let bi = 0;
    for (let i = 0; i < B.rings.length; bi++) {
      const start = B.rings[i], outerLen = B.rings[i + 1], hc = B.rings[i + 2];
      const holeLens = B.rings.slice(i + 3, i + 3 + hc);
      i += 3 + hc;
      this.list.push({ start, outerLen, holeLens, bi });
      // (every footprint, for what stands before a station's front)
      if (this.stations.size && !this.replaced.has(bi)) {
        const ar: Ring = { x: [], z: [] };
        let ax0 = 1e9, ax1 = -1e9, az0 = 1e9, az1 = -1e9;
        for (let k = 0; k < outerLen; k++) {
          const x = B.coords[(start + k) * 2] / 10, z = B.coords[(start + k) * 2 + 1] / 10;
          ar.x.push(x); ar.z.push(z);
          if (x < ax0) ax0 = x; if (x > ax1) ax1 = x; if (z < az0) az0 = z; if (z > az1) az1 = z;
        }
        (ar as Ring & { bi?: number; roof?: boolean }).bi = bi;
        // (a roof on posts that is not a platform's: compact, not long and narrow, perimeter squared over sixteen times
        // its area under 1.7, as a canopy over a station's square; a platform's runs ten times its width)
        let per = 0;
        for (let k = 0; k < ar.x.length; k++) { const j = (k + 1) % ar.x.length; per += Math.hypot(ar.x[j] - ar.x[k], ar.z[j] - ar.z[k]); }
        (ar as Ring & { roof?: boolean }).roof = (B.kind[bi] & 7) === 5 && (per * per) / (16 * Math.max(1, Math.abs(signedArea(ar)))) < 1.7;
        for (let cx = Math.floor(ax0 / 32); cx <= Math.floor(ax1 / 32); cx++) for (let cz = Math.floor(az0 / 32); cz <= Math.floor(az1 / 32); cz++) {
          const key = (cx + 4096) * 8192 + (cz + 4096);
          let l = this.any.get(key);
          if (!l) this.any.set(key, (l = []));
          l.push(ar);
        }
      }
      // only buildings that stand on the ground hide a neighbour's wall
      if (this.replaced.has(bi) || B.minHeight[bi] > 0 || (B.kind[bi] & 7) === 5) { this.outer.push(null); continue; }
      const r: Ring = { x: [], z: [] };
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let k = 0; k < outerLen; k++) {
        const x = B.coords[(start + k) * 2] / 10, z = B.coords[(start + k) * 2 + 1] / 10;
        r.x.push(x); r.z.push(z);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      this.outer.push(r);
      if ((B.kind[bi] & 7) === 4 && (Math.abs(signedArea(r)) > 2500 || B.height[bi] / 10 > 30)) {
        this.forts.push(r);
        if (f.landmarks.some(([name, lx, lz]) => name.startsWith('Castello') && this.within(r, lx / 10, lz / 10, 60))) this.castle.push(r);
      }
      for (let cx = Math.floor(x0 / 32); cx <= Math.floor(x1 / 32); cx++) for (let cz = Math.floor(z0 / 32); cz <= Math.floor(z1 / 32); cz++) {
        const key = (cx + 4096) * 8192 + (cz + 4096);
        let l = this.grid.get(key);
        if (!l) this.grid.set(key, (l = []));
        l.push(bi);
      }
    }
  }
  /** inside the outline, or within `d` metres of it */
  private within(r: Ring, x: number, z: number, d: number) {
    let inside = false;
    for (let k = 0, j = r.x.length - 1; k < r.x.length; j = k++) {
      if ((r.z[k] > z) !== (r.z[j] > z) && x < ((r.x[j] - r.x[k]) * (z - r.z[k])) / (r.z[j] - r.z[k]) + r.x[k]) inside = !inside;
      const ex = r.x[k] - r.x[j], ez = r.z[k] - r.z[j], t = Math.min(1, Math.max(0, ((x - r.x[j]) * ex + (z - r.z[j]) * ez) / (ex * ex + ez * ez || 1)));
      if (Math.hypot(x - r.x[j] - ex * t, z - r.z[j] - ez * t) < d) return true;
    }
    return inside;
  }
  /** what stands at (x, z), besides building `self`: 2 a building or a platform's roof, 1 a canopy on posts, 0 nothing */
  private standing(x: number, z: number, self: number) {
    let found = 0;
    for (const r of this.any.get((Math.floor(x / 32) + 4096) * 8192 + (Math.floor(z / 32) + 4096)) ?? []) {
      const q = r as Ring & { bi?: number; roof?: boolean };
      if (q.bi === self) continue;
      let inside = false;
      for (let k = 0, j = r.x.length - 1; k < r.x.length; j = k++) if ((r.z[k] > z) !== (r.z[j] > z) && x < ((r.x[j] - r.x[k]) * (z - r.z[k])) / (r.z[j] - r.z[k]) + r.x[k]) inside = !inside;
      if (inside) { if (!q.roof) return 2; found = 1; }
    }
    return found;
  }
  /** a square (a pedestrian area) at (x, z) */
  private square(x: number, z: number) {
    for (const r of this.squares.get((Math.floor(x / 64) + 4096) * 8192 + (Math.floor(z / 64) + 4096)) ?? []) {
      let inside = false;
      for (let k = 0, j = r.x.length - 1; k < r.x.length; j = k++) if ((r.z[k] > z) !== (r.z[j] > z) && x < ((r.x[j] - r.x[k]) * (z - r.z[k])) / (r.z[j] - r.z[k]) + r.x[k]) inside = !inside;
      if (inside) return true;
    }
    return false;
  }
  private squares = new Map<number, Ring[]>();
  /** a grand hall's buildings, by its name; the front each name's halls show, once found */
  private grandOf = new Map<number, string>();
  private grandFronts = new Map<string, { bi: number; a: [number, number]; b: [number, number]; n: [number, number]; um: number; pm: number } | null>();
  /**
   * A grand hall's front: of the faces of its buildings' outlines (edges facing the same way on lines within 4 m, 40 m
   * and more from end to end), the longest times the square of how open the ground is 8 to 120 m before it, times
   * how far it turns to the city's centre: the face over its square, as the Centrale's over Piazza Duca d'Aosta. Its
   * pavilions stand at its ends, its portico in its middle, or in the middle of the block that stands proud of it
   * there. `um` and `pm`: the front's middle and the portico's along it (x z by the front's tangent, as the wall
   * shader measures).
   * (the ground just before a face counts too: the Centrale's hall stands 26 to 38 m behind its front block, and a
   * face whose ground is open only from 30 m on took the portico out of sight behind it)
   */
  grandFront(bi: number) {
    const name = this.grandOf.get(bi);
    if (!name) return null;
    if (this.grandFronts.has(name)) return this.grandFronts.get(name)!;
    let best: { bi: number; a: [number, number]; b: [number, number]; n: [number, number]; um: number; pm: number } | null = null, bs = 0;
    for (const [gb, gname] of this.grandOf) {
      if (gname !== name) continue;
      const site = this.list[gb], B = this.f.buildings, C = B.coords;
      const r: Ring = { x: [], z: [] };
      for (let k = 0; k < site.outerLen; k++) { r.x.push(C[(site.start + k) * 2] / 10); r.z.push(C[(site.start + k) * 2 + 1] / 10); }
      const sign = signedArea(r) > 0 ? 1 : -1, n = r.x.length;
      // (a front stepped in plan, its bays a metre or three proud, is one front: the edges facing the same way on lines
      // within 4 m of each other are taken together, from the first to the last along them)
      for (let k = 0; k < n; k++) {
        const ax0 = r.x[k], az0 = r.z[k], l0 = Math.hypot(r.x[(k + 1) % n] - ax0, r.z[(k + 1) % n] - az0);
        if (l0 < 8) continue;
        const nx = (sign * (r.z[(k + 1) % n] - az0)) / l0, nz = (-sign * (r.x[(k + 1) % n] - ax0)) / l0, tx = -nz, tz = nx;
        const off = ax0 * nx + az0 * nz;
        let t0 = Infinity, t1 = -Infinity;
        for (let j = 0; j < n; j++) {
          const jx = r.x[j], jz = r.z[j], kx = r.x[(j + 1) % n], kz = r.z[(j + 1) % n], lj = Math.hypot(kx - jx, kz - jz);
          if (lj < 1) continue;
          const mx = (sign * (kz - jz)) / lj, mz = (-sign * (kx - jx)) / lj;
          if (mx * nx + mz * nz < 0.98 || Math.abs(jx * nx + jz * nz - off) > 4) continue;
          for (const [px, pz] of [[jx, jz], [kx, kz]]) { const t = px * tx + pz * tz; t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
        }
        const len = t1 - t0;
        if (len < 40) continue;
        // (the front's line where its outermost edge stands)
        const ax = tx * t0 + nx * off, az = tz * t0 + nz * off, bx = tx * t1 + nx * off, bz = tz * t1 + nz * off;
        let probes = 0, open = 0;
        for (const t of [0.2, 0.5, 0.8]) for (const dd of [8, 16, 30, 60, 90, 120]) { probes++; if (!this.standing(ax + (bx - ax) * t + nx * dd, az + (bz - az) * t + nz * dd, gb)) open++; }
        // (and turned to the city: a terminus faces the centre it serves, the Centrale south-west to the Duomo)
        const cx = (ax + bx) / 2, cz = (az + bz) / 2, cl = Math.hypot(cx, cz) || 1;
        const score = len * (open / probes) ** 2 * Math.max(0.05, -(nx * cx + nz * cz) / cl);
        if (score > bs) { bs = score; best = { bi: gb, a: [ax, az], b: [bx, bz], n: [nx, nz], um: ((ax + bx) / 2) * nz - ((az + bz) / 2) * nx, pm: 0 }; }
      }
    }
    if (best) {
      // the portico's middle: the front's, or, where a block of the same building stands 2 to 12 m proud of the front
      // over its middle (the Centrale's, 11 m), that block's: its edges facing the same way on lines within 4 m
      const site = this.list[best.bi], C = this.f.buildings.coords, [nx, nz] = best.n;
      const r: Ring = { x: [], z: [] };
      for (let k = 0; k < site.outerLen; k++) { r.x.push(C[(site.start + k) * 2] / 10); r.z.push(C[(site.start + k) * 2 + 1] / 10); }
      const sign = signedArea(r) > 0 ? 1 : -1, n = r.x.length, line = best.a[0] * nx + best.a[1] * nz;
      const u = (x: number, z: number) => x * nz - z * nx;
      const faces: { off: number; u0: number; u1: number }[] = [];
      for (let k = 0; k < n; k++) {
        const jx = r.x[k], jz = r.z[k], kx = r.x[(k + 1) % n], kz = r.z[(k + 1) % n], lj = Math.hypot(kx - jx, kz - jz);
        if (lj < 1) continue;
        const mx = (sign * (kz - jz)) / lj, mz = (-sign * (kx - jx)) / lj, off = jx * nx + jz * nz - line;
        if (mx * nx + mz * nz < 0.98 || off < 2 || off > 12) continue;
        const f = faces.find((q) => Math.abs(q.off - off) < 4);
        const a = u(jx, jz), b = u(kx, kz);
        if (f) { f.u0 = Math.min(f.u0, a, b); f.u1 = Math.max(f.u1, a, b); } else faces.push({ off, u0: Math.min(a, b), u1: Math.max(a, b) });
      }
      // (the most proud of them, 32 m wide or more and narrower than the front: the front's own line wanders a few metres)
      const flen = Math.hypot(best.b[0] - best.a[0], best.b[1] - best.a[1]);
      const over = faces.filter((q) => q.u0 < best!.um && q.u1 > best!.um && q.u1 - q.u0 >= 32 && q.u1 - q.u0 < flen * 0.7).sort((p, q) => q.off - p.off)[0];
      best.pm = over ? (over.u0 + over.u1) / 2 : best.um;
    }
    this.grandFronts.set(name, best);
    return best;
  }
  private cathedrals = new Map<number, Cathedral | null>();
  /**
   * The Duomo as a Gothic cathedral, in place of a white block 45 m high: its outline (the building of the landmark
   * wall over 5,000 m2 that holds the landmark named Duomo) is the outer aisles, 26 m high; over them the inner aisles
   * stand 34 m wide to 35 m and the nave 17 m wide to 43 m under a roof ridged at 48 m, along the nave and across the
   * transept (where the outline is widest, the crossing). Each band runs as far as the outline does on its middle
   * line. In the frame of the outline's oriented rectangle: along (ux, uz), across (-uz, ux).
   */
  cathedral(bi: number): Cathedral | null {
    if (this.cathedrals.has(bi)) return this.cathedrals.get(bi)!;
    let out: Cathedral | null = null;
    const B = this.f.buildings, site = this.list[bi];
    if (B.wall[bi] !== 0xece6dc) { this.cathedrals.set(bi, null); return null; }
    const C = B.coords, r: Ring = { x: [], z: [] };
    for (let k = 0; k < site.outerLen; k++) { r.x.push(C[(site.start + k) * 2] / 10); r.z.push(C[(site.start + k) * 2 + 1] / 10); }
    const area = Math.abs(signedArea(r)), n = r.x.length;
    if (B.wall[bi] === 0xece6dc && area > 5000 && this.f.landmarks.some(([name, lx, lz]) => name.startsWith('Duomo') && this.within(r, lx / 10, lz / 10, 0))) {
      let ux = 1, uz = 0, ba = Infinity;
      for (let k = 0; k < n; k++) {
        const dx = r.x[(k + 1) % n] - r.x[k], dz = r.z[(k + 1) % n] - r.z[k], l = Math.hypot(dx, dz);
        if (l < 1) continue;
        const ex = dx / l, ez = dz / l;
        let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
        for (let j = 0; j < n; j++) { const a = r.x[j] * ex + r.z[j] * ez, b = -r.x[j] * ez + r.z[j] * ex; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
        const ar = (a1 - a0) * (b1 - b0);
        if (ar < ba) { ba = ar; if (a1 - a0 >= b1 - b0) { ux = ex; uz = ez; } else { ux = -ez; uz = ex; } }
      }
      // (where a line in the frame crosses the outline: the first and last crossing along it)
      const span = (fixed: number, alongU: boolean): [number, number] => {
        let lo = Infinity, hi = -Infinity;
        for (let k = 0; k < n; k++) {
          const j = (k + 1) % n;
          const pa = [r.x[k] * ux + r.z[k] * uz, -r.x[k] * uz + r.z[k] * ux], pb = [r.x[j] * ux + r.z[j] * uz, -r.x[j] * uz + r.z[j] * ux];
          const [fa, fb, ga, gb] = alongU ? [pa[1], pb[1], pa[0], pb[0]] : [pa[0], pb[0], pa[1], pb[1]];
          if ((fa > fixed) === (fb > fixed)) continue;
          const g = ga + ((fixed - fa) / (fb - fa)) * (gb - ga);
          lo = Math.min(lo, g); hi = Math.max(hi, g);
        }
        return [lo, hi];
      };
      let b0 = Infinity, b1 = -Infinity, a0 = Infinity, a1 = -Infinity;
      for (let j = 0; j < n; j++) { const a = r.x[j] * ux + r.z[j] * uz, b = -r.x[j] * uz + r.z[j] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
      const vc = (b0 + b1) / 2;
      // (the crossing: where the outline is widest across, the middle of that stretch)
      let wMax = 0;
      const widths: [number, number][] = [];
      for (let a = a0 + 1; a < a1; a += 1) { const [lo, hi] = span(a, false); const w = hi > lo ? hi - lo : 0; widths.push([a, w]); wMax = Math.max(wMax, w); }
      const wide = widths.filter(([, w]) => w > wMax * 0.85).map(([a]) => a);
      const ut = wide.length ? (wide[0] + wide[wide.length - 1]) / 2 : (a0 + a1) / 2;
      const nave = span(vc, true), inner = [span(vc - 17, true), span(vc + 17, true)];
      const tr = span(ut, false), trIn = [span(ut - 17, false), span(ut + 17, false)];
      // (the front: the end of the nave further from the crossing; the apse's round end is cut short of the bands)
      const hiFront = Math.abs(ut - nave[1]) > Math.abs(ut - nave[0]);
      const i0 = Math.max(inner[0][0], inner[1][0]), i1 = Math.min(inner[0][1], inner[1][1]);
      // (the bands' front ends stand in the front's own plane: one stepped front, its gable over the nave)
      out = {
        ux, uz, vc, ut, hiFront, front: hiFront ? nave[1] : nave[0],
        nave: hiFront ? [nave[0] + 8, nave[1] - 0.05] : [nave[0] + 0.05, nave[1] - 8], inner: hiFront ? [i0 + 4, i1 - 0.05] : [i0 + 0.05, i1 - 4],
        tNave: [tr[0] + 0.5, tr[1] - 0.5], tInner: [Math.max(trIn[0][0], trIn[1][0]) + 0.5, Math.min(trIn[0][1], trIn[1][1]) - 0.5],
      };
    }
    this.cathedrals.set(bi, out);
    return out;
  }
  /** Porta Sempione's arch, statues and toll houses (src/city/landmarkSites.ts) */
  site(bi: number): Sempione | null { return sempioneSites(this.f).get(bi) ?? null; }
  private sheds: Map<number, Shed> | null = null;
  /**
   * A grand station's train shed, as vaults of iron and glass in place of the flat roof a roof on posts gets. The shed:
   * a roof on posts of 20,000 m2 and more, within 40 m of a grand hall, its outline within a tenth of its oriented
   * rectangle and twice as long as it is wide (the Centrale's, 161 by 343 m, no height in the map). Its parts: roofs
   * on posts of that shape lying along it, a long side within 4 m of one of its own (the Centrale's two outer vaults,
   * 22 and 25 m across, tagged 15 m). The vaults run along the tracks; a shed over 90 m across stands on three, the
   * middle one 1.6 times as wide as its neighbours (161 m: 45, 72, 45).
   */
  shed(bi: number): Shed | null {
    if (!this.sheds) {
      this.sheds = new Map();
      const B = this.f.buildings, C = B.coords;
      const ringOf = (s: Site) => {
        const r: Ring = { x: [], z: [] };
        for (let k = 0; k < s.outerLen; k++) { r.x.push(C[(s.start + k) * 2] / 10); r.z.push(C[(s.start + k) * 2 + 1] / 10); }
        return r;
      };
      const halls = [...this.grandOf.keys()].map((gb) => ringOf(this.list[gb]));
      if (!halls.length) return null;
      type Cand = { bi: number; r: Ring; area: number; ux: number; uz: number; a0: number; a1: number; b0: number; b1: number };
      const cands: Cand[] = [];
      for (const s of this.list) {
        if ((B.kind[s.bi] & 7) !== 5) continue;
        const r = ringOf(s), n = r.x.length, area = Math.abs(signedArea(r));
        if (area < 2000) continue;
        let best: Cand | null = null, ba = Infinity;
        for (let k = 0; k < n; k++) {
          const dx = r.x[(k + 1) % n] - r.x[k], dz = r.z[(k + 1) % n] - r.z[k], l = Math.hypot(dx, dz);
          if (l < 1) continue;
          const ux = dx / l, uz = dz / l;
          let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
          for (let j = 0; j < n; j++) {
            const a = r.x[j] * ux + r.z[j] * uz, b = -r.x[j] * uz + r.z[j] * ux;
            a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
          }
          if ((a1 - a0) * (b1 - b0) < ba) { ba = (a1 - a0) * (b1 - b0); best = { bi: s.bi, r, area, ux, uz, a0, a1, b0, b1 }; }
        }
        if (!best || area / ba < 0.9) continue;
        // (the long side along the first axis: the tracks')
        if (best.b1 - best.b0 > best.a1 - best.a0) best = { ...best, ux: -best.uz, uz: best.ux, a0: best.b0, a1: best.b1, b0: -best.a1, b1: -best.a0 };
        if (best.a1 - best.a0 >= 2 * (best.b1 - best.b0)) cands.push(best);
      }
      const plan = (c: Cand, ux: number, uz: number, spans: number[]): Shed => {
        // (measured in the shed's own frame: along ux, uz and across its normal)
        let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
        for (let j = 0; j < c.r.x.length; j++) {
          const a = c.r.x[j] * ux + c.r.z[j] * uz, b = -c.r.x[j] * uz + c.r.z[j] * ux;
          a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
        }
        const w = b1 - b0, total = spans.reduce((p, q) => p + q, 0);
        const cuts = [b0];
        for (const s of spans) cuts.push(cuts[cuts.length - 1] + (s / total) * w);
        const tagged = (B.kind[c.bi] & 8) === 0 ? B.height[c.bi] / 10 : 0;
        return { ux, uz, a0, a1, cuts, tagged };
      };
      for (const m of cands) {
        if (m.area < 20000 || !halls.some((q) => m.r.x.some((x, j) => this.within(q, x, m.r.z[j], 40)))) continue;
        const wide = m.b1 - m.b0 > 90;
        this.sheds.set(m.bi, plan(m, m.ux, m.uz, wide ? [5, 8, 5] : [1]));
        for (const p of cands) {
          if (p === m || Math.abs(p.ux * m.ux + p.uz * m.uz) < 0.99) continue;
          // (its across range in the shed's frame touches the shed's, and the two overlap along it)
          const pp = plan(p, m.ux, m.uz, [1]);
          const pb0 = pp.cuts[0], pb1 = pp.cuts[1];
          const touch = Math.abs(pb0 - m.b1) < 4 || Math.abs(pb1 - m.b0) < 4;
          if (touch && pp.a1 > m.a0 && pp.a0 < m.a1) this.sheds.set(p.bi, pp);
        }
      }
    }
    return this.sheds.get(bi) ?? null;
  }
  /**
   * The front of a station, where its name goes, and its canopy where it has none of its own: of the walls of its
   * outline 12 m long and more, probed 4, 10 and 16 m before their quarters and middle, the one most under a roof on
   * posts (the station's own canopy, as Porta Garibaldi's on its square), then most over a square, then most open,
   * times its length; never one with buildings before more than half of it. [ax, az, bx, bz, nx, nz, covered, over a
   * square], or null.
   */
  front(P: Prep) {
    if (this.fronts.has(P.bi)) return this.fronts.get(P.bi)!;
    if (!this.squares.size) {
      const A = this.f.areas;
      let ai = 0;
      for (let i = 0; i < A.rings.length; ai++) {
        const start = A.rings[i], ol = A.rings[i + 1], hc = A.rings[i + 2];
        i += 3 + hc;
        if (A.kind[ai] !== 0) continue;
        const r: Ring = { x: [], z: [] };
        let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
        for (let k = 0; k < ol; k++) { const x = A.coords[(start + k) * 2] / 10, z = A.coords[(start + k) * 2 + 1] / 10; r.x.push(x); r.z.push(z); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        for (let cx = Math.floor(x0 / 64); cx <= Math.floor(x1 / 64); cx++) for (let cz = Math.floor(z0 / 64); cz <= Math.floor(z1 / 64); cz++) {
          const key = (cx + 4096) * 8192 + (cz + 4096);
          let l = this.squares.get(key);
          if (!l) this.squares.set(key, (l = []));
          l.push(r);
        }
      }
    }
    const r = P.rings[0], sign = P.signs[0], n = r.x.length;
    let best: [number, number, number, number, number, number, number, number] | null = null, bs = 0;
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n, ax = r.x[k], az = r.z[k], bx = r.x[j], bz = r.z[j], dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
      if (len < 12) continue;
      const nx = (sign * dz) / len, nz = (-sign * dx) / len;
      let probes = 0, built = 0, roofed = 0, squared = 0;
      for (const t of [0.2, 0.35, 0.5, 0.65, 0.8]) for (const d of [4, 10, 16]) {
        const x = ax + dx * t + nx * d, z = az + dz * t + nz * d, what = this.standing(x, z, P.bi);
        probes++;
        if (what === 2) built++; else if (what === 1) roofed++; else if (this.square(x, z)) squared++;
      }
      if (built * 2 > probes) continue;
      const score = len * (2 * roofed + squared + 0.25 * (probes - built)) / probes;
      if (score > bs) { bs = score; best = [ax, az, bx, bz, nx, nz, roofed * 3 > probes ? 1 : 0, squared * 3 > probes ? 1 : 0]; }
    }
    this.fronts.set(P.bi, best);
    return best;
  }
  /** height of another building standing at (x, z), or 0 */
  heightAt(x: number, z: number, self: number) {
    const l = this.grid.get((Math.floor(x / 32) + 4096) * 8192 + (Math.floor(z / 32) + 4096));
    if (!l) return 0;
    let best = 0;
    for (const b of l) {
      if (b === self) continue;
      const r = this.outer[b]!;
      let inside = false;
      for (let k = 0, j = r.x.length - 1; k < r.x.length; j = k++) {
        if ((r.z[k] > z) !== (r.z[j] > z) && x < ((r.x[j] - r.x[k]) * (z - r.z[k])) / (r.z[j] - r.z[k]) + r.x[k]) inside = !inside;
      }
      if (inside) best = Math.max(best, this.f.buildings.height[b] / 10);
    }
    return best;
  }
  /** every building that stands (not replaced, not a roof on posts, not a kiosk): its outline as it is built, holes
   *  after the outer ring, and the box round it; by 32 m cell */
  private feet: ({ rings: Ring[]; x0: number; x1: number; z0: number; z1: number; h: number; mh: number } | null)[] | null = null;
  private feetGrid = new Map<number, number[]>();
  foot(bi: number) {
    if (!this.feet) {
      const B = this.f.buildings, C = B.coords;
      this.feet = [];
      for (const s of this.list) {
        const kind = B.kind[s.bi] & 7;
        if (this.replaced.has(s.bi) || kind === 5 || kind === 6) { this.feet.push(null); continue; }
        const rings: Ring[] = [];
        let st = s.start, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
        for (const len of [s.outerLen, ...s.holeLens]) {
          let rr: Ring = { x: [], z: [] };
          for (let k = 0; k < len; k++) { rr.x.push(C[(st + k) * 2] / 10); rr.z.push(C[(st + k) * 2 + 1] / 10); }
          // (as `prep` draws it in, by the same hand's width)
          if (B.kind[s.bi] & 32) { let sign = signedArea(rr) > 0 ? 1 : -1; if (rings.length) sign = -sign; rr = offsetRing(rr, sign, -0.08); }
          rings.push(rr);
          st += len;
        }
        for (let k = 0; k < rings[0].x.length; k++) { x0 = Math.min(x0, rings[0].x[k]); x1 = Math.max(x1, rings[0].x[k]); z0 = Math.min(z0, rings[0].z[k]); z1 = Math.max(z1, rings[0].z[k]); }
        this.feet.push({ rings, x0, x1, z0, z1, h: B.height[s.bi] / 10, mh: B.minHeight[s.bi] / 10 });
        for (let cx = Math.floor(x0 / 32); cx <= Math.floor(x1 / 32); cx++) for (let cz = Math.floor(z0 / 32); cz <= Math.floor(z1 / 32); cz++) {
          const key = (cx + 4096) * 8192 + (cz + 4096);
          let l = this.feetGrid.get(key);
          if (!l) this.feetGrid.set(key, (l = []));
          l.push(s.bi);
        }
      }
    }
    return this.feet[bi];
  }
  /** the other buildings whose box comes within `d` of this one's */
  around(bi: number, d: number) {
    const me = this.foot(bi), out: number[] = [];
    if (!me) return out;
    for (let cx = Math.floor((me.x0 - d) / 32); cx <= Math.floor((me.x1 + d) / 32); cx++) for (let cz = Math.floor((me.z0 - d) / 32); cz <= Math.floor((me.z1 + d) / 32); cz++) {
      for (const b of this.feetGrid.get((cx + 4096) * 8192 + (cz + 4096)) ?? []) {
        if (b === bi || out.includes(b)) continue;
        const o = this.feet![b]!;
        if (o.x0 <= me.x1 + d && o.x1 >= me.x0 - d && o.z0 <= me.z1 + d && o.z1 >= me.z0 - d) out.push(b);
      }
    }
    return out;
  }
  /** the top of the tallest other building standing at (x, z) with its foot under `under` (0: none; a courtyard is open air) */
  topAt(x: number, z: number, self: number, under = Infinity) {
    this.foot(self);
    let best = 0;
    for (const b of this.feetGrid.get((Math.floor(x / 32) + 4096) * 8192 + (Math.floor(z / 32) + 4096)) ?? []) {
      if (b === self) continue;
      const o = this.feet![b]!;
      if (o.h <= best || o.mh >= under || x < o.x0 || x > o.x1 || z < o.z0 || z > o.z1) continue;
      let inside = false;
      for (const r of o.rings) for (let k = 0, j = r.x.length - 1; k < r.x.length; j = k++) {
        if ((r.z[k] > z) !== (r.z[j] > z) && x < ((r.x[j] - r.x[k]) * (z - r.z[k])) / (r.z[j] - r.z[k]) + r.x[k]) inside = !inside;
      }
      if (inside) best = o.h;
    }
    return best;
  }
  /** with the ridged roofs (`ridged`, as the build was asked for) the cornice and the eave stand out only over open
   *  air: how far, edge by edge of each ring. An edge of the outer ring keeps its EAVE where no other building stands
   *  within it at any height; a courtyard's edges (the holes) carry none. Null: every edge as before */
  ridged = false;
  private eaveOut = new Map<number, number[][] | null>();
  eaveEdges(P: Prep): number[][] | null {
    if (!this.ridged || P.crenel || P.cathedral || P.sempione || P.monument) return null;
    let e = this.eaveOut.get(P.bi);
    if (e !== undefined) return e;
    e = P.rings.map((rr, ri) => {
      const n = rr.x.length, d: number[] = [];
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n, ex = rr.x[j] - rr.x[k], ez = rr.z[j] - rr.z[k], l = Math.hypot(ex, ez) || 1;
        let out = ri === 0 && P.corniceH > 0 ? EAVE : 0;
        if (out) {
          const nx = (P.signs[ri] * ez) / l, nz = (-P.signs[ri] * ex) / l, m = Math.max(3, Math.ceil(l / 1.2));
          look: for (let q = 0; q < m; q++) {
            const t = 0.02 + (0.96 * q) / (m - 1);
            for (const o of [0.15, 0.48]) if (this.topAt(rr.x[k] + ex * t + nx * o, rr.z[k] + ez * t + nz * o, P.bi) > 0) { out = 0; break look; }
          }
        }
        d.push(out);
      }
      return d;
    });
    this.eaveOut.set(P.bi, e);
    return e;
  }
  /** a wall is blind where a neighbour at least 70% as tall stands right against it along its whole length */
  party(p: Prep, ax: number, az: number, bx: number, bz: number, nx: number, nz: number) {
    return this.against(p, ax, az, bx, bz, nx, nz) > 0;
  }
  /** the same test, giving the height of the tallest neighbour met along the wall (0: the wall is not blind) */
  against(p: Prep, ax: number, az: number, bx: number, bz: number, nx: number, nz: number) {
    let tallest = 0;
    for (const t of [0.2, 0.5, 0.8]) {
      const x = ax + (bx - ax) * t + nx * 0.6, z = az + (bz - az) * t + nz * 0.6;
      const h = this.heightAt(x, z, p.bi);
      if (h < p.h * 0.7) return 0;
      if (h > tallest) tallest = h;
    }
    return tallest;
  }

  /** `prep`, kept: a roof asks for its neighbours' eaves before their turn comes */
  private preps = new Map<number, Prep | null>();
  prepOf(s: Site): Prep | null {
    let p = this.preps.get(s.bi);
    if (p === undefined) this.preps.set(s.bi, (p = this.prep(s)));
    return p;
  }
  /** the line of a building's eave: its outer ring carried out where an edge has an overhang (null: it has none, or keeps the older eaves) */
  private eaveLines = new Map<number, Ring | null>();
  eaveLine(bi: number): Ring | null {
    let r = this.eaveLines.get(bi);
    if (r !== undefined) return r;
    const P = this.prepOf(this.list[bi]), e = P ? this.eaveEdges(P) : null;
    r = P && e && e[0].some((d) => d > 0) ? offsetRingEdges(P.rings[0], P.signs[0], e[0]) : null;
    this.eaveLines.set(bi, r);
    return r;
  }
  prep(s: Site): Prep | null {
    const B = this.f.buildings, C = B.coords, bi = s.bi;
    if (this.replaced.has(bi)) return null;
    const cathedral = this.cathedral(bi), sem = this.site(bi);
    // (a toll house's pavilion: its walls stop under the copper pyramid the part's height includes)
    const h = cathedral ? CATH_H[0] : sem?.kind === 'pavilion' ? B.height[bi] / 10 - PAVILION_ROOF : B.height[bi] / 10, mh = B.minHeight[bi] / 10;
    const kind = B.kind[bi] & 7, flags = B.kind[bi];
    const r = rand(bi * 7919 + 13);
    const rings: Ring[] = [], signs: number[] = [];
    let st = s.start;
    for (const len of [s.outerLen, ...s.holeLens]) {
      const rr: Ring = { x: [], z: [] };
      for (let k = 0; k < len; k++) { rr.x.push(C[(st + k) * 2] / 10); rr.z.push(C[(st + k) * 2 + 1] / 10); }
      let sign = signedArea(rr) > 0 ? 1 : -1;
      if (rings.length > 0) sign = -sign;
      rings.push(rr); signs.push(sign);
      st += len;
    }
    if (flags & 32) for (let ri = 0; ri < rings.length; ri++) rings[ri] = offsetRing(rings[ri], signs[ri], -0.08);
    const area = Math.abs(signedArea(rings[0]));
    const historic = kind === 4;
    // a fortress is bare brick, and so are the Castello's outworks (what stands in its courts or within 45 m of its
    // walls: it stands alone in its park; round any other fortress 45 m reaches the houses across the street);
    // an ordinary old house tagged historic is a palazzo like its neighbours, however large: taken as a fortress for its
    // 2,500 m2, a palazzo on Corso Magenta or Via Manzoni stood as a long blank wall of brick along the street (the 35
    // of the 76 taken for their size alone; a tall one, over 30 m, is still a tower of brick)
    const fortress = historic && (h > 30 || this.castle.some((q) => this.within(q, rings[0].x[0], rings[0].z[0], 45)));
    // (the map gives a fortress's stone towers a grey: those are dressed stone, not brick)
    const greyFort = fortress && B.wall[bi] >= 0 && hex(B.wall[bi])[0] < hex(B.wall[bi])[2] * 1.4;
    // (a modern office, flag 128 from the map, has the towers' glass walls whatever its height)
    // (what the house is used for, src/city/facadeTypes.ts: a glass block has the towers' walls whatever its height)
    const use = typeOf(this.f, bi), look = lookOf(this.f, bi);
    const tall = !historic && kind !== 1 && (kind === 3 || h > 45 || (flags & 128) !== 0 || (use === FT.Glass && h - mh >= 9));
    const taggedPart = (flags & 16) !== 0;
    const spire = kind === 1 && taggedPart && area < 45 && h > 14;
    // (a church by its tags that the map draws as a plain building is a church all the same: seven of them stood as
    // flats over shops, Santa Maria della Passione and San Fedele among them)
    const sacred = kind === 1 || B.wall[bi] === 0xece6dc || (use === FT.Church && !fortress && !tall);
    let wall: [number, number, number];
    if (B.wall[bi] === 0xece6dc || spire) wall = LANDMARK_WALL;
    else if (greyFort) wall = FORT_STONE;
    else if (fortress) wall = BRICK[Math.floor(r * BRICK.length)];
    else if (B.wall[bi] >= 0) wall = hex(B.wall[bi]);
    else if (tall) wall = MODERN[Math.floor(r * MODERN.length)];
    else if (kind === 1) wall = LANDMARK_WALL;
    else wall = WALLS[Math.floor(r * WALLS.length)];
    // (a type built of stone or panels is that stone whatever plaster the map gives the house; the others take their
    // type's walls only where the map gives none)
    // (a historic palazzo that is a bank, a public building, a museum, a school or a hotel is drawn as one, in the
    // map's own colour: 37 of them stood as flats with shutters over shops. One that is offices stays a palazzo.)
    // (and one of the modern movement, Gio Ponti's Montedoria, is drawn as the modern block it is, build-uses.ts)
    const oldType = historic && !fortress && (!!TYPE_RULES[use]?.classic || use === FT.Modern);
    const typed = (!historic || oldType) && !tall && kind !== 1 && !spire && B.wall[bi] !== 0xece6dc ? typeWall(use, r, look) : null;
    if (typed && (B.wall[bi] < 0 || (!historic && (TYPE_RULES[use]?.body ?? 0) > 0))) wall = typed;
    // (a church the uses know as brick, Milan's basilicas, is brick whatever pale stone the map's default gives it)
    // and one of stone or plaster takes Milan's warm ones where the map gives it no colour (the default was a white
    // no church here is); its bell tower is of the same stuff
    const mapBrick = B.wall[bi] >= 0 && brickTone(hex(B.wall[bi]));
    if (use === FT.Church && B.wall[bi] !== 0xece6dc && !cathedral && !tall && (lookFamily(look) === 3 || mapBrick || B.wall[bi] < 0) && !fortress) wall = churchWall(look, lookFamily(look) === 3 || mapBrick);
    const isPart = mh > 0;
    // sheds, kiosks and garden walls carry no storeys
    const low = h - mh < 4.5;
    // a monument: a tagged part under 150 m2 and 15 m standing in a square, not a church's or a landmark's (the
    // equestrian king before the Duomo, mapped as four parts, stood as a house with a laundry's sign and a roof of
    // tiles): plain stone, flat, its bronze as bronze
    let mx = 0, mz = 0;
    for (let k = 0; k < rings[0].x.length; k++) { mx += rings[0].x[k]; mz += rings[0].z[k]; }
    const monument = taggedPart && area < 150 && h <= 15 && kind !== 1 && B.wall[bi] !== 0xece6dc && this.square(mx / rings[0].x.length, mz / rings[0].z.length);
    // a station of the railway reads as one: glass and white concrete, a flat parapet; a grand station hall and its
    // wings, pale stone with tall arched bays under a cornice (src/render/look/bareGlsl.ts, STATION_WALL, GRAND_HALL_WALL)
    const stn = this.stations.get(bi);
    const station = !stn ? 0 : stn.grand ? 2 : 1;
    if (station && B.wall[bi] < 0) wall = station === 2 ? GRAND_STONE : STATION_WALL;
    if (monument) wall = B.wall[bi] >= 0 && hex(B.wall[bi])[1] > hex(B.wall[bi])[0] * 1.2 ? BRONZE : FORT_STONE;
    if (sem) wall = sem.kind === 'pavilion' ? PAVILION_STONE : ARCH_STONE;
    // (a historic palazzo never takes the plain modern front, style 2, and its flat roof of gravel: one by Cordusio
    // went from tiles to gravel when it stopped being taken for a fortress)
    const brick = this.brick.has(bi), stone = this.stone.has(bi);
    const style = station || brick || sem?.kind === 'pavilion' ? 3 : sem || monument || stone || sacred || fortress || low ? 30 : tall ? 3 : !historic && rand(bi + 77) < 0.16 ? 2 : rand(bi + 5) < 0.5 ? 0 : 1;
    // (the Castello's own walls end in a corbel table and merlons: its brick curtain walls and its two round towers of
    // grey stone, which stood as pale silos under a cone)
    const castello = fortress && !low && this.castle.some((q) => this.within(q, rings[0].x[0], rings[0].z[0], 45));
    // (the roof by what the house is: an office block of seven storeys and more, a modern block and a stadium's ring
    // and stands end in a parapet round a flat roof, as the glass blocks do; every other typed building keeps a
    // pitched roof of tiles, whatever the map says of it. A stand is flat however low it is, src/city/facadeRules.ts)
    const flatTop = (style < 3 || use === FT.Sports) && (!historic || oldType) && !isPart && flatByType(use, h - mh, area);
    const corniceH = station === 1 || brick || tall || flatTop || h < 6 ? 0 : castello ? CORBEL_H : CORNICE_H;
    const wallTop = h - corniceH;
    const church = style === 30 && sacred && !cathedral && !spire && !monument && !sem && !fortress && wallTop - mh >= 7.5 && use === FT.Church;
    const plan = planFacade(bi, style, wallTop - mh, isPart, historic && !oldType ? 0 : use, shopsOf(this.f, bi));
    return {
      bi, h, mh, kind, flags, wall, style, rings, signs, corniceH, wallTop,
      type: plan.type, classic: plan.type ? TYPE_RULES[plan.type]!.classic : style < 2, hi: style < 3 ? 4096 * plan.type + 65536 * (shopsOf(this.f, bi) + 1) : 0,
      plan, tall, sacred, isPart, spire, canopy: kind === 5,
      // (a front of panels, cladding or ribbons ends in a plain eave of its own stuff, not a stone cornice on a bed mould)
      flatTop, plainEave: plan.type > 0 && !TYPE_RULES[plan.type]!.classic,
      // (a church given a red wall by the map is brick like a fortress)
      crenel: castello,
      station, stationRow: stn ? stn.row : -1, cathedral, monument, sempione: sem, brick,
      // (a church's brick and stone are 6 and 7: the wall shader draws its openings over them)
      bare: (church ? 5 : 0) + (greyFort ? (castello ? 4 : 2) : fortress || (sacred && wall[0] > wall[2] * 1.5 && wall[1] < wall[0] * 0.72) ? 1 : sacred || monument || sem || stone ? 2 : 3),
      church, churchFront: church ? this.churchFront(bi, rings[0], signs[0]) : -1,
    };
  }
  /**
   * A church's front: of the outline's edges 7 to 36 m long with open ground before them, the one that faces a
   * square most, a short end of the building before a long side (the edge's index, -1: none).
   */
  churchFront(bi: number, r: Ring, sign: number): number {
    const n = r.x.length;
    let longest = 0;
    for (let k = 0; k < n; k++) longest = Math.max(longest, Math.hypot(r.x[(k + 1) % n] - r.x[k], r.z[(k + 1) % n] - r.z[k]));
    let best = -1, bs = 0.5;
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n, ax = r.x[k], az = r.z[k], dx = r.x[j] - ax, dz = r.z[j] - az, len = Math.hypot(dx, dz);
      if (len < 5.5 || len > 36) continue;
      const nx = (sign * dz) / len, nz = (-sign * dx) / len;
      let probes = 0, built = 0, squared = 0;
      for (const t of [0.25, 0.5, 0.75]) for (const d of [4, 10, 18, 28, 40]) {
        const x = ax + dx * t + nx * d, z = az + dz * t + nz * d;
        probes++;
        if (this.standing(x, z, bi) === 2) built++; else if (this.square(x, z)) squared++;
      }
      if (built * 3 > probes) continue;
      // (of two open ends the wider, up to a nave's 14 m, and the one that looks west: a church's apse is to the east)
      const score = (2 * squared + (probes - built)) / probes + (len <= longest * 0.7 ? 0.6 : 0) + 0.3 * Math.min(1, len / 14) + 0.35 * Math.max(0, -nx);
      if (score > bs) { bs = score; best = k; }
    }
    return best;
  }
}

/** a train shed's ribs along its length: its columns stand at each */
const shedRibs = (sh: Shed) => Math.max(1, Math.round((sh.a1 - sh.a0) / 14.4));
/**
 * A train shed's structure for the count of what holds the city's slabs up (tools/world/slab-report.ts): its columns
 * under each vault's springing, at each rib, and the girders along the springings between them; null where `bi` is
 * no shed's.
 */
export function shedStructure(f: CityFile, bi: number): Structure | null {
  if ((f.buildings.kind[bi] & 7) !== 5) return null;
  const sh = sitesOf(f).shed(bi);
  if (!sh) return null;
  const { ux, uz, a0, a1, cuts } = sh, vx = -uz, vz = ux, ribs = shedRibs(sh), index = slabStructures(f).index;
  const cols: number[] = [], beams: number[] = [];
  const at = (a: number, b: number) => [ux * a + vx * b, uz * a + vz * b];
  // (no column on the roadway: one there is left out, as under any roof on posts)
  for (const b of cuts) for (let q = 0; q <= ribs; q++) {
    const [x, z] = at(a0 + 0.4 + ((a1 - a0 - 0.8) * q) / ribs, b);
    if (index.onRoad(x, z)) continue;
    cols.push(x, z, 0);
  }
  for (const b of cuts) beams.push(...at(a0 + 0.4, b), ...at(a1 - 0.4, b));
  return { ux, uz, a0, a1, b0: cuts[0], b1: cuts[cuts.length - 1], cols, beams, by: 'columns' };
}

let sites: Sites | null = null;
const sitesOf = (f: CityFile) => (sites ??= new Sites(f));
/** Review helper: every building as its front is drawn (the cameras of a proof, the counts of a type). */
export function frontsCensus(f: CityFile) {
  const S = sitesOf(f), out: { bi: number; use: number; type: number; style: number; h: number; mh: number; tall: boolean; flat: boolean; flatTop: boolean; plainEave: boolean; church: boolean; churchFront: number; bare: number; wall: [number, number, number]; ring: Ring }[] = [];
  for (const site of S.list) {
    const P = S.prepOf(site);
    if (P) out.push({ bi: P.bi, use: typeOf(f, P.bi), type: P.type, style: P.style, h: P.h, mh: P.mh, tall: P.tall, flat: (P.flags & 64) !== 0, flatTop: P.flatTop, plainEave: P.plainEave, church: P.church, churchFront: P.churchFront, bare: P.bare, wall: P.wall, ring: P.rings[0] });
  }
  return out;
}
const cellIndex = new Map<string, Site[]>();

/**
 * Where the eave over edge k (from vertex k to k + 1 of ring r, `sign` as the walls are built) begins and ends, in
 * metres along the wall as the detail is laid (from the edge's start, or its end where `forward` is false): the
 * corners of the eave line EAVE out, mitred with the edges either side. A convex right angle reaches EAVE past the
 * corner, an inner one stops EAVE short of it, a straight joint at the corner itself.
 */
/** a run of short edges bending one way, a bow window or a curved front, laid out as one wall (bowRuns) */
interface Bow { first: number; s0: number; s1: number; total: number; bays: number; nrm: [number, number, number, number] }
/**
 * The bow windows and curved fronts of an outline: runs of three edges and more, each under 3.6 m, turning less than
 * 50 degrees at every joint and all the same way. Mapped as short facets, each took a bay of its own: a stack of
 * narrow windows and balconies per facet, every facet lit flat, and the front read as wavy bulges. A run's bays are
 * laid along it as along one wall (a window may turn a joint), and its joints take the mean of the facets' normals,
 * so the light runs round the curve. Per edge: its run (from its first edge) and where along it the edge stands, its
 * bays and the normals at its two ends (x, z); null where the edge is not in one.
 */
function bowRuns(r: Ring, sign: number): (Bow | null)[] {
  const n = r.x.length, out: (Bow | null)[] = new Array(n).fill(null);
  const L = (k: number) => Math.hypot(r.x[(k + 1) % n] - r.x[k], r.z[(k + 1) % n] - r.z[k]);
  const dir = (k: number) => { const l = L(k) || 1; return [(r.x[(k + 1) % n] - r.x[k]) / l, (r.z[(k + 1) % n] - r.z[k]) / l]; };
  // (the turn at the joint after edge k, signed)
  const turn = (k: number) => { const a = dir(k), b = dir((k + 1) % n); return Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]); };
  const MAX = (50 * Math.PI) / 180, MIN = (3 * Math.PI) / 180;
  const bends = (k: number) => Math.abs(turn(k)) < MAX && Math.abs(turn(k)) > MIN && L(k) < 3.6 && L((k + 1) % n) < 3.6;
  if (n < 6) return out;
  // (start where a run cannot continue from the edge before)
  let k0 = -1;
  for (let k = 0; k < n && k0 < 0; k++) if (!bends((k - 1 + n) % n)) k0 = k;
  if (k0 < 0) return out;
  for (let i = 0; i < n; ) {
    const k = (k0 + i) % n;
    let m = 1;
    const sg = Math.sign(turn(k));
    while (i + m < n && bends((k0 + i + m - 1) % n) && Math.sign(turn((k0 + i + m - 1) % n)) === sg) m++;
    if (m >= 3) {
      let total = 0;
      for (let q = 0; q < m; q++) total += L((k + q) % n);
      const bays = Math.max(1, Math.round(total / BAY));
      let s = 0;
      for (let q = 0; q < m; q++) {
        const e = (k + q) % n, l = L(e), d = dir(e), nx = sign * d[1], nz = -sign * d[0];
        const prev = q > 0 ? dir((e - 1 + n) % n) : d, next = q < m - 1 ? dir((e + 1) % n) : d;
        const mean = (a: number[]) => { const x = nx + sign * a[1], z = nz - sign * a[0], l2 = Math.hypot(x, z) || 1; return [x / l2, z / l2]; };
        const na = mean(prev), nb = mean(next);
        out[e] = { first: k, s0: s, s1: s + l, total, bays, nrm: [na[0], na[1], nb[0], nb[1]] };
        s += l;
      }
    }
    i += m;
  }
  return out;
}

/** every edge of an inset ring runs the way its own edge does (none longer than a few centimetres turned round) */
function keepsTurn(r: Ring, ins: Ring) {
  const n = r.x.length;
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n, dx = r.x[j] - r.x[k], dz = r.z[j] - r.z[k], ix = ins.x[j] - ins.x[k], iz = ins.z[j] - ins.z[k];
    if (dx * ix + dz * iz < 0 && Math.hypot(ix, iz) > 0.05) return false;
  }
  return true;
}

/** A ring offset outward by its own distance at each edge (edge k from vertex k to k + 1), corners mitred */
function offsetRingEdges(r: Ring, sign: number, d: number[]): Ring {
  const n = r.x.length, ox: number[] = [], oz: number[] = [];
  const nrm = (k: number) => {
    const j = (k + 1) % n, ex = r.x[j] - r.x[k], ez = r.z[j] - r.z[k], l = Math.hypot(ex, ez) || 1;
    return [(sign * ez) / l, (-sign * ex) / l];
  };
  for (let i = 0; i < n; i++) {
    const p = (i - 1 + n) % n, [ax, az] = nrm(p), [bx, bz] = nrm(i);
    // (the point where the two edges' offset lines meet: n_p . x = n_p . v + d_p, n_i . x = n_i . v + d_i)
    const det = ax * bz - az * bx;
    if (Math.abs(det) < 0.05) { const m = Math.max(d[p], d[i]); ox.push(r.x[i] + bx * m); oz.push(r.z[i] + bz * m); continue; }
    const ox0 = (d[p] * bz - d[i] * az) / det, oz0 = (ax * d[i] - bx * d[p]) / det;
    ox.push(r.x[i] + ox0); oz.push(r.z[i] + oz0);
  }
  return { x: ox, z: oz };
}

function eaveSpan(r: Ring, sign: number, k: number, len: number, forward: boolean): [number, number] {
  const n = r.x.length, j = (k + 1) % n, p = (k - 1 + n) % n, q = (j + 1) % n;
  const dx = (r.x[j] - r.x[k]) / len, dz = (r.z[j] - r.z[k]) / len, nx = sign * dz, nz = -sign * dx;
  const normal = (a: number, b: number) => {
    const ex = r.x[b] - r.x[a], ez = r.z[b] - r.z[a], l = Math.hypot(ex, ez) || 1;
    return [(sign * ez) / l, (-sign * ex) / l];
  };
  const miter = (m: number[]) => { const c = 1 + m[0] * nx + m[1] * nz; return c < 0.15 ? 0 : (EAVE * (m[0] * dx + m[1] * dz)) / c; };
  const ta = Math.max(-3 * EAVE, Math.min(len / 2, miter(normal(p, k)))), tb = Math.max(-len / 2, Math.min(3 * EAVE, miter(normal(j, q))));
  return forward ? [ta, len + tb] : [-tb, len - ta];
}

/**
 * A grand hall's walls measure their bays along each straight run of an outline (edges turning less than 8 degrees
 * from the one before and 14 from the run's first) as one wall, from the run's middle. The shader measures along a
 * wall by its own tangent, from the world's origin: two edges of one front a degree apart, 2 km out, measured some
 * 40 m apart where they meet, and every joint of the outline cut an arch in two or set two windows side by side.
 * Per edge: what the shader takes from its own measure to have the run's (edge `sign` as the walls are built).
 */
function runOffsets(r: Ring, sign: number): Float64Array {
  const n = r.x.length, out = new Float64Array(n), L = new Float64Array(n), DX = new Float64Array(n), DZ = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n, dx = r.x[j] - r.x[k], dz = r.z[j] - r.z[k], l = Math.hypot(dx, dz);
    L[k] = l;
    if (l >= 0.05) { DX[k] = dx / l; DZ[k] = dz / l; }
  }
  const real = (k: number) => L[k] >= 0.05, dot = (a: number, b: number) => DX[a] * DX[b] + DZ[a] * DZ[b];
  const NEXT = Math.cos((8 * Math.PI) / 180), FIRST = Math.cos((14 * Math.PI) / 180);
  // (start at a corner, so no run is split where the outline closes; a ring with none is one run)
  let k0 = -1;
  for (let k = 0; k < n && k0 < 0; k++) {
    if (!real(k)) continue;
    let p = (k - 1 + n) % n;
    while (p !== k && !real(p)) p = (p - 1 + n) % n;
    if (p === k || dot(k, p) < NEXT) k0 = k;
  }
  if (k0 < 0) k0 = 0;
  const runs: number[][] = [];
  let cur: number[] = [], first = -1, last = -1;
  for (let i = 0; i < n; i++) {
    const k = (k0 + i) % n;
    if (real(k) && first >= 0 && (dot(k, last) < NEXT || dot(k, first) < FIRST)) { runs.push(cur); cur = []; first = -1; }
    cur.push(k);
    if (real(k)) { if (first < 0) first = k; last = k; }
  }
  runs.push(cur);
  for (const run of runs) {
    let total = 0;
    for (const k of run) total += L[k];
    let along = 0;
    for (const k of run) {
      // (the wall's normal as the walls loop makes it; its measure runs along the edge for an outline turning the other way)
      const nx = sign * DZ[k], nz = -sign * DX[k];
      out[k] = r.x[k] * nz - r.z[k] * nx + sign * (along - total / 2);
      along += L[k];
    }
  }
  return out;
}

/** a platform's paving, its white edge, its yellow line and its sides */
const PLATFORM_PAVING: [number, number, number] = [150, 147, 140], PLATFORM_EDGE: [number, number, number] = [214, 210, 198], PLATFORM_LINE: [number, number, number] = [222, 176, 38], PLATFORM_SIDE: [number, number, number] = [138, 133, 124];
/** the stations' roofs on posts by their shape (src/city/canopies.ts Profile): Porta Garibaldi's platform roofs in
 *  grey concrete with white edges; Cadorna's, a pale membrane over a rust-brown fascia; Cadorna's canopy over its
 *  square, glass (style 26) in a teal frame on red columns */
const PROFILE_LOOKS: Record<number, SlabLook> = {
  1: { top: [146, 146, 142], soffit: [210, 206, 198], frame: [206, 202, 194], fwTop: 22, fwSoffit: 25, fwFrame: 30 },
  2: { top: [204, 200, 192], soffit: [206, 202, 194], frame: [122, 82, 62], fwTop: 22, fwSoffit: 25, fwFrame: 30 },
  3: { top: [70, 112, 116], soffit: [150, 176, 178], frame: [67, 139, 148], fwTop: 26, fwSoffit: 26, fwFrame: 30, cols: [170, 44, 38] },
};
/** a roof on posts in concrete (its top a weathered grey, its underside a paler one), or in the colour the map gives
 *  its roof (Cadorna's canopy over its square, painted steel) */
const CANOPY_TOP: [number, number, number] = [150, 152, 150], CANOPY_FRAME: [number, number, number] = [190, 186, 178], CANOPY_SOFFIT: [number, number, number] = [208, 204, 196];
const canopyLook = (col: number): SlabLook => {
  const c = col >= 0 ? hex(col) : null;
  return { top: c ? [c[0] * 0.9, c[1] * 0.9, c[2] * 0.9] : CANOPY_TOP, soffit: c ? [Math.min(255, c[0] * 0.6 + 90), Math.min(255, c[1] * 0.6 + 90), Math.min(255, c[2] * 0.6 + 90)] : CANOPY_SOFFIT, frame: c ?? CANOPY_FRAME, fwTop: 22, fwSoffit: 25, fwFrame: 30 };
};

/** The city's building mesh for the redesign. Roofs follow the classic builder's rules. */
/** `chunk`: the side of a cell of house blocks (m). `occluders`: every wall that stands on the ground, as drawn (ax, az, bx, bz, top).
 *  `passages`: for the follow camera (src/render/cameraClear.ts), the walls the passages through the houses add, the
 *  house's front over each mouth (ax, az, bx, bz, top, its foot: the passage's top) and the passage's own walls (from
 *  the ground, as high as the house), and each passage's floor under its ceiling (the ceiling's height, the count of
 *  points, then x, z each). */
/** the roofs' pitch (rise per metre of run: 26 degrees, coppi laid on a Lombard roof) and the furthest a slope runs in from its eave (m) */
const ROOF_PITCH = 0.5, ROOF_RUN = 9.5;
/** the runs tried in turn for a block deeper than the last left room for, and half the width of the jogs taken out of a roof's outline (m) */
const ROOF_RUNS = [ROOF_RUN, 14, 20, 30], ROOF_CALM = 0.75;
/** a neighbour this much lower than the eave, or lower still, is no wall to end the roof against: the roof slopes down toward it */
const GABLE_DROP = 2.5;

/** `opts.roofs`: pitched roofs meet in ridges, hips and gables (./roofs.ts); without it, a slope round a level top */
/** the measures the ridged roofs are built to: with the map's buildings, the key of a file of roofs (./roofBake.ts) */
export const ROOF_MEASURES = [ROOF_PITCH, ...ROOF_RUNS, ROOF_CALM, GABLE_DROP, EAVE];
/** what a building's roof came to, for tools/world/check-roofs.ts: each kind's run of indices in its chunk's mesh */
export interface RoofProbe { bi: number; h: number; mh: number; rings: Ring[]; pos: F32; idx: U32; runs: [string, number, number][]; region?: Ring[]; gabled?: boolean; planes?: number[]; pitch?: number; fort?: boolean }
/**
 * Where a house stands on the ground (src/city/lift.ts). Its floor is at the highest ground round its outline, every
 * ring of it, courtyards included, so no door is under the pavement; where the survey gives the house's own foot
 * (src/sim/ground.ts footOf), at that foot instead, within BURY under the highest ground and RAISE over it. Under the
 * floor a plinth of dressed stone runs down below the ground all round (plinthEdge). A long house on falling ground
 * follows its slope: its floor a plane, the ground's own tilt along it (TILT_*), no lower than the ground anywhere
 * round it, so its plinth stays low from end to end. A roof on posts (a canopy) is laid on the ground post by post
 * instead (`each`). `up(x, z)`: the floor under (x, z); `lift`: the floor at the outline's middle; `fall`: the
 * tallest the plinth stands out of the ground. Level ground: all 0.
 */
export interface HouseGround { lift: number; low: number; each: boolean; up: (x: number, z: number) => number; fall: number; survey?: number; tilt?: [number, number] }
const LEVEL_HOUSE: HouseGround = { lift: 0, low: 0, each: false, up: () => 0, fall: 0 };
/** how far under the highest ground round it a house may stand on its surveyed foot, and how far over (m) */
const BURY = 0.25, RAISE = 1.5;
/** a house follows the slope when the ground falls more than TILT_FALL along it and it is TILT_LEN long, to TILT_MAX */
const TILT_FALL = 0.8, TILT_LEN = 30, TILT_MAX = 0.05;
export function houseGround(L: Lift | undefined, P: { rings: Ring[]; canopy: boolean; bi?: number }): HouseGround {
  if (!L || !L.any) return LEVEL_HOUSE;
  if (P.canopy) return { lift: 0, low: 0, each: true, up: (x, z) => L.under(x, z), fall: 0 };
  const G = L.ground, xs: number[] = [], zs: number[] = [], gs: number[] = [];
  let hi = -Infinity, lo = Infinity;
  for (const r of P.rings) {
    const n = r.x.length;
    for (let k = 0; k < n; k++) {
      const ax = r.x[k], az = r.z[k], bx = r.x[(k + 1) % n], bz = r.z[(k + 1) % n], m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let q = 0; q < m; q++) {
        const x = ax + ((bx - ax) * q) / m, z = az + ((bz - az) * q) / m, g = G.at(x, z);
        xs.push(x); zs.push(z); gs.push(g);
        if (g > hi) hi = g;
        if (g < lo) lo = g;
      }
    }
  }
  const N = gs.length;
  let cx = 0, cz = 0;
  for (let i = 0; i < N; i++) { cx += xs[i] / N; cz += zs[i] / N; }
  const sf = P.bi !== undefined ? G.footOf(P.bi) : undefined;
  const floor = sf !== undefined ? Math.min(hi + RAISE, Math.max(hi - BURY, sf)) : hi;
  let up: (x: number, z: number) => number = () => floor, fall = floor - lo, tilt: [number, number] | undefined;
  if (hi - lo > TILT_FALL) {
    // (the ground's own tilt along the house: a plane by least squares through the ground round it)
    let ext = 0;
    for (let i = 0; i < N; i += 4) for (let j = i + 4; j < N; j += 4) ext = Math.max(ext, Math.hypot(xs[i] - xs[j], zs[i] - zs[j]));
    if (ext >= TILT_LEN) {
      let sxx = 0, szz = 0, sxz = 0, sxg = 0, szg = 0, mg = 0;
      for (let i = 0; i < N; i++) mg += gs[i] / N;
      for (let i = 0; i < N; i++) { const dx = xs[i] - cx, dz = zs[i] - cz, dg = gs[i] - mg; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; sxg += dx * dg; szg += dz * dg; }
      const det = sxx * szz - sxz * sxz;
      if (det > 1e-6) {
        let tx = (sxg * szz - szg * sxz) / det, tz = (szg * sxx - sxg * sxz) / det;
        const t = Math.hypot(tx, tz);
        if (t > TILT_MAX) { tx *= TILT_MAX / t; tz *= TILT_MAX / t; }
        // (no lower than the ground anywhere round it)
        let a = -Infinity;
        for (let i = 0; i < N; i++) a = Math.max(a, gs[i] - tx * (xs[i] - cx) - tz * (zs[i] - cz));
        let tfall = 0;
        for (let i = 0; i < N; i++) tfall = Math.max(tfall, a + tx * (xs[i] - cx) + tz * (zs[i] - cz) - gs[i]);
        if (tfall < fall - 0.4) { up = (x, z) => a + tx * (x - cx) + tz * (z - cz); fall = tfall; tilt = [tx, tz]; }
      }
    }
  }
  return { lift: up(cx, cz), low: lo - PLINTH_FOOT, each: false, up, fall: Math.max(0, fall), ...(sf !== undefined ? { survey: sf } : {}), ...(tilt ? { tilt } : {}) };
}
/** how far a plinth reaches under the lowest ground (m), and the least fall along a house that gets one */
export const PLINTH_FOOT = 0.3, PLINTH_MIN = 0.03;
/**
 * A plinth's foot along one edge of a house's outline, from (ax, az) to (bx, bz): PLINTH_FOOT under the lowest ground
 * along the edge, as heights under the floor at the two ends (negative, 0 where the floor itself is under it).
 */
export function plinthEdge(L: Lift, gr: HouseGround, ax: number, az: number, bx: number, bz: number): [number, number] {
  const m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
  let g = Infinity;
  for (let q = 0; q <= m; q++) g = Math.min(g, L.ground.at(ax + ((bx - ax) * q) / m, az + ((bz - az) * q) / m));
  const foot = g - PLINTH_FOOT;
  return [Math.min(0, foot - gr.up(ax, az)), Math.min(0, foot - gr.up(bx, bz))];
}
/** the houses that stood on a plinth in the last build, and the tallest plinth (m) */
export const plinthStats = { houses: 0, plinths: 0, tallest: 0, over1m: 0, tilted: 0 };

export function buildBuildingsNext(f: CityFile, chimneys: F32, chunk = CHUNK, opts: { roofs?: boolean; probe?: RoofProbe[]; baked?: Map<number, HipRoof | null> | null; collect?: Map<number, HipRoof | null>; lift?: Lift } = {}): { chunks: NextChunk[]; tris: number; pitched: number; cells: string[]; occluders: Float32Array; passages: { walls: Float32Array; rooms: Float32Array } } {
  const S = sitesOf(f);
  const L = opts.lift;
  plinthStats.houses = plinthStats.plinths = plinthStats.tallest = plinthStats.over1m = plinthStats.tilted = 0;
  S.ridged = !!opts.roofs;
  const kiosks = pavedKiosks(f);
  const occ = new F32(), passWalls = new F32(), passRooms = new F32();
  type Acc = { p: F32; nrm: F32; col: U8; fac: F32; f2: F32; idx: U32; minX: number; maxX: number; minZ: number; maxZ: number };
  const acc = new Map<string, Acc>();
  let tris = 0, pitched = 0;

  let openProbe: RoofProbe | null = null;
  const closeProbe = () => {
    const last = openProbe?.runs[openProbe.runs.length - 1];
    if (last && last[2] < 0) last[2] = openProbe!.idx.n;
    openProbe = null;
  };
  for (const site of S.list) {
    closeProbe();
    const P = S.prepOf(site);
    // (a statue on the arch is the arch's own; a toll house's outline is the ground its pavilion stands on: its podium
    // is the pavilion's, drawn below)
    if (!P || P.sempione?.kind === 'statue' || P.sempione?.kind === 'plinth') continue;
    const { bi, h, mh, rings, signs, wall, style, corniceH, wallTop, plan } = P;
    // (a plain eave: the slab's edge, a shade under the wall's own colour)
    const eaveBand: [number, number, number] = [wall[0] * 0.86, wall[1] * 0.85, wall[2] * 0.83];
    const x0 = rings[0].x[0], z0 = rings[0].z[0];
    const hole = kiosks.get(bi);
    // (a station with a name carries its lettering in the relief, and nothing else)
    if (!P.canopy && !P.spire && style !== 30 && (style !== 3 || (P.station === 1 && P.stationRow >= 0))) {
      const ck = `${Math.floor(x0 / DETAIL_CELL)},${Math.floor(z0 / DETAIL_CELL)}`;
      let l = cellIndex.get(ck);
      if (!l) cellIndex.set(ck, (l = []));
      l.push(site);
    }
    const key = `${Math.floor(x0 / chunk)},${Math.floor(z0 / chunk)}`;
    let a = acc.get(key);
    if (!a) acc.set(key, (a = { p: new F32(), nrm: new F32(), col: new U8(), fac: new F32(), f2: new F32(), idx: new U32(), minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9 }));
    const A = a;
    let g0 = 0, g1 = 0, g2 = 0, g3 = 0;
    // (on the ground: the house lifted whole, or a roof on posts post by post)
    const gr = houseGround(L, P), lift = gr.lift, each = gr.each, up = gr.up;
    const v = (x: number, y: number, z: number, nx: number, ny: number, nz: number, c: [number, number, number], fx: number, fy: number, fz: number, fw: number) => {
      A.p.p3(x, y + up(x, z), z); A.nrm.p3(nx, ny, nz); A.col.push3(c); A.fac.p4(fx, fy, fz, fw); A.f2.p4(g0, g1, g2, g3);
      if (x < A.minX) A.minX = x; if (x > A.maxX) A.maxX = x;
      if (z < A.minZ) A.minZ = z; if (z > A.maxZ) A.maxZ = z;
      return A.p.n / 3 - 1;
    };
    const quad = (p: number[][], n: [number, number, number], c: [number, number, number], fc: number[][], fw: number) => {
      const ids = p.map((q, k) => v(q[0], q[1], q[2], n[0], n[1], n[2], c, fc[k][0], fc[k][1], fc[k][2], fw));
      const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
      const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
      if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) A.idx.quad(ids[0], ids[1], ids[2], ids[3]);
      else A.idx.quad(ids[0], ids[3], ids[2], ids[1]);
      tris += 2;
    };
    const tri3 = (p: number[][], n: [number, number, number], c: [number, number, number], fc: number[][], fw: number) => {
      const ids = p.map((q, k) => v(q[0], q[1], q[2], n[0], n[1], n[2], c, fc[k][0], fc[k][1], fc[k][2], fw));
      const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
      const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
      if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) A.idx.p3(ids[0], ids[1], ids[2]); else A.idx.p3(ids[0], ids[2], ids[1]);
      tris++;
    };
    const Z4 = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];

    // a kiosk the roadway was paved round (src/city/placement.ts, rule 4) stands on an island: the hole the asphalt
    // keeps for it, drawn in the pavements' poured asphalt a centimetre over the street's own kerb round it
    if (hole) {
      const flat: number[] = [];
      for (let k = 0; k < hole.x.length; k++) flat.push(hole.x[k], hole.z[k]);
      const tri = earcut(flat, [], 2), base = A.p.n / 3;
      for (let k = 0; k < hole.x.length; k++) v(hole.x[k], ISLAND_TOP, hole.z[k], 0, 1, 0, ISLAND_PAVE, hole.x[k], hole.z[k], 0, 22);
      pushUp(A.idx, tri, flat, base);
      tris += tri.length / 3;
    }
    // (an edicola, kind 6 from the map: the street kit draws it, src/render/streetLife.ts)
    if (P.kind === 6) continue;

    // a plinth of dressed stone where the ground falls away along the house: from under the lowest ground along each
    // edge up to its floor, round every ring of its outline, courtyards included (a house standing on another, or on
    // posts, has none)
    if (L?.any) {
      plinthStats.houses++;
      const fall = gr.fall;
      if (!each && mh === 0 && fall > PLINTH_MIN) {
        plinthStats.plinths++; plinthStats.tallest = Math.max(plinthStats.tallest, fall); if (fall > 1) plinthStats.over1m++;
        if (gr.tilt) plinthStats.tilted++;
        for (let ri = 0; ri < rings.length; ri++) {
          const rr = rings[ri], sign = signs[ri], n = rr.x.length;
          for (let k = 0; k < n; k++) {
            const j = (k + 1) % n, ax = rr.x[k], az = rr.z[k], bx = rr.x[j], bz = rr.z[j], dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
            if (len < 0.05) continue;
            const [ya, yb] = plinthEdge(L, gr, ax, az, bx, bz), H = -Math.min(ya, yb);
            if (H < 0.01) continue;
            const nx = (sign * dz) / len, nz = (-sign * dx) / len;
            g0 = plan.seedRow + 64 * 2; g1 = g2 = 0; g3 = len;
            quad([[ax, ya, az], [bx, yb, bz], [bx, 0, bz], [ax, 0, az]], [nx, 0, nz], PLINTH_STONE, [[0, 0, H], [len, 0, H], [len, H, H], [0, H, H]], 30);
          }
        }
        // (and the floor over it, the whole outline at the floor's height: where a front is set back, an entrance's
        // reveals, a loggia's, the threshold is stone, not the ground the plinth stands out of)
        {
          const flat: number[] = [], holes: number[] = [];
          for (let ri = 0; ri < rings.length; ri++) {
            if (ri > 0) holes.push(flat.length / 2);
            for (let k = 0; k < rings[ri].x.length; k++) flat.push(rings[ri].x[k], rings[ri].z[k]);
          }
          const tri = earcut(flat, holes, 2), first = A.p.n / 3;
          g0 = g1 = g2 = g3 = 0;
          for (let k = 0; k < flat.length / 2; k++) v(flat[k * 2], 0, flat[k * 2 + 1], 0, 1, 0, PLINTH_STONE, flat[k * 2], flat[k * 2 + 1], 0, 22);
          pushUp(A.idx, tri, flat, first);
          tris += tri.length / 3;
        }
        g0 = g1 = g2 = g3 = 0;
      }
    }

    const sem = P.sempione;
    if (sem && sem.kind === 'arch') {
      // ---- the Arco della Pace, a triumphal arch of white marble: three passages through a body 12 m deep, the middle
      // one 6.8 m wide and 14 m high under a round vault, the side ones 3.2 by 8.2 m; on each face four colossal
      // columns on pedestals, standing in the outline's front 1.6 m, with capitals and the entablature breaking forward
      // over them; an attic with relief panels and the inscription's panel under a cornice; on it the bronze six-horse
      // chariot of Peace and a Victory on horseback at each corner. Measured across from the middle (u) and along the
      // passages (a, the front toward the city), in metres
      const { cx, cz, tx, tz, nx, nz, W, D } = sem;
      const DB = D - 1.6, HE = 16.4, HB = 18.4, HA = 24, HC = 24.6;
      const OPEN: [number, number, number][] = [[-8.4, 1.6, 6.6], [0, 3.4, 10.6], [8.4, 1.6, 6.6]];
      const COLS = [-11.6, -5.2, 5.2, 11.6];
      const marble = ARCH_STONE, relief: [number, number, number] = [214, 204, 186], bronze: [number, number, number] = [72, 84, 70];
      const P3 = (u: number, a: number, y: number) => [cx + tx * u + nx * a, y, cz + tz * u + nz * a];
      const N3 = (nu: number, na: number, ny: number): [number, number, number] => [tx * nu + nx * na, ny, tz * nu + nz * na];
      // (a polygon in a plane: its points, its normal; wound to face the way the normal does)
      const poly = (pts: number[][], n: [number, number, number], c: [number, number, number], fc: number[][], fw: number) => {
        const flat: number[] = [];
        // (laid out in the plane's own two axes for earcut: across and up, or across and along for a level face)
        for (const p of pts) flat.push(p[3], p[4]);
        const tri = earcut(flat, [], 2), base = A.p.n / 3;
        pts.forEach((p, k) => v(p[0], p[1], p[2], n[0], n[1], n[2], c, fc[k][0], fc[k][1], fc[k][2], fw));
        for (let k = 0; k < tri.length; k += 3) {
          const a = pts[tri[k]], b = pts[tri[k + 1]], d = pts[tri[k + 2]];
          const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
          const gx = e1[1] * e2[2] - e1[2] * e2[1], gy = e1[2] * e2[0] - e1[0] * e2[2], gz = e1[0] * e2[1] - e1[1] * e2[0];
          if (gx * n[0] + gy * n[1] + gz * n[2] >= 0) A.idx.p3(base + tri[k], base + tri[k + 1], base + tri[k + 2]);
          else A.idx.p3(base + tri[k], base + tri[k + 2], base + tri[k + 1]);
        }
        tris += tri.length / 3;
      };
      // (an axis-aligned box in the arch's frame, its sides in dressed stone measured in metres, its top level)
      const box = (u0: number, u1: number, a0: number, a1: number, y0: number, y1: number, c: [number, number, number], stone = true) => {
        const sides: [number, number, number, number, number, number][] = [[u0, a1, u1, a1, 0, 1], [u1, a0, u0, a0, 0, -1], [u1, a1, u1, a0, 1, 0], [u0, a0, u0, a1, -1, 0]];
        g0 = plan.seedRow + 64 * 2;
        for (const [pu, pa, qu, qa, nu, na] of sides) {
          const len = Math.hypot(qu - pu, qa - pa);
          g3 = len;
          quad([P3(pu, pa, y0), P3(qu, qa, y0), P3(qu, qa, y1), P3(pu, pa, y1)], N3(nu, na, 0), c,
            stone ? [[0, y0, y1], [len, y0, y1], [len, y1, y1], [0, y1, y1]] : Z4, stone ? 30 : 22);
        }
        g0 = g3 = 0;
        quad([P3(u0, a0, y1), P3(u1, a0, y1), P3(u1, a1, y1), P3(u0, a1, y1)], [0, 1, 0], c, Z4, 22);
      };
      // the two faces, each one polygon round its three openings (round-headed: a box to the spring, a half circle)
      for (const sg of [1, -1]) {
        const pts: number[][] = [];
        const at = (u: number, y: number) => { const p = P3(u, sg * DB, y); pts.push([p[0], p[1], p[2], u, y]); };
        at(-W, 0);
        for (const [c, hw, sp] of OPEN) {
          at(c - hw, 0); at(c - hw, sp);
          for (let i = 1; i < 16; i++) { const t = Math.PI - (Math.PI * i) / 16; at(c + hw * Math.cos(t), sp + hw * Math.sin(t)); }
          at(c + hw, sp); at(c + hw, 0);
        }
        at(W, 0); at(W, HB); at(-W, HB);
        g0 = plan.seedRow + 64 * 2; g3 = 2 * W;
        poly(pts, N3(0, sg, 0), marble, pts.map((p) => [p[3] + W, p[4], HB]), 30);
        g0 = g3 = 0;
      }
      // the passages: their sides and their vaults, facing in
      for (const [c, hw, sp] of OPEN) {
        g0 = plan.seedRow + 64 * 2; g3 = 2 * DB;
        for (const s of [-1, 1]) {
          quad([P3(c + s * hw, -DB, 0), P3(c + s * hw, DB, 0), P3(c + s * hw, DB, sp), P3(c + s * hw, -DB, sp)], N3(-s, 0, 0), marble,
            [[0, 0, sp], [2 * DB, 0, sp], [2 * DB, sp, sp], [0, sp, sp]], 30);
        }
        for (let i = 0; i < 16; i++) {
          const t0 = (Math.PI * i) / 16, t1 = (Math.PI * (i + 1)) / 16;
          const u0 = c + hw * Math.cos(t0), y0 = sp + hw * Math.sin(t0), u1 = c + hw * Math.cos(t1), y1 = sp + hw * Math.sin(t1);
          const tm = (t0 + t1) / 2;
          // (the vault's coffers: every other course of the arc a shade deeper)
          quad([P3(u0, -DB, y0), P3(u0, DB, y0), P3(u1, DB, y1), P3(u1, -DB, y1)], N3(-Math.cos(tm), 0, -Math.sin(tm)), i % 2 ? relief : marble,
            [[0, y0, HB], [2 * DB, y0, HB], [2 * DB, y1, HB], [0, y1, HB]], 30);
        }
        g0 = g3 = 0;
      }
      // its ends, its top, the attic and the cornice
      g0 = plan.seedRow + 64 * 2; g3 = 2 * DB;
      for (const s of [-1, 1]) quad([P3(s * W, -DB, 0), P3(s * W, DB, 0), P3(s * W, DB, HB), P3(s * W, -DB, HB)], N3(s, 0, 0), marble,
        [[0, 0, HB], [2 * DB, 0, HB], [2 * DB, HB, HB], [0, HB, HB]], 30);
      g0 = g3 = 0;
      quad([P3(-W, -DB, HB), P3(W, -DB, HB), P3(W, DB, HB), P3(-W, DB, HB)], [0, 1, 0], marble, Z4, 22);
      box(-W + 0.3, W - 0.3, -DB + 0.3, DB - 0.3, HB, HA, marble);
      box(-W - 0.2, W + 0.2, -DB - 0.5, DB + 0.5, HA, HC, marble);
      for (const sg of [1, -1]) {
        const fa = sg * (DB - 0.3), out = sg * 0.06;
        // the attic's panels: the inscription over the middle passage, reliefs over the side ones
        for (const [u0, u1, y0, y1] of [[-5.6, 5.6, 19.0, 23.4], [-10.6, -6.2, 19.4, 23.0], [6.2, 10.6, 19.4, 23.0], [-9.8, -7.0, 9.4, 14.6], [7.0, 9.8, 9.4, 14.6]]) {
          const a = y0 < HB ? sg * DB + out : fa + out;
          quad([P3(u0, a, y0), P3(u1, a, y0), P3(u1, a, y1), P3(u0, a, y1)], N3(0, sg, 0), relief, Z4, 22);
        }
      }
      // the columns: pedestals, fluted shafts (twelve faces), capitals, the entablature broken forward over each
      for (const sg of [1, -1]) for (const u of COLS) {
        const a0 = sg > 0 ? DB : -DB - 1.6, a1 = sg > 0 ? DB + 1.6 : -DB, ac = (a0 + a1) / 2;
        box(u - 1.1, u + 1.1, a0, a1, 0, 3.6, marble);
        const R = 0.66, S12 = 12;
        g0 = plan.seedRow + 64 * 2; g3 = 2 * Math.PI * R;
        for (let i = 0; i < S12; i++) {
          const t0 = (2 * Math.PI * i) / S12, t1 = (2 * Math.PI * (i + 1)) / S12, tm = (t0 + t1) / 2;
          const p = (t: number, y: number) => P3(u + R * Math.cos(t), ac + R * Math.sin(t), y);
          quad([p(t0, 3.6), p(t1, 3.6), p(t1, 15.2), p(t0, 15.2)], N3(Math.cos(tm), Math.sin(tm), 0), marble,
            [[R * t0, 3.6, 15.2], [R * t1, 3.6, 15.2], [R * t1, 15.2, 15.2], [R * t0, 15.2, 15.2]], 30);
        }
        g0 = g3 = 0;
        box(u - 0.95, u + 0.95, ac - 0.95, ac + 0.95, 15.2, HE, marble);
        box(u - 1.2, u + 1.2, sg > 0 ? DB : -DB - 1.7, sg > 0 ? DB + 1.7 : -DB, HE, HB, marble);
      }
      // the bronzes: a plinth over the middle with the six horses abreast and the chariot behind them, Peace standing
      // in it; at each corner a Victory on horseback. A horse: its body, its neck and head, four legs
      const horse = (u: number, a: number, y: number, dir: number, s = 1) => {
        const L = 1.2 * s, hb = 0.24 * s;
        box(u - hb, u + hb, a - L, a + L, y + 1.1 * s, y + 1.9 * s, bronze, false);
        box(u - 0.17 * s, u + 0.17 * s, a + dir * (L - 0.1 * s) - 0.35 * s, a + dir * (L - 0.1 * s) + 0.35 * s, y + 1.7 * s, y + 2.8 * s, bronze, false);
        box(u - 0.15 * s, u + 0.15 * s, a + dir * (L + 0.25 * s) - 0.3 * s, a + dir * (L + 0.25 * s) + 0.3 * s, y + 2.5 * s, y + 2.85 * s, bronze, false);
        for (const la of [-0.85, 0.85]) for (const lu of [-0.14, 0.14]) box(u + lu * s - 0.07 * s, u + lu * s + 0.07 * s, a + la * L - 0.08 * s, a + la * L + 0.08 * s, y, y + 1.15 * s, bronze, false);
      };
      // (the group is over life size: 1.4 times a horse, its figure 4 m)
      const G = 1.4, py = HC + 1.3;
      box(-5.2, 5.2, -3.4, 3.4, HC, py, marble);
      for (let i = 0; i < 6; i++) horse((-2.75 + i * 1.1) * G * 0.85, 1.2, py, 1, G);
      box(-1.6, 1.6, -3.2, -0.9, py, py + 1.8, bronze, false);
      box(-0.45, 0.45, -2.5, -1.6, py + 1.8, py + 5.6, bronze, false);
      box(-0.24, 0.24, -2.29, -1.81, py + 5.6, py + 6.3, bronze, false);
      for (const su of [-1, 1]) for (const sa of [-1, 1]) {
        const u = su * (W - 1.3), a = sa * (DB - 1.2), S = 1.1;
        box(u - 0.9, u + 0.9, a - 1.6, a + 1.6, HC, HC + 0.8, marble);
        horse(u, a, HC + 0.8, sa, S);
        box(u - 0.22, u + 0.22, a - 0.28, a + 0.28, HC + 0.8 + 1.9 * S, HC + 0.8 + 3.4 * S, bronze, false);
      }
      continue;
    }

    const shed = P.canopy ? S.shed(bi) : null;
    if (shed) {
      // ---- a train shed: barrel vaults of iron and glass along the tracks, springing 6 m up, their rise 0.38 of their
      // span (the Centrale's middle vault, 72 m across, 33 m high), or up to the height the map gives a single vault;
      // each end framed by an iron band 1.4 m deep. Drawn outside and in: the shader (style 24) lays the ribs and the glass
      const { ux, uz, a0, a1, cuts } = shed, vx = -uz, vz = ux, Y0 = 6, D = 1.4;
      const zinc: [number, number, number] = [120, 122, 124];
      const at = (a: number, b: number, y: number) => [ux * a + vx * b, y, uz * a + vz * b];
      // (a quad with a normal at each corner; wound to face the way its normals do)
      const face = (p: number[][], n: number[][], fc: number[][], fw: number, c: [number, number, number]) => {
        const ids = p.map((q, k) => v(q[0], q[1], q[2], n[k][0], n[k][1], n[k][2], c, fc[k][0], fc[k][1], fc[k][2], fw));
        const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
        const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const m = [0, 1, 2].map((d) => n[0][d] + n[1][d] + n[2][d] + n[3][d]);
        if (g[0] * m[0] + g[1] * m[1] + g[2] * m[2] >= 0) A.idx.quad(ids[0], ids[1], ids[2], ids[3]); else A.idx.quad(ids[0], ids[3], ids[2], ids[1]);
        tris += 2;
      };
      for (let j = 0; j + 1 < cuts.length; j++) {
        const s = (cuts[j + 1] - cuts[j]) / 2, cc = (cuts[j] + cuts[j + 1]) / 2;
        const rise = cuts.length === 2 && shed.tagged > Y0 + s * 0.4 ? shed.tagged - Y0 : 0.76 * s;
        const R = (s * s + rise * rise) / (2 * rise), yc = Y0 + rise - R, th = Math.asin(Math.min(1, s / R));
        const N = Math.max(6, Math.min(20, Math.round(s / 2)));
        const xs: number[] = [], ys: number[] = [], ns: number[][] = [], cs: number[] = [];
        for (let i = 0; i <= N; i++) {
          const t = -th + (2 * th * i) / N;
          xs.push(cc + R * Math.sin(t)); ys.push(yc + R * Math.cos(t));
          ns.push([vx * Math.sin(t), Math.cos(t), vz * Math.sin(t)]);
          cs.push(i === 0 ? 0 : cs[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]));
        }
        const arc = cs[N];
        for (let i = 0; i < N; i++) {
          const p = [at(a0, xs[i], ys[i]), at(a1, xs[i], ys[i]), at(a1, xs[i + 1], ys[i + 1]), at(a0, xs[i + 1], ys[i + 1])];
          const fc = [[0, cs[i], arc], [a1 - a0, cs[i], arc], [a1 - a0, cs[i + 1], arc], [0, cs[i + 1], arc]];
          const n = [ns[i], ns[i], ns[i + 1], ns[i + 1]];
          face(p, n, fc, 24, zinc);
          face(p, n.map((q) => [-q[0], -q[1], -q[2]]), fc, 24, zinc);
          // its ends' iron bands, faced both ways
          for (const [a, sg] of [[a0, -1], [a1, 1]] as const) {
            const q = [at(a, xs[i], ys[i]), at(a, xs[i + 1], ys[i + 1]), at(a, xs[i + 1], ys[i + 1] - D), at(a, xs[i], ys[i] - D)];
            for (const k of [sg, -sg]) face(q, [0, 1, 2, 3].map(() => [ux * k, 0, uz * k]), Z4, 23, IRON);
          }
        }
      }
      // its iron columns: under each vault's springing, every rib (14.4 m), from the ground to a girder 0.8 m deep
      // along the springing (the vaults stood on nothing)
      const colAt = (a: number, b: number, w: number, y0: number, y1: number, along: boolean) => {
        const [cx, , cz] = at(a, b, 0), hu = along ? 7.2 : w / 2, hv = along ? w / 2 : w / 2;
        const P4 = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]].map(([du, dv]) => [cx + ux * du + vx * dv, cz + uz * du + vz * dv]);
        for (let s4 = 0; s4 < 4; s4++) {
          const p0 = P4[s4], p1 = P4[(s4 + 1) % 4], ex = p1[0] - p0[0], ez = p1[1] - p0[1], l = Math.hypot(ex, ez) || 1;
          quad([[p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]]], [ez / l, 0, -ex / l], IRON, Z4, 30);
        }
        if (along) quad([[P4[0][0], y0, P4[0][1]], [P4[1][0], y0, P4[1][1]], [P4[2][0], y0, P4[2][1]], [P4[3][0], y0, P4[3][1]]], [0, -1, 0], IRON, Z4, 30);
      };
      for (const b of cuts) {
        const ribs = shedRibs(shed);
        for (let q = 0; q <= ribs; q++) {
          const a = a0 + 0.4 + ((a1 - a0 - 0.8) * q) / ribs, [cx, , cz] = at(a, b, 0);
          if (!slabStructures(f).index.onRoad(cx, cz)) colAt(a, b, 2 * COL_R + 0.1, 0, Y0 - 0.8, false);
        }
        for (let q = 0; q < ribs; q++) colAt(a0 + 0.4 + ((a1 - a0 - 0.8) * (q + 0.5)) / ribs, b, 0.45, Y0 - 0.8, Y0, true);
      }
      continue;
    }

    // ---- a roof on posts (src/city/canopies.ts): a slab SLAB deep with a fascia round it, its underside lit at night,
    // on columns and beams where nothing else carries it; and the columns under a raised building that has none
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
    const slabTri = (p0: number, p1: number, p2: number) => A.idx.p3(p0, p1, p2);
    if (P.canopy) {
      const st = slabStructures(f).map.get(bi) ?? null, profile = (canopyProfiles(f).get(bi) ?? 0) as Profile;
      if (st?.drop) continue;
      // (a platform's roof stands on its yard's ground, as its platform does)
      const g = profile === 1 || profile === 2 ? yardGround(f, x0, z0) : 0;
      tris += emitSlab(v, slabTri, cap, offsetRing, rings, signs, h + g, h + g - SLAB, st, profile ? PROFILE_LOOKS[profile] : canopyLook(f.buildings.roof[bi]), true, mh >= RAISED && h - mh <= 8 ? mh : undefined, profile);
      continue;
    }
    if (mh >= RAISED) {
      const st = slabStructures(f).map.get(bi);
      if (st?.cols.length) tris += emitSlab(v, slabTri, cap, offsetRing, rings, signs, h, mh, st, canopyLook(f.buildings.wall[bi]), false);
    }

    // Ghibelline merlons along the wall's head: 1.5 m wide and half a metre thick, a metre apart, each ending in a
    // swallow tail. They read the wall's own brick or stone (the same row and material as the wall under them). One
    // stands at u0 along the edge from (ax, az), tangent (tx, tz), its face o out along (nx, nz)
    const merlon = (ax: number, az: number, tx: number, tz: number, nx: number, nz: number, o: number, u0: number, along: number, len: number) => {
      const MT = 0.5, MH = 1.95, TAIL = 0.6;
      const fy0 = h - mh, ftop = fy0 + MH;
      g0 = plan.seedRow + 64 * P.bare; g3 = len;
      const at = (u: number, y: number, d: number) => [ax + tx * u + nx * (o - d), y, az + tz * u + nz * (o - d)];
      const fa = (u: number, y: number) => [along + u, fy0 + (y - h), ftop];
      const slope = Math.hypot(M_W / 2, TAIL);
      const u1 = u0 + M_W, uc = (u0 + u1) / 2, yt = h + MH, ym = yt - TAIL;
      for (const [d, sg] of [[0, 1], [MT, -1]]) {
        const nn: [number, number, number] = [nx * sg, 0, nz * sg];
        tri3([at(u0, h, d), at(u1, h, d), at(uc, ym, d)], nn, wall, [fa(u0, h), fa(u1, h), fa(uc, ym)], 30);
        tri3([at(u1, h, d), at(u1, yt, d), at(uc, ym, d)], nn, wall, [fa(u1, h), fa(u1, yt), fa(uc, ym)], 30);
        tri3([at(u0, h, d), at(uc, ym, d), at(u0, yt, d)], nn, wall, [fa(u0, h), fa(uc, ym), fa(u0, yt)], 30);
      }
      for (const [u, sg] of [[u0, -1], [u1, 1]]) {
        quad([at(u, h, MT), at(u, h, 0), at(u, yt, 0), at(u, yt, MT)], [tx * sg, 0, tz * sg], wall, [[0, fy0, ftop], [MT, fy0, ftop], [MT, ftop, ftop], [0, ftop, ftop]], 30);
        // the tail's slope on this side, falling to the middle
        quad([at(u, yt, 0), at(u, yt, MT), at(uc, ym, MT), at(uc, ym, 0)], [(-sg * tx * TAIL) / slope, M_W / 2 / slope, (-sg * tz * TAIL) / slope], wall, [[0, 0, 0], [MT, 0, 0], [MT, 1, 0], [0, 1, 0]], 30);
      }
      g0 = g1 = g2 = g3 = 0;
    };

    // ---- walls
    const gf = P.station === 2 ? S.grandFront(bi) : null;
    // (a house a street runs through at street level, src/city/passages.ts: its walls open over the passage's mouths)
    const floors = mh === 0 ? passageFloors(f).get(bi) : undefined;
    const pass = floors ? passageShape(floors, rings) : null;
    const passH = floors ? passageHeight(plan, wallTop, Math.max(...floors.map((q) => q.clear))) : 0;
    /** the edge's wall in its stretches: a mouth walled only above the passage. `u0`, `u1`: the facade's along at its
     *  ends, `vt` its up at the wall's top */
    const openWall = (ax: number, az: number, dx: number, dz: number, len: number, nx: number, nz: number, mouths: [number, number][], u0: number, u1: number, vt: number, fw: number) => {
      for (const [s0, s1, open] of wallRuns(len, mouths)) {
        const t0 = s0 / len, t1 = s1 / len, y0 = open ? passH : mh, ua = u0 + (u1 - u0) * t0, ub = u0 + (u1 - u0) * t1;
        quad([[ax + dx * t0, y0, az + dz * t0], [ax + dx * t1, y0, az + dz * t1], [ax + dx * t1, wallTop, az + dz * t1], [ax + dx * t0, wallTop, az + dz * t0]], [nx, 0, nz], wall,
          [[ua, y0 - mh, vt], [ub, y0 - mh, vt], [ub, vt, vt], [ua, vt, vt]], fw);
      }
    };
    for (let ri = 0; ri < rings.length; ri++) {
      const rr = rings[ri], sign = signs[ri], n = rr.x.length;
      // (a grand hall's, and a toll house's pavilion in the same stone and bays)
      const runs = P.station === 2 || P.sempione?.kind === 'pavilion' ? runOffsets(rr, sign) : null;
      // (a brick hall's curved end, the Triennale's apse, is a bow too: its bays laid round it, not facet by facet)
      const bows = style < 3 || P.brick ? bowRuns(rr, sign) : null;
      // (a round tower's outline is short edges: its merlons are laid along the whole round, not edge by edge)
      let short = 0, perim = 0;
      for (let k = 0; k < n; k++) { const l = Math.hypot(rr.x[(k + 1) % n] - rr.x[k], rr.z[(k + 1) % n] - rr.z[k]); perim += l; if (l < 3.4) short += l; }
      const round = P.crenel && short > perim * 0.6;
      const eave = P.crenel ? CORBEL_OUT : EAVE, eaveOut = S.eaveEdges(P)?.[ri];
      let along = 0;
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n;
        const ax = rr.x[k], az = rr.z[k], bx = rr.x[j], bz = rr.z[j];
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        const mouths = pass?.mouths.get(`${ri},${k}`);
        // (an occluder from the ground up: a wall with a passage's mouth in it, only beside the mouth)
        if (mh === 0) for (const [s0, s1, open] of wallRuns(len, mouths)) {
          if (!open) { occ.p4(ax + (dx * s0) / len, az + (dz * s0) / len, ax + (dx * s1) / len, az + (dz * s1) / len); occ.p2(wallTop + lift, 0); }
          else { passWalls.p4(ax + (dx * s0) / len, az + (dz * s0) / len, ax + (dx * s1) / len, az + (dz * s1) / len); passWalls.p2(wallTop + lift, passH + lift); }
        }
        const nx = (sign * dz) / len, nz = (-sign * dx) / len;
        const forward = (dx * nz - dz * nx) > 0;
        if (mouths) {
          // a wall with a passage's mouth in it: the facade it carries (plain, or bays as below, a bow taken flat)
          if (style === 30) { g0 = plan.seedRow + 64 * P.bare; g1 = g2 = 0; g3 = len; openWall(ax, az, dx, dz, len, nx, nz, mouths, forward ? along : along + len, forward ? along + len : along, wallTop - mh, 30); }
          else {
            const bays = Math.max(1, Math.round(len / BAY));
            const against = P.isPart ? 0 : S.against(P, ax, az, bx, bz, nx, nz), blind = against > 0;
            g0 = P.hi + plan.seedRow + 64 * wallSalt(bi, ri, k); g1 = P.brick ? -3 : P.station ? -P.station : P.sempione?.kind === 'pavilion' ? -2 : plan.floors; g2 = runs ? runs[k] : plan.groundH;
            g3 = blind ? -(Math.min(2047, Math.max(1, Math.round(len * 8))) + 2048 * Math.min(1023, Math.round(against * 4))) : len / bays;
            const far = blind ? len : bays;
            openWall(ax, az, dx, dz, len, nx, nz, mouths, forward ? 0 : far, forward ? far : 0, plan.top, style);
          }
        } else if (style === 30) {
          // plain wall: metres along and up, for the plaster and stone detail. What it is built of rides with the
          // building's row (1 bare brick, 2 dressed stone, 3 a low rendered wall); the shader of the older look reads none of it
          g0 = plan.seedRow + 64 * P.bare; g1 = g2 = 0; g3 = len;
          // (a church's wall says where it starts along the outline, and whether it is the front: its openings are laid from that)
          if (P.church && mh === 0) g2 = (ri === 0 && k === P.churchFront ? 200000 : 100000) + along;
          const ua = forward ? along : along + len, ub = forward ? along + len : along;
          const K = P.cathedral, fd = K ? (K.hiFront ? 1 : -1) : 0;
          if (K && (nx * K.ux + nz * K.uz) * fd > 0.9 && Math.abs(((ax + bx) / 2) * K.ux + ((az + bz) / 2) * K.uz - K.front) < 3) {
            // (the Duomo's front: its portals, windows and piers drawn by the shader, bareMat 5, across from the nave's
            // middle line and up from the ground)
            g0 = plan.seedRow + 64 * 5;
            const xa = -ax * K.uz + az * K.ux - K.vc, xb = -bx * K.uz + bz * K.ux - K.vc;
            quad([[ax, mh, az], [bx, mh, bz], [bx, wallTop, bz], [ax, wallTop, az]], [nx, 0, nz], wall,
              [[xa, mh, wallTop], [xb, mh, wallTop], [xb, wallTop, wallTop], [xa, wallTop, wallTop]], 30);
          } else {
            quad([[ax, mh, az], [bx, mh, bz], [bx, wallTop, bz], [ax, wallTop, az]], [nx, 0, nz], wall,
              [[ua, 0, wallTop - mh], [ub, 0, wallTop - mh], [ub, wallTop - mh, wallTop - mh], [ua, wallTop - mh, wallTop - mh]], 30);
          }
        } else {
          const bays = Math.max(1, Math.round(len / BAY));
          const against = P.isPart ? 0 : S.against(P, ax, az, bx, bz, nx, nz), blind = against > 0;
          // a blind wall has no bays: in their place it carries, as one negative number, its own length (eighths of a
          // metre, 1 to 2047) and the height of the neighbour it stands against (quarters of a metre, times 2048),
          // and runs in metres along. No rule reads a bay narrower than 2 m, so nothing else changes
          // (a station's walls: the storeys' count stands in for its variant, -1 a station, -2 a grand hall. A grand
          // hall's wall carries, in place of the ground floor's height, what the shader takes from its own measure
          // along the wall to measure along the straight run it is part of, from the run's middle; on the front, past
          // 100,000, along the front from the portico's middle)
          g0 = P.hi + plan.seedRow + 64 * wallSalt(bi, ri, k); g1 = P.brick ? -3 : P.station ? -P.station : P.sempione?.kind === 'pavilion' ? -2 : plan.floors; g2 = runs ? runs[k] : plan.groundH;
          // (an edge of the front: its normal the front's, on a line within 12 m of it: its middle block stands proud)
          if (gf && gf.bi === bi && ri === 0 && nx * gf.n[0] + nz * gf.n[1] > 0.98 && Math.abs((ax - gf.a[0]) * gf.n[0] + (az - gf.a[1]) * gf.n[1]) < 12) {
            g2 = 100000 + (ax * nz - az * nx) - (ax * gf.n[1] - az * gf.n[0] - gf.pm);
          }
          g3 = blind ? -(Math.min(2047, Math.max(1, Math.round(len * 8))) + 2048 * Math.min(1023, Math.round(against * 4))) : len / bays;
          const bow = blind ? null : bows?.[k] ?? null;
          if (bow) {
            // (a facet of a bow window: the run's bays, its salt, and the normals of its joints)
            const bw = bow.total / bow.bays;
            g0 = P.hi + plan.seedRow + 64 * wallSalt(bi, ri, bow.first); g3 = bw;
            const xa = forward ? bow.s0 / bw : (bow.total - bow.s0) / bw, xb = forward ? bow.s1 / bw : (bow.total - bow.s1) / bw;
            const na: [number, number, number] = [bow.nrm[0], 0, bow.nrm[1]], nb: [number, number, number] = [bow.nrm[2], 0, bow.nrm[3]];
            const ids = [v(ax, mh, az, na[0], 0, na[2], wall, xa, 0, plan.top, style), v(bx, mh, bz, nb[0], 0, nb[2], wall, xb, 0, plan.top, style),
              v(bx, wallTop, bz, nb[0], 0, nb[2], wall, xb, plan.top, plan.top, style), v(ax, wallTop, az, na[0], 0, na[2], wall, xa, plan.top, plan.top, style)];
            // (wound as `quad` winds a wall, to face the facet's own normal: the face's cross product is (-dz, 0, dx) times its height)
            if (-dz * nx + dx * nz >= 0) A.idx.quad(ids[0], ids[1], ids[2], ids[3]); else A.idx.quad(ids[0], ids[3], ids[2], ids[1]);
            tris += 2;
          } else {
            const ua = forward ? 0 : blind ? len : bays, ub = forward ? (blind ? len : bays) : 0;
            quad([[ax, mh, az], [bx, mh, bz], [bx, wallTop, bz], [ax, wallTop, az]], [nx, 0, nz], wall,
              [[ua, 0, plan.top], [ub, 0, plan.top], [ub, plan.top, plan.top], [ua, plan.top, plan.top]], style);
          }
        }
        g0 = g1 = g2 = g3 = 0;
        if (corniceH > 0) {
          // (flush with the wall where it carries no eave: against a neighbour, round a courtyard)
          const o = eaveOut ? eaveOut[k] : eave;
          const cax = ax + nx * o, caz = az + nz * o, cbx = bx + nx * o, cbz = bz + nz * o;
          // (the Castello's is the corbel table its merlons stand on, in the wall's own brick)
          quad([[cax, wallTop, caz], [cbx, wallTop, cbz], [cbx, h, cbz], [cax, h, caz]], [nx, 0, nz], P.crenel ? wall : P.plainEave ? eaveBand : STONE,
            [[along, 0, 0], [along + len, 0, 0], [along + len, corniceH, 0], [along, corniceH, 0]], 30);
          if (o > 0) quad([[ax, wallTop, az], [bx, wallTop, bz], [cbx, wallTop, cbz], [cax, wallTop, caz]], [0, -1, 0], P.crenel ? [wall[0] * 0.6, wall[1] * 0.6, wall[2] * 0.6] : STONE_DARK,
            [[along, 0, 0], [along + len, 0, 0], [along + len, o, 0], [along, o, 0]], 30);
        }
        if (P.crenel && len > 3.4 && !round) {
          const count = Math.floor((len - 0.9 + (M_PITCH - M_W)) / M_PITCH);
          const first = (len - (count * M_PITCH - (M_PITCH - M_W))) / 2;
          for (let m = 0; m < count; m++) merlon(ax, az, dx / len, dz / len, nx, nz, corniceH > 0 ? eave : 0, first + m * M_PITCH, along, len);
        }
        along += len;
      }
      if (round) {
        // (round the whole ring, evenly, each merlon set square to the edge its middle falls on)
        const count = Math.floor(perim / M_PITCH), step = perim / count;
        let k = 0, at0 = 0;
        for (let m = 0; m < count; m++) {
          const c = m * step + step / 2;
          let l = Math.hypot(rr.x[(k + 1) % n] - rr.x[k], rr.z[(k + 1) % n] - rr.z[k]);
          while (at0 + l < c && k < n - 1) { at0 += l; k++; l = Math.hypot(rr.x[(k + 1) % n] - rr.x[k], rr.z[(k + 1) % n] - rr.z[k]); }
          if (l < 0.05) continue;
          const tx = (rr.x[(k + 1) % n] - rr.x[k]) / l, tz = (rr.z[(k + 1) % n] - rr.z[k]) / l;
          merlon(rr.x[k], rr.z[k], tx, tz, sign * tz, -sign * tx, corniceH > 0 ? eave : 0, c - at0 - M_W / 2, at0, l);
        }
      }
    }
    g0 = g1 = g2 = g3 = 0;

    // ---- the passage through the house: its sides in the house's own render (a plain wall's: the stone of a fortress,
    // the brick of a church), its ceiling, and the light the passage leaves them falling off toward its middle (a plain
    // wall's second facade number, read by the wall's look); each mouth in a surround of the house's base stone,
    // jambs and a lintel standing proud of the facade and its reveal inside (src/city/passages.ts)
    if (pass) {
      const k = (c: readonly number[], f: number): [number, number, number] => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];
      const frame = style !== 3;
      // (a house of brick or red render frames its mouths in its own wall, a shade darker: Porta Ticinese's red front
      // round a surround of pale stone read as a grey box set into it)
      const red = wall[0] > wall[2] * 1.5 && wall[1] < wall[0] * 0.72, base = style < 2 && !red;
      const stone = base ? STONE : style === 2 ? k(wall, 1.06) : k(wall, 0.9), stoneBare = base ? 2 : style < 2 ? 0 : style === 2 ? 3 : P.bare;
      const side = k(wall, PASSAGE_SHADE), ceil = k(wall, PASSAGE_SHADE * 0.72), wallBare = style === 30 ? P.bare : 0;
      for (const w of pass.walls) { passWalls.p4(w.ax, w.az, w.bx, w.bz); passWalls.p2(wallTop + lift, -1e6); }
      for (const r of pass.ceilings) { passRooms.p2(passH + lift, r.x.length); for (let q = 0; q < r.x.length; q++) passRooms.p2(r.x[q], r.z[q]); }
      for (const pc of passagePieces(pass, passH, wallTop, frame)) {
        const col = pc.part === 'stone' ? stone : pc.part === 'ceiling' ? ceil : side;
        g0 = plan.seedRow + 64 * (pc.part === 'stone' ? stoneBare : wallBare); g2 = 0; g3 = 1.5;
        const ids = pc.p.map((q, i) => { g1 = pc.occ[i]; return v(q[0], q[1], q[2], pc.n[0], pc.n[1], pc.n[2], col, pc.fc[i][0], pc.fc[i][1], pc.fc[i][2], 30); });
        const [p0, p1, p2] = pc.p, e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        const f = (e1[1] * e2[2] - e1[2] * e2[1]) * pc.n[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * pc.n[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * pc.n[2] >= 0;
        if (ids.length === 4) { if (f) A.idx.quad(ids[0], ids[1], ids[2], ids[3]); else A.idx.quad(ids[0], ids[3], ids[2], ids[1]); tris += 2; }
        else { if (f) A.idx.p3(ids[0], ids[1], ids[2]); else A.idx.p3(ids[0], ids[2], ids[1]); tris++; }
      }
      g0 = g1 = g2 = g3 = 0;
    }

    // ---- a grand hall's front ends in two pavilions: 7 m over its roof, 0.6 m proud of the wall, as wide as a fifth
    // of the front (24 m at most) and as deep, in its own stone and bays
    if (P.station === 2) {
      if (gf && gf.bi === bi) {
        const [ax, az] = gf.a, [bx, bz] = gf.b, [nx, nz] = gf.n, len = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / len, tz = (bz - az) / len;
        const W = Math.min(24, len * 0.2), top = h + 7, wt = top - mh;
        const at = (u: number, y: number, o: number) => [ax + tx * u + nx * o, y, az + tz * u + nz * o];
        g0 = plan.seedRow; g1 = -2; g3 = BAY;
        // (each face measured from its own middle, so its bays stand evenly on it)
        const side = (p0: number[], p1: number[], y0: number, n: [number, number, number], run: number) => {
          g2 = ((p0[0] + p1[0]) / 2) * n[2] - ((p0[2] + p1[2]) / 2) * n[0];
          quad([[p0[0], y0, p0[2]], [p1[0], y0, p1[2]], [p1[0], top, p1[2]], [p0[0], top, p0[2]]], n, wall,
            [[0, y0 - mh, wt], [run / BAY, y0 - mh, wt], [run / BAY, wt, wt], [0, wt, wt]], 3);
        };
        // (each 0.6 m proud of the side wall at its corner too, so no face lies in a wall's own plane)
        for (const [u0, u1] of [[-0.6, W], [len - W, len + 0.6]]) {
          const f0 = at(u0, 0, 0.6), f1 = at(u1, 0, 0.6), b0 = at(u0, 0, -W), b1 = at(u1, 0, -W);
          side(f0, f1, mh, [nx, 0, nz], u1 - u0);
          side(at(u0, 0, -W), at(u0, 0, 0.6), mh, [-tx, 0, -tz], W + 0.6);
          side(at(u1, 0, 0.6), at(u1, 0, -W), mh, [tx, 0, tz], W + 0.6);
          side(b1, b0, h, [-nx, 0, -nz], u1 - u0);
          quad([[f0[0], top, f0[2]], [f1[0], top, f1[2]], [b1[0], top, b1[2]], [b0[0], top, b0[2]]], [0, 1, 0], FLAT_ROOFS[0], Z4, 22);
          // its cornice
          const o = EAVE;
          const c0 = at(u0 - o, 0, 0.6 + o), c1 = at(u1 + o, 0, 0.6 + o);
          quad([[c0[0], top - CORNICE_H, c0[2]], [c1[0], top - CORNICE_H, c1[2]], [c1[0], top, c1[2]], [c0[0], top, c0[2]]], [nx, 0, nz], STONE, Z4, 30);
        }
        g0 = g1 = g2 = g3 = 0;
      }
    }

    // ---- the Duomo: over its outline (the outer aisles) the inner aisles and the nave stand in steps, along the nave
    // and across the transept, the nave under a roof of marble slabs; a forest of pinnacles on every step's edge and
    // along the outer walls, taller on the front. Its stepped front is these steps' ends
    if (P.cathedral) {
      const K = P.cathedral, { ux, uz } = K, vx = -uz, vz = ux;
      const marble: [number, number, number] = [236, 232, 222], slab: [number, number, number] = [228, 224, 214];
      // (a band: along (lx, lz) from s0 to s1, w either side of the line at c across, walls from y0 to y1, a ridge at yr)
      // (`front`: the end, s0 (-1) or s1 (1), that stands in the front: drawn as the front, bareMat 5; 0 none)
      const band = (lx: number, lz: number, cx: number, cz: number, s0: number, s1: number, w: number, y0: number, y1: number, yr: number, front = 0) => {
        const wx = -lz, wz = lx;
        const P3 = (sv: number, t: number, y: number) => [cx + lx * sv + wx * t, y, cz + lz * sv + wz * t];
        g0 = plan.seedRow + 64 * 2;
        for (const sg of [-1, 1]) {
          g3 = s1 - s0;
          quad([P3(s0, sg * w, y0), P3(s1, sg * w, y0), P3(s1, sg * w, y1), P3(s0, sg * w, y1)], [wx * sg, 0, wz * sg], marble,
            [[0, 0, y1 - y0], [s1 - s0, 0, y1 - y0], [s1 - s0, y1 - y0, y1 - y0], [0, y1 - y0, y1 - y0]], 30);
          const se = sg < 0 ? s0 : s1;
          g3 = 2 * w;
          if (sg === front) {
            g0 = plan.seedRow + 64 * 5;
            quad([P3(se, -w, y0), P3(se, w, y0), P3(se, w, y1), P3(se, -w, y1)], [lx * sg, 0, lz * sg], marble,
              [[-w, y0, y1], [w, y0, y1], [w, y1, y1], [-w, y1, y1]], 30);
            g0 = plan.seedRow + 64 * 2;
          } else {
            quad([P3(se, -w, y0), P3(se, w, y0), P3(se, w, y1), P3(se, -w, y1)], [lx * sg, 0, lz * sg], marble,
              [[0, 0, y1 - y0], [2 * w, 0, y1 - y0], [2 * w, y1 - y0, y1 - y0], [0, y1 - y0, y1 - y0]], 30);
          }
          // its gable's end, over the wall
          if (yr > y1) tri3([P3(se, -w, y1), P3(se, w, y1), P3(se, 0, yr)], [lx * sg, 0, lz * sg], marble, [[0, 0, 0], [0, 0, 0], [0, 0, 0]], 30);
        }
        g0 = g1 = g2 = g3 = 0;
        if (yr > y1) {
          const sl = Math.hypot(w, yr - y1);
          for (const sg of [-1, 1]) quad([P3(s0, sg * w, y1), P3(s1, sg * w, y1), P3(s1, 0, yr), P3(s0, 0, yr)], [(wx * sg * (yr - y1)) / sl, w / sl, (wz * sg * (yr - y1)) / sl], slab, Z4, 22);
        } else {
          quad([P3(s0, -w, y1), P3(s1, -w, y1), P3(s1, w, y1), P3(s0, w, y1)], [0, 1, 0], slab, Z4, 22);
        }
      };
      const [H1, H2, H3, HR] = CATH_H;
      // the nave and its inner aisles, along; the transept, across
      band(ux, uz, vx * K.vc, vz * K.vc, K.inner[0], K.inner[1], 17, H1, H2, H2, K.hiFront ? 1 : -1);
      band(ux, uz, vx * K.vc, vz * K.vc, K.nave[0], K.nave[1], 8.5, H2, H3, HR, K.hiFront ? 1 : -1);
      band(vx, vz, ux * K.ut, uz * K.ut, K.tInner[0], K.tInner[1], 17, H1, H2, H2);
      band(vx, vz, ux * K.ut, uz * K.ut, K.tNave[0], K.tNave[1], 8.5, H2, H3, HR);
      // a pinnacle (a guglia): a slender square shaft, a gablet over each face, a needle of a spire with crockets up
      // its four arrises at three heights, and a statue on its tip. (They stood as square shafts under one pyramid,
      // long white blades.) About 50 triangles each
      const Z3 = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      const pin = (x: number, z: number, y: number, hw: number, shaft: number, tip: number) => {
        const c = [[-hw, -hw], [hw, -hw], [hw, hw], [-hw, hw]], top = y + shaft, gab = hw * 1.6, apex = top + tip, sw = hw * 0.62;
        for (let q = 0; q < 4; q++) {
          const [ax, az] = c[q], [bx, bz] = c[(q + 1) % 4], nx = Math.sign(ax + bx), nz = Math.sign(az + bz);
          quad([[x + ax, y, z + az], [x + bx, y, z + bz], [x + bx, top, z + bz], [x + ax, top, z + az]], [nx, 0, nz], marble, Z4, 30);
          // the gablet, its peak over the face's middle
          tri3([[x + ax, top, z + az], [x + bx, top, z + bz], [x + (ax + bx) / 2, top + gab, z + (az + bz) / 2]], [nx, 0, nz], marble, Z3, 30);
          // the needle, from a square of its own a little within the shaft's
          const sa = [ax * 0.62, az * 0.62], sb = [bx * 0.62, bz * 0.62], l = Math.hypot(tip, sw);
          tri3([[x + sa[0], top, z + sa[1]], [x + sb[0], top, z + sb[1]], [x, apex, z]], [(nx * tip) / l, sw / l, (nz * tip) / l], marble, Z3, 30);
          // crockets: a small leaf standing out from the arris at the needle's corner, at a quarter, a half and three quarters up
          for (const f of [0.25, 0.5, 0.75]) {
            const cy = top + tip * f, cr = sw * (1 - f), ox = Math.sign(ax), oz = Math.sign(az), r = 0.22 + 0.25 * (1 - f);
            const px = x + ox * cr, pz = z + oz * cr;
            const leaf = [[px, cy - 0.25, pz], [px + ox * r * 0.7, cy + 0.15, pz + oz * r * 0.7], [px, cy + 0.35, pz]];
            for (const sg of [1, -1]) tri3(leaf, [(-oz * sg) / Math.SQRT2, 0, (ox * sg) / Math.SQRT2], marble, Z3, 30);
          }
        }
        // the statue on its tip: a figure on a small plinth
        const fh = Math.max(0.9, tip * 0.22), fw = Math.max(0.14, hw * 0.4);
        for (let q = 0; q < 4; q++) {
          const [ax, az] = c[q], [bx, bz] = c[(q + 1) % 4], nx = Math.sign(ax + bx), nz = Math.sign(az + bz), k = fw / hw;
          quad([[x + ax * k, apex - 0.2, z + az * k], [x + bx * k, apex - 0.2, z + bz * k], [x + bx * k, apex + fh, z + bz * k], [x + ax * k, apex + fh, z + az * k]], [nx, 0, nz], marble, Z4, 30);
        }
        quad([[x - fw, apex + fh, z - fw], [x + fw, apex + fh, z - fw], [x + fw, apex + fh, z + fw], [x - fw, apex + fh, z + fw]], [0, 1, 0], marble, Z4, 22);
      };
      // along the outer walls, every 9.4 m round the outline, 0.9 m in
      {
        const rr = rings[0], n = rr.x.length, sign = signs[0];
        let perim = 0;
        for (let k = 0; k < n; k++) perim += Math.hypot(rr.x[(k + 1) % n] - rr.x[k], rr.z[(k + 1) % n] - rr.z[k]);
        const count = Math.floor(perim / 9.4), step = perim / count;
        let k = 0, at0 = 0;
        for (let m = 0; m < count; m++) {
          const c = m * step;
          let l = Math.hypot(rr.x[(k + 1) % n] - rr.x[k], rr.z[(k + 1) % n] - rr.z[k]);
          while (at0 + l < c && k < n - 1) { at0 += l; k++; l = Math.hypot(rr.x[(k + 1) % n] - rr.x[k], rr.z[(k + 1) % n] - rr.z[k]); }
          if (l < 0.05) continue;
          const tx = (rr.x[(k + 1) % n] - rr.x[k]) / l, tz = (rr.z[(k + 1) % n] - rr.z[k]) / l, u = c - at0;
          pin(rr.x[k] + tx * u - sign * tz * 1.1, rr.z[k] + tz * u + sign * tx * 1.1, h, 0.38, 7, 6);
        }
      }
      // on the steps' edges, every 9.4 m; on the front, at the steps' ends, taller
      // (`front`: the end of s1 (1) or s0 (-1) that is the front, its pinnacles taller; 0: none)
      const edge = (lx: number, lz: number, cx: number, cz: number, s0: number, s1: number, w: number, y: number, front: number) => {
        const wx = -lz, wz = lx, count = Math.max(1, Math.round((s1 - s0) / 9.4));
        for (const sg of [-1, 1]) for (let m = 0; m <= count; m++) {
          const sv = s0 + ((s1 - s0) * m) / count, t = sg * (w - 1), tall = (front > 0 && m === count) || (front < 0 && m === 0);
          pin(cx + lx * sv + wx * t, cz + lz * sv + wz * t, y, tall ? 0.42 : 0.34, tall ? 9 : 6, tall ? 7 : 5);
        }
      };
      edge(ux, uz, vx * K.vc, vz * K.vc, K.inner[0], K.inner[1], 17, H2, K.hiFront ? 1 : -1);
      edge(vx, vz, ux * K.ut, uz * K.ut, K.tInner[0], K.tInner[1], 17, H2, 0);
      // the front's two tallest, where the nave's walls meet it
      const fs0 = K.hiFront ? K.nave[1] : K.nave[0];
      for (const sg of [-1, 1]) pin(ux * fs0 + vx * (K.vc + sg * 7.8), uz * fs0 + vz * (K.vc + sg * 7.8), H3, 0.45, 9, 8);
      // and on its outer piers, over the aisles
      const fin = K.front - (K.hiFront ? 1.2 : -1.2);
      for (const sg of [-1, 1]) pin(ux * fin + vx * (K.vc + sg * 30.35), uz * fin + vz * (K.vc + sg * 30.35), h, 0.45, 9, 7);
    }

    // ---- a station's canopy, where it has none of its own: a white concrete slab 4.5 m deep over the middle of its
    // front, 3.6 to 5.2 m up
    // (on the station's lettered building only: cut along the survey's volumes, its other pieces would each take one)
    if (P.station === 1 && P.stationRow >= 0) {
      const fr = S.front(P);
      if (fr && !fr[6]) {
        const [ax, az, bx, bz, nx, nz] = fr, len = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / len, tz = (bz - az) / len;
        const c = stationCanopy(len, h - mh), y0 = mh + c.y, y1 = y0 + 0.32, D = c.depth;
        const at = (u: number, y: number, o: number) => [ax + tx * u + nx * o, y, az + tz * u + nz * o];
        const white: [number, number, number] = [234, 232, 226], under: [number, number, number] = [204, 202, 196];
        quad([at(c.u0 * len, y1, 0), at(c.u1 * len, y1, 0), at(c.u1 * len, y1, D), at(c.u0 * len, y1, D)], [0, 1, 0], white, Z4, 22);
        quad([at(c.u0 * len, y0, 0), at(c.u1 * len, y0, 0), at(c.u1 * len, y0, D), at(c.u0 * len, y0, D)], [0, -1, 0], under, Z4, 30);
        quad([at(c.u0 * len, y0 - 0.5, D), at(c.u1 * len, y0 - 0.5, D), at(c.u1 * len, y1, D), at(c.u0 * len, y1, D)], [nx, 0, nz], white, Z4, 30);
        quad([at(c.u0 * len, y0 - 0.5, 0), at(c.u1 * len, y0 - 0.5, 0), at(c.u1 * len, y0 - 0.5, D), at(c.u0 * len, y0 - 0.5, D)], [0, -1, 0], under, Z4, 30);
        for (const [u, sg] of [[c.u0 * len, -1], [c.u1 * len, 1]] as const) quad([at(u, y0 - 0.5, 0), at(u, y0 - 0.5, D), at(u, y1, D), at(u, y1, 0)], [tx * sg, 0, tz * sg], white, Z4, 30);
      }
    }

    // ---- roof (the classic builder's rules, with the wider eaves)
    const probed: RoofProbe | null = opts.probe ? { bi, h, mh, fort: P.crenel, rings, pos: A.p, idx: A.idx, runs: [] } : null;
    if (probed) { opts.probe!.push(probed); openProbe = probed; }
    /** from here on the triangles are of this kind (the roof's checker reads them by kind) */
    const mark = (kind: string) => {
      if (!probed) return;
      const last = probed.runs[probed.runs.length - 1];
      if (last) last[2] = A.idx.n;
      probed.runs.push([kind, A.idx.n, -1]);
    };
    mark('other');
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
    if (P.sempione?.kind === 'pavilion') {
      // its podium: two steps of grey stone round it, 0.4 m each, 1.6 and 0.9 m out (the outline round it, a 24 m
      // square, drawn as a block of its own had stood as a white platform)
      for (const [off, top] of [[1.6, 0.4], [0.9, 0.8]]) {
        const pr = offsetRing(rings[0], signs[0], off), n = pr.x.length, flat: number[] = [];
        g0 = plan.seedRow + 64 * 4; g3 = 1;
        let along = 0;
        for (let k = 0; k < n; k++) {
          const j = (k + 1) % n, ex = pr.x[j] - pr.x[k], ez = pr.z[j] - pr.z[k], l = Math.hypot(ex, ez);
          if (l < 0.05) continue;
          quad([[pr.x[k], 0, pr.z[k]], [pr.x[j], 0, pr.z[j]], [pr.x[j], top, pr.z[j]], [pr.x[k], top, pr.z[k]]], [(signs[0] * ez) / l, 0, (-signs[0] * ex) / l], PLINTH_STONE,
            [[along, 0, top], [along + l, 0, top], [along + l, top, top], [along, top, top]], 30);
          along += l;
          flat.push(pr.x[k], pr.z[k]);
        }
        g0 = g3 = 0;
        const tri = earcut(flat, [], 2), base = A.p.n / 3;
        for (let k = 0; k < flat.length / 2; k++) v(flat[k * 2], top, flat[k * 2 + 1], 0, 1, 0, PLINTH_STONE, flat[k * 2], flat[k * 2 + 1], 0, 22);
        pushUp(A.idx, tri, flat, base);
        tris += tri.length / 3;
      }
    }
    if (P.spire || P.sempione?.kind === 'pavilion') {
      const apex = P.spire ? h + Math.min(14, Math.max(2.5, Math.sqrt(area) * 1.7)) : h + PAVILION_ROOF;
      const roofCol = P.spire ? LANDMARK_WALL : COPPER_GREEN, roofStyle = P.spire ? 30 : 23;
      let cx = 0, cz = 0;
      // (a pavilion's pyramid stands on its cornice's edge)
      const o = P.spire ? rings[0] : offsetRing(rings[0], signs[0], EAVE);
      for (let k = 0; k < o.x.length; k++) { cx += o.x[k]; cz += o.z[k]; }
      cx /= o.x.length; cz /= o.x.length;
      for (let k = 0, n = o.x.length; k < n; k++) {
        const j = (k + 1) % n;
        const ax = o.x[k], az = o.z[k], bx = o.x[j], bz = o.z[j];
        const e1 = [bx - ax, 0, bz - az], e2 = [cx - ax, apex - h, cz - az];
        let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
        const out = (ax + bx) / 2 - cx, outz = (az + bz) / 2 - cz;
        const facesOut = nx * out + nz * outz > 0;
        if (!facesOut) { nx = -nx; ny = -ny; nz = -nz; }
        const l = Math.hypot(nx, ny, nz) || 1;
        const ia = v(ax, h, az, nx / l, ny / l, nz / l, roofCol, 0, 0, 0, roofStyle);
        const ib = v(bx, h, bz, nx / l, ny / l, nz / l, roofCol, 0, 0, 0, roofStyle);
        const ic = v(cx, apex, cz, nx / l, ny / l, nz / l, roofCol, 0, 0, 0, roofStyle);
        if (facesOut) A.idx.p3(ia, ib, ic); else A.idx.p3(ia, ic, ib);
        tris++;
      }
      continue;
    }
    mark('none');
    const styleOld = P.sacred || P.kind === 4 ? 30 : P.tall ? 3 : rand(bi + 77) < 0.16 ? 2 : 0;
    // (with the ridged roofs a plain modern front is roofed in tiles like its neighbours, and no house is flat by
    // chance: one roof in four was a pale slab. Flat stay the towers and the glass offices, a building's parts and
    // what the map gives as flat)
    // (flag 64: the map says the roof is flat: OSM's roof:shape, or a large block of offices, shops or transport, or a
    // station hall of unknown height, tools/build-map.mjs; Porta Garibaldi's read as houses with tiles)
    // (a plain front that carries a part of its own on its top, a lantern on a pavilion, keeps the flat roof the part stands on)
    const me = S.foot(bi);
    const carries = !!opts.roofs && styleOld === 2 && !!me && S.around(bi, 0).some((b) => { const o = S.foot(b)!; return o.mh >= h - 0.05 && o.mh <= h + 0.5 && o.x0 >= me.x0 && o.x1 <= me.x1 && o.z0 >= me.z0 && o.z1 <= me.z1; });
    const wantPitch = !carries && !P.sempione && !P.monument && !P.cathedral && !(P.crenel && P.bare === 4) && !P.tall && !P.flatTop && !P.isPart && !((P.flags & 64) && !P.type) && h >= (opts.roofs ? 2.8 : 6) && (opts.roofs || styleOld !== 2) && !(P.sacred && h > 30) && thickness > 2.2 && (opts.roofs || rand(bi + 41) < 0.92);
    const overhang = corniceH > 0 ? EAVE : 0;
    // ---- with the ridged roofs: the plan this roof may cover. Its own outline, less a taller building the map draws
    // through it (of two as tall, the first keeps the ground), and its eave's overhang only over open air
    const eaveOut = opts.roofs ? S.eaveEdges(P) : null;
    const ox = Math.round(x0), oz = Math.round(z0);
    let region: Path[] | null = null;
    // (a roof kept from an earlier build, ./roofBake.ts: its plan is not needed again)
    const kept = wantPitch && eaveOut && !opts.probe ? opts.baked?.get(bi) : undefined;
    if (eaveOut && !kept) {
      const path = (rr: Ring): Path => rr.x.map((x, k) => ({ X: Math.round((x - ox) * RS), Y: Math.round((rr.z[k] - oz) * RS) }));
      const through: Path[][] = [], all: Path[][] = [], mine = S.eaveLine(bi);
      for (const b of S.around(bi, 1.2)) {
        const o = S.foot(b)!;
        if (o.mh >= h - 0.05) continue;
        const fp = o.rings.map(path);
        all.push(fp);
        if (o.h > h + 0.01 || (o.h >= h - 0.01 && b < bi)) through.push(fp);
        // (where two eaves would hang over the same air, at an inner corner between two houses, the first keeps it)
        const theirs = mine && b < bi ? S.eaveLine(b) : null;
        if (theirs) all.push([path(theirs)]);
      }
      region = roofRegion(rings.map(path), mine ? path(mine) : null, through, all);
    }
    // (no eave over a neighbour whose roof stands within 2 m of this one's: the overhang lay on its roof, the two drawn
    // in one plane, and where a pitched roof met a flat one they fought in stripes along the join)
    const eaves = rings.map((rr, ri) => {
      if (eaveOut) return offsetRingEdges(rr, signs[ri], eaveOut[ri]);
      if (!overhang) return rr;
      const n = rr.x.length, d: number[] = [];
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n, ex = rr.x[j] - rr.x[k], ez = rr.z[j] - rr.z[k], l = Math.hypot(ex, ez) || 1;
        const nx = (signs[ri] * ez) / l, nz = (-signs[ri] * ex) / l;
        let over = overhang;
        for (const t of [0.25, 0.5, 0.75]) if (S.heightAt(rr.x[k] + ex * t + nx * 0.6, rr.z[k] + ez * t + nz * 0.6, bi) > h - 2) { over = 0; break; }
        d.push(over);
      }
      return d.every((x) => x === overhang) ? offsetRing(rr, signs[ri], overhang) : offsetRingEdges(rr, signs[ri], d);
    });
    if (opts.roofs && !eaveOut) {
      // (a fortress keeps its corbel table's overhang on every ring, a monument its cornice's; what the map draws
      // through them is still taken out, and of two such overhangs over the same air the first keeps it)
      const path = (rr: Ring): Path => rr.x.map((x, k) => ({ X: Math.round((x - ox) * RS), Y: Math.round((rr.z[k] - oz) * RS) }));
      const through: Path[][] = [], all: Path[][] = [];
      for (const b of S.around(bi, 1.2)) {
        const o = S.foot(b)!;
        if (o.mh >= h - 0.05) continue;
        all.push(o.rings.map(path));
        if (o.h > h + 0.01 || (o.h >= h - 0.01 && b < bi)) through.push(all[all.length - 1]);
        if (overhang && b < bi) all.push([path(offsetRing(o.rings[0], signedArea(o.rings[0]) > 0 ? 1 : -1, EAVE + 0.02))]);
      }
      region = roofRegion(rings.map(path), overhang ? eaves.map(path) : null, through, all);
    }
    let depth = 0;
    let inset: Ring[] = [];
    let hip: HipRoof | null = null;
    if (kept) hip = { ...kept, tri: kept.tri.slice(), walls: kept.walls.slice(), ridges: kept.ridges.slice() };
    else if (wantPitch && eaveOut && region && region.length && kept !== null) {
      // (an edge with a neighbour's wall against three fifths of it, as high as this eave less a storey or higher,
      // ends the roof in a gable)
      // (looked for 1.1 m out: the roof's outline may run that far inside a jog of the wall)
      const gable = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => {
        const l = Math.hypot(bx - ax, by - ay) / RS, m = Math.max(3, Math.min(12, Math.round(l)));
        let n = 0;
        for (let q = 0; q < m; q++) {
          const t = (q + 0.5) / m;
          if (S.topAt(ox + (ax + (bx - ax) * t - nx * 1100) / RS, oz + (ay + (by - ay) * t - ny * 1100) / RS, bi, h) > h - GABLE_DROP) n++;
        }
        return n >= 0.6 * m;
      };
      // (a deep block's slopes run on until they meet, at a lower pitch so its ridge stands no higher than a
      // house's: left level past 9.5 m its middle was a slab. Only past 30 m from every eave is a terrace left)
      for (const run of ROOF_RUNS) {
        hip = planeRoof(region, gable, Math.min(ROOF_PITCH, Math.max(0.22, (ROOF_PITCH * ROOF_RUN) / run)), run, false, ROOF_CALM);
        if (!hip || hip.terrace < 4) break;
      }
      if (probed) { probed.region = region.map((q) => ({ x: q.map((v) => ox + v.X / RS), z: q.map((v) => oz + v.Y / RS) })); probed.gabled = hip?.gabled; probed.pitch = hip?.pitch; probed.planes = hip ? hip.planes.map((v, i) => (i % 4 === 2 ? v + hip!.planes[i - 2] * ox + hip!.planes[i - 1] * oz : v)) : undefined; }
      if (opts.collect) opts.collect.set(bi, hip ? { ...hip, tri: hip.tri.slice(), walls: hip.walls.slice(), ridges: hip.ridges.slice() } : null);
    }
    {
      // (metres in the city's own frame)
      if (hip) for (const a of [hip.tri, hip.walls, hip.ridges]) { const w = a === hip.tri ? 3 : a === hip.walls ? 8 : 9; for (let k = 0; k < a.length; k += w) { a[k] += ox; a[k + 2] += oz; if (w > 3) { a[k + 3] += ox; a[k + 5] += oz; } } }
    }
    if (hip) {
      const mat = 10 + (rand(bi + 3) < 0.7 ? 0 : 1), sl = Math.hypot(1, hip.pitch), T = hip.tri;
      const slopes: number[] = [], terrace = FLAT_ROOFS[Math.floor(rand(bi + 9) * FLAT_ROOFS.length)];
      mark('slope');
      for (let k = 0; k < T.length; k += 9) {
        const p = [[T[k], h + T[k + 1], T[k + 2]], [T[k + 3], h + T[k + 4], T[k + 5]], [T[k + 6], h + T[k + 7], T[k + 8]]];
        const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
        let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
        const nl = Math.hypot(nx, ny, nz) || 1;
        if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
        nx /= nl; ny /= nl; nz /= nl;
        const flatLen = Math.hypot(nx, nz);
        // (level: a ledge at the eave where a jog was left off the roof, in the cornice's stone; or, past the longest
        // run from every eave, a terrace in gravel)
        if (flatLen < 0.02) {
          // (a ridge left a pace wide where the slopes all but met stays in tiles)
          if (p[0][1] > h + 0.02 && hip.terrace < 4) tri3(p, [0, 1, 0], tileCol, p.map((q) => [q[0], q[2], seed]), 21);
          else tri3(p, [0, 1, 0], p[0][1] < h + 0.02 ? STONE : terrace, p.map((q) => [q[0], q[2], seed]), 22);
          continue;
        }
        // (the tiles' rows run along the slope's own level line, counted up the slope from the eave)
        const tx = -nz / flatLen, tz = nx / flatLen;
        tri3(p, [nx, ny, nz], tileCol, p.map((q) => [(q[0] - x0) * tx + (q[2] - z0) * tz, ((q[1] - h) / hip!.pitch) * sl, seed]), mat);
        if ((T[k + 1] + T[k + 4] + T[k + 7]) / 3 > hip.top * 0.45) slopes.push(k);
      }
      // ---- the gables: the wall carried up under the roof's edge where it stands against a neighbour
      mark('gable');
      for (let k = 0, W = hip.walls; k < W.length; k += 8) {
        quad([[W[k], h, W[k + 2]], [W[k + 3], h, W[k + 5]], [W[k + 3], h + W[k + 4], W[k + 5]], [W[k], h + W[k + 1], W[k + 2]]], [W[k + 6], 0, W[k + 7]], wall, Z4, 30);
      }
      // ---- the ridge and hip tiles: a course of coppi laid over each line where two slopes part, 0.34 m wide, bedded
      // in mortar a hand above the slopes and a shade paler than them
      const capCol: [number, number, number] = [Math.min(255, tileCol[0] * 1.1 + 8), Math.min(255, tileCol[1] * 1.1 + 8), Math.min(255, tileCol[2] * 1.1 + 8)];
      mark('cap');
      for (let k = 0, R = hip.ridges; k < R.length; k += 9) {
        const ax = R[k], ay = h + R[k + 1], az = R[k + 2], bx = R[k + 3], by = h + R[k + 4], bz = R[k + 5], nx = R[k + 6], ny = R[k + 7], nz = R[k + 8];
        const dx = bx - ax, dy = by - ay, dz = bz - az;
        let sx = dy * nz - dz * ny, sy = dz * nx - dx * nz, sz = dx * ny - dy * nx;
        const sLen = Math.hypot(sx, sy, sz) || 1;
        sx *= 0.17 / sLen; sy *= 0.17 / sLen; sz *= 0.17 / sLen;
        const ux = nx * 0.07, uy = ny * 0.07, uz = nz * 0.07;
        quad([[ax - sx + ux, ay - sy + uy, az - sz + uz], [bx - sx + ux, by - sy + uy, bz - sz + uz], [bx + sx + ux, by + sy + uy, bz + sz + uz], [ax + sx + ux, ay + sy + uy, az + sz + uz]], [nx, ny, nz], capCol,
          [[ax, az, seed], [bx, bz, seed], [bx, bz, seed], [ax, az, seed]], 21);
      }
      pitched++;
      // chimneys on the upper slopes, set along the tiles' rows
      const nChim = slopes.length ? 1 + Math.floor(rand(bi + 61) * Math.min(6, 1 + area / 90)) : 0;
      for (let c = 0; c < nChim; c++) {
        const k = slopes[Math.floor(rand(bi * 13 + c) * slopes.length)];
        const cx = (T[k] + T[k + 3] + T[k + 6]) / 3, cr = (T[k + 1] + T[k + 4] + T[k + 7]) / 3, cz = (T[k + 2] + T[k + 5] + T[k + 8]) / 3;
        // (the slope's level line, from the triangle's own lie)
        const e1x = T[k + 3] - T[k], e1y = T[k + 4] - T[k + 1], e1z = T[k + 5] - T[k + 2], e2x = T[k + 6] - T[k], e2y = T[k + 7] - T[k + 1], e2z = T[k + 8] - T[k + 2];
        const nx = e1y * e2z - e1z * e2y, nz = e1x * e2y - e1y * e2x;
        chimneys.p4(cx, h + cr - 0.35 + up(cx, cz), cz, 1.1 + rand(bi + c) * 1.1);
        chimneys.p4(Math.atan2(nx, -nz), 0, 0, 0);
      }
    } else if (wantPitch && !opts.roofs) {
      // (then a shallow slope 1.6 or 1.1 m deep, where a narrow wing allows no deeper one)
      for (const k of [0.42, 0.28, 0.16, -1.6, -1.1]) {
        const d = k < 0 ? Math.min(-k, thickness * 0.16) : Math.min(5.5, thickness * k);
        if (d < 0.9) break;
        const ins = rings.map((rr, ri) => offsetRing(rr, signs[ri], -d));
        // (and no edge turned round: across a wing narrower than twice the depth its two sides passed each other, and
        // the inset folded into a block standing on the roof, as at the tower on Via Melchiorre Gioia)
        if (!ringsTangle(ins) && ins.every((rr, ri) => Math.sign(signedArea(rr)) === Math.sign(signedArea(rings[ri])) && Math.abs(signedArea(rr)) > 1 && keepsTurn(rings[ri], rr))) { depth = d; inset = ins; break; }
      }
    }
    if (hip) {
      // (laid above)
    } else if (depth > 0) {
      const ridge = h + (depth + overhang) * 0.62;
      mark('slope0');
      const mat = 10 + (rand(bi + 3) < 0.7 ? 0 : 1);
      for (let ri = 0; ri < rings.length; ri++) {
        const e = eaves[ri], t = inset[ri], n = e.x.length;
        let along = 0;
        for (let k = 0; k < n; k++) {
          const j = (k + 1) % n;
          const ex = e.x[j] - e.x[k], ez = e.z[j] - e.z[k];
          const len = Math.hypot(ex, ez);
          if (len < 0.05) continue;
          const ox = (signs[ri] * ez) / len, oz = (-signs[ri] * ex) / len;
          const run = depth + overhang, rise = ridge - h;
          const sl = Math.hypot(run, rise);
          const nrm: [number, number, number] = [(ox * rise) / sl, run / sl, (oz * rise) / sl];
          quad([[e.x[k], h, e.z[k]], [e.x[j], h, e.z[j]], [t.x[j], ridge, t.z[j]], [t.x[k], ridge, t.z[k]]], nrm, tileCol,
            [[along, 0, seed], [along + len, 0, seed], [along + len, sl, seed], [along, sl, seed]], mat);
          along += len;
        }
      }
      const flat: number[] = [], holesIdx: number[] = [];
      for (let ri = 0; ri < inset.length; ri++) {
        if (ri > 0) holesIdx.push(flat.length / 2);
        for (let k = 0; k < inset[ri].x.length; k++) flat.push(inset[ri].x[k], inset[ri].z[k]);
      }
      mark('top0');
      const tri = earcut(flat, holesIdx, 2);
      const base = A.p.n / 3;
      for (let k = 0; k < flat.length / 2; k++) v(flat[k * 2], ridge, flat[k * 2 + 1], 0, 1, 0, tileCol, flat[k * 2], flat[k * 2 + 1], seed, 21);
      pushUp(A.idx, tri, flat, base);
      tris += tri.length / 3;
      pitched++;
      const t0 = inset[0], nChim = 1 + Math.floor(rand(bi + 61) * Math.min(4, t0.x.length / 2));
      for (let c = 0; c < nChim; c++) {
        const k = Math.floor(rand(bi * 13 + c) * t0.x.length);
        const j = (k + 1) % t0.x.length, u = 0.2 + rand(bi * 17 + c) * 0.6;
        { const chx = t0.x[k] + (t0.x[j] - t0.x[k]) * u, chz = t0.z[k] + (t0.z[j] - t0.z[k]) * u; chimneys.p4(chx, ridge - 0.35 + up(chx, chz), chz, 1.1 + rand(bi + c) * 1.1); }
        chimneys.p4(Math.atan2(t0.z[j] - t0.z[k], t0.x[j] - t0.x[k]), 0, 0, 0);
      }
    } else {
      const flat: number[] = [], holesIdx: number[] = [];
      for (let ri = 0; ri < eaves.length; ri++) {
        if (ri > 0) holesIdx.push(flat.length / 2);
        for (let k = 0; k < eaves[ri].x.length; k++) flat.push(eaves[ri].x[k], eaves[ri].z[k]);
      }
      mark('flat');
      let tri = earcut(flat, holesIdx, 2);
      if (region) {
        // (the plan the roof may cover, piece by piece)
        flat.length = 0;
        tri = [];
        for (const piece of regionPieces(region)) {
          const base = flat.length / 2;
          for (let k = 0; k < piece.flat.length; k += 2) flat.push(ox + piece.flat[k] / RS, oz + piece.flat[k + 1] / RS);
          for (const i of piece.tri) tri.push(base + i);
        }
      }
      // (a roof the map gives as flat, flag 64, in gravel or metal like a modern block's, not terracotta)
      // (the Duomo's terraces are marble slabs, as its nave's roof)
      // (with the ridged roofs: sheet metal only on a tower or a glass office, three in ten; every other flat roof a
      // terrace, half of them in cotto, the rest in warm gravel)
      const mat = P.cathedral || P.sempione ? 22 : P.sacred ? 23 : opts.roofs ? (P.tall && rand(bi + 19) >= 0.7 ? 23 : 22) : P.tall || style === 2 || P.isPart || P.flags & 64 ? (rand(bi + 19) < 0.7 ? 22 : 23) : 21;
      const base = A.p.n / 3;
      // (a modern block and a stadium are in gravel: their cotto read from above as the tiles they have not)
      const cotto = opts.roofs && mat === 22 && !P.tall && rand(bi + 57) < 0.5 && typeOf(f, bi) !== FT.Modern && typeOf(f, bi) !== FT.Sports;
      const roofTint: [number, number, number] = P.cathedral || P.sempione ? [228, 224, 214] : mat === 21 ? tileCol : cotto ? COTTO_ROOFS[Math.floor(rand(bi + 9) * COTTO_ROOFS.length)] : FLAT_ROOFS[Math.floor(rand(bi + 9) * FLAT_ROOFS.length)];
      // (a stadium's stand, a low building of the stadium type: its top is the tiers, steps of stone running along the
      // edges it shows to the open ground (the field), each point's distance from them carried to the shader, which
      // draws the treads and risers: src/render/look/wallsGlsl.ts, a terrace whose seed is below zero)
      const stands = typeOf(f, bi) === FT.Sports && h - mh < 4.5 && !P.tall;
      let front: number[] = [];
      if (stands) {
        const o = rings[0], n = o.x.length, all: number[] = [];
        for (let k = 0; k < n; k++) {
          const j = (k + 1) % n, ex = o.x[j] - o.x[k], ez = o.z[j] - o.z[k], l = Math.hypot(ex, ez);
          if (l < 0.5) continue;
          all.push(o.x[k], o.z[k], o.x[j], o.z[j]);
          const nx = (signs[0] * ez) / l, nz = (-signs[0] * ex) / l;
          if (l >= 3 && S.heightAt(o.x[k] + ex * 0.5 + nx * 1.5, o.z[k] + ez * 0.5 + nz * 1.5, bi) === 0) front.push(o.x[k], o.z[k], o.x[j], o.z[j]);
        }
        if (!front.length) front = all;
      }
      const fromFront = (x: number, z: number) => {
        let d = Infinity;
        for (let q = 0; q < front.length; q += 4) {
          const ax = front[q], az = front[q + 1], ex = front[q + 2] - ax, ez = front[q + 3] - az, l2 = ex * ex + ez * ez;
          const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / l2)) : 0;
          d = Math.min(d, Math.hypot(x - ax - ex * t, z - az - ez * t));
        }
        return d;
      };
      for (let k = 0; k < flat.length / 2; k++) {
        if (stands) v(flat[k * 2], h, flat[k * 2 + 1], 0, 1, 0, STANDS_TOP, 0, fromFront(flat[k * 2], flat[k * 2 + 1]), -1 - seed, 22);
        else v(flat[k * 2], h, flat[k * 2 + 1], 0, 1, 0, roofTint, flat[k * 2], flat[k * 2 + 1], seed, mat);
      }
      pushUp(A.idx, tri, flat, base);
      tris += tri.length / 3;
      // ---- what stands on a flat roof of 250 m2 and more (it read from above as a plain slab): the parapet's coping, a
      // band of pale stone 0.4 m wide along every edge of 4 m and more that has no neighbour's roof against it; stair
      // and lift housings in the house's own render, one for every 1,200 m2 of roof; machinery boxes, one for every
      // 700 m2. About 85,000 triangles in all, a twelfth of the houses'. Each set square to the roof's longest edge,
      // where the roof is clear for it (1 m from every edge, apart from each other)
      if (area >= 250 && !P.cathedral && !P.sempione && !P.monument && !P.station && !P.sacred && !P.crenel && typeOf(f, bi) !== FT.Sports) {
        mark('dress');
        const y = h + 0.05;
        for (let ri = 0; ri < eaves.length; ri++) {
          const e = eaves[ri], n = e.x.length, inner = offsetRing(e, signs[ri], -0.4);
          for (let k = 0; k < n; k++) {
            const j = (k + 1) % n, ex = e.x[j] - e.x[k], ez = e.z[j] - e.z[k], l = Math.hypot(ex, ez);
            if (l < 4 || P.tall) continue;
            const nx = (signs[ri] * ez) / l, nz = (-signs[ri] * ex) / l, mx = (e.x[k] + e.x[j]) / 2, mz = (e.z[k] + e.z[j]) / 2;
            if (S.heightAt(mx + nx * 0.8, mz + nz * 0.8, bi) > h - 2) continue;
            quad([[e.x[k], y, e.z[k]], [e.x[j], y, e.z[j]], [inner.x[j], y, inner.z[j]], [inner.x[k], y, inner.z[k]]], [0, 1, 0], STONE, Z4, 22);
          }
        }
        // (the roof's longest edge gives the boxes their turn)
        const o = rings[0];
        let ux = 1, uz = 0, best = 0;
        for (let k = 0; k < o.x.length; k++) {
          const j = (k + 1) % o.x.length, ex = o.x[j] - o.x[k], ez = o.z[j] - o.z[k], l = Math.hypot(ex, ez);
          if (l > best) { best = l; ux = ex / l; uz = ez / l; }
        }
        const clear = (cx: number, cz: number, r: number) => {
          for (const rr of rings) for (let k = 0; k < rr.x.length; k++) {
            const j = (k + 1) % rr.x.length, ex = rr.x[j] - rr.x[k], ez = rr.z[j] - rr.z[k], l2 = ex * ex + ez * ez;
            const t = l2 > 0 ? Math.min(1, Math.max(0, ((cx - rr.x[k]) * ex + (cz - rr.z[k]) * ez) / l2)) : 0;
            if (Math.hypot(cx - rr.x[k] - ex * t, cz - rr.z[k] - ez * t) < r) return false;
          }
          return true;
        };
        // (candidate places: a grid of points 7 m apart on the roof, set square to it, and its triangles' centres, in a
        // seeded order. The centres alone gave a plain rectangle two places, and a big roof one housing)
        const cand: [number, number, number][] = [];
        {
          let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
          for (let k = 0; k < o.x.length; k++) { const a = o.x[k] * ux + o.z[k] * uz, b = -o.x[k] * uz + o.z[k] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
          const inside = (x: number, z: number) => {
            let n = 0;
            for (const rr of rings) for (let k = 0, j = rr.x.length - 1; k < rr.x.length; j = k++) if ((rr.z[k] > z) !== (rr.z[j] > z) && x < ((rr.x[j] - rr.x[k]) * (z - rr.z[k])) / (rr.z[j] - rr.z[k]) + rr.x[k]) n++;
            return (n & 1) === 1;
          };
          let q = 0;
          for (let a = a0 + 3.5; a < a1; a += 7) for (let b = b0 + 3.5; b < b1; b += 7) {
            const x = ux * a - uz * b, z = uz * a + ux * b;
            if (inside(x, z)) cand.push([x, z, rand(bi * 17 + q++)]);
          }
          // (and the triangles' centres, for a narrow roof the grid misses)
          for (let k = 0; k < tri.length; k += 3) {
            const i0 = tri[k] * 2, i1 = tri[k + 1] * 2, i2 = tri[k + 2] * 2;
            cand.push([(flat[i0] + flat[i1] + flat[i2]) / 3, (flat[i0 + 1] + flat[i1 + 1] + flat[i2 + 1]) / 3, rand(bi * 17 + q++)]);
          }
        }
        cand.sort((p, q) => q[2] - p[2]);
        const placed: [number, number, number][] = [];
        const stand = (hw: number, hd: number, ht: number, c: [number, number, number], top: [number, number, number], fw: number) => {
          const r = Math.hypot(hw, hd) + 1;
          for (const [cx, cz] of cand) {
            if (!clear(cx, cz, r) || placed.some(([px, pz, pr]) => Math.hypot(cx - px, cz - pz) < pr + r)) continue;
            placed.push([cx, cz, r]);
            const vx = -uz, vz = ux, at = (a: number, b: number, yy: number) => [cx + ux * a + vx * b, yy, cz + uz * a + vz * b];
            g0 = plan.seedRow + 64 * 3;
            for (const [a0, b0, a1, b1, nu, nv] of [[-hw, hd, hw, hd, 0, 1], [hw, -hd, -hw, -hd, 0, -1], [hw, hd, hw, -hd, 1, 0], [-hw, -hd, -hw, hd, -1, 0]] as const) {
              const len = Math.hypot(a1 - a0, b1 - b0);
              g3 = len;
              quad([at(a0, b0, h), at(a1, b1, h), at(a1, b1, h + ht), at(a0, b0, h + ht)], [ux * nu + vx * nv, 0, uz * nu + vz * nv], c,
                fw === 30 ? [[0, 0, ht], [len, 0, ht], [len, ht, ht], [0, ht, ht]] : Z4, fw);
            }
            g0 = g3 = 0;
            quad([at(-hw, -hd, h + ht), at(hw, -hd, h + ht), at(hw, hd, h + ht), at(-hw, hd, h + ht)], [0, 1, 0], top, Z4, 22);
            return;
          }
        };
        // (a housing for every 1,200 m2 of roof, up to four; a machinery box for every 700 m2, up to five)
        const top = FLAT_ROOFS[Math.floor(rand(bi + 31) * FLAT_ROOFS.length)];
        for (let m = 0, n = Math.min(4, 1 + Math.floor(area / 1200)); m < n; m++) {
          const r1 = rand(bi * 23 + 5 + m * 7);
          stand(1.6 + r1, 2.0 + r1 * 0.8, 2.7, wall, top, 30);
        }
        for (let m = 0, n = Math.min(5, Math.floor(area / 700)); m < n; m++) stand(0.8, 0.5, 1.2, [118, 116, 112], [96, 94, 92], 23);
      }
    }
  }
  closeProbe();
  // ---- the stations' platforms (src/city/stationSites.ts): raised over the yard to their top, their sides in concrete,
  // on top the paving, a white edge 0.4 m wide and the yellow line 0.9 m in from it
  for (const pl of platformsOf(f)) {
    const key = `${Math.floor(pl.ring.x[0] / chunk)},${Math.floor(pl.ring.z[0] / chunk)}`;
    let A = acc.get(key);
    if (!A) acc.set(key, (A = { p: new F32(), nrm: new F32(), col: new U8(), fac: new F32(), f2: new F32(), idx: new U32(), minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9 }));
    const Ac = A;
    // (a platform runs a yard's length: laid on the ground corner by corner)
    const v = (x: number, y: number, z: number, nx: number, ny: number, nz: number, c: [number, number, number], fx: number, fy: number, fz: number, fw: number) => {
      Ac.p.p3(x, y + (L?.any ? L.under(x, z) : 0), z); Ac.nrm.p3(nx, ny, nz); Ac.col.push3(c); Ac.fac.p4(fx, fy, fz, fw); Ac.f2.p4(0, 0, 0, 0);
      if (x < Ac.minX) Ac.minX = x; if (x > Ac.maxX) Ac.maxX = x;
      if (z < Ac.minZ) Ac.minZ = z; if (z > Ac.maxZ) Ac.maxZ = z;
      return Ac.p.n / 3 - 1;
    };
    const y0 = yardGround(f, pl.ring.x[0], pl.ring.z[0]), y1 = y0 + pl.top;
    for (const [band, c] of [[Band.Paving, PLATFORM_PAVING], [Band.Edge, PLATFORM_EDGE], [Band.Line, PLATFORM_LINE]] as const) {
      for (const poly of pl.bands[band]) {
        const flat: number[] = [], holesIdx: number[] = [];
        for (let ri = 0; ri < poly.length; ri++) {
          if (ri > 0) holesIdx.push(flat.length / 2);
          for (let k = 0; k < poly[ri].x.length; k++) flat.push(poly[ri].x[k], poly[ri].z[k]);
        }
        const t = earcut(flat, holesIdx, 2), base = Ac.p.n / 3;
        for (let k = 0; k < flat.length / 2; k++) v(flat[k * 2], y1, flat[k * 2 + 1], 0, 1, 0, c, flat[k * 2], flat[k * 2 + 1], 0, 22);
        pushUp(Ac.idx, t, flat, base);
        tris += t.length / 3;
      }
    }
    for (const poly of pl.bands[Band.Outline]) for (const r of poly) {
      const sign = signedArea(r) > 0 ? 1 : -1, n = r.x.length;
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n, dx = r.x[j] - r.x[k], dz = r.z[j] - r.z[k], l = Math.hypot(dx, dz);
        if (l < 0.02) continue;
        const nx = (sign * dz) / l, nz = (-sign * dx) / l;
        const ids = [v(r.x[k], y0 - 0.2, r.z[k], nx, 0, nz, PLATFORM_SIDE, 0, 0, 0, 30), v(r.x[j], y0 - 0.2, r.z[j], nx, 0, nz, PLATFORM_SIDE, 0, 0, 0, 30),
          v(r.x[j], y1, r.z[j], nx, 0, nz, PLATFORM_SIDE, 0, 0, 0, 30), v(r.x[k], y1, r.z[k], nx, 0, nz, PLATFORM_SIDE, 0, 0, 0, 30)];
        // (wound to face outward, as the walls' quads are: the quad's own normal, (b - a) x up, against the outward one)
        if (sign < 0) Ac.idx.quad(ids[0], ids[1], ids[2], ids[3]); else Ac.idx.quad(ids[0], ids[3], ids[2], ids[1]);
        tris += 2;
      }
    }
  }
  const chunks: NextChunk[] = [];
  for (const a of acc.values()) {
    const cx = (a.minX + a.maxX) / 2, cz = (a.minZ + a.maxZ) / 2;
    chunks.push({
      position: a.p.out(), normal: a.nrm.out(), color: a.col.out(), facade: a.fac.out(), fac2: a.f2.out(), index: a.idx.out(),
      center: [cx, cz], radius: Math.hypot(a.maxX - a.minX, a.maxZ - a.minZ) / 2 + 10,
    });
  }
  // (five numbers a wall: the sixth written above is dropped here)
  const o6 = occ.out(), occluders = new Float32Array((o6.length / 6) * 5);
  for (let i = 0, j = 0; i < o6.length; i += 6) { occluders[j++] = o6[i]; occluders[j++] = o6[i + 1]; occluders[j++] = o6[i + 2]; occluders[j++] = o6[i + 3]; occluders[j++] = o6[i + 4]; }
  return { chunks, tris, pitched, cells: [...cellIndex.keys()], occluders, passages: { walls: passWalls.out(), rooms: passRooms.out() } };
}

// ---------------------------------------------------------------- relief for one cell

/** detail material kinds (matl.x) */
export const enum DK { Stone = 0, Metal = 1, Railing = 2, Awning = 3, Sign = 4, Plaster = 5 }

export function buildDetail(f: CityFile, key: string, opts: { roofs?: boolean; lift?: Lift } = {}): DetailMesh {
  const S = sitesOf(f);
  S.ridged = !!opts.roofs;
  const Pp = new F32(), Nn = new F32(), Cc = new U8(), Mm = new U8(), Uv = new F32(), I = new U32();
  // a wall's frame: o = the end where the bay coordinate is 0, t along the wall, n outward
  let ox = 0, oz = 0, tx = 0, tz = 0, nx = 0, nz = 0, by = 0;
  /** the floor of the house under (x, z) (houseGround) */
  let floorAt: (x: number, z: number) => number = () => 0;
  const vert = (u: number, y: number, out: number, ln: [number, number, number], c: ArrayLike<number>, kind: number, rough: number, metal: number, uu: number, vv: number) => {
    const X = ox + tx * u + nx * out, Z = oz + tz * u + nz * out;
    Pp.p3(X, by + y + floorAt(X, Z), Z);
    // local normal (along, up, out) to world
    Nn.p3(tx * ln[0] + nx * ln[2], ln[1], tz * ln[0] + nz * ln[2]);
    Cc.push3(c); Mm.p4(kind, Math.round(rough * 255), Math.round(metal * 255), 0); Uv.p2(uu, vv);
    return Pp.n / 3 - 1;
  };
  type V3 = [number, number, number];
  /** quad from four local points (u, y, out), wound to face the local normal ln; uv per corner optional */
  const face = (p: V3[], ln: V3, c: ArrayLike<number>, kind: number, rough: number, metal: number, uv?: number[][], both = false) => {
    const ids = p.map((q, k) => vert(q[0], q[1], q[2], ln, c, kind, rough, metal, uv ? uv[k][0] : 0, uv ? uv[k][1] : 0));
    // the local frame (along, up, out) is right-handed (t × up = n), so the local cross product decides the winding
    const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
    const facing = cx * ln[0] + cy * ln[1] + cz * ln[2];
    if (facing >= 0) I.quad(ids[0], ids[1], ids[2], ids[3]); else I.quad(ids[0], ids[3], ids[2], ids[1]);
    if (both) {
      const back: V3 = [-ln[0], -ln[1], -ln[2]];
      const id2 = p.map((q, k) => vert(q[0], q[1], q[2], back, c, kind, rough, metal, uv ? uv[k][0] : 0, uv ? uv[k][1] : 0));
      if (facing >= 0) I.quad(id2[0], id2[3], id2[2], id2[1]); else I.quad(id2[0], id2[1], id2[2], id2[3]);
    }
  };
  /** a box standing out from the wall: front, top, underside and both ends (the back is against the wall) */
  const box = (u0: number, u1: number, y0: number, y1: number, o0: number, o1: number, c: ArrayLike<number>, kind = DK.Stone, rough = 0.85, metal = 0, ends = true) => {
    const dark: [number, number, number] = [c[0] * 0.84, c[1] * 0.84, c[2] * 0.84];
    face([[u0, y0, o1], [u1, y0, o1], [u1, y1, o1], [u0, y1, o1]], [0, 0, 1], c, kind, rough, metal);
    face([[u0, y1, o0], [u1, y1, o0], [u1, y1, o1], [u0, y1, o1]], [0, 1, 0], c, kind, rough, metal);
    face([[u0, y0, o0], [u1, y0, o0], [u1, y0, o1], [u0, y0, o1]], [0, -1, 0], dark, kind, rough, metal);
    if (ends) {
      face([[u0, y0, o0], [u0, y0, o1], [u0, y1, o1], [u0, y1, o0]], [-1, 0, 0], c, kind, rough, metal);
      face([[u1, y0, o0], [u1, y0, o1], [u1, y1, o1], [u1, y1, o0]], [1, 0, 0], c, kind, rough, metal);
    }
  };

  for (const site of cellIndex.get(key) ?? []) {
    const P = S.prepOf(site);
    if (!P) continue;
    const { bi, h, mh, rings, signs, plan, style, corniceH, wallTop, wall } = P;
    by = mh; floorAt = houseGround(opts.lift, P).up;
    // a station: only its name over the middle of its front, in letters standing on the roof set back 0.4 m from the
    // wall, or, where its own canopy stands over the front, set on the wall under the parapet (a row of the atlas is
    // eight times as wide as tall: 1 to 1.8 m tall, at most eight tenths of the wall)
    if (P.station) {
      const fr = P.station === 1 && P.stationRow >= 0 ? S.front(P) : null;
      if (fr) {
        const [ax, az, bx, bz] = fr, len = Math.hypot(bx - ax, bz - az);
        nx = fr[4]; nz = fr[5];
        const forward = ((bx - ax) * nz - (bz - az) * nx) > 0;
        tx = nz; tz = -nx; ox = forward ? ax : bx; oz = forward ? az : bz;
        const H = Math.min(1.8, Math.max(1, (len * 0.8) / 8)), W = Math.min(H * 8, len * 0.8), uc = len / 2, row = P.stationRow;
        const y = fr[6] ? wallTop - mh - 0.35 - W / 8 : wallTop - mh + 0.02, o = fr[6] ? 0.04 : -0.4;
        face([[uc - W / 2, y, o], [uc + W / 2, y, o], [uc + W / 2, y + W / 8, o], [uc - W / 2, y + W / 8, o]], [0, 0, 1], STATION_INK, DK.Sign, 0.6, 0,
          [[0, row], [1, row], [1, row + 1], [0, row + 1]], !fr[6]);
      }
      continue;
    }
    const top = wallTop - mh;
    // (a typed front, src/city/facadeTypes.ts: its relief is a palazzo's or a plain front's by its type, not by its style)
    const classic = P.classic, postwar = P.type ? !classic : style === 2;
    const trim: [number, number, number] = postwar ? [Math.min(255, wall[0] * 1.06), Math.min(255, wall[1] * 1.06), Math.min(255, wall[2] * 1.06)] : STONE;
    // (a passage's mouths: no relief of a storey under the passage's height in them, src/city/passages.ts)
    const floors = mh === 0 ? passageFloors(f).get(bi) : undefined;
    const pass = floors ? passageShape(floors, rings) : null;
    const passH = floors ? passageHeight(plan, wallTop, Math.max(...floors.map((q) => q.clear))) : 0;
    for (let ri = 0; ri < rings.length; ri++) {
      const rr = rings[ri], sign = signs[ri], n = rr.x.length;
      const bows = style < 3 ? bowRuns(rr, sign) : null;
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n;
        const ax = rr.x[k], az = rr.z[k], bx = rr.x[j], bz = rr.z[j];
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
        if (len < 0.6) continue;
        nx = (sign * dz) / len; nz = (-sign * dx) / len;
        if (!P.isPart && S.party(P, ax, az, bx, bz, nx, nz)) continue;
        const forward = (dx * nz - dz * nx) > 0;
        tx = nz; tz = -nx;
        ox = forward ? ax : bx; oz = forward ? az : bz;
        // (a facet of a bow window takes its run's bays: those whose middles fall on it, by the run's numbering)
        const bow = bows?.[k] ?? null;
        const bays = bow ? bow.bays : Math.max(1, Math.round(len / BAY)), bayW = bow ? bow.total / bow.bays : len / bays, salt = wallSalt(bi, ri, bow ? bow.first : k);
        // (the mouths along this wall, as the bays count from its end o)
        const mouthsU = (pass?.mouths.get(`${ri},${k}`) ?? []).map(([s0, s1]) => (forward ? [s0, s1] : [len - s1, len - s0]));
        const inMouth = (u0: number, u1: number, y0: number) => y0 < passH && mouthsU.some(([m0, m1]) => u1 > m0 - 0.1 && u0 < m1 + 0.1);

        // ---- along the whole wall: courses, the bed mould and modillions under the cornice, the gutter
        if (classic && plan.floors >= 1 && plan.groundH > 0 && plan.groundH < top - 1) {
          // (a course lower than the top of a passage's surround stops at its mouths, one higher runs on over them; and
          // where a mouth reaches the wall's end the course ends with it: it ran on 0.1 m past the end, and over a mouth
          // that turns a corner the two ends hung in the air under the house, as small posts, Via Anselmo Ronchetti)
          const course = (u0: number, u1: number, y0: number, y1: number, o: number) => {
            if (!mouthsU.length || y0 >= passH + SURROUND.lintel) { box(u0, u1, y0, y1, 0, o, STONE); return; }
            let at = u0;
            for (const [a, b] of [...mouthsU].sort((p, q) => p[0] - q[0])) {
              const m0 = a <= 0.05 ? u0 : a, m1 = b >= len - 0.05 ? u1 : b;
              if (m0 > at) box(at, m0, y0, y1, 0, o, STONE);
              at = Math.max(at, m1);
            }
            if (u1 > at) box(at, u1, y0, y1, 0, o, STONE);
          };
          course(-0.1, len + 0.1, plan.groundH - 0.14, plan.groundH + 0.1, 0.1);
          for (let s = 2; s <= plan.floors; s++) {
            const y = plan.groundH + (s - 1) * plan.floorH;
            course(-0.05, len + 0.05, y - 0.07, y + 0.05, 0.05);
          }
        }
        if (corniceH > 0) {
          if (!P.plainEave) box(-0.1, len + 0.1, top - 0.36, top - 0.22, 0, 0.1, STONE);
          if (classic) {
            const m = Math.max(1, Math.round(len / 0.95));
            for (let q = 0; q < m; q++) {
              const u = ((q + 0.5) / m) * len;
              box(u - 0.09, u + 0.09, top - 0.22, top, 0, 0.4, STONE_DARK);
            }
          }
          // gutter along the eave, in weathered copper, from eave corner to eave corner (it ran EAVE past both ends of
          // every wall: past each corner of a building it stood out as a dark stroke, at an inner corner it ran into the
          // roof, and along a bow window it stood in short crossed pieces)
          const eo = S.eaveEdges(P)?.[ri], hung = !eo || eo[k] > 0;
          let [g0u, g1u] = eaveSpan(rr, sign, k, len, forward);
          // (no further than the wall's own end where the next wall carries no eave)
          if (eo) { const before = eo[(k + n - 1) % n] > 0, after = eo[j] > 0; if (!(forward ? before : after)) g0u = Math.max(g0u, 0); if (!(forward ? after : before)) g1u = Math.min(g1u, len); }
          if (hung) box(g0u, g1u, h - mh - 0.11, h - mh + 0.02, EAVE, EAVE + 0.13, COPPER, DK.Metal, 0.45, 0.8);
          // (none where the wall's foot is a passage's mouth: cut short at its top it hung in the air)
          if (hung && len > 5 && rand(bi * 131 + k * 7 + ri) < 0.45 && !inMouth(0.16, 0.27, 0)) {
            box(0.16, 0.27, 0, top - 0.36, 0.02, 0.13, COPPER, DK.Metal, 0.45, 0.8);
            box(0.16, 0.27, top - 0.36, h - mh - 0.11, 0.1, EAVE + 0.1, COPPER, DK.Metal, 0.45, 0.8);
          }
        }

        // ---- bay by bay
        for (let b = 0; b < bays; b++) {
          let uc = (b + 0.5) * bayW;
          if (bow) {
            const sc = forward ? uc : bow.total - uc;
            if (sc < bow.s0 || sc >= bow.s1) continue;
            uc = forward ? sc - bow.s0 : bow.s1 - sc;
          }
          for (let s = plan.groundH > 0 ? 0 : 1; s <= plan.floors; s++) {
            const o = openingAt(plan, bayW, b, salt, s);
            if (o.kind === 0) continue;
            // (on a bow window, only what fits on its facet: a sill or a balcony past the facet's end stood in the air)
            if (bow && (uc - o.hw - 0.5 < 0 || uc + o.hw + 0.5 > len)) continue;
            const fy = s === 0 ? 0 : plan.groundH + (s - 1) * plan.floorH;
            if (inMouth(uc - bayW / 2, uc + bayW / 2, fy)) continue;
            if (o.kind === 1 || o.kind === 5) {
              box(uc - o.hw - 0.16, uc + o.hw + 0.16, fy + o.y0 - 0.08, fy + o.y0, 0, 0.11, trim);
              if (classic && s === 1 && TYPE_RULES[P.type]?.arch !== 1) box(uc - o.hw - 0.24, uc + o.hw + 0.24, fy + o.y1 + 0.2, fy + o.y1 + 0.3, 0, 0.13, STONE);
            } else if (o.kind === 2) {
              const w = o.hw + 0.5;
              // slab, two brackets, railing
              box(uc - w, uc + w, fy - 0.1, fy + 0.07, 0, 0.9, postwar ? trim : STONE);
              if (classic) {
                box(uc - o.hw - 0.36, uc - o.hw - 0.22, fy - 0.42, fy - 0.1, 0, 0.5, STONE_DARK);
                box(uc + o.hw + 0.22, uc + o.hw + 0.36, fy - 0.42, fy - 0.1, 0, 0.5, STONE_DARK);
                if (s === 1) box(uc - o.hw - 0.24, uc + o.hw + 0.24, fy + o.y1 + 0.2, fy + o.y1 + 0.3, 0, 0.13, STONE);
              }
              const r0 = fy + 0.07, r1 = fy + 1.07, e = 0.86, rw = w - 0.04;
              if (postwar && o.k[0] < 128) {
                // post-war: a rendered parapet
                box(uc - w, uc + w, r0, r1 - 0.1, 0.8, 0.9, wall, DK.Plaster, 0.9, 0, false);
                box(uc - w, uc - w + 0.1, r0, r1 - 0.1, 0, 0.8, wall, DK.Plaster);
                box(uc + w - 0.1, uc + w, r0, r1 - 0.1, 0, 0.8, wall, DK.Plaster);
              } else {
                const span = 2 * rw;
                face([[uc - rw, r0, e], [uc + rw, r0, e], [uc + rw, r1, e], [uc - rw, r1, e]], [0, 0, 1], IRON, DK.Railing, 0.5, 0.6, [[0, 0], [span, 0], [span, 1], [0, 1]], true);
                face([[uc - rw, r0, 0], [uc - rw, r0, e], [uc - rw, r1, e], [uc - rw, r1, 0]], [-1, 0, 0], IRON, DK.Railing, 0.5, 0.6, [[0, 0], [e, 0], [e, 1], [0, 1]], true);
                face([[uc + rw, r0, 0], [uc + rw, r0, e], [uc + rw, r1, e], [uc + rw, r1, 0]], [1, 0, 0], IRON, DK.Railing, 0.5, 0.6, [[0, 0], [e, 0], [e, 1], [0, 1]], true);
              }
            } else if (o.kind === 3 && o.sub) {
              // a hall's or a store's glass has no name over each bay; over a hotel's way in, a canopy: a slab of dark
              // metal 2.4 m out on two rods, its name on its front edge
              if (o.sub === 2 && P.type === FT.Hotel) {
                const cy = fy + o.y1 + 0.22, cw = o.hw + 0.7, row = o.c[2] & 31;
                box(uc - cw, uc + cw, cy, cy + 0.16, 0, 2.4, [38, 34, 30], DK.Metal, 0.4, 0.7);
                box(uc - cw, uc + cw, cy + 0.16, cy + 0.5, 2.3, 2.4, [38, 34, 30], DK.Metal, 0.4, 0.7);
                face([[uc - cw + 0.1, cy + 0.18, 2.402], [uc + cw - 0.1, cy + 0.18, 2.402], [uc + cw - 0.1, cy + 0.48, 2.402], [uc - cw + 0.1, cy + 0.48, 2.402]], [0, 0, 1], [236, 222, 190], DK.Sign, 0.6, 0,
                  [[0, row], [1, row], [1, row + 1], [0, row + 1]]);
              }
            } else if (o.kind === 3) {
              // fascia with the shop's name, and for some an awning over the window
              const sy0 = fy + o.y1 + 0.14, sy1 = fy + o.y1 + 0.66;
              const dark = o.k[0] < 150;
              const bg: [number, number, number] = dark ? [AWNINGS[o.k[3] % AWNINGS.length][0] * 0.55, AWNINGS[o.k[3] % AWNINGS.length][1] * 0.55, AWNINGS[o.k[3] % AWNINGS.length][2] * 0.55] : [222, 214, 198];
              const row = o.c[2] & 31;
              box(uc - o.hw, uc + o.hw, sy0, sy1, 0, 0.05, bg, DK.Stone, 0.6);
              face([[uc - o.hw, sy0, 0.052], [uc + o.hw, sy0, 0.052], [uc + o.hw, sy1, 0.052], [uc - o.hw, sy1, 0.052]], [0, 0, 1], dark ? [232, 224, 206] : [40, 36, 32], DK.Sign, 0.6, 0,
                [[0, row], [1, row], [1, row + 1], [0, row + 1]]);
              if (o.awning) {
                const col = AWNINGS[o.k[3] % AWNINGS.length];
                const a0 = fy + o.y1 + 0.1, a1 = fy + o.y1 - 0.42, reach = 1.25, aw = o.hw + 0.12;
                const sl = Math.hypot(reach, a0 - a1);
                const ln: V3 = [0, reach / sl, (a0 - a1) / sl];
                face([[uc - aw, a0, 0.03], [uc + aw, a0, 0.03], [uc + aw, a1, reach], [uc - aw, a1, reach]], ln, col, DK.Awning, 0.85, 0, [[0, 0], [2 * aw, 0], [2 * aw, sl], [0, sl]], true);
                face([[uc - aw, a1 - 0.2, reach], [uc + aw, a1 - 0.2, reach], [uc + aw, a1, reach], [uc - aw, a1, reach]], [0, 0, 1], col, DK.Awning, 0.85, 0, [[0, 0], [2 * aw, 0], [2 * aw, 0.2], [0, 0.2]], true);
              }
            } else if (o.kind === 4) {
              // street door: stone pilasters and a lintel
              box(uc - o.hw - 0.3, uc - o.hw - 0.02, 0, fy + o.y1 + 0.1, 0, 0.07, STONE);
              box(uc + o.hw + 0.02, uc + o.hw + 0.3, 0, fy + o.y1 + 0.1, 0, 0.07, STONE);
              box(uc - o.hw - 0.38, uc + o.hw + 0.38, fy + o.y1 + 0.1, fy + o.y1 + 0.38, 0, 0.13, STONE);
            }
          }
        }
      }
    }
  }
  return { key, position: Pp.out(), normal: Nn.out(), color: Cc.out(), matl: Mm.out(), uv: Uv.out(), index: I.out() };
}
