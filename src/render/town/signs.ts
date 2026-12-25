import * as THREE from 'three/webgpu';
import { ZEBRA, type Pose } from '../../core/town';
import { instanced } from '../geometry';
import { matt } from '../materials';
import { once, onceShape } from '../once';
import { eachApproach, hasRoom } from './approaches';
import type { Part } from './part';
import { LIMITS, signFaces, type SignKind } from './signFaces';

/** Metres from the kerb */
const BESIDE = 0.7;

const face = (kind: SignKind) =>
  once(`sign ${kind}`, () => {
    const map = signFaces[kind]();
    // Signs throw light back, so they stay readable at night.
    return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.16, roughness: 0.5, alphaTest: 0.5, alphaToCoverage: true });
  });

export function addSigns(scene: THREE.Object3D, part: Part) {
  const places: THREE.Matrix4[] = [];
  const byKind = new Map<SignKind, THREE.Matrix4[]>();
  const put = (kind: SignKind, { x, z, heading }: Pose) => {
    const place = new THREE.Matrix4().makeRotationY(-heading).setPosition(x, 0, z);
    places.push(place);
    byKind.set(kind, [...(byKind.get(kind) ?? []), place]);
  };
  for (const { road, metres } of part.crossings)
    road.links.forEach(({ path }, n) => {
      const zebra = n ? path.length - metres : metres;
      put('zebra', path.beside(zebra - ZEBRA / 2 - 0.6, road.half + BESIDE));
    });
  eachApproach(part, (link, at) => {
    const { control } = link.arrival;
    const { reach } = link.to;
    const { road, from } = link;
    const beside = road.half + BESIDE;
    // The start of this road, just after the junction before.
    const start = (metres: number, right = beside) => link.path.beside(from.reach + metres, right);
    if (link.isDeadEnd) {
      if (from.arms.length > 2) put('deadEnd', start(1.2));
    } else if (link.closed) {
      if (from.arms.length > 1) for (const side of [-1, 1]) put(road.closed ? 'closed' : 'noEntry', start(0.6, side * beside));
      return;
    }
    if (road.oneway && from.arms.length > 1) put('oneWay', start(1.2));
    if (control === 'stop') put('stop', at(-reach - 0.6, beside));
    if (control === 'yield') put('yield', at(-reach - 0.6, beside));
    if (control === 'priority' && hasRoom(link, reach + 8)) put('priority', at(-reach - 8, beside));
    // In a large 30 zone, only the streets that lead into it have the sign.
    const isInZone = road.plain && from.arms.every((arm) => arm.out.road.limit === road.limit);
    const limit = LIMITS.find((l) => l === road.limit);
    // In a town, 50 is normal; only after a slower street it needs a sign.
    if (limit && !isInZone && (limit !== 50 || (part.town.squares && from.arms.some((arm) => arm.out.road.limit < 50)))) put(`limit${limit}`, start(5));
  });
  const metal = once('sign metal', () => matt('#8d9296', { metalness: 0.7, roughness: 0.45 }));
  const pole = onceShape('sign pole', () => new THREE.CylinderGeometry(0.035, 0.035, 2.6, 8).translate(0, 1.3, 0));
  const front = onceShape('sign front', () => new THREE.PlaneGeometry(0.75, 0.75).translate(0, 2.35, 0.05));
  const rear = onceShape('sign rear', () => new THREE.CircleGeometry(0.33, 8).rotateY(Math.PI).translate(0, 2.35, 0.03));
  scene.add(instanced(pole, metal, places), instanced(rear, metal, places, false));
  for (const [kind, list] of byKind) scene.add(instanced(front, face(kind), list, false));
}
