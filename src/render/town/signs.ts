import { materialEmissive, texture } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { busLaneOf, cycleStreetPlate, entersCycleStreet, entersResidentsBan, isBanned, isBothWaysForCycles, isCycleStreet, limitSigns, residentsBan, ZEBRA, type Pose } from '../../core/town';
import { signGlow } from '../car/headlight';
import { instanced } from '../geometry';
import { matt } from '../materials';
import { once, onceShape } from '../once';
import { eachApproach, hasRoom } from './approaches';
import { addSolids } from './roadside';
import type { Part } from './part';
import { LIMITS, PLATE, signFaces, type SignKind } from './signFaces';

/** Metres from the kerb */
const BESIDE = 0.7;
/** Metres between the middles of two signs on one pole */
const BELOW = 0.76;
/** The same below the flat sign of a one-way street */
const BELOW_ONE_WAY = 0.54;
const CYCLE_PLATES = [[], ['residentsFree'], ['motorFree']] as const;
/** Metres of the whole picture of a sign. The disc of a limit is 600 mm wide, as for 20 to 80 km/h in towns; it fills 252 of 256 pixels. */
const SIZE = { usual: 0.75, limit: (0.6 * 256) / 252 };

const face = (kind: SignKind) =>
  once(`sign ${kind}`, () => {
    const map = signFaces[kind]();
    // Signs throw light back, so they are readable at night in our own headlights.
    const material = new THREE.MeshStandardNodeMaterial({ map, roughness: 0.5, alphaTest: 0.5, alphaToCoverage: true, emissiveMap: map, emissive: '#ffffff' });
    material.emissiveNode = once('sign glow', () => materialEmissive.mul(signGlow()));
    return material;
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
  /** A plate on the pole of a sign that is there already */
  const below = (kind: SignKind, { x, z, heading }: Pose, by = BELOW) => byKind.set(kind, [...(byKind.get(kind) ?? []), new THREE.Matrix4().makeRotationY(-heading).setPosition(x, -by, z)]);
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
      // In a real city, many streets are closed only because the simplified map has no way back there: a barrier, but no sign.
      if (from.arms.length > 1 && !(road.closed && part.town.squares && !isBanned(road))) for (const side of [-1, 1]) {
        put(road.closed ? 'closed' : 'noEntry', start(0.6, side * beside));
        if (!road.closed && isBothWaysForCycles(road)) below('cycleFree', start(0.6, side * beside));
      }
      return;
    }
    if (road.oneway && from.arms.length > 1) {
      put('oneWay', start(1.2));
      if (isBothWaysForCycles(road)) below('cycleBoth', start(1.2), BELOW_ONE_WAY);
    }
    if (entersResidentsBan(link)) {
      put(residentsBan(road) === 1 ? 'closed' : 'noMotor', start(3));
      below('residentsFree', start(3));
    }
    if (entersCycleStreet(link)) {
      put('cycleStreet', start(5));
      for (const kind of CYCLE_PLATES[cycleStreetPlate(road)!]) below(kind, start(5));
    }
    if (control === 'stop') put('stop', at(-reach - 0.6, beside));
    if (control === 'yield') put('yield', at(-reach - 0.6, beside));
    // On the same pole, below the other sign
    if (link.to.round) {
      const { x, z, heading } = at(-reach - 0.6, beside);
      rings.push(new THREE.Matrix4().makeRotationY(-heading).setPosition(x, -BELOW, z));
    }
    if (control === 'priority' && hasRoom(link, reach + 8)) put('priority', at(-reach - 8, beside));
    for (const { kind, limit, along } of limitSigns(link, !!part.town.squares)) {
      // Zeichen 244.1 says 30 km/h already.
      if (kind === 'limit' && limit === 30 && isCycleStreet(road)) continue;
      const place = link.path.beside(along, beside);
      if (LIMITS.some((l) => l === limit)) put(`${kind}${limit}` as SignKind, place);
    }
  });
  const metal = once('sign metal', () => matt('#8d9296', { metalness: 0.7, roughness: 0.45 }));
  const pole = onceShape('sign pole', () => new THREE.CylinderGeometry(0.035, 0.035, 2.6, 8).translate(0, 1.3, 0));
  const frontOf = (kind: SignKind) => {
    const size = kind.startsWith('limit') ? SIZE.limit : SIZE.usual;
    return onceShape(`sign front ${size}`, () => new THREE.PlaneGeometry(size, size).translate(0, 2.35, 0.05));
  };
  scene.add(instanced(pole, metal, places));
  // Only the pole: the sign hangs above the cars.
  addSolids(part.objects, places.map((m) => ({ x: m.elements[12], z: m.elements[14] })), 0.04);
  if (rings.length) byKind.set('roundabout', rings);
  for (const [kind, list] of byKind) {
    const front = frontOf(kind);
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
