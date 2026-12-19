// Landmarks modelled by people (see src/city/landmarkSites.ts), each loaded as the view comes near it and set
// where the OSM blocks they replace used to stand.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { LANDMARK_SITES, NEAR_DEFAULT, type LandmarkSite } from '../city/landmarkSites';

/**
 * The modelled landmarks, each fetched once the view's centre comes within its site's `near` (a tower on the skyline
 * from kilometres off, a building of the street only close to): `update` with the view's centre, every frame or so.
 */
export function placeLandmarks(parent: THREE.Object3D) {
  const loader = new GLTFLoader();
  const group = new THREE.Group();
  group.name = 'landmarks';
  parent.add(group);
  const asked = new Set<LandmarkSite>();
  const load = (s: LandmarkSite) => {
    asked.add(s);
    loader.loadAsync(new URL(`models/landmarks/${s.file}`, document.baseURI).href).then((gltf) => {
      const m = gltf.scene;
      m.position.set(s.x, 0, s.z);
      m.rotation.y = s.rotY;
      m.scale.setScalar(s.scale);
      m.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (s.tint !== undefined) for (const mat of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[]) mat.color?.multiply(new THREE.Color(s.tint));
      });
      m.name = s.name;
      group.add(m);
    }).catch((e) => console.warn(`landmark ${s.name} not loaded`, e));
  };
  return {
    group,
    /** `x`, `z`: the view's centre; `reach`: more, as the camera climbs (the city view asks for every one) */
    update(x: number, z: number, reach = 0) {
      for (const s of LANDMARK_SITES) if (!asked.has(s) && Math.hypot(s.x - x, s.z - z) < (s.near ?? NEAR_DEFAULT) + reach) load(s);
    },
  };
}
