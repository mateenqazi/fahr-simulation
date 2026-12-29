import type { Point } from './geometry';

/** The file that tools/importTerrain.mjs writes: a square of measured heights in a flat world */
export interface TerrainFile {
  source: string;
  licence: string;
  /** Metres above sea level that are 0 in the game */
  base: number;
  /** The corner in the north-west, metres between two heights, and how many there are on each side */
  x: number;
  z: number;
  cell: number;
  count: number;
  /** Up to `inner` metres from the middle the heights are the real ones; from there to `outer` they fade to 0. The slopes there are not real. */
  inner: number;
  outer: number;
  /** Centimetres above `base`, row by row from north to south */
  heights: number[];
}

/**
 * Hills. Between the heights, the ground is made of flat triangles; the line between the two in a cell runs from the
 * north-east to the south-west. The graphics card does the same (render/bend.ts), so that everything fits exactly.
 */
export class Terrain {
  readonly size: number;
  /** Metres, row by row */
  readonly heights: Float32Array;

  constructor(readonly file: TerrainFile) {
    if (file.heights.length !== file.count ** 2) throw new Error('The terrain is not complete');
    this.heights = Float32Array.from(file.heights, (h) => h / 100);
    this.size = (file.count - 1) * file.cell;
  }

  /** Is a part of this box in the hills? */
  touches(left: number, right: number, top: number, bottom: number) {
    const { x, z } = this.file;
    return right > x && left < x + this.size && bottom > z && top < z + this.size;
  }

  heightAt(p: Point) {
    const { x, z, cell, count } = this.file;
    const u = (p.x - x) / cell, v = (p.z - z) / cell;
    if (!(u > 0 && v > 0 && u < count - 1 && v < count - 1)) return 0;
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [u - i, v - j];
    const at = (k: number, n: number) => this.heights[(j + n) * count + i + k];
    return a + b < 1
      ? at(0, 0) + (at(1, 0) - at(0, 0)) * a + (at(0, 1) - at(0, 0)) * b
      : at(1, 1) + (at(0, 1) - at(1, 1)) * (1 - a) + (at(1, 0) - at(1, 1)) * (1 - b);
  }

  /** How much it goes up for each metre to the east and to the south, over the length of a car: no jerk between two triangles */
  slopeAt({ x, z }: Point, reach = 4) {
    return {
      x: (this.heightAt({ x: x + reach, z }) - this.heightAt({ x: x - reach, z })) / (2 * reach),
      z: (this.heightAt({ x, z: z + reach }) - this.heightAt({ x, z: z - reach })) / (2 * reach),
    };
  }

  /** The slope for somebody who looks in this direction: uphill is positive. `right` is positive when the right side is higher. */
  slopeFor(p: Point & { heading: number }) {
    const { x, z } = this.slopeAt(p);
    const [sin, cos] = [Math.sin(p.heading), Math.cos(p.heading)];
    return { ahead: x * sin - z * cos, right: x * cos + z * sin };
  }
}
