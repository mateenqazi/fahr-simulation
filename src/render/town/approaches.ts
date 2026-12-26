import type { Link, Pose, Town } from '../../core/town';
import type { Part } from './part';

/** Gives the place `along` metres past the middle of the junction and `right` metres beside the centre line. */
type Place = (along: number, right: number) => Pose;

/** Calls back for each road that reaches a junction, seen by a driver on this road. */
export function eachApproach({ nodes }: Pick<Part, 'nodes'>, visit: (link: Link, at: Place) => void) {
  for (const node of nodes)
    for (const { in: link } of node.arms) visit(link, (along, right) => link.path.beside(link.path.length + along, right));
}

/** Is a place this many metres before the junction still on the road and behind the junction before? */
export const hasRoom = (link: Link, metres: number) => metres < link.path.length - link.from.reach;

/** Is a place this many metres before the junction clear of the wide mouth of a roundabout? */
export const isBeforeRing = ({ to }: Link, metres: number) => !to.round || metres > to.reach + 1;

/** Is there a building at this place or close to it? */
export const isTight = (town: Town, { x, z }: Pose, space = 0.8) =>
  [[0, 0], [space, 0], [-space, 0], [0, space], [0, -space]].some(([dx, dz]) => town.hitsBuilding({ x: x + dx, z: z + dz }));
