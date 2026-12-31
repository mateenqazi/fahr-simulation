import { CAR, type CarState } from '../../car';
import { paintedBand, type Network } from '../../town';
import type { ReportFault } from '../faults';
import type { Driver } from '../types';
import { laneOf } from './laneChange';

/** A car that is less than this over the line only touches it, in metres. */
const OVER = 0.35;
/** Crossing the lane is short. */
const SHORT = 3;
/** Metres before a junction in which a car may cross the lane to turn */
const TURNING = 30;

/** Does the car drive along on a cycle lane with a solid line? */
function isOnCycleLane(car: CarState, network: Network) {
  const here = car.speed > 1.5 ? laneOf(car, network) : null;
  const band = here && paintedBand(here.link);
  if (!band?.isSolid) return false;
  return here!.along > band.start && here!.along < band.end - TURNING && here!.right + CAR.width / 2 > band.from + OVER;
}

/** Cars do not drive on a Radfahrstreifen. A Schutzstreifen with a broken line may be used when there is a need. */
export class CycleLaneCheck {
  private time = 0;

  constructor(private report: ReportFault, private network: Network) {}

  update(dt: number, car: CarState, driver: Driver) {
    // Who signals to the right crosses the lane.
    this.time = driver.signal !== 1 && isOnCycleLane(car, this.network) ? this.time + dt : 0;
    if (this.time > SHORT) this.report('cycleLane', 10, { measurements: { duration: this.time, thresholdSeconds: SHORT } });
  }
}
