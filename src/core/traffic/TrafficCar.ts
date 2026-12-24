import { CAR_MODELS, type CarModel, type Size, type Vehicle } from '../car';
import { arms, BOX, control, curve, DIRS, lanePoint, limitAt, SPACING, turnDir, type Dir } from '../town';
import type { Permission } from './enter';
import { obstacleAhead } from './gap';
import { Path, type Pose } from './path';
import type { Approach, Quarter } from './priority';

const STRAIGHT = SPACING - 2 * BOX;
const COMFORT = 2.5;
/** For a light that changes, a car brakes harder than usual. */
const FOR_YELLOW = 3.5;
const HARDEST = 7;
const CURVE_SPEED = 4.5;
/** Metres between the bumper and the junction or zebra when waiting. */
const LINE = 1.2;
const STANDING_GAP = 2;
const FOLLOW_SECONDS = 1.3;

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
  readonly size: Size;

  private inCurve = false;
  private going = false;
  private stopped = false;
  private turn: Quarter = 0;
  private road: Path;
  private way: Path;
  /** The road after the junction; chooseTurn sets it. */
  private next!: Path;

  /** The car starts `s` metres after the junction before (i, j). */
  constructor(
    readonly model: CarModel,
    private i: number, private j: number, private dir: Dir, private s: number,
    private care: number, private random: () => number,
  ) {
    this.size = CAR_MODELS[model];
    this.road = this.straight();
    this.way = this.chooseTurn();
    this.place();
  }

  get approach(): Approach {
    const rest = this.road.length - this.s - this.size.length / 2;
    return {
      i: this.i, j: this.j, heading: this.dir, turn: this.turn,
      distance: this.inCurve ? 0 : Math.max(0, rest), speed: this.speed, length: this.size.length,
      entered: this.inCurve || this.going,
    };
  }

  /** -1 left, 0 none, 1 right */
  get signal() {
    const show = this.inCurve || this.road.length - this.s < 35;
    if (!show || control(this.i, this.j, this.dir) === 'bend') return 0;
    return this.turn === 1 ? 1 : this.turn === 3 ? -1 : 0;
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
    const change = Math.max(-HARDEST * dt, Math.min(2.2 * dt, wanted - this.speed));
    this.braking = change < -0.3 * dt || (this.speed < 0.2 && wanted < 0.5);
    this.speed = Math.max(0, this.speed + change);
    this.waited = this.isWaitingAtLine ? this.waited + dt : 0;

    this.s += this.speed * dt;
    this.changePath();
    this.place();
  }

  private roadSpeed() {
    const cruise = (limitAt(this.x, this.z) / 3.6) * this.care;
    if (this.inCurve) return this.turn ? CURVE_SPEED : cruise;
    return this.turn ? Math.min(cruise, before(this.road.length - this.s, CURVE_SPEED)) : cruise;
  }

  private junctionSpeed(ask: () => Permission, notGreen: boolean) {
    if (this.inCurve) return Infinity;
    const { distance } = this.approach;
    const toLine = distance - LINE;
    const rule = control(this.i, this.j, this.dir);
    if (this.speed < 0.15 && toLine < 1) this.stopped = true;
    const mustStop = rule === 'stop' && !this.stopped;
    // The last moment for a comfortable stop is the moment to decide.
    const decide = toLine < (this.speed * this.speed) / (2 * COMFORT) + 1.5;
    // A car that was held up decides again, and one that can still stop does so when the light changes.
    const canStop = distance > (this.speed * this.speed) / (2 * FOR_YELLOW) + 0.2;
    if (this.going && (!decide || (notGreen && canStop))) this.going = false;
    if (this.going) return Infinity;
    if (decide && !mustStop) {
      const permission = rule === 'bend' ? 'go' : ask();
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
    return Math.min(before(free, obstacle.speed), Math.max(0, free) / FOLLOW_SECONDS);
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
      this.dir = turnDir(this.dir, this.turn);
      this.i += DIRS[this.dir].x;
      this.j += DIRS[this.dir].z;
      this.inCurve = this.going = this.stopped = false;
      this.road = this.straight();
      this.way = this.chooseTurn();
    }
  }

  private place() {
    Object.assign(this, this.ahead(0));
  }

  private straight() {
    const { i, j, dir } = this;
    return new Path([lanePoint(i, j, dir, -BOX - STRAIGHT), lanePoint(i, j, dir, -BOX)]);
  }

  private chooseTurn() {
    const { i, j, dir } = this;
    const open = arms(i, j).filter((d) => d !== turnDir(dir, 2));
    const exit = open[Math.floor(this.random() * open.length)];
    this.turn = turnDir(exit, -dir);
    this.next = new Path([lanePoint(i, j, exit, BOX), lanePoint(i, j, exit, BOX + STRAIGHT)]);
    return new Path(curve(i, j, dir, exit));
  }
}
