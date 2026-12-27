import type * as THREE from 'three/webgpu';
import type { Damage } from '../core/car/damage';
import type { TrafficCar } from '../core/traffic';
import { isSpecial, SPECIAL_MODELS, type SpecialModel } from '../core/car';
import { buildBody } from './car/body';
import { buildSpecial } from './hazards/vehicles';
import { LIVE } from './conditions';
import type { CarLevels } from './models/carModel';

const COLORS = ['#8f1f1b', '#27466e', '#767d83', '#1c2024', '#e4e4df', '#d5d8da', '#2f4a3a', '#ecebe5', '#5d3a2e', '#c08f2a'];
const BLINK_PERIOD = 0.7;

/** Draws the other cars. The models stay and are used again for the next drive. */
export function buildTraffic(scene: THREE.Scene, models: CarLevels) {
  const bodies = new Map<string, { body: Pick<ReturnType<typeof buildBody>, 'group' | 'update'> & { damage?: ReturnType<typeof buildBody>['damage'] }; rolled: number }>();
  const bodyFor = (car: TrafficCar, n: number) => {
    // With special vehicles, the n-th car may be something else in the next drive.
    const key = `${n} ${car.model}`;
    let known = bodies.get(key);
    if (!known) {
      const { model } = car;
      bodies.set(key, (known = { body: isSpecial(model) ? buildSpecial(model, models, n) : buildBody(models[model], COLORS[n % COLORS.length]), rolled: 0 }));
      scene.add(known.body.group);
    }
    return known;
  };
  /** Builds one vehicle of each special kind, so that the graphics card knows its materials before the drive. */
  const warm = () => {
    const all = (Object.keys(SPECIAL_MODELS) as SpecialModel[]).map((model) => buildSpecial(model, models, 0).group);
    scene.add(...all);
    return () => scene.remove(...all);
  };
  /** Shows the cars where they were `behind` seconds ago, at the same moment as the car of the player. Somebody else draws the `star`. */
  const show = (cars: readonly TrafficCar[], time: number, dt: number, behind = 0, star: TrafficCar | null = null, damage?: Damage) => {
    for (const { body } of bodies.values()) body.group.visible = false;
    cars.forEach((car, n) => {
      // The n-th car of each drive is the same model, see FLEET.
      const shown = bodyFor(car, n);
      shown.body.damage?.(damage?.get(car));
      const { group, update } = shown.body;
      const { x, z, heading } = car.ahead(-car.speed * behind);
      group.visible = car !== star;
      group.position.set(x, 0, z);
      group.rotation.y = -heading;
      shown.rolled += car.speed * dt;
      // Each car blinks at its own moment.
      const blink = (time + n * 0.13) % BLINK_PERIOD < BLINK_PERIOD / 2;
      update(car.steer, shown.rolled, { braking: car.braking, signal: car.signal, blink, head: LIVE.lamps.value > 0, hazard: car.hasHazardLights });
    });
  };
  return Object.assign(show, { warm });
}
