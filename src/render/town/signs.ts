import * as THREE from 'three/webgpu';
import { HALF_ROAD, ZEBRA, type Pose, type Town } from '../../core/town';
import { matt } from '../materials';
import { eachApproach, hasRoom } from './approaches';
import { signFaces, type SignKind } from './signFaces';

/** Metres from the centre line */
const BESIDE = HALF_ROAD + 0.7;

export function addSigns(scene: THREE.Scene, town: Town) {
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
  const put = (kind: SignKind, { x, z, heading }: Pose) => {
    const g = new THREE.Group();
    const post = new THREE.Mesh(pole, metal);
    post.castShadow = true;
    const front = new THREE.Mesh(plate, faces[kind]);
    front.position.set(0, 2.35, 0.05);
    const rear = new THREE.Mesh(back, metal);
    rear.position.set(0, 2.35, 0.03);
    rear.rotation.y = Math.PI;
    g.add(post, front, rear);
    g.position.set(x, 0, z);
    g.rotation.y = -heading;
    scene.add(g);
  };
  for (const { road, metres } of town.crossings)
    road.links.forEach(({ path }, n) => {
      const zebra = n ? path.length - metres : metres;
      put('zebra', path.beside(zebra - ZEBRA / 2 - 0.6, BESIDE));
    });
  eachApproach(town, (link, at) => {
    const { control } = link.arrival;
    const { reach } = link.to;
    if (control === 'stop') put('stop', at(-reach - 0.6, BESIDE));
    if (control === 'priority' && hasRoom(link, reach + 8)) put('priority', at(-reach - 8, BESIDE));
    // The start of this road, just after the junction before.
    if (link.road.limit === 30) put('thirty', link.path.beside(link.from.reach + 5, BESIDE));
  });
}
