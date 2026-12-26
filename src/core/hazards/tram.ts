import { exitsOf, turnInto, type Link, type Town } from '../town';

const lines = new WeakMap<Town, Set<Link>>();

/** Where the next piece of a tram line is: only straight on, on a large street */
export const tramExit = (link: Link): Link | null =>
  exitsOf(link).find((exit) => isLarge(exit) && (link.arrival.control === 'bend' || turnInto(link, exit) === 'straight')) ?? null;
const isLarge = (link: Link) => link.lanes.length > 1 && !link.road.oneway && !link.closed;

/** A line needs this length in metres. */
const SHORTEST = 350;

/**
 * Trams drive in the middle of large streets. The map has no rails, so these lines are not the real ones of Frankfurt.
 */
export function tramLinks(town: Town): Set<Link> {
  let known = lines.get(town);
  if (known) return known;
  known = new Set();
  for (const first of town.network.links) {
    if (!isLarge(first) || known.has(first)) continue;
    const line = new Set<Link>();
    for (let link: Link | null = first; link && !line.has(link); link = tramExit(link)) line.add(link);
    if ([...line].reduce((sum, l) => sum + l.path.length, 0) >= SHORTEST) for (const l of line) known.add(l);
  }
  lines.set(town, known);
  return known;
}
