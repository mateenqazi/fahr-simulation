import type { Point } from './geometry';

/** Divides the ground into squares, so that things near a place are found without asking all of them. */
export class Grid<T> {
  private readonly cells = new Map<number, Set<T>>();

  constructor(private readonly size = 40) {}

  /** Adds something that lies along a line or, with one point, at a place. `space` is its size around the line. */
  add(item: T, points: readonly Point[], space = 0) {
    const { size } = this;
    for (let k = Math.min(1, points.length - 1); k < points.length; k++) {
      const [a, b] = [points[Math.max(0, k - 1)], points[k]];
      for (let i = Math.floor((Math.min(a.x, b.x) - space) / size); i <= Math.floor((Math.max(a.x, b.x) + space) / size); i++)
        for (let j = Math.floor((Math.min(a.z, b.z) - space) / size); j <= Math.floor((Math.max(a.z, b.z) + space) / size); j++) {
          const key = i * 100003 + j;
          const cell = this.cells.get(key);
          if (cell) cell.add(item);
          else this.cells.set(key, new Set([item]));
        }
    }
  }

  /** Remove a point inserted without padding, for example when a city square unloads. */
  removePoint(item: T, { x, z }: Point) {
    const key = Math.floor(x / this.size) * 100003 + Math.floor(z / this.size);
    const cell = this.cells.get(key);
    if (cell?.delete(item) && !cell.size) this.cells.delete(key);
  }

  /** Everything in the squares around a place; some of it may be a little farther away than `radius`. */
  near({ x, z }: Point, radius: number): Set<T> {
    const { size } = this;
    const found = new Set<T>();
    for (let i = Math.floor((x - radius) / size); i <= Math.floor((x + radius) / size); i++)
      for (let j = Math.floor((z - radius) / size); j <= Math.floor((z + radius) / size); j++) this.cells.get(i * 100003 + j)?.forEach((item) => found.add(item));
    return found;
  }
}
