import { CAR, forward, sizeOf, type CarState, type Vehicle } from './geometry';

/** A place in the axes of the car: metres to the right of its middle, and behind its middle */
export interface Spot { right: number; back: number }

/**
 * The car turns around a point beside its rear axle. In the simple driving model it turns around its middle instead, so the lines
 * have to know which one drives; see dynamics.ts and physics.ts.
 */
export const pivotOf = (car: Pick<CarState, 'motion'>) => (car.motion ? CAR.wheelbase / 2 : 0);

/** The way of the car in reverse with the wheels as they are now: where a point of the car is after so many metres, in the axes of the car at the beginning */
export function reversed({ right, back }: Spot, metres: number, steer: number, pivot = CAR.wheelbase / 2): Spot {
  // Steering to the right turns the back of the car to the right.
  const turn = (metres * Math.tan(steer)) / CAR.wheelbase;
  // Straight on without a division by zero; for tiny angles, the next term of the series is enough.
  const [along, aside] = Math.abs(turn) < 1e-4 ? [metres, (metres * turn) / 2] : [(metres * Math.sin(turn)) / turn, (metres * (1 - Math.cos(turn))) / turn];
  const behind = back - pivot;
  return { right: aside + right * Math.cos(turn) + behind * Math.sin(turn), back: pivot + along - right * Math.sin(turn) + behind * Math.cos(turn) };
}

/** Metres behind the bumper at which one zone ends and the next begins */
export const ZONES = [
  { name: 'stop', to: 0.5 },
  { name: 'near', to: 1.5 },
  { name: 'clear', to: 3.5 },
] as const;
export type Zone = (typeof ZONES)[number]['name'];

const REAR = CAR.length / 2;
const HALF = CAR.width / 2;

/** The left and the right edge of the way of the rear bumper, from the bumper up to `to` metres of driving */
export function guides(steer: number, pivot: number, from = 0, to: number = ZONES[2].to, step = 0.25): { left: Spot[]; right: Spot[] } {
  const count = Math.max(1, Math.ceil((to - from) / step));
  const side = (right: number) => Array.from({ length: count + 1 }, (_, k) => reversed({ right, back: REAR }, from + ((to - from) * k) / count, steer, pivot));
  return { left: side(-HALF), right: side(HALF) };
}

/** Something that stands behind the car: its edge in the world, and how high it is above or below the wheels */
export interface Obstacle { x: number; z: number; radius: number; up?: number }

/** The sensors see things up to so many metres to the side of the way, and no farther than this behind the bumper. */
const SENSOR = { beside: 0.15, far: 2.5, step: 0.1 };
/** What is higher or lower than this belongs to another road, or passes below the bumper. */
const LEVEL = 1.2;

/** Points on the edge of a vehicle, so close together that no corner is missed */
export function edgeOf(v: Vehicle): Obstacle[] {
  if (v.parts) return v.parts.flatMap(edgeOf);
  const { length, width } = sizeOf(v);
  const f = forward(v.heading);
  const list: Obstacle[] = [];
  const put = (ahead: number, right: number) => list.push({ x: v.x + f.x * ahead - f.z * right, z: v.z + f.z * ahead + f.x * right, radius: 0 });
  for (let a = -length / 2; a <= length / 2 + 1e-9; a += length / Math.ceil(length / 0.3)) for (const s of [-1, 1]) put(a, (s * width) / 2);
  for (let s = -width / 2; s <= width / 2 + 1e-9; s += width / Math.ceil(width / 0.3)) for (const a of [-1, 1]) put((a * length) / 2, s);
  return list;
}

export function toCar(car: Pick<CarState, 'x' | 'z' | 'heading'>, p: { x: number; z: number }): Spot {
  const f = forward(car.heading);
  const [dx, dz] = [p.x - car.x, p.z - car.z];
  return { right: dz * f.x - dx * f.z, back: -(dx * f.x + dz * f.z) };
}

/**
 * Metres that the car can still roll back with these wheels before its body touches something; Infinity when the way is free. It looks at the
 * whole way of the body, not only straight behind the bumper: in a turn, the front swings out, too.
 */
export function roomBehind(car: CarState, obstacles: Iterable<Obstacle>, beside = SENSOR.beside): number {
  const pivot = pivotOf(car);
  const near = [...obstacles].filter((o) => Math.abs(o.up ?? 0) < LEVEL).map((o) => ({ ...toCar(car, o), radius: o.radius })).filter((o) => Math.hypot(o.right, o.back) < REAR + SENSOR.far + 2.5 + o.radius);
  if (!near.length) return Infinity;
  const turn = Math.tan(car.steer) / CAR.wheelbase;
  for (let metres = 0; metres <= SENSOR.far; metres += SENSOR.step) {
    // Seen from the car after this way: turned back into its axes
    const angle = metres * turn;
    const middle = reversed({ right: 0, back: 0 }, metres, car.steer, pivot);
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    for (const o of near) {
      const [r, b] = [o.right - middle.right, o.back - middle.back];
      const right = r * cos - b * sin, back = r * sin + b * cos;
      const across = Math.abs(right) - HALF - o.radius - beside, along = Math.abs(back) - REAR - o.radius;
      if (across < 0 && along < 0) return Math.max(0, metres - (metres ? SENSOR.step : 0));
    }
  }
  return Infinity;
}

export const zoneOf = (room: number): Zone | null => ZONES.find((z) => room <= z.to)?.name ?? null;

/** Seconds between two tones: faster when it gets closer, and 0 for one long tone */
export const beepEvery = (room: number) => (room === Infinity || room > SENSOR.far ? null : room <= 0.3 ? 0 : 0.12 + (room - 0.3) * 0.32);
