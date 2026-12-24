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
