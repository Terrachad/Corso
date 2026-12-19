// (the switches alone, without three.js: the early start reads them too, src/loadEarly.ts)
import { NEXT, TILED } from '../flags';
import { TILE_M } from '../city/mapTiles';

// What the redesign (?v=next, desktop tier) leaves undrawn: everything outside the view, everything behind the
// house fronts, and every shadow caster whose shadow cannot reach the view.
//
// Switches, for measuring one against the other: ?cull=0 turns all of it off (the city as it was drawn before),
// ?cull=-occlusion,-casters turns the named ones off. `occlusion`, `casters` and `frustum` can also be flipped
// while the app runs (window.__milano.cull): the picture must not change when they are.
const param = new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('cull');
const off = new Set(param === '0' ? ['*'] : (param ?? '').split(',').filter((s) => s.startsWith('-')).map((s) => s.slice(1)));
// (none of it without the redesign's flag)
const flag = (name: string) => NEXT && !off.has('*') && !off.has(name);
/** ?cells=400: the side of a cell, to measure one size against another */
const cellParam = Number(new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('cells'));
export const CULL = {
  /** ground, pavements and road layer cut into 400 m cells in place of 800 m ones, each entered in the view; at load.
   *  (200 m cells drew fewer triangles and cost more: a frame here is bound by its draw calls, not its triangles) */
  cells: flag('cells'),
  /** the side of a cell of ground, pavement and road layer, and of house blocks (m) */
  // (with the map in tiles, the map's own tiles: a tile of ground is then the tile's alone, clipped to it, src/city/mapTiles.ts)
  cellSize: TILED ? TILE_M : flag('cells') ? (cellParam >= 100 ? cellParam : 400) : 800,
  /** nothing behind the house fronts is drawn (the horizon below) */
  occlusion: flag('occlusion'),
  /** instanced things (trees, props, cars) outside the view are not sent to the graphics card */
  frustum: flag('frustum'),
  /** the shadow pass draws only what can throw a shadow into the view */
  casters: flag('casters'),
  /** lighter copies sooner: trees, cars, shadow stand-ins, relief; at load */
  lod: flag('lod'),
  /** the reflection probe sees the street, not its furniture */
  probe: flag('probe'),
  /** the city's entries (ground, pavements, road layer, house blocks) are also tested against the view's own frustum,
   *  whose far plane is the rig's: the stage pushes the camera's far plane to 40 km for the far city alone, and three
   *  then drew every ground tile in the wedge to the map's edge. Only while the camera is under the roofs (cull.ts,
   *  REACH_BELOW): from above, the far horizon's lit windows are in sight. Proven on pictures, design/PERF-LOG.md */
  reach: flag('reach'),
  /** cheaper full-screen passes */
  post: flag('post'),
  /** house blocks drawn before the ground and the sky after everything solid, so neither is shaded where a house stands */
  // (off unless asked for with ?cull=+order: timed against the old order it gained nothing, 12.0 against 12.7 ms
  // in a reading that drifts by more, and it moves one-pixel lines where a wall's foot meets the pavement)
  order: flag('order') && (param ?? '').includes('+order'),
  /** (proofs only, set while the app runs) every tree and car at its full detail whatever its distance, so that a
   *  picture drawn from an old sort and one from a new sort can differ only by what was culled */
  proof: false,
};
