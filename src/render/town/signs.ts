import * as THREE from 'three/webgpu';
import { HALF_ROAD, ZEBRA, type Pose, type Town } from '../../core/town';
import { instanced } from '../geometry';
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
  const places: THREE.Matrix4[] = [];
  const byKind = new Map<SignKind, THREE.Matrix4[]>();
  const put = (kind: SignKind, { x, z, heading }: Pose) => {
    const place = new THREE.Matrix4().makeRotationY(-heading).setPosition(x, 0, z);
    places.push(place);
    byKind.set(kind, [...(byKind.get(kind) ?? []), place]);
  };
  for (const { road, metres } of town.crossings)
    road.links.forEach(({ path }, n) => {
      const zebra = n ? path.length - metres : metres;
      put('zebra', path.beside(zebra - ZEBRA / 2 - 0.6, BESIDE));
    });
  eachApproach(town, (link, at) => {
    const { control } = link.arrival;
    const { reach } = link.to;
    const { road, from } = link;
    // The start of this road, just after the junction before.
    const start = (metres: number, right = BESIDE) => link.path.beside(from.reach + metres, right);
    if (link.closed) {
      if (from.arms.length > 1) for (const side of [-1, 1]) put(road.closed ? 'closed' : 'noEntry', start(0.6, side * BESIDE));
      return;
    }
    if (road.oneway && from.arms.length > 1) put('oneWay', start(1.2));
    if (control === 'stop') put('stop', at(-reach - 0.6, BESIDE));
    if (control === 'yield') put('yield', at(-reach - 0.6, BESIDE));
    if (control === 'priority' && hasRoom(link, reach + 8)) put('priority', at(-reach - 8, BESIDE));
    // In a large 30 zone, only the streets that lead into it have the sign.
    const isInZone = road.plain && from.arms.every((arm) => arm.out.road.limit === 30);
    if (road.limit === 30 && !isInZone) put('thirty', start(5));
  });
  const front = plate.clone().translate(0, 2.35, 0.05);
  const rear = back.clone().rotateY(Math.PI).translate(0, 2.35, 0.03);
  scene.add(instanced(pole, metal, places), instanced(rear, metal, places, false));
  for (const [kind, list] of byKind) scene.add(instanced(front, faces[kind], list, false));
}
