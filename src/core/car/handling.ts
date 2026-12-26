import type { CarState } from './geometry';
import type { Pedals } from './physics';

/** `easy`: keys act at once. `realistic`: pedals need time, the wheel turns slowly, and an automatic car creeps. */
export type HandlingChoice = 'easy' | 'realistic';

/** Changes per second */
const RATE = { throttle: 1.7, release: 5, brake: 2.6, hardBrake: 9, steer: 1.35, centre: 2.2 };
/** An automatic car rolls by itself up to this speed in m/s. */
const CREEP = { speed: 1.7, throttle: 0.17 };

const towards = (value: number, target: number, step: number) => (value < target ? Math.min(target, value + step) : Math.max(target, value - step));

/** Stands between the feet and hands of the driver and the car. */
export class Handling {
  private throttle = 0;
  private brake = 0;
  private steer = 0;

  constructor(readonly choice: HandlingChoice = 'easy') {}

  update(dt: number, wanted: Pedals, car: CarState): Pedals {
    if (this.choice === 'easy') return wanted;
    // A real pedal or wheel already moves like one.
    if (wanted.isWheel) [this.throttle, this.brake, this.steer] = [wanted.throttle, wanted.brake, wanted.steer];
    else {
      this.throttle = towards(this.throttle, wanted.throttle, dt * (wanted.throttle > this.throttle ? RATE.throttle : RATE.release));
      this.brake = towards(this.brake, wanted.brake, dt * (wanted.brake < this.brake ? RATE.release : wanted.brake > 0.9 ? RATE.hardBrake : RATE.brake));
      // The wheel comes back by itself only while the car rolls.
      const back = RATE.centre * Math.min(1, Math.abs(car.speed) / 2);
      this.steer = towards(this.steer, wanted.steer, dt * (wanted.steer ? RATE.steer : back));
    }
    const creeps = !this.brake && !car.handbrake && Math.abs(car.speed) < CREEP.speed;
    return { ...wanted, steer: this.steer, brake: this.brake, throttle: Math.max(this.throttle, creeps ? CREEP.throttle : 0) };
  }
}
