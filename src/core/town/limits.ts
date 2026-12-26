import { angleBetween } from './geometry';
import { exitsOf } from './lanes';
import { isAllowed, type LimitSection, type Link, type Road } from './network';

/** Metres behind a junction where the signs with the limit stand */
export const LIMIT_SIGN = 5;
/** Metres between two signs that follow each other */
const NEXT_SIGN = 6;
/** Without a sign, this is allowed in a town. */
const TOWN = 50;

/** A sign that a driver on this link passes `along` metres after its start */
export interface LimitSign {
  kind: 'limit' | 'zone' | 'zoneEnd';
  limit: number;
  along: number;
}

const lastOf = (link: Link) => link.limits[link.limits.length - 1];
/** The roads from which somebody can come into this one. At the end of a dead end, that is only the same road. */
const arrivals = (link: Link) => {
  const { arms } = link.from;
  return arms.map((arm) => arm.in).filter((l) => (arms.length === 1 || l.road !== link.road) && isAllowed(l) && !l.forbidden?.has(link));
};
/**
 * Does somebody who drives from one stretch into the other leave or enter a zone? In small streets, the data often does
 * not say whether a limit belongs to a zone. As long as the limit is the same, that changes nothing for the driver.
 */
const isOther = (zone: LimitSection, other: LimitSection, road: Road) => zone[1] !== other[1] || (!other[2] && !road.plain);

/** The sign behind the junction with the limit of this road, if it needs one */
function signAtStart(link: Link, inCity: boolean): 'limit' | 'zone' | null {
  const own = link.limits[0];
  const came = arrivals(link);
  if (own[2]) return came.some((l) => isOther(own, lastOf(l), l.road)) ? 'zone' : null;
  // Among small streets with the same limit, only those that lead into them have the sign.
  if (link.road.plain && link.from.arms.every((arm) => arm.out.limits[0][1] === own[1] && lastOf(arm.in)[1] === own[1])) return null;
  if (own[1] !== TOWN) return 'limit';
  // In a town, 50 is normal; it needs a sign only after another limit. The end of a zone says it, too.
  return inCity && came.some((l) => !lastOf(l)[2] && lastOf(l)[1] !== TOWN) ? 'limit' : null;
}

/** Does the zone end at the end of this link? Then all roads behind the junction are outside, or say again what counts there. */
export function endsZone(link: Link) {
  const own = lastOf(link);
  if (!own[2] || link.to.arms.length < 2) return false;
  const exits = exitsOf(link);
  const leaves = (exit: Link) => isOther(own, exit.limits[0], exit.road);
  return exits.some(leaves) && exits.every((exit) => leaves(exit) || !!signAtStart(exit, true));
}

/** All signs with limits on the way along a link, in the order in which one passes them */
export function limitSigns(link: Link, inCity = true): LimitSign[] {
  const signs: LimitSign[] = [];
  const start = link.from.reach + LIMIT_SIGN;
  link.limits.forEach((own, k) => {
    const along = k ? own[0] : start;
    // The zone that ends here
    const zone = k
      ? [link.limits[k - 1]].find((before) => before[2] && isOther(before, own, link.road))
      : arrivals(link).filter((l) => lastOf(l)[2] && isOther(lastOf(l), own, link.road) && !endsZone(l)).map(lastOf)[0];
    const isOver = !!zone && !own[2];
    if (isOver) signs.push({ kind: 'zoneEnd', limit: zone[1], along });
    const again = k === 0 ? signAtStart(link, inCity) : own[2] ? 'zone' : link.limits[k - 1][2] && (!isOver || own[1] === TOWN) ? null : 'limit';
    if (again) signs.push({ kind: again, limit: own[1], along: isOver ? along + NEXT_SIGN : along });
  });
  if (endsZone(link)) signs.push({ kind: 'zoneEnd', limit: lastOf(link)[1], along: link.path.length - link.to.reach - LIMIT_SIGN });
  return signs;
}

/** The limit at a place on a link. Where the sign of a road has not come yet, the higher limit of the junction counts. */
export function limitOn(link: Link, along: number) {
  let limit = link.limits[0][1];
  for (const [from, own] of link.limits) if (from <= along) limit = own;
  if (along < link.from.reach + LIMIT_SIGN) for (const l of arrivals(link)) limit = Math.max(limit, lastOf(l)[1]);
  if (along > link.path.length - link.to.reach - LIMIT_SIGN && endsZone(link))
    for (const exit of exitsOf(link)) limit = Math.max(limit, exit.limits[0][1]);
  return limit;
}

/** The limit for a place beside the centre line. Without a direction, cars drive on the right. */
export function limitAcross({ links: [forth, back], path, oneway }: Road, along: number, right: number, heading?: number) {
  const there = () => limitOn(forth, along);
  if (oneway) return there();
  const here = () => limitOn(back, path.length - along);
  if (heading === undefined) return right >= 0 ? there() : here();
  const same = Math.cos(angleBetween(path.pose(along).heading, heading));
  // Who crosses this road belongs to neither direction.
  if (Math.abs(same) < 0.5) return Math.max(there(), here());
  return same > 0 ? there() : here();
}
