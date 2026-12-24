import { carPoint, type CarState } from '../../car';
import { control } from '../../town';
import { approachOf, obstacleAhead, type TrafficCar } from '../../traffic';
import type { ReportFault } from '../faults';
import type { Driver } from '../types';

const STILL_FOR = 1.5;
/** Metres to the car in front, or to a junction, in which a stop is a wait and not the end of the drive */
const BEHIND = 10;
const BEFORE_JUNCTION = 5;

/** Does the car stand because of the car in front or because of the next junction? */
export function standsInTraffic(car: CarState, driver: Driver, cars: readonly TrafficCar[]) {
  const ahead = obstacleAhead((s) => ({ ...carPoint(car, s), heading: car.heading }), [...cars]);
  if (ahead && ahead.gap < BEHIND && Math.cos(ahead.vehicle.heading - car.heading) > 0.7) return true;
  const next = approachOf(car, driver.signal);
  return !!next && next.distance < BEFORE_JUNCTION && control(next.i, next.j, next.heading) !== 'bend';
}

/** The end of the test: signal right and stop where stopping is allowed. */
export class PullOverCheck {
  private signalled = false;
  private still = 0;

  constructor(private report: ReportFault) {}

  /** Returns true when the car has stopped. With `mustWait` it stands for another reason. */
  update(dt: number, car: CarState, driver: Driver, mustWait: boolean) {
    if (driver.signal === 1) this.signalled = true;
    this.still = Math.abs(car.speed) < 0.1 && !mustWait ? this.still + dt : 0;
    if (this.still < STILL_FOR) return false;
    if (!this.signalled) this.report('pullOver');
    return true;
  }
}
