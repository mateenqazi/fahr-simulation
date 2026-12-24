import { CAR, stepCar, type CarState, type Pedals } from '../../src/core/car';
import { START, turnStep, type Driver, type Exam, type Side } from '../../src/core/exam';
import { arms, BOX, control, curve, DIRS, lanePoint, lightState, limitAt, SPACING, turnDir, type Dir, type Point } from '../../src/core/town';
import type { Pedestrians } from '../../src/core/pedestrians';
import { Path } from '../../src/core/traffic/path';
import { approachOf, mayEnter, obstacleAhead, type Traffic } from '../../src/core/traffic';

export const DT = 1 / 60;

/** Bad habits are switched on by setting a value to false. */
export interface Habits {
  signal: boolean;
  look: boolean;
  stop: boolean;
  lights: boolean;
  giveWay: boolean;
  distance: boolean;
  zebra: boolean;
}
const CAREFUL: Habits = { signal: true, look: true, stop: true, lights: true, giveWay: true, distance: true, zebra: true };

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/** Drives with the same steering and pedals as a person and follows the examiner. */
class Robot {
  readonly car: CarState = { ...START };
  private heading: Dir = 0;
  private node = { i: 1, j: 2 };
  private path: Point[] = [];
  private halted = false;
  private waited = 0;
  private going = false;

  constructor(private exam: Exam, private habits: Habits, private traffic?: Traffic, private pedestrians?: Pedestrians) {}

  step() {
    const turn = this.nextTurn();
    const toBox = this.distanceToBox();
    const inCurve = this.path.length > 0;
    const speed = this.wantedSpeed(turn, toBox, inCurve);
    if (!inCurve && toBox <= 0) this.enterJunction(turn);
    const steer = this.steerTo(this.aim(inCurve));
    const driver = this.driver(turn, toBox, inCurve);
    this.waited = this.car.speed < 0.2 && toBox < 5 ? this.waited + DT : 0;
    const before = { ...this.car };
    if (stepCar(this.car, this.pedals(speed, steer), DT)) this.exam.crash();
    if (this.traffic?.hit(this.car)) {
      Object.assign(this.car, before, { speed: 0 });
      this.exam.crash('car');
    }
    if (this.pedestrians?.hit(this.car)) this.exam.crash('person');
    this.traffic?.update(DT, this.exam.time, { car: this.car, signal: driver.signal }, (c) => this.pedestrians?.distanceToStop(c) ?? Infinity);
    this.pedestrians?.update(DT, [...(this.traffic?.cars ?? []), this.car]);
    this.exam.update(DT, this.car, driver, { cars: this.traffic?.cars, pedestrians: this.pedestrians });
  }

  /** The way ahead: the rest of the curve or lane, then through the next junction. */
  private way(turn: number) {
    const { i, j } = this.node;
    const d = DIRS[this.heading];
    const points = [{ x: this.car.x, z: this.car.z }];
    if (this.path.length) {
      points.push(...this.path);
      for (let s = 2; s < 40; s += 2) points.push(lanePoint(i, j, this.heading, BOX + s));
    } else {
      const along = (this.car.x - i * SPACING) * d.x + (this.car.z - j * SPACING) * d.z;
      for (let s = along + 1; s < -BOX; s += 2) points.push(lanePoint(i, j, this.heading, s));
      const exit = turnDir(this.heading, turn);
      points.push(...curve(i, j, this.heading, exit));
      for (let s = 2; s < 40; s += 2) points.push(lanePoint(i, j, exit, BOX + s));
    }
    return new Path(points);
  }

  private speedBehind(turn: number) {
    if (!this.traffic || !this.habits.distance) return Infinity;
    const way = this.way(turn);
    const ahead = obstacleAhead((s) => way.pose(s), this.traffic.cars);
    if (!ahead) return Infinity;
    const free = Math.max(0, ahead.gap - 2);
    return Math.min(Math.sqrt(ahead.speed ** 2 + 5 * free), free / 1.5);
  }

  /** At the line: is there a car that has to go first? */
  private mustGiveWay(toBox: number, turn: number) {
    if (!this.traffic || !this.habits.giveWay || toBox > this.car.speed ** 2 / 5 + 3) return false;
    // Keep looking until it is too late to stop.
    if (this.going && toBox < this.car.speed ** 2 / 12 + 0.5) return false;
    const { i, j } = this.node;
    if (control(i, j, this.heading) === 'bend') return false;
    const signal = turn === 1 ? 1 : turn === 3 ? -1 : 0;
    const me = { ...approachOf(this.car, signal)!, i, j, heading: this.heading };
    const cars = this.traffic.cars;
    const permission = mayEnter(me, cars.map((c) => c.approach), cars, this.exam.time, this.waited);
    if (permission === 'closed') this.waited = 0;
    this.going = permission === 'go';
    return !this.going;
  }

  private nextTurn() {
    const { i, j } = this.node;
    if (control(i, j, this.heading) !== 'bend') return this.exam.plan ? turnStep(this.exam.plan.turn) : 0;
    return turnDir(arms(i, j).find((d) => d !== turnDir(this.heading, 2))!, -this.heading);
  }

  private distanceToBox() {
    const d = DIRS[this.heading];
    const { i, j } = this.node;
    return (i * SPACING - this.car.x) * d.x + (j * SPACING - this.car.z) * d.z - BOX - CAR.length / 2;
  }

  private wantedSpeed(turn: number, toBox: number, inCurve: boolean) {
    if (this.exam.isPullingOver) return 0;
    let speed = (limitAt(this.car.x, this.car.z) - 4) / 3.6;
    const slowTo = (v: number, distance: number) => {
      speed = Math.min(speed, Math.sqrt(v * v + 5 * Math.max(0, distance)));
    };
    if (inCurve || turn) slowTo(4, inCurve ? 0 : toBox);
    if (!inCurve && toBox > 0) {
      const closed = this.mustWait(toBox);
      if (closed || this.mustGiveWay(toBox, turn)) slowTo(0, toBox - 2);
    }
    const toZebra = this.habits.zebra ? this.pedestrians?.distanceToStop(this.car) : undefined;
    if (toZebra !== undefined && toZebra > this.car.speed ** 2 / 14) slowTo(0, toZebra - 1.5);
    return Math.min(speed, this.speedBehind(turn));
  }

  private mustWait(toBox: number) {
    const { i, j } = this.node;
    const rule = control(i, j, this.heading);
    if (rule === 'light') return this.habits.lights && lightState(i, j, this.heading, this.exam.time) !== 'green';
    if (rule !== 'stop' || !this.habits.stop || this.halted) return false;
    this.halted = this.car.speed < 0.1 && toBox < 4.5;
    return true;
  }

  private enterJunction(turn: number) {
    const exit = turnDir(this.heading, turn);
    this.going = false;
    this.path = curve(this.node.i, this.node.j, this.heading, exit);
    this.heading = exit;
  }

  /** The point to steer to, a little ahead of the car. */
  private aim(wasInCurve: boolean) {
    const { car, path } = this;
    const reach = 3 + car.speed * 0.35;
    const entered = wasInCurve || path.length > 0;
    while (path.length && Math.hypot(path[0].x - car.x, path[0].z - car.z) < reach) path.shift();
    if (path.length) return path[0];
    const d = DIRS[this.heading];
    if (entered) {
      this.node = { i: this.node.i + d.x, j: this.node.j + d.z };
      this.halted = false;
    }
    const { i, j } = this.node;
    const along = (car.x - i * SPACING) * d.x + (car.z - j * SPACING) * d.z;
    return lanePoint(i, j, this.heading, along + reach + 2);
  }

  private steerTo(aim: Point) {
    const angle = Math.atan2(aim.x - this.car.x, this.car.z - aim.z) - this.car.heading;
    return clamp(Math.atan2(Math.sin(angle), Math.cos(angle)) * 3);
  }

  private pedals(speed: number, steer: number): Pedals {
    const more = clamp(speed - this.car.speed);
    return { steer, throttle: Math.max(0, more), brake: Math.max(0, -more) };
  }

  private driver(turn: number, toBox: number, inCurve: boolean): Driver {
    const side: Side = inCurve ? 0 : turn === 1 ? 1 : turn === 3 ? -1 : 0;
    const signal = this.exam.isPullingOver ? 1 : toBox < 40 ? side : 0;
    return {
      signal: this.habits.signal ? signal : 0,
      look: this.habits.look && toBox < 15 ? side : 0,
    };
  }
}

/** Lets the robot drive until the exam ends. */
export function driveExam(exam: Exam, habits: Partial<Habits> = {}, traffic?: Traffic, pedestrians?: Pedestrians, seconds = 600) {
  const robot = new Robot(exam, { ...CAREFUL, ...habits }, traffic, pedestrians);
  for (let t = 0; t < seconds && !exam.finished; t += DT) robot.step();
  return exam;
}
