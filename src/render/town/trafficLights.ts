import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { isAllowed, lightState, signalPole, type Arrival, type Light } from '../../core/town';
import { instanced } from '../geometry';
import { matt } from '../materials';
import { once, onceShape } from '../once';
import { eachApproach } from './approaches';
import { roadsideInstances } from './roadside';
import type { Part } from './part';

/** Stronger ones would become pale in the picture: red has to stay red. */
export const LAMP_ON = ['#ff2a1f', '#ffb000', '#19e36b'].map((color) => new THREE.Color(color).multiplyScalar(0.85));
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
  eachApproach(part, (link) => {
    const { arrival } = link;
    if (arrival.control !== 'light' || !isAllowed(link)) return;
    const { x, z, heading } = signalPole(link, part.town);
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
