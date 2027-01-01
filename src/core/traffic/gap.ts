import { CAR, forward, sizeOf, type Size, type Vehicle } from '../car';
import type { Point } from '../town';

const LOOK_AHEAD = 40;
const STEP = 1.5;
/** Free space between two cars side by side */
const BESIDE = 0.35;
/** The same at the front or rear corner of a car that stands across the way, for example in a turn before people who cross */
const AT_CORNER = 0.1;

export interface Obstacle {
  /** Free metres in front of the bumper. */
  gap: number;
  /** How fast the obstacle moves away. */
  speed: number;
  vehicle: Vehicle;
}

/** Asked for many places of each car: what does not change is calculated once. */
function covering(v: Vehicle, atEnds: number, atSides: number): (p: Point & { heading: number }) => boolean {
  if (v.parts) {
    const all = v.parts.map((part) => covering(part, atEnds, atSides));
    return (p) => all.some((isBelow) => isBelow(p));
  }
  const f = forward(v.heading);
  const { length, width } = sizeOf(v);
  const [long, wide] = [length / 2, width / 2 + atSides];
  return ({ x, z, heading }: Point & { heading: number }) => {
    const dx = x - v.x, dz = z - v.z;
    if (Math.abs(dz * f.x - dx * f.z) >= wide) return false;
    const ahead = Math.abs(dx * f.x + dz * f.z);
    return ahead < long || (ahead < long + atEnds && ahead < long + atEnds * Math.abs(Math.sin(v.heading - heading)));
  };
}

/** The first car on the way, up to `look` metres ahead. `way` gives the place after a number of metres from the middle of the own car. */
export function obstacleAhead(
  way: (metres: number) => Point & { heading: number }, others: Vehicle[], own: Size = CAR, beside = BESIDE, look = LOOK_AHEAD,
): Obstacle | null {
  const here = way(0);
  const near: { vehicle: Vehicle; isBelow: ReturnType<typeof covering> }[] = [];
  for (const vehicle of others) {
    const dx = vehicle.x - here.x, dz = vehicle.z - here.z;
    const reach = look + sizeOf(vehicle).length;
    if (dx * dx + dz * dz >= reach * reach) continue;
    // The more a car stands across the way, the more of the own width its ends touch.
    near.push({ vehicle, isBelow: covering(vehicle, own.width / 2 + AT_CORNER, own.width / 2 + beside) });
  }
  if (!near.length) return null;
  for (let s = 1; s < look; s += STEP) {
    const p = way(s);
    // Far away, only those count who are in the same lane. Somebody who crosses will be gone.
    let found;
    for (const candidate of near) {
      if (!candidate.isBelow(p) || (s >= LOOK_AHEAD && Math.cos(candidate.vehicle.heading - p.heading) <= .7)) continue;
      found = candidate;
      break;
    }
    if (!found) continue;
    const { vehicle, isBelow } = found;
    // The exact place between two steps: a gap that jumps would make the car behind brake in jerks.
    let [free, taken] = [Math.max(0, s - STEP), s];
    for (let k = 0; k < 12; k++) {
      const middle = (free + taken) / 2;
      if (isBelow(way(middle))) taken = middle;
      else free = middle;
    }
    return { gap: taken - own.length / 2, speed: Math.max(0, vehicle.speed * Math.cos(vehicle.heading - p.heading)), vehicle };
  }
  return null;
}
