import type { Link } from '../town';

/** Metres before a junction from which each step makes sense: first the mirror, then the signal, then the shoulder */
export const STEPS = { mirror: 60, signal: 50, slow: 25, shoulder: 14 };
/** Metres between two steps on a road that is too short for these distances */
const CLOSE = 6;

/** Metres of road between two junctions or bends */
const freeRoad = ({ path, from, to }: Link) => path.length - from.reach - to.reach;

/** Does the road before the junction begin later than the usual place for this step? */
export const isTooShort = (link: Link, step: keyof typeof STEPS) => freeRoad(link) < STEPS[step];

/**
 * Where a driver looks into the mirror, signals and looks over the shoulder, in metres along the road. On a short road,
 * the steps begin directly behind the last junction or bend: the exam does not count what was done before it.
 */
export function stepsOn(link: Link) {
  const end = link.path.length - link.to.reach;
  const gap = Math.min(CLOSE, freeRoad(link) / 4);
  return (['mirror', 'signal', 'shoulder'] as const).map((step, n) => ({
    step, along: Math.max(end - STEPS[step], link.from.reach + (n + 1) * gap),
  }));
}
