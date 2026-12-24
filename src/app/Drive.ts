import { tick } from '../audio';
import { stepCar, type CarState, type Pedals } from '../core/car';
import { Exam, START, type Mode, type Side } from '../core/exam';
import { Indicator } from './Indicator';

const STEP = 1 / 120;

/** One drive from start to result: the car, its indicator and the exam. */
export class Drive {
  readonly car: CarState = { ...START };
  readonly exam: Exam;
  readonly indicator = new Indicator(tick);
  private rest = 0;

  constructor(readonly mode: Mode) {
    this.exam = new Exam(mode);
  }

  toggleReverse() {
    if (Math.abs(this.car.speed) < 0.3) this.car.reverse = !this.car.reverse;
  }

  /** Moves on in small equal steps, so the drive is the same on slow and fast computers. */
  update(dt: number, pedals: Pedals, look: Side) {
    this.rest += dt;
    while (this.rest >= STEP && !this.exam.finished) {
      this.rest -= STEP;
      if (stepCar(this.car, pedals, STEP)) this.exam.crash();
      this.exam.update(STEP, this.car, { signal: this.indicator.side, look });
      this.indicator.update(STEP, this.car.steer);
    }
  }
}
