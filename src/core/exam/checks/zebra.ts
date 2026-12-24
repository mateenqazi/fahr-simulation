import type { CarState } from '../../car';
import type { Pedestrian, Pedestrians } from '../../pedestrians';
import { crossingAhead, type Town } from '../../town';
import type { ReportFault } from '../faults';

/** Could a driver who sees somebody now still stop, with a second to react? */
const canStop = (speed: number, distance: number) => distance > speed + (speed * speed) / 8;

/** Watches whether people at a zebra crossing may cross first. */
export class ZebraCheck {
  /** People whom the driver had time to stop for. */
  private noticed = new Set<Pedestrian>();
  private wasOn = false;
  /** Does the car stand at a zebra for somebody? */
  isWaiting = false;

  constructor(private report: ReportFault, private town: Town) {}

  update(car: CarState, pedestrians: Pedestrians | undefined) {
    const ahead = crossingAhead(car, this.town);
    const isOn = !!ahead && ahead.distance < 0;
    this.isWaiting = false;
    if (!pedestrians || !ahead || car.speed < 0) {
      this.noticed.clear();
      this.wasOn = isOn;
      return;
    }
    const inWay = pedestrians.people.filter((p) => p.crossing === ahead.crossing && p.isInWayOf(car.heading));
    if (!isOn) {
      if (canStop(car.speed, ahead.distance)) inWay.forEach((p) => this.noticed.add(p));
      this.isWaiting = inWay.length > 0 && ahead.distance < 15;
    } else if (!this.wasOn) {
      if (inWay.some((p) => this.noticed.has(p))) this.report('zebra', 5);
      this.noticed.clear();
    }
    this.wasOn = isOn;
  }
}
