import { BOX, DIRS, LANE, SPACING, type Dir, type Point } from './grid';

/** A point in the right-hand lane of a road, `along` metres past junction (i, j). */
export const lanePoint = (i: number, j: number, d: Dir, along: number): Point => ({
  x: i * SPACING + DIRS[d].x * along - DIRS[d].z * LANE,
  z: j * SPACING + DIRS[d].z * along + DIRS[d].x * LANE,
});

/** A curve through junction (i, j) from one lane into another, as 21 points. */
export function curve(i: number, j: number, from: Dir, to: Dir): Point[] {
  const a = lanePoint(i, j, from, -BOX);
  const b = lanePoint(i, j, to, BOX);
  const middle = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  const corner = from === to ? middle : from % 2 ? { x: b.x, z: a.z } : { x: a.x, z: b.z };
  return Array.from({ length: 21 }, (_, k) => {
    const s = k / 20;
    const mix = (p: number, q: number, r: number) => (1 - s) ** 2 * p + 2 * s * (1 - s) * q + s * s * r;
    return { x: mix(a.x, corner.x, b.x), z: mix(a.z, corner.z, b.z) };
  });
}
