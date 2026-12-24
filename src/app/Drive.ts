import { tick } from '../audio';
import { stepCar, type CarState, type Pedals } from '../core/car';
import { Exam, START, type Mode, type Side } from '../core/exam';
import { Pedestrians } from '../core/pedestrians';
import { Traffic, type Player } from '../core/traffic';
import { Indicator } from './Indicator';

const STEP = 1 / 120;

/** One drive from start to result: the car, its indicator, the others on the road and the exam. */
export class Drive {
  readonly car: CarState = { ...START };
  readonly exam: Exam;
  readonly indicator = new Indicator(tick);
  readonly traffic = new Traffic(Math.random, START);
  readonly pedestrians = new Pedestrians();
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
      this.move(pedals);
      const signal = this.indicator.side;
      this.moveOthers(STEP, this.exam.time, { car: this.car, signal });
      this.exam.update(STEP, this.car, { signal, look }, { cars: this.traffic.cars, pedestrians: this.pedestrians });
      this.indicator.update(STEP, this.car.steer);
    }
  }

  /** Without a player, this is the town behind the menu. */
  moveOthers(dt: number, time: number, player: Player | null) {
    const { traffic, pedestrians } = this;
    traffic.update(dt, time, player, (car) => pedestrians.distanceToStop(car));
    pedestrians.update(dt, player ? [...traffic.cars, player.car] : traffic.cars);
  }

  private move(pedals: Pedals) {
    const before = { ...this.car };
    if (stepCar(this.car, pedals, STEP)) this.exam.crash();
    const touched = this.touching(this.car);
    // Who already touches somebody may move, so that nobody gets stuck.
    if (!touched || this.touching(before)) return;
    if (Math.abs(this.car.speed) > 0.3) this.exam.crash(touched);
    Object.assign(this.car, before, { speed: 0 });
  }

  private touching(car: CarState) {
    if (this.traffic.hit(car)) return 'car';
    return this.pedestrians.hit(car) ? 'person' : null;
  }
}
