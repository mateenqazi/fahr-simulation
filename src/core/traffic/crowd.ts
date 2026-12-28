import type { Density } from '../hazards';
import { firstLane, type Control, type Link, type Point } from '../town';

/** How the traffic of one time of the day gathers around the driver */
export interface Crowd {
  /** In a large town, new cars begin up to `most` metres away, and those farther than `far` begin anew. */
  most: number;
  far: number;
  /** A new car keeps so many metres to all others. */
  apart: number;
  /** The part of the cars that begins in a queue before a junction, and the most cars of such a queue */
  queued: number;
  row: number;
  /** Do drivers prefer main streets, and streets that lead to the driver? Otherwise, they turn anywhere. */
  gathers: boolean;
  /** Seconds that a car keeps behind the one in front, and how fast people drive compared with usual */
  gap: number;
  haste: number;
}

const USUAL: Crowd = { most: 420, far: 520, apart: 0, queued: 0, row: 0, gathers: false, gap: 1.3, haste: 1 };
/** With few cars, two of them seldom meet. In busy times, everybody comes to the same junctions at once, and drives closer together. */
export const CROWDS: Record<Density, Crowd> = {
  quiet: { ...USUAL, apart: 110 },
  light: { ...USUAL, apart: 60 },
  normal: USUAL,
  dense: { most: 360, far: 440, apart: 0, queued: 0.4, row: 3, gathers: true, gap: 1.2, haste: 1.01 },
  rush: { most: 320, far: 400, apart: 0, queued: 0.6, row: 4, gathers: true, gap: 1.1, haste: 1.03 },
};

/** How many people drive towards a junction of this kind in busy times. Main streets have lights or priority. */
const DRAW: Record<Control, number> = { light: 3, priority: 2, yield: 1.6, stop: 1.6, right: 0.7, bend: 0.8 };
/** A street with one car on so many metres of each lane is full: people look for another way. */
const FULL = 13;
/** Closer than this to the driver, nobody has to come closer. */
const CLOSE = 90;

/** Is this road a main street, and does it lead to a junction where many people meet? */
export const drawOf = ({ road, lanes, arrival }: Link) => DRAW[arrival.control] * (road.limit > 30 ? 1.8 : 1) * (lanes.length > 1 ? 1.4 : 1);

/** Where `on` cars are on this road already, fewer want to go there. */
export const roomOn = (link: Link, on: number) => Math.max(0.04, 1 - (on * FULL) / (link.path.length * (link.lanes.length - firstLane(link))));

/** Roads that lead closer to `p` are preferred to those that lead away. */
export function towards(link: Link, p: Point) {
  const [before, after] = [Math.hypot(link.from.x - p.x, link.from.z - p.z), Math.hypot(link.to.x - p.x, link.to.z - p.z)];
  if (Math.min(before, after) < CLOSE) return 1;
  return after < before - 15 ? 2.2 : after > before + 15 ? 0.5 : 1;
}

/** One of these, by chance; those with a larger weight more often */
export function pick<T>(list: readonly T[], weightOf: (item: T) => number, random: () => number): T {
  const weights = list.map(weightOf);
  let rest = random() * weights.reduce((sum, w) => sum + w, 0);
  for (let k = 0; k < list.length; k++) if ((rest -= weights[k]) < 0) return list[k];
  return list[list.length - 1];
}
