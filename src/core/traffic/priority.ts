import { CAR, carPoint, type CarState } from '../car';
import {
  angleBetween, curveBetween, lanePoint, lightState, turnBetween,
  type Arrival, type Link, type Network, type Node, type Point, type Pose, type Turn,
} from '../town';

/** A car on its way to a junction or inside it. */
export interface Approach {
  arrival: Arrival;
  exit: Link;
  turn: Turn;
  /** The way through the junction and out of it. Equal ways are the same object. */
  way: readonly Point[];
  /** Metres from the front bumper to the junction. */
  distance: number;
  speed: number;
  /** Length of the car */
  length: number;
  /** Inside the junction, or so close that it will not stop any more. */
  entered: boolean;
}

/** Two lines through a junction with less space than this cannot be used together. */
const NARROW = 3;
/** The longest car, for the way out of a junction */
const LONGEST = 6;

/** A curve from the end of a lane, continued into the road behind the junction */
function throughJunction(start: Pose, exit: Link): Point[] {
  const way = curveBetween(start, lanePoint(exit, exit.from.reach));
  for (let s = 1; s <= LONGEST; s++) way.push(lanePoint(exit, exit.from.reach + s));
  return way;
}

const ways = new Map<string, Point[]>();
function remembered(key: string, make: () => Point[]) {
  let way = ways.get(key);
  if (!way) ways.set(key, (way = make()));
  return way;
}

const networks = new WeakMap<Node, number>();
let count = 0;
/** Different towns use the same numbers for their nodes. */
const nameOf = (node: Node) => {
  if (!networks.has(node)) networks.set(node, count++);
  return networks.get(node)!;
};

export const wayThrough = (link: Link, exit: Link) =>
  remembered(`${nameOf(link.to)}:${link.id}>${exit.id}`, () => throughJunction(lanePoint(link, link.path.length - link.to.reach), exit));

const near = (a: readonly Point[], b: readonly Point[]) => a.some((p) => b.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < NARROW));

const known = new WeakMap<readonly Point[], WeakMap<readonly Point[], boolean>>();
/** Do the ways of two cars through the same junction cross or join? */
export function waysMeet(a: Approach, b: Approach) {
  let answers = known.get(a.way);
  if (!answers) known.set(a.way, (answers = new WeakMap()));
  let result = answers.get(b.way);
  if (result === undefined) answers.set(b.way, (result = near(a.way, b.way)));
  return result;
}

/** Does the way of `me` meet a part of a way that another car still has to drive? */
export const meetsRest = (me: Approach, rest: readonly Point[]) => near(me.way, rest);

/** Do both cars come from the same side? */
export const sameSide = (a: Approach, b: Approach) => Math.abs(angleBetween(a.arrival.heading, b.arrival.heading)) < 0.3;

/** Does the law say that `me` has to wait for `other`? It assumes that their ways meet. */
export function mustGiveWay(me: Approach, other: Approach) {
  const mine = me.arrival.control;
  const theirs = other.arrival.control;
  if (mine === 'bend') return false;
  const isMinor = (control: string) => control === 'stop' || control === 'yield';
  if (isMinor(mine) && theirs === 'priority') return true;
  if (mine === 'priority' && isMinor(theirs)) return false;
  const side = turnBetween(me.arrival.heading, other.arrival.heading);
  if (side === 'back') return me.turn === 'left' && other.turn !== 'left';
  // Who comes from the right drives to the left, seen from here.
  return mine === 'right' && side === 'left';
}

/** Red, with or without yellow: driving on is forbidden in any case. */
export const isRed = ({ arrival }: Approach, time: number) => arrival.control === 'light' && lightState(arrival, time).startsWith('red');

/** Everything but green: a car that can still stop has to stop. */
export const hasRed = ({ arrival }: Approach, time: number) => arrival.control === 'light' && lightState(arrival, time) !== 'green';

export const sameNode = (a: Approach, b: Approach) => a.arrival.node === b.arrival.node;

/** Can this car reach the junction within `seconds`, at its speed or at least at `minSpeed`? */
export const arrivesWithin = (a: Approach, seconds: number, minSpeed = 0) => a.distance <= Math.max(a.speed, minSpeed) * seconds;

/** The exit that fits to the signal. Without one, a car that cannot go straight on may go to either side. */
function exitFor(arrival: Arrival, signal: number) {
  const wish: Turn = signal > 0 ? 'right' : signal < 0 ? 'left' : 'straight';
  const exits = arrival.node.arms
    .map((arm) => ({ exit: arm.out, turn: turnBetween(arrival.heading, arm.heading) }))
    .sort((a, b) => Number(a.exit.closed) - Number(b.exit.closed));
  for (const turn of [wish, 'left', 'right', 'straight'] as const) {
    const found = exits.find((e) => e.turn === turn);
    if (found) return { exit: found.exit, turn };
  }
  return null;
}

/** A car with a person at the wheel that arrives on this road. The signal tells the others about its turn. */
export function approachOn(link: Link, car: CarState, signal: number, distance: number): Approach | null {
  const way = exitFor(link.arrival, signal);
  if (!way) return null;
  return {
    arrival: link.arrival, ...way, way: wayThrough(link, way.exit), distance,
    speed: Math.max(0, car.speed), length: CAR.length, entered: distance <= 0,
  };
}

/** A car inside a junction may already look into another direction than the one from which it came. */
function approachInside(node: Node, car: CarState, signal: number): Approach | null {
  let best: { arrival: Arrival; start: Pose; key: string; change: number } | null = null;
  for (const arm of node.arms) {
    const { in: link } = arm;
    const arriving = Math.abs(angleBetween(link.arrival.heading, car.heading));
    if (!best || arriving < best.change - 1e-6)
      best = { arrival: link.arrival, start: lanePoint(link, link.path.length - node.reach), key: `in${link.id}`, change: arriving };
  }
  for (const arm of node.arms) {
    const leaving = Math.abs(angleBetween(arm.heading, car.heading));
    if (leaving >= best!.change - 1e-6) continue;
    // As if there were a road opposite of this one
    const [dx, dz] = [Math.sin(arm.heading), -Math.cos(arm.heading)];
    const { lane } = arm.out;
    const start = { x: node.x - dx * node.reach - dz * lane, z: node.z - dz * node.reach + dx * lane, heading: arm.heading };
    best = { arrival: { ...arm.in.arrival, heading: arm.heading }, start, key: `out${arm.out.id}`, change: leaving };
  }
  const { arrival, start, key } = best!;
  const way = exitFor(arrival, signal);
  if (!way) return null;
  return {
    arrival, ...way, way: remembered(`${nameOf(node)}:${key}>${way.exit.id}`, () => throughJunction(start, way.exit)), distance: 0,
    speed: Math.max(0, car.speed), length: CAR.length, entered: true,
  };
}

/** Where a car with a person at the wheel is going. */
export function approachOf(car: CarState, signal: number, network: Network): Approach | null {
  const front = carPoint(car, CAR.length / 2);
  for (const p of [front, car]) {
    const node = network.junctionAt(p);
    if (node) return approachInside(node, car, signal);
  }
  const { link, along } = network.linkOf(front, car.heading);
  const distance = link.path.length - along - link.to.reach;
  const approach = approachOn(link, car, signal, distance);
  return approach && { ...approach, entered: false };
}
