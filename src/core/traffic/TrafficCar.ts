import { CAR_MODELS, type CarModel, type ModelSize, type Vehicle } from '../car';
import { angleBetween, curve, exitsByLane, laneInto, lanePath, Path, turnInto, type LaneNumber, type Link, type Network, type Pose, type Turn } from '../town';
import type { Permission } from './enter';
import { obstacleAhead } from './gap';
import { wayThrough, type Approach } from './priority';

const COMFORT = 2.5;
/** For a light that changes, a car brakes harder than usual. */
const FOR_YELLOW = 3.5;
const HARDEST = 7;
const CURVE_SPEED = 4.5;
/** How hard the passengers are pushed to the side in a bend, in m/s² */
const SIDEWAYS = 2.2;
/** Metres between the bumper and the junction or zebra when waiting. */
const LINE = 1.2;
const STANDING_GAP = 2;
const FOLLOW_SECONDS = 1.3;
/** How fast a driver turns the front wheels, in radians per second */
const STEER_SPEED = 0.7;

/** The speed from which a car can come down to `speed` within `distance` metres. */
const before = (distance: number, speed = 0) => Math.sqrt(speed * speed + 2 * COMFORT * Math.max(0, distance));

/** A car that drives by itself. It follows its lane and picks a new way at each junction. */
export class TrafficCar implements Vehicle {
  x = 0;
  z = 0;
  heading = 0;
  speed = 0;
  braking = false;
  waited = 0;
  /** Angle of the front wheels in radians, to the right */
  steer = 0;
  readonly size: ModelSize;

  private inCurve = false;
  private going = false;
  private stopped = false;
  private turn: Turn = 'straight';
  private road: Path;
  private way: Path;
  /** The road after the junction; chooseTurn sets it. */
  private next!: Path;
  private exit!: Link;
  private into: LaneNumber = 0;

  /** The car starts `s` metres after the last junction before the end of `link`. */
  constructor(
    readonly model: CarModel, private readonly network: Network,
    private link: Link, private s: number,
    private care: number, private random: () => number, private grip = 1, private lane: LaneNumber = 0,
  ) {
    this.size = CAR_MODELS[model];
    this.road = lanePath(link, lane);
    this.way = this.chooseTurn();
    this.place();
  }

  get approach(): Approach {
    const rest = this.road.length - this.s - this.size.length / 2;
    return {
      arrival: this.link.arrival, exit: this.exit, turn: this.turn, lane: this.lane, into: this.into, way: wayThrough(this.link, this.exit, this.lane),
      distance: this.inCurve ? 0 : Math.max(0, rest), speed: this.speed, length: this.size.length,
      entered: this.inCurve || this.going,
    };
  }

  get onto() {
    return { link: this.exit, metres: this.way.length - this.s + (this.inCurve ? 0 : this.road.length) };
  }

  /** -1 left, 0 none, 1 right */
  get signal() {
    const show = this.inCurve || this.road.length - this.s < 35;
    if (!show || this.link.arrival.control === 'bend') return 0;
    return this.turn === 'right' ? 1 : this.turn === 'left' ? -1 : 0;
  }

  get isWaitingAtLine() {
    return this.speed < 0.2 && !this.inCurve && this.approach.distance < LINE + 2;
  }

  get isInJunction() {
    return this.inCurve;
  }

  /** The part of its way through the junction that is still to come after `seconds`. */
  wayAfter(seconds: number): Pose[] {
    const points: Pose[] = [];
    const end = this.way.length - (this.inCurve ? this.s : this.s - this.road.length);
    for (let m = this.speed * seconds; m <= end; m++) points.push(this.ahead(m));
    return points;
  }

  /** The place after a number of metres on its way. */
  readonly ahead = (metres: number): Pose => {
    const s = this.s + metres;
    if (this.inCurve) return s <= this.way.length ? this.way.pose(s) : this.next.pose(s - this.way.length);
    if (s <= this.road.length) return this.road.pose(s);
    const inWay = s - this.road.length;
    return inWay <= this.way.length ? this.way.pose(inWay) : this.next.pose(inWay - this.way.length);
  };

  /** `mustStop` means that the light at the next junction is not green. */
  update(dt: number, others: Vehicle[], ask: () => Permission, toZebra: number, mustStop: boolean) {
    const wanted = Math.min(this.roadSpeed(), this.junctionSpeed(ask, mustStop), this.trafficSpeed(others), this.zebraSpeed(toZebra));
    const change = Math.max(-HARDEST * this.grip * dt, Math.min(2.2 * dt, wanted - this.speed));
    this.braking = change < -0.3 * dt || (this.speed < 0.2 && wanted < 0.5);
    this.speed = Math.max(0, this.speed + change);
    this.waited = this.isWaitingAtLine ? this.waited + dt : 0;

    this.s += this.speed * dt;
    this.changePath();
    this.place();
    this.turnWheels(dt);
  }

  /** The front wheels follow the bend that lies between the two axles. A standing car does not steer. */
  private turnWheels(dt: number) {
    const { wheelbase } = this.size;
    const bend = angleBetween(this.ahead(-wheelbase / 2).heading, this.ahead(wheelbase / 2).heading);
    const most = STEER_SPEED * Math.min(1, this.speed) * dt;
    this.steer += Math.max(-most, Math.min(most, Math.atan(bend) - this.steer));
  }

  private roadSpeed() {
    // On a wet road, people drive a little slower.
    const free = (this.network.limitAt(this) / 3.6) * this.care * (0.75 + 0.25 * this.grip);
    const cruise = Math.min(free, this.bendSpeed());
    const slow = this.turn !== 'straight';
    if (this.inCurve) return slow ? CURVE_SPEED : cruise;
    return slow ? Math.min(cruise, before(this.road.length - this.s, CURVE_SPEED)) : cruise;
  }

  /** Slows down in time for bends in the road, and in junctions where the road goes on with a bend. */
  private bendSpeed() {
    let speed = Infinity;
    const look = (path: Path, start: number) => {
      for (const { at, radius } of path.bends)
        if (start + at > 0) speed = Math.min(speed, before(start + at, Math.sqrt(SIDEWAYS * this.grip * radius)));
    };
    const toWay = this.inCurve ? -this.s : this.road.length - this.s;
    if (!this.inCurve) look(this.road, -this.s);
    if (this.turn === 'straight') look(this.way, toWay);
    look(this.next, toWay + this.way.length);
    return speed;
  }

  private junctionSpeed(ask: () => Permission, notGreen: boolean) {
    if (this.inCurve) return Infinity;
    const { distance } = this.approach;
    const toLine = distance - LINE;
    const rule = this.link.arrival.control;
    if (this.speed < 0.15 && toLine < 1) this.stopped = true;
    const mustStop = rule === 'stop' && !this.stopped;
    // The last moment for a comfortable stop is the moment to decide.
    const decide = toLine < (this.speed * this.speed) / (2 * COMFORT) + 1.5;
    // A car that was held up decides again, and one that can still stop does so when the light changes.
    const canStop = distance > (this.speed * this.speed) / (2 * FOR_YELLOW) + 0.2;
    if (this.going && (!decide || (notGreen && canStop))) this.going = false;
    if (this.going) return Infinity;
    if (decide && !mustStop) {
      // In a bend nobody crosses, but two lanes may end in one.
      const permission = rule === 'bend' && this.link.lanes.length <= this.exit.lanes.length ? 'go' : ask();
      if (permission === 'closed') this.waited = 0;
      if (permission === 'go') {
        this.going = true;
        return Infinity;
      }
    }
    return before(toLine - 0.3);
  }

  private trafficSpeed(others: Vehicle[]) {
    const obstacle = obstacleAhead(this.ahead, others, this.size);
    if (!obstacle) return Infinity;
    const free = obstacle.gap - STANDING_GAP;
    return Math.min(before(free, obstacle.speed), (Math.max(0, free) / FOLLOW_SECONDS) * this.grip);
  }

  private zebraSpeed(distance: number) {
    // Somebody who comes too late for a safe stop waits at the kerb.
    if (distance < (this.speed * this.speed) / (2 * HARDEST)) return Infinity;
    return before(distance - LINE - 0.3);
  }

  private changePath() {
    if (!this.inCurve && this.s >= this.road.length) {
      this.s -= this.road.length;
      this.inCurve = true;
    }
    if (this.inCurve && this.s >= this.way.length + this.size.length / 2) {
      // The whole car is out of the junction: it is free for the next one.
      this.s -= this.way.length;
      this.link = this.exit;
      this.inCurve = this.going = this.stopped = false;
      this.lane = this.into;
      this.road = lanePath(this.link, this.lane);
      this.way = this.chooseTurn();
    }
  }

  private place() {
    Object.assign(this, this.ahead(0));
  }

  private chooseTurn() {
    const { link } = this;
    const open = exitsByLane(link)[this.lane];
    this.exit = open[Math.floor(this.random() * open.length)];
    this.turn = turnInto(link, this.exit);
    this.into = laneInto(link, this.lane, this.exit);
    this.next = lanePath(this.exit, this.into);
    return new Path(curve(link, this.exit, this.lane));
  }
}
