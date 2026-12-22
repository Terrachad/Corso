import * as THREE from 'three';

// The map in tiles (src/city/mapTiles.ts) brings each flat layer (pavements, kerbs, the tram bed, gutters, contact
// shadows, road paint) in pieces, each piece with buffers of its own. From above, the batches (./flatBatches.ts) draw a
// layer in one call only where its tiles share one set of buffers, so a city come in by tiles drew each piece's tiles
// one by one: 934 calls in the city view against 168. Once every tile is in, each such layer's buffers are joined into
// one set and its tiles draw runs of it, as a whole build's do; the arrays are the same size as before, laid end to end.
// The ground is joined where its tiles clip by each vertex's tile (src/render/city.ts clipByTile): a triangle across a
// tile's edge is in the buffer once for each tile, and drawn in each only on its own side.

/** the layers of these groups that came in pieces, joined; how many tiles now draw from joined buffers */
export function joinTiles(roots: (THREE.Object3D | null | undefined)[]): number {
  // (a layer: one material, at one place in the drawing order, with the same attributes)
  const layers = new Map<string, THREE.Mesh[]>();
  for (const root of roots) root?.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || !m.geometry.index || Array.isArray(m.material)) return;
    // (the ground's tiles only where each vertex carries its tile, src/render/city.ts clipByTile)
    if ((m.userData.groundTile && !m.geometry.getAttribute('tile')) || m.userData.groundSlab || !m.frustumCulled) return;
    const names = Object.keys(m.geometry.attributes).sort().join(',');
    const key = `${(m.material as THREE.Material).uuid}|${m.renderOrder}|${names}`;
    let l = layers.get(key);
    if (!l) layers.set(key, (l = []));
    l.push(m);
  });
  let joined = 0;
  /** the groups tiles were taken out of (a piece's pavements): let go where nothing is left in them */
  const left = new Set<THREE.Object3D>();
  for (const tiles of layers.values()) {
    const sources = [...new Set(tiles.map((m) => m.geometry.getAttribute('position')))];
    if (sources.length < 2) continue;
    const first = tiles[0].geometry, names = Object.keys(first.attributes);
    // (each piece's buffers, by its position buffer, and where its vertices begin in the joined ones)
    const piece = new Map<THREE.BufferAttribute | THREE.InterleavedBufferAttribute, THREE.BufferGeometry>();
    for (const m of tiles) { const p = m.geometry.getAttribute('position'); if (!piece.has(p)) piece.set(p, m.geometry); }
    const base = new Map<THREE.BufferAttribute | THREE.InterleavedBufferAttribute, number>();
    let verts = 0;
    for (const [p] of piece) { base.set(p, verts); verts += p.count; }
    const merged: Record<string, THREE.BufferAttribute> = {};
    for (const name of names) {
      const a0 = first.getAttribute(name) as THREE.BufferAttribute;
      const out = new (a0.array.constructor as new (n: number) => THREE.TypedArray)(verts * a0.itemSize);
      for (const [p, g] of piece) out.set((g.getAttribute(name) as THREE.BufferAttribute).array as ArrayLike<number>, base.get(p)! * a0.itemSize);
      merged[name] = new THREE.BufferAttribute(out, a0.itemSize, a0.normalized);
    }
    const parent = tiles[0].parent!;
    for (const m of tiles) {
      const old = m.geometry, at = base.get(old.getAttribute('position'))!, I = old.index!.array as ArrayLike<number>;
      const index = new Uint32Array(I.length);
      for (let q = 0; q < I.length; q++) index[q] = I[q] + at;
      const g = new THREE.BufferGeometry();
      for (const name of names) g.setAttribute(name, merged[name]);
      g.setIndex(new THREE.BufferAttribute(index, 1));
      g.boundingSphere = old.boundingSphere?.clone() ?? null;
      if (old.boundingBox) g.boundingBox = old.boundingBox.clone();
      m.geometry = g;
      old.dispose();
      // (the layer's tiles under one parent: the batches join a layer's tiles under one parent)
      if (m.parent !== parent) { if (m.parent) left.add(m.parent); parent.add(m); }
      joined++;
    }
  }
  // (the pieces' own groups, emptied)
  for (const o of left) if (!o.children.length && o.parent && !roots.includes(o)) o.parent.remove(o);
  return joined;
}
