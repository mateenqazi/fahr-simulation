import { angleBetween, Path, type Point, type Pose } from './geometry';
import type { Link, Node } from './network';

const FULL = Math.PI * 2;
/** Width of the road around the island, in metres */
const RING = 6.5;
/** Cars drive into the ring and out of it in a bend of at most this radius. */
const SOFT = 12;
/** Metres between two points of a bend */
const STEP = 0.8;
/** Metres behind the middle of an exit in which a car has passed it */
export const PASSED = 2;

/** The road around the island of a roundabout: the radius in its middle, at the island and at the outer kerb */
export interface Round {
  radius: number;
  inner: number;
  outer: number;
}

export const roundOf = (radius: number): Round => ({ radius, inner: radius - RING / 2, outer: radius + RING / 2 });

const turnOf = (angle: number) => ((angle % FULL) + FULL) % FULL;
const headingTo = (from: Point, to: Point) => Math.atan2(to.x - from.x, from.z - to.z);
const beyond = ({ x, z }: Point, heading: number, metres: number): Point => ({ x: x + Math.sin(heading) * metres, z: z - Math.cos(heading) * metres });

/**
 * Where the kerb of an arm, `beside` metres from its centre line, goes over into the outer circle with a corner of this radius:
 * the angle between the arm and the middle of the corner, and the metres along the arm at which the corner begins.
 */
export function mouthOf(outer: number, beside: number, corner: number) {
  const angle = Math.asin((beside + corner) / (outer + corner));
  return { angle, along: Math.cos(angle) * (outer + corner) };
}

/** Points on a circle from one direction to another one. Both are seen from its middle; the way may go either way round. */
export function arc(middle: Point, radius: number, from: number, to: number, step = STEP): Point[] {
  const count = Math.max(2, Math.ceil((Math.abs(to - from) * radius) / step));
  return Array.from({ length: count + 1 }, (_, k) => beyond(middle, from + ((to - from) * k) / count, radius));
}

/** The edge of the island, `inside` metres behind its kerb */
export const islandOf = (node: Point, round: Round, inside = 0) => arc(node, round.inner - inside, 0, FULL).slice(0, -1);

/** A lane at a roundabout: how it touches the ring with a bend to the right */
function bendAt(node: Point, { radius }: Round, lane: Pose, side: -1 | 1) {
  const [fx, fz] = [Math.sin(lane.heading), -Math.cos(lane.heading)];
  const [dx, dz] = [lane.x - node.x, lane.z - node.z];
  const right = dz * fx - dx * fz;
  const far = Math.abs(dx * fx + dz * fz);
  const bend = Math.max(3, Math.min(SOFT, (far ** 2 - radius ** 2 + right ** 2) / (2 * (radius - right))));
  const along = side * Math.sqrt((radius + bend) ** 2 - (right + bend) ** 2);
  const middle = { x: node.x + fx * along - fz * (right + bend), z: node.z + fz * along + fx * (right + bend) };
  return { bend, right, middle, start: { x: node.x + fx * along - fz * right, z: node.z + fz * along + fx * right } };
}

/** The way from the end of one lane into the ring, against the clock around the island, and out into another lane */
export function aroundIsland(node: Point, round: Round, a: Pose, b: Pose): Point[] {
  const [into, out] = [bendAt(node, round, a, -1), bendAt(node, round, b, 1)];
  const [first, last] = [headingTo(node, into.middle), headingTo(node, out.middle)];
  const arm = a.heading + Math.PI;
  // All the way round for a car that turns back
  const between = Math.abs(angleBetween(arm, b.heading)) < 1e-3 ? FULL : turnOf(arm - b.heading);
  const ring = between - angleBetween(first, arm) - angleBetween(b.heading, last);
  const points: Point[] = [{ x: a.x, z: a.z }];
  const isApart = (p: Point) => Math.hypot(p.x - points[points.length - 1].x, p.z - points[points.length - 1].z) > STEP / 2;
  // Very short pieces would look like sharp bends.
  const add = (more: Point[]) => more.forEach((p) => isApart(p) && points.push(p));
  if (ring >= 0) {
    const [from, to] = [headingTo(into.middle, into.start), headingTo(into.middle, node)];
    const [back, end] = [headingTo(out.middle, node), headingTo(out.middle, out.start)];
    add(arc(into.middle, into.bend, from, from + angleBetween(from, to)));
    add(arc(node, round.radius, first, first - ring));
    add(arc(out.middle, out.bend, back, back + angleBetween(back, end)));
  } else {
    // Two arms close to each other: one bend to the right, without a way along the island
    const turned = angleBetween(a.heading, b.heading);
    const cross = Math.sin(turned);
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const before = (-dx * Math.cos(b.heading) - dz * Math.sin(b.heading)) / cross;
    const after = (dx * Math.cos(a.heading) + dz * Math.sin(a.heading)) / cross;
    // As far from the kerb as in a normal junction, whose corners have a radius of 5 metres, but never nearer to the island than the ring
    const half = Math.sin(between / 2);
    const nearest = Math.max(round.radius, (9 / half) * (1 - half) + 2);
    const right = (into.right + out.right) / 2;
    const widest = ((nearest - right) / (1 - half)) * half - right;
    const bend = Math.min(widest, Math.min(before, after) / Math.tan(turned / 2));
    const piece = bend * Math.tan(turned / 2);
    const start = beyond(a, a.heading, before - piece);
    const middle = beyond(start, a.heading + Math.PI / 2, bend);
    add(arc(middle, bend, a.heading - Math.PI / 2, a.heading - Math.PI / 2 + turned));
  }
  if (!isApart(b)) points.pop();
  return [...points, { x: b.x, z: b.z }];
}

/** Can a driver take this road? The way into a dead end is allowed too. */
const isExit = ({ closed, isDeadEnd }: Link) => !closed || isDeadEnd;

/** The exits in the order in which a car passes them that comes from this road; its own road is the last one. */
export function exitsInRing(link: Link): Link[] {
  const { arms } = link.to;
  const own = arms.findIndex((arm) => arm.in === link);
  return arms.map((_, k) => arms[(own + 2 * arms.length - 1 - k) % arms.length].out).filter(isExit);
}

/** "The second exit" is 2. */
export const exitNumber = (link: Link, exit: Link) => exitsInRing(link).indexOf(exit) + 1;

/** Metres along the way through a roundabout from which one signals, and at which the car leaves the ring */
export function stepsInRing(link: Link, exit: Link, way: Path): { signal: number; leave: number } {
  const node = link.to;
  const { radius, outer } = node.round!;
  let [inside, leave] = [false, way.length / 2];
  for (let s = 0; s <= way.length; s += 0.25) {
    const p = way.pose(s);
    if (Math.hypot(p.x - node.x, p.z - node.z) < outer) [inside, leave] = [true, s];
  }
  const exits = exitsInRing(link);
  const before = exits[exits.indexOf(exit) - 1];
  if (!before || !inside) return { signal: Math.min(1, leave / 2), leave };
  const passed = beyond(node, before.path.pose(0).heading - (PASSED + 0.5) / radius, radius);
  return { signal: Math.max(1, Math.min(leave - 4, way.project(passed).along)), leave };
}

/** Is the point on the road around the island? */
export const isInRing = (p: Point, node: Node) => {
  const far = Math.hypot(p.x - node.x, p.z - node.z);
  return !!node.round && far > node.round.inner && far < node.round.outer;
};

/** The direction in which one drives at this place of a ring */
export const directionInRing = (p: Point, node: Point) => headingTo(node, p) - Math.PI / 2;
/** The direction of a place, seen from the middle of the roundabout */
export const seenFrom = headingTo;
