import { sizeOfModel, TRAM_PARTS, type ModelSize, type Vehicle, type VehicleModel } from '../car';
import { detourAt, RAMP, type Obstruction } from '../hazards/obstructions';
import { FREE_AT_STOP, tramExit, tramExits, tramStop, tramWay } from '../hazards/tram';
import type { Line } from '../transit/timetable';
import { angleBetween, busLaneOf, curve, exitsByLane, exitsOf, laneInto, lanePath, lanesFor, lightState, ringWay, paintedBand, Path, turnInto, type LaneNumber, type Link, type Network, type Pose, type Turn } from '../town';
import { paceOn } from '../town/roadTags';
import { CROWDS, pick, type Crowd } from './crowd';
import type { Permission } from './enter';
import { obstacleAhead, type Obstacle } from './gap';
import { laneIsFree, neighboursIn } from './laneGap';
import { holdingPoint, metresToStop, wayThrough, type Approach } from './priority';
import { MANNERS, type Manner } from './manners';
import { Shift } from './Shift';
import { hashOf } from '../car/models';
import { DOORS } from '../transit/doors';
import { StopVisit, type Exchange, type StopHost } from '../transit/StopVisit';

const COMFORT = 2.5;
/** For a light that changes, a car brakes harder than usual. */
const FOR_YELLOW = 3.5;
const HARDEST = 7;
/** Outside the town, 100 may be allowed. The other cars look less far ahead than that needs, so they stay slower, in km/h. */
const FASTEST = 70;
const CURVE_SPEED = 4.5;
/** How hard the passengers are pushed to the side in a bend, in m/s² */
const SIDEWAYS = 2.2;
/** Metres between the bumper and the junction or zebra when waiting. */
const LINE = 1.2;
const STANDING_GAP = 2;
/** In busy times, fewer people turn left: at each green, only one or two get through. */
const LEFT = 0.4;
/** Metres before the line of a roundabout at which a car looks for a gap */
const RING_FROM = 5;
const FOLLOW_SECONDS = 1.3;
/** m/s */
const WALKING_PACE = 1.8;
/** Seconds after which a tram at the line no longer waits for two lights that are never green one after the other */
const PATIENT = 60;
/** How fast a driver turns the front wheels, in radians per second */
const STEER_SPEED = 0.7;

/** Changing the lane on large streets */
const CHANGE = {
  /** Seconds of signalling before the car moves to the side, and after which it gives up */
  signal: 2, patience: 9,
  /** Seconds between two changes of the same car, and between two thoughts about it */
  pause: 8, think: 0.4,
  /** The change ends at least so many metres before the junction. */
  before: 22,
  /** On shorter roads, a car stays in its lane. */
  road: 90,
  /** So close to the junction in metres, a car does not leave the lane that it needs. */
  settled: 180,
  /** Metres that a car needs to drive around another one that stands */
  around: 13,
  /** Who stands farther than this before the junction, with nobody in front, does not wait for a light. */
  queue: 40,
  /** In bends with a smaller radius, nobody changes the lane. */
  radius: 80,
};
/** Making room for a person who signals into the lane of this car */
const LET_IN = {
  /** Only drivers with less haste do it; see `care`. */
  calm: 0.91,
  /** Seconds until a driver has seen the signal, and after which nobody waits any longer */
  notice: 0.7, patience: 9,
  /** Metres up to which a signal matters */
  near: 55,
  /** So much slower than the other car in m/s, and how softly the car brakes for it in m/s² */
  slower: 3, brake: 2,
};
/** Driving around a cyclist on a road with one lane for each direction */
const PASS = {
  /** Metres to the left of the usual line: the law wants 1.5 m between the car and the cyclist */
  aside: 1.7,
  /** The gap in metres in which a driver thinks about it, and the free metres before and behind the cyclist */
  near: 16, before: 5, behind: 7,
  /** Nobody drives faster than this in m/s beside a cyclist. */
  speed: 11,
  /** The metres that stay free to the next junction, and to somebody who comes from ahead */
  spare: 18, coming: 20,
  /** Two cyclists closer together than this are passed at once. */
  together: 14,
  radius: 80,
};
/** Crossing the bus lane for a right turn: m/s at which it begins, metres for it, and metres that stay free before the junction */
const INTO_BUS_LANE = { speed: 6.5, way: (speed: number) => 9 + speed * 1.7, before: 3 };
/** Metres for a change at this speed */
const wayAside = (speed: number) => Math.min(56, 18 + speed * 2.7);

/** A bus or tram that leaves its stop */
const LEAVE = {
  /** Seconds for which a bus signals before it moves, and after which it relies on the duty of the others to wait (section 20 (5) StVO) */
  signal: 2, claims: 8,
  /** Metres in front of the line from which the driver waits at the stop until the light is green, and the most seconds */
  light: 25, patience: 150,
  /** Free metres before somebody who crosses the road ahead */
  people: 5,
};
/** Metres before a stop from which a bus shows its hazard lights, where it has to: section 20 (3) StVO */
const WARNS_FROM = 40;
/** Radians to the right from which a turn into a street with one lane is too tight for a bus of 12 m */
const TIGHT = 1.2;
/** People in a full vehicle. Rounded estimates for a 12 m bus and a 30 m tram, not the figures of a real type */
const CAPACITY = { bus: 70, tram: 170 };

/** A car that drives by itself. It follows its lane and picks a new way at each junction. */
export class TrafficCar implements Vehicle {
  x = 0;
  z = 0;
  heading = 0;
  speed = 0;
  braking = false;
  private impactBrake = 0;

  /** Transfer momentum along the lane, then brake. Rail vehicles stay on their timetable. */
  receiveImpact(closing: number, along: number) {
    if (this.isOnRails) return;
    const share = this.model === 'bus' ? 0.1 : 0.48;
    this.speed = Math.max(0, this.speed + Math.min(5, closing * share) * along);
    this.impactBrake = Math.min(3, 0.5 + closing * 0.2);
    this.braking = true;
  }
  waited = 0;
  /** Seconds at the line in front of the junction, whatever the reason was */
  stood = 0;
  /** Seconds in which it has let somebody go first at this junction, without having to */
  polite = 0;
  /** Angle of the front wheels in radians, to the right */
  steer = 0;
  readonly size: ModelSize;
  /** The traffic sets it when it chooses how the car looks. */
  isTaxi = false;
  /** Metres that the driver sees in this weather */
  sight = Infinity;

  /** A tram bends between its parts. */
  parts?: readonly Vehicle[];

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
  /** In a roundabout: metres on `way` from which the car signals */
  private signalAt = 0;

  /** Where the driver wants to go, if the car is not in the right lane for it, and the metres before the junction at which it changes */
  private wish: { exit: Link; from: number } | null = null;
  /** The lane for which the car already signals */
  private plan: { lane: LaneNumber; side: -1 | 1; time: number } | null = null;
  /** The movement into the lane of `road` */
  private shift: Shift | null = null;
  private front: Obstacle | null = null;
  /** Somebody stands in the way, not only in a queue. */
  private isBlocked = false;
  private untilThink = 0;
  /** Seconds since a person has begun to signal into this lane, and seconds of making room */
  private asked = 0;
  private waitedFor = 0;

  /** How this kind of vehicle drives */
  private readonly manner: Manner;
  /** Metres to the right of the lane, where a cyclist drives or a car makes way */
  private offset: number;
  /** An emergency vehicle with a siren is close. */
  makesWay = false;
  /** What happens at the stop where a bus or tram stands now, and the place of the next stop */
  visit: StopVisit | null = null;
  private busStop: number | null = null;
  /** Seconds for which a bus that wants to leave has signalled */
  private wantsOut = 0;
  /** People inside; the traffic sets it when the vehicle begins. */
  onBoard = 0;
  /** The line on which it runs; null where no timetable is known */
  service: Line | null = null;
  /** The number of this road on the way of the line; -1 when the vehicle has lost it */
  private onLine = -1;
  /** Finds the people whom the driver can see at a stop. Without it, only their number counts. */
  welcome: ((car: TrafficCar, visit: StopVisit) => StopHost | null) | null = null;
  /** Seconds since a bus has left its stop */
  private leaving = Infinity;
  /** What blocks a part of this road; the traffic sets it. */
  obstructionsOf: (link: Link) => readonly Obstruction[] = () => [];
  /** Where a bus stops on a road, as metres behind the junction before; null where no real stops are known */
  private busPlacesOf: (link: Link) => readonly number[] | null = () => null;
  /** Roads that an emergency vehicle prefers */
  goal: ReadonlySet<Link> | null = null;
  /** How much the driver would like to drive into a road; without it, all are the same. The traffic sets it in busy times. */
  attraction: ((link: Link) => number) | null = null;
  /** How people drive at this time of the day; the traffic sets it. */
  crowd: Pick<Crowd, 'gap' | 'haste' | 'gathers'> = CROWDS.normal;
  private waitedAtNarrow = 0;
  /** The cyclist beside whom this car drives */
  private passing: Vehicle | null = null;
  /** The car waits inside the junction to turn left; so many metres into it. */
  private holdAt: number | null = null;
  private heldFor = 0;

  /** The car starts `s` metres after the last junction before the end of `link`. */
  constructor(
    readonly model: VehicleModel, private readonly network: Network,
    private link: Link, private s: number,
    private care: number, private random: () => number, private grip = 1, private lane: LaneNumber = 0,
  ) {
    this.size = sizeOfModel(model);
    this.manner = MANNERS[model] ?? {};
    this.offset = this.sideWay();
    this.road = lanePath(link, lane);
    if (model === 'tram') this.busStop = this.chooseStop();
    this.way = this.chooseTurn();
    this.wish = this.chooseWish();
    this.place();
  }

  get approach(): Approach {
    const rest = this.road.length - this.s - this.size.length / 2;
    return {
      arrival: this.link.arrival, exit: this.exit, turn: this.turn, lane: this.lane, into: this.into, way: wayThrough(this.link, this.exit, this.lane, this.into),
      place: { x: this.x, z: this.z }, distance: this.inCurve ? 0 : Math.max(0, rest), speed: this.speed, length: this.size.length, grip: this.grip,
      entered: this.inCurve || this.going,
      ...(this.holdAt === null ? {} : { halt: Math.min(this.holdAt - 0.01, Math.max(0, this.intoJunction) + metresToStop(this.speed, this.grip)) }),
    };
  }

  /** Metres from the edge of the junction to the front bumper; negative before it */
  private get intoJunction() {
    return this.s + this.size.length / 2 - (this.inCurve ? 0 : this.road.length);
  }

  /** Has it driven into the junction to turn left, and waits there for the oncoming cars? */
  get isHolding() {
    return this.holdAt !== null;
  }

  /** So many metres into the junction, or null */
  get holdsAt() {
    return this.holdAt;
  }

  /** Seconds that it stands there */
  get held() {
    return this.heldFor;
  }

  /** Is it a bus that stands at its stop? */
  get isAtStop() {
    return this.model === 'bus' && this.isServing;
  }

  /** Does a bus or tram stand at its stop, with people getting off and on? */
  get isServing() {
    return !!this.visit && this.speed < 0.1;
  }

  /** The doors of a bus are shut and it signals to the left: others have to let it go. */
  get wantsToLeave() {
    return this.model === 'bus' && this.wantsOut > 0;
  }

  get capacity() {
    return this.model === 'bus' || this.model === 'tram' ? CAPACITY[this.model] : 0;
  }

  /** Metres to the stop that comes next on this road, or null */
  get toStop() {
    return this.busStop === null || this.inCurve ? null : this.busStop - this.s;
  }

  get hasHazardLights() {
    // Only at some stops, chosen by the authority, a bus has to do so. Which ones is not in the map. Estimated: where it blocks the only lane of a road with 50 or more.
    if (this.impactBrake > 0) return true;
    if (this.model !== 'bus' || this.link.lanes.length > 1 || this.link.road.limit < 50) return false;
    // To leave, it shows the normal signal to the left.
    return this.isAtStop ? !this.wantsToLeave : this.toStop !== null && this.toStop < WARNS_FROM;
  }

  get isOnRails() {
    return this.model === 'tram';
  }

  /** Metres of rails that a tram still has before it */
  get railsLeft() {
    return this.inCurve ? tramWay(this.exit) : tramWay(this.link) - this.s;
  }

  /** Seconds that a tram has stood where its rails end */
  atEnd = 0;

  /** People get on and off this tram over the lane beside it, because its stop has no platform. */
  get boardsFromRoad() {
    return this.isOnRails && this.isServing && this.visit!.phase !== 'ready' && tramStop(this.link)?.side?.boarding === 'carriageway';
  }

  /**
   * Behind this junction, a short road may end at the next light before the whole tram has left the first one. Then the tram
   * starts only if that light will be green, too. After `PATIENT` seconds it drives anyway.
   */
  clearsNext(time: number) {
    const { exit, next, way, speed } = this;
    if (!this.isOnRails || this.inCurve || next.length > this.size.length + 2 * LINE || exit.arrival.control !== 'light' || this.stood > PATIENT) return true;
    const metres = this.approach.distance + way.length + next.length;
    const fast = Math.max(speed, Math.min(this.turn === 'straight' ? this.freeSpeed() : CURVE_SPEED, this.freeSpeed()));
    const starting = Math.min(metres, (fast ** 2 - speed ** 2) / 4.4);
    const seconds = (Math.sqrt(speed ** 2 + 4.4 * starting) - speed) / 2.2 + (metres - starting) / fast;
    return [0, 1.5].every((late) => lightState(exit.arrival, time + seconds + late) === 'green');
  }

  get hasSiren() {
    return !!this.manner.siren;
  }

  /** The one in front for whom this car has to wait */
  get waitsBehind(): Vehicle | null {
    return this.front && this.front.gap < 9 ? this.front.vehicle : null;
  }

  /** Prefers these roads from the next junction on. */
  follow(goal: ReadonlySet<Link>) {
    this.goal = goal;
    this.way = this.chooseTurn();
  }

  /** From now on, a bus stops at these places, and prefers the streets that have some, as a real line does. */
  serve(placesOf: (link: Link) => readonly number[] | null) {
    this.busPlacesOf = placesOf;
    this.busStop = this.chooseStop();
    this.way = this.chooseTurn();
  }

  /**
   * Runs on this line from now on. It takes the streets of the line, and stops only at its stops: `placesOf` gives them for a road, as metres
   * behind the junction before.
   */
  runOn(line: Line, placesOf: (link: Link) => readonly number[]) {
    this.service = line;
    this.onLine = line.order.get(this.link) ?? -1;
    this.busPlacesOf = placesOf;
    this.busStop = this.chooseStop();
    this.way = this.chooseTurn();
    this.wish = this.chooseWish();
  }

  /** Is it still on the streets of its line? */
  get keepsToLine() {
    return !!this.service && this.onLine >= 0;
  }

  /** The next road of the line; undefined at its end, without a line, or away from it */
  private get nextOnLine(): Link | undefined {
    return this.keepsToLine ? this.service!.links[this.onLine + 1] : undefined;
  }

  get here() {
    return { link: this.link, inJunction: this.inCurve };
  }

  /** May it drive along in the bus lane of this road? Bicycles always keep to the right, also where the sign does not name them. */
  private usesBusLane(link: Link) {
    return this.model === 'bus' || !!this.manner.siren || !!this.manner.slim || (this.isTaxi && !!busLaneOf(link)?.taxi);
  }

  /** Is it at the end of a bus lane, where cars may cross the line? */
  private get mayCross() {
    const lane = busLaneOf(this.link);
    return !!lane && this.s + this.link.from.reach >= lane.open;
  }

  /** Metres for a change of the lane that begins now */
  private get aside() {
    return this.mayCross ? INTO_BUS_LANE.way(this.speed) : wayAside(this.speed);
  }

  /** The usual distance to the middle of the lane */
  private sideWay() {
    const { side = 0, betweenLanes, onCycleLane } = this.manner;
    const band = onCycleLane && paintedBand(this.link);
    if (band) return (band.from + band.to) / 2 - this.link.lanes[this.lane];
    if (!betweenLanes) return this.link.road.oneway ? side * 0.7 : side;
    // An emergency vehicle drives where the others make room.
    if (this.link.road.oneway) return this.link.lanes.length > 1 ? -this.link.lanes[this.lane] : 0;
    return (this.link.lanes.length > 1 ? (this.link.lanes[0] + this.link.lanes[1]) / 2 : 0) - this.link.lanes[this.lane];
  }

  get onto() {
    return { link: this.exit, metres: this.way.length - this.s + (this.inCurve ? 0 : this.road.length) };
  }

  /** -1 left, 0 none, 1 right */
  get signal() {
    const { plan, shift } = this;
    if (this.model === 'tram') return 0;
    if (this.wantsToLeave) return -1;
    if (this.busStop !== null && this.busStop - this.s < 30) return 1;
    if (this.leaving < 4) return -1;
    if (plan) return plan.side;
    if (shift && shift.share(this.s) < 0.85) return shift.side;
    // In a roundabout, one signals only before leaving it.
    if (this.link.to.round) return this.inCurve && this.s > this.signalAt ? 1 : 0;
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
    const pose = this.onLane(metres);
    const right = this.offset + this.detour(this.s + metres);
    return right ? { x: pose.x + Math.cos(pose.heading) * right, z: pose.z + Math.sin(pose.heading) * right, heading: pose.heading } : pose;
  };

  /** Metres to the left (negative) on the way around an obstacle */
  private detour(s: number) {
    if (this.inCurve || this.model === 'tram') return 0;
    let side = 0;
    for (const o of this.obstructionsOf(this.link)) side = Math.min(side, detourAt(o, s + this.link.from.reach, this.size.width, this.offset));
    return side;
  }

  private onLane(metres: number): Pose {
    const s = this.s + metres;
    // The rear of a tram is still on the road before the junction.
    if (this.inCurve && s < 0 && this.isOnRails) return this.road.pose(this.road.length + s);
    if (this.inCurve) return s <= this.way.length ? this.way.pose(s) : this.next.pose(s - this.way.length);
    if (s <= this.road.length) return this.onRoad(s);
    const inWay = s - this.road.length;
    return inWay <= this.way.length ? this.way.pose(inWay) : this.next.pose(inWay - this.way.length);
  }

  /** A place in the lane, or on the way into it */
  private onRoad(s: number): Pose {
    if (!this.shift) return this.road.pose(s);
    const { right, slope } = this.shift.at(s);
    const { x, z, heading } = this.road.beside(s, right);
    return { x, z, heading: heading + Math.atan(slope) };
  }

  /** `mustStop` means that the light at the next junction is not green. */
  update(dt: number, others: Vehicle[], ask: () => Permission, toZebra: number, mustStop: boolean) {
    this.front = obstacleAhead(this.ahead, others, this.size, this.manner.slim ? 0.03 : undefined, this.look);
    // A bus changes the lane only where its line turns, and not before its stop.
    if (!this.manner.staysInLane || (this.service && this.model === 'bus' && (this.wish || this.plan || this.shift) && this.busStop === null)) this.changeLane(dt, others, toZebra);
    this.passCyclist(others, toZebra);
    this.moveAside(dt);
    this.impactBrake = Math.max(0, this.impactBrake - dt);
    const wanted = this.impactBrake > 0 ? 0 : Math.min(this.passing ? PASS.speed : Infinity, this.narrowSpeed(dt, others), this.stopSpeed(dt, others, toZebra, mustStop), this.makesWay ? this.speedAside() : Infinity, this.speedBesideTram(others), this.roadSpeed(), this.junctionSpeed(ask, mustStop), this.holdSpeed(dt, ask), this.trafficSpeed(), this.zebraSpeed(toZebra), this.letIn(dt, others));
    const change = Math.max(-HARDEST * this.grip * dt, Math.min(2.2 * dt, wanted - this.speed));
    // The lamps do not flicker when a driver only corrects a little.
    this.braking = change < (this.braking ? -0.4 : -1) * dt || (this.speed < 0.2 && wanted < 0.5);
    this.speed = Math.max(0, this.speed + change);
    this.waited = this.isWaitingAtLine ? this.waited + dt : 0;
    this.stood = this.isWaitingAtLine ? this.stood + dt : 0;

    this.s += this.speed * dt;
    if (this.model === 'tram' && !this.inCurve && !tramExit(this.link) && this.s >= this.road.length - this.size.length / 2 - 1) {
      this.s = this.road.length - this.size.length / 2 - 1;
      this.speed = 0;
      this.atEnd += dt;
    }
    this.changePath();
    this.place();
    this.turnWheels(dt);
  }

  /** Metres in which this car could stop softly, with some room. Behind the end of the next road, the way is not known. */
  private get look() {
    const end = this.way.length + this.next.length - this.s + (this.inCurve ? 0 : this.road.length);
    return Math.max(40, Math.min(end, 140, (this.speed * this.speed) / (2 * this.comfort) + this.speed * 1.5 + 8));
  }

  /** Leaves its line to pass a cyclist, if nobody comes and the road is long enough, and comes back behind them. */
  private passCyclist(others: readonly Vehicle[], toZebra: number) {
    const { link, road, manner, front } = this;
    const onLine = (v: Vehicle) => {
      const { along, far, right } = road.project(v);
      return { v, along, isHere: far < link.road.half * 2, right, comes: Math.cos(angleBetween(road.pose(along).heading, v.heading)) < 0 };
    };
    if (this.passing) {
      const rest = onLine(this.passing).along + 2;
      if (!others.includes(this.passing) || this.inCurve || rest < this.s - this.size.length / 2 - 1) this.passing = null;
      return;
    }
    if (this.inCurve || this.going || this.makesWay || manner.slim || manner.siren || this.model === 'tram' || link.road.oneway || link.lanes.length > 1) return;
    const isSlim = (v: Vehicle) => v instanceof TrafficCar && !!v.manner.slim;
    if (!front || !isSlim(front.vehicle) || front.gap > PASS.near || toZebra < Infinity) return;
    const fast = Math.min(this.freeSpeed(), PASS.speed);
    if (fast < front.speed + 2.5) return;
    if (this.obstructionsOf(link).length || this.obstructionsOf(link.road.links[link === link.road.links[0] ? 1 : 0]).length) return;
    const all = others.filter((v) => Math.hypot(v.x - this.x, v.z - this.z) < 260).map(onLine).filter((o) => o.isHere);
    // Cyclists who ride one behind the other are passed together: between them, there is no room.
    let last = onLine(front.vehicle);
    for (const o of all.filter((o) => !o.comes && isSlim(o.v)).sort((a, b) => a.along - b.along))
      if (o.along > last.along && o.along < last.along + PASS.together) last = o;
    const metres = last.along - this.s + PASS.behind + this.size.length;
    const seconds = metres / (fast - front.speed) + 1.5;
    const end = this.s + fast * seconds;
    if (end > road.length - PASS.spare || this.s < this.size.length) return;
    if (road.bends.some(({ at, radius }) => at > this.s - 5 && at < end + 10 && radius < PASS.radius)) return;
    const isFree = all.every((o) => {
      if (o.comes) return o.along < this.s - 8 || o.along > end + o.v.speed * seconds + PASS.coming;
      // Behind the cyclist, there has to be room to come back.
      return isSlim(o.v) || o.along < this.s || o.along > end + this.size.length + 4 - o.v.speed * seconds;
    });
    if (isFree && this.hasClearSide()) this.passing = last.v;
  }

  /** Does the car still drive on its usual line? */
  private hasClearSide() {
    return Math.abs(this.offset - this.sideWay()) < 0.3;
  }

  /** The front wheels follow the bend that lies between the two axles. A standing car does not steer. */
  private turnWheels(dt: number) {
    const { wheelbase } = this.size;
    const bend = angleBetween(this.ahead(-wheelbase / 2).heading, this.ahead(wheelbase / 2).heading);
    const most = STEER_SPEED * Math.min(1, this.speed) * dt;
    this.steer += Math.max(-most, Math.min(most, Math.atan(bend) - this.steer));
  }

  /** Makes room for an emergency vehicle, and comes back afterwards */
  private moveAside(dt: number) {
    const aside = this.makesWay && !this.link.road.oneway && !this.manner.siren && this.model !== 'tram';
    const to = aside ? (this.link.lanes.length > 1 && this.lane > 0 ? -0.85 : 0.85) : this.sideWay() - (this.passing ? PASS.aside : 0);
    const step = dt * Math.max(0.35, Math.min(1.1, this.speed * 0.3));
    this.offset += Math.max(-step, Math.min(step, to - this.offset));
  }

  /** Whoever makes way rolls until the car stands at the side, but never in a junction. */
  private speedAside() {
    if (this.inCurve || this.manner.siren || this.link.road.oneway) return Infinity;
    return Math.abs(this.offset) > 0.8 ? 0 : 3;
  }

  /** Walking pace to the right of a tram where people get on and off over the lane, and past a bus with hazard lights (section 20 (2) and (4) StVO) */
  private speedBesideTram(others: readonly Vehicle[]) {
    if (this.inCurve || this.isOnRails) return Infinity;
    let speed = Infinity;
    for (const o of others) {
      // Hazard lights count for both directions of the same road: section 20 (4).
      if (o instanceof TrafficCar && o.isAtStop && o.link !== this.link && o.link.road === this.link.road && o.hasHazardLights) {
        const rest = this.road.project(o).along - this.s - (o.size.length + this.size.length) / 2;
        if (rest > -o.size.length - this.size.length) speed = Math.min(speed, this.before(rest, WALKING_PACE));
        continue;
      }
      if (!(o instanceof TrafficCar) || !o.boardsFromRoad || o.link !== this.link || o.lane <= this.lane) continue;
      const rest = o.s - this.s - (o.size.length + this.size.length) / 2;
      if (rest > -o.size.length - this.size.length) speed = Math.min(speed, this.before(rest, WALKING_PACE));
    }
    return speed;
  }

  /** One after the other at an obstacle: whoever has it in the own lane waits, and nobody drives in while somebody comes through. */
  private narrowSpeed(dt: number, others: readonly Vehicle[]) {
    if (this.inCurve || this.manner.slim || this.link.lanes.length > 1) return Infinity;
    const { link } = this;
    const front = this.s + link.from.reach + this.size.length / 2;
    const own = this.obstructionsOf(link).map((o) => ({ from: o.from, to: o.to, own: true }));
    const back = link.road.links[link === link.road.links[0] ? 1 : 0];
    const long = link.path.length;
    const foreign = this.obstructionsOf(back).map((o) => ({ from: long - o.to, to: long - o.from, own: false }));
    let speed = Infinity;
    for (const zone of [...own, ...foreign]) {
      const [start, end] = [zone.from - RAMP - 3, zone.to + RAMP + 3];
      const rest = start - front;
      if (rest < -0.5 || rest > (this.speed * this.speed) / (2 * this.comfort) + 12) continue;
      // In a queue, nobody stands beside the obstacle: those on the other side could never go on.
      const free = this.front && front + this.front.gap;
      if (this.crowd.gathers && free && this.front!.speed < 2 && free > start && free < zone.to + RAMP / 2 + this.size.length + STANDING_GAP) speed = Math.min(speed, this.before(rest - 0.5));
      const seconds = (end - front) / Math.max(5, this.speed) + 1;
      const inWay = others.filter((v) => {
        if (Math.hypot(v.x - this.x, v.z - this.z) > 120) return false;
        const { along, far, right } = link.path.project(v);
        if (far > link.road.half || Math.cos(angleBetween(link.path.pose(along).heading, v.heading)) > -0.5) return false;
        // Somebody who already drives around the obstacle on the other side
        if (!zone.own) return along > start && along < end && (v.speed > 0.3 || right > -1.6);
        return along > start && along < end + v.speed * seconds;
      });
      const isStuck = this.waitedAtNarrow > 10 && inWay.every((v) => v.speed < 0.3 && link.path.project(v).along > end);
      if (inWay.length && !isStuck) speed = Math.min(speed, this.before(rest - 0.5));
    }
    this.waitedAtNarrow = speed < Infinity && this.speed < 0.3 ? this.waitedAtNarrow + dt : this.speed > 2 ? 0 : this.waitedAtNarrow;
    return speed;
  }

  /** Brakes for the next stop, and stays there until everybody has got off and on and the way is free. */
  private stopSpeed(dt: number, others: readonly Vehicle[], toZebra: number, mustStop: boolean) {
    if (this.model !== 'tram' && !this.manner.stops) return Infinity;
    if (this.model === 'tram' && !this.inCurve && this.busStop === null && !tramExit(this.link)) return this.before(this.road.length - this.s - this.size.length / 2 - 1);
    this.leaving += dt;
    if (this.busStop === null || this.inCurve) return this.stopBehindJunction();
    const { visit } = this;
    if (visit) {
      const isReady = visit.phase === 'ready';
      this.wantsOut = isReady && this.model === 'bus' ? this.wantsOut + dt : 0;
      visit.update(dt, this.speed, () => this.mayLeave(others, toZebra, mustStop));
      if (!visit.isOver) return 0;
      this.visit = null;
      this.busStop = null;
      this.leaving = this.wantsOut = 0;
      return Infinity;
    }
    const rest = this.busStop - this.s;
    if (rest < 0.6) this.visit = this.beginVisit();
    return this.before(rest - 0.3);
  }

  /** A stop may lie right behind the next junction: whoever sees it only there brakes too late. */
  private stopBehindJunction() {
    const first = this.stopOn(this.exit, this.size.length / 2 - 0.5);
    const rest = this.way.length - this.s + (this.inCurve ? 0 : this.road.length);
    return first === null || first === undefined || rest + first > 80 ? Infinity : this.before(rest + first - 0.3);
  }

  private beginVisit() {
    // One random number for everything, so that the drive stays the same whatever happens at the stop
    const seed = Math.floor(this.random() * 2 ** 30);
    const part = (n: number) => (hashOf(seed, n) % 1000) / 1000;
    const { model, onBoard, capacity } = this;
    const exchange: Exchange = {
      off: Math.min(onBoard, Math.round(part(1) * Math.min(6, 1 + onBoard * 0.15))), on: Math.min(capacity - onBoard, Math.floor(part(2) * 5)), slow: part(3) < 0.05,
    };
    const isSideKnown = model === 'bus' || !!tramStop(this.link)?.side;
    const visit = new StopVisit(exchange, DOORS[model as 'bus' | 'tram'].length, isSideKnown);
    visit.host = this.welcome?.(this, visit) ?? null;
    // With people who can be seen, each one counts at the door.
    if (!visit.host) this.onBoard += exchange.on - exchange.off;
    return visit;
  }

  /** The doors are shut. Is the way free, too? */
  private mayLeave(others: readonly Vehicle[], toZebra: number, mustStop: boolean) {
    if (toZebra < this.size.length / 2 + LEAVE.people && toZebra < Infinity) return false;
    // At a red light, the tram or bus waits at the stop and not a few metres farther.
    if (mustStop && this.approach.distance < LEAVE.light && this.visit!.standing < LEAVE.patience) return false;
    if (this.model !== 'bus') return true;
    if (this.wantsOut < LEAVE.signal) return false;
    return this.link.lanes.length > 1 || others.every((o) => !this.comesPast(o));
  }

  /** Is somebody driving past this bus, or so close behind it that nobody could brake softly any more? */
  private comesPast(o: Vehicle) {
    if (o.speed < 0.5 || Math.cos(o.heading - this.heading) < 0.7) return false;
    const [dx, dz] = [o.x - this.x, o.z - this.z];
    const [sin, cos] = [Math.sin(this.heading), Math.cos(this.heading)];
    const [ahead, right] = [dx * sin - dz * cos, dx * cos + dz * sin];
    const long = ((o.size?.length ?? 4.2) + this.size.length) / 2;
    if (right < -5 || right > 1.5 || ahead > long + 4) return false;
    if (ahead > -long) return true;
    const rest = -ahead - long;
    // After some seconds, only those count who really cannot stop any more.
    const brake = (this.wantsOut > LEAVE.claims ? this.hard : COMFORT * 0.8 * this.grip);
    return rest < o.speed + (o.speed * o.speed) / (2 * brake);
  }

  /** The first known stop of a road behind `from`, as metres behind the junction before; null without one, undefined where nobody knows the stops */
  private stopOn(link: Link, from: number): number | null | undefined {
    if (this.model === 'tram' && !this.service) {
      const stop = tramStop(link);
      return stop && stop.along - link.from.reach > from ? stop.along - link.from.reach : null;
    }
    const places = this.busPlacesOf(link);
    if (!places) return undefined;
    // Beside roadworks or a delivery van, there is no room for a bus: it skips this stop.
    if (this.model === 'bus' && (this.obstructionsOf(link).length || link.path.length - link.from.reach - link.to.reach < FREE_AT_STOP.road)) return null;
    return places.find((s) => s > from) ?? null;
  }

  /** The place where a bus or tram stops on this road, or none */
  private chooseStop() {
    if (this.model !== 'tram' && !this.manner.stops) return null;
    // It has braked for a stop that lies right behind the junction, so this one still counts.
    const known = this.stopOn(this.link, this.s - 0.5);
    if (known !== undefined) return known;
    if (this.model === 'tram' || this.road.length < FREE_AT_STOP.road || this.random() > 0.45 || this.obstructionsOf(this.link).length) return null;
    return FREE_AT_STOP.start + this.random() * (this.road.length - FREE_AT_STOP.start - FREE_AT_STOP.end);
  }

  /** First the signal, then the change, as soon as there is room */
  private changeLane(dt: number, others: readonly Vehicle[], toZebra: number) {
    const { link, plan, shift } = this;
    this.untilThink -= dt;
    this.isBlocked = !shift && !this.inCurve && link.lanes.length > 1 && this.standsAlone(others);
    if (shift) {
      const share = shift.share(this.s);
      if (share === 1) {
        this.shift = null;
        this.untilThink = CHANGE.pause;
      } else if (share < 0.35 && shift.isNew && !laneIsFree(this, link, this.lane, others)) this.moveTo(this.lane + shift.side, false);
      return;
    }
    if (link.lanes.length < 2 || this.inCurve || this.going) {
      this.plan = null;
      return;
    }
    if (!plan) {
      if (this.untilThink > 0) return;
      this.untilThink = CHANGE.think;
      const lane = this.otherLane(others);
      if (lane !== null && this.hasWayAside(CHANGE.signal, lane) && toZebra === Infinity) this.plan = { lane, side: lane < this.lane ? 1 : -1, time: 0 };
      return;
    }
    plan.time += dt;
    if (plan.time > CHANGE.patience || !this.hasWayAside(0, plan.lane)) {
      this.plan = null;
      this.untilThink = CHANGE.pause / 2;
    } else if (plan.time > CHANGE.signal && (!this.entersBusLane(plan.lane) || this.mayCross) && toZebra === Infinity && this.hasRoom(plan.lane, others) && !this.othersFirst(plan.side, others)) this.moveTo(plan.lane, true);
  }

  /** The lane into which the driver wants to change: for the next turn, or to pass somebody who is slower */
  private otherLane(others: readonly Vehicle[]): LaneNumber | null {
    const { link, lane, front, wish } = this;
    const rest = this.road.length - this.s;
    const inBusLane = this.usesBusLane(link);
    if (wish && rest < wish.from) return lanesFor(link, wish.exit, inBusLane).find((l) => l !== lane) ?? null;
    if (this.manner.staysInLane) return null;
    // Nobody passes in the bus lane.
    if (lane > 0 && busLaneOf(link) && !inBusLane) return null;
    if (!front || front.speed > this.freeSpeed() * 0.8 || front.gap > CHANGE.around + 2 + this.speed * 2) return null;
    // Who stands close behind another car cannot drive around it.
    if (front.speed < 1 && front.gap < CHANGE.around - 1) return null;
    // The one in front makes room.
    if (front.vehicle.signal) return null;
    const other = link.lanes.length - 1 - lane;
    if (!this.isBlocked && rest < CHANGE.settled && !exitsByLane(link, inBusLane)[other].includes(this.exit)) return null;
    const ahead = neighboursIn(this, link, other, others).filter((n) => !n.isBehind).sort((a, b) => a.gap - b.gap)[0];
    return !ahead || ahead.gap > 60 || ahead.vehicle.speed > front.speed + 2 ? other : null;
  }

  /** Does the car in front stand there without waiting for anything? */
  private standsAlone(others: readonly Vehicle[]) {
    const { front, link, road } = this;
    if (!front || front.speed > 0.5) return false;
    const { along } = road.project(front.vehicle);
    if (along > road.length - CHANGE.queue) return false;
    return neighboursIn(front.vehicle, link, this.lane, others.filter((o) => o !== front.vehicle)).every((n) => n.isBehind || n.gap > CHANGE.around);
  }

  /** Does a change into this lane cross the line of a bus lane that is not for this car? */
  private entersBusLane(lane: LaneNumber) {
    return lane === 0 && !!busLaneOf(this.link) && !this.usesBusLane(this.link);
  }

  /** Is the road long and straight enough for a change that begins in some seconds? */
  private hasWayAside(seconds: number, lane: LaneNumber) {
    const crosses = this.entersBusLane(lane);
    const speed = crosses ? Math.min(this.speed, INTO_BUS_LANE.speed) : this.speed;
    const end = this.s + speed * seconds + (crosses ? INTO_BUS_LANE.way(speed) : wayAside(speed));
    if (this.s < this.size.length || end > this.road.length - (crosses ? INTO_BUS_LANE.before : CHANGE.before)) return false;
    return !this.road.bends.some(({ at, radius }) => at > this.s - 5 && at < end + 5 && radius < CHANGE.radius);
  }

  /** Is there so much room that nobody has to brake? */
  private hasRoom(lane: LaneNumber, others: readonly Vehicle[]) {
    const { front } = this;
    if (front && front.speed < 3 && front.gap < CHANGE.around - 2) return false;
    return neighboursIn(this, this.link, lane, others).every(({ vehicle, isBehind, gap, closing }) => {
      const least = STANDING_GAP + 1 + ((isBehind ? vehicle.speed : this.speed) * FOLLOW_SECONDS) / this.grip + closing * 3;
      return gap > (!isBehind && vehicle.speed < 3 ? Math.max(least, this.aside) : least);
    });
  }

  /** Does another car from the same lane want to go to the same side? The one in front goes first, and a person always. */
  private othersFirst(side: number, others: readonly Vehicle[]) {
    const signalling = others.filter((o) => o.signal === side && Math.hypot(o.x - this.x, o.z - this.z) < 35);
    return neighboursIn(this, this.link, this.lane, signalling).some((n) => !n.isBehind || !(n.vehicle instanceof TrafficCar));
  }

  /** Goes on in another lane. From now on it is the lane of the car, which is still beside it. */
  private moveTo(lane: LaneNumber, isNew: boolean) {
    const { exit, wish, link } = this;
    const here = this.ahead(0);
    this.road = lanePath(link, lane);
    const { along, right } = this.road.project(here);
    const slope = Math.tan(angleBetween(this.road.pose(along).heading, here.heading));
    this.shift = new Shift(lane < this.lane ? 1 : -1, along, this.aside, right, slope, isNew);
    this.s = along;
    this.lane = lane;
    this.plan = null;
    const open = exitsByLane(link, this.usesBusLane(link))[lane];
    this.way = this.chooseTurn([wish?.exit, exit].find((e) => e && open.includes(e)));
    // Whoever has left the lane for its turn wants to come back.
    this.wish = open.includes(wish?.exit ?? exit) ? null : wish ?? { exit, from: CHANGE.settled };
  }

  /** On snow, nobody plans to brake harder than the tyres can. A little is kept for mistakes. */
  private get comfort() {
    return Math.min(COMFORT, 0.9 * HARDEST * this.grip);
  }

  private get hard() {
    return Math.min(FOR_YELLOW, 0.9 * HARDEST * this.grip);
  }

  /** The speed from which one can brake softly to another speed in so many metres */
  private before(distance: number, speed = 0) {
    return Math.sqrt(speed * speed + 2 * this.comfort * Math.max(0, distance));
  }

  /** Drives only so fast that it could stop in the distance that it sees, after a second to react (section 3 StVO) */
  private get bySight() {
    const brake = 0.7 * HARDEST * this.grip;
    return brake * (Math.sqrt(1 + (2 * this.sight) / brake) - 1);
  }

  /** Slows down before the sign of a lower limit, not behind it */
  private limitAhead() {
    let speed = Infinity;
    if (!this.inCurve) for (const [from, limit] of this.link.limits) {
      const rest = from - this.link.from.reach - this.s;
      if (rest > 0) speed = Math.min(speed, this.before(rest, this.freeSpeed(limit)));
    }
    const toExit = this.way.length - this.s + (this.inCurve ? 0 : this.road.length);
    return Math.min(speed, this.before(toExit, this.freeSpeed(this.exit.limits[0][1], this.exit.road)));
  }

  private freeSpeed(limit = this.network.limitAt(this), road = this.link.road) {
    // On a wet road, people drive a little slower.
    const { fastest = Infinity, haste = 1 } = this.manner;
    return Math.min(fastest, this.bySight, (Math.min(FASTEST, limit) / 3.6) * this.care * haste * this.crowd.haste * (0.75 + 0.25 * this.grip) * paceOn(road));
  }

  private roadSpeed() {
    const cruise = Math.min(this.freeSpeed(), this.limitAhead(), this.bendSpeed(), this.shift?.fastest ?? Infinity);
    const slow = this.turn !== 'straight' && !this.link.to.round;
    // Slowly to the place where the line of the bus lane is broken
    const lane = !this.inCurve && this.wish && this.lane > 0 && !this.shift && !this.usesBusLane(this.link) ? busLaneOf(this.link) : undefined;
    if (lane) return Math.min(cruise, this.before(lane.open - this.link.from.reach - this.s, INTO_BUS_LANE.speed));
    if (this.inCurve) return slow ? CURVE_SPEED : cruise;
    return slow ? Math.min(cruise, this.before(this.road.length - this.s, CURVE_SPEED)) : cruise;
  }

  /** Slows down in time for bends in the road, and in junctions where the road goes on with a bend. */
  private bendSpeed() {
    let speed = Infinity;
    const look = (path: Path, start: number) => {
      for (const { at, radius } of path.bends)
        if (start + at > 0) speed = Math.min(speed, this.before(start + at, Math.sqrt(SIDEWAYS * this.grip * radius)));
    };
    const toWay = this.inCurve ? -this.s : this.road.length - this.s;
    if (!this.inCurve) look(this.road, -this.s);
    if (this.turn === 'straight' || this.link.to.round) look(this.way, toWay);
    look(this.next, toWay + this.way.length);
    // A very short road behind the junction: the car has to be able to stop at its end.
    const end = toWay + this.way.length + this.next.length - this.size.length / 2 - LINE;
    if (this.exit.arrival.control !== 'bend') speed = Math.min(speed, Math.sqrt(2 * this.hard * Math.max(1, end)));
    return speed;
  }

  /** Waits inside the junction until nobody comes from ahead any more. */
  private holdSpeed(dt: number, ask: () => Permission) {
    if (this.holdAt === null) return Infinity;
    this.heldFor = this.speed < 0.2 && this.inCurve ? this.heldFor + dt : 0;
    if (this.inCurve && ask() === 'go') {
      this.holdAt = null;
      return Infinity;
    }
    return this.before(this.holdAt - 0.6 - this.intoJunction);
  }

  private junctionSpeed(ask: () => Permission, notGreen: boolean) {
    if (this.inCurve) return Infinity;
    const { distance } = this.approach;
    const toLine = distance - LINE;
    const rule = this.link.arrival.control;
    if (this.speed === 0 && toLine < 1) this.stopped = true;
    const mustStop = rule === 'stop' && !this.stopped;
    // The last moment for a comfortable stop is the moment to decide.
    const lastMoment = (this.speed * this.speed) / (2 * this.comfort) + 1.5;
    // A roundabout is slow anyway. Who looks from far away does not know yet which cars will be in the ring.
    const decide = toLine < (this.link.to.round ? Math.min(lastMoment, RING_FROM) : lastMoment);
    // A car that was held up decides again, and one that can still stop does so when the light changes.
    const canStop = distance > (this.speed * this.speed) / (2 * this.hard) + 0.2;
    // In busy times, whoever is held up before the line does not keep the junction closed for the others.
    const isHeldUp = this.crowd.gathers && this.speed < 0.1 && distance > 0.3;
    if (this.going && (!decide || (notGreen && canStop) || isHeldUp)) {
      this.going = false;
      this.holdAt = null;
    }
    if (this.going) return Infinity;
    if (decide && !mustStop) {
      const permission = ask();
      if (permission === 'closed') this.waited = 0;
      if (permission === 'go' || permission === 'hold') {
        this.going = true;
        this.heldFor = 0;
        this.holdAt = permission === 'hold' ? holdingPoint(this.approach) : null;
        return Infinity;
      }
    }
    // Whoever sees yellow late brakes harder than usual, but evenly.
    const rest = toLine - 0.3;
    const needed = (this.speed * this.speed) / (2 * Math.max(0.01, rest));
    return Math.sqrt(2 * Math.max(this.comfort, Math.min(this.hard, needed)) * Math.max(0, rest));
  }

  private trafficSpeed() {
    const obstacle = this.front;
    if (!obstacle) return Infinity;
    // Whoever wants to drive around a standing car keeps more room.
    const free = obstacle.gap - (this.isBlocked ? CHANGE.around : STANDING_GAP);
    // The dry-road headway already includes response time. Reserve extra distance
    // for reduced grip behind moving traffic, leaving room for the lane-change planner.
    const closing = Math.max(0, this.speed - obstacle.speed);
    const reaction = Math.max(0.55, Math.min(1.25, 0.85 / this.care));
    const reserve = obstacle.speed > 0.5 ? Math.min(5, closing * reaction * Math.max(0, 1 - this.grip)) : 0;
    const usable = Math.max(0, free - reserve);
    // After Gipps: only so fast that one could still stop behind the other after the usual reaction
    const slack = (this.comfort * this.crowd.gap) / this.grip;
    return Math.min((usable / this.crowd.gap) * this.grip, Math.sqrt(slack ** 2 + obstacle.speed ** 2 + 2 * this.comfort * usable) - slack);
  }

  /** The speed at which a gap opens for a person in the other lane who signals and is a little ahead */
  private letIn(dt: number, others: readonly Vehicle[]) {
    const { link, lane, front } = this;
    if (this.care > LET_IN.calm || link.lanes.length < 2 || this.inCurve || this.going || this.shift) return Infinity;
    const asking = others.filter((o) => !(o instanceof TrafficCar) && !!o.signal);
    const next = asking.length ? neighboursIn(this, link, link.lanes.length - 1 - lane, asking).find((n) => !n.isBehind && n.gap < LET_IN.near && n.vehicle.signal === (lane ? -1 : 1)) : undefined;
    if (!next) {
      this.asked = this.waitedFor = 0;
      return Infinity;
    }
    this.asked += dt;
    const { gap, closing, vehicle: { speed } } = next;
    const enough = 7 + speed * 0.5;
    if (!this.waitedFor) {
      // Who would have to brake hard, or stands beside the other one, drives past. With a car in between, this one is not meant.
      const tooLate = gap + this.size.length < closing ** 2 / (2 * LET_IN.brake) || (speed < 1 && gap < enough);
      if (this.asked < LET_IN.notice || tooLate || (front && front.gap < gap)) return Infinity;
    }
    this.waitedFor += dt;
    if (this.waitedFor > LET_IN.patience) return Infinity;
    const wanted = gap < enough ? Math.max(0, speed - LET_IN.slower) : this.before(gap - enough, speed);
    return Math.max(wanted, this.speed - LET_IN.brake * dt);
  }

  private zebraSpeed(distance: number) {
    // Somebody who comes too late for a safe stop waits at the kerb.
    if (distance < (this.speed * this.speed) / (2 * HARDEST)) return Infinity;
    return this.before(distance - LINE - 0.3);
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
      if (this.service) this.onLine = this.nextOnLine === this.link ? this.onLine + 1 : this.service.order.get(this.link) ?? -1;
      this.inCurve = this.going = this.stopped = false;
      this.polite = 0;
      this.lane = this.into;
      this.road = lanePath(this.link, this.lane);
      this.shift = this.plan = this.passing = this.holdAt = null;
      this.untilThink = CHANGE.think;
      this.busStop = this.chooseStop();
      this.way = this.chooseTurn();
      this.wish = this.chooseWish();
      // On a road that is shorter than a tram, its front is already behind the next line: see `clearsNext`.
      if (this.isOnRails) this.going = this.s + this.size.length / 2 > this.road.length;
    }
  }

  private place() {
    Object.assign(this, this.ahead(0));
    if (!this.isOnRails) return;
    this.parts = this.partsAt(0).map((pose, k) => ({ ...pose, speed: this.speed, size: { length: TRAM_PARTS[k], width: this.size.width } }));
  }

  /** Where the parts of a tram are after some metres: each joint is on the track. */
  partsAt(metres: number): Pose[] {
    let front = metres + this.size.length / 2;
    return TRAM_PARTS.map((long) => {
      const [a, b] = [this.ahead(front), this.ahead(front - long)];
      front -= long;
      return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, heading: Math.atan2(a.x - b.x, b.z - a.z) };
    });
  }

  /** On a long road with two lanes, the driver may want to go where only the other lane leads. */
  private chooseWish() {
    const { link } = this;
    const next = this.model === 'bus' ? this.nextOnLine : undefined;
    if (next && link.lanes.length > 1 && exitsOf(link).includes(next) && !exitsByLane(link, true)[this.lane].includes(next)) return { exit: next, from: CHANGE.settled };
    if (this.manner.staysInLane || link.lanes.length < 2 || this.road.length < CHANGE.road || link.arrival.control === 'bend') return null;
    const exits = exitsOf(link);
    const exit = exits[Math.floor(this.random() * exits.length)];
    const inBusLane = this.usesBusLane(link);
    if (exitsByLane(link, inBusLane)[this.lane].includes(exit)) return null;
    const from = 80 + this.random() * 140;
    const lane = inBusLane ? undefined : busLaneOf(link);
    // The signal begins about two seconds before the broken line.
    return { exit, from: lane ? link.path.length - link.to.reach - lane.open + 18 : from };
  }

  private chooseTurn(wanted?: Link) {
    const { link } = this;
    const all = exitsByLane(link, this.usesBusLane(link))[this.lane];
    // Without a known line, a bus keeps out of streets into which it could only turn over the place of a car that waits there.
    const wide = this.model === 'bus' ? all.filter((e) => e.lanes.length > 1 || angleBetween(link.arrival.heading, e.path.pose(0).heading) < TIGHT) : [];
    const roomy = wide.length ? wide : all;
    const line = this.manner.stops ? roomy.filter((e) => this.busPlacesOf(e)?.length) : [];
    const open = line.length ? line : roomy;
    const next = this.nextOnLine;
    const onLine = next && (this.isOnRails ? tramExits(link) : all).includes(next) ? next : undefined;
    const preferred = this.goal && open.find((e) => this.goal!.has(e));
    this.exit = wanted ?? onLine ?? (this.isOnRails ? tramExit(link) : preferred && open.includes(preferred) ? preferred : null) ?? (this.attraction ? pick(open, (e) => this.attraction!(e) * (link.arrival.control !== 'bend' && turnInto(link, e) === 'left' ? LEFT : 1), this.random) : open[Math.floor(this.random() * open.length)]);
    this.turn = turnInto(link, this.exit);
    this.into = this.isOnRails ? this.exit.lanes.length - 1 : laneInto(link, this.lane, this.exit, this.usesBusLane(this.exit));
    this.next = lanePath(this.exit, this.into);
    if (!link.to.round) return new Path(curve(link, this.exit, this.lane, this.into));
    const { way, signal } = ringWay(link, this.exit, this.lane, this.into);
    this.signalAt = signal;
    return way;
  }
}
