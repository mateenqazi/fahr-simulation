import * as THREE from 'three/webgpu';
import { HALF_ROAD, lightState, type Arrival, type Light, type Town } from '../../core/town';
import { matt } from '../materials';
import { eachApproach } from './approaches';

type Lamps = { arrival: Arrival; lamps: THREE.Mesh[] };
const LAMP_ON = ['#ff2a1f', '#ffb000', '#19e36b'].map((color) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.2) }));
const LAMP_OFF = ['#3a1210', '#3a2c0c', '#0c3019'].map((color) => new THREE.MeshBasicMaterial({ color }));
const SHOWS: Record<Light, boolean[]> = {
  red: [true, false, false],
  redyellow: [true, true, false],
  yellow: [false, true, false],
  green: [false, false, true],
};

/** Returns a function that switches the lamps for a moment in time. */
export function addTrafficLights(scene: THREE.Scene, town: Town) {
  const list: Lamps[] = [];
  const dark = matt('#24282b', { roughness: 0.6, side: THREE.DoubleSide });
  eachApproach(town, ({ arrival, to, closed }, at) => {
    if (arrival.control !== 'light' || closed) return;
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.4, 10).translate(0, 1.7, 0), dark);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1, 0.25), dark);
    box.position.set(0, 2.75, 0.1);
    pole.castShadow = box.castShadow = true;
    g.add(pole, box);
    const lamps = [0, 1, 2].map((n) => {
      const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.12, 20), LAMP_OFF[n]);
      lamp.position.set(0, 3.07 - n * 0.32, 0.235);
      const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.2, 16, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2), dark);
      visor.position.set(0, 3.07 - n * 0.32, 0.32);
      g.add(lamp, visor);
      return lamp;
    });
    const { x, z, heading } = at(-to.reach + 0.3, HALF_ROAD + 0.75);
    g.position.set(x, 0, z);
    g.rotation.y = -heading;
    scene.add(g);
    list.push({ arrival, lamps });
  });
  return (time: number) => {
    for (const l of list) {
      const shows = SHOWS[lightState(l.arrival, time)];
      l.lamps.forEach((lamp, n) => (lamp.material = shows[n] ? LAMP_ON[n] : LAMP_OFF[n]));
    }
  };
}
