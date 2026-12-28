import { doorWallOf, type Block, type Point, type Town } from '../../../core/town';

/** One side of a building. The street or the yard is on the side of `out`. */
export interface Side {
  from: Point;
  to: Point;
  /** Directions of length 1 along the wall and away from it */
  along: Point;
  out: Point;
  width: number;
  /** Places of the windows in metres from `from`; those against the next house are left out. */
  bays: number[];
  isFront: boolean;
}

/** Metres between two windows, and height of a floor */
const BAY = { old: 2.55, modern: 3, shed: 99 };
const GRAND_BAY = 4.6;
export const FLOORS = { old: 3.3, modern: 3.4, shed: 9 };
/** A front looks to a road that is not farther away than this. */
const NEAR_ROAD = 24;

export function sidesOf(block: Block, town: Town): Side[] {
  const { outline, kind, grand } = block;
  const sides = outline.map((from, k): Side => {
    const to = outline[(k + 1) % outline.length];
    const width = Math.hypot(to.x - from.x, to.z - from.z);
    const along = { x: (to.x - from.x) / (width || 1), z: (to.z - from.z) / (width || 1) };
    // The corners go with the clock, so the house is on the right.
    const out = { x: along.z, z: -along.x };
    const count = width < 1.9 ? 0 : Math.max(1, Math.floor((width - 0.6) / (grand ? GRAND_BAY : BAY[kind])));
    const bays = Array.from({ length: kind === 'shed' ? 0 : count }, (_, n) => ((n + 0.5) / count) * width)
      .filter((s) => !town.hitsBuilding({ x: from.x + along.x * s + out.x * 1.3, z: from.z + along.z * s + out.z * 1.3 }));
    return { from, to, along, out, width, bays, isFront: false };
  });
  // The door is on the longest side that looks to a near road.
  let best: { side: Side; score: number } | null = null;
  for (const side of sides) {
    if (side.width < 4 || !side.bays.length) continue;
    const middle = { x: (side.from.x + side.to.x) / 2, z: (side.from.z + side.to.z) / 2 };
    const near = town.network.locate(middle);
    const step = town.network.locate({ x: middle.x + side.out.x * 2, z: middle.z + side.out.z * 2 });
    if (near.far > NEAR_ROAD || near.far - step.far < 1.2) continue;
    const score = side.width / near.far;
    if (!best || score > best.score) best = { side, score };
  }
  // The map knows the street of the address. Only then is it a wall that is not near a road.
  const door = doorWallOf(block);
  const front = door !== undefined && sides[door]?.bays.length ? sides[door] : best?.side;
  if (front) front.isFront = true;
  return sides;
}

/** The same outline, `inside` metres smaller on all sides; null when the shape is too narrow for that. */
export function smaller(outline: readonly Point[], inside: number): Point[] | null {
  const count = outline.length;
  const lines = outline.map((a, k) => {
    const b = outline[(k + 1) % count];
    const long = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const [x, z] = [(b.x - a.x) / long, (b.z - a.z) / long];
    return { x: a.x - z * inside, z: a.z + x * inside, dx: x, dz: z };
  });
  const points = lines.map((b, k) => {
    const a = lines[(k + count - 1) % count];
    const cross = a.dx * b.dz - a.dz * b.dx;
    if (Math.abs(cross) < 0.05) return { x: b.x, z: b.z };
    const t = ((b.x - a.x) * b.dz - (b.z - a.z) * b.dx) / cross;
    return { x: a.x + a.dx * t, z: a.z + a.dz * t };
  });
  // Every side has to keep its direction and must not disappear.
  const isFine = points.every((p, k) => {
    const q = points[(k + 1) % count];
    return (q.x - p.x) * lines[k].dx + (q.z - p.z) * lines[k].dz > 0.25 && Math.hypot(p.x - outline[k].x, p.z - outline[k].z) < inside * 3.5;
  });
  return isFine ? points : null;
}
