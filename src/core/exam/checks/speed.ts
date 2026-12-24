import type { CarState } from '../../car';
import { limitAt } from '../../town';
import type { ReportFault } from '../faults';

const TOLERANCE = 4;
const SERIOUS = 20;

export class SpeedCheck {
  private overTime = 0;

  constructor(private report: ReportFault) {}

  update(dt: number, car: CarState) {
    const over = Math.abs(car.speed) * 3.6 - limitAt(car.x, car.z);
    this.overTime = over > TOLERANCE ? this.overTime + dt : 0;
    if (over > SERIOUS && this.overTime > 1) this.report('speedHigh', 10);
    else if (this.overTime > 2.5) this.report('speed', 10);
  }
}
