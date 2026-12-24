import { corners, type CarState } from '../../car';
import { angleBetween, HALF_ROAD, type Network } from '../../town';
import type { ReportFault } from '../faults';

const CENTRE_LINE = -0.4;

function onWrongSide(car: CarState, network: Network) {
  if (car.speed <= 0.5 || network.junctionAt(car)) return false;
  const { link, along, right } = network.linkOf(car, car.heading);
  const sideways = Math.cos(angleBetween(link.path.pose(along).heading, car.heading)) <= 0.8;
  // Offset to the right of the centre line, seen by the driver.
  return !sideways && Math.abs(right) < HALF_ROAD && right < CENTRE_LINE;
}

/** Watches the kerb, the edge of the road and the centre line. */
export class LaneCheck {
  private wrongTime = 0;

  constructor(private report: ReportFault, private network: Network) {}

  update(dt: number, car: CarState) {
    if (!this.network.onRoad(car)) this.report('offRoad', 6);
    else if (corners(car).some((p) => !this.network.onRoad(p))) this.report('kerb', 6);

    this.wrongTime = onWrongSide(car, this.network) ? this.wrongTime + dt : 0;
    if (this.wrongTime > 2) this.report('wrongSide', 8);
  }
}
