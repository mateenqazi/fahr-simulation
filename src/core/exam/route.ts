import type { CarState } from '../car';
import { busLaneOf, curve, exitNumber, exitsByLane, exitsOf, laneAt, laneInto, lanePoint, lanesFor, publicExits, ringWay, turnInto, type Link, type Network, type Point, type Turn } from '../town';
import type { Side } from './types';

/** The next junction and what to do there. */
export interface Plan {
  /** The road on which the car arrives */
  link: Link;
  exit: Link;
  turn: Turn;
  /** At a roundabout: the number of the exit, counted in the direction of the ring */
  ringExit?: number;
  announced: boolean;
}

export const TURN_SIDE: Record<Turn, Side> = { straight: 0, right: 1, left: -1 };

/**
 * Chooses the next direction for a driver on this road. Bends need no direction. In a dead end, there is none.
 * On a short road there is no time to change the lane: then the direction fits to the lane of the car.
 */
export function planRoute(link: Link, random: () => number, lane = 0): Plan | null {
  const visited = new Set<Link>();
  while (!visited.has(link)) {
    visited.add(link);
    const open = exitsOf(link);
    if (!open.length) return null;
    if (link.arrival.control === 'bend') {
      lane = laneInto(link, lane, open[0]);
      link = open[0];
      continue;
    }
    const isShort = link.lanes.length > 1 && !hasRoomForLane(link);
    const choice = publicExits(link, isShort ? exitsByLane(link)[Math.min(lane, link.lanes.length - 1)] : open);
    const exit = choice[Math.floor(random() * choice.length)];
    return { link, exit, turn: turnInto(link, exit), announced: false, ...(link.to.round && { ringExit: exitNumber(link, exit) }) };
  }
  return null;
}

/** Free metres that a road needs, so that the examiner may ask for the other lane */
const FOR_LANE_CHANGE = 130;
export const hasRoomForLane = (link: Link) => link.path.length - link.from.reach - link.to.reach >= FOR_LANE_CHANGE;

/** The way around the island that is still to come, and the road behind it; null outside of the roundabout of the next direction */
function restOfRing(network: Network, car: CarState, { link, exit }: Plan): Point[] | null {
  if (!link.to.round || network.junctionAt(car) !== link.to) return null;
  const { way } = ringWay(link, exit);
  const points: Point[] = [];
  for (let s = way.project(car).along + STEP; s < way.length; s += STEP / 2) points.push(way.pose(s));
  const end = Math.min(exit.from.reach + BEHIND_TURN, exit.path.length - exit.to.reach);
  for (let s = exit.from.reach; s < end; s += STEP) points.push(lanePoint(exit, s, laneInto(link, 0, exit)));
  return points;
}

/** After the turn, the route is drawn for so many metres. */
const BEHIND_TURN = 60;
const STEP = 4;

/**
 * The way for the navigation: to the next junction, and through it as soon as the examiner has given the direction.
 * Bends in the road belong to the way.
 */
export function routeAhead(network: Network, car: CarState, plan: Plan | null): Point[] {
  let { link, along, right } = network.linkOf(car, car.heading);
  let lane = laneAt(link, right);
  const points: Point[] = [{ x: car.x, z: car.z }];
  const rest = plan?.announced && restOfRing(network, car, plan);
  if (rest) return [...points, ...rest];
  const follow = (on: Link, from: number, to: number) => {
    for (let s = from; s < to; s += STEP) points.push(lanePoint(on, s, lane));
    points.push(lanePoint(on, to, lane));
  };
  // A way around several bends is long enough after some roads.
  for (let count = 0; count < 4; count++) {
    const end = link.path.length - link.to.reach;
    // The way leads into the lane that fits to the direction, as soon as it is known.
    const known = plan?.announced && plan.link === link ? lanesFor(link, plan.exit) : [];
    // Never along in a bus lane: out of it at once, and over it only where its line is broken.
    const bus = busLaneOf(link);
    if (bus && along + 25 < bus.open) {
      if (!lane) [along, lane] = [along + 25, 1];
      if (known.length && !known.includes(lane)) {
        follow(link, Math.max(along + STEP, link.from.reach), bus.open);
        along = bus.open;
      }
    }
    if (known.length && !known.includes(lane)) {
      along = Math.min(end, along + 25);
      [lane] = known;
    }
    if (along < end) follow(link, Math.max(along + STEP, link.from.reach), end);
    const exit: Link | undefined | null = link.arrival.control === 'bend' ? exitsOf(link)[0] : plan?.announced && plan.link === link ? plan.exit : null;
    if (!exit) break;
    // A car that already is in the junction does not go back to its beginning.
    if (along < end) points.push(...curve(link, exit, lane));
    lane = laneInto(link, lane, exit);
    if (link.arrival.control !== 'bend') {
      follow(exit, exit.from.reach, Math.min(exit.from.reach + BEHIND_TURN, exit.path.length - exit.to.reach));
      break;
    }
    [link, along] = [exit, exit.from.reach - STEP];
  }
  return points;
}
