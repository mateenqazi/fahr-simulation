import type { CarState } from '../car';
import { curve, lanePoint, turnBetween, type Link, type Network, type Point, type Turn } from '../town';
import type { Side } from './types';

/** The next junction and what to do there. */
export interface Plan {
  /** The road on which the car arrives */
  link: Link;
  exit: Link;
  turn: Turn;
  announced: boolean;
}

export const TURN_SIDE: Record<Turn, Side> = { straight: 0, right: 1, left: -1 };

/** The roads on which a car may go on, without turning back */
export const exitsOf = (link: Link) => link.to.arms.map((arm) => arm.out).filter((out) => out.road !== link.road && !out.closed);

/** Chooses the next direction for a driver on this road. Bends need no direction. */
export function planRoute(link: Link, random: () => number): Plan {
  for (;;) {
    const open = exitsOf(link);
    if (link.arrival.control === 'bend') {
      link = open[0];
      continue;
    }
    const exit = open[Math.floor(random() * open.length)];
    const turn = turnBetween(link.arrival.heading, exit.path.pose(0).heading);
    return { link, exit, turn: turn === 'back' ? 'left' : turn, announced: false };
  }
}

/** After the turn, the route is drawn for so many metres. */
const BEHIND_TURN = 60;
const STEP = 4;

/**
 * The way for the navigation: to the next junction, and through it as soon as the examiner has given the direction.
 * Bends in the road belong to the way.
 */
export function routeAhead(network: Network, car: CarState, plan: Plan | null): Point[] {
  let { link, along } = network.linkOf(car, car.heading);
  const points: Point[] = [{ x: car.x, z: car.z }];
  const follow = (on: Link, from: number, to: number) => {
    for (let s = from; s < to; s += STEP) points.push(lanePoint(on, s));
    points.push(lanePoint(on, to));
  };
  // A way around several bends is long enough after some roads.
  for (let count = 0; count < 4; count++) {
    const end = link.path.length - link.to.reach;
    if (along < end) follow(link, Math.max(along + STEP, link.from.reach), end);
    const exit = link.arrival.control === 'bend' ? exitsOf(link)[0] : plan?.announced && plan.link === link ? plan.exit : null;
    if (!exit) break;
    // A car that already is in the junction does not go back to its beginning.
    if (along < end) points.push(...curve(link, exit));
    if (link.arrival.control !== 'bend') {
      follow(exit, exit.from.reach, Math.min(exit.from.reach + BEHIND_TURN, exit.path.length - exit.to.reach));
      break;
    }
    [link, along] = [exit, exit.from.reach - STEP];
  }
  return points;
}
