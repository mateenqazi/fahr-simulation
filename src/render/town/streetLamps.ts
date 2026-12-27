import type { Site } from './amenities';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { color, float, positionLocal } from 'three/tsl';
import { LIVE } from '../conditions';
import { instanced, painted } from '../geometry';
import { matt } from '../materials';
import { once, onceShape } from '../once';
import { hasRoom, isBeforeRing } from './approaches';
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

/** Street lamps. Returns the places of their light. */
export function addStreetLamps(scene: THREE.Object3D, part: Part, sites: Site[] = []) {
  const poles: THREE.Matrix4[] = [];
  const pools: THREE.Matrix4[] = [];
  const heads: THREE.Vector3[] = [];
  const mapped = sites.filter(p => p.kind === 'lamp');
  for (const { x, z, yaw } of mapped) {
    const rotation = yaw + Math.PI/2;
    poles.push(new THREE.Matrix4().makeRotationY(rotation).setPosition(x, .1, z));
    const head = new THREE.Vector3(x + Math.sin(yaw)*(ARM+.2), HEIGHT+.15, z + Math.cos(yaw)*(ARM+.2));
    heads.push(head);
    pools.push(new THREE.Matrix4().setPosition(head.x, .03, head.z));
    part.objects?.push({ kind: 'fixture', x, z, radius: .09, tilt() {} });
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
      // Keep fallback lighting where the source has gaps, including across tile boundaries.
      if (part.town.details && [...part.town.details.amenities.near(p, 22)].some(q =>
        q.kind === 'lamp' && Math.hypot(q.x-p.x, q.z-p.z) < 22)) continue;
      const turned = () => new THREE.Matrix4().makeRotationY(-p.heading);
      poles.push(turned().setPosition(p.x, 0.1, p.z));
      const head = at(-before, link.road.half + 0.65 - ARM - 0.2);
      heads.push(new THREE.Vector3(head.x, HEIGHT + 0.15, head.z));
      pools.push(turned().setPosition(head.x, 0.03, head.z));
    }
  }
  scene.add(instanced(onceShape('lamp pole', pole), once('lamp pole material', () => matt('#ffffff', { vertexColors: true, roughness: 0.5, metalness: 0.5 })), poles));

  const glow = once('lamp glow', () => {
    const material = new THREE.MeshBasicNodeMaterial();
    material.colorNode = color('#ffd59a').mul(LIVE.lamps.mul(3.2).add(0.25));
    return material;
  });
  const glass = onceShape('lamp glass', () => new THREE.BoxGeometry(0.6, 0.03, 0.19).translate(-ARM - 0.2, HEIGHT + 0.1, 0));
  scene.add(instanced(glass, glow, poles, false));

  const light = once('lamp light', () => {
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const falloff = float(1).sub(positionLocal.xz.length().div(9)).max(0);
    material.colorNode = color('#ffb868').mul(falloff.mul(falloff)).mul(LIVE.lamps).mul(0.17);
    return material;
  });
  const spots = instanced(onceShape('lamp spot', () => new THREE.CircleGeometry(9, 28).rotateX(-Math.PI / 2)), light, pools, false);
  spots.renderOrder = 2;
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
