import { texture } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { busLaneOf, limitSigns, ZEBRA, type Pose } from '../../core/town';
import { instanced } from '../geometry';
import { matt } from '../materials';
import { once, onceShape } from '../once';
import { eachApproach, hasRoom } from './approaches';
import type { Part } from './part';
import { LIMITS, PLATE, signFaces, type SignKind } from './signFaces';

/** Metres from the kerb */
const BESIDE = 0.7;
/** Metres between the middles of two signs on one pole */
const BELOW = 0.76;

const face = (kind: SignKind) =>
  once(`sign ${kind}`, () => {
    const map = signFaces[kind]();
    // Signs throw light back, so they stay readable at night.
    return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.16, roughness: 0.5, alphaTest: 0.5, alphaToCoverage: true });
  });

export function addSigns(scene: THREE.Object3D, part: Part) {
  const places: THREE.Matrix4[] = [];
  const rings: THREE.Matrix4[] = [];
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
  // A bus lane may begin far from the next junction, so its sign belongs to the place where it stands.
  for (const road of part.roads) for (const link of road.links) {
    const bus = busLaneOf(link);
    if (!bus || (part.owns && !part.owns(road, link === road.links[0] ? bus.from : link.path.length - bus.from))) continue;
    const place = link.path.beside(bus.from + 0.5, road.half + BESIDE);
    put('busLane', place);
    const plates: SignKind[] = [...(bus.taxi ? ['taxiFree' as const] : []), ...(bus.bicycle ? ['cycleFree' as const] : []), ...(bus.hours ? ['busHours' as const] : [])];
    plates.forEach((kind, k) => byKind.set(kind, [...(byKind.get(kind) ?? []), new THREE.Matrix4().makeRotationY(-place.heading).setPosition(place.x, -BELOW - k * 0.75 * PLATE, place.z)]));
  }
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
    // On the same pole, below the other sign
    if (link.to.round) {
      const { x, z, heading } = at(-reach - 0.6, beside);
      rings.push(new THREE.Matrix4().makeRotationY(-heading).setPosition(x, -BELOW, z));
    }
    if (control === 'priority' && hasRoom(link, reach + 8)) put('priority', at(-reach - 8, beside));
    for (const { kind, limit, along } of limitSigns(link, !!part.town.squares)) {
      const place = link.path.beside(along, beside);
      if (LIMITS.some((l) => l === limit)) put(`${kind}${limit}` as SignKind, place);
    }
  });
  const metal = once('sign metal', () => matt('#8d9296', { metalness: 0.7, roughness: 0.45 }));
  const pole = onceShape('sign pole', () => new THREE.CylinderGeometry(0.035, 0.035, 2.6, 8).translate(0, 1.3, 0));
  const front = onceShape('sign front', () => new THREE.PlaneGeometry(0.75, 0.75).translate(0, 2.35, 0.05));
  scene.add(instanced(pole, metal, places));
  if (rings.length) byKind.set('roundabout', rings);
  for (const [kind, list] of byKind) {
    // Reuse the artwork alpha so triangles, rectangles and discs have matching backs.
    const back = once('sign back ' + kind, () => {
      const material = new THREE.MeshStandardNodeMaterial({
        alphaTest: 0.5, side: THREE.BackSide, color: '#83888c', metalness: 0.45, roughness: 0.65,
      });
      material.opacityNode = texture(face(kind).map!).a;
      return material;
    });
    const rear = instanced(front, back, list, false);
    rear.userData.placement = 'approximate';
    scene.add(rear, instanced(front, face(kind), list, true));
  }
}
