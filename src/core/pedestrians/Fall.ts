import { GRAVITY, STEP_SECONDS } from '../simulationConfig';
import { covers, forward, sizeOf, type Vehicle } from '../car/geometry';
import type { Point } from '../town/geometry';

/** The feet slide under friction while gravity rotates the body down around them. */
export class Fall {
  readonly direction: Point;
  angle = 0;
  private angularSpeed: number;
  private speed: number;

  constructor(car: Vehicle, person: Point) {
    const f = forward(car.heading);
    const dx = person.x - car.x, dz = person.z - car.z;
    const side = dz * f.x - dx * f.z;
    const along = dx * f.x + dz * f.z;
    const { width, length } = sizeOf(car);
    // A clip along the flank pushes outwards, even when the car reverses.
    const outward = Math.sign(side) * Math.max(0, Math.abs(side) - width / 2);
    const ahead = Math.sign(along) * Math.max(0, Math.abs(along) - length / 2);
    const distance = Math.hypot(ahead, outward);
    const a = distance ? ahead / distance : Math.sign(car.speed);
    const b = distance ? outward / distance : 0;
    this.direction = { x: f.x * a - f.z * b, z: f.z * a + f.x * b };
    const speed = Math.abs(car.speed) * (0.25 + 0.75 * Math.abs(a));
    this.speed = Math.min(5, speed * 0.36);
    this.angularSpeed = Math.min(4, 1 + speed * 0.22);
  }

  update(dt: number, person: Point) {
    // Limit the step during the brief animation after the exam clock has stopped.
    while (dt > 0 && (this.speed || this.angle < Math.PI / 2)) {
      const step = Math.min(dt, STEP_SECONDS);
      dt -= step;
      const next = Math.max(0, this.speed - step * 0.62 * GRAVITY);
      const slide = (this.speed + next) * 0.5 * step;
      person.x += this.direction.x * slide;
      person.z += this.direction.z * slide;
      this.speed = next;
      this.angularSpeed += GRAVITY / 1.15 * Math.sin(this.angle) * step;
      this.angle = Math.min(Math.PI / 2, this.angle + this.angularSpeed * step);
    }
  }
}

/** Half the width of a person */
export const BODY = 0.25;

/** Does this car touch somebody who stands, walks or lies there? */
export function isHit(car: Vehicle, p: Point & { fall?: Fall }) {
  if (Math.abs(p.x - car.x) + Math.abs(p.z - car.z) > sizeOf(car).length + 6) return false;
  if (covers(car, p, BODY)) return true;
  if (!p.fall) return false;
  const { direction, angle } = p.fall;
  const reach = 1.5 * Math.sin(angle);
  return [0.5, 1].some((t) => covers(car, { x: p.x + direction.x * reach * t, z: p.z + direction.z * reach * t }, BODY));
}
