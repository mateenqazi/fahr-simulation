import { carPoint, type CarState } from '../../car';
import {
  approachOn, arrivesWithin, hasRed, isCutOff, isRed, meetsRest, mustGiveWay, obstacleAhead, sameNode, sameSide, waysMeet, type TrafficCar,
} from '../../traffic';
import type { Link } from '../../town';
import type { ReportFault } from '../faults';
import type { Driver } from '../types';

/** A car with priority that is this close in time has to be let through. */
const TOO_CLOSE_SECONDS = 2.5;
/** A car needs at least this long from the line to the way of another one. */
const TO_REACH_SECONDS = 1;
/** Less than this many seconds behind another car is too close. */
const FOLLOW_SECONDS = 0.5;

/** Watches giving way and the distance to the car in front. */
export class TrafficCheck {
  private wasInside = false;
  private closeTime = 0;

  /** On a wet road, the way to stop is longer, so the distance has to be larger. */
  constructor(private report: ReportFault, private grip = 1) {}

  update(
    dt: number, time: number, car: CarState, driver: Driver, others: readonly TrafficCar[],
    /** The road on which the car has come into the junction where it is now */
    arrived: Link | null,
  ) {
    if (arrived && !this.wasInside && car.speed > 0.5) this.checkPriority(time, car, driver, others, arrived);
    this.wasInside = !!arrived;
    this.checkDistance(dt, car, others);
  }

  private checkPriority(time: number, car: CarState, driver: Driver, others: readonly TrafficCar[], arrived: Link) {
    const me = approachOn(arrived, car, driver.signal, 0);
    if (!me) return;
    // Who drives through a red light gets that fault, not this one.
    if (isRed(me, time)) return;
    const ignored = others.filter((other) => {
      const o = other.approach;
      if (arrived.to.round) return isCutOff(me, o);
      if (!sameNode(me, o) || sameSide(me, o) || !waysMeet(me, o) || !mustGiveWay(me, o)) return false;
      if (o.speed <= 2 || !arrivesWithin(o, TOO_CLOSE_SECONDS)) return false;
      // On yellow, only cars count that will not stop any more.
      if (hasRed(o, time) && !o.entered) return false;
      // Who is almost out of the junction is not in anybody's way.
      return !other.isInJunction || meetsRest(me, other.wayAfter(TO_REACH_SECONDS));
    });
    // The one that arrives first is the one to show.
    const [first] = ignored.sort((a, b) => a.approach.distance - b.approach.distance);
    if (first) this.report('giveWay', 3, { car: first });
  }

  private checkDistance(dt: number, car: CarState, others: readonly TrafficCar[]) {
    const ahead = car.speed > 20 / 3.6 && obstacleAhead((s) => ({ ...carPoint(car, s), heading: car.heading }), [...others]);
    const sameWay = ahead && Math.cos(ahead.vehicle.heading - car.heading) > 0.7;
    const close = sameWay && ahead.gap < (car.speed * FOLLOW_SECONDS) / this.grip;
    this.closeTime = close ? this.closeTime + dt : 0;
    if (this.closeTime > 2) this.report('distance', 10);
  }
}
