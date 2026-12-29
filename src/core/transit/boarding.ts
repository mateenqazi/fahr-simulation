import type { Link, Point, Town } from '../town';

/**
 * How people reach a vehicle at a stop.
 * - `pavement`: it stands at the kerb, nobody can drive between it and the people
 * - `island`: a platform of its own in the road, with a lane on its right side. The simplified road has no room for it, so no people are shown there.
 * - `carriageway`: people step over a lane, because the map knows no platform
 */
export type Boarding = 'pavement' | 'island' | 'carriageway';

export interface StopSide {
  boarding: Boarding;
  /** `platform`: a mapped platform lies on the right side. `kerb`: none is mapped, but the vehicle stands at the right kerb. `lane`: neither; people come over the lane on the right, as section 20 (2) StVO expects it. */
  evidence: 'platform' | 'kerb' | 'lane';
}

/** A platform belongs to a stop when a part of it lies within so many metres along the track, and to the side. */
const NEAR = { along: 30, side: 18 };
/** The same stop has its platform farther away, behind the next junction. */
const ELSEWHERE = 75;

/** Metres to the right of the centre line to the middle of each mapped platform beside this place */
export function platformsBeside(town: Town, link: Link, along: number): { right: number; name: string }[] {
  const at = link.path.pose(along);
  return [...(town.details?.platforms.near(at, NEAR.along + NEAR.side) ?? [])].flatMap(({ shape, name, x, z }) => {
    const points: Point[] = shape.length ? shape : [{ x, z }];
    const beside = points.map((p) => link.path.project(p)).filter((p) => Math.abs(p.along - along) <= NEAR.along && p.far < NEAR.side);
    return beside.length ? [{ right: beside.reduce((sum, p) => sum + p.right, 0) / beside.length, name }] : [];
  });
}

/**
 * On which side do people get on a tram that stands here in the lane next to the middle? Trams in this direction have their platform on the
 * right. Null: the only platform lies on the left, so the stop belongs to the trams that come from ahead.
 */
export function sideAtTrack(town: Town, link: Link, along: number, name: string): StopSide | null {
  const isAtKerb = link.lanes.length === 1;
  const lane = link.lanes[link.lanes.length - 1];
  const found = platformsBeside(town, link, along);
  // The middle of the platform has to be beside the tram and not below it.
  if (found.some((p) => p.right > lane)) return { boarding: isAtKerb ? 'pavement' : 'island', evidence: 'platform' };
  if (found.length) return null;
  const at = link.path.pose(along);
  const isElsewhere = [...(town.details?.platforms.near(at, ELSEWHERE) ?? [])].some((p) => p.name === name && Math.hypot(p.x - at.x, p.z - at.z) < ELSEWHERE);
  if (isElsewhere) return null;
  return isAtKerb ? { boarding: 'pavement', evidence: 'kerb' } : { boarding: 'carriageway', evidence: 'lane' };
}

/** Buses always stop in the right lane, with their doors at the kerb. */
export const AT_BUS_STOP: StopSide = { boarding: 'pavement', evidence: 'kerb' };
