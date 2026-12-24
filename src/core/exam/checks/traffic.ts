import { carPoint, type CarState } from '../../car';
import {
  approachOf, arrivesWithin, hasRed, isRed, meetsRest, mustGiveWay, obstacleAhead, sameNode, waysMeet, type TrafficCar,
} from '../../traffic';
import type { Dir } from '../../town';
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

  constructor(private report: ReportFault) {}

  update(
    dt: number, time: number, car: CarState, driver: Driver, others: readonly TrafficCar[],
    junction: { i: number; j: number; heading: Dir } | null,
  ) {
    if (junction && !this.wasInside && car.speed > 0.5) this.checkPriority(time, car, driver, others, junction);
    this.wasInside = !!junction;
    this.checkDistance(dt, car, others);
  }

  private checkPriority(
    time: number, car: CarState, driver: Driver, others: readonly TrafficCar[], junction: { i: number; j: number; heading: Dir },
  ) {
    const approach = approachOf(car, driver.signal);
    if (!approach) return;
    const me = { ...approach, ...junction };
    // Who drives through a red light gets that fault, not this one.
    if (isRed(me, time)) return;
    const ignored = others.some((other) => {
      const o = other.approach;
      if (!sameNode(me, o) || o.heading === me.heading || !waysMeet(me, o) || !mustGiveWay(me, o)) return false;
      if (o.speed <= 2 || !arrivesWithin(o, TOO_CLOSE_SECONDS)) return false;
      // On yellow, only cars count that will not stop any more.
      if (hasRed(o, time) && !o.entered) return false;
      // Who is almost out of the junction is not in anybody's way.
      return !other.isInJunction || meetsRest(me, other.wayAfter(TO_REACH_SECONDS));
    });
    if (ignored) this.report('giveWay', 3);
  }

  private checkDistance(dt: number, car: CarState, others: readonly TrafficCar[]) {
    const ahead = car.speed > 20 / 3.6 && obstacleAhead((s) => ({ ...carPoint(car, s), heading: car.heading }), [...others]);
    const sameWay = ahead && Math.cos(ahead.vehicle.heading - car.heading) > 0.7;
    const close = sameWay && ahead.gap < car.speed * FOLLOW_SECONDS;
    this.closeTime = close ? this.closeTime + dt : 0;
    if (this.closeTime > 2) this.report('distance', 10);
  }
}
