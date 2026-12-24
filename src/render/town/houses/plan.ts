import type { Building, Town } from '../../../core/town';

export const FLOOR = 3;
const WALL_COLORS = ['#efe3c8', '#e2bd92', '#d5dcd6', '#ecd08a', '#f3efe6', '#d9a58c', '#c5d0d8', '#e8e0d2', '#c9d3b4'];
const ROOF_COLORS = ['#b4573d', '#9c4a37', '#5c6168', '#8a4a3a'];
const DOOR_COLORS = ['#5b3b26', '#2e4a3b', '#6d2a25', '#3b4652'];
const SHUTTER_COLORS = ['#4d6b55', '#7a4a35', '#53687a'];
const SHOPS = ['BÄCKEREI', 'CAFÉ', 'BLUMEN', 'APOTHEKE', 'BÜCHER', 'FRISEUR', 'FAHRRÄDER', 'EISCAFÉ', 'OPTIKER', 'METZGEREI'];
const SHOP_COLORS = ['#7b2d26', '#27483a', '#2d4a6b', '#8a5a1f', '#3a3a3d'];

/** One wall. `along` and `out` are directions on the ground; `out` looks away from the house. */
export interface Wall {
  x: number;
  z: number;
  along: { x: number; z: number };
  out: { x: number; z: number };
  width: number;
  isFront: boolean;
}

/** What a house looks like. Everything comes from its style number, so it is the same in each drive. */
export function planHouse(b: Building, town: Town) {
  const n = b.style;
  const pick = <T>(list: T[], factor: number) => list[Math.floor(n * factor) % list.length];
  // The house is built for the nearest of the directions north, east, south and west, and then turned by the rest.
  const quarter = Math.round(b.heading / (Math.PI / 2));
  const skew = b.heading - (quarter * Math.PI) / 2;
  const front = (quarter + 4) % 4;
  const alongX = front % 2 === 0;
  const [w, d] = alongX ? [b.width, b.depth] : [b.depth, b.width];
  const [cos, sin] = [Math.cos(skew), Math.sin(skew)];
  const turned = (x: number, z: number) => ({ x: x * cos - z * sin, z: x * sin + z * cos });
  const wall = (dx: number, dz: number, side: number): Wall => {
    const middle = turned((dx * w) / 2, (dz * d) / 2);
    return {
      x: b.x + middle.x,
      z: b.z + middle.z,
      along: turned(dz, -dx),
      out: turned(dx, dz),
      width: dx ? d : w,
      isFront: side === front,
    };
  };
  const walls = [wall(1, 0, 1), wall(-1, 0, 3), wall(0, 1, 2), wall(0, -1, 0)].filter(
    // A wall against the next house has no windows.
    (one) => !town.hitsBuilding({ x: one.x + one.out.x * 1.5, z: one.z + one.out.z * 1.5 }),
  );
  return {
    /** Size from west to east and from north to south, before it is turned by `skew` */
    w, d, skew,
    alongX,
    floors: Math.round(b.height / FLOOR),
    brick: n % 5 === 0,
    wall: n % 5 === 0 ? ['#ffffff', '#e5d0c4', '#cfb8ae'][n % 3] : pick(WALL_COLORS, 1),
    roof: pick(ROOF_COLORS, 0.37),
    door: pick(DOOR_COLORS, 0.71),
    shutters: n % 4 === 1 && b.height < 11 ? pick(SHUTTER_COLORS, 0.53) : null,
    shop: n % 10 > 6 ? { name: pick(SHOPS, 0.31), color: pick(SHOP_COLORS, 0.17) } : null,
    balconies: b.height > 11 && n % 3 === 0,
    dormers: n % 3 !== 1,
    walls,
  };
}
export type HousePlan = ReturnType<typeof planHouse>;
