// The worker's flat layers laid onto the ground (src/sim/ground.ts drape, src/city/lift.ts): the ground with its
// areas, streets and paths, the houses' soft skirts, the markings, the pavements and kerbs, the decks' tops and
// structure. Each is built on level ground as before and then cut along the ground's mesh and lifted onto it, every
// attribute carried to the new vertices. Without a ground every layer is returned as it was.
import { drape, type DrapeAttr } from '../sim/ground';
import type { Lift } from './lift';
import type { GroundBuffers, SkirtBuffers } from './build.worker';
import type { MarkBuffers } from './roadMarks';
import type { PaveBuffers, GutterBuffers } from './pavement';
import type { DeckStructure } from './decks';

/** what the draping added, by layer: [triangles before, after] */
export const drapeStats: Record<string, [number, number]> = {};
const note = (name: string, before: number, after: number) => { drapeStats[name] = [before / 3, after / 3]; };

/** the ground: its kilometres-wide slab first, then the rest in order (src/city/tiles.ts slabEnd keeps the slab untiled) */
export function drapeGround(L: Lift, g: GroundBuffers): GroundBuffers {
  if (!L.any) return g;
  const attrs: DrapeAttr[] = [{ a: g.color, size: 3, mode: 'lerp' }, { a: g.surf, size: 1, mode: 'pick' }];
  if (g.aux) attrs.push({ a: g.aux, size: 1, mode: 'pick' });
  const d = drape(L.ground, g.position, g.index, attrs);
  // (the slab's pieces past the ground's square are kilometres wide as the slab was: they lead, the rest follow)
  const P = d.position, I = d.index, wide: number[] = [], rest: number[] = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const big = Math.max(P[a], P[b], P[c]) - Math.min(P[a], P[b], P[c]) >= 2000 || Math.max(P[a + 2], P[b + 2], P[c + 2]) - Math.min(P[a + 2], P[b + 2], P[c + 2]) >= 2000;
    (big ? wide : rest).push(I[t], I[t + 1], I[t + 2]);
  }
  note('ground', g.index.length, I.length);
  const out: GroundBuffers = { position: P, color: d.attrs[0] as Uint8Array, surf: d.attrs[1] as Uint8Array, index: Uint32Array.from([...wide, ...rest]) };
  if (g.aux) out.aux = d.attrs[2] as Uint8Array;
  return out;
}

export function drapeSkirt(L: Lift, s: SkirtBuffers): SkirtBuffers {
  if (!L.any) return s;
  const d = drape(L.ground, s.position, s.index, [{ a: s.alpha, size: 4, mode: 'lerp' }]);
  note('skirt', s.index.length, d.index.length);
  return { position: d.position, alpha: d.attrs[0] as Uint8Array, index: d.index };
}

export function drapeMarks(L: Lift, m: MarkBuffers, name: string): MarkBuffers {
  if (!L.any) return m;
  const onDeck = (x: number, y: number, z: number) => L.at(x, y, z);
  const d = drape(L.ground, m.position, m.index, [{ a: m.uv, size: 4, mode: 'lerp' }, { a: m.a, size: 4, mode: 'lerp' }, { a: m.b, size: 4, mode: 'lerp' }, { a: m.c, size: 4, mode: 'lerp' }], onDeck);
  note(name, m.index.length, d.index.length);
  return { position: d.position, uv: d.attrs[0] as Float32Array, a: d.attrs[1] as Float32Array, b: d.attrs[2] as Float32Array, c: d.attrs[3] as Float32Array, index: d.index };
}

export function drapePave(L: Lift, p: PaveBuffers, name: string): PaveBuffers {
  if (!L.any) return p;
  const onDeck = (x: number, y: number, z: number) => L.at(x, y, z);
  const uvSize = p.position.length ? Math.round(p.uv.length / (p.position.length / 3)) : 2;
  const d = drape(L.ground, p.position, p.index, [{ a: p.normal, size: 3, mode: 'lerp' }, { a: p.uv, size: uvSize, mode: 'lerp' }, { a: p.kind, size: 1, mode: 'pick' }], onDeck);
  note(name, p.index.length, d.index.length);
  return { position: d.position, normal: d.attrs[0] as Float32Array, uv: d.attrs[1] as Float32Array, kind: d.attrs[2] as Uint8Array, index: d.index };
}

export function drapeGutter(L: Lift, g: GutterBuffers): GutterBuffers {
  if (!L.any) return g;
  const size = g.position.length ? Math.round(g.alpha.length / (g.position.length / 3)) : 4;
  const d = drape(L.ground, g.position, g.index, [{ a: g.alpha, size, mode: 'lerp' }], (x, y, z) => L.at(x, y, z));
  note('gutter', g.index.length, d.index.length);
  return { position: d.position, alpha: d.attrs[0] as Uint8Array, index: d.index };
}

/** a deck's top: on the deck's base (its foot where it meets the street, on the ground) */
export function drapeDeckTop(L: Lift, t: { position: Float32Array; index: Uint32Array; color: Uint8Array; surf: Uint8Array }) {
  if (!L.any) return t;
  const d = drape(L.ground, t.position, t.index, [{ a: t.color, size: 3, mode: 'lerp' }, { a: t.surf, size: 1, mode: 'pick' }], L.deckPart);
  note('deckTop', t.index.length, d.index.length);
  return { position: d.position, index: d.index, color: d.attrs[0] as Uint8Array, surf: d.attrs[1] as Uint8Array };
}

/** a deck's structure: its piers' and banks' feet on the ground, the rest on the deck's base */
export function drapeDeckStructure(L: Lift, s: DeckStructure): DeckStructure {
  if (!L.any) return s;
  const d = drape(L.ground, s.position, s.index, [{ a: s.normal, size: 3, mode: 'lerp' }, { a: s.color, size: 3, mode: 'lerp' }], L.deckPart);
  note('deckStructure', s.index.length, d.index.length);
  return { position: d.position, normal: d.attrs[0] as Float32Array, color: d.attrs[1] as Uint8Array, index: d.index };
}
