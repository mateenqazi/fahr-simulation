import { sizeOf, type Vehicle } from '../car/geometry';
import { DIRS, HALF_ROAD, SPACING, turnDir, type Dir } from './grid';

/** A zebra crossing in the middle between two junctions. */
export interface Crossing {
  x: number;
  z: number;
  /** Does the road run from north to south? */
  vertical: boolean;
}

/** How long the zebra is in the direction of the road. */
export const ZEBRA = 4;

/** `line` is the number of the road, `part` the piece of it between two junctions. */
const crossing = (vertical: boolean, line: number, part: number): Crossing => {
  const middle = (part + 0.5) * SPACING;
  return { vertical, x: vertical ? line * SPACING : middle, z: vertical ? middle : line * SPACING };
};

export const CROSSINGS: readonly Crossing[] = [
  crossing(true, 1, 0),
  crossing(true, 1, 1),
  crossing(true, 2, 2),
  crossing(true, 3, 1),
  crossing(false, 0, 1),
  crossing(false, 1, 2),
  crossing(false, 2, 0),
  crossing(false, 2, 1),
];

export interface CrossingAhead {
  crossing: Crossing;
  heading: Dir;
  /** Metres from the front bumper to the zebra; negative while the car is on it. */
  distance: number;
}

/** The zebra crossing in front of a car or below it, on the same piece of road. */
export function crossingAhead(car: Vehicle): CrossingAhead | null {
  const heading = turnDir(Math.round(car.heading / (Math.PI / 2)), 0);
  const d = DIRS[heading];
  const reach = (ZEBRA + sizeOf(car).length) / 2;
  for (const crossing of CROSSINGS) {
    if (crossing.vertical !== (heading % 2 === 0)) continue;
    const dx = crossing.x - car.x;
    const dz = crossing.z - car.z;
    const beside = Math.abs(crossing.vertical ? dx : dz);
    const ahead = dx * d.x + dz * d.z;
    if (beside > HALF_ROAD || ahead > SPACING / 2 || ahead < -reach) continue;
    return { crossing, heading, distance: ahead - reach };
  }
  return null;
}
