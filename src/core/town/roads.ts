import { BOX, CORNER, GRID, HALF_ROAD, SPACING, TOWN_SIZE } from './grid';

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
