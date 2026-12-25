import { sizeOf, type Vehicle } from '../car';
import { angleBetween, laneAt, type LaneNumber, type Link } from '../town';

/** Cars farther away than this do not matter for a change of the lane. */
const NEAR = 90;
/** Metres between two cars in the same lane that nobody may cut off */
const LEAST_GAP = 3;

interface Neighbour {
  vehicle: Vehicle;
  isBehind: boolean;
  /** Free metres between the two cars; negative when they are side by side */
  gap: number;
  /** How fast this gap becomes smaller, in m/s; 0 when it grows */
  closing: number;
}

/** The cars in one lane of a road, seen by a car on the same road */
export function neighboursIn(car: Vehicle, link: Link, lane: LaneNumber, others: readonly Vehicle[]): Neighbour[] {
  const me = link.path.project(car).along;
  return others.flatMap((vehicle) => {
    if (Math.abs(vehicle.x - car.x) > NEAR || Math.abs(vehicle.z - car.z) > NEAR) return [];
    const there = link.path.project(vehicle);
    if (there.along < 0 || there.along > link.path.length || laneAt(link, there.right) !== lane || there.far > link.road.half) return [];
    if (Math.cos(angleBetween(link.path.pose(there.along).heading, vehicle.heading)) < 0.5) return [];
    const isBehind = there.along < me;
    return [{
      vehicle, isBehind,
      gap: Math.abs(there.along - me) - (sizeOf(vehicle).length + sizeOf(car).length) / 2,
      closing: Math.max(0, isBehind ? vehicle.speed - car.speed : car.speed - vehicle.speed),
    }];
  });
}

/** Can a car change into this lane, without making others brake hard? With `spare`, a careful driver asks for more room. */
export const laneIsFree = (car: Vehicle, link: Link, lane: LaneNumber, others: readonly Vehicle[], spare = 0) =>
  // The one behind must have time, whoever that is.
  neighboursIn(car, link, lane, others).every(({ gap, closing }) => gap > LEAST_GAP + spare + closing * (1.2 + spare * 0.15));
