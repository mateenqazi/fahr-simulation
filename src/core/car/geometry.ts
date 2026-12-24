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
export type Vehicle = Pick<CarState, 'x' | 'z' | 'heading' | 'speed'>;

/** Do two cars touch? Looks for a side of one car that separates them. */
export function overlap(a: Vehicle, b: Vehicle) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  if (Math.hypot(dx, dz) > Math.hypot(CAR.length, CAR.width)) return false;
  const cos = Math.abs(Math.cos(a.heading - b.heading));
  const sin = Math.abs(Math.sin(a.heading - b.heading));
  const [l, w] = [CAR.length / 2, CAR.width / 2];
  const alongReach = l + l * cos + w * sin;
  const sideReach = w + w * cos + l * sin;
  return [a, b].every(({ heading }) => {
    const f = forward(heading);
    return Math.abs(dx * f.x + dz * f.z) < alongReach && Math.abs(dz * f.x - dx * f.z) < sideReach;
  });
}
