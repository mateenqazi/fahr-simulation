import { angleBetween, Path, type Point } from './geometry';
import { curve } from './junctions';
import { exitsByLane, laneInto, lanePoint, turnInto } from './lanes';
import { HALF_AVENUE, isAllowed, type Arrival, type Link, type Node, type Road } from './network';

export type Light = 'red' | 'redyellow' | 'green' | 'yellow';

/**
 * The real programs are not public, so everything here is estimated from the usual rules: a cycle of about a minute, longer
 * where an avenue takes part; yellow for 3, 4 or 5 seconds at 50, 60 or 70 km/h; one second of red and yellow; then all have
 * red until the junction is clear.
 */
const CYCLE = { normal: 60, avenue: 80 };
/** The shifts of the map were made for a cycle of so many seconds. */
const SHIFTS_FOR = 24;
const RED_YELLOW = 1;
const LEAST_GREEN = 7;
/** An avenue gets so much more green than a street with one lane. */
const FOR_AVENUE = 1.6;
/** Two ways with fewer metres between them cross or join. */
const NARROW = 3;
/** People see green at least so long, beginning so many seconds after the cars got red, and need m/s to clear the road. */
export const PEOPLE = { green: 5.5, after: 1.5, speed: 1.2 };
/** Seconds that somebody who starts at the end of green needs to be off the road */
export const clearing = ({ half }: Pick<Road, 'half'>) => (2 * half) / PEOPLE.speed;

/** The part of the program that one approach sees: green begins `shift` seconds before the time 0. */
interface Timing {
  cycle: number;
  shift: number;
  green: number;
  yellow: number;
  phase: number;
}
/** `phases` holds the approaches that are green together. The last one is empty where only people walk. */
interface Program {
  cycle: number;
  phases: Link[][];
  timing: Map<Link, Timing>;
}

/** At lights, cars from ahead come at up to this angle; the approaches of one street seldom are exactly opposite. */
const AHEAD = { light: (Math.PI * 13) / 18, other: (Math.PI * 5) / 6 };
/** Does `other` come from ahead, so that whoever turns left lets it pass? */
export const comesFromAhead = (me: Arrival, other: Arrival) =>
  Math.abs(angleBetween(me.heading, other.heading)) > (me.control === 'light' ? AHEAD.light : AHEAD.other);

interface Way {
  isLeft: boolean;
  points: Point[];
}
/** All ways through the junction, also those of buses, and into dead ends, where only a learner goes */
function waysOf(link: Link): Way[] {
  const ways = new Map<string, Way>();
  const add = (exit: Link, lane: number, into: number) => {
    const key = `${exit.id}.${lane}.${into}`;
    if (ways.has(key)) return;
    const line = curve(link, exit, lane, into);
    const path = new Path(line);
    const points = [...line, ...Array.from({ length: Math.ceil(path.length) }, (_, s) => path.pose(s))];
    for (let s = 1; s <= 6; s++) points.push(lanePoint(exit, exit.from.reach + s, into));
    ways.set(key, { isLeft: turnInto(link, exit) === 'left', points });
  };
  for (const inBusLane of [false, true]) exitsByLane(link, inBusLane).forEach((exits, lane) => exits.forEach((exit) => add(exit, lane, laneInto(link, lane, exit, inBusLane))));
  for (const { out } of link.to.arms) if (out.isDeadEnd && out.road !== link.road && !link.forbidden?.has(out)) link.lanes.forEach((_, lane) => add(out, lane, laneInto(link, lane, out)));
  return [...ways.values()];
}

const meet = (a: Way, b: Way) => a.points.some((p) => b.points.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < NARROW));

/** Best groups of approaches: as few as possible, and those that come from opposite sides together */
function phasesOf(links: readonly Link[]): Link[][] {
  const ways = links.map(waysOf);
  // Only whoever turns left waits for those from ahead. Two who both turn left pass in front of each other.
  const clash = links.map((a, i) => links.map((b, k) => {
    const ahead = comesFromAhead(a.arrival, b.arrival);
    return i !== k && ways[i].some((p) => ways[k].some((q) => !(ahead && (p.isLeft || q.isLeft)) && meet(p, q)));
  }));
  let best: number[][] = links.map((_, k) => [k]);
  let most = -Infinity;
  const put = (k: number, groups: number[][]) => {
    if (groups.length > best.length) return;
    if (k === links.length) {
      let worth = 0;
      for (const g of groups) for (const i of g) for (const j of g) if (i < j) worth -= Math.cos(links[i].arrival.heading - links[j].arrival.heading);
      if (groups.length === best.length && worth <= most + 1e-9) return;
      best = groups.map((g) => [...g]);
      most = worth;
      return;
    }
    for (const g of groups) if (g.every((i) => !clash[i][k])) {
      g.push(k);
      put(k + 1, groups);
      g.pop();
    }
    groups.push([k]);
    put(k + 1, groups);
    groups.pop();
  };
  put(0, []);
  const firsts = (g: readonly Link[]) => g.filter((l) => l.arrival.light?.first).length / g.length;
  return best.map((g) => g.map((i) => links[i])).sort((a, b) => firsts(b) - firsts(a));
}

/** The approaches whose cars drive over an arm without turning, or come out of it. People cross it only while all of them have red. */
export function blockersOf(node: Node, road: Road): Link[] {
  const arm = node.arms.find((a) => a.in.road === road);
  if (!arm) return [];
  return node.arms.map((a) => a.in).filter((l) => isAllowed(l) && (l.road === road || (isAllowed(arm.out) && !l.forbidden?.has(arm.out) && turnInto(l, arm.out) === 'straight')));
}

const limitAt = ({ limits, path, to }: Link) => limits.reduce((now, [from, limit]) => (from <= path.length - to.reach ? limit : now), limits[0][1]);
const yellowOf = (link: Link) => (limitAt(link) > 60 ? 5 : limitAt(link) > 50 ? 4 : 3);
const isAvenue = ({ road }: Link) => road.half === HALF_AVENUE;

function makeProgram(node: Node): Program {
  // Below or above a flat bridge, a street has no light although it comes through this junction: see levels.ts.
  const links = node.arms.map((a) => a.in).filter((l) => isAllowed(l) && l.arrival.light);
  const phases = phasesOf(links);
  const crossed = node.arms.map((arm) => ({ road: arm.in.road, by: blockersOf(node, arm.in.road) })).filter(({ road, by }) => by.length && !road.closed);
  const isBlocked = (by: readonly Link[], phase: readonly Link[]) => phase.some((l) => by.includes(l));
  // Where cars would come over an arm in every phase, there is one only for people.
  if (crossed.some(({ by }) => phases.every((p) => isBlocked(by, p)))) phases.push([]);
  const cycle = links.some(isAvenue) ? CYCLE.avenue : CYCLE.normal;
  // The last car needs this time from the line to the other side.
  const clear = Math.max(2, Math.round(2 * node.reach + 6) / 10);
  const between = phases.map((p) => (p.length ? Math.max(...p.map(yellowOf)) + clear : 0));
  const weight: number[] = phases.map((p) => (!p.length ? 0 : p.some(isAvenue) ? FOR_AVENUE : 1));
  const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
  const rest = cycle - sum(between);
  const green = weight.map((w) => (rest * w) / sum(weight));
  /** The longest row of phases in which people can cross, and its seconds */
  const windowOf = (by: readonly Link[]) => {
    let best = { row: [] as number[], seconds: -1 };
    phases.forEach((phase, k) => {
      if (!isBlocked(by, phase)) return;
      const row: number[] = [];
      let seconds = clear;
      for (let n = 1; n < phases.length && !isBlocked(by, phases[(k + n) % phases.length]); n++) {
        const at = (k + n) % phases.length;
        row.push(at);
        seconds += green[at] + between[at];
      }
      if (row.length && seconds > best.seconds) best = { row, seconds };
    });
    return best;
  };
  // Phases that are too short for the cars or for the people beside them get more time, and the longer ones give it.
  const least: number[] = phases.map((p) => (p.length ? LEAST_GREEN : 0));
  for (let round = 0; round < 12; round++) {
    for (const { road, by } of crossed) {
      const { row, seconds } = windowOf(by);
      const lacks = PEOPLE.after + PEOPLE.green + clearing(road) - seconds;
      if (lacks > 1e-6) for (const k of row) least[k] = Math.max(least[k], green[k] + lacks / row.length);
    }
    const short = least.map((l, k) => Math.max(0, l - green[k]));
    if (sum(short) < 1e-6) break;
    const spare = green.map((g, k) => Math.max(0, g - least[k]));
    const taken = Math.min(1, sum(short) / Math.max(1e-9, sum(spare)));
    green.forEach((g, k) => (green[k] = g + short[k] - spare[k] * taken));
  }
  const long = sum(green) + sum(between);
  const timing = new Map<Link, Timing>();
  let start = 0;
  phases.forEach((phase, k) => {
    for (const link of phase) timing.set(link, { cycle: long, shift: (link.arrival.light!.shift * long) / SHIFTS_FOR - start, green: green[k], yellow: yellowOf(link), phase: k });
    start += green[k] + between[k];
  });
  return { cycle: long, phases, timing };
}

const programs = new WeakMap<Node, Program>();
/** The program of a junction. It is made when somebody sees it for the first time, and stays the same. */
export function programAt(node: Node): Program {
  let program = programs.get(node);
  if (!program) programs.set(node, (program = makeProgram(node)));
  return program;
}

const timings = new WeakMap<object, Timing>();
/** The light belongs to the approach, so a copy of an arrival still knows its program. */
function timingOf({ light, node }: Arrival): Timing | null {
  if (!light) return null;
  let timing = timings.get(light);
  if (!timing) for (const [link, own] of programAt(node).timing) {
    timings.set(link.arrival.light!, own);
    if (link.arrival.light === light) timing = own;
  }
  return timing ?? null;
}

const within = ({ cycle, shift }: Timing, time: number) => (((time + shift) % cycle) + cycle) % cycle;

/** The traffic light that a driver sees who arrives here. Without one, the way is always free. */
export function lightState(arrival: Arrival, time: number): Light {
  const timing = timingOf(arrival);
  if (!timing) return 'green';
  const t = within(timing, time);
  if (t < timing.green) return 'green';
  if (t < timing.green + timing.yellow) return 'yellow';
  return t < timing.cycle - RED_YELLOW ? 'red' : 'redyellow';
}

/** The seconds after which the light of this approach repeats */
export const cycleOf = (arrival: Arrival) => timingOf(arrival)?.cycle ?? 0;
/** The number of its phase: approaches with the same one are green together. */
export const phaseOf = (arrival: Arrival) => timingOf(arrival)?.phase ?? 0;

/** Seconds since these cars have got red, and until they get green again; null while they may drive */
export function redTime(arrival: Arrival, time: number): { since: number; until: number } | null {
  const timing = timingOf(arrival);
  if (!timing) return null;
  const t = within(timing, time);
  const since = t - timing.green - timing.yellow;
  return since < 0 ? null : { since, until: timing.cycle - t };
}
