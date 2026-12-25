import { tick } from '../audio';
import { stepCar, type CarState, type Pedals } from '../core/car';
import { isLeaving, touching } from './contact';
import { CLEAR_DAY, gripOf, type Conditions } from '../core/conditions';
import { Exam, startIn, type Driver, type Mode, type Side } from '../core/exam';
import { Pedestrians } from '../core/pedestrians';
import { PRACTICE_TOWN, type Town } from '../core/town';
import { Traffic, type Player } from '../core/traffic';
import { Indicator } from './Indicator';

const STEP = 1 / 120;
/** Slower than this in m/s, a car leans against something, but does not crash into it. */
const CRASH_FROM = 0.3;

/** One drive from start to result: the car, its indicator, the others on the road and the exam. */
export class Drive {
  readonly car: CarState;
  readonly exam: Exam;
  readonly indicator = new Indicator(tick);
  readonly traffic: Traffic;
  readonly pedestrians: Pedestrians;
  /** Switches that the driver has to think of */
  lights = false;
  wipers = false;
  private readonly grip: number;
  /** Seconds that are not simulated yet: less than one step */
  private rest = 0;
  /** The car one step ago */
  private previous: CarState;

  constructor(readonly mode: Mode, conditions: Conditions = CLEAR_DAY, readonly town: Town = PRACTICE_TOWN) {
    this.car = { ...startIn(town), handbrake: true };
    this.previous = { ...this.car };
    this.grip = gripOf(conditions);
    this.exam = new Exam(mode, Math.random, conditions, town);
    this.traffic = new Traffic(Math.random, this.car, this.grip, undefined, town);
    this.pedestrians = new Pedestrians(Math.random, town);
  }

  /** The picture shows the moment this many seconds before the last step. Then everything moves evenly, however many steps fit into one picture. */
  get behind() {
    return Math.max(0, STEP - this.rest);
  }

  /** The car at that moment */
  get shown(): CarState {
    const { car, previous, rest } = this;
    // The car was put somewhere else, for example back after a crash.
    if (Math.hypot(car.x - previous.x, car.z - previous.z) > 1) return car;
    const mix = (a: number, b: number) => a + (b - a) * Math.min(1, rest / STEP);
    return {
      ...car, x: mix(previous.x, car.x), z: mix(previous.z, car.z), heading: mix(previous.heading, car.heading),
      speed: mix(previous.speed, car.speed), steer: mix(previous.steer, car.steer),
    };
  }

  toggleReverse() {
    if (Math.abs(this.car.speed) < 0.3) this.car.reverse = !this.car.reverse;
  }

  toggleHandbrake() {
    this.car.handbrake = !this.car.handbrake;
    tick(this.car.handbrake);
  }

  /** Everything that the driver does besides steering and pedals */
  driver({ look, mirror }: { look: Side; mirror: boolean }): Driver {
    return { look, mirror, signal: this.indicator.side, lights: this.lights, wipers: this.wipers };
  }

  /** Moves on in small equal steps, so the drive is the same on slow and fast computers. */
  update(dt: number, pedals: Pedals, eyes: { look: Side; mirror: boolean }) {
    this.rest += dt;
    while (this.rest >= STEP && !this.exam.finished) {
      this.rest -= STEP;
      this.previous = { ...this.car };
      this.move(pedals);
      this.moveOthers(STEP, this.exam.time, { car: this.car, signal: this.indicator.side });
      this.exam.update(STEP, this.car, this.driver(eyes), { cars: this.traffic.cars, pedestrians: this.pedestrians });
      this.indicator.update(STEP, this.car, this.exam.laneChange.changed);
    }
  }

  /** Without a player, this is the town behind the menu. */
  moveOthers(dt: number, time: number, player: Player | null) {
    const { traffic, pedestrians } = this;
    traffic.update(dt, time, player, (car) => pedestrians.distanceToStop(car));
    if (player) pedestrians.follow(player.car);
    pedestrians.update(dt, player ? [...traffic.cars, player.car] : traffic.cars);
  }

  private move(pedals: Pedals) {
    const before = { ...this.car };
    if (stepCar(this.car, pedals, STEP, this.grip, this.town) && Math.abs(before.speed) > CRASH_FROM) this.exam.crash();
    const touched = touching(this.car, this.traffic, this.pedestrians);
    // Who already touches somebody may move away, so that nobody gets stuck.
    if (!touched || isLeaving(before, this.car, touched, this.traffic, this.pedestrians)) return;
    if (Math.abs(this.car.speed) > CRASH_FROM) this.exam.crash(touched.kind);
    Object.assign(this.car, before, { speed: 0 });
  }
}
