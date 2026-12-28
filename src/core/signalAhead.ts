import { CAR, carPoint, type CarState } from './car';
import { FORD_LINE, isAllowed, lightAhead, LINE_EDGE, metresOnRoad, signalPole, type Point, type Town } from './town';

/** A traffic light for this driver */
export interface SignalAhead extends Point {
  /** From the front of the car to the stop line; a little below 0 when the car stands on it */
  metres: number;
}

/** Metres that the car may stand over the line and still look at the light */
const OVER = 1;

/** The nearest traffic light on the way of the car, if its stop line is at most `view` metres away. Poles of crossings along a road count too. */
export function signalAhead(town: Town, car: CarState, view: number): SignalAhead | null {
  const front = carPoint(car, CAR.length / 2);
  const { link, along } = town.network.linkOf(front, car.heading);
  if (Math.cos(link.path.pose(along).heading - car.heading) < 0.7) return null;
  const ford = lightAhead(car, town.fords, 0, CAR.length, (f) => metresOnRoad(f, car)?.metres ?? null, view + 1);
  if (ford && ford.ford.road === link.road) {
    // The line is half a metre long, and its far edge lies at FORD_LINE.
    const metres = ford.distance - 0.5;
    const middle = link === link.road.links[0] ? ford.ford.metres : link.path.length - ford.ford.metres;
    if (metres > -OVER && metres <= view) return { ...link.path.beside(middle - FORD_LINE + 0.5, link.road.half + 0.75), metres };
  }
  const metres = link.path.length - link.to.reach - LINE_EDGE - along;
  if (link.arrival.control !== 'light' || !isAllowed(link) || metres > view || metres < -OVER) return null;
  return { ...signalPole(link, town), metres };
}
