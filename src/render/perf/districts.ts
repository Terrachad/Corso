import * as THREE from 'three';

// The house blocks from far above: a draw a district in place of one a cell.
//
// The city's house blocks are held in 400 m cells, a mesh each, so that from the street the stream holds only what is
// near and the view leaves out what is behind the fronts. From the city view the stream holds every cell and the view
// leaves nothing out: 118 cells, each a draw in the scene and another in the shadow map, as costly to send as any.
// Here the cells are joined into districts (a mesh of the same material over their buffers, one after another) and
// drawn in place of the cells while
// the stream holds every cell and the camera stands high. They are joined and sent behind the loader, while the
// programs build. The picture is the same: the same triangles, the same
// material, the same attributes (a cell without the second facade attribute reads it as WebGL's default, 0, 0, 0, 1,
// which is what the joined buffer is given there).

function release(this: THREE.BufferAttribute) { (this as unknown as { array: null }).array = null; }

const ATTRS: [string, number][] = [['position', 3], ['normal', 3], ['color', 3], ['facade', 4], ['fac2', 4]];

interface District { cells: THREE.Mesh[]; mesh: THREE.Mesh | null; sent: boolean }

export class HouseDistricts {
  private districts: District[] = [];
  private cellsGroup = new THREE.Group();
  private group = new THREE.Group();
  private built = 0;
  /** the districts are drawn in place of the cells */
  on = false;
  /** (proofs) true or false holds districts or cells; null: the camera decides */
  force: boolean | null = null;
  stats = { districts: 0, built: 0, sent: 0, MB: 0 };

  /** `cells`: the stream's meshes (children of `parent`); `side`: a district's side (m) */
  constructor(parent: THREE.Object3D, cells: THREE.Mesh[], private side = 1200) {
    this.cellsGroup.name = 'house cells'; this.group.name = 'house districts';
    this.cellsGroup.matrixAutoUpdate = false; this.group.matrixAutoUpdate = false;
    parent.add(this.cellsGroup, this.group);
    this.group.visible = false;
    this.addCells(cells);
  }

  private byKey = new Map<string, District>();
  /** more cells (the first ones, then a tile of the map built after the start, src/city/mapTiles.ts): a district
   *  they join is joined again */
  addCells(cells: THREE.Mesh[]) {
    const side = this.side;
    for (const m of cells) {
      const s = m.geometry.boundingSphere ?? (m.geometry.computeBoundingSphere(), m.geometry.boundingSphere!);
      const k = `${Math.floor(s.center.x / side)},${Math.floor(s.center.z / side)}`;
      let d = this.byKey.get(k);
      if (!d) { this.byKey.set(k, (d = { cells: [], mesh: null, sent: false })); this.districts.push(d); }
      if (d.mesh) {
        // (built already: taken apart, to be joined again with the new cell)
        this.group.remove(d.mesh); d.mesh.geometry.dispose(); d.mesh = null; if (d.sent) this.stats.sent--; d.sent = false; this.built--;
      }
      d.cells.push(m);
      // (the cells into a group of their own, so the switch hides them as one; the stream and the view go on deciding
      // cell by cell within it)
      this.cellsGroup.add(m);
    }
    this.stats.districts = this.districts.length;
    this.stats.built = this.built;
  }

  get ready() { return this.built === this.districts.length && this.districts.every((d) => d.sent); }

  /** joins one district's cells; returns false when all are built */
  buildOne(): boolean {
    const d = this.districts.find((x) => !x.mesh);
    if (!d) return false;
    const src = d.cells.map((m) => m.geometry);
    let verts = 0, idx = 0;
    for (const g of src) { verts += g.getAttribute('position').count; idx += g.index!.count; }
    const g = new THREE.BufferGeometry();
    for (const [name, size] of ATTRS) {
      const first = src.find((s) => s.getAttribute(name))?.getAttribute(name) as THREE.BufferAttribute | undefined;
      if (!first) continue;
      const A = first.array.constructor as new (n: number) => THREE.TypedArray;
      const out = new A(verts * size);
      let at = 0;
      for (const s of src) {
        const a = s.getAttribute(name) as THREE.BufferAttribute | undefined, n = s.getAttribute('position').count;
        if (a) out.set(a.array as ArrayLike<number>, at);
        else if (name === 'fac2') for (let i = 0; i < n; i++) out[at + i * 4 + 3] = 1;
        at += n * size;
      }
      g.setAttribute(name, new THREE.BufferAttribute(out, size, first.normalized));
    }
    const index = new Uint32Array(idx);
    // (cells drawn in parts, src/render/perf/facadeParts.ts: the district's runs part by part, each cell's in turn)
    const parts = Math.max(1, ...src.map((s) => s.groups.length ? Math.max(...s.groups.map((r) => r.materialIndex! + 1)) : 1));
    let at = 0;
    for (let p = 0; p < parts; p++) {
      const from = at;
      let base = 0;
      for (const s of src) {
        const I = s.index!.array as ArrayLike<number>;
        const runs = s.groups.length ? s.groups.filter((r) => r.materialIndex === p) : p === 0 ? [{ start: 0, count: I.length }] : [];
        for (const r of runs) { for (let i = r.start; i < r.start + r.count; i++) index[at++] = I[i] + base; }
        base += s.getAttribute('position').count;
      }
      if (src.some((s) => s.groups.length) && at > from) g.addGroup(from, at - from, p);
    }
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeBoundingSphere();
    // (once on the card the joined arrays are let go: the cells keep their own, and a lost context reloads the page)
    for (const a of [...Object.values(g.attributes), g.index!] as THREE.BufferAttribute[]) a.onUpload(release);
    const proto = d.cells[0];
    const mesh = new THREE.Mesh(g, proto.material);
    mesh.castShadow = proto.castShadow; mesh.receiveShadow = proto.receiveShadow;
    mesh.renderOrder = proto.renderOrder; mesh.matrixAutoUpdate = false;
    mesh.name = 'house district';
    d.mesh = mesh;
    this.group.add(mesh);
    this.built++;
    this.stats.built = this.built;
    let bytes = index.byteLength;
    for (const name in g.attributes) bytes += (g.attributes[name].array as THREE.TypedArray).byteLength;
    this.stats.MB = Math.round((this.stats.MB + bytes / 1048576) * 10) / 10;
    return true;
  }

  /** the built districts, for the load to send their buffers (`ProgramWarmer.buffers` on stand-ins) */
  get meshes() { return this.districts.filter((d) => d.mesh).map((d) => d.mesh!); }
  /** their buffers are on the card */
  sentAll() { for (const d of this.districts) if (d.mesh && !d.sent) { d.sent = true; this.stats.sent++; } }

  /**
   * (the map in tiles) The districts on demand: built and sent as the camera climbs, let go once it has stayed down
   * a while. From the street they are never drawn, and they are a whole copy of the house blocks (226 MB of the 481 on
   * the card with every tile in). Until they are all on the card the cells stand in, as they do while the load sends
   * them, so the picture is the same.
   */
  private inFlight = false;
  /** the next district built and handed to `send`, which resolves once its buffers are on the card */
  sendNext(send: (m: THREE.Mesh) => Promise<unknown>) {
    if (this.inFlight || this.ready) return;
    let d = this.districts.find((x) => x.mesh && !x.sent);
    if (!d) { if (!this.buildOne()) return; d = this.districts.find((x) => x.mesh && !x.sent); }
    if (!d) return;
    this.inFlight = true;
    const k = d;
    void send(k.mesh!).then(() => { if (k.mesh && !k.sent) { k.sent = true; this.stats.sent++; } this.inFlight = false; });
  }
  /** every district let go from the card and from memory: built again from the cells when next wanted */
  letGo() {
    if (this.on || this.inFlight) return false;
    let n = 0;
    for (const d of this.districts) if (d.mesh) { this.group.remove(d.mesh); d.mesh.geometry.dispose(); d.mesh = null; if (d.sent) this.stats.sent--; d.sent = false; this.built--; n++; }
    this.stats.built = this.built; this.stats.MB = 0;
    return n > 0;
  }

  /** `allHeld`: the stream holds every cell; `high`: the camera stands high enough for the city to be in view */
  update(allHeld: boolean, high: boolean) {
    const on = this.force ?? (this.ready && allHeld && high);
    if (on === this.on) return;
    this.on = on;
    this.group.visible = on;
    this.cellsGroup.visible = !on;
  }
}
