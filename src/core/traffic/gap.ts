import { area, CAR, sizeOf, type Size, type Vehicle } from '../car';
import type { Point } from '../town';

const LOOK_AHEAD = 40;
const STEP = 1.5;
/** Free space between two cars side by side */
const BESIDE = 0.35;

export interface Obstacle {
  /** Free metres in front of the bumper. */
  gap: number;
  /** How fast the obstacle moves away. */
  speed: number;
  vehicle: Vehicle;
}

/** The first car on the way. `way` gives the place after a number of metres from the middle of the own car. */
export function obstacleAhead(
  way: (metres: number) => Point & { heading: number }, others: Vehicle[], own: Size = CAR, beside = BESIDE,
): Obstacle | null {
  const here = way(0);
  const near = others
    .filter((v) => Math.hypot(v.x - here.x, v.z - here.z) < LOOK_AHEAD + sizeOf(v).length)
    .map((v) => ({ vehicle: v, isBelow: area(v, 0, own.width / 2 + beside) }));
  if (!near.length) return null;
  for (let s = 1; s < LOOK_AHEAD; s += STEP) {
    const p = way(s);
    const vehicle = near.find((v) => v.isBelow(p))?.vehicle;
    if (vehicle)
      return { gap: s - own.length / 2, speed: Math.max(0, vehicle.speed * Math.cos(vehicle.heading - p.heading)), vehicle };
  }
  return null;
}
