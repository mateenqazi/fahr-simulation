import { corners, type CarState } from '../../car';
import { HALF_ROAD, inBox, nearestNode, onRoad, SPACING } from '../../town';
import type { ReportFault } from '../faults';

const CENTRE_LINE = -0.4;

function onWrongSide(car: CarState) {
  const { i, j } = nearestNode(car);
  if (car.speed <= 0.5 || inBox(car, i, j)) return false;
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const dx = car.x - i * SPACING;
  const dz = car.z - j * SPACING;
  // Offset to the right of the centre line, seen by the driver.
  if (Math.abs(dx) < HALF_ROAD && Math.abs(cos) > 0.8) return dx * Math.sign(cos) < CENTRE_LINE;
  if (Math.abs(dz) < HALF_ROAD && Math.abs(sin) > 0.8) return dz * Math.sign(sin) < CENTRE_LINE;
  return false;
}

/** Watches the kerb, the edge of the road and the centre line. */
export class LaneCheck {
  private wrongTime = 0;

  constructor(private report: ReportFault) {}

  update(dt: number, car: CarState) {
    if (!onRoad(car.x, car.z)) this.report('offRoad', 6);
    else if (corners(car).some((p) => !onRoad(p.x, p.z))) this.report('kerb', 6);

    this.wrongTime = onWrongSide(car) ? this.wrongTime + dt : 0;
    if (this.wrongTime > 2) this.report('wrongSide', 8);
  }
}
