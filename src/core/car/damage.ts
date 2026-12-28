import { forward, overlap, sizeOf, type Vehicle } from './geometry';
import type { Point } from '../town/geometry';

export interface Dent {
  /** Body coordinates, with the nose towards negative Z. */
  x: number;
  z: number;
  nx: number;
  nz: number;
  depth: number;
}
const dot = (a: Point, b: Point) => a.x * b.x + a.z * b.z;
const right = (f: Point) => ({ x: -f.z, z: f.x });
const scale = (v: Point, n: number) => ({ x: v.x * n, z: v.z * n });
const difference = (a: Point, b: Point) => ({ x: a.x - b.x, z: a.z - b.z });

function extent(v: Vehicle, axis: Point) {
  const f = forward(v.heading), size = sizeOf(v);
  return (Math.abs(dot(f, axis)) * size.length + Math.abs(dot(right(f), axis)) * size.width) / 2;
}

function local(v: Vehicle, point: Point, normal: Point, depth: number): Dent {
  const f = forward(v.heading), r = right(f), offset = difference(point, v);
  return { x: dot(offset, r), z: -dot(offset, f), nx: dot(normal, r), nz: -dot(normal, f), depth };
}

/** For overlapping boxes, the shallowest axis is the contact normal. Only closing velocity crushes panels. */
export function collision(a: Vehicle, whole: Vehicle) {
  // A tram is hit at one of its parts.
  const b = whole.parts?.find((part) => overlap(a, part)) ?? whole;
  const fa = forward(a.heading), fb = forward(b.heading), delta = difference(b, a);
  let normal = fa, least = Infinity;
  for (const axis of [fa, right(fa), fb, right(fb)]) {
    const d = dot(delta, axis);
    const overlap = extent(a, axis) + extent(b, axis) - Math.abs(d);
    if (overlap < least) {
      normal = scale(axis, d < 0 ? -1 : 1);
      least = overlap;
    }
  }
  const closing = dot(difference(scale(fa, a.speed), scale(fb, b.speed)), normal);
  if (closing <= 0.3 || least < -0.001) return;
  const tangent = right(normal);
  const reach = extent(a, tangent), span = extent(b, tangent), offset = dot(delta, tangent);
  const along = (Math.max(-reach, offset - span) + Math.min(reach, offset + span)) / 2;
  const across = extent(a, normal) - least / 2;
  const point = { x: a.x + normal.x * across + tangent.x * along, z: a.z + normal.z * across + tangent.z * along };
  const depth = Math.min(0.38, Math.max(0, closing - 0.9) * 0.024);
  return { closing, push: dot(normal, fb), first: local(a, point, normal, depth), second: local(b, point, scale(normal, -1), depth) };
}

/** Immutable snapshots let visible cars rebuild their panels only after a new impact. */
export class Damage {
  private readonly panels = new WeakMap<Vehicle, readonly Dent[]>();
  revision = 0;
  get(car: Vehicle) { return this.panels.get(car); }

  add(car: Vehicle, dent: Dent) {
    if (!dent.depth) return;
    const dents = [...(this.get(car) ?? [])];
    const near = dents.findIndex(d => Math.hypot(d.x - dent.x, d.z - dent.z) < 0.5);
    if (near < 0) dents.push(dent);
    else dents[near] = { ...dent, depth: Math.min(0.4, Math.hypot(dents[near].depth, dent.depth)) };
    this.panels.set(car, dents.slice(-12));
    this.revision++;
  }
}
