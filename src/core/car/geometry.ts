import type { Link } from '../town';
import type { Size } from './models';

/** The car of the player */
export const CAR = { length: 4.2, width: 1.8, wheelbase: 2.6 };

export interface CarState {
  x: number;
  z: number;
  /** 0 is north, clockwise, in radians. */
  heading: number;
  /** m/s, negative when reversing. */
  speed: number;
  steer: number;
  reverse: boolean;
  manual?: import('./powertrain').Manual;
  /** Is the parking brake on? */
  handbrake?: boolean;
  /** While ABS works: how far its present pulse is, from 0 to 1 */
  abs?: number;
  impact?: import('./impact').Impact;
  glass?: number;
  /** Present while the dynamic vehicle model is active. */
  motion?: import('./dynamics').Motion;
}

export const forward = (h: number) => ({ x: Math.sin(h), z: -Math.cos(h) });

/** A point of the car in the world: `ahead` metres forward and `right` metres to the right of its middle. */
export function carPoint(car: CarState, ahead: number, right = 0) {
  const f = forward(car.heading);
  return { x: car.x + f.x * ahead - f.z * right, z: car.z + f.z * ahead + f.x * right };
}

export const corners = (car: CarState) =>
  [1, -1].flatMap((a) => [1, -1].map((s) => carPoint(car, (a * CAR.length) / 2, (s * CAR.width) / 2)));

/** A car on the road, whoever drives it. */
export type Vehicle = Pick<CarState, 'x' | 'z' | 'heading' | 'speed'> & {
  readonly size?: Size;
  /** -1 left, 0 none, 1 right */
  readonly signal?: number;
  /** The road behind the next junction, if it is known, and the metres to its beginning */
  readonly onto?: { link: Link; metres: number };
  /** The stiff parts of a vehicle that bends, from the front to the back. The place and the size are those of the whole. */
  readonly parts?: readonly Vehicle[];
  readonly isOnRails?: boolean;
};

/** Cars without a size are as large as the one of the player. */
export const sizeOf = (v: Vehicle): Size => v.size ?? CAR;

/** Prepares the question: is a point below this car, or closer to it than the given metres? */
export function area(v: Vehicle, ahead = 0, beside = ahead): (p: { x: number; z: number }) => boolean {
  if (v.parts) {
    const all = v.parts.map((part) => area(part, ahead, beside));
    return (p) => all.some((isBelow) => isBelow(p));
  }
  const f = forward(v.heading);
  const { length, width } = sizeOf(v);
  const [long, wide] = [length / 2 + ahead, width / 2 + beside];
  return (p: { x: number; z: number }) => {
    const dx = p.x - v.x;
    const dz = p.z - v.z;
    return Math.abs(dx * f.x + dz * f.z) < long && Math.abs(dz * f.x - dx * f.z) < wide;
  };
}
export const covers = (v: Vehicle, p: { x: number; z: number }, ahead = 0, beside = ahead) => area(v, ahead, beside)(p);

/** Do two cars touch? Looks for a side of one car that separates them. */
export function overlap(a: Vehicle, b: Vehicle): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  if (Math.abs(dx) + Math.abs(dz) > sizeOf(a).length + sizeOf(b).length) return false;
  if (a.parts) return a.parts.some((part) => overlap(part, b));
  if (b.parts) return b.parts.some((part) => overlap(a, part));
  const cos = Math.abs(Math.cos(a.heading - b.heading));
  const sin = Math.abs(Math.sin(a.heading - b.heading));
  const apartFrom = (v: Vehicle, other: Vehicle) => {
    const f = forward(v.heading);
    const [own, its] = [sizeOf(v), sizeOf(other)];
    const ahead = (own.length + its.length * cos + its.width * sin) / 2;
    const beside = (own.width + its.width * cos + its.length * sin) / 2;
    return Math.abs(dx * f.x + dz * f.z) >= ahead || Math.abs(dz * f.x - dx * f.z) >= beside;
  };
  return !apartFrom(a, b) && !apartFrom(b, a);
}
