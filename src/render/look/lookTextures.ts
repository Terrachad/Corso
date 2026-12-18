import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

/**
 * The packed material textures of the look work (public/textures/look, built by tools/look/build-textures.mjs).
 * NOT YET WIRED IN and never run: written while another sitting held the browser. To be proven in the app.
 *
 *   <name>_c  array, sRGB    rgb colour, a height (materials); decals: rgb colour times coverage, a coverage
 *   <name>_n  array, linear  r,g normal x,y (OpenGL; z rebuilt), b roughness, a occlusion (materials) or metal (decals)
 *   grime     2D, linear     r,g streaks running down, b damp rising from the foot, a blotches
 *
 * The files hold their own mip chains and are transcoded off the main thread; nothing is decoded or filtered
 * on it. The transcoder (basis_transcoder.js and .wasm from three/examples/jsm/libs/basis) has to be served
 * from `transcoderPath`.
 */
export interface LookLayer { name: string; index: number; set: string; metres: number; metresEstimated?: boolean; mean: [number, number, number]; rough: number }
export interface LookArray { size: number; layers: LookLayer[]; c: THREE.CompressedArrayTexture; n: THREE.CompressedArrayTexture }
export interface LookTextures { ground: LookArray; building: LookArray; decal: LookArray; grime: THREE.CompressedTexture; facade: { c: THREE.CompressedArrayTexture; n: THREE.CompressedArrayTexture } | null }

interface Manifest { ground: { size: number; layers: LookLayer[] }; building: { size: number; layers: LookLayer[] }; decal: { size: number; layers: LookLayer[] } }

export async function loadLookTextures(renderer: THREE.WebGLRenderer, base = new URL('textures/look/', document.baseURI).href, transcoderPath = new URL('basis/', document.baseURI).href): Promise<LookTextures> {
  const loader = new KTX2Loader().setTranscoderPath(transcoderPath).detectSupport(renderer);
  const aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const manifest = (await (await fetch(base + 'look.json')).json()) as Manifest;
  const tex = async <T extends THREE.CompressedTexture>(file: string, repeat: boolean, from = base) => {
    const t = (await loader.loadAsync(from + file)) as T;
    t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = aniso;
    t.needsUpdate = true;
    return t;
  };
  const array = async (name: 'ground' | 'building' | 'decal', repeat: boolean): Promise<LookArray> => {
    const [c, n] = await Promise.all([tex<THREE.CompressedArrayTexture>(`${name}_c.ktx2`, repeat), tex<THREE.CompressedArrayTexture>(`${name}_n.ktx2`, repeat)]);
    return { size: manifest[name].size, layers: manifest[name].layers, c, n };
  };
  // (the typed fronts' array lies with the newer files, textures/v2/facades; without it the fronts keep their stand-in means)
  const v2 = new URL('../v2/facades/', base).href;
  const facade = Promise.all([tex<THREE.CompressedArrayTexture>(v2 + 'facade_c.ktx2', true, ''), tex<THREE.CompressedArrayTexture>(v2 + 'facade_n.ktx2', true, '')]).then(([c, n]) => ({ c, n })).catch(() => null);
  const [ground, building, decal, grime] = await Promise.all([array('ground', true), array('building', true), array('decal', false), tex<THREE.CompressedTexture>('grime.ktx2', true)]);
  const fac = await facade;
  loader.dispose();
  return { ground, building, decal, grime, facade: fac };
}

/** Layer index by name (throws on a name the build did not write, so a renamed layer fails loudly). */
export function layerIndex(a: LookArray, name: string) {
  const l = a.layers.find((x) => x.name === name);
  if (!l) throw new Error(`no layer ${name}`);
  return l.index;
}

/** Per layer: its mean colour (linear, xyz) and repeats per metre (w): what a shader needs to lay and to normalise a layer. */
export function layerTable(a: LookArray) {
  return a.layers.map((l) => new THREE.Vector4(l.mean[0], l.mean[1], l.mean[2], 1 / l.metres));
}
