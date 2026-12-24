import { seeded } from '../random';
import { GRID, HALF_ROAD, SPACING, TOWN_SIZE, type Dir } from './grid';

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
