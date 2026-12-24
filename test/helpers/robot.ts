import { CAR, stepCar, type CarState, type Pedals } from '../../src/core/car';
import { CLEAR_DAY, gripOf, needsLights, needsWipers } from '../../src/core/conditions';
import { exitsOf, startIn, TURN_SIDE, type Driver, type Exam, type Side } from '../../src/core/exam';
import { curve, lanePath, lanePoint, lightState, Path, PRACTICE_TOWN, turnBetween, type Link, type Point, type Town, type Turn } from '../../src/core/town';
import type { Pedestrians } from '../../src/core/pedestrians';
import { approachOn, mayEnter, obstacleAhead, wayThrough, type Traffic } from '../../src/core/traffic';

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
  mirror: boolean;
  equipment: boolean;
}

/** A driver who does nothing besides driving. */
export const QUIET: Driver = { signal: 0, look: 0, mirror: false, lights: false, wipers: false };
const CAREFUL: Habits = { signal: true, look: true, stop: true, lights: true, giveWay: true, distance: true, zebra: true, mirror: true, equipment: true };

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/** Drives with the same steering and pedals as a person and follows the examiner. */
class Robot {
  readonly car: CarState;
  /** The road on which the car is; in a junction, the road after it */
  private link: Link;
  private path: Point[] = [];
  private halted = false;
  private waited = 0;
  private going = false;
  /** Lines through the junctions, with their bends */
  private readonly curves = new Map<string, Path>();

  constructor(
    private exam: Exam, private habits: Habits, private traffic?: Traffic, private pedestrians?: Pedestrians,
    private conditions = CLEAR_DAY, private town: Town = PRACTICE_TOWN,
  ) {
    this.car = startIn(town);
    this.link = town.start.link;
  }

  step() {
    const exit = this.nextExit();
    const turn = this.turnTo(exit);
    const toBox = this.distanceToBox();
    const inCurve = this.path.length > 0;
    const speed = this.wantedSpeed(exit, turn, toBox, inCurve);
    if (!inCurve && toBox <= 0) this.enterJunction(exit);
    const steer = this.steerTo(this.aim());
    const driver = this.driver(turn, toBox, inCurve);
    this.waited = this.car.speed < 0.2 && (inCurve || toBox < 5) ? this.waited + DT : 0;
    const before = { ...this.car };
    if (stepCar(this.car, this.pedals(speed, steer), DT, gripOf(this.conditions), this.town)) this.exam.crash();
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
  private way(exit: Link) {
    const { link } = this;
    const points: Point[] = [{ x: this.car.x, z: this.car.z }];
    const go = (on: Link) => {
      for (let s = 2; s < 40; s += 2) points.push(lanePoint(on, on.from.reach + s));
    };
    if (this.path.length) {
      points.push(...this.path);
      go(link);
    } else {
      const end = link.path.length - link.to.reach;
      for (let s = link.path.project(this.car).along + 1; s < end; s += 2) points.push(lanePoint(link, s));
      points.push(...curve(link, exit));
      go(exit);
    }
    return new Path(points);
  }

  private speedBehind(exit: Link) {
    if (!this.traffic || !this.habits.distance) return Infinity;
    const way = this.way(exit);
    const ahead = obstacleAhead((s) => way.pose(s), this.traffic.cars);
    if (!ahead) return Infinity;
    const free = Math.max(0, ahead.gap - 2);
    return Math.min(Math.sqrt(ahead.speed ** 2 + 5 * free), free / 1.5);
  }

  /** At the line: is there a car that has to go first? */
  private mustGiveWay(toBox: number, exit: Link, turn: Turn) {
    if (!this.traffic || !this.habits.giveWay || toBox > this.car.speed ** 2 / 5 + 3) return false;
    // Keep looking until it is too late to stop.
    if (this.going && toBox < this.car.speed ** 2 / 12 + 0.5) return false;
    if (this.link.arrival.control === 'bend') return false;
    const me = { ...approachOn(this.link, this.car, 0, toBox)!, exit, turn, way: wayThrough(this.link, exit) };
    const cars = this.traffic.cars;
    const permission = mayEnter(me, cars.map((c) => c.approach), cars, this.exam.time, this.waited);
    if (permission === 'closed') this.waited = 0;
    this.going = permission === 'go';
    return !this.going;
  }

  private nextExit() {
    const exits = exitsOf(this.link);
    const { plan } = this.exam;
    if (plan?.link === this.link) return plan.exit;
    return exits.find((e) => this.turnTo(e) === 'straight') ?? exits[0];
  }

  private turnTo(exit: Link): Turn {
    const turn = turnBetween(this.link.arrival.heading, exit.path.pose(0).heading);
    return turn === 'back' ? 'left' : turn;
  }

  private distanceToBox() {
    const { path, to } = this.link;
    return path.length - path.project(this.car).along - to.reach - CAR.length / 2;
  }

  private wantedSpeed(exit: Link, turn: Turn, toBox: number, inCurve: boolean) {
    if (this.exam.isPullingOver) return 0;
    let speed = (this.town.network.limitAt(this.car) - 4) / 3.6;
    const slowTo = (v: number, distance: number) => {
      speed = Math.min(speed, Math.sqrt(v * v + 5 * Math.max(0, distance)));
    };
    if (inCurve || turn !== 'straight') slowTo(4, inCurve ? 0 : toBox);
    const { link } = this;
    const toLane = link.from.reach - link.path.project(this.car).along;
    const bends = [
      ...lanePath(link).bends.map(({ at, radius }) => ({ far: toLane + at, radius })),
      ...this.through(link, exit).bends.map(({ at, radius }) => ({ far: toBox + at, radius })),
    ];
    for (const { far, radius } of bends) if (far > -4) slowTo(Math.max(4, Math.sqrt(2 * radius)), far);
    if (!inCurve && toBox > 0) {
      const closed = this.mustWait(toBox);
      if (closed || this.mustGiveWay(toBox, exit, turn)) slowTo(0, toBox - 2);
    }
    const toZebra = this.habits.zebra ? this.pedestrians?.distanceToStop(this.car) : undefined;
    if (toZebra !== undefined && toZebra > this.car.speed ** 2 / 14) slowTo(0, toZebra - 1.5);
    return Math.min(speed, this.speedBehind(exit));
  }

  private through(link: Link, exit: Link) {
    const key = `${link.id}>${exit.id}`;
    const path = this.curves.get(key) ?? new Path(curve(link, exit));
    this.curves.set(key, path);
    return path;
  }

  private mustWait(toBox: number) {
    const { arrival } = this.link;
    const rule = arrival.control;
    if (rule === 'light') return this.habits.lights && lightState(arrival, this.exam.time) !== 'green';
    if (rule !== 'stop' || !this.habits.stop || this.halted) return false;
    this.halted = this.car.speed < 0.1 && toBox < 4.5;
    return true;
  }

  private enterJunction(exit: Link) {
    this.going = false;
    this.halted = false;
    this.path = curve(this.link, exit);
    this.link = exit;
  }

  /** The point to steer to, a little ahead of the car. */
  private aim() {
    const { car, path, link } = this;
    const reach = 3 + car.speed * 0.35;
    while (path.length && Math.hypot(path[0].x - car.x, path[0].z - car.z) < reach) path.shift();
    return path.length ? path[0] : lanePoint(link, link.path.project(car).along + reach + 2);
  }

  private steerTo(aim: Point) {
    const angle = Math.atan2(aim.x - this.car.x, this.car.z - aim.z) - this.car.heading;
    return clamp(Math.atan2(Math.sin(angle), Math.cos(angle)) * 3);
  }

  private pedals(speed: number, steer: number): Pedals {
    const more = clamp(speed - this.car.speed);
    return { steer, throttle: Math.max(0, more), brake: Math.max(0, -more) };
  }

  private driver(turn: Turn, toBox: number, inCurve: boolean): Driver {
    const side: Side = inCurve ? 0 : TURN_SIDE[turn];
    const signal = this.exam.isPullingOver ? 1 : toBox < 40 ? side : 0;
    return {
      signal: this.habits.signal ? signal : 0,
      look: this.habits.look && toBox < 15 ? side : 0,
      mirror: this.habits.mirror && (this.exam.isPullingOver || (!!side && toBox < 40)),
      lights: this.habits.equipment && needsLights(this.conditions),
      wipers: this.habits.equipment && needsWipers(this.conditions),
    };
  }
}

/** Lets the robot drive until the exam ends. */
export function driveExam(
  exam: Exam, habits: Partial<Habits> = {}, traffic?: Traffic, pedestrians?: Pedestrians, conditions = CLEAR_DAY, seconds = 600,
  town: Town = PRACTICE_TOWN,
) {
  const robot = new Robot(exam, { ...CAREFUL, ...habits }, traffic, pedestrians, conditions, town);
  for (let t = 0; t < seconds && !exam.finished; t += DT) robot.step();
  return exam;
}
