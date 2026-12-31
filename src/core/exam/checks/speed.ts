import type { CarState } from '../../car';
import type { Network } from '../../town';
import type { ReportFault } from '../faults';

const TOLERANCE = 4;
const SERIOUS = 20;

/** Speed is in m/s. Only the displayed number is rounded. */
export const isSpeeding = (speed: number, limit: number) => Math.abs(speed) * 3.6 > limit + TOLERANCE;

export class SpeedCheck {
  private seriousTime = 0;
  private overTime = 0;

  constructor(private report: ReportFault, private network: Network) {}

  update(dt: number, car: CarState) {
    const limit = this.network.limitAt(car);
    this.overTime = isSpeeding(car.speed, limit) ? this.overTime + dt : 0;
    this.seriousTime = Math.abs(car.speed) * 3.6 > limit + SERIOUS ? this.seriousTime + dt : 0;
    if (this.seriousTime > 1) this.report('speedHigh', 10, { measurements: { duration: this.seriousTime, thresholdSeconds: 1, thresholdKmh: limit + SERIOUS } });
    else if (this.overTime > 2.5) this.report('speed', 10, { measurements: { duration: this.overTime, thresholdSeconds: 2.5, thresholdKmh: limit + TOLERANCE } });
  }
}
