// The hero car on one material. As modelled it is 26 materials and 35 draws; here every opaque part of a node
// (the body, each wheel set) becomes one mesh on one material, with what differed between the materials carried
// per vertex (colour, roughness and metalness factors, clear coat, how strongly it mirrors, lamp) and their
// textures set side by side in three atlases (colour, metal-roughness, normal) at their own size, each with a
// border of its own repeat so no neighbour bleeds in. Nothing is resampled or re-baked: the look is the same
// arithmetic on the same texels. See-through parts (windows, lenses) stay as they are, and so does any part
// whose texture repeats too often to sit in the atlas.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { onCarNight } from '../carLamps';

const S = 512;        // a texture's side in the atlas (the hero's maps are 512)
const G = 16;         // border round each texture, filled with its own repeat
const TILE_MAX = 3;   // a part whose texture repeats over more than this many squares keeps its own material

interface Src { mesh: THREE.Mesh; mat: THREE.MeshPhysicalMaterial; u0: number; v0: number; ku: number; kv: number; rect?: { x: number; y: number } }

const HEAD_COLOUR = new THREE.Color(0xfff1dc);
const HEAD: [number, number] = [0.18, 2.6], TAIL: [number, number] = [0.0, 1.7];

let reader: { gl: WebGL2RenderingContext; fb: WebGLFramebuffer; tex: WebGLTexture } | null = null;
/** A picture's own bytes at S x S (RGBA, top row first), read back through a small WebGL context: nothing is
 *  blended or premultiplied on the way. */
function bytesOf(img: TexImageSource): Uint8Array | null {
  if (!reader) {
    const gl = document.createElement('canvas').getContext('webgl2', { premultipliedAlpha: false });
    if (!gl) return null;
    reader = { gl, fb: gl.createFramebuffer()!, tex: gl.createTexture()! };
  }
  const { gl, fb, tex } = reader;
  const iw = (img as ImageBitmap).width, ih = (img as ImageBitmap).height;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const raw = new Uint8Array(iw * ih * 4);
  gl.readPixels(0, 0, iw, ih, gl.RGBA, gl.UNSIGNED_BYTE, raw);
  if (iw === S && ih === S) return raw;
  // another size: nearest texel (the hero's maps are all S; this keeps a smaller one whole)
  const out = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (Math.min(ih - 1, Math.floor(y * ih / S)) * iw + Math.min(iw - 1, Math.floor(x * iw / S))) * 4, o = (y * S + x) * 4;
    out[o] = raw[i]; out[o + 1] = raw[i + 1]; out[o + 2] = raw[i + 2]; out[o + 3] = raw[i + 3];
  }
  return out;
}

/** how a material is lit, as carLamps.ts dressed it: 1 a headlamp (plain colour), 2 a tail lamp (its own picture), else 0 */
function lampOf(mat: THREE.MeshPhysicalMaterial) {
  if (mat.emissive.getHex() === 0) return 0;
  return mat.emissiveMap ? 2 : 1;
}

function uvSpan(g: THREE.BufferGeometry) {
  const uv = g.getAttribute('uv');
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
  if (uv) for (let i = 0; i < uv.count; i++) { const u = uv.getX(i), v = uv.getY(i); a = Math.min(a, u); b = Math.max(b, u); c = Math.min(c, v); d = Math.max(d, v); }
  else { a = c = 0; b = d = 1; }
  const e = 0.025; // a hair outside 0..1 is covered by the border
  const u0 = Math.floor(a + e), v0 = Math.floor(c + e);
  return { u0, v0, ku: Math.max(1, Math.ceil(b - e) - u0), kv: Math.max(1, Math.ceil(d - e) - v0) };
}

/**
 * Merges the hero's opaque parts per node. `next`: the redesign's paint (a clear coat over the colour, chrome
 * that mirrors the street) is carried per vertex, as main.ts sets it on the separate materials.
 * Returns a stand-in for the paint material: `color` is the tint the paint is multiplied by.
 */
export function mergeHero(root: THREE.Object3D): { color: THREE.Color; userData: { base: THREE.Color } } | null {
  root.updateMatrixWorld(true);
  const nodes = root.children.filter((n) => /^hero_/.test(n.name));
  if (!nodes.length) return null;
  const srcs = new Map<THREE.Object3D, Src[]>();
  const textured = new Map<string, Src>();   // one atlas place per material
  for (const node of nodes) {
    const list: Src[] = [];
    node.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const mat = mesh.material as THREE.MeshPhysicalMaterial;
      if (mat.transparent || mat.opacity < 1 || mat.alphaTest > 0 || !mesh.geometry.getAttribute('normal')) return;
      const has = !!(mat.map || mat.roughnessMap || mat.metalnessMap || mat.normalMap);
      const span = has ? uvSpan(mesh.geometry) : { u0: 0, v0: 0, ku: 1, kv: 1 };
      if (has && span.ku * span.kv > TILE_MAX) return;
      const s: Src = { mesh, mat, ...span };
      if (has) {
        const t = textured.get(mat.uuid);
        // (a material used by several nodes takes one place, wide enough for all of them)
        if (t) { const u1 = Math.max(t.u0 + t.ku, s.u0 + s.ku), v1 = Math.max(t.v0 + t.kv, s.v0 + s.kv); t.u0 = Math.min(t.u0, s.u0); t.v0 = Math.min(t.v0, s.v0); t.ku = u1 - t.u0; t.kv = v1 - t.v0; }
        else textured.set(mat.uuid, { ...s });
      }
      list.push(s);
    });
    srcs.set(node, list);
  }
  // ---- places in the atlas: shelves, widest first; the first place is a blank one for parts without a texture
  const places = [...textured.values()].sort((a, b) => b.ku * b.kv - a.ku * a.kv);
  const W = 4 * (S + 2 * G);
  let x = S / 4 + 2 * G, y = 0, shelf = 0;
  const blank = { x: G, y: G, s: S / 4 };
  for (const p of places) {
    const w = p.ku * S + 2 * G, h = p.kv * S + 2 * G;
    if (x + w > W) { x = 0; y += shelf; shelf = 0; }
    p.rect = { x, y }; x += w; shelf = Math.max(shelf, h);
  }
  const H = y + shelf;
  if (H > 4096) return null;
  // (the sheets are put together from the pictures' own bytes: a 2D canvas would blend a picture that carries an
  // alpha channel, as packed metal-roughness maps and some colour maps do, into the sheet's ground)
  const sheet = (fill: [number, number, number], pick: (m: THREE.MeshPhysicalMaterial) => THREE.Texture | null, srgb: boolean) => {
    const out = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) { out[i * 4] = fill[0]; out[i * 4 + 1] = fill[1]; out[i * 4 + 2] = fill[2]; out[i * 4 + 3] = 255; }
    for (const p of places) {
      const img = pick(p.mat)?.image as TexImageSource | undefined;
      const px = img ? bytesOf(img) : null;
      if (!px) continue;
      const w = p.ku * S + 2 * G, h = p.kv * S + 2 * G;
      for (let y = 0; y < h; y++) {
        const sy = (((y - G) % S) + S) % S, row = (p.rect!.y + y) * W;
        for (let x = 0; x < w; x++) {
          const sx = (((x - G) % S) + S) % S, o = (row + p.rect!.x + x) * 4, i = (sy * S + sx) * 4;
          out[o] = px[i]; out[o + 1] = px[i + 1]; out[o + 2] = px[i + 2];
        }
      }
    }
    const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat);
    t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 1; // (as the separate maps)
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  const base = sheet([255, 255, 255], (m) => m.map, true);
  const mr = sheet([255, 255, 255], (m) => m.roughnessMap ?? m.metalnessMap, false);
  const normal = sheet([128, 128, 255], (m) => m.normalMap, false);
  const first = places.find((p) => p.mat.normalMap)?.mat;

  const tint = { value: new THREE.Color(1, 1, 1) };
  const lamp = { value: new THREE.Vector2(HEAD[0], TAIL[0]) };
  onCarNight((n) => lamp.value.set(HEAD[0] + (HEAD[1] - HEAD[0]) * n, TAIL[0] + (TAIL[1] - TAIL[0]) * n));
  const material = new THREE.MeshPhysicalMaterial({
    name: 'hero-atlas', map: base, roughnessMap: mr, metalnessMap: mr, normalMap: normal, roughness: 1, metalness: 1,
    clearcoat: 1, clearcoatRoughness: 0.07, envMapIntensity: 1, side: THREE.DoubleSide,
  });
  if (first) material.normalScale.copy(first.normalScale);
  material.userData.heroAtlas = true;
  material.onBeforeCompile = (s) => {
    s.uniforms.uHeroTint = tint; s.uniforms.uHeroLamp = lamp;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 heroA;\nattribute vec4 heroB;\nattribute vec2 heroC;\nvarying vec4 vHeroA;\nvarying vec4 vHeroB;\nvarying vec2 vHeroC;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeroA = heroA; vHeroB = heroB; vHeroC = heroC;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uHeroTint;\nuniform vec2 uHeroLamp;\nvarying vec4 vHeroA;\nvarying vec4 vHeroB;\nvarying vec2 vHeroC;\nfloat heroEnv = 1.0;')
      .replace('#include <envmap_physical_pars_fragment>', THREE.ShaderChunk.envmap_physical_pars_fragment.replace(/envMapIntensity/g, '( envMapIntensity * heroEnv )'))
      .replace('#include <map_fragment>', '#include <map_fragment>\nheroEnv = vHeroB.z;\ndiffuseColor.rgb *= vHeroA.rgb * mix(vec3(1.0), uHeroTint, vHeroC.x);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= vHeroA.a;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= vHeroB.x;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vHeroC.y > 1.5 ? sampledDiffuseColor.rgb * uHeroLamp.y : vHeroC.y > 0.5 ? vec3(${HEAD_COLOUR.r.toFixed(4)}, ${HEAD_COLOUR.g.toFixed(4)}, ${HEAD_COLOUR.b.toFixed(4)}) * uHeroLamp.x : vec3(0.0);`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= vHeroB.y;\n#endif');
  };
  material.customProgramCacheKey = () => 'hero-atlas-v1';

  let coated = false;
  for (const node of nodes) {
    const list = srcs.get(node)!;
    if (list.length < 2) continue;
    const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
    const parts: THREE.BufferGeometry[] = [];
    for (const s of list) {
      const g0 = s.mesh.geometry.index ? s.mesh.geometry.toNonIndexed() : s.mesh.geometry.clone();
      g0.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, s.mesh.matrixWorld));
      const n = g0.getAttribute('position').count;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', g0.getAttribute('position'));
      g.setAttribute('normal', g0.getAttribute('normal'));
      const place = textured.get(s.mat.uuid);
      const uv = new Float32Array(n * 2), src = g0.getAttribute('uv');
      for (let i = 0; i < n; i++) {
        if (place && src) { uv[i * 2] = (place.rect!.x + G + (src.getX(i) - place.u0) * S) / W; uv[i * 2 + 1] = (place.rect!.y + G + (src.getY(i) - place.v0) * S) / H; }
        else { uv[i * 2] = (blank.x + blank.s / 2) / W; uv[i * 2 + 1] = (blank.y + blank.s / 2) / H; }
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      // what main.ts sets on the separate materials under the redesign, per vertex here
      const m = s.mat;
      const paint = /Body_Paint|Fenders|Bumpers/.test(m.name), chrome = /Chrome|Metal$/.test(m.name);
      const rough = paint ? Math.min(m.roughness, 0.45) : chrome ? Math.max(m.roughness, 0.06) : m.roughness;
      const metal = paint ? Math.min(m.metalness, 0.25) : chrome ? 1 : m.metalness;
      // (main.ts lacquers the paint only where the material can take a coat: the file's paint is a plain standard
      // material, so it has none)
      const coat = paint && 'clearcoat' in m ? 1 : (m.clearcoat ?? 0);
      if (coat > 0) coated = true;
      // (how strongly a part mirrors: 1 for all. The separate materials' envMapIntensity is set but not used: with
      // the scene's environment the renderer takes the scene's intensity, not the material's)
      const env = 1;
      const a = new Float32Array(n * 4), b = new Float32Array(n * 4), c = new Float32Array(n * 2);
      const lampKind = lampOf(m);
      for (let i = 0; i < n; i++) {
        a[i * 4] = m.color.r; a[i * 4 + 1] = m.color.g; a[i * 4 + 2] = m.color.b; a[i * 4 + 3] = rough;
        b[i * 4] = metal; b[i * 4 + 1] = coat; b[i * 4 + 2] = env; b[i * 4 + 3] = 0;
        c[i * 2] = /paint/i.test(m.name) ? 1 : 0; c[i * 2 + 1] = lampKind;
      }
      g.setAttribute('heroA', new THREE.BufferAttribute(a, 4));
      g.setAttribute('heroB', new THREE.BufferAttribute(b, 4));
      g.setAttribute('heroC', new THREE.BufferAttribute(c, 2));
      parts.push(g);
    }
    const merged = new THREE.Mesh(mergeGeometries(parts)!, material);
    merged.name = node.name + '_atlas';
    merged.geometry.computeBoundingSphere();
    for (const s of list) s.mesh.removeFromParent();
    node.add(merged);
  }
  if (!coated) { material.clearcoat = 0; material.needsUpdate = true; }
  return { color: tint.value, userData: { base: new THREE.Color(1, 1, 1) } };
}
