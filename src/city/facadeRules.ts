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
}

export function planFacade(bi: number, style: number, wallHeight: number, floating: boolean): FacadePlan {
  const top = Math.max(0.5, wallHeight);
  let groundH = 0;
  if (!floating && style < 3) groundH = top >= 6.5 ? Math.min(4.6, Math.max(3.0, top * 0.3)) : top;
  const rest = top - groundH;
  const floors = rest > 2.2 ? Math.max(1, Math.round(rest / 3.25)) : 0;
  if (floors === 0) groundH = top;
  const floorH = floors > 0 ? rest / floors : 0;
  return { style, top, groundH, floors, floorH, seedRow: (bi * 37 + 11) & (TABLE - 1) };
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
}

const NONE: Opening = { kind: 0, hw: 0, y0: 0, y1: 0, depth: 0, closed: false, awning: false, c: [0, 0, 0, 0], k: [0, 0, 0, 0] };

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
  if (s === 0) {
    const H = p.groundH;
    if (H < 2.6) return NONE;
    if (k[2] < 36) return { kind: 4, hw: Math.min(1.05, bayW / 2 - 0.4), y0: 0.03, y1: Math.min(H - 0.55, 3.3), depth: 0.45, closed: false, awning: false, c, k };
    if (k[2] < 190 && H >= 3.0) return { kind: 3, hw: bayW / 2 - 0.4, y0: 0.14, y1: H - 0.95, depth: 0.32, closed: c[0] < 56, awning: k[3] < 90, c, k };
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
