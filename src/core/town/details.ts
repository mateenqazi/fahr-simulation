import { Grid } from './Grid';
import type { Point } from './geometry';

const kinds = ['rail', 'tram', 'light_rail', 'cycle'] as const;
type Kind = typeof kinds[number];
export type AmenityKind = 'entrance' | 'bus' | 'lamp' | 'bench' | 'bin' | 'rack' | 'post';
export interface Amenity extends Point { kind: AmenityKind; name?: string }
export type DetailFile = Record<Kind, number[][]> & {
  amenities?: [AmenityKind, number, number, string?][];
  businesses?: [string, string, number, number][];
  platforms?: [string, number, number, number, ...number[]][];
  trees: number[][];
  signals: number[][];
  stops: [string, number, number][];
  destinations: ['mall' | 'university', string, number, number][];
};
export interface Segment { kind: Kind; separated: boolean; a: Point; b: Point }
const point = (x: number, z: number) => ({ x: x / 10, z: z / 10 });

export interface Business extends Point { category: string; name: string }
export interface Platform extends Point { name: string; shelter: boolean; shape: Point[] }

export class StreetDetails {
  readonly amenities = new Grid<Amenity>(40);
  readonly businesses = new Grid<Business>(40);
  readonly platforms = new Grid<Platform>(80);
  readonly lines = new Grid<Segment>(80);
  readonly trees = new Grid<Point>(40);
  readonly signals = new Grid<Point>(40);
  readonly stops = new Grid<Point & { name: string }>(80);

  constructor(data: DetailFile) {
    for (const [kind, x, z, name] of data.amenities ?? []) {
      const item = { kind, name, ...point(x, z) };
      this.amenities.add(item, [item]);
    }
    for (const [category, name, x, z] of data.businesses ?? []) {
      const shop = { category, name, ...point(x, z) };
      this.businesses.add(shop, [shop]);
    }
    for (const [name, x, z, shelter, ...coords] of data.platforms ?? []) {
      const shape = [];
      for (let i = 0; i < coords.length; i += 2) shape.push(point(coords[i], coords[i + 1]));
      const stop = { name, ...point(x, z), shelter: !!shelter, shape };
      this.platforms.add(stop, [stop]);
    }
    for (const kind of kinds) for (const line of data[kind]) {
      for (let i = 3; i < line.length; i += 2) {
        const a = point(line[i - 2], line[i - 1]), b = point(line[i], line[i + 1]);
        if (a.x === b.x && a.z === b.z) continue;
        this.lines.add({ kind, separated: !!line[0], a, b }, [a, b]);
      }
    }
    for (const key of ['signals', 'trees'] as const) for (const [x, z] of data[key]) {
      const p = point(x, z);
      this[key].add(p, [p]);
    }
    for (const [name, x, z] of data.stops) {
      const p = { name, ...point(x, z) };
      this.stops.add(p, [p]);
    }
  }
}
