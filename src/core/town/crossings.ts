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
  /** Direction in which the car will drive over it */
  heading: number;
  /** Is it on the road into which the car goes at the junction? */
  isBehindTurn: boolean;
}

/** Metres to a crossing on the road where the car is now */
export function metresOnRoad({ road: { path, half }, metres }: Crossing, car: Vehicle) {
  const place = path.project(car);
  if (place.far > half) return null;
  const change = Math.abs(angleBetween(path.pose(place.along).heading, car.heading));
  const sideways = change > Math.PI / 4 && change < (Math.PI * 3) / 4;
  return sideways ? null : { metres: (metres - place.along) * (change < Math.PI / 2 ? 1 : -1), heading: car.heading };
}

/** Metres to a crossing on the road into which the car will turn */
function metresBehindTurn({ road, metres }: Crossing, { onto }: Vehicle) {
  if (onto?.link.road !== road) return null;
  const { link } = onto;
  const along = link === road.links[0] ? metres : road.path.length - metres;
  return { metres: onto.metres + along - link.from.reach, heading: link.path.pose(along).heading };
}

/**
 * The zebra crossing in front of a car or below it. A car in the traffic also sees the one behind its next turn. With
 * `withFords`, crossings between broken lines count, too.
 */
export const crossingAhead = (car: Vehicle, town: Town, withFords = false): CrossingAhead | null => crossingsAhead(car, town, withFords)[0] ?? null;

/** All of them up to the view of a driver, the nearest first. Whoever turns has one before the junction and one behind the turn. */
export function crossingsAhead(car: Vehicle, town: Town, withFords = false): CrossingAhead[] {
  const reach = (ZEBRA + sizeOf(car).length) / 2;
  const found: CrossingAhead[] = [];
  for (const crossing of withFords ? town.walkwaysNear(car, VIEW + HALF_ROAD) : town.crossingsNear(car, VIEW + HALF_ROAD)) {
    if ((crossing.x - car.x) ** 2 + (crossing.z - car.z) ** 2 > (VIEW + HALF_ROAD) ** 2) continue;
    const ahead = metresOnRoad(crossing, car) ?? metresBehindTurn(crossing, car);
    if (!ahead || ahead.metres > VIEW || ahead.metres < -reach) continue;
    found.push({ crossing, distance: ahead.metres - reach, heading: ahead.heading, isBehindTurn: car.onto?.link.road === crossing.road });
  }
  return found.sort((a, b) => a.distance - b.distance);
}
