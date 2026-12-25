import type * as THREE from 'three/webgpu';
import type { TrafficCar } from '../core/traffic';
import { buildBody } from './car/body';
import { LIVE } from './conditions';
import type { CarLevels } from './models/carModel';

const COLORS = ['#8f1f1b', '#27466e', '#767d83', '#1c2024', '#e4e4df', '#d5d8da', '#2f4a3a', '#ecebe5', '#5d3a2e', '#c08f2a'];
const BLINK_PERIOD = 0.7;

/** Draws the other cars. The models stay and are used again for the next drive. */
export function buildTraffic(scene: THREE.Scene, models: CarLevels) {
  const bodies: { body: ReturnType<typeof buildBody>; rolled: number }[] = [];
  const bodyFor = (car: TrafficCar, n: number) => {
    if (!bodies[n]) {
      bodies[n] = { body: buildBody(models[car.model], COLORS[n % COLORS.length]), rolled: 0 };
      scene.add(bodies[n].body.group);
    }
    return bodies[n];
  };
  /** Shows the cars where they were `behind` seconds ago, at the same moment as the car of the player. */
  return (cars: readonly TrafficCar[], time: number, dt: number, behind = 0) => {
    cars.forEach((car, n) => {
      // The n-th car of each drive is the same model, see FLEET.
      const shown = bodyFor(car, n);
      const { group, update } = shown.body;
      const { x, z, heading } = car.ahead(-car.speed * behind);
      group.position.set(x, 0, z);
      group.rotation.y = -heading;
      shown.rolled += car.speed * dt;
      // Each car blinks at its own moment.
      const blink = (time + n * 0.13) % BLINK_PERIOD < BLINK_PERIOD / 2;
      update(car.steer, shown.rolled, { braking: car.braking, signal: car.signal, blink, head: LIVE.lamps.value > 0 });
    });
    bodies.forEach(({ body }, n) => (body.group.visible = n < cars.length));
  };
}
