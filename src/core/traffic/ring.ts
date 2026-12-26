import { covers, type Vehicle } from '../car';
import { Path, type Point } from '../town';
import type { Approach } from './priority';

/** A car in the ring drives at least at about this speed in a moment, in m/s. */
const USUAL = 5;
/** How fast a car speeds up from the line in m/s², and the speed of its bend into the ring in m/s */
const START = 2.2;
const BEND = 4.5;
/** Metres that have to be free between the middles of the two cars when both are in the ring */
const SPACE = 8;
/** For a fault, the other car has to be closer: it would really have to brake. */
const TOO_CLOSE = { seconds: 2, metres: 2 };
/** Two ways that are closer than this join. */
const JOINED = 2.2;
/** Metres in the ring that belong to the way into it */
const INTO = 4;

const lines = new WeakMap<readonly Point[], Path>();
const lineOf = (way: readonly Point[]) => {
  let line = lines.get(way);
  if (!line) lines.set(way, (line = new Path(way)));
  return line;
};

/** Metres on the way from the line until the car drives along the island, or leaves without that */
function metresInto({ way, arrival: { node } }: Approach) {
  const line = lineOf(way);
  for (let s = 0; s < line.length; s += 0.5) {
    const p = line.pose(s);
    if (Math.hypot(p.x - node.x, p.z - node.z) < node.round!.radius + 0.5) return s + INTO;
  }
  return line.length;
}

interface Join {
  /** Metres from the line on the way of each of the two cars */
  mine: number;
  theirs: number;
}
const known = new WeakMap<readonly Point[], WeakMap<readonly Point[], Join | null>>();
/** Where `me` comes into the way of `other` from the side; null when their ways do not join there */
function joinsAt(me: Approach, other: Approach) {
  let answers = known.get(me.way);
  if (!answers) known.set(me.way, (answers = new WeakMap()));
  let join = answers.get(other.way);
  if (join !== undefined) return join;
  join = null;
  const [mine, theirs] = [lineOf(me.way), lineOf(other.way)];
  for (let s = 0, end = metresInto(me); s < end && !join; s += 0.5) {
    const { along, far } = theirs.project(mine.pose(s));
    if (far < JOINED && along > 0 && along < theirs.length) join = { mine: s, theirs: along };
  }
  answers.set(other.way, join);
  return join;
}

/** The metres that both cars still drive to the place where their ways join; null when `other` does not come there, or not any more */
function toJoin(me: Approach, other: Approach): Join | null {
  if (!other.entered || !other.place || other.arrival.node !== me.arrival.node || other.arrival === me.arrival) return null;
  const join = joinsAt(me, other);
  if (!join) return null;
  const theirs = join.theirs - lineOf(other.way).project(other.place).along;
  return theirs < -other.length / 2 - 1 ? null : { mine: me.distance + me.length / 2 + join.mine, theirs };
}

/** Seconds for a way that begins at this speed and goes on in the bend into the ring */
function secondsFor(metres: number, speed: number) {
  const first = Math.min(speed, BEND);
  const faster = (BEND ** 2 - first ** 2) / (2 * START);
  if (metres < faster) return (Math.sqrt(first ** 2 + 2 * START * metres) - first) / START;
  return (BEND - first) / START + (metres - faster) / BEND;
}

/** The cars in the ring for which `me` has to wait at the line */
export const aheadInRing = (me: Approach, others: readonly Approach[]) =>
  others.filter((o) => {
    const join = toJoin(me, o);
    return !!join && join.theirs < Math.max(o.speed, USUAL) * secondsFor(join.mine, me.speed) + SPACE;
  });

/** Does this car have to brake for somebody who drives into the ring now? */
export function isCutOff(me: Approach, other: Approach) {
  const metres = toJoin(me, other)?.theirs ?? 0;
  return metres > 0 && other.speed > 2 && metres < other.speed * TOO_CLOSE.seconds + TOO_CLOSE.metres;
}

/** Is there room for the whole car in the ring? Nobody drives in behind a queue and closes the exits for the others. */
export function hasRoomInRing(me: Approach, vehicles: readonly Vehicle[]) {
  const line = lineOf(me.way);
  const end = Math.min(line.length, metresInto(me) + me.length);
  const slow = vehicles.filter((v) => v.speed < 1);
  for (let s = 1; slow.length && s < end; s += 1.5) if (slow.some((v) => covers(v, line.pose(s), 0.5, 0.5))) return false;
  return true;
}
