import { Grid } from './Grid';
import type { Point } from './geometry';

const kinds = ['rail', 'tram', 'light_rail', 'cycle'] as const;
type Kind = typeof kinds[number];
export type DetailFile = Record<Kind, number[][]> & {
  trees: number[][];
  signals: number[][];
  stops: [string, number, number][];
  destinations: ['mall' | 'university', string, number, number][];
};
export interface Segment { kind: Kind; separated: boolean; a: Point; b: Point }
const point = (x: number, z: number) => ({ x: x / 10, z: z / 10 });

export class StreetDetails {
  readonly lines = new Grid<Segment>(80);
  readonly trees = new Grid<Point>(40);
  readonly signals = new Grid<Point>(40);
  readonly stops = new Grid<Point & { name: string }>(80);

  constructor(data: DetailFile) {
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
