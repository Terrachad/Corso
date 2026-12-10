import * as THREE from 'three';

// Every house cell's buffers sent to the graphics card at the load, a slice at a time behind the loader
// (`ProgramWarmer.buffers`), and kept there (`CityStream.keepAll`). The stream used to send a cell the first time it
// was drawn, a cell or two a frame: a climb from the street to the city view sent all of them, and frames of 50 to
// 80 ms came with it. Each cell is drawn once through a stand-in that shares its geometry (the buffers are the
// geometry's), so the cell itself, its visibility and its place in the scene are left alone.

/** a scene of stand-ins for `meshes`, for the warmer's upload pass */
export function standIns(meshes: THREE.Mesh[]): THREE.Scene {
  const scene = new THREE.Scene();
  for (const m of meshes) {
    const s = Object.create(m) as THREE.Mesh;
    s.children = [];
    s.visible = true;
    scene.add(s);
  }
  return scene;
}
