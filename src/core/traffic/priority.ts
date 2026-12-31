import { CAR, carPoint, type CarState } from '../car';
import {
  angleBetween, areApart, comesFromAhead, curve, curveBetween, exitsByLane, exitsInRing, firstLane, laneAt, laneInto, lanePoint, lightState, turnBetween, turnInto,
  seenFrom, type Arrival, type LaneNumber, type Link, type Network, type Node, type Point, type Pose, type Turn,
} from '../town';

/** A car on its way to a junction or inside it. */
export interface Approach {
  arrival: Arrival;
  exit: Link;
  turn: Turn;
  /** The lanes before and behind the junction */
  lane: LaneNumber;
  into: LaneNumber;
  /** The way through the junction and out of it. Equal ways are the same object. */
  way: readonly Point[];
  /** The middle of the car. Only a roundabout asks for it, because several cars drive in it. */
  place?: Point;
  /** Metres from the front bumper to the junction. */
  distance: number;
  speed: number;
  /** Length of the car */
  length: number;
  /** Of its tyres; 1 on a dry road */
  grip?: number;
  /** Inside the junction, or so close that it will not stop any more. */
  entered: boolean;
  /** Metres along `way` at which the front of a car inside the junction can still come to a stop */
  halt?: number;
}

/** Two lines through a junction with less space than this cannot be used together. */
const NARROW = 3;
/** The longest car, for the way out of a junction */
const LONGEST = 6;

/** A curve through a junction, continued into the road behind it */
function throughJunction(way: Point[], exit: Link, into: LaneNumber): Point[] {
  for (let s = 1; s <= LONGEST; s++) way.push(lanePoint(exit, exit.from.reach + s, into));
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

export const wayThrough = (link: Link, exit: Link, lane: LaneNumber = 0, into = laneInto(link, lane, exit)) =>
  remembered(`${nameOf(link.to)}:${link.id}.${lane}>${exit.id}.${into}`, () => throughJunction(curve(link, exit, lane, into), exit, into));

/** When a bus turns, its rear swings out: then the space between the two lines has to be larger. */
const LONG = { from: 8, narrow: 5.5 };
const swings = ({ length, turn }: Approach) => length > LONG.from && turn !== 'straight';

const near = (a: readonly Point[], b: readonly Point[], metres = NARROW) => a.some((p) => b.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < metres));

type Answers = WeakMap<readonly Point[], WeakMap<readonly Point[], boolean>>;
const answersFor: { short: Answers; long: Answers } = { short: new WeakMap(), long: new WeakMap() };
/** Do the ways of two cars through the same junction cross or join? */
export function waysMeet(a: Approach, b: Approach) {
  if (a.arrival.separated && areApart(a.arrival, b.arrival)) return false;
  const isLong = swings(a) || swings(b);
  const known = isLong ? answersFor.long : answersFor.short;
  let answers = known.get(a.way);
  if (!answers) known.set(a.way, (answers = new WeakMap()));
  let result = answers.get(b.way);
  if (result === undefined) answers.set(b.way, (result = near(a.way, b.way, isLong ? LONG.narrow : NARROW)));
  return result;
}

const starts = new WeakMap<readonly Point[], WeakMap<readonly Point[], number>>();
/** Metres along `way` at which it comes too close to another way; Infinity if they never meet */
export function meetsAt(way: readonly Point[], other: readonly Point[]) {
  let answers = starts.get(way);
  if (!answers) starts.set(way, (answers = new WeakMap()));
  let result = answers.get(other);
  if (result !== undefined) return result;
  result = Infinity;
  for (let k = 0, metres = 0; k < way.length; k++) {
    if (k) metres += Math.hypot(way[k].x - way[k - 1].x, way[k].z - way[k - 1].z);
    if (!other.some((q) => Math.hypot(way[k].x - q.x, way[k].z - q.z) < NARROW)) continue;
    result = metres;
    break;
  }
  answers.set(other, result);
  return result;
}

/** How far along a way the nearest place to this point is, in metres */
export function alongWay(way: readonly Point[], p: Point) {
  let [best, at, metres] = [Infinity, 0, 0];
  for (let k = 1; k < way.length; k++) {
    const [a, b] = [way[k - 1], way[k]];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const long = Math.hypot(dx, dz);
    if (!long) continue;
    const s = Math.min(long, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / long));
    const far = Math.hypot(a.x + (dx * s) / long - p.x, a.z + (dz * s) / long - p.z);
    if (far < best) [best, at] = [far, metres + s];
    metres += long;
  }
  return at;
}

/** Slower than this in m/s, a person inside a junction seems to wait. Whoever is faster drives on, and the others let them. */
const CREEPING = 1.5;
/** m/s² with which a driver who has seen the other car brakes */
const TO_STOP = 5;
export const metresToStop = (speed: number, grip = 1) => (speed * speed) / (2 * TO_STOP * grip);

/** Is this car inside the junction, but still able to stop before the way of `me`, for whom it has to wait? Then `me` may drive on. */
export const stillWaits = (inside: Approach, me: Approach) => inside.halt !== undefined && mustGiveWay(inside, me) && inside.halt < meetsAt(inside.way, me.way);

/** Metres into the junction up to which a car that turns left may drive, to wait there for all who come from ahead */
export function holdingPoint(me: Approach) {
  let least = Infinity;
  for (const { in: link } of me.arrival.node.arms) {
    if (link.closed || !comesFromAhead(me.arrival, link.arrival)) continue;
    exitsByLane(link).forEach((exits, lane) => {
      for (const exit of exits) if (turnInto(link, exit) !== 'left') least = Math.min(least, meetsAt(me.way, wayThrough(link, exit, lane)));
    });
  }
  return least;
}

/** Does the way of `me` meet a part of a way that another car still has to drive? */
export const meetsRest = (me: Approach, rest: readonly Point[]) => near(me.way, rest);

/** Do both cars come from the same side? */
export const sameSide = (a: Approach, b: Approach) => Math.abs(angleBetween(a.arrival.heading, b.arrival.heading)) < 0.3;

/** Does the law say that `me` has to wait for `other`? It assumes that their ways meet. */
export function mustGiveWay(me: Approach, other: Approach) {
  if (areApart(me.arrival, other.arrival)) return !me.arrival.separated && me.arrival.level === 2;
  const mine = me.arrival.control;
  const theirs = other.arrival.control;
  if (mine === 'bend') return false;
  const isMinor = (control: string) => control === 'stop' || control === 'yield';
  if (isMinor(mine) && theirs === 'priority') return true;
  if (mine === 'priority' && isMinor(theirs)) return false;
  if (comesFromAhead(me.arrival, other.arrival)) return me.turn === 'left' && other.turn !== 'left';
  // Who comes from the right drives to the left, seen from here.
  // STOP adds a duty to halt, but gives the other minor road no extra priority.
  // Two arms with priority that meet from the side have no other rule either.
  const isEqual = mine === 'right' || (isMinor(mine) && isMinor(theirs)) || (mine === 'priority' && theirs === 'priority');
  return isEqual && turnBetween(me.arrival.heading, other.arrival.heading) === 'left';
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
  const lane = laneAt(link, link.path.project(car).right);
  // Before a roundabout, nobody shows where to leave it: the car may drive all the way round.
  let way = link.to.round ? { exit: backOf(link), turn: 'left' as const } : exitFor(link.arrival, signal);
  // Who signals to a side to which this lane does not lead wants to change the lane, not to turn.
  if (!link.to.round && (link.arrival.turnLanes || link.lanes.length > 1)) {
    const choices = exitsByLane(link)[lane];
    const exit = choices.find((e) => turnInto(link, e) === way?.turn) ?? choices.find((e) => turnInto(link, e) === 'straight') ?? choices[0];
    if (exit) way = { exit, turn: turnInto(link, exit) };
  }
  if (!way) return null;
  return {
    arrival: link.arrival, ...way, lane, into: laneInto(link, lane, way.exit), way: wayThrough(link, way.exit, lane), distance,
    place: { x: car.x, z: car.z }, speed: Math.max(0, car.speed), length: CAR.length, entered: distance <= 0,
  };
}

const backOf = (link: Link) => link.road.links.find((l) => l !== link)!;

/** So far behind an arm, in radians, the way of a car that comes from there has reached the ring. */
const IN_RING = 0.55;
/** A car in a roundabout: as if it had come from the last arm. With a signal to the right it takes the next exit, without one it stays in the ring. */
function approachInRing(node: Node, car: CarState, signal: number): Approach {
  const FULL = Math.PI * 2;
  const here = seenFrom(node, car);
  const since = ({ in: link }: Node['arms'][number]) => (link.arrival.heading + Math.PI - here + 2 * FULL) % FULL;
  // Somebody who is still on the way in comes from the road below the car.
  const own = node.arms.find((arm) => Math.hypot(car.x - node.x, car.z - node.z) > node.round!.outer && Math.cos(arm.in.arrival.heading - car.heading) > 0.5 && arm === nearestArm(node, here));
  const link = (own ?? node.arms.reduce((best, arm) => {
    const [a, b] = [since(arm), since(best)];
    return a > IN_RING && (a < b || b <= IN_RING) ? arm : best;
  })).in;
  const next = exitsInRing(link).find((exit) => (here - exit.path.pose(0).heading + 2 * FULL) % FULL < Math.PI * 1.5 && !(own && exit === backOf(link)));
  const exit = signal > 0 && next ? next : backOf(link);
  return {
    arrival: link.arrival, exit, turn: turnInto(link, exit), lane: 0, into: laneInto(link, 0, exit), way: wayThrough(link, exit), distance: 0,
    place: { x: car.x, z: car.z }, speed: Math.max(0, car.speed), length: CAR.length, entered: true,
  };
}
const nearestArm = (node: Node, heading: number) =>
  node.arms.reduce((best, arm) => (Math.abs(angleBetween(arm.heading, heading)) < Math.abs(angleBetween(best.heading, heading)) ? arm : best));

/** A car inside a junction may already look into another direction than the one from which it came. */
function approachInside(node: Node, car: CarState, signal: number): Approach | null {
  if (node.round) return approachInRing(node, car, signal);
  let best: { arrival: Arrival; start: Pose; key: string; lane: LaneNumber; change: number } | null = null;
  for (const { in: link } of node.arms) {
    const arriving = Math.abs(angleBetween(link.arrival.heading, car.heading));
    if (best && arriving >= best.change - 1e-6) continue;
    const lane = laneAt(link, link.path.project(car).right);
    best = { arrival: link.arrival, start: lanePoint(link, link.path.length - node.reach, lane), key: `in${link.id}.${lane}`, lane, change: arriving };
  }
  for (const { heading, out, in: link } of node.arms) {
    const leaving = Math.abs(angleBetween(heading, car.heading));
    if (leaving >= best!.change - 1e-6) continue;
    // As if there were a road opposite of this one
    const [dx, dz] = [Math.sin(heading), -Math.cos(heading)];
    const lane = laneAt(out, out.path.project(car).right);
    const right = out.lanes[lane];
    const start = { x: node.x - dx * node.reach - dz * right, z: node.z - dz * node.reach + dx * right, heading };
    best = { arrival: { ...link.arrival, heading }, start, key: `out${out.id}.${lane}`, lane, change: leaving };
  }
  const { arrival, start, key, lane } = best!;
  const way = exitFor(arrival, signal);
  if (!way) return null;
  const into = Math.max(firstLane(way.exit), way.turn === 'right' ? 0 : way.turn === 'left' ? way.exit.lanes.length - 1 : Math.min(lane, way.exit.lanes.length - 1));
  const line = remembered(`${nameOf(node)}:${key}>${way.exit.id}`, () => throughJunction(curveBetween(start, lanePoint(way.exit, way.exit.from.reach, into)), way.exit, into));
  return {
    arrival, ...way, lane, into, way: line, distance: 0, speed: Math.max(0, car.speed), length: CAR.length, entered: true,
    ...(Math.abs(car.speed) < CREEPING ? { halt: alongWay(line, carPoint(car, CAR.length / 2)) + metresToStop(car.speed) } : {}),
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
