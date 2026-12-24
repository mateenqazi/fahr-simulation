import { CAR, forward, type Vehicle } from '../car';
import type { Point } from '../town';

const LOOK_AHEAD = 40;
const STEP = 1.5;
const BESIDE = CAR.width + 0.35;

export interface Obstacle {
  /** Free metres in front of the bumper. */
  gap: number;
  /** How fast the obstacle moves away. */
  speed: number;
  vehicle: Vehicle;
}

const isOn = (p: Point, v: Vehicle) => {
  const f = forward(v.heading);
  const dx = p.x - v.x;
  const dz = p.z - v.z;
  return Math.abs(dx * f.x + dz * f.z) < CAR.length / 2 && Math.abs(dz * f.x - dx * f.z) < BESIDE;
};

/** The first car on the way. `way` gives the place after a number of metres from the middle of the own car. */
export function obstacleAhead(way: (metres: number) => Point & { heading: number }, others: Vehicle[]): Obstacle | null {
  const here = way(0);
  const near = others.filter((v) => Math.hypot(v.x - here.x, v.z - here.z) < LOOK_AHEAD + CAR.length);
  if (!near.length) return null;
  for (let s = 1; s < LOOK_AHEAD; s += STEP) {
    const p = way(s);
    const vehicle = near.find((v) => isOn(p, v));
    if (vehicle)
      return { gap: s - CAR.length / 2, speed: Math.max(0, vehicle.speed * Math.cos(vehicle.heading - p.heading)), vehicle };
  }
  return null;
}
