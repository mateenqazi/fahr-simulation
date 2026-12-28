import { laneInto, lanePoint } from './lanes';
import type { Arrival, Link } from './network';
import { angleBetween, Path, type Point, type Pose } from './geometry';
import { aroundIsland, stepsInRing } from './roundabout';

export type Light = 'red' | 'redyellow' | 'green' | 'yellow';

const CYCLE = 24;
/** The traffic light that a driver sees who arrives here */
export function lightState({ light }: Arrival, time: number): Light {
  const t = (time + (light?.shift ?? 0) + (light?.second ? CYCLE / 2 : 0)) % CYCLE;
  if (t < 8) return 'green';
  if (t < 11) return 'yellow';
  if (t < 23) return 'red';
  return 'redyellow';
}

const paths = new WeakMap<Link, Path[]>();
/** A lane between the two junctions */
export function lanePath(link: Link, lane = 0) {
  let list = paths.get(link);
  if (!list) paths.set(link, (list = []));
  let path = list[lane];
  if (!path) {
    const [start, end] = [link.from.reach, link.path.length - link.to.reach];
    const pieces = link.path.points.length === 2 ? 1 : Math.ceil((end - start) / 4);
    path = new Path(Array.from({ length: pieces + 1 }, (_, k) => lanePoint(link, start + ((end - start) * k) / pieces, lane)));
    list[lane] = path;
  }
  return path;
}

/**
 * The longest way from the start of a curve to the point where its two directions meet. In a wide junction
 * a longer curve would cut the corner and touch the kerb: gentle bends stay in their lane, sharp turns may use more room.
 */
function longestPiece(turn: number) {
  // On the right side, the kerb is near; to the left, there is the whole junction.
  const cut = 0.6 + (turn > 0 ? 4.6 : 8) * (1 / Math.cos(turn / 2) - 1);
  return (2 * cut) / Math.sin(Math.abs(turn) / 2);
}

/** A soft curve from one lane into another. Both ends keep their direction. */
export function curveBetween(a: Pose, b: Pose): Point[] {
  const [ax, az] = [Math.sin(a.heading), -Math.cos(a.heading)];
  const [bx, bz] = [Math.sin(b.heading), -Math.cos(b.heading)];
  const cross = ax * bz - az * bx;
  const before = ((b.x - a.x) * bz - (b.z - a.z) * bx) / cross;
  const after = -((b.x - a.x) * az - (b.z - a.z) * ax) / cross;
  const points = (from: Point, corner: Point, to: Point) =>
    Array.from({ length: 21 }, (_, k) => {
      const s = k / 20;
      const mix = (p: number, q: number, r: number) => (1 - s) ** 2 * p + 2 * s * (1 - s) * q + s * s * r;
      return { x: mix(from.x, corner.x, to.x), z: mix(from.z, corner.z, to.z) };
    });
  // Lanes that go straight on have no point where their directions meet.
  if (Math.abs(cross) < 0.05 || before < 0 || after < 0) return points(a, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, b);
  const corner = { x: a.x + ax * before, z: a.z + az * before };
  const longest = longestPiece(angleBetween(a.heading, b.heading));
  const [first, second] = [Math.min(before, longest), Math.min(after, longest)];
  const curved = points(
    first < before ? { x: corner.x - ax * first, z: corner.z - az * first } : a, corner,
    second < after ? { x: corner.x + bx * second, z: corner.z + bz * second } : b,
  );
  if (before - first > 0.1) curved.unshift({ x: a.x, z: a.z });
  if (after - second > 0.1) curved.push({ x: b.x, z: b.z });
  return curved;
}

/** The way through a junction from the end of one lane to the start of another; in a roundabout, around the island */
export function curve(link: Link, exit: Link, lane = 0, into = laneInto(link, lane, exit)): Point[] {
  const { to: node } = link;
  const [a, b] = [lanePoint(link, link.path.length - node.reach, lane), lanePoint(exit, node.reach, into)];
  return node.round ? aroundIsland(node, node.round, a, b) : curveBetween(a, b);
}

/** A way through a roundabout: metres on it from which one signals, and at which the car leaves the ring */
export interface RingWay {
  way: Path;
  signal: number;
  leave: number;
}
const ringWays = new WeakMap<Link, Map<string, RingWay>>();
export function ringWay(link: Link, exit: Link, lane = 0, into = laneInto(link, lane, exit)): RingWay {
  let list = ringWays.get(link);
  if (!list) ringWays.set(link, (list = new Map()));
  const key = `${exit.id}.${lane}.${into}`;
  let found = list.get(key);
  if (!found) {
    const way = new Path(curve(link, exit, lane, into));
    list.set(key, (found = { way, ...stepsInRing(link, exit, way) }));
  }
  return found;
}
