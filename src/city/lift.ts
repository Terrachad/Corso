// What lifts the city off level ground onto its real heights (src/sim/ground.ts). The city is laid out as before, on
// level ground, every height over the street at its place; this turns such a height into one over the map's datum:
// the ground's height there added, or, for what stands on a deck, the deck's base (src/city/decks.ts Decks.baseAt:
// the ground at the deck's feet, as its heights are over them), so a deck over a dip in the ground keeps its line and
// what is on it rides with it, while what is under it stands on the ground. The simulation keeps to level ground: its
// cars are lifted where they are drawn. No DOM; one per thread, set when the map is read (`setLift`).
import { Ground, MAX_ERROR, type GroundBlock } from '../sim/ground';
import type { DeckGround } from '../sim/driveGround';
import { Decks, deckGround, type DeckGraph, type PolySet } from './decks';

/** over this height (m) above the street, a thing over a deck's top and no lower than it (DECK_TOP_REACH under it) is on
 *  the deck: a lamp on its kerb, a car on its carriageway. A tram's wire under the deck, a pier's foot, are not. */
export const ON_DECK = 0.3, DECK_TOP_REACH = 0.25;

export class Lift {
  constructor(readonly ground: Ground, readonly decks: Decks | null, private top: DeckGround | null = null) {}
  /** `maxError`: the ground's mesh (src/sim/ground.ts MAX_ERROR, LITE_ERROR): the worker's and the page's must agree */
  static forMap(block: GroundBlock | null | undefined, graph: DeckGraph, asphalt?: { deck?: PolySet; deckSide?: PolySet }, maxError = MAX_ERROR) {
    const ground = new Ground(block, maxError);
    if (!ground.any) return new Lift(ground, null);
    const decks = new Decks(graph);
    if (!decks.any) return new Lift(ground, null);
    decks.setGround(ground, graph);
    return new Lift(ground, decks, deckGround(graph, asphalt?.deck, asphalt?.deckSide));
  }
  get any() { return this.ground.any; }
  /** whether a thing standing `y` m over the street at (x, z) stands on a deck's top */
  onDeck(x: number, y: number, z: number) {
    return !!this.decks && y > ON_DECK && this.decks.reaches(x, z) && (!this.top || (this.top.on(x, z) && y >= this.top.height(x, z) - DECK_TOP_REACH));
  }
  /** the height to add at (x, z) to a thing standing `y` m over the street there (a deck's base where it is on one) */
  at(x: number, y: number, z: number) {
    if (!this.ground.any) return 0;
    return this.onDeck(x, y, z) ? this.decks!.baseAt(x, z) : this.ground.at(x, z);
  }
  /** the ground's own height at (x, z) */
  under(x: number, z: number) { return this.ground.at(x, z); }
  /** what lifts a deck's own parts: those at the ground's height (a pier's foot, a bank's) on the ground, the rest on
   *  the deck's base */
  deckPart = (x: number, y: number, z: number) => (y < 0.05 ? this.ground.at(x, z) : this.decks ? this.decks.baseAt(x, z) : this.ground.at(x, z));
}

/** the lift of the map this thread reads (level ground until the map is read) */
export let lift = new Lift(new Ground(null), null);
export function setLift(l: Lift) { lift = l; }
