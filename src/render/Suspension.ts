import type { CarState } from '../core/car';
import { CAR } from '../core/car';

/** A weight on a spring that swings a little before it rests. */
class Spring {
  value = 0;
  private speed = 0;
  constructor(private stiff: number, private damping: number) {}

  kick(speed: number) { this.speed += speed; }

  pull(target: number, dt: number) {
    this.speed += ((target - this.value) * this.stiff - this.speed * this.damping) * dt;
    this.value += this.speed * dt;
  }
}

/** How the car leans when it brakes, speeds up or turns, and how it shakes on the road. */
export class Suspension {
  private nose = new Spring(95, 11);
  private side = new Spring(80, 10);
  private lift = new Spring(160, 9);
  private lastHit?: CarState['impact'];
  private way = 0;
  private lastSpeed = 0;

  /** Positive: the nose is up */
  get pitch() {
    return this.nose.value;
  }

  /** Positive: the car leans to the left */
  get roll() {
    return this.side.value;
  }

  get bounce() {
    return this.lift.value;
  }

  /** Everything rests, also when the car already drives at this `speed`. */
  reset(speed = 0) {
    this.nose = new Spring(95, 11);
    this.side = new Spring(80, 10);
    this.lift = new Spring(160, 9);
    this.lastHit = undefined;
    this.way = 0;
    this.lastSpeed = speed;
  }

  update(dt: number, car: CarState) {
    if (dt <= 0) return;
    const speed = Math.abs(car.speed);
    const m = car.motion;
    const hit = car.impact;
    if (hit && hit !== this.lastHit) {
      this.nose.kick(-hit.forward * hit.strength * 1.4);
      this.side.kick(hit.side * hit.strength);
      this.lift.kick(hit.strength * 0.62);
    }
    this.lastHit = hit;
    const push = Math.max(-9, Math.min(5, m?.longitudinal ?? (car.speed - this.lastSpeed) / dt));
    this.lastSpeed = car.speed;
    this.way += speed * dt;
    const sideways = m?.lateral ?? (car.speed * car.speed * Math.tan(car.steer)) / CAR.wheelbase;
    const bumps = Math.sin(this.way * 1.7) * 0.5 + Math.sin(this.way * 4.3 + 1) * 0.3 + Math.sin(this.way * 9.1) * 0.2;
    // Small steps keep the springs calm when the picture is slow.
    const steps = Math.ceil(dt / 0.01);
    for (let k = 0; k < steps; k++) {
      this.nose.pull(push * 0.005 + (m?.roadPitch ?? 0), dt / steps);
      this.side.pull(sideways * 0.006 + (m?.roadRoll ?? 0), dt / steps);
      this.lift.pull(Math.min(0.06, m?.jolt ?? 0) + bumps * (0.003 + 0.018 * (m?.roughness ?? 0)) * Math.min(1, speed / 10), dt / steps);
    }
  }
}
