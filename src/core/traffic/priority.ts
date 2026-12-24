import { CAR, carPoint, type CarState } from '../car';
import {
  BOX, control, curve, DIRS, hasArm, inBox, lightState, nearestNode, SPACING, turnDir, type Dir, type Point,
} from '../town';

/** Quarter turns clockwise: 0 straight, 1 right, 3 left. */
export type Quarter = 0 | 1 | 2 | 3;

/** A car on its way to a junction or inside it. */
export interface Approach {
  i: number;
  j: number;
  heading: Dir;
  turn: Quarter;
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

function extended(from: Dir, turn: Quarter) {
  const to = turnDir(from, turn);
  const line = curve(0, 0, from, to);
  const last = line[line.length - 1];
  for (let s = 1; s <= LONGEST; s++) line.push({ x: last.x + DIRS[to].x * s, z: last.z + DIRS[to].z * s });
  return line;
}

const near = (a: Point[], b: Point[]) => a.some((p) => b.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < NARROW));

const known = new Map<number, boolean>();
/** Do the ways of two cars through the same junction cross or join? */
export function waysMeet(a: Approach, b: Approach) {
  const between = turnDir(b.heading, -a.heading);
  const key = between * 16 + a.turn * 4 + b.turn;
  let result = known.get(key);
  if (result === undefined) {
    result = near(extended(0, a.turn), extended(between, b.turn));
    known.set(key, result);
  }
  return result;
}

/** Does the law say that `me` has to wait for `other`? It assumes that their ways meet. */
export function mustGiveWay(me: Approach, other: Approach) {
  const mine = control(me.i, me.j, me.heading);
  const theirs = control(other.i, other.j, other.heading);
  if (mine === 'bend') return false;
  if (mine === 'stop' && theirs === 'priority') return true;
  if (mine === 'priority' && theirs === 'stop') return false;
  const oncoming = other.heading === turnDir(me.heading, 2);
  if (oncoming) return me.turn === 3 && other.turn !== 3;
  return mine === 'right' && other.heading === turnDir(me.heading, -1);
}

/** Does the way of `me` meet a part of a way that another car still has to drive? The points are in the town. */
export function meetsRest(me: Approach, rest: Point[]) {
  const way = extended(me.heading, me.turn).map((p) => ({ x: p.x + me.i * SPACING, z: p.z + me.j * SPACING }));
  return near(way, rest);
}

/** Red, with or without yellow: driving on is forbidden in any case. */
export const isRed = (a: Approach, time: number) =>
  control(a.i, a.j, a.heading) === 'light' && lightState(a.i, a.j, a.heading, time).startsWith('red');

/** Everything but green: a car that can still stop has to stop. */
export const hasRed = (a: Approach, time: number) =>
  control(a.i, a.j, a.heading) === 'light' && lightState(a.i, a.j, a.heading, time) !== 'green';

export const sameNode = (a: Approach, b: Approach) => a.i === b.i && a.j === b.j;

/** Can this car reach the junction within `seconds`, at its speed or at least at `minSpeed`? */
export const arrivesWithin = (a: Approach, seconds: number, minSpeed = 0) => a.distance <= Math.max(a.speed, minSpeed) * seconds;

/** Where a car with a person at the wheel is going. The signal tells the others about its turn. */
export function approachOf(car: CarState, signal: number): Approach | null {
  const front = carPoint(car, CAR.length / 2);
  const heading = turnDir(Math.round(car.heading / (Math.PI / 2)), 0);
  const wish: Quarter = signal > 0 ? 1 : signal < 0 ? 3 : 0;
  const describe = (i: number, j: number, distance: number, entered: boolean): Approach => {
    // Without a signal, a car that cannot go straight on may go to either side.
    const turn = hasArm(i, j, turnDir(heading, wish)) ? wish : ([3, 1, 0] as const).find((t) => hasArm(i, j, turnDir(heading, t)))!;
    return { i, j, heading, turn, distance, speed: Math.max(0, car.speed), length: CAR.length, entered };
  };
  for (const p of [front, car]) {
    const { i, j } = nearestNode(p);
    if (inBox(p, i, j)) return describe(i, j, 0, true);
  }
  const d = DIRS[heading];
  const i = d.x ? (d.x > 0 ? Math.ceil(front.x / SPACING) : Math.floor(front.x / SPACING)) : Math.round(front.x / SPACING);
  const j = d.z ? (d.z > 0 ? Math.ceil(front.z / SPACING) : Math.floor(front.z / SPACING)) : Math.round(front.z / SPACING);
  if (!hasArm(i, j, turnDir(heading, 2))) return null;
  const distance = (i * SPACING - front.x) * d.x + (j * SPACING - front.z) * d.z - BOX;
  return describe(i, j, distance, false);
}
