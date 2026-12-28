import type { Pose } from './geometry';
import type { Link } from './network';
import type { Town } from './Town';

/** The near edge of the stop line, in metres before the junction */
export const LINE_EDGE = 0.65;
/** The usual place of the pole: metres into the junction and from the kerb */
const POLE = { along: 0.3, beside: 0.75 };

/**
 * Where the traffic light of a link stands. The map often has its signal on the stop line in the lane, so only the place
 * along the road is taken from it, and never one before the usual place: there the driver at the line could not see it.
 */
export function signalPole(link: Link, town: Town): Pose {
  const place = (along: number) => link.path.beside(link.path.length - link.to.reach + POLE.along + along, link.road.half + POLE.beside);
  const usual = place(0);
  let shift = 0, nearest = 5;
  for (const point of town.details?.signals.near(usual, 5) ?? []) {
    const dx = point.x - usual.x, dz = point.z - usual.z;
    const along = dx * Math.sin(usual.heading) - dz * Math.cos(usual.heading);
    const distance = Math.hypot(dx, dz);
    if (distance >= nearest || along > 0.4 || along < -2.5) continue;
    nearest = distance;
    shift = Math.max(0, along);
  }
  return shift ? place(shift) : usual;
}
