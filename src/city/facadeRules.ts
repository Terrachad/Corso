// The facade rules of the redesign, in one place. A building's facade is decided by a handful of numbers
// (style, storeys, ground-floor height, bay width) and by one shared table of random bytes that says what
// each bay of each storey holds. The geometry worker reads the table to build what projects from the wall
// (sills, balconies, awnings, courses); the facade shader reads the same table, as a texture, to draw what
// is cut into it (reveals, glass, shutters). Both follow `openingAt` below; the GLSL copy is in
// src/render/facadeMaterial.ts and must be kept in step with it.

export const BAY = 3.3;
/** side of the square table of random bytes (RGBA) */
export const TABLE = 64;

let table: Uint8Array | null = null;
/** TABLE × TABLE × 4 bytes, the same on every machine. */
export function bayTable(): Uint8Array {
  if (table) return table;
  const t = new Uint8Array(TABLE * TABLE * 4);
  let s = 0x2f6e2b1 >>> 0;
  for (let i = 0; i < t.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    t[i] = (s >>> 16) & 255;
  }
  return (table = t);
}

/** Facade styles: 0 palazzo with green shutters, 1 palazzo with brown shutters and balconies, 2 post-war, 3 curtain wall, 30 plain. */
export interface FacadePlan {
  style: number;
  /** wall height the storeys divide (m, from the wall's foot to the underside of the cornice) */
  top: number;
  /** ground-floor height (0: no ground floor, every storey is an upper one) */
  groundH: number;
  /** upper storeys */
  floors: number;
  floorH: number;
  /** row of the table this building reads */
  seedRow: number;
  /** what the building is (src/city/facadeTypes.ts, FT; 0: a house, by `style` alone) */
  type: number;
  /** a ground-floor bay whose byte is under this (and not a street door's) is a shop: 190 where nothing is known */
  shopLim: number;
}

/**
 * What a type's front holds, storey by storey: the numbers `openingAt` and the wall shader's copy
 * (src/render/look/typesGlsl.ts, written out from this table) both read.
 */
export interface TypeRule {
  /** stone trim as a palazzo's: courses between the storeys, hoods, a frieze under the cornice */
  classic: boolean;
  /** an upper window: half the pier left between two (m), its greatest half width, its sill and head over the floor, its reveal */
  pier: number; hwMax: number; y0: number; headGap: number; y1Max: number; dep: number;
  /** a bay of the first storey whose byte is under this has a balcony (half as many higher up; 0: none) */
  balcony: number;
  /** a window whose byte is under this is shut; behind 0 nothing, 1 louvred shutters, 2 a blind */
  closed: number; shut: number;
  /** a bay whose byte is under this has a window at all (256: every bay) */
  open: number;
  /** round heads: 0 none, 1 on the first storey, 2 on every storey */
  arch: number;
  /** the glazing: 0 two leaves under a transom, 1 a grid of panes, 2 a ribbon (uprights only), 3 one pane */
  mull: number;
  /** the ground floor: 0 by the bay's byte (door, shop, barred window), 1 display windows in every bay, 2 a portal
   *  and barred windows, 3 roller doors and a high window, 4 a glazed hall, 5 an arcade: round-headed openings to the
   *  ground into dark passages behind iron gates, plain wall between (a stadium's ring) */
  ground: number;
  /** the base: 0 as the style's, 1 rusticated through two storeys, 2 polished stone slabs, 3 none */
  base: number;
  /** the wall above it: 0 render, 1 stone cladding, 2 brick or concrete panels, 3 panels a storey high */
  body: number;
  /** the ground floor's height: this share of the wall's, at most `groundMax`; an upper storey's height */
  groundK: number; groundMax: number; floorH: number;
  /** the share of its rooms lit after dark */
  lit: number;
}
const rule = (classic: boolean, pier: number, hwMax: number, y0: number, headGap: number, y1Max: number, dep: number, balcony: number, closed: number, shut: number, open: number, arch: number, mull: number,
  ground: number, base: number, body: number, groundK: number, groundMax: number, floorH: number, lit: number): TypeRule =>
  ({ classic, pier, hwMax, y0, headGap, y1Max, dep, balcony, closed, shut, open, arch, mull, ground, base, body, groundK, groundMax, floorH, lit });
/** by FT (src/city/facadeTypes.ts); null: the type has no rule of its own here (a house, a glass block, a church) */
export const TYPE_RULES: (TypeRule | null)[] = [
  null,
  /* office, stone grid */ rule(false, 0.5, 1.3, 0.9, 0.5, 2.7, 0.3, 0, 70, 2, 256, 0, 1, 4, 2, 1, 0.3, 5.0, 3.5, 0.24),
  /* office, ribbon     */ rule(false, 0.09, 9, 0.95, 0.55, 2.6, 0.12, 0, 90, 2, 256, 0, 2, 4, 2, 3, 0.3, 4.6, 3.4, 0.28),
  null,
  /* civic              */ rule(true, 0.8, 0.8, 0.5, 0.45, 3.6, 0.45, 0, 0, 0, 256, 0, 1, 2, 2, 1, 0.32, 5.6, 4.2, 0.1),
  /* bank               */ rule(true, 0.75, 0.85, 0.7, 0.5, 3.2, 0.4, 0, 0, 0, 256, 1, 0, 2, 1, 1, 0.32, 5.4, 4.0, 0.08),
  /* institution        */ rule(true, 0.8, 0.7, 0.8, 0.5, 3.0, 0.3, 24, 0, 0, 256, 0, 0, 2, 0, 0, 0.32, 5.0, 3.8, 0.12),
  /* school             */ rule(true, 0.55, 1.15, 1.0, 0.45, 3.0, 0.24, 0, 0, 0, 256, 0, 1, 2, 0, 0, 0.3, 4.6, 4.0, 0.04),
  /* hospital           */ rule(true, 0.6, 1.0, 1.0, 0.45, 2.9, 0.24, 0, 80, 2, 256, 0, 1, 2, 0, 0, 0.3, 4.6, 3.8, 0.3),
  /* store              */ rule(false, 0.5, 1.0, 1.0, 0.6, 2.3, 0.2, 0, 0, 0, 110, 0, 3, 1, 2, 1, 0.42, 7.5, 3.6, 0.14),
  /* hotel              */ rule(true, 0.45, 0.6, 0.95, 0.5, 2.75, 0.22, 150, 36, 1, 256, 0, 0, 4, 0, 0, 0.3, 4.8, 3.3, 0.5),
  /* works              */ rule(false, 0.6, 1.2, 1.7, 0.45, 2.6, 0.12, 0, 0, 0, 150, 0, 1, 3, 3, 2, 0.34, 4.6, 3.6, 0.05),
  null,
  /* stadium, sports    */ rule(false, 0.6, 1.2, 1.0, 0.5, 3.4, 0.3, 0, 0, 0, 256, 2, 1, 5, 3, 0, 0.4, 5.5, 4.2, 0.05),
  /* modern block       */ rule(false, 0.3, 1.45, 0.35, 0.45, 3.0, 0.16, 0, 50, 2, 256, 0, 3, 4, 2, 1, 0.3, 5.0, 3.4, 0.3),
];
/** the shop limit of a ground floor's share of shops in fifteenths (-1: not known) */
export const shopLimit = (shops: number) => (shops < 0 ? 190 : 36 + Math.round((shops * 214) / 15));

export function planFacade(bi: number, style: number, wallHeight: number, floating: boolean, type = 0, shops = -1): FacadePlan {
  const top = Math.max(0.5, wallHeight);
  const R = style < 3 ? TYPE_RULES[type] : null;
  let groundH = 0;
  if (!floating && style < 3) groundH = top >= 6.5 ? Math.min(R ? R.groundMax : 4.6, Math.max(3.0, top * (R ? R.groundK : 0.3))) : top;
  const rest = top - groundH;
  const floors = rest > 2.2 ? Math.max(1, Math.round(rest / (R ? R.floorH : 3.25))) : 0;
  if (floors === 0) groundH = top;
  const floorH = floors > 0 ? rest / floors : 0;
  return { style, top, groundH, floors, floorH, seedRow: (bi * 37 + 11) & (TABLE - 1), type: R ? type : 0, shopLim: style < 3 ? shopLimit(shops) : 190 };
}

/** the storeys of a typed front on a wall of this height, the ground floor counted (0: the type has no storeys of its own) */
export function storeysOf(type: number, wallHeight: number): number {
  if (!TYPE_RULES[type]) return 0;
  const p = planFacade(0, 2, wallHeight, false, type);
  return p.floors + (p.floors > 0 && p.groundH > 0 ? 1 : 0);
}
/** an office block of this many storeys and more ends in a parapet and a flat roof, as a glass block does; every
 *  other typed building keeps its tiles (src/city/buildingsNext.ts `prep`, the far city, the roofs' bake) */
export const FLAT_OFFICE_STOREYS = 7;
/**
 * Whether a building of this type ends in a flat roof whatever the map says (src/city/buildingsNext.ts `prep`, the far
 * city, the roofs' bake): an office of seven storeys and more, a modern block, and a stadium's ring, stands and halls,
 * but for a gate or a lodge in the ring (under 150 m2 and 15 m), which keeps its own roof (the Arena's Porta Trionfale).
 * `wallHeight` from the wall's foot, `area` m2.
 */
export function flatByType(type: number, wallHeight: number, area: number): boolean {
  if (type === 1 || type === 2) return storeysOf(type, wallHeight) >= FLAT_OFFICE_STOREYS;
  if (type === 14) return true;
  if (type === 13) return !(area < 150 && wallHeight < 15);
  return false;
}

export const wallSalt = (bi: number, ring: number, edge: number) => (bi * 7 + ring * 29 + edge * 17) & (TABLE - 1);

/** kind: 0 nothing, 1 window, 2 window on a balcony, 3 shopfront, 4 street door (portone), 5 ground-floor window with a grille */
export interface Opening {
  kind: number;
  /** half width, bottom and top above the storey's floor, depth of the reveal (m) */
  hw: number; y0: number; y1: number; depth: number;
  /** shutters (or the roller blind) are closed */
  closed: boolean;
  /** a shop with an awning */
  awning: boolean;
  /** table bytes of this bay and storey, for colours */
  c: [number, number, number, number];
  k: [number, number, number, number];
  /** a shopfront that is no shop: 1 the glass of a hall or a display (no name over it, no stock on shelves), 2 the
   *  way in through it, 3 a workshop's roller door, 4 an arcade's arch: a dark passage behind an iron gate */
  sub?: number;
}

const NONE: Opening = { kind: 0, hw: 0, y0: 0, y1: 0, depth: 0, closed: false, awning: false, c: [0, 0, 0, 0], k: [0, 0, 0, 0] };

/** a typed front's bay (TYPE_RULES): the shader's copy is TYPED_OPENING in src/render/look/typesGlsl.ts */
function typedOpening(p: FacadePlan, R: TypeRule, bayW: number, s: number, k: [number, number, number, number], c: [number, number, number, number]): Opening {
  if (s === 0) {
    const H = p.groundH;
    if (H < 2.6) return NONE;
    const door: Opening = { kind: 4, hw: Math.min(1.3, bayW / 2 - 0.4), y0: 0.03, y1: Math.min(H - 0.5, 3.8), depth: 0.5, closed: false, awning: false, c, k };
    const shop: Opening = { kind: 3, hw: bayW / 2 - 0.4, y0: 0.14, y1: H - 0.95, depth: 0.32, closed: c[0] < 56, awning: k[3] < 90, c, k };
    const glass: Opening = { kind: 3, hw: bayW / 2 - 0.22, y0: 0.1, y1: H - 0.75, depth: 0.32, closed: false, awning: false, c, k, sub: 1 };
    if (R.ground === 1) return k[2] < 30 ? { ...glass, y0: 0.03, sub: 2 } : glass;
    if (R.ground === 2) return k[2] < 30 ? door : k[2] < p.shopLim && H >= 3.0 ? shop : { kind: 5, hw: 0.55, y0: 1.3, y1: Math.min(H - 0.6, 3.1), depth: 0.3, closed: false, awning: false, c, k };
    if (R.ground === 3) return k[2] < 100 ? { kind: 3, hw: bayW / 2 - 0.25, y0: 0.03, y1: Math.min(H - 0.5, 3.6), depth: 0.2, closed: true, awning: false, c, k, sub: 3 }
      : k[2] < 130 ? { ...door, hw: Math.min(1.05, bayW / 2 - 0.4), y1: Math.min(H - 0.55, 3.3), depth: 0.45 } : { kind: 5, hw: 0.7, y0: 1.9, y1: Math.min(H - 0.5, 2.7), depth: 0.15, closed: false, awning: false, c, k };
    if (R.ground === 5) return k[2] < 140 ? { kind: 3, hw: Math.min(1.6, bayW / 2 - 0.45), y0: 0.03, y1: Math.min(H - 0.6, 4.2), depth: 0.6, closed: false, awning: false, c, k, sub: 4 } : NONE;
    if (R.ground === 4) return k[2] < 30 ? { ...glass, hw: Math.min(1.25, bayW / 2 - 0.4), y0: 0.03, y1: Math.min(H - 0.6, 3.2), sub: 2 } : k[2] < p.shopLim && H >= 3.0 ? shop : glass;
    return k[2] < 36 ? { ...door, hw: Math.min(1.05, bayW / 2 - 0.4), y1: Math.min(H - 0.55, 3.3), depth: 0.45 } : k[2] < p.shopLim && H >= 3.0 ? shop : { kind: 5, hw: 0.5, y0: 1.25, y1: Math.min(H - 0.6, 2.85), depth: 0.22, closed: false, awning: false, c, k };
  }
  if (k[0] >= R.open) return NONE;
  const balcony = k[1] < (s === 1 ? R.balcony : R.balcony >> 1);
  return { kind: balcony ? 2 : 1, hw: Math.min(bayW / 2 - R.pier, R.hwMax), y0: balcony ? 0.1 : R.y0, y1: Math.min(p.floorH - R.headGap, R.y1Max), depth: R.dep, closed: c[0] < R.closed, awning: false, c, k };
}

/**
 * What bay `bay` of storey `s` (0 = ground floor) holds. `salt` is the wall's own offset into the table.
 * Thresholds are compared on whole bytes so the shader's copy can never disagree.
 */
export function openingAt(p: FacadePlan, bayW: number, bay: number, salt: number, s: number): Opening {
  if (p.style > 2.5 || bayW < 2.0) return NONE;
  const T = bayTable();
  const col = (bay + salt) & (TABLE - 1);
  const ki = (p.seedRow * TABLE + col) * 4;
  const ci = (((p.seedRow + 13 + s * 7) & (TABLE - 1)) * TABLE + col) * 4;
  const k: [number, number, number, number] = [T[ki], T[ki + 1], T[ki + 2], T[ki + 3]];
  const c: [number, number, number, number] = [T[ci], T[ci + 1], T[ci + 2], T[ci + 3]];
  const R = TYPE_RULES[p.type];
  if (R) return typedOpening(p, R, bayW, s, k, c);
  if (s === 0) {
    const H = p.groundH;
    if (H < 2.6) return NONE;
    if (k[2] < 36) return { kind: 4, hw: Math.min(1.05, bayW / 2 - 0.4), y0: 0.03, y1: Math.min(H - 0.55, 3.3), depth: 0.45, closed: false, awning: false, c, k };
    if (k[2] < p.shopLim && H >= 3.0) return { kind: 3, hw: bayW / 2 - 0.4, y0: 0.14, y1: H - 0.95, depth: 0.32, closed: c[0] < 56, awning: k[3] < 90, c, k };
    return { kind: 5, hw: 0.5, y0: 1.25, y1: Math.min(H - 0.6, 2.85), depth: 0.22, closed: false, awning: false, c, k };
  }
  const H = p.floorH;
  if (p.style > 1.5) {
    const balcony = k[1] < 64;
    return { kind: balcony ? 2 : 1, hw: Math.min(bayW / 2 - 0.45, 1.25), y0: balcony ? 0.1 : 0.95, y1: Math.min(H - 0.45, 2.5), depth: 0.14, closed: c[0] < 64, awning: false, c, k };
  }
  const balcony = k[1] < (p.style > 0.5 ? (s === 1 ? 180 : 105) : 30);
  return { kind: balcony ? 2 : 1, hw: bayW < 2.6 ? 0.5 : 0.58, y0: balcony ? 0.1 : 0.95, y1: Math.min(H - 0.5, 2.75), depth: 0.22, closed: c[0] < 80, awning: false, c, k };
}

/** Shop awning and shutter colours, picked by a table byte. sRGB bytes. */
export const AWNINGS: [number, number, number][] = [[46, 74, 60], [122, 46, 36], [214, 203, 178], [38, 52, 78], [176, 122, 52], [86, 88, 84]];
