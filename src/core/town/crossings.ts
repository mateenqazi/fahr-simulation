import { sizeOf, type Vehicle } from '../car/geometry';
import { angleBetween, type Point } from './geometry';
import { HALF_ROAD, type Road } from './network';
import type { Town } from './Town';

/** A place on the centre line of a road, with two directions of length 1 */
export interface RoadPlace extends Point {
  /** Over the road, to its southern or eastern side */
  across: Point;
  /** In the direction of the road */
  along: Point;
}

/** A zebra crossing. */
export interface Crossing extends RoadPlace {
  road: Road;
  /** Metres along the centre line of the road */
  metres: number;
}

/** How long the zebra is in the direction of the road. */
export const ZEBRA = 4;
/** Drivers look out for a zebra from this distance in metres. */
const VIEW = 50;

/** `across` does not depend on the direction in which the road is drawn. */
export function placeOn(road: Road, metres: number): RoadPlace {
  const { x, z } = road.path.pose(metres);
  const next = road.path.pose(metres + 1);
  const along = { x: next.x - x, z: next.z - z };
  const right = { x: -along.z, z: along.x };
  const across = right.x + right.z > 0 ? right : { x: -right.x, z: -right.z };
  return { x, z, across, along };
}

export const crossingOn = (road: Road, metres: number): Crossing => ({ road, metres, ...placeOn(road, metres) });

export interface CrossingAhead {
  crossing: Crossing;
  /** Metres from the front bumper to the zebra; negative while the car is on it. */
  distance: number;
}

/** The zebra crossing in front of a car or below it, on the same road. */
export function crossingAhead(car: Vehicle, town: Town): CrossingAhead | null {
  const reach = (ZEBRA + sizeOf(car).length) / 2;
  for (const crossing of town.crossings) {
    if ((crossing.x - car.x) ** 2 + (crossing.z - car.z) ** 2 > (VIEW + HALF_ROAD) ** 2) continue;
    const { path } = crossing.road;
    const place = path.project(car);
    if (place.far > HALF_ROAD) continue;
    const change = Math.abs(angleBetween(path.pose(place.along).heading, car.heading));
    const sideways = change > Math.PI / 4 && change < (Math.PI * 3) / 4;
    if (sideways) continue;
    const ahead = (crossing.metres - place.along) * (change < Math.PI / 2 ? 1 : -1);
    if (ahead > VIEW || ahead < -reach) continue;
    return { crossing, distance: ahead - reach };
  }
  return null;
}
