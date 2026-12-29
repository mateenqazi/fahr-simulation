import { CAR, stepCar, type CarState, type Pedals } from '../../src/core/car';
import { CLEAR_DAY, gripOf, needsLights, needsWipers } from '../../src/core/conditions';
import { startIn, TURN_SIDE, type Driver, type Exam, type Side } from '../../src/core/exam';
import { isNoStopping } from '../../src/core/exam/checks/pullOver';
import { busLaneOf, curve, exitsByLane, exitsOf, laneAt, laneInto, lanePath, lanePoint, lanesFor, lightState, mayStopAtKerb, Path, PRACTICE_TOWN, ringWay, type RingWay, turnInto, type LaneNumber, type Link, type Point, type Town, type Turn, lightAhead, metresOnRoad,
} from '../../src/core/town';
import type { Pedestrians } from '../../src/core/pedestrians';
import { detourAt, RAMP, type Hazards } from '../../src/core/hazards';
import { approachOn, laneIsFree, mayEnter, obstacleAhead, wayThrough, type Traffic } from '../../src/core/traffic';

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
  /** Waits for a gap before changing the lane */
  gap: boolean;
}

/** A test that ends after a few minutes */
export const SHORT = { minutes: 3 };

/** A driver who does nothing besides driving. */
export const QUIET: Driver = { signal: 0, look: 0, mirror: false, lights: false, wipers: false };
const CAREFUL: Habits = { signal: true, look: true, stop: true, lights: true, giveWay: true, distance: true, zebra: true, mirror: true, equipment: true, gap: true };

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/** Drives with the same steering and pedals as a person and follows the examiner. */
class Robot {
  readonly car: CarState;
  /** The road on which the car is; in a junction, the road after it */
  private link: Link;
  private path: Point[] = [];
  /** The way through the roundabout in which the car is, and the metres on it at which something has to be done */
  private ring: RingWay | null = null;
  private halted = false;
  /** The lane in which the car is or to which it goes, and its present distance to the centre line */
  private lane: LaneNumber = 0;
  private right: number;
  /** A change of the lane: to which one, and for how many seconds */
  private change: { to: LaneNumber; side: -1 | 1; time: number } | null = null;
  private stopAt: number | null = null;
  private waited = 0;
  private going = false;
  /** Lines through the junctions, with their bends */
  private readonly curves = new Map<string, Path>();

  constructor(
    private exam: Exam, private habits: Habits, private traffic?: Traffic, private pedestrians?: Pedestrians,
    private conditions = CLEAR_DAY, private town: Town = PRACTICE_TOWN,
    /** With them, the robot drives around obstacles and stays behind cyclists. */
    private hazards?: Hazards,
  ) {
    const start = exam.startSpot;
    this.car = startIn(town, start);
    this.link = start.link;
    this.lane = laneAt(this.link, this.link.path.project(start).right);
    this.right = this.link.lanes[this.lane];
  }

  step() {
    const exit = this.nextExit();
    const turn = this.turnTo(exit);
    const toBox = this.distanceToBox();
    const inCurve = this.path.length > 0;
    this.changeLane(toBox, inCurve);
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
    this.pedestrians?.follow(this.car);
    this.pedestrians?.update(DT, [...(this.traffic?.cars ?? []), this.car], this.exam.time);
    this.exam.update(DT, this.car, driver, { cars: this.traffic?.cars, pedestrians: this.pedestrians });
    this.goBack();
  }

  /** The examiner wants to see something again: the car goes back. */
  private goBack() {
    const { restart } = this.exam;
    if (!restart) return;
    Object.assign(this.car, startIn(this.town, restart));
    this.link = restart.link;
    this.path = [];
    this.change = this.stopAt = null;
    this.going = this.halted = false;
    this.lane = laneAt(this.link, this.link.path.project(restart).right);
    this.right = this.link.lanes[this.lane];
    this.exam.afterRestart();
  }

  /** The way ahead: the rest of the curve or lane, then through the next junction. */
  private way(exit: Link) {
    const { link } = this;
    const points: Point[] = [{ x: this.car.x, z: this.car.z }];
    const go = (on: Link, into: LaneNumber) => {
      for (let s = 2; s < 40; s += 2) points.push(lanePoint(on, on.from.reach + s, into));
    };
    if (this.path.length) {
      points.push(...this.path);
      go(link, this.lane);
    } else {
      const end = link.path.length - link.to.reach;
      for (let s = link.path.project(this.car).along + 1; s < end; s += 2) points.push(this.besideObstacles(s));
      points.push(...curve(link, exit, this.lane));
      go(exit, laneInto(link, this.lane, exit));
    }
    return new Path(points);
  }

  /** Metres to the left of the usual line, to get around an obstacle */
  private detour(along: number) {
    return Math.min(0, ...(this.hazards?.obstructions.of(this.link) ?? []).map((o) => detourAt(o, along, CAR.width)));
  }

  /** Waits before an obstacle in the own lane while somebody comes, and passes it slowly. */
  private speedAtObstacle(inCurve: boolean) {
    const { link, car } = this;
    if (!this.hazards || inCurve) return Infinity;
    const along = link.path.project(car).along;
    const o = this.hazards.obstructions.of(link).find((x) => along < x.to + 4);
    if (!o) return Infinity;
    const before = o.from - RAMP - 6 - along;
    const slow = Math.sqrt(36 + 5 * Math.max(0, before));
    const comes = (this.traffic?.cars ?? []).some((c) => {
      const at = link.path.project(c);
      return c.model !== 'cyclist' && Math.abs(at.right) < link.road.half + 1 && Math.cos(c.heading - car.heading) < -0.5 && at.along > along && at.along < o.to + 90;
    });
    return comes && before > -2 ? Math.min(slow, Math.sqrt(5 * Math.max(0, before))) : slow;
  }

  /** The robot never overtakes a cyclist, because there is seldom room for one and a half metres. */
  private speedBehindCyclist() {
    if (!this.hazards) return Infinity;
    const [sin, cos] = [Math.sin(this.car.heading), Math.cos(this.car.heading)];
    let speed = Infinity;
    for (const c of this.traffic?.cars ?? []) {
      if (c.model !== 'cyclist' || Math.cos(c.heading - this.car.heading) < 0.7) continue;
      const [dx, dz] = [c.x - this.car.x, c.z - this.car.z];
      const [ahead, right] = [dx * sin - dz * cos, dx * cos + dz * sin];
      if (ahead > 0 && ahead < 45 && right > -1 && right < 5) speed = Math.min(speed, Math.sqrt(c.speed ** 2 + 5 * Math.max(0, ahead - 9)), Math.max(0, ahead - 5));
    }
    return speed;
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
    if (this.link.arrival.control === 'bend' && this.link.lanes.length <= exit.lanes.length) return false;
    const me = { ...approachOn(this.link, this.car, 0, toBox)!, exit, turn, lane: this.lane, into: laneInto(this.link, this.lane, exit), way: wayThrough(this.link, exit, this.lane) };
    const cars = this.traffic.cars;
    const permission = mayEnter(me, cars.map((c) => c.approach), cars, this.exam.time, this.waited);
    if (permission === 'closed') this.waited = 0;
    this.going = permission === 'go';
    return !this.going;
  }

  /** Which way? If the lane does not fit any more, the car goes where the lane leads. */
  private nextExit() {
    const exits = exitsByLane(this.link)[this.lane];
    const { plan } = this.exam;
    if (plan?.link === this.link && exits.includes(plan.exit)) return plan.exit;
    return exits.find((e) => this.turnTo(e) === 'straight') ?? exits[0] ?? exitsOf(this.link)[0];
  }

  private turnTo(exit: Link): Turn {
    return turnInto(this.link, exit);
  }

  /** Mirror, signal, shoulder, and only then to the other lane, if it is free */
  private changeLane(toBox: number, inCurve: boolean) {
    const { link, lane, exam } = this;
    if (exam.isPullingOver && !inCurve && lane === 0 && !this.change && this.stopAt === null && mayStopAtKerb(link)) {
      // Look ahead for a clear stretch of kerb and allow time to steer and brake.
      const here = link.path.project(this.car).along;
      const parked = this.town.parkedOn(link.road).map((p) => link.path.project(p)).filter((p) => p.right > 0);
      for (let s = here + Math.max(18, this.car.speed ** 2 / 5 + 3); s < link.path.length - link.to.reach - 9; s += 2) {
        const spot = link.path.beside(s, link.road.half - CAR.width / 2 - 0.35);
        if ([...this.town.walkwaysNear(spot, 12)].some((c) => Math.hypot(c.x - spot.x, c.z - spot.z) < 12)) continue;
        if (parked.some((p) => p.along > s - 19 && p.along < s + 6)) continue;
        if (link.path.bends.some((b) => b.at > s - 17 && b.at < s + 6 && b.radius < 60)) continue;
        if (isNoStopping(this.town, link, s)) continue;
        this.stopAt = s;
        break;
      }
    }
    const pullingIn = this.stopAt !== null && this.stopAt - link.path.project(this.car).along <= 17;
    const target = pullingIn ? link.road.half - CAR.width / 2 - 0.35 : link.lanes[lane];
    this.right += clamp((target - this.right) / 0.02) * Math.min(1.3 * DT, Math.abs(target - this.right));
    if (this.change && this.change.to === lane) {
      if (Math.abs(target - this.right) < 0.2) this.change = null;
      return;
    }
    const { plan } = exam;
    const wanted = inCurve || link.lanes.length < 2 ? [] : exam.isPullingOver ? (mayStopAtKerb(link) ? [0] : []) : plan?.announced && plan.link === link ? lanesFor(link, plan.exit) : [];
    if (!wanted.length || wanted.includes(lane) || toBox < (busLaneOf(link) ? 8 : 30)) {
      this.change = null;
      return;
    }
    this.change ??= { to: wanted[0], side: wanted[0] < lane ? 1 : -1, time: 0 };
    this.change.time += DT;
    // A bus lane is crossed only where its line is broken.
    const bus = busLaneOf(link);
    if (bus && wanted[0] === 0 && link.path.project(this.car).along < bus.open) return;
    const isReady = this.change.time > 2 && (!this.habits.look || (this.change.time - 2) % 2.5 < 1);
    if (isReady && (!this.habits.gap || laneIsFree(this.car, link, wanted[0], this.traffic?.cars ?? [], 3))) this.lane = wanted[0];
  }

  private distanceToBox() {
    const { path, to } = this.link;
    return path.length - path.project(this.car).along - to.reach - CAR.length / 2;
  }

  private wantedSpeed(exit: Link, turn: Turn, toBox: number, inCurve: boolean) {
    let speed = (this.town.network.limitAt(this.car) - 4) / 3.6;
    const slowTo = (v: number, distance: number) => {
      speed = Math.min(speed, Math.sqrt(v * v + 5 * Math.max(0, distance)));
    };
    if (this.stopAt !== null) {
      const remaining = this.stopAt - this.link.path.project(this.car).along;
      slowTo(3, remaining - 17);
      slowTo(0, remaining);
    }
    if (inCurve || turn !== 'straight' || this.link.to.round) slowTo(4, inCurve ? 0 : toBox);
    const { link } = this;
    const toLane = link.from.reach - link.path.project(this.car).along;
    const bends = [
      ...lanePath(link, this.lane).bends.map(({ at, radius }) => ({ far: toLane + at, radius })),
      ...this.through(link, exit).bends.map(({ at, radius }) => ({ far: toBox + at, radius })),
    ];
    for (const { far, radius } of bends) if (far > -4) slowTo(Math.max(4, Math.sqrt(2 * radius)), far);
    if (!inCurve && toBox > 0) {
      const closed = this.mustWait(toBox);
      if (closed || this.mustGiveWay(toBox, exit, turn)) slowTo(0, toBox - 2);
    }
    // Lights along the road, also when nobody walks there
    const ahead = this.habits.lights ? lightAhead(this.car, this.town.fords, this.exam.time, CAR.length, (ford) => metresOnRoad(ford, this.car)?.metres ?? null, 90) : null;
    if (ahead && ahead.light !== 'green' && ahead.distance > this.car.speed ** 2 / 14) slowTo(0, ahead.distance - 1);
    const toZebra = this.habits.zebra ? this.pedestrians?.distanceToStop({ ...this.car, onto: this.onto(exit, toBox, inCurve) }) : undefined;
    if (toZebra !== undefined && toZebra > this.car.speed ** 2 / 14) slowTo(0, toZebra - 1.5);
    const bus = busLaneOf(link);
    if (bus && this.change?.to === 0) slowTo(7, bus.open - link.path.project(this.car).along);
    // Behind a car that is in the way, there is a gap.
    if (this.change && this.change.time > 5 && this.change.to !== this.lane) speed = Math.min(speed, 6);
    return Math.min(speed, this.speedBehind(exit), this.speedAtObstacle(inCurve), this.speedBehindCyclist());
  }

  /** The road into which the car goes, and the metres to it: a careful driver looks at the crossing there before turning. */
  private onto(exit: Link, toBox: number, inCurve: boolean) {
    if (inCurve) {
      let metres = 0;
      let last: Point = this.car;
      for (const p of this.path) {
        metres += Math.hypot(p.x - last.x, p.z - last.z);
        last = p;
      }
      return { link: this.link, metres };
    }
    return toBox < 30 ? { link: exit, metres: toBox + CAR.length / 2 + this.through(this.link, exit).length } : undefined;
  }

  private through(link: Link, exit: Link) {
    const key = `${link.id}.${this.lane}>${exit.id}`;
    const path = this.curves.get(key) ?? new Path(curve(link, exit, this.lane));
    this.curves.set(key, path);
    return path;
  }

  private mustWait(toBox: number) {
    const { arrival } = this.link;
    const rule = arrival.control;
    if (rule === 'light') return this.habits.lights && lightState(arrival, this.exam.time) !== 'green';
    if (rule !== 'stop' || !this.habits.stop || this.halted) return false;
    this.halted = this.car.speed === 0 && toBox < 2.5;
    return true;
  }

  private enterJunction(exit: Link) {
    this.going = false;
    this.halted = false;
    this.path = curve(this.link, exit, this.lane);
    this.ring = this.link.to.round ? ringWay(this.link, exit, this.lane) : null;
    this.lane = laneInto(this.link, this.lane, exit);
    this.stopAt = null;
    this.link = exit;
    this.right = exit.lanes[this.lane];
    this.change = null;
  }

  /** The point to steer to, a little ahead of the car. */
  private aim() {
    const { car, path, link } = this;
    const reach = 3 + car.speed * 0.35;
    while (path.length && Math.hypot(path[0].x - car.x, path[0].z - car.z) < reach) path.shift();
    return path.length ? path[0] : this.besideObstacles(link.path.project(car).along + reach + 2);
  }

  private besideObstacles(along: number) {
    return this.link.path.beside(along, this.right + this.detour(along));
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
    // In a roundabout: nothing on the way in, and everything to the right before leaving it
    const along = this.ring ? this.ring.way.project(this.car).along : 0;
    if (this.ring && along > this.ring.way.length - 1) this.ring = null;
    const leaves = !!this.ring && along > this.ring.signal;
    const enters = !inCurve && !!this.link.to.round;
    const side: Side = leaves ? 1 : inCurve || this.ring || enters ? 0 : TURN_SIDE[turn];
    const signal = this.change && this.change.time > 0.6 ? this.change.side : this.stopAt !== null ? 1 : toBox < 40 || leaves ? side : 0;
    const { change } = this;
    const looks = !!change && change.to !== this.lane && change.time > 1.4 && (change.time - 1.4) % 2.5 < 0.6;
    // At a long red light renew the mirror check before looking over the shoulder again.
    const needsMirror = this.habits.mirror && side && !(leaves
      ? this.exam.junction.roundabout.isReady(this.exam.time)
      : this.exam.junction.observation.isReady(this.exam.time, side)).mirror;
    const look = !this.habits.look ? 0 : looks ? change!.side : (toBox < 15 || leaves) && !needsMirror ? side : 0;
    return {
      signal: this.habits.signal ? signal : 0,
      look,
      mirror: !look && this.habits.mirror && ((!!change && change.time < 0.6) || this.exam.isPullingOver || (!!side && (toBox < 40 || leaves))),
      lights: this.habits.equipment && needsLights(this.conditions),
      wipers: this.habits.equipment && needsWipers(this.conditions),
    };
  }
}

/** Lets the robot drive until the exam ends. */
export function driveExam(
  exam: Exam, habits: Partial<Habits> = {}, traffic?: Traffic, pedestrians?: Pedestrians, conditions = CLEAR_DAY, seconds = 600,
  town: Town = PRACTICE_TOWN, hazards?: Hazards,
) {
  const robot = new Robot(exam, { ...CAREFUL, ...habits }, traffic, pedestrians, conditions, town, hazards);
  for (let t = 0; t < seconds && !exam.finished; t += DT) robot.step();
  return exam;
}
