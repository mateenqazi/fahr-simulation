import { Grid } from '../town/Grid';
import type { Point } from '../town/geometry';
import { CAR, forward, type CarState } from './geometry';
import { impact } from './impact';

export interface RoadObject extends Point {
  /** `post` is everything else that stands beside the road: lamps, stops, post boxes */
  kind: 'tree' | 'signal' | 'post';
  radius: number;
  /** Tilt about the foot of the object in world space. */
  tilt: (direction: Point, angle: number) => void;
}

/** Signed gap between a round trunk/pole and the oriented body, including the rounded corner contact. */
export function clearance(car: CarState, body: RoadObject) {
  const f = forward(car.heading), dx = body.x - car.x, dz = body.z - car.z;
  const along = Math.abs(dx * f.x + dz * f.z) - CAR.length / 2;
  const across = Math.abs(dz * f.x - dx * f.z) - CAR.width / 2;
  return Math.hypot(Math.max(0, along), Math.max(0, across)) + Math.min(0, Math.max(along, across)) - body.radius;
}

/** Only the visible street pieces register objects. Unloading a square also releases its instance handles. */
export class Roadside {
  private readonly grid = new Grid<RoadObject>(12);
  private readonly moving = new Map<RoadObject, { direction: Point; strength: number; time: number }>();

  add(objects: RoadObject[]) {
    for (const body of objects) this.grid.add(body, [body]);
  }

  remove(objects: RoadObject[]) {
    for (const body of objects) {
      this.grid.removePoint(body, body);
      this.moving.delete(body);
    }
  }

  /** Nothing blocks the car in the `free` circle: a parking exercise there needs the ground behind the kerb. */
  contact(before: CarState, car: CarState, dt: number, free: (Point & { radius: number }) | null = null) {
    // At 120 Hz even top speed advances less than 0.4 m. Test the whole body, not just its corners.
    for (const body of this.grid.near(car, 4)) {
      if (free && Math.hypot(body.x - free.x, body.z - free.z) < free.radius) continue;
      const gap = clearance(car, body);
      if (gap >= 0) continue;
      const previous = clearance(before, body);
      if (gap >= previous) continue;
      const event = impact(car, body);
      const closing = (previous - gap) / dt;
      const strength = Math.min(1, closing / 13);
      if (strength > 0.025) {
        const d = Math.hypot(body.x - car.x, body.z - car.z) || 1;
        const direction = { x: (body.x - car.x) / d, z: (body.z - car.z) / d };
        this.moving.set(body, { direction, strength, time: 0 });
      }
      return { ...event, strength, glass: closing < 8 ? 0 : event.glass, surface: body.kind };
    }
  }

  /** A flexible metal pole rings faster than a rooted tree. Both stay anchored. */
  update(dt: number) {
    for (const [body, motion] of this.moving) {
      const t = motion.time += dt;
      const [amplitude, frequency, damping] = body.kind === 'tree' ? [0.09, 9, 2.8] : [0.38, 17, 3.9];
      const angle = amplitude * motion.strength * Math.sin(frequency * t) * Math.exp(-damping * t);
      body.tilt(motion.direction, t < 2 ? angle : 0);
      if (t >= 2) this.moving.delete(body);
    }
  }
}
