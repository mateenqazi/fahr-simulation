import type { Point } from './geometry';
import type { Era, Use } from './houses';

/** A house on a rectangle. */
export interface Building extends Point {
  /** The direction to which the front looks, in radians */
  heading: number;
  /** Along the street */
  width: number;
  depth: number;
  height: number;
  style: number;
}

/** Optional OSM tags and measurements from the Frankfurt importer. */
export interface Architecture {
  roof?: 'flat' | 'gabled' | 'hipped' | 'mansard' | 'skillion' | 'pyramidal';
  across?: boolean;
  /** Height to the ridge, and the height of the roof alone, in metres. */
  total?: number;
  rise?: number;
  wallColor?: string;
  roofColor?: string;
  brick?: boolean;
  shop?: boolean;
  tower?: boolean;
  /** Storeys below the roof, where the map says so and the height alone would give another number */
  floors?: number;
  /** Storeys in the roof: 0, 1, or 2 for two and more; see houses.ts */
  roofLevels?: number;
  /** The year in which it was finished */
  year?: number;
  /** From the map, see houses.ts */
  use?: Use;
  /** Estimated; without it, the house looks as it always did. */
  era?: Era;
  /** A church or a historic public building: high rooms, tall windows and a large roof */
  grand?: boolean;
}

export interface Tower {
  crown: 'office' | 'messe' | 'main' | 'commerzbank' | 'westend' | 'europa';
  height: number;
  style: number;
  outline: Point[];
}

/** A real building on a ground plan of any shape. */
export interface Block extends Architecture {
  /** The corners, seen from above with the clock */
  outline: Point[];
  height: number;
  /** `modern` buildings have flat roofs and glass, `shed` stands for garages and other small ones. */
  kind: 'old' | 'modern' | 'shed';
  style: number;
}

const boxes = new WeakMap<Block, readonly [left: number, right: number, top: number, bottom: number]>();

/** Does any part of this building lie in the square that reaches `radius` metres around a place? */
export function isNear(block: Block, p: Point, radius: number) {
  let box = boxes.get(block);
  if (!box) {
    const [xs, zs] = [block.outline.map((c) => c.x), block.outline.map((c) => c.z)];
    boxes.set(block, (box = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]));
  }
  const [left, right, top, bottom] = box;
  return left < p.x + radius && right > p.x - radius && top < p.z + radius && bottom > p.z - radius;
}

export function isInside(p: Point, shape: readonly Point[]) {
  let inside = false;
  for (let k = 0, m = shape.length - 1; k < shape.length; m = k++) {
    const [a, b] = [shape[k], shape[m]];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

const CELL = 25;

/** Prepares the question whether a point is inside a building. */
export function wallsOf(buildings: readonly Building[], blocks: readonly Block[] = []) {
  const shapes: Point[][] = [
    ...buildings.map((b) => {
      const [cos, sin] = [Math.cos(b.heading) / 2, Math.sin(b.heading) / 2];
      return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([w, d]) => ({
        x: b.x + w * b.width * cos - d * b.depth * sin, z: b.z + w * b.width * sin + d * b.depth * cos,
      }));
    }),
    ...blocks.map((b) => b.outline),
  ];
  // Only the buildings in the same square have to be asked.
  const cells = new Map<number, Point[][]>();
  const key = (x: number, z: number) => Math.floor(x / CELL) * 100000 + Math.floor(z / CELL);
  for (const shape of shapes) {
    const [xs, zs] = [shape.map((p) => p.x), shape.map((p) => p.z)];
    for (let x = Math.floor(Math.min(...xs) / CELL); x <= Math.max(...xs) / CELL; x++)
      for (let z = Math.floor(Math.min(...zs) / CELL); z <= Math.max(...zs) / CELL; z++) {
        const k = key(x * CELL, z * CELL);
        cells.set(k, [...(cells.get(k) ?? []), shape]);
      }
  }
  return (p: Point) => !!cells.get(key(p.x, p.z))?.some((shape) => isInside(p, shape));
}
