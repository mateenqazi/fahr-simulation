import { corners, type CarState } from '../../car';
import { angleBetween, directionInRing, isInRing, type Network } from '../../town';
import type { ReportFault } from '../faults';
import type { BayParking } from '../tasks/parking';

const CENTRE_LINE = -0.4;

function onWrongSide(car: CarState, network: Network) {
  if (car.speed <= 0.5 || network.junctionAt(car)) return false;
  const { link, along, right } = network.linkOf(car, car.heading);
  if (link.road.oneway) return false;
  const sideways = Math.cos(angleBetween(link.path.pose(along).heading, car.heading)) <= 0.8;
  // Offset to the right of the centre line, seen by the driver.
  return !sideways && Math.abs(right) < link.road.half && right < CENTRE_LINE;
}

/** Does the car drive against the direction of a one-way street? */
function againstTraffic(car: CarState, network: Network) {
  if (car.speed <= 0.5 || network.junctionAt(car)) return false;
  const { link } = network.linkOf(car, car.heading);
  return link.closed && !link.isDeadEnd;
}

/** Does the car drive around the island of a roundabout with the clock? */
function againstRing(car: CarState, network: Network) {
  if (car.speed <= 0.5) return false;
  const node = network.roundNear(car);
  return !!node && isInRing(car, node) && Math.cos(angleBetween(directionInRing(car, node), car.heading)) < -0.3;
}

/** Watches the kerb, the edge of the road and the centre line. */
export class LaneCheck {
  private wrongTime = 0;
  private againstTime = 0;
  private ringTime = 0;
  private wasOnRoad = true;
  exiting: BayParking | null = null;

  constructor(private report: ReportFault, private network: Network) {}

  update(dt: number, car: CarState) {
    const isOnRoad = this.network.onRoad(car);
    if (isOnRoad) {
      const outside = corners(car).filter(p => !this.network.onRoad(p));
      if (!outside.length) this.exiting = null;
      else if (outside.some(p => !this.exiting?.inside(p))) this.report('kerb', 6);
    } else if (this.exiting && !this.exiting.inside(car)) {
      this.exiting = null;
      this.report('offRoad', 6);
    } else if (this.wasOnRoad) this.report('offRoad', 6);
    // A car that stays beside the road has left it only once.
    this.wasOnRoad = isOnRoad;

    this.wrongTime = onWrongSide(car, this.network) ? this.wrongTime + dt : 0;
    if (this.wrongTime > 2) this.report('wrongSide', 8, { measurements: { duration: this.wrongTime, thresholdSeconds: 2 } });
    this.ringTime = againstRing(car, this.network) ? this.ringTime + dt : 0;
    if (this.ringTime > 0.7) this.report('wrongSide', 8, { measurements: { duration: this.ringTime, thresholdSeconds: 0.7 } });
    this.againstTime = againstTraffic(car, this.network) ? this.againstTime + dt : 0;
    if (this.againstTime > 1) this.report('noEntry', 8, { measurements: { duration: this.againstTime, thresholdSeconds: 1 } });
  }
}
