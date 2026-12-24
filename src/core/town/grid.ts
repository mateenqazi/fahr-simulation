// The practice town: a 4 x 4 grid of junctions. Units are metres.
// x points east, z points south. Directions: 0 north, 1 east, 2 south, 3 west.

export type Dir = 0 | 1 | 2 | 3;

export const SPACING = 100;
export const GRID = 4;
export const HALF_ROAD = 4;
export const CORNER = 5;
/** Half the width of a junction, measured to where the kerbs become straight. */
export const BOX = HALF_ROAD + CORNER;
export const LANE = HALF_ROAD / 2;
export const TOWN_SIZE = SPACING * (GRID - 1);

export const DIRS = [
  { x: 0, z: -1 },
  { x: 1, z: 0 },
  { x: 0, z: 1 },
  { x: -1, z: 0 },
] as const;

export const turnDir = (d: number, by: number) => ((((d + by) % 4) + 4) % 4) as Dir;

export function hasArm(i: number, j: number, d: Dir) {
  const ni = i + DIRS[d].x;
  const nj = j + DIRS[d].z;
  return ni >= 0 && nj >= 0 && ni < GRID && nj < GRID;
}

export const arms = (i: number, j: number) => ([0, 1, 2, 3] as Dir[]).filter((d) => hasArm(i, j, d));

export interface Point {
  x: number;
  z: number;
}

export const nearestNode = (p: Point) => ({ i: Math.round(p.x / SPACING), j: Math.round(p.z / SPACING) });

/** Is this point inside junction (i, j)? */
export const inBox = (p: Point, i: number, j: number) =>
  Math.abs(p.x - i * SPACING) < BOX && Math.abs(p.z - j * SPACING) < BOX;

/** The compass direction from the middle of a junction to a point. */
export function sideOf(p: Point, i: number, j: number): Dir {
  const dx = p.x - i * SPACING;
  const dz = p.z - j * SPACING;
  if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? 1 : 3;
  return dz > 0 ? 2 : 0;
}
