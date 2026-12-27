import { Grid } from './Grid';
import type { Point } from './geometry';

/** The order is the same as in tools/streetLife.mjs. */
export const SHOP_KINDS = [
  'bakery', 'cafe', 'pharmacy', 'supermarket', 'kiosk', 'food', 'restaurant', 'bar', 'bank', 'post', 'hairdresser', 'florist', 'books',
  'chemist', 'clothes', 'hotel', 'cinema', 'empty', 'shop',
] as const;
export type ShopKind = (typeof SHOP_KINDS)[number];

type Places = [number, number][];
const PLAIN = ['lamps', 'bins', 'post', 'recycling', 'columns', 'cabinets', 'bollards', 'fountains', 'shelters', 'clocks'] as const;
export type Furniture = (typeof PLAIN)[number];

/** The file that tools/streetLife.mjs writes; x and z are in tenths of a metre. */
export type LifeFile = Record<Furniture, Places> & {
  date: string;
  shops: [number, number, number, string][];
  /** Flags: 1 shelter, 2 bench, 4 also a tram stop */
  stops: [number, number, string, number][];
  /** Compass direction in degrees, or -1 */
  metro: [number, number, string, number][];
  fuel: [number, number, string][];
  memorials: [number, number, string][];
  benches: [number, number, number][];
  bikes: [number, number, number][];
};

export type Shop = Point & { kind: ShopKind; name: string };
export type BusStop = Point & { name: string; hasShelter: boolean; hasBench: boolean; isTram: boolean };
/** `heading` in radians, clockwise from north; null where nobody has mapped it */
export type Directed = Point & { heading: number | null };

const at = ([x, z]: readonly (number | string)[]): Point => ({ x: (x as number) / 10, z: (z as number) / 10 });
const headingOf = (degrees: number) => (degrees < 0 ? null : (degrees * Math.PI) / 180);
function gridOf<T extends Point>(size: number, items: T[]) {
  const grid = new Grid<T>(size);
  for (const item of items) grid.add(item, [item]);
  return grid;
}

/** What people know a street by: its shops, stops, station entrances, lamps and benches, all at their real places */
export class StreetLife {
  readonly shops: Grid<Shop>;
  readonly stops: Grid<BusStop>;
  readonly metro: Grid<Directed & { name: string }>;
  readonly fuel: Grid<Point & { name: string }>;
  readonly memorials: Grid<Point & { name: string }>;
  readonly benches: Grid<Directed>;
  readonly bikes: Grid<Point & { stands: number }>;
  private readonly plain = new Map<Furniture, Grid<Point>>();

  constructor(file: LifeFile) {
    this.shops = gridOf(60, file.shops.map(([x, z, kind, name]) => ({ ...at([x, z]), kind: SHOP_KINDS[kind], name })));
    this.stops = gridOf(80, file.stops.map(([x, z, name, flags]) => ({ ...at([x, z]), name, hasShelter: !!(flags & 1), hasBench: !!(flags & 2), isTram: !!(flags & 4) })));
    this.metro = gridOf(80, file.metro.map(([x, z, name, angle]) => ({ ...at([x, z]), name, heading: headingOf(angle) })));
    this.fuel = gridOf(80, file.fuel.map(([x, z, name]) => ({ ...at([x, z]), name })));
    this.memorials = gridOf(80, file.memorials.map(([x, z, name]) => ({ ...at([x, z]), name })));
    this.benches = gridOf(60, file.benches.map(([x, z, angle]) => ({ ...at([x, z]), heading: headingOf(angle) })));
    this.bikes = gridOf(60, file.bikes.map(([x, z, stands]) => ({ ...at([x, z]), stands })));
    for (const kind of PLAIN) this.plain.set(kind, gridOf(60, file[kind].map(at)));
  }

  /** Things of one kind around a place */
  near(kind: Furniture, p: Point, radius: number): Set<Point> {
    return this.plain.get(kind)!.near(p, radius);
  }
}
