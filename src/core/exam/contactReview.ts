import { CAR, sizeOf, type Vehicle } from '../car';
import { relativeMotion } from './decision';
import type { Frame } from './Recorder';

export interface ContactReview {
  time: number;
  actor: number;
  cause: 'struckFromBehind' | 'stopped' | 'lateCutIn' | 'contact';
  motion: ReturnType<typeof relativeMotion>;
  previousGap?: number;
  brakingDistance?: number;
  reactionWindow?: number;
}

/** Review only evidence from before the impact response changes either vehicle's velocity.
 * A short gap alone does not excuse tailgating. A late cut-in also needs a recorded lateral
 * incursion while the learner held course. Never infer liability from a 3D overlap alone. */
export function reviewContact(time: number, car: Vehicle, other: Vehicle, actor: number, frames: readonly Frame[], grip: number): ContactReview {
  const motion = relativeMotion(car, other);
  const review: ContactReview = { time, actor, motion, cause: 'contact' };
  const aligned = Math.cos(car.heading - other.heading) > .94;
  if (car.speed < 0 || !aligned) return review;
  const half = (CAR.width + sizeOf(other).width) / 2;
  const length = (CAR.length + sizeOf(other).length) / 2;
  const rear = motion.ahead < -length * .7 && Math.abs(motion.right) < half * .6 && motion.closing > .3;
  const front = motion.ahead > length * .65 && motion.closing > 0;
  if (!rear && !front) return review;
  // Reject discontinuities, changes of heading and learner lane changes.
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i], then = f.cars.get(actor), dt = time - f.time;
    if (!then || dt > 1 || Math.cos(f.heading - car.heading) < .99 || f.speed < 0) break;
    const playerOffset = relativeMotion(car, f).right;
    if (Math.abs(playerOffset) > .45 || Math.hypot(car.x - f.x, car.z - f.z) > Math.max(f.speed, car.speed) * dt + 1) break;
    if (Math.hypot(other.x - then.x, other.z - then.z) > Math.max(0, other.speed) * dt + 2 + 5 * dt * dt) break;
    if (dt < .3) continue;
    const previous = relativeMotion(f, { ...then, speed: then.speed ?? other.speed });
    review.previousGap = Math.abs(previous.ahead) - length;
    review.reactionWindow = dt;
    if (rear && previous.ahead < motion.ahead && Math.abs(previous.right) < half) {
      review.cause = car.speed <= .3 ? 'stopped' : 'struckFromBehind';
      break;
    }
    if (front && Math.abs(previous.right) > half && previous.ahead > length && then.speed !== undefined) {
      const closing = Math.max(0, f.speed - then.speed);
      review.brakingDistance = closing * closing / (2 * 7 * grip);
      if (dt < .8 && review.previousGap < review.brakingDistance && car.speed <= f.speed + .1) review.cause = 'lateCutIn';
      break;
    }
  }
  return review;
}
