import * as THREE from 'three';

export const MATERIALS = {
  paint: new THREE.MeshStandardMaterial({ color: '#2d5f8b', roughness: 0.35, metalness: 0.3 }),
  plastic: new THREE.MeshLambertMaterial({ color: '#2b2e31' }),
  soft: new THREE.MeshLambertMaterial({ color: '#3a3d40' }),
  lining: new THREE.MeshLambertMaterial({ color: '#b5b1a8' }),
  glass: new THREE.MeshStandardMaterial({ color: '#1b2730', roughness: 0.1, metalness: 0.5 }),
  black: new THREE.MeshLambertMaterial({ color: '#16181a' }),
};

/** Adds a box to `parent`. Sizes and position are in metres. */
export function box(
  parent: THREE.Object3D, material: THREE.Material,
  w: number, h: number, d: number,
  x: number, y: number, z: number,
) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

/** Adds a square bar between two points, for the pillars of the cabin. */
export function beam(parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, thick: number, material: THREE.Material) {
  const mesh = box(parent, material, thick, thick, a.distanceTo(b), 0, 0, 0);
  mesh.position.lerpVectors(a, b, 0.5);
  mesh.lookAt(b);
  mesh.castShadow = false;
}
