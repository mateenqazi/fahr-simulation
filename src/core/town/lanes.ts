import type { Pose } from './geometry';
import type { Link } from './network';
import { turnBetween, type Turn } from './network';

/** The lane is the number in `link.lanes`: 0 is the right one. */
export type LaneNumber = number;

/** A point in a lane, `along` metres after the start of the link */
export const lanePoint = (link: Link, along: number, lane: LaneNumber = 0): Pose => link.path.beside(along, link.lanes[lane] ?? link.lanes[0]);

/** The roads on which a car may go on, without turning back */
export const exitsOf = (link: Link) => link.to.arms.map((arm) => arm.out).filter((out) => out.road !== link.road && !out.closed && !link.forbidden?.has(out));

/** How a car turns from one road into another. Very sharp turns count as turns to their side. */
export function turnInto(link: Link, exit: Link): Turn {
  const leaving = exit.path.pose(0).heading;
  const turn = turnBetween(link.arrival.heading, leaving);
  if (turn !== 'back') return turn;
  return Math.sin(leaving - link.arrival.heading) > 0 ? 'right' : 'left';
}

const known = new WeakMap<Link, Link[][]>();
/**
 * The exits that belong to each lane, as the arrows on the road show them. From the right lane one goes straight on or
 * to the right, from the left one straight on or to the left. A lane that ends behind the junction is only for turning.
 */
export function exitsByLane(link: Link): Link[][] {
  let lists = known.get(link);
  if (lists) return lists;
  const exits = exitsOf(link);
  if (link.lanes.length < 2 || link.arrival.control === 'bend') lists = link.lanes.map(() => exits);
  else {
    const to = (turn: Turn) => exits.filter((exit) => turnInto(link, exit) === turn);
    const [left, straight, right] = [to('left'), to('straight'), to('right')];
    const goesOnInTwoLanes = straight.some((exit) => exit.lanes.length > 1);
    let [inner, outer] = [[...left, ...straight], [...straight, ...right]];
    if (!straight.length && left.length && right.length) [inner, outer] = [left, right];
    else if (!goesOnInTwoLanes && left.length) inner = left;
    else if (!goesOnInTwoLanes && straight.length && right.length) outer = right;
    // Where there is only one way, it is for both lanes.
    lists = [outer.length ? outer : exits, inner.length ? inner : exits];
  }
  known.set(link, lists);
  return lists;
}

/** The lane in which a car arrives behind the junction */
export function laneInto(link: Link, lane: LaneNumber, exit: Link): LaneNumber {
  const last = exit.lanes.length - 1;
  const turn = link.arrival.control === 'bend' ? 'straight' : turnInto(link, exit);
  if (turn === 'right') return 0;
  return turn === 'left' ? last : Math.min(last, lane);
}

/** The lane whose middle is nearest; `right` is the distance from the centre line, seen by the driver. */
export function laneAt(link: Link, right: number): LaneNumber {
  return link.lanes.reduce((best, offset, k) => (Math.abs(offset - right) < Math.abs(link.lanes[best] - right) ? k : best), 0);
}

/** The lanes from which one may take this exit */
export const lanesFor = (link: Link, exit: Link): LaneNumber[] => exitsByLane(link).flatMap((exits, k) => (exits.includes(exit) ? [k] : []));

/** The directions of a lane, from left to right */
export const turnsOfLane = (link: Link, lane: number): Turn[] => {
  const turns = new Set(exitsByLane(link)[lane].map((exit) => turnInto(link, exit)));
  return (['left', 'straight', 'right'] as const).filter((turn) => turns.has(turn));
};
