import * as THREE from 'three';

// The flat layers from above: one draw a layer in place of one a tile.
//
// The ground, its skirts, the pavements, kerbs, tram beds and gutters, and the road layer's strips, paint and bays are
// each one buffer cut into 400 m tiles, a mesh a tile, so that from the street the view leaves out what is behind
// the houses or past the rig's far plane. From above none of that is left out: at 2,500 m the city's flat layers
// were about 1,100 of the frame's 1,225 scene calls, the blended ones drawn twice (both faces), each call costing
// the main thread as much as a house block's. Here every such layer also gets one mesh over the same buffers with
// the layer's whole index, and the camera's height picks which of the two is drawn.
//
// The whole mesh is the same picture: the same material (the ground's: the base slab's, whose clip rectangle is the
// whole plane), the same triangles in the layer's own order. The ground's tiles carry every triangle that touches
// them and clip it to their square; the whole mesh draws each once, unclipped, which is what the tiles add up to.
// The blended layers' tiles were sorted back to front among themselves; in one mesh they keep the layer's order,
// which can differ only where two marks of neighbouring tiles overlap.

/** the camera height above which the whole layers are drawn, and the height under which the tiles come back (m) */
const UP = 70, DOWN = 50;

interface Layer { tiles: THREE.Group; whole: THREE.Mesh }

export class FlatBatches {
  readonly layers: Layer[] = [];
  /** the whole layers are drawn (the camera is high) */
  high = false;
  stats = { layers: 0, tiles: 0 };

  /**
   * `roots`: the groups that hold the tiles as children (the city's, the pavements', the road layer's).
   * `groundIndex`: the ground's whole index (the tiles' split carries triangles more than once).
   */
  constructor(roots: (THREE.Object3D | null | undefined)[], groundIndex?: Uint32Array) {
    for (const root of roots) {
      if (!root) continue;
      // (the tiles of a layer: meshes under one parent over one position buffer, at one place in the drawing order)
      const by = new Map<THREE.BufferAttribute, THREE.Mesh[]>();
      const parents: THREE.Object3D[] = [root];
      root.traverse((o) => { if (o !== root && !(o as THREE.Mesh).isMesh && o.children.length) parents.push(o); });
      for (const parent of parents) {
        by.clear();
        for (const o of parent.children) {
          const m = o as THREE.Mesh;
          if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || !m.geometry.index || Array.isArray(m.material)) continue;
          const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
          let l = by.get(pos);
          if (!l) by.set(pos, (l = []));
          l.push(m);
        }
        for (const [, list] of by) {
          // (the base slab under the ground shares its buffer: not drawn culled, kept apart)
          const slab = list.find((m) => !m.frustumCulled) ?? null;
          const tiles = list.filter((m) => m.frustumCulled);
          if (tiles.length < 3 || tiles.some((m) => m.renderOrder !== tiles[0].renderOrder)) continue;
          const one = tiles.every((m) => m.material === tiles[0].material);
          let index: Uint32Array, material: THREE.Material;
          if (one) {
            let n = 0;
            for (const m of tiles) n += m.geometry.index!.count;
            index = new Uint32Array(n);
            let at = 0;
            for (const m of tiles) { index.set(m.geometry.index!.array as ArrayLike<number>, at); at += m.geometry.index!.count; }
            material = tiles[0].material as THREE.Material;
          } else {
            // (the ground: a material a tile, each clipping to its square; the slab's clips to the whole plane)
            if (!slab || !groundIndex) continue;
            index = groundIndex.subarray(slab.geometry.index!.count);
            material = slab.material as THREE.Material;
          }
          const src = tiles[0].geometry, g = new THREE.BufferGeometry();
          for (const name in src.attributes) g.setAttribute(name, src.attributes[name]);
          g.setIndex(new THREE.BufferAttribute(index, 1));
          g.computeBoundingSphere();
          const whole = new THREE.Mesh(g, material);
          whole.name = `${tiles[0].name || 'flat layer'} (whole)`;
          whole.renderOrder = tiles[0].renderOrder;
          whole.receiveShadow = tiles[0].receiveShadow;
          whole.castShadow = false;
          whole.matrixAutoUpdate = false;
          whole.userData.kind = tiles[0].userData.kind;
          if (tiles[0].userData.groundTile) whole.userData.groundTile = true;
          // (the tiles go into a group of their own, so the height switches them as one; the view goes on deciding
          // tile by tile within it)
          const group = new THREE.Group();
          group.name = 'flat tiles';
          group.matrixAutoUpdate = false;
          parent.add(group);
          for (const m of tiles) group.add(m);
          parent.add(whole);
          this.layers.push({ tiles: group, whole });
          this.stats.tiles += tiles.length;
        }
      }
    }
    this.stats.layers = this.layers.length;
    // (both drawn until the first frame decides: the load's upload pass sends both sets of buffers)
  }

  /** puts every tile back where it was and lets the whole layers go (to join them again once more tiles are in:
   *  src/render/perf/joinTiles.ts) */
  undo() {
    for (const l of this.layers) {
      const parent = l.tiles.parent;
      if (parent) { for (const m of [...l.tiles.children]) parent.add(m); parent.remove(l.tiles, l.whole); }
      // (its own index alone goes from the card: the buffers it shares with the tiles stay)
      const g = l.whole.geometry;
      for (const name of Object.keys(g.attributes)) g.deleteAttribute(name);
      g.dispose();
    }
    this.layers.length = 0;
  }

  /** (proofs) true or false holds the whole layers or the tiles whatever the height; null hands back to it */
  force: boolean | null = null;

  /** (?batches=all) the whole layers at every height, the street's included */
  always = false;

  /** the camera's height (m): above UP the whole layers, under DOWN the tiles, between them as it was */
  update(height: number) {
    const high = this.force ?? (this.always || (this.high ? height > DOWN : height > UP));
    if (high === this.high && this.ready) return;
    this.high = high; this.ready = true;
    for (const l of this.layers) { l.tiles.visible = !high; l.whole.visible = high; }
  }
  private ready = false;
}
