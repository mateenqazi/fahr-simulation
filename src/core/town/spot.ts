import { isBusOnly } from './busLanes';
import type { Point, Pose } from './geometry';
import { laneAt, lanePoint } from './lanes';
import type { Link } from './network';
import type { Town } from './Town';

/** An exact place in a lane where a drive begins */
export type StartSpot = Pose & { link: Link };

/** Metres that stay free to the junctions at both ends */
const SPACE = 6;

/** The place in a lane that is nearest to a point. With a heading, it looks in that direction if this is allowed. Null where nobody may drive. */
export function spotAt(town: Town, p: Point, heading?: number): StartSpot | null {
  const { network } = town;
  const { link: wanted } = network.linkOf(p, heading ?? 0);
  const { road } = wanted;
  // Without a direction, the side of the road decides, as for a real car.
  const { along: there, right } = road.path.project(p);
  let link = heading === undefined ? road.links[right >= 0 ? 0 : 1] : wanted;
  if (link.closed) {
    if (heading !== undefined) return null;
    link = link === road.links[0] ? road.links[1] : road.links[0];
    if (link.closed) return null;
  }
  const along = link === road.links[0] ? there : road.path.length - there;
  const [first, last] = [link.from.reach + SPACE, link.path.length - link.to.reach - SPACE];
  const at = last < first ? (first + last) / 2 : Math.min(last, Math.max(first, along));
  // Nobody begins in a bus lane.
  const lane = Math.max(laneAt(link, link === road.links[0] ? right : -right), isBusOnly(link, at) ? 1 : 0);
  return { ...lanePoint(link, at, lane), link };
}
