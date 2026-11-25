// Landmarks modelled by people (see src/city/landmarkSites.ts) loaded after the first frame and set
// where the OSM blocks they replace used to stand.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { LANDMARK_SITES } from '../city/landmarkSites';

export function placeLandmarks(parent: THREE.Object3D) {
  const loader = new GLTFLoader();
  const group = new THREE.Group();
  group.name = 'landmarks';
  parent.add(group);
  for (const s of LANDMARK_SITES) {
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
  }
  return group;
}
