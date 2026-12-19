import * as THREE from 'three';
import type { Route } from '../sim/route';
import { lift } from '../city/lift';

/** Route as a flat ribbon with chevrons flowing toward the destination; the driven part fades out. */
export class RouteLine {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor(color: number, time: { value: number }) {
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color(color) }, uProgress: { value: 0 }, uLength: { value: 1 }, uTime: time, uOpacity: { value: 1 }, uWidth: { value: 1.5 }, uFine: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec2 rib;    // x: arc length, y: -1..1 across
        attribute vec2 across; // unit vector toward the rib.y = +1 edge
        uniform float uWidth;
        varying vec2 vRib;
        void main() {
          vRib = rib;
          vec3 p = position + vec3(across.x, 0.0, across.y) * rib.y * uWidth * 0.5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uProgress; uniform float uLength; uniform float uTime; uniform float uOpacity; uniform float uWidth;
        uniform float uFine;
        varying vec2 vRib;
        void main() {
          float s = vRib.x;
          if (s < uProgress - 2.0) discard;
          float across = abs(vRib.y);
          if (uFine > 0.5) {
            // the planned line as a surveyor would draw it: one thin stroke, a tick every 10 m, a slow pulse
            // travelling toward the destination
            float core = 1.0 - smoothstep(0.55, 1.0, across);
            float lead = smoothstep(uProgress + 1.0, uProgress + 7.0, s);
            float pulse = exp(-pow((fract(s / 60.0 - uTime * 0.25) - 0.5) * 9.0, 2.0));
            float a = core * lead * (0.62 + 0.38 * pulse) * uOpacity;
            gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.12 + 0.5 * pulse), a);
            #include <colorspace_fragment>
            return;
          }
          float edge = 1.0 - smoothstep(0.75, 1.0, across);
          // chevrons: a V shape that slides forward over time
          float c = fract((s - abs(vRib.y) * uWidth) / (uWidth * 4.6) - uTime * 0.9);
          float chev = smoothstep(0.0, 0.08, c) * (1.0 - smoothstep(0.32, 0.4, c));
          float lead = smoothstep(uProgress - 2.0, uProgress + 12.0, s);
          float tail = 1.0 - smoothstep(uLength - 4.0, uLength, s) * 0.4;
          float a = (0.55 + 0.45 * chev) * edge * lead * tail * uOpacity;
          vec3 col = mix(uColor, vec3(1.0), chev * 0.55);
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.mesh.renderOrder = -4;
    this.mesh.frustumCulled = false;
  }

  set(route: Route | null) {
    this.mesh.geometry.dispose();
    const g = new THREE.BufferGeometry();
    this.mesh.geometry = g;
    if (!route) return;
    const n = route.size;
    const pos = new Float32Array(n * 2 * 3);
    const rib = new Float32Array(n * 2 * 2);
    const across = new Float32Array(n * 2 * 2);
    const idx = new Uint32Array((n - 1) * 6);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let tx = route.x[b] - route.x[a], ty = route.y[b] - route.y[a];
      const l = Math.hypot(tx, ty) || 1;
      tx /= l; ty /= l;
      // (over the road the route is on: a deck's height on a bridge, on the ground's own height, src/city/lift.ts)
      const rel = route.z?.[i] ?? 0, y = rel + lift.at(route.x[i], rel, route.y[i]) + 0.06;
      pos.set([route.x[i], y, route.y[i], route.x[i], y, route.y[i]], i * 6);
      rib.set([route.s[i], 1, route.s[i], -1], i * 4);
      across.set([-ty, tx, -ty, tx], i * 4);
      if (i < n - 1) idx.set([i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3], i * 6);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('rib', new THREE.BufferAttribute(rib, 2));
    g.setAttribute('across', new THREE.BufferAttribute(across, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mat.uniforms.uLength.value = route.length;
  }

  progress(s: number) { this.mat.uniforms.uProgress.value = s; }
  set opacity(v: number) { this.mat.uniforms.uOpacity.value = v; }
  set width(v: number) { this.mat.uniforms.uWidth.value = v; }
  /** a thin drawn line instead of the chevron ribbon */
  set fine(v: boolean) { this.mat.uniforms.uFine.value = v ? 1 : 0; }
}

/** Sensor rays of the focused car: short bright lines that warm up as they get close to something. */
/**
 * The network's eyes: a translucent fan on the road with a scan pulse running out through it, each ray
 * a soft ribbon that brightens toward what it hit (cream when far, hot orange when close), and a glowing
 * ring at every hit point that pulses when something is near. One mesh, rewritten every frame.
 */
export class Rays {
  readonly lines: THREE.Mesh;
  private pos: Float32Array;
  private aux: Float32Array; // kind (0 fan, 1 beam, 2 marker), along (m or 0..1), heat 0..1, u, v
  private n: number;

  constructor(count: number, uTime: { value: number }, accent: number) {
    this.n = count;
    const verts = (count - 1) * 3 + count * 6 + count * 6;
    this.pos = new Float32Array(verts * 3);
    this.aux = new Float32Array(verts * 5);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aux', new THREE.BufferAttribute(this.aux, 1).setUsage(THREE.DynamicDrawUsage));
    // aux packed as 5 floats per vertex: read as two attributes over the same buffer
    const inter = new THREE.InterleavedBuffer(this.aux, 5).setUsage(THREE.DynamicDrawUsage);
    g.deleteAttribute('aux');
    g.setAttribute('aKind', new THREE.InterleavedBufferAttribute(inter, 3, 0));
    g.setAttribute('aUv', new THREE.InterleavedBufferAttribute(inter, 2, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false,
      uniforms: { uTime, uAccent: { value: new THREE.Color(accent) }, uCream: { value: new THREE.Color(0xfff4e2) } },
      vertexShader: /* glsl */ `
        attribute vec3 aKind; attribute vec2 aUv;
        varying vec3 vKind; varying vec2 vUv;
        void main() { vKind = aKind; vUv = aUv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uAccent, uCream;
        varying vec3 vKind; varying vec2 vUv;
        void main() {
          float kind = vKind.x, along = vKind.y, heat = vKind.z;
          vec3 hot = mix(uCream, uAccent, smoothstep(0.15, 0.75, heat));
          if (kind < 0.5) {
            // fan: radial falloff plus a pulse running outwards every 1.6 s
            float r = along / 28.0;
            float pulse = exp(-pow((fract(uTime * 0.62) - r) * 9.0, 2.0));
            float a = 0.13 * pow(1.0 - r, 1.4) + 0.16 * pulse * (1.0 - r);
            gl_FragColor = vec4(uAccent, a);
          } else if (kind < 1.5) {
            // ribbon: soft edges across, brighter toward the hit
            float edge = 1.0 - abs(vUv.x * 2.0 - 1.0);
            float a = smoothstep(0.0, 0.6, edge) * mix(0.18, 0.95, pow(along, 1.6));
            gl_FragColor = vec4(hot, a);
          } else {
            // hit marker: thin ring + bright core, pulsing when close
            float d = length(vUv * 2.0 - 1.0);
            float ring = smoothstep(0.62, 0.72, d) * smoothstep(1.0, 0.86, d);
            float core = smoothstep(0.38, 0.0, d);
            float beat = 0.75 + 0.25 * sin(uTime * (4.0 + heat * 8.0)) * heat;
            gl_FragColor = vec4(hot, (ring * 0.85 + core * 0.9) * beat);
          }
        }`,
    });
    this.lines = new THREE.Mesh(g, mat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 2;
  }

  /** `y`: the road's height under the car (a deck's) */
  update(x: number, z: number, h: number, angles: number[], lengths: Float32Array, maxLen: number, y = 0) {
    this.lines.position.y = y;
    const fx = x + Math.cos(h) * 1.9, fz = z + Math.sin(h) * 1.9;
    const P = this.pos, A = this.aux;
    let v = 0;
    const put = (px: number, py: number, pz: number, kind: number, along: number, heat: number, u: number, w: number) => {
      P[v * 3] = px; P[v * 3 + 1] = py; P[v * 3 + 2] = pz;
      A[v * 5] = kind; A[v * 5 + 1] = along; A[v * 5 + 2] = heat; A[v * 5 + 3] = u; A[v * 5 + 4] = w;
      v++;
    };
    const ex: number[] = [], ez: number[] = [], heat: number[] = [];
    for (let k = 0; k < this.n; k++) {
      const a = h + angles[k], d = lengths[k];
      ex.push(fx + Math.cos(a) * d); ez.push(fz + Math.sin(a) * d);
      heat.push(1 - d / maxLen);
    }
    // fan on the road
    for (let k = 0; k + 1 < this.n; k++) {
      put(fx, 0.16, fz, 0, 0, 0, 0, 0);
      put(ex[k], 0.16, ez[k], 0, lengths[k], 0, 0, 0);
      put(ex[k + 1], 0.16, ez[k + 1], 0, lengths[k + 1], 0, 0, 0);
    }
    // ribbons
    for (let k = 0; k < this.n; k++) {
      const a = h + angles[k], nx = -Math.sin(a) * 0.07, nz = Math.cos(a) * 0.07;
      const y0 = 0.55, y1 = 0.2;
      put(fx - nx, y0, fz - nz, 1, 0, heat[k], 0, 0); put(fx + nx, y0, fz + nz, 1, 0, heat[k], 1, 0); put(ex[k] + nx, y1, ez[k] + nz, 1, 1, heat[k], 1, 1);
      put(fx - nx, y0, fz - nz, 1, 0, heat[k], 0, 0); put(ex[k] + nx, y1, ez[k] + nz, 1, 1, heat[k], 1, 1); put(ex[k] - nx, y1, ez[k] - nz, 1, 1, heat[k], 0, 1);
    }
    // hit markers
    for (let k = 0; k < this.n; k++) {
      const s = 0.35 + heat[k] * 0.35;
      const x0 = ex[k] - s, x1 = ex[k] + s, z0 = ez[k] - s, z1 = ez[k] + s;
      put(x0, 0.22, z0, 2, 0, heat[k], 0, 0); put(x1, 0.22, z0, 2, 0, heat[k], 1, 0); put(x1, 0.22, z1, 2, 0, heat[k], 1, 1);
      put(x0, 0.22, z0, 2, 0, heat[k], 0, 0); put(x1, 0.22, z1, 2, 0, heat[k], 1, 1); put(x0, 0.22, z1, 2, 0, heat[k], 0, 1);
    }
    const g = this.lines.geometry;
    g.attributes.position.needsUpdate = true;
    ((g.attributes.aKind as THREE.InterleavedBufferAttribute).data).needsUpdate = true;
  }
}

/** Ring that marks the followed car when the camera is far away. */
export class Halo {
  readonly mesh: THREE.Mesh;
  constructor(color: number) {
    this.mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.72, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, depthTest: false }),
    );
    this.mesh.renderOrder = 5;
    this.mesh.frustumCulled = false;
  }
  update(x: number, z: number, cameraDistance: number) {
    const s = cameraDistance * 0.022;
    this.mesh.visible = cameraDistance > 360;
    this.mesh.position.set(x, 0.3 + lift.under(x, z), z);
    this.mesh.scale.set(s, 1, s);
    (this.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, (cameraDistance - 360) / 300);
  }
}

/** Destination: a soft light column with a pulsing ring at its foot. */
export class Beacon {
  readonly group = new THREE.Group();
  private ring: THREE.Mesh;
  private time: { value: number };

  constructor(color: number, time: { value: number }) {
    this.time = time;
    const beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color(color) } },
      vertexShader: 'varying float vY; varying vec3 vW; void main(){ vY = position.y; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      // (seen from above, the column lay along the roofs as an orange slab: it gives way as the view steepens, to the
      // ring and the dot at its foot; along the street it stands as it did)
      fragmentShader: `uniform vec3 uColor; varying float vY; varying vec3 vW;
        void main(){
          float down = -normalize(vW - cameraPosition).y;
          float a = (1.0 - smoothstep(0.0, 140.0, vY)) * 0.55 * (1.0 - 0.85 * smoothstep(0.3, 0.7, down));
          gl_FragColor = vec4(uColor * a, a);
        #include <colorspace_fragment>
        }`,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 140, 20, 1, true).translate(0, 70, 0), beamMat);
    const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(3.2, 4.0, 40).rotateX(-Math.PI / 2).translate(0, 0.08, 0), ringMat);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(1.7, 32).rotateX(-Math.PI / 2).translate(0, 0.07, 0), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));
    this.group.add(beam, this.ring, dot);
    this.group.visible = false;
    this.group.renderOrder = 1;
  }

  place(x: number, z: number) { this.group.position.set(x, lift.under(x, z), z); this.group.visible = true; }
  hide() { this.group.visible = false; }

  tick() {
    const t = (this.time.value * 0.6) % 1;
    const s = 1 + t * 2.2;
    this.ring.scale.set(s, 1, s);
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - t);
  }
}
