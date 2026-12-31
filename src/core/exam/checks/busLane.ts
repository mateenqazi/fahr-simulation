import type { CarState, Vehicle } from '../../car';
import { isBusOnly, type Network } from '../../town';
import { hears, TrafficCar } from '../../traffic';
import type { ReportFault } from '../faults';
import { laneOf } from './laneChange';

/** Seconds in the bus lane that are still a short crossing */
const SHORT = 3;
/** Metres behind the start of the bus lane in which nothing counts: whoever turned into the road still has to change over. */
const START = 15;

/** Cars do not drive along in a bus lane. Where its line is broken, they may cross it to turn right. */
export class BusLaneCheck {
  private time = 0;

  constructor(private report: ReportFault, private network: Network) {}

  update(dt: number, car: CarState, others: readonly Vehicle[] = []) {
    const here = laneOf(car, this.network);
    const isInside = !!here && here.lane === 0 && isBusOnly(here.link, here.along) && isBusOnly(here.link, here.along - START);
    // Everybody makes way for a siren, also into the bus lane.
    if (!isInside || others.some((o) => o instanceof TrafficCar && o.hasSiren && hears(car, o))) this.time = 0;
    else if (car.speed > 1.5) this.time += dt;
    if (this.time > SHORT) this.report('busLane', 10, { measurements: { duration: this.time, thresholdSeconds: SHORT } });
  }
}
