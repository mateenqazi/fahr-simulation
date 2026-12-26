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

/** The first car on the way, up to `look` metres ahead. `way` gives the place after a number of metres from the middle of the own car. */
export function obstacleAhead(
  way: (metres: number) => Point & { heading: number }, others: Vehicle[], own: Size = CAR, beside = BESIDE, look = LOOK_AHEAD,
): Obstacle | null {
  const here = way(0);
  const near = others
    .filter((v) => Math.hypot(v.x - here.x, v.z - here.z) < look + sizeOf(v).length)
    .map((v) => ({ vehicle: v, isBelow: area(v, 0, own.width / 2 + beside) }));
  if (!near.length) return null;
  for (let s = 1; s < look; s += STEP) {
    const p = way(s);
    // Far away, only those count who are in the same lane. Somebody who crosses will be gone.
    const found = near.find((v) => v.isBelow(p) && (s < LOOK_AHEAD || Math.cos(v.vehicle.heading - p.heading) > 0.7));
    if (!found) continue;
    const { vehicle, isBelow } = found;
    // The exact place between two steps: a gap that jumps would make the car behind brake in jerks.
    let [free, taken] = [Math.max(0, s - STEP), s];
    for (let k = 0; k < 5; k++) {
      const middle = (free + taken) / 2;
      if (isBelow(way(middle))) taken = middle;
      else free = middle;
    }
    return { gap: taken - own.length / 2, speed: Math.max(0, vehicle.speed * Math.cos(vehicle.heading - p.heading)), vehicle };
  }
  return null;
}
