import { isInside } from './buildings';
import type { Point } from './geometry';
import { cornerOf, type Link, type Network } from './network';
import { arc, mouthOf } from './roundabout';

const FULL = Math.PI * 2;

/** The land between roads. The links go around it and have it on their right side. */
export interface Face {
  links: Link[];
  /** The land around the whole town */
  isOutside: boolean;
}

/** Where a road goes on when one keeps to the right side of it */
export function nextAlong(link: Link) {
  const { arms } = link.to;
  const k = arms.findIndex((arm) => arm.in === link);
  return arms[(k + arms.length - 1) % arms.length].out;
}

/** The road from which one comes on the same pavement */
export function lastAlong(link: Link) {
  const { arms } = link.from;
  const k = arms.findIndex((arm) => arm.out === link);
  return arms[(k + 1) % arms.length].in;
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
 * A line around a face, `beyond` metres behind the kerb. Corners between roads are round; the outside of a bend is pointed.
 */
export function outline({ links }: Face, beyond: number, radius: number): Point[] {
  const corners = links.map((link, k) => {
    const exit = links[(k + 1) % links.length];
    // Around the end of a road, all lines keep their distance to each other.
    if (link.road === exit.road) return { angle: FULL, before: -beyond, after: -beyond, round: 0, ring: 0 };
    const back = link.path.pose(link.path.length).heading + Math.PI;
    const angle = (((back - exit.path.pose(0).heading) % FULL) + FULL) % FULL || FULL;
    const [a, b] = [link.road.half + beyond, exit.road.half + beyond];
    const node = link.to;
    if (node.round) {
      const outer = node.round.outer + beyond;
      const [first, second] = [mouthOf(outer, a, radius), mouthOf(outer, b, radius)];
      const ring = angle - first.angle - second.angle;
      // Along the outer circle; roads that meet before it have a normal corner.
      if (ring >= 0) return { angle, before: first.along, after: second.along, round: radius, ring: outer, from: first.angle, over: ring };
    }
    const { step } = cornerOf(angle, a, b, 0);
    const round = angle < Math.PI && !step ? radius : 0;
    const [before, after] = cornerOf(angle, a, b, round).trims;
    return { angle, before, after, round, ring: 0 };
  });
  const points: Point[] = [];
  links.forEach((link, k) => {
    const { path } = link;
    const offset = link.road.half + beyond;
    const start = corners[(k + corners.length - 1) % corners.length].after;
    const corner = corners[k];
    const end = path.length - corner.before;
    points.push(path.beside(start, offset));
    let at = 0;
    for (let n = 1; n < path.points.length - 1; n++) {
      at += Math.hypot(path.points[n].x - path.points[n - 1].x, path.points[n].z - path.points[n - 1].z);
      if (at > start + 0.5 && at < end - 0.5) points.push(path.beside(at, offset));
    }
    points.push(path.beside(end, offset));
    if (corner.ring) {
      const arm = path.pose(path.length).heading + Math.PI;
      const [first, last] = [arm - corner.from!, arm - corner.from! - corner.over!];
      const next = arm - corner.angle;
      const from = (heading: number, metres: number) => ({ x: link.to.x + Math.sin(heading) * metres, z: link.to.z - Math.cos(heading) * metres });
      const step = 0.4;
      if (corner.round) points.push(...arc(from(first, corner.ring + corner.round), corner.round, arm + Math.PI / 2, first + Math.PI, step).slice(1, -1));
      points.push(...arc(link.to, corner.ring, first, last));
      if (corner.round) points.push(...arc(from(last, corner.ring + corner.round), corner.round, last + Math.PI, next - Math.PI / 2 + 2 * Math.PI, step).slice(1, -1));
      return;
    }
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

/** Metres from the kerb to the end of the pavement */
export const PAVED = 3.5;

/** The edge of the land behind the pavement. Null for a small traffic island, which is paved completely. */
export function lawnOf(face: Face, kerb: readonly Point[]): Point[] | null {
  const lawn = outline(face, PAVED, 0);
  // Only a small piece of land can be too narrow.
  if (face.isOutside || kerb.length > 800) return lawn;
  return area(lawn) > 20 && lawn.every((p) => isInside(p, kerb)) ? lawn : null;
}

export type Box = readonly [x0: number, x1: number, z0: number, z1: number];

/** One line around an area with a hole: it goes to the hole and back on the same way. */
export function aroundHole(border: readonly Point[], hole: readonly Point[]): Point[] {
  const [first] = border;
  let [near, far] = [0, Infinity];
  hole.forEach((p, k) => {
    const d = Math.hypot(p.x - first.x, p.z - first.z);
    if (d < far) [near, far] = [k, d];
  });
  const turned = [...hole.slice(near), ...hole.slice(0, near), hole[near]];
  // The hole has to go the other way round.
  if (Math.sign(area(border)) === Math.sign(area(hole))) turned.reverse();
  return [...border, first, ...turned];
}

/** The part of an area inside of a box. Parts that do not touch each other stay connected along the border of the box. */
export function cutOut(line: readonly Point[], [x0, x1, z0, z1]: Box): Point[] {
  let points = [...line];
  const sides: [(p: Point) => number, (a: Point, b: Point, t: number) => Point][] = [
    [(p) => p.x - x0, (a, b, t) => ({ x: x0, z: a.z + (b.z - a.z) * t })],
    [(p) => x1 - p.x, (a, b, t) => ({ x: x1, z: a.z + (b.z - a.z) * t })],
    [(p) => p.z - z0, (a, b, t) => ({ x: a.x + (b.x - a.x) * t, z: z0 })],
    [(p) => z1 - p.z, (a, b, t) => ({ x: a.x + (b.x - a.x) * t, z: z1 })],
  ];
  for (const [inside, meet] of sides) {
    const next: Point[] = [];
    points.forEach((b, k) => {
      const a = points[(k + points.length - 1) % points.length];
      const [da, db] = [inside(a), inside(b)];
      if (da >= 0 !== db >= 0) next.push(meet(a, b, da / (da - db)));
      if (db >= 0) next.push(b);
    });
    points = next;
  }
  return points.filter((p, k) => {
    const q = points[(k + 1) % points.length];
    return Math.abs(p.x - q.x) + Math.abs(p.z - q.z) > 0.001;
  });
}
