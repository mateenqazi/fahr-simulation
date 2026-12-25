import type { Point } from './geometry';
import { HALF_ROAD, type Link, type Network } from './network';

const FULL = Math.PI * 2;

/** The land between roads. The links go around it and have it on their right side. */
export interface Face {
  links: Link[];
  /** The land around the whole town */
  isOutside: boolean;
}

/** Where a road goes on when one keeps to the right side of it */
function nextAlong(link: Link) {
  const { arms } = link.to;
  const k = arms.findIndex((arm) => arm.in === link);
  return arms[(k + arms.length - 1) % arms.length].out;
}

/** Twice the area; negative when the points go around against the clock, seen from above */
const area = (points: readonly Point[]) =>
  points.reduce((sum, p, k) => {
    const q = points[(k + 1) % points.length];
    return sum + p.x * q.z - q.x * p.z;
  }, 0);

/** All pieces of land into which the roads divide the world */
export function facesOf(network: Network): Face[] {
  const left = new Set(network.links);
  const faces: Face[] = [];
  for (const first of network.links) {
    if (!left.has(first)) continue;
    const links: Link[] = [];
    for (let link = first; left.has(link); link = nextAlong(link)) {
      left.delete(link);
      links.push(link);
    }
    faces.push({ links, isOutside: area(links.flatMap((l) => l.path.points.slice(0, -1))) <= 0 });
  }
  return faces;
}

/**
 * A line around a face, `offset` metres beside the centre of the roads. Corners between roads are round;
 * the outside of a bend is pointed.
 */
export function outline({ links }: Face, offset: number, radius: number): Point[] {
  const corners = links.map((link, k) => {
    const exit = links[(k + 1) % links.length];
    const back = link.path.pose(link.path.length).heading + Math.PI;
    const angle = (((back - exit.path.pose(0).heading) % FULL) + FULL) % FULL || FULL;
    // Around the end of a road, all lines keep their distance to each other.
    if (link.road === exit.road) return { angle, trim: HALF_ROAD - offset };
    const isStraight = Math.abs(angle - Math.PI) < 0.01;
    const round = angle < Math.PI && !isStraight ? radius : 0;
    return { angle, trim: (offset + round) / Math.tan(angle / 2), round };
  });
  const points: Point[] = [];
  links.forEach((link, k) => {
    const { path } = link;
    const start = corners[(k + corners.length - 1) % corners.length].trim;
    const corner = corners[k];
    const end = path.length - corner.trim;
    points.push(path.beside(start, offset));
    let at = 0;
    for (let n = 1; n < path.points.length - 1; n++) {
      at += Math.hypot(path.points[n].x - path.points[n - 1].x, path.points[n].z - path.points[n - 1].z);
      if (at > start + 0.5 && at < end - 0.5) points.push(path.beside(at, offset));
    }
    points.push(path.beside(end, offset));
    if (!corner.round) return;
    // From here around the middle of the corner to the start of the next road
    const middle = path.beside(end, offset + corner.round);
    const { heading } = path.pose(path.length);
    const turned = Math.PI - corner.angle;
    const steps = Math.max(2, Math.ceil((turned / (Math.PI / 2)) * 20));
    for (let n = 1; n < steps; n++) {
      const a = heading + (turned * n) / steps;
      // The kerb lies on the left of the middle, seen in the direction of the way.
      points.push({ x: middle.x - Math.cos(a) * corner.round, z: middle.z - Math.sin(a) * corner.round });
    }
  });
  // Neighbours that are the same place would disturb the drawing.
  return points.filter((p, k) => {
    const q = points[(k + 1) % points.length];
    return Math.hypot(p.x - q.x, p.z - q.z) > 0.001;
  }).map(({ x, z }) => ({ x, z }));
}
