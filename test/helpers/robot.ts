import { CAR, stepCar, type CarState, type Pedals } from '../../src/core/car';
import { START, turnStep, type Driver, type Exam, type Side } from '../../src/core/exam';
import { arms, BOX, control, DIRS, LANE, lightState, limitAt, SPACING, turnDir, type Dir, type Point } from '../../src/core/town';

export const DT = 1 / 60;

/** Bad habits are switched on by setting a value to false. */
export interface Habits {
  signal: boolean;
  look: boolean;
  stop: boolean;
  lights: boolean;
}
const CAREFUL: Habits = { signal: true, look: true, stop: true, lights: true };

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/** A point in the right-hand lane of a road, `along` metres past junction (i, j). */
const lanePoint = (i: number, j: number, d: Dir, along: number): Point => ({
  x: i * SPACING + DIRS[d].x * along - DIRS[d].z * LANE,
  z: j * SPACING + DIRS[d].z * along + DIRS[d].x * LANE,
});

/** A curve through junction (i, j) from one lane into another. */
function curve(i: number, j: number, from: Dir, to: Dir): Point[] {
  const a = lanePoint(i, j, from, -BOX);
  const b = lanePoint(i, j, to, BOX);
  const middle = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  const corner = from === to ? middle : from % 2 ? { x: b.x, z: a.z } : { x: a.x, z: b.z };
  return Array.from({ length: 20 }, (_, k) => {
    const s = (k + 1) / 20;
    const mix = (p: number, q: number, r: number) => (1 - s) ** 2 * p + 2 * s * (1 - s) * q + s * s * r;
    return { x: mix(a.x, corner.x, b.x), z: mix(a.z, corner.z, b.z) };
  });
}

/** Drives with the same steering and pedals as a person and follows the examiner. */
class Robot {
  readonly car: CarState = { ...START };
  private heading: Dir = 0;
  private node = { i: 1, j: 2 };
  private path: Point[] = [];
  private halted = false;

  constructor(private exam: Exam, private habits: Habits) {}

  step() {
    const turn = this.nextTurn();
    const toBox = this.distanceToBox();
    const inCurve = this.path.length > 0;
    const speed = this.wantedSpeed(turn, toBox, inCurve);
    if (!inCurve && toBox <= 0) this.enterJunction(turn);
    const steer = this.steerTo(this.aim(inCurve));
    const driver = this.driver(turn, toBox, inCurve);
    if (stepCar(this.car, this.pedals(speed, steer), DT)) this.exam.crash();
    this.exam.update(DT, this.car, driver);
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
    if (!inCurve && toBox > 0 && this.mustWait(toBox)) slowTo(0, toBox - 2);
    return speed;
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
export function driveExam(exam: Exam, habits: Partial<Habits> = {}, seconds = 600) {
  const robot = new Robot(exam, { ...CAREFUL, ...habits });
  for (let t = 0; t < seconds && !exam.finished; t += DT) robot.step();
  return exam;
}
