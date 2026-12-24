import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from '../../core/random';
import { HALF_ROAD } from '../../core/town';
import { lambert } from '../materials';
import { eachApproach } from './approaches';

export function addTrees(scene: THREE.Scene) {
  const random = seeded(21);
  const places: THREE.Matrix4[] = [];
  eachApproach((_i, _j, _heading, at) => {
    for (const along of [-30, -46, -62]) {
      if (random() < 0.3) continue;
      const size = 0.8 + random() * 0.5;
      const p = at(along + random() * 4, HALF_ROAD + 1.6);
      places.push(new THREE.Matrix4().makeRotationY(random() * 6).scale(new THREE.Vector3(size, size, size)).setPosition(p));
    }
  });
  const crown = mergeGeometries([
    new THREE.IcosahedronGeometry(1.25, 1).translate(0, 4.1, 0),
    new THREE.IcosahedronGeometry(0.95, 1).translate(0.6, 3.5, 0.4),
    new THREE.IcosahedronGeometry(0.9, 1).translate(-0.6, 3.6, -0.3),
  ]);
  const trunk = new THREE.CylinderGeometry(0.1, 0.15, 3.2, 7).translate(0, 1.6, 0);
  for (const [geometry, color] of [[crown, '#5f8a3f'], [trunk, '#5d4733']] as const) {
    const mesh = new THREE.InstancedMesh(geometry, lambert(color), places.length);
    places.forEach((m, n) => mesh.setMatrixAt(n, m));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}
