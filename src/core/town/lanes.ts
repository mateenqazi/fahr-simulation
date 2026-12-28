import { busLaneOf } from './busLanes';
import type { Pose } from './geometry';
import { turnBetween, type Link, type Turn } from './network';

/** The lane is the number in `link.lanes`: 0 is the right one. */
export type LaneNumber = number;

/** A point in a lane, `along` metres after the start of the link */
export const lanePoint = (link: Link, along: number, lane: LaneNumber = 0): Pose => link.path.beside(along, link.lanes[lane] ?? link.lanes[0]);

/** The line between the two lanes of a direction, in metres from the centre line */
export const laneLine = ({ lanes }: Link) => (lanes[0] + lanes[1]) / 2;

/** The roads on which a car may go on, without turning back */
export const exitsOf = (link: Link) => link.to.arms.map((arm) => arm.out).filter((out) => out.road !== link.road && !out.closed && !link.forbidden?.has(out));

/** How a car turns from one road into another. Very sharp turns count as turns to their side. */
export function turnInto(link: Link, exit: Link): Turn {
  const leaving = exit.path.pose(0).heading;
  const turn = turnBetween(link.arrival.heading, leaving);
  if (turn !== 'back') return turn;
  return Math.sin(leaving - link.arrival.heading) > 0 ? 'right' : 'left';
}

/** Ignore an incomplete mapping as a unit. The examiner and traffic must still have
 * a way out of each lane, and every legal exit must be reachable from some lane. */
export function mappedExits(link: Link, lanes: readonly (readonly Turn[])[], exits = exitsOf(link)) {
  if (lanes.length !== link.lanes.length || link.arrival.control === 'bend') return;
  const directions = new Set(exits.map(exit => turnInto(link, exit)));
  if (directions.size !== exits.length) return; // A single arrow cannot distinguish two forks on the same side.
  if (lanes.some(lane => !lane.length || lane.some(turn => !directions.has(turn)))) return;
  if (exits.some(exit => !lanes.some(lane => lane.includes(turnInto(link, exit))))) return;
  // The right lane only to the left and the left one only to the right: such a mapping is a mistake.
  const toLeft = (turn: Turn) => ['right', 'straight', 'left', 'back'].indexOf(turn);
  if (lanes.some((lane, k) => k > 0 && Math.max(...lane.map(toLeft)) < Math.max(...lanes[k - 1].map(toLeft)))) return;
  return lanes.map(lane => exits.filter(exit => lane.includes(turnInto(link, exit))));
}

const known = new WeakMap<Link, Link[][]>();
const forCars = new WeakMap<Link, Link[][]>();
/** Beside a bus lane, cars go everywhere from their own lane. Only for a right turn they change into the bus lane, shortly before the junction. */
function besideBusLane(link: Link): Link[][] {
  let lists = forCars.get(link);
  if (!lists) {
    const exits = exitsOf(link);
    const right = link.arrival.control === 'bend' ? [] : exits.filter((exit) => turnInto(link, exit) === 'right');
    const others = exits.filter((exit) => !right.includes(exit));
    forCars.set(link, (lists = right.length && others.length ? [right, others] : [exits, exits]));
  }
  return lists;
}

/**
 * Mapped arrows take precedence. Without them, the right lane normally leads straight on or
 * to the right, from the left one straight on or to the left. A lane that ends behind the junction is only for turning.
 * `inBusLane` is for those who may drive in a bus lane.
 */
export function exitsByLane(link: Link, inBusLane = false): Link[][] {
  if (!inBusLane && busLaneOf(link)) return besideBusLane(link);
  let lists = known.get(link);
  if (lists) return lists;
  const exits = exitsOf(link);
  const mapped = link.arrival.turnLanes && mappedExits(link, link.arrival.turnLanes, exits);
  if (mapped) lists = mapped;
  else if (link.lanes.length < 2 || link.arrival.control === 'bend') lists = link.lanes.map(() => exits);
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

/**
 * Does the map say which lane leads where? Otherwise `exitsByLane` is only an estimate: enough for the traffic, but no arrow
 * is painted, and nobody makes a fault in the wrong lane.
 */
export const knowsLanes = (link: Link) => link.lanes.length < 2 || !!(link.arrival.turnLanes && mappedExits(link, link.arrival.turnLanes));

/** The lane in which a car arrives behind the junction */
export function laneInto(link: Link, lane: LaneNumber, exit: Link, inBusLane = false): LaneNumber {
  const last = exit.lanes.length - 1;
  const turn = link.arrival.control === 'bend' ? 'straight' : turnInto(link, exit);
  if (busLaneOf(exit)) return !inBusLane ? last : turn === 'straight' ? Math.min(last, lane) : 0;
  // Two parallel turning lanes continue side by side where the receiving street allows it.
  if (last > 0 && link.lanes.length > 1 && turn !== 'straight' && link.arrival.turnLanes &&
    mappedExits(link, link.arrival.turnLanes)?.every(list => list.includes(exit))) return Math.min(last, lane);
  if (turn === 'right') return 0;
  return turn === 'left' ? last : Math.min(last, lane);
}

/** The lane whose middle is nearest; `right` is the distance from the centre line, seen by the driver. */
export function laneAt(link: Link, right: number): LaneNumber {
  return link.lanes.reduce((best, offset, k) => (Math.abs(offset - right) < Math.abs(link.lanes[best] - right) ? k : best), 0);
}

/** The lanes from which one may take this exit. A car uses the bus lane only where no other lane leads there. */
export function lanesFor(link: Link, exit: Link, inBusLane = false): LaneNumber[] {
  const lanes = exitsByLane(link, inBusLane).flatMap((exits, k) => (exits.includes(exit) ? [k] : []));
  return !inBusLane && lanes.length > 1 && busLaneOf(link) ? lanes.slice(1) : lanes;
}

/** The directions of a lane, from left to right */
export const turnsOfLane = (link: Link, lane: number): Turn[] => {
  const turns = new Set(exitsByLane(link)[lane].map((exit) => turnInto(link, exit)));
  return (['left', 'straight', 'right'] as const).filter((turn) => turns.has(turn));
};
