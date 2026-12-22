import type * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

// Pictures that stay compressed on the graphics card: KTX2 files holding Basis Universal data, turned into the
// card's own compressed format (BC7 or BC1/BC3 on desktops, ASTC or ETC on phones) by the transcoder that ships with
// three.js (served at basis/, vite.config.ts). A 2048 set of colour, normal and roughness/metal then holds about 17 MB
// on the card in place of 67 MB as a JPEG or WebP decoded to plain pixels.
//
// One KTX2 loader for the page, told which formats the card takes once the renderer exists (`useRenderer`); every
// model loader is given it (`gltfLoader`), so a GLB whose textures are KTX2 (KHR_texture_basisu) loads as any other.

let ktx2: KTX2Loader | null = null;

/** the page's renderer: the loader learns the card's compressed formats from it (once) */
export function useRenderer(renderer: THREE.WebGLRenderer) {
  if (ktx2) return ktx2;
  ktx2 = new KTX2Loader().setTranscoderPath(new URL('basis/', document.baseURI).href).detectSupport(renderer);
  return ktx2;
}

/** the KTX2 loader, once the renderer is known (null before) */
export function ktx2Loader() { return ktx2; }

/** a model loader that reads KTX2 textures too (from the moment the renderer is known) */
export function gltfLoader() {
  const l = new GLTFLoader();
  if (ktx2) l.setKTX2Loader(ktx2);
  return l;
}
