import type { Site } from './amenities';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { color, float, positionLocal } from 'three/tsl';
import type { Point, Road } from '../../core/town';
import { LIVE } from '../conditions';
import { instanced, painted } from '../geometry';
import { LAYER } from '../layers';
import { matt } from '../materials';
import { once, onceShape } from '../once';
import { hasRoom, isBeforeRing } from './approaches';
import { beside, inSquare, middleOf, roadBeside, roomOf } from './furniture/room';
import { addSolids, roadsideInstances } from './roadside';
import type { Part } from './part';

const HEIGHT = 5.6;
const ARM = 1.5;
/** Only the nearest lamps are real lights; the others are bright spots on the ground. */
const REAL_LIGHTS = 3;

function pole() {
  const grey = '#565c60';
  return mergeGeometries([
    painted(new THREE.CylinderGeometry(0.05, 0.085, HEIGHT, 10).translate(0, HEIGHT / 2, 0), grey),
    painted(new THREE.CylinderGeometry(0.12, 0.13, 0.5, 10).translate(0, 0.25, 0), grey),
    painted(new THREE.CylinderGeometry(0.035, 0.04, ARM, 8).rotateZ(Math.PI / 2 - 0.12).translate(-ARM / 2, HEIGHT + 0.07, 0), grey),
    painted(new THREE.BoxGeometry(0.72, 0.09, 0.24).translate(-ARM - 0.2, HEIGHT + 0.15, 0), grey),
  ])!;
}

/** Lower lamps without an arm, for parks and squares */
const PARK_HEIGHT = 3.7;
/** So many metres behind the kerb, a lamp no longer belongs to the road. */
const AT_ROAD = 7;
/** Metres around a mapped lamp in which the same street needs no other one */
const LIT = 45;

function parkPole() {
  const dark = '#33393c';
  return mergeGeometries([
    painted(new THREE.CylinderGeometry(0.04, 0.06, PARK_HEIGHT, 10).translate(0, PARK_HEIGHT / 2, 0), dark),
    painted(new THREE.CylinderGeometry(0.09, 0.11, 0.5, 10).translate(0, 0.25, 0), dark),
    painted(new THREE.CylinderGeometry(0.06, 0.3, 0.12, 14).translate(0, PARK_HEIGHT + 0.44, 0), dark),
    painted(new THREE.CylinderGeometry(0.17, 0.08, 0.06, 12).translate(0, PARK_HEIGHT + 0.02, 0), dark),
  ])!;
}

export interface MappedLamp extends Point {
  /** Turns the arm to the road */
  yaw: number;
  road: Road;
  isAtRoad: boolean;
}

/** The real lamps of a square and those just outside of it, all beside the carriageway */
export function mappedLamps(part: Part): MappedLamp[] {
  const { town } = part;
  if (!town.life || !part.square || !town.squares) return [];
  const room = roomOf(part);
  return inSquare(part, town.life.near('lamps', middleOf(part), town.squares.size / 2 + LIT), LIT).flatMap((lamp) => {
    const at = room.settle(lamp, 0.12);
    if (!at) return [];
    room.take(at, 0.15);
    const { road, kerb, yaw } = roadBeside(town, at);
    return [{ ...at, road, yaw: yaw + Math.PI / 2, isAtRoad: kerb < AT_ROAD }];
  });
}

/** Has the map lamps on this stretch? It does not know all of them, so the other streets keep the invented ones. */
export const isLit = (lamps: readonly MappedLamp[], road: Road, p: Point) =>
  lamps.some((l) => l.isAtRoad && Math.hypot(l.x - p.x, l.z - p.z) < LIT && (l.road === road || (!!road.name && l.road.name === road.name)));

/** Street lamps. Returns the places of their light. */
export function addStreetLamps(scene: THREE.Object3D, part: Part, sites?: Site[]) {
  const poles: THREE.Matrix4[] = [];
  const pools: THREE.Matrix4[] = [];
  const heads: THREE.Vector3[] = [];
  const parkPoles: THREE.Matrix4[] = [];
  const { town } = part;
  const mapped = mappedLamps(part);
  for (const lamp of inSquare(part, mapped)) {
    const place = new THREE.Matrix4().makeRotationY(lamp.yaw).setPosition(lamp.x, 0.1, lamp.z);
    const head = lamp.isAtRoad ? beside(lamp, lamp.yaw, -ARM - 0.2, 0) : lamp;
    (lamp.isAtRoad ? poles : parkPoles).push(place);
    heads.push(new THREE.Vector3(head.x, lamp.isAtRoad ? HEIGHT + 0.15 : PARK_HEIGHT + 0.3, head.z));
    const size = lamp.isAtRoad ? 1 : 0.6;
    // Behind the kerb, the ground is higher.
    pools.push(new THREE.Matrix4().makeRotationY(lamp.yaw).scale(new THREE.Vector3(size, 1, size)).setPosition(head.x, lamp.isAtRoad ? 0.03 : 0.17, head.z));
  }
  for (const { x, z, yaw } of sites?.filter(p => p.kind === 'lamp') ?? []) {
    const rotation = yaw + Math.PI/2;
    poles.push(new THREE.Matrix4().makeRotationY(rotation).setPosition(x, .1, z));
    const head = new THREE.Vector3(x + Math.sin(yaw)*(ARM+.2), HEIGHT+.15, z + Math.cos(yaw)*(ARM+.2));
    heads.push(head);
    pools.push(new THREE.Matrix4().setPosition(head.x, .03, head.z));
  }
  // A long road has lamps in several squares: each square puts up its own.
  for (const link of part.roads.flatMap((road) => road.links)) {
    const at = (along: number, right: number) => link.path.beside(link.path.length + along, right);
    const isHere = (before: number) => {
      const along = link.path.length - before;
      return !part.owns || part.owns(link.road, link === link.road.links[0] ? along : before);
    };
    const metres: number[] = [];
    // One lamp for each 40 metres
    for (let m = 35; m === 35 ? hasRoom(link, m) : hasRoom(link, m + 25); m += 40) if (isBeforeRing(link, m)) metres.push(m);
    // At junctions, one lamp on every second corner is enough.
    if (Math.abs(Math.cos(link.arrival.heading)) > 0.7) metres.push(link.to.reach - 0.4);
    for (const before of metres) {
      if (!isHere(before)) continue;
      const p = at(-before, link.road.half + 0.65);
      if (isLit(mapped, link.road, p)) continue;
      if (town.life) roomOf(part).take(p, 0.15);
      // Keep fallback lighting where the source has gaps, including across tile boundaries.
      if (sites && !town.life && part.town.details && [...part.town.details.amenities.near(p, 22)].some(q =>
        q.kind === 'lamp' && Math.hypot(q.x-p.x, q.z-p.z) < 22)) continue;
      const turned = () => new THREE.Matrix4().makeRotationY(-p.heading);
      poles.push(turned().setPosition(p.x, 0.1, p.z));
      const head = at(-before, link.road.half + 0.65 - ARM - 0.2);
      heads.push(new THREE.Vector3(head.x, HEIGHT + 0.15, head.z));
      pools.push(turned().setPosition(head.x, 0.03, head.z));
    }
  }
  const posts = instanced(onceShape('lamp pole', pole), once('lamp pole material', () => matt('#ffffff', { vertexColors: true, roughness: 0.5, metalness: 0.5 })), poles);
  scene.add(posts);

  const glow = once('lamp glow', () => {
    const material = new THREE.MeshBasicNodeMaterial();
    material.colorNode = color('#ffd59a').mul(LIVE.lamps.mul(3.2).add(0.25));
    return material;
  });
  const glass = onceShape('lamp glass', () => new THREE.BoxGeometry(0.6, 0.03, 0.19).translate(-ARM - 0.2, HEIGHT + 0.1, 0));
  const glasses = instanced(glass, glow, poles, false);
  scene.add(glasses);
  // A lamp shakes with its light when a car hits it.
  if (part.objects && poles.length) roadsideInstances(part.objects, 'post', poles, [[posts, poles], [glasses, poles]]);
  addSolids(part.objects, parkPoles.map((m) => ({ x: m.elements[12], z: m.elements[14] })), 0.08);
  if (parkPoles.length) {
    scene.add(instanced(onceShape('park lamp pole', parkPole), once('lamp pole material', () => matt('#ffffff', { vertexColors: true, roughness: 0.5, metalness: 0.5 })), parkPoles));
    scene.add(instanced(onceShape('park lamp glass', () => new THREE.CylinderGeometry(0.22, 0.14, 0.34, 14).translate(0, PARK_HEIGHT + 0.22, 0)), glow, parkPoles, false));
  }

  const light = once('lamp light', () => {
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const falloff = float(1).sub(positionLocal.xz.length().div(9)).max(0);
    material.colorNode = color('#ffb868').mul(falloff.mul(falloff)).mul(LIVE.lamps).mul(0.12);
    return material;
  });
  const spots = instanced(onceShape('lamp spot', () => new THREE.CircleGeometry(9, 28).rotateX(-Math.PI / 2)), light, pools, false);
  spots.renderOrder = 2;
  spots.layers.set(LAYER.night);
  scene.add(spots);
  return heads;
}

/** Real light for the nearest lamps. Returns a function that brings it to a point; `heads` are all lamps that are there now. */
export function addLampLight(scene: THREE.Scene) {
  // The lights always exist, also by day with no strength: a new number of lights would stop the picture for a moment.
  const lights = Array.from({ length: REAL_LIGHTS }, () => {
    const l = new THREE.PointLight('#ffc27a', 0, 26, 1.7);
    scene.add(l);
    return l;
  });
  return (heads: readonly THREE.Vector3[], x: number, z: number) => {
    const near = heads
      .filter((head) => Math.abs(head.x - x) < 60 && Math.abs(head.z - z) < 60)
      .map((head) => ({ head, far: Math.hypot(head.x - x, head.z - z) }))
      .sort((a, b) => a.far - b.far)
      .slice(0, REAL_LIGHTS);
    lights.slice(near.length).forEach((l) => (l.intensity = 0));
    near.forEach(({ head, far }, n) => {
      lights[n].position.copy(head).setY(head.y - 0.25);
      // Lights fade before they jump to another lamp.
      lights[n].intensity = 55 * LIVE.lamps.value * Math.min(1, Math.max(0, (52 - far) / 14));
    });
  };
}
