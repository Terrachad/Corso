import * as THREE from 'three';
import { uploadColours } from './instanceUpload';
import type { InstanceCuller } from './instanceCuller';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Streets } from '../sim/streets';
import { Light, type Signals } from '../sim/signals';
import { busShelter } from './props';
import { getModel } from './vehicles';
import { kerbDistance, settle, type Mouth, type Raster } from '../city/streetRules';
import { KIT_Y, kitMaterial, type StreetKitBatches } from './models/streetKit';
import { wallIndex } from './avenueTrees';

const UP = new THREE.Vector3(0, 1, 0);

/** Pavement spot for a pole serving a measured approach: right kerb + setback, never on asphalt. */
function poleSpot(r: Raster, mo: Mouth, behind = 0.8): [number, number] | null {
  const rx = -mo.dy, ry = mo.dx;
  const x = mo.x + rx * (mo.right + behind), y = mo.y + ry * (mo.right + behind);
  return settle(r, x, y, 0.3, 1.5);
}

export class StreetFurniture {
  readonly group = new THREE.Group();
  private lamps: THREE.InstancedMesh;
  /** every instanced mesh here, for distance culling (src/render/instanceCuller.ts) */
  readonly instanced: THREE.InstancedMesh[] = [];
  private culler: InstanceCuller | null = null;
  private lampMeta: { ctrl: number; group: number; slot: number }[] = [];
  /** pole positions, so lamp posts can keep their distance */
  readonly poles: [number, number][] = [];
  /** mapped stops whose pavement had no room for a shelter */
  shelterSkipped = 0;
  /** each shelter as built, 5 numbers: its middle (x, z), its way out from the road (a unit x, z; it reaches 0.85 m
   *  that way, 0.75 m toward the road, 1.9 m either way along it) and its roof's top (m) */
  readonly shelterBoxes: number[] = [];
  private lastPhase = -1;
  private colours = {
    on: [new THREE.Color(0x3cff7a), new THREE.Color(0xffb020), new THREE.Color(0xff3626)],
    off: [new THREE.Color(0x102016), new THREE.Color(0x221a0c), new THREE.Color(0x200c0a)],
  };

  /** `kit`: (?v=next) the street kit: signals, signs and shelters are drawn from it */
  /** `walls`: the house fronts (build.walls), so a shelter never stands in a house or against its front */
  constructor(st: Streets, private sig: Signals, raster: Raster, busStops: number[], kit?: StreetKitBatches, walls?: Float32Array) {
    const kitSignal = !!kit?.tall.has('signal'), lift = kitSignal ? KIT_Y : 0;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
    // local +x of the models points along the direction of travel; heads face back toward it
    const orient = (dx: number, dy: number) => q.setFromAxisAngle(UP, -Math.atan2(dy, dx));

    // ---- signals: one pole per measured approach (rule 3)
    const heads: { x: number; y: number; mo: Mouth; ctrl: number; group: number }[] = [];
    for (const a of sig.approaches) {
      // (an approach along a deck: its pole would stand on the ground under it)
      const ar = st.roadBetween(a.m, a.j);
      if (ar >= 0 && st.roadDeck?.[ar] && st.z[a.j] > 1) continue;
      const spot = poleSpot(raster, a);
      if (!spot) continue;
      heads.push({ x: spot[0], y: spot[1], mo: a, ctrl: a.ctrl, group: a.group });
      this.poles.push(spot);
    }
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2c302e, roughness: 0.55, metalness: 0.4 });
    const pole = new THREE.CylinderGeometry(0.07, 0.09, 3.9, 8).translate(0, 1.95, 0);
    const head = new THREE.BoxGeometry(0.26, 1.02, 0.34).translate(-0.05, 3.45, 0);
    const visor = new THREE.BoxGeometry(0.2, 0.04, 0.3);
    const visors = [3.78, 3.45, 3.12].map((y) => visor.clone().translate(-0.26, y + 0.13, 0));
    const signalGeo = mergeGeometries([pole, head, ...visors].map((g) => { g.deleteAttribute('uv'); return g; }))!;
    // the Blender signal (pole, hooded head, bordered backplate) when it loaded, the simple one otherwise
    const modelled = getModel('signal');
    const poles = new THREE.InstancedMesh(modelled ?? signalGeo, modelled ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 }) : darkMetal, Math.max(1, heads.length));
    this.lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 8, 5), new THREE.MeshBasicMaterial({ toneMapped: false }), Math.max(1, heads.length * 3));
    heads.forEach((h, i) => {
      orient(h.mo.dx, h.mo.dy);
      p.set(h.x, 0, h.y);
      poles.setMatrixAt(i, m4.compose(p, q, s));
      if (kitSignal) kit!.tall.add('signal', m4.compose(p.setY(KIT_Y), q, s));
      [3.78, 3.45, 3.12].forEach((yy, k) => {
        const local = new THREE.Vector3(-0.2, yy + lift, 0).applyQuaternion(q);
        p.set(h.x + local.x, local.y, h.y + local.z);
        this.lamps.setMatrixAt(i * 3 + k, m4.compose(p, q, s));
        this.lampMeta.push({ ctrl: h.ctrl, group: h.group, slot: 2 - k });
      });
    });
    poles.count = heads.length;
    this.lamps.count = heads.length * 3;
    poles.castShadow = true;
    this.lamps.setColorAt(0, this.colours.off[0]);
    if (kitSignal) { this.group.add(this.lamps); this.instanced.push(this.lamps); }
    else { this.group.add(poles, this.lamps); this.instanced.push(poles, this.lamps); }

    // ---- stop and give-way signs on the approach they govern
    const signs = (mouths: Mouth[], plate: THREE.BufferGeometry, color: number, part: string) => {
      const spots: [number, number, Mouth][] = [];
      for (const mo of mouths) { const sp = poleSpot(raster, mo, 0.6); if (sp) { spots.push([sp[0], sp[1], mo]); this.poles.push(sp); } }
      if (!spots.length) return;
      if (kit?.kerb.has(part)) { for (const [x, y, mo] of spots) { orient(mo.dx, mo.dy); kit.kerb.add(part, m4.compose(p.set(x, KIT_Y, y), q, s)); } return; }
      const g = mergeGeometries([
        new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6).translate(0, 1.3, 0).toNonIndexed(),
        plate.toNonIndexed(),
      ].map((x) => { x.deleteAttribute('uv'); return x; }), true)!;
      const mesh = new THREE.InstancedMesh(g, [darkMetal, new THREE.MeshStandardMaterial({ color, roughness: 0.5, emissive: color, emissiveIntensity: 0.15 })], spots.length);
      spots.forEach(([x, y, mo], i) => { orient(mo.dx, mo.dy); p.set(x, 0, y); mesh.setMatrixAt(i, m4.compose(p, q, s)); });
      mesh.castShadow = true;
      this.group.add(mesh);
      this.instanced.push(mesh);
    };
    const octagon = new THREE.CylinderGeometry(0.42, 0.42, 0.04, 8).rotateZ(Math.PI / 2).rotateX(Math.PI / 8).translate(-0.06, 2.45, 0);
    const triangle = new THREE.CylinderGeometry(0.5, 0.5, 0.04, 3).rotateZ(Math.PI / 2).rotateX(Math.PI / 2).translate(-0.06, 2.4, 0);
    signs([...sig.stopApproaches.values()], octagon, 0xc8231b, 'sign_stop');
    signs(sig.giveWayApproaches, triangle, 0xf2efe6, 'sign_precedenza');

    // ---- bus shelters: behind the measured kerb on the side the stop is mapped (rule 1)
    const shelters: THREE.Matrix4[] = [];
    const fronts = walls ? wallIndex(walls) : null;
    for (let i = 0; i < busStops.length; i += 2) {
      const sx = busStops[i] / 10, sz = busStops[i + 1] / 10;
      let best = -1, bd = 25 * 25, bt = 0;
      for (let k = 0; k < st.segA.length; k++) {
        if (st.roadTunnel[st.segRoad[k]] || st.roadDeck?.[st.segRoad[k]]) continue; // (a shelter stands by a street, not over a tunnel nor under a deck)
        const a = st.segA[k], b = st.segB[k];
        const ax = st.x[a], az = st.y[a], dx = st.x[b] - ax, dz = st.y[b] - az;
        const ll = dx * dx + dz * dz;
        if (!ll) continue;
        const t = Math.max(0, Math.min(1, ((sx - ax) * dx + (sz - az) * dz) / ll));
        const qx = ax + dx * t - sx, qz = az + dz * t - sz;
        const d = qx * qx + qz * qz;
        if (d < bd) { bd = d; best = k; bt = t; }
      }
      if (best < 0) continue;
      const a = st.segA[best], b = st.segB[best];
      let dx = st.x[b] - st.x[a], dz = st.y[b] - st.y[a];
      const l = Math.hypot(dx, dz); dx /= l; dz /= l;
      const px = st.x[a] + dx * l * bt, pz = st.y[a] + dz * l * bt;
      const side = Math.sign((sx - px) * -dz + (sz - pz) * dx) || 1;
      const ox = -dz * side, oz = dx * side;
      const kerb = kerbDistance(raster, px, pz, ox, oz, 20);
      const spot = settle(raster, px + ox * (kerb + 1.4), pz + oz * (kerb + 1.4), 1.0, 1.5);
      if (!spot) continue;
      // (the shelter is 3.7 m along the kerb and 1.6 m deep: where the pavement is too narrow for it, the stop goes
      // without. 43 of 323 stood inside a house and 51 more had their back within a metre of a front)
      // (and none of its corners over the kerb or in a house: its disc fitted, its corners stood on the roadway at
      // three stops, and in a house at three on the lighter tier, which has no wall list)
      {
        let fits = true;
        for (const [b, a] of [[0, 0], [-1.9, 0.85], [1.9, 0.85], [0, 0.85], [-1.9, -0.75], [1.9, -0.75]]) {
          const x = spot[0] + ox * a + oz * b, z = spot[1] + oz * a - ox * b;
          // (the houses through the placement raster on every tier; the fronts' distance where the walls came too)
          if (raster.isRoad(x, z) || raster.occupied?.(x, z) || (fronts && (fronts.inside(x, z) || (a > 0 && fronts.dist(x, z, 1) < 0.3)))) { fits = false; break; }
        }
        if (!fits) { this.shelterSkipped++; continue; }
      }
      q.setFromAxisAngle(UP, Math.atan2(ox, oz));
      p.set(spot[0], kit?.kit.parts.has('shelter') ? KIT_Y : 0, spot[1]);
      // (the finer kit's shelter where it loaded: open steel, a bench, the route board)
      if (kit?.fine?.has('shelter')) { kit.fine.add('shelter', new THREE.Matrix4().compose(p, q, s)); continue; }
      shelters.push(new THREE.Matrix4().compose(p, q, s));
      this.shelterBoxes.push(spot[0], spot[1], ox, oz, p.y);
    }
    if (shelters.length) {
      const kitShelter = kit?.kit.parts.get('shelter');
      const mesh = kitShelter
        ? new THREE.InstancedMesh(kitShelter, kitMaterial(kit!.kit, kit!.uNight, { glass: true }), shelters.length)
        : new THREE.InstancedMesh(getModel('shelter') ?? busShelter(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.2, transparent: true, opacity: 0.92 }), shelters.length);
      shelters.forEach((mm, i) => mesh.setMatrixAt(i, mm));
      // (their roofs' height, as drawn, for the camera: src/render/cameraRig.ts propTop)
      const g = mesh.geometry; if (!g.boundingBox) g.computeBoundingBox();
      for (let i = 4; i < this.shelterBoxes.length; i += 5) this.shelterBoxes[i] += g.boundingBox!.max.y;
      mesh.castShadow = true;
      this.group.add(mesh);
      this.instanced.push(mesh);
    }
    this.update();
  }

  /** Hands the instanced meshes to a distance culler; signal colours then go through it. */
  cullWith(culler: InstanceCuller) {
    for (const m of this.instanced) culler.add(m);
    this.culler = culler;
    this.lastPhase = -1;
  }

  /** Refresh lamp colours when any controller changes phase. */
  update() {
    const phase = Math.floor(this.sig.time * 2);
    if (phase === this.lastPhase) return;
    this.lastPhase = phase;
    for (let i = 0; i < this.lampMeta.length; i++) {
      const m = this.lampMeta[i];
      const l = this.sig.light(m.ctrl, m.group);
      const lit = (l === Light.Green && m.slot === 0) || (l === Light.Amber && m.slot === 1) || (l === Light.Red && m.slot === 2);
      const c = lit ? this.colours.on[m.slot] : this.colours.off[m.slot];
      if (this.culler) this.culler.setColor(this.lamps, i, c); else this.lamps.setColorAt(i, c);
    }
    uploadColours(this.lamps);
  }
}
