import { CAR, carPoint, type CarState, type Vehicle } from '../../car';
import {
  alongWay, approachOn, arrivesWithin, hasRed, isCutOff, isRed, meetsAt, meetsRest, metresToStop, mustGiveWay, obstacleAhead, sameNode, sameSide, waysMeet,
  type Approach, type TrafficCar,
} from '../../traffic';
import type { Link } from '../../town';
import type { ReportFault } from '../faults';
import type { Driver } from '../types';

/** A car with priority that is this close in time has to be let through. */
const TOO_CLOSE_SECONDS = 2.5;
/** While one drives towards its way, the other car comes closer, too. It never may be closer than this. */
const LEAST_SECONDS = 1;
/** A car needs at least this long from the line to the way of another one. */
const TO_REACH_SECONDS = 1;
/**
 * Less than this many seconds behind another car is too close. In a town, it is half of the second that one should keep. On fast roads, it is half
 * of the distance in metres that is half of the speed in km/h (0.9 seconds): that is what the simulator calls much too close, not an official limit.
 */
const FOLLOW = { town: 0.5, fast: 0.9, from: 50 / 3.6, to: 80 / 3.6 };
export const followSeconds = (speed: number) => FOLLOW.town + (FOLLOW.fast - FOLLOW.town) * Math.min(1, Math.max(0, (speed - FOLLOW.from) / (FOLLOW.to - FOLLOW.from)));
/** Seconds of being too close until it counts. After somebody else has moved in front, there is time to fall back. */
const CLOSE = { usual: 2, movedIn: 5 };

/** Watches giving way and the distance to the car in front. */
export class TrafficCheck {
  /** The way of the driver through the junction where the car is now. Null after a red light: that is another fault. */
  private me: Approach | null = null;
  private wasInside = false;
  /** Cars before whose way the driver could still stop a moment ago */
  private couldStop = new Set<TrafficCar>();
  /** Since when the driver goes on without standing in the junction */
  private since = 0;
  private closeTime = 0;
  /** The car in front, whether it came there too close, and the smallest gap to it in metres */
  private front: { car: Vehicle; movedIn: boolean; gap: number; speed: number } | null = null;

  /** On a wet road, the way to stop is longer, so the distance has to be larger. */
  constructor(private report: ReportFault, private grip = 1) {}

  update(
    dt: number, time: number, car: CarState, driver: Driver, others: readonly TrafficCar[],
    /** The road on which the car has come into the junction where it is now */
    arrived: Link | null,
  ) {
    if (!arrived) this.me = null;
    else if (!this.wasInside) {
      const me = approachOn(arrived, car, driver.signal, 0);
      this.me = me && !isRed(me, time) ? me : null;
      // Judge the gap once on entry. Circulating cars that arrive later have no bearing on it.
      if (me?.arrival.node.round) {
        const first = car.speed > 0.5 && others.find((other) => isCutOff(me, other.approach));
        if (first) this.report('giveWay', 3, { car: first });
        this.me = null;
      }
    }
    if (!this.wasInside || car.speed < 0.5) this.since = time;
    if (this.me) this.checkPriority(time, car, others, this.me, !this.wasInside);
    this.wasInside = !!arrived;
    this.checkDistance(dt, car, others);
  }

  /**
   * Rolling into a junction is not a fault as long as one can still stop before the way of the other car. So each car
   * is judged once, in the moment from which the driver cannot let it through any more.
   */
  private checkPriority(time: number, car: CarState, others: readonly TrafficCar[], me: Approach, isNew: boolean) {
    const halt = alongWay(me.way, carPoint(car, CAR.length / 2)) + metresToStop(car.speed, this.grip);
    const before = this.couldStop;
    const seconds = Math.max(LEAST_SECONDS, TOO_CLOSE_SECONDS - (time - this.since));
    this.couldStop = new Set();
    const ignored = others.filter((other) => {
      const o = other.approach;
      if (!sameNode(me, o) || sameSide(me, o) || !waysMeet(me, o) || !mustGiveWay(me, o)) return false;
      if (halt < meetsAt(me.way, o.way)) {
        this.couldStop.add(other);
        return false;
      }
      if (!isNew && !before.has(other)) return false;
      if (o.speed <= 2 || !arrivesWithin(o, seconds)) return false;
      // On yellow, only cars count that will not stop any more.
      if (hasRed(o, time) && !o.entered) return false;
      // Who is almost out of the junction is not in anybody's way.
      return !other.isInJunction || meetsRest(me, other.wayAfter(TO_REACH_SECONDS));
    });
    // The one that arrives first is the one to show.
    const arrival = (c: TrafficCar) => Math.max(0, c.approach.distance / c.approach.speed);
    const [first] = ignored.sort((a, b) => arrival(a) - arrival(b));
    if (first) this.report('giveWay', 3, { car: first, measurements: {
      arrivalSeconds: arrival(first), thresholdSeconds: seconds,
      availableMetres: meetsAt(me.way, first.approach.way) - alongWay(me.way, carPoint(car, CAR.length / 2)),
      stoppingMetres: metresToStop(car.speed, this.grip),
    } });
  }

  private checkDistance(dt: number, car: CarState, others: readonly TrafficCar[]) {
    const ahead = car.speed > 20 / 3.6 && obstacleAhead((s) => ({ ...carPoint(car, s), heading: car.heading }), [...others]);
    const sameWay = ahead && Math.cos(ahead.vehicle.heading - car.heading) > 0.7;
    const close = sameWay && ahead.gap < (car.speed * followSeconds(car.speed)) / this.grip;
    if (!sameWay) this.front = null;
    else if (this.front?.car !== ahead.vehicle) {
      this.front = { car: ahead.vehicle, movedIn: !!close, gap: Infinity, speed: car.speed };
      this.closeTime = 0;
    }
    this.closeTime = close ? this.closeTime + dt : 0;
    if (!this.front) return;
    if (!close) Object.assign(this.front, { movedIn: false, gap: Infinity });
    else if (ahead.gap < this.front.gap) Object.assign(this.front, { gap: Math.max(0, ahead.gap), speed: car.speed });
    const graceSeconds = this.front.movedIn ? CLOSE.movedIn : CLOSE.usual;
    if (this.closeTime <= graceSeconds) return;
    const { gap, speed } = this.front;
    this.report('distance', 10, { car: this.front.car as TrafficCar, gap: { metres: gap, seconds: gap / speed },
      measurements: { cutIn: this.front.movedIn, graceSeconds, duration: this.closeTime, thresholdSeconds: followSeconds(speed) / this.grip } });
  }
}
