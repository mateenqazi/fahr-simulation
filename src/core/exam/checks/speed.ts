import type { CarState } from '../../car';
import type { Network } from '../../town';
import type { ReportFault } from '../faults';

const TOLERANCE = 4;
const SERIOUS = 20;

export class SpeedCheck {
  private overTime = 0;

  constructor(private report: ReportFault, private network: Network) {}

  update(dt: number, car: CarState) {
    const over = Math.abs(car.speed) * 3.6 - this.network.limitAt(car);
    this.overTime = over > TOLERANCE ? this.overTime + dt : 0;
    if (over > SERIOUS && this.overTime > 1) this.report('speedHigh', 10);
    else if (this.overTime > 2.5) this.report('speed', 10);
  }
}
