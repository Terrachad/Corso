// What a building is, for its front: the type its walls are drawn as, how much of its ground floor is shops, and
// (where it was measured) the family of its material. Worked out once per map by tools/world/build-uses.ts from
// OpenStreetMap's tags and the points mapped inside each house, written beside the map (public/data/uses.json) and
// read by the workers that build the city. Without the file every house is a house, as before.
//
// The type is carried beside the older `style` (src/city/facadeRules.ts), which still says how the house is built
// (roof, cornice, passages); the type says what stands in its bays and what its wall is made of. The rules of each
// type are in facadeRules.ts (`openingAt`) and, the same numbers, in src/render/look/typesGlsl.ts.
import type { CityFile } from './data';

/** the types of front. Keep in step with TYPE_NAMES and with src/render/look/typesGlsl.ts */
export const enum FT {
  /** a house: a palazzo with shutters and balconies, or a plain post-war front (by `style`) */
  House = 0,
  /** offices of the 1930s to 60s: a grid of large square windows in stone cladding */
  OfficeGrid = 1,
  /** offices of the 1950s to 70s: ribbons of glass between spandrel panels */
  OfficeRibbon = 2,
  /** a glass block: storey-high glazing in a fine metal grid */
  Glass = 3,
  /** a public building of the 1920s to 40s: travertine, tall narrow openings in deep reveals */
  Civic = 4,
  /** a bank or an insurer's seat: stone, rusticated through two storeys, arched windows behind grilles */
  Bank = 5,
  /** a palazzo of a museum, a theatre, a university: stone surrounds, tall windows, no shutters */
  Institution = 6,
  /** a school: plaster over a stone base, large three-light windows */
  School = 7,
  /** a hospital: as a school, paler, blinds in the windows */
  Hospital = 8,
  /** a department store or a hall of shops: display glass through two storeys, cladding with few windows above */
  Store = 9,
  /** a hotel: a palazzo with curtains for shutters, a lit hall on the ground floor, a canopy over the door */
  Hotel = 10,
  /** a garage, a workshop, a warehouse: a plain wall, wide roller doors, a strip of high windows */
  Works = 11,
  /** a church (drawn by the bare walls' shader: brick or stone, lancets, a portal) */
  Church = 12,
  /** a stadium's ring, its stands and gates, a sports hall: a wall of brick with arched openings, no storeys of rooms,
   *  a flat top; a stand's tiers drawn on its top (src/city/buildingsNext.ts) */
  Sports = 13,
  /** a block of today's city (Porta Nuova, Varesine, what is being built): glass and stone shopfronts, large plain
   *  openings in stone cladding, a flat roof behind a parapet */
  Modern = 14,
}
export const TYPE_NAMES = ['house', 'office, stone grid', 'office, ribbon windows', 'glass block', 'civic, travertine', 'bank', 'institution', 'school', 'hospital', 'store', 'hotel', 'works and garages', 'church', 'stadium, stands, sports', 'modern block'];
export const TYPES = TYPE_NAMES.length;

/** numbers per building in `buildings.use`: type, the ground floor's share of shops (0..15), the measured look (0: none) */
export const USE_STRIDE = 3;
/** the measured look's byte: family + 1 in its low three bits (0: not measured; families as data-raw/google: 0 warm
 *  plaster, 1 pale plaster, 2 pale stone or white, 3 brick, 4 glass and metal, 5 grey concrete or stone), 8 where the
 *  ground storey differs from the storeys above, and the share of glass in sixteenths above that */
export const lookFamily = (look: number) => (look & 7) - 1;
export const lookBase = (look: number) => (look & 8) !== 0;
export const lookGlass = (look: number) => (look >> 4) / 15;

/** the key of a map's buildings as the uses read them: the file beside another map is not this map's */
export function usesKey(f: CityFile): number {
  // (a city file put together from the map's tiles carries the whole map's key: src/city/mapTiles.ts)
  const whole = (f as CityFile & { keys?: { uses: number } }).keys?.uses;
  if (whole !== undefined) return whole;
  let h = 0x811c9dc5;
  const B = f.buildings;
  for (const a of [B.rings, B.coords]) for (let i = 0; i < a.length; i++) { h ^= a[i] & 0xffff; h = Math.imul(h, 0x01000193); h ^= (a[i] >> 16) & 0xffff; h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

export interface UsesFile { key: number; source: string; use: number[] }

/**
 * Reads the uses beside the map into `f.buildings.use` (nothing where there is no file, or it is another map's).
 * `name`: the file's name (null: the types are switched off).
 */
export async function attachUses(f: CityFile, mapUrl: string, name: string | null | undefined): Promise<void> {
  if (!name) return;
  try {
    const res = await fetch(new URL(name, mapUrl).href);
    if (!res.ok) return;
    const u = (await res.json()) as UsesFile;
    if (u.key === usesKey(f) && u.use.length === f.buildings.height.length * USE_STRIDE) { f.buildings.use = u.use; (f as CityFile & { usesName?: string }).usesName = name; }
    else console.warn(`${name} is not this map's: every front is drawn as a house`);
  } catch { /* no file: houses */ }
}

export const typeOf = (f: CityFile, bi: number): number => f.buildings.use?.[bi * USE_STRIDE] ?? FT.House;
export const shopsOf = (f: CityFile, bi: number): number => f.buildings.use?.[bi * USE_STRIDE + 1] ?? -1;
export const lookOf = (f: CityFile, bi: number): number => f.buildings.use?.[bi * USE_STRIDE + 2] ?? 0;

export type RGB = [number, number, number];
const hex = (h: number): RGB => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
// The walls each type is built of, all inside the city's warm range (sRGB). Stone here is Milan's: travertine and
// the honey of Vicenza stone, the warm grey of ceppo, pink Baveno granite, never a cold grey.
const TRAVERTINE = [0xdcc79c, 0xd6bf90, 0xe0cfa8, 0xcfb685].map(hex);
const CEPPO = [0xb9ad98, 0xc4b8a2, 0xad9f8a, 0xcbbfa8].map(hex);
const PALE_STONE = [0xdfd0ae, 0xd8c6a0, 0xe4d7b8].map(hex);
const CLINKER = [0xa8603f, 0x9c5a40, 0xb26a48, 0x8f5238].map(hex);
const SPANDREL = [0xc8b48c, 0xb7a685, 0xa9a48f, 0xcdbfa0, 0x9f8f72, 0xb99672].map(hex);
const GLASS_FRAME = [0x7d766a, 0x8a8478, 0x6e685d, 0x93897a].map(hex);
const SCHOOL = [0xe6cf9a, 0xe2c68a, 0xead6a8, 0xdcbd84, 0xe4c894].map(hex);
const HOSPITAL = [0xe8d9b4, 0xe2cfa4, 0xecdfc0, 0xddc698].map(hex);
const WORKS = [0xc2a888, 0xb89a78, 0xa8603f, 0xcdb89a, 0x9c5a40, 0xb5a48c].map(hex);
const HOTEL = [0xe6d2a8, 0xdcc08c, 0xe9dcc0, 0xd8b47c, 0xcf9f68].map(hex);
// (a stadium's ring and stands are Lombard brick, as the Arena's are; a hall the brick or the warm stone of its day)
const STANDS = [0xa8603f, 0xb0664a, 0x9e5a3e, 0xa86448].map(hex);

// A church's walls: Lombard brick, or the stone and plaster of Milan's churches (ochre and honey plaster, Angera's
// yellow stone, the warm grey of ceppo, a pale travertine); never white. One church and its parts share a variant.
const CHURCH_BRICK = [0xa65c42, 0x9b5440, 0xb0664a, 0xa8603f].map(hex);
const CHURCH_STONE = [0xdcc494, 0xd4b47c, 0xcdbb9c, 0xe0cda4, 0xc9a877, 0xd8c8a6, 0xdbb98a, 0xc4b496].map(hex);
/** the variant of a church: the high four bits of its look (its name's, tools/world/build-uses.ts) */
export const churchWall = (look: number, brick = lookFamily(look) === 3): RGB => (brick ? CHURCH_BRICK[(look >> 4) % CHURCH_BRICK.length] : CHURCH_STONE[(look >> 4) % CHURCH_STONE.length]);
/** a colour the map gives a church that says brick (Sant'Ambrogio's orange): the brick is then the palette's, not a flat paint */
export const brickTone = (c: RGB) => c[0] > c[2] * 1.5 && c[1] < c[0] * 0.72;

/**
 * The wall colour a type gives a house that has none of its own (null: the house keeps the palette's). `r`: the
 * house's own random number, `look`: its measured look. Read by the city's worker and by the far city, which must
 * agree.
 */
export function typeWall(type: number, r: number, look: number): RGB | null {
  const pick = (a: RGB[]) => a[Math.floor(r * a.length) % a.length];
  const fam = lookFamily(look);
  switch (type) {
    case FT.OfficeGrid: return fam === 3 ? pick(CLINKER) : fam === 5 ? pick(CEPPO) : r < 0.22 ? pick(CLINKER) : r < 0.5 ? pick(CEPPO) : pick(TRAVERTINE);
    case FT.OfficeRibbon: return pick(SPANDREL);
    case FT.Glass: return pick(GLASS_FRAME);
    case FT.Civic: return fam === 5 ? pick(CEPPO) : pick(TRAVERTINE);
    case FT.Bank: return fam === 5 || r < 0.45 ? pick(CEPPO) : pick(PALE_STONE);
    case FT.Institution: return fam === 3 ? pick(CLINKER) : null;
    case FT.School: return fam === 3 ? pick(CLINKER) : pick(SCHOOL);
    case FT.Hospital: return fam === 3 ? pick(CLINKER) : pick(HOSPITAL);
    case FT.Store: return r < 0.5 ? pick(TRAVERTINE) : pick(CEPPO);
    case FT.Hotel: return pick(HOTEL);
    case FT.Works: return pick(WORKS);
    case FT.Sports: return fam === 5 || fam === 1 || fam === 2 ? pick(CEPPO) : pick(STANDS);
    case FT.Modern: return fam === 4 ? pick(GLASS_FRAME) : fam === 3 ? pick(CLINKER) : r < 0.45 ? pick(PALE_STONE) : r < 0.75 ? pick(TRAVERTINE) : pick(CEPPO);
    default: return fam === 3 ? pick(CLINKER) : null;
  }
}
