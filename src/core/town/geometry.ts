/** Units are metres. x points east, z points south. */
export interface Point {
  x: number;
  z: number;
}

/** A place with a direction: 0 is north, clockwise, in radians. */
export interface Pose extends Point {
  heading: number;
}

/** The shorter way round from one direction to another, in radians */
export const angleBetween = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** From this radius in metres on, nobody has to slow down for a bend. */
const ALMOST_STRAIGHT = 200;

/** A line of points that can be asked for the place after a number of metres. Its ends go on straight. */
export class Path {
  readonly length: number;
  private readonly at: number[] = [0];
  /** Where the line bends, and the radius there; straight parts are left out. */
  readonly bends: { at: number; radius: number }[] = [];
  /** The direction at each point; in between, it changes evenly, so cars turn without jerks. */
  private readonly headings: number[];

  constructor(readonly points: readonly Point[]) {
    const pieces: number[] = [];
    for (let k = 1; k < points.length; k++) {
      const [a, b] = [points[k - 1], points[k]];
      this.at.push(this.at[k - 1] + Math.hypot(b.x - a.x, b.z - a.z));
      pieces.push(Math.atan2(b.x - a.x, a.z - b.z));
    }
    this.length = this.at[this.at.length - 1];
    const last = pieces.length - 1;
    for (let k = 1; k < pieces.length; k++) {
      const change = Math.abs(angleBetween(pieces[k - 1], pieces[k]));
      const radius = (this.at[k + 1] - this.at[k - 1]) / 2 / change;
      if (radius < ALMOST_STRAIGHT) this.bends.push({ at: this.at[k], radius });
    }
    // Half of the change to the neighbour, at both ends of the line outwards.
    const half = (k: number) => (last < 1 ? 0 : angleBetween(pieces[k], pieces[k + 1]) / 2);
    this.headings = points.map((_, k) => {
      if (k === 0) return pieces[0] - half(0);
      return k > last ? pieces[last] + half(last - 1) : pieces[k - 1] + half(k - 1);
    });
  }

  pose(s: number): Pose {
    let k = 1;
    while (k < this.points.length - 1 && this.at[k] < s) k++;
    const a = this.points[k - 1];
    const b = this.points[k];
    const share = (s - this.at[k - 1]) / (this.at[k] - this.at[k - 1]);
    const turned = Math.min(1, Math.max(0, share)) * angleBetween(this.headings[k - 1], this.headings[k]);
    return { x: a.x + (b.x - a.x) * share, z: a.z + (b.z - a.z) * share, heading: this.headings[k - 1] + turned };
  }

  /** The place `along` metres after the start and `right` metres beside the line. */
  beside(along: number, right: number): Pose {
    const { x, z, heading } = this.pose(along);
    if (this.points.length > 2) return { x: x + Math.cos(heading) * right, z: z + Math.sin(heading) * right, heading };
    // On a straight line, this is exact.
    const [a, b] = this.points;
    const [dx, dz] = [(b.x - a.x) / this.length, (b.z - a.z) / this.length];
    return { x: x - dz * right, z: z + dx * right, heading };
  }

  /** Where a point lies next to the line. `right` is negative on the left; `along` goes beyond both ends. */
  project(p: Point) {
    const last = this.points.length - 2;
    if (last === 0) {
      const [a, b] = this.points;
      const [dx, dz] = [(b.x - a.x) / this.length, (b.z - a.z) / this.length];
      const right = (p.z - a.z) * dx - (p.x - a.x) * dz;
      return { along: (p.x - a.x) * dx + (p.z - a.z) * dz, right, far: Math.abs(right) };
    }
    // Compare squared distances in the hot loop. Only the closest segment needs a
    // distance in metres, a side and a result object.
    let nearest = Infinity, along = 0, side = 0;
    for (let k = 0; k <= last; k++) {
      const a = this.points[k];
      const b = this.points[k + 1];
      const long = this.at[k + 1] - this.at[k];
      const dx = (b.x - a.x) / long, dz = (b.z - a.z) / long;
      const px = p.x - a.x, pz = p.z - a.z;
      const wanted = px * dx + pz * dz;
      const s = Math.min(k === last ? Infinity : long, Math.max(k === 0 ? -Infinity : 0, wanted));
      const x = px - dx * s, z = pz - dz * s;
      const squared = x * x + z * z;
      if (squared >= nearest) continue;
      nearest = squared;
      along = this.at[k] + s;
      side = pz * dx - px * dz;
    }
    const far = Math.sqrt(nearest);
    return { along, right: Math.sign(side) * far, far };
  }

  /** The selected stretch of a road, including its bends. */
  section(from: number, to: number): readonly Point[] {
    if (from === 0 && to === this.length) return this.points;
    return [this.pose(from), ...this.points.filter((_, i) => this.at[i] > from && this.at[i] < to), this.pose(to)];
  }

  /** The same line in the other direction */
  reversed() {
    return new Path([...this.points].reverse());
  }
}

/** A curve begins at most this many metres before a corner. */
const LONGEST_CUT = 16;

/**
 * Rounds the corners of a line. At both ends, at least 60 % of the piece stays straight,
 * so that a road reaches its junctions without a curve.
 */
export function smooth(points: readonly Point[], step = 4): Point[] {
  const last = points.length - 1;
  if (last < 2) return [...points];
  /** The place on the way from a corner to its neighbour where the curve begins or ends */
  const cut = (corner: number, neighbour: number) => {
    const [a, b] = [points[corner], points[neighbour]];
    const long = Math.hypot(b.x - a.x, b.z - a.z);
    return between(a, b, Math.min(neighbour === 0 || neighbour === last ? 0.4 : 0.5, LONGEST_CUT / long));
  };
  const between = (a: Point, b: Point, t: number) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  const out = [points[0], between(points[0], cut(1, 0), 0.5)];
  for (let k = 1; k < last; k++) {
    const [a, corner, b] = [cut(k, k - 1), points[k], cut(k, k + 1)];
    const long = Math.hypot(corner.x - a.x, corner.z - a.z) + Math.hypot(b.x - corner.x, b.z - corner.z);
    const count = Math.max(3, Math.ceil(long / step));
    const before = out[out.length - 1];
    // Two curves may follow each other without a straight piece.
    for (let n = Math.hypot(before.x - a.x, before.z - a.z) < 0.05 ? 1 : 0; n <= count; n++)
      out.push(between(between(a, corner, n / count), between(corner, b, n / count), n / count));
  }
  return [...out, between(points[last], out[out.length - 1], 0.5), points[last]];
}

/** Is a point inside a shape whose corners all point outwards? */
export function insideConvex(p: Point, shape: readonly Point[]) {
  let sign = 0;
  for (let k = 0; k < shape.length; k++) {
    const [a, b] = [shape[k], shape[(k + 1) % shape.length]];
    const side = (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
    if (side === 0) continue;
    if (sign && Math.sign(side) !== sign) return false;
    sign = Math.sign(side);
  }
  return true;
}
