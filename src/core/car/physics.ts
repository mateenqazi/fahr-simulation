import { hitsBuilding } from '../town';
import { CAR, corners, forward, type CarState } from './geometry';

export interface Pedals {
  throttle: number;
  brake: number;
  /** -1 left to 1 right */
  steer: number;
}

/** Largest steering angle at this speed. Fast cars cannot turn sharply. */
export const maxSteer = (speed: number) => Math.min(0.6, Math.atan((CAR.wheelbase * 5) / Math.max(1, speed * speed)));

const approach = (value: number, target: number, step: number) =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

/** Moves the car. Returns true when it has hit a house. */
export function stepCar(car: CarState, pedals: Pedals, dt: number) {
  const target = pedals.steer * maxSteer(car.speed);
  car.steer = approach(car.steer, target, dt * (pedals.steer ? 0.9 : 1.6));

  const sign = car.reverse ? -1 : 1;
  const top = car.reverse ? 6 : 42;
  let v = Math.max(0, car.speed * sign);
  v += pedals.throttle * 3.4 * Math.max(0, 1 - v / top) * dt;
  v = Math.max(0, v - (pedals.brake * 8 + 0.25 + 0.0009 * v * v) * dt);
  car.speed = v * sign;

  const before = { x: car.x, z: car.z, heading: car.heading };
  car.heading += (car.speed / CAR.wheelbase) * Math.tan(car.steer) * dt;
  const f = forward(car.heading);
  car.x += f.x * car.speed * dt;
  car.z += f.z * car.speed * dt;
  if (corners(car).some((p) => hitsBuilding(p.x, p.z))) {
    Object.assign(car, before, { speed: 0 });
    return true;
  }
  return false;
}
