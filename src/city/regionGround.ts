// What the ground looks like at a point, over a city that comes in tile by tile (src/city/mapTiles.ts): a ground
// map (./groundMap.ts) for each piece of the build, asked where the point's tile lies. A built tile's ground holds
// every triangle that touches the tile, in the whole map's painting order, so its answer is the whole map's.
// Without tiles, one ground map answers everywhere, as before.
import { GroundMap } from './groundMap';
import type { GroundBuffers } from './build.worker';
import type { Raster } from './streetRules';
import { TILE_M, clampTile, type Range } from './mapTiles';

export class RegionGround {
  private whole: GroundMap | null = null;
  private byTile = new Map<number, GroundMap>();
  private key(x: number, z: number) {
    const [i, j] = clampTile(Math.floor(x / TILE_M), Math.floor(z / TILE_M), this.range!);
    return (i + 512) * 1024 + j + 512;
  }

  /** `range`: the map's tiles (none: one ground for the whole map) */
  constructor(private range?: Range) {}

  /** a piece of the build's ground, and the tiles it answers for (none: everywhere) */
  add(ground: GroundBuffers, tiles?: readonly (readonly [number, number])[]) {
    const g = new GroundMap(ground);
    if (!tiles || !this.range) { this.whole = g; return; }
    for (const [i, j] of tiles) this.byTile.set((i + 512) * 1024 + j + 512, g);
  }

  private at(x: number, z: number) { return this.whole ?? (this.range ? this.byTile.get(this.key(x, z)) : undefined) ?? null; }

  /** is the ground at (x, z) built? */
  loaded(x: number, z: number) { return !!this.at(x, z); }
  surfAt(x: number, z: number) { return this.at(x, z)?.surfAt(x, z) ?? 0; }
  roadLike(x: number, z: number) { return this.at(x, z)?.roadLike(x, z) ?? false; }

  /** a raster for the placement rules: the drive mask, everything that looks like road, and every tile not built
   *  yet (nothing is placed where the houses and the ground are not known) */
  raster(drive: Raster): Raster {
    return { isRoad: (x, y) => drive.isRoad(x, y) || !this.loaded(x, y) || this.roadLike(x, y) };
  }
}
