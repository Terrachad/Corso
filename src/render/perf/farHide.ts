import * as THREE from 'three';

// Small things left out from high up, where they are under a few pixels: the network's own car's small parts
// (its cables, chrome and wheel trims: about 35 of its 52 draws, again in the shadow pass) and the trams' interiors
// (seen only through their windows, and close). Each set is moved into a group of its own whose visibility the
// camera's distance switches, with a margin either way so it does not flicker at the threshold; what decides each
// part's own visibility (an empty instanced mesh is hidden by the stage) is left alone.

export class FarHide {
  private groups: THREE.Group[] = [];
  private shown = true;
  /** parts moved into the switched groups */
  parts = 0;

  /** hidden beyond `from` (m from the view's centre), shown again under `back` */
  constructor(private from: number, private back: number) {}

  /** moves the children of `root` that `pick` says into a switched group (now, and again for any loaded later) */
  take(root: THREE.Object3D, pick: (o: THREE.Mesh) => boolean) {
    const list: THREE.Object3D[] = [];
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh && pick(o as THREE.Mesh)) list.push(o); });
    if (!list.length) return 0;
    // (a group per parent, at the parent's own place, so each part keeps its world transform)
    const byParent = new Map<THREE.Object3D, THREE.Group>();
    for (const o of list) {
      const parent = o.parent!;
      let g = byParent.get(parent);
      if (!g) { g = new THREE.Group(); g.name = 'far-hidden'; parent.add(g); byParent.set(parent, g); this.groups.push(g); }
      g.add(o);
    }
    this.parts += list.length;
    for (const g of byParent.values()) g.visible = this.shown;
    return list.length;
  }

  /** (proofs, ?farhide=0) everything shown whatever the distance */
  off = false;

  update(distance: number) {
    const shown = this.off || (this.shown ? distance < this.from : distance < this.back);
    if (shown === this.shown) return;
    this.shown = shown;
    for (const g of this.groups) g.visible = shown;
  }
}
