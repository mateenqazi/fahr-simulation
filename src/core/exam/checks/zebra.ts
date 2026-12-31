import type { CarState } from '../../car';
import type { Pedestrian, Pedestrians } from '../../pedestrians';
import { crossingAhead, type Town } from '../../town';
import type { ReportFault } from '../faults';

/** Could a driver who sees somebody now still stop, with a second to react? */
const stopping = (speed: number) => speed + (speed * speed) / 8;

/** Watches whether people at a zebra crossing may cross first. */
export class ZebraCheck {
  /** People whom the driver had time to stop for. */
  private noticed = new Map<Pedestrian, { availableMetres: number; stoppingMetres: number }>();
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
      const stoppingMetres = stopping(car.speed);
      if (ahead.distance > stoppingMetres) for (const p of inWay) {
        if (!this.noticed.has(p)) this.noticed.set(p, { availableMetres: ahead.distance, stoppingMetres });
      }
      this.isWaiting = inWay.length > 0 && ahead.distance < 15;
    } else if (!this.wasOn) {
      const person = inWay.find((p) => this.noticed.has(p));
      if (person) this.report('zebra', 5, { measurements: this.noticed.get(person) });
      this.noticed.clear();
    }
    this.wasOn = isOn;
  }
}
