import { speedKmh } from '../../car/speed';
import { SPEED_CHECK } from '../../simulationConfig';
import type { CarState } from '../../car';
import type { Network } from '../../town';
import type { ReportFault } from '../faults';

const TOLERANCE = SPEED_CHECK.toleranceKmh;
const SERIOUS = SPEED_CHECK.seriousExcessKmh;
// Ignore sub-nanosecond rounding noise from accumulating fractional frame times.
const TIME_EPSILON = 1e-9;

/** Speed is in m/s. Only the displayed number is rounded. */
export const isSpeeding = (speed: number, limit: number) => speedKmh(speed) > limit + TOLERANCE;

export class SpeedCheck {
  private seriousTime = 0;
  private overTime = 0;

  constructor(private report: ReportFault, private network: Network) {}

  update(dt: number, car: CarState) {
    const limit = this.network.limitAt(car);
    this.overTime = isSpeeding(car.speed, limit) ? this.overTime + dt : 0;
    this.seriousTime = speedKmh(car.speed) > limit + SERIOUS ? this.seriousTime + dt : 0;
    const { seriousDurationSeconds, durationSeconds, repeatSeconds } = SPEED_CHECK;
    if (this.seriousTime > seriousDurationSeconds + TIME_EPSILON) {
      this.report('speedHigh', repeatSeconds, {
        measurements: { duration: this.seriousTime, thresholdSeconds: seriousDurationSeconds, thresholdKmh: limit + SERIOUS },
      });
    } else if (this.overTime > durationSeconds + TIME_EPSILON) {
      this.report('speed', repeatSeconds, {
        measurements: { duration: this.overTime, thresholdSeconds: durationSeconds, thresholdKmh: limit + TOLERANCE },
      });
    }
  }
}
