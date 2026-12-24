import * as THREE from 'three/webgpu';
import { BOX, control, CROSSINGS, DIRS, HALF_ROAD, roadLimit, SPACING, ZEBRA, type Dir } from '../../core/town';
import { matt } from '../materials';
import { eachApproach } from './approaches';
import { signFaces, type SignKind } from './signFaces';

export function addSigns(scene: THREE.Scene) {
  const metal = matt('#8d9296', { metalness: 0.7, roughness: 0.45 });
  const pole = new THREE.CylinderGeometry(0.035, 0.035, 2.6, 8).translate(0, 1.3, 0);
  const plate = new THREE.PlaneGeometry(0.75, 0.75);
  const back = new THREE.CircleGeometry(0.33, 8);
  const faces = Object.fromEntries(
    Object.entries(signFaces).map(([name, make]) => {
      const map = make();
      // Signs throw light back, so they stay readable at night.
      return [name, new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.16, roughness: 0.5, alphaTest: 0.5 })];
    }),
  ) as unknown as Record<SignKind, THREE.Material>;
  const put = (kind: SignKind, p: THREE.Vector3, heading: Dir) => {
    const g = new THREE.Group();
    const post = new THREE.Mesh(pole, metal);
    post.castShadow = true;
    const front = new THREE.Mesh(plate, faces[kind]);
    front.position.set(0, 2.35, 0.05);
    const rear = new THREE.Mesh(back, metal);
    rear.position.set(0, 2.35, 0.03);
    rear.rotation.y = Math.PI;
    g.add(post, front, rear);
    g.position.copy(p);
    g.rotation.y = (-heading * Math.PI) / 2;
    scene.add(g);
  };
  for (const { x, z, vertical } of CROSSINGS)
    for (const heading of (vertical ? [0, 2] : [1, 3]) as Dir[]) {
      const d = DIRS[heading];
      const right = HALF_ROAD + 0.7;
      const back = ZEBRA / 2 + 0.6;
      put('zebra', new THREE.Vector3(x - d.x * back - d.z * right, 0, z - d.z * back + d.x * right), heading);
    }
  eachApproach((i, j, heading, at) => {
    const rule = control(i, j, heading);
    if (rule === 'stop') put('stop', at(-BOX - 0.6, HALF_ROAD + 0.7), heading);
    if (rule === 'priority') put('priority', at(-BOX - 8, HALF_ROAD + 0.7), heading);
    // The start of this road, just after the junction before.
    const vertical = heading % 2 === 0;
    if (roadLimit(vertical, vertical ? i : j) === 30) put('thirty', at(-SPACING + BOX + 5, HALF_ROAD + 0.7), heading);
  });
}
