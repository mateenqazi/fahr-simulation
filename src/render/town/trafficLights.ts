import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { isAllowed, lightState, type Arrival, type Light } from '../../core/town';
import { instanced } from '../geometry';
import { matt } from '../materials';
import { once, onceShape } from '../once';
import { eachApproach } from './approaches';
import { roadsideInstances } from './roadside';
import type { Part } from './part';

export const LAMP_ON = ['#ff2a1f', '#ffb000', '#19e36b'].map((color) => new THREE.Color(color).multiplyScalar(2.2));
export const LAMP_OFF = ['#3a1210', '#3a2c0c', '#0c3019'].map((color) => new THREE.Color(color));
export const SHOWS: Record<Light, boolean[]> = {
  red: [true, false, false],
  redyellow: [true, true, false],
  yellow: [false, true, false],
  green: [false, false, true],
};

export const poleAndBox = () => {
  const visors = [0, 1, 2].map((n) =>
    new THREE.CylinderGeometry(0.145, 0.145, 0.2, 16, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, 3.07 - n * 0.32, 0.32));
  return mergeGeometries([new THREE.CylinderGeometry(0.06, 0.06, 3.4, 10).translate(0, 1.7, 0), new THREE.BoxGeometry(0.36, 1, 0.25).translate(0, 2.75, 0.1), ...visors])!;
};

/** Returns a function that switches the lamps for a moment in time. */
export function addTrafficLights(scene: THREE.Object3D, part: Part) {
  const arrivals: Arrival[] = [];
  const places: THREE.Matrix4[] = [];
  const lampPlaces: THREE.Matrix4[] = [];
  eachApproach(part, (link, at) => {
    const { arrival, to, road } = link;
    if (arrival.control !== 'light' || !isAllowed(link)) return;
    // Signal nodes often mark a stop line in the lane. Keep the pole at the kerb
    // and use only the longitudinal correction on the same approach.
    const nominal = at(-to.reach + 0.3, road.half + 0.75);
    let shift = 0, nearest = 5;
    for (const point of part.town.details?.signals.near(nominal, 5) ?? []) {
      const dx = point.x - nominal.x, dz = point.z - nominal.z;
      const along = dx * Math.sin(nominal.heading) - dz * Math.cos(nominal.heading);
      const distance = Math.hypot(dx, dz);
      if (distance >= nearest || along > 0.4 || along < -2.5) continue;
      nearest = distance;
      shift = along;
    }
    const { x, z, heading } = at(-to.reach + 0.3 + shift, road.half + 0.75);
    const place = new THREE.Matrix4().makeRotationY(-heading).setPosition(x, 0, z);
    places.push(place);
    for (let n = 0; n < 3; n++) lampPlaces.push(place.clone().multiply(new THREE.Matrix4().makeTranslation(0, 3.07 - n * 0.32, 0.235)));
    arrivals.push(arrival);
  });
  if (!arrivals.length) return () => {};
  const poles = instanced(onceShape('light pole', poleAndBox), once('light pole material', () => matt('#24282b', { roughness: 0.6, side: THREE.DoubleSide })), places);
  const lamps = instanced(onceShape('lamp', () => new THREE.CircleGeometry(0.12, 20)), once('lamp colour', () => new THREE.MeshBasicMaterial()), lampPlaces, false);
  scene.add(poles, lamps);
  if (part.objects) roadsideInstances(part.objects, 'signal', places, [[poles, places], [lamps, lampPlaces]]);
  const shown: (Light | null)[] = arrivals.map(() => null);
  return (time: number) => {
    arrivals.forEach((arrival, k) => {
      const light = lightState(arrival, time);
      if (light === shown[k]) return;
      shown[k] = light;
      SHOWS[light].forEach((on, n) => lamps.setColorAt(k * 3 + n, (on ? LAMP_ON : LAMP_OFF)[n]));
      lamps.instanceColor!.needsUpdate = true;
    });
  };
}
