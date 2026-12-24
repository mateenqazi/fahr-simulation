import type { CarState } from '../../car';
import { needsLights, needsWipers, type Conditions } from '../../conditions';
import type { FaultId, ReportFault } from '../faults';
import type { Driver } from '../types';

/** The driver has this many seconds of driving to notice it. */
const PATIENCE = 8;
/** After this many seconds, the same fault counts again. */
const AGAIN = 45;

/** Watches the headlights and the wipers. */
export class EquipmentCheck {
  private wrongFor = new Map<FaultId, number>();

  constructor(private report: ReportFault, private conditions: Conditions) {}

  update(dt: number, car: CarState, driver: Driver) {
    if (Math.abs(car.speed) < 2) return;
    const wipers = needsWipers(this.conditions);
    this.count('lights', dt, needsLights(this.conditions) && !driver.lights);
    this.count('wipers', dt, wipers && !driver.wipers);
    this.count('wipersDry', dt, !wipers && driver.wipers);
  }

  private count(id: FaultId, dt: number, wrong: boolean) {
    const seconds = wrong ? (this.wrongFor.get(id) ?? 0) + dt : 0;
    this.wrongFor.set(id, seconds);
    if (seconds > PATIENCE) this.report(id, AGAIN);
  }
}
