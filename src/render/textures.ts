import * as THREE from 'three';

// The photographed material sets (Poly Haven, CC0; listed in models/SHOPPING.md): colour, normal and the packed
// occlusion / roughness / metal map. One resolution per set (1K: at the tile sizes used, a texel is a few
// millimetres of street). They load after the first frame; until then every sampler holds a flat stand-in, and
// colour always comes from the city's own palette: the photos supply grain, relief and roughness only.

export interface PhotoSet { diff: { value: THREE.Texture }; nor: { value: THREE.Texture }; arm: { value: THREE.Texture } }

function flat(r: number, g: number, b: number, srgb = false) {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

const sets = new Map<string, PhotoSet>();
const pending: Promise<unknown>[] = [];

/** The set `name` from public/textures (shared: asking twice gives the same uniforms). */
export function photoSet(name: string, renderer: THREE.WebGLRenderer): PhotoSet {
  const hit = sets.get(name);
  if (hit) return hit;
  const set: PhotoSet = { diff: { value: flat(128, 128, 128, true) }, nor: { value: flat(128, 128, 255) }, arm: { value: flat(255, 200, 0) } };
  sets.set(name, set);
  const loader = new THREE.TextureLoader();
  const aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const load = (map: 'diff' | 'nor_gl' | 'arm', slot: { value: THREE.Texture }) => {
    pending.push(loader.loadAsync(new URL(`textures/${name}_${map}_1k.jpg`, document.baseURI).href).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = aniso;
      t.colorSpace = map === 'diff' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      const old = slot.value;
      slot.value = t;
      old.dispose();
    }).catch((e) => console.warn(`texture ${name}_${map} not loaded`, e)));
  };
  load('diff', set.diff); load('nor_gl', set.nor); load('arm', set.arm);
  return set;
}

/** A set that is never fetched: the flat stand-ins only (for a material whose surfaces have all moved to the packed arrays). */
export function flatSet(): PhotoSet {
  return { diff: { value: flat(128, 128, 128, true) }, nor: { value: flat(128, 128, 255) }, arm: { value: flat(255, 200, 0) } };
}

/** Another load the review frames should wait for (the packed arrays of the look work). */
export function trackPending(p: Promise<unknown>) { pending.push(p); }

/** Resolves when every set asked for so far has loaded (review frames wait for it). */
export function photoSetsReady() { return Promise.all(pending); }
