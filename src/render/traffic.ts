import * as THREE from 'three';
import type { TrafficCar } from '../core/traffic';
import { buildBody } from './car/body';

const COLORS = ['#c9ccce', '#23272b', '#a3231f', '#e9e7e0', '#3f5a46', '#7d8489', '#d2a63c', '#31507a'];

const BLINK_PERIOD = 0.7;

/** Draws the other cars. The models stay and are used again for the next drive. */
export function buildTraffic(scene: THREE.Scene) {
  const bodies: ReturnType<typeof buildBody>[] = [];
  const bodyFor = (n: number) => {
    if (!bodies[n]) {
      const color = COLORS[n % COLORS.length];
      bodies[n] = buildBody(new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.25 }));
      scene.add(bodies[n].group);
    }
    return bodies[n];
  };
  return (cars: readonly TrafficCar[], time: number) => {
    cars.forEach((car, n) => {
      const { group, update } = bodyFor(n);
      group.position.set(car.x, 0, car.z);
      group.rotation.y = -car.heading;
      // Each car blinks at its own moment.
      const blink = (time + n * 0.13) % BLINK_PERIOD < BLINK_PERIOD / 2;
      update(0, { braking: car.braking, signal: car.signal, blink });
    });
    bodies.forEach((body, n) => (body.group.visible = n < cars.length));
  };
}
