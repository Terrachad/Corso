import * as THREE from 'three';

// Trees of the redesign (?v=next): a trunk with a few limbs, and a crown made of leaf cards. Every card is a
// small square of painted leaves, cut out by alpha; the cards sit on and inside the crown's volume and are lit
// with the crown's own rounded normal, so a tree shades as one soft mass while its edge stays ragged and lets
// the sky through. Three levels of detail differ only in how many cards they carry.

function rnd(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

type Shape = { trunkH: number; trunkR: number; rx: number; ry: number; cy: number; card: number; leaf: [number, number, number]; turn: [number, number, number]; bark: number };
const SHAPES: Record<string, Shape> = {
  // plane trees: tall, broad, the leaves turning yellow at the edges of the crown
  plane: { trunkH: 4.6, trunkR: 0.32, rx: 4.3, ry: 3.6, cy: 7.6, card: 2.5, leaf: [0.2, 0.26, 0.09], turn: [0.42, 0.36, 0.1], bark: 0x8f8a74 },
  lime: { trunkH: 3.6, trunkR: 0.25, rx: 3.2, ry: 3.6, cy: 6.6, card: 2.1, leaf: [0.16, 0.24, 0.08], turn: [0.36, 0.34, 0.1], bark: 0x5b4a3a },
  poplar: { trunkH: 2.6, trunkR: 0.24, rx: 1.5, ry: 6.2, cy: 8.4, card: 1.7, leaf: [0.15, 0.23, 0.08], turn: [0.3, 0.32, 0.1], bark: 0x6b6252 },
  ornamental: { trunkH: 2.2, trunkR: 0.16, rx: 2.1, ry: 1.8, cy: 3.8, card: 1.5, leaf: [0.22, 0.25, 0.1], turn: [0.4, 0.2, 0.12], bark: 0x4f4038 },
  // stone pine: a bare stem and a flat umbrella
  pine: { trunkH: 7.0, trunkR: 0.3, rx: 4.0, ry: 1.5, cy: 8.6, card: 2.2, leaf: [0.1, 0.17, 0.08], turn: [0.14, 0.2, 0.09], bark: 0x7a5a48 },
};

/** lod 0 near, 1 mid, 2 far */
export function cardTree(species: string, variant: number, lod: number): THREE.BufferGeometry {
  const S = SHAPES[species] ?? SHAPES.plane;
  const r = rnd(101 + variant * 977 + species.length * 131);
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const bark = new THREE.Color(S.bark);
  // ---- trunk and limbs: plain tubes; their uv is negative, which the material reads as "not a leaf card"
  const tube = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r0: number, r1: number, sides: number) => {
    const g = new THREE.CylinderGeometry(r1, r0, 1, sides, 1, true).translate(0, 0.5, 0);
    const d = new THREE.Vector3(bx - ax, by - ay, bz - az), len = d.length();
    g.scale(1, len, 1).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(ax, ay, az);
    const n = g.toNonIndexed();
    const base = pos.length / 3, P = n.attributes.position, N = n.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i)); nrm.push(N.getX(i), N.getY(i), N.getZ(i)); uv.push(-1, -1);
      const k = 0.7 + 0.4 * Math.min(1, P.getY(i) / S.trunkH);
      col.push(bark.r * k, bark.g * k, bark.b * k);
      idx.push(base + i);
    }
  };
  const lean = (r() - 0.5) * 0.3;
  tube(0, 0, 0, lean, S.trunkH, (r() - 0.5) * 0.3, S.trunkR, S.trunkR * 0.7, lod === 2 ? 5 : 8);
  if (lod < 2) for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + r() * 0.8;
    tube(lean, S.trunkH - 0.2, 0, Math.cos(a) * S.rx * 0.55, S.cy - S.ry * 0.25 + r() * S.ry * 0.5, Math.sin(a) * S.rx * 0.55, S.trunkR * 0.45, S.trunkR * 0.16, 5);
  }
  // ---- crown: leaf cards on and inside an ellipsoid
  const cards = species === 'ornamental' ? [46, 22, 9][lod] : [96, 44, 14][lod];
  const grow = [1, 1.35, 2.1][lod];
  const leaf = new THREE.Color().setRGB(...S.leaf), turn = new THREE.Color().setRGB(...S.turn);
  const c = new THREE.Color(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let k = 0; k < cards; k++) {
    // a point in the crown, crowded toward its surface
    const u = r() * 2 - 1, th = r() * Math.PI * 2, rad = Math.pow(r(), 0.35);
    const sx = Math.sqrt(1 - u * u) * Math.cos(th), sz = Math.sqrt(1 - u * u) * Math.sin(th);
    const cx = sx * S.rx * rad, cy = S.cy + u * S.ry * rad, cz = sz * S.rx * rad;
    const size = S.card * (0.75 + r() * 0.5) * grow;
    e.set(r() * Math.PI, r() * Math.PI, r() * Math.PI);
    q.setFromEuler(e);
    // the crown's rounded normal, tipped up a little (leaves face the sky)
    nn.set(sx, u * 0.8 + 0.35, sz).normalize();
    // sun-side leaves have turned; the inside and the underside of the crown are darker
    const depth = 0.55 + 0.45 * rad, under = 0.72 + 0.28 * (u * 0.5 + 0.5);
    c.copy(leaf).lerp(turn, Math.max(0, Math.min(1, (rad - 0.55) * 1.6 * r() + (r() < 0.12 ? 0.5 : 0)))).multiplyScalar(depth * under * (0.85 + r() * 0.3));
    const base = pos.length / 3;
    const cell = Math.floor(r() * 4), u0 = (cell % 2) * 0.5, v0 = Math.floor(cell / 2) * 0.5;
    for (const [px, py, tu, tv] of [[-0.5, -0.5, 0.02, 0.02], [0.5, -0.5, 0.48, 0.02], [0.5, 0.5, 0.48, 0.48], [-0.5, 0.5, 0.02, 0.48]]) {
      v.set(px * size, py * size, 0).applyQuaternion(q);
      pos.push(cx + v.x, cy + v.y, cz + v.z); nrm.push(nn.x, nn.y, nn.z); uv.push(u0 + tu, v0 + tv); col.push(c.r, c.g, c.b);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** Four tiles of painted leaves (white, alpha-cut): the card's vertex colour gives the green. */
function leafTexture() {
  const N = 256, cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d')!;
  const r = rnd(77);
  for (let tile = 0; tile < 4; tile++) {
    const ox = (tile % 2) * N / 2, oy = Math.floor(tile / 2) * N / 2, T = N / 2;
    g.save();
    g.beginPath(); g.rect(ox + 2, oy + 2, T - 4, T - 4); g.clip();
    for (let k = 0; k < 150; k++) {
      // leaves thin out toward the card's edge, so cards never show as squares
      const a = r() * Math.PI * 2, d = Math.pow(r(), 0.7) * T * 0.44;
      const x = ox + T / 2 + Math.cos(a) * d, y = oy + T / 2 + Math.sin(a) * d;
      const shade = 150 + Math.floor(r() * 105);
      g.fillStyle = `rgb(${shade},${shade},${shade})`;
      g.beginPath();
      g.ellipse(x, y, 5 + r() * 5, 2.5 + r() * 2.5, r() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }
  // (a solid corner: tubes sample the texture there in the shadow pass)
  g.fillStyle = '#fff'; g.fillRect(0, N - 3, 3, 3);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function leafMaterials(sunDir: { value: THREE.Vector3 }) {
  const map = leafTexture();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, map, side: THREE.DoubleSide, roughness: 0.8, metalness: 0 });
  material.onBeforeCompile = (s) => {
    s.uniforms.uSunDir = sunDir;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLeafN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 leafN = normal;\n#ifdef USE_INSTANCING\nleafN = mat3(instanceMatrix) * leafN;\n#endif\nvLeafN = normalize(mat3(modelMatrix) * leafN);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunDir;\nvarying vec3 vLeafN;')
      // tubes (negative uv) are solid bark; cards are cut out by the painted leaves
      .replace('#include <map_fragment>', /* glsl */ `
        if (vMapUv.x >= 0.0) {
          vec4 leafTexel = texture2D(map, vMapUv);
          if (leafTexel.a < 0.4) discard;
          diffuseColor.rgb *= leafTexel.rgb;
        }`)
      // the crown is lit by its rounded normal on both faces, and glows a little where the sun comes through it
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize((viewMatrix * vec4(vLeafN, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n if (vMapUv.x >= 0.0) totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.92, 0.55) * 0.9 * max(0.0, -dot(vLeafN, uSunDir));');
  };
  material.customProgramCacheKey = () => 'leaf-cards-v1';
  // shadows are cut by the same leaves
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.4 });
  return { material, depth };
}
