import { PRACTICE_TOWN, turnBetween, type Link, type Turn } from '../../src/core/town';

/** Directions in the practice town: north, east, south, west */
export type Quarter = 0 | 1 | 2 | 3;

const { network } = PRACTICE_TOWN;

/** The junction in column i and row j of the practice town */
export const nodeAt = (i: number, j: number) => network.nodes.find((n) => n.x === i * 100 && n.z === j * 100)!;

/** The road on which a car arrives at junction (i, j) when it drives to the north (0), east (1), south (2) or west (3) */
export function linkTo(i: number, j: number, quarter: Quarter): Link {
  const wanted = (quarter * Math.PI) / 2;
  const arm = nodeAt(i, j).arms.find((a) => Math.cos(a.in.arrival.heading - wanted) > 0.99);
  if (!arm) throw new Error(`no road leads to ${i}, ${j} with direction ${quarter}`);
  return arm.in;
}

/** The road behind the junction after this turn */
export function exitOf(link: Link, turn: Turn): Link {
  const arm = link.to.arms.find((a) => turnBetween(link.arrival.heading, a.heading) === turn);
  if (!arm) throw new Error(`there is no way ${turn}`);
  return arm.out;
}
