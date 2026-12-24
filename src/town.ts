// The practice town: a 4 x 4 grid of junctions. Units are metres.
// x points east, z points south. Directions: 0 north, 1 east, 2 south, 3 west.

export type Dir = 0 | 1 | 2 | 3;
export type Control = 'light' | 'stop' | 'priority' | 'right' | 'bend';
export type Light = 'red' | 'redyellow' | 'green' | 'yellow';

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

/** Which rule applies to a driver who reaches junction (i, j) while driving in direction `heading`. */
export function control(i: number, j: number, heading: Dir): Control {
  const count = arms(i, j).length;
  if (count === 2) return 'bend';
  const northSouth = heading % 2 === 0;
  if (count === 4) {
    if (i === j) return 'light';
    return northSouth ? 'priority' : 'stop';
  }
  if (i === 0 || j === GRID - 1) return 'right';
  // T-junction on the main road: the stem has to stop.
  const mainIsNorthSouth = i === GRID - 1;
  return northSouth === mainIsNorthSouth ? 'priority' : 'stop';
}

const CYCLE = 24;
export function lightState(i: number, j: number, heading: Dir, time: number): Light {
  const t = (time + (i + j) * 5 + (heading % 2) * 12) % CYCLE;
  if (t < 8) return 'green';
  if (t < 11) return 'yellow';
  if (t < 23) return 'red';
  return 'redyellow';
}

/** The western and the southern road are 30 zones, everything else is 50 km/h. */
export const roadLimit = (vertical: boolean, index: number) =>
  (vertical ? index === 0 : index === GRID - 1) ? 30 : 50;

export function limitAt(x: number, z: number) {
  const i = Math.round(x / SPACING);
  const j = Math.round(z / SPACING);
  const limits: number[] = [];
  if (Math.abs(x - i * SPACING) < BOX) limits.push(roadLimit(true, i));
  if (Math.abs(z - j * SPACING) < BOX) limits.push(roadLimit(false, j));
  return limits.length ? Math.max(...limits) : 50;
}

/** The road is everything inside the town that is not one of the blocks with rounded corners. */
export function onRoad(x: number, z: number) {
  const max = TOWN_SIZE + HALF_ROAD;
  if (x < -HALF_ROAD || z < -HALF_ROAD || x > max || z > max) return false;
  const half = SPACING / 2 - HALF_ROAD;
  const bx = Math.floor(x / SPACING);
  const bz = Math.floor(z / SPACING);
  if (bx < 0 || bz < 0 || bx >= GRID - 1 || bz >= GRID - 1) return true;
  const dx = Math.abs(x - (bx + 0.5) * SPACING);
  const dz = Math.abs(z - (bz + 0.5) * SPACING);
  if (dx > half || dz > half) return true;
  const cx = dx - (half - CORNER);
  const cz = dz - (half - CORNER);
  return cx > 0 && cz > 0 && Math.hypot(cx, cz) > CORNER;
}

export interface Building {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  /** The direction the front looks to. */
  front: Dir;
  style: number;
}

/** Small repeatable random numbers, so the town looks the same each time. */
export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeBuildings() {
  const random = seeded(7);
  const list: Building[] = [];
  const DEPTH = 11;
  const SETBACK = HALF_ROAD + 5;
  // One row of houses along a road. `line` is the middle of the road, `side` says on which side the row stands.
  const row = (alongX: boolean, line: number, side: 1 | -1, from: number, to: number) => {
    let at = from;
    while (to - at > 10) {
      let width = 12 + random() * 8;
      if (to - at - width < 11) width = Math.min(to - at, 22);
      const middle = at + width / 2;
      const off = line + side * (SETBACK + DEPTH / 2);
      const gap = random() < 0.25 ? 3 : 0;
      list.push({
        x: alongX ? middle : off,
        z: alongX ? off : middle,
        w: alongX ? width - gap : DEPTH,
        d: alongX ? DEPTH : width - gap,
        h: 6.5 + Math.floor(random() * 3) * 3,
        front: alongX ? (side > 0 ? 0 : 2) : side > 0 ? 3 : 1,
        style: Math.floor(random() * 1000),
      });
      at += width;
    }
  };
  for (let a = 0; a < GRID - 1; a++)
    for (let b = 0; b < GRID - 1; b++) {
      const x = a * SPACING;
      const z = b * SPACING;
      row(true, z, 1, x + 10, x + 90);
      row(true, z + SPACING, -1, x + 10, x + 90);
      row(false, x, 1, z + 24, z + 76);
      row(false, x + SPACING, -1, z + 24, z + 76);
    }
  row(true, 0, -1, -20, TOWN_SIZE + 20);
  row(true, TOWN_SIZE, 1, -20, TOWN_SIZE + 20);
  row(false, 0, -1, 0, TOWN_SIZE);
  row(false, TOWN_SIZE, 1, 0, TOWN_SIZE);
  return list;
}

export const BUILDINGS = makeBuildings();

export const hitsBuilding = (x: number, z: number, margin = 0) =>
  BUILDINGS.some((b) => Math.abs(x - b.x) < b.w / 2 + margin && Math.abs(z - b.z) < b.d / 2 + margin);
