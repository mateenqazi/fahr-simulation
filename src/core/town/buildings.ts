import type { Point } from './geometry';

export interface Building extends Point {
  /** The direction to which the front looks, in radians */
  heading: number;
  /** Along the street */
  width: number;
  depth: number;
  height: number;
  style: number;
}

/** Prepares the question whether a point is inside a building. */
export function wallsOf(buildings: readonly Building[]) {
  const list = buildings.map((b) => ({ ...b, fx: Math.sin(b.heading), fz: -Math.cos(b.heading), far: Math.hypot(b.width, b.depth) / 2 }));
  return (p: Point) =>
    list.some((b) => {
      const [x, z] = [p.x - b.x, p.z - b.z];
      if (Math.abs(x) > b.far || Math.abs(z) > b.far) return false;
      return Math.abs(x * b.fx + z * b.fz) < b.depth / 2 && Math.abs(z * b.fx - x * b.fz) < b.width / 2;
    });
}
