import { CAR, edgeOf, forward, pivotOf, reversed, roomBehind, type CarState, type Obstacle } from '../core/car';
import { BODY } from '../core/pedestrians/Fall';
import type { Drive } from './Drive';

/** Metres around the car in which things may matter */
const AROUND = 9;
/** Walls are looked for along the way of the bumper, in steps of so many metres. */
const WALL = { far: 2.5, step: 0.15 };

/** Everything around the car that it could touch: cars, people, poles, trees and the barriers of roadworks. The ground, kerbs and lines are not in it. */
export function obstaclesAround({ car, town, traffic, hazards, pedestrians, strollers, roadside }: Drive): Obstacle[] {
  const near = (p: { x: number; z: number }, more = 0) => Math.abs(p.x - car.x) < AROUND + more && Math.abs(p.z - car.z) < AROUND + more;
  const list: Obstacle[] = [];
  for (const other of traffic.cars) if (near(other, other.size.length / 2)) list.push(...edgeOf(other));
  for (const other of town.parkedNear(car, AROUND)) if (near(other)) list.push(...edgeOf(other));
  for (const { body } of hazards?.bodiesNear(car, AROUND) ?? []) if (near(body, 6)) list.push(...edgeOf(body));
  for (const p of pedestrians.people) if (near(p)) list.push({ x: p.x, z: p.z, radius: BODY });
  for (const p of strollers.people) if (near(p)) list.push({ x: p.x, z: p.z, radius: BODY });
  for (const o of roadside?.near(car, AROUND) ?? []) if (near(o)) list.push({ x: o.x, z: o.z, radius: o.radius });
  return list;
}

/** Metres to a wall or water on the way of the rear bumper */
function toWall(car: CarState, isWall: (p: { x: number; z: number }) => boolean) {
  const f = forward(car.heading), pivot = pivotOf(car);
  for (let metres = 0; metres <= WALL.far; metres += WALL.step) for (const share of [-1, -0.5, 0, 0.5, 1]) {
    const { right, back } = reversed({ right: (share * CAR.width) / 2, back: CAR.length / 2 }, metres, car.steer, pivot);
    if (isWall({ x: car.x - f.x * back - f.z * right, z: car.z - f.z * back + f.x * right })) return Math.max(0, metres - WALL.step);
  }
  return Infinity;
}

/** Metres that the car can roll back before it touches something; Infinity when nothing is near */
export const roomFor = (drive: Drive) =>
  Math.min(roomBehind(drive.car, obstaclesAround(drive)), toWall(drive.car, (p) => drive.town.hitsBuilding(p) || drive.town.isInWater(p)));

/** Seconds between two looks of the sensors */
const EVERY = 0.1;

/** The sensors work only in reverse. They remember their last answer, as a real system measures some times in a second. */
export class ParkingSensors {
  room = Infinity;
  private wait = 0;

  update(dt: number, drive: Drive) {
    if (!drive.car.reverse) {
      this.room = Infinity;
      this.wait = 0;
      return;
    }
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = EVERY;
    this.room = roomFor(drive);
  }
}
