import type { CarState } from '../../car';
import type { ReportFault } from '../faults';
import type { Driver } from '../types';

const STILL_FOR = 1.5;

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
