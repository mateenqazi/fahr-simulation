import { exitsOf, turnInto } from './lanes';
import type { Link, Road } from './network';

/** Metres along the direction from its start; 1 taxis and 2 bicycles may use it too; the times, as they are written in the map */
type BusLaneEntry = [from: number, to: number, who: number, hours?: string];

/** The file that tools/importBusLanes.mjs writes */
export interface BusLaneFile {
  date: string;
  /** Number of roads in streets.json. For another map, the numbers of the directions would be wrong. */
  roads: number;
  count: Record<string, number>;
  /** By the number of the direction */
  lanes: Record<string, BusLaneEntry>;
  /** Directions with a green arrow for bicycles at the light */
  arrows: number[];
}

/** A Busfahrstreifen: the right one of two lanes. Cars may only cross it to turn right. */
export interface BusLane {
  /** Metres along the link */
  from: number;
  to: number;
  /** From here on the line is broken, and cars that turn right change over. */
  open: number;
  taxi: boolean;
  bicycle: boolean;
  /** Only on the sign: nobody knows the exact time in the simulator, so the lane counts always. */
  hours?: string;
}

/** Metres before the junction on which cars cross the bus lane. A car needs about three seconds to change over. */
export const CROSS_BUS_LANE = 40;
/** A bus lane that ends closer to the junction than this goes on to its line. */
const TO_LINE = 12;

const lanes = new WeakMap<Link, BusLane>();
const arrows = new WeakSet<Link>();

/** Writes down the bus lanes of a new city. It has to happen before anybody asks for the exits of a lane. */
export function setBusLanes(file: BusLaneFile, roads: readonly Road[]) {
  const linkOf = (id: number) => roads[id >> 1]?.links[id & 1];
  for (const [id, [from, last, who, hours]] of Object.entries(file.lanes)) {
    const link = linkOf(Number(id));
    if (!link || link.lanes.length < 2 || link.closed) continue;
    const end = link.path.length - link.to.reach;
    const to = end - last < TO_LINE ? end : last;
    const turnsRight = link.arrival.control !== 'bend' && exitsOf(link).some((exit) => turnInto(link, exit) === 'right');
    lanes.set(link, { from, to, open: turnsRight ? Math.max(from, Math.min(to, end - CROSS_BUS_LANE)) : to, taxi: !!(who & 1), bicycle: !!(who & 2), ...(hours && { hours }) });
  }
  for (const id of file.arrows) if (linkOf(id)) arrows.add(linkOf(id));
}

export const busLaneOf = (link: Link): BusLane | undefined => lanes.get(link);

/** Is this place on the link in a part of the bus lane that is not for cars? */
export function isBusOnly(link: Link, along: number) {
  const lane = lanes.get(link);
  return !!lane && along > lane.from && along < lane.open;
}

/** The lane in which a car begins or comes into this road: beside the bus lane, if there is one */
export const firstLane = (link: Link) => (lanes.has(link) ? link.lanes.length - 1 : 0);

export const hasGreenArrow = (link: Link) => arrows.has(link);
